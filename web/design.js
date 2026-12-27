/* How a board looks. A design is a short list of choices, never code, and never holds a place or an address.
   Used by the board, the design page and the wallpaper builds. */
(function (root) {
  'use strict';
  var FONTS = {
    bold: { name: 'Bold serif', file: 'dmserif.ttf' }, elegant: { name: 'Elegant serif', file: 'elegant.woff2' },
    slab: { name: 'Slab', file: 'zilla.woff2' }, round: { name: 'Round', file: 'jost.woff2' },
    clean: { name: 'Clean', file: 'inter.woff2' }, legible: { name: 'Extra easy to read', file: 'atkinson.woff2' },
    tech: { name: 'Technical', file: 'saira.woff2' }
  };
  var PAGES = { sports: 'Scores', planes: 'Planes', news: 'News', clock: 'Clock', radar: 'Radar of every flight' };
  // Pieces of a self-arranged screen: a grid 6 wide and 4 high, and how much of it each size takes.
  var PIECES = {
    sports: { name: 'Scores', s: [2, 2], m: [3, 2], l: [4, 3] }, planes: { name: 'Planes', s: [2, 2], m: [3, 2], l: [4, 3] },
    clock: { name: 'Clock', s: [2, 1], m: [3, 2], l: [6, 2] }, weather: { name: 'Weather', s: [2, 1], m: [3, 1], l: [3, 2] },
    news: { name: 'News', s: [3, 1], m: [6, 1], l: [6, 2] }
  };
  var ARRANGEMENTS = {
    score: { name: 'Big score', layout: [['sports', 0, 0, 'l'], ['clock', 4, 0, 's'], ['planes', 4, 1, 's'], ['weather', 0, 3, 'm'], ['news', 3, 3, 's']] },
    plane: { name: 'Big plane', layout: [['planes', 0, 0, 'l'], ['clock', 4, 0, 's'], ['sports', 4, 1, 's'], ['weather', 0, 3, 'm'], ['news', 3, 3, 's']] },
    split: { name: 'Side by side', layout: [['sports', 0, 1, 'm'], ['planes', 3, 1, 'm'], ['clock', 0, 0, 's'], ['weather', 3, 0, 'm'], ['news', 0, 3, 'm']] },
    bedside: { name: 'Bedside', layout: [['clock', 0, 0, 'l'], ['planes', 0, 2, 'm'], ['weather', 3, 2, 'l']] }
  };
  // paper: pages like a newspaper. hud: one big dial beside the details, like a heads-up display.
  var STYLES = { paper: 'Classic pages', hud: 'Heads-up display' };
  var SECS = [5, 600]; // shortest and longest a page may stay up, in seconds
  var RADAR = [5, 10, 25, 50, 100]; // how far the radar can look, in miles
  var BASE = {
    name: '', style: 'paper', bg: '#f5eee0', ink: '#1b1814', accent: '#a3201d', font: 'bold', size: 'normal',
    pages: ['sports', 'planes', 'news'], secs: { sports: 14, planes: 12, news: 12, clock: 10, radar: 60 }, weather: true, corner: true, strip: true, logos: true,
    numFont: '', numSize: 'normal', num: '', clock24: false, metric: false, celsius: false, pics: 'normal', gap: 'normal', lines: true, layout: null, radarMi: 25
  };
  var TEMPLATES = {
    newspaper: { name: 'Newspaper' },
    dark: { name: 'Dark', bg: '#14181f', ink: '#f3efe6', accent: '#ffb454', font: 'clean' },
    ballpark: { name: 'Ballpark', bg: '#143c2e', ink: '#f7f1df', accent: '#f4c95d', font: 'slab' },
    sky: { name: 'Blue sky', bg: '#dceaf5', ink: '#12304a', accent: '#b3261e', font: 'round' },
    white: { name: 'Clean white', bg: '#ffffff', ink: '#111111', accent: '#0b57d0', font: 'clean' },
    team: { name: 'Team colors', bg: '#1a1a1c', ink: '#ffffff', accent: '#ff6b6b', font: 'slab' },
    hud: { name: 'Heads-up', style: 'hud', bg: '#08131b', ink: '#dcf1f7', accent: '#5ccfe6', font: 'tech' }
  };
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  /** Anything in, a safe complete design out. Unknown or broken parts fall back to the Newspaper look. */
  function clean(d) {
    if (typeof d === 'string') d = decode(d);
    d = d && typeof d === 'object' ? d : {};
    var out = { name: typeof d.name === 'string' ? d.name.replace(/\s+/g, ' ').trim().slice(0, 40) : '' };
    ['bg', 'ink', 'accent'].forEach(function (k) { out[k] = typeof d[k] === 'string' && /^#[0-9a-f]{6}$/i.test(d[k]) ? d[k].toLowerCase() : BASE[k]; });
    out.font = typeof d.font === 'string' && has(FONTS, d.font) ? d.font : BASE.font;
    out.style = typeof d.style === 'string' && has(STYLES, d.style) ? d.style : BASE.style;
    out.size = d.size === 'large' ? 'large' : 'normal';
    var pages = Array.isArray(d.pages) ? d.pages.filter(function (p, i, a) { return typeof p === 'string' && has(PAGES, p) && a.indexOf(p) === i; }) : [];
    if (pages.length && d.v !== 2 && pages.indexOf('news') < 0) pages.push('news'); // designs from before news existed
    out.pages = pages.length ? pages : BASE.pages.slice();
    out.secs = {};
    Object.keys(PAGES).forEach(function (k) { var n = Math.round(Number(d.secs && d.secs[k])); if (k === 'radar' && n === 24) n = BASE.secs.radar; /* the old default, too short for the pop-ups */ out.secs[k] = n >= SECS[0] && n <= SECS[1] ? n : BASE.secs[k]; });
    out.numFont = typeof d.numFont === 'string' && has(FONTS, d.numFont) ? d.numFont : '';
    out.num = typeof d.num === 'string' && /^#[0-9a-f]{6}$/i.test(d.num) ? d.num.toLowerCase() : '';
    [['numSize', ['small', 'normal', 'large']], ['pics', ['off', 'small', 'normal']], ['gap', ['compact', 'normal', 'roomy']]].forEach(function (p) { out[p[0]] = p[1].indexOf(d[p[0]]) >= 0 ? d[p[0]] : 'normal'; });
    out.layout = cleanLayout(d.layout);
    out.radarMi = RADAR.indexOf(d.radarMi) >= 0 ? d.radarMi : BASE.radarMi;
    out.v = 2;
    ['weather', 'corner', 'strip', 'clock24', 'metric', 'celsius', 'lines', 'logos'].forEach(function (k) { out[k] = typeof d[k] === 'boolean' ? d[k] : BASE[k]; });
    return out;
  }
  /** Pieces that are known, on the grid, used once and not on top of each other. */
  function cleanLayout(l) {
    if (!Array.isArray(l)) return null;
    var out = [];
    l.forEach(function (p) {
      if (!Array.isArray(p) || typeof p[0] !== 'string' || !has(PIECES, p[0]) || ['s', 'm', 'l'].indexOf(p[3]) < 0) return;
      if (out.some(function (q) { return q[0] === p[0]; }) || !fits(out, p)) return;
      out.push([p[0], p[1], p[2], p[3]]);
    });
    return out.length ? out : null;
  }
  function span(p) { return PIECES[p[0]][p[3]]; }
  function fits(others, p) {
    var a = span(p), x = p[1], y = p[2];
    if (x !== Math.floor(x) || y !== Math.floor(y) || !(x >= 0 && y >= 0 && x + a[0] <= 6 && y + a[1] <= 4)) return false;
    return !others.some(function (q) { var b = span(q); return x < q[1] + b[0] && q[1] < x + a[0] && y < q[2] + b[1] && q[2] < y + a[1]; });
  }
  /** Puts a piece as close as it can to where it was dropped, moving others out of the way. Null when there is no room. */
  function place(layout, p) {
    var a = span(p), want = [p[0], Math.max(0, Math.min(6 - a[0], p[1])), Math.max(0, Math.min(4 - a[1], p[2])), p[3]];
    var rest = (layout || []).filter(function (q) { return q[0] !== p[0]; });
    // Biggest pieces first, since they have the fewest places to go. Keeps the answer that moves things least.
    rest.sort(function (a, b) { return span(b)[0] * span(b)[1] - span(a)[0] * span(a)[1]; });
    var best = null, least = Infinity;
    (function next(out, i, far) {
      if (far >= least) return;
      if (i === rest.length) { best = out; least = far; return; }
      var q = rest[i], spots = [];
      for (var y = 0; y < 4; y++) for (var x = 0; x < 6; x++) {
        var t = [q[0], x, y, q[3]];
        if (fits(out, t)) spots.push([Math.abs(x - q[1]) + Math.abs(y - q[2]), t]);
      }
      spots.sort(function (a, b) { return a[0] - b[0]; });
      spots.forEach(function (o) { next(out.concat([o[1]]), i + 1, far + o[0]); });
    })([want], 0, 0);
    return best;
  }
  function template(k) { return clean(Object.assign({}, BASE, TEMPLATES[k])); }

  /** A design as a short code that can go in a link or be pasted. */
  function encode(d) {
    var bytes = new TextEncoder().encode(JSON.stringify(clean(d))), s = '';
    bytes.forEach(function (b) { s += String.fromCharCode(b); });
    return 'sky1.' + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decode(text) { // null when it is not a design code
    var m = /sky1\.([A-Za-z0-9_-]{10,4000})/.exec(String(text || ''));
    if (!m) return null;
    try {
      var s = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
      var d = JSON.parse(new TextDecoder().decode(Uint8Array.from(s, function (c) { return c.charCodeAt(0); })));
      return d && typeof d === 'object' && !Array.isArray(d) ? clean(d) : null;
    } catch (e) { return null; }
  }

  function rgb(h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); }
  function light(h) { // WCAG relative luminance
    var c = rgb(h).map(function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) { var x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function mix(a, b, t) { var x = rgb(a), y = rgb(b); return '#' + x.map(function (v, i) { return Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0'); }).join(''); }
  function readable(d) { return { text: contrast(d.ink, d.bg) >= 7, accent: contrast(d.accent, d.bg) >= 4.5, numbers: !d.num || contrast(d.num, d.bg) >= 4.5 }; }
  /** Moves the text and highlight colours toward black or white until they can be read. */
  function fix(d) {
    var out = clean(d), end = contrast('#ffffff', out.bg) > contrast('#000000', out.bg) ? '#ffffff' : '#000000';
    [['ink', 7], ['accent', 4.5], ['num', 4.5]].forEach(function (p) {
      var start = out[p[0]];
      if (!start) return;
      for (var t = 0; t <= 1.001 && contrast(out[p[0]], out.bg) < p[1]; t += 0.05) out[p[0]] = mix(start, end, Math.min(1, t));
    });
    return out;
  }
  function vars(d) {
    var stock = d.bg === BASE.bg && d.ink === BASE.ink;
    return {
      '--bg': d.bg, '--ink': d.ink, '--red': d.accent,
      '--soft': stock ? '#5a5145' : mix(d.ink, d.bg, 0.22), '--line': !d.lines ? 'transparent' : stock ? '#b9ad97' : mix(d.ink, d.bg, 0.65), '--num': d.num || 'inherit',
      '--ring': mix(d.ink, d.bg, 0.72),
      '--blend': light(d.bg) > 0.35 ? 'multiply' : 'normal' // ink on paper for light pages, plain cutouts on dark ones
    };
  }
  root.SkyboxDesign = { PIECES: PIECES, ARRANGEMENTS: ARRANGEMENTS, place: place, FONTS: FONTS, PAGES: PAGES, STYLES: STYLES, RADAR: RADAR, SECS: SECS, TEMPLATES: TEMPLATES, clean: clean, template: template, encode: encode, decode: decode, contrast: contrast, readable: readable, fix: fix, mix: mix, vars: vars };
})(typeof window !== 'undefined' ? window : globalThis);
