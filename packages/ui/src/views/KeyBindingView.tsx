import type React from 'react';
import { useMemo, useState } from 'react';
import { Keyboard, RotateCcw } from 'lucide-react';
import {
  HID_MODIFIERS,
  KEY_USAGES,
  type KeyBindingAction,
  type OsCommandType,
  type PhysicalKey,
} from '@everest-linux/protocol';
import { api } from '../lib/api';
import { useEverestStore } from '../stores/useEverestStore';
import { Everest60Svg } from '../components/keyboards/Everest60Svg';
import { EverestMaxSvg } from '../components/keyboards/EverestMaxSvg';

type ActionKind = KeyBindingAction['type'];

const OS_COMMANDS: readonly { id: OsCommandType; label: string }[] = [
  { id: 'volume-up', label: 'Volume Up' },
  { id: 'volume-down', label: 'Volume Down' },
  { id: 'mute', label: 'Mute Audio' },
  { id: 'media-play-pause', label: 'Play / Pause' },
  { id: 'media-next', label: 'Next Track' },
  { id: 'media-prev', label: 'Previous Track' },
  { id: 'terminal', label: 'Open Terminal' },
  { id: 'files', label: 'Open Files' },
  { id: 'calculator', label: 'Calculator' },
  { id: 'screenshot', label: 'Screenshot' },
  { id: 'lock', label: 'Lock Screen' },
  { id: 'suspend', label: 'Suspend PC' },
];

export const KeyBindingView: React.FC = () => {
  const {
    devices,
    selectedDeviceId,
    currentEffect,
    customColors,
    keyBindings,
    macros,
    activeLayer,
    setActiveLayer,
    refreshDeviceState,
    notify,
  } = useEverestStore();

  const [selectedKey, setSelectedKey] = useState<PhysicalKey | null>(null);
  const [actionType, setActionType] = useState<ActionKind>('default');
  const [remapHidCode, setRemapHidCode] = useState<number>(0x04); // A
  const [shortcutMods, setShortcutMods] = useState<number>(HID_MODIFIERS.LCTRL);
  const [shortcutCode, setShortcutCode] = useState<number>(0x06); // C
  const [textValue, setTextValue] = useState('');
  const [osCmd, setOsCmd] = useState<OsCommandType>('media-play-pause');
  const [macroId, setMacroId] = useState<number>(macros[0]?.id ?? 1);
  const [profileSlot, setProfileSlot] = useState<number>(0);

  const device = devices.find((d) => d.id === selectedDeviceId) ?? null;
  const isMaxFamily = device?.capabilities.protocolFamily === 'everest-max-gspy';

  const currentBinding = useMemo(() => {
    if (selectedKey === null) return undefined;
    return keyBindings.find((k) => k.layer === activeLayer && k.keyId === selectedKey.keyId);
  }, [selectedKey, activeLayer, keyBindings]);

  const handleSelectKey = (k: PhysicalKey): void => {
    setSelectedKey(k);
    const existing = keyBindings.find((b) => b.layer === activeLayer && b.keyId === k.keyId);
    const act = existing?.action;
    setActionType(act?.type ?? 'default');
    if (act === undefined) return;
    if (act.type === 'key') setRemapHidCode(act.hidCode);
    else if (act.type === 'shortcut') {
      setShortcutMods(act.modifierMask);
      setShortcutCode(act.hidCode);
    } else if (act.type === 'os-command') setOsCmd(act.command);
    else if (act.type === 'macro') setMacroId(act.macroId);
    else if (act.type === 'switch-profile') setProfileSlot(act.profileIndex);
    else if (act.type === 'open-url') setTextValue(act.url);
    else if (act.type === 'run-program') setTextValue(act.executable);
    else if (act.type === 'open-folder') setTextValue(act.path);
  };

  const handleApply = async (): Promise<void> => {
    if (device === null || selectedKey === null) return;
    let action: KeyBindingAction;
    switch (actionType) {
      case 'default':
        action = { type: 'default' };
        break;
      case 'disable':
        action = { type: 'disable' };
        break;
      case 'key': {
        const usage = KEY_USAGES.find((u) => u.hidUsage === remapHidCode);
        action = {
          type: 'key',
          hidCode: remapHidCode,
          label: usage?.label ?? `HID 0x${remapHidCode.toString(16)}`,
        };
        break;
      }
      case 'shortcut':
        action = {
          type: 'shortcut',
          hidCode: shortcutCode,
          modifierMask: shortcutMods,
          label: `Shortcut 0x${shortcutCode.toString(16)}`,
        };
        break;
      case 'os-command':
        action = { type: 'os-command', command: osCmd };
        break;
      case 'open-url':
        action = { type: 'open-url', url: textValue.trim() || 'https://github.com' };
        break;
      case 'run-program':
        action = { type: 'run-program', executable: textValue.trim() || 'gnome-terminal' };
        break;
      case 'open-folder':
        action = { type: 'open-folder', path: textValue.trim() || '/home' };
        break;
      case 'macro':
        action = {
          type: 'macro',
          macroId,
          label: macros.find((m) => m.id === macroId)?.name ?? `Macro ${macroId}`,
        };
        break;
      case 'switch-profile':
        action = { type: 'switch-profile', profileIndex: profileSlot };
        break;
      default:
        action = { type: 'default' };
    }

    try {
      await api.upsertKeyBinding(device.id, {
        layer: activeLayer,
        keyId: selectedKey.keyId,
        dllKeyId: selectedKey.dllKeyId,
        matrixIndex: selectedKey.matrixIndex,
        keyName: selectedKey.label,
        action,
        syncAcrossProfiles: false,
      });
      await refreshDeviceState(device.id);
      notify(`Updated ${selectedKey.label} on Layer ${activeLayer === 3 ? 'FN' : '1'}`);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to save binding', 'error');
    }
  };

  const handleResetKey = async (): Promise<void> => {
    if (device === null || selectedKey === null) return;
    try {
      await api.deleteKeyBinding(device.id, activeLayer, selectedKey.keyId);
      await refreshDeviceState(device.id);
      setActionType('default');
      notify(`Reset ${selectedKey.label} to default`);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to reset key', 'error');
    }
  };

  return (
    <>
      <div className="view-header">
        <div>
          <h1 className="view-title">Key Binding</h1>
          <p className="view-subtitle">
            Click any keycap to remap. <span style={{ color: '#0094f2' }}>● Blue</span> = Base Layer
            (L1) · <span style={{ color: '#e74c3c' }}>● Red</span> = FN Layer (L3).
          </p>
        </div>
        {device?.capabilities.hasFnLayer && (
          <div className="row">
            <button
              type="button"
              className={`btn-chip ${activeLayer === 1 ? 'active' : ''}`}
              onClick={() => setActiveLayer(1)}
            >
              Layer 1 (Base)
            </button>
            <button
              type="button"
              className={`btn-chip ${activeLayer === 3 ? 'active' : ''}`}
              onClick={() => setActiveLayer(3)}
            >
              Layer 3 (FN)
            </button>
          </div>
        )}
      </div>

      <div className="keyboard-stage">
        {device !== null && isMaxFamily ? (
          <EverestMaxSvg
            effect={currentEffect}
            customColors={customColors}
            keyBindings={keyBindings}
            activeLayer={activeLayer}
            selectedKeyId={selectedKey?.keyId ?? null}
            layout={device.activeProfile.layout}
            numpadSide={device.activeProfile.numpadSide}
            isMax={device.capabilities.hasDisplayDial}
            onKeyClick={handleSelectKey}
          />
        ) : (
          <Everest60Svg
            effect={currentEffect}
            customColors={customColors}
            keyBindings={keyBindings}
            activeLayer={activeLayer}
            selectedKeyId={selectedKey?.keyId ?? null}
            layout={device?.activeProfile.layout ?? 'US'}
            onKeyClick={handleSelectKey}
          />
        )}
      </div>

      <div className="panel">
        {selectedKey === null ? (
          <div className="row muted">
            <Keyboard size={18} /> Select a keycap above to inspect or reassign its action.
          </div>
        ) : (
          <div className="grid-split">
            <div>
              <div className="panel-title">
                Selected Key: {selectedKey.label} (HID 0x
                {selectedKey.hidUsage.toString(16).padStart(2, '0')} · Matrix{' '}
                {selectedKey.matrixIndex})
              </div>
              <div className="muted" style={{ marginBottom: 10 }}>
                Current action:{' '}
                <span className="mono">{currentBinding?.action.type ?? 'default'}</span>
              </div>

              <div className="grid-2" style={{ marginBottom: 12 }}>
                <div>
                  <label className="muted" style={{ display: 'block', marginBottom: 4 }}>
                    Action Type
                  </label>
                  <select
                    className="select"
                    value={actionType}
                    onChange={(e) => setActionType(e.target.value as ActionKind)}
                  >
                    <option value="default">Default Key</option>
                    <option value="disable">Disable Key</option>
                    <option value="key">Remap Key</option>
                    <option value="shortcut">Keyboard Shortcut</option>
                    <option value="os-command">Linux OS Command</option>
                    <option value="macro">Play Macro</option>
                    <option value="open-url">Open URL</option>
                    <option value="run-program">Run Program</option>
                    <option value="open-folder">Open Folder</option>
                    <option value="switch-profile">Switch Profile</option>
                  </select>
                </div>

                {actionType === 'key' && (
                  <div>
                    <label className="muted" style={{ display: 'block', marginBottom: 4 }}>
                      Target Key
                    </label>
                    <select
                      className="select"
                      value={remapHidCode}
                      onChange={(e) => setRemapHidCode(Number(e.target.value))}
                    >
                      {KEY_USAGES.map((u) => (
                        <option key={u.hidUsage} value={u.hidUsage}>
                          {u.label} (0x{u.hidUsage.toString(16).padStart(2, '0')})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {actionType === 'os-command' && (
                  <div>
                    <label className="muted" style={{ display: 'block', marginBottom: 4 }}>
                      Command
                    </label>
                    <select
                      className="select"
                      value={osCmd}
                      onChange={(e) => setOsCmd(e.target.value as OsCommandType)}
                    >
                      {OS_COMMANDS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {actionType === 'macro' && (
                  <div>
                    <label className="muted" style={{ display: 'block', marginBottom: 4 }}>
                      Macro
                    </label>
                    <select
                      className="select"
                      value={macroId}
                      onChange={(e) => setMacroId(Number(e.target.value))}
                    >
                      {macros.length === 0 ? (
                        <option value={1}>No macros recorded</option>
                      ) : (
                        macros.map((m) => (
                          <option key={m.id ?? m.name} value={m.id ?? 1}>
                            {m.name}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                )}

                {actionType === 'switch-profile' && (
                  <div>
                    <label className="muted" style={{ display: 'block', marginBottom: 4 }}>
                      Profile Slot
                    </label>
                    <select
                      className="select"
                      value={profileSlot}
                      onChange={(e) => setProfileSlot(Number(e.target.value))}
                    >
                      {[0, 1, 2, 3, 4].map((slot) => (
                        <option key={slot} value={slot}>
                          Slot {slot}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {(actionType === 'open-url' ||
                  actionType === 'run-program' ||
                  actionType === 'open-folder') && (
                  <div>
                    <label className="muted" style={{ display: 'block', marginBottom: 4 }}>
                      {actionType === 'open-url'
                        ? 'URL (https://...)'
                        : actionType === 'open-folder'
                          ? 'Folder Path'
                          : 'Executable Path'}
                    </label>
                    <input
                      className="input mono"
                      value={textValue}
                      onChange={(e) => setTextValue(e.target.value)}
                      placeholder={
                        actionType === 'open-url'
                          ? 'https://ubuntu.com'
                          : '/usr/bin/gnome-calculator'
                      }
                    />
                  </div>
                )}
              </div>

              {actionType === 'shortcut' && (
                <div className="row wrap" style={{ marginBottom: 12 }}>
                  {[
                    { bit: HID_MODIFIERS.LCTRL, label: 'Ctrl' },
                    { bit: HID_MODIFIERS.LSHIFT, label: 'Shift' },
                    { bit: HID_MODIFIERS.LALT, label: 'Alt' },
                    { bit: HID_MODIFIERS.LGUI, label: 'Super' },
                  ].map((m) => (
                    <button
                      key={m.label}
                      type="button"
                      className={`btn-chip ${(shortcutMods & m.bit) !== 0 ? 'active' : ''}`}
                      onClick={() => setShortcutMods((prev) => prev ^ m.bit)}
                    >
                      {m.label}
                    </button>
                  ))}
                  <input
                    className="input mono"
                    style={{ width: 96 }}
                    type="number"
                    min={0}
                    max={255}
                    value={shortcutCode}
                    onChange={(e) => setShortcutCode(Number(e.target.value))}
                    title="USB HID Usage Code (e.g. 6 = C, 25 = V)"
                  />
                </div>
              )}
            </div>

            <div className="row" style={{ justifyContent: 'flex-end', alignSelf: 'end' }}>
              <button type="button" className="btn" onClick={() => void handleResetKey()}>
                <RotateCcw size={13} /> Reset
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void handleApply()}>
                Apply Binding
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
};
