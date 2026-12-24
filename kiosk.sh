#!/usr/bin/env bash
# Keeps the board on screen. Restarts the browser if it closes, or if the page stops asking for data.
PORT=${BOARD_PORT:-8090}
STUCK=${BOARD_STUCK_SECONDS:-120}
URL=http://127.0.0.1:$PORT
BROWSER=$(command -v chromium || command -v chromium-browser)
# The browser profile lives in memory: no wear on the SD card, and nothing left over from a power cut.
PROFILE=${XDG_RUNTIME_DIR:-/tmp}/planes-and-scores
pid=
trap '[ -n "$pid" ] && kill "$pid" 2>/dev/null; exit 0' TERM INT

while true; do
  until curl -sf -m 3 -o /dev/null "$URL/shown"; do sleep 1; done
  rm -rf "$PROFILE"
  "$BROWSER" --kiosk --app="$URL/" --user-data-dir="$PROFILE" --disk-cache-size=10000000 \
    --no-first-run --noerrdialogs --disable-infobars --disable-session-crashed-bubble --hide-crash-restore-bubble \
    --password-store=basic --disable-component-update --disable-features=Translate \
    --overscroll-history-navigation=0 --disable-pinch >/dev/null 2>&1 &
  pid=$!
  started=$SECONDS
  while kill -0 "$pid" 2>/dev/null; do
    sleep 5
    quiet=$(curl -sf -m 3 "$URL/shown") || continue   # the app itself is restarting, the page will wait
    if [ $((SECONDS - started)) -gt "$STUCK" ] && [ "$quiet" -gt "$STUCK" ]; then
      kill "$pid"; sleep 3; kill -9 "$pid" 2>/dev/null
    fi
  done
  wait "$pid" 2>/dev/null
  sleep 2
done
