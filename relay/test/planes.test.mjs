import test from 'node:test';
import assert from 'node:assert/strict';
import { areaOf, createPlaneHub, nmBetween } from '../src/planes.js';

test('every spot on earth has its 90 nm inside its area circle', () => {
  let worst = 0;
  for (let i = 0; i < 60000; i++) {
    const lat = Math.random() * 180 - 90, lon = Math.random() * 360 - 180, a = areaOf(lat, lon);
    worst = Math.max(worst, nmBetween(lat, lon, a.lat, a.lon));
  }
  for (const [lat, lon] of [[90, 0], [-90, 180], [0, 180], [0, -180], [89.99, 179.99]]) worst = Math.max(worst, nmBetween(lat, lon, areaOf(lat, lon).lat, areaOf(lat, lon).lon));
  assert.ok(worst + 90 <= 250, `farthest ${worst}`);
});

const crowd = async (spots, minutes, quota) => {
  let t = 1e12, used = 0, refused = 0, asks = 0;
  const day = t + 86400e3;
  const hub = createPlaneHub({
    now: () => t,
    load: async (lat, lon) => { used++; if (quota && used > quota) throw Object.assign(new Error('over'), { wait: 60 }); return { ac: [{ hex: 'a', lat, lon, gs: 0, alt_baro: 9000 }], left: quota ? quota - used : null, reset: quota ? (day - t) / 1000 : null }; },
  });
  for (let m = 0; m < minutes; m++) {
    for (let s = 0; s < 4; s++) { t += 15e3; await Promise.all(spots.filter((_, i) => i % 4 === s).map(([a, b]) => { asks++; return hub.near(a, b, 30).catch(() => { refused++; }); })); }
  }
  return { used, refused, asks };
};

test('a thousand boards in one city cost about one request a minute', async () => {
  const spots = Array.from({ length: 1000 }, () => [33.2 + Math.random() * .8, -84.9 + Math.random() * .8]);
  const areas = new Set(spots.map(([a, b]) => areaOf(a, b).key)).size; // a city can sit on a line between two
  const r = await crowd(spots, 30);
  assert.ok(r.used <= 41 * areas, `used ${r.used} for ${areas}`); // refreshed every 45 to 60 seconds
  assert.equal(r.refused, 0);
});

test('with a key, a full day of busy areas stays inside the quota', async () => {
  const cities = [[33.7, -84.4], [40.6, -73.8], [41.9, -87.9], [34, -118.4], [32.9, -97], [47.4, -122.3], [25.8, -80.3], [39.9, -104.7]];
  const r = await crowd(cities, 1440, 6000);
  assert.ok(r.used <= 6000, `used ${r.used}`);
  assert.equal(r.refused, 0);
});

test('planes fly on between refreshes and simultaneous visitors share one request', async () => {
  let t = 1e12, n = 0;
  const hub = createPlaneHub({ now: () => t, load: async () => { n++; await null; return { ac: [{ hex: 'a', lat: 40, lon: -75, gs: 480, track: 90, alt_baro: 30000 }] }; } });
  const all = await Promise.all(Array.from({ length: 50 }, () => hub.near(40, -75, 30)));
  assert.equal(n, 1);
  assert.equal(all[49][0].lon, -75);
  t += 30_000; // 480 knots for 30 seconds is 4 nautical miles
  const [p] = await hub.near(40, -75, 30);
  assert.ok(Math.abs(nmBetween(40, -75, p.lat, p.lon) - 4) < .05 && p.lon > -75);
  assert.equal(n, 1);
});
