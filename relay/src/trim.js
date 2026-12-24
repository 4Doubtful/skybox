import { roundTo } from './validate.js';

export const PLANE_FIELDS = [
  'hex', 'flight', 'r', 't', 'alt_baro', 'gs', 'track',
  'lat', 'lon', 'seen_pos', 'category', 'dbFlags',
];

const has = (obj, key) => Object.hasOwn(obj, key) && obj[key] !== undefined;

// Keep only the aircraft fields the board uses. Aircraft without a usable
// position or hex id are dropped.
export function trimPlanes(ac) {
  if (!Array.isArray(ac)) throw new TypeError('expected an aircraft array');
  const out = [];
  for (const plane of ac) {
    if (!plane || typeof plane !== 'object') continue;
    if (typeof plane.hex !== 'string' || !plane.hex) continue;
    if (typeof plane.lat !== 'number' || !Number.isFinite(plane.lat)) continue;
    if (typeof plane.lon !== 'number' || !Number.isFinite(plane.lon)) continue;
    if (plane.lat < -90 || plane.lat > 90 || plane.lon < -180 || plane.lon > 180) continue;
    const p = {};
    for (const field of PLANE_FIELDS) {
      if (!has(plane, field)) continue;
      p[field] = field === 'lat' || field === 'lon' ? roundTo(plane[field], 4) : plane[field];
    }
    out.push(p);
  }
  return out;
}

function pick(obj, fields) {
  const out = {};
  for (const field of fields) {
    if (has(obj, field)) out[field] = obj[field];
  }
  return out;
}

function trimEventStatus(status) {
  if (!status || typeof status !== 'object') return undefined;
  const out = pick(status, ['period']);
  if (status.type && typeof status.type === 'object') {
    out.type = pick(status.type, ['state', 'name', 'shortDetail']);
  }
  return out;
}

function trimCompetitionStatus(status) {
  if (!status || typeof status !== 'object') return undefined;
  return pick(status, ['period']);
}

function trimTeam(team) {
  if (!team || typeof team !== 'object') return undefined;
  return pick(team, ['displayName', 'location', 'shortDisplayName']);
}

function trimAthlete(athlete) {
  if (!athlete || typeof athlete !== 'object') return undefined;
  return pick(athlete, ['displayName']);
}

function trimCompetitor(c) {
  if (!c || typeof c !== 'object') return null;
  const out = {};
  if (has(c, 'homeAway')) out.homeAway = c.homeAway;
  if (has(c, 'score')) out.score = c.score;
  if (has(c, 'order')) out.order = c.order;
  if (c.curatedRank && typeof c.curatedRank === 'object') {
    out.curatedRank = pick(c.curatedRank, ['current']);
  }
  const team = trimTeam(c.team);
  if (team) out.team = team;
  const athlete = trimAthlete(c.athlete);
  if (athlete) out.athlete = athlete;
  return out;
}

function trimCompetition(comp) {
  if (!comp || typeof comp !== 'object') return null;
  const out = {};
  const status = trimCompetitionStatus(comp.status);
  if (status) out.status = status;
  if (Array.isArray(comp.notes)) {
    out.notes = comp.notes
      .filter((n) => n && typeof n === 'object' && has(n, 'headline'))
      .map((n) => ({ headline: n.headline }));
  }
  if (Array.isArray(comp.broadcasts)) {
    out.broadcasts = comp.broadcasts
      .filter((b) => b && typeof b === 'object' && Array.isArray(b.names))
      .map((b) => ({ names: b.names.filter((n) => typeof n === 'string') }));
  }
  if (Array.isArray(comp.competitors)) {
    out.competitors = comp.competitors.map(trimCompetitor).filter(Boolean);
  }
  return out;
}

// Keep the nesting and every field that app.py reads in score_game,
// status_text, team_name, title_for, poll_sports and the golf loop.
export function trimEspn(raw, sport) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.events)) {
    throw new TypeError('expected an events array');
  }
  const events = [];
  for (const ev of raw.events) {
    if (!ev || typeof ev !== 'object' || !Array.isArray(ev.competitions)) continue;
    const comp = trimCompetition(ev.competitions[0]);
    if (!comp) continue;
    const e = {};
    if (has(ev, 'id')) e.id = ev.id;
    if (sport === 'golf' && has(ev, 'name')) e.name = ev.name;
    if (has(ev, 'date')) e.date = ev.date;
    if (ev.season && typeof ev.season === 'object' && has(ev.season, 'type')) {
      e.season = { type: ev.season.type };
    }
    const status = trimEventStatus(ev.status);
    if (status) e.status = status;
    e.competitions = [comp];
    events.push(e);
  }
  return { events };
}

export function trimTeams(raw) {
  const teams = raw?.sports?.[0]?.leagues?.[0]?.teams;
  if (!Array.isArray(teams)) throw new TypeError('expected a teams array');
  const names = new Set();
  for (const entry of teams) {
    const name = entry?.team?.displayName;
    if (typeof name === 'string' && name.trim()) names.add(name);
  }
  return { teams: [...names].sort() };
}
