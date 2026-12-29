#!/usr/bin/env bash
set -euo pipefail

systemctl --user disable --now everestd.service 2>/dev/null || true
rm -f "${HOME}/.config/systemd/user/everestd.service"
systemctl --user daemon-reload || true

sudo rm -f /etc/udev/rules.d/99-mountain-everest.rules
sudo udevadm control --reload-rules

echo "[everest-linux] Uninstalled udev rules and user service."
