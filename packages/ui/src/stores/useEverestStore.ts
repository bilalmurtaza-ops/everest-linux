/**
 * Central Zustand store for Everest Linux UI state.
 */

import { create } from 'zustand';
import {
  EffectIndex,
  parseCssColor,
  type DisplayDialConfig,
  type EdgeBarConfig,
  type KeyLayer,
  type LightingEffectConfig,
  type MacroSequence,
  type RgbColor,
} from '@everest-linux/protocol';
import {
  api,
  createDaemonWebSocket,
  setDaemonApiBase,
  type AppSettingsRecord,
  type DeviceInfo,
  type DisplayKeyIconRecord,
  type DoctorCheckRecord,
  type HealthResponse,
  type KeyBindingRecord,
  type ProfileRecord,
  type TelemetryResponse,
} from '../lib/api';

export type ViewId =
  | 'home'
  | 'lighting'
  | 'keybindings'
  | 'dial'
  | 'profiles'
  | 'macros'
  | 'keyboard-settings'
  | 'app-settings';

export interface ToastMessage {
  readonly id: number;
  readonly text: string;
  readonly kind: 'info' | 'error';
}

const DEFAULT_EFFECT: LightingEffectConfig = {
  effectIndex: EffectIndex.Static,
  colorType: 0,
  speed: 50,
  brightness: 100,
  direction: 3,
  colors: [
    { r: 0, g: 68, b: 255 },
    { r: 0, g: 148, b: 242 },
    { r: 239, g: 191, b: 23 },
  ],
  syncAcrossProfiles: false,
  syncAcrossDevices: false,
};

const DEFAULT_DIAL: DisplayDialConfig = {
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
  screensaverSeconds: 180,
  enableTurnOff: false,
  turnOffSeconds: 600,
  brightness: 85,
  accentColor: { r: 0, g: 148, b: 242 },
};

const DEFAULT_EDGE_BAR: EdgeBarConfig = {
  mode: 'follow-keyboard',
  brightness: 100,
  speed: 50,
  direction: 3,
  colors: [{ r: 0, g: 68, b: 255 }],
};

let wsHandle: WebSocket | null = null;
let wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let wsReconnectDelayMs = 2000;
let toastSeq = 1;

export interface EverestState {
  activeView: ViewId;
  daemonOnline: boolean;
  health: HealthResponse | null;
  devices: DeviceInfo[];
  selectedDeviceId: string | null;
  profiles: ProfileRecord[];
  activeLayer: KeyLayer;
  lightingEffects: LightingEffectConfig[];
  currentEffect: LightingEffectConfig;
  customColors: Record<number, RgbColor>;
  edgeBar: EdgeBarConfig;
  keyBindings: KeyBindingRecord[];
  macros: MacroSequence[];
  dialConfig: DisplayDialConfig;
  displayKeys: DisplayKeyIconRecord[];
  appSettings: AppSettingsRecord | null;
  doctorChecks: DoctorCheckRecord[];
  telemetry: TelemetryResponse | null;
  liveLedFrame: RgbColor[];
  toast: ToastMessage | null;
  error: string | null;

  setActiveView: (view: ViewId) => void;
  setActiveLayer: (layer: KeyLayer) => void;
  selectDevice: (deviceId: string) => Promise<void>;
  notify: (text: string, kind?: 'info' | 'error') => void;
  clearToast: () => void;
  bootstrap: () => Promise<void>;
  refreshDeviceState: (deviceId: string) => Promise<void>;
  refreshDiagnostics: () => Promise<void>;
  refreshTelemetry: () => Promise<void>;
  setCurrentEffect: (effect: LightingEffectConfig, push?: boolean) => Promise<void>;
  paintCustomLeds: (matrixIndices: readonly number[], color: RgbColor) => Promise<void>;
  updateEdgeBar: (config: EdgeBarConfig) => Promise<void>;
  updateDial: (config: DisplayDialConfig) => Promise<void>;
  updateDisplayKey: (
    slot: number,
    dataUrl: string | null,
    label: string,
    rgb565Base64?: string,
  ) => Promise<void>;
  saveMacro: (macro: MacroSequence) => Promise<void>;
  removeMacro: (id: number) => Promise<void>;
  updateSettings: (patch: Partial<AppSettingsRecord>) => Promise<void>;
}

export const useEverestStore = create<EverestState>((set, get) => ({
  activeView: 'home',
  daemonOnline: false,
  health: null,
  devices: [],
  selectedDeviceId: null,
  profiles: [],
  activeLayer: 1,
  lightingEffects: [],
  currentEffect: DEFAULT_EFFECT,
  customColors: {},
  edgeBar: DEFAULT_EDGE_BAR,
  keyBindings: [],
  macros: [],
  dialConfig: DEFAULT_DIAL,
  displayKeys: [],
  appSettings: null,
  doctorChecks: [],
  telemetry: null,
  liveLedFrame: [],
  toast: null,
  error: null,

  setActiveView: (view) => set({ activeView: view }),
  setActiveLayer: (layer) => set({ activeLayer: layer }),

  notify: (text, kind = 'info') => {
    const id = toastSeq++;
    set({ toast: { id, text, kind } });
    window.setTimeout(() => {
      if (get().toast?.id === id) {
        set({ toast: null });
      }
    }, 3400);
  },

  clearToast: () => set({ toast: null }),

  bootstrap: async () => {
    try {
      if (window.everestDesktop !== undefined) {
        const daemonUrl = await window.everestDesktop.getDaemonUrl();
        if (daemonUrl) setDaemonApiBase(daemonUrl);
      }
      const [health, { devices }, appSettings, { macros }] = await Promise.all([
        api.getHealth(),
        api.getDevices(),
        api.getSettings(),
        api.getMacros(),
      ]);

      const firstId = devices[0]?.id ?? null;
      set({
        daemonOnline: true,
        health,
        devices,
        selectedDeviceId: firstId,
        appSettings,
        macros,
        error: null,
      });

      if (firstId !== null) {
        await get().refreshDeviceState(firstId);
      }
      void get().refreshTelemetry();

      const connectWs = (): void => {
        if (wsHandle !== null && wsHandle.readyState <= WebSocket.OPEN) {
          return;
        }
        wsHandle = createDaemonWebSocket(
          (msg) => {
            if (msg.type === 'device:ledFrame' && Array.isArray(msg['colors'])) {
              if (msg['deviceId'] === get().selectedDeviceId) {
                set({ liveLedFrame: msg['colors'] as RgbColor[] });
              }
            } else if (msg.type === 'device:connected' || msg.type === 'device:disconnected') {
              void api.getDevices().then(({ devices: next }) => {
                const cur = get().selectedDeviceId;
                const keep = next.some((d) => d.id === cur) ? cur : (next[0]?.id ?? null);
                set({ devices: next, selectedDeviceId: keep });
                if (keep !== null) void get().refreshDeviceState(keep);
              });
            } else if (
              msg.type === 'device:profileChanged' &&
              msg['deviceId'] === get().selectedDeviceId
            ) {
              const id = get().selectedDeviceId;
              if (id !== null) void get().refreshDeviceState(id);
            }
          },
          (online) => {
            set({ daemonOnline: online });
            if (online) {
              wsReconnectDelayMs = 2000;
              if (wsReconnectTimer !== null) {
                clearTimeout(wsReconnectTimer);
                wsReconnectTimer = null;
              }
              if (get().selectedDeviceId !== null && wsHandle?.readyState === WebSocket.OPEN) {
                wsHandle.send(
                  JSON.stringify({ type: 'subscribe:leds', deviceId: get().selectedDeviceId }),
                );
              }
            } else if (wsReconnectTimer === null) {
              const delay = wsReconnectDelayMs;
              wsReconnectDelayMs = Math.min(10_000, wsReconnectDelayMs * 1.5);
              wsReconnectTimer = setTimeout(() => {
                wsReconnectTimer = null;
                connectWs();
              }, delay);
            }
          },
        );
      };

      connectWs();
    } catch (err: unknown) {
      set({
        daemonOnline: false,
        error: err instanceof Error ? err.message : 'Unable to connect to everestd daemon',
      });
    }
  },

  selectDevice: async (deviceId) => {
    set({ selectedDeviceId: deviceId, liveLedFrame: [] });
    if (wsHandle?.readyState === WebSocket.OPEN) {
      wsHandle.send(JSON.stringify({ type: 'subscribe:leds', deviceId }));
    }
    await get().refreshDeviceState(deviceId);
  },

  refreshDeviceState: async (deviceId) => {
    try {
      const [{ profiles }, { effects }, { bindings }, dialConfig, { icons }, { devices }] =
        await Promise.all([
          api.getProfiles(deviceId),
          api.getLighting(deviceId),
          api.getKeyBindings(deviceId),
          api.getDial(deviceId),
          api.getDisplayKeys(deviceId),
          api.getDevices(),
        ]);

      const mappedEffects: LightingEffectConfig[] = effects.map((r) => ({
        effectIndex: r.effectIndex as EffectIndex,
        colorType: r.colorType,
        speed: r.speed,
        brightness: r.brightness,
        direction: r.direction,
        colors: [parseCssColor(r.color1), parseCssColor(r.color2), parseCssColor(r.color3)],
        syncAcrossProfiles: r.syncAcrossProfiles,
        syncAcrossDevices: r.syncAcrossDevices,
      }));
      const activeIdx = effects.findIndex((r) => r.isActive);
      const customMap: Record<number, RgbColor> = {};
      const customRow = effects.find((e) => e.effectIndex === EffectIndex.Custom);
      if (customRow?.customLedsJson) {
        try {
          const parsed = JSON.parse(customRow.customLedsJson) as {
            matrixIndex?: number;
            color?: RgbColor;
          }[];
          for (const item of parsed) {
            if (typeof item.matrixIndex === 'number' && item.color !== undefined) {
              customMap[item.matrixIndex] = item.color;
            }
          }
        } catch {
          // ignore invalid legacy JSON
        }
      }

      set({
        devices,
        profiles,
        lightingEffects: mappedEffects,
        currentEffect:
          (activeIdx >= 0 ? mappedEffects[activeIdx] : mappedEffects[0]) ?? DEFAULT_EFFECT,
        customColors: customMap,
        keyBindings: bindings,
        dialConfig,
        displayKeys: icons,
      });
    } catch (err: unknown) {
      get().notify(err instanceof Error ? err.message : 'Failed to load device state', 'error');
    }
  },

  refreshDiagnostics: async () => {
    try {
      const { checks } = await api.getDoctor();
      set({ doctorChecks: checks });
    } catch (err: unknown) {
      get().notify(err instanceof Error ? err.message : 'Diagnostics failed', 'error');
    }
  },

  refreshTelemetry: async () => {
    try {
      const telemetry = await api.getTelemetry();
      set({ telemetry });
    } catch {
      // non-fatal
    }
  },

  setCurrentEffect: async (effect, push = true) => {
    set({ currentEffect: effect });
    const deviceId = get().selectedDeviceId;
    if (!push || deviceId === null) return;
    try {
      await api.setLighting(deviceId, effect);
    } catch (err: unknown) {
      get().notify(err instanceof Error ? err.message : 'Failed to update lighting', 'error');
    }
  },

  paintCustomLeds: async (matrixIndices, color) => {
    const deviceId = get().selectedDeviceId;
    if (deviceId === null || matrixIndices.length === 0) return;
    const nextMap: Record<number, RgbColor> = { ...get().customColors };
    for (const idx of matrixIndices) {
      nextMap[idx] = color;
    }
    set({
      customColors: nextMap,
      currentEffect: { ...get().currentEffect, effectIndex: EffectIndex.Custom },
    });
    const entries = Object.entries(nextMap).map(([k, v]) => ({
      matrixIndex: Number.parseInt(k, 10),
      color: v,
    }));
    try {
      await api.setCustomLighting(deviceId, get().currentEffect.brightness, entries);
    } catch (err: unknown) {
      get().notify(err instanceof Error ? err.message : 'Failed to paint custom LEDs', 'error');
    }
  },

  updateEdgeBar: async (config) => {
    const deviceId = get().selectedDeviceId;
    set({ edgeBar: config });
    if (deviceId === null) return;
    try {
      await api.setEdgeBar(deviceId, config);
    } catch (err: unknown) {
      get().notify(err instanceof Error ? err.message : 'Failed to update edge bar', 'error');
    }
  },

  updateDial: async (config) => {
    const deviceId = get().selectedDeviceId;
    set({ dialConfig: config });
    if (deviceId === null) return;
    try {
      await api.saveDial(deviceId, config);
    } catch (err: unknown) {
      get().notify(err instanceof Error ? err.message : 'Failed to save dial settings', 'error');
    }
  },

  updateDisplayKey: async (slot, dataUrl, label, rgb565Base64) => {
    const deviceId = get().selectedDeviceId;
    if (deviceId === null) return;
    try {
      await api.saveDisplayKey(deviceId, slot, dataUrl, label, rgb565Base64);
      const { icons } = await api.getDisplayKeys(deviceId);
      set({ displayKeys: icons });
      get().notify(`Updated OLED Display Key D${slot + 1}`);
    } catch (err: unknown) {
      get().notify(err instanceof Error ? err.message : 'Failed to update OLED key', 'error');
    }
  },

  saveMacro: async (macro) => {
    try {
      await api.saveMacro(macro);
      const { macros } = await api.getMacros();
      set({ macros });
      get().notify(`Saved macro "${macro.name}"`);
    } catch (err: unknown) {
      get().notify(err instanceof Error ? err.message : 'Failed to save macro', 'error');
    }
  },

  removeMacro: async (id) => {
    try {
      await api.deleteMacro(id);
      const { macros } = await api.getMacros();
      set({ macros });
      get().notify('Deleted macro');
    } catch (err: unknown) {
      get().notify(err instanceof Error ? err.message : 'Failed to delete macro', 'error');
    }
  },

  updateSettings: async (patch) => {
    try {
      const next = await api.patchSettings(patch);
      set({ appSettings: next });
      if (
        window.everestDesktop !== undefined &&
        (patch.startOnSystemBoot !== undefined || patch.startMinimized !== undefined)
      ) {
        await window.everestDesktop.setAutostart(next.startOnSystemBoot, next.startMinimized);
      }
      get().notify('Settings saved');
    } catch (err: unknown) {
      get().notify(err instanceof Error ? err.message : 'Failed to save settings', 'error');
    }
  },
}));
