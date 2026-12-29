# Ubuntu Setup Guide

## Prerequisites

- Ubuntu 22.04 LTS or 24.04 LTS (x86_64 or arm64)
- Node.js 22.12+ (Node 24 recommended for native `node:sqlite`)
- `udev` / `systemd` (standard on Ubuntu)

## Option A — Installing the `.deb` Package (Recommended)

Download the latest `.deb` from GitHub Releases or CI artifacts, then run:

```bash
sudo apt install ./everest-linux_*.deb
```

The post-install script automatically:

- Installs `/etc/udev/rules.d/99-mountain-everest.rules`
- Reloads `udev` and triggers `hidraw` matching
- Installs `/usr/lib/systemd/user/everestd.service`

Unplug and replug your Mountain Everest keyboard once after installation.

## Option B — Running From Source

```bash
git clone https://github.com/bilalmurtaza-ops/everest-linux.git
cd everest-linux
npm install
npm run build
./packaging/ubuntu/install.sh
```

Enable the user daemon:

```bash
systemctl --user enable --now everestd.service
systemctl --user status everestd.service
```

## Diagnostics (`everest-ctl doctor`)

Verify device detection and permissions:

```bash
everest-ctl doctor
everest-ctl status
```

If `/dev/hidraw*` permission checks fail:

1. Ensure `/etc/udev/rules.d/99-mountain-everest.rules` exists.
2. Run `sudo udevadm control --reload-rules && sudo udevadm trigger --subsystem-match=hidraw`.
3. Replug the USB cable so `logind` applies `TAG+="uaccess"` to your active desktop session.
4. Check `lsusb | grep 3282` to confirm the keyboard enumerates with Vendor ID `3282`.

## Uninstalling

```bash
./packaging/ubuntu/uninstall.sh
```

Or if installed via `.deb`:

```bash
sudo apt remove --purge everest-linux
```
