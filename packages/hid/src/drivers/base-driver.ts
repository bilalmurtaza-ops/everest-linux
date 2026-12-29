/**
 * Unified driver contract shared across Everest 60 (Sonix) and Everest Core/Max (GSPY).
 */

import { EventEmitter } from 'node:events';
import type {
  CustomLedEntry,
  EdgeBarConfig,
  FirmwareInfo,
  GameModeConfig,
  HardwareKeyCallbackEvent,
  KeyboardCapabilities,
  KeyLayer,
  LightingEffectConfig,
  MacroEvent,
  PcMetricId,
  RgbColor,
  SubDeviceInfo,
} from '@everest-linux/protocol';

export interface EverestDriverEvents {
  connected: [];
  disconnected: [];
  profileChanged: [profileIndex: number];
  effectChanged: [effectIndex: number];
  brightnessChanged: [brightnessPercent: number];
  speedChanged: [speedPercent: number];
  keyCallback: [event: HardwareKeyCallbackEvent];
  subDeviceChanged: [info: SubDeviceInfo];
  error: [error: Error];
}

export abstract class EverestKeyboardDriver extends EventEmitter<EverestDriverEvents> {
  public abstract readonly id: string;
  public abstract readonly capabilities: KeyboardCapabilities;
  public abstract readonly isConnected: boolean;
  public abstract readonly firmwareVersion: string;
  public abstract readonly devicePath: string;
  public abstract readonly isMock: boolean;

  public abstract connect(): Promise<void>;
  public abstract disconnect(): Promise<void>;
  public abstract pause(): void;
  public abstract resume(): void;

  public abstract getFirmwareInfo(): Promise<FirmwareInfo>;
  public abstract getSubDeviceInfo(): Promise<SubDeviceInfo>;
  public abstract setApEnable(enabled: boolean): Promise<void>;

  public abstract switchProfile(profileIndex: number): Promise<void>;
  public abstract setEffect(config: LightingEffectConfig): Promise<void>;
  public abstract setCustomLighting(
    entries: readonly CustomLedEntry[],
    brightness: number,
  ): Promise<void>;
  public abstract readLiveColors(): Promise<readonly RgbColor[]>;
  public abstract setBrightness(percent: number): Promise<void>;

  public abstract setGameMode(config: GameModeConfig): Promise<void>;
  public abstract setYetiMode(enabled: boolean): Promise<void>;
  public abstract setIndicatorLed(flags: number): Promise<void>;
  public abstract setSyncAcrossProfiles(enabled: boolean): Promise<void>;

  public abstract remapKey(layer: KeyLayer, dllKeyId: number, functionCode: number): Promise<void>;
  public abstract remapShortcutKey(
    dllKeyId: number,
    functionCode: number,
    modifierMask: number,
  ): Promise<void>;
  public abstract uploadMacro(
    layer: KeyLayer,
    dllKeyId: number,
    repeatType: number,
    repeatCount: number,
    events: readonly MacroEvent[],
  ): Promise<void>;
  public abstract uploadLaunchPayload(
    layer: KeyLayer,
    sourceKeyId: number,
    payload: Uint8Array,
  ): Promise<void>;

  public abstract saveFlash(profileIndex?: number): Promise<void>;
  public abstract resetFlash(profileIndex?: number): Promise<void>;
  public abstract resetKeys(profileIndex?: number): Promise<void>;
  public abstract resetEffects(profileIndex?: number): Promise<void>;
  public abstract resetDevice(): Promise<void>;

  // Optional Everest Max / Core extensions
  public setEdgeBar(_config: EdgeBarConfig): Promise<void> {
    return Promise.resolve();
  }
  public setDialVolume(_percent: number, _muted?: boolean): Promise<void> {
    return Promise.resolve();
  }
  public setDialPcMetric(_metric: PcMetricId, _value: number): Promise<void> {
    return Promise.resolve();
  }
  public setDialEq(_bands: readonly number[]): Promise<void> {
    return Promise.resolve();
  }
  public setDialClock(
    _date: Date,
    _is24Hour: boolean,
    _style: 'digital' | 'analog',
  ): Promise<void> {
    return Promise.resolve();
  }
  public uploadDisplayKeyImage(_slot: number, _rgb565: Uint8Array): Promise<void> {
    return Promise.resolve();
  }
  public resetDisplayKeyImage(_slot: number): Promise<void> {
    return Promise.resolve();
  }
}
