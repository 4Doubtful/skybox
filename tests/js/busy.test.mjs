import test from 'node:test';
import assert from 'node:assert/strict';
import '../../web/design.js';
import '../../web/engine.js';

const flush = async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setImmediate(r)); };

for (const [status, headers, wait] of [[429, {}, 600000], [503, { 'Retry-After': '120' }, 120000]]) {
  test(`a ${status} says busy, not offline, and waits longer`, async () => {
    let t = Date.UTC(2026, 11, 26, 18) / 1000, down = false;
    const timers = [];
    const e = globalThis.BoardEngine.start(
      { lat: 40.64, lon: -73.78, tz: 'America/New_York', sports: [], teams: [], news: [] },
      {
        relay: 'https://relay.test', now: () => t, document: null, clearTimeout() {},
        setTimeout(f, ms) { timers.push([f, ms]); return timers.length; },
        fetch: async (u) => String(u).includes('/v1/planes')
          ? (down ? new Response('error code: 1027', { status, headers }) : Response.json({ ac: [] }))
          : new Response('{}', { status: 500 }),
      });
    await flush();
    const next = timers.find(([, ms]) => ms === 60000 && true);
    assert.ok(next, 'planes are asked for once a minute');
    assert.equal(e.snapshot().busy, undefined);
    down = true; t += 60;
    const before = timers.length;
    for (const [f, ms] of timers.slice(0, before)) if (ms === 60000) f();
    await flush();
    assert.ok(timers.slice(before).some(([, ms]) => ms === wait), 'backs off');
    t += 300;
    assert.equal(e.snapshot().busy, true);
    assert.equal(e.snapshot().offline, false);
    e.stop();
  });
}
