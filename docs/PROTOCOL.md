# Mountain Everest HID Protocol Reference

This document summarizes the clean-room wire protocol specification implemented in `@everest-linux/protocol` for the Mountain Everest keyboard family. All packet layouts were derived through static analysis of USB HID communications and validated with unit tests and mock hardware responders.

---

## 1. Common USB Transport

- **Vendor ID:** `0x3282` (Mountain GG / Listan GmbH)
- **Feature Report Size:** `65` bytes (`tx[0] = 0x00` Report ID + `64` byte payload)
- **Linux Interface:** `/dev/hidraw*` opened non-root via `TAG+="uaccess"` udev rule

---

## 2. Everest 60 — Sonix MCU (`everest60-sonix`)

- **PIDs:** `0x0005` (ANSI), `0x0006` (ISO)
- **Control Interface:** USB `bInterfaceNumber == 2` (`MI_02`)
- **Packet Framing:**

| Byte Range  | Description                       |
| ----------- | --------------------------------- |
| `tx[0]`     | Report ID (`0x00`)                |
| `tx[1]`     | Opcode (`Everest60Opcode`)        |
| `tx[2..4]`  | Magic signature: `0x46 0x23 0xEA` |
| `tx[5..64]` | Payload (up to 60 bytes)          |

- **ACK Verification:** `rx[5..8]` (`u32le`) equals `1` (`SONIX_ACK`).
- **Observed Settle Delays:** `1 ms` standard, `2 ms` reset, `5 ms` sub-device query, `10 ms` flash read, `130 ms` flash/key write, `260 ms` macro/launch commit, `1000 ms` `SetShowProfiles`.

### Key Opcodes

| Opcode                   | Name                                           | Purpose                                      |
| ------------------------ | ---------------------------------------------- | -------------------------------------------- |
| `0x01` / `0x02`          | `GetSubDeviceInfo` / `GetDeviceInfo`           | Identity & numpad attachment                 |
| `0x03` / `0x04`          | `ApEnableOn` / `ApEnableOff`                   | Enter/exit host control mode                 |
| `0x07`                   | `GetFwInfo`                                    | Firmware version, active profile & effect    |
| `0x08`                   | `PollStatus`                                   | Hardware callbacks, brightness/speed steps   |
| `0x0C`                   | `SetMainBrightness`                            | Global brightness percentage                 |
| `0x14` / `0x15`          | `GetGameMode` / `SetGameMode`                  | Win/Alt-Tab/Alt-F4/Shift-Tab bitmask         |
| `0x16`                   | `SwitchProfile`                                | Select profile slot `0..4`                   |
| `0x17`                   | `ChangeEffect`                                 | 60-byte lighting effect configuration        |
| `0x1A` / `0x1B` / `0x1C` | `SaveFlash` / `ResetFlash` / `ResetEffects`    | Onboard flash commit & resets                |
| `0x21` / `0x22` / `0x4F` | `ResetKeys` / `ChangeKey` / `ChangeFnKey`      | L1 and L3 (FN) key remapping                 |
| `0x28`                   | `GetColorData2`                                | Live RGB readback (20 LEDs/packet, 192 LEDs) |
| `0x34` / `0x35` / `0x36` | `CustomStart` / `CustomChunk` / `CustomCommit` | Per-key RGB upload (14 LEDs/packet)          |

### Step Mapping Tables

- **Brightness:** `[0, 0, 25, 50, 75, 100]`
- **Speed (reverse-indexed):** `[0, 100, 75, 50, 25, 0]`

---

## 3. Everest Core & Max — GSPY MCU (`everest-max-gspy`)

- **PID:** `0x0001`
- **Control Interface:** Matched by parsing the HID Report Descriptor for Vendor `UsagePage 0xFF00` and `Usage 0x0001`.
- **Packet Framing:**

| Byte Range  | Description                                                            |
| ----------- | ---------------------------------------------------------------------- |
| `tx[0]`     | Report ID (`0x00`)                                                     |
| `tx[1]`     | Command Group (`0x11`, `0x12`, `0x13`, `0x14`, `0x16`, `0x1C`, `0xAA`) |
| `tx[2]`     | Subcommand                                                             |
| `tx[3..64]` | Payload (62 bytes)                                                     |

- **Response Status Bytes:** `0xFA` ACK, `0xFB` BUSY (retryable with backoff), `0xFE` error, `0xFF 0xAA` rejected.

### Key Command Groups

| Group       | Subcommands                                                                           | Purpose                                   |
| ----------- | ------------------------------------------------------------------------------------- | ----------------------------------------- |
| `0x11`      | `0x00` FWInfo, `0x80` APEnable, `0x81` PCInfo, `0x82` EQ, `0x83` Volume, `0x84` Clock | System & Media Dock telemetry             |
| `0x12`      | `0x06` GameMode, `0x07` IndicatorLed, `0x08` Sync, `0x0A` YetiMode                    | Global keyboard toggles                   |
| `0x13`      | `0x40` ResetFlash, `0x55` SaveFlash, `0x60` ResetKeys, `0x61` ResetEffects            | Flash persistence & resets                |
| `0x14`      | `0x00` Profile, `0x20` Key, `0x21` Shortcut, `0x2C` Effect, `0x2D` Edge Bar           | Active profile & RGB controls             |
| `0x16`      | `0x81` DirectRgbSingleXy                                                              | Real-time direct RGB                      |
| `0x1C`      | DisplayKeyPic                                                                         | 72×72 RGB565 detachable Numpad OLED icons |
| `0xAA 0x55` | `0x7F` Reset, `0x80` DeviceInfo                                                       | Identity & soft reboot                    |

---

## 4. Intentionally Excluded Commands

Raw bootloader erase/flash opcodes (`0x09` on Sonix and equivalent IAP bootloader commands) are strictly omitted from both codecs and drivers to prevent accidental firmware corruption.
