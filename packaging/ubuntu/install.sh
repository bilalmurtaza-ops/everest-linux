#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "[everest-linux] Installing udev rules to /etc/udev/rules.d/99-mountain-everest.rules..."
sudo install -D -m 0644 "${SCRIPT_DIR}/99-mountain-everest.rules" /etc/udev/rules.d/99-mountain-everest.rules
sudo udevadm control --reload-rules
sudo udevadm trigger --subsystem-match=hidraw

echo "[everest-linux] Installing systemd user service..."
mkdir -p "${HOME}/.config/systemd/user"
install -m 0644 "${SCRIPT_DIR}/everestd.service" "${HOME}/.config/systemd/user/everestd.service"
systemctl --user daemon-reload || true

echo "[everest-linux] Done. Unplug and replug your Mountain Everest keyboard if currently connected."
