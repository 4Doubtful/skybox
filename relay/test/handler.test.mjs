import test from 'node:test';
import { looksAmerican } from '../src/geocode.js';
import assert from 'node:assert/strict';
import { createMemoryLimiter, createSpacer, hashKey } from '../src/limits.js';
import { createWorker } from '../src/handlers.js';
import { PlaneHub, planeLoader } from '../src/handlers.js';
import { fixture, jsonResponse } from './helpers.mjs';
import { PLANE_FIELDS } from '../src/trim.js';

const NOW = Date.UTC(2026, 11, 23, 12, 0, 0); // 2026-12-23 12:00 UTC

function setup(routes, overrides = {}) {
  let t = overrides.now ?? NOW;
  const calls = [];
  const sleeps = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, init });
    const match = routes(new URL(url), init);
    if (typeof match === 'function') return match(url, init);
    if (match instanceof Error) throw match;
    if (match instanceof Response) return match;
    return jsonResponse(match ?? { error: 'unexpected route' }, match === undefined ? 599 : 200);
  };
  const worker = createWorker({
    fetchImpl,
    now: () => t,
    cacheApi: null,
    sleep: async (ms) => { sleeps.push(ms); },
    ...overrides.worker,
  });
  return {
    calls,
    sleeps,
    worker,
    advance(ms) { t += ms; },
    get now() { return t; },
  };
}

function req(path, options = {}) {
  return new Request(`https://relay.test${path}`, options);
}

const planesRoute = (url) => {
  if (url.hostname === 'api.adsb.lol') return fixture('adsb_jfk.json');
  return undefined;
};

test('planes: trims, rounds, sets UA and shares one area between neighbours', async () => {
  const h = setup(planesRoute);
  const res = await h.worker(req('/v1/planes?lat=40.641&lon=-73.781&nm=12'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(res.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-relay-cache'), 'miss');
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ['ac']);
  assert.ok(body.ac.length > 0);
  for (const p of body.ac) {
    for (const key of Object.keys(p)) assert.ok(PLANE_FIELDS.includes(key), key);
    assert.equal(p.lat, Math.round(p.lat * 1e4) / 1e4);
    assert.equal(p.lon, Math.round(p.lon * 1e4) / 1e4);
  }

  assert.equal(h.calls.length, 1);
  assert.match(h.calls[0].url, /^https:\/\/api\.adsb\.lol\/v2\/point\/[\d.-]+\/[\d.-]+\/250$/, 'one wide area, not the visitor\'s spot');
  assert.match(h.calls[0].init.headers['User-Agent'], /skybox-relay\/1\.0 \(\+https:\/\/github\.com\/4Doubtful\/skybox\)/);
  assert.equal(h.calls[0].init.redirect, 'manual');
  assert.ok(h.calls[0].init.signal);

  // Same rounded point, within 10 seconds: cache hit, no upstream call.
  const again = await h.worker(req('/v1/planes?lat=40.64&lon=-73.78&nm=12'));
  assert.equal(again.status, 200);
  assert.equal(again.headers.get('x-relay-cache'), 'hit');
  assert.equal(h.calls.length, 1);

  // Another spot in the same area costs nothing more.
  h.advance(50_000);
  const near = await h.worker(req('/v1/planes?lat=40.9&lon=-73.5&nm=20'));
  assert.equal(near.headers.get('x-relay-cache'), 'hit');
  assert.equal(h.calls.length, 1);
  h.advance(11_000);
  await h.worker(req('/v1/planes?lat=40.64&lon=-73.78&nm=12'));
  assert.equal(h.calls.length, 2, 'fetched again after a minute');
});

test('planes: bad input is rejected without calling upstream', async () => {
  const h = setup(planesRoute);
  for (const query of [
    'lat=91&lon=-73.78&nm=12',
    'lat=40.64&lon=-73.78&nm=99',
    'lat=40.64&lon=-73.78',
    'lat=abc&lon=-73.78&nm=12',
    'lat=40.64&lon=-73.78&nm=12&x=1',
  ]) {
    const res = await h.worker(req(`/v1/planes?${query}`));
    assert.equal(res.status, 400, query);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    const body = await res.json();
    assert.equal(typeof body.error, 'string');
    assert.equal(Object.keys(body).length, 1);
  }
  assert.equal(h.calls.length, 0);
  assert.equal((await h.worker(req('/v1/planes?lat=40.64&lon=-73.78&nm=12', { method: 'POST' }))).status, 405);
});

test('planes: upstream failure never serves stale aircraft as live', async () => {
  let fail = false;
  const h = setup((url) => {
    if (!/adsb/.test(url.hostname)) return undefined;
    if (fail) return new Response('down', { status: 500 });
    return fixture('adsb_jfk.json');
  });
  assert.equal((await h.worker(req('/v1/planes?lat=40.64&lon=-73.78&nm=12'))).status, 200);
  fail = true;
  h.advance(61_000);
  assert.equal((await h.worker(req('/v1/planes?lat=40.64&lon=-73.78&nm=12'))).status, 200, 'one missed refresh does not blank the board');
  h.advance(125_000);
  const res = await h.worker(req('/v1/planes?lat=40.64&lon=-73.78&nm=12'));
  assert.equal(res.status, 502, 'three minutes is too old to show');
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ['error']);
  assert.equal(res.headers.get('x-relay-stale'), null);

  // A timeout is reported as 504.
  const timeout = setup(() => Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
  const timed = await timeout.worker(req('/v1/planes?lat=40.64&lon=-73.78&nm=12'));
  assert.equal(timed.status, 504);
  assert.equal(typeof (await timed.json()).error, 'string');
});

test('planes: a refusal is asked again without a key, not with one', async () => {
  for (const [env, status, calls] of [[{}, 200, 2], [{ ADSB_KEY: 'k' }, 503, 1]]) {
    const sent = [];
    const worker = createWorker({
      now: () => NOW, cacheApi: null, sleep: async () => {},
      fetchImpl: async (u, init) => { sent.push(init.headers['x-api-key']); return sent.length === 1 ? new Response('slow down', { status: 429 }) : jsonResponse({ ac: [] }); },
    });
    const res = await worker(req('/v1/planes?lat=40.64&lon=-73.78&nm=12'), env);
    assert.equal(res.status, status);
    assert.equal(sent.length, calls);
    assert.equal(sent[0], env.ADSB_KEY);
  }
});

test('scores: ESPN URL, trimming, 30-second today cache and longer future cache', async () => {
  const h = setup((url) => {
    if (url.hostname !== 'site.api.espn.com') return undefined;
    if (url.pathname.includes('college-football/scoreboard')) return fixture('espn_cfb.json');
    if (url.pathname.includes('football/nfl/scoreboard')) return fixture('espn_nfl.json');
    if (url.pathname.includes('baseball/mlb/scoreboard')) return fixture('espn_mlb.json');
    if (url.pathname.includes('golf/pga/scoreboard')) return fixture('espn_golf.json');
    return undefined;
  });

  const cfb = await h.worker(req('/v1/scores?sport=cfb&date=20261223'));
  assert.equal(cfb.status, 200);
  assert.equal(cfb.headers.get('x-relay-cache'), 'miss');
  const body = await cfb.json();
  assert.deepEqual(Object.keys(body), ['events']);
  assert.equal(body.events.length, 3);
  assert.ok(!Object.hasOwn(body.events[0], 'uid'));
  assert.ok(!Object.hasOwn(body.events[0].competitions[0], 'id'));
  assert.equal(h.calls[0].url, 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?dates=20261223&groups=80&limit=200');

  // Wrong sport routing check: nfl URL has no groups/limit.
  const nfl = await h.worker(req('/v1/scores?sport=nfl&date=20261223'));
  assert.equal(nfl.status, 200);
  assert.equal(h.calls[1].url, 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=20261223');

  // Today: cached at 29s, refreshed at 31s.
  h.advance(29_000);
  assert.equal((await h.worker(req('/v1/scores?sport=cfb&date=20261223'))).headers.get('x-relay-cache'), 'hit');
  assert.equal(h.calls.length, 2);
  h.advance(2000);
  const refreshed = await h.worker(req('/v1/scores?sport=cfb&date=20261223'));
  assert.equal(refreshed.headers.get('x-relay-cache'), 'miss');
  assert.equal(h.calls.length, 3);

  // Future date: longer cache (10 minutes) and still a normal ESPN date URL.
  const future = await h.worker(req('/v1/scores?sport=mlb&date=20270105'));
  assert.equal(future.status, 200);
  assert.equal(h.calls.length, 4);
  h.advance(31_000);
  assert.equal((await h.worker(req('/v1/scores?sport=mlb&date=20270105'))).headers.get('x-relay-cache'), 'hit');
  h.advance(570_000);
  assert.equal((await h.worker(req('/v1/scores?sport=mlb&date=20270105'))).headers.get('x-relay-cache'), 'miss');
  assert.equal(h.calls.length, 5);

  // Golf ignores the date and calls the pga scoreboard without dates.
  const golf = await h.worker(req('/v1/scores?sport=golf'));
  assert.equal(golf.status, 200);
  assert.equal(h.calls[5].url, 'https://site.api.espn.com/apis/site/v2/sports/golf/pga/scoreboard');
  const golfBody = await golf.json();
  assert.equal(golfBody.events[0].name, fixture('espn_golf.json').events[0].name);

  // Bad inputs never reach upstream.
  for (const q of ['sport=cfb', 'sport=cfb&date=20260230', 'sport=xyz&date=20261223', 'sport=nfl&date=20261223&foo=1']) {
    assert.equal((await h.worker(req(`/v1/scores?${q}`))).status, 400, q);
  }
  const before = h.calls.length;
  assert.equal((await h.worker(req('/v1/scores?sport=cfb&date=20261223', { method: 'POST' }))).status, 405);
  assert.equal(h.calls.length, before);
});

test('scores: a stale copy may be served with an explicit header, otherwise 502', async () => {
  let fail = false;
  const h = setup((url) => {
    if (url.hostname !== 'site.api.espn.com') return undefined;
    if (fail) return new Response('down', { status: 503 });
    return fixture('espn_nfl.json');
  });
  assert.equal((await h.worker(req('/v1/scores?sport=nfl&date=20261223'))).status, 200);
  h.advance(31_000);
  fail = true;
  const res = await h.worker(req('/v1/scores?sport=nfl&date=20261223'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-relay-cache'), 'stale');
  assert.equal(res.headers.get('x-relay-stale'), 'true');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.equal(body.events.length, 3);

  // Beyond the 10-minute stale window it fails instead.
  h.advance(10 * 60_000 + 1000);
  const gone = await h.worker(req('/v1/scores?sport=nfl&date=20261223'));
  assert.equal(gone.status, 502);
  assert.equal(typeof (await gone.json()).error, 'string');
});

test('teams: sorted names, one-day cache and stale fallback', async () => {
  let fail = false;
  const h = setup((url) => {
    if (url.hostname !== 'site.api.espn.com') return undefined;
    if (fail) return new Response('down', { status: 500 });
    if (url.pathname.includes('college-football/teams')) return fixture('espn_teams_cfb.json');
    if (url.pathname.includes('football/nfl/teams')) return fixture('espn_teams_nfl.json');
    if (url.pathname.includes('baseball/mlb/teams')) return fixture('espn_teams_mlb.json');
    return undefined;
  });
  const res = await h.worker(req('/v1/teams?sport=nfl'));
  assert.equal(res.status, 200);
  assert.equal(h.calls[0].url, 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=1000');
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ['teams']);
  assert.equal(body.teams.length, 8);
  assert.deepEqual(body.teams, [...body.teams].sort());

  h.advance(23 * 3600_000);
  assert.equal((await h.worker(req('/v1/teams?sport=nfl'))).headers.get('x-relay-cache'), 'hit');
  h.advance(3600_000 + 1000);
  fail = true;
  const stale = await h.worker(req('/v1/teams?sport=nfl'));
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get('x-relay-stale'), 'true');

  for (const q of ['', 'sport=golf', 'sport=nfl&x=1']) {
    assert.equal((await h.worker(req(`/v1/teams?${q}`))).status, 400, q);
  }
});

test('geocode: Census first, Nominatim fallback, 3 decimals, POST only, preflight', async () => {
  const queries = [];
  const h = setup((url) => {
    if (url.hostname === 'geocoding.geo.census.gov') {
      queries.push('census');
      return fixture('census_empty.json');
    }
    if (url.hostname === 'nominatim.openstreetmap.org') {
      queries.push('nominatim');
      return fixture('nominatim.json');
    }
    return undefined;
  });

  const pre = await h.worker(req('/v1/geocode', { method: 'OPTIONS' }));
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), '*');
  assert.match(pre.headers.get('access-control-allow-methods'), /POST/);
  assert.match(pre.headers.get('access-control-allow-headers'), /Content-Type/);

  const res = await h.worker(req('/v1/geocode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
    body: JSON.stringify({ q: 'JFK Airport, Queens, NY' }),
  }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ['lat', 'lon', 'label']);
  assert.equal(body.lat, 40.643);
  assert.equal(body.lon, -73.779);
  assert.match(body.label, /John/);
  assert.deepEqual(queries, ['census', 'nominatim']);
  assert.ok(h.calls[0].url.startsWith('https://geocoding.geo.census.gov/'));
  assert.ok(h.calls[1].url.startsWith('https://nominatim.openstreetmap.org/search?'));
  for (const call of h.calls) {
    assert.equal(call.init.headers['User-Agent'], 'skybox-relay/1.0 (+https://github.com/4Doubtful/skybox)');
  }

  // Same query in different case/spacing is a cache hit and makes no upstream call.
  const again = await h.worker(req('/v1/geocode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
    body: JSON.stringify({ q: '  jfk airport,   queens, ny ' }),
  }));
  assert.equal(again.status, 200);
  assert.equal(again.headers.get('x-relay-cache'), 'hit');
  assert.equal(h.calls.length, 2);
  assert.deepEqual(await again.json(), body);
});

test('geocode: Census hit avoids Nominatim and rounds to three decimals', async () => {
  const h = setup((url) => {
    if (url.hostname === 'geocoding.geo.census.gov') return fixture('census_match.json');
    if (url.hostname === 'nominatim.openstreetmap.org') return fixture('nominatim.json');
    return undefined;
  });
  const res = await h.worker(req('/v1/geocode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: '1600 Pennsylvania Ave NW, Washington, DC 20500' }),
  }));
  assert.equal(res.status, 200);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].url.split('?')[0], 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress');
  assert.deepEqual(await res.json(), {
    lat: 38.899,
    lon: -77.035,
    label: '1600 PENNSYLVANIA AVE NW, WASHINGTON, DC, 20500',
  });
});

test('geocode: a Census failure still falls back to Nominatim', async () => {
  const h = setup((url) => {
    if (url.hostname === 'geocoding.geo.census.gov') return new Response('down', { status: 500 });
    if (url.hostname === 'nominatim.openstreetmap.org') return fixture('nominatim.json');
    return undefined;
  });
  const res = await h.worker(req('/v1/geocode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: 'JFK Airport, Queens, NY' }),
  }));
  assert.equal(res.status, 200);
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[1].url.includes('nominatim.openstreetmap.org'), true);
});

test('geocode: validation, size limit, content type and rate limits', async () => {
  const h = setup(() => fixture('nominatim.json'), { worker: { geocodeLimit: 2 } });
  const post = (body, headers = {}) => h.worker(req('/v1/geocode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }));

  assert.equal((await post({ q: 'JFK Airport, Queens, NY' }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post('{not json')).status, 400);
  assert.equal((await post({ q: '' })).status, 400);
  assert.equal((await post({ q: '1 Road', extra: true })).status, 400);
  assert.equal((await post({ q: 'a'.repeat(5000) })).status, 413);
  assert.equal((await post({ q: '1 Road', pad: 'x'.repeat(5000) }, { 'Content-Length': '5001' })).status, 413);
  assert.equal((await h.worker(req('/v1/geocode'))).status, 405);
  assert.equal(h.calls.length, 0);

  // Two different addresses allowed, third from the same client is refused.
  assert.equal((await post({ q: 'One Road, Queens, NY' }, { 'cf-connecting-ip': '198.51.100.1' })).status, 200);
  assert.equal((await post({ q: 'Two Road, Queens, NY' }, { 'cf-connecting-ip': '198.51.100.1' })).status, 200);
  const limited = await post({ q: 'Three Road, Queens, NY' }, { 'cf-connecting-ip': '198.51.100.1' });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  // Another client is not affected.
  assert.equal((await post({ q: 'Four Road, Queens, NY' }, { 'cf-connecting-ip': '198.51.100.2' })).status, 200);

  // The Cloudflare Rate Limiting binding is consulted when present.
  let bindingCalls = 0;
  const bindingWorker = createWorker({
    fetchImpl: async () => {
      bindingCalls += 1;
      return jsonResponse(fixture('nominatim.json'));
    },
    now: () => NOW,
    cacheApi: null,
    geocodeLimit: 100,
  });
  const limitedBinding = await bindingWorker(req('/v1/geocode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.3' },
    body: JSON.stringify({ q: 'One Road, Queens, NY' }),
  }), { GEOCODE_LIMITER: { limit: async () => ({ success: false }) } });
  assert.equal(limitedBinding.status, 429);
  assert.equal(bindingCalls, 0);
});

test('geocode: not found, upstream errors and no address in cache key', async () => {
  const missing = setup((url) => {
    if (url.hostname === 'geocoding.geo.census.gov') return fixture('census_empty.json');
    if (url.hostname === 'nominatim.openstreetmap.org') return [];
    return undefined;
  });
  const nf = await missing.worker(req('/v1/geocode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: 'Nowhere At All, ZZ' }),
  }));
  assert.equal(nf.status, 404);
  const nfBody = await nf.json();
  assert.equal(nfBody.error, 'Could not find that address. Try just the street, town and ZIP code.');

  const limitedUpstream = setup((url) => {
    if (url.hostname === 'geocoding.geo.census.gov') return fixture('census_empty.json');
    if (url.hostname === 'nominatim.openstreetmap.org') return new Response('slow down', { status: 429 });
    return undefined;
  });
  const busy = await limitedUpstream.worker(req('/v1/geocode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: 'One Road, Queens, NY' }),
  }));
  assert.equal(busy.status, 503);

  // Inspect cache keys: the address text must not appear in the key URL.
  const keys = [];
  const fakeCache = {
    async match(request) { keys.push(request.url); return undefined; },
    async put(request, response) { keys.push(request.url); await response.text(); return undefined; },
  };
  const h = createWorker({
    fetchImpl: async (url) => {
      if (url.includes('geocoding.geo.census.gov')) return jsonResponse(fixture('census_empty.json'));
      return jsonResponse(fixture('nominatim.json'));
    },
    now: () => NOW,
    cacheApi: fakeCache,
    sleep: async () => {},
  });
  const res = await h(req('/v1/geocode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: 'Secret Street 123, Queens, NY' }),
  }));
  assert.equal(res.status, 200);
  assert.ok(keys.length >= 2);
  for (const key of keys) {
    const decoded = decodeURIComponent(key).toLowerCase();
    for (const word of ['secret', 'street', 'queens']) {
      assert.equal(decoded.includes(word), false, key);
    }
  }
});

test('router: unknown paths, methods and preflight', async () => {
  const h = setup(planesRoute);
  for (const path of ['/', '/state.json', '/v1/nope', '/v1/planes/']) {
    const res = await h.worker(req(path));
    assert.equal(res.status, 404, path);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.equal(typeof (await res.json()).error, 'string');
  }
  const options = await h.worker(req('/v1/planes', { method: 'OPTIONS' }));
  assert.equal(options.status, 204);
  assert.equal(options.headers.get('access-control-allow-origin'), '*');
  assert.equal((await h.worker(req('/v1/teams?sport=nfl', { method: 'POST' }))).status, 405);
});

test('memory limiter and Nominatim spacer behave as expected', async () => {
  let t = 0;
  const allow = createMemoryLimiter({ limit: 2, windowMs: 1000, now: () => t });
  assert.equal(allow('a').ok, true);
  assert.equal(allow('a').ok, true);
  assert.equal(allow('a').ok, false);
  assert.equal(allow('b').ok, true);
  t = 1001;
  assert.equal(allow('a').ok, true);

  const sleeps = [];
  let s = 0;
  const wait = createSpacer({ minGapMs: 1000, now: () => s, sleep: async (ms) => { sleeps.push(ms); s += ms; } });
  await wait();
  s += 100;
  await wait();
  assert.deepEqual(sleeps, [900]);
  const hashA = await hashKey('same');
  const hashB = await hashKey('same');
  assert.equal(hashA, hashB);
  assert.equal(hashA.length, 64);
  assert.equal(hashA.includes('same'), false);
});

test('geocode: only US-looking addresses go to the Census first', () => {
  for (const q of ['JFK Airport, Queens, NY', '10 Main St, Springfield, Georgia 31329', '10 Main St 31329', 'Austin, TX, USA', 'albany new york']) assert.equal(looksAmerican(q), true, q);
  for (const q of ['5 Church Street, Cambridge, UK', 'Perth, WA, Australia', 'Oxford, England', 'Melbourne', '1 Rue de Rivoli, Paris, France']) assert.equal(looksAmerican(q), false, q);
});

test('planes: a refused data centre uses the copy another one got, for a few minutes', async () => {
  const kept = new Map();
  const hub = new PlaneHub({ storage: { get: async (k) => kept.get(k), put: async (k, v) => { kept.set(k, v); } } }, {});
  const env = { PLANE_HUB: { idFromName: (n) => n, get: () => ({ fetch: (u, init) => hub.fetch(new Request(u, init)) }) } };
  let t = NOW, asked = 0;
  const centre = (up) => createWorker({ now: () => t, cacheApi: null, sleep: async () => {}, fetchImpl: async () => { asked++; return up ? jsonResponse(fixture('adsb_jfk.json')) : new Response('no', { status: 429 }); } });
  const url = '/v1/planes?lat=40.64&lon=-73.78&nm=30';
  assert.equal((await centre(true)(req(url), env)).status, 200);
  assert.equal(asked, 1);
  assert.equal((await centre(false)(req(url), env)).status, 200);
  assert.equal(asked, 1, 'a copy under a minute old saves the request');
  t += 200_000;
  const res = await centre(false)(req(url), env);
  assert.equal(res.status, 200);
  assert.ok((await res.json()).ac.length > 0);
  assert.equal(asked, 3);
  t += 60_000;
  assert.equal((await centre(false)(req(url), env)).status, 503, 'too old to show');
});

test('planes: a pasted key is tidied, and a rejected one does not take the planes down', async () => {
  const sent = [];
  const load = (ok) => planeLoader({ env: { ADSB_KEY: ' "abc-123"\n' }, sleep: async () => {}, fetchImpl: async (u, init) => {
    const k = init.headers['x-api-key']; sent.push(k);
    return k && !ok ? new Response('invalid api key', { status: 401 }) : jsonResponse(fixture('adsb_jfk.json'));
  } });
  assert.ok((await load(true)(40.6, -73.8, 250)).ac.length > 0);
  assert.ok((await load(false)(40.6, -73.8, 250)).ac.length > 0);
  assert.deepEqual(sent, ['abc-123', 'abc-123', undefined]);
});

test('planes: with a refused key the worker asks from its own data centre again', async () => {
  const env = { ADSB_KEY: 'abc', PLANE_HUB: { idFromName: (n) => n, get: (n) => ({ fetch: async () => (n === 'planes' ? new Response(null, { status: 424 }) : Response.json(null)) }) } };
  const sent = [];
  const w = createWorker({ now: () => NOW, cacheApi: null, sleep: async () => {}, fetchImpl: async (u, init) => { sent.push(init.headers['x-api-key']); return jsonResponse(fixture('adsb_jfk.json')); } });
  assert.equal((await w(req('/v1/planes?lat=40.64&lon=-73.78&nm=30'), env)).status, 200);
  assert.deepEqual(sent, [undefined]);
});
