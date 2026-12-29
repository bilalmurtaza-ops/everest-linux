import type React from 'react';
import { useEffect, useState } from 'react';
import { Database, RefreshCw, Stethoscope } from 'lucide-react';
import { api } from '../lib/api';
import { useEverestStore } from '../stores/useEverestStore';

export const AppSettingsView: React.FC = () => {
  const { appSettings, doctorChecks, refreshDiagnostics, updateSettings, notify } =
    useEverestStore();
  const [dbPath, setDbPath] = useState('C:\\ProgramData\\Mountain Base Camp\\BaseCamp.db');
  const [importStatus, setImportStatus] = useState<string | null>(null);

  useEffect(() => {
    void refreshDiagnostics();
  }, [refreshDiagnostics]);

  const handleImport = async (): Promise<void> => {
    try {
      const summary = await api.importWindowsDb(dbPath.trim());
      setImportStatus(
        `Imported ${summary.profilesImported} profile(s), ${summary.lightingEffectsImported} lighting effect(s), ${summary.customLedsImported} custom LED(s), ${summary.keyBindingsImported} key binding(s), ${summary.macrosImported} macro(s).`,
      );
      notify('Windows BaseCamp.db import completed');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Import failed';
      setImportStatus(`Error: ${msg}`);
      notify(msg, 'error');
    }
  };

  const handleBrowse = async (): Promise<void> => {
    const picked = await window.everestDesktop?.openFileDialog([
      { name: 'SQLite Database', extensions: ['db', 'sqlite'] },
    ]);
    if (typeof picked === 'string' && picked !== '') {
      setDbPath(picked);
    }
  };

  return (
    <>
      <div className="view-header">
        <div>
          <h1 className="view-title">App Settings &amp; Diagnostics</h1>
          <p className="view-subtitle">
            Desktop integration, legacy Windows BaseCamp.db migration, and Ubuntu system health
            checks.
          </p>
        </div>
        <button type="button" className="btn" onClick={() => void refreshDiagnostics()}>
          <RefreshCw size={13} /> Run Doctor
        </button>
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="panel-title">Application Behavior</div>
          <div className="switch-row">
            <span>Start on System Boot (XDG Autostart)</span>
            <button
              type="button"
              className={`switch ${appSettings?.startOnSystemBoot ? 'on' : ''}`}
              onClick={() =>
                void updateSettings({
                  startOnSystemBoot: !(appSettings?.startOnSystemBoot ?? false),
                })
              }
            />
          </div>
          <div className="switch-row">
            <span>Start Minimized to Tray</span>
            <button
              type="button"
              className={`switch ${appSettings?.startMinimized ? 'on' : ''}`}
              onClick={() =>
                void updateSettings({ startMinimized: !(appSettings?.startMinimized ?? false) })
              }
            />
          </div>
          <div className="switch-row">
            <span>Minimize to Tray on Close</span>
            <button
              type="button"
              className={`switch ${appSettings?.minimizeToTray ? 'on' : ''}`}
              onClick={() =>
                void updateSettings({ minimizeToTray: !(appSettings?.minimizeToTray ?? true) })
              }
            />
          </div>
          <div className="switch-row">
            <span>Yeti Mode</span>
            <button
              type="button"
              className={`switch ${appSettings?.yetiModeActive ? 'on' : ''}`}
              onClick={() =>
                void updateSettings({ yetiModeActive: !(appSettings?.yetiModeActive ?? false) })
              }
            />
          </div>
        </div>

        <div className="panel">
          <div className="panel-title">
            <Database size={14} /> Import Windows BaseCamp.db (Read-Only)
          </div>
          <p className="muted" style={{ margin: '0 0 10px', fontSize: 12 }}>
            Migrate profiles, RGB presets, Custom LED maps, key bindings, and macros from an
            existing Windows Mountain Base Camp SQLite database without modifying the original file.
          </p>
          <div className="row" style={{ marginBottom: 8 }}>
            <input
              className="input mono"
              value={dbPath}
              onChange={(e) => setDbPath(e.target.value)}
              placeholder="/path/to/BaseCamp.db"
            />
            {window.everestDesktop !== undefined && (
              <button type="button" className="btn" onClick={() => void handleBrowse()}>
                Browse
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={() => void handleImport()}>
              Import
            </button>
          </div>
          {importStatus !== null && (
            <div className="muted" style={{ fontSize: 11 }}>
              {importStatus}
            </div>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-title">
          <Stethoscope size={14} /> everest-ctl Doctor Checks
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {doctorChecks.map((c) => (
            <div key={c.id} className="stat-card row-between">
              <div>
                <div style={{ fontWeight: 600 }}>
                  {c.label} — <span className="muted">{c.detail}</span>
                </div>
                {c.fix !== undefined && (
                  <div
                    className="mono"
                    style={{ fontSize: 11, color: 'var(--accent-gold)', marginTop: 2 }}
                  >
                    Fix: {c.fix}
                  </div>
                )}
              </div>
              <span
                className={`badge ${
                  c.status === 'ok' ? 'badge-ok' : c.status === 'warn' ? 'badge-warn' : 'badge-fail'
                }`}
              >
                {c.status.toUpperCase()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
};
