/**
 * Persistent SQLite storage layer powered by Node's built-in `node:sqlite`
 * (`DatabaseSync`) — zero native C++ addon dependencies, WAL mode enabled,
 * foreign keys enforced, and versioned schema migrations.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  EFFECT_NAMES,
  EffectIndex,
  formatHexColor,
  type DisplayDialConfig,
  type GameModeConfig,
  type KeyboardLayoutCode,
  type KeyboardModel,
  type KeyBindingAction,
  type KeyLayer,
  type LightingEffectConfig,
  type MacroSequence,
} from '@everest-linux/protocol';

export interface AppSettings {
  readonly startOnSystemBoot: boolean;
  readonly startMinimized: boolean;
  readonly minimizeToTray: boolean;
  readonly language: string;
  readonly languageCode: string;
  readonly yetiModeActive: boolean;
  readonly defaultCustomDelayMs: number;
  readonly savedPickerColors: readonly string[];
}

export interface ProfileRecord {
  readonly id: number;
  readonly deviceModel: KeyboardModel;
  readonly slotIndex: number;
  readonly name: string;
  readonly isActive: boolean;
  readonly launchApp: string | null;
  readonly layout: KeyboardLayoutCode;
  readonly gameMode: GameModeConfig;
  readonly numpadSide: 'left' | 'right' | 'none';
  readonly updatedAt: string;
}

export interface LightingRecord {
  readonly profileId: number;
  readonly effectIndex: EffectIndex;
  readonly effectName: string;
  readonly colorType: number;
  readonly speed: number;
  readonly brightness: number;
  readonly direction: number;
  readonly color1: string;
  readonly color2: string;
  readonly color3: string;
  readonly syncAcrossProfiles: boolean;
  readonly syncAcrossDevices: boolean;
  readonly isActive: boolean;
  readonly customLedsJson: string;
}

export interface KeyBindingRecord {
  readonly profileId: number;
  readonly layer: KeyLayer;
  readonly keyId: number;
  readonly dllKeyId: number;
  readonly matrixIndex: number;
  readonly keyName: string;
  readonly action: KeyBindingAction;
  readonly syncAcrossProfiles: boolean;
}

export interface DisplayKeyIconRecord {
  readonly slot: number;
  readonly dataUrl: string | null;
  readonly label: string;
  readonly updatedAt: string;
}

const DEFAULT_SAVED_COLORS = [
  '#0044ff',
  '#0094f2',
  '#00ccb5',
  '#5bde62',
  '#efbf17',
  '#ff6b00',
  '#e74c3c',
  '#dc29bc',
];

export const DEFAULT_APP_SETTINGS: AppSettings = {
  startOnSystemBoot: false,
  startMinimized: false,
  minimizeToTray: true,
  language: 'English',
  languageCode: 'en',
  yetiModeActive: false,
  defaultCustomDelayMs: 50,
  savedPickerColors: DEFAULT_SAVED_COLORS,
};

export const DEFAULT_GAME_MODE: GameModeConfig = {
  enabled: false,
  disableWin: true,
  disableAltTab: false,
  disableAltF4: false,
  disableShiftTab: false,
};

export const DEFAULT_DIAL_CONFIG: DisplayDialConfig = {
  enableClock: true,
  enableProfile: true,
  enableVolume: true,
  enableBrightness: true,
  enableLightingMode: true,
  enablePcInfo: true,
  enableApmCounter: false,
  enableEq: true,
  enableCustomMode: false,
  clockStyle: 'digital',
  clock24Hour: true,
  enableScreensaver: true,
  screensaverSeconds: 300,
  enableTurnOff: false,
  turnOffSeconds: 900,
  brightness: 80,
  accentColor: { r: 0, g: 68, b: 255 },
};

/** Resolve XDG-compliant database file path (`$XDG_DATA_HOME/everest-linux/everest.db`). */
export function resolveDefaultDbPath(): string {
  if (process.platform === 'linux') {
    const dataHome = process.env['XDG_DATA_HOME'] ?? path.join(os.homedir(), '.local', 'share');
    return path.join(dataHome, 'everest-linux', 'everest.db');
  }
  return path.join(os.homedir(), '.everest-linux', 'everest.db');
}

const MIGRATION_V1 = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  start_on_boot INTEGER NOT NULL DEFAULT 0,
  start_minimized INTEGER NOT NULL DEFAULT 0,
  minimize_to_tray INTEGER NOT NULL DEFAULT 1,
  language TEXT NOT NULL DEFAULT 'English',
  language_code TEXT NOT NULL DEFAULT 'en',
  yeti_mode_active INTEGER NOT NULL DEFAULT 0,
  default_custom_delay_ms INTEGER NOT NULL DEFAULT 50,
  saved_picker_colors_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_model TEXT NOT NULL,
  slot_index INTEGER NOT NULL,
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0,
  launch_app TEXT,
  layout TEXT NOT NULL DEFAULT 'US',
  game_mode_json TEXT NOT NULL,
  numpad_side TEXT NOT NULL DEFAULT 'right',
  updated_at TEXT NOT NULL,
  UNIQUE(device_model, slot_index)
);

CREATE TABLE IF NOT EXISTS lighting_effects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  effect_index INTEGER NOT NULL,
  effect_name TEXT NOT NULL,
  color_type INTEGER NOT NULL DEFAULT 0,
  speed INTEGER NOT NULL DEFAULT 50,
  brightness INTEGER NOT NULL DEFAULT 100,
  direction INTEGER NOT NULL DEFAULT 3,
  color1 TEXT NOT NULL DEFAULT '#0044ff',
  color2 TEXT NOT NULL DEFAULT '#0094f2',
  color3 TEXT NOT NULL DEFAULT '#efbf17',
  sync_across_profiles INTEGER NOT NULL DEFAULT 0,
  sync_across_devices INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 0,
  custom_leds_json TEXT NOT NULL DEFAULT '[]',
  UNIQUE(profile_id, effect_index)
);

CREATE TABLE IF NOT EXISTS keybindings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  layer INTEGER NOT NULL DEFAULT 1,
  key_id INTEGER NOT NULL,
  dll_key_id INTEGER NOT NULL,
  matrix_index INTEGER NOT NULL,
  key_name TEXT NOT NULL,
  action_json TEXT NOT NULL,
  sync_across_profiles INTEGER NOT NULL DEFAULT 0,
  UNIQUE(profile_id, layer, key_id)
);

CREATE TABLE IF NOT EXISTS macros (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  record_mouse INTEGER NOT NULL DEFAULT 0,
  record_keyboard INTEGER NOT NULL DEFAULT 1,
  delay_mode TEXT NOT NULL DEFAULT 'recorded',
  custom_delay_ms INTEGER NOT NULL DEFAULT 50,
  playback_mode TEXT NOT NULL DEFAULT 'once',
  repeat_count INTEGER NOT NULL DEFAULT 1,
  events_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS display_dial (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS display_key_icons (
  slot INTEGER PRIMARY KEY CHECK (slot BETWEEN 0 AND 3),
  data_url TEXT,
  label TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_profiles_model ON profiles(device_model);
CREATE INDEX IF NOT EXISTS idx_lighting_profile ON lighting_effects(profile_id);
CREATE INDEX IF NOT EXISTS idx_keybindings_profile ON keybindings(profile_id);
`;

interface RawProfileRow {
  id: number;
  device_model: string;
  slot_index: number;
  name: string;
  is_active: number;
  launch_app: string | null;
  layout: string;
  game_mode_json: string;
  numpad_side: string;
  updated_at: string;
}

interface RawLightingRow {
  profile_id: number;
  effect_index: number;
  effect_name: string;
  color_type: number;
  speed: number;
  brightness: number;
  direction: number;
  color1: string;
  color2: string;
  color3: string;
  sync_across_profiles: number;
  sync_across_devices: number;
  is_active: number;
  custom_leds_json: string;
}

interface RawKeyBindingRow {
  profile_id: number;
  layer: number;
  key_id: number;
  dll_key_id: number;
  matrix_index: number;
  key_name: string;
  action_json: string;
  sync_across_profiles: number;
}

interface RawMacroRow {
  id: number;
  name: string;
  record_mouse: number;
  record_keyboard: number;
  delay_mode: string;
  custom_delay_ms: number;
  playback_mode: string;
  repeat_count: number;
  events_json: string;
}

interface RawSettingsRow {
  start_on_boot: number;
  start_minimized: number;
  minimize_to_tray: number;
  language: string;
  language_code: string;
  yeti_mode_active: number;
  default_custom_delay_ms: number;
  saved_picker_colors_json: string;
}

export class EverestDatabase {
  public readonly dbPath: string;
  private readonly db: DatabaseSync;
  private transactionDepth = 0;

  public constructor(dbPath: string = resolveDefaultDbPath()) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.migrate();
    this.seedDefaults();
  }

  public close(): void {
    this.db.close();
  }

  public runInTransaction<T>(fn: () => T): T {
    const depth = this.transactionDepth;
    const savepoint = `everest_sp_${depth}`;
    if (depth === 0) {
      this.db.exec('BEGIN IMMEDIATE;');
    } else {
      this.db.exec(`SAVEPOINT ${savepoint};`);
    }
    this.transactionDepth = depth + 1;
    try {
      const result = fn();
      this.transactionDepth = depth;
      if (depth === 0) {
        this.db.exec('COMMIT;');
      } else {
        this.db.exec(`RELEASE SAVEPOINT ${savepoint};`);
      }
      return result;
    } catch (err: unknown) {
      this.transactionDepth = depth;
      if (depth === 0) {
        this.db.exec('ROLLBACK;');
      } else {
        this.db.exec(`ROLLBACK TO SAVEPOINT ${savepoint};`);
        this.db.exec(`RELEASE SAVEPOINT ${savepoint};`);
      }
      throw err;
    }
  }

  private migrate(): void {
    this.db.exec(MIGRATION_V1);
    const row = this.db.prepare('SELECT version FROM schema_migrations WHERE version = 1').get() as
      { version: number } | undefined;
    if (row === undefined) {
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?)')
        .run(new Date().toISOString());
    }
  }

  private seedDefaults(): void {
    const existingSettings = this.db.prepare('SELECT id FROM app_settings WHERE id = 1').get() as
      { id: number } | undefined;
    if (existingSettings === undefined) {
      this.db
        .prepare(
          `INSERT INTO app_settings
           (id, start_on_boot, start_minimized, minimize_to_tray, language, language_code, yeti_mode_active, default_custom_delay_ms, saved_picker_colors_json)
           VALUES (1, 0, 0, 1, 'English', 'en', 0, 50, ?)`,
        )
        .run(JSON.stringify(DEFAULT_SAVED_COLORS));
    }

    const existingDial = this.db.prepare('SELECT id FROM display_dial WHERE id = 1').get() as
      { id: number } | undefined;
    if (existingDial === undefined) {
      this.db
        .prepare('INSERT INTO display_dial (id, config_json, updated_at) VALUES (1, ?, ?)')
        .run(JSON.stringify(DEFAULT_DIAL_CONFIG), new Date().toISOString());
    }

    for (let slot = 0; slot < 4; slot++) {
      this.db
        .prepare(
          'INSERT OR IGNORE INTO display_key_icons (slot, data_url, label, updated_at) VALUES (?, NULL, ?, ?)',
        )
        .run(slot, `Key ${slot + 1}`, new Date().toISOString());
    }

    this.ensureDefaultProfileForModel('everest-60-ansi', 'Default');
    this.ensureDefaultProfileForModel('everest-60-iso', 'Default');
    this.ensureDefaultProfileForModel('everest-core', 'Default');
    this.ensureDefaultProfileForModel('everest-max', 'Default');
  }

  public ensureDefaultProfileForModel(model: KeyboardModel, name: string): number {
    const existing = this.db
      .prepare('SELECT id FROM profiles WHERE device_model = ? ORDER BY slot_index ASC LIMIT 1')
      .get(model) as { id: number } | undefined;
    if (existing !== undefined) {
      return existing.id;
    }
    const created = this.createProfile(model, 0, name, true);
    return created.id;
  }

  public getAppSettings(): AppSettings {
    const row = this.db
      .prepare('SELECT * FROM app_settings WHERE id = 1')
      .get() as unknown as RawSettingsRow;
    return {
      startOnSystemBoot: row.start_on_boot === 1,
      startMinimized: row.start_minimized === 1,
      minimizeToTray: row.minimize_to_tray === 1,
      language: row.language,
      languageCode: row.language_code,
      yetiModeActive: row.yeti_mode_active === 1,
      defaultCustomDelayMs: row.default_custom_delay_ms,
      savedPickerColors: JSON.parse(row.saved_picker_colors_json) as string[],
    };
  }

  public updateAppSettings(patch: Partial<AppSettings>): AppSettings {
    const cur = this.getAppSettings();
    const next: AppSettings = { ...cur, ...patch };
    this.db
      .prepare(
        `UPDATE app_settings SET
          start_on_boot = ?,
          start_minimized = ?,
          minimize_to_tray = ?,
          language = ?,
          language_code = ?,
          yeti_mode_active = ?,
          default_custom_delay_ms = ?,
          saved_picker_colors_json = ?
        WHERE id = 1`,
      )
      .run(
        next.startOnSystemBoot ? 1 : 0,
        next.startMinimized ? 1 : 0,
        next.minimizeToTray ? 1 : 0,
        next.language,
        next.languageCode,
        next.yetiModeActive ? 1 : 0,
        next.defaultCustomDelayMs,
        JSON.stringify(next.savedPickerColors),
      );
    return next;
  }

  public listProfiles(model: KeyboardModel): ProfileRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM profiles WHERE device_model = ? ORDER BY slot_index ASC')
      .all(model) as unknown as RawProfileRow[];
    return rows.map(mapProfileRow);
  }

  public getProfile(profileId: number): ProfileRecord | null {
    const row = this.db.prepare('SELECT * FROM profiles WHERE id = ?').get(profileId) as unknown as
      RawProfileRow | undefined;
    return row !== undefined ? mapProfileRow(row) : null;
  }

  public getActiveProfile(model: KeyboardModel): ProfileRecord {
    const active = this.db
      .prepare('SELECT * FROM profiles WHERE device_model = ? AND is_active = 1 LIMIT 1')
      .get(model) as unknown as RawProfileRow | undefined;
    if (active !== undefined) return mapProfileRow(active);
    const id = this.ensureDefaultProfileForModel(model, 'Default');
    const created = this.getProfile(id);
    if (created === null) {
      throw new Error(`Failed to load newly created default profile for ${model}`);
    }
    return created;
  }

  public createProfile(
    model: KeyboardModel,
    slotIndex: number,
    name: string,
    makeActive = false,
  ): ProfileRecord {
    return this.runInTransaction(() => {
      const now = new Date().toISOString();
      if (makeActive) {
        this.db.prepare('UPDATE profiles SET is_active = 0 WHERE device_model = ?').run(model);
      }
      const existing = this.db
        .prepare('SELECT id FROM profiles WHERE device_model = ? AND slot_index = ?')
        .get(model, slotIndex) as { id: number } | undefined;

      let profileId: number;
      if (existing !== undefined) {
        profileId = existing.id;
        this.db
          .prepare(
            `UPDATE profiles
             SET name = ?, is_active = CASE WHEN ? = 1 THEN 1 ELSE is_active END, updated_at = ?
             WHERE id = ?`,
          )
          .run(name, makeActive ? 1 : 0, now, profileId);
      } else {
        const res = this.db
          .prepare(
            `INSERT INTO profiles (device_model, slot_index, name, is_active, launch_app, layout, game_mode_json, numpad_side, updated_at)
             VALUES (?, ?, ?, ?, NULL, 'US', ?, 'right', ?)`,
          )
          .run(model, slotIndex, name, makeActive ? 1 : 0, JSON.stringify(DEFAULT_GAME_MODE), now);
        profileId = Number(res.lastInsertRowid);
        this.seedLightingForProfile(profileId);
      }

      const created = this.getProfile(profileId);
      if (created === null) {
        throw new Error(`Failed to load profile ${profileId}`);
      }
      return created;
    });
  }

  public setActiveProfile(model: KeyboardModel, slotIndex: number): ProfileRecord | null {
    return this.runInTransaction(() => {
      const target = this.db
        .prepare('SELECT * FROM profiles WHERE device_model = ? AND slot_index = ?')
        .get(model, slotIndex) as unknown as RawProfileRow | undefined;
      if (target === undefined) return null;
      this.db.prepare('UPDATE profiles SET is_active = 0 WHERE device_model = ?').run(model);
      this.db
        .prepare('UPDATE profiles SET is_active = 1, updated_at = ? WHERE id = ?')
        .run(new Date().toISOString(), target.id);
      return this.getProfile(target.id);
    });
  }

  public updateProfile(
    profileId: number,
    patch: {
      name?: string | undefined;
      launchApp?: string | null | undefined;
      layout?: KeyboardLayoutCode | undefined;
      gameMode?: GameModeConfig | undefined;
      numpadSide?: 'left' | 'right' | 'none' | undefined;
    },
  ): ProfileRecord | null {
    const cur = this.getProfile(profileId);
    if (cur === null) return null;
    this.db
      .prepare(
        `UPDATE profiles SET
          name = ?, launch_app = ?, layout = ?, game_mode_json = ?, numpad_side = ?, updated_at = ?
        WHERE id = ?`,
      )
      .run(
        patch.name ?? cur.name,
        patch.launchApp === undefined ? cur.launchApp : patch.launchApp,
        patch.layout ?? cur.layout,
        JSON.stringify(patch.gameMode ?? cur.gameMode),
        patch.numpadSide ?? cur.numpadSide,
        new Date().toISOString(),
        profileId,
      );
    return this.getProfile(profileId);
  }

  public deleteProfile(profileId: number): boolean {
    const res = this.db.prepare('DELETE FROM profiles WHERE id = ?').run(profileId);
    return Number(res.changes) > 0;
  }

  public seedLightingForProfile(profileId: number): void {
    const defaults: readonly [
      EffectIndex,
      number,
      number,
      number,
      string,
      string,
      string,
      number,
    ][] = [
      [EffectIndex.Static, 0, 50, 100, '#0044ff', '#0094f2', '#efbf17', 0],
      [EffectIndex.ColorWave, 1, 50, 100, '#00ffcc', '#0044ff', '#dc29bc', 1],
      [EffectIndex.Tornado, 1, 75, 100, '#5bde62', '#0044ff', '#efbf17', 0],
      [EffectIndex.Breathing, 0, 50, 100, '#0094f2', '#0044ff', '#efbf17', 0],
      [EffectIndex.Reactive, 1, 50, 100, '#0044ff', '#ffffff', '#001140', 0],
      [EffectIndex.Matrix, 1, 50, 100, '#00cc88', '#ffffff', '#001140', 0],
      [EffectIndex.Custom, 0, 50, 100, '#0044ff', '#0094f2', '#efbf17', 0],
      [EffectIndex.YetiMode, 1, 50, 100, '#0094f2', '#ffffff', '#001140', 0],
      [EffectIndex.Off, 0, 0, 0, '#000000', '#000000', '#000000', 0],
    ];
    const stmt = this.db.prepare(
      `INSERT OR IGNORE INTO lighting_effects
        (profile_id, effect_index, effect_name, color_type, speed, brightness, direction, color1, color2, color3, is_active, custom_leds_json)
       VALUES (?, ?, ?, ?, ?, ?, 3, ?, ?, ?, ?, '[]')`,
    );
    for (const [eff, cType, speed, bri, c1, c2, c3, active] of defaults) {
      stmt.run(profileId, eff, EFFECT_NAMES[eff], cType, speed, bri, c1, c2, c3, active);
    }
  }

  public getLightingEffects(profileId: number): LightingRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM lighting_effects WHERE profile_id = ? ORDER BY effect_index ASC')
      .all(profileId) as unknown as RawLightingRow[];
    return rows.map(mapLightingRow);
  }

  public saveLightingEffect(
    profileId: number,
    config: LightingEffectConfig,
    customLedsJson?: string,
  ): void {
    this.runInTransaction(() => {
      this.db
        .prepare('UPDATE lighting_effects SET is_active = 0 WHERE profile_id = ?')
        .run(profileId);
      const [c1, c2, c3] = config.colors;
      this.db
        .prepare(
          `INSERT INTO lighting_effects
            (profile_id, effect_index, effect_name, color_type, speed, brightness, direction, color1, color2, color3, sync_across_profiles, sync_across_devices, is_active, custom_leds_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, COALESCE(?, '[]'))
           ON CONFLICT(profile_id, effect_index) DO UPDATE SET
            color_type = excluded.color_type,
            speed = excluded.speed,
            brightness = excluded.brightness,
            direction = excluded.direction,
            color1 = excluded.color1,
            color2 = excluded.color2,
            color3 = excluded.color3,
            sync_across_profiles = excluded.sync_across_profiles,
            sync_across_devices = excluded.sync_across_devices,
            is_active = 1,
            custom_leds_json = COALESCE(?, lighting_effects.custom_leds_json)`,
        )
        .run(
          profileId,
          config.effectIndex,
          EFFECT_NAMES[config.effectIndex],
          config.colorType,
          config.speed,
          config.brightness,
          config.direction,
          formatHexColor(c1),
          formatHexColor(c2),
          formatHexColor(c3),
          config.syncAcrossProfiles ? 1 : 0,
          config.syncAcrossDevices ? 1 : 0,
          customLedsJson ?? null,
          customLedsJson ?? null,
        );
    });
  }

  public getKeyBindings(profileId: number, layer?: KeyLayer): KeyBindingRecord[] {
    const rows =
      layer !== undefined
        ? (this.db
            .prepare(
              'SELECT * FROM keybindings WHERE profile_id = ? AND layer = ? ORDER BY key_id ASC',
            )
            .all(profileId, layer) as unknown as RawKeyBindingRow[])
        : (this.db
            .prepare(
              'SELECT * FROM keybindings WHERE profile_id = ? ORDER BY layer ASC, key_id ASC',
            )
            .all(profileId) as unknown as RawKeyBindingRow[]);
    return rows.map((r) => ({
      profileId: r.profile_id,
      layer: r.layer === 3 ? 3 : 1,
      keyId: r.key_id,
      dllKeyId: r.dll_key_id,
      matrixIndex: r.matrix_index,
      keyName: r.key_name,
      action: JSON.parse(r.action_json) as KeyBindingAction,
      syncAcrossProfiles: r.sync_across_profiles === 1,
    }));
  }

  public upsertKeyBinding(record: KeyBindingRecord): void {
    this.db
      .prepare(
        `INSERT INTO keybindings
          (profile_id, layer, key_id, dll_key_id, matrix_index, key_name, action_json, sync_across_profiles)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, layer, key_id) DO UPDATE SET
          action_json = excluded.action_json,
          sync_across_profiles = excluded.sync_across_profiles`,
      )
      .run(
        record.profileId,
        record.layer,
        record.keyId,
        record.dllKeyId,
        record.matrixIndex,
        record.keyName,
        JSON.stringify(record.action),
        record.syncAcrossProfiles ? 1 : 0,
      );
  }

  public deleteKeyBinding(profileId: number, layer: KeyLayer, keyId: number): boolean {
    const res = this.db
      .prepare('DELETE FROM keybindings WHERE profile_id = ? AND layer = ? AND key_id = ?')
      .run(profileId, layer, keyId);
    return Number(res.changes) > 0;
  }

  public listMacros(): MacroSequence[] {
    const rows = this.db
      .prepare('SELECT * FROM macros ORDER BY name ASC')
      .all() as unknown as RawMacroRow[];
    return rows.map(mapMacroRow);
  }

  public saveMacro(macro: MacroSequence): MacroSequence {
    const now = new Date().toISOString();
    if (macro.id !== undefined) {
      this.db
        .prepare(
          `UPDATE macros SET
            name = ?, record_mouse = ?, record_keyboard = ?, delay_mode = ?,
            custom_delay_ms = ?, playback_mode = ?, repeat_count = ?, events_json = ?, updated_at = ?
          WHERE id = ?`,
        )
        .run(
          macro.name,
          macro.recordMouse ? 1 : 0,
          macro.recordKeyboard ? 1 : 0,
          macro.delayMode,
          macro.customDelayMs,
          macro.playbackMode,
          macro.repeatCount,
          JSON.stringify(macro.events),
          now,
          macro.id,
        );
      return { ...macro };
    }
    const res = this.db
      .prepare(
        `INSERT INTO macros
          (name, record_mouse, record_keyboard, delay_mode, custom_delay_ms, playback_mode, repeat_count, events_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
          record_mouse = excluded.record_mouse,
          record_keyboard = excluded.record_keyboard,
          delay_mode = excluded.delay_mode,
          custom_delay_ms = excluded.custom_delay_ms,
          playback_mode = excluded.playback_mode,
          repeat_count = excluded.repeat_count,
          events_json = excluded.events_json,
          updated_at = excluded.updated_at`,
      )
      .run(
        macro.name,
        macro.recordMouse ? 1 : 0,
        macro.recordKeyboard ? 1 : 0,
        macro.delayMode,
        macro.customDelayMs,
        macro.playbackMode,
        macro.repeatCount,
        JSON.stringify(macro.events),
        now,
      );
    const saved = this.db
      .prepare('SELECT * FROM macros WHERE id = ? OR name = ? LIMIT 1')
      .get(Number(res.lastInsertRowid), macro.name) as unknown as RawMacroRow;
    return mapMacroRow(saved);
  }

  public deleteMacro(macroId: number): boolean {
    const res = this.db.prepare('DELETE FROM macros WHERE id = ?').run(macroId);
    return Number(res.changes) > 0;
  }

  public getDisplayDialConfig(): DisplayDialConfig {
    const row = this.db.prepare('SELECT config_json FROM display_dial WHERE id = 1').get() as {
      config_json: string;
    };
    return JSON.parse(row.config_json) as DisplayDialConfig;
  }

  public saveDisplayDialConfig(config: DisplayDialConfig): void {
    this.db
      .prepare('UPDATE display_dial SET config_json = ?, updated_at = ? WHERE id = 1')
      .run(JSON.stringify(config), new Date().toISOString());
  }

  public listDisplayKeyIcons(): DisplayKeyIconRecord[] {
    const rows = this.db
      .prepare('SELECT slot, data_url, label, updated_at FROM display_key_icons ORDER BY slot ASC')
      .all() as unknown as {
      slot: number;
      data_url: string | null;
      label: string;
      updated_at: string;
    }[];
    return rows.map((r) => ({
      slot: r.slot,
      dataUrl: r.data_url,
      label: r.label,
      updatedAt: r.updated_at,
    }));
  }

  public saveDisplayKeyIcon(slot: number, dataUrl: string | null, label: string): void {
    this.db
      .prepare(
        `INSERT INTO display_key_icons (slot, data_url, label, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(slot) DO UPDATE SET data_url = excluded.data_url, label = excluded.label, updated_at = excluded.updated_at`,
      )
      .run(slot, dataUrl, label, new Date().toISOString());
  }
}

function mapProfileRow(r: RawProfileRow): ProfileRecord {
  return {
    id: r.id,
    deviceModel: r.device_model as KeyboardModel,
    slotIndex: r.slot_index,
    name: r.name,
    isActive: r.is_active === 1,
    launchApp: r.launch_app,
    layout: r.layout as KeyboardLayoutCode,
    gameMode: JSON.parse(r.game_mode_json) as GameModeConfig,
    numpadSide: r.numpad_side as 'left' | 'right' | 'none',
    updatedAt: r.updated_at,
  };
}

function mapLightingRow(r: RawLightingRow): LightingRecord {
  return {
    profileId: r.profile_id,
    effectIndex: r.effect_index as EffectIndex,
    effectName: r.effect_name,
    colorType: r.color_type,
    speed: r.speed,
    brightness: r.brightness,
    direction: r.direction,
    color1: r.color1,
    color2: r.color2,
    color3: r.color3,
    syncAcrossProfiles: r.sync_across_profiles === 1,
    syncAcrossDevices: r.sync_across_devices === 1,
    isActive: r.is_active === 1,
    customLedsJson: r.custom_leds_json,
  };
}

function mapMacroRow(r: RawMacroRow): MacroSequence {
  return {
    id: r.id,
    name: r.name,
    recordMouse: r.record_mouse === 1,
    recordKeyboard: r.record_keyboard === 1,
    delayMode: r.delay_mode as MacroSequence['delayMode'],
    customDelayMs: r.custom_delay_ms,
    playbackMode: r.playback_mode as MacroSequence['playbackMode'],
    repeatCount: r.repeat_count,
    events: JSON.parse(r.events_json) as MacroSequence['events'],
  };
}
