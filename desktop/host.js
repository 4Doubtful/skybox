// Connects the board to the settings panel of Wallpaper Engine or Lively. build.py fills in the relay address.
(function () {
  'use strict';
  var RELAY = '__RELAY__', KEY = 'planesandscores.spot';
  var SPORTS = ['cfb', 'nfl', 'mlb', 'golf', 'nba', 'cbb', 'nhl', 'mls', 'epl', 'ucl', 'nascar', 'f1'];
  var NEWS = ['top', 'world', 'sports', 'aviation', 'local'];
  var v = {address: '', radius: 8, radar: false, radarmiles: 25, cfb: true, nfl: true, mlb: true, golf: true, nba: true, cbb: true, nhl: true, mls: false, epl: false, ucl: false, nascar: false, f1: false, teams: '',
    newstop: false, newsworld: false, newssports: false, newsaviation: false, newslocal: false, newsplace: '', nightstart: 23, nightend: 7, design: ''};
  var host = window.BOARD_HOST = {relay: RELAY, settings: null, message: 'Type your address in this wallpaper\u2019s settings.'};
  var spot = null, timer = 0, ask = 0;
  try { spot = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}

  function hour(x, d) { x = Math.round(Number(x)); return x >= 0 && x <= 23 ? x : d; }
  function look() { // the pasted design, plus the radar page when it is ticked here
    var d = window.SkyboxDesign.clean(String(v.design));
    if (v.radar) {
      if (d.pages.indexOf('radar') < 0) d.pages.push('radar');
      d.radarMi = window.SkyboxDesign.RADAR.reduce(function (a, b) { return Math.abs(b - v.radarmiles) < Math.abs(a - v.radarmiles) ? b : a; }); // the slider goes to the nearest choice
    }
    return d;
  }
  function show() {
    var ready = RELAY && spot && spot.for === v.address && v.address;
    host.settings = ready ? {
      lat: spot.lat, lon: spot.lon, tz: spot.tz, radius_mi: Math.round(Number(v.radius)) || 8,
      sports: SPORTS.filter(function (s) { return v[s]; }),
      news: NEWS.filter(function (n) { return v['news' + n]; }), news_place: String(v.newsplace),
      teams: String(v.teams).split(',').map(function (t) { return t.trim(); }).filter(Boolean),
      night_start: hour(v.nightstart, 23), night_end: hour(v.nightend, 7), design: look()
    } : null;
    if (window.boardSettings) window.boardSettings(host.settings); // before the board is ready it reads host.settings itself
  }
  function find() {
    var mine = ++ask, address = v.address;
    host.message = 'Finding your address\u2026';
    show();
    window.BoardEngine.geocode(address, {relay: RELAY}).then(function (g) {
      if (mine !== ask) return;
      spot = {for: address, lat: g.lat, lon: g.lon, tz: g.tz};
      try { localStorage.setItem(KEY, JSON.stringify(spot)); } catch (e) {}
      show();
    }, function (e) {
      if (mine !== ask) return;
      host.message = e && /find that address/.test(e.message) ? e.message : 'Waiting for the internet. This will try again.';
      show();
      if (!/find that address/.test(e && e.message)) timer = setTimeout(find, 60000); // computers often start before the network is up
    });
  }
  function changed() { // Lively reports every key press, so wait until typing stops
    clearTimeout(timer);
    timer = setTimeout(function () {
      v.address = String(v.address).trim();
      ask++;
      if (!RELAY) host.message = 'This copy was built without a data address.';
      else if (!v.address) host.message = 'Type your address in this wallpaper\u2019s settings.';
      else if (!spot || spot.for !== v.address) return find();
      show();
    }, 1500);
  }

  window.wallpaperPropertyListener = { // Wallpaper Engine
    applyUserProperties: function (p) {
      Object.keys(v).forEach(function (k) { if (p[k]) v[k] = p[k].value; });
      changed();
    }
  };
  window.livelyPropertyListener = function (name, val) { // Lively
    if (name in v) { v[name] = val; changed(); }
  };
  changed();
})();
