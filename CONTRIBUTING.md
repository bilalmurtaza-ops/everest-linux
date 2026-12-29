# Contributing to everest-linux

Thank you for contributing to `everest-linux`!

## Independent Interoperability Policy

This repository is strictly **independent and open-source**:

- Do **not** submit proprietary files, images, icons, CSS, JavaScript, firmware binaries, or assets from Mountain Base Camp.
- Protocol contributions must document observed wire-level USB HID behavior in `docs/PROTOCOL.md` with clear test vectors.

## Architecture Overview

| Package             | Responsibility                                                                                                       |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `packages/protocol` | Zero-dependency binary codecs, constants, and keymap geometries for Everest 60 (Sonix) & Everest Core/Max (GSPY)     |
| `packages/hid`      | C99 Linux `hidraw` N-API addon, HID descriptor parser, epoch-guarded FIFO queue, drivers, and stateful MCU emulators |
| `packages/daemon`   | `everestd` headless daemon (`node:http`, `node:sqlite`, `ws`, Zod, Ubuntu OS integrations, Windows DB importer)      |
| `packages/cli`      | `everest-ctl` CLI client and `doctor` diagnostics                                                                    |
| `packages/ui`       | React 19 + TypeScript + Vite + Zustand visual control center                                                         |
| `packages/desktop`  | Hardened Electron 35 desktop shell, AppIndicator tray, XDG autostart, Ubuntu `.deb` / AppImage packaging             |

## Local Development

```bash
npm install
npm run dev:daemon   # Starts everestd with virtual Everest 60 + Everest Max devices & serves UI on http://127.0.0.1:13488
npm run dev:ui       # Optional Vite HMR server
```

## Quality Gates

Before opening a pull request, run:

```bash
npm run verify       # prettier --check, eslint, tsc --noEmit, vitest run, and full build
```

For changes to `packages/hid/native/hidraw_linux.c`, Ubuntu CI also compiles with:

```bash
gcc -std=c99 -Wall -Wextra -Werror -pedantic -fsanitize=address,undefined
```

All TypeScript packages use `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and zero `any`.
