/**
 * Bidirectional USB HID Usage, DOM KeyboardEvent.code, Linux evdev key code,
 * and Everest hardware key ID translation tables.
 *
 * Independent reference based on USB HID Usage Tables 1.3 and Linux input-event-codes.h.
 */

import type { OsCommandType } from '../types.js';

export interface KeyUsageEntry {
  /** USB HID Keyboard/Keypad Usage ID (Page 0x07). */
  readonly hidUsage: number;
  /** Linux `input-event-codes.h` `KEY_*` constant. */
  readonly evdevCode: number;
  /** DOM `KeyboardEvent.code`. */
  readonly domCode: string;
  /** Human-readable legend label. */
  readonly label: string;
}

export const KEY_USAGES: readonly KeyUsageEntry[] = [
  { hidUsage: 0x29, evdevCode: 1, domCode: 'Escape', label: 'Esc' },
  { hidUsage: 0x1e, evdevCode: 2, domCode: 'Digit1', label: '1' },
  { hidUsage: 0x1f, evdevCode: 3, domCode: 'Digit2', label: '2' },
  { hidUsage: 0x20, evdevCode: 4, domCode: 'Digit3', label: '3' },
  { hidUsage: 0x21, evdevCode: 5, domCode: 'Digit4', label: '4' },
  { hidUsage: 0x22, evdevCode: 6, domCode: 'Digit5', label: '5' },
  { hidUsage: 0x23, evdevCode: 7, domCode: 'Digit6', label: '6' },
  { hidUsage: 0x24, evdevCode: 8, domCode: 'Digit7', label: '7' },
  { hidUsage: 0x25, evdevCode: 9, domCode: 'Digit8', label: '8' },
  { hidUsage: 0x26, evdevCode: 10, domCode: 'Digit9', label: '9' },
  { hidUsage: 0x27, evdevCode: 11, domCode: 'Digit0', label: '0' },
  { hidUsage: 0x2d, evdevCode: 12, domCode: 'Minus', label: '-' },
  { hidUsage: 0x2e, evdevCode: 13, domCode: 'Equal', label: '=' },
  { hidUsage: 0x2a, evdevCode: 14, domCode: 'Backspace', label: 'Backspace' },
  { hidUsage: 0x2b, evdevCode: 15, domCode: 'Tab', label: 'Tab' },
  { hidUsage: 0x14, evdevCode: 16, domCode: 'KeyQ', label: 'Q' },
  { hidUsage: 0x1a, evdevCode: 17, domCode: 'KeyW', label: 'W' },
  { hidUsage: 0x08, evdevCode: 18, domCode: 'KeyE', label: 'E' },
  { hidUsage: 0x15, evdevCode: 19, domCode: 'KeyR', label: 'R' },
  { hidUsage: 0x17, evdevCode: 20, domCode: 'KeyT', label: 'T' },
  { hidUsage: 0x1c, evdevCode: 21, domCode: 'KeyY', label: 'Y' },
  { hidUsage: 0x18, evdevCode: 22, domCode: 'KeyU', label: 'U' },
  { hidUsage: 0x0c, evdevCode: 23, domCode: 'KeyI', label: 'I' },
  { hidUsage: 0x12, evdevCode: 24, domCode: 'KeyO', label: 'O' },
  { hidUsage: 0x13, evdevCode: 25, domCode: 'KeyP', label: 'P' },
  { hidUsage: 0x2f, evdevCode: 26, domCode: 'BracketLeft', label: '[' },
  { hidUsage: 0x30, evdevCode: 27, domCode: 'BracketRight', label: ']' },
  { hidUsage: 0x28, evdevCode: 28, domCode: 'Enter', label: 'Enter' },
  { hidUsage: 0xe0, evdevCode: 29, domCode: 'ControlLeft', label: 'LCtrl' },
  { hidUsage: 0x04, evdevCode: 30, domCode: 'KeyA', label: 'A' },
  { hidUsage: 0x16, evdevCode: 31, domCode: 'KeyS', label: 'S' },
  { hidUsage: 0x07, evdevCode: 32, domCode: 'KeyD', label: 'D' },
  { hidUsage: 0x09, evdevCode: 33, domCode: 'KeyF', label: 'F' },
  { hidUsage: 0x0a, evdevCode: 34, domCode: 'KeyG', label: 'G' },
  { hidUsage: 0x0b, evdevCode: 35, domCode: 'KeyH', label: 'H' },
  { hidUsage: 0x0d, evdevCode: 36, domCode: 'KeyJ', label: 'J' },
  { hidUsage: 0x0e, evdevCode: 37, domCode: 'KeyK', label: 'K' },
  { hidUsage: 0x0f, evdevCode: 38, domCode: 'KeyL', label: 'L' },
  { hidUsage: 0x33, evdevCode: 39, domCode: 'Semicolon', label: ';' },
  { hidUsage: 0x34, evdevCode: 40, domCode: 'Quote', label: "'" },
  { hidUsage: 0x35, evdevCode: 41, domCode: 'Backquote', label: '`' },
  { hidUsage: 0xe1, evdevCode: 42, domCode: 'ShiftLeft', label: 'LShift' },
  { hidUsage: 0x31, evdevCode: 43, domCode: 'Backslash', label: '\\' },
  { hidUsage: 0x1d, evdevCode: 44, domCode: 'KeyZ', label: 'Z' },
  { hidUsage: 0x1b, evdevCode: 45, domCode: 'KeyX', label: 'X' },
  { hidUsage: 0x06, evdevCode: 46, domCode: 'KeyC', label: 'C' },
  { hidUsage: 0x19, evdevCode: 47, domCode: 'KeyV', label: 'V' },
  { hidUsage: 0x05, evdevCode: 48, domCode: 'KeyB', label: 'B' },
  { hidUsage: 0x11, evdevCode: 49, domCode: 'KeyN', label: 'N' },
  { hidUsage: 0x10, evdevCode: 50, domCode: 'KeyM', label: 'M' },
  { hidUsage: 0x36, evdevCode: 51, domCode: 'Comma', label: ',' },
  { hidUsage: 0x37, evdevCode: 52, domCode: 'Period', label: '.' },
  { hidUsage: 0x38, evdevCode: 53, domCode: 'Slash', label: '/' },
  { hidUsage: 0xe5, evdevCode: 54, domCode: 'ShiftRight', label: 'RShift' },
  { hidUsage: 0xe2, evdevCode: 56, domCode: 'AltLeft', label: 'LAlt' },
  { hidUsage: 0x2c, evdevCode: 57, domCode: 'Space', label: 'Space' },
  { hidUsage: 0x39, evdevCode: 58, domCode: 'CapsLock', label: 'Caps' },
  { hidUsage: 0x3a, evdevCode: 59, domCode: 'F1', label: 'F1' },
  { hidUsage: 0x3b, evdevCode: 60, domCode: 'F2', label: 'F2' },
  { hidUsage: 0x3c, evdevCode: 61, domCode: 'F3', label: 'F3' },
  { hidUsage: 0x3d, evdevCode: 62, domCode: 'F4', label: 'F4' },
  { hidUsage: 0x3e, evdevCode: 63, domCode: 'F5', label: 'F5' },
  { hidUsage: 0x3f, evdevCode: 64, domCode: 'F6', label: 'F6' },
  { hidUsage: 0x40, evdevCode: 65, domCode: 'F7', label: 'F7' },
  { hidUsage: 0x41, evdevCode: 66, domCode: 'F8', label: 'F8' },
  { hidUsage: 0x42, evdevCode: 67, domCode: 'F9', label: 'F9' },
  { hidUsage: 0x43, evdevCode: 68, domCode: 'F10', label: 'F10' },
  { hidUsage: 0x57, evdevCode: 87, domCode: 'F11', label: 'F11' },
  { hidUsage: 0x58, evdevCode: 88, domCode: 'F12', label: 'F12' },
  { hidUsage: 0x44, evdevCode: 87, domCode: 'F11', label: 'F11' },
  { hidUsage: 0x45, evdevCode: 88, domCode: 'F12', label: 'F12' },
  { hidUsage: 0x46, evdevCode: 99, domCode: 'PrintScreen', label: 'PrtSc' },
  { hidUsage: 0x47, evdevCode: 70, domCode: 'ScrollLock', label: 'ScrLk' },
  { hidUsage: 0x48, evdevCode: 119, domCode: 'Pause', label: 'Pause' },
  { hidUsage: 0x49, evdevCode: 110, domCode: 'Insert', label: 'Ins' },
  { hidUsage: 0x4a, evdevCode: 102, domCode: 'Home', label: 'Home' },
  { hidUsage: 0x4b, evdevCode: 104, domCode: 'PageUp', label: 'PgUp' },
  { hidUsage: 0x4c, evdevCode: 111, domCode: 'Delete', label: 'Del' },
  { hidUsage: 0x4d, evdevCode: 107, domCode: 'End', label: 'End' },
  { hidUsage: 0x4e, evdevCode: 109, domCode: 'PageDown', label: 'PgDn' },
  { hidUsage: 0x4f, evdevCode: 106, domCode: 'ArrowRight', label: '→' },
  { hidUsage: 0x50, evdevCode: 105, domCode: 'ArrowLeft', label: '←' },
  { hidUsage: 0x51, evdevCode: 108, domCode: 'ArrowDown', label: '↓' },
  { hidUsage: 0x52, evdevCode: 103, domCode: 'ArrowUp', label: '↑' },
  { hidUsage: 0xe4, evdevCode: 97, domCode: 'ControlRight', label: 'RCtrl' },
  { hidUsage: 0xe6, evdevCode: 100, domCode: 'AltRight', label: 'RAlt' },
  { hidUsage: 0xe3, evdevCode: 125, domCode: 'MetaLeft', label: 'Super' },
  { hidUsage: 0xe7, evdevCode: 126, domCode: 'MetaRight', label: 'RSuper' },
  { hidUsage: 0x65, evdevCode: 127, domCode: 'ContextMenu', label: 'Menu' },
  { hidUsage: 0x64, evdevCode: 86, domCode: 'IntlBackslash', label: '<>' },
  { hidUsage: 0x32, evdevCode: 43, domCode: 'IntlHash', label: '#' },
  { hidUsage: 0x53, evdevCode: 69, domCode: 'NumLock', label: 'Num' },
  { hidUsage: 0x54, evdevCode: 98, domCode: 'NumpadDivide', label: '/' },
  { hidUsage: 0x55, evdevCode: 55, domCode: 'NumpadMultiply', label: '*' },
  { hidUsage: 0x56, evdevCode: 74, domCode: 'NumpadSubtract', label: '-' },
  { hidUsage: 0x57, evdevCode: 78, domCode: 'NumpadAdd', label: '+' },
  { hidUsage: 0x58, evdevCode: 96, domCode: 'NumpadEnter', label: 'Enter' },
  { hidUsage: 0x59, evdevCode: 79, domCode: 'Numpad1', label: '1' },
  { hidUsage: 0x5a, evdevCode: 80, domCode: 'Numpad2', label: '2' },
  { hidUsage: 0x5b, evdevCode: 81, domCode: 'Numpad3', label: '3' },
  { hidUsage: 0x5c, evdevCode: 75, domCode: 'Numpad4', label: '4' },
  { hidUsage: 0x5d, evdevCode: 76, domCode: 'Numpad5', label: '5' },
  { hidUsage: 0x5e, evdevCode: 77, domCode: 'Numpad6', label: '6' },
  { hidUsage: 0x5f, evdevCode: 71, domCode: 'Numpad7', label: '7' },
  { hidUsage: 0x60, evdevCode: 72, domCode: 'Numpad8', label: '8' },
  { hidUsage: 0x61, evdevCode: 73, domCode: 'Numpad9', label: '9' },
  { hidUsage: 0x62, evdevCode: 82, domCode: 'Numpad0', label: '0' },
  { hidUsage: 0x63, evdevCode: 83, domCode: 'NumpadDecimal', label: '.' },
];

export const HID_BY_DOM_CODE: ReadonlyMap<string, KeyUsageEntry> = new Map(
  KEY_USAGES.map((entry) => [entry.domCode, entry]),
);

export const HID_BY_USAGE: ReadonlyMap<number, KeyUsageEntry> = new Map(
  KEY_USAGES.map((entry) => [entry.hidUsage, entry]),
);

export const HID_BY_EVDEV: ReadonlyMap<number, KeyUsageEntry> = new Map(
  KEY_USAGES.map((entry) => [entry.evdevCode, entry]),
);

export interface MediaActionOption {
  readonly usageCode: number;
  readonly label: string;
}

export const MEDIA_ACTIONS: readonly MediaActionOption[] = [
  { usageCode: 0x00cd, label: 'Play / Pause' },
  { usageCode: 0x00b7, label: 'Stop' },
  { usageCode: 0x00b5, label: 'Next Track' },
  { usageCode: 0x00b6, label: 'Previous Track' },
  { usageCode: 0x00e9, label: 'Volume Up' },
  { usageCode: 0x00ea, label: 'Volume Down' },
  { usageCode: 0x00e2, label: 'Mute' },
];

export interface OsCommandOption {
  readonly id: OsCommandType;
  readonly label: string;
  readonly description: string;
}

export const OS_COMMANDS: readonly OsCommandOption[] = [
  { id: 'lock', label: 'Lock Screen', description: 'Lock active desktop session (loginctl)' },
  { id: 'suspend', label: 'Suspend', description: 'Put system to sleep (systemctl suspend)' },
  { id: 'volume-up', label: 'Volume Up', description: 'Increase default audio sink volume (+5%)' },
  {
    id: 'volume-down',
    label: 'Volume Down',
    description: 'Decrease default audio sink volume (-5%)',
  },
  { id: 'mute', label: 'Toggle Mute', description: 'Mute/unmute default audio sink' },
  {
    id: 'media-play-pause',
    label: 'Play / Pause',
    description: 'Toggle media playback (playerctl)',
  },
  { id: 'media-next', label: 'Next Track', description: 'Skip to next media track' },
  { id: 'media-prev', label: 'Previous Track', description: 'Return to previous media track' },
  { id: 'media-stop', label: 'Stop Media', description: 'Stop active media player' },
  { id: 'terminal', label: 'Launch Terminal', description: 'Open default Linux terminal' },
  { id: 'files', label: 'Open File Manager', description: 'Open home directory via xdg-open' },
  { id: 'calculator', label: 'Calculator', description: 'Open system calculator app' },
  { id: 'screenshot', label: 'Screenshot', description: 'Trigger desktop screenshot tool' },
];
