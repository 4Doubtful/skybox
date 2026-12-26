#!/usr/bin/env python3
"""Builds the Windows wallpaper folders from ../web. Usage: python3 build.py https://your-relay-address"""
import json, pathlib, shutil, sys

HERE = pathlib.Path(__file__).resolve().parent
WEB, DIST = HERE.parent / 'web', HERE / 'dist'
SETTINGS = [  # key, label, default
    ('address', 'Address or town', ''), ('radius', 'Show planes within (miles)', (8, 2, 40)),
    ('radar', 'Radar of every flight nearby', False), ('radarmiles', 'Radar distance: 5, 10, 25, 50 or 100 miles', (25, 5, 100)),
    ('cfb', 'College football', True), ('nfl', 'NFL', True), ('mlb', 'Baseball', True), ('golf', 'Golf', True),
    ('nba', 'NBA', True), ('cbb', 'College basketball', True), ('nhl', 'Hockey (NHL)', True), ('mls', 'Soccer: MLS', False),
    ('epl', 'Soccer: Premier League', False), ('ucl', 'Soccer: Champions League', False), ('nascar', 'NASCAR', False), ('f1', 'Formula 1', False),
    ('teams', 'Favorite teams, separated by commas', ''),
    ('newstop', 'News: top stories (NPR)', False), ('newsworld', 'News: world (BBC)', False), ('newssports', 'News: sports (ESPN)', False),
    ('newsaviation', 'News: aviation (AVweb)', False), ('newslocal', 'News: local (Google News)', False), ('newsplace', 'Town for local news', ''),
    ('nightstart', 'Night clock starts (hour, 0 to 23)', (23, 0, 23)), ('nightend', 'Night clock ends (hour, 0 to 23)', (7, 0, 23)),
    ('design', 'Design code (from the Skybox design page)', '')]


def prop(label, d, lively, order):
    if isinstance(d, bool):
        p = {'type': 'checkbox' if lively else 'bool', 'value': d}
    elif isinstance(d, tuple):
        p = {'type': 'slider', 'value': d[0], 'min': d[1], 'max': d[2], **({'step': 1} if lively else {'fraction': False})}
    else:
        p = {'type': 'textbox' if lively else 'textinput', 'value': d}
    return {'text': label, **p, **({} if lively else {'order': order})}


def main():
    relay = sys.argv[1].rstrip('/') if len(sys.argv) > 1 else ''
    if relay and not relay.startswith(('https://', 'http://127.0.0.1')):
        sys.exit('The relay address must start with https://')
    if not relay:
        print('WARNING: no relay address given. These copies will only show a message.', file=sys.stderr)
    shutil.rmtree(DIST, ignore_errors=True)
    for app in ('wallpaper-engine', 'lively'):
        out = DIST / app
        shutil.copytree(WEB, out, ignore=shutil.ignore_patterns('setup.html', 'start.html', 'design.html', 'README.md', 'config.js', 'manifest.json', 'icons'))
        page = (out / 'index.html').read_text(encoding='utf-8')
        for tag in ('<link rel=manifest href="manifest.json">', '<link rel=apple-touch-icon href="icons/apple-touch-icon.png">',
                    '<link rel=icon href="icons/icon-192.png">', '<script src="config.js"></script>'):
            assert tag in page, tag
            page = page.replace(tag, '')
        (out / 'index.html').write_text(page, encoding='utf-8')
        (out / 'host.js').write_text((HERE / 'host.js').read_text(encoding='utf-8').replace('__RELAY__', relay), encoding='utf-8')
    props = {k: prop(n, d, False, 100 + i) for i, (k, n, d) in enumerate(SETTINGS)}
    # Wallpaper Engine creates project.json itself. This file only holds the entries to paste into it.
    (DIST / 'wallpaper-engine-properties.json').write_text(json.dumps(props, indent=2))
    lively = DIST / 'lively'
    (lively / 'LivelyProperties.json').write_text(json.dumps({k: prop(n, d, True, 0) for k, n, d in SETTINGS}, indent=2))
    shutil.copy(HERE.parent / 'docs' / 'plane.png', lively / 'preview.png')
    (lively / 'LivelyInfo.json').write_text(json.dumps({
        'AppVersion': '2.0.0.0', 'Title': 'Skybox', 'Thumbnail': 'preview.png', 'Preview': 'preview.png',
        'Desc': 'The plane over your house and the score of the big game.', 'Author': '4Doubtful', 'License': 'MIT',
        'Contact': 'https://github.com/4Doubtful/skybox', 'Type': 1, 'FileName': 'index.html', 'Arguments': ''}, indent=2))
    shutil.make_archive(str(DIST / 'skybox-lively'), 'zip', lively)
    print('Built', DIST)


main()
