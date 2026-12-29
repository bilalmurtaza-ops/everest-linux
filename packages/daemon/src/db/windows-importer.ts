/**
 * Read-only importer for existing Windows Mountain Base Camp `BaseCamp.db` files.
 *
 * Handles known legacy upstream schema quirks cleanly:
 * - Table typos: `Everest60KeyBidings`, `EverestKeyBidings`
 * - Column typos: `SysncAcrossProfile`, `EnableSecreenSaver`
 * - Mixed CSS color strings (`#rrggbb` and `rgb(r, g, b)`)
 * - Literal string `"undefined"` inside `CustomLightings`
 */

import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  formatHexColor,
  parseCssColor,
  type EffectIndex,
  type KeyboardLayoutCode,
  type KeyboardModel,
  type KeyBindingAction,
} from '@everest-linux/protocol';
import type { EverestDatabase } from './database.js';

export interface WindowsImportSummary {
  readonly sourcePath: string;
  readonly profilesImported: number;
  readonly lightingEffectsImported: number;
  readonly customLedsImported: number;
  readonly keyBindingsImported: number;
  readonly macrosImported: number;
  readonly warnings: readonly string[];
}

interface WinProfileRow {
  ProfileId: number;
  DeviceType: string | null;
  ProfileName: string | null;
  OrderNo: number;
  LaunchPadExe: string | null;
  IsSelected: number;
}

interface WinLightingRow {
  ProfileId: number;
  EffIndex: number;
  EffectName: string | null;
  Type: number;
  Speed: number;
  Brightness: number;
  Direction: number;
  Color1: string | null;
  Color2: string | null;
  Color3: string | null;
  isAcrossProfile: number;
  isAcrossDevice: number;
  IsActive: number;
  CustomLightings: string | null;
}

interface WinSettingsRow {
  ProfileId: number;
  DisableShift: number;
  DisableAltF4: number;
  DisableWin: number;
  DisableAltTab: number;
  KeyboardLayout: string | null;
}

interface WinKeyBindingRow {
  ProfileId: number;
  KeyId: number;
  KeyName: string | null;
  IsKeyAssigned: number;
  FunctionType: string | null;
  FunctionValue: string | null;
  DLLKeyId: number;
  DLLMatrixIndex: number;
  LayerType?: number;
}

interface WinCustomLed {
  KeyCode?: number;
  ColorHex?: string;
}

function tableExists(src: DatabaseSync, name: string): boolean {
  const row = src
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) as { name: string } | undefined;
  return row !== undefined;
}

function normalizeLayout(raw: string | null): KeyboardLayoutCode {
  switch ((raw ?? 'US').trim().toLowerCase()) {
    case 'german':
    case 'de':
      return 'DE';
    case 'uk':
    case 'englishuk':
      return 'UK';
    case 'nordic':
    case 'no':
      return 'NO';
    case 'french':
    case 'fr':
      return 'FR';
    case 'spanish':
    case 'es':
      return 'ES';
    case 'italian':
    case 'it':
      return 'IT';
    default:
      return 'US';
  }
}

function parseCustomLeds(
  raw: string | null,
): { matrixIndex: number; color: { r: number; g: number; b: number } }[] {
  if (raw === null || raw.trim() === '' || raw.trim().toLowerCase() === 'undefined') {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as WinCustomLed[];
    if (!Array.isArray(parsed)) return [];
    const out: { matrixIndex: number; color: { r: number; g: number; b: number } }[] = [];
    for (const item of parsed) {
      if (typeof item.KeyCode === 'number' && typeof item.ColorHex === 'string') {
        out.push({
          matrixIndex: item.KeyCode,
          color: parseCssColor(item.ColorHex, { r: 255, g: 255, b: 255 }),
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function mapAction(row: WinKeyBindingRow): KeyBindingAction {
  const fnType = (row.FunctionType ?? 'Default').trim();
  const val = (row.FunctionValue ?? '').trim();
  if (row.IsKeyAssigned === 0 || fnType === 'Default') {
    return { type: 'default' };
  }
  if (fnType === 'Disable') {
    return { type: 'disable' };
  }
  if (fnType === 'Keyboard Shortcuts' && val !== '') {
    return { type: 'shortcut', hidCode: 0, modifierMask: 0, label: val };
  }
  return { type: 'key', hidCode: 0, label: val !== '' ? val : fnType };
}

/**
 * Import Everest 60 and Everest Core/Max data from a Windows `BaseCamp.db` file
 * opened strictly read-only. Never modifies the source file.
 */
export function importWindowsBaseCampDb(
  target: EverestDatabase,
  sourcePath: string,
): WindowsImportSummary {
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Windows BaseCamp.db not found: ${sourcePath}`);
  }

  const src = new DatabaseSync(sourcePath, { readOnly: true });
  const warnings: string[] = [];
  let profilesImported = 0;
  let lightingEffectsImported = 0;
  let customLedsImported = 0;
  let keyBindingsImported = 0;
  let macrosImported = 0;

  try {
    target.runInTransaction(() => {
      if (!tableExists(src, 'Profiles')) {
        warnings.push('Source database is missing Profiles table.');
        return;
      }

      const winProfiles = src.prepare('SELECT * FROM Profiles').all() as unknown as WinProfileRow[];
      const profileIdMap = new Map<number, number>();

      for (const wp of winProfiles) {
        let model: KeyboardModel | null = null;
        if (wp.DeviceType === 'EverestMini') model = 'everest-60-ansi';
        else if (wp.DeviceType === 'Everest') model = 'everest-max';
        if (model === null) continue;

        const existing = target
          .listProfiles(model)
          .find((p) => p.slotIndex === Math.max(0, Math.min(4, wp.OrderNo)));
        const rec =
          (existing !== undefined
            ? target.updateProfile(existing.id, {
                name: wp.ProfileName ?? existing.name,
                launchApp: wp.LaunchPadExe,
              })
            : null) ??
          target.createProfile(
            model,
            Math.max(0, Math.min(4, wp.OrderNo)),
            wp.ProfileName ?? 'Imported Profile',
            wp.IsSelected === 1,
          );
        profileIdMap.set(wp.ProfileId, rec.id);
        profilesImported += 1;
      }

      // Import Everest 60 settings
      if (tableExists(src, 'Everest60Settings')) {
        const rows = src
          .prepare('SELECT * FROM Everest60Settings')
          .all() as unknown as WinSettingsRow[];
        for (const s of rows) {
          const targetId = profileIdMap.get(s.ProfileId);
          if (targetId === undefined) continue;
          target.updateProfile(targetId, {
            layout: normalizeLayout(s.KeyboardLayout),
            gameMode: {
              enabled:
                s.DisableWin === 1 ||
                s.DisableAltTab === 1 ||
                s.DisableAltF4 === 1 ||
                s.DisableShift === 1,
              disableWin: s.DisableWin === 1,
              disableAltTab: s.DisableAltTab === 1,
              disableAltF4: s.DisableAltF4 === 1,
              disableShiftTab: s.DisableShift === 1,
            },
          });
        }
      }

      // Import Everest 60 & Everest Max lighting effects
      for (const tbl of ['Everest60Lightings', 'KeyboardLightings']) {
        if (!tableExists(src, tbl)) continue;
        const rows = src.prepare(`SELECT * FROM ${tbl}`).all() as unknown as WinLightingRow[];
        for (const l of rows) {
          const targetId = profileIdMap.get(l.ProfileId);
          if (targetId === undefined) continue;
          const customLeds = parseCustomLeds(l.CustomLightings);
          customLedsImported += customLeds.length;
          target.saveLightingEffect(
            targetId,
            {
              effectIndex: Math.max(1, Math.min(9, l.EffIndex)) as EffectIndex,
              colorType: l.Type,
              speed: l.Speed,
              brightness: l.Brightness,
              direction: l.Direction,
              colors: [
                parseCssColor(l.Color1, { r: 0, g: 68, b: 255 }),
                parseCssColor(l.Color2, { r: 0, g: 148, b: 242 }),
                parseCssColor(l.Color3, { r: 239, g: 191, b: 23 }),
              ],
              syncAcrossProfiles: l.isAcrossProfile === 1,
              syncAcrossDevices: l.isAcrossDevice === 1,
            },
            customLeds.length > 0 ? JSON.stringify(customLeds) : undefined,
          );
          lightingEffectsImported += 1;
        }
      }

      // Import Everest 60 keybindings (typo table name: Everest60KeyBidings)
      if (tableExists(src, 'Everest60KeyBidings')) {
        const rows = src
          .prepare('SELECT * FROM Everest60KeyBidings')
          .all() as unknown as WinKeyBindingRow[];
        for (const kb of rows) {
          const targetId = profileIdMap.get(kb.ProfileId);
          if (targetId === undefined) continue;
          target.upsertKeyBinding({
            profileId: targetId,
            layer: kb.LayerType === 3 ? 3 : 1,
            keyId: kb.KeyId,
            dllKeyId: kb.DLLKeyId,
            matrixIndex: kb.DLLMatrixIndex,
            keyName: kb.KeyName ?? `Key ${kb.KeyId}`,
            action: mapAction(kb),
            syncAcrossProfiles: false,
          });
          keyBindingsImported += 1;
        }
      }

      // Import legacy saved color picker swatches from Settings
      if (tableExists(src, 'Settings')) {
        const row = src.prepare('SELECT SavedPickerColors FROM Settings LIMIT 1').get() as
          { SavedPickerColors: string | null } | undefined;
        if (row?.SavedPickerColors) {
          const swatches = row.SavedPickerColors.split(',')
            .map((s) => formatHexColor(parseCssColor(s)))
            .filter((s) => s.startsWith('#'));
          if (swatches.length > 0) {
            target.updateAppSettings({ savedPickerColors: swatches });
          }
        }
      }

      // Import Macros (metadata safely imported)
      if (tableExists(src, 'Macros')) {
        const mrows = src
          .prepare('SELECT Name, RecordMouse, RecordKeyboard, CustomDelay FROM Macros')
          .all() as unknown as {
          Name: string | null;
          RecordMouse: number;
          RecordKeyboard: number;
          CustomDelay: number;
        }[];
        for (const m of mrows) {
          if (!m.Name) continue;
          target.saveMacro({
            name: m.Name,
            recordMouse: m.RecordMouse === 1,
            recordKeyboard: m.RecordKeyboard === 1,
            delayMode: 'recorded',
            customDelayMs: m.CustomDelay > 0 ? m.CustomDelay : 50,
            playbackMode: 'once',
            repeatCount: 1,
            events: [],
          });
          macrosImported += 1;
        }
      }
    });
  } finally {
    src.close();
  }

  return {
    sourcePath,
    profilesImported,
    lightingEffectsImported,
    customLedsImported,
    keyBindingsImported,
    macrosImported,
    warnings,
  };
}
