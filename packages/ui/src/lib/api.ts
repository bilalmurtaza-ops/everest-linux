/**
 * Typed REST + WebSocket client for communicating with `everestd`.
 */

import type {
  CustomLedEntry,
  DisplayDialConfig,
  EdgeBarConfig,
  GameModeConfig,
  KeyBindingAction,
  KeyboardCapabilities,
  KeyboardLayoutCode,
  KeyboardModel,
  KeyLayer,
  LightingEffectConfig,
  MacroSequence,
  NumpadSide,
  PcTelemetryData,
} from '@everest-linux/protocol';

export interface ProfileRecord {
  readonly id: number;
  readonly deviceModel: KeyboardModel;
  readonly slotIndex: number;
  readonly name: string;
  readonly isActive: boolean;
  readonly layout: KeyboardLayoutCode;
  readonly numpadSide: NumpadSide;
  readonly launchApp: string | null;
  readonly gameMode: GameModeConfig;
}

export interface LightingRecord {
  readonly profileId: number;
  readonly effectIndex: number;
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

export interface DeviceInfo {
  readonly id: string;
  readonly model: KeyboardModel;
  readonly displayName: string;
  readonly protocolFamily: string;
  readonly firmwareVersion: string;
  readonly connected: boolean;
  readonly isMock: boolean;
  readonly capabilities: KeyboardCapabilities;
  readonly activeProfile: ProfileRecord;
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

export interface AppSettingsRecord {
  readonly startOnSystemBoot: boolean;
  readonly startMinimized: boolean;
  readonly minimizeToTray: boolean;
  readonly language: string;
  readonly languageCode: string;
  readonly yetiModeActive: boolean;
  readonly defaultCustomDelayMs: number;
  readonly savedPickerColors: readonly string[];
}

export interface DoctorCheckRecord {
  readonly id: string;
  readonly label: string;
  readonly status: 'ok' | 'warn' | 'error';
  readonly detail: string;
  readonly fix?: string | undefined;
}

export interface TelemetryResponse extends PcTelemetryData {
  readonly volume: number;
  readonly muted: boolean;
}

export interface WindowsImportSummary {
  readonly sourcePath: string;
  readonly profilesImported: number;
  readonly lightingEffectsImported: number;
  readonly customLedsImported: number;
  readonly keyBindingsImported: number;
  readonly macrosImported: number;
  readonly warnings: readonly string[];
}

export interface HealthResponse {
  readonly status: string;
  readonly version: string;
  readonly mockMode: boolean;
  readonly deviceCount: number;
  readonly uptimeSeconds: number;
}

let apiBase = '';

export function setDaemonApiBase(url: string): void {
  apiBase = url.replace(/\/+$/, '');
}

export function getDaemonApiBase(): string {
  return apiBase;
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  };
  const res = await fetch(`${apiBase}${path}`, init);
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err.error !== undefined) msg = err.error;
    } catch {
      // keep status message
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const api = {
  getHealth: () => req<HealthResponse>('GET', '/api/v1/health'),
  getDoctor: () => req<{ checks: DoctorCheckRecord[] }>('GET', '/api/v1/doctor'),
  getTelemetry: () => req<TelemetryResponse>('GET', '/api/v1/telemetry'),
  getDevices: () => req<{ devices: DeviceInfo[] }>('GET', '/api/v1/devices'),

  getSettings: () => req<AppSettingsRecord>('GET', '/api/v1/settings'),
  patchSettings: (patch: Partial<AppSettingsRecord>) =>
    req<AppSettingsRecord>('PATCH', '/api/v1/settings', patch),

  getProfiles: (deviceId: string) =>
    req<{ profiles: ProfileRecord[] }>(
      'GET',
      `/api/v1/devices/${encodeURIComponent(deviceId)}/profiles`,
    ),
  createProfile: (
    deviceId: string,
    body: { slotIndex: number; name: string; makeActive: boolean },
  ) => req<ProfileRecord>('POST', `/api/v1/devices/${encodeURIComponent(deviceId)}/profiles`, body),
  activateProfile: (deviceId: string, slotIndex: number) =>
    req<ProfileRecord>(
      'POST',
      `/api/v1/devices/${encodeURIComponent(deviceId)}/profiles/${slotIndex}/activate`,
    ),
  updateProfile: (
    deviceId: string,
    profileId: number,
    patch: {
      name?: string;
      launchApp?: string | null;
      layout?: KeyboardLayoutCode;
      gameMode?: GameModeConfig;
      numpadSide?: NumpadSide;
    },
  ) =>
    req<ProfileRecord>(
      'PATCH',
      `/api/v1/devices/${encodeURIComponent(deviceId)}/profiles/${profileId}`,
      patch,
    ),
  deleteProfile: (deviceId: string, profileId: number) =>
    req<{ ok: boolean }>(
      'DELETE',
      `/api/v1/devices/${encodeURIComponent(deviceId)}/profiles/${profileId}`,
    ),
  exportProfile: (deviceId: string) =>
    req<unknown>('GET', `/api/v1/devices/${encodeURIComponent(deviceId)}/export`),

  getLighting: (deviceId: string) =>
    req<{ profileId: number; effects: LightingRecord[] }>(
      'GET',
      `/api/v1/devices/${encodeURIComponent(deviceId)}/lighting`,
    ),
  setLighting: (deviceId: string, effect: LightingEffectConfig) =>
    req<{ ok: boolean }>('PUT', `/api/v1/devices/${encodeURIComponent(deviceId)}/lighting`, effect),
  setCustomLighting: (deviceId: string, brightness: number, entries: readonly CustomLedEntry[]) =>
    req<{ ok: boolean }>('PUT', `/api/v1/devices/${encodeURIComponent(deviceId)}/lighting/custom`, {
      brightness,
      entries,
    }),
  setEdgeBar: (deviceId: string, config: EdgeBarConfig) =>
    req<{ ok: boolean }>(
      'PUT',
      `/api/v1/devices/${encodeURIComponent(deviceId)}/lighting/edge-bar`,
      config,
    ),

  getKeyBindings: (deviceId: string, layer?: KeyLayer) =>
    req<{ profileId: number; bindings: KeyBindingRecord[] }>(
      'GET',
      `/api/v1/devices/${encodeURIComponent(deviceId)}/keybindings${layer !== undefined ? `?layer=${layer}` : ''}`,
    ),
  upsertKeyBinding: (
    deviceId: string,
    payload: {
      layer: KeyLayer;
      keyId: number;
      dllKeyId: number;
      matrixIndex: number;
      keyName: string;
      action: KeyBindingAction;
      syncAcrossProfiles: boolean;
    },
  ) =>
    req<{ ok: boolean }>(
      'PUT',
      `/api/v1/devices/${encodeURIComponent(deviceId)}/keybindings`,
      payload,
    ),
  deleteKeyBinding: (deviceId: string, layer: KeyLayer, keyId: number) =>
    req<{ ok: boolean }>(
      'DELETE',
      `/api/v1/devices/${encodeURIComponent(deviceId)}/keybindings/${layer}/${keyId}`,
    ),

  getMacros: () => req<{ macros: MacroSequence[] }>('GET', '/api/v1/macros'),
  saveMacro: (macro: MacroSequence) => req<MacroSequence>('POST', '/api/v1/macros', macro),
  deleteMacro: (id: number) => req<{ ok: boolean }>('DELETE', `/api/v1/macros/${id}`),

  getDial: (deviceId: string) =>
    req<DisplayDialConfig>('GET', `/api/v1/devices/${encodeURIComponent(deviceId)}/dial`),
  saveDial: (deviceId: string, config: DisplayDialConfig) =>
    req<DisplayDialConfig>('PUT', `/api/v1/devices/${encodeURIComponent(deviceId)}/dial`, config),

  getDisplayKeys: (deviceId: string) =>
    req<{ icons: DisplayKeyIconRecord[] }>(
      'GET',
      `/api/v1/devices/${encodeURIComponent(deviceId)}/display-keys`,
    ),
  saveDisplayKey: (
    deviceId: string,
    slot: number,
    dataUrl: string | null,
    label: string,
    rgb565Base64?: string,
  ) =>
    req<{ ok: boolean }>(
      'PUT',
      `/api/v1/devices/${encodeURIComponent(deviceId)}/display-keys/${slot}`,
      {
        dataUrl,
        label,
        ...(rgb565Base64 !== undefined ? { rgb565Base64 } : {}),
      },
    ),

  flashSave: (deviceId: string) =>
    req<{ ok: boolean }>('POST', `/api/v1/devices/${encodeURIComponent(deviceId)}/flash/save`),
  flashReset: (deviceId: string) =>
    req<{ ok: boolean }>('POST', `/api/v1/devices/${encodeURIComponent(deviceId)}/flash/reset`),
  flashResetKeys: (deviceId: string) =>
    req<{ ok: boolean }>(
      'POST',
      `/api/v1/devices/${encodeURIComponent(deviceId)}/flash/reset-keys`,
    ),
  flashResetEffects: (deviceId: string) =>
    req<{ ok: boolean }>(
      'POST',
      `/api/v1/devices/${encodeURIComponent(deviceId)}/flash/reset-effects`,
    ),

  importWindowsDb: (sourcePath: string) =>
    req<WindowsImportSummary>('POST', '/api/v1/import/windows-db', { sourcePath }),
};

export function createDaemonWebSocket(
  onMessage: (msg: { type: string; [key: string]: unknown }) => void,
  onStatus?: (connected: boolean) => void,
): WebSocket {
  const base = apiBase !== '' ? new URL(apiBase) : new URL(window.location.href);
  const proto = base.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${base.host}/api/v1/ws`);
  ws.onopen = () => onStatus?.(true);
  ws.onclose = () => onStatus?.(false);
  ws.onmessage = (ev) => {
    try {
      const parsed = JSON.parse(String(ev.data)) as { type: string; [key: string]: unknown };
      onMessage(parsed);
    } catch {
      // ignore malformed frame
    }
  };
  return ws;
}
