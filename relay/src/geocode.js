import { CENSUS_URL, NOMINATIM_URL } from './config.js';
import { HttpError } from './errors.js';
import { UpstreamHttpError } from './upstream.js';
import { fetchJson } from './upstream.js';
import { roundTo } from './validate.js';

const NOT_FOUND = 'Could not find that address. Try just the street, town and ZIP code.';

function validPoint(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

async function census(q, opts) {
  const url = new URL(CENSUS_URL);
  url.searchParams.set('benchmark', 'Public_AR_Current');
  url.searchParams.set('format', 'json');
  url.searchParams.set('address', q);
  const data = await fetchJson(url.toString(), opts);
  const match = data?.result?.addressMatches?.[0];
  if (!match || !match.coordinates) return null;
  const lat = Number(match.coordinates.y);
  const lon = Number(match.coordinates.x);
  if (!validPoint(lat, lon)) return null;
  const label = typeof match.matchedAddress === 'string' && match.matchedAddress ? match.matchedAddress : q;
  return { lat: roundTo(lat, 3), lon: roundTo(lon, 3), label };
}

async function nominatim(q, opts) {
  const url = new URL(NOMINATIM_URL);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '1');
  url.searchParams.set('q', q);
  await opts.spacer();
  const data = await fetchJson(url.toString(), opts);
  const match = Array.isArray(data) ? data[0] : null;
  if (!match) return null;
  const lat = Number(match.lat);
  const lon = Number(match.lon);
  if (!validPoint(lat, lon)) return null;
  const label = typeof match.display_name === 'string' && match.display_name ? match.display_name : q;
  return { lat: roundTo(lat, 3), lon: roundTo(lon, 3), label };
}

const STATES = 'AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming';
const AMERICAN = new RegExp(`(\\b(${STATES})\\.?|\\b\\d{5}(-\\d{4})?|\\b(usa?|u\\.s\\.a?\\.?|united states( of america)?))\\s*$`, 'i');
export const looksAmerican = (q) => AMERICAN.test(q.trim());

// US Census first for US addresses (no key, house-level), OpenStreetMap Nominatim
// for everything else and as the fallback. The submitted address is only ever sent in the request
// body to these two fixed hosts; it is never put in an error or a cache key.
export async function geocode(q, options = {}) {
  const opts = {
    env: options.env,
    fetchImpl: options.fetchImpl,
    spacer: options.spacer || (async () => {}),
  };

  const tryCensus = async () => {
    try {
      return await census(q, opts);
    } catch {
      return null; // Census errors fall through to Nominatim.
    }
  };
  // The Census ignores a country it doesn't know, so "Cambridge, UK" would land in Massachusetts.
  const american = looksAmerican(q);
  if (american) {
    const found = await tryCensus();
    if (found) return found;
  }

  try {
    const found = await nominatim(q, opts);
    if (found) return found;
    throw new HttpError(404, NOT_FOUND);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (err instanceof UpstreamHttpError && err.status === 429) {
      throw new HttpError(503, 'Address lookup is busy. Wait a minute and try again.');
    }
    if (err && err.name === 'UpstreamTimeoutError') {
      throw new HttpError(504, 'Address lookup timed out. Try again shortly.');
    }
    throw new HttpError(502, 'Address lookup is not available right now.');
  }
}
