import type React from 'react';
import { useState } from 'react';
import { Check, Download, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useEverestStore } from '../stores/useEverestStore';

export const ProfilesView: React.FC = () => {
  const { devices, selectedDeviceId, profiles, refreshDeviceState, notify } = useEverestStore();
  const [newName, setNewName] = useState('');
  const [newSlot, setNewSlot] = useState(1);

  const device = devices.find((d) => d.id === selectedDeviceId) ?? null;

  const handleActivate = async (slot: number): Promise<void> => {
    if (device === null) return;
    try {
      await api.activateProfile(device.id, slot);
      await refreshDeviceState(device.id);
      notify(`Switched to profile slot ${slot}`);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Switch failed', 'error');
    }
  };

  const handleCreate = async (): Promise<void> => {
    if (device === null || newName.trim() === '') return;
    try {
      await api.createProfile(device.id, {
        slotIndex: newSlot,
        name: newName.trim(),
        makeActive: false,
      });
      setNewName('');
      await refreshDeviceState(device.id);
      notify(`Created profile in slot ${newSlot}`);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Create profile failed', 'error');
    }
  };

  const handleDelete = async (id: number): Promise<void> => {
    if (device === null) return;
    try {
      await api.deleteProfile(device.id, id);
      await refreshDeviceState(device.id);
      notify('Deleted profile');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  const handleExport = async (): Promise<void> => {
    if (device === null) return;
    try {
      const data = await api.exportProfile(device.id);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `everest-${device.model}-profile.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Exported active profile JSON');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Export failed', 'error');
    }
  };

  const handleLaunchAppChange = async (id: number, launchApp: string): Promise<void> => {
    if (device === null) return;
    try {
      await api.updateProfile(device.id, id, { launchApp: launchApp.trim() || null });
      await refreshDeviceState(device.id);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  return (
    <>
      <div className="view-header">
        <div>
          <h1 className="view-title">Profiles</h1>
          <p className="view-subtitle">
            Manage up to 5 onboard MCU profile slots (0–4) with per-profile app associations.
          </p>
        </div>
        <button type="button" className="btn" onClick={() => void handleExport()}>
          <Download size={14} /> Export Active JSON
        </button>
      </div>

      <div className="panel">
        <div className="panel-title">Create / Replace Profile Slot</div>
        <div className="row">
          <select
            className="select"
            style={{ width: 110 }}
            value={newSlot}
            onChange={(e) => setNewSlot(Number(e.target.value))}
          >
            {[0, 1, 2, 3, 4].map((s) => (
              <option key={s} value={s}>
                Slot {s}
              </option>
            ))}
          </select>
          <input
            className="input"
            placeholder="Profile name (e.g. Coding, FPS Gaming)"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <button type="button" className="btn btn-primary" onClick={() => void handleCreate()}>
            <Plus size={14} /> Save
          </button>
        </div>
      </div>

      <div className="grid-2">
        {profiles.map((p) => (
          <div
            key={p.id}
            className="panel"
            style={{
              borderColor: p.isActive ? 'var(--accent-blue)' : 'var(--border-subtle)',
              boxShadow: p.isActive ? '0 0 18px rgba(0, 68, 255, 0.16)' : undefined,
            }}
          >
            <div className="row-between" style={{ marginBottom: 8 }}>
              <div>
                <div
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: 18,
                    letterSpacing: '0.04em',
                  }}
                >
                  {p.name}
                </div>
                <div className="muted" style={{ fontSize: 11 }}>
                  Slot {p.slotIndex} · Layout {p.layout} · Game Mode{' '}
                  {p.gameMode.enabled ? 'ON' : 'OFF'}
                </div>
              </div>
              {p.isActive ? (
                <span className="badge badge-ok">
                  <Check size={11} /> Active
                </span>
              ) : (
                <button
                  type="button"
                  className="btn-chip"
                  onClick={() => void handleActivate(p.slotIndex)}
                >
                  Activate
                </button>
              )}
            </div>

            <div style={{ marginBottom: 10 }}>
              <label className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>
                Linked App / Auto-Switch Executable
              </label>
              <input
                className="input mono"
                defaultValue={p.launchApp ?? ''}
                placeholder="/usr/bin/code"
                onBlur={(e) => {
                  if (e.target.value !== (p.launchApp ?? '')) {
                    void handleLaunchAppChange(p.id, e.target.value);
                  }
                }}
              />
            </div>

            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-danger"
                disabled={profiles.length <= 1}
                onClick={() => void handleDelete(p.id)}
              >
                <Trash2 size={13} /> Delete
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
};
