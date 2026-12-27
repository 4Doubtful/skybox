import {
  ADS_BASE,
  FI_BASE,
  ESPN_BASE,
  GEOCODE_LIMIT_PER_MINUTE,
  MAX_GEOCODE_BODY,
  NEWS_FEEDS,
  SCORE_SPORTS,
  STALE,
  TEAM_SPORTS,
  TTL,
} from './config.js';
import { createCache } from './cache.js';
import { HttpError } from './errors.js';
import { geocode as lookupAddress } from './geocode.js';
import { createMemoryLimiter, createSpacer, hashKey } from './limits.js';
import { createPlaneHub } from './planes.js';
import { trimEspn, trimNews, trimPlanes, trimTeams } from './trim.js';
import { UpstreamFormatError, UpstreamHttpError, UpstreamTimeoutError, fetchJson, fetchText } from './upstream.js';
import {
  parseNewsParams,
  parsePlanesParams,
  parseScoresParams,
  parseTeamsParams,
  validateGeocodeBody,
} from './validate.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  'Access-Control-Expose-Headers': 'X-Relay-Cache, X-Relay-Stale, Retry-After',
};

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

function errorResponse(err) {
  return jsonResponse({ error: err.message }, err.status, err.headers || {});
}

function scoresTtl(sport, date, nowMs) {
  if (!date) return TTL.scoresToday;
  const d = new Date(nowMs);
  const utcToday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const day = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(4, 6)) - 1, Number(date.slice(6, 8)));
  const diffDays = Math.round((day - utcToday) / 86_400_000);
  if (diffDays > 1) return TTL.scoresFuture;
  if (diffDays < -1) return TTL.scoresPast;
  return TTL.scoresToday;
}

function planesError(err) {
  if (err instanceof HttpError) return errorResponse(err);
  if (err instanceof UpstreamTimeoutError) return jsonResponse({ error: 'Aircraft data timed out. Try again shortly.' }, 504);
  return jsonResponse({ error: 'Aircraft data is not available right now.' }, 502);
}

/**
 * Asks one plane feed and falls back to the other. adsb.fi allows one request a second, so requests queue 1.1 s apart.
 * adsb.lol allows 500 a day without a key; ADSB_KEY, a secret, raises that and puts adsb.lol first.
 */
export function planeLoader({ env, fetchImpl, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const key = env && env.ADSB_KEY;
  const fi = { url: (lat, lon, nm) => `${FI_BASE}/v3/lat/${lat}/lon/${lon}/dist/${nm}`, gap: 1100, next: 0, closed: 0 };
  const lol = { url: (lat, lon, nm) => `${ADS_BASE}/v2/point/${lat}/${lon}/${nm}`, gap: 0, next: 0, closed: 0, key };
  const feeds = key ? [lol, fi] : [fi, lol];

  async function ask(feed, lat, lon, nm) {
    const t = now();
    const at = Math.max(t, feed.next);
    feed.next = at + feed.gap;
    if (at > t) await sleep(at - t);
    let left = null;
    let reset = null;
    const raw = await fetchJson(feed.url(lat, lon, nm), {
      fetchImpl,
      extraHeaders: feed.key ? { 'x-api-key': feed.key } : {},
      onHeaders: (h) => {
        const n = (k) => (/^\d+$/.test(h.get(k) || '') ? Number(h.get(k)) : null);
        if (feed.key) { left = n('x-ratelimit-remaining'); reset = n('x-ratelimit-reset'); }
      },
    });
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.ac)) throw new UpstreamFormatError();
    return { ac: trimPlanes(raw.ac), left, reset };
  }

  return async (lat, lon, nm) => {
    let last = null;
    for (const feed of feeds) {
      if (now() < feed.closed || feed.next - now() > 8000) continue; // resting, or its queue is too long
      try {
        return await ask(feed, lat, lon, nm);
      } catch (err) {
        last = err;
        if (err instanceof UpstreamHttpError && (err.status === 429 || err.status === 403)) {
          console.warn(`planes: ${feed === fi ? 'adsb.fi' : 'adsb.lol'} answered ${err.status}`);
          feed.closed = now() + Math.min(feed.key ? 3600 : 300, Math.max(30, err.retryAfter ?? 30)) * 1000;
        }
      }
    }
    if (last && !(last instanceof UpstreamHttpError && last.status === 429)) throw last;
    const busy = new HttpError(503, 'Plane data is busy right now. Try again shortly.');
    busy.wait = Math.max(5, Math.ceil((Math.min(...feeds.map((f) => Math.max(f.closed, f.next))) - now()) / 1000));
    throw busy;
  };
}

/** The Durable Object behind every Worker instance: one place in the world that fetches planes. */
export class PlaneHub {
  constructor(state, env) {
    this.hub = createPlaneHub({ load: planeLoader({ env, fetchImpl: (...args) => fetch(...args) }) });
  }

  async fetch(request) {
    const q = new URL(request.url).searchParams;
    try {
      return Response.json({ ac: await this.hub.near(Number(q.get('lat')), Number(q.get('lon')), Number(q.get('nm'))) });
    } catch (err) {
      return planesError(err);
    }
  }
}

export function createWorker(deps = {}) {
  const now = deps.now || Date.now;
  const fetchImpl = deps.fetchImpl || ((...args) => fetch(...args));
  const cache = deps.cache || createCache({ cacheApi: deps.cacheApi, now });
  const geocodeLimiter = deps.geocodeLimiter || createMemoryLimiter({
    limit: deps.geocodeLimit ?? GEOCODE_LIMIT_PER_MINUTE,
    windowMs: 60_000,
    now,
  });
  const nominatimSpacer = deps.spacer || createSpacer({ now, sleep: deps.sleep });
  // Without the shared hub (tests, local copies) each Worker instance keeps its own.
  let ownHub = null;

  async function handlePlanes(url, env, ctx) {
    const { lat, lon, nm } = parsePlanesParams(url.searchParams);
    try {
      const result = await cache.getOrFetch(`planes:${lat},${lon},${nm}`, {
        ttlMs: TTL.planes,
        staleMs: STALE.planes,
        waitUntil: ctx && ctx.waitUntil ? (p) => ctx.waitUntil(p) : undefined,
        producer: async () => {
          if (!env || !env.PLANE_HUB) {
            ownHub ||= createPlaneHub({ now, load: planeLoader({ env, fetchImpl, now, sleep: deps.sleep }) });
            return { ac: await ownHub.near(lat, lon, nm) };
          }
          const res = await env.PLANE_HUB.get(env.PLANE_HUB.idFromName('planes')).fetch(`https://hub.invalid/?lat=${lat}&lon=${lon}&nm=${nm}`);
          const body = await res.json();
          if (!res.ok) {
            const wait = res.headers.get('Retry-After');
            throw new HttpError(res.status, body.error, wait ? { 'Retry-After': wait } : {});
          }
          return body;
        },
      });
      return jsonResponse(result.value, 200, { 'X-Relay-Cache': result.state });
    } catch (err) {
      return planesError(err);
    }
  }

  async function handleScores(url, env, ctx) {
    const { sport, date } = parseScoresParams(url.searchParams);
    const cfg = SCORE_SPORTS[sport];
    const cacheKey = !date ? `scores:${sport}` : `scores:${sport}:${date}`;
    const waitUntil = ctx && ctx.waitUntil ? (p) => ctx.waitUntil(p) : undefined;
    try {
      const result = await cache.getOrFetch(cacheKey, {
        ttlMs: scoresTtl(sport, date, now()),
        staleMs: STALE.scores,
        waitUntil,
        producer: async () => {
          let upstream;
          if (cfg.field) {
            upstream = `${ESPN_BASE}${cfg.path}/scoreboard`;
          } else {
            const params = new URLSearchParams({ dates: date, ...cfg.extra });
            upstream = `${ESPN_BASE}${cfg.path}/scoreboard?${params.toString()}`;
          }
          const raw = await fetchJson(upstream, { env, fetchImpl });
          try {
            return trimEspn(raw, sport);
          } catch {
            throw new UpstreamFormatError();
          }
        },
      });
      const headers = { 'X-Relay-Cache': result.state };
      if (result.state === 'stale') headers['X-Relay-Stale'] = 'true';
      return jsonResponse(result.value, 200, headers);
    } catch (err) {
      if (err instanceof HttpError) return errorResponse(err);
      if (err instanceof UpstreamTimeoutError) {
        return jsonResponse({ error: 'Scores timed out. Try again shortly.' }, 504);
      }
      return jsonResponse({ error: 'Scores are not available right now.' }, 502);
    }
  }

  async function handleTeams(url, env, ctx) {
    const { sport } = parseTeamsParams(url.searchParams);
    const cacheKey = `teams:${sport}`;
    const waitUntil = ctx && ctx.waitUntil ? (p) => ctx.waitUntil(p) : undefined;
    try {
      const result = await cache.getOrFetch(cacheKey, {
        ttlMs: TTL.teams,
        staleMs: STALE.teams,
        waitUntil,
        producer: async () => {
          const upstream = `${ESPN_BASE}${TEAM_SPORTS[sport]}/teams?limit=1000`;
          const raw = await fetchJson(upstream, { env, fetchImpl });
          try {
            return trimTeams(raw);
          } catch {
            throw new UpstreamFormatError();
          }
        },
      });
      const headers = { 'X-Relay-Cache': result.state };
      if (result.state === 'stale') headers['X-Relay-Stale'] = 'true';
      return jsonResponse(result.value, 200, headers);
    } catch (err) {
      if (err instanceof HttpError) return errorResponse(err);
      if (err instanceof UpstreamTimeoutError) {
        return jsonResponse({ error: 'Teams timed out. Try again shortly.' }, 504);
      }
      return jsonResponse({ error: 'Teams are not available right now.' }, 502);
    }
  }

  async function handleNews(url, env, ctx) {
    const { feed, place } = parseNewsParams(url.searchParams);
    try {
      const result = await cache.getOrFetch(`news:${feed}:${place.toLowerCase()}`, {
        ttlMs: TTL.news,
        staleMs: STALE.news,
        waitUntil: ctx && ctx.waitUntil ? (p) => ctx.waitUntil(p) : undefined,
        producer: async () => {
          const upstream = NEWS_FEEDS[feed] + (feed === 'local' ? encodeURIComponent(`${place} when:1d`) : '');
          const xml = await fetchText(upstream, { env, fetchImpl, accept: 'application/rss+xml, application/xml, text/xml' });
          try {
            return trimNews(xml);
          } catch {
            throw new UpstreamFormatError();
          }
        },
      });
      return jsonResponse(result.value, 200, { 'X-Relay-Cache': result.state });
    } catch (err) {
      if (err instanceof HttpError) return errorResponse(err);
      return jsonResponse({ error: 'News is not available right now.' }, err instanceof UpstreamTimeoutError ? 504 : 502);
    }
  }

  async function handleGeocode(request, env) {
    const contentType = request.headers.get('content-type') || '';
    if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
      throw new HttpError(415, 'Send the address as JSON with Content-Type: application/json.');
    }
    const declared = request.headers.get('content-length');
    if (declared !== null) {
      if (!/^\d+$/.test(declared.trim()) || Number(declared) > MAX_GEOCODE_BODY) {
        throw new HttpError(413, 'That request is too large.');
      }
    }
    const text = await request.text();
    if (new TextEncoder().encode(text).length > MAX_GEOCODE_BODY) {
      throw new HttpError(413, 'That request is too large.');
    }
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw new HttpError(400, 'Send valid JSON.');
    }
    const q = validateGeocodeBody(body);

    const ip = request.headers.get('cf-connecting-ip') || 'local';
    const clientKey = await hashKey(`geocode-ip:${ip}`);

    if (env && env.GEOCODE_LIMITER && typeof env.GEOCODE_LIMITER.limit === 'function') {
      try {
        const { success } = await env.GEOCODE_LIMITER.limit({ key: clientKey });
        if (!success) {
          throw new HttpError(429, 'Too many address lookups. Wait a minute and try again.', {
            'Retry-After': '60',
          });
        }
      } catch (err) {
        if (err instanceof HttpError) throw err;
        // If the binding is unavailable, the local limiter still applies.
      }
    }
    const verdict = geocodeLimiter(clientKey);
    if (!verdict.ok) {
      throw new HttpError(429, 'Too many address lookups. Wait a minute and try again.', {
        'Retry-After': String(verdict.retryAfter),
      });
    }

    // The cache key is a hash, so the address text is not readable in the cache.
    const queryKey = await hashKey(`geocode-q:${q.toLowerCase().normalize('NFKC')}`);
    try {
      const result = await cache.getOrFetch(`geocode:${queryKey}`, {
        ttlMs: TTL.geocode,
        staleMs: STALE.geocode,
        producer: () => lookupAddress(q, { env, fetchImpl, spacer: nominatimSpacer }),
      });
      return jsonResponse(result.value, 200, { 'X-Relay-Cache': result.state });
    } catch (err) {
      if (err instanceof HttpError) return errorResponse(err);
      if (err instanceof UpstreamTimeoutError) {
        return jsonResponse({ error: 'Address lookup timed out. Try again shortly.' }, 504);
      }
      return jsonResponse({ error: 'Address lookup is not available right now.' }, 502);
    }
  }

  async function route(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS' && path.startsWith('/v1/')) {
      return new Response(null, { status: 204, headers: { ...CORS_HEADERS } });
    }

    if (path === '/v1/planes') {
      if (request.method !== 'GET') return jsonResponse({ error: 'Method not allowed.' }, 405, { Allow: 'GET, OPTIONS' });
      return handlePlanes(url, env, ctx);
    }
    if (path === '/v1/scores') {
      if (request.method !== 'GET') return jsonResponse({ error: 'Method not allowed.' }, 405, { Allow: 'GET, OPTIONS' });
      return handleScores(url, env, ctx);
    }
    if (path === '/v1/teams') {
      if (request.method !== 'GET') return jsonResponse({ error: 'Method not allowed.' }, 405, { Allow: 'GET, OPTIONS' });
      return handleTeams(url, env, ctx);
    }
    if (path === '/v1/news') {
      if (request.method !== 'GET') return jsonResponse({ error: 'Method not allowed.' }, 405, { Allow: 'GET, OPTIONS' });
      return handleNews(url, env, ctx);
    }
    if (path === '/v1/geocode') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...CORS_HEADERS } });
      if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405, { Allow: 'POST, OPTIONS' });
      return handleGeocode(request, env);
    }
    return jsonResponse({ error: 'Not found.' }, 404);
  }

  return async function fetchHandler(request, env = {}, ctx = {}) {
    try {
      return await route(request, env, ctx);
    } catch (err) {
      if (err instanceof HttpError) return errorResponse(err);
      return jsonResponse({ error: 'Something went wrong.' }, 500);
    }
  };
}
