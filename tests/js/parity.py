"""Runs app.py on cases sent by parity.test.mjs, so the browser version can be compared with it."""
import json, os, sys, tempfile

os.environ['BOARD_CONFIG'] = os.path.join(tempfile.mkdtemp(), 'config.json')
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..'))
import app


class Done(BaseException):
    pass


def stop(*a):
    raise Done


d = json.load(sys.stdin)
app.CFG.update(d['settings'])
app.time.time = lambda: d['now']
real = app.datetime


class Clock(real):
    @classmethod
    def now(cls, tz=None):
        return real.fromtimestamp(d['now'], tz)


app.datetime = Clock


def get_text(url):
    with open(d['news_file']) as f:
        return f.read()


app.get_text = get_text


def get(url):
    if 'adsb.fi/' in url: return {'ac': d['planes']}
    if '/callsign/' in url: return {'response': {'flightroute': d['routes'].get(url.rsplit('/', 1)[1])}}
    if '/aircraft/' in url: return {'response': {'aircraft': {'manufacturer': 'CIRRUS DESIGN'}}}
    if 'open-meteo' in url: return {'current': {'temperature_2m': 44.5, 'weather_code': 45}}
    for k, p in {**app.FEEDS, **app.FIELDS}.items():
        if p + '/' in url:
            if k in d['broken']: raise OSError('down')
            return {'events': d['scores'][k]}
    raise OSError(url)


app.get = get
app.time.sleep = stop
app.WAKE.wait = stop
app.NEWS_WAKE.wait = stop
app.clock_ok = lambda: True
night, app.is_night = app.is_night, lambda: False
for poll in (app.poll_planes, app.poll_sports, app.poll_weather, app.poll_news):
    try:
        poll()
    except Done:
        pass
app.START, app.is_night = d['now'] - 1000, night
print(json.dumps({'route_ok': [app.route_ok(*c) for c in d['route_cases']], 'when': [app.when_text(app.parse_dt(s)) for s in d['dates']],
                  'state': app.snapshot()}))
