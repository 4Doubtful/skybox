import test from 'node:test';
import assert from 'node:assert/strict';
import '../../web/design.js';
import '../../web/settings.js';
const N = { cfb: 'College football', nfl: 'Pro football', mlb: 'Baseball', mls: 'MLS', epl: 'Premier League' };
const T = [['Georgia Tech Yellow Jackets', ['cfb']], ['Georgia Bulldogs', ['cfb']], ['Atlanta Falcons', ['nfl']], ['Atlanta Braves', ['mlb']], ['Atlanta United FC', ['mls']], ['CF Montréal', ['mls']], ['Alcorn State Braves', ['cfb', 'cbb']], ['West Georgia Wolves', ['cfb']]];
const f = (q) => globalThis.SkyboxForm.find(T, N, q).map((t) => t[0]);
test('team search looks through every sport, best match first', () => {
  assert.deepEqual(f('atlanta'), ['Atlanta Braves', 'Atlanta Falcons', 'Atlanta United FC']);
  assert.deepEqual(f('georgia'), ['Georgia Bulldogs', 'Georgia Tech Yellow Jackets', 'West Georgia Wolves']);
  assert.deepEqual(f('braves'), ['Atlanta Braves', 'Alcorn State Braves']);
  assert.deepEqual(f('montreal'), ['CF Montréal']);
  assert.deepEqual(f('atlanta baseball'), ['Atlanta Braves']);
  assert.deepEqual(f('zzz'), []);
  assert.deepEqual(f(' '), []);
});
test('screen times go from 5 to 600 seconds', () => {
  const c = (n) => globalThis.SkyboxDesign.clean({ secs: { planes: n } }).secs.planes;
  assert.deepEqual([c(5), c(47), c(600), c(601), c(2)], [5, 47, 600, 12, 12]);
});
