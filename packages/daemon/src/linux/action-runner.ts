/**
 * Safe Linux desktop action executor for software-backed keybindings.
 *
 * Security invariants:
 * - Never invokes a shell (`shell: false` always).
 * - URL actions strictly allow `http:` and `https:` schemes only.
 * - Detached child processes inherit clean desktop environment variables.
 */

import { spawn } from 'node:child_process';
import type { KeyBindingAction, OsCommandType } from '@everest-linux/protocol';

/** Validate an external URL strictly against `http:` / `https:` schemes. */
export function validateSafeUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked unsafe URL scheme: ${parsed.protocol}`);
  }
  return parsed;
}

function spawnDetached(command: string, args: readonly string[]): void {
  const child = spawn(command, [...args], {
    detached: true,
    stdio: 'ignore',
    shell: false,
  });
  child.unref();
}

const OS_COMMAND_MAP: Readonly<Record<OsCommandType, readonly [string, ...string[]]>> = {
  lock: ['loginctl', 'lock-session'],
  suspend: ['systemctl', 'suspend'],
  'volume-up': ['wpctl', 'set-volume', '-l', '1.0', '@DEFAULT_AUDIO_SINK@', '5%+'],
  'volume-down': ['wpctl', 'set-volume', '@DEFAULT_AUDIO_SINK@', '5%-'],
  mute: ['wpctl', 'set-mute', '@DEFAULT_AUDIO_SINK@', 'toggle'],
  'media-play-pause': ['playerctl', 'play-pause'],
  'media-next': ['playerctl', 'next'],
  'media-prev': ['playerctl', 'previous'],
  'media-stop': ['playerctl', 'stop'],
  terminal: ['x-terminal-emulator'],
  files: ['xdg-open', process.env['HOME'] ?? '/'],
  calculator: ['gnome-calculator'],
  screenshot: ['gnome-screenshot', '-i'],
};

/** Execute a validated software keybinding action on Linux. */
export function executeKeyAction(action: KeyBindingAction): void {
  switch (action.type) {
    case 'open-url': {
      const safe = validateSafeUrl(action.url);
      if (process.platform === 'linux') {
        spawnDetached('xdg-open', [safe.toString()]);
      }
      return;
    }
    case 'open-folder': {
      if (action.path.includes('\0')) {
        throw new Error('Folder path contains null byte');
      }
      if (process.platform === 'linux') {
        spawnDetached('xdg-open', [action.path]);
      }
      return;
    }
    case 'run-program': {
      if (action.executable.trim() === '' || action.executable.includes('\0')) {
        throw new Error('Invalid executable path');
      }
      if (process.platform === 'linux') {
        spawnDetached(action.executable, action.args ?? []);
      }
      return;
    }
    case 'os-command': {
      const spec = OS_COMMAND_MAP[action.command] as readonly [string, ...string[]] | undefined;
      if (process.platform === 'linux' && spec !== undefined) {
        const [cmd, ...args] = spec;
        spawnDetached(cmd, args);
      }
      return;
    }
    default:
      return;
  }
}
