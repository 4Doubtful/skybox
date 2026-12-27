#!/usr/bin/env python3
"""Planes overhead and big-game scores for a small always-on screen. Python standard library only.

Settings live in ~/.config/skybox/config.json and are written by the setup page.
The street address is never stored, only rounded coordinates.
"""
import hmac, html, json, math, os, re, secrets, socket, sys, threading, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from zoneinfo import ZoneInfo

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'web')
CFG_PATH = os.environ.get('BOARD_CONFIG', os.path.expanduser('~/.config/skybox/config.json'))
SPORTS = {'cfb': 'College football', 'nfl': 'NFL', 'mlb': 'Baseball', 'golf': 'Golf', 'nba': 'NBA', 'cbb': 'College basketball',
          'nhl': 'Hockey (NHL)', 'mls': 'Soccer: MLS', 'epl': 'Soccer: Premier League', 'ucl': 'Soccer: Champions League',
          'nascar': 'NASCAR', 'f1': 'Formula 1'}
DEFAULT_SPORTS = ['cfb', 'nfl', 'mlb', 'golf', 'nba', 'cbb', 'nhl']
NEWS = {'top': 'Top stories (NPR)', 'world': 'World (BBC)', 'sports': 'Sports (ESPN)', 'aviation': 'Aviation (AVweb)', 'local': 'Local (Google News)'}
CFG = {'lat': None, 'lon': None, 'radius_mi': 8, 'night_start': 23, 'night_end': 7, 'tz': 'America/New_York',
       'sports': list(DEFAULT_SPORTS), 'teams': [], 'news': [], 'news_place': '', 'port': 8090, 'code': None, 'design': None}
FONTS, PAGES = ('bold', 'elegant', 'slab', 'round', 'clean', 'legible', 'tech'), ('sports', 'planes', 'news', 'clock', 'radar')
PIECES = ('sports', 'planes', 'clock', 'weather', 'news')
RADAR = (5, 10, 25, 50, 100)  # how far the radar page can look, in miles


def clean_design(d):
    """Keep only the known choices from web/design.js. Whatever is missing falls back to the Newspaper look there."""
    if not isinstance(d, dict):
        return None
    out = {k: d[k].lower() for k in ('bg', 'ink', 'accent', 'num') if isinstance(d.get(k), str) and re.fullmatch(r'#[0-9a-fA-F]{6}', d[k])}
    for k, ok in (('style', ('paper', 'hud')), ('font', FONTS), ('numFont', FONTS), ('size', ('normal', 'large')), ('numSize', ('small', 'normal', 'large')),
                  ('pics', ('off', 'small', 'normal')), ('gap', ('compact', 'normal', 'roomy'))):
        if isinstance(d.get(k), str) and d[k] in ok:
            out[k] = d[k]
    if isinstance(d.get('name'), str):
        out['name'] = d['name'][:40]
    if isinstance(d.get('pages'), list):
        out['pages'] = [p for p in PAGES if p in d['pages']]
        out['pages'].sort(key=d['pages'].index)
    if isinstance(d.get('secs'), dict):
        out['secs'] = {k: d['secs'][k] for k in PAGES if type(d['secs'].get(k)) is int and 5 <= d['secs'][k] <= 600}
    out.update({k: d[k] for k in ('weather', 'corner', 'strip', 'clock24', 'metric', 'celsius', 'lines', 'logos') if isinstance(d.get(k), bool)})
    if type(d.get('radarMi')) is int and d['radarMi'] in RADAR:
        out['radarMi'] = d['radarMi']
    if d.get('v') == 2:
        out['v'] = 2
    if isinstance(d.get('layout'), list):  # web/design.js checks that the pieces fit together
        out['layout'] = [p for p in d['layout'][:8] if isinstance(p, list) and len(p) == 4 and isinstance(p[0], str) and p[0] in PIECES
                         and type(p[1]) is int and type(p[2]) is int and 0 <= p[1] < 6 and 0 <= p[2] < 4 and p[3] in ('s', 'm', 'l')]
    return out


def save_config():
    os.makedirs(os.path.dirname(CFG_PATH) or '.', exist_ok=True)
    tmp = CFG_PATH + '.tmp'
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f:
        json.dump(CFG, f, indent=1)
        f.flush()
        os.fsync(f.fileno())  # a power cut must leave the old file or the new one, never half of one
    os.replace(tmp, CFG_PATH)
    d = os.open(os.path.dirname(CFG_PATH) or '.', os.O_RDONLY)
    try:
        os.fsync(d)
    finally:
        os.close(d)


def number(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


VALID = {
    'lat': lambda x: x is None or number(x) and abs(x) <= 90, 'lon': lambda x: x is None or number(x) and abs(x) <= 180,
    'radius_mi': lambda x: number(x) and 2 <= x <= 40, 'port': lambda x: type(x) is int and 0 < x < 65536,
    'night_start': lambda x: type(x) is int and 0 <= x < 24, 'night_end': lambda x: type(x) is int and 0 <= x < 24,
    'tz': lambda x: bool(ZoneInfo(x)), 'code': lambda x: x is None or isinstance(x, str) and bool(x),
    'sports': lambda x: isinstance(x, list) and all(s in SPORTS for s in x),
    'teams': lambda x: isinstance(x, list) and all(isinstance(s, str) for s in x),
    'news': lambda x: isinstance(x, list) and all(isinstance(s, str) and s in NEWS for s in x),
    'news_place': lambda x: isinstance(x, str) and len(x) <= 60,
    'design': lambda x: x is None or clean_design(x) == x}


def load_config():
    """A damaged file must not stop the board. Keep what is usable; without a location it shows the setup page."""
    try:
        with open(CFG_PATH) as f:
            saved = json.load(f)
        if not isinstance(saved, dict):
            raise ValueError('not a settings file')
    except FileNotFoundError:
        saved = {}
    except (ValueError, OSError) as e:
        print('settings could not be read, starting fresh:', e, file=sys.stderr)
        saved = {}
        try:
            os.replace(CFG_PATH, CFG_PATH + '.damaged')
        except OSError:
            pass
    for k, ok in VALID.items():
        if k in saved:
            try:
                good = ok(saved[k])
            except Exception:
                good = False
            if good:
                CFG[k] = saved[k]
            else:
                print('ignoring bad setting:', k, file=sys.stderr)
    if CFG['lat'] is None or CFG['lon'] is None:
        CFG['lat'] = CFG['lon'] = None
    if not CFG['code']:
        CFG['code'] = f'{secrets.randbelow(10 ** 6):06d}'
        save_config()


def local_now():
    return datetime.now(ZoneInfo(CFG['tz']))


ESPN = 'https://site.api.espn.com/apis/site/v2/sports/'
LOCK = threading.Lock()
STATE = {'planes': [], 'sports': [], 'next': None, 'weather': None, 'last_plane': None, 'news': [], 'radar': None}
WAKE = threading.Event()  # set when settings change, so the sports feed refreshes at once
OK_AT = {'planes': 0, 'sports': 0, 'weather': 0, 'news': 0}
NEWS_WAKE = threading.Event()


def get_text(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'skybox/1.0 (+https://github.com/4Doubtful/skybox)'})
    with urllib.request.urlopen(req, timeout=12) as r:
        return r.read(3_000_000).decode('utf-8', 'replace')


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'skybox/1.0 (+https://github.com/4Doubtful/skybox)'})
    with urllib.request.urlopen(req, timeout=12) as r:
        return json.load(r)


# ---------- planes ----------
def miles(a, b, c, d):
    a, b, c, d = map(math.radians, (a, b, c, d))
    h = math.sin((c - a) / 2) ** 2 + math.cos(a) * math.cos(c) * math.sin((d - b) / 2) ** 2
    return 7918 * math.asin(math.sqrt(h))


def bearing(a, b, c, d):
    a, b, c, d = map(math.radians, (a, b, c, d))
    y = math.sin(d - b) * math.cos(c)
    x = math.cos(a) * math.sin(c) - math.sin(a) * math.cos(c) * math.cos(d - b)
    return math.degrees(math.atan2(y, x)) % 360


COMPASS = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest']
# type code prefix -> (friendly name, art shape). First match wins.
TYPES = [(re.compile(p), n, s) for p, n, s in [
    ('A124', 'Antonov An-124', 'jumbo'), ('A3ST|A337', 'Airbus Beluga', 'wide'),
    ('BCS', 'Airbus A220', 'narrow'), ('A318', 'Airbus A318', 'narrow'), ('A319|A19N', 'Airbus A319', 'narrow'),
    ('A320|A20N', 'Airbus A320', 'narrow'), ('A321|A21N', 'Airbus A321', 'narrow'),
    ('A30|A306', 'Airbus A300', 'wide'), ('A31', 'Airbus A310', 'wide'), ('A33', 'Airbus A330', 'wide'),
    ('A34', 'Airbus A340', 'jumbo'), ('A35', 'Airbus A350', 'wide'), ('A38', 'Airbus A380', 'jumbo'),
    ('B712', 'Boeing 717', 'regional'), ('B73|B3[789]M', 'Boeing 737', 'narrow'), ('B74', 'Boeing 747', 'jumbo'),
    ('B75', 'Boeing 757', 'narrow'), ('B76', 'Boeing 767', 'wide'), ('B77', 'Boeing 777', 'wide'),
    ('B78', 'Boeing 787', 'wide'), ('MD8|MD9|DC9', 'MD-80', 'regional'), ('MD11|DC10', 'MD-11', 'wide'),
    ('CRJ2|CRJ1', 'CRJ-200 jet', 'regional'), ('CRJ7', 'CRJ-700 jet', 'regional'), ('CRJ9|CRJX', 'CRJ-900 jet', 'regional'),
    ('E170|E75|E17', 'Embraer 175', 'narrow'), ('E19|E29', 'Embraer 190', 'narrow'), ('E135|E145|E45', 'Embraer 145', 'regional'),
    ('AT4|AT7', 'ATR turboprop', 'none'), ('DH8', 'Dash 8', 'none'),
    ('C17$', 'C-17 Globemaster', 'none'), ('C130|C30J', 'C-130 Hercules', 'military'), ('C5M|C5$', 'C-5 Galaxy', 'none'),
    ('K35', 'KC-135 tanker', 'none'), ('F16', 'F-16 fighter', 'fighter'), ('F15', 'F-15 fighter', 'none'),
    ('F18|FA18', 'F-18 fighter', 'none'), ('F22', 'F-22 Raptor', 'none'), ('F35', 'F-35 fighter', 'none'),
    ('C172|C72R', 'Cessna 172', 'prop'), ('C152|C150', 'Cessna 150', 'prop'), ('C182|C82', 'Cessna 182', 'prop'),
    ('C206|C210|C208', 'Cessna', 'prop'), ('P28|PA28|P32|PA32', 'Piper', 'lowprop'),
    ('SR20', 'Cirrus SR20', 'lowprop'), ('SR22|S22T', 'Cirrus SR22', 'lowprop'),
    ('BE33|BE35|BE36', 'Beech Bonanza', 'lowprop'), ('DA40|DV20', 'Diamond', 'lowprop'),
    ('BE20|BE30|B350|BE9|BE10', 'King Air', 'turboprop'), ('PC12', 'Pilatus PC-12', 'none'),
    ('GLF|GL5|GL7|GA5|GA6|GLEX|G280', 'Gulfstream', 'bizjet'), ('CL30|CL35|CL60', 'Challenger jet', 'bizjet'),
    ('C25|C5[0-9]|C56|C68|C70|C75', 'Cessna Citation', 'bizjet'), ('LJ', 'Learjet', 'bizjet'),
    ('E50P|E55P', 'Embraer Phenom', 'bizjet'), ('FA|F2TH|F900', 'Falcon jet', 'bizjet'), ('H25|BE40|PRM', 'Hawker jet', 'bizjet'),
    ('R22|R44|R66', 'Robinson helicopter', 'heli'), ('EC|AS|A109|A139|B06|B407|B412|B429|H60|UH|S76|H1', 'Helicopter', 'heli'),
]]
GULF = {'GLEX': 'Global Express', 'GL5T': 'Global 5000', 'GL7T': 'Global 7500'}
AIRLINES = {  # callsign prefix -> (name, art livery)
    'DAL': ('Delta', 'delta'), 'EDV': ('Delta Connection', 'delta'), 'SWA': ('Southwest', 'southwest'),
    'AAL': ('American', 'american'), 'JIA': ('American Eagle', 'american'), 'ENY': ('American Eagle', 'american'),
    'PDT': ('American Eagle', 'american'), 'UAL': ('United', 'united'), 'GJS': ('United Express', 'united'),
    'FFT': ('Frontier', 'frontier'), 'UPS': ('UPS cargo', 'ups'), 'FDX': ('FedEx cargo', 'fedex'),
    'JBU': ('JetBlue', ''), 'ASA': ('Alaska', ''), 'NKS': ('Spirit', ''), 'RPA': ('Republic Airways', ''),
    'SKW': ('SkyWest', ''), 'VXP': ('Avelo', ''), 'MXY': ('Breeze', ''), 'AAY': ('Allegiant', ''), 'BAW': ('British Airways', ''),
    'VIR': ('Virgin Atlantic', ''), 'AFR': ('Air France', ''), 'KLM': ('KLM', ''), 'DLH': ('Lufthansa', ''),
    'KAL': ('Korean Air', ''), 'QTR': ('Qatar Airways', ''), 'THY': ('Turkish Airlines', ''), 'GTI': ('Atlas Air cargo', ''),
    'EJA': ('NetJets', ''), 'ACA': ('Air Canada', ''), 'WJA': ('WestJet', ''), 'ABX': ('ABX cargo', ''), 'GEC': ('Lufthansa Cargo', '')}
ROUTES, AIRCRAFT = {}, {}


def lookup(cache, key, url):
    """Cached slow-changing lookup. Misses are remembered too, but retried after an hour."""
    hit = cache.get(key)
    if hit and time.time() - hit[0] < (86400 if hit[1] else 3600):
        return hit[1]
    try:
        val = get(url)['response']
        val = val if isinstance(val, dict) else None
    except Exception:
        val = None
    if len(cache) > 3000:
        cache.clear()
    cache[key] = (time.time(), val)
    return val


def city(x):
    return re.split(r' *[/(]', x['municipality'])[0]


def route_ok(o, d, lat, lon, track):
    """The free route data is sometimes wrong. Keep a route only if the plane is plausibly on it."""
    direct = miles(o['latitude'], o['longitude'], d['latitude'], d['longitude'])
    left = miles(lat, lon, d['latitude'], d['longitude'])
    if miles(o['latitude'], o['longitude'], lat, lon) + left - direct > 45 + .12 * direct:
        return False
    if left > 80 and track is not None:
        off = abs((bearing(lat, lon, d['latitude'], d['longitude']) - track + 180) % 360 - 180)
        return off < 80
    return True


def describe(a, dist, brg):
    call = (a.get('flight') or '').strip()
    code, reg = (a.get('t') or '').upper(), a.get('r') or ''
    name, shape, known = None, 'none', False
    for rx, n, s in TYPES:
        if rx.match(code):
            name, shape, known = GULF.get(code, n), s, True
            break
    m = re.match(r'([A-Z]{3})(\d+)([A-Z]*)$', call)
    airline, livery = AIRLINES.get(m[1], (None, '')) if m else (None, '')
    military = bool((a.get('dbFlags') or 0) & 1)
    route = None
    if m and not military:
        fr = (lookup(ROUTES, call, 'https://api.adsbdb.com/v0/callsign/' + call) or {}).get('flightroute') or {}
        airline = airline or (fr.get('airline') or {}).get('name')
        o, d = fr.get('origin'), fr.get('destination')
        if o and d and route_ok(o, d, a['lat'], a['lon'], a.get('track')):
            route = [city(o), city(d)]
    if not name:
        ac = (lookup(AIRCRAFT, a['hex'], 'https://api.adsbdb.com/v0/aircraft/' + a['hex']) or {}).get('aircraft') or {}
        if ac.get('manufacturer'):
            name = ac['manufacturer'].split()[0].title()
    if a.get('category') == 'A7':
        name, shape = name or 'Helicopter', 'heli'
    art = shape
    if livery and os.path.exists(f'{HERE}/art/{shape}-{livery}.png'):
        art = f'{shape}-{livery}'
    who = 'Military' if military else airline or 'Private plane'
    if who == 'Private plane' and shape == 'none' and not known:
        art = 'unknown'  # the outline with a question mark; never for airlines, which it would not look like
    alt = a.get('alt_baro')
    return {'id': a['hex'], 'name': name or ('Private plane' if who == 'Private plane' else 'Airplane'), 'who': who, 'flight': f'{airline} {m[2]}' if airline and m else who,
            'route': route, 'art': art, 'alt': int(round(alt, -2)), 'mph': round((a.get('gs') or 0) * 1.15078),
            'mi': round(dist, 1) if dist < 1 else round(dist), 'look': COMPASS[round(brg / 45) % 8],
            'overhead': dist <= 3}


def radar_mi():
    """How far the radar page looks, or 0 when it is off."""
    d = CFG['design'] or {}
    return d.get('radarMi', 25) if 'radar' in (d.get('pages') or []) else 0


def is_private(a):
    """No airline-style flight number and not military."""
    return not re.match(r'[A-Z]{3}\d+[A-Z]*$', (a.get('flight') or '').strip()) and not (a.get('dbFlags') or 0) & 1


def radar_dot(a, d):
    """[miles east, miles north, heading, mph, airline and flight number or Private]"""
    b = math.radians(bearing(CFG['lat'], CFG['lon'], a['lat'], a['lon']))
    m = re.match(r'([A-Z]{3})(\d+)([A-Z]*)$', (a.get('flight') or '').strip())
    airline = AIRLINES.get(m[1], (None, ''))[0] if m else None
    return [round(d * math.sin(b) * 10) / 10, round(d * math.cos(b) * 10) / 10, None if a.get('track') is None else round(a['track']),
            round((a.get('gs') or 0) * 1.15078), f'{airline} {m[2]}' if airline else 'Private' if is_private(a) else '']


# Free plane feeds, best first. adsb.fi: one request a second for personal use. adsb.lol: 500 a day, so it is only the backup.
PLANE_FEEDS = [
    {'url': 'https://opendata.adsb.fi/api/v3/lat/{}/lon/{}/dist/{}', 'gap': 15, 'daily': None},
    {'url': 'https://api.adsb.lol/v2/point/{}/{}/{}', 'gap': 60, 'daily': 480},
]
for f in PLANE_FEEDS:
    f.update(next=0, day=0, used=0)


def fetch_planes(nm, feeds=None):
    """The aircraft list from the first feed that is due and answers, or None when it is too soon to ask any of them."""
    err = None
    for f in feeds or PLANE_FEEDS:
        now = time.time()
        if f['day'] != int(now // 86400):
            f.update(day=int(now // 86400), used=0)
        if now < f['next']:
            if f.get('ok'):
                return None  # it is working, just not due yet
            continue
        if f['daily'] and f['used'] >= f['daily']:
            continue
        f['used'] += 1
        f['next'] = now + f['gap']
        try:
            ac = get(f['url'].format(CFG['lat'], CFG['lon'], nm))['ac']
            f['ok'] = True
            return ac or []
        except Exception as e:
            f['ok'], err = False, e
            wait = e.headers.get('Retry-After') if isinstance(e, urllib.error.HTTPError) and e.headers else None
            f['next'] = now + max(60, min(86400, int(wait) if (wait or '').isdigit() else 0))
            print('planes:', f['url'].split('/')[2], repr(e), file=sys.stderr)
    if err:
        raise err
    return None


def poll_planes():
    seen = {}
    while True:
        if CFG['lat'] is None or is_night():  # the night screen shows only the clock
            time.sleep(1)
            continue
        try:
            r, wide = CFG['radius_mi'], radar_mi()
            reach = min(100, wide + 6)  # a little past the edge, so planes can fly in between updates
            raw = fetch_planes(max(5, math.ceil(r / 1.15) + 3, math.ceil(reach / 1.15) + 1 if wide else 0))
            if raw is None:
                time.sleep(1)
                continue
            out, dots = [], []
            for a in raw:
                if not isinstance(a.get('alt_baro'), (int, float)) or a['alt_baro'] < 300 or a.get('lat') is None \
                        or a.get('seen_pos', 99) > 30 or not a.get('hex'):
                    continue
                d = miles(CFG['lat'], CFG['lon'], a['lat'], a['lon'])
                if wide and d <= reach:
                    dots.append((d, a))
                # planes already on screen get a little extra room so they do not flicker at the edge
                if d <= r + (2 if a['hex'] in seen else 0):
                    out.append((d, a))
            out.sort(key=lambda x: x[0])
            dots.sort(key=lambda x: x[0])
            planes = [describe(a, d, bearing(CFG['lat'], CFG['lon'], a['lat'], a['lon'])) for d, a in out[:3]]
            seen = {p['id'] for p in planes}
            # the closest five that are not private; n is the plane's place in dots
            near = [(n, d, a) for n, (d, a) in enumerate(dots[:400]) if d <= wide and not is_private(a)][:8]
            top = [{**describe(a, d, bearing(CFG['lat'], CFG['lon'], a['lat'], a['lon'])), 'n': n} for n, d, a in near]
            top = [p for p in top if p['who'] != 'Private plane'][:5]
            with LOCK:
                STATE['planes'] = planes
                if planes:
                    STATE['last_plane'] = planes[0]
                STATE['radar'] = {'at': int(time.time()), 'mi': wide, 'top': top, 'dots': [radar_dot(a, d) for d, a in dots[:400]]} if wide else None
                OK_AT['planes'] = time.time()
        except Exception as e:
            print('planes:', e, file=sys.stderr)
        time.sleep(1)  # each feed keeps its own pace


# ---------- sports ----------
FEEDS = {'cfb': 'football/college-football', 'nfl': 'football/nfl', 'mlb': 'baseball/mlb', 'nba': 'basketball/nba',
         'cbb': 'basketball/mens-college-basketball', 'nhl': 'hockey/nhl', 'mls': 'soccer/usa.1', 'epl': 'soccer/eng.1', 'ucl': 'soccer/uefa.champions'}
FIELDS = {'golf': 'golf/pga', 'nascar': 'racing/nascar-premier', 'f1': 'racing/f1'}  # one event with many players, shown as a top three
KINDS = {'cfb': 'football', 'nfl': 'football', 'mlb': 'baseball', 'nba': 'basketball', 'cbb': 'basketball', 'nhl': 'hockey',
         'mls': 'soccer', 'epl': 'soccer', 'ucl': 'soccer'}
NATIONAL = {'ABC', 'NBC', 'CBS', 'Fox', 'FOX', 'ESPN', 'TNT', 'TBS', 'Prime Video', 'Netflix', 'Apple TV+', 'Apple TV'}
MAJORS = re.compile(r'Masters|PGA Championship|U\.?S\.? Open|^The Open|Players|Ryder|Presidents|TOUR Championship', re.I)
RACES = re.compile(r'Daytona 500|Coca-Cola 600|Championship|Monaco|Indianapolis', re.I)
# sport -> (period when it gets tense, close margin, how much that adds)
TENSE = {'mlb': (8, 2, 200), 'cfb': (4, 8, 200), 'nfl': (4, 8, 200), 'nba': (4, 6, 150), 'cbb': (2, 6, 150), 'nhl': (3, 1, 100),
         'mls': (2, 1, 60), 'epl': (2, 1, 60), 'ucl': (2, 1, 60)}


def score_game(sport, ev, solo=False):
    """How big is this game? 0 means leave it out. Your first team always wins, then the biggest events."""
    c = ev['competitions'][0]
    teams = c['competitors']
    notes = ' '.join(n.get('headline', '') for n in c.get('notes', []))
    names = {t['team'].get('displayName') for t in teams}
    tv = {n for b in c.get('broadcasts', []) for n in b.get('names', [])}
    season = ev.get('season') or {}
    post, slug = season.get('type') == 3, season.get('slug') or ''
    ranked = sum((t.get('curatedRank') or {}).get('current', 99) <= 25 for t in teams)
    v = 0
    if sport == 'cfb':
        v = [0, 220, 420][ranked]
        if 'Playoff' in notes or 'National Championship' in notes: v = 800
        elif post or 'Bowl' in notes: v += 250
        elif 'Championship' in notes: v += 350
    elif sport == 'nfl':
        v = 1500 if 'Super Bowl' in notes else 800 if post else 230
        if solo: v += 180  # the only game on is the national one
    elif sport == 'mlb':
        v = 1200 if 'World Series' in notes else 700 if post else 210 if tv & NATIONAL else 0
    elif sport == 'nba':
        v = 1100 if 'NBA Finals' in notes else 600 if post else 205 if tv & NATIONAL else 0
    elif sport == 'cbb':
        v = 1100 if 'National Championship' in notes else 650 if 'Basketball Championship' in notes else [0, 200, 400][ranked]
    elif sport == 'nhl':
        v = 1000 if 'Stanley Cup Final' in notes else 550 if post else 200 if tv & NATIONAL else 0
    elif sport == 'ucl':
        v = 1000 if slug == 'final' else 260 if slug in ('', 'league-phase') else 450
    elif sport == 'epl':
        v = 190
    elif sport == 'mls':
        v = 120 if slug in ('', 'regular-season') else 400
    for i, fav in enumerate(CFG['teams']):
        if fav in names:
            v = max(v, 2000) if i == 0 else v + 300
            break
    if v and sport != 'mls' and tv & NATIONAL: v += 40
    st = ev['status']
    if v and st['type']['state'] == 'in':
        late, margin, bonus = TENSE[sport]
        if (st.get('period') or 0) >= late and abs(int(teams[0].get('score') or 0) - int(teams[1].get('score') or 0)) <= margin:
            v += bonus
    return v, notes


ORD = {1: '1st', 2: '2nd', 3: '3rd'}


def status_text(sport, st):
    if st['type']['state'] == 'post':
        return 'Final'
    n, kind = st['type'].get('name', ''), KINDS[sport]
    if 'DELAY' in n: return 'Delayed'
    if 'HALFTIME' in n: return 'Halftime'
    if 'SHOOTOUT' in n: return 'Shootout'
    if sport == 'mlb':
        return (st['type'].get('shortDetail') or '').replace('Bot ', 'Bottom ').replace('Mid ', 'Middle ')
    p = st.get('period') or 0
    if kind == 'soccer':
        m = re.match(r"\d+'", st['type'].get('shortDetail') or '')
        return m.group(0) if m else 'Extra time' if p > 2 else '2nd half' if p == 2 else '1st half'
    part, last = ('half', 2) if sport == 'cbb' else ('period', 3) if sport == 'nhl' else ('quarter', 4)
    if p > last: return 'Overtime'
    t = f'{ORD.get(p, "4th" if p > 3 else "1st")} {part}'
    return f'End of {t}' if 'END_PERIOD' in n else t


def team_logo(t):
    """'ncaa/500/61' from ESPN's picture address, or '' for anything unexpected. The page builds the address again."""
    m = re.fullmatch(r'https://a\.espncdn\.com/i/teamlogos/([A-Za-z0-9/_-]{3,60})\.png', str(t['team'].get('logo') or ''))
    return m.group(1) if m else ''


def team_name(sport, t):
    return t['team'].get('location') if sport in ('cfb', 'cbb') else t['team'].get('shortDisplayName') or t['team'].get('displayName')


TITLES = [('nfl', 'Super Bowl', 'Super Bowl'), ('mlb', 'World Series', 'World Series'), ('mlb', 'NLCS|ALCS|NLDS|ALDS|Wild Card', 'Baseball playoffs'),
          ('cfb', 'National Championship', 'National Championship'), ('cfb', 'Playoff', 'College Football Playoff'),
          ('nba', 'NBA Finals', 'NBA Finals'), ('nhl', 'Stanley Cup Final', 'Stanley Cup Final'),
          ('cbb', 'National Championship', 'National Championship'), ('cbb', 'Basketball Championship', 'NCAA Tournament')]
LEAGUES = {'cfb': 'College football', 'nfl': 'Pro football', 'mlb': 'Baseball', 'nba': 'NBA', 'cbb': 'College basketball', 'nhl': 'NHL hockey',
           'mls': 'MLS', 'epl': 'Premier League', 'ucl': 'Champions League'}


def title_for(notes, sport, post=False):
    for s, pat, name in TITLES:
        if s == sport and re.search(pat, notes):
            return name
    return {'nfl': 'NFL playoffs', 'nba': 'NBA playoffs', 'nhl': 'NHL playoffs', 'mlb': 'Baseball playoffs'}.get(sport, LEAGUES[sport]) if post else LEAGUES[sport]


def when_text(dt):
    now = local_now()
    days = (dt.date() - now.date()).days
    day = 'Today' if days == 0 else 'Tomorrow' if days == 1 else dt.strftime('%A') if days < 7 else f'{dt:%B} {dt.day}'
    return f'{day} {dt.hour % 12 or 12}:{dt.minute:02d}'


def parse_dt(s):
    return datetime.fromisoformat(s.replace('Z', '+00:00')).astimezone(ZoneInfo(CFG['tz']))


def scoreboard(sport, day):
    return f'{ESPN}{FEEDS[sport]}/scoreboard?dates={day:%Y%m%d}' + {'cfb': '&groups=80&limit=200', 'cbb': '&groups=50&limit=300'}.get(sport, '')


def usable(d):
    """Drop events that lack the parts we read, so one odd entry cannot blank the rest."""
    out = []
    for e in d.get('events') or []:
        try:
            e['id'], e['date'], e['status']['type']['state']
            teams = e['competitions'][0]['competitors']
            if len(teams) == 2 and all(isinstance(t['team'], dict) and int(t.get('score') or 0) >= 0 for t in teams):
                out.append(e)
        except (KeyError, IndexError, TypeError, ValueError):
            pass
    return out


def field_pages(sport):
    """Golf and racing: one event with a top three. Returns (pages, anything live)."""
    out, live = [], False
    for e in get(f'{ESPN}{FIELDS[sport]}/scoreboard').get('events') or []:
        try:
            comps = e['competitions']
            comp = comps[0] if sport == 'golf' else next((c for c in comps if (c.get('type') or {}).get('abbreviation') == 'Race'), comps[-1])
            rnd = (comp.get('status') or {}).get('period') or 0
            if sport == 'golf':
                state, major = e['status']['type']['state'], bool(MAJORS.search(e['name']))
                if not (major or rnd >= 3):
                    continue
            else:
                state, major = comp['status']['type']['state'], bool(RACES.search(e['name']))
            if state != 'in':
                continue
            top = [c for c in sorted(comp['competitors'], key=lambda c: c.get('order') or 999)[:3] if c.get('athlete')]
            lead = [{'name': c['athlete']['displayName'].split(' ', 1)[-1],
                     'score': (c.get('score') if isinstance(c.get('score'), str) else 'E') if sport == 'golf' else ORD[i + 1]} for i, c in enumerate(top)]
        except (KeyError, IndexError, TypeError):
            continue
        live = True
        if lead:
            out.append({'kind': 'golf' if sport == 'golf' else 'racing', 'rank': 650 if major else 230, 'title': re.sub(r'^Masters Tournament$', 'The Masters', e['name']),
                        'status': ('Final round' if rnd >= 4 else f'Round {rnd}') if sport == 'golf' else f'Lap {rnd}' if rnd else 'Starting', 'leaders': lead})
    return out, live


def next_look(evs, now):
    """When this league is worth asking about again: now if a game is on, near the first start, or in 15 minutes."""
    if any(e['status']['type']['state'] == 'in' for e in evs):
        return now
    starts = [parse_dt(e['date']).timestamp() for e in evs if e['status']['type']['state'] == 'pre']
    return max(now, min(starts + [now + 900]))


def poll_sports():
    live_seen, finals, upcoming, up_at, kept = set(), {}, [], 0, {}
    while True:
        any_live = False
        if WAKE.is_set():
            WAKE.clear()
            up_at = 0
            kept.clear()
        try:
            feeds = {k: p for k, p in FEEDS.items() if k in CFG['sports']}
            now = local_now()
            today = now - timedelta(hours=4)  # late games still belong to last night's date
            pages = {k: [] for k in ('football', 'baseball', 'basketball', 'hockey', 'soccer')}
            failed = 0
            for sport in feeds:
                try:
                    day, evs, again = kept.get(sport, (None, None, 0))
                    if day != today.date() or time.time() >= again:
                        evs = usable(get(scoreboard(sport, today)))
                        kept[sport] = (today.date(), evs, next_look(evs, time.time()))
                except Exception as e:
                    print('sports:', sport, repr(e), file=sys.stderr)
                    failed += 1
                    continue
                playing = sum(e['status']['type']['state'] == 'in' for e in evs)
                for e in evs:
                    state = e['status']['type']['state']
                    if state == 'pre':
                        continue
                    v, notes = score_game(sport, e, playing == 1)
                    if state == 'in':
                        any_live = True
                        live_seen.add(e['id'])
                    elif e['id'] in live_seen:
                        finals.setdefault(e['id'], time.time())
                    if not v or (state == 'post' and time.time() - finals.get(e['id'], 0) > 1800):
                        continue
                    ts = sorted(e['competitions'][0]['competitors'], key=lambda t: t.get('homeAway') == 'home')
                    s = [int(t.get('score') or 0) for t in ts]
                    pages[KINDS[sport]].append({
                        'rank': v - (150 if state == 'post' else 0), 'title': title_for(notes, sport, (e.get('season') or {}).get('type') == 3), 'status': status_text(sport, e['status']),
                        'teams': [{'name': team_name(sport, t), 'logo': team_logo(t), 'score': s[i], 'lead': s[i] > s[1 - i]} for i, t in enumerate(ts)]})
            out = []
            for kind, games in pages.items():
                games.sort(key=lambda x: -x['rank'])
                if games:
                    out.append({'kind': kind, 'rank': games[0]['rank'], 'games': games[:3]})
            for sport in FIELDS:
                if sport not in CFG['sports']:
                    continue
                try:
                    found, live, again = kept.get(sport, ([], False, 0))
                    if time.time() >= again:
                        found, live = field_pages(sport)
                        kept[sport] = (found, live, time.time() + (0 if live else 900))
                    out += found
                    any_live = any_live or live
                except Exception as e:
                    print('sports:', sport, repr(e), file=sys.stderr)
                    failed += 1
            if failed and failed == len(CFG['sports']):
                raise OSError('no sports feed could be reached')
            out.sort(key=lambda x: -x['rank'])
            if time.time() - up_at > 3 * 3600:
                found = []
                try:
                    for d in range(0, 11):
                        for sport in feeds:
                            for e in usable(get(scoreboard(sport, now + timedelta(days=d)))):
                                v, notes = score_game(sport, e)
                                if v >= 260 and e['status']['type']['state'] == 'pre':
                                    ts = sorted(e['competitions'][0]['competitors'], key=lambda t: t.get('homeAway') == 'home')
                                    found.append({'dt': parse_dt(e['date']), 'v': v, 'teams': ' vs '.join(team_name(sport, t) or 'TBD' for t in ts)})
                        if any(g['dt'] > now for g in found):
                            break  # only the first day with a game is ever shown
                    upcoming, up_at = found, time.time()
                except Exception as e:  # live scores still go out; try the calendar again in ten minutes
                    print('sports: calendar', repr(e), file=sys.stderr)
                    up_at = time.time() - 3 * 3600 + 600
            soon = [g for g in upcoming if g['dt'] > now]
            nxt = None
            if soon:
                first = min(g['dt'].date() for g in soon)
                g = max((g for g in soon if g['dt'].date() == first), key=lambda g: g['v'])
                nxt = {'teams': g['teams'], 'when': when_text(g['dt']), 'at': int(g['dt'].timestamp())}
            with LOCK:
                STATE['sports'], STATE['next'], OK_AT['sports'] = out, nxt, time.time()
        except Exception as e:
            print('sports:', repr(e), file=sys.stderr)
        WAKE.wait(30 if any_live else 120)


# ---------- weather ----------
def poll_weather():
    while True:
        if CFG['lat'] is None:
            time.sleep(1)
            continue
        try:
            c = get(f"https://api.open-meteo.com/v1/forecast?latitude={CFG['lat']}&longitude={CFG['lon']}&current=temperature_2m,weather_code&temperature_unit=fahrenheit")['current']
            w = c['weather_code']
            t = 'Clear' if w <= 1 else 'Partly cloudy' if w == 2 else 'Cloudy' if w == 3 else 'Foggy' if w < 50 else \
                'Rain' if w < 70 or 80 <= w <= 82 else 'Snow' if w < 90 else 'Storms'
            with LOCK:
                STATE['weather'], OK_AT['weather'] = f"{t}, {round(c['temperature_2m'])}°", time.time()
            where = (CFG['lat'], CFG['lon'])
            for _ in range(180):
                time.sleep(5)
                if where != (CFG['lat'], CFG['lon']):
                    break
        except Exception as e:
            print('weather:', e, file=sys.stderr)
            time.sleep(60)


# ---------- news ----------
NEWS_FEEDS = {'top': ('NPR', 'https://feeds.npr.org/1001/rss.xml'), 'world': ('BBC', 'https://feeds.bbci.co.uk/news/world/rss.xml'),
              'sports': ('ESPN', 'https://www.espn.com/espn/rss/news'), 'aviation': ('AVweb', 'https://avweb.com/feed/'), 'local': ('Google News', '')}


def news_url(feed, place):
    if feed != 'local':
        return NEWS_FEEDS[feed][1]
    return 'https://news.google.com/rss/search?hl=en-US&gl=US&ceid=US:en&q=' + urllib.parse.quote(place + ' when:1d')


def read_rss(xml):
    """Headlines and times, nothing else. Titles are only ever shown as plain text."""
    out = []
    for item in re.findall(r'<item\b.*?</item>', xml, re.S)[:40]:
        t, d = re.search(r'<title>(.*?)</title>', item, re.S), re.search(r'<pubDate>(.*?)</pubDate>', item, re.S)
        if not t or not d:
            continue
        title = html.unescape(re.sub(r'<!\[CDATA\[(.*?)\]\]>', r'\1', t.group(1), flags=re.S))
        try:
            out.append({'title': re.sub(r'\s+', ' ', re.sub(r'<[^>]*>', '', title)).strip(), 'at': int(parsedate_to_datetime(d.group(1).strip()).timestamp())})
        except (ValueError, TypeError):
            pass
    return out


def pick_news(feeds, now):
    """feeds = [(key, items)]. Fresh headlines, taking turns between the chosen sources."""
    rows = []
    for key, items in feeds:
        row = []
        for x in items:
            title, source = x['title'], NEWS_FEEDS[key][0]
            if key == 'local' and ' - ' in title:
                title, source = title.rsplit(' - ', 1)
            if now - x['at'] <= 36 * 3600 and 15 <= len(title) <= 140:
                row.append({'title': title, 'source': source})
        rows.append(row[:6])
    out, seen = [], set()
    for i in range(6):
        for row in rows:
            if i < len(row) and row[i]['title'] not in seen:
                seen.add(row[i]['title'])
                out.append(row[i])
    return out[:12]


def poll_news():
    while True:
        NEWS_WAKE.clear()
        feeds, failed = [], 0
        for key in CFG['news']:
            if key == 'local' and not CFG['news_place']:
                continue
            try:
                feeds.append((key, read_rss(get_text(news_url(key, CFG['news_place'])))))
            except Exception as e:
                print('news:', key, repr(e), file=sys.stderr)
                failed += 1
        with LOCK:
            if feeds or not failed:
                STATE['news'] = pick_news(feeds, time.time())
            if feeds:
                OK_AT['news'] = time.time()
        NEWS_WAKE.wait(120 if failed else 900)


def clock_ok():
    """A Pi 4 has no battery clock. After a power cut its time is wrong until the network sets it."""
    return not os.path.isdir('/run/systemd/timesync') or os.path.exists('/run/systemd/timesync/synchronized')


def is_night():
    h, a, b = local_now().hour, CFG['night_start'], CFG['night_end']
    return clock_ok() and ((h >= a or h < b) if a > b else a <= h < b)


def snapshot():
    """Never hand stale data to the screen as if it were live."""
    now = time.time()
    with LOCK:
        s = dict(STATE)
        if now - OK_AT['planes'] > 130: s['planes'], s['radar'] = [], None
        if now - OK_AT['sports'] > 300: s['sports'] = []
        if now - OK_AT['weather'] > 7200: s['weather'] = None
        if now - OK_AT['news'] > 7200: s['news'] = []
        s['offline'] = now - max(OK_AT.values()) > 180 and now - START > 60
    s['tz'], s['clock'], s['design'] = CFG['tz'], clock_ok(), CFG['design']
    if CFG['lat'] is None:
        s['setup'] = {'url': f"http://{lan_ip()}:{CFG['port']}/setup", 'code': CFG['code']}
        s['night'] = s['offline'] = False
        return s
    s['night'] = is_night()
    return s


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('192.0.2.1', 9))  # no traffic is sent, this only asks which address we would use
        return s.getsockname()[0]
    except OSError:
        return '127.0.0.1'
    finally:
        s.close()


# ---------- setup ----------
def geocode(q):
    """US Census first (house-level, no key), then OpenStreetMap (worldwide, street or town level)."""
    e = urllib.parse.quote(q)
    try:
        m = get('https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=' + e)['result']['addressMatches']
        if m:
            return m[0]['coordinates']['y'], m[0]['coordinates']['x'], m[0]['matchedAddress']
    except Exception:
        pass
    m = get('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + e)
    if not m:
        raise ValueError('Could not find that address. Try just the street, town and ZIP code.')
    return float(m[0]['lat']), float(m[0]['lon']), m[0]['display_name']


TEAMS = {}


def team_list(sport):
    if sport not in TEAMS:
        d = get(f'{ESPN}{FEEDS[sport]}/teams?limit=1000')
        TEAMS[sport] = sorted(x['team']['displayName'] for x in d['sports'][0]['leagues'][0]['teams'])
    return TEAMS[sport]


def public_settings():
    return {'configured': CFG['lat'] is not None, 'sport_names': SPORTS, 'team_sports': list(FEEDS), 'news_names': NEWS,
            **{k: CFG[k] for k in ('sports', 'teams', 'radius_mi', 'night_start', 'night_end', 'design', 'news', 'news_place')}}


def apply_settings(d):
    new, found = {}, None
    addr = str(d.get('address') or '').strip()[:200]
    if addr:
        lat, lon, found = geocode(addr)
        new['lat'], new['lon'] = round(lat, 3), round(lon, 3)  # about a city block, on purpose
        try:
            new['tz'] = get(f"https://api.open-meteo.com/v1/forecast?latitude={new['lat']}&longitude={new['lon']}&current=weather_code&timezone=auto")['timezone']
            ZoneInfo(new['tz'])
        except Exception:
            new.pop('tz', None)
    elif CFG['lat'] is None:
        raise ValueError('Please enter an address.')
    new['sports'] = [s for s in SPORTS if s in (d.get('sports') or [])]
    new['teams'] = [str(x)[:60] for x in (d.get('teams') or []) if str(x).strip()][:8]
    if 'news' in d:
        new['news'] = [n for n in NEWS if n in (d.get('news') or [])]
        new['news_place'] = re.sub(r'\s+', ' ', str(d.get('news_place') or '')).strip()[:60]
    for k, lo, hi in (('radius_mi', 2, 40), ('night_start', 0, 23), ('night_end', 0, 23)):
        if k in d:
            new[k] = min(hi, max(lo, int(d[k])))
    with LOCK:
        CFG.update(new)
        save_config()
        if 'lat' in new:
            STATE.update(planes=[], last_plane=None, weather=None, radar=None)
        STATE.update(sports=[], next=None)
    WAKE.set()
    NEWS_WAKE.set()
    return found


LAN = os.environ.get('BOARD_LAN') == '1'  # home servers: let every device on the network see the board, not just this one
FAILS = {'n': 0, 'until': 0}
SHOWN = {'at': time.monotonic()}  # when the screen last asked for data; kiosk.sh restarts a stuck browser


class H(SimpleHTTPRequestHandler):
    """The board itself is for this device only. Other devices on the network get just the setup page, behind the code."""

    timeout = 20  # drop connections that go quiet

    def __init__(self, *a, **k):
        super().__init__(*a, directory=HERE, **k)

    def local(self):
        return LAN or self.client_address[0] == '127.0.0.1'

    def send_json(self, obj, status=200):
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def allowed(self, path):
        # the design page previews the board with sample data, so it needs these plain files, never /state.json
        return self.local() or path in ('/setup', '/setup.html', '/design', '/design.html', '/design.js', '/settings.js', '/index.html', '/config.js', '/engine.js',
                                        '/demos.json') or bool(re.fullmatch(r'/(fonts|art)/[\w-]+\.(ttf|woff2|png)', path))

    def do_HEAD(self):
        if not self.allowed(self.path.split('?')[0]):
            return self.send_error(403)
        super().do_HEAD()

    def do_GET(self):
        path = self.path.split('?')[0]
        if not self.allowed(path):
            return self.send_error(403, 'Open /setup instead')
        if path == '/state.json':
            SHOWN['at'] = time.monotonic()
            s = snapshot()
            host = self.headers.get('Host') or ''
            if LAN and 'setup' in s and re.fullmatch(r'[\w.\-\[\]:]{1,100}', host):
                s['setup']['url'] = f'http://{host}/setup'  # inside a container our own address means nothing to the viewer
            return self.send_json(s)
        if path == '/shown':
            return self.send_json(int(time.monotonic() - SHOWN['at']))
        if path == '/setup':
            self.path = '/setup.html'
        if path == '/design':
            self.path = '/design.html'
        super().do_GET()

    def do_POST(self):
        try:
            n = int(self.headers.get('Content-Length') or 0)
            if not 0 < n < 20000:
                return self.send_json({'error': 'Bad request'}, 400)
            d = json.loads(self.rfile.read(n))
            if time.time() < FAILS['until']:
                return self.send_json({'error': 'Too many wrong codes. Wait a minute and try again.'}, 429)
            if not hmac.compare_digest(str(d.get('code', '')).encode(), CFG['code'].encode()):
                FAILS['n'] += 1
                if FAILS['n'] >= 5:
                    FAILS.update(n=0, until=time.time() + 60)
                return self.send_json({'error': 'That code is not right.'}, 403)
            FAILS['n'] = 0
            if self.path == '/api/settings':
                return self.send_json(public_settings())
            if self.path == '/api/teams' and d.get('sport') in FEEDS:
                return self.send_json({'teams': team_list(d['sport'])})
            if self.path == '/api/design':
                design = clean_design(d.get('design'))
                if design is None:
                    return self.send_json({'error': 'That is not a design.'}, 400)
                with LOCK:
                    CFG['design'] = design
                    save_config()
                return self.send_json({'ok': True})
            if self.path == '/api/save':
                return self.send_json({'ok': True, 'found': apply_settings(d)})
            self.send_json({'error': 'Not found'}, 404)
        except ValueError as e:
            self.send_json({'error': str(e)}, 400)
        except Exception as e:
            print('setup:', repr(e), file=sys.stderr)
            self.send_json({'error': 'Something went wrong. Check the internet connection and try again.'}, 502)

    def list_directory(self, path):
        self.send_error(404)

    def log_message(self, *a):
        pass


START = time.time()
if __name__ == '__main__':
    load_config()
    if '--code' in sys.argv and LAN:
        sys.exit(print(f"Add /setup to your board's address. Code {CFG['code']}"))
    if '--code' in sys.argv:
        sys.exit(print(f"http://{lan_ip()}:{CFG['port']}/setup  code {CFG['code']}"))
    for f in (poll_planes, poll_sports, poll_weather, poll_news):
        threading.Thread(target=f, daemon=True).start()
    ThreadingHTTPServer(('0.0.0.0', CFG['port']), H).serve_forever()
