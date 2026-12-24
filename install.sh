#!/usr/bin/env bash
# Sets up Raspberry Pi OS (64-bit, with desktop) to boot straight into the board.
# Run as your normal user from inside this folder: ./install.sh      Undo: ./install.sh --remove
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
DIR=$PWD
UNIT=~/.config/systemd/user/planes-and-scores.service
AUTO=~/.config/autostart/planes-and-scores.desktop
PANEL=~/.config/wf-panel-pi/wf-panel-pi.ini

if [ "$(id -u)" = 0 ]; then echo "Run this as your normal user, not root."; exit 1; fi
if [ "${1:-}" = "--remove" ]; then
  systemctl --user disable --now planes-and-scores.service || true
  rm -f "$UNIT" "$AUTO"
  systemctl --user daemon-reload || true
  if [ -e "$PANEL.before-board" ]; then mv "$PANEL.before-board" "$PANEL"
  elif grep -qs "written by planes-and-scores" "$PANEL"; then rm -f "$PANEL"; fi
  echo "Removed. Your settings are still in ~/.config/planes-and-scores."
  exit 0
fi

if ! command -v chromium >/dev/null && ! command -v chromium-browser >/dev/null; then
  sudo apt-get update && sudo apt-get install -y chromium
fi
command -v curl >/dev/null || sudo apt-get install -y curl

mkdir -p "$(dirname "$UNIT")" "$(dirname "$AUTO")"
cat > "$UNIT" <<EOF
[Unit]
Description=Planes and scores board

[Service]
ExecStart=/usr/bin/python3 "$DIR/app.py"
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
EOF
cat > "$AUTO" <<EOF
[Desktop Entry]
Type=Application
Name=Planes and scores
Exec="$DIR/kiosk.sh"
EOF
chmod +x kiosk.sh

# The desktop's "updates available" and "low voltage" pop-ups would cover the board, so leave those two out of the panel.
if [ -e /etc/xdg/wf-panel-pi/wf-panel-pi.ini ] && ! grep -qs "written by planes-and-scores" "$PANEL"; then
  mkdir -p "$(dirname "$PANEL")"
  if [ -e "$PANEL" ]; then cp "$PANEL" "$PANEL.before-board"; fi
  { echo "# written by planes-and-scores"
    sed -E '/^widgets_right=/ s/(^widgets_right=| )(power|updater)( |$)/\1/g; /^widgets_right=/ s/(^widgets_right=| )(power|updater)( |$)/\1/g' \
      "$( [ -e "$PANEL" ] && echo "$PANEL" || echo /etc/xdg/wf-panel-pi/wf-panel-pi.ini )"
  } > "$PANEL.new"
  mv "$PANEL.new" "$PANEL"
fi
systemctl --user daemon-reload
systemctl --user enable planes-and-scores.service
systemctl --user restart planes-and-scores.service   # also picks up new code when run again
sudo loginctl enable-linger "$USER"

if command -v raspi-config >/dev/null; then
  sudo raspi-config nonint do_boot_behaviour B4   # log in to the desktop automatically
  sudo raspi-config nonint do_blanking 1          # never blank the screen
fi

sleep 2
echo
echo "Done. Restart the Pi and the board opens by itself."
python3 app.py --code
