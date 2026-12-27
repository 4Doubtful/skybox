import {
  ADS_BASE,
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
import { FETCH_NM, areaOf, createPlaneHub, within } from './planes.js';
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
 * Asks adsb.lol, which allows 500 requests a day for each address without a key. Cloudflare's addresses are shared
 * with other sites, so without ADSB_KEY, a secret, some requests are refused and it is worth asking again soon.
 */
export function planeLoader({ env, fetchImpl, onRejected, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  // Pasted keys pick up spaces, quotes or the header name.
  let key = String((env && env.ADSB_KEY) || '').replace(/^\s*x-api-key\s*:/i, '').replace(/[\s"'`]/g, '');
  return async (lat, lon, nm) => {
    let left = null;
    let reset = null;
    const ask = () => fetchJson(`${ADS_BASE}/v2/point/${lat}/${lon}/${nm}`, {
      fetchImpl,
      extraHeaders: key ? { 'x-api-key': key } : {},
      onHeaders: (h) => {
        const n = (k) => (/^\d+$/.test(h.get(k) || '') ? Number(h.get(k)) : null);
        if (key) { left = n('x-ratelimit-remaining'); reset = n('x-ratelimit-reset'); }
      },
    });
    const refused = (err) => err instanceof UpstreamHttpError && err.status === 429;
    let raw;
    try {
      raw = await ask().catch(async (err) => {
        if (key && err instanceof UpstreamHttpError && (err.status === 401 || err.status === 403)) {
          console.warn(`ADSB_KEY was rejected (${err.status}): ${String(err.detail || '').replaceAll(key, '[key]')}`);
          if (onRejected) onRejected();
          key = '';
          return ask();
        }
        if (key || !refused(err)) throw err;
        await sleep(400);
        return ask();
      });
    } catch (err) {
      if (!refused(err)) throw err;
      const wait = key ? Math.min(3600, Math.max(30, err.retryAfter ?? 60)) : 3;
      throw Object.assign(new HttpError(503, 'Plane data is busy right now. Try again shortly.', { 'Retry-After': String(wait) }), { wait });
    }
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.ac)) throw new UpstreamFormatError();
    return { ac: trimPlanes(raw.ac), left, reset };
  };
}

// The last good answer for each area, shared by every data centre. It covers for refusals; planes are moved along by its age.
const COPY_MAX_AGE = 240_000;
const hubFor = (env) => env && env.PLANE_HUB && env.PLANE_HUB.get(env.PLANE_HUB.idFromName('copies'));
const copyUrl = (key) => `https://hub.invalid/copy?area=${encodeURIComponent(key)}`;

async function sharedCopy(env, key) {
  try {
    const hub = hubFor(env);
    const copy = hub ? await (await hub.fetch(copyUrl(key))).json() : null;
    return copy && Array.isArray(copy.ac) && typeof copy.at === 'number' ? copy : null;
  } catch {
    return null; // the copy is only a help, never a reason to fail
  }
}

async function shareCopy(env, key, copy) {
  try {
    const hub = hubFor(env);
    if (hub) await hub.fetch(copyUrl(key), { method: 'PUT', body: JSON.stringify(copy) });
  } catch {
    // Next time.
  }
}

/** The Durable Object behind every Worker instance: one place in the world that fetches planes. */
export class PlaneHub {
  constructor(state, env) {
    this.storage = state.storage;
    this.reset = () => { this.hub = createPlaneHub({ load: planeLoader({ env, fetchImpl: (...args) => fetch(...args), onRejected: () => { this.rejected = Date.now(); } }) }); };
    this.reset();
  }

  async fetch(request) {
    const url = new URL(request.url);
    const q = url.searchParams;
    if (url.pathname === '/copy') {
      if (request.method !== 'PUT') return Response.json((await this.storage.get(q.get('area'))) ?? null);
      await this.storage.put(q.get('area'), await request.json());
      return new Response(null, { status: 204 });
    }
    // A refused key is no use here: the worker goes back to asking from each data centre, and the key is tried again later.
    if (this.rejected && Date.now() - this.rejected < 600_000) return new Response(null, { status: 424 });
    if (this.rejected) { this.rejected = 0; this.reset(); }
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
  // With a key, one shared object paces every request. Without one, each data centre keeps its own copy of an area.
  async function handlePlanes(url, env, ctx) {
    const { lat, lon, nm } = parsePlanesParams(url.searchParams);
    try {
      if (env && env.ADSB_KEY && env.PLANE_HUB) {
        const res = await env.PLANE_HUB.get(env.PLANE_HUB.idFromName('planes')).fetch(`https://hub.invalid/?lat=${lat}&lon=${lon}&nm=${nm}`);
        if (res.status !== 424) {
          const wait = res.headers.get('Retry-After');
          return jsonResponse(await res.json(), res.status, wait ? { 'Retry-After': wait } : {});
        }
      }
      const area = areaOf(lat, lon);
      const load = planeLoader({ env: env && env.PLANE_HUB ? null : env, fetchImpl, sleep: deps.sleep });
      const result = await cache.getOrFetch(`area:${area.key}`, {
        ttlMs: TTL.planes,
        staleMs: STALE.planes,
        waitUntil: ctx && ctx.waitUntil ? (p) => ctx.waitUntil(p) : undefined,
        producer: async () => {
          const copy = await sharedCopy(env, area.key);
          if (copy && now() - copy.at < TTL.planes) return copy;
          try {
            const fresh = { ac: (await load(area.lat, area.lon, FETCH_NM)).ac, at: now() };
            const saved = shareCopy(env, area.key, fresh);
            if (ctx && ctx.waitUntil) ctx.waitUntil(saved); else await saved;
            return fresh;
          } catch (err) {
            if (copy && now() - copy.at < COPY_MAX_AGE) return copy;
            throw err;
          }
        },
      });
      const { ac, at } = result.value;
      return jsonResponse({ ac: within(ac, (now() - at) / 1000, lat, lon, nm) }, 200, { 'X-Relay-Cache': result.state });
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
      const result = await cache.getOrFetch(`place:${queryKey}`, {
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
