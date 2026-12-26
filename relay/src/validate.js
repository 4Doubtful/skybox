import { HttpError } from './errors.js';
import { NEWS_FEEDS, SCORE_SPORTS, TEAM_SPORTS } from './config.js';

const LAT_RE = /^-?\d{1,2}(?:\.\d{1,6})?$/;
const LON_RE = /^-?\d{1,3}(?:\.\d{1,6})?$/;
const INT_RE = /^\d{1,2}$/;
const DATE_RE = /^\d{8}$/;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

export function roundTo(value, digits) {
  const factor = 10 ** digits;
  const out = Math.round(value * factor) / factor;
  return Object.is(out, -0) ? 0 : out;
}

function checkParams(params, allowed, required) {
  const seen = new Set();
  for (const key of params.keys()) {
    if (!allowed.includes(key)) throw new HttpError(400, 'Unknown query parameter.');
    if (seen.has(key)) throw new HttpError(400, 'Duplicate query parameter.');
    seen.add(key);
  }
  for (const key of required) {
    if (!params.has(key)) throw new HttpError(400, `${required.join(', ')} are required.`);
  }
}

export function parsePlanesParams(params) {
  checkParams(params, ['lat', 'lon', 'nm'], ['lat', 'lon', 'nm']);

  const latRaw = params.get('lat');
  if (!LAT_RE.test(latRaw)) throw new HttpError(400, 'lat must be a number between -90 and 90.');
  const lat = Number(latRaw);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new HttpError(400, 'lat must be a number between -90 and 90.');
  }

  const lonRaw = params.get('lon');
  if (!LON_RE.test(lonRaw)) throw new HttpError(400, 'lon must be a number between -180 and 180.');
  const lon = Number(lonRaw);
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new HttpError(400, 'lon must be a number between -180 and 180.');
  }

  const nmRaw = params.get('nm');
  if (!INT_RE.test(nmRaw)) throw new HttpError(400, 'nm must be a whole number from 5 to 40.');
  const nm = Number(nmRaw);
  if (!Number.isInteger(nm) || nm < 5 || nm > 40) {
    throw new HttpError(400, 'nm must be a whole number from 5 to 40.');
  }

  // Two decimals is about a kilometre and keeps the cache shared between neighbours.
  return { lat: roundTo(lat, 2), lon: roundTo(lon, 2), nm };
}

export function validateDate(raw, label = 'date') {
  if (typeof raw !== 'string' || !DATE_RE.test(raw)) {
    throw new HttpError(400, `${label} must be a date like 20261223.`);
  }
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(4, 6));
  const day = Number(raw.slice(6, 8));
  if (year < 2000 || year > 2100) {
    throw new HttpError(400, `${label} must be a date like 20261223.`);
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    throw new HttpError(400, `${label} is not a real calendar date.`);
  }
  return raw;
}

export function parseScoresParams(params) {
  checkParams(params, ['sport', 'date'], ['sport']);
  const sport = params.get('sport');
  if (!Object.hasOwn(SCORE_SPORTS, sport)) {
    throw new HttpError(400, `sport must be one of ${Object.keys(SCORE_SPORTS).join(', ')}.`);
  }
  const isField = Boolean(SCORE_SPORTS[sport].field);
  let date = params.get('date');
  if (isField) {
    // Golf and racing ignore the date. Validate it only when it is present.
    if (date !== null) validateDate(date);
    date = null;
  } else {
    if (date === null || date === '') throw new HttpError(400, 'date is required.');
    validateDate(date);
  }
  return { sport, date };
}

export function parseTeamsParams(params) {
  checkParams(params, ['sport'], ['sport']);
  const sport = params.get('sport');
  if (!Object.hasOwn(TEAM_SPORTS, sport)) {
    throw new HttpError(400, `sport must be one of ${Object.keys(TEAM_SPORTS).join(', ')}.`);
  }
  return { sport };
}

export function parseNewsParams(params) {
  checkParams(params, ['feed', 'place'], ['feed']);
  const feed = params.get('feed');
  if (!Object.hasOwn(NEWS_FEEDS, feed)) throw new HttpError(400, `feed must be one of ${Object.keys(NEWS_FEEDS).join(', ')}.`);
  if (feed !== 'local') return { feed, place: '' };
  const place = (params.get('place') || '').trim().replace(/\s+/g, ' ');
  if (place.length < 2 || place.length > 60 || CONTROL_RE.test(place)) throw new HttpError(400, 'place must be a town name.');
  return { feed, place };
}

export function validateGeocodeBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Send a JSON object with a q field.');
  }
  for (const key of Object.keys(body)) {
    if (key !== 'q') throw new HttpError(400, 'Send only a q field.');
  }
  if (typeof body.q !== 'string') throw new HttpError(400, 'Send the address as text in q.');
  if (CONTROL_RE.test(body.q)) {
    throw new HttpError(400, 'The address contains characters that are not allowed.');
  }
  const q = body.q.trim().replace(/\s+/g, ' ');
  if (q.length < 3) throw new HttpError(400, 'Please enter an address.');
  if (q.length > 200) throw new HttpError(400, 'That address is too long. Keep it under 200 characters.');
  return q;
}
