# Everest Linux

[![CI](https://github.com/bilalmurtaza-ops/everest-linux/actions/workflows/ci.yml/badge.svg)](https://github.com/bilalmurtaza-ops/everest-linux/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-0094f2.svg)](LICENSE)

> **Unofficial Open-Source Project:** This software is an independent, community-developed interoperability tool for Linux and is **not** affiliated with, endorsed by, sponsored by, or supported by **Mountain**, **360 Service Agency GmbH**, or **Listan GmbH**. It contains **no** proprietary source code, binaries, firmware, icons, or assets from Mountain Base Camp. _Mountain_, _Everest 60_, _Everest Core_, _Everest Max_, and _Base Camp_ are trademarks of their respective owners and are used strictly to identify compatible hardware. Provided **AS IS** with no warranty — use with your hardware at your own risk.

Independent, open-source Linux control center, hardware daemon (`everestd`), and CLI (`everest-ctl`) for the **Mountain Everest** keyboard family — **Everest 60 (ANSI & ISO)**, **Everest Core**, and **Everest Max** (including detachable Numpad, 4× OLED Display Keys, Media Dock Display Dial, and 360° RGB Edge Bar).

Built from the ground up for **Ubuntu** with zero bloat: no telemetry, no Razer Chroma sync, no update nags, no cloud accounts, and no raw bootloader firmware flashing opcodes.

---

## Supported Hardware

| Keyboard Model             | USB VID:PID | MCU / Protocol            | Interface Matching                     |
| -------------------------- | ----------- | ------------------------- | -------------------------------------- |
| Mountain Everest 60 (ANSI) | `3282:0005` | Sonix (`everest60-sonix`) | USB `bInterfaceNumber == 2` (`MI_02`)  |
| Mountain Everest 60 (ISO)  | `3282:0006` | Sonix (`everest60-sonix`) | USB `bInterfaceNumber == 2` (`MI_02`)  |
| Mountain Everest Core      | `3282:0001` | GSPY (`everest-max-gspy`) | HID UsagePage `0xFF00`, Usage `0x0001` |
| Mountain Everest Max       | `3282:0001` | GSPY (`everest-max-gspy`) | HID UsagePage `0xFF00`, Usage `0x0001` |

> **Safety Note:** All firmware-flashing / bootloader erase and write commands are **intentionally excluded** to eliminate any risk of bricking your keyboard.

---

## Architecture

```text
everest-linux/
├── packages/
│   ├── protocol/   # Zero-dep pure TypeScript codecs (Sonix & GSPY), keymaps, HID usages
│   ├── hid/        # C99 Linux hidraw N-API addon + descriptor parser + command queue + mocks
│   ├── daemon/     # everestd IPC server (Unix 0600 socket / loopback HTTP + WS), node:sqlite DB
│   ├── cli/        # everest-ctl scriptable CLI (--json, profiles, RGB, dial, doctor, migration)
│   ├── ui/         # Original dark-mode React 19 + Vite + Zustand control center (1280×720)
│   └── desktop/    # Hardened Electron 35 shell (sandbox, CSP, AppIndicator tray, XDG autostart)
├── packaging/
│   └── ubuntu/     # udev rules, systemd --user unit, .desktop, postinst/postrm, install.sh
├── docs/           # Protocol reference, architecture decisions, Ubuntu setup guide
└── .github/        # CI: strict C99 ASan/UBSan + lint/typecheck/tests + Ubuntu .deb/.AppImage
```

---

## Quick Start (Ubuntu)

### 1. Install udev rules (non-root HID access)

```bash
./packaging/ubuntu/install.sh
```

Or manually install [99-mountain-everest.rules](packaging/ubuntu/99-mountain-everest.rules) and reload `udevadm`. See [docs/UBUNTU_SETUP.md](docs/UBUNTU_SETUP.md) for full instructions.

### 2. Development & Mock Mode (No Hardware Required)

```bash
npm install
npm run build
npm run dev:daemon
```

Open `http://127.0.0.1:13488` or run CLI commands:

```bash
node packages/cli/dist/bin.js status
node packages/cli/dist/bin.js doctor
node packages/cli/dist/bin.js lighting set wave --brightness 80 --speed 60
node packages/cli/dist/bin.js custom-rgb fill "#0094f2"
node packages/cli/dist/bin.js dial clock-format 24 analog
```

### 3. Import Existing Windows Settings (Read-Only)

Migrate your own local Windows `BaseCamp.db` safely in read-only mode without modifying the original file or redistributing any vendor data:

```bash
everest-ctl import-windows-db /path/to/BaseCamp.db
```

Handles legacy schema quirks automatically (`Everest60KeyBidings`, mixed `#hex`/`rgb(...)`, literal `"undefined"` fields).

---

## Verification & Quality Gates

- **TypeScript Strictness:** `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `isolatedModules`, `verbatimModuleSyntax`.
- **Native C99 Addon:** Compiled in CI with `-std=c99 -Wall -Wextra -Werror -pedantic` and tested under **AddressSanitizer + UndefinedBehaviorSanitizer**.
- **Runtime Dependencies:** Zero Express, zero `better-sqlite3` — uses built-in `node:http` and `node:sqlite` (`DatabaseSync`) on Node 24+.
- **Security:** `0600` Unix domain socket IPC, strict Zod validation on every REST route, Electron `contextIsolation: true` + `sandbox: true` + CSP, no shell execution for user actions.

```bash
npm run verify
```

---

## Documentation

- [Protocol Specification](docs/PROTOCOL.md) — Verified Sonix & GSPY HID report wire formats, opcodes, and timing tables.
- [Architecture Overview](docs/ARCHITECTURE.md) — Layered design, security model, and design decisions.
- [Ubuntu Setup Guide](docs/UBUNTU_SETUP.md) — `udev`, `systemd --user`, `.deb`/`.AppImage`, and troubleshooting.

---

## License & Disclaimer

Licensed under the [MIT License](LICENSE). See [NOTICE](NOTICE) for additional notices.

This project is an independent, open-source interoperability implementation containing zero proprietary code, firmware, binaries, icons, or assets. It is **not** affiliated with, endorsed by, sponsored by, or supported by **Mountain**, **360 Service Agency GmbH**, or **Listan GmbH**. User-initiated `BaseCamp.db` import only reads the user's own local database file in read-only mode and never redistributes vendor data.

All third-party product names, logos, and brands are property of their respective owners and are used strictly for descriptive hardware/software identification:

- _Mountain_, _Everest 60_, _Everest Core_, _Everest Max_, and _Base Camp_ — **360 Service Agency GmbH / Listan GmbH**
- _Razer_ and _Razer Chroma_ — **Razer Inc.**
- _Sonix_ — **Sonix Technology Co., Ltd.**
- _Ubuntu_ — **Canonical Ltd.**
- _Windows_ — **Microsoft Corporation**

**No Warranty:** This software is provided **"AS IS"**, without warranty of any kind, express or implied. Because it communicates directly with USB HID hardware, you use it at your own risk.
