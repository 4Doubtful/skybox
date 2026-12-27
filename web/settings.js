// Shared by the website's setup page and the Raspberry Pi's: screen times and the team search.
(function (global) {
  'use strict';
  var TIMES = {sports: 'Each game or sport', planes: 'Planes', radar: 'Radar', news: 'Each headline', clock: 'Clock'};
  var plain = function (s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
  var el = function (tag, props) { var e = Object.assign(document.createElement(tag), props || {}); for (var i = 2; i < arguments.length; i++) e.append(arguments[i]); return e; };

  /** Number boxes for the seconds each screen stays up. Returns a function that copies them into a design. */
  function times(box, design) {
    var SD = global.SkyboxDesign, now = SD.clean(design).secs, ins = {};
    box.replaceChildren.apply(box, Object.keys(TIMES).map(function (k) {
      ins[k] = el('input', {type: 'number', min: SD.SECS[0], max: SD.SECS[1], step: 1, required: true, inputMode: 'numeric', value: now[k]});
      return el('label', {className: 'time'}, el('span', {textContent: TIMES[k]}), ins[k], el('span', {textContent: 'sec'}));
    }));
    return function (d) { var changed = false; Object.keys(ins).forEach(function (k) { var n = Math.round(+ins[k].value); if (d.secs[k] !== n) { d.secs[k] = n; changed = true; } }); return changed; };
  }

  /** Teams matching what was typed, best first. index: [[name, [sport keys]]] */
  function find(index, names, text, max) {
    var college = function (t) { return t[1].every(function (k) { return k === 'cfb' || k === 'cbb'; }) ? 1 : 0; }; // pro teams first
    var words = plain(text).split(/\s+/).filter(Boolean), q = words.join(' ');
    if (!q) return [];
    return index.map(function (t) {
      var n = plain(t[0]), all = n + ' ' + plain(t[1].map(function (k) { return names[k]; }).join(' '));
      if (!words.every(function (w) { return all.indexOf(w) >= 0; })) return null;
      return [n === q ? 0 : n.indexOf(q) === 0 ? 1 : words.every(function (w) { return (' ' + n).indexOf(' ' + w) >= 0; }) ? 2 : words.every(function (w) { return n.indexOf(w) >= 0; }) ? 3 : 4, t];
    }).filter(Boolean).sort(function (a, b) { return a[0] - b[0] || college(a[1]) - college(b[1]) || a[1][0].localeCompare(b[1][0]); }).slice(0, max || 8).map(function (x) { return x[1]; });
  }

  /** o: input, list, names {key: label}, sports [keys], load(key) -> Promise<names>, has(name), add(name, sport keys) -> what to tell the person */
  function search(o) {
    var index = null, loading = null, missing = 0;
    function load() {
      if (loading) return loading;
      var by = new Map(); missing = 0;
      return loading = Promise.all(o.sports.map(function (k) { return o.load(k).then(function (l) { return [k, l]; }, function () { missing++; return [k, []]; }); })).then(function (r) {
        r.forEach(function (x) { x[1].forEach(function (n) { if (!by.has(n)) by.set(n, []); by.get(n).push(x[0]); }); });
        index = Array.from(by); if (missing) loading = null; // try the missing ones again next time
        draw();
      });
    }
    function draw() {
      var text = o.input.value.trim(), note = function (t) { return el('p', {className: 'none', textContent: t}); };
      if (!text) return o.list.replaceChildren();
      if (!index) return o.list.replaceChildren(note('Loading teams…'));
      var hits = find(index, o.names, text), kids = hits.map(function (t) {
        var had = o.has(t[0]), b = el('button', {type: 'button', className: 'hit', disabled: had}, el('b', {textContent: t[0]}), el('span', {textContent: (had ? 'Added. ' : '') + t[1].map(function (k) { return o.names[k]; }).join(', ')}));
        b.onclick = function () { choose(t); }; return b;
      });
      if (!hits.length) kids.push(note(missing ? 'Not found. Some sports didn’t load, so try again in a minute.' : 'No team found. Try the city or the team’s name.'));
      o.list.replaceChildren.apply(o.list, kids);
    }
    function choose(t) { var said = o.add(t[0], t[1]); o.input.value = ''; o.list.replaceChildren(el('p', {className: 'none', textContent: said})); o.input.focus(); }
    o.input.onfocus = load;
    o.input.oninput = function () { load(); draw(); };
    o.input.onkeydown = function (e) { if (e.key !== 'Enter') return; e.preventDefault(); if (!index) return; var t = find(index, o.names, o.input.value).filter(function (x) { return !o.has(x[0]); })[0]; if (t) choose(t); };
  }
  global.SkyboxForm = {times: times, search: search, find: find};
})(globalThis);
