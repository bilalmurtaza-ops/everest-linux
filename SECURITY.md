# Security Policy

## Reporting a Vulnerability

Please do not open public issues for security vulnerabilities. Report them privately via GitHub Security Advisories for this repository, including reproduction steps and affected package/version.

We aim to acknowledge reports within 72 hours and publish a fix or mitigation promptly.

## Security Architecture

`everest-linux` is designed with defense-in-depth principles suitable for a privileged hardware companion daemon on Linux:

1. **Least-Privilege Device Access**: No daemon process runs as `root`. Access to USB HID interfaces (`3282:0001`, `3282:0005`, `3282:0006`) is granted exclusively to the active seat user via `udev` `TAG+="uaccess"` rules.
2. **Local IPC Isolation**: `everestd` defaults to a Unix domain socket at `$XDG_RUNTIME_DIR/everest-linux/everestd.sock` with mode `0600`. Optional TCP mode binds strictly to loopback (`127.0.0.1`) with strict `Origin` checking.
3. **Strict Input Validation**: Every HTTP/WebSocket payload is validated by Zod schemas before reaching hardware drivers or OS integrations.
4. **Safe Command Execution**:
   - External URL actions strictly accept `http:` and `https:` schemes only (`javascript:`, `file:`, and `data:` are rejected).
   - Program launch actions always call `spawn(executable, args, { shell: false })` — never through a shell interpreter.
5. **Firmware Flashing Safety Exclusion**: Raw MCU bootloader erase/write opcodes (`StartFWUpdate`, `EraseSectorMem`, `WriteSectorMem`) are intentionally excluded to prevent accidental bricking or malicious firmware modification.
6. **Hardened Electron Renderer**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, strict Content-Security-Policy headers, and a minimal typed `contextBridge` preload API.
7. **Zero Telemetry**: `everest-linux` performs zero outbound network requests, analytics, update pings, or cloud sync.
