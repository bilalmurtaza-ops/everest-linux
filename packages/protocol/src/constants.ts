/**
 * Hardware constants, USB identifiers, wire magic bytes, opcodes, and timing
 * tables for Mountain Everest keyboards.
 *
 * Verified against static binary analysis of Everest360_USB.dll (Sonix MCU)
 * and SDKDLL.dll (GSPY MCU).
 */

import { EffectIndex, type KeyboardCapabilities, type KeyboardModel } from './types.js';

/** Mountain GG / Listan GmbH USB Vendor ID. */
export const MOUNTAIN_VID = 0x3282;

/** Everest Core / Everest Max USB Product ID (vendor UsagePage 0xFF00 / Usage 0x0001). */
export const EVEREST_MAX_PID = 0x0001;

/** Everest 60 ANSI USB Product ID (interface MI_02 / bInterfaceNumber 2). */
export const EVEREST_60_ANSI_PID = 0x0005;

/** Everest 60 ISO USB Product ID (interface MI_02 / bInterfaceNumber 2). */
export const EVEREST_60_ISO_PID = 0x0006;

/** USB interface number carrying vendor HID Feature Reports on Everest 60. */
export const EVEREST_60_HID_INTERFACE = 2;

/** Vendor HID Usage Page & Usage identifying Everest Core/Max control interface. */
export const EVEREST_MAX_USAGE_PAGE = 0xff00;
export const EVEREST_MAX_USAGE = 0x0001;

/** Total HID Feature Report buffer size including leading Report ID byte (`0x00`). */
export const HID_REPORT_SIZE = 65;

/** Payload size excluding leading Report ID byte. */
export const HID_PAYLOAD_SIZE = 64;

/** Report ID byte prepended to every feature report transaction. */
export const HID_REPORT_ID = 0x00;

/**
 * 3-byte magic signature placed at bytes `[2..4]` of every Everest 60 (Sonix) report.
 * Little-endian dword representation in firmware driver: `0xEA234600 | opcode`.
 */
export const SONIX_MAGIC = [0x46, 0x23, 0xea] as const;

/** Maximum usable payload bytes in an Everest 60 packet (65 - 1 ReportID - 1 op - 3 magic). */
export const SONIX_MAX_PAYLOAD = 60;

/** Hardware settle delays (milliseconds) observed in Everest360_USB.dll. */
export const SONIX_TIMING = {
  WAIT_MS: 1,
  RESET_MS: 2,
  SUBDEV_MS: 5,
  FLASH_READ_MS: 10,
  FLASH_WRITE_MS: 130,
  MACRO_COMMIT_MS: 260,
  SHOW_PROFILES_MS: 1000,
} as const;

/** Hardware ACK status code returned at `rx[5..8]` (u32le) by Sonix MCU. */
export const SONIX_ACK = 1;

/** Maximum number of LED entries per `ChangeCustomizeEffect` (`0x35`) chunk. */
export const EV60_CUSTOM_LEDS_PER_PACKET = 14;

/** Maximum number of RGB LEDs read per `GetColorData2` (`0x28`) chunk. */
export const EV60_COLOR_READ_PER_PACKET = 20;

/** Total addressable LED matrix slots on Everest 60 (keys + perimeter side strip). */
export const EV60_TOTAL_LEDS = 192;

/** Maximum number of 4-byte `KEYMAP_EVENT` records per macro upload chunk. */
export const EV60_MACRO_EVENTS_PER_PACKET = 14;

/** Maximum payload bytes per launch content chunk (`0x38`). */
export const EV60_LAUNCH_BYTES_PER_PACKET = 56;

/** Hardware brightness step table (`0x10010340` in Everest360_USB.dll). */
export const EV60_BRIGHTNESS_STEPS = [0, 0, 25, 50, 75, 100] as const;

/** Hardware speed step table (reverse-indexed from `0x1001033e`). */
export const EV60_SPEED_STEPS = [0, 100, 75, 50, 25, 0] as const;

/** Game Mode disable bitmask flags (shared across Everest family). */
export const GAME_MODE_BITS = {
  DISABLE_WIN: 0x01,
  DISABLE_ALT_TAB: 0x02,
  DISABLE_ALT_F4: 0x04,
  DISABLE_SHIFT_TAB: 0x08,
} as const;

/** HID modifier byte bitmask for keyboard shortcuts. */
export const HID_MODIFIERS = {
  LCTRL: 0x01,
  LSHIFT: 0x02,
  LALT: 0x04,
  LGUI: 0x08,
  RCTRL: 0x10,
  RSHIFT: 0x20,
  RALT: 0x40,
  RGUI: 0x80,
} as const;

/**
 * Everest 60 (Sonix MCU) wire opcodes sent at `tx[1]`.
 *
 * NOTE: Raw bootloader/sector flash erase & write opcodes (e.g. `0x09`) are
 * intentionally excluded from the runtime codec for brick-safety.
 */
export const Everest60Opcode = {
  GetSubDeviceInfo: 0x01,
  GetDeviceInfo: 0x02,
  ApEnableOn: 0x03,
  ApEnableOff: 0x04,
  GetFwLayout: 0x05,
  SetFwLayout: 0x06,
  GetFwInfo: 0x07,
  PollStatus: 0x08,
  SetMainBrightness: 0x0c,
  ResetDevice: 0x0d,
  SetGameModeStatus: 0x0e,
  GetGameModeStatus: 0x0f,
  SetIndicatorLed: 0x10,
  GetIndicatorLed: 0x11,
  GetYetiModeStatus: 0x12,
  SetYetiModeStatus: 0x13,
  GetGameMode: 0x14,
  SetGameMode: 0x15,
  SwitchProfile: 0x16,
  ChangeEffect: 0x17,
  ChangeBlockEffect: 0x18,
  ChangeBarEffect: 0x19,
  SaveFlash: 0x1a,
  ResetFlash: 0x1b,
  ResetEffects: 0x1c,
  GetProfileEffectTable: 0x1d,
  GetEffectContent: 0x1e,
  GetCurrentEffectContent: 0x1f,
  EnableKeyFunc: 0x20,
  ResetKeys: 0x21,
  ChangeKey: 0x22,
  GetEffCustomizeContent: 0x24,
  SetMacroHeader: 0x25,
  SetMacroChunk: 0x26,
  SetMacroCommit: 0x27,
  GetColorData2: 0x28,
  SetSingleMacroContent: 0x29,
  SetLaunchHeader: 0x2a,
  SetLaunchChunk: 0x2b,
  SetLaunchCommit: 0x2c,
  GetMacroHeader: 0x2d,
  GetMacroChunk: 0x2e,
  GetMacroTail: 0x2f,
  SetSyncAcrossProfiles: 0x30,
  GetSyncAcrossProfiles: 0x31,
  CustomPreview: 0x32,
  CustomStart: 0x34,
  CustomChunk: 0x35,
  CustomCommit: 0x36,
  ProfileExchange: 0x40,
  ProfileDelete: 0x41,
  ProfileInsert: 0x42,
  GetShowProfiles: 0x43,
  SetShowProfiles: 0x44,
  SetFnSingleMacroContent: 0x45,
  GetFnMacroHeader: 0x46,
  GetFnMacroChunk: 0x47,
  GetFnMacroTail: 0x48,
  SetFnMacroHeader: 0x49,
  SetFnMacroChunk: 0x4a,
  SetFnMacroCommit: 0x4b,
  SetFnLaunchHeader: 0x4c,
  SetFnLaunchChunk: 0x4d,
  SetFnLaunchCommit: 0x4e,
  ChangeFnKey: 0x4f,
  RemoveDeviceDriver: 0xff,
} as const;

export type Everest60OpcodeValue = (typeof Everest60Opcode)[keyof typeof Everest60Opcode];

/**
 * Everest Core / Everest Max (GSPY MCU) command/subcommand bytes from SDKDLL.dll.
 * Framing: `tx[0]=0x00, tx[1]=cmd, tx[2]=subcmd, tx[3..64]=payload`.
 */
export const EverestMaxCommand = {
  /** Group 0x11: device info, AP control, Media Dock telemetry/EQ/volume/clock */
  System: 0x11,
  SysGetFwInfo: 0x00,
  SysReadTable: 0x01,
  SysReadMacro: 0x02,
  SysGetFwLayout: 0x12,
  SysGetExtendInfo: 0x14,
  SysApEnable: 0x80,
  SysSetPcInfo: 0x81,
  SysSetEqInfo: 0x82,
  SysSetVolumeInfo: 0x83,
  SysClockInfo: 0x84,

  /** Group 0x12: global settings & modes */
  Settings: 0x12,
  SetGameMode: 0x06,
  SetIndicatorLed: 0x07,
  SetSyncAcrossProfiles: 0x08,
  SetGameModeStatus: 0x09,
  SetYetiModeStatus: 0x0a,

  /** Group 0x13: flash & reset operations */
  Flash: 0x13,
  FlashReset: 0x40,
  FlashResetMmDockPic: 0x41,
  FlashResetNumpadPic: 0x42,
  FlashSave: 0x55,
  FlashResetKeys: 0x60,
  FlashResetEffects: 0x61,

  /** Group 0x14: profile, lighting, edge bar & key remaps */
  Config: 0x14,
  CfgSwitchProfile: 0x00,
  CfgChangeKey: 0x20,
  CfgChangeShortcutKey: 0x21,
  CfgChangeEffect: 0x2c,
  CfgChangeBarEffect: 0x2d,
  CfgSetCustomizeTable: 0xa0,

  /** Group 0x16: Interrupt OUT real-time direct RGB */
  DirectRgb: 0x16,
  DirectRgbSingleXy: 0x81,

  /** Group 0x17: launch/callback payload */
  LaunchContent: 0x17,

  /** Group 0x1C: detachable numpad OLED display key images */
  DisplayKeyPic: 0x1c,

  /** Group 0xAA: low-level device identity & soft reboot */
  Magic: 0xaa,
  MagicSub: 0x55,
  MagicReset: 0x7f,
  MagicDeviceInfo: 0x80,

  /** Response status markers from GSPY MCU */
  Ack: 0xfa,
  Busy: 0xfb,
  Error: 0xfe,
  ErrorPrefix0: 0xff,
  ErrorPrefix1: 0xaa,
} as const;

/** Default supported effects across Everest keyboards. */
export const ALL_EVEREST_EFFECTS: readonly EffectIndex[] = [
  EffectIndex.Static,
  EffectIndex.ColorWave,
  EffectIndex.Tornado,
  EffectIndex.Breathing,
  EffectIndex.Reactive,
  EffectIndex.Matrix,
  EffectIndex.Custom,
  EffectIndex.YetiMode,
  EffectIndex.Off,
];

/** Maximum hardware LED count on Everest Max (TKL + numpad + edge bar). */
export const EV_MAX_TOTAL_LEDS = 148;
export const EV_MAX_EDGE_BAR_LEDS = 44;

/** Media Dock Display Dial dimensions (pixels) and OLED Display Key dimensions. */
export const EV_MAX_DIAL_WIDTH = 240;
export const EV_MAX_DIAL_HEIGHT = 204;
export const EV_MAX_DISPLAY_KEY_SIZE = 72;

/** Capability descriptors indexed by keyboard model. */
export const MODEL_CAPABILITIES: Readonly<Record<KeyboardModel, KeyboardCapabilities>> = {
  'everest-60-ansi': {
    protocolFamily: 'everest60-sonix',
    model: 'everest-60-ansi',
    displayName: 'Mountain Everest 60 (ANSI)',
    hasFnLayer: true,
    hasDisplayDial: false,
    hasNumpadDisplayKeys: false,
    hasEdgeBar: false,
    hasDetachableNumpad: true,
    ledCount: EV60_TOTAL_LEDS,
    edgeBarLedCount: 0,
    profileSlots: 5,
    supportedEffects: ALL_EVEREST_EFFECTS,
  },
  'everest-60-iso': {
    protocolFamily: 'everest60-sonix',
    model: 'everest-60-iso',
    displayName: 'Mountain Everest 60 (ISO)',
    hasFnLayer: true,
    hasDisplayDial: false,
    hasNumpadDisplayKeys: false,
    hasEdgeBar: false,
    hasDetachableNumpad: true,
    ledCount: EV60_TOTAL_LEDS,
    edgeBarLedCount: 0,
    profileSlots: 5,
    supportedEffects: ALL_EVEREST_EFFECTS,
  },
  'everest-core': {
    protocolFamily: 'everest-max-gspy',
    model: 'everest-core',
    displayName: 'Mountain Everest Core',
    hasFnLayer: false,
    hasDisplayDial: false,
    hasNumpadDisplayKeys: false,
    hasEdgeBar: true,
    hasDetachableNumpad: true,
    ledCount: EV_MAX_TOTAL_LEDS,
    edgeBarLedCount: EV_MAX_EDGE_BAR_LEDS,
    profileSlots: 5,
    supportedEffects: ALL_EVEREST_EFFECTS,
  },
  'everest-max': {
    protocolFamily: 'everest-max-gspy',
    model: 'everest-max',
    displayName: 'Mountain Everest Max',
    hasFnLayer: false,
    hasDisplayDial: true,
    hasNumpadDisplayKeys: true,
    hasEdgeBar: true,
    hasDetachableNumpad: true,
    ledCount: EV_MAX_TOTAL_LEDS,
    edgeBarLedCount: EV_MAX_EDGE_BAR_LEDS,
    profileSlots: 5,
    supportedEffects: ALL_EVEREST_EFFECTS,
  },
};

/** Resolve keyboard model from USB `(vid, pid)` or return `null` if unrelated. */
export function identifyEverestModel(vid: number, pid: number): KeyboardModel | null {
  if (vid !== MOUNTAIN_VID) {
    return null;
  }
  switch (pid) {
    case EVEREST_60_ANSI_PID:
      return 'everest-60-ansi';
    case EVEREST_60_ISO_PID:
      return 'everest-60-iso';
    case EVEREST_MAX_PID:
      return 'everest-max';
    default:
      return null;
  }
}
