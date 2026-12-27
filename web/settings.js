// Shared by the website's setup page and the Raspberry Pi's: screen times and the team search.
(function (global) {
  'use strict';
  var TIMES = {sports: 'Each game or sport', planes: 'Planes', radar: 'Radar', news: 'Each headline', clock: 'Big clock'};
  var plain = function (s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
  var el = function (tag, props) { var e = Object.assign(document.createElement(tag), props || {}); for (var i = 2; i < arguments.length; i++) e.append(arguments[i]); return e; };

  /** One row per screen: a tick box and its seconds. 0 seconds and unticked mean the same thing, off.
      radar: the distance menu, which has its own Off. Returns a function that copies the rows into a design. */
  function times(box, design, radar) {
    var SD = global.SkyboxDesign, d0 = SD.clean(design), rows = {}, own = d0.layout; // on an arranged screen the pieces decide what shows
    var keys = Object.keys(TIMES).filter(function (k) { return !own || k === 'radar' || (k !== 'clock' && own.some(function (p) { return p[0] === k; })); });
    box.replaceChildren.apply(box, keys.map(function (k) {
      var fixed = own && k !== 'radar', last = d0.secs[k], on = fixed || d0.pages.indexOf(k) >= 0;
      var tick = el('input', {type: 'checkbox', checked: on, hidden: !!fixed});
      var num = el('input', {type: 'number', min: fixed ? SD.SECS[0] : 0, max: SD.SECS[1], step: 1, required: true, inputMode: 'numeric', value: on ? last : 0});
      num.setAttribute('aria-label', TIMES[k] + ', seconds');
      function set(v) {
        tick.checked = v; num.value = v ? last : 0;
        if (k === 'radar' && radar) { if (!v) radar.value = 0; else if (radar.value === '0') radar.value = d0.radarMi; }
      }
      tick.onchange = function () { set(tick.checked); };
      num.onchange = function () { var n = Math.round(+num.value); if (n > 0) last = Math.min(SD.SECS[1], Math.max(SD.SECS[0], n)); set(n > 0 || !!fixed); };
      if (k === 'radar' && radar) radar.onchange = function () { set(radar.value !== '0'); };
      rows[k] = {on: function () { return tick.checked; }, secs: function () { return last; }, set: set, fixed: fixed};
      return el('div', {className: 'time'}, el('label', {}, tick, el('span', {textContent: TIMES[k]})), num, el('span', {textContent: 'sec'}));
    }));
    return function (d) {
      var before = JSON.stringify([d.pages, d.secs]);
      if (!own && !keys.some(function (k) { return rows[k].on(); })) rows.clock.set(true); // something has to show
      keys.forEach(function (k) {
        var r = rows[k], at = d.pages.indexOf(k); d.secs[k] = r.secs();
        if (r.fixed) return;
        if (r.on() && at < 0) { // back in its usual place
          var all = Object.keys(TIMES), next = d.pages.findIndex(function (p) { return all.indexOf(p) > all.indexOf(k); });
          d.pages.splice(next < 0 ? d.pages.length : next, 0, k);
        } else if (!r.on() && at >= 0) d.pages.splice(at, 1);
      });
      if (!d.pages.length) d.pages = ['clock']; // arranged screens keep a page list too, though only the radar matters there
      return before !== JSON.stringify([d.pages, d.secs]);
    };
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
