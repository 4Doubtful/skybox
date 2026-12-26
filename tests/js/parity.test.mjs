// The browser engine must agree with app.py. Both get the same made-up traffic and the relay's saved feeds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import '../../web/engine.js';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const T = globalThis.BoardEngine._test;
const load = (n) => JSON.parse(readFileSync(here('../../relay/test/fixtures/' + n + '.json'), 'utf8'));
let seed = 7;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const point = () => ({ latitude: 25 + rnd() * 24, longitude: -122 + rnd() * 52 });

function scenario(i) {
  const now = Date.UTC(2026, 11, 20 + (i % 12), (i * 5) % 24, 13) / 1000;
  const scores = {};
  for (const k of ['cfb', 'nfl', 'mlb', 'golf']) {
    scores[k] = load('espn_' + k).events.map((e) => {
      e = structuredClone(e);
      const state = pick(['pre', 'in', 'in', 'post']);
      const c = e.competitions[0];
      e.status = { period: Math.ceil(rnd() * (k === 'mlb' ? 9 : 5)), type: { state, name: pick(['STATUS_IN_PROGRESS', 'STATUS_HALFTIME', 'STATUS_END_PERIOD', 'STATUS_RAIN_DELAY']), shortDetail: pick(['Top 3rd', 'Bot 9th', 'Mid 5th']) } };
      e.date = new Date((now + (rnd() * 12 - 1) * 86400) * 1000).toISOString().slice(0, 16) + 'Z';
      e.season = { type: pick([2, 2, 3]) };
      if (k === 'golf') { c.status = { period: Math.ceil(rnd() * 4) }; e.name = pick(['Masters Tournament', 'Sony Open', 'U.S. Open']); } else {
        c.notes = pick([[], [{ headline: 'Rose Bowl' }], [{ headline: 'College Football Playoff Quarterfinal' }], [{ headline: 'World Series - Game 2' }]]);
        c.broadcasts = pick([[], [{ names: ['ESPN'] }], [{ names: ['Local'] }]]);
        for (const t of c.competitors) { t.score = String(Math.floor(rnd() * 40)); t.curatedRank = { current: pick([3, 20, 99]) }; }
      }
      return e;
    });
  }
  const names = scores.nfl.flatMap((e) => e.competitions[0].competitors.map((t) => t.team.displayName));
  const planes = load('adsb_jfk').ac.map((a) => ({ ...a, track: pick([undefined, rnd() * 360]) }));
  planes.push({ hex: 'aaa001', flight: 'N12345', t: 'ZZZZ', alt_baro: 1450, gs: 100, lat: 40.65, lon: -73.79, seen_pos: 1 });
  const routes = Object.fromEntries(planes.map((a) => [(a.flight || '').trim(), { airline: { name: 'Some Air' }, origin: { ...point(), municipality: 'Covington / Hebron' }, destination: { ...point(), municipality: 'New York (JFK)' } }]));
  return {
    now, scores, planes, routes, broken: i % 4 === 3 ? ['cfb'] : [],
    settings: { lat: 40.64, lon: -73.78, radius_mi: 8 + (i % 5), tz: pick(['America/New_York', 'America/Los_Angeles', 'Pacific/Auckland']), sports: ['cfb', 'nfl', 'mlb', 'golf'].slice(i % 3), teams: i % 2 ? [pick(names), pick(names)] : [], night_start: 23, night_end: 7 },
    route_cases: Array.from({ length: 300 }, () => [point(), point(), 25 + rnd() * 24, -122 + rnd() * 52, rnd() < .1 ? null : rnd() * 360]),
    dates: Array.from({ length: 12 }, (_, d) => new Date((now + d * 80000) * 1000).toISOString().slice(0, 16) + 'Z'),
  };
}

function python(s) {
  const r = spawnSync('python3', ['-B', here('parity.py')], { input: JSON.stringify(s), encoding: 'utf8', maxBuffer: 1e8 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

async function browser(s) {
  const fetch = async (url) => {
    const u = new URL(url), reply = (o, ok = true) => ({ ok, status: ok ? 200 : 502, json: async () => structuredClone(o) });
    if (u.pathname === '/v1/planes') return reply({ ac: s.planes });
    if (u.pathname === '/v1/scores') { const k = u.searchParams.get('sport'); return s.broken.includes(k) ? reply({ error: 'down' }, false) : reply({ events: s.scores[k] }); }
    if (u.pathname.includes('/callsign/')) return reply({ response: { flightroute: s.routes[u.pathname.split('/').pop()] } });
    if (u.pathname.includes('/aircraft/')) return reply({ response: { aircraft: { manufacturer: 'CIRRUS DESIGN' } } });
    return reply({ current: { temperature_2m: 44.5, weather_code: 45 } });
  };
  const x = T.createSession(s.settings, { relay: 'https://relay.test', fetch, now: () => s.now });
  await x.pollPlanes(); await x.pollSports(); await x.pollWeather();
  return x.snapshot();
}

test('same routes, wording and full screen state as app.py', async () => {
  for (let i = 0; i < 24; i++) {
    const s = scenario(i), py = python(s);
    s.route_cases.forEach((c, n) => assert.equal(T.routeOk(...c), py.route_ok[n], 'route ' + JSON.stringify(c)));
    s.dates.forEach((d, n) => assert.equal(T.whenText(T.parseDt(d), s.settings.tz, new Date(s.now * 1000)), py.when[n]));
    delete py.state.clock; // only the Pi can lack a clock
    delete py.state.design; // other versions keep the design in their own settings
    assert.deepEqual(await browser(s), py.state, 'scenario ' + i);
  }
});

test('the drawing list matches the files', () => {
  assert.deepEqual([...T.ART].sort(), readdirSync(here('../../web/art')).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)).sort());
});
