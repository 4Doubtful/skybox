import test from 'node:test';
import assert from 'node:assert/strict';
import '../../web/design.js';
import '../../web/engine.js';

const E = globalThis.BoardEngine;

const cfg = { lat: 40, lon: -75, tz: 'America/New_York', radius_mi: 20, sports: [], teams: [], news: [], night_start: 0, night_end: 23, design: { v: 2, pages: ['planes', 'radar'], radarMi: 50 } };
const fly = (o) => ({ hex: 'a', flight: 'DAL12', t: 'A319', lat: 40, lon: -75, gs: 300, track: 90, alt_baro: 9000, seen_pos: 1, ...o });

function board(ac, refuse = 0) {
  let t = 1798340000, asked = 0;
  const timers = [];
  const e = E.start(cfg, {
    relay: 'https://x', preview: true, document: null, now: () => t,
    fetch: async (u) => { if (!u.includes('/v1/planes')) throw new Error('no'); asked++; return asked <= refuse ? new Response('{"error":"busy"}', { status: 503 }) : new Response(JSON.stringify({ ac })); },
    setTimeout: (f, ms) => { const x = { f, at: t + ms / 1000 }; timers.push(x); return x; },
    clearTimeout: (x) => { const i = timers.indexOf(x); if (i >= 0) timers.splice(i, 1); },
  });
  const settle = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r)); };
  const run = async (s) => { await settle(); for (let i = 0; i < s; i++) { t++; for (const x of timers.filter((x) => x.at <= t)) { timers.splice(timers.indexOf(x), 1); x.f(); } await settle(); } };
  return { e, run, asked: () => asked };
}

test('a preview asks once, flies planes on, and ends after five minutes', async () => {
  const b = board([fly(), fly({ hex: 'b', flight: 'UAL7', alt_baro: 2000, baro_rate: -1500, gs: 140 })]);
  await b.run(1);
  let s = b.e.snapshot();
  assert.equal(s.night, false, 'the night clock never hides a preview');
  assert.equal(s.radar.dots.length, 2);
  await b.run(121);
  s = b.e.snapshot();
  assert.equal(s.radar.dots.length, 1, 'the one coming in to land is gone');
  assert.ok(Math.abs(s.radar.dots[0][0] - 11.5) < 0.6, `300 knots for two minutes is 11.5 miles, got ${s.radar.dots[0][0]}`);
  assert.ok(s.preview.left > 170 && s.preview.left < 185);
  await b.run(200);
  assert.equal(b.e.snapshot().preview.left, 0);
  assert.equal(b.asked(), 1);
  b.e.stop();
});

test('a refused preview tries again quickly, then gives up', async () => {
  const lucky = board([fly()], 3);
  await lucky.run(12);
  assert.equal(lucky.e.snapshot().radar.dots.length, 1);
  assert.equal(lucky.asked(), 4);
  const unlucky = board([], 99);
  await unlucky.run(20);
  assert.equal(unlucky.e.snapshot().preview.failed, true);
  lucky.e.stop(); unlucky.e.stop();
});

test('a quiet sky still lists its closest planes, on a wider radar', async () => {
  const b = board([fly({ lat: 40.9, gs: 0 }), fly({ hex: 'b', flight: 'UAL7', lat: 41.1, gs: 0 })]);
  await b.run(1);
  const s = b.e.snapshot();
  assert.equal(s.planes.length, 2, 'both are more than 60 miles away');
  assert.equal(s.radar.mi, 100);
  assert.equal(s.radar.dots.length, 2);
  b.e.stop();
});
