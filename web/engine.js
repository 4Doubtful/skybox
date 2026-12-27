/* Skybox browser engine.
   Plain script, no build step, no dependencies. Works from file:// and from a web host.

   window.BoardEngine = {
     start(settings, {relay})  -> {snapshot(), update(settings), stop()}
     geocode(q, {relay})       -> Promise<{lat, lon, tz, label}>
     teams(sport, {relay})     -> Promise<string[]>
   }
   settings = {lat, lon, tz, radius_mi, sports, teams, night_start, night_end}

   This is a port of app.py so a hosted page, a wallpaper package and an Android screensaver
   can show the same board with no Python. See web/README.md for the noted differences.
*/
(function (global) {
  'use strict';

  var SPORTS = {cfb: 'College football', nfl: 'NFL', mlb: 'Baseball', golf: 'Golf', nba: 'NBA', cbb: 'College basketball',
    nhl: 'Hockey (NHL)', mls: 'Soccer: MLS', epl: 'Soccer: Premier League', ucl: 'Soccer: Champions League', nascar: 'NASCAR', f1: 'Formula 1'};
  var DEFAULT_SPORTS = ['cfb', 'nfl', 'mlb', 'golf', 'nba', 'cbb', 'nhl'];
  var KINDS = {cfb: 'football', nfl: 'football', mlb: 'baseball', nba: 'basketball', cbb: 'basketball', nhl: 'hockey', mls: 'soccer', epl: 'soccer', ucl: 'soccer'};
  var FEEDS = KINDS; // the sports made of two-team games
  var FIELDS = ['golf', 'nascar', 'f1']; // one event with many players, shown as a top three
  // sport -> (period when it gets tense, close margin, how much that adds)
  var TENSE = {mlb: [8, 2, 200], cfb: [4, 8, 200], nfl: [4, 8, 200], nba: [4, 6, 150], cbb: [2, 6, 150], nhl: [3, 1, 100],
    mls: [2, 1, 60], epl: [2, 1, 60], ucl: [2, 1, 60]};
  var NEWS = {top: 'Top stories (NPR)', world: 'World (BBC)', sports: 'Sports (ESPN)', aviation: 'Aviation (AVweb)', local: 'Local (Google News)'};
  var NEWS_SOURCES = {top: 'NPR', world: 'BBC', sports: 'ESPN', aviation: 'AVweb', local: 'Google News'};
  var COMPASS = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];
  var ORD = {1: '1st', 2: '2nd', 3: '3rd'};
  var NATIONAL = ['ABC', 'NBC', 'CBS', 'Fox', 'FOX', 'ESPN', 'TNT', 'TBS', 'Prime Video', 'Netflix', 'Apple TV+', 'Apple TV'];
  var MAJORS = /Masters|PGA Championship|U\.?S\.? Open|^The Open|Players|Ryder|Presidents|TOUR Championship/i;
  var RACES = /Daytona 500|Coca-Cola 600|Championship|Monaco|Indianapolis/i;
  var GULF = {'GLEX': 'Global Express', 'GL5T': 'Global 5000', 'GL7T': 'Global 7500'};
  var TITLE_RULES = [
    ['nfl', 'Super Bowl', 'Super Bowl'], ['mlb', 'World Series', 'World Series'], ['mlb', 'NLCS|ALCS|NLDS|ALDS|Wild Card', 'Baseball playoffs'],
    ['cfb', 'National Championship', 'National Championship'], ['cfb', 'Playoff', 'College Football Playoff'],
    ['nba', 'NBA Finals', 'NBA Finals'], ['nhl', 'Stanley Cup Final', 'Stanley Cup Final'],
    ['cbb', 'National Championship', 'National Championship'], ['cbb', 'Basketball Championship', 'NCAA Tournament']
  ];
  var LEAGUES = {cfb: 'College football', nfl: 'Pro football', mlb: 'Baseball', nba: 'NBA', cbb: 'College basketball', nhl: 'NHL hockey',
    mls: 'MLS', epl: 'Premier League', ucl: 'Champions League'};
  var PLAYOFFS = {nfl: 'NFL playoffs', nba: 'NBA playoffs', nhl: 'NHL playoffs', mlb: 'Baseball playoffs'};

  // type code prefix -> (friendly name, art shape). First match wins. Same order as app.py.
  var TYPE_ROWS = [
    ['A124', 'Antonov An-124', 'jumbo'], ['A3ST|A337', 'Airbus Beluga', 'wide'],
    ['BCS', 'Airbus A220', 'narrow'], ['A318', 'Airbus A318', 'narrow'], ['A319|A19N', 'Airbus A319', 'narrow'],
    ['A320|A20N', 'Airbus A320', 'narrow'], ['A321|A21N', 'Airbus A321', 'narrow'],
    ['A30|A306', 'Airbus A300', 'wide'], ['A31', 'Airbus A310', 'wide'], ['A33', 'Airbus A330', 'wide'],
    ['A34', 'Airbus A340', 'jumbo'], ['A35', 'Airbus A350', 'wide'], ['A38', 'Airbus A380', 'jumbo'],
    ['B712', 'Boeing 717', 'regional'], ['B73|B3[789]M', 'Boeing 737', 'narrow'], ['B74', 'Boeing 747', 'jumbo'],
    ['B75', 'Boeing 757', 'narrow'], ['B76', 'Boeing 767', 'wide'], ['B77', 'Boeing 777', 'wide'],
    ['B78', 'Boeing 787', 'wide'], ['MD8|MD9|DC9', 'MD-80', 'regional'], ['MD11|DC10', 'MD-11', 'wide'],
    ['CRJ2|CRJ1', 'CRJ-200 jet', 'regional'], ['CRJ7', 'CRJ-700 jet', 'regional'], ['CRJ9|CRJX', 'CRJ-900 jet', 'regional'],
    ['E170|E75|E17', 'Embraer 175', 'narrow'], ['E19|E29', 'Embraer 190', 'narrow'], ['E135|E145|E45', 'Embraer 145', 'regional'],
    ['AT4|AT7', 'ATR turboprop', 'none'], ['DH8', 'Dash 8', 'none'],
    ['C17$', 'C-17 Globemaster', 'none'], ['C130|C30J', 'C-130 Hercules', 'military'], ['C5M|C5$', 'C-5 Galaxy', 'none'],
    ['K35', 'KC-135 tanker', 'none'], ['F16', 'F-16 fighter', 'fighter'], ['F15', 'F-15 fighter', 'none'],
    ['F18|FA18', 'F-18 fighter', 'none'], ['F22', 'F-22 Raptor', 'none'], ['F35', 'F-35 fighter', 'none'],
    ['C172|C72R', 'Cessna 172', 'prop'], ['C152|C150', 'Cessna 150', 'prop'], ['C182|C82', 'Cessna 182', 'prop'],
    ['C206|C210|C208', 'Cessna', 'prop'], ['P28|PA28|P32|PA32', 'Piper', 'lowprop'],
    ['SR20', 'Cirrus SR20', 'lowprop'], ['SR22|S22T', 'Cirrus SR22', 'lowprop'],
    ['BE33|BE35|BE36', 'Beech Bonanza', 'lowprop'], ['DA40|DV20', 'Diamond', 'lowprop'],
    ['BE20|BE30|B350|BE9|BE10', 'King Air', 'turboprop'], ['PC12', 'Pilatus PC-12', 'none'],
    ['GLF|GL5|GL7|GA5|GA6|GLEX|G280', 'Gulfstream', 'bizjet'], ['CL30|CL35|CL60', 'Challenger jet', 'bizjet'],
    ['C25|C5[0-9]|C56|C68|C70|C75', 'Cessna Citation', 'bizjet'], ['LJ', 'Learjet', 'bizjet'],
    ['E50P|E55P', 'Embraer Phenom', 'bizjet'], ['FA|F2TH|F900', 'Falcon jet', 'bizjet'], ['H25|BE40|PRM', 'Hawker jet', 'bizjet'],
    ['R22|R44|R66', 'Robinson helicopter', 'heli'], ['EC|AS|A109|A139|B06|B407|B412|B429|H60|UH|S76|H1', 'Helicopter', 'heli']
  ];
  // Python uses re.match (anchored at the start) with top-level alternation, so anchor the group.
  var TYPES = TYPE_ROWS.map(function (row) {
    return [new RegExp('^(?:' + row[0] + ')'), row[1], row[2]];
  });

  // callsign prefix -> (name, art livery)
  var AIRLINES = {
    'DAL': ['Delta', 'delta'], 'EDV': ['Delta Connection', 'delta'], 'SWA': ['Southwest', 'southwest'],
    'AAL': ['American', 'american'], 'JIA': ['American Eagle', 'american'], 'ENY': ['American Eagle', 'american'],
    'PDT': ['American Eagle', 'american'], 'UAL': ['United', 'united'], 'GJS': ['United Express', 'united'],
    'FFT': ['Frontier', 'frontier'], 'UPS': ['UPS cargo', 'ups'], 'FDX': ['FedEx cargo', 'fedex'],
    'JBU': ['JetBlue', ''], 'ASA': ['Alaska', ''], 'NKS': ['Spirit', ''], 'RPA': ['Republic Airways', ''],
    'SKW': ['SkyWest', ''], 'VXP': ['Avelo', ''], 'MXY': ['Breeze', ''], 'AAY': ['Allegiant', ''], 'BAW': ['British Airways', ''],
    'VIR': ['Virgin Atlantic', ''], 'AFR': ['Air France', ''], 'KLM': ['KLM', ''], 'DLH': ['Lufthansa', ''],
    'KAL': ['Korean Air', ''], 'QTR': ['Qatar Airways', ''], 'THY': ['Turkish Airlines', ''], 'GTI': ['Atlas Air cargo', ''],
    'EJA': ['NetJets', ''], 'ACA': ['Air Canada', ''], 'WJA': ['WestJet', ''], 'ABX': ['ABX cargo', ''], 'GEC': ['Lufthansa Cargo', '']
  };

  // The drawings that exist in web/art (no filesystem in a browser). Keep in step with the folder;
  // a test in tests/js checks this list against the files.
  var ART = new Set([
    'baseball', 'basketball', 'bizjet', 'fighter', 'football', 'heli', 'hockey', 'jumbo', 'lowprop', 'military',
    'narrow', 'narrow-american', 'narrow-delta', 'narrow-frontier', 'narrow-southwest', 'narrow-united',
    'prop', 'regional', 'regional-delta', 'soccer', 'turboprop', 'unknown', 'wide', 'wide-delta', 'wide-fedex', 'wide-ups'
  ]);

  var DEFAULT_TZ = 'America/New_York';

  // ---------- small helpers ----------
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function trimSlash(u) { return String(u == null ? '' : u).replace(/\/+$/, ''); }
  function intersects(a, list) {
    for (var i = 0; i < list.length; i++) if (a.has(list[i])) return true;
    return false;
  }
  function intScore(x) {
    if (x == null || x === '') return 0;
    var n = Number(x);
    return isFinite(n) ? Math.trunc(n) : 0;
  }

  function deviceTz() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TZ; } catch (e) { return DEFAULT_TZ; }
  }
  function validTz(tz) {
    if (!tz || typeof tz !== 'string') return false;
    try { new Intl.DateTimeFormat('en-US', {timeZone: tz}); return true; } catch (e) { return false; }
  }

  // Python's round(): ties go to the even neighbour. Needed to match app.py on exact halves.
  function evenRound(x) {
    var f = Math.floor(x), d = x - f;
    if (d > 0.5) return f + 1;
    if (d < 0.5) return f;
    return f % 2 === 0 ? f : f + 1;
  }
  function pyRound(x, n) {
    if (!isNum(x)) return NaN;
    if (!n) return evenRound(x);
    if (n > 0) { var s = Math.pow(10, n); return evenRound(x * s) / s; }
    var m = Math.pow(10, -n);
    return evenRound(x / m) * m;
  }

  function miles(a, b, c, d) {
    a = a * Math.PI / 180; b = b * Math.PI / 180; c = c * Math.PI / 180; d = d * Math.PI / 180;
    var h = Math.pow(Math.sin((c - a) / 2), 2) + Math.cos(a) * Math.cos(c) * Math.pow(Math.sin((d - b) / 2), 2);
    return 7918 * Math.asin(Math.sqrt(h));
  }
  function bearing(a, b, c, d) {
    a = a * Math.PI / 180; b = b * Math.PI / 180; c = c * Math.PI / 180; d = d * Math.PI / 180;
    var y = Math.sin(d - b) * Math.cos(c);
    var x = Math.cos(a) * Math.sin(c) - Math.sin(a) * Math.cos(c) * Math.cos(d - b);
    var deg = Math.atan2(y, x) * 180 / Math.PI;
    return ((deg % 360) + 360) % 360;
  }
  function city(x) {
    return String(x.municipality == null ? '' : x.municipality).split(/\s*[/(]/)[0];
  }
  // The free route data is sometimes wrong. Keep a route only if the plane is plausibly on it.
  function routeOk(o, d, lat, lon, track) {
    var direct = miles(o.latitude, o.longitude, d.latitude, d.longitude);
    var left = miles(lat, lon, d.latitude, d.longitude);
    if (miles(o.latitude, o.longitude, lat, lon) + left - direct > 45 + .12 * direct) return false;
    if (left > 80 && track != null) {
      var off = Math.abs((bearing(lat, lon, d.latitude, d.longitude) - track + 540) % 360 - 180);
      return off < 80;
    }
    return true;
  }

  // ---------- time zone maths with Intl (never the device zone unless the setting is missing) ----------
  var partsFmts = new Map(), wdFmts = new Map(), mdFmts = new Map();
  function partsFmt(tz) {
    var f = partsFmts.get(tz);
    if (!f) {
      f = new Intl.DateTimeFormat('en-US', {timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'});
      partsFmts.set(tz, f);
    }
    return f;
  }
  function localParts(date, tz) {
    var out = {y: 0, mo: 0, d: 0, h: 0, mi: 0, s: 0}, parts = partsFmt(tz).formatToParts(date), i, p;
    for (i = 0; i < parts.length; i++) {
      p = parts[i];
      if (p.type === 'year') out.y = +p.value;
      else if (p.type === 'month') out.mo = +p.value;
      else if (p.type === 'day') out.d = +p.value;
      else if (p.type === 'hour') out.h = (+p.value) % 24;
      else if (p.type === 'minute') out.mi = +p.value;
      else if (p.type === 'second') out.s = +p.value;
    }
    return out;
  }
  function localDateStr(date, tz) {
    var p = localParts(date, tz);
    return '' + p.y + pad2(p.mo) + pad2(p.d);
  }
  function weekdayName(dt, tz) {
    var f = wdFmts.get(tz);
    if (!f) { f = new Intl.DateTimeFormat('en-US', {timeZone: tz, weekday: 'long'}); wdFmts.set(tz, f); }
    return f.format(dt);
  }
  function monthDayName(dt, tz) {
    var f = mdFmts.get(tz);
    if (!f) { f = new Intl.DateTimeFormat('en-US', {timeZone: tz, month: 'long', day: 'numeric'}); mdFmts.set(tz, f); }
    return f.format(dt);
  }
  function whenText(dt, tz, nowDate) {
    var a = localParts(dt, tz), b = localParts(nowDate, tz);
    var days = Math.round((Date.UTC(a.y, a.mo - 1, a.d) - Date.UTC(b.y, b.mo - 1, b.d)) / 86400000);
    var day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days < 7 ? weekdayName(dt, tz) : monthDayName(dt, tz);
    return day + ' ' + (a.h % 12 || 12) + ':' + pad2(a.mi);
  }
  function nightHour(h, a, b) { return a > b ? (h >= a || h < b) : (a <= h && h < b); }

  // ---------- sports ranking and wording (same rules and order as app.py) ----------
  function scoreGame(sport, ev, solo, favTeams) {
    var c = ev.competitions[0];
    var teams = c.competitors;
    var notes = (c.notes || []).map(function (n) { return n.headline || ''; }).join(' ');
    var names = new Set(teams.map(function (t) { return t.team && t.team.displayName; }));
    var tv = new Set();
    (c.broadcasts || []).forEach(function (b) { (b.names || []).forEach(function (n) { tv.add(n); }); });
    var post = !!(ev.season && ev.season.type === 3);
    var slug = (ev.season && ev.season.slug) || '', national = intersects(tv, NATIONAL), ranked = 0;
    var v = 0, i, t, cur;
      for (i = 0; i < teams.length; i++) {
        t = teams[i];
        cur = t.curatedRank && t.curatedRank.current != null ? t.curatedRank.current : 99;
        if (cur <= 25) ranked++;
      }
    if (sport === 'cfb') {
      v = [0, 220, 420][Math.min(ranked, 2)];
      if (notes.indexOf('Playoff') >= 0 || notes.indexOf('National Championship') >= 0) v = 800;
      else if (post || notes.indexOf('Bowl') >= 0) v += 250;
      else if (notes.indexOf('Championship') >= 0) v += 350;
    } else if (sport === 'nfl') {
      v = notes.indexOf('Super Bowl') >= 0 ? 1500 : post ? 800 : 230;
      if (solo) v += 180; // the only game on is the national one
    } else if (sport === 'mlb') {
      v = notes.indexOf('World Series') >= 0 ? 1200 : post ? 700 : (national ? 210 : 0);
    } else if (sport === 'nba') {
      v = notes.indexOf('NBA Finals') >= 0 ? 1100 : post ? 600 : national ? 205 : 0;
    } else if (sport === 'cbb') {
      v = notes.indexOf('National Championship') >= 0 ? 1100 : notes.indexOf('Basketball Championship') >= 0 ? 650 : [0, 200, 400][Math.min(ranked, 2)];
    } else if (sport === 'nhl') {
      v = notes.indexOf('Stanley Cup Final') >= 0 ? 1000 : post ? 550 : national ? 200 : 0;
    } else if (sport === 'ucl') {
      v = slug === 'final' ? 1000 : slug === '' || slug === 'league-phase' ? 260 : 450;
    } else if (sport === 'epl') {
      v = 190;
    } else if (sport === 'mls') {
      v = slug === '' || slug === 'regular-season' ? 120 : 400;
    }
    var favs = favTeams || [];
    for (i = 0; i < favs.length; i++) {
      if (names.has(favs[i])) {
        v = i === 0 ? Math.max(v, 2000) : v + 300;
        break;
      }
    }
    if (v && sport !== 'mls' && intersects(tv, NATIONAL)) v += 40;
    var st = ev.status;
    if (v && st.type.state === 'in') {
      var diff = Math.abs(intScore(teams[0].score) - intScore(teams[1].score));
      if ((st.period || 0) >= TENSE[sport][0] && diff <= TENSE[sport][1]) v += TENSE[sport][2];
    }
    return [v, notes];
  }

  function statusText(sport, st) {
    if (st.type.state === 'post') return 'Final';
    var n = st.type.name || '';
    if (n.indexOf('DELAY') >= 0) return 'Delayed';
    if (n.indexOf('HALFTIME') >= 0) return 'Halftime';
    if (n.indexOf('SHOOTOUT') >= 0) return 'Shootout';
    if (sport === 'mlb') {
      return String(st.type.shortDetail || '').replace(/Bot /g, 'Bottom ').replace(/Mid /g, 'Middle ');
    }
    var p = st.period || 0;
    if (KINDS[sport] === 'soccer') {
      var min = /^\d+'/.exec(String(st.type.shortDetail || ''));
      return min ? min[0] : p > 2 ? 'Extra time' : p === 2 ? '2nd half' : '1st half';
    }
    var part = sport === 'cbb' ? 'half' : sport === 'nhl' ? 'period' : 'quarter', last = sport === 'cbb' ? 2 : sport === 'nhl' ? 3 : 4;
    if (p > last) return 'Overtime';
    var text = (ORD[p] || (p > 3 ? '4th' : '1st')) + ' ' + part;
    return n.indexOf('END_PERIOD') >= 0 ? 'End of ' + text : text;
  }

  function teamLogo(t) {
    var m = /^https:\/\/a\.espncdn\.com\/i\/teamlogos\/([A-Za-z0-9\/_-]{3,60})\.png$/.exec(String(t.team.logo || ''));
    return m ? m[1] : '';
  }

  function teamName(sport, t) {
    return sport === 'cfb' || sport === 'cbb' ? t.team.location : (t.team.shortDisplayName || t.team.displayName);
  }

  function titleFor(notes, sport, post) {
    for (var i = 0; i < TITLE_RULES.length; i++) {
      if (TITLE_RULES[i][0] === sport && new RegExp(TITLE_RULES[i][1]).test(notes)) return TITLE_RULES[i][2];
    }
    return (post && PLAYOFFS[sport]) || LEAGUES[sport];
  }

  function parseDt(s) {
    var d = new Date(String(s));
    return isNaN(d.getTime()) ? null : d;
  }

  function raceComp(e) {
    return e.competitions.filter(function (c) { return c.type && c.type.abbreviation === 'Race'; })[0] || e.competitions[e.competitions.length - 1];
  }
  function fieldState(sport, e) {
    if (sport === 'golf') return e.status.type.state;
    var c = raceComp(e);
    return c && c.status && c.status.type ? c.status.type.state : '';
  }

  /** feeds = [[key, items]]. Fresh headlines, taking turns between the chosen sources. Same rules as app.py. */
  function pickNews(feeds, now) {
    var rows = feeds.map(function (f) {
      return f[1].map(function (x) {
        var title = String(x.title), source = NEWS_SOURCES[f[0]], cut = title.lastIndexOf(' - ');
        if (f[0] === 'local' && cut >= 0) { source = title.slice(cut + 3); title = title.slice(0, cut); }
        return {title: title, source: source, at: x.at};
      }).filter(function (x) { return now - x.at <= 36 * 3600 && x.title.length >= 15 && x.title.length <= 140; }).slice(0, 6);
    });
    var out = [], used = new Set();
    for (var i = 0; i < 6; i++) rows.forEach(function (r) {
      if (r[i] && !used.has(r[i].title)) { used.add(r[i].title); out.push({title: r[i].title, source: r[i].source}); }
    });
    return out.slice(0, 12);
  }

  function compTeams(e) {
    return e.competitions[0].competitors.slice().sort(function (a, b) {
      return (a.homeAway === 'home' ? 1 : 0) - (b.homeAway === 'home' ? 1 : 0);
    });
  }

  // ---------- settings ----------
  function numOrNull(x) {
    if (x == null || x === '') return null;
    var n = Number(x);
    return isFinite(n) ? n : null;
  }
  function clampInt(x, lo, hi, dflt) {
    var n = Number(x);
    if (!isFinite(n) || x == null || x === '') return dflt;
    n = Math.trunc(n);
    return Math.min(hi, Math.max(lo, n));
  }
  function radarMiles(s) {
    if (s.design === undefined || !global.SkyboxDesign) return typeof s.radar === 'number' ? s.radar : 0;
    var d = global.SkyboxDesign.clean(s.design);
    return d.pages.indexOf('radar') >= 0 ? d.radarMi : 0;
  }
  function normalizeSettings(s) {
    s = s || {};
    var cfg = {
      lat: numOrNull(s.lat), lon: numOrNull(s.lon),
      radius_mi: clampInt(s.radius_mi, 2, 40, 8),
      radar: radarMiles(s), // 0 when the radar page is off
      night_start: clampInt(s.night_start, 0, 23, 23),
      night_end: clampInt(s.night_end, 0, 23, 7),
      tz: validTz(s.tz) ? s.tz : deviceTz(),
      sports: [], teams: [],
      news: Array.isArray(s.news) ? Object.keys(NEWS).filter(function (k) { return s.news.indexOf(k) >= 0; }) : [],
      news_place: typeof s.news_place === 'string' ? s.news_place.replace(/\s+/g, ' ').trim().slice(0, 60) : ''
    };
    var want = Array.isArray(s.sports) ? s.sports : DEFAULT_SPORTS;
    Object.keys(SPORTS).forEach(function (k) { if (want.indexOf(k) >= 0) cfg.sports.push(k); });
    var teams = Array.isArray(s.teams) ? s.teams : [];
    cfg.teams = teams.map(function (t) { return String(t).slice(0, 60); })
      .filter(function (t) { return t.trim(); }).slice(0, 8);
    return cfg;
  }
  function hasLocation(cfg) { return isNum(cfg.lat) && isNum(cfg.lon); }

  // ---------- HTTP ----------
  function defaultFetch(url, init) { return global.fetch(url, init); }
  function timeoutMs() { return 12000; }
  function failed(res, text) {
    var e = new Error(text || 'Request failed (' + res.status + ')');
    e.status = res.status;
    e.wait = Number(res.headers && res.headers.get && res.headers.get('Retry-After')) || 0;
    return e;
  }
  function requestJson(fetchFn, url, init, timeout) {
    var opts = {}, k, ctrl = null, timer = null;
    if (init) for (k in init) opts[k] = init[k];
    if (timeout && typeof AbortController !== 'undefined') {
      ctrl = new AbortController();
      opts.signal = ctrl.signal;
      timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, timeout);
    }
    var p = Promise.resolve().then(function () { return fetchFn(url, opts); }).then(function (res) {
      if (!res) throw new Error('No response');
      return Promise.resolve().then(function () { return res.json(); }).then(function (data) {
        if (!res.ok) {
          throw failed(res, data && data.error ? String(data.error) : '');
        }
        if (data == null) throw new Error('Bad response');
        return data;
      }, function () {
        if (!res.ok) throw failed(res, '');
        throw new Error('Bad response');
      });
    });
    if (timer != null) {
      return p.then(function (v) { clearTimeout(timer); return v; }, function (e) { clearTimeout(timer); throw e; });
    }
    return p;
  }

  var PREVIEW = 300; // seconds
  // Where a plane should be some seconds later: straight on, still climbing or descending. One that should have landed ends below 300 ft, which hides it.
  function flyOn(a, seconds) {
    if (!a || !isNum(a.lat) || !isNum(a.lon) || !isNum(a.track) || !(a.gs > 0) || !isNum(a.alt_baro)) return a;
    var d = a.gs * seconds / 3600 / 60, t = a.track * Math.PI / 180, out = Object.assign({}, a);
    out.lat = a.lat + d * Math.cos(t);
    out.lon = a.lon + d * Math.sin(t) / Math.max(0.05, Math.cos(a.lat * Math.PI / 180));
    if (out.lon > 180) out.lon -= 360; else if (out.lon < -180) out.lon += 360;
    var rate = isNum(a.baro_rate) && Math.abs(a.baro_rate) > 200 ? a.baro_rate : 0, alt = a.alt_baro + rate * seconds / 60;
    out.alt_baro = rate > 0 ? Math.max(a.alt_baro, Math.min(alt, 36000)) : alt; // climbs level off somewhere
    return out;
  }

  // ---------- one engine session (no timers; start() adds schedule, pause and resume) ----------
  function createSession(settings, opts) {
    opts = opts || {};
    var fetchFn = opts.fetch || defaultFetch;
    var nowFn = opts.now || function () { return Date.now() / 1000; };
    var relay = trimSlash(opts.relay || '');
    var adsbdb = trimSlash(opts.adsbdb || 'https://api.adsbdb.com');
    var openMeteo = trimSlash(opts.openMeteo || 'https://api.open-meteo.com');
    // preview: one real answer, then every plane flies on by estimate until PREVIEW seconds are over
    var preview = !!opts.preview, pulled = null, misses = 0;
    var cfg = tidy(settings);
    function tidy(s) { var c = normalizeSettings(s); if (preview) c.night_start = c.night_end = 0; return c; } // a visitor at night should still see planes
    var started = nowFn();
    var S = {planes: [], sports: [], next: null, weather: null, last_plane: null, news: [], radar: null};
    var ok = {planes: 0, sports: 0, weather: 0, news: 0}, kept = {};
    var seen = new Set();
    var liveSeen = new Set(), finals = new Map();
    var upcoming = [], upAt = 0;
    var halted = false;
    var weatherNextAt = 0, newsNextAt = 0;
    var routes = new Map(), aircraft = new Map();

    function now() { return nowFn(); }

    function lookup(cache, key, url) {
      var hit = cache.get(key);
      if (hit && now() - hit[0] < (hit[1] ? 86400 : 3600)) return Promise.resolve(hit[1]);
      return requestJson(fetchFn, url, null, timeoutMs()).then(function (j) {
        var val = j && j.response && typeof j.response === 'object' ? j.response : null;
        return val;
      }, function () { return null; }).then(function (val) {
        if (cache.size > 3000) cache.clear();
        cache.set(key, [now(), val]);
        return val;
      });
    }

    function describe(a, dist, brg) {
      var call = String(a.flight == null ? '' : a.flight).trim();
      var code = String(a.t == null ? '' : a.t).toUpperCase();
      var name = null, shape = 'none', known = false, i, row;
      for (i = 0; i < TYPES.length; i++) {
        row = TYPES[i];
        if (row[0].test(code)) { name = GULF[code] || row[1]; shape = row[2]; known = true; break; }
      }
      var m = /^([A-Z]{3})(\d+)([A-Z]*)$/.exec(call);
      var pair = m ? (AIRLINES[m[1]] || [null, '']) : [null, ''];
      var airline = pair[0], livery = pair[1];
      var military = !!(a.dbFlags & 1);
      var tasks = [];
      var route = null;
      var routeP = Promise.resolve();
      var acP = Promise.resolve();
      if (m && !military) {
        routeP = lookup(routes, call, adsbdb + '/v0/callsign/' + call).then(function (fr0) {
          var fr = (fr0 && fr0.flightroute) || {};
          if (!airline && fr.airline && fr.airline.name) airline = fr.airline.name;
          var o = fr.origin, d = fr.destination;
          if (o && d && routeOk(o, d, a.lat, a.lon, a.track == null ? null : a.track)) route = [city(o), city(d)];
        });
      }
      if (!name) {
        acP = lookup(aircraft, a.hex, adsbdb + '/v0/aircraft/' + a.hex).then(function (ac0) {
          var ac = (ac0 && ac0.aircraft) || {};
          if (ac.manufacturer) {
            var word = String(ac.manufacturer).trim().split(/\s+/)[0] || '';
            name = word.replace(/([a-zA-Z])([a-zA-Z]*)/g, function (mm, x, y) { return x.toUpperCase() + y.toLowerCase(); });
          }
        });
      }
      tasks.push(routeP, acP);
      return Promise.all(tasks).then(function () {
        if (a.category === 'A7') { name = name || 'Helicopter'; shape = 'heli'; }
        var art = shape;
        if (livery && ART.has(shape + '-' + livery)) art = shape + '-' + livery;
        var who = military ? 'Military' : (airline || 'Private plane');
        if (who === 'Private plane' && shape === 'none' && !known) art = 'unknown';
        var alt = a.alt_baro;
        return {
          id: a.hex, name: name || (who === 'Private plane' ? who : 'Airplane'), who: who,
          flight: (airline && m) ? (airline + ' ' + m[2]) : who,
          route: route, art: art, alt: pyRound(alt, -2),
          mph: pyRound((a.gs || 0) * 1.15078),
          mi: dist < 1 ? pyRound(dist, 1) : pyRound(dist),
          look: COMPASS[evenRound(brg / 45) % 8],
          overhead: dist <= 3
        };
      });
    }

    /** No airline-style flight number and not military. */
    function isPrivate(a) { return !/^[A-Z]{3}\d+[A-Z]*$/.test(String(a.flight == null ? '' : a.flight).trim()) && !(a.dbFlags & 1); }
    /** [miles east, miles north, heading, mph, airline and flight number or Private] */
    function radarDot(a, d) {
      var b = bearing(cfg.lat, cfg.lon, a.lat, a.lon) * Math.PI / 180;
      var m = /^([A-Z]{3})(\d+)([A-Z]*)$/.exec(String(a.flight == null ? '' : a.flight).trim());
      var airline = m && AIRLINES[m[1]] ? AIRLINES[m[1]][0] : null;
      return [pyRound(d * Math.sin(b), 1), pyRound(d * Math.cos(b), 1), a.track == null ? null : pyRound(a.track), pyRound((a.gs || 0) * 1.15078), airline ? airline + ' ' + m[2] : isPrivate(a) ? 'Private' : ''];
    }

    var tooBusy = false;
    function previewLeft() { return pulled ? Math.max(0, Math.ceil(pulled.at + PREVIEW - now())) : PREVIEW; }
    function pollPlanes() {
      if (halted || !hasLocation(cfg)) return Promise.resolve();
      if (pulled && !previewLeft()) return Promise.resolve();
      var r = cfg.radius_mi;
      var wide = cfg.radar, reach = Math.min(100, wide + 6); // a little past the edge, so planes can fly in between updates
      var nm = Math.max(Math.min(40, Math.max(5, Math.ceil(r / 1.15) + 3)), wide ? Math.ceil(reach / 1.15) + 1 : 0);
      if (preview) { nm = 90; r = Infinity; if (pulled) { wide = pulled.mi; reach = Math.min(100, wide + 6); } } // the closest planes, however far, and room for ones that arrive
      var url = relay + '/v1/planes?lat=' + pyRound(cfg.lat, 2) + '&lon=' + pyRound(cfg.lon, 2) + '&nm=' + nm;
      var got = pulled ? Promise.resolve({ac: pulled.ac.map(function (a) { return flyOn(a, now() - pulled.at); })}) : requestJson(fetchFn, url, null, timeoutMs());
      return got.then(function (j) {
        var raw = (j && j.ac) || [];
        if (preview && !pulled) {
          // a quiet sky gets a wider radar, chosen once
          var flying = raw.filter(function (p) { return p && p.hex && isNum(p.alt_baro) && p.alt_baro >= 300 && p.lat != null && p.lon != null && !(p.seen_pos > 30); });
          wide = wide && ([25, 50, 100].filter(function (m) { return m >= wide && flying.filter(function (p) { return miles(cfg.lat, cfg.lon, p.lat, p.lon) <= m; }).length >= 5; })[0] || 100);
          reach = Math.min(100, wide + 6);
          pulled = {at: now(), ac: raw, mi: wide};
        }
        var cand = [], dots = [], i, a, d;
        for (i = 0; i < raw.length; i++) {
          a = raw[i];
          if (!a || typeof a !== 'object') continue;
          if (!isNum(a.alt_baro) || a.alt_baro < 300) continue;
          if (a.lat == null || a.lon == null) continue;
          if ((a.seen_pos == null ? 99 : a.seen_pos) > 30) continue;
          if (!a.hex) continue;
          d = miles(cfg.lat, cfg.lon, a.lat, a.lon);
          if (wide && d <= reach) dots.push([d, a]);
          if (!(d <= r + (seen.has(a.hex) ? 2 : 0))) continue;
          cand.push([d, a]);
        }
        cand.sort(function (x, y) { return x[0] - y[0]; });
        dots.sort(function (x, y) { return x[0] - y[0]; });
        // the closest five that are not private; n is the plane's place in dots
        var near = dots.slice(0, 400).map(function (p, n) { return [p[0], p[1], n]; }).filter(function (p) { return p[0] <= wide && !isPrivate(p[1]); }).slice(0, 8);
        dots = dots.slice(0, 400).map(function (p) { return radarDot(p[1], p[0]); });
        var top = cand.slice(0, 3);
        function told(pair) { return describe(pair[1], pair[0], bearing(cfg.lat, cfg.lon, pair[1].lat, pair[1].lon)); }
        return Promise.all(top.map(told)).then(function (planes) {
          return Promise.all(near.map(told)).then(function (five) {
            five.forEach(function (p, i) { p.n = near[i][2]; });
            return [planes, five.filter(function (p) { return p.who !== 'Private plane'; }).slice(0, 5)];
          });
        }).then(function (both) {
          if (halted) return;
          var planes = both[0];
          S.planes = planes;
          if (planes.length) S.last_plane = planes[0];
          seen.clear();
          planes.forEach(function (p) { seen.add(p.id); });
          ok.planes = now();
          tooBusy = false;
          S.radar = wide ? {at: Math.floor(now()), mi: wide, top: both[1], dots: dots} : null;
        });
      }).catch(function (e) {
        misses++;
        tooBusy = !!e && (e.status === 429 || e.status === 503); // the site or adsb.lol is over its limit
        throw e;
      });
    }

    function fetchScores(sport, date) {
      var u = relay + '/v1/scores?sport=' + encodeURIComponent(sport);
      if (FIELDS.indexOf(sport) < 0) u += '&date=' + date;
      return requestJson(fetchFn, u, null, timeoutMs()).then(function (j) {
        return ((j && j.events) || []).filter(function (e) {
          try {
            var ts = e.competitions[0].competitors;
            return !!e.status.type.state && (FIELDS.indexOf(sport) >= 0 || (!!e.id && !!e.date && ts.length === 2 && !!ts[0].team && !!ts[1].team));
          } catch (x) { return false; }
        });
      });
    }

    function pollSports() {
      if (halted) return Promise.resolve(false);
      var feeds = Object.keys(FEEDS).filter(function (k) { return cfg.sports.indexOf(k) >= 0; });
      var n0 = now();
      var nowD = new Date(n0 * 1000);
      var today = localDateStr(new Date(n0 * 1000 - 4 * 3600 * 1000), cfg.tz);
      var pages = {football: [], baseball: [], basketball: [], hockey: [], soccer: []};

      // Ask a league again only when it can have changed: now if a game is on, near the first start, or in 15 minutes.
      function fetchDue(sport) {
        var k = kept[sport];
        if (k && k.day === today && now() < k.again) return Promise.resolve(k.evs);
        return fetchScores(sport, today).then(function (evs) {
          var again = now() + 900, field = FIELDS.indexOf(sport) >= 0;
          evs.forEach(function (e) {
            var state = field ? fieldState(sport, e) : e.status.type.state, at = parseDt(e.date);
            if (state === 'in') again = 0;
            else if (!field && state === 'pre' && at) again = Math.min(again, at.getTime() / 1000);
          });
          kept[sport] = {day: today, evs: evs, again: again};
          return evs;
        });
      }
      var anyLive = false;

      function oneFeed(sport) {
        return fetchDue(sport).then(function (evs) {
          var playing = 0, i;
          for (i = 0; i < evs.length; i++) if (evs[i] && evs[i].status && evs[i].status.type && evs[i].status.type.state === 'in') playing++;
          evs.forEach(function (e) {
            if (!e || !e.status || !e.status.type) return;
            var state = e.status.type.state;
            if (state === 'pre') return;
            var res = scoreGame(sport, e, playing === 1, cfg.teams), v = res[0], notes = res[1];
            if (state === 'in') { anyLive = true; liveSeen.add(e.id); }
            else if (liveSeen.has(e.id)) { if (!finals.has(e.id)) finals.set(e.id, now()); }
            if (!v || (state === 'post' && now() - (finals.get(e.id) || 0) > 1800)) return;
            var ts = compTeams(e);
            var s = ts.map(function (t) { return intScore(t.score); });
            pages[KINDS[sport]].push({
              rank: v - (state === 'post' ? 150 : 0),
              title: titleFor(notes, sport, !!(e.season && e.season.type === 3)),
              status: statusText(sport, e.status),
              teams: ts.map(function (t, idx) {
                return {name: teamName(sport, t), logo: teamLogo(t), score: s[idx], lead: s[idx] > s[1 - idx]};
              })
            });
          });
        });
      }
      var chain = Promise.resolve();
      var failed = 0;
      function miss() { failed++; } // one feed being down must not blank the others
      feeds.forEach(function (sport) { chain = chain.then(function () { return oneFeed(sport).catch(miss); }); });

      return chain.then(function () {
        var out = [];
        Object.keys(pages).forEach(function (kind) {
          var games = pages[kind];
          games.sort(function (a, b) { return b.rank - a.rank; });
          if (games.length) out.push({kind: kind, rank: games[0].rank, games: games.slice(0, 3)});
        });
        var chain3 = Promise.resolve();
        FIELDS.filter(function (k) { return cfg.sports.indexOf(k) >= 0; }).forEach(function (sport) {
          chain3 = chain3.then(function () { return fetchDue(sport); }).catch(function () { miss(); return []; }).then(function (evs) {
            evs.forEach(function (e) {
              var golf = sport === 'golf', major = (golf ? MAJORS : RACES).test(e.name || '');
              var comp = golf ? e.competitions[0] : raceComp(e), rnd = (comp.status && comp.status.period) || 0;
              if (fieldState(sport, e) !== 'in' || (golf && !(major || rnd >= 3))) return;
              anyLive = true;
              var lead = comp.competitors.slice().sort(function (a, b) { return (a.order || 999) - (b.order || 999); }).slice(0, 3)
                .filter(function (c) { return c.athlete; }).map(function (c, n) {
                  var full = String(c.athlete.displayName == null ? '' : c.athlete.displayName), sp = full.indexOf(' ');
                  return {name: sp < 0 ? full : full.slice(sp + 1), score: golf ? (typeof c.score === 'string' ? c.score : 'E') : ORD[n + 1]};
                });
              if (lead.length) out.push({
                kind: golf ? 'golf' : 'racing', rank: major ? 650 : 230, title: String(e.name || '').replace(/^Masters Tournament$/, 'The Masters'),
                status: golf ? (rnd >= 4 ? 'Final round' : 'Round ' + rnd) : rnd ? 'Lap ' + rnd : 'Starting', leaders: lead
              });
            });
          });
        });
        return chain3.then(function () { return out; });
      }).then(function (out) {
        if (failed && failed === cfg.sports.length) throw new Error('No sports feed could be reached');
        out.sort(function (a, b) { return b.rank - a.rank; });
        // Next big game: scan up to 11 days, refreshed every 3 hours.
        if (now() - upAt > 3 * 3600) {
          var found = [];
          var day = 0;
          // Same result as app.py's full scan: days are walked in order, and only the earliest date
          // with a future game can ever be shown, so stop after the first day that has one.
          function scanDay() {
            if (day >= 11) return Promise.resolve();
            var baseMs = n0 * 1000 + day * 86400000;
            var date = localDateStr(new Date(baseMs), cfg.tz);
            var chain2 = Promise.resolve(), hitFuture = false;
            feeds.forEach(function (sport) {
              chain2 = chain2.then(function () {
                return fetchScores(sport, date).then(function (evs) {
                  evs.forEach(function (e) {
                    if (!e || !e.status || !e.status.type || e.status.type.state !== 'pre') return;
                    var res = scoreGame(sport, e, false, cfg.teams);
                    if (res[0] < 260) return;
                    var ts = compTeams(e);
                    var dt = parseDt(e.date);
                    if (dt && dt.getTime() > n0 * 1000) hitFuture = true;
                    found.push({dt: dt, v: res[0], teams: ts.map(function (t) { return teamName(sport, t) || 'TBD'; }).join(' vs ')});
                  });
                });
              });
            });
            return chain2.then(function () {
              if (hitFuture) return;
              day++;
              return scanDay();
            });
          }
          return scanDay().then(function () {
            upcoming = found.filter(function (g) { return g.dt; });
            upAt = now();
            return out;
          }, function () {
            upAt = now() - 3 * 3600 + 600; // live scores still go out; try the calendar again in ten minutes
            return out;
          });
        }
        return out;
      }).then(function (out) {
        var nowDate = new Date(n0 * 1000);
        var soon = upcoming.filter(function (g) { return g.dt.getTime() > nowDate.getTime(); });
        var nxt = null;
        if (soon.length) {
          var keys = soon.map(function (g) { return localDateStr(g.dt, cfg.tz); });
          var first = keys.slice().sort()[0];
          var best = null;
          soon.forEach(function (g, i) {
            if (keys[i] === first && (!best || g.v > best.v)) best = g;
          });
          nxt = {teams: best.teams, when: whenText(best.dt, cfg.tz, nowDate), at: Math.floor(best.dt.getTime() / 1000)};
        }
        if (halted) return false;
        S.sports = out;
        S.next = nxt;
        ok.sports = now();
        return anyLive;
      });
    }

    function pollWeather() {
      if (halted || !hasLocation(cfg)) return Promise.resolve(false);
      var url = openMeteo + '/v1/forecast?latitude=' + cfg.lat + '&longitude=' + cfg.lon +
        '&current=temperature_2m,weather_code&temperature_unit=fahrenheit';
      return requestJson(fetchFn, url, null, timeoutMs()).then(function (j) {
        var c = j && j.current;
        if (!c) throw new Error('Bad weather response');
        var w = c.weather_code;
        var t = w <= 1 ? 'Clear' : w === 2 ? 'Partly cloudy' : w === 3 ? 'Cloudy' : w < 50 ? 'Foggy' :
          (w < 70 || (w >= 80 && w <= 82)) ? 'Rain' : w < 90 ? 'Snow' : 'Storms';
        if (halted) return false;
        S.weather = t + ', ' + pyRound(c.temperature_2m) + '\u00b0';
        ok.weather = now();
        weatherNextAt = now() + 900;
        return true;
      }, function () {
        weatherNextAt = now() + 60;
        return false;
      });
    }

    function pollNews() {
      if (halted) return Promise.resolve(false);
      var keys = cfg.news.filter(function (k) { return k !== 'local' || cfg.news_place; }), feeds = [], failed = 0;
      return Promise.all(keys.map(function (k, i) {
        var u = relay + '/v1/news?feed=' + k + (k === 'local' ? '&place=' + encodeURIComponent(cfg.news_place) : '');
        return requestJson(fetchFn, u, null, timeoutMs()).then(function (j) { feeds[i] = [k, j.items || []]; }, function () { failed++; });
      })).then(function () {
        if (halted) return false;
        feeds = feeds.filter(Boolean);
        if (feeds.length || !failed) S.news = pickNews(feeds, now());
        if (feeds.length) ok.news = now();
        newsNextAt = now() + (failed ? 120 : 900);
        return !failed;
      });
    }

    function isNight() {
      var h = localParts(new Date(now() * 1000), cfg.tz).h;
      return nightHour(h, cfg.night_start, cfg.night_end);
    }
    function msToNextHour() {
      var ms = now() * 1000;
      var p = localParts(new Date(ms), cfg.tz);
      var into = p.mi * 60 + p.s + (ms / 1000 - Math.floor(ms / 1000));
      return Math.max(1000, (3600 - into) * 1000 + 200);
    }

    function snapshot() {
      var t = now(), h = localParts(new Date(t * 1000), cfg.tz).h;
      var out = {
        planes: S.planes.slice(), sports: S.sports.slice(), next: S.next, weather: S.weather,
        last_plane: S.last_plane, news: t - ok.news > 7200 ? [] : S.news.slice(), radar: S.radar, offline: false, night: false, tz: cfg.tz
      };
      if (t - ok.planes > 130) { // two missed answers
        out.planes = []; out.radar = null;
        if (tooBusy) out.busy = true;
      }
      if (t - ok.sports > 660) out.sports = []; // idle polls are 5 minutes apart
      if (t - ok.weather > 7200) out.weather = null;
      out.offline = !out.busy && t - Math.max(ok.planes, ok.sports, ok.weather) > 180 && t - started > 60;
      if (preview) out.preview = {ready: !!pulled, left: previewLeft(), failed: !pulled && misses >= 5};
      if (!hasLocation(cfg)) {
        out.setup = {url: startUrl(), code: null};
        out.night = out.offline = false;
        return out;
      }
      out.night = nightHour(h, cfg.night_start, cfg.night_end);
      return out;
    }

    function update(ns) {
      var old = cfg;
      var next = tidy(Object.assign({}, cfg, ns || {}));
      var moved = old.lat !== next.lat || old.lon !== next.lon || old.tz !== next.tz;
      cfg = next;
      if (moved) {
        pulled = null; misses = 0;
        S.planes = []; S.last_plane = null; S.weather = null; S.radar = null;
        seen.clear();
        weatherNextAt = 0;
      }
      S.sports = []; S.next = null; kept = {};
      if (JSON.stringify([old.news, old.news_place]) !== JSON.stringify([next.news, next.news_place])) { S.news = []; newsNextAt = 0; }
      upAt = 0; // refresh scores and rescan for the next big game at once
      return {moved: moved || old.radar !== next.radar, settings: cfg};
    }

    return {
      cfg: function () { return cfg; },
      now: now,
      hasLocation: function () { return hasLocation(cfg); },
      isNight: isNight,
      msToNextHour: msToNextHour,
      weatherDue: function () { return now() >= weatherNextAt; },
      pollPlanes: pollPlanes,
      pollSports: pollSports,
      pollWeather: pollWeather,
      pollNews: pollNews,
      newsDue: function () { return cfg.news.length > 0 && now() >= newsNextAt; },
      hadPlanes: function () { return ok.planes > 0; },
      preview: preview,
      snapshot: snapshot,
      update: update,
      describe: describe,
      grace: function () { started = now(); }, // after a pause, give the feeds a minute before saying offline
      halt: function () { halted = true; }
    };
  }

  function startUrl() {
    try {
      if (typeof location !== 'undefined' && location.href) {
        return new URL('start.html', location.href.split('#')[0].split('?')[0]).href;
      }
    } catch (e) {}
    return 'start.html';
  }

  // ---------- schedule: polite polling, paused while hidden and (planes, weather) at night ----------
  var DELAY = {planes: 60000, busy: 600000, sportsLive: 60000, sportsIdle: 300000, weather: 900000, weatherErr: 60000};

  function start(settings, opts) {
    opts = opts || {};
    var session = createSession(settings, opts);
    var doc = opts.document || (typeof document !== 'undefined' ? document : null);
    var setT = opts.setTimeout || setTimeout;
    var clearT = opts.clearTimeout || clearTimeout;
    var setI = opts.setInterval || setInterval;
    var clearI = opts.clearInterval || clearInterval;
    var stopped = false;
    var hidden = doc ? (doc.visibilityState === 'hidden' || !!doc.hidden) : false;
    var timers = {planes: null, sports: null, weather: null, news: null};
    var busy = {planes: false, sports: false, weather: false, news: false};
    var rerun = {planes: false, sports: false, weather: false, news: false};
    var hourTimer = null, firstTries = 0;

    function wanted(name) {
      if (stopped || !session.hasLocation()) return false;
      if (hidden) return false;
      return !session.isNight(); // the night screen shows only the clock
    }
    function clearFeedTimer(name) {
      if (timers[name] != null) { clearT(timers[name]); timers[name] = null; }
    }
    function runFeed(name) {
      if (!wanted(name)) { clearFeedTimer(name); return; }
      if (busy[name]) { rerun[name] = true; return; }
      clearFeedTimer(name);
      busy[name] = true;
      var p;
      if (name === 'planes') p = session.pollPlanes().then(function () { return session.preview ? 5000 : DELAY.planes; }); // a preview only redraws its one answer
      else if (name === 'sports') {
        p = session.pollSports().then(function (live) { return live ? DELAY.sportsLive : DELAY.sportsIdle; });
      } else if (name === 'news') {
        p = session.pollNews().then(function (good) { return good ? 900000 : 120000; });
      } else {
        p = session.pollWeather().then(function (good) { return good ? DELAY.weather : DELAY.weatherErr; });
      }
      p.then(function (delay) {
        busy[name] = false;
        if (stopped) return;
        if (rerun[name]) { rerun[name] = false; runFeed(name); return; }
        if (!wanted(name)) return;
        timers[name] = setT(function () { timers[name] = null; runFeed(name); }, delay);
      }, function (err) {
        busy[name] = false;
        if (stopped) return;
        if (rerun[name]) { rerun[name] = false; runFeed(name); return; }
        if (!wanted(name)) return;
        var delay = name === 'weather' ? DELAY.weatherErr : name === 'sports' ? DELAY.sportsIdle : DELAY.planes;
        if (session.preview && name === 'planes') delay = 1000;
        else if (err && err.status === 429) delay = DELAY.busy; // over the daily limit, so asking again soon is pointless
        else if (name === 'planes' && firstTries < 2 && !session.hadPlanes()) { firstTries++; delay = 15000; } // a new board should not start with an empty minute
        else if (err && err.wait) delay = Math.max(delay, Math.min(DELAY.busy, err.wait * 1000));
        timers[name] = setT(function () { timers[name] = null; runFeed(name); }, delay);
      });
    }
    function scheduleHourCheck() {
      if (stopped) return;
      if (hourTimer != null) { clearT(hourTimer); hourTimer = null; }
      hourTimer = setT(function () { hourTimer = null; check(); }, session.msToNextHour());
    }
    var resting = true;
    function check() {
      if (stopped) return;
      var active = wanted('planes');
      if (active && resting) session.grace();
      resting = !active;
      if (wanted('planes')) { if (!busy.planes && timers.planes == null) runFeed('planes'); }
      else clearFeedTimer('planes');
      if (wanted('sports')) { if (!busy.sports && timers.sports == null) runFeed('sports'); }
      else clearFeedTimer('sports');
      if (wanted('weather')) {
        if (!busy.weather && timers.weather == null && session.weatherDue()) runFeed('weather');
      } else clearFeedTimer('weather');
      if (wanted('news')) {
        if (!busy.news && timers.news == null && session.newsDue()) runFeed('news');
      } else clearFeedTimer('news');
      scheduleHourCheck();
    }
    function onVis() {
      hidden = doc.visibilityState === 'hidden' || !!doc.hidden;
      if (hidden) {
        resting = true;
        clearFeedTimer('planes'); clearFeedTimer('sports'); clearFeedTimer('weather'); clearFeedTimer('news');
      } else {
        check();
      }
    }
    function pauseAll() {
      clearFeedTimer('planes'); clearFeedTimer('sports'); clearFeedTimer('weather'); clearFeedTimer('news');
    }
    if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', onVis);

    check();

    return {
      snapshot: function () { return session.snapshot(); },
      update: function (ns) {
        var r = session.update(ns);
        if (timers.sports != null) clearFeedTimer('sports');
        if (r.moved) {
          clearFeedTimer('planes'); clearFeedTimer('weather');
          if (busy.planes) rerun.planes = true;
          if (busy.weather) rerun.weather = true;
        }
        if (busy.sports) rerun.sports = true;
        if (session.newsDue()) { clearFeedTimer('news'); if (busy.news) rerun.news = true; }
        if (!hidden) check();
        scheduleHourCheck();
        return r;
      },
      stop: function () {
        if (stopped) return;
        stopped = true;
        session.halt();
        pauseAll();
        if (hourTimer != null) { clearT(hourTimer); hourTimer = null; }
        if (doc && doc.removeEventListener) doc.removeEventListener('visibilitychange', onVis);
      },
      _session: session
    };
  }

  // ---------- address lookup and team list ----------
  function geocode(q, opts) {
    opts = opts || {};
    var fetchFn = opts.fetch || defaultFetch;
    var relay = trimSlash(opts.relay || '');
    var openMeteo = trimSlash(opts.openMeteo || 'https://api.open-meteo.com');
    return requestJson(fetchFn, relay + '/v1/geocode', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({q: String(q == null ? '' : q)})
    }, 15000).then(function (j) {
      var lat = pyRound(Number(j.lat), 3), lon = pyRound(Number(j.lon), 3);
      if (!isNum(lat) || !isNum(lon)) {
        return Promise.reject(new Error('Could not find that address. Try just the street, town and ZIP code.'));
      }
      return requestJson(fetchFn,
        openMeteo + '/v1/forecast?latitude=' + lat + '&longitude=' + lon + '&current=weather_code&timezone=auto',
        null, 12000).then(function (w) {
        var tz = w && validTz(w.timezone) ? w.timezone : deviceTz();
        return {lat: lat, lon: lon, tz: tz, label: j.label == null ? '' : String(j.label)};
      }, function () {
        return {lat: lat, lon: lon, tz: deviceTz(), label: j.label == null ? '' : String(j.label)};
      });
    });
  }

  var teamCache = new Map();
  function teams(sport, opts) {
    opts = opts || {};
    var fetchFn = opts.fetch || defaultFetch;
    var relay = trimSlash(opts.relay || '');
    var key = relay + '|' + sport;
    if (teamCache.has(key)) return Promise.resolve(teamCache.get(key));
    return requestJson(fetchFn, relay + '/v1/teams?sport=' + encodeURIComponent(sport), null, 15000).then(function (j) {
      var list = Array.isArray(j.teams) ? j.teams.map(String) : [];
      teamCache.set(key, list);
      return list;
    });
  }

  var api = {
    start: start,
    geocode: geocode,
    teams: teams,
    SPORTS: SPORTS, TEAM_SPORTS: Object.keys(KINDS), DEFAULT_SPORTS: DEFAULT_SPORTS, NEWS: NEWS,
    // exposed for tests and for anyone porting further
    _test: {
      SPORTS: SPORTS, FEEDS: FEEDS, NEWS: NEWS, pickNews: pickNews, COMPASS: COMPASS, NATIONAL: NATIONAL, MAJORS: MAJORS, GULF: GULF,
      AIRLINES: AIRLINES, TYPES: TYPES, ART: ART, DELAY: DELAY,
      miles: miles, bearing: bearing, routeOk: routeOk, city: city, pyRound: pyRound, evenRound: evenRound,
      scoreGame: scoreGame, statusText: statusText, titleFor: titleFor, teamName: teamName, whenText: whenText,
      parseDt: parseDt, localParts: localParts, localDateStr: localDateStr, nightHour: nightHour,
      normalizeSettings: normalizeSettings, createSession: createSession, deviceTz: deviceTz
    }
  };
  global.BoardEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
