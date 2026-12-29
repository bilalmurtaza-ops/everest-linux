/**
 * Core domain types, color utilities, and error classes for the Mountain Everest
 * keyboard family on Linux (Everest 60 ANSI/ISO, Everest Core, Everest Max).
 *
 * Independent TypeScript definitions with zero runtime dependencies.
 */

export type KeyboardModel = 'everest-60-ansi' | 'everest-60-iso' | 'everest-core' | 'everest-max';

export type ProtocolFamily = 'everest60-sonix' | 'everest-max-gspy';

export type KeyboardLayoutCode = 'US' | 'DE' | 'UK' | 'NO' | 'FR' | 'ES' | 'IT';

export type NumpadSide = 'none' | 'left' | 'right';

export type KeyLayer = 1 | 3;

export const EffectIndex = {
  Static: 1,
  ColorWave: 2,
  Tornado: 3,
  Breathing: 4,
  Reactive: 5,
  Matrix: 6,
  Custom: 7,
  YetiMode: 8,
  Off: 9,
} as const;

export type EffectIndex = (typeof EffectIndex)[keyof typeof EffectIndex];

export const EFFECT_NAMES: Readonly<Record<EffectIndex, string>> = {
  [EffectIndex.Static]: 'Static',
  [EffectIndex.ColorWave]: 'Color Wave',
  [EffectIndex.Tornado]: 'Tornado',
  [EffectIndex.Breathing]: 'Breathing',
  [EffectIndex.Reactive]: 'Reactive',
  [EffectIndex.Matrix]: 'Matrix',
  [EffectIndex.Custom]: 'Custom',
  [EffectIndex.YetiMode]: 'Yeti Mode',
  [EffectIndex.Off]: 'Off',
};

export type EffectName =
  | 'Static'
  | 'Color Wave'
  | 'Tornado'
  | 'Breathing'
  | 'Reactive'
  | 'Matrix'
  | 'Custom'
  | 'Yeti Mode'
  | 'Off';

export const EFFECT_NAME_TO_INDEX: Readonly<Record<string, EffectIndex>> = {
  static: EffectIndex.Static,
  'color wave': EffectIndex.ColorWave,
  colorwave: EffectIndex.ColorWave,
  wave: EffectIndex.ColorWave,
  tornado: EffectIndex.Tornado,
  breathing: EffectIndex.Breathing,
  reactive: EffectIndex.Reactive,
  matrix: EffectIndex.Matrix,
  custom: EffectIndex.Custom,
  'yeti mode': EffectIndex.YetiMode,
  yetimode: EffectIndex.YetiMode,
  yeti: EffectIndex.YetiMode,
  off: EffectIndex.Off,
};

export interface KeyboardCapabilities {
  readonly protocolFamily: ProtocolFamily;
  readonly model: KeyboardModel;
  readonly displayName: string;
  readonly hasFnLayer: boolean;
  readonly hasDisplayDial: boolean;
  readonly hasNumpadDisplayKeys: boolean;
  readonly hasEdgeBar: boolean;
  readonly hasDetachableNumpad: boolean;
  readonly ledCount: number;
  readonly edgeBarLedCount: number;
  readonly profileSlots: number;
  readonly supportedEffects: readonly EffectIndex[];
}

export interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface LightingEffectConfig {
  readonly effectIndex: EffectIndex;
  /** 0 = single color, 1 = rainbow / preset, 2 = dual color */
  readonly colorType: number;
  /** 0..100 */
  readonly speed: number;
  /** 0..100 */
  readonly brightness: number;
  /** Direction enum (0..7 depending on effect) */
  readonly direction: number;
  /** Optional effect width parameter (1..10) */
  readonly width?: number | undefined;
  readonly colors: readonly [RgbColor, RgbColor, RgbColor];
  readonly backgroundColor?: RgbColor | undefined;
  readonly syncAcrossProfiles: boolean;
  readonly syncAcrossDevices: boolean;
}

export interface CustomLedEntry {
  readonly matrixIndex: number;
  readonly color: RgbColor;
}

export interface EdgeBarConfig {
  readonly mode: 'follow-keyboard' | 'static' | 'wave' | 'custom' | 'off';
  readonly brightness: number;
  readonly speed: number;
  readonly direction: number;
  readonly colors: readonly RgbColor[];
}

export interface GameModeConfig {
  readonly enabled: boolean;
  readonly disableWin: boolean;
  readonly disableAltTab: boolean;
  readonly disableAltF4: boolean;
  readonly disableShiftTab: boolean;
}

export interface MacroEvent {
  readonly hidCode: number;
  /** 0 = keyboard down, 1 = keyboard up, 2 = mouse/special down, 3 = mouse/special up */
  readonly actionPage: number;
  readonly delayMs: number;
}

export type MacroPlaybackMode = 'once' | 'while-held' | 'toggle' | 'repeat';

export type MacroDelayMode = 'recorded' | 'fixed' | 'none';

export interface MacroSequence {
  readonly id?: number | undefined;
  readonly name: string;
  readonly recordMouse: boolean;
  readonly recordKeyboard: boolean;
  readonly delayMode: MacroDelayMode;
  readonly customDelayMs: number;
  readonly playbackMode: MacroPlaybackMode;
  readonly repeatCount: number;
  readonly events: readonly MacroEvent[];
}

export type OsCommandType =
  | 'lock'
  | 'suspend'
  | 'volume-up'
  | 'volume-down'
  | 'mute'
  | 'media-play-pause'
  | 'media-next'
  | 'media-prev'
  | 'media-stop'
  | 'calculator'
  | 'files'
  | 'terminal'
  | 'screenshot';

export type KeyBindingAction =
  | { readonly type: 'default' }
  | { readonly type: 'disable' }
  | { readonly type: 'key'; readonly hidCode: number; readonly label: string }
  | {
      readonly type: 'shortcut';
      readonly hidCode: number;
      readonly modifierMask: number;
      readonly label: string;
    }
  | { readonly type: 'media'; readonly usageCode: number; readonly label: string }
  | { readonly type: 'mouse'; readonly buttonMask: number; readonly label: string }
  | { readonly type: 'macro'; readonly macroId: number; readonly label: string }
  | {
      readonly type: 'run-program';
      readonly executable: string;
      readonly args?: readonly string[] | undefined;
    }
  | { readonly type: 'open-folder'; readonly path: string }
  | { readonly type: 'open-url'; readonly url: string }
  | { readonly type: 'os-command'; readonly command: OsCommandType }
  | { readonly type: 'switch-profile'; readonly profileIndex: number };

export interface FirmwareInfo {
  readonly versionRaw: number;
  readonly versionString: string;
  readonly profileCount: number;
  readonly activeEffectIndex: number;
  readonly activeProfileIndex: number;
  readonly activeEffectMenuIndex: number;
}

export interface DeviceIdentity {
  readonly vid: number;
  readonly pid: number;
  readonly fwVersion: number;
  readonly bootloaderVersion: number;
}

export interface SubDeviceInfo {
  readonly numpadAttached: boolean;
  readonly numpadSide: NumpadSide;
  readonly mediaDockAttached: boolean;
  readonly fwVersion: number;
}

export interface HardwareKeyCallbackEvent {
  readonly keyCode: number;
  readonly isPressed: boolean;
}

export interface PollStatusEvent {
  readonly subDeviceCode: number;
  readonly activeProfileIndex: number;
  readonly activeEffectIndex: number;
  readonly brightnessPercent: number;
  readonly speedPercent: number;
  readonly keyEvents: readonly HardwareKeyCallbackEvent[];
}

export type DisplayDialMode =
  'clock' | 'profile' | 'volume' | 'brightness' | 'lighting' | 'pc-info' | 'apm' | 'eq' | 'custom';

export interface DisplayDialConfig {
  readonly enableClock: boolean;
  readonly enableProfile: boolean;
  readonly enableVolume: boolean;
  readonly enableBrightness: boolean;
  readonly enableLightingMode: boolean;
  readonly enablePcInfo: boolean;
  readonly enableApmCounter: boolean;
  readonly enableEq: boolean;
  readonly enableCustomMode: boolean;
  readonly clockStyle: 'digital' | 'analog';
  readonly clock24Hour: boolean;
  readonly enableScreensaver: boolean;
  readonly screensaverSeconds: number;
  readonly enableTurnOff: boolean;
  readonly turnOffSeconds: number;
  readonly brightness: number;
  readonly accentColor: RgbColor;
  readonly customImagePath?: string | undefined;
}

export type PcMetricId = 'cpu' | 'gpu' | 'ram' | 'hdd' | 'network';

export interface PcTelemetryData {
  readonly cpuPercent: number;
  readonly gpuPercent: number;
  readonly ramPercent: number;
  readonly diskPercent: number;
  readonly netKbps: number;
}

export type ProtocolErrorCode =
  | 'INVALID_PACKET_LENGTH'
  | 'INVALID_HEADER'
  | 'DEVICE_ERROR'
  | 'DEVICE_BUSY'
  | 'OUT_OF_RANGE'
  | 'UNSUPPORTED_OPERATION';

/** Base error class for all protocol encoding/decoding failures. */
export class ProtocolError extends Error {
  public readonly code: ProtocolErrorCode;

  public constructor(code: ProtocolErrorCode, message: string) {
    super(message);
    this.name = 'ProtocolError';
    this.code = code;
  }
}

/** Clamp a numeric value cleanly into `[min, max]`, rounding to integer. */
export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Format an RGB color tuple as lowercase `#rrggbb`. */
export function formatHexColor(color: RgbColor): string {
  const r = clampInt(color.r, 0, 255).toString(16).padStart(2, '0');
  const g = clampInt(color.g, 0, 255).toString(16).padStart(2, '0');
  const b = clampInt(color.b, 0, 255).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`;
}

/** Parse a `#rgb` or `#rrggbb` string strictly into an `RgbColor`. */
export function parseHexColor(hex: string): RgbColor {
  const trimmed = hex.trim();
  const shortMatch = /^#?([0-9a-fA-F]{3})$/.exec(trimmed);
  if (shortMatch?.[1] !== undefined) {
    const [r, g, b] = shortMatch[1].split('') as [string, string, string];
    return {
      r: Number.parseInt(r + r, 16),
      g: Number.parseInt(g + g, 16),
      b: Number.parseInt(b + b, 16),
    };
  }
  const fullMatch = /^#?([0-9a-fA-F]{6})$/.exec(trimmed);
  if (fullMatch?.[1] !== undefined) {
    const raw = fullMatch[1];
    return {
      r: Number.parseInt(raw.slice(0, 2), 16),
      g: Number.parseInt(raw.slice(2, 4), 16),
      b: Number.parseInt(raw.slice(4, 6), 16),
    };
  }
  throw new ProtocolError('OUT_OF_RANGE', `Invalid hex color: ${hex}`);
}

/**
 * Parse a CSS color string from either `#hex` or `rgb(r, g, b)` / `rgba(r, g, b, a)`.
 * Used both in UI controls and when migrating legacy Windows `BaseCamp.db` rows.
 */
export function parseCssColor(
  value: string | null | undefined,
  fallback: RgbColor = { r: 0, g: 68, b: 255 },
): RgbColor {
  if (value === null || value === undefined) {
    return fallback;
  }
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.toLowerCase() === 'undefined') {
    return fallback;
  }
  if (trimmed.startsWith('#') || /^[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(trimmed)) {
    try {
      return parseHexColor(trimmed);
    } catch {
      return fallback;
    }
  }
  const rgbMatch = /^rgba?\(\s*([0-9]+)\s*,\s*([0-9]+)\s*,\s*([0-9]+)/i.exec(trimmed);
  if (rgbMatch?.[1] !== undefined && rgbMatch[2] !== undefined && rgbMatch[3] !== undefined) {
    return {
      r: clampInt(Number.parseInt(rgbMatch[1], 10), 0, 255),
      g: clampInt(Number.parseInt(rgbMatch[2], 10), 0, 255),
      b: clampInt(Number.parseInt(rgbMatch[3], 10), 0, 255),
    };
  }
  return fallback;
}

/** Format a 16-bit packed firmware version (`0xMMmm` or decimal BCD-like) as `vM.mm`. */
export function formatFirmwareVersion(raw: number): string {
  const major = (raw >>> 8) & 0xff;
  const minor = raw & 0xff;
  if (major === 0 && minor === 0) {
    return 'Unknown';
  }
  return `v${major}.${minor.toString().padStart(2, '0')}`;
}
