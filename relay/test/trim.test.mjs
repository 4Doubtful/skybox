import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLANE_FIELDS, trimEspn, trimNews, trimPlanes, trimTeams } from '../src/trim.js';
import { fixture } from './helpers.mjs';

const allowedEvent = new Set(['id', 'name', 'date', 'season', 'status', 'competitions']);
const allowedStatus = new Set(['period', 'type']);
const allowedStatusType = new Set(['state', 'name', 'shortDetail']);
const allowedComp = new Set(['status', 'notes', 'broadcasts', 'competitors']);
const allowedCompetitor = new Set(['homeAway', 'score', 'order', 'curatedRank', 'team', 'athlete']);
const allowedTeam = new Set(['displayName', 'location', 'shortDisplayName', 'logo']);
const allowedAthlete = new Set(['displayName']);

test('planes keep only the agreed fields, with four-decimal positions', () => {
  const raw = fixture('adsb_jfk.json');
  const out = trimPlanes(raw.ac);
  assert.ok(out.length > 0);
  for (const p of out) {
    for (const key of Object.keys(p)) assert.ok(PLANE_FIELDS.includes(key), key);
    assert.equal(p.lat, Math.round(p.lat * 1e4) / 1e4);
    assert.equal(p.lon, Math.round(p.lon * 1e4) / 1e4);
    assert.ok(!Object.hasOwn(p, 'alt_geom'));
    assert.ok(!Object.hasOwn(p, 'squawk'));
  }
});

test('planes keep ground altitude, dbFlags and drop entries without a position', () => {
  const out = trimPlanes([
    { hex: 'abc123', flight: 'TEST1', alt_baro: 'ground', lat: 40.6412, lon: -73.7819, dbFlags: 1, squawk: '1234', category: 'A1' },
    { hex: 'def456', lat: null, lon: -73.7 },
    { hex: '', lat: 40.6, lon: -73.7 },
    { hex: 'aaa111', lat: 40.6 },
    null,
  ]);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0], {
    hex: 'abc123', flight: 'TEST1', alt_baro: 'ground', lat: 40.6412, lon: -73.7819,
    category: 'A1', dbFlags: 1,
  });
});

function checkTrimmedEvent(event, sport) {
  for (const key of Object.keys(event)) assert.ok(allowedEvent.has(key), `event key ${key}`);
  if (sport === 'golf') assert.equal(typeof event.name, 'string');
  if (event.status) {
    for (const key of Object.keys(event.status)) assert.ok(allowedStatus.has(key), `status key ${key}`);
    for (const key of Object.keys(event.status.type || {})) assert.ok(allowedStatusType.has(key), `status type key ${key}`);
  }
  assert.equal(event.competitions.length, 1);
  const comp = event.competitions[0];
  for (const key of Object.keys(comp)) assert.ok(allowedComp.has(key), `comp key ${key}`);
  assert.ok(!Object.hasOwn(comp, 'id'));
  assert.ok(!Object.hasOwn(comp, 'date'));
  if (comp.notes) {
    for (const note of comp.notes) assert.deepEqual(Object.keys(note), ['headline']);
  }
  if (comp.broadcasts) {
    for (const b of comp.broadcasts) assert.deepEqual(Object.keys(b), ['names']);
  }
  for (const c of comp.competitors || []) {
    for (const key of Object.keys(c)) assert.ok(allowedCompetitor.has(key), `competitor key ${key}`);
    if (c.team) for (const key of Object.keys(c.team)) assert.ok(allowedTeam.has(key), `team key ${key}`);
    if (c.athlete) for (const key of Object.keys(c.athlete)) assert.ok(allowedAthlete.has(key), `athlete key ${key}`);
  }
}

test('ESPN team sports keep the fields app.py reads and drop the rest', () => {
  for (const sport of ['cfb', 'nfl', 'mlb', 'nba', 'cbb', 'nhl', 'mls', 'epl', 'ucl']) {
    const raw = fixture(`espn_${sport}.json`);
    const trimmed = trimEspn(raw, sport);
    assert.deepEqual(Object.keys(trimmed), ['events']);
    assert.ok(trimmed.events.length > 0);
    for (let i = 0; i < trimmed.events.length; i += 1) {
      const e = trimmed.events[i];
      const r = raw.events[i];
      checkTrimmedEvent(e, sport);
      assert.equal(e.id, r.id);
      assert.equal(e.date, r.date);
      assert.equal(e.season.type, r.season.type);
      assert.equal(e.status.period, r.status.period);
      assert.equal(e.status.type.state, r.status.type.state);
      assert.equal(e.status.type.name, r.status.type.name);
      assert.equal(e.status.type.shortDetail, r.status.type.shortDetail);
      assert.equal(e.competitions[0].notes.length, r.competitions[0].notes.length);
      assert.equal(e.competitions[0].notes[0]?.headline, r.competitions[0].notes[0]?.headline);
      assert.deepEqual(e.competitions[0].broadcasts.map((b) => b.names), r.competitions[0].broadcasts.map((b) => b.names));
      assert.equal(e.competitions[0].competitors.length, r.competitions[0].competitors.length);
      for (let j = 0; j < e.competitions[0].competitors.length; j += 1) {
        const c = e.competitions[0].competitors[j];
        const rc = r.competitions[0].competitors[j];
        assert.equal(c.homeAway, rc.homeAway);
        assert.equal(c.score, rc.score);
        assert.equal(c.curatedRank?.current, rc.curatedRank?.current);
        assert.equal(c.team.displayName, rc.team.displayName);
        assert.equal(c.team.location, rc.team.location);
        assert.equal(c.team.shortDisplayName, rc.team.shortDisplayName);
      }
    }
  }
});

test('ESPN golf keeps name, round period and leader fields', () => {
  const raw = fixture('espn_golf.json');
  const trimmed = trimEspn(raw, 'golf');
  assert.ok(trimmed.events.length > 0);
  for (let i = 0; i < trimmed.events.length; i += 1) {
    const e = trimmed.events[i];
    const r = raw.events[i];
    checkTrimmedEvent(e, 'golf');
    assert.equal(e.name, r.name);
    assert.equal(e.status.type.state, r.status.type.state);
    assert.equal(e.competitions[0].status.period, r.competitions[0].status.period);
    const c = e.competitions[0].competitors[0];
    const rc = r.competitions[0].competitors[0];
    assert.equal(c.order, rc.order);
    assert.equal(c.score, rc.score);
    assert.equal(c.athlete.displayName, rc.athlete.displayName);
  }
});

test('ESPN trimming tolerates missing optional parts', () => {
  const trimmed = trimEspn({
    events: [
      {
        id: '1',
        date: '2026-12-23T22:30Z',
        season: { year: 2026, type: 2, slug: 'regular-season' },
        status: { period: 1, type: { state: 'pre', name: 'STATUS_SCHEDULED', detail: 'x' } },
        competitions: [{ id: '9', competitors: [{ homeAway: 'home', team: { displayName: 'A', id: '1' } }] }],
      },
      { id: 'bad', competitions: [] },
    ],
  }, 'nfl');
  assert.equal(trimmed.events.length, 1);
  assert.deepEqual(trimmed.events[0], {
    id: '1',
    date: '2026-12-23T22:30Z',
    season: { type: 2, slug: 'regular-season' },
    status: { period: 1, type: { state: 'pre', name: 'STATUS_SCHEDULED' } },
    competitions: [{ competitors: [{ homeAway: 'home', team: { displayName: 'A' } }] }],
  });
  assert.throws(() => trimEspn({}, 'nfl'), TypeError);
  assert.throws(() => trimPlanes({}), TypeError);
});

test('teams are unique display names sorted alphabetically', () => {
  const raw = fixture('espn_teams_cfb.json');
  const out = trimTeams(raw);
  assert.equal(out.teams.length, 8);
  assert.deepEqual(out.teams, [...raw.sports[0].leagues[0].teams].map((t) => t.team.displayName).sort());
  const dup = trimTeams({ sports: [{ leagues: [{ teams: [
    { team: { displayName: 'Zeta' } },
    { team: { displayName: 'Alpha' } },
    { team: { displayName: 'Zeta' } },
    { team: { displayName: '' } },
  ] }] }] });
  assert.deepEqual(dup, { teams: ['Alpha', 'Zeta'] });
  assert.throws(() => trimTeams({}), TypeError);
});

test('racing keeps the race itself and only the leaders', () => {
  const f1 = trimEspn(fixture('espn_f1.json'), 'f1').events[0];
  assert.equal(f1.competitions.length, 1);
  assert.equal(f1.competitions[0].competitors.length, 5);
  assert.equal(f1.competitions[0].status.type.state, 'post');
  assert.equal(f1.competitions[0].competitors[0].athlete.displayName, 'Max Verstappen'); // winner of the race, not of practice
  assert.ok(trimEspn(fixture('espn_nascar.json'), 'nascar').events[0].name.includes('NASCAR'));
});

test('news keeps clean headlines and times only', () => {
  const { items } = trimNews(readFileSync(new URL('./fixtures/news.xml', import.meta.url), 'utf8'));
  assert.deepEqual(items.map((i) => i.title), ['Storm & snow close roads in the north', 'Team\u2019s late goal wins it \u2014 again - WSB-TV'.replace('\u2019', "'"),
    'Caf\u00e9 reopens after "long" wait alert(1)', 'Too short', 'An old headline from many days ago, not news now']);
  assert.deepEqual(Object.keys(items[0]), ['title', 'at']);
  assert.throws(() => trimNews('<html>blocked</html>'), TypeError);
});
