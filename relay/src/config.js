// Fixed settings for the relay. No upstream host is ever taken from a request.

export const PROJECT_URL = 'https://github.com/4Doubtful/skybox';
export const USER_AGENT = `skybox-relay/1.0 (+${PROJECT_URL})`;

export const UPSTREAM_HOSTS = new Set([
  'api.adsb.lol',
  'site.api.espn.com',
  'geocoding.geo.census.gov',
  'nominatim.openstreetmap.org',
  'feeds.npr.org',
  'feeds.bbci.co.uk',
  'www.espn.com',
  'avweb.com',
  'news.google.com',
]);

export const UPSTREAM_TIMEOUT_MS = 8000;

export const ADS_BASE = 'https://api.adsb.lol';
export const ESPN_BASE = 'https://site.api.espn.com/apis/site/v2/sports/';
export const CENSUS_URL = 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress';
export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';

// Upstream cache lifetimes, in milliseconds.
export const TTL = {
  planes: 60_000, // positions are moved along by the copy's age before they are sent
  scoresToday: 30_000,
  scoresFuture: 10 * 60_000,
  scoresPast: 2 * 60_000,
  teams: 24 * 60 * 60_000,
  geocode: 24 * 60 * 60_000,
  news: 10 * 60_000,
};

// How long an expired copy may be used when the upstream fails.
export const STALE = {
  planes: 120_000, // moved along too, so a missed refresh does not empty a board; never older than three minutes
  scores: 10 * 60_000,
  teams: 60 * 60_000,
  news: 60 * 60_000,
  geocode: 0,
};

// extra: added to the scoreboard query. field: one event with many players, no date needed.
export const SCORE_SPORTS = {
  cfb: { path: 'football/college-football', extra: { groups: '80', limit: '200' } },
  nfl: { path: 'football/nfl' },
  mlb: { path: 'baseball/mlb' },
  nba: { path: 'basketball/nba' },
  cbb: { path: 'basketball/mens-college-basketball', extra: { groups: '50', limit: '300' } },
  nhl: { path: 'hockey/nhl' },
  mls: { path: 'soccer/usa.1' },
  epl: { path: 'soccer/eng.1' },
  ucl: { path: 'soccer/uefa.champions' },
  golf: { path: 'golf/pga', field: true },
  nascar: { path: 'racing/nascar-premier', field: true },
  f1: { path: 'racing/f1', field: true },
};

export const TEAM_SPORTS = Object.fromEntries(
  Object.entries(SCORE_SPORTS).filter(([, s]) => !s.field).map(([k, s]) => [k, s.path]),
);

export const NEWS_FEEDS = {
  top: 'https://feeds.npr.org/1001/rss.xml',
  world: 'https://feeds.bbci.co.uk/news/world/rss.xml',
  sports: 'https://www.espn.com/espn/rss/news',
  aviation: 'https://avweb.com/feed/',
  local: 'https://news.google.com/rss/search?hl=en-US&gl=US&ceid=US:en&q=',
};

export const MAX_GEOCODE_BODY = 4096;
export const GEOCODE_LIMIT_PER_MINUTE = 10;
