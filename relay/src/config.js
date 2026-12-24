// Fixed settings for the relay. No upstream host is ever taken from a request.

export const PROJECT_URL = 'https://github.com/4Doubtful/planes-and-scores';
export const USER_AGENT = `planes-and-scores-relay/1.0 (+${PROJECT_URL})`;

export const UPSTREAM_HOSTS = new Set([
  'api.adsb.lol',
  'site.api.espn.com',
  'geocoding.geo.census.gov',
  'nominatim.openstreetmap.org',
]);

export const UPSTREAM_TIMEOUT_MS = 8000;

export const ADS_BASE = 'https://api.adsb.lol';
export const ESPN_BASE = 'https://site.api.espn.com/apis/site/v2/sports/';
export const CENSUS_URL = 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress';
export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';

// Upstream cache lifetimes, in milliseconds.
export const TTL = {
  planes: 10_000,
  scoresToday: 30_000,
  scoresFuture: 10 * 60_000,
  scoresPast: 2 * 60_000,
  teams: 24 * 60 * 60_000,
  geocode: 24 * 60 * 60_000,
};

// How long an expired copy may be used when the upstream fails.
// Planes are deliberately 0: stale aircraft positions must never look live.
export const STALE = {
  planes: 0,
  scores: 10 * 60_000,
  teams: 60 * 60_000,
  geocode: 0,
};

export const SCORE_SPORTS = {
  cfb: { path: 'football/college-football', cfb: true },
  nfl: { path: 'football/nfl' },
  mlb: { path: 'baseball/mlb' },
  golf: { path: 'golf/pga', golf: true },
};

export const TEAM_SPORTS = {
  cfb: 'football/college-football',
  nfl: 'football/nfl',
  mlb: 'baseball/mlb',
};

export const MAX_GEOCODE_BODY = 4096;
export const GEOCODE_LIMIT_PER_MINUTE = 10;
