# Skybox

**[See the planes over your town](https://skybox.lexibuilds.ai)**: a five-minute live preview, then get your own below.

A calm little screen that shows the plane flying over your house and the score of the big game. Made for a Raspberry Pi and a 10-inch display, with type large enough to read from a chair.

![A plane overhead](docs/plane.png)

| | |
|---|---|
| ![Football](docs/football.png) | ![Golf](docs/golf.png) |

## What it shows

- **Radar:** an optional page with every flight within 5, 10, 25, 50 or 100 miles. It takes turns describing the closest five beside the map. Private planes are only labelled "Private". The dots move by estimate for up to 90 seconds between updates.
- **Planes near you:** type, airline, height, speed, distance and which way to look. The route appears when it fits where the plane actually is, because free route data is sometimes wrong.
- **Big games only:** football, basketball, baseball, hockey, soccer, golf and racing. Up to three games per page, chosen by how much they matter. Your first team always comes first.
- **Nothing on?** A clock, the weather, the last plane and the next big game.
- **At night:** a dim clock.

It fades between pages by itself. There is nothing to press, no account and no API key. If the page, the browser or the power fails, it is built to come back on its own.

## Make it yours

| | |
|---|---|
| ![Dark](docs/dark.png) | ![Ballpark](docs/ballpark.png) |

The design page has seven looks to start from, including a heads-up display with one big dial, and lets you change the colors, font, text size, which pages show, their order and how long each stays up (5 seconds to 10 minutes). It previews as you go and warns you when colors are hard to read.

Numbers can have their own font, size and color, and units can be feet and miles or meters and kilometers, °F or °C, 12- or 24-hour. Choose **Arrange my own** to put scores, planes, the clock, weather and news on one screen and drag them where you want.

Tap or click the board to move to the next page. On a screen you arranged yourself, tap a piece to see the next thing in it. This does not work in the wallpaper and Android versions.

Team logos are loaded from ESPN while the board runs and are not part of this project. They belong to their teams. You can turn them off on the design page.

News is off until you choose a source in Settings: NPR, BBC, ESPN, AVweb or local headlines from Google News.

On a Raspberry Pi, open the setup page and choose **Change the colors, font and pages**. To share a design, copy its code and send it. Anyone can paste it into their own design page. A design only holds choices about the look, so it can't run code and never contains your address or teams.

## Raspberry Pi

You need a Raspberry Pi 4 or 5 with Raspberry Pi OS (64-bit, with desktop), connected to Wi-Fi, and a screen.

```bash
git clone https://github.com/4Doubtful/skybox.git
cd skybox
./install.sh
```

Restart the Pi. The board shows a web address and a 6-digit code. Open the address on a phone on the same Wi-Fi, enter the code, then choose your address, sports and favorite teams.

To change something later, open the same page again. `python3 app.py --code` prints the address and code. `./install.sh --remove` undoes the install.

## Any computer

For Windows, Mac or Linux with [Python](https://www.python.org/downloads/) 3.9 or newer. There is nothing else to install, except on Windows, where you also run `pip install tzdata`.

1. [Download Skybox](https://github.com/4Doubtful/skybox/archive/refs/heads/main.zip) and unzip it.
2. Open a terminal in that folder and run `python3 app.py` (`python app.py` on Windows).
3. Open `http://127.0.0.1:8090`. The first time, it shows a setup address and a 6-digit code.

Leave the terminal open while you use it. To have it start by itself or show on other screens in the house, use Docker.

**Just want to look?** Open `http://127.0.0.1:8090/?demo=plane`. Other samples are `football`, `golf`, `baseball`, `two`, `three`, `clock` and `night`.

## Docker

For a home server or any computer that stays on:

```bash
docker run -d --name skybox --restart unless-stopped -p 8090:8090 -v skybox:/data ghcr.io/4doubtful/skybox
```

Open `http://YOUR-SERVER:8090` on any screen in the house. It shows a setup address and a 6-digit code. Every screen shows the same board.

- **Change settings later:** add `/setup` to the address. `docker exec skybox python app.py --code` shows the code.
- **Update:** `docker pull ghcr.io/4doubtful/skybox && docker rm -f skybox`, then run the first command again. Your settings are kept.
- **Compose:** use [compose.yaml](compose.yaml).
- **Build it yourself:** `docker build -t skybox https://github.com/4Doubtful/skybox.git`

Anyone on your network can see the board, which hints at where you live. Don't open the port to the internet.

## Other ways to use it

- **Your own website:** it can run on Cloudflare, see [relay](relay/README.md). The free plane service refuses many requests from Cloudflare's shared addresses, so a home copy is steadier.
- **Windows and Mac wallpaper or screensaver:** see [desktop](desktop/README.md).
- **Android screensaver:** see [android](android/README.md).
- **iPhone and iPad:** Apple does not allow custom screensavers. Run Skybox on a computer or Raspberry Pi with Docker and open its address on the same Wi-Fi.

## Status

New, and honest about it:

- **Raspberry Pi:** the installer is tested on GitHub's ARM machines with stand-ins for the Pi's own settings tool and browser. Recovery from a crashed page, browser or app is tested with Raspberry Pi OS's real browser and window system on a Pi 5. A full install on a fresh Pi and a real power cut are not tested yet.
- **Website:** [skybox.lexibuilds.ai](https://skybox.lexibuilds.ai) is a preview. It asks for planes once, then estimates where they are from their heading and speed for five minutes. The Deploy to Cloudflare button has not been tried with a real account.
- **Docker:** tested on GitHub's Intel and ARM machines, not on a NAS.
- **Wallpapers:** tested in a browser with simulated settings, not in the real apps.
- **Scores:** college football and the Premier League have been watched live. The other sports have been checked with saved or sample scores. NBA and NHL games show only when they are on national TV, in the playoffs, or include one of your teams.

Bug reports are welcome.

## Privacy

- Your street address is looked up once and not saved. Only coordinates rounded to about a city block are kept, in `~/.config/skybox/config.json` on the device.
- On the website, your spot stays in your browser. The site sees it, rounded to about half a mile, when it looks for planes, and does not log it.
- The address goes to the US Census geocoder and, if that finds nothing, to OpenStreetMap. The rounded coordinates go to adsb.fi (or adsb.lol) and Open-Meteo.
- On a Raspberry Pi, other devices on your network can reach only the setup page, which needs the code. It uses plain HTTP, so use it on a network you trust and don't expose the port to the internet.

## Where the data comes from

- Aircraft positions: [adsb.fi](https://adsb.fi) on the Raspberry Pi, Docker and Android versions, for personal, non-commercial use, with [adsb.lol](https://adsb.lol) as a backup. The website uses adsb.lol, under the [ODbL](https://opendatacommons.org/licenses/odbl/)
- Routes and aircraft details: [adsbdb](https://www.adsbdb.com)
- Weather: [Open-Meteo](https://open-meteo.com), under CC BY 4.0
- Address lookup: US Census Bureau and © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- Scores: ESPN's public scoreboard feed, which is unofficial and could change or stop at any time

These are free services, so please keep the polling polite.

## Good to know

- Drawings match the kind of aircraft and sometimes the airline's colors, not always the exact model. They were made with an AI image model. A few rare types show words only.
- To add a drawing, put a right-facing side view on white in `web/art/` and point to it in `TYPES` or `AIRLINES` in `app.py`.
- Run the tests with `python3 -m unittest discover -s tests` and `node --test tests/js/*.test.mjs`. The second one checks that the browser version and `app.py` agree.

## License

Code is [MIT](LICENSE). The fonts are DM Serif Display, Zilla Slab, Jost, Inter, Atkinson Hyperlegible, Saira Semi Condensed and a trimmed, renamed copy of Playfair Display, all under the SIL Open Font License (see [web/fonts](web/fonts)). This is a hobby project, not affiliated with or endorsed by any airline, aircraft maker, team, league or ESPN. Their names and liveries belong to them.
