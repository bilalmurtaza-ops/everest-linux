/**
 * Mountain Everest Core & Everest Max (GSPY MCU — VID 0x3282, PID 0x0001)
 * 65-byte HID Feature Report encoder and decoder.
 *
 * Verified against static binary analysis of SDKDLL.dll.
 *
 * Wire framing (TX):
 * ```text
 *   Byte:   0      1     2       3 .. 64
 *         +------+-----+-------+----------------------+
 *         | 0x00 | cmd | subcmd| payload (62 bytes)   |
 *         +------+-----+-------+----------------------+
 *          RepID
 * ```
 *
 * Response status markers:
 * - `rx[4] === 0xFA` : ACK (success)
 * - `rx[4] === 0xFB` : BUSY (retryable)
 * - `rx[4] === 0xFE` : ERROR
 * - `rx[1] === 0xFF && rx[2] === 0xAA` : Command rejected / protocol error
 *
 * All functions are pure and never mutate caller buffers.
 */

import {
  EV_MAX_DISPLAY_KEY_SIZE,
  EV_MAX_EDGE_BAR_LEDS,
  EverestMaxCommand,
  HID_PAYLOAD_SIZE,
  HID_REPORT_ID,
  HID_REPORT_SIZE,
} from '../constants.js';
import {
  clampInt,
  formatFirmwareVersion,
  ProtocolError,
  type CustomLedEntry,
  type EdgeBarConfig,
  type FirmwareInfo,
  type GameModeConfig,
  type LightingEffectConfig,
  type PcMetricId,
  type RgbColor,
} from '../types.js';
import { encodeGameModeMask } from '../everest60/codec.js';

export type MaxResponseStatus = 'ack' | 'busy' | 'error';

export interface MaxResponse {
  readonly status: MaxResponseStatus;
  readonly ok: boolean;
  readonly payload: Uint8Array;
}

const PC_METRIC_ID_MAP: Readonly<Record<PcMetricId, number>> = {
  cpu: 1,
  gpu: 2,
  ram: 3,
  hdd: 4,
  network: 5,
};

/** Build a 65-byte Everest Core/Max HID Feature Report. */
export function buildMaxReport(cmd: number, subcmd: number, payload?: Uint8Array): Uint8Array {
  const buf = new Uint8Array(HID_REPORT_SIZE);
  buf[0] = HID_REPORT_ID;
  buf[1] = cmd & 0xff;
  buf[2] = subcmd & 0xff;
  if (payload !== undefined) {
    if (payload.length > HID_PAYLOAD_SIZE - 2) {
      throw new ProtocolError(
        'OUT_OF_RANGE',
        `Everest Max payload length ${payload.length} exceeds max ${HID_PAYLOAD_SIZE - 2} bytes`,
      );
    }
    buf.set(payload, 3);
  }
  return buf;
}

/** Validate and parse a 65-byte GSPY HID Feature Report response. */
export function parseMaxResponse(rx: Uint8Array): MaxResponse {
  if (rx.length !== HID_REPORT_SIZE && rx.length !== HID_PAYLOAD_SIZE) {
    throw new ProtocolError(
      'INVALID_PACKET_LENGTH',
      `Expected ${HID_REPORT_SIZE} (or ${HID_PAYLOAD_SIZE}) byte Everest Max report, got ${rx.length}`,
    );
  }
  const offset = rx.length === HID_REPORT_SIZE ? 1 : 0;
  const b0 = rx[offset] ?? 0;
  const b1 = rx[offset + 1] ?? 0;
  const statusByte = rx[offset + 3] ?? 0;

  if (b0 === EverestMaxCommand.ErrorPrefix0 && b1 === EverestMaxCommand.ErrorPrefix1) {
    return { status: 'error', ok: false, payload: rx.slice(offset) };
  }
  if (statusByte === EverestMaxCommand.Busy) {
    return { status: 'busy', ok: false, payload: rx.slice(offset) };
  }
  if (statusByte === EverestMaxCommand.Error) {
    return { status: 'error', ok: false, payload: rx.slice(offset) };
  }
  return {
    status: 'ack',
    ok: statusByte === EverestMaxCommand.Ack,
    payload: rx.slice(offset),
  };
}

// ---------------------------------------------------------------------------
// Device Info & Session
// ---------------------------------------------------------------------------

export function encodeMaxGetDeviceInfo(): Uint8Array {
  return buildMaxReport(
    EverestMaxCommand.Magic,
    EverestMaxCommand.MagicSub,
    Uint8Array.of(EverestMaxCommand.MagicDeviceInfo),
  );
}

export function encodeMaxResetDevice(): Uint8Array {
  return buildMaxReport(
    EverestMaxCommand.Magic,
    EverestMaxCommand.MagicSub,
    Uint8Array.of(EverestMaxCommand.MagicReset),
  );
}

export function encodeMaxGetFwInfo(): Uint8Array {
  return buildMaxReport(EverestMaxCommand.System, EverestMaxCommand.SysGetFwInfo);
}

export function decodeMaxFwInfo(rx: Uint8Array): FirmwareInfo {
  const res = parseMaxResponse(rx);
  const view = new DataView(res.payload.buffer, res.payload.byteOffset, res.payload.byteLength);
  const versionRaw = view.getUint16(4, true);
  return {
    versionRaw,
    versionString: formatFirmwareVersion(versionRaw),
    profileCount: res.payload[8] ?? 5,
    activeEffectIndex: res.payload[9] ?? 1,
    activeProfileIndex: res.payload[10] ?? 0,
    activeEffectMenuIndex: res.payload[11] ?? 0,
  };
}

export function encodeMaxGetFwLayout(): Uint8Array {
  return buildMaxReport(EverestMaxCommand.System, EverestMaxCommand.SysGetFwLayout);
}

export function encodeMaxGetExtendInfo(): Uint8Array {
  return buildMaxReport(EverestMaxCommand.System, EverestMaxCommand.SysGetExtendInfo);
}

export function encodeMaxApEnable(enable: boolean): Uint8Array {
  const payload = new Uint8Array(4);
  payload[2] = enable ? 1 : 0;
  return buildMaxReport(EverestMaxCommand.System, EverestMaxCommand.SysApEnable, payload);
}

// ---------------------------------------------------------------------------
// Media Dock / Display Dial (Everest Max)
// ---------------------------------------------------------------------------

/** Encode a live PC hardware telemetry metric (`0x11 0x81`). */
export function encodeMaxSetPcInfo(metric: PcMetricId, value: number): Uint8Array {
  const payload = new Uint8Array(8);
  const view = new DataView(payload.buffer);
  view.setUint16(0, PC_METRIC_ID_MAP[metric], true);
  view.setUint16(2, clampInt(value, 0, 65535), true);
  return buildMaxReport(EverestMaxCommand.System, EverestMaxCommand.SysSetPcInfo, payload);
}

/** Encode a 17-band audio spectrum EQ frame (`0x11 0x82`). */
export function encodeMaxSetEqInfo(bands: readonly number[]): Uint8Array {
  const payload = new Uint8Array(24);
  const count = Math.min(17, bands.length);
  for (let i = 0; i < count; i++) {
    payload[6 + i] = clampInt(bands[i] ?? 0, 0, 100);
  }
  return buildMaxReport(EverestMaxCommand.System, EverestMaxCommand.SysSetEqInfo, payload);
}

/** Encode master volume percentage (`0..100`) for the Media Dock Dial (`0x11 0x83`). */
export function encodeMaxSetVolumeInfo(volumePercent: number, muted = false): Uint8Array {
  const payload = new Uint8Array(4);
  payload[1] = muted ? 1 : 0;
  payload[2] = clampInt(volumePercent, 0, 100);
  return buildMaxReport(EverestMaxCommand.System, EverestMaxCommand.SysSetVolumeInfo, payload);
}

/** Encode current system clock sync for the Display Dial (`0x11 0x84`). */
export function encodeMaxSetClockInfo(
  date: Date,
  is24Hour: boolean,
  style: 'digital' | 'analog',
): Uint8Array {
  const payload = new Uint8Array(12);
  const view = new DataView(payload.buffer);
  view.setUint16(0, date.getFullYear(), true);
  payload[2] = date.getMonth() + 1;
  payload[3] = date.getDate();
  payload[4] = date.getHours();
  payload[5] = date.getMinutes();
  payload[6] = date.getSeconds();
  payload[7] = is24Hour ? 1 : 0;
  payload[8] = style === 'analog' ? 1 : 0;
  return buildMaxReport(EverestMaxCommand.System, EverestMaxCommand.SysClockInfo, payload);
}

export function encodeMaxResetMmDockPic(): Uint8Array {
  return buildMaxReport(EverestMaxCommand.Flash, EverestMaxCommand.FlashResetMmDockPic);
}

// ---------------------------------------------------------------------------
// Detachable Numpad 4 OLED Display Keys (72x72 RGB565)
// ---------------------------------------------------------------------------

/**
 * Convert raw RGBA8888 pixels to packed big-endian RGB565 suitable for
 * Everest Max OLED Display Keys (`72x72`) and Media Dock Display Dial (`240x204`).
 */
export function encodeRgbaToRgb565(rgba: Uint8Array, width: number, height: number): Uint8Array {
  const pixelCount = width * height;
  if (rgba.length !== pixelCount * 4) {
    throw new ProtocolError(
      'OUT_OF_RANGE',
      `RGBA buffer length ${rgba.length} does not match ${width}x${height}x4 (${pixelCount * 4})`,
    );
  }
  const out = new Uint8Array(pixelCount * 2);
  for (let i = 0; i < pixelCount; i++) {
    const r = rgba[i * 4] ?? 0;
    const g = rgba[i * 4 + 1] ?? 0;
    const b = rgba[i * 4 + 2] ?? 0;
    const rgb565 = ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (b >>> 3);
    out[i * 2] = (rgb565 >>> 8) & 0xff;
    out[i * 2 + 1] = rgb565 & 0xff;
  }
  return out;
}

/** Encode display key image header (`0x1C`) targeting slot `0..3`. */
export function encodeMaxSetDisplayKeyPicHeader(
  slot: number,
  byteLength: number,
  width = EV_MAX_DISPLAY_KEY_SIZE,
  height = EV_MAX_DISPLAY_KEY_SIZE,
): Uint8Array {
  const payload = new Uint8Array(12);
  const view = new DataView(payload.buffer);
  payload[0] = clampInt(slot, 0, 3);
  payload[1] = width & 0xff;
  payload[2] = height & 0xff;
  view.setUint32(4, byteLength >>> 0, true);
  return buildMaxReport(EverestMaxCommand.DisplayKeyPic, 0x00, payload);
}

export function encodeMaxResetNumpadPic(slot = 0): Uint8Array {
  const payload = new Uint8Array(4);
  payload[0] = clampInt(slot, 0, 3);
  return buildMaxReport(EverestMaxCommand.Flash, EverestMaxCommand.FlashResetNumpadPic, payload);
}

/**
 * Encode a complete multi-packet OLED Display Key image transfer (`0x1C`):
 * - `0x1C 0x00`: Header (`slot`, `width`, `height`, `u32le byteLength`)
 * - `0x1C 0x01`: Payload chunks (max 56 bytes RGB565 per packet: `[slot, seqLo, seqHi, len, ...data]`)
 * - `0x1C 0x02`: Commit (`[slot]`)
 */
export function encodeMaxDisplayKeyPicPackets(
  slot: number,
  rgb565: Uint8Array,
  width = EV_MAX_DISPLAY_KEY_SIZE,
  height = EV_MAX_DISPLAY_KEY_SIZE,
): Uint8Array[] {
  const safeSlot = clampInt(slot, 0, 3);
  const packets: Uint8Array[] = [
    encodeMaxSetDisplayKeyPicHeader(safeSlot, rgb565.length, width, height),
  ];
  const perPacket = 56;
  let seq = 0;
  for (let offset = 0; offset < rgb565.length; offset += perPacket) {
    const slice = rgb565.subarray(offset, offset + perPacket);
    const payload = new Uint8Array(4 + slice.length);
    payload[0] = safeSlot;
    payload[1] = seq & 0xff;
    payload[2] = (seq >>> 8) & 0xff;
    payload[3] = slice.length & 0xff;
    payload.set(slice, 4);
    packets.push(buildMaxReport(EverestMaxCommand.DisplayKeyPic, 0x01, payload));
    seq += 1;
  }
  packets.push(buildMaxReport(EverestMaxCommand.DisplayKeyPic, 0x02, Uint8Array.of(safeSlot)));
  return packets;
}

/**
 * Encode a multi-packet software launch / callback payload (`0x17`):
 * - `0x17 0x00`: Header (`sourceKeyId`, `u32le byteLength`)
 * - `0x17 0x01`: Payload chunks (max 56 bytes per packet)
 * - `0x17 0x02`: Commit (`[sourceKeyId]`)
 */
export function encodeMaxLaunchContentPackets(sourceKeyId: number, data: Uint8Array): Uint8Array[] {
  const safeKey = clampInt(sourceKeyId, 1, 0xfe);
  const header = new Uint8Array(8);
  const hv = new DataView(header.buffer);
  header[0] = safeKey;
  hv.setUint32(4, data.length >>> 0, true);
  const packets: Uint8Array[] = [buildMaxReport(EverestMaxCommand.LaunchContent, 0x00, header)];
  const perPacket = 56;
  let seq = 0;
  for (let offset = 0; offset < data.length; offset += perPacket) {
    const slice = data.subarray(offset, offset + perPacket);
    const payload = new Uint8Array(4 + slice.length);
    payload[0] = safeKey;
    payload[1] = seq & 0xff;
    payload[2] = (seq >>> 8) & 0xff;
    payload[3] = slice.length & 0xff;
    payload.set(slice, 4);
    packets.push(buildMaxReport(EverestMaxCommand.LaunchContent, 0x01, payload));
    seq += 1;
  }
  packets.push(buildMaxReport(EverestMaxCommand.LaunchContent, 0x02, Uint8Array.of(safeKey)));
  return packets;
}

// ---------------------------------------------------------------------------
// Lighting, 360° Edge Bar & Direct RGB
// ---------------------------------------------------------------------------

export function encodeMaxChangeEffect(config: LightingEffectConfig): Uint8Array {
  const payload = new Uint8Array(60);
  payload[0] = config.effectIndex & 0xff;
  payload[1] = 1;
  payload[2] = clampInt(config.speed, 0, 100);
  payload[3] = clampInt(config.brightness, 0, 100);
  payload[4] = config.colorType === 1 ? 1 : 0;
  payload[5] = clampInt(config.direction, 0, 7);
  payload[6] = clampInt(config.width ?? 1, 0, 10);

  const [c1, c2, c3] = config.colors;
  payload[7] = clampInt(c1.r, 0, 255);
  payload[8] = clampInt(c1.g, 0, 255);
  payload[9] = clampInt(c1.b, 0, 255);
  payload[10] = clampInt(c2.r, 0, 255);
  payload[11] = clampInt(c2.g, 0, 255);
  payload[12] = clampInt(c2.b, 0, 255);
  payload[13] = clampInt(c3.r, 0, 255);
  payload[14] = clampInt(c3.g, 0, 255);
  payload[15] = clampInt(c3.b, 0, 255);

  return buildMaxReport(EverestMaxCommand.Config, EverestMaxCommand.CfgChangeEffect, payload);
}

export function encodeMaxChangeBarEffect(config: EdgeBarConfig): Uint8Array {
  const payload = new Uint8Array(48);
  const modeCode =
    config.mode === 'off'
      ? 0
      : config.mode === 'static'
        ? 1
        : config.mode === 'wave'
          ? 2
          : config.mode === 'custom'
            ? 0xff
            : 3;
  payload[0] = modeCode;
  payload[1] = clampInt(config.brightness, 0, 100);
  payload[2] = clampInt(config.speed, 0, 100);
  payload[3] = clampInt(config.direction, 0, 7);
  const maxColors = Math.min(config.colors.length, 14);
  payload[4] = maxColors;
  for (let i = 0; i < maxColors; i++) {
    const c = config.colors[i];
    if (c === undefined) continue;
    payload[5 + i * 3] = clampInt(c.r, 0, 255);
    payload[6 + i * 3] = clampInt(c.g, 0, 255);
    payload[7 + i * 3] = clampInt(c.b, 0, 255);
  }
  return buildMaxReport(EverestMaxCommand.Config, EverestMaxCommand.CfgChangeBarEffect, payload);
}

/** Build Interrupt OUT direct RGB packets (`0x16 0x81`, 64 bytes, 15 LEDs/packet). */
export function encodeMaxDirectRgbPackets(entries: readonly CustomLedEntry[]): Uint8Array[] {
  const packets: Uint8Array[] = [];
  const perPacket = 14;
  for (let offset = 0; offset < entries.length; offset += perPacket) {
    const slice = entries.slice(offset, offset + perPacket);
    const pkt = new Uint8Array(HID_PAYLOAD_SIZE);
    pkt[0] = EverestMaxCommand.DirectRgb;
    pkt[1] = EverestMaxCommand.DirectRgbSingleXy;
    pkt[2] = slice.length & 0xff;
    for (let i = 0; i < slice.length; i++) {
      const entry = slice[i];
      if (entry === undefined) continue;
      const base = 4 + i * 4;
      pkt[base] = entry.matrixIndex & 0xff;
      pkt[base + 1] = clampInt(entry.color.r, 0, 255);
      pkt[base + 2] = clampInt(entry.color.g, 0, 255);
      pkt[base + 3] = clampInt(entry.color.b, 0, 255);
    }
    packets.push(pkt);
  }
  return packets;
}

/** Build custom edge-bar segment color packets covering up to 44 edge LEDs. */
export function encodeMaxBarCustomizePackets(colors: readonly RgbColor[]): Uint8Array[] {
  const capped = colors.slice(0, EV_MAX_EDGE_BAR_LEDS);
  const packets: Uint8Array[] = [];
  const perPacket = 18;
  for (let offset = 0; offset < capped.length; offset += perPacket) {
    const slice = capped.slice(offset, offset + perPacket);
    const payload = new Uint8Array(60);
    payload[0] = offset & 0xff;
    payload[1] = 0xff;
    payload[2] = slice.length & 0xff;
    for (let i = 0; i < slice.length; i++) {
      const c = slice[i];
      if (c === undefined) continue;
      payload[3 + i * 3] = clampInt(c.r, 0, 255);
      payload[4 + i * 3] = clampInt(c.g, 0, 255);
      payload[5 + i * 3] = clampInt(c.b, 0, 255);
    }
    packets.push(
      buildMaxReport(EverestMaxCommand.Config, EverestMaxCommand.CfgChangeBarEffect, payload),
    );
  }
  return packets;
}

// ---------------------------------------------------------------------------
// Keybindings, Profiles, Settings & Flash
// ---------------------------------------------------------------------------

export function encodeMaxSwitchProfile(profileIndex: number, effectMenuIndex = 0): Uint8Array {
  return buildMaxReport(
    EverestMaxCommand.Config,
    EverestMaxCommand.CfgSwitchProfile,
    Uint8Array.of(clampInt(profileIndex, 0, 4), effectMenuIndex & 0xff),
  );
}

export function encodeMaxChangeKey(keyId: number, functionCode: number): Uint8Array {
  const payload = new Uint8Array(4);
  const view = new DataView(payload.buffer);
  view.setUint16(0, keyId & 0xffff, true);
  view.setUint16(2, functionCode & 0xffff, true);
  return buildMaxReport(EverestMaxCommand.Config, EverestMaxCommand.CfgChangeKey, payload);
}

export function encodeMaxChangeShortcutKey(
  keyId: number,
  modifierMask: number,
  hidKeyCode: number,
): Uint8Array {
  const payload = new Uint8Array(4);
  const view = new DataView(payload.buffer);
  view.setUint16(0, keyId & 0xffff, true);
  payload[2] = modifierMask & 0xff;
  payload[3] = hidKeyCode & 0xff;
  return buildMaxReport(EverestMaxCommand.Config, EverestMaxCommand.CfgChangeShortcutKey, payload);
}

export function encodeMaxSetGameMode(config: GameModeConfig): Uint8Array {
  return buildMaxReport(
    EverestMaxCommand.Settings,
    EverestMaxCommand.SetGameMode,
    Uint8Array.of(0, 0, encodeGameModeMask(config)),
  );
}

export function encodeMaxSetGameModeStatus(enabled: boolean): Uint8Array {
  return buildMaxReport(
    EverestMaxCommand.Settings,
    EverestMaxCommand.SetGameModeStatus,
    Uint8Array.of(0, 0, enabled ? 1 : 0),
  );
}

export function encodeMaxSetYetiModeStatus(enabled: boolean): Uint8Array {
  return buildMaxReport(
    EverestMaxCommand.Settings,
    EverestMaxCommand.SetYetiModeStatus,
    Uint8Array.of(0, 0, enabled ? 1 : 0),
  );
}

export function encodeMaxSetIndicatorLed(flags: number): Uint8Array {
  return buildMaxReport(
    EverestMaxCommand.Settings,
    EverestMaxCommand.SetIndicatorLed,
    Uint8Array.of(0, 0, flags & 0xff),
  );
}

export function encodeMaxSetSyncAcrossProfiles(enabled: boolean): Uint8Array {
  return buildMaxReport(
    EverestMaxCommand.Settings,
    EverestMaxCommand.SetSyncAcrossProfiles,
    Uint8Array.of(0, 0, enabled ? 1 : 0),
  );
}

export function encodeMaxSaveFlash(profileIndex = 0): Uint8Array {
  return buildMaxReport(
    EverestMaxCommand.Flash,
    EverestMaxCommand.FlashSave,
    Uint8Array.of(0, 0, clampInt(profileIndex, 0, 4)),
  );
}

export function encodeMaxResetFlash(profileIndex = 0): Uint8Array {
  return buildMaxReport(
    EverestMaxCommand.Flash,
    EverestMaxCommand.FlashReset,
    Uint8Array.of(0, 0, clampInt(profileIndex, 0, 4)),
  );
}

export function encodeMaxResetKeys(profileIndex = 0): Uint8Array {
  return buildMaxReport(
    EverestMaxCommand.Flash,
    EverestMaxCommand.FlashResetKeys,
    Uint8Array.of(0, 0, clampInt(profileIndex, 0, 4)),
  );
}

export function encodeMaxResetEffects(profileIndex = 0): Uint8Array {
  return buildMaxReport(
    EverestMaxCommand.Flash,
    EverestMaxCommand.FlashResetEffects,
    Uint8Array.of(0, 0, clampInt(profileIndex, 0, 4)),
  );
}
