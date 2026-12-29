import type React from 'react';
import { useState } from 'react';
import { AlertTriangle, RotateCcw, Shield } from 'lucide-react';
import type { GameModeConfig, KeyboardLayoutCode, NumpadSide } from '@everest-linux/protocol';
import { api } from '../lib/api';
import { useEverestStore } from '../stores/useEverestStore';

const LAYOUTS: readonly KeyboardLayoutCode[] = ['US', 'DE', 'UK', 'NO', 'FR', 'ES', 'IT'];

export const KeyboardSettingsView: React.FC = () => {
  const { devices, selectedDeviceId, refreshDeviceState, notify } = useEverestStore();
  const [confirmReset, setConfirmReset] = useState<'flash' | 'keys' | 'effects' | null>(null);

  const device = devices.find((d) => d.id === selectedDeviceId) ?? null;
  const profile = device?.activeProfile ?? null;

  const updateGameMode = async (patch: Partial<GameModeConfig>): Promise<void> => {
    if (device === null || profile === null) return;
    try {
      await api.updateProfile(device.id, profile.id, {
        gameMode: { ...profile.gameMode, ...patch },
      });
      await refreshDeviceState(device.id);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to update Game Mode', 'error');
    }
  };

  const updateLayout = async (layout: KeyboardLayoutCode): Promise<void> => {
    if (device === null || profile === null) return;
    try {
      await api.updateProfile(device.id, profile.id, { layout });
      await refreshDeviceState(device.id);
      notify(`Switched physical layout preview to ${layout}`);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to update layout', 'error');
    }
  };

  const updateNumpadSide = async (numpadSide: NumpadSide): Promise<void> => {
    if (device === null || profile === null) return;
    try {
      await api.updateProfile(device.id, profile.id, { numpadSide });
      await refreshDeviceState(device.id);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to update numpad side', 'error');
    }
  };

  const executeReset = async (): Promise<void> => {
    if (device === null || confirmReset === null) return;
    const mode = confirmReset;
    setConfirmReset(null);
    try {
      if (mode === 'flash') await api.flashReset(device.id);
      else if (mode === 'keys') await api.flashResetKeys(device.id);
      else await api.flashResetEffects(device.id);
      await refreshDeviceState(device.id);
      notify(`Completed hardware ${mode} reset`);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Reset failed', 'error');
    }
  };

  return (
    <>
      <div className="view-header">
        <div>
          <h1 className="view-title">Keyboard Settings</h1>
          <p className="view-subtitle">
            Physical keymap layout, Game Mode locks, and safe onboard MCU resets (no raw firmware
            flashing).
          </p>
        </div>
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="panel-title">
            <Shield size={14} /> Game Mode
          </div>
          <div className="switch-row">
            <span>Enable Game Mode</span>
            <button
              type="button"
              className={`switch ${profile?.gameMode.enabled ? 'on' : ''}`}
              onClick={() =>
                void updateGameMode({ enabled: !(profile?.gameMode.enabled ?? false) })
              }
            />
          </div>
          <div className="switch-row">
            <span>Disable Super / Win Key</span>
            <button
              type="button"
              className={`switch ${profile?.gameMode.disableWin ? 'on' : ''}`}
              onClick={() =>
                void updateGameMode({ disableWin: !(profile?.gameMode.disableWin ?? false) })
              }
            />
          </div>
          <div className="switch-row">
            <span>Disable Alt + Tab</span>
            <button
              type="button"
              className={`switch ${profile?.gameMode.disableAltTab ? 'on' : ''}`}
              onClick={() =>
                void updateGameMode({ disableAltTab: !(profile?.gameMode.disableAltTab ?? false) })
              }
            />
          </div>
          <div className="switch-row">
            <span>Disable Alt + F4</span>
            <button
              type="button"
              className={`switch ${profile?.gameMode.disableAltF4 ? 'on' : ''}`}
              onClick={() =>
                void updateGameMode({ disableAltF4: !(profile?.gameMode.disableAltF4 ?? false) })
              }
            />
          </div>
          <div className="switch-row">
            <span>Disable Shift + Tab</span>
            <button
              type="button"
              className={`switch ${profile?.gameMode.disableShiftTab ? 'on' : ''}`}
              onClick={() =>
                void updateGameMode({
                  disableShiftTab: !(profile?.gameMode.disableShiftTab ?? false),
                })
              }
            />
          </div>
        </div>

        <div className="panel">
          <div className="panel-title">Physical Layout</div>
          <div className="muted" style={{ marginBottom: 8 }}>
            Keycap Region
          </div>
          <div className="row wrap" style={{ marginBottom: 16 }}>
            {LAYOUTS.map((code) => (
              <button
                key={code}
                type="button"
                className={`btn-chip ${profile?.layout === code ? 'active' : ''}`}
                onClick={() => void updateLayout(code)}
              >
                {code}
              </button>
            ))}
          </div>

          {device?.capabilities.hasDetachableNumpad && (
            <>
              <div className="muted" style={{ marginBottom: 8 }}>
                Detachable Numpad Position
              </div>
              <div className="row wrap">
                {(['left', 'right', 'none'] as NumpadSide[]).map((side) => (
                  <button
                    key={side}
                    type="button"
                    className={`btn-chip ${profile?.numpadSide === side ? 'active' : ''}`}
                    onClick={() => void updateNumpadSide(side)}
                  >
                    {side.toUpperCase()}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-title">
          <RotateCcw size={14} /> Onboard Memory Maintenance
        </div>
        <div className="row wrap">
          <button type="button" className="btn" onClick={() => setConfirmReset('keys')}>
            Reset Keybindings
          </button>
          <button type="button" className="btn" onClick={() => setConfirmReset('effects')}>
            Reset Lighting Effects
          </button>
          <button type="button" className="btn btn-danger" onClick={() => setConfirmReset('flash')}>
            Factory Reset Active Profile
          </button>
        </div>
        <div className="muted" style={{ fontSize: 11, marginTop: 10 }}>
          Raw MCU bootloader firmware flashing is intentionally omitted from everest-linux to
          prevent bricking keyboards.
        </div>
      </div>

      {confirmReset !== null && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="row" style={{ marginBottom: 8 }}>
              <AlertTriangle size={18} color="#efbf17" />
              <strong style={{ fontSize: 15 }}>Confirm Hardware Reset</strong>
            </div>
            <p className="muted" style={{ margin: '0 0 16px' }}>
              Are you sure you want to reset <strong>{confirmReset}</strong> on{' '}
              {device?.displayName ?? 'this keyboard'}?
            </p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setConfirmReset(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void executeReset()}>
                Confirm Reset
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
