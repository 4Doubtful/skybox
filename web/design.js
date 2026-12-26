/* How a board looks. A design is a short list of choices, never code, and never holds a place or an address.
   Used by the board, the design page and the wallpaper builds. */
(function (root) {
  'use strict';
  var FONTS = {
    bold: { name: 'Bold serif', file: 'dmserif.ttf' }, elegant: { name: 'Elegant serif', file: 'elegant.woff2' },
    slab: { name: 'Slab', file: 'zilla.woff2' }, round: { name: 'Round', file: 'jost.woff2' },
    clean: { name: 'Clean', file: 'inter.woff2' }, legible: { name: 'Extra easy to read', file: 'atkinson.woff2' }
  };
  var PAGES = { sports: 'Scores', planes: 'Planes', clock: 'Clock' };
  var BASE = {
    name: '', bg: '#f5eee0', ink: '#1b1814', accent: '#a3201d', font: 'bold', size: 'normal',
    pages: ['sports', 'planes'], secs: { sports: 14, planes: 12, clock: 10 }, weather: true, corner: true, strip: true
  };
  var TEMPLATES = {
    newspaper: { name: 'Newspaper' },
    dark: { name: 'Dark', bg: '#14181f', ink: '#f3efe6', accent: '#ffb454', font: 'clean' },
    ballpark: { name: 'Ballpark', bg: '#143c2e', ink: '#f7f1df', accent: '#f4c95d', font: 'slab' },
    sky: { name: 'Blue sky', bg: '#dceaf5', ink: '#12304a', accent: '#b3261e', font: 'round' },
    white: { name: 'Clean white', bg: '#ffffff', ink: '#111111', accent: '#0b57d0', font: 'clean' },
    team: { name: 'Team colors', bg: '#1a1a1c', ink: '#ffffff', accent: '#ff6b6b', font: 'slab' }
  };
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  /** Anything in, a safe complete design out. Unknown or broken parts fall back to the Newspaper look. */
  function clean(d) {
    if (typeof d === 'string') d = decode(d);
    d = d && typeof d === 'object' ? d : {};
    var out = { name: typeof d.name === 'string' ? d.name.replace(/\s+/g, ' ').trim().slice(0, 40) : '' };
    ['bg', 'ink', 'accent'].forEach(function (k) { out[k] = typeof d[k] === 'string' && /^#[0-9a-f]{6}$/i.test(d[k]) ? d[k].toLowerCase() : BASE[k]; });
    out.font = typeof d.font === 'string' && has(FONTS, d.font) ? d.font : BASE.font;
    out.size = d.size === 'large' ? 'large' : 'normal';
    var pages = Array.isArray(d.pages) ? d.pages.filter(function (p, i, a) { return typeof p === 'string' && has(PAGES, p) && a.indexOf(p) === i; }) : [];
    out.pages = pages.length ? pages : BASE.pages.slice();
    out.secs = {};
    Object.keys(PAGES).forEach(function (k) { var n = Math.round(Number(d.secs && d.secs[k])); out.secs[k] = n >= 5 && n <= 120 ? n : BASE.secs[k]; });
    ['weather', 'corner', 'strip'].forEach(function (k) { out[k] = typeof d[k] === 'boolean' ? d[k] : BASE[k]; });
    return out;
  }
  function template(k) { return clean(Object.assign({}, BASE, TEMPLATES[k])); }

  /** A design as a short code that can go in a link or be pasted. */
  function encode(d) {
    var bytes = new TextEncoder().encode(JSON.stringify(clean(d))), s = '';
    bytes.forEach(function (b) { s += String.fromCharCode(b); });
    return 'sky1.' + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decode(text) { // null when it is not a design code
    var m = /sky1\.([A-Za-z0-9_-]{10,2000})/.exec(String(text || ''));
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
  function readable(d) { return { text: contrast(d.ink, d.bg) >= 7, accent: contrast(d.accent, d.bg) >= 4.5 }; }
  /** Moves the text and highlight colours toward black or white until they can be read. */
  function fix(d) {
    var out = clean(d), end = contrast('#ffffff', out.bg) > contrast('#000000', out.bg) ? '#ffffff' : '#000000';
    [['ink', 7], ['accent', 4.5]].forEach(function (p) {
      var start = out[p[0]];
      for (var t = 0; t <= 1.001 && contrast(out[p[0]], out.bg) < p[1]; t += 0.05) out[p[0]] = mix(start, end, Math.min(1, t));
    });
    return out;
  }
  function vars(d) {
    var stock = d.bg === BASE.bg && d.ink === BASE.ink;
    return {
      '--bg': d.bg, '--ink': d.ink, '--red': d.accent,
      '--soft': stock ? '#5a5145' : mix(d.ink, d.bg, 0.22), '--line': stock ? '#b9ad97' : mix(d.ink, d.bg, 0.65),
      '--blend': light(d.bg) > 0.35 ? 'multiply' : 'normal' // ink on paper for light pages, plain cutouts on dark ones
    };
  }
  root.SkyboxDesign = { FONTS: FONTS, PAGES: PAGES, TEMPLATES: TEMPLATES, clean: clean, template: template, encode: encode, decode: decode, contrast: contrast, readable: readable, fix: fix, vars: vars };
})(typeof window !== 'undefined' ? window : globalThis);
