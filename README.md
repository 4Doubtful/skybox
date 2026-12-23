# Planes and Scores

A calm little screen that shows the plane flying over your house and the score of the big game. Made for a Raspberry Pi and a 10-inch display, with type large enough to read from a chair.

![A plane overhead](docs/plane.png)

| | |
|---|---|
| ![Football](docs/football.png) | ![Golf](docs/golf.png) |

## What it shows

- **Planes near you:** type, airline, height, speed, distance and which way to look. The route appears when it fits where the plane actually is, because free route data is sometimes wrong.
- **Big games only:** college football, NFL, baseball and golf. Up to three games per page, chosen by how much they matter. Your first team always comes first.
- **Nothing on?** A clock, the weather, the last plane and the next big game.
- **At night:** a dim clock.

It fades between pages by itself. There is nothing to press, no account and no API key.

## Set it up

You need a Raspberry Pi 4 or 5 with Raspberry Pi OS (64-bit, with desktop), connected to Wi-Fi, and a screen.

```bash
git clone https://github.com/4Doubtful/planes-and-scores.git
cd planes-and-scores
./install.sh
```

Restart the Pi. The board shows a web address and a 6-digit code. Open the address on a phone on the same Wi-Fi, enter the code, then choose your address, sports and favorite teams.

To change something later, open the same page again. `python3 app.py --code` prints the address and code. `./install.sh --remove` undoes the install.

**Just want to look?** On any computer with Python 3.9 or newer, run `python3 app.py` and open `http://127.0.0.1:8090/?demo=plane`. Other samples are `football`, `golf`, `baseball`, `two`, `three`, `clock` and `night`. On Windows, also run `pip install tzdata`.

## Use it as a computer wallpaper or screensaver

Keep `python3 app.py` running, then point one of these apps at `http://127.0.0.1:8090/`:

- **Windows:** [Lively Wallpaper](https://livelywallpaper.net) (free) does wallpapers and screensavers.
- **Mac:** [Plash](https://sindresorhus.com/plash) (free) for the wallpaper, [WebViewScreenSaver](https://github.com/liquidx/webviewscreensaver) for the screensaver.

These should work because each one displays a web page, but they have not been tested with this project yet. The page also has a tall layout for phones. Opening it on a phone away from the board needs a hosted version, which does not exist yet.

## Status

This is new. The board and setup page have been run on a Raspberry Pi 5 with live planes and a live college football game. The installer has not been tested on a fresh Pi yet, and the NFL, baseball and golf pages have only been checked with sample scores. Bug reports are welcome.

## Privacy

- Your street address is looked up once and not saved. Only coordinates rounded to about a city block are kept, in `~/.config/planes-and-scores/config.json` on the device.
- The address goes to the US Census geocoder and, if that finds nothing, to OpenStreetMap. The rounded coordinates go to adsb.lol and Open-Meteo.
- Other devices on your network can reach only the setup page, which needs the code. It uses plain HTTP, so use it on a network you trust and don't expose the port to the internet.

## Where the data comes from

- Aircraft positions: [adsb.lol](https://adsb.lol), under the [ODbL](https://opendatacommons.org/licenses/odbl/)
- Routes and aircraft details: [adsbdb](https://www.adsbdb.com)
- Weather: [Open-Meteo](https://open-meteo.com), under CC BY 4.0
- Address lookup: US Census Bureau and © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- Scores: ESPN's public scoreboard feed, which is unofficial and could change or stop at any time

These are free services, so please keep the polling polite.

## Good to know

- Drawings match the kind of aircraft and sometimes the airline's colors, not always the exact model. They were made with an AI image model. A few rare types show words only.
- To add a drawing, put a right-facing side view on white in `web/art/` and point to it in `TYPES` or `AIRLINES` in `app.py`.
- Run the tests with `python3 -m unittest discover -s tests`.

## License

Code is [MIT](LICENSE). The DM Serif Display font is under the [SIL Open Font License](web/fonts/OFL.txt). This is a hobby project, not affiliated with or endorsed by any airline, aircraft maker, team, league or ESPN. Their names and liveries belong to them.
