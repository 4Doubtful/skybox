// One plane feed shared by everyone. The world is cut into areas; each area is fetched once and every
// board inside it is answered from that copy, so a crowd in one city costs the same as one visitor.
import { HttpError } from './errors.js';

export const FETCH_NM = 250; // the widest circle adsb.lol gives in one request
const CELL = 3.7; // degrees; small enough that 90 nm around any point in a cell stays inside its circle
const MIN_GAP = 45_000;
const MAX_GAP = 150_000;
const MAX_AGE = 180_000; // older than this is not shown at all
const ACTIVE = 150_000; // an area counts as in use this long after the last request
const RAD = Math.PI / 180;

export function areaOf(lat, lon) {
  const row = Math.min(Math.floor((lat + 90) / CELL), Math.ceil(180 / CELL) - 1);
  const south = -90 + row * CELL;
  const north = south + CELL;
  const widest = south <= 0 && north >= 0 ? 0 : Math.min(Math.abs(south), Math.abs(north));
  const n = Math.max(1, Math.ceil((360 * Math.cos(widest * RAD)) / CELL));
  const col = Math.floor(((lon + 180) / 360) * n) % n;
  return { key: `${row}:${col}`, lat: round(Math.min(90, south + CELL / 2), 3), lon: round(-180 + ((col + 0.5) * 360) / n, 3) };
}

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

export function nmBetween(aLat, aLon, bLat, bLon) {
  const h = Math.sin(((bLat - aLat) * RAD) / 2) ** 2
    + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * Math.sin(((bLon - aLon) * RAD) / 2) ** 2;
  return 6880 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Where a plane should be now, flying straight on since the copy was made. */
function moved(p, seconds) {
  if (!(p.gs > 0) || typeof p.track !== 'number' || typeof p.alt_baro !== 'number') return p;
  const d = (p.gs * seconds) / 3600 / 60;
  const lat = p.lat + d * Math.cos(p.track * RAD);
  const lon = p.lon + (d * Math.sin(p.track * RAD)) / Math.max(0.05, Math.cos(p.lat * RAD));
  return { ...p, lat: round(lat, 4), lon: round(((lon + 540) % 360) - 180, 4) };
}

/** The planes within nm of a spot, from a copy that is some seconds old. */
export function within(ac, seconds, lat, lon, nm) {
  const out = [];
  for (const p of ac) {
    const q = moved(p, seconds);
    if (nmBetween(lat, lon, q.lat, q.lon) <= nm) out.push(q);
  }
  return out;
}

/** load(lat, lon, nm) -> { ac, left, reset }: planes, and with a key how many requests are left and seconds until more. */
export function createPlaneHub({ load, now = Date.now }) {
  const areas = new Map();
  let quota = null; // { left, until }
  let closed = 0; // no requests before this time

  function gap(t) {
    if (!quota || t >= quota.until) return MIN_GAP;
    let active = 0;
    for (const a of areas.values()) if (t - a.used < ACTIVE) active += 1;
    // Keep enough for every area in use to refresh at the slowest pace until the reset; spend the rest sooner.
    const time = quota.until - t;
    const reserve = (active * time) / MAX_GAP;
    const rate = Math.min(quota.left, reserve) / time + Math.max(0, quota.left - reserve) / Math.max(time / 6, 600_000);
    return Math.min(MAX_GAP, Math.max(MIN_GAP, active / rate)) || MAX_GAP;
  }

  async function refresh(a, area) {
    try {
      const got = await load(area.lat, area.lon, FETCH_NM);
      a.ac = got.ac;
      a.at = now();
      if (got.left != null && got.reset > 0) quota = { left: got.left, until: now() + got.reset * 1000 };
    } catch (err) {
      if (err && err.wait) closed = now() + err.wait * 1000;
      else a.retry = now() + 15_000;
      a.error = err;
    } finally {
      a.pending = null;
    }
  }

  async function near(lat, lon, nm) {
    const t = now();
    for (const [k, v] of areas) if (t - v.used > 600_000) areas.delete(k);
    const area = areaOf(lat, lon);
    let a = areas.get(area.key);
    if (!a) areas.set(area.key, a = { at: -Infinity, ac: null, retry: 0, pending: null, error: null });
    a.used = t;
    const due = t - a.at >= gap(t) && t >= closed && t >= a.retry;
    if (due && !a.pending) a.pending = refresh(a, area);
    if (a.pending && t - a.at >= MIN_GAP) await a.pending;
    const age = now() - a.at;
    if (!a.ac || age > MAX_AGE) {
      const wait = Math.max(1, Math.ceil((Math.max(closed, a.retry) - now()) / 1000));
      if (a.error && !a.error.wait && a.retry > t && !a.ac) throw a.error;
      throw new HttpError(503, 'Plane data is busy right now. Try again shortly.', { 'Retry-After': String(wait) });
    }
    return within(a.ac, age / 1000, lat, lon, nm);
  }
  return { near };
}
