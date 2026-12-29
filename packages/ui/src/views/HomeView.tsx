import type React from 'react';
import { Cpu, HardDrive, Keyboard, MemoryStick, Save, ShieldCheck, Volume2 } from 'lucide-react';
import { EFFECT_NAMES } from '@everest-linux/protocol';
import { api } from '../lib/api';
import { useEverestStore } from '../stores/useEverestStore';
import { Everest60Svg } from '../components/keyboards/Everest60Svg';
import { EverestMaxSvg } from '../components/keyboards/EverestMaxSvg';

export const HomeView: React.FC = () => {
  const {
    devices,
    selectedDeviceId,
    currentEffect,
    customColors,
    liveLedFrame,
    keyBindings,
    telemetry,
    setActiveView,
    notify,
  } = useEverestStore();

  const device = devices.find((d) => d.id === selectedDeviceId) ?? devices[0] ?? null;
  const isMaxFamily = device?.capabilities.protocolFamily === 'everest-max-gspy';

  const handleSaveFlash = async (): Promise<void> => {
    if (device === null) return;
    try {
      await api.flashSave(device.id);
      notify(`Saved active profile to ${device.displayName} onboard flash`);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Flash save failed', 'error');
    }
  };

  return (
    <>
      <div className="view-header">
        <div>
          <h1 className="view-title">{device?.displayName ?? 'Mountain Everest'}</h1>
          <p className="view-subtitle">
            {device !== null
              ? `Firmware ${device.firmwareVersion} · Protocol ${device.protocolFamily} · Profile "${device.activeProfile.name}" (Slot ${device.activeProfile.slotIndex})`
              : 'Connect a Mountain Everest keyboard or start everestd in --mock mode.'}
          </p>
        </div>
        {device !== null && (
          <div className="row">
            <span className={`badge ${device.isMock ? 'badge-warn' : 'badge-ok'}`}>
              {device.isMock ? 'Mock Device' : 'Hardware Connected'}
            </span>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleSaveFlash()}
            >
              <Save size={14} /> Save to Flash
            </button>
          </div>
        )}
      </div>

      <div className="keyboard-stage">
        {device === null ? (
          <div className="muted" style={{ textAlign: 'center', padding: 28 }}>
            <Keyboard size={40} style={{ opacity: 0.45, marginBottom: 8 }} />
            <div>No keyboard detected yet.</div>
            <div style={{ fontSize: 11, marginTop: 4 }}>
              Check Settings → Diagnostics to verify Linux udev rules and hidraw permissions.
            </div>
          </div>
        ) : isMaxFamily ? (
          <EverestMaxSvg
            effect={currentEffect}
            customColors={customColors}
            liveLedFrame={liveLedFrame}
            keyBindings={keyBindings}
            layout={device.activeProfile.layout}
            numpadSide={device.activeProfile.numpadSide}
            isMax={device.capabilities.hasDisplayDial}
            onKeyClick={() => setActiveView('keybindings')}
          />
        ) : (
          <Everest60Svg
            effect={currentEffect}
            customColors={customColors}
            liveLedFrame={liveLedFrame}
            keyBindings={keyBindings}
            layout={device.activeProfile.layout}
            onKeyClick={() => setActiveView('keybindings')}
          />
        )}
      </div>

      <div className="grid-3">
        <div
          className="panel"
          style={{ cursor: 'pointer' }}
          onClick={() => setActiveView('lighting')}
        >
          <div className="panel-title">Active Lighting</div>
          <div style={{ fontSize: 20, fontFamily: 'var(--font-display)', letterSpacing: '0.04em' }}>
            {EFFECT_NAMES[currentEffect.effectIndex]}
          </div>
          <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
            Brightness {currentEffect.brightness}% · Speed {currentEffect.speed}%
          </div>
        </div>

        <div
          className="panel"
          style={{ cursor: 'pointer' }}
          onClick={() => setActiveView('keybindings')}
        >
          <div className="panel-title">Key Remaps</div>
          <div style={{ fontSize: 20, fontFamily: 'var(--font-display)', letterSpacing: '0.04em' }}>
            {keyBindings.filter((k) => k.action.type !== 'default').length} Custom Keys
          </div>
          <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
            Game Mode: {device?.activeProfile.gameMode.enabled ? 'Enabled' : 'Disabled'}
          </div>
        </div>

        <div
          className="panel"
          style={{ cursor: 'pointer' }}
          onClick={() => setActiveView('app-settings')}
        >
          <div className="panel-title">
            <ShieldCheck size={14} color="#2ecc71" /> Open-Source Build
          </div>
          <div style={{ fontSize: 20, fontFamily: 'var(--font-display)', letterSpacing: '0.04em' }}>
            Zero Bloat
          </div>
          <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
            No telemetry · No Chroma · No raw flashing
          </div>
        </div>
      </div>

      {telemetry !== null && (
        <div className="panel">
          <div className="panel-title">
            Live Linux Telemetry (Synced to Everest Max Display Dial)
          </div>
          <div className="grid-2" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            <div className="stat-card">
              <div className="stat-label row">
                <Cpu size={12} /> CPU
              </div>
              <div className="stat-value">{telemetry.cpuPercent}%</div>
            </div>
            <div className="stat-card">
              <div className="stat-label row">
                <MemoryStick size={12} /> RAM
              </div>
              <div className="stat-value">{telemetry.ramPercent}%</div>
            </div>
            <div className="stat-card">
              <div className="stat-label row">
                <HardDrive size={12} /> Disk
              </div>
              <div className="stat-value">{telemetry.diskPercent}%</div>
            </div>
            <div className="stat-card">
              <div className="stat-label row">
                <Volume2 size={12} /> Master Volume
              </div>
              <div className="stat-value">{telemetry.muted ? 'MUTED' : `${telemetry.volume}%`}</div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
