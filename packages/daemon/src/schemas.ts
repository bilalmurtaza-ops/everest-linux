/**
 * Strict Zod schemas validating every REST & WebSocket payload accepted by everestd.
 */

import { z } from 'zod';

export const RgbColorSchema = z.object({
  r: z.number().int().min(0).max(255),
  g: z.number().int().min(0).max(255),
  b: z.number().int().min(0).max(255),
});

export const LightingEffectSchema = z.object({
  effectIndex: z.number().int().min(1).max(9),
  colorType: z.number().int().min(0).max(2).default(0),
  speed: z.number().int().min(0).max(100),
  brightness: z.number().int().min(0).max(100),
  direction: z.number().int().min(0).max(7).default(3),
  width: z.number().int().min(0).max(10).optional(),
  colors: z.tuple([RgbColorSchema, RgbColorSchema, RgbColorSchema]),
  syncAcrossProfiles: z.boolean().default(false),
  syncAcrossDevices: z.boolean().default(false),
});

export const CustomLedSchema = z.object({
  brightness: z.number().int().min(0).max(100).default(100),
  entries: z
    .array(
      z.object({
        matrixIndex: z.number().int().min(0).max(191),
        color: RgbColorSchema,
      }),
    )
    .max(192),
});

export const EdgeBarSchema = z.object({
  mode: z.enum(['follow-keyboard', 'static', 'wave', 'custom', 'off']),
  brightness: z.number().int().min(0).max(100),
  speed: z.number().int().min(0).max(100),
  direction: z.number().int().min(0).max(7),
  colors: z.array(RgbColorSchema).max(44),
});

export const GameModeSchema = z.object({
  enabled: z.boolean(),
  disableWin: z.boolean(),
  disableAltTab: z.boolean(),
  disableAltF4: z.boolean(),
  disableShiftTab: z.boolean(),
});

export const ProfileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(48).optional(),
  launchApp: z.string().max(512).nullable().optional(),
  layout: z.enum(['US', 'DE', 'UK', 'NO', 'FR', 'ES', 'IT']).optional(),
  gameMode: GameModeSchema.optional(),
  numpadSide: z.enum(['left', 'right', 'none']).optional(),
});

export const ProfileCreateSchema = z.object({
  slotIndex: z.number().int().min(0).max(4),
  name: z.string().trim().min(1).max(48),
  makeActive: z.boolean().default(false),
});

export const KeyBindingActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('default') }),
  z.object({ type: z.literal('disable') }),
  z.object({
    type: z.literal('key'),
    hidCode: z.number().int().min(0).max(255),
    label: z.string().max(64),
  }),
  z.object({
    type: z.literal('shortcut'),
    hidCode: z.number().int().min(0).max(255),
    modifierMask: z.number().int().min(0).max(255),
    label: z.string().max(64),
  }),
  z.object({
    type: z.literal('media'),
    usageCode: z.number().int().min(0).max(65535),
    label: z.string().max(64),
  }),
  z.object({
    type: z.literal('mouse'),
    buttonMask: z.number().int().min(0).max(255),
    label: z.string().max(64),
  }),
  z.object({
    type: z.literal('macro'),
    macroId: z.number().int().min(1),
    label: z.string().max(64),
  }),
  z.object({
    type: z.literal('run-program'),
    executable: z
      .string()
      .trim()
      .min(1)
      .max(512)
      .refine((s) => !s.includes('\0'), 'Null byte rejected'),
    args: z.array(z.string().max(512)).max(16).optional(),
  }),
  z.object({
    type: z.literal('open-folder'),
    path: z
      .string()
      .trim()
      .min(1)
      .max(512)
      .refine((s) => !s.includes('\0'), 'Null byte rejected'),
  }),
  z.object({
    type: z.literal('open-url'),
    url: z
      .string()
      .trim()
      .min(1)
      .max(2048)
      .refine((u) => {
        try {
          const parsed = new URL(u);
          return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          return false;
        }
      }, 'Only http:// and https:// URLs are allowed'),
  }),
  z.object({
    type: z.literal('os-command'),
    command: z.enum([
      'lock',
      'suspend',
      'volume-up',
      'volume-down',
      'mute',
      'media-play-pause',
      'media-next',
      'media-prev',
      'media-stop',
      'calculator',
      'files',
      'terminal',
      'screenshot',
    ]),
  }),
  z.object({ type: z.literal('switch-profile'), profileIndex: z.number().int().min(0).max(4) }),
]);

export const KeyBindingUpsertSchema = z.object({
  layer: z.union([z.literal(1), z.literal(3)]),
  keyId: z.number().int().min(0).max(65535),
  dllKeyId: z.number().int().min(0).max(65535),
  matrixIndex: z.number().int().min(0).max(255),
  keyName: z.string().min(1).max(32),
  action: KeyBindingActionSchema,
  syncAcrossProfiles: z.boolean().default(false),
});

export const MacroSchema = z.object({
  id: z.number().int().min(1).optional(),
  name: z.string().trim().min(1).max(64),
  recordMouse: z.boolean().default(false),
  recordKeyboard: z.boolean().default(true),
  delayMode: z.enum(['recorded', 'fixed', 'none']).default('recorded'),
  customDelayMs: z.number().int().min(0).max(10000).default(50),
  playbackMode: z.enum(['once', 'while-held', 'toggle', 'repeat']).default('once'),
  repeatCount: z.number().int().min(1).max(255).default(1),
  events: z
    .array(
      z.object({
        hidCode: z.number().int().min(0).max(255),
        actionPage: z.number().int().min(0).max(15),
        delayMs: z.number().int().min(0).max(65535),
      }),
    )
    .max(512),
});

export const DisplayDialSchema = z.object({
  enableClock: z.boolean(),
  enableProfile: z.boolean(),
  enableVolume: z.boolean(),
  enableBrightness: z.boolean(),
  enableLightingMode: z.boolean(),
  enablePcInfo: z.boolean(),
  enableApmCounter: z.boolean(),
  enableEq: z.boolean(),
  enableCustomMode: z.boolean(),
  clockStyle: z.enum(['digital', 'analog']),
  clock24Hour: z.boolean(),
  enableScreensaver: z.boolean(),
  screensaverSeconds: z.number().int().min(10).max(7200),
  enableTurnOff: z.boolean(),
  turnOffSeconds: z.number().int().min(30).max(14400),
  brightness: z.number().int().min(0).max(100),
  accentColor: RgbColorSchema,
  customImagePath: z.string().max(512).optional(),
});

export const DisplayKeyIconSchema = z.object({
  dataUrl: z.string().max(512_000).nullable(),
  label: z.string().max(32),
  rgb565Base64: z.string().max(32_768).optional(),
});

export const AppSettingsPatchSchema = z.object({
  startOnSystemBoot: z.boolean().optional(),
  startMinimized: z.boolean().optional(),
  minimizeToTray: z.boolean().optional(),
  language: z.string().max(32).optional(),
  languageCode: z.string().max(8).optional(),
  yetiModeActive: z.boolean().optional(),
  defaultCustomDelayMs: z.number().int().min(0).max(5000).optional(),
  savedPickerColors: z
    .array(z.string().regex(/^#[0-9a-fA-F]{6}$/))
    .max(16)
    .optional(),
});

export const WindowsImportSchema = z.object({
  sourcePath: z.string().trim().min(1).max(1024),
});
