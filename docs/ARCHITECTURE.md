# Architecture Overview

`everest-linux` separates hardware I/O, protocol serialization, OS integration, UI presentation, and desktop packaging into six focused workspace packages.

```mermaid
flowchart LR
  UI["@everest-linux/ui\n(React 19 + Zustand)"] -->|REST + WS| D["@everest-linux/daemon\n(everestd)"]
  CLI["@everest-linux/cli\n(everest-ctl)"] -->|Unix Socket / HTTP| D
  DESK["@everest-linux/desktop\n(Electron 35 Shell)"] -->|Hosts UI & Tray| UI
  D -->|node:sqlite| DB[("everest.db")]
  D --> HID["@everest-linux/hid\n(Drivers & Queue)"]
  HID --> P["@everest-linux/protocol\n(Sonix & GSPY Codecs)"]
  HID -->|Linux N-API C99| DEV["/dev/hidraw*"]
```

## Key Design Decisions

1. **Zero-dependency protocol layer (`@everest-linux/protocol`):** Pure TypeScript codecs and physical ANSI/ISO/Core/Max keymaps with zero Node or browser imports. Tested directly by Vitest.
2. **Serialized hardware command queue (`@everest-linux/hid`):** Every device executes HID Feature Report transactions through a single FIFO queue with configurable inter-command delays and retry handling for GSPY `0xFB` BUSY responses, preventing race conditions between UI clicks, CLI calls, and live telemetry updates.
3. **Minimal C99 native boundary (`packages/hid/native/`):** Only the Linux `hidraw` ioctl wrapper and a bounds-checked HID Report Descriptor parser live in C99. Strict flags (`-std=c99 -Wall -Wextra -Werror -pedantic`) and ASan/UBSan run on Ubuntu CI.
4. **Built-in Node 24 runtime APIs (`@everest-linux/daemon`):** Uses `node:sqlite` (`DatabaseSync`) and `node:http` instead of `better-sqlite3` and Express, reducing native surface area and install footprint.
5. **Defense-in-depth IPC & UI:**
   - Primary Linux IPC uses a `0600` Unix domain socket in `$XDG_RUNTIME_DIR/everest-linux/`.
   - Optional loopback TCP (`127.0.0.1:13488`) enforces strict Origin checks and 1 MiB Zod-validated payloads.
   - Electron runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, and strict CSP headers.
6. **Hardware-free testing:** First-class mock transports (`mock-everest60`, `mock-everest-max`) enable end-to-end development, CI smoke tests, and UI verification without plugging in physical hardware.
