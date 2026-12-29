# Changelog

All notable changes to **everest-linux** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-29

### Added

- Independent open-source interoperability monorepo for **Mountain Everest 60 (ANSI/ISO)**, **Everest Core**, and **Everest Max** keyboards (`@everest-linux/protocol`, `@everest-linux/hid`, `@everest-linux/daemon`, `@everest-linux/cli`, `@everest-linux/ui`, `@everest-linux/desktop`).
- Pure TypeScript Sonix (`everest60-sonix`) and GSPY (`everest-max-gspy`) 65-byte HID Feature Report codecs, including full multi-packet OLED Display Key RGB565 (`0x1C`) and Launch Content (`0x17`) encoders.
- Strict C99 Linux `/dev/hidraw*` N-API addon and bounds-checked HID Report Descriptor parser verified under ASan + UBSan on Ubuntu CI.
- `everestd` background daemon powered by built-in `node:http` and `node:sqlite` (`DatabaseSync` with WAL + nested `SAVEPOINT` transactions), Unix domain socket (`0600`) IPC, Zod-validated REST API, `ws` live LED streaming, PipeWire/PulseAudio volume + `/proc` + `statfs` disk telemetry, and read-only Windows `BaseCamp.db` migration.
- `everest-ctl` CLI with `--json` output, `status`, `doctor`, `profile`, `lighting`, `custom-rgb`, `dial`, `game-mode`, `flash`, and `import-windows-db`.
- Original dark-mode React 19 + Vite + Zustand control center designed for Linux desktops, featuring drag-lasso Custom RGB painting, L1/L3 FN key remapping (with full `KEY_USAGES` dropdown), live Display Dial preview + 72×72 canvas-to-RGB565 OLED icon uploads, macro recorder using real USB HID usage codes, WebSocket auto-reconnect, and Electron file picker integration.
- Hardened Electron 35 shell (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, CSP headers, headless-daemon local UI fallback, AppIndicator tray, XDG autostart).
- Standalone Ubuntu `.deb` and `.AppImage` packaging shipping self-contained `everestd.bundle.mjs` + native `hidraw_linux.node`, `udev` rules (`TAG+="uaccess"`), and `systemd --user` unit.

### Security

- Intentionally excluded all raw MCU bootloader firmware erase/write opcodes to prevent bricking keyboards.
- Enforced strict loopback `Host` header validation (DNS rebinding protection), HTTP/WebSocket `Origin` validation (CSWSH protection), rejection of `Origin: null` on state-changing routes, canonical `root + path.sep` static serving containment, and `shell: false` execution for user-configured actions.
