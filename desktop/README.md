# Wallpaper and screensaver on a computer

These have been tested in a browser with simulated settings, not yet inside the real apps.

## Build

`python3 build.py https://your-relay-address` makes everything in `dist/`. See `../relay` for the relay.

## Windows, free: Lively Wallpaper

1. Install [Lively](https://livelywallpaper.net).
2. Drag `skybox-lively.zip` into its window.
3. Right-click the wallpaper, choose **Customise**, and type your address.

To change the look, paste a code from the Skybox design page into **Design code**.

For a screensaver, look in Lively's Settings under Screensaver. The Microsoft Store version of Lively has to stay running for that.

## Windows: Wallpaper Engine

1. In the Wallpaper Engine editor, create a wallpaper from `dist/wallpaper-engine/index.html`. The app makes its own `project.json`.
2. Quit the editor. Open that `project.json` and paste the entries from `dist/wallpaper-engine-properties.json` into `general.properties`, next to `schemecolor`. Change nothing else.
3. Open the project again and type your address in the settings.

**Publishing to the Workshop:** do it by hand, in the app only. Wallpaper Engine's [rules](https://docs.wallpaperengine.io/web/ai-reference.md) say uploads by script, or more than one genre tag, get the Steam account banned. `Vehicle` or `Unspecified` fit as the single genre. The drawings were made with an AI image model and resemble real airline liveries, so check Steam's current rules on both first.

## Mac

Open the website in a browser, choose your settings, then copy the link under **Use it as a wallpaper or screensaver**. The link contains your spot, so don't share it.

- Wallpaper: add the link in [Plash](https://sindresorhus.com/plash). The current version needs macOS 26.4 or later.
- Screensaver: add the link in [WebViewScreenSaver](https://github.com/liquidx/webviewscreensaver) with a time of `-1`, which keeps it on that page.
