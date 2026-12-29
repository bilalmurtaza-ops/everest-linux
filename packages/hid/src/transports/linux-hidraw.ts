/**
 * Linux kernel `/dev/hidrawN` transport loader backed by `native/hidraw_linux.c`.
 * Falls back cleanly with clear diagnostics when running outside Linux or
 * before `node-gyp rebuild` has been executed.
 */

import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HidTransportError,
  type HidDeviceInfo,
  type HidHandle,
  type HidTransport,
} from '../transport.js';

interface NativeHidrawAddon {
  enumerateDevices(): HidDeviceInfo[];
  openDevice(devPath: string): unknown;
  closeDevice(handle: unknown): void;
  sendFeatureReport(handle: unknown, data: Uint8Array): number;
  getFeatureReport(handle: unknown, reportId: number, length: number): Uint8Array;
  writeOutputReport(handle: unknown, data: Uint8Array): number;
}

interface LinuxHandle extends HidHandle {
  readonly native: unknown;
  closed: boolean;
}

function loadNativeAddon(): NativeHidrawAddon | null {
  if (process.platform !== 'linux') {
    return null;
  }
  const req = createRequire(import.meta.url);
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, './hidraw_linux.node'),
    path.resolve(here, '../hid/build/Release/hidraw_linux.node'),
    path.resolve(here, '../../build/Release/hidraw_linux.node'),
    path.resolve(here, '../../../build/Release/hidraw_linux.node'),
  ];
  for (const candidate of candidates) {
    try {
      return req(candidate) as NativeHidrawAddon;
    } catch {
      // Try next path
    }
  }
  return null;
}

function classifyErrnoError(err: unknown): HidTransportError {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('ENODEV') || msg.includes('EIO') || msg.includes('No such device')) {
    return new HidTransportError(msg, { disconnected: true, retryable: false });
  }
  if (
    msg.includes('EAGAIN') ||
    msg.includes('EPIPE') ||
    msg.includes('EBUSY') ||
    msg.includes('ETIMEDOUT')
  ) {
    return new HidTransportError(msg, { retryable: true, disconnected: false });
  }
  return new HidTransportError(msg);
}

export class LinuxHidrawTransport implements HidTransport {
  public readonly name = 'linux-hidraw';
  private readonly addon: NativeHidrawAddon | null;

  public constructor(addonOverride?: NativeHidrawAddon) {
    this.addon = addonOverride ?? loadNativeAddon();
  }

  public get available(): boolean {
    return this.addon !== null;
  }

  public enumerate(): Promise<readonly HidDeviceInfo[]> {
    if (this.addon === null) {
      return Promise.resolve([]);
    }
    return Promise.resolve(this.addon.enumerateDevices());
  }

  public open(info: HidDeviceInfo): Promise<HidHandle> {
    if (this.addon === null) {
      return Promise.reject(
        new HidTransportError(
          'Native linux-hidraw addon is not built or unavailable on this platform',
        ),
      );
    }
    try {
      const native = this.addon.openDevice(info.path);
      const handle: LinuxHandle = {
        path: info.path,
        info,
        native,
        closed: false,
      };
      return Promise.resolve(handle);
    } catch (err: unknown) {
      return Promise.reject(classifyErrnoError(err));
    }
  }

  public close(handle: HidHandle): Promise<void> {
    const lh = handle as LinuxHandle;
    if (lh.closed || this.addon === null) {
      return Promise.resolve();
    }
    lh.closed = true;
    try {
      this.addon.closeDevice(lh.native);
    } catch {
      // Idempotent close
    }
    return Promise.resolve();
  }

  public sendFeatureReport(handle: HidHandle, report: Uint8Array): Promise<void> {
    const lh = handle as LinuxHandle;
    if (this.addon === null || lh.closed) {
      return Promise.reject(
        new HidTransportError('Device handle is closed', { disconnected: true }),
      );
    }
    try {
      this.addon.sendFeatureReport(lh.native, report);
      return Promise.resolve();
    } catch (err: unknown) {
      return Promise.reject(classifyErrnoError(err));
    }
  }

  public getFeatureReport(
    handle: HidHandle,
    reportId: number,
    length: number,
  ): Promise<Uint8Array> {
    const lh = handle as LinuxHandle;
    if (this.addon === null || lh.closed) {
      return Promise.reject(
        new HidTransportError('Device handle is closed', { disconnected: true }),
      );
    }
    try {
      return Promise.resolve(this.addon.getFeatureReport(lh.native, reportId, length));
    } catch (err: unknown) {
      return Promise.reject(classifyErrnoError(err));
    }
  }

  public writeOutputReport(handle: HidHandle, report: Uint8Array): Promise<void> {
    const lh = handle as LinuxHandle;
    if (this.addon === null || lh.closed) {
      return Promise.reject(
        new HidTransportError('Device handle is closed', { disconnected: true }),
      );
    }
    try {
      this.addon.writeOutputReport(lh.native, report);
      return Promise.resolve();
    } catch (err: unknown) {
      return Promise.reject(classifyErrnoError(err));
    }
  }
}
