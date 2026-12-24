import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { fixture } from './helpers.mjs';

// Runs the real app.py helper functions over our trimmed fixtures. This is the
// check that every field score_game, status_text, team_name, title_for and the
// poll_sports/golf loops read survived trimming.
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const fixtureDir = path.join(here, 'fixtures');

const script = `
import json, os, re, sys, tempfile
os.environ['BOARD_CONFIG'] = os.path.join(tempfile.mkdtemp(), 'config.json')
sys.path.insert(0, sys.argv[1])
import app
app.CFG['teams'] = ['Georgia Bulldogs', 'Atlanta Falcons']
fix = sys.argv[2]
checked = 0
for sport in ('cfb', 'nfl', 'mlb'):
    data = json.load(open(os.path.join(fix, f'espn_{sport}.json')))
    for ev in data['events']:
        v, notes = app.score_game(sport, ev)
        assert isinstance(v, int)
        st = app.status_text(sport, ev['status'])
        assert isinstance(st, str) and st
        title = app.title_for(notes, sport)
        assert isinstance(title, str) and title
        app.parse_dt(ev['date'])
        comp = ev['competitions'][0]
        for t in comp['competitors']:
            name = app.team_name(sport, t)
            assert isinstance(name, str) and name
        checked += 1
golf = json.load(open(os.path.join(fix, 'espn_golf.json')))
for ev in golf['events']:
    st = ev['status']['type']['state']
    comp = ev['competitions'][0]
    rnd = (comp.get('status') or {}).get('period', 0)
    name = re.sub(r'^Masters Tournament$', 'The Masters', ev['name'])
    lead = []
    for c in sorted(comp['competitors'], key=lambda c: c.get('order', 999))[:3]:
        if c.get('athlete'):
            lead.append({'name': c['athlete']['displayName'].split(' ', 1)[-1],
                         'score': c.get('score') if isinstance(c.get('score'), str) else 'E'})
    assert st in ('pre', 'in', 'post')
    assert isinstance(rnd, int)
    assert name
    checked += 1
print(json.dumps({'checked': checked}))
`;

test('app.py can process every trimmed ESPN fixture', (t) => {
  const probe = spawnSync('python3', ['--version'], { encoding: 'utf8' });
  if (probe.error || probe.status !== 0) {
    t.skip('python3 is not available');
    return;
  }
  const run = spawnSync('python3', ['-c', script, repoRoot, fixtureDir], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const out = JSON.parse(run.stdout.trim());
  const total = fixture('espn_cfb.json').events.length + fixture('espn_nfl.json').events.length
    + fixture('espn_mlb.json').events.length + fixture('espn_golf.json').events.length;
  assert.equal(out.checked, total);
  assert.ok(total > 0);
});
