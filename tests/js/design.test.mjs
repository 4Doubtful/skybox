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
    assert.deepEqual(SD.readable(SD.template(k)), { text: true, accent: true }, k);
    assert.ok(existsSync(at('../../web/fonts/' + SD.FONTS[SD.template(k).font].file)), k);
  }
});

test('a design survives sharing, including in a link', () => {
  const d = SD.clean({ ...SD.template('ballpark'), name: 'Caf\u00e9 \u26be night', pages: ['clock', 'planes'], secs: { planes: 30 }, weather: false });
  assert.deepEqual(SD.decode('https://example.com/design.html#' + SD.encode(d)), d);
});

test('hostile or broken designs become plain safe ones', () => {
  const std = SD.clean(null);
  for (const bad of [undefined, 7, [], '<script>', 'sky1.!!!', 'sky1.AAAAAAAAAAAAAAAA']) assert.deepEqual(SD.clean(bad), std);
  const d = SD.clean({ bg: 'red;}body{display:none', ink: 'url(https://evil.example)', font: '__proto__', pages: ['constructor', 'planes', 'planes', {}], secs: { planes: 0 }, size: 9, name: 'x'.repeat(99), lat: 1, address: 'home', extra: 1 });
  assert.deepEqual(d, { ...std, pages: ['planes'], name: 'x'.repeat(40) });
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
  const all = Object.keys(SD.TEMPLATES).map(SD.template).concat(SD.clean({ pages: ['clock', 'planes', 'sports'], size: 'large', name: 'x' }));
  const py = `import json,sys,os,tempfile
os.environ['BOARD_CONFIG']=os.path.join(tempfile.mkdtemp(),'c.json')
sys.path.insert(0,sys.argv[1])
import app
print(json.dumps([[app.clean_design(d) for d in json.load(sys.stdin)],list(app.FONTS),app.clean_design({'bg':'red','pages':[{},'x'],'lat':1,'secs':{'planes':True}}),app.clean_design([])]))`;
  const r = spawnSync('python3', ['-B', '-c', py, at('../..')], { input: JSON.stringify(all), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const [got, fonts, junk, none] = JSON.parse(r.stdout);
  assert.deepEqual(got, all);
  assert.deepEqual(fonts, Object.keys(SD.FONTS));
  assert.deepEqual(junk, { pages: [], secs: {} });
  assert.equal(none, null);
});
