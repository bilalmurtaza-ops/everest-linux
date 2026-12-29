/**
 * Stateful in-memory Mountain Everest 60 (Sonix MCU) firmware emulator.
 * Implements all runtime opcodes, 5 profile slots, 192-LED animated RGB frames,
 * Layer 1/Layer 3 remaps, Game Mode, Yeti Mode, and fault-injection hooks for
 * deterministic CI and UI development.
 */

import {
  EV60_TOTAL_LEDS,
  EVEREST_60_ANSI_PID,
  EVEREST_60_HID_INTERFACE,
  EVEREST_60_ISO_PID,
  Everest60Opcode,
  HID_REPORT_SIZE,
  MOUNTAIN_VID,
  SONIX_ACK,
  SONIX_MAGIC,
} from '@everest-linux/protocol';
import {
  HidTransportError,
  type HidDeviceInfo,
  type HidHandle,
  type HidTransport,
} from '../transport.js';

interface MockHandle extends HidHandle {
  closed: boolean;
}

function hslToRgb(hDeg: number, s: number, l: number): [number, number, number] {
  const h = ((hDeg % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

export class MockEverest60Transport implements HidTransport {
  public readonly name = 'mock-everest60';
  public readonly deviceInfo: HidDeviceInfo;
  public apEnabled = false;
  public activeProfile = 0;
  public activeEffect = 3; // Tornado
  public brightness = 100;
  public speed = 75;
  public gameModeEnabled = false;
  public gameModeMask = 0;
  public yetiMode = false;
  public indicatorLed = 0;
  public syncAcrossProfiles = false;
  public showProfiles: boolean[] = [true, true, true, true, true];
  public readonly customLeds = new Map<number, [number, number, number]>();
  public readonly keyRemaps = new Map<string, number>();
  public flashSaveCount = 0;
  public pluggedIn = true;
  public colorReadOffset = 0;
  public colorReadCount = 20;
  public pendingKeyEvents: { keyCode: number; isPressed: boolean }[] = [];
  public readonly receivedOpcodes: number[] = [];

  private nextTransientErrors = 0;
  private lastResponse: Uint8Array = new Uint8Array(HID_REPORT_SIZE);
  private lastEffectColor: [number, number, number] = [0, 68, 255];
  private tick = 0;

  public constructor(variant: 'ansi' | 'iso' = 'ansi', serial = 'EV60-MOCK-0001') {
    this.deviceInfo = {
      path: `/dev/mock-everest60-${variant}`,
      vid: MOUNTAIN_VID,
      pid: variant === 'iso' ? EVEREST_60_ISO_PID : EVEREST_60_ANSI_PID,
      interfaceNumber: EVEREST_60_HID_INTERFACE,
      usagePage: 0xff00,
      usage: 0x0001,
      serial,
      product:
        variant === 'iso' ? 'Mountain Everest 60 ISO (Mock)' : 'Mountain Everest 60 ANSI (Mock)',
    };
  }

  public injectTransientErrors(count: number): void {
    this.nextTransientErrors = count;
  }

  public injectKeyCallback(keyCode: number, isPressed: boolean): void {
    this.pendingKeyEvents.push({ keyCode, isPressed });
  }

  public simulateHardwareProfileSwitch(profileIndex: number): void {
    this.activeProfile = Math.max(0, Math.min(4, profileIndex));
  }

  public enumerate(): Promise<readonly HidDeviceInfo[]> {
    return Promise.resolve(this.pluggedIn ? [this.deviceInfo] : []);
  }

  public open(info: HidDeviceInfo): Promise<HidHandle> {
    if (!this.pluggedIn) {
      return Promise.reject(
        new HidTransportError('Mock Everest 60 is unplugged', { disconnected: true }),
      );
    }
    return Promise.resolve({ path: info.path, info, closed: false } satisfies MockHandle);
  }

  public close(handle: HidHandle): Promise<void> {
    (handle as MockHandle).closed = true;
    return Promise.resolve();
  }

  public sendFeatureReport(handle: HidHandle, report: Uint8Array): Promise<void> {
    if (!this.pluggedIn || (handle as MockHandle).closed) {
      return Promise.reject(new HidTransportError('Device disconnected', { disconnected: true }));
    }
    if (this.nextTransientErrors > 0) {
      this.nextTransientErrors -= 1;
      return Promise.reject(new HidTransportError('Simulated EPIPE', { retryable: true }));
    }

    const opcode = report[1] ?? 0;
    this.receivedOpcodes.push(opcode);
    const view = new DataView(report.buffer, report.byteOffset, report.byteLength);
    const rx = this.makeAck(opcode);

    switch (opcode) {
      case Everest60Opcode.GetSubDeviceInfo: {
        const rv = new DataView(rx.buffer);
        rv.setUint16(5, 0x0104, true); // subdevice FW v1.04
        rv.setUint16(7, 0, true); // numpad detached
        break;
      }
      case Everest60Opcode.GetDeviceInfo: {
        const rv = new DataView(rx.buffer);
        rv.setUint16(5, MOUNTAIN_VID, true);
        rv.setUint16(7, this.deviceInfo.pid, true);
        rv.setUint16(9, 0x0115, true);
        rv.setUint16(11, 0x0100, true);
        break;
      }
      case Everest60Opcode.ApEnableOn:
        this.apEnabled = true;
        break;
      case Everest60Opcode.ApEnableOff:
        this.apEnabled = false;
        break;
      case Everest60Opcode.GetFwInfo: {
        const rv = new DataView(rx.buffer);
        rv.setUint16(5, 0x0115, true); // v1.21
        rx[13] = 5;
        rx[17] = this.activeEffect;
        rx[21] = this.activeProfile;
        rx[25] = 0;
        break;
      }
      case Everest60Opcode.PollStatus: {
        this.tick += 1;
        rx[5] = 0; // subDevice
        const events = this.pendingKeyEvents.splice(0, 25);
        rx[6] = events.length;
        events.forEach((ev, i) => {
          rx[7 + i * 2] = ev.keyCode & 0xff;
          rx[8 + i * 2] = ev.isPressed ? 1 : 0;
        });
        rx[61] =
          this.brightness >= 100
            ? 5
            : this.brightness >= 75
              ? 4
              : this.brightness >= 50
                ? 3
                : this.brightness >= 25
                  ? 2
                  : 1;
        rx[62] =
          this.speed >= 100
            ? 1
            : this.speed >= 75
              ? 2
              : this.speed >= 50
                ? 3
                : this.speed >= 25
                  ? 4
                  : 5;
        rx[63] = this.activeProfile;
        rx[64] = this.activeEffect;
        break;
      }
      case Everest60Opcode.SetMainBrightness:
        this.brightness = report[5] ?? 100;
        break;
      case Everest60Opcode.SetGameModeStatus:
        this.gameModeEnabled = (report[5] ?? 0) === 1;
        break;
      case Everest60Opcode.GetGameModeStatus:
        rx[5] = SONIX_ACK;
        rx[9] = this.gameModeEnabled ? 1 : 0;
        break;
      case Everest60Opcode.SetGameMode:
        this.gameModeMask = report[5] ?? 0;
        break;
      case Everest60Opcode.GetGameMode:
        rx[5] = SONIX_ACK;
        rx[9] = this.gameModeMask;
        break;
      case Everest60Opcode.SetIndicatorLed:
        this.indicatorLed = report[5] ?? 0;
        break;
      case Everest60Opcode.SetYetiModeStatus:
        this.yetiMode = (report[5] ?? 0) === 1;
        break;
      case Everest60Opcode.SwitchProfile:
        this.activeProfile = report[5] ?? 0;
        break;
      case Everest60Opcode.ChangeEffect:
        this.activeEffect = report[5] ?? 1;
        this.speed = report[7] ?? 50;
        this.brightness = report[8] ?? 100;
        this.lastEffectColor = [report[12] ?? 0, report[13] ?? 68, report[14] ?? 255];
        break;
      case Everest60Opcode.CustomStart:
        this.brightness = report[5] ?? this.brightness;
        this.activeEffect = 7;
        break;
      case Everest60Opcode.CustomChunk: {
        const count = report[5] ?? 0;
        for (let i = 0; i < count; i++) {
          const base = 9 + i * 4;
          const idx = report[base] ?? 0;
          this.customLeds.set(idx, [
            report[base + 1] ?? 0,
            report[base + 2] ?? 0,
            report[base + 3] ?? 0,
          ]);
        }
        break;
      }
      case Everest60Opcode.GetColorData2: {
        const offset = view.getUint32(5, true);
        const count = Math.min(20, view.getUint32(9, true));
        this.colorReadOffset = offset;
        this.colorReadCount = count;
        this.tick += 0.12;
        for (let i = 0; i < count; i++) {
          const ledIdx = (offset + i) % EV60_TOTAL_LEDS;
          const [r, g, b] = this.computeLedColor(ledIdx);
          rx[5 + i * 3] = r;
          rx[6 + i * 3] = g;
          rx[7 + i * 3] = b;
        }
        break;
      }
      case Everest60Opcode.ChangeKey:
      case Everest60Opcode.ChangeFnKey: {
        const layer = opcode === Everest60Opcode.ChangeFnKey ? 3 : 1;
        const keyId = view.getUint32(5, true);
        const fnCode = view.getUint32(9, true);
        this.keyRemaps.set(`${layer}:${keyId}`, fnCode);
        break;
      }
      case Everest60Opcode.SaveFlash:
        this.flashSaveCount += 1;
        break;
      case Everest60Opcode.SetSyncAcrossProfiles:
        this.syncAcrossProfiles = (report[5] ?? 0) === 1;
        break;
      case Everest60Opcode.SetShowProfiles:
        this.showProfiles = [0, 1, 2, 3, 4].map((i) => (report[5 + i * 4] ?? 1) === 1);
        break;
      default:
        break;
    }

    this.lastResponse = rx;
    return Promise.resolve();
  }

  public getFeatureReport(
    handle: HidHandle,
    _reportId: number,
    _length: number,
  ): Promise<Uint8Array> {
    if (!this.pluggedIn || (handle as MockHandle).closed) {
      return Promise.reject(new HidTransportError('Device disconnected', { disconnected: true }));
    }
    return Promise.resolve(this.lastResponse.slice());
  }

  public writeOutputReport(handle: HidHandle, _report: Uint8Array): Promise<void> {
    if (!this.pluggedIn || (handle as MockHandle).closed) {
      return Promise.reject(new HidTransportError('Device disconnected', { disconnected: true }));
    }
    return Promise.resolve();
  }

  private computeLedColor(idx: number): [number, number, number] {
    const scale = Math.max(0, Math.min(1, this.brightness / 100));
    if (this.activeEffect === 9) {
      return [0, 0, 0];
    }
    if (this.activeEffect === 7) {
      const c = this.customLeds.get(idx) ?? [0, 68, 255];
      return [Math.round(c[0] * scale), Math.round(c[1] * scale), Math.round(c[2] * scale)];
    }
    if (this.activeEffect === 1) {
      const c = this.lastEffectColor;
      return [Math.round(c[0] * scale), Math.round(c[1] * scale), Math.round(c[2] * scale)];
    }
    if (this.activeEffect === 4) {
      const pulse = 0.2 + 0.8 * (0.5 + 0.5 * Math.sin(this.tick * 0.4));
      const c = this.lastEffectColor;
      return [
        Math.round(c[0] * scale * pulse),
        Math.round(c[1] * scale * pulse),
        Math.round(c[2] * scale * pulse),
      ];
    }
    const hue = (idx * 7 + this.tick * (this.speed / 12)) % 360;
    const [r, g, b] = hslToRgb(hue, 0.92, 0.52);
    return [Math.round(r * scale), Math.round(g * scale), Math.round(b * scale)];
  }

  private makeAck(opcode: number): Uint8Array {
    const rx = new Uint8Array(HID_REPORT_SIZE);
    rx[0] = 0x00;
    rx[1] = opcode & 0xff;
    rx[2] = SONIX_MAGIC[0];
    rx[3] = SONIX_MAGIC[1];
    rx[4] = SONIX_MAGIC[2];
    const rv = new DataView(rx.buffer);
    rv.setUint32(5, SONIX_ACK, true);
    return rx;
  }
}
