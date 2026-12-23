import os, sys, tempfile, unittest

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


if __name__ == '__main__':
    unittest.main()
