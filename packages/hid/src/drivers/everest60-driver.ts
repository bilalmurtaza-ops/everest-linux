/**
 * Concrete driver for Mountain Everest 60 (ANSI 3282:0005 & ISO 3282:0006)
 * using the Sonix 65-byte HID Feature Report protocol and an epoch-guarded
 * single-writer command queue.
 */

import {
  decodeFwInfo,
  decodePollStatus,
  decodeSubDeviceInfo,
  encodeApEnable,
  encodeChangeEffect,
  encodeChangeKey,
  encodeChangeShortcutKey,
  encodeCustomLightingPackets,
  encodeFullMacroPackets,
  encodeGetColorData2Packets,
  encodeGetFwInfo,
  encodeGetSubDeviceInfo,
  encodeLaunchContentPackets,
  encodePollStatus,
  encodeRemoveDeviceDriver,
  encodeResetDevice,
  encodeResetEffects,
  encodeResetFlash,
  encodeResetKeys,
  encodeSaveFlash,
  encodeSetGameMode,
  encodeSetGameModeStatus,
  encodeSetIndicatorLed,
  encodeSetMainBrightness,
  encodeSetSyncAcrossProfiles,
  encodeSetYetiModeStatus,
  encodeSwitchProfile,
  decodeGetColorData2Chunk,
  EV60_TOTAL_LEDS,
  HID_REPORT_ID,
  HID_REPORT_SIZE,
  MODEL_CAPABILITIES,
  parseSonixResponse,
  SONIX_TIMING,
  type CustomLedEntry,
  type FirmwareInfo,
  type GameModeConfig,
  type KeyboardCapabilities,
  type KeyboardModel,
  type KeyLayer,
  type LightingEffectConfig,
  type MacroEvent,
  type RgbColor,
  type SubDeviceInfo,
} from '@everest-linux/protocol';
import { EpochCommandQueue } from '../command-queue.js';
import {
  HidTransportError,
  type HidDeviceInfo,
  type HidHandle,
  type HidTransport,
} from '../transport.js';
import { EverestKeyboardDriver } from './base-driver.js';

export interface Everest60DriverOptions {
  readonly pollIntervalMs?: number | undefined;
  readonly isMock?: boolean | undefined;
  readonly fastTimings?: boolean | undefined;
}

export class Everest60Driver extends EverestKeyboardDriver {
  public readonly id: string;
  public readonly capabilities: KeyboardCapabilities;
  public readonly devicePath: string;
  public readonly isMock: boolean;

  private readonly transport: HidTransport;
  private readonly info: HidDeviceInfo;
  private readonly queue = new EpochCommandQueue();
  private readonly pollIntervalMs: number;
  private readonly fastTimings: boolean;

  private handle: HidHandle | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private fwVersion = 'Unknown';
  private lastProfile = -1;
  private lastEffect = -1;
  private lastBrightness = -1;
  private lastSpeed = -1;
  private lastSubDev = -1;

  public constructor(
    transport: HidTransport,
    info: HidDeviceInfo,
    model: Extract<KeyboardModel, 'everest-60-ansi' | 'everest-60-iso'>,
    options?: Everest60DriverOptions,
  ) {
    super();
    this.transport = transport;
    this.info = info;
    this.capabilities = MODEL_CAPABILITIES[model];
    this.devicePath = info.path;
    this.isMock = options?.isMock ?? false;
    this.pollIntervalMs = options?.pollIntervalMs ?? 120;
    this.fastTimings = options?.fastTimings ?? false;
    this.id = `${model}-${info.serial !== '' ? info.serial : info.path.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  }

  public get isConnected(): boolean {
    return this.handle !== null && !this.handle.closed;
  }

  public get firmwareVersion(): string {
    return this.fwVersion;
  }

  private delayFor(ms: number): number {
    return this.fastTimings ? 0 : ms;
  }

  public async connect(): Promise<void> {
    if (this.isConnected) return;
    this.handle = await this.transport.open(this.info);
    try {
      await this.setApEnable(true);
      const fw = await this.getFirmwareInfo();
      this.fwVersion = fw.versionString;
      this.lastProfile = fw.activeProfileIndex;
      this.lastEffect = fw.activeEffectIndex;
      this.startPolling();
      this.emit('connected');
    } catch (err: unknown) {
      await this.disconnect();
      throw err;
    }
  }

  public async disconnect(): Promise<void> {
    this.stopPolling();
    const h = this.handle;
    this.handle = null;
    this.queue.invalidate('Everest 60 disconnected');
    if (h !== null) {
      try {
        await this.transport.sendFeatureReport(h, encodeRemoveDeviceDriver());
      } catch {
        // Device may already be physically unplugged
      }
      await this.transport.close(h);
      this.emit('disconnected');
    }
  }

  public pause(): void {
    this.stopPolling();
    this.queue.pause();
  }

  public resume(): void {
    this.queue.resume();
    if (this.isConnected) {
      this.startPolling();
    }
  }

  private transact(tx: Uint8Array, settleMs: number): Promise<Uint8Array> {
    return this.queue.enqueue(
      async () => {
        const h = this.handle;
        if (h === null || h.closed) {
          throw new HidTransportError('Everest 60 handle closed', { disconnected: true });
        }
        try {
          await this.transport.sendFeatureReport(h, tx);
          const rx = await this.transport.getFeatureReport(h, HID_REPORT_ID, HID_REPORT_SIZE);
          return rx;
        } catch (err: unknown) {
          if (err instanceof HidTransportError && err.disconnected) {
            void this.disconnect();
          }
          throw err;
        }
      },
      { settleMs: this.delayFor(settleMs) },
    );
  }

  public async getFirmwareInfo(): Promise<FirmwareInfo> {
    const rx = await this.transact(encodeGetFwInfo(), SONIX_TIMING.WAIT_MS);
    const info = decodeFwInfo(rx);
    this.fwVersion = info.versionString;
    return info;
  }

  public async getSubDeviceInfo(): Promise<SubDeviceInfo> {
    const rx = await this.transact(encodeGetSubDeviceInfo(), SONIX_TIMING.SUBDEV_MS);
    return decodeSubDeviceInfo(rx);
  }

  public async setApEnable(enabled: boolean): Promise<void> {
    await this.transact(encodeApEnable(enabled), SONIX_TIMING.WAIT_MS);
  }

  public async switchProfile(profileIndex: number): Promise<void> {
    await this.transact(encodeSwitchProfile(profileIndex), SONIX_TIMING.WAIT_MS);
    this.lastProfile = profileIndex;
  }

  public async setEffect(config: LightingEffectConfig): Promise<void> {
    await this.transact(encodeChangeEffect(config), SONIX_TIMING.WAIT_MS);
    this.lastEffect = config.effectIndex;
  }

  public async setCustomLighting(
    entries: readonly CustomLedEntry[],
    brightness: number,
  ): Promise<void> {
    const packets = encodeCustomLightingPackets(entries, brightness, false);
    for (const pkt of packets) {
      await this.transact(pkt, SONIX_TIMING.WAIT_MS);
    }
    this.lastEffect = 7;
  }

  public async readLiveColors(): Promise<readonly RgbColor[]> {
    const requests = encodeGetColorData2Packets(EV60_TOTAL_LEDS);
    const colors: RgbColor[] = [];
    for (const req of requests) {
      const rx = await this.transact(req.packet, 0);
      colors.push(...decodeGetColorData2Chunk(rx, req.count));
    }
    return colors;
  }

  public async setBrightness(percent: number): Promise<void> {
    await this.transact(encodeSetMainBrightness(percent), SONIX_TIMING.WAIT_MS);
  }

  public async setGameMode(config: GameModeConfig): Promise<void> {
    await this.transact(encodeSetGameModeStatus(config.enabled), SONIX_TIMING.WAIT_MS);
    await this.transact(encodeSetGameMode(config), SONIX_TIMING.WAIT_MS);
  }

  public async setYetiMode(enabled: boolean): Promise<void> {
    await this.transact(encodeSetYetiModeStatus(enabled), SONIX_TIMING.WAIT_MS);
  }

  public async setIndicatorLed(flags: number): Promise<void> {
    await this.transact(encodeSetIndicatorLed(flags), SONIX_TIMING.WAIT_MS);
  }

  public async setSyncAcrossProfiles(enabled: boolean): Promise<void> {
    await this.transact(encodeSetSyncAcrossProfiles(enabled), SONIX_TIMING.WAIT_MS);
  }

  public async remapKey(layer: KeyLayer, dllKeyId: number, functionCode: number): Promise<void> {
    await this.transact(
      encodeChangeKey(layer, dllKeyId, functionCode),
      SONIX_TIMING.FLASH_WRITE_MS,
    );
  }

  public async remapShortcutKey(
    dllKeyId: number,
    functionCode: number,
    modifierMask: number,
  ): Promise<void> {
    await this.transact(
      encodeChangeShortcutKey(dllKeyId, functionCode, modifierMask),
      SONIX_TIMING.FLASH_WRITE_MS,
    );
  }

  public async uploadMacro(
    layer: KeyLayer,
    dllKeyId: number,
    repeatType: number,
    repeatCount: number,
    events: readonly MacroEvent[],
  ): Promise<void> {
    const packets = encodeFullMacroPackets(layer, dllKeyId, repeatType, repeatCount, events);
    for (let i = 0; i < packets.length; i++) {
      const pkt = packets[i];
      if (pkt === undefined) continue;
      const isHeader = i === 0;
      const isCommit = i === packets.length - 1;
      const settle = isHeader
        ? SONIX_TIMING.WAIT_MS
        : isCommit
          ? SONIX_TIMING.MACRO_COMMIT_MS
          : SONIX_TIMING.FLASH_WRITE_MS;
      await this.transact(pkt, settle);
    }
  }

  public async uploadLaunchPayload(
    layer: KeyLayer,
    sourceKeyId: number,
    payload: Uint8Array,
  ): Promise<void> {
    const packets = encodeLaunchContentPackets(layer, sourceKeyId, payload);
    for (let i = 0; i < packets.length; i++) {
      const pkt = packets[i];
      if (pkt === undefined) continue;
      const isCommit = i === packets.length - 1;
      const settle =
        i === 0
          ? SONIX_TIMING.WAIT_MS
          : isCommit
            ? SONIX_TIMING.MACRO_COMMIT_MS
            : SONIX_TIMING.FLASH_WRITE_MS;
      await this.transact(pkt, settle);
    }
  }

  public async saveFlash(profileIndex = 0): Promise<void> {
    const rx = await this.transact(encodeSaveFlash(profileIndex), SONIX_TIMING.FLASH_WRITE_MS);
    parseSonixResponse(rx, 0x1a);
  }

  public async resetFlash(profileIndex = 0): Promise<void> {
    await this.transact(encodeResetFlash(profileIndex), SONIX_TIMING.FLASH_WRITE_MS);
  }

  public async resetKeys(profileIndex = 0): Promise<void> {
    await this.transact(encodeResetKeys(profileIndex), SONIX_TIMING.FLASH_WRITE_MS);
  }

  public async resetEffects(profileIndex = 0): Promise<void> {
    await this.transact(encodeResetEffects(profileIndex), SONIX_TIMING.FLASH_WRITE_MS);
  }

  public async resetDevice(): Promise<void> {
    await this.transact(encodeResetDevice(), SONIX_TIMING.RESET_MS);
  }

  /** Run a single status poll cycle (also exposed for deterministic unit tests). */
  public async pollOnce(): Promise<void> {
    if (!this.isConnected || this.queue.isPaused) return;
    const rx = await this.transact(encodePollStatus(), 0);
    const ev = decodePollStatus(rx);

    if (this.lastSubDev !== -1 && ev.subDeviceCode !== this.lastSubDev) {
      const sub = await this.getSubDeviceInfo();
      this.emit('subDeviceChanged', sub);
    }
    this.lastSubDev = ev.subDeviceCode;

    if (this.lastProfile !== -1 && ev.activeProfileIndex !== this.lastProfile) {
      this.emit('profileChanged', ev.activeProfileIndex);
    }
    this.lastProfile = ev.activeProfileIndex;

    if (this.lastEffect !== -1 && ev.activeEffectIndex !== this.lastEffect) {
      this.emit('effectChanged', ev.activeEffectIndex);
    }
    this.lastEffect = ev.activeEffectIndex;

    if (this.lastBrightness !== -1 && ev.brightnessPercent !== this.lastBrightness) {
      this.emit('brightnessChanged', ev.brightnessPercent);
    }
    this.lastBrightness = ev.brightnessPercent;

    if (this.lastSpeed !== -1 && ev.speedPercent !== this.lastSpeed) {
      this.emit('speedChanged', ev.speedPercent);
    }
    this.lastSpeed = ev.speedPercent;

    for (const keyEvt of ev.keyEvents) {
      this.emit('keyCallback', keyEvt);
    }
  }

  private startPolling(): void {
    if (this.pollTimer !== null || this.pollIntervalMs <= 0) return;
    this.pollTimer = setInterval(() => {
      if (this.queue.pendingCount > 2) return;
      void this.pollOnce().catch(() => {
        // Disconnect is handled inside transact(); ignore benign poll cancellation
      });
    }, this.pollIntervalMs);
    this.pollTimer.unref();
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
