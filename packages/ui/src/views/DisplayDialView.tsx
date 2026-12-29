import type React from 'react';
import { Clock, Disc3, Image as ImageIcon, Trash2 } from 'lucide-react';
import {
  encodeRgbaToRgb565,
  EV_MAX_DISPLAY_KEY_SIZE,
  formatHexColor,
  parseHexColor,
  type DisplayDialConfig,
} from '@everest-linux/protocol';
import { useEverestStore } from '../stores/useEverestStore';

export const DisplayDialView: React.FC = () => {
  const { dialConfig, displayKeys, telemetry, updateDial, updateDisplayKey } = useEverestStore();

  const toggle = (field: keyof DisplayDialConfig): void => {
    const val = dialConfig[field];
    if (typeof val === 'boolean') {
      void updateDial({ ...dialConfig, [field]: !val });
    }
  };

  const now = new Date();
  const timeText = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: !dialConfig.clock24Hour,
  });

  const handleUploadIcon = (slot: number, file: File | undefined): void => {
    if (file === undefined) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const dataUrl = reader.result;
      const label = file.name.slice(0, 16);
      const img = new Image();
      img.onload = () => {
        const size = EV_MAX_DISPLAY_KEY_SIZE;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (ctx === null) {
          void updateDisplayKey(slot, dataUrl, label);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const rgba = ctx.getImageData(0, 0, size, size).data;
        const rgb565 = encodeRgbaToRgb565(
          new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength),
          size,
          size,
        );
        let binary = '';
        for (const byte of rgb565) {
          binary += String.fromCharCode(byte);
        }
        void updateDisplayKey(slot, dataUrl, label, btoa(binary));
      };
      img.onerror = () => {
        void updateDisplayKey(slot, dataUrl, label);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const accentHex = formatHexColor(dialConfig.accentColor);

  return (
    <>
      <div className="view-header">
        <div>
          <h1 className="view-title">Display Dial &amp; OLED Keys</h1>
          <p className="view-subtitle">
            Everest Max Media Dock rotary dial widgets and 4 detachable Numpad 72×72 OLED display
            keys.
          </p>
        </div>
      </div>

      <div className="grid-split">
        <div className="panel">
          <div className="panel-title">
            <Disc3 size={14} /> Enabled Dial Modes
          </div>
          {(
            [
              ['enableClock', 'Clock Widget'],
              ['enableProfile', 'Profile Switcher'],
              ['enableVolume', 'Master Volume'],
              ['enableBrightness', 'RGB Brightness'],
              ['enableLightingMode', 'Lighting Effects'],
              ['enablePcInfo', 'PC Telemetry (CPU/RAM/GPU)'],
              ['enableApmCounter', 'APM Counter'],
              ['enableEq', 'Equalizer Visualizer'],
              ['enableCustomMode', 'Custom Image'],
            ] as const
          ).map(([field, label]) => (
            <div key={field} className="switch-row">
              <span>{label}</span>
              <button
                type="button"
                className={`switch ${dialConfig[field] ? 'on' : ''}`}
                onClick={() => toggle(field)}
                aria-label={`Toggle ${label}`}
              />
            </div>
          ))}

          <div
            style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}
          >
            <div className="panel-title">
              <Clock size={13} /> Clock &amp; Power
            </div>
            <div className="row wrap" style={{ marginBottom: 10 }}>
              <button
                type="button"
                className={`btn-chip ${dialConfig.clock24Hour ? 'active' : ''}`}
                onClick={() => void updateDial({ ...dialConfig, clock24Hour: true })}
              >
                24-Hour
              </button>
              <button
                type="button"
                className={`btn-chip ${!dialConfig.clock24Hour ? 'active' : ''}`}
                onClick={() => void updateDial({ ...dialConfig, clock24Hour: false })}
              >
                12-Hour
              </button>
              <button
                type="button"
                className={`btn-chip ${dialConfig.clockStyle === 'digital' ? 'active' : ''}`}
                onClick={() => void updateDial({ ...dialConfig, clockStyle: 'digital' })}
              >
                Digital
              </button>
              <button
                type="button"
                className={`btn-chip ${dialConfig.clockStyle === 'analog' ? 'active' : ''}`}
                onClick={() => void updateDial({ ...dialConfig, clockStyle: 'analog' })}
              >
                Analog
              </button>
            </div>
            <div className="switch-row">
              <span>Enable Screensaver</span>
              <button
                type="button"
                className={`switch ${dialConfig.enableScreensaver ? 'on' : ''}`}
                onClick={() => toggle('enableScreensaver')}
              />
            </div>
            <div className="row-between" style={{ marginTop: 8 }}>
              <span className="muted">Dial Accent Color</span>
              <input
                type="color"
                value={accentHex}
                onChange={(e) =>
                  void updateDial({ ...dialConfig, accentColor: parseHexColor(e.target.value) })
                }
              />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            className="panel"
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}
          >
            <div className="panel-title">Live Dial Preview</div>
            <div
              style={{
                width: 196,
                height: 196,
                borderRadius: '50%',
                background: 'radial-gradient(circle at 35% 30%, #1a242c, #080c10)',
                border: `4px solid ${accentHex}`,
                boxShadow: `0 0 28px ${accentHex}44, inset 0 0 22px #000`,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
              }}
            >
              <div style={{ fontSize: 10, color: accentHex, letterSpacing: '0.16em' }}>
                EVEREST MAX
              </div>
              <div style={{ fontFamily: 'var(--font-display)', fontSize: 34, lineHeight: 1 }}>
                {timeText}
              </div>
              <div className="muted" style={{ fontSize: 10 }}>
                CPU {telemetry?.cpuPercent ?? 0}% · RAM {telemetry?.ramPercent ?? 0}%
              </div>
              <div className="muted" style={{ fontSize: 10 }}>
                {dialConfig.clockStyle.toUpperCase()} · {dialConfig.brightness}% BRI
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-title">
              <ImageIcon size={13} /> 4× Numpad OLED Keys (72×72)
            </div>
            <div className="grid-2">
              {[0, 1, 2, 3].map((slot) => {
                const icon = displayKeys.find((k) => k.slot === slot);
                return (
                  <div
                    key={slot}
                    className="stat-card"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <div
                      style={{
                        width: 64,
                        height: 64,
                        borderRadius: 8,
                        border: '1px solid var(--border-strong)',
                        background: '#0a0f14',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        overflow: 'hidden',
                      }}
                    >
                      {icon?.dataUrl ? (
                        <img
                          src={icon.dataUrl}
                          alt={`Display Key ${slot + 1}`}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <span className="muted mono">D{slot + 1}</span>
                      )}
                    </div>
                    <div className="row">
                      <label className="btn-chip" style={{ cursor: 'pointer' }}>
                        Upload
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          style={{ display: 'none' }}
                          onChange={(e) => handleUploadIcon(slot, e.target.files?.[0])}
                        />
                      </label>
                      {icon?.dataUrl && (
                        <button
                          type="button"
                          className="btn-chip"
                          onClick={() => void updateDisplayKey(slot, null, `D${slot + 1}`)}
                          title="Clear OLED icon"
                        >
                          <Trash2 size={11} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
