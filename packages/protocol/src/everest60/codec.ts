/**
 * Mountain Everest 60 (Sonix MCU — VID 0x3282, PID 0x0005 ANSI / 0x0006 ISO)
 * 65-byte HID Feature Report encoder and decoder.
 *
 * Wire framing (TX & RX):
 * ```text
 *   Byte:   0      1        2      3      4      5 .. 64
 *         +------+--------+------+------+------+----------------------+
 *         | 0x00 | opcode | 0x46 | 0x23 | 0xEA | payload (60 bytes)   |
 *         +------+--------+------+------+------+----------------------+
 *          RepID   CmdID    <--- Sonix Magic --->  TX params / RX ACK+data
 * ```
 *
 * On RX, `rx[5..8]` is a little-endian `uint32` status word (`1` = ACK).
 * All functions are pure and never mutate caller buffers.
 */

import {
  EV60_BRIGHTNESS_STEPS,
  EV60_COLOR_READ_PER_PACKET,
  EV60_CUSTOM_LEDS_PER_PACKET,
  EV60_LAUNCH_BYTES_PER_PACKET,
  EV60_MACRO_EVENTS_PER_PACKET,
  EV60_SPEED_STEPS,
  EV60_TOTAL_LEDS,
  Everest60Opcode,
  GAME_MODE_BITS,
  HID_PAYLOAD_SIZE,
  HID_REPORT_ID,
  HID_REPORT_SIZE,
  SONIX_ACK,
  SONIX_MAGIC,
  SONIX_MAX_PAYLOAD,
} from '../constants.js';
import {
  clampInt,
  formatFirmwareVersion,
  ProtocolError,
  type CustomLedEntry,
  type DeviceIdentity,
  type FirmwareInfo,
  type GameModeConfig,
  type HardwareKeyCallbackEvent,
  type KeyLayer,
  type LightingEffectConfig,
  type MacroEvent,
  type PollStatusEvent,
  type RgbColor,
  type SubDeviceInfo,
} from '../types.js';

export interface SonixResponse {
  readonly opcode: number;
  readonly status: number;
  readonly ok: boolean;
  /** 60-byte payload slice (`rx[5..64]`). */
  readonly payload: Uint8Array;
}

/** Build a 65-byte Sonix HID Feature Report from an opcode and optional payload. */
export function buildSonixReport(opcode: number, payload?: Uint8Array): Uint8Array {
  const buf = new Uint8Array(HID_REPORT_SIZE);
  buf[0] = HID_REPORT_ID;
  buf[1] = opcode & 0xff;
  buf[2] = SONIX_MAGIC[0];
  buf[3] = SONIX_MAGIC[1];
  buf[4] = SONIX_MAGIC[2];
  if (payload !== undefined) {
    if (payload.length > SONIX_MAX_PAYLOAD) {
      throw new ProtocolError(
        'OUT_OF_RANGE',
        `Sonix payload length ${payload.length} exceeds max ${SONIX_MAX_PAYLOAD} bytes`,
      );
    }
    buf.set(payload, 5);
  }
  return buf;
}

/** Build a standard 16-byte parameter packet (up to four little-endian uint32 args). */
export function buildSonixArgs(opcode: number, arg0 = 0, arg1 = 0, arg2 = 0, arg3 = 0): Uint8Array {
  const payload = new Uint8Array(16);
  const view = new DataView(payload.buffer);
  view.setUint32(0, arg0 >>> 0, true);
  view.setUint32(4, arg1 >>> 0, true);
  view.setUint32(8, arg2 >>> 0, true);
  view.setUint32(12, arg3 >>> 0, true);
  return buildSonixReport(opcode, payload);
}

/** Build a length-prefixed payload packet used by `ChangeEffect` / custom LED chunks. */
export function buildSonixBufLen(opcode: number, data: Uint8Array): Uint8Array {
  return buildSonixReport(opcode, data.subarray(0, SONIX_MAX_PAYLOAD));
}

/**
 * Validate and parse a 65-byte Sonix HID Feature Report response.
 * Throws `ProtocolError` when length or header magic does not match.
 */
export function parseSonixResponse(rx: Uint8Array, expectedOpcode: number): SonixResponse {
  if (rx.length !== HID_REPORT_SIZE && rx.length !== HID_PAYLOAD_SIZE) {
    throw new ProtocolError(
      'INVALID_PACKET_LENGTH',
      `Expected ${HID_REPORT_SIZE} (or ${HID_PAYLOAD_SIZE}) byte Sonix report, got ${rx.length}`,
    );
  }
  const offset = rx.length === HID_REPORT_SIZE ? 1 : 0;
  const op = rx[offset];
  const m0 = rx[offset + 1];
  const m1 = rx[offset + 2];
  const m2 = rx[offset + 3];
  if (
    op !== (expectedOpcode & 0xff) ||
    m0 !== SONIX_MAGIC[0] ||
    m1 !== SONIX_MAGIC[1] ||
    m2 !== SONIX_MAGIC[2]
  ) {
    throw new ProtocolError(
      'INVALID_HEADER',
      `Invalid Sonix header for opcode 0x${expectedOpcode.toString(16)}: got [${op ?? -1}, ${m0 ?? -1}, ${m1 ?? -1}, ${m2 ?? -1}]`,
    );
  }
  const payloadOffset = offset + 4;
  const view = new DataView(rx.buffer, rx.byteOffset + payloadOffset, SONIX_MAX_PAYLOAD);
  const status = view.getUint32(0, true);
  return {
    opcode: op,
    status,
    ok: status === SONIX_ACK,
    payload: rx.slice(payloadOffset, payloadOffset + SONIX_MAX_PAYLOAD),
  };
}

/** Compute the 4-bit Game Mode disable mask from a `GameModeConfig`. */
export function encodeGameModeMask(config: GameModeConfig): number {
  let mask = 0;
  if (config.disableWin) mask |= GAME_MODE_BITS.DISABLE_WIN;
  if (config.disableAltTab) mask |= GAME_MODE_BITS.DISABLE_ALT_TAB;
  if (config.disableAltF4) mask |= GAME_MODE_BITS.DISABLE_ALT_F4;
  if (config.disableShiftTab) mask |= GAME_MODE_BITS.DISABLE_SHIFT_TAB;
  return mask;
}

/** Decode a 4-bit Game Mode disable mask into a `GameModeConfig`. */
export function decodeGameModeMask(mask: number, enabled: boolean): GameModeConfig {
  return {
    enabled,
    disableWin: (mask & GAME_MODE_BITS.DISABLE_WIN) !== 0,
    disableAltTab: (mask & GAME_MODE_BITS.DISABLE_ALT_TAB) !== 0,
    disableAltF4: (mask & GAME_MODE_BITS.DISABLE_ALT_F4) !== 0,
    disableShiftTab: (mask & GAME_MODE_BITS.DISABLE_SHIFT_TAB) !== 0,
  };
}

// ---------------------------------------------------------------------------
// Device & Session Commands
// ---------------------------------------------------------------------------

export function encodeGetSubDeviceInfo(): Uint8Array {
  return buildSonixArgs(Everest60Opcode.GetSubDeviceInfo);
}

export function decodeSubDeviceInfo(rx: Uint8Array): SubDeviceInfo {
  const res = parseSonixResponse(rx, Everest60Opcode.GetSubDeviceInfo);
  const view = new DataView(res.payload.buffer, res.payload.byteOffset, res.payload.byteLength);
  const fwVersion = view.getUint16(0, true);
  const position = view.getUint16(2, true);
  const numpadSide = position === 1 ? 'left' : position === 2 ? 'right' : 'none';
  return {
    numpadAttached: position === 1 || position === 2,
    numpadSide,
    mediaDockAttached: false,
    fwVersion,
  };
}

export function encodeGetDeviceInfo(): Uint8Array {
  return buildSonixArgs(Everest60Opcode.GetDeviceInfo);
}

export function decodeDeviceInfo(rx: Uint8Array): DeviceIdentity {
  const res = parseSonixResponse(rx, Everest60Opcode.GetDeviceInfo);
  const view = new DataView(res.payload.buffer, res.payload.byteOffset, res.payload.byteLength);
  return {
    vid: view.getUint16(0, true),
    pid: view.getUint16(2, true),
    fwVersion: view.getUint16(4, true),
    bootloaderVersion: view.getUint16(6, true),
  };
}

export function encodeApEnable(enable: boolean): Uint8Array {
  return buildSonixArgs(enable ? Everest60Opcode.ApEnableOn : Everest60Opcode.ApEnableOff);
}

export function encodeGetFwLayout(): Uint8Array {
  return buildSonixArgs(Everest60Opcode.GetFwLayout);
}

export function encodeSetFwLayout(layoutCode: number): Uint8Array {
  return buildSonixArgs(Everest60Opcode.SetFwLayout, layoutCode & 0xff);
}

export function encodeGetFwInfo(): Uint8Array {
  return buildSonixArgs(Everest60Opcode.GetFwInfo);
}

/**
 * Decode `GetFWInfo` (`0x07`) response.
 * Mirrors `0x10005906..0x1000592a` in Everest360_USB.dll (4-byte stride slots).
 */
export function decodeFwInfo(rx: Uint8Array): FirmwareInfo {
  const res = parseSonixResponse(rx, Everest60Opcode.GetFwInfo);
  const view = new DataView(res.payload.buffer, res.payload.byteOffset, res.payload.byteLength);
  const versionRaw = view.getUint16(0, true);
  const profileCount = res.payload[8] ?? 5;
  const activeEffectIndex = res.payload[12] ?? 1;
  const activeProfileIndex = res.payload[16] ?? 0;
  const activeEffectMenuIndex = res.payload[20] ?? 0;
  return {
    versionRaw,
    versionString: formatFirmwareVersion(versionRaw),
    profileCount,
    activeEffectIndex,
    activeProfileIndex,
    activeEffectMenuIndex,
  };
}

export function encodePollStatus(): Uint8Array {
  return buildSonixArgs(Everest60Opcode.PollStatus);
}

/**
 * Decode `PollStatus` (`0x08`) response.
 * Mirrors `0x10006c04..0x10006d4d` in Everest360_USB.dll:
 * - `payload[0]`  : subdevice state byte
 * - `payload[1]`  : key callback event count (`0..25`)
 * - `payload[2 + i*2]` : callback keyCode
 * - `payload[3 + i*2]` : callback pressed (`1` = down, `0` = up)
 * - `payload[56]` : brightness step (`1..5` -> `EV60_BRIGHTNESS_STEPS`)
 * - `payload[57]` : speed step (`1..5` -> `EV60_SPEED_STEPS`)
 * - `payload[58]` : active profile index (`0..4`)
 * - `payload[59]` : active effect index (`1..9`)
 */
export function decodePollStatus(rx: Uint8Array): PollStatusEvent {
  const res = parseSonixResponse(rx, Everest60Opcode.PollStatus);
  const p = res.payload;
  const subDeviceCode = p[0] ?? 0;
  const rawCount = p[1] ?? 0;
  const keyEvents: HardwareKeyCallbackEvent[] = [];
  if (rawCount >= 1 && rawCount <= 25) {
    for (let i = 0; i < rawCount; i++) {
      const keyCode = p[2 + i * 2] ?? 0;
      const isPressed = (p[3 + i * 2] ?? 0) === 1;
      keyEvents.push({ keyCode, isPressed });
    }
  }
  const brightnessStep = p[56] ?? 0;
  const speedStep = p[57] ?? 0;
  const activeProfileIndex = p[58] ?? 0;
  const activeEffectIndex = p[59] ?? 1;
  return {
    subDeviceCode,
    activeProfileIndex,
    activeEffectIndex,
    brightnessPercent: EV60_BRIGHTNESS_STEPS[brightnessStep] ?? 0,
    speedPercent: EV60_SPEED_STEPS[speedStep] ?? 50,
    keyEvents,
  };
}

export function encodeResetDevice(): Uint8Array {
  return buildSonixArgs(Everest60Opcode.ResetDevice);
}

export function encodeRemoveDeviceDriver(): Uint8Array {
  return buildSonixArgs(Everest60Opcode.RemoveDeviceDriver);
}

// ---------------------------------------------------------------------------
// Settings, Game Mode & Profiles
// ---------------------------------------------------------------------------

export function encodeSetMainBrightness(percent: number): Uint8Array {
  return buildSonixArgs(Everest60Opcode.SetMainBrightness, clampInt(percent, 0, 100));
}

export function encodeSetGameModeStatus(enabled: boolean): Uint8Array {
  return buildSonixArgs(Everest60Opcode.SetGameModeStatus, enabled ? 1 : 0);
}

export function encodeGetGameModeStatus(): Uint8Array {
  return buildSonixArgs(Everest60Opcode.GetGameModeStatus);
}

export function encodeSetGameMode(config: GameModeConfig): Uint8Array {
  return buildSonixArgs(Everest60Opcode.SetGameMode, encodeGameModeMask(config));
}

export function encodeGetGameMode(): Uint8Array {
  return buildSonixArgs(Everest60Opcode.GetGameMode);
}

export function encodeSetIndicatorLed(flags: number): Uint8Array {
  return buildSonixArgs(Everest60Opcode.SetIndicatorLed, flags & 0xff);
}

export function encodeGetIndicatorLed(): Uint8Array {
  return buildSonixArgs(Everest60Opcode.GetIndicatorLed);
}

export function encodeSetYetiModeStatus(enabled: boolean): Uint8Array {
  return buildSonixArgs(Everest60Opcode.SetYetiModeStatus, enabled ? 1 : 0);
}

export function encodeGetYetiModeStatus(): Uint8Array {
  return buildSonixArgs(Everest60Opcode.GetYetiModeStatus);
}

export function encodeSwitchProfile(profileIndex: number, effectMenuIndex = 0): Uint8Array {
  return buildSonixArgs(
    Everest60Opcode.SwitchProfile,
    clampInt(profileIndex, 0, 4),
    effectMenuIndex & 0xff,
  );
}

export function encodeSaveFlash(profileIndex = 0): Uint8Array {
  return buildSonixArgs(Everest60Opcode.SaveFlash, clampInt(profileIndex, 0, 4));
}

export function encodeResetFlash(profileIndex = 0): Uint8Array {
  return buildSonixArgs(Everest60Opcode.ResetFlash, clampInt(profileIndex, 0, 4));
}

export function encodeResetEffects(profileIndex = 0): Uint8Array {
  return buildSonixArgs(Everest60Opcode.ResetEffects, clampInt(profileIndex, 0, 4));
}

export function encodeResetKeys(profileIndex = 0): Uint8Array {
  return buildSonixArgs(Everest60Opcode.ResetKeys, clampInt(profileIndex, 0, 4));
}

export function encodeEnableKeyFunc(enabled: boolean): Uint8Array {
  return buildSonixArgs(Everest60Opcode.EnableKeyFunc, enabled ? 1 : 0);
}

export function encodeSetSyncAcrossProfiles(enabled: boolean): Uint8Array {
  return buildSonixArgs(Everest60Opcode.SetSyncAcrossProfiles, enabled ? 1 : 0);
}

export function encodeGetSyncAcrossProfiles(): Uint8Array {
  return buildSonixArgs(Everest60Opcode.GetSyncAcrossProfiles);
}

export function encodeProfileExchange(slotA: number, slotB: number): Uint8Array {
  return buildSonixArgs(
    Everest60Opcode.ProfileExchange,
    clampInt(slotA, 0, 4),
    clampInt(slotB, 0, 4),
  );
}

export function encodeProfileDelete(slot: number): Uint8Array {
  return buildSonixArgs(Everest60Opcode.ProfileDelete, clampInt(slot, 0, 4));
}

export function encodeProfileInsert(slot: number): Uint8Array {
  return buildSonixArgs(Everest60Opcode.ProfileInsert, clampInt(slot, 0, 4));
}

export function encodeGetShowProfiles(): Uint8Array {
  return buildSonixArgs(Everest60Opcode.GetShowProfiles);
}

/** Encode the 5-slot profile visibility flags (`0x44`, spaced at 4-byte offsets). */
export function encodeSetShowProfiles(flags: readonly boolean[]): Uint8Array {
  const payload = new Uint8Array(SONIX_MAX_PAYLOAD);
  for (let i = 0; i < 5; i++) {
    payload[i * 4] = flags[i] === true ? 1 : 0;
  }
  return buildSonixBufLen(Everest60Opcode.SetShowProfiles, payload);
}

// ---------------------------------------------------------------------------
// Lighting & Live Per-Key RGB
// ---------------------------------------------------------------------------

/**
 * Encode the 60-byte `EffData` structure for `ChangeEffect` (`0x17`).
 *
 * Layout:
 * - `0`      : `byEffectIndex` (`1..9`)
 * - `1`      : `byAll` (`1` = apply to full keyboard)
 * - `2`      : `bySpeed` (`0..100`)
 * - `3`      : `byLightness` (`0..100`)
 * - `4`      : `byRandColor` (`1` = rainbow/random, `0` = explicit color)
 * - `5`      : `byDirection` (`0..7`)
 * - `6`      : `byWidth` (`0..10`)
 * - `7..15`  : 3 × `FWColor` (`color1`, `color2`, `color3` as R,G,B)
 * - `16..18` : `bkColor` (R,G,B)
 * - `19..59` : reserved/extended effect data (zero-filled)
 */
export function encodeChangeEffect(config: LightingEffectConfig): Uint8Array {
  const data = new Uint8Array(SONIX_MAX_PAYLOAD);
  data[0] = config.effectIndex & 0xff;
  data[1] = 1;
  data[2] = clampInt(config.speed, 0, 100);
  data[3] = clampInt(config.brightness, 0, 100);
  data[4] = config.colorType === 1 ? 1 : 0;
  data[5] = clampInt(config.direction, 0, 7);
  data[6] = clampInt(config.width ?? 1, 0, 10);

  const [c1, c2, c3] = config.colors;
  data[7] = clampInt(c1.r, 0, 255);
  data[8] = clampInt(c1.g, 0, 255);
  data[9] = clampInt(c1.b, 0, 255);
  data[10] = clampInt(c2.r, 0, 255);
  data[11] = clampInt(c2.g, 0, 255);
  data[12] = clampInt(c2.b, 0, 255);
  data[13] = clampInt(c3.r, 0, 255);
  data[14] = clampInt(c3.g, 0, 255);
  data[15] = clampInt(c3.b, 0, 255);

  const bg = config.backgroundColor ?? { r: 0, g: 0, b: 0 };
  data[16] = clampInt(bg.r, 0, 255);
  data[17] = clampInt(bg.g, 0, 255);
  data[18] = clampInt(bg.b, 0, 255);

  return buildSonixBufLen(Everest60Opcode.ChangeEffect, data);
}

export function encodeGetProfileEffectTable(): Uint8Array {
  return buildSonixArgs(Everest60Opcode.GetProfileEffectTable);
}

export function encodeGetEffectContent(profileIndex: number, effectIndex: number): Uint8Array {
  return buildSonixArgs(
    Everest60Opcode.GetEffectContent,
    clampInt(profileIndex, 0, 4),
    effectIndex & 0xff,
  );
}

export function encodeGetCurrentEffectContent(profileIndex = 0): Uint8Array {
  return buildSonixArgs(Everest60Opcode.GetCurrentEffectContent, clampInt(profileIndex, 0, 4));
}

/**
 * Encode custom per-key + side-strip RGB upload (`0x32` preview, or
 * `0x34` start -> `0x35` chunks of max 14 LEDs -> `0x36` commit).
 * Mirrors `0x10008570..0x10008780` in Everest360_USB.dll.
 */
export function encodeCustomLightingPackets(
  entries: readonly CustomLedEntry[],
  brightness: number,
  preview = false,
): Uint8Array[] {
  if (entries.length === 0) {
    return [buildSonixArgs(Everest60Opcode.CustomPreview)];
  }
  const capped = entries.slice(0, EV60_TOTAL_LEDS);
  const packets: Uint8Array[] = [];

  // Start packet (0x34): [brightness, count, preview]
  const startPayload = new Uint8Array(SONIX_MAX_PAYLOAD);
  startPayload[0] = clampInt(brightness, 0, 100);
  startPayload[1] = capped.length & 0xff;
  startPayload[2] = preview ? 1 : 0;
  packets.push(buildSonixBufLen(Everest60Opcode.CustomStart, startPayload));

  // Chunk packets (0x35): [chunkCount, 0, 0, 0, (matrix, r, g, b) * chunkCount]
  for (let offset = 0; offset < capped.length; offset += EV60_CUSTOM_LEDS_PER_PACKET) {
    const slice = capped.slice(offset, offset + EV60_CUSTOM_LEDS_PER_PACKET);
    const chunkPayload = new Uint8Array(SONIX_MAX_PAYLOAD);
    chunkPayload[0] = slice.length & 0xff;
    for (let i = 0; i < slice.length; i++) {
      const entry = slice[i];
      if (entry === undefined) continue;
      const base = 4 + i * 4;
      chunkPayload[base] = entry.matrixIndex & 0xff;
      chunkPayload[base + 1] = clampInt(entry.color.r, 0, 255);
      chunkPayload[base + 2] = clampInt(entry.color.g, 0, 255);
      chunkPayload[base + 3] = clampInt(entry.color.b, 0, 255);
    }
    packets.push(buildSonixBufLen(Everest60Opcode.CustomChunk, chunkPayload));
  }

  // Commit packet (0x36)
  packets.push(buildSonixArgs(Everest60Opcode.CustomCommit));
  return packets;
}

/** Build `GetColorData2` (`0x28`) request packets covering `ledCount` LEDs in 20-LED chunks. */
export function encodeGetColorData2Packets(
  ledCount = EV60_TOTAL_LEDS,
): { readonly packet: Uint8Array; readonly offset: number; readonly count: number }[] {
  const total = clampInt(ledCount, 1, EV60_TOTAL_LEDS);
  const requests: {
    readonly packet: Uint8Array;
    readonly offset: number;
    readonly count: number;
  }[] = [];
  for (let offset = 0; offset < total; offset += EV60_COLOR_READ_PER_PACKET) {
    const count = Math.min(EV60_COLOR_READ_PER_PACKET, total - offset);
    requests.push({
      packet: buildSonixArgs(Everest60Opcode.GetColorData2, offset, count),
      offset,
      count,
    });
  }
  return requests;
}

/**
 * Decode one `GetColorData2` (`0x28`) chunk containing `count` RGB triples.
 * Note: mirrors `0x10008830..0x10008848` byte order.
 */
export function decodeGetColorData2Chunk(rx: Uint8Array, count: number): RgbColor[] {
  const res = parseSonixResponse(rx, Everest60Opcode.GetColorData2);
  const safeCount = clampInt(count, 0, EV60_COLOR_READ_PER_PACKET);
  const colors: RgbColor[] = [];
  for (let i = 0; i < safeCount; i++) {
    const base = i * 3;
    colors.push({
      r: res.payload[base] ?? 0,
      g: res.payload[base + 1] ?? 0,
      b: res.payload[base + 2] ?? 0,
    });
  }
  return colors;
}

// ---------------------------------------------------------------------------
// Key Remapping, Macros & Launch Payloads (Layer 1 & Layer 3 FN)
// ---------------------------------------------------------------------------

/** Encode a single-key remap for Layer 1 (`0x22`) or Layer 3 FN (`0x4F`). */
export function encodeChangeKey(
  layer: KeyLayer,
  dllKeyId: number,
  functionCode: number,
): Uint8Array {
  const opcode = layer === 3 ? Everest60Opcode.ChangeFnKey : Everest60Opcode.ChangeKey;
  return buildSonixArgs(opcode, dllKeyId & 0xffff, functionCode & 0xffff);
}

/** Encode a modifier + key shortcut remap on Layer 1 (`0x22`). */
export function encodeChangeShortcutKey(
  dllKeyId: number,
  functionCode: number,
  modifierMask: number,
): Uint8Array {
  return buildSonixArgs(
    Everest60Opcode.ChangeKey,
    dllKeyId & 0xffff,
    functionCode & 0xffff,
    modifierMask & 0xff,
  );
}

/**
 * Encode a 3-stage hardware macro upload for Layer 1 (`0x25`–`0x27`) or
 * Layer 3 FN (`0x49`–`0x4B`). Each `KEYMAP_EVENT` is 4 bytes:
 * `[hidCode, actionPage, timer_lo, timer_hi]`.
 */
export function encodeFullMacroPackets(
  layer: KeyLayer,
  dllKeyId: number,
  repeatType: number,
  repeatCount: number,
  events: readonly MacroEvent[],
): Uint8Array[] {
  const headerOp = layer === 3 ? Everest60Opcode.SetFnMacroHeader : Everest60Opcode.SetMacroHeader;
  const chunkOp = layer === 3 ? Everest60Opcode.SetFnMacroChunk : Everest60Opcode.SetMacroChunk;
  const commitOp = layer === 3 ? Everest60Opcode.SetFnMacroCommit : Everest60Opcode.SetMacroCommit;

  const packets: Uint8Array[] = [];
  packets.push(
    buildSonixArgs(
      headerOp,
      dllKeyId & 0xff,
      clampInt(repeatType, 0, 4),
      clampInt(repeatCount, 1, 255),
      events.length & 0xffff,
    ),
  );

  for (let offset = 0; offset < events.length; offset += EV60_MACRO_EVENTS_PER_PACKET) {
    const slice = events.slice(offset, offset + EV60_MACRO_EVENTS_PER_PACKET);
    const payload = new Uint8Array(SONIX_MAX_PAYLOAD);
    const view = new DataView(payload.buffer);
    view.setUint32(0, slice.length, true);
    for (let i = 0; i < slice.length; i++) {
      const ev = slice[i];
      if (ev === undefined) continue;
      const base = 4 + i * 4;
      payload[base] = ev.hidCode & 0xff;
      payload[base + 1] = ev.actionPage & 0xff;
      view.setUint16(base + 2, clampInt(ev.delayMs, 0, 65535), true);
    }
    packets.push(buildSonixBufLen(chunkOp, payload));
  }

  packets.push(buildSonixArgs(commitOp));
  return packets;
}

/**
 * Encode a 3-stage launch / software callback payload upload (`0x2A`–`0x2C`
 * for Layer 1, `0x4C`–`0x4E` for Layer 3 FN). Chunks up to 56 (`0x38`) bytes each.
 */
export function encodeLaunchContentPackets(
  layer: KeyLayer,
  sourceKeyId: number,
  data: Uint8Array,
): Uint8Array[] {
  if (sourceKeyId < 1 || sourceKeyId > 0xfe) {
    throw new ProtocolError('OUT_OF_RANGE', `Invalid launch sourceKeyId: ${sourceKeyId}`);
  }
  const headerOp =
    layer === 3 ? Everest60Opcode.SetFnLaunchHeader : Everest60Opcode.SetLaunchHeader;
  const chunkOp = layer === 3 ? Everest60Opcode.SetFnLaunchChunk : Everest60Opcode.SetLaunchChunk;
  const commitOp =
    layer === 3 ? Everest60Opcode.SetFnLaunchCommit : Everest60Opcode.SetLaunchCommit;

  const packets: Uint8Array[] = [];
  packets.push(buildSonixArgs(headerOp, sourceKeyId & 0xff, data.length & 0xffff));

  for (let offset = 0; offset < data.length; offset += EV60_LAUNCH_BYTES_PER_PACKET) {
    const slice = data.subarray(offset, offset + EV60_LAUNCH_BYTES_PER_PACKET);
    const payload = new Uint8Array(SONIX_MAX_PAYLOAD);
    const view = new DataView(payload.buffer);
    view.setUint32(0, slice.length, true);
    payload.set(slice, 4);
    packets.push(buildSonixBufLen(chunkOp, payload));
  }

  packets.push(buildSonixArgs(commitOp));
  return packets;
}
