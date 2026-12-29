/**
 * Multi-device Mountain Everest manager supporting simultaneous keyboards
 * (e.g. Everest 60 + Everest Max), event-driven Linux `/sys/class/hidraw`
 * hotplug watching (zero busy-wait), and clean suspend/resume lifecycle.
 */

import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import {
  EVEREST_60_HID_INTERFACE,
  EVEREST_MAX_USAGE,
  EVEREST_MAX_USAGE_PAGE,
  identifyEverestModel,
} from '@everest-linux/protocol';
import type { HidDeviceInfo, HidTransport } from '../transport.js';
import type { EverestKeyboardDriver } from './base-driver.js';
import { Everest60Driver } from './everest60-driver.js';
import { EverestMaxDriver } from './everest-max-driver.js';

export interface DeviceManagerEvents {
  deviceAdded: [driver: EverestKeyboardDriver];
  deviceRemoved: [deviceId: string];
}

export interface DeviceManagerOptions {
  readonly isMock?: boolean | undefined;
  readonly fastTimings?: boolean | undefined;
  readonly pollIntervalMs?: number | undefined;
}

/** Decide whether a discovered HID interface carries the Everest control protocol. */
export function isControlInterface(info: HidDeviceInfo): boolean {
  const model = identifyEverestModel(info.vid, info.pid);
  if (model === null) return false;
  if (model === 'everest-60-ansi' || model === 'everest-60-iso') {
    return info.interfaceNumber === EVEREST_60_HID_INTERFACE;
  }
  return info.usagePage === EVEREST_MAX_USAGE_PAGE && info.usage === EVEREST_MAX_USAGE;
}

export class EverestDeviceManager extends EventEmitter<DeviceManagerEvents> {
  private readonly transports: readonly HidTransport[];
  private readonly options: DeviceManagerOptions;
  private readonly drivers = new Map<string, EverestKeyboardDriver>();
  private watcher: fs.FSWatcher | null = null;
  private rescanTimer: ReturnType<typeof setTimeout> | null = null;

  public constructor(transports: readonly HidTransport[], options?: DeviceManagerOptions) {
    super();
    this.transports = transports;
    this.options = options ?? {};
  }

  public list(): readonly EverestKeyboardDriver[] {
    return Array.from(this.drivers.values());
  }

  public get(deviceId: string): EverestKeyboardDriver | undefined {
    return this.drivers.get(deviceId);
  }

  /** Scan all configured transports and attach/detach devices as needed. */
  public async scan(): Promise<void> {
    const presentPaths = new Set<string>();

    for (const transport of this.transports) {
      let devices: readonly HidDeviceInfo[];
      try {
        devices = await transport.enumerate();
      } catch {
        continue;
      }
      for (const info of devices) {
        if (!isControlInterface(info)) continue;
        presentPaths.add(info.path);
        const alreadyOpen = Array.from(this.drivers.values()).some(
          (d) => d.devicePath === info.path && d.isConnected,
        );
        if (alreadyOpen) continue;

        const model = identifyEverestModel(info.vid, info.pid);
        if (model === null) continue;

        const driver =
          model === 'everest-60-ansi' || model === 'everest-60-iso'
            ? new Everest60Driver(transport, info, model, {
                isMock: this.options.isMock,
                fastTimings: this.options.fastTimings,
                pollIntervalMs: this.options.pollIntervalMs,
              })
            : new EverestMaxDriver(transport, info, {
                model: info.product.toLowerCase().includes('core') ? 'everest-core' : 'everest-max',
                isMock: this.options.isMock,
                fastTimings: this.options.fastTimings,
              });

        try {
          await driver.connect();
          this.drivers.set(driver.id, driver);
          driver.once('disconnected', () => {
            this.drivers.delete(driver.id);
            this.emit('deviceRemoved', driver.id);
          });
          this.emit('deviceAdded', driver);
        } catch {
          // Ignore devices that fail initial open (e.g. missing udev permissions)
        }
      }
    }

    // Detach drivers whose paths vanished
    for (const [id, driver] of Array.from(this.drivers.entries())) {
      if (!presentPaths.has(driver.devicePath)) {
        await driver.disconnect();
        this.drivers.delete(id);
      }
    }
  }

  /** Start event-driven `/sys/class/hidraw` hotplug watching on Linux. */
  public startHotplugWatch(): void {
    if (this.watcher !== null || process.platform !== 'linux') return;
    if (!fs.existsSync('/sys/class/hidraw')) return;
    try {
      this.watcher = fs.watch('/sys/class/hidraw', () => {
        if (this.rescanTimer !== null) clearTimeout(this.rescanTimer);
        this.rescanTimer = setTimeout(() => {
          this.rescanTimer = null;
          void this.scan();
        }, 250);
      });
    } catch {
      // Fallback: manual rescan via API
    }
  }

  public pauseAll(): void {
    for (const d of this.drivers.values()) {
      d.pause();
    }
  }

  public resumeAll(): void {
    for (const d of this.drivers.values()) {
      d.resume();
    }
  }

  public async shutdown(): Promise<void> {
    if (this.rescanTimer !== null) {
      clearTimeout(this.rescanTimer);
      this.rescanTimer = null;
    }
    if (this.watcher !== null) {
      this.watcher.close();
      this.watcher = null;
    }
    const closing = Array.from(this.drivers.values()).map((d) => d.disconnect());
    await Promise.allSettled(closing);
    this.drivers.clear();
  }
}
