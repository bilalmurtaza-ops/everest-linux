import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Circle, Save, Square, Trash2 } from 'lucide-react';
import type { MacroDelayMode, MacroEvent, MacroPlaybackMode } from '@everest-linux/protocol';
import { useEverestStore } from '../stores/useEverestStore';

const SPECIAL_CODE_TO_HID: Readonly<Record<string, number>> = {
  Enter: 0x28,
  Escape: 0x29,
  Backspace: 0x2a,
  Tab: 0x2b,
  Space: 0x2c,
  Minus: 0x2d,
  Equal: 0x2e,
  BracketLeft: 0x2f,
  BracketRight: 0x30,
  Backslash: 0x31,
  Semicolon: 0x33,
  Quote: 0x34,
  Backquote: 0x35,
  Comma: 0x36,
  Period: 0x37,
  Slash: 0x38,
  CapsLock: 0x39,
  Insert: 0x49,
  Home: 0x4a,
  PageUp: 0x4b,
  Delete: 0x4c,
  End: 0x4d,
  PageDown: 0x4e,
  ArrowRight: 0x4f,
  ArrowLeft: 0x50,
  ArrowDown: 0x51,
  ArrowUp: 0x52,
  ControlLeft: 0xe0,
  ShiftLeft: 0xe1,
  AltLeft: 0xe2,
  MetaLeft: 0xe3,
  ControlRight: 0xe4,
  ShiftRight: 0xe5,
  AltRight: 0xe6,
  MetaRight: 0xe7,
};

function codeToHidUsage(code: string): number {
  if (/^Key[A-Z]$/.test(code)) {
    return 0x04 + (code.charCodeAt(3) - 65);
  }
  if (/^Digit[1-9]$/.test(code)) {
    return 0x1e + (code.charCodeAt(5) - 49);
  }
  if (code === 'Digit0') return 0x27;
  if (/^F([1-9]|1[0-2])$/.test(code)) {
    return 0x3a + (Number.parseInt(code.slice(1), 10) - 1);
  }
  return SPECIAL_CODE_TO_HID[code] ?? 0x00;
}

export const MacrosView: React.FC = () => {
  const { macros, saveMacro, removeMacro } = useEverestStore();

  const [name, setName] = useState('New Macro');
  const [recording, setRecording] = useState(false);
  const [events, setEvents] = useState<MacroEvent[]>([]);
  const [delayMode, setDelayMode] = useState<MacroDelayMode>('recorded');
  const [customDelayMs, setCustomDelayMs] = useState(50);
  const [playbackMode, setPlaybackMode] = useState<MacroPlaybackMode>('once');
  const [repeatCount, setRepeatCount] = useState(1);
  const lastTsRef = useRef<number>(0);

  useEffect(() => {
    if (!recording) return;
    lastTsRef.current = performance.now();

    const onKey =
      (down: boolean) =>
      (e: KeyboardEvent): void => {
        e.preventDefault();
        const now = performance.now();
        const delayMs = Math.min(10000, Math.round(now - lastTsRef.current));
        lastTsRef.current = now;
        setEvents((prev) => [
          ...prev.slice(-250),
          {
            hidCode: codeToHidUsage(e.code),
            actionPage: down ? 0 : 1,
            delayMs,
          },
        ]);
      };

    const downHandler = onKey(true);
    const upHandler = onKey(false);
    window.addEventListener('keydown', downHandler);
    window.addEventListener('keyup', upHandler);
    return () => {
      window.removeEventListener('keydown', downHandler);
      window.removeEventListener('keyup', upHandler);
    };
  }, [recording]);

  const handleSave = async (): Promise<void> => {
    if (name.trim() === '') return;
    setRecording(false);
    await saveMacro({
      name: name.trim(),
      recordMouse: false,
      recordKeyboard: true,
      delayMode,
      customDelayMs,
      playbackMode,
      repeatCount,
      events,
    });
    setEvents([]);
  };

  return (
    <>
      <div className="view-header">
        <div>
          <h1 className="view-title">Macros</h1>
          <p className="view-subtitle">
            Record keystroke sequences inside the app and customize delays and playback modes.
          </p>
        </div>
      </div>

      <div className="grid-split">
        <div className="panel">
          <div className="panel-title">Macro Recorder</div>
          <div className="row" style={{ marginBottom: 12 }}>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Macro name"
            />
            <button
              type="button"
              className={`btn ${recording ? 'btn-danger' : 'btn-primary'}`}
              onClick={() => setRecording((r) => !r)}
            >
              {recording ? (
                <>
                  <Square size={13} /> Stop
                </>
              ) : (
                <>
                  <Circle size={13} fill="#fff" /> Record
                </>
              )}
            </button>
            <button
              type="button"
              className="btn"
              disabled={events.length === 0}
              onClick={() => void handleSave()}
            >
              <Save size={13} /> Save
            </button>
          </div>

          <div className="grid-3" style={{ marginBottom: 12 }}>
            <div>
              <label className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>
                Delay Mode
              </label>
              <select
                className="select"
                value={delayMode}
                onChange={(e) => setDelayMode(e.target.value as MacroDelayMode)}
              >
                <option value="recorded">Recorded</option>
                <option value="fixed">Fixed (ms)</option>
                <option value="none">No Delay</option>
              </select>
            </div>
            <div>
              <label className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>
                Playback Mode
              </label>
              <select
                className="select"
                value={playbackMode}
                onChange={(e) => setPlaybackMode(e.target.value as MacroPlaybackMode)}
              >
                <option value="once">Play Once</option>
                <option value="while-held">While Held</option>
                <option value="toggle">Toggle</option>
                <option value="repeat">Repeat N Times</option>
              </select>
            </div>
            <div>
              <label className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>
                {playbackMode === 'repeat' ? 'Repeat Count' : 'Fixed Delay (ms)'}
              </label>
              <input
                className="input mono"
                type="number"
                min={playbackMode === 'repeat' ? 1 : 0}
                max={playbackMode === 'repeat' ? 255 : 5000}
                value={playbackMode === 'repeat' ? repeatCount : customDelayMs}
                onChange={(e) =>
                  playbackMode === 'repeat'
                    ? setRepeatCount(Number(e.target.value))
                    : setCustomDelayMs(Number(e.target.value))
                }
              />
            </div>
          </div>

          <div
            style={{
              minHeight: 160,
              maxHeight: 240,
              overflowY: 'auto',
              background: '#0f1418',
              border: '1px solid var(--border-subtle)',
              borderRadius: 6,
              padding: 10,
            }}
          >
            {recording && (
              <div className="badge badge-fail" style={{ marginBottom: 8 }}>
                ● Recording keystrokes — press keys now
              </div>
            )}
            {events.length === 0 ? (
              <div className="muted" style={{ fontSize: 12 }}>
                No events recorded yet. Click Record and press any key sequence.
              </div>
            ) : (
              <div className="row wrap">
                {events.map((ev, idx) => (
                  <span
                    key={`${idx}-${ev.hidCode}`}
                    className="btn-chip mono"
                    style={{ cursor: 'default' }}
                  >
                    {ev.actionPage === 0 ? '↓' : '↑'} 0x{ev.hidCode.toString(16).padStart(2, '0')} (
                    {ev.delayMs}ms)
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="panel">
          <div className="panel-title">Saved Macros ({macros.length})</div>
          {macros.length === 0 ? (
            <div className="muted">No saved macros yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {macros.map((m) => (
                <div key={m.id ?? m.name} className="stat-card row-between">
                  <div>
                    <div style={{ fontWeight: 600 }}>{m.name}</div>
                    <div className="muted" style={{ fontSize: 11 }}>
                      {m.events.length} events · {m.playbackMode} · {m.delayMode}
                    </div>
                  </div>
                  {m.id !== undefined && (
                    <button
                      type="button"
                      className="btn-chip"
                      onClick={() => void removeMacro(m.id ?? 0)}
                      title="Delete macro"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
};
