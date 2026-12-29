/**
 * Abstract HID transport contract separating protocol drivers from OS I/O.
 * Implemented by LinuxHidrawTransport (production Ubuntu) and stateful MCU
 * emulators (automated CI & UI development).
 */

export interface HidDeviceInfo {
  readonly path: string;
  readonly vid: number;
  readonly pid: number;
  readonly interfaceNumber: number;
  readonly usagePage: number;
  readonly usage: number;
  readonly serial: string;
  readonly product: string;
}

export interface HidHandle {
  readonly path: string;
  readonly info: HidDeviceInfo;
  readonly closed: boolean;
}

export class HidTransportError extends Error {
  public readonly retryable: boolean;
  public readonly disconnected: boolean;

  public constructor(message: string, options?: { retryable?: boolean; disconnected?: boolean }) {
    super(message);
    this.name = 'HidTransportError';
    this.retryable = options?.retryable ?? false;
    this.disconnected = options?.disconnected ?? false;
  }
}

export interface HidTransport {
  readonly name: string;
  enumerate(): Promise<readonly HidDeviceInfo[]>;
  open(info: HidDeviceInfo): Promise<HidHandle>;
  close(handle: HidHandle): Promise<void>;
  sendFeatureReport(handle: HidHandle, report: Uint8Array): Promise<void>;
  getFeatureReport(handle: HidHandle, reportId: number, length: number): Promise<Uint8Array>;
  writeOutputReport(handle: HidHandle, report: Uint8Array): Promise<void>;
}
