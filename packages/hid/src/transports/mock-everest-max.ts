/**
 * Stateful in-memory Mountain Everest Core / Max (GSPY MCU) firmware emulator.
 * Simulates Media Dock Display Dial telemetry, 4 Numpad OLED Display Keys,
 * detachable Numpad side, 360° RGB Edge Bar, and GSPY BUSY (0xFB) responses.
 */

import {
  EVEREST_MAX_PID,
  EVEREST_MAX_USAGE,
  EVEREST_MAX_USAGE_PAGE,
  EverestMaxCommand,
  HID_REPORT_SIZE,
  MOUNTAIN_VID,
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

export class MockEverestMaxTransport implements HidTransport {
  public readonly name = 'mock-everest-max';
  public readonly deviceInfo: HidDeviceInfo;
  public apEnabled = false;
  public activeProfile = 0;
  public activeEffect = 2; // Color Wave
  public brightness = 100;
  public speed = 60;
  public lastVolume = 50;
  public lastPcMetrics = new Map<number, number>();
  public lastEqBands: number[] = [];
  public lastClockHour = 0;
  public displayKeyUploads = 0;
  public displayKeyPackets = 0;
  public lastDirectRgb: Uint8Array | null = null;
  public edgeBarUpdates = 0;
  public flashSaveCount = 0;
  public pluggedIn = true;
  public busyResponsesRemaining = 0;
  public readonly receivedCommands: string[] = [];

  private lastResponse: Uint8Array = new Uint8Array(HID_REPORT_SIZE);

  public constructor(serial = 'EVMAX-MOCK-0001') {
    this.deviceInfo = {
      path: '/dev/mock-everest-max',
      vid: MOUNTAIN_VID,
      pid: EVEREST_MAX_PID,
      interfaceNumber: 1,
      usagePage: EVEREST_MAX_USAGE_PAGE,
      usage: EVEREST_MAX_USAGE,
      serial,
      product: 'Mountain Everest Max (Mock)',
    };
  }

  public injectBusyResponses(count: number): void {
    this.busyResponsesRemaining = count;
  }

  public enumerate(): Promise<readonly HidDeviceInfo[]> {
    return Promise.resolve(this.pluggedIn ? [this.deviceInfo] : []);
  }

  public open(info: HidDeviceInfo): Promise<HidHandle> {
    if (!this.pluggedIn) {
      return Promise.reject(
        new HidTransportError('Mock Everest Max is unplugged', { disconnected: true }),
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
    const cmd = report[1] ?? 0;
    const sub = report[2] ?? 0;
    this.receivedCommands.push(`0x${cmd.toString(16)}:0x${sub.toString(16)}`);

    const rx = new Uint8Array(HID_REPORT_SIZE);
    rx[1] = cmd;
    rx[2] = sub;

    if (this.busyResponsesRemaining > 0) {
      this.busyResponsesRemaining -= 1;
      rx[4] = EverestMaxCommand.Busy;
      this.lastResponse = rx;
      return Promise.resolve();
    }

    rx[4] = EverestMaxCommand.Ack;
    const view = new DataView(report.buffer, report.byteOffset, report.byteLength);

    if (cmd === EverestMaxCommand.System) {
      switch (sub) {
        case EverestMaxCommand.SysGetFwInfo: {
          const rv = new DataView(rx.buffer);
          rv.setUint16(5, 0x0208, true); // v2.08
          rx[9] = 5;
          rx[10] = this.activeEffect;
          rx[11] = this.activeProfile;
          break;
        }
        case EverestMaxCommand.SysApEnable:
          this.apEnabled = (report[5] ?? 0) === 1;
          break;
        case EverestMaxCommand.SysSetPcInfo:
          this.lastPcMetrics.set(view.getUint16(3, true), view.getUint16(5, true));
          break;
        case EverestMaxCommand.SysSetEqInfo:
          this.lastEqBands = Array.from(report.slice(9, 26));
          break;
        case EverestMaxCommand.SysSetVolumeInfo:
          this.lastVolume = report[5] ?? 0;
          break;
        case EverestMaxCommand.SysClockInfo:
          this.lastClockHour = report[7] ?? 0;
          break;
        default:
          break;
      }
    } else if (cmd === EverestMaxCommand.Config) {
      if (sub === EverestMaxCommand.CfgSwitchProfile) {
        this.activeProfile = report[3] ?? 0;
      } else if (sub === EverestMaxCommand.CfgChangeEffect) {
        this.activeEffect = report[3] ?? 1;
        this.speed = report[5] ?? 50;
        this.brightness = report[6] ?? 100;
      } else if (sub === EverestMaxCommand.CfgChangeBarEffect) {
        this.edgeBarUpdates += 1;
      }
    } else if (cmd === EverestMaxCommand.Flash && sub === EverestMaxCommand.FlashSave) {
      this.flashSaveCount += 1;
    } else if (cmd === EverestMaxCommand.DisplayKeyPic) {
      this.displayKeyPackets += 1;
      if (sub === 0x02) {
        this.displayKeyUploads += 1;
      }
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

  public writeOutputReport(handle: HidHandle, report: Uint8Array): Promise<void> {
    if (!this.pluggedIn || (handle as MockHandle).closed) {
      return Promise.reject(new HidTransportError('Device disconnected', { disconnected: true }));
    }
    this.lastDirectRgb = report.slice();
    return Promise.resolve();
  }
}
