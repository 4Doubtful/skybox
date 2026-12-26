import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import '../../web/design.js';

const SD = globalThis.SkyboxDesign;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));

test('every template is readable and its font file exists', () => {
  for (const k of Object.keys(SD.TEMPLATES)) {
    assert.deepEqual(SD.readable(SD.template(k)), { text: true, accent: true, numbers: true }, k);
    assert.ok(existsSync(at('../../web/fonts/' + SD.FONTS[SD.template(k).font].file)), k);
  }
});

test('a design survives sharing, including in a link', () => {
  const d = SD.clean({ ...SD.template('ballpark'), name: 'Caf\u00e9 \u26be night', pages: ['clock', 'planes'], secs: { planes: 30 }, weather: false });
  assert.deepEqual(SD.decode('https://example.com/design.html#' + SD.encode(d)), d);
});

test('the heads-up layout survives sharing, and older codes keep the classic pages', () => {
  assert.equal(SD.decode(SD.encode(SD.template('hud'))).style, 'hud');
  assert.equal(SD.clean({ v: 2, bg: '#14181f' }).style, 'paper');
  assert.equal(SD.clean({ style: 'constructor' }).style, 'paper');
});

test('hostile or broken designs become plain safe ones', () => {
  const std = SD.clean(null);
  for (const bad of [undefined, 7, [], '<script>', 'sky1.!!!', 'sky1.AAAAAAAAAAAAAAAA']) assert.deepEqual(SD.clean(bad), std);
  const d = SD.clean({ bg: 'red;}body{display:none', ink: 'url(https://evil.example)', font: '__proto__', pages: ['constructor', 'planes', 'planes', {}], secs: { planes: 0 }, size: 9, name: 'x'.repeat(99), lat: 1, address: 'home', extra: 1 });
  assert.deepEqual(d, { ...std, pages: ['planes', 'news'], name: 'x'.repeat(40) });
  assert.ok(!('lat' in SD.decode(SD.encode({ lat: 1, address: 'home' }))));
});

test('fix makes any colours readable', () => {
  for (const [bg, ink, accent] of [['#808080', '#808080', '#808080'], ['#ffffff', '#ffff00', '#ffffff'], ['#000000', '#111111', '#220000'], ['#c0392b', '#c0392b', '#e74c3c']]) {
    const f = SD.fix({ bg, ink, accent });
    assert.equal(f.bg, bg);
    assert.ok(SD.readable(f).accent, bg);
    assert.ok(SD.contrast(f.ink, f.bg) >= 5, bg);
  }
});

test('app.py keeps every design the page can make, and drops the rest', () => {
  const all = Object.keys(SD.TEMPLATES).map(SD.template).concat(SD.clean({ pages: ['clock', 'planes', 'sports'], size: 'large', name: 'x', numFont: 'slab', num: '#ffffff', numSize: 'large', metric: true, clock24: true, pics: 'off', gap: 'roomy', lines: false, layout: SD.ARRANGEMENTS.split.layout }));
  const py = `import json,sys,os,tempfile
os.environ['BOARD_CONFIG']=os.path.join(tempfile.mkdtemp(),'c.json')
sys.path.insert(0,sys.argv[1])
import app
print(json.dumps([[{'numFont':'','num':'','layout':None,**app.clean_design(d)} for d in json.load(sys.stdin)],list(app.FONTS),app.clean_design({'bg':'red','pages':[{},'x'],'lat':1,'secs':{'planes':True}}),app.clean_design([])]))`;
  const r = spawnSync('python3', ['-B', '-c', py, at('../..')], { input: JSON.stringify(all), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const [got, fonts, junk, none] = JSON.parse(r.stdout);
  assert.deepEqual(got, all);
  assert.deepEqual(fonts, Object.keys(SD.FONTS));
  assert.deepEqual(junk, { pages: [], secs: {} });
  assert.equal(none, null);
});

test('arranged pieces always fit and never overlap', () => {
  const cells = (l) => l.flatMap(([k, x, y, s]) => { const [w, h] = SD.PIECES[k][s]; return Array.from({ length: w * h }, (_, i) => `${x + (i % w)},${y + Math.floor(i / w)}`); });
  const ok = (l) => { const c = cells(l); assert.equal(new Set(c).size, c.length, JSON.stringify(l)); assert.ok(c.every((q) => /^[0-5],[0-3]$/.test(q)), JSON.stringify(l)); };
  for (const [k, a] of Object.entries(SD.ARRANGEMENTS)) { assert.deepEqual(SD.clean({ layout: a.layout }).layout, a.layout, k); ok(a.layout); }
  let seed = 3, layout = SD.ARRANGEMENTS.score.layout, moved = 0;
  const pick = (a) => a[(seed = (seed * 48271) % 2147483647) % a.length];
  for (let i = 0; i < 4000; i++) {
    const p = pick(layout), next = SD.place(layout, [p[0], pick([-1, 0, 1, 2, 3, 4, 5, 9]), pick([-2, 0, 1, 2, 3, 7]), pick(['s', 's', 'm', 'l'])]);
    if (!next) continue;
    moved++;
    assert.equal(next.length, layout.length);
    ok(next);
    layout = SD.clean({ layout: next }).layout;
    assert.equal(layout.length, next.length);
  }
  assert.ok(moved > 500);
  assert.equal(SD.clean({ layout: [['sports', 0, 0, 'xl'], ['__proto__', 0, 0, 's'], ['clock', 5, 0, 's'], 7] }).layout, null);
  assert.deepEqual(SD.clean({ layout: [['clock', 0, 0, 's'], ['weather', 1, 0, 's'], ['clock', 3, 3, 's']] }).layout, [['clock', 0, 0, 's']]);
});

test('dragging a piece across a full screen moves the others over', () => {
  const l = SD.place(SD.ARRANGEMENTS.score.layout, ['clock', 0, 0, 's']);
  assert.ok(l, 'there is room if the scores slide right');
  assert.deepEqual(l.find((p) => p[0] === 'clock'), ['clock', 0, 0, 's']);
  assert.equal(SD.clean({ layout: l }).layout.length, 5);
});
