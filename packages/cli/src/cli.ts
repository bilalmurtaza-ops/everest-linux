/**
 * `everest-ctl` command parser and dispatcher.
 *
 * Cleanly separated from `bin.ts` so every command can be unit-tested in-process
 * against a live or mock daemon server without spawning child processes.
 */

import fs from 'node:fs';
import {
  EFFECT_NAMES,
  EFFECT_NAME_TO_INDEX,
  clampInt,
  formatHexColor,
  parseHexColor,
  type DisplayDialConfig,
  type GameModeConfig,
  type RgbColor,
} from '@everest-linux/protocol';
import { EverestDaemonClient } from './client.js';

export interface CliIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

interface ParsedArgs {
  readonly positionals: string[];
  readonly flags: Map<string, string | true>;
}

interface DeviceSummary {
  readonly id: string;
  readonly model: string;
  readonly displayName: string;
  readonly protocolFamily: string;
  readonly firmwareVersion: string;
  readonly connected: boolean;
  readonly isMock: boolean;
  readonly capabilities: {
    readonly hasDisplayDial: boolean;
    readonly ledCount: number;
  };
  readonly activeProfile: {
    readonly id: number;
    readonly slotIndex: number;
    readonly name: string;
    readonly gameMode: GameModeConfig;
  };
}

interface HealthResponse {
  readonly status: string;
  readonly version: string;
  readonly mockMode: boolean;
  readonly deviceCount: number;
  readonly uptimeSeconds: number;
}

interface DoctorCheck {
  readonly id: string;
  readonly label: string;
  readonly status: 'ok' | 'warn' | 'error';
  readonly detail: string;
  readonly fix?: string | undefined;
}

interface ProfileRow {
  readonly id: number;
  readonly slotIndex: number;
  readonly name: string;
  readonly isActive: boolean;
}

const HELP_TEXT = `everest-ctl — Mountain Everest keyboard control CLI

Usage:
  everest-ctl [global options] <command> [args]

Global options:
  --url <url>           Daemon URL (http://127.0.0.1:13488 or unix:///path)
  --device <id>         Target device ID (defaults to first connected keyboard)
  --json                Emit machine-readable JSON output
  -h, --help            Show this help message

Commands:
  status                               Show daemon health and connected keyboards
  doctor                               Run Linux udev, hidraw, and daemon diagnostics
  profile list                         List profile slots for the target keyboard
  profile switch <slot 0-4>            Switch active profile slot
  profile export [file]                Export active profile as JSON
  profile import <file>                Import lighting/keybindings from exported JSON
  lighting set <effect> [options]      Set effect (static, wave, tornado, breathing,
                                       reactive, matrix, custom, yeti, off)
      --color <#hex>                   Primary RGB color (default #0044ff)
      --color2 <#hex>                  Secondary RGB color (default #0094f2)
      --color3 <#hex>                  Tertiary RGB color (default #efbf17)
      --brightness <0-100>             Brightness percent (default 100)
      --speed <0-100>                  Animation speed percent (default 50)
      --direction <0-7>                Effect direction (default 3)
      --color-type <0|1|2>             0=single, 1=rainbow, 2=dual (default 0)
  custom-rgb set <idx> <#hex>          Set a single LED matrix index (0..191)
  custom-rgb fill <#hex>               Fill all keyboard LEDs with one color
  dial mode <name> <on|off>            Toggle Display Dial mode (Everest Max)
      Modes: clock, profile, volume, brightness, lighting, pc-info, apm, eq, custom
  dial clock-format <12|24> [style]    Set Display Dial clock format (digital|analog)
  game-mode <on|off> [options]         Configure Game Mode key locks
      --disable-win <on|off>
      --disable-alt-tab <on|off>
      --disable-alt-f4 <on|off>
      --disable-shift-tab <on|off>
  flash save                           Commit active profile to onboard MCU flash
  flash reset                          Reset onboard MCU flash for active profile
  import-windows-db <path>             Import legacy Windows BaseCamp.db (read-only)
`;

const BOOLEAN_FLAGS = new Set(['json', 'help', 'sync-profiles', 'sync-devices']);

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string | true>();

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === undefined) continue;
    if (token === '-h') {
      flags.set('help', true);
      continue;
    }
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        flags.set(token.slice(2, eqIdx), token.slice(eqIdx + 1));
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (!BOOLEAN_FLAGS.has(key) && next !== undefined && !next.startsWith('-')) {
          flags.set(key, next);
          i += 1;
        } else {
          flags.set(key, true);
        }
      }
      continue;
    }
    positionals.push(token);
  }
  return { positionals, flags };
}

function getStringFlag(flags: Map<string, string | true>, key: string): string | undefined {
  const val = flags.get(key);
  return typeof val === 'string' ? val : undefined;
}

function parseOnOff(raw: string | undefined, label: string): boolean {
  if (raw === undefined) {
    throw new Error(`Missing on/off value for ${label}`);
  }
  const lower = raw.toLowerCase();
  if (lower === 'on' || lower === 'true' || lower === '1' || lower === 'yes') return true;
  if (lower === 'off' || lower === 'false' || lower === '0' || lower === 'no') return false;
  throw new Error(`Expected "on" or "off" for ${label}, got "${raw}"`);
}

function parseIntStrict(raw: string | undefined, label: string, min: number, max: number): number {
  if (raw === undefined || !/^-?\d+$/.test(raw)) {
    throw new Error(`Expected integer (${min}..${max}) for ${label}`);
  }
  const n = Number.parseInt(raw, 10);
  if (n < min || n > max) {
    throw new Error(`${label} must be between ${min} and ${max}, got ${n}`);
  }
  return n;
}

function parseColorFlag(raw: string | undefined, fallback: RgbColor): RgbColor {
  if (raw === undefined) return fallback;
  return parseHexColor(raw);
}

async function resolveTargetDevice(
  client: EverestDaemonClient,
  requestedId: string | undefined,
): Promise<DeviceSummary> {
  const { devices } = await client.get<{ devices: DeviceSummary[] }>('/api/v1/devices');
  if (devices.length === 0) {
    throw new Error('No Mountain Everest keyboard detected by everestd.');
  }
  if (requestedId !== undefined) {
    const match = devices.find((d) => d.id === requestedId || d.model === requestedId);
    if (match === undefined) {
      throw new Error(
        `Device "${requestedId}" not found. Available: ${devices.map((d) => d.id).join(', ')}`,
      );
    }
    return match;
  }
  const first = devices[0];
  if (first === undefined) {
    throw new Error('No Mountain Everest keyboard detected by everestd.');
  }
  return first;
}

function printJson(io: CliIo, data: unknown): void {
  io.stdout(`${JSON.stringify(data, null, 2)}\n`);
}

export async function runCli(
  argv: readonly string[],
  io: CliIo = {
    stdout: (t) => process.stdout.write(t),
    stderr: (t) => process.stderr.write(t),
  },
): Promise<number> {
  const { positionals, flags } = parseArgs(argv);
  const asJson = flags.has('json');

  if (flags.has('help') || positionals.length === 0) {
    io.stdout(HELP_TEXT);
    return 0;
  }

  const client = new EverestDaemonClient({ baseUrl: getStringFlag(flags, 'url') });
  const requestedDevice = getStringFlag(flags, 'device');
  const cmd = positionals[0];
  const sub = positionals[1];

  try {
    switch (cmd) {
      case 'status': {
        const health = await client.get<HealthResponse>('/api/v1/health');
        const { devices } = await client.get<{ devices: DeviceSummary[] }>('/api/v1/devices');
        if (asJson) {
          printJson(io, { endpoint: client.describeEndpoint(), health, devices });
        } else {
          io.stdout(
            `everestd v${health.version} (${health.status}${health.mockMode ? ', mock' : ''}) — ${client.describeEndpoint()}\n`,
          );
          if (devices.length === 0) {
            io.stdout('No keyboards connected.\n');
          } else {
            for (const d of devices) {
              io.stdout(
                `• ${d.displayName} [${d.id}] fw=${d.firmwareVersion} profile=${d.activeProfile.slotIndex}:"${d.activeProfile.name}"\n`,
              );
            }
          }
        }
        return 0;
      }

      case 'doctor': {
        const { checks } = await client.get<{ checks: DoctorCheck[] }>('/api/v1/doctor');
        if (asJson) {
          printJson(io, { checks });
        } else {
          for (const c of checks) {
            const tag = c.status === 'ok' ? '[OK]  ' : c.status === 'warn' ? '[WARN]' : '[FAIL]';
            io.stdout(`${tag} ${c.label}: ${c.detail}\n`);
            if (c.fix !== undefined) {
              io.stdout(`       fix: ${c.fix}\n`);
            }
          }
        }
        return checks.some((c) => c.status === 'error') ? 1 : 0;
      }

      case 'profile': {
        const device = await resolveTargetDevice(client, requestedDevice);
        const enc = encodeURIComponent(device.id);
        if (sub === 'list') {
          const { profiles } = await client.get<{ profiles: ProfileRow[] }>(
            `/api/v1/devices/${enc}/profiles`,
          );
          if (asJson) {
            printJson(io, { deviceId: device.id, profiles });
          } else {
            for (const p of profiles) {
              io.stdout(`${p.isActive ? '*' : ' '} Slot ${p.slotIndex}: ${p.name} (id=${p.id})\n`);
            }
          }
          return 0;
        }
        if (sub === 'switch') {
          const slot = parseIntStrict(positionals[2], 'profile slot', 0, 4);
          const updated = await client.post<ProfileRow>(
            `/api/v1/devices/${enc}/profiles/${slot}/activate`,
          );
          if (asJson) {
            printJson(io, updated);
          } else {
            io.stdout(
              `Switched ${device.displayName} to slot ${updated.slotIndex}: ${updated.name}\n`,
            );
          }
          return 0;
        }
        if (sub === 'export') {
          const payload = await client.get(`/api/v1/devices/${enc}/export`);
          const targetFile = positionals[2];
          if (targetFile !== undefined) {
            fs.writeFileSync(targetFile, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
            if (asJson) {
              printJson(io, { exported: true, path: targetFile });
            } else {
              io.stdout(`Exported active profile to ${targetFile}\n`);
            }
          } else {
            printJson(io, payload);
          }
          return 0;
        }
        if (sub === 'import') {
          const sourceFile = positionals[2];
          if (sourceFile === undefined) {
            throw new Error('Usage: everest-ctl profile import <file.json>');
          }
          const raw = JSON.parse(fs.readFileSync(sourceFile, 'utf8')) as {
            lighting?: unknown[];
            keyBindings?: unknown[];
            profile?: { name?: string };
          };
          if (Array.isArray(raw.lighting)) {
            for (const fx of raw.lighting) {
              if (fx !== null && typeof fx === 'object' && 'effectIndex' in fx) {
                await client.put(`/api/v1/devices/${enc}/lighting`, fx);
              }
            }
          }
          if (Array.isArray(raw.keyBindings)) {
            for (const kb of raw.keyBindings) {
              if (kb !== null && typeof kb === 'object' && 'dllKeyId' in kb) {
                await client.put(`/api/v1/devices/${enc}/keybindings`, kb);
              }
            }
          }
          if (asJson) {
            printJson(io, {
              imported: true,
              lightingCount: raw.lighting?.length ?? 0,
              keyBindingCount: raw.keyBindings?.length ?? 0,
            });
          } else {
            io.stdout(
              `Imported ${raw.lighting?.length ?? 0} lighting effects and ${raw.keyBindings?.length ?? 0} key bindings from ${sourceFile}\n`,
            );
          }
          return 0;
        }
        throw new Error(`Unknown profile subcommand: ${sub ?? '(missing)'}`);
      }

      case 'lighting': {
        if (sub !== 'set') {
          throw new Error(
            `Unknown lighting subcommand: ${sub ?? '(missing)'}. Use: lighting set <effect>`,
          );
        }
        const effectRaw = positionals[2];
        if (effectRaw === undefined) {
          throw new Error(
            'Usage: everest-ctl lighting set <effect> [--color #hex] [--brightness 0-100] [--speed 0-100]',
          );
        }
        const effectIndex = EFFECT_NAME_TO_INDEX[effectRaw.trim().toLowerCase()];
        if (effectIndex === undefined) {
          throw new Error(
            `Unknown effect "${effectRaw}". Valid: static, wave, tornado, breathing, reactive, matrix, custom, yeti, off`,
          );
        }
        const device = await resolveTargetDevice(client, requestedDevice);
        const enc = encodeURIComponent(device.id);
        const c1 = parseColorFlag(getStringFlag(flags, 'color'), { r: 0, g: 68, b: 255 });
        const c2 = parseColorFlag(getStringFlag(flags, 'color2'), { r: 0, g: 148, b: 242 });
        const c3 = parseColorFlag(getStringFlag(flags, 'color3'), { r: 239, g: 191, b: 23 });
        const brightness = clampInt(
          parseIntStrict(getStringFlag(flags, 'brightness') ?? '100', 'brightness', 0, 100),
          0,
          100,
        );
        const speed = clampInt(
          parseIntStrict(getStringFlag(flags, 'speed') ?? '50', 'speed', 0, 100),
          0,
          100,
        );
        const direction = parseIntStrict(
          getStringFlag(flags, 'direction') ?? '3',
          'direction',
          0,
          7,
        );
        const colorType = parseIntStrict(
          getStringFlag(flags, 'color-type') ?? '0',
          'color-type',
          0,
          2,
        );

        const body = {
          effectIndex,
          colorType,
          speed,
          brightness,
          direction,
          colors: [c1, c2, c3],
          syncAcrossProfiles: flags.has('sync-profiles'),
          syncAcrossDevices: flags.has('sync-devices'),
        };
        const result = await client.put(`/api/v1/devices/${enc}/lighting`, body);
        if (asJson) {
          printJson(io, result);
        } else {
          io.stdout(
            `Set ${device.displayName} lighting to ${EFFECT_NAMES[effectIndex]} (${formatHexColor(c1)}, brightness ${brightness}%, speed ${speed}%)\n`,
          );
        }
        return 0;
      }

      case 'custom-rgb': {
        const device = await resolveTargetDevice(client, requestedDevice);
        const enc = encodeURIComponent(device.id);
        const brightness = parseIntStrict(
          getStringFlag(flags, 'brightness') ?? '100',
          'brightness',
          0,
          100,
        );

        if (sub === 'set') {
          const idx = parseIntStrict(positionals[2], 'matrix index', 0, 191);
          const colorRaw = positionals[3];
          if (colorRaw === undefined) {
            throw new Error('Usage: everest-ctl custom-rgb set <matrixIndex 0-191> <#rrggbb>');
          }
          const color = parseHexColor(colorRaw);
          const res = await client.put(`/api/v1/devices/${enc}/lighting/custom`, {
            brightness,
            entries: [{ matrixIndex: idx, color }],
          });
          if (asJson) {
            printJson(io, res);
          } else {
            io.stdout(`Set LED ${idx} on ${device.displayName} to ${formatHexColor(color)}\n`);
          }
          return 0;
        }
        if (sub === 'fill') {
          const colorRaw = positionals[2];
          if (colorRaw === undefined) {
            throw new Error('Usage: everest-ctl custom-rgb fill <#rrggbb>');
          }
          const color = parseHexColor(colorRaw);
          const count = Math.min(device.capabilities.ledCount, 192);
          const entries = Array.from({ length: count }, (_, matrixIndex) => ({
            matrixIndex,
            color,
          }));
          const res = await client.put(`/api/v1/devices/${enc}/lighting/custom`, {
            brightness,
            entries,
          });
          if (asJson) {
            printJson(io, res);
          } else {
            io.stdout(
              `Filled ${count} LEDs on ${device.displayName} with ${formatHexColor(color)}\n`,
            );
          }
          return 0;
        }
        throw new Error(`Unknown custom-rgb subcommand: ${sub ?? '(missing)'}`);
      }

      case 'dial': {
        const device = await resolveTargetDevice(client, requestedDevice);
        const enc = encodeURIComponent(device.id);
        const current = await client.get<DisplayDialConfig>(`/api/v1/devices/${enc}/dial`);
        let next = current;

        if (sub === 'mode') {
          const mode = positionals[2]?.toLowerCase();
          const enabled = parseOnOff(positionals[3], `dial mode ${mode ?? ''}`);
          const modeFieldMap: Record<string, keyof DisplayDialConfig> = {
            clock: 'enableClock',
            profile: 'enableProfile',
            volume: 'enableVolume',
            brightness: 'enableBrightness',
            lighting: 'enableLightingMode',
            'pc-info': 'enablePcInfo',
            apm: 'enableApmCounter',
            eq: 'enableEq',
            custom: 'enableCustomMode',
          };
          const field = mode !== undefined ? modeFieldMap[mode] : undefined;
          if (field === undefined) {
            throw new Error(
              `Unknown dial mode "${mode ?? ''}". Valid: ${Object.keys(modeFieldMap).join(', ')}`,
            );
          }
          next = { ...current, [field]: enabled };
        } else if (sub === 'clock-format') {
          const fmt = positionals[2];
          if (fmt !== '12' && fmt !== '24') {
            throw new Error('Usage: everest-ctl dial clock-format <12|24> [digital|analog]');
          }
          const styleArg = positionals[3]?.toLowerCase();
          if (styleArg !== undefined && styleArg !== 'digital' && styleArg !== 'analog') {
            throw new Error(`Clock style must be "digital" or "analog", got "${styleArg}"`);
          }
          next = {
            ...current,
            clock24Hour: fmt === '24',
            clockStyle:
              styleArg === 'analog'
                ? 'analog'
                : styleArg === 'digital'
                  ? 'digital'
                  : current.clockStyle,
          };
        } else {
          throw new Error(`Unknown dial subcommand: ${sub ?? '(missing)'}`);
        }

        const updated = await client.put<DisplayDialConfig>(`/api/v1/devices/${enc}/dial`, next);
        if (asJson) {
          printJson(io, updated);
        } else {
          io.stdout(`Updated Display Dial configuration on ${device.displayName}\n`);
        }
        return 0;
      }

      case 'game-mode': {
        const device = await resolveTargetDevice(client, requestedDevice);
        const enc = encodeURIComponent(device.id);
        const enabled = parseOnOff(sub, 'game-mode');
        const prev = device.activeProfile.gameMode;
        const gameMode: GameModeConfig = {
          enabled,
          disableWin: flags.has('disable-win')
            ? parseOnOff(getStringFlag(flags, 'disable-win'), '--disable-win')
            : prev.disableWin,
          disableAltTab: flags.has('disable-alt-tab')
            ? parseOnOff(getStringFlag(flags, 'disable-alt-tab'), '--disable-alt-tab')
            : prev.disableAltTab,
          disableAltF4: flags.has('disable-alt-f4')
            ? parseOnOff(getStringFlag(flags, 'disable-alt-f4'), '--disable-alt-f4')
            : prev.disableAltF4,
          disableShiftTab: flags.has('disable-shift-tab')
            ? parseOnOff(getStringFlag(flags, 'disable-shift-tab'), '--disable-shift-tab')
            : prev.disableShiftTab,
        };
        const updated = await client.patch(
          `/api/v1/devices/${enc}/profiles/${device.activeProfile.id}`,
          { gameMode },
        );
        if (asJson) {
          printJson(io, updated);
        } else {
          io.stdout(`Game Mode ${enabled ? 'enabled' : 'disabled'} on ${device.displayName}\n`);
        }
        return 0;
      }

      case 'flash': {
        const device = await resolveTargetDevice(client, requestedDevice);
        const enc = encodeURIComponent(device.id);
        if (sub !== 'save' && sub !== 'reset') {
          throw new Error(
            `Unknown flash subcommand: ${sub ?? '(missing)'}. Use: flash save | flash reset`,
          );
        }
        const res = await client.post(`/api/v1/devices/${enc}/flash/${sub}`);
        if (asJson) {
          printJson(io, res);
        } else {
          io.stdout(`Flash ${sub} completed on ${device.displayName}\n`);
        }
        return 0;
      }

      case 'import-windows-db': {
        const dbPath = sub;
        if (dbPath === undefined) {
          throw new Error('Usage: everest-ctl import-windows-db <path/to/BaseCamp.db>');
        }
        const summary = await client.post('/api/v1/import/windows-db', { sourcePath: dbPath });
        if (asJson) {
          printJson(io, summary);
        } else {
          io.stdout(`Imported legacy Windows BaseCamp.db: ${JSON.stringify(summary)}\n`);
        }
        return 0;
      }

      default:
        throw new Error(`Unknown command: ${cmd ?? ''}. Run "everest-ctl --help" for usage.`);
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (asJson) {
      io.stderr(`${JSON.stringify({ error: message })}\n`);
    } else {
      io.stderr(`error: ${message}\n`);
    }
    return 1;
  }
}
