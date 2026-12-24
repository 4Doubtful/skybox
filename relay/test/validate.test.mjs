import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePlanesParams,
  parseScoresParams,
  parseTeamsParams,
  roundTo,
  validateDate,
  validateGeocodeBody,
} from '../src/validate.js';

const params = (query) => new URL(`https://relay.test/v1/x?${query}`).searchParams;

test('planes parameters accept valid input and round the point to two decimals', () => {
  assert.deepEqual(parsePlanesParams(params('lat=40.641&lon=-73.781&nm=12')), { lat: 40.64, lon: -73.78, nm: 12 });
  assert.deepEqual(parsePlanesParams(params('lat=-90&lon=180&nm=5')), { lat: -90, lon: 180, nm: 5 });
  assert.deepEqual(parsePlanesParams(params('lat=0&lon=0&nm=40')), { lat: 0, lon: 0, nm: 40 });
  assert.equal(Object.is(parsePlanesParams(params('lat=-0.001&lon=-0.001&nm=5')).lat, -0), false);
});

test('planes parameters reject missing, odd or out-of-range input', () => {
  const bad = [
    '',
    'lat=40.64&lon=-73.78',
    'lat=40.64&nm=12',
    'lat=40.64&lon=-73.78&nm=4',
    'lat=40.64&lon=-73.78&nm=41',
    'lat=40.64&lon=-73.78&nm=5.5',
    'lat=40.64&lon=-73.78&nm=abc',
    'lat=40.64&lon=-73.78&nm=005',
    'lat=91&lon=-73.78&nm=12',
    'lat=-90.1&lon=-73.78&nm=12',
    'lat=40.64&lon=181&nm=12',
    'lat=40.64&lon=-180.1&nm=12',
    'lat=NaN&lon=-73.78&nm=12',
    'lat=1e1&lon=-73.78&nm=12',
    'lat=+40.64&lon=-73.78&nm=12',
    'lat=40.64&lon=-73.78&nm=12&url=http://example.com',
    'lat=40.64&lat=40.64&lon=-73.78&nm=12',
  ];
  for (const query of bad) {
    assert.throws(() => parsePlanesParams(params(query)), (err) => err.status === 400 && typeof err.message === 'string', query);
  }
});

test('dates must look like YYYYMMDD and be real calendar dates', () => {
  assert.equal(validateDate('20261223'), '20261223');
  assert.equal(validateDate('20240229'), '20240229');
  for (const bad of ['20260229', '20261232', '20261301', '2026-12-23', '2026123', '19991231', '21010101', 'abcd1234', '20260000', '']) {
    assert.throws(() => validateDate(bad), (err) => err.status === 400, bad);
  }
});

test('scores parameters require a known sport and a date except for golf', () => {
  assert.deepEqual(parseScoresParams(params('sport=cfb&date=20261223')), { sport: 'cfb', date: '20261223' });
  assert.deepEqual(parseScoresParams(params('sport=nfl&date=20261223')), { sport: 'nfl', date: '20261223' });
  assert.deepEqual(parseScoresParams(params('sport=mlb&date=20261223')), { sport: 'mlb', date: '20261223' });
  assert.deepEqual(parseScoresParams(params('sport=golf')), { sport: 'golf', date: null });
  assert.deepEqual(parseScoresParams(params('sport=golf&date=20261223')), { sport: 'golf', date: null });

  for (const query of [
    '',
    'sport=cfb',
    'sport=cfb&date=2026123',
    'sport=cfb&date=20260230',
    'sport=xyz&date=20261223',
    'sport=golf&date=nope',
    'sport=golf&date=20261401',
    'sport=nfl&date=20261223&limit=10',
    'sport=nfl&date=20261223&date=20261224',
  ]) {
    assert.throws(() => parseScoresParams(params(query)), (err) => err.status === 400, query);
  }
});

test('teams parameters accept only cfb, nfl or mlb', () => {
  assert.deepEqual(parseTeamsParams(params('sport=cfb')), { sport: 'cfb' });
  assert.deepEqual(parseTeamsParams(params('sport=nfl')), { sport: 'nfl' });
  assert.deepEqual(parseTeamsParams(params('sport=mlb')), { sport: 'mlb' });
  for (const query of ['', 'sport=golf', 'sport=xyz', 'sport=nfl&date=20261223']) {
    assert.throws(() => parseTeamsParams(params(query)), (err) => err.status === 400, query);
  }
});

test('geocode body is a small object with one clean address string', () => {
  assert.equal(validateGeocodeBody({ q: '  1  Example   Road  ' }), '1 Example Road');
  assert.equal(validateGeocodeBody({ q: 'JFK' }), 'JFK');
  for (const bad of [
    null,
    [],
    'JFK',
    {},
    { q: 123 },
    { q: '' },
    { q: 'ab' },
    { q: 'x'.repeat(201) },
    { q: '1 Road\nQueens' },
    { q: '1 Road\tQueens' },
    { q: '1 Road', extra: 'no' },
  ]) {
    assert.throws(() => validateGeocodeBody(bad), (err) => err.status === 400);
  }
});

test('roundTo avoids negative zero', () => {
  assert.equal(Object.is(roundTo(-0.0001, 2), -0), false);
  assert.equal(roundTo(40.645, 2), 40.65);
  assert.equal(roundTo(-73.778, 3), -73.778);
});
