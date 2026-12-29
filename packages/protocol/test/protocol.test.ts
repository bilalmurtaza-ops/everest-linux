import { describe, expect, it } from 'vitest';
import {
  buildMaxReport,
  buildSonixReport,
  decodeDeviceInfo,
  decodeFwInfo,
  decodeGameModeMask,
  decodeGetColorData2Chunk,
  decodePollStatus,
  decodeSubDeviceInfo,
  EffectIndex,
  encodeApEnable,
  encodeChangeEffect,
  encodeChangeKey,
  encodeChangeShortcutKey,
  encodeCustomLightingPackets,
  encodeFullMacroPackets,
  encodeGameModeMask,
  encodeGetColorData2Packets,
  encodeLaunchContentPackets,
  encodeMaxApEnable,
  encodeMaxBarCustomizePackets,
  encodeMaxChangeBarEffect,
  encodeMaxChangeEffect,
  encodeMaxChangeKey,
  encodeMaxChangeShortcutKey,
  encodeMaxDirectRgbPackets,
  encodeMaxDisplayKeyPicPackets,
  encodeMaxLaunchContentPackets,
  encodeMaxResetEffects,
  encodeMaxResetFlash,
  encodeMaxResetKeys,
  encodeMaxResetNumpadPic,
  encodeMaxSaveFlash,
  encodeMaxSetClockInfo,
  encodeMaxSetDisplayKeyPicHeader,
  encodeMaxSetEqInfo,
  encodeMaxSetGameMode,
  encodeMaxSetGameModeStatus,
  encodeMaxSetIndicatorLed,
  encodeMaxSetPcInfo,
  encodeMaxSetSyncAcrossProfiles,
  encodeMaxSetVolumeInfo,
  encodeMaxSetYetiModeStatus,
  encodeMaxSwitchProfile,
  encodeRgbaToRgb565,
  encodeSaveFlash,
  encodeSetGameMode,
  encodeSetShowProfiles,
  encodeSwitchProfile,
  Everest60Opcode,
  EverestMaxCommand,
  formatHexColor,
  getEverest60Keys,
  getEverestMaxKeys,
  HID_MODIFIERS,
  HID_REPORT_SIZE,
  identifyEverestModel,
  parseCssColor,
  parseHexColor,
  parseMaxResponse,
  parseSonixResponse,
  ProtocolError,
  SONIX_MAGIC,
} from '@everest-linux/protocol';

function makeSonixRx(opcode: number, status = 1, data: number[] = []): Uint8Array {
  const rx = new Uint8Array(HID_REPORT_SIZE);
  rx[0] = 0x00;
  rx[1] = opcode;
  rx[2] = SONIX_MAGIC[0];
  rx[3] = SONIX_MAGIC[1];
  rx[4] = SONIX_MAGIC[2];
  const view = new DataView(rx.buffer);
  view.setUint32(5, status, true);
  data.forEach((b, i) => {
    rx[5 + i] = b;
  });
  return rx;
}

describe('@everest-linux/protocol — device identification & color utilities', () => {
  it('identifies all Mountain Everest USB VID/PID pairs accurately', () => {
    expect(identifyEverestModel(0x3282, 0x0001)).toBe('everest-max');
    expect(identifyEverestModel(0x3282, 0x0005)).toBe('everest-60-ansi');
    expect(identifyEverestModel(0x3282, 0x0006)).toBe('everest-60-iso');
    expect(identifyEverestModel(0x3282, 0x9999)).toBeNull();
    expect(identifyEverestModel(0x1234, 0x0005)).toBeNull();
  });

  it('parses hex and legacy Windows CSS rgb() colors safely', () => {
    expect(parseHexColor('#0044ff')).toEqual({ r: 0, g: 68, b: 255 });
    expect(parseHexColor('#f0c')).toEqual({ r: 255, g: 0, b: 204 });
    expect(formatHexColor({ r: 0, g: 68, b: 255 })).toBe('#0044ff');
    expect(parseCssColor('rgb(255, 193, 0)')).toEqual({ r: 255, g: 193, b: 0 });
    expect(parseCssColor('undefined', { r: 1, g: 2, b: 3 })).toEqual({ r: 1, g: 2, b: 3 });
    expect(() => parseHexColor('not-a-color')).toThrow(ProtocolError);
  });
});

describe('@everest-linux/protocol — Everest 60 (Sonix MCU) codec', () => {
  it('frames every packet with Report ID 0x00, opcode, and 46 23 EA magic', () => {
    const pkt = buildSonixReport(Everest60Opcode.ApEnableOn);
    expect(pkt.length).toBe(65);
    expect(Array.from(pkt.slice(0, 5))).toEqual([0x00, 0x03, 0x46, 0x23, 0xea]);
    expect(encodeApEnable(true)[1]).toBe(0x03);
    expect(encodeApEnable(false)[1]).toBe(0x04);
  });

  it('rejects malformed lengths and bad magic headers', () => {
    expect(() => parseSonixResponse(new Uint8Array(10), 0x07)).toThrow(ProtocolError);
    const bad = makeSonixRx(0x07);
    bad[3] = 0x00;
    expect(() => parseSonixResponse(bad, 0x07)).toThrow(ProtocolError);
  });

  it('decodes GetFWInfo (0x07) using exact 4-byte stride slots', () => {
    const data = new Array<number>(60).fill(0);
    data[0] = 0x12; // fwVer lo
    data[1] = 0x01; // fwVer hi -> v1.18
    data[8] = 5; // profileCount
    data[12] = 3; // Tornado
    data[16] = 2; // profile index 2
    data[20] = 1; // effect menu index
    const fw = decodeFwInfo(makeSonixRx(Everest60Opcode.GetFwInfo, 1, data));
    expect(fw.versionRaw).toBe(0x0112);
    expect(fw.versionString).toBe('v1.18');
    expect(fw.profileCount).toBe(5);
    expect(fw.activeEffectIndex).toBe(3);
    expect(fw.activeProfileIndex).toBe(2);
    expect(fw.activeEffectMenuIndex).toBe(1);
  });

  it('decodes PollStatus (0x08) brightness/speed tables and key callbacks', () => {
    const data = new Array<number>(60).fill(0);
    data[0] = 1; // subdevice
    data[1] = 2; // 2 key callback events
    data[2] = 0x1e;
    data[3] = 1; // pressed
    data[4] = 0x1e;
    data[5] = 0; // released
    data[56] = 4; // brightness step 4 -> 75%
    data[57] = 2; // speed step 2 -> 75%
    data[58] = 3; // profile 3
    data[59] = 2; // Color Wave
    const evt = decodePollStatus(makeSonixRx(Everest60Opcode.PollStatus, 1, data));
    expect(evt.brightnessPercent).toBe(75);
    expect(evt.speedPercent).toBe(75);
    expect(evt.activeProfileIndex).toBe(3);
    expect(evt.activeEffectIndex).toBe(2);
    expect(evt.keyEvents).toEqual([
      { keyCode: 0x1e, isPressed: true },
      { keyCode: 0x1e, isPressed: false },
    ]);
  });

  it('decodes GetSubDeviceInfo (0x01) numpad attachment side', () => {
    const left = decodeSubDeviceInfo(
      makeSonixRx(Everest60Opcode.GetSubDeviceInfo, 1, [0x01, 0x01, 0x01, 0x00]),
    );
    expect(left.numpadAttached).toBe(true);
    expect(left.numpadSide).toBe('left');
    const right = decodeSubDeviceInfo(
      makeSonixRx(Everest60Opcode.GetSubDeviceInfo, 1, [0x01, 0x01, 0x02, 0x00]),
    );
    expect(right.numpadSide).toBe('right');
  });

  it('encodes Game Mode bitmask round-trip', () => {
    const cfg = {
      enabled: true,
      disableWin: true,
      disableAltTab: false,
      disableAltF4: true,
      disableShiftTab: true,
    };
    const mask = encodeGameModeMask(cfg);
    expect(mask).toBe(0x0d);
    expect(decodeGameModeMask(mask, true)).toEqual(cfg);
    expect(encodeSetGameMode(cfg)[5]).toBe(0x0d);
  });

  it('encodes ChangeEffect (0x17) 60-byte EffData layout', () => {
    const pkt = encodeChangeEffect({
      effectIndex: EffectIndex.Tornado,
      colorType: 0,
      speed: 75,
      brightness: 100,
      direction: 1,
      colors: [
        { r: 0x5b, g: 0xde, b: 0x62 },
        { r: 0x00, g: 0x44, b: 0xff },
        { r: 0xf0, g: 0xcc, b: 0x20 },
      ],
      syncAcrossProfiles: false,
      syncAcrossDevices: false,
    });
    expect(pkt[1]).toBe(Everest60Opcode.ChangeEffect);
    expect(pkt[5]).toBe(EffectIndex.Tornado);
    expect(pkt[6]).toBe(1);
    expect(pkt[7]).toBe(75);
    expect(pkt[8]).toBe(100);
    expect(pkt[9]).toBe(0);
    expect(pkt[10]).toBe(1);
    expect(Array.from(pkt.slice(12, 15))).toEqual([0x5b, 0xde, 0x62]);
    expect(Array.from(pkt.slice(15, 18))).toEqual([0x00, 0x44, 0xff]);
  });

  it('chunks Custom Lighting into 14-LED packets framed by 0x34 and 0x36', () => {
    expect(encodeCustomLightingPackets([], 100)[0]![1]).toBe(Everest60Opcode.CustomPreview);

    const entries = Array.from({ length: 30 }, (_, i) => ({
      matrixIndex: i,
      color: { r: i, g: 255 - i, b: 128 },
    }));
    const pkts = encodeCustomLightingPackets(entries, 80, false);
    // 1 start + 3 chunks (14 + 14 + 2) + 1 commit = 5 packets
    expect(pkts.length).toBe(5);
    expect(pkts[0]![1]).toBe(Everest60Opcode.CustomStart);
    expect(pkts[0]![5]).toBe(80);
    expect(pkts[0]![6]).toBe(30);
    expect(pkts[1]![1]).toBe(Everest60Opcode.CustomChunk);
    expect(pkts[1]![5]).toBe(14);
    expect(pkts[3]![5]).toBe(2);
    expect(pkts[4]![1]).toBe(Everest60Opcode.CustomCommit);
  });

  it('chunks GetColorData2 (0x28) into 20-LED reads and decodes RGB triples', () => {
    const reqs = encodeGetColorData2Packets(192);
    expect(reqs.length).toBe(10); // 9*20 + 12
    expect(reqs[0]!.count).toBe(20);
    expect(reqs[9]!.offset).toBe(180);
    expect(reqs[9]!.count).toBe(12);

    const rx = makeSonixRx(Everest60Opcode.GetColorData2, 1, [255, 0, 128, 10, 20, 30]);
    const colors = decodeGetColorData2Chunk(rx, 2);
    expect(colors).toEqual([
      { r: 255, g: 0, b: 128 },
      { r: 10, g: 20, b: 30 },
    ]);
  });

  it('encodes Layer 1 and Layer 3 FN key remaps, shortcuts, macros, and launch payloads', () => {
    expect(encodeChangeKey(1, 31, 32)[1]).toBe(Everest60Opcode.ChangeKey);
    expect(encodeChangeKey(3, 31, 32)[1]).toBe(Everest60Opcode.ChangeFnKey);
    const sc = encodeChangeShortcutKey(31, 6, HID_MODIFIERS.LCTRL);
    expect(sc[1]).toBe(Everest60Opcode.ChangeKey);
    expect(sc[13]).toBe(HID_MODIFIERS.LCTRL);

    const events = Array.from({ length: 16 }, (_, i) => ({
      hidCode: 0x04 + (i % 10),
      actionPage: i % 2,
      delayMs: 50,
    }));
    const l1Macro = encodeFullMacroPackets(1, 31, 0, 1, events);
    expect(l1Macro.map((p) => p[1])).toEqual([0x25, 0x26, 0x26, 0x27]);
    const l3Macro = encodeFullMacroPackets(3, 31, 0, 1, events);
    expect(l3Macro.map((p) => p[1])).toEqual([0x49, 0x4a, 0x4a, 0x4b]);

    const payload = new Uint8Array(70).fill(0x41);
    const launch = encodeLaunchContentPackets(1, 5, payload);
    expect(launch.map((p) => p[1])).toEqual([0x2a, 0x2b, 0x2b, 0x2c]);
    const fnLaunch = encodeLaunchContentPackets(3, 5, payload);
    expect(fnLaunch.map((p) => p[1])).toEqual([0x4c, 0x4d, 0x4d, 0x4e]);

    expect(encodeSwitchProfile(2)[1]).toBe(0x16);
    expect(encodeSaveFlash(2)[1]).toBe(0x1a);
    const show = encodeSetShowProfiles([true, false, true, true, false]);
    expect([show[5], show[9], show[13], show[17], show[21]]).toEqual([1, 0, 1, 1, 0]);
  });
});

describe('@everest-linux/protocol — Everest Core / Max (GSPY MCU) codec', () => {
  it('frames GSPY reports and handles ACK/BUSY/ERROR markers', () => {
    const pkt = buildMaxReport(EverestMaxCommand.System, EverestMaxCommand.SysGetFwInfo);
    expect(pkt.length).toBe(65);
    expect(pkt[1]).toBe(0x11);
    expect(pkt[2]).toBe(0x00);

    const ack = new Uint8Array(65);
    ack[4] = EverestMaxCommand.Ack;
    expect(parseMaxResponse(ack)).toMatchObject({ status: 'ack', ok: true });

    const busy = new Uint8Array(65);
    busy[4] = EverestMaxCommand.Busy;
    expect(parseMaxResponse(busy)).toMatchObject({ status: 'busy', ok: false });

    const err = new Uint8Array(65);
    err[1] = 0xff;
    err[2] = 0xaa;
    expect(parseMaxResponse(err)).toMatchObject({ status: 'error', ok: false });
  });

  it('encodes Media Dock Display Dial telemetry, EQ, volume, and clock commands', () => {
    expect(encodeMaxApEnable(true)[5]).toBe(1);
    const pc = encodeMaxSetPcInfo('cpu', 67);
    expect(pc[1]).toBe(0x11);
    expect(pc[2]).toBe(0x81);
    expect(pc[5]).toBe(67);

    const eq = encodeMaxSetEqInfo([10, 20, 30, 100]);
    expect(eq[1]).toBe(0x11);
    expect(eq[2]).toBe(0x82);
    expect(eq[9]).toBe(10);
    expect(eq[12]).toBe(100);

    const vol = encodeMaxSetVolumeInfo(42, false);
    expect(vol[1]).toBe(0x11);
    expect(vol[2]).toBe(0x83);
    expect(vol[5]).toBe(42);

    const clk = encodeMaxSetClockInfo(new Date(2026, 11, 29, 20, 30, 45), true, 'digital');
    expect(clk[1]).toBe(0x11);
    expect(clk[2]).toBe(0x84);
    expect(clk[7]).toBe(20);
    expect(clk[8]).toBe(30);
    expect(clk[9]).toBe(45);
  });

  it('converts RGBA8888 to big-endian RGB565 for OLED Display Keys', () => {
    const rgba = Uint8Array.of(255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255);
    const rgb565 = encodeRgbaToRgb565(rgba, 3, 1);
    expect(Array.from(rgb565)).toEqual([0xf8, 0x00, 0x07, 0xe0, 0x00, 0x1f]);
    const hdr = encodeMaxSetDisplayKeyPicHeader(2, rgb565.length);
    expect(hdr[1]).toBe(0x1c);
    expect(hdr[3]).toBe(2);
  });

  it('encodes Edge Bar, Direct RGB, key remaps, profiles, and flash save', () => {
    expect(encodeMaxSwitchProfile(1)[1]).toBe(0x14);
    expect(encodeMaxChangeKey(10, 20)[2]).toBe(0x20);
    expect(encodeMaxChangeShortcutKey(10, 0x01, 0x06)[2]).toBe(0x21);
    expect(encodeMaxSaveFlash(0)[1]).toBe(0x13);
    expect(encodeMaxSaveFlash(0)[2]).toBe(0x55);

    const eff = encodeMaxChangeEffect({
      effectIndex: EffectIndex.Static,
      colorType: 0,
      speed: 50,
      brightness: 100,
      direction: 0,
      colors: [
        { r: 0, g: 68, b: 255 },
        { r: 0, g: 0, b: 0 },
        { r: 0, g: 0, b: 0 },
      ],
      syncAcrossProfiles: false,
      syncAcrossDevices: false,
    });
    expect(eff[1]).toBe(0x14);
    expect(eff[2]).toBe(0x2c);

    const bar = encodeMaxChangeBarEffect({
      mode: 'static',
      brightness: 90,
      speed: 50,
      direction: 0,
      colors: [{ r: 0, g: 148, b: 242 }],
    });
    expect(bar[1]).toBe(0x14);
    expect(bar[2]).toBe(0x2d);

    const direct = encodeMaxDirectRgbPackets([{ matrixIndex: 5, color: { r: 1, g: 2, b: 3 } }]);
    expect(direct.length).toBe(1);
    expect(direct[0]!.length).toBe(64);
    expect(direct[0]![0]).toBe(0x16);
    expect(direct[0]![1]).toBe(0x81);
  });

  it('encodes multi-packet OLED Display Key transfers, launch payloads, bar customize, and resets', () => {
    const devRx = makeSonixRx(
      Everest60Opcode.GetDeviceInfo,
      1,
      [0x82, 0x32, 0x05, 0x00, 0x21, 0x01, 0x01, 0x00],
    );
    expect(decodeDeviceInfo(devRx)).toMatchObject({ vid: 0x3282, pid: 0x0005 });

    const rgb565 = new Uint8Array(120).fill(0xab);
    const oledPkts = encodeMaxDisplayKeyPicPackets(2, rgb565);
    // 1 header + 3 chunks (56 + 56 + 8) + 1 commit
    expect(oledPkts).toHaveLength(5);
    expect(oledPkts[0]![1]).toBe(EverestMaxCommand.DisplayKeyPic);
    expect(oledPkts[0]![2]).toBe(0x00);
    expect(oledPkts[1]![2]).toBe(0x01);
    expect(oledPkts[1]![6]).toBe(56);
    expect(oledPkts[3]![6]).toBe(8);
    expect(oledPkts[4]![2]).toBe(0x02);

    const launchPkts = encodeMaxLaunchContentPackets(7, new Uint8Array(60).fill(0x42));
    expect(launchPkts).toHaveLength(4); // 1 header + 2 chunks + 1 commit
    expect(launchPkts[0]![1]).toBe(EverestMaxCommand.LaunchContent);
    expect(launchPkts[3]![2]).toBe(0x02);

    const barPkts = encodeMaxBarCustomizePackets(
      Array.from({ length: 44 }, () => ({ r: 1, g: 2, b: 3 })),
    );
    expect(barPkts).toHaveLength(3); // 18 + 18 + 8

    expect(
      encodeMaxSetGameMode({
        enabled: true,
        disableWin: true,
        disableAltTab: false,
        disableAltF4: false,
        disableShiftTab: false,
      })[5],
    ).toBe(1);
    expect(encodeMaxSetGameModeStatus(true)[5]).toBe(1);
    expect(encodeMaxSetYetiModeStatus(true)[5]).toBe(1);
    expect(encodeMaxSetIndicatorLed(3)[5]).toBe(3);
    expect(encodeMaxSetSyncAcrossProfiles(true)[5]).toBe(1);
    expect(encodeMaxResetFlash(1)[2]).toBe(EverestMaxCommand.FlashReset);
    expect(encodeMaxResetKeys(1)[2]).toBe(EverestMaxCommand.FlashResetKeys);
    expect(encodeMaxResetEffects(1)[2]).toBe(EverestMaxCommand.FlashResetEffects);
    expect(encodeMaxResetNumpadPic(2)[3]).toBe(2);
  });

  it('provides complete ANSI/ISO geometries for Everest 60 and Everest Max', () => {
    expect(getEverest60Keys('US').length).toBe(64);
    expect(getEverest60Keys('DE').length).toBe(65);
    expect(getEverestMaxKeys('US', 'none').length).toBe(87);
    expect(getEverestMaxKeys('US', 'right').length).toBe(108);
    expect(getEverestMaxKeys('US', 'left').length).toBe(108);
  });
});
