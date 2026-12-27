import json, os, sys, tempfile, unittest

os.environ['BOARD_CONFIG'] = os.path.join(tempfile.mkdtemp(), 'config.json')
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app


def city(lat, lon):
    return {'latitude': lat, 'longitude': lon}


BOS, BNA, ATL = city(42.36, -71.0), city(36.12, -86.68), city(33.64, -84.43)


def game(a, b, state='pre', score=(0, 0), period=0, ranks=(99, 99), note='', tv=(), season=2):
    return {'season': {'type': season}, 'status': {'period': period, 'type': {'state': state}},
            'competitions': [{'notes': [{'headline': note}], 'broadcasts': [{'names': list(tv)}], 'competitors': [
                {'team': {'displayName': n}, 'score': str(s), 'curatedRank': {'current': r}} for n, s, r in zip((a, b), score, ranks)]}]}


class Routes(unittest.TestCase):
    def test_keeps_believable_route(self):
        self.assertTrue(app.route_ok(BOS, ATL, 34.08, -83.86, 220))

    def test_drops_route_far_off_course(self):
        self.assertFalse(app.route_ok(BOS, BNA, 34.08, -83.86, 220))

    def test_drops_route_flown_backwards(self):
        self.assertFalse(app.route_ok(ATL, BOS, 34.08, -83.86, 220))


class Games(unittest.TestCase):
    def setUp(self):
        app.CFG['teams'] = ['Georgia Bulldogs', 'Atlanta Falcons']

    def v(self, sport, *a, **k):
        return app.score_game(sport, game(*a, **k))[0]

    def test_first_team_beats_everything(self):
        self.assertGreater(self.v('cfb', 'Georgia Bulldogs', 'X'), self.v('nfl', 'A', 'B', note='Super Bowl', season=3))

    def test_small_games_are_left_out(self):
        self.assertEqual(self.v('cfb', 'X', 'Y'), 0)
        self.assertEqual(self.v('mlb', 'X', 'Y'), 0)

    def test_close_finish_moves_up(self):
        self.assertGreater(self.v('nfl', 'A', 'B', state='in', score=(20, 17), period=4), self.v('nfl', 'A', 'B', state='in', score=(40, 3), period=4))

    def test_second_team_beats_ordinary_game(self):
        self.assertGreater(self.v('nfl', 'Atlanta Falcons', 'B'), self.v('nfl', 'A', 'B', tv=['CBS']))


class Aircraft(unittest.TestCase):
    def test_types(self):
        def shape(code):
            return next((s for rx, _, s in app.TYPES if rx.match(code)), None)
        for code, want in {'B350': 'turboprop', 'B38M': 'narrow', 'B712': 'regional', 'C172': 'prop', 'B744': 'jumbo', 'C130': 'military'}.items():
            self.assertEqual(shape(code), want, code)

    def test_every_shape_has_art(self):
        for _, _, s in app.TYPES:
            self.assertTrue(s == 'none' or os.path.exists(f'{app.HERE}/art/{s}.png'), s)


class Settings(unittest.TestCase):
    def test_address_is_not_stored(self):
        app.geocode = lambda q: (40.123456, -75.654321, 'SOMEWHERE')
        app.get = lambda u: {'timezone': 'America/New_York'}
        app.apply_settings({'address': '1 Example Road', 'sports': ['nfl', 'nope'], 'teams': [], 'radius_mi': 999})
        with open(app.CFG_PATH) as f:
            text = f.read()
        self.assertNotIn('Example', text)
        self.assertEqual((app.CFG['lat'], app.CFG['sports'], app.CFG['radius_mi']), (40.123, ['nfl'], 40))
        self.assertEqual(os.stat(app.CFG_PATH).st_mode & 0o777, 0o600)


class Recovery(unittest.TestCase):
    def setUp(self):
        self.saved = dict(app.CFG)
        os.makedirs(os.path.dirname(app.CFG_PATH), exist_ok=True)

    def tearDown(self):
        app.CFG.clear()
        app.CFG.update(self.saved)

    def load(self, text):
        app.CFG.update(lat=None, lon=None, tz='America/New_York', code=None, sports=list(app.SPORTS), port=8090)
        with open(app.CFG_PATH, 'w') as f:
            f.write(text)
        app.load_config()

    def test_half_written_or_empty_settings_still_start(self):
        for bad in ('', '{"lat": 40.6', '[]', 'null', '\x00\x00'):
            self.load(bad)
            self.assertIsNone(app.CFG['lat'])
            self.assertIn('setup', app.snapshot())
            with open(app.CFG_PATH) as f:
                self.assertEqual(json.load(f)['code'], app.CFG['code'])

    def test_bad_values_are_ignored_and_good_ones_kept(self):
        self.load(json.dumps({'lat': 40.64, 'lon': -73.78, 'tz': 'Mars/Base', 'port': 'x', 'sports': ['nfl'], 'other': 1}))
        self.assertEqual((app.CFG['lat'], app.CFG['tz'], app.CFG['port'], app.CFG['sports']), (40.64, 'America/New_York', 8090, ['nfl']))
        self.assertNotIn('setup', app.snapshot())

    def test_half_a_location_means_setup(self):
        self.load('{"lat": 40.64}')
        self.assertIn('setup', app.snapshot())


class Feeds(unittest.TestCase):
    def test_odd_events_are_dropped(self):
        good = game('A', 'B') | {'id': '1', 'date': '2026-12-27T18:00Z'}
        self.assertEqual(app.usable({'events': [good, {}, {'id': '2'}, None, {**good, 'competitions': []}]}), [good])
        self.assertEqual(app.usable({'events': None}), [])


class PlaneFeeds(unittest.TestCase):
    def run_day(self, answer, seconds=86400):
        feeds = [dict(f, next=0, day=0, used=0) for f in app.PLANE_FEEDS]
        for f in feeds:
            f.pop('ok', None)
        clock, asked, got = [86400 * 20000.0], [], 0
        real_time, real_get, err = app.time.time, app.get, sys.stderr

        def get(url):
            host = url.split('/')[2]
            asked.append((clock[0], host))
            return answer(host)
        app.time.time, app.get, sys.stderr = lambda: clock[0], get, open(os.devnull, 'w')
        try:
            for _ in range(seconds):
                try:
                    got += app.fetch_planes(20, feeds) is not None
                except Exception:
                    pass
                clock[0] += 1
        finally:
            sys.stderr.close()
            app.time.time, app.get, sys.stderr = real_time, real_get, err
        return asked, got

    def test_first_feed_alone_when_it_works(self):
        asked, got = self.run_day(lambda host: {'ac': []})
        self.assertEqual({h for _, h in asked}, {'opendata.adsb.fi'})
        self.assertEqual(got, 86400 // 15)

    def test_backup_stays_under_its_daily_limit(self):
        def answer(host):
            if 'adsb.fi' in host:
                raise OSError('down')
            return {'ac': []}
        asked, got = self.run_day(answer)
        lol = [t for t, h in asked if 'lol' in h]
        self.assertEqual(len(lol), 480)
        self.assertGreaterEqual(min(b - a for a, b in zip(lol, lol[1:])), 60)

    def test_retry_after_is_obeyed(self):
        def answer(host):
            raise app.urllib.error.HTTPError('x', 429, 'slow down', {'Retry-After': '3600'}, None)
        asked, got = self.run_day(answer, 7100)
        self.assertEqual((len(asked), got), (4, 0))

if __name__ == '__main__':
    unittest.main()
