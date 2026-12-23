#!/usr/bin/env bash
# Keeps the board open full screen. If the browser ever closes, it comes back.
URL=http://127.0.0.1:8090/
BROWSER=$(command -v chromium || command -v chromium-browser)
until curl -sf -m 3 -o /dev/null "$URL"; do sleep 1; done
while true; do
  "$BROWSER" --kiosk --app="$URL" --user-data-dir="$HOME/.cache/planes-and-scores" \
    --no-first-run --noerrdialogs --disable-infobars --disable-session-crashed-bubble \
    --password-store=basic --overscroll-history-navigation=0 --disable-pinch
  sleep 3
done
