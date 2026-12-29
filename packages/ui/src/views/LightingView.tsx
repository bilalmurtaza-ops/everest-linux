import type React from 'react';
import { useState } from 'react';
import { Paintbrush, Save } from 'lucide-react';
import {
  ALL_EVEREST_EFFECTS,
  EFFECT_NAMES,
  EffectIndex,
  formatHexColor,
  parseCssColor,
  parseHexColor,
  type EdgeBarConfig,
  type RgbColor,
} from '@everest-linux/protocol';
import { api } from '../lib/api';
import { useEverestStore } from '../stores/useEverestStore';
import { Everest60Svg } from '../components/keyboards/Everest60Svg';
import { EverestMaxSvg } from '../components/keyboards/EverestMaxSvg';

const SWATCH_PRESETS = [
  '#0044ff',
  '#0094f2',
  '#00e5ff',
  '#2ecc71',
  '#efbf17',
  '#ff6b00',
  '#e74c3c',
  '#ffffff',
];

export const LightingView: React.FC = () => {
  const {
    devices,
    selectedDeviceId,
    currentEffect,
    customColors,
    edgeBar,
    liveLedFrame,
    setCurrentEffect,
    paintCustomLeds,
    updateEdgeBar,
    notify,
  } = useEverestStore();

  const [brushHex, setBrushHex] = useState('#0094f2');
  const device = devices.find((d) => d.id === selectedDeviceId) ?? null;
  const isMaxFamily = device?.capabilities.protocolFamily === 'everest-max-gspy';
  const isCustom = currentEffect.effectIndex === EffectIndex.Custom;

  const setColorSlot = (slot: 0 | 1 | 2, hex: string): void => {
    const rgb = parseHexColor(hex);
    const colors: [RgbColor, RgbColor, RgbColor] = [...currentEffect.colors] as [
      RgbColor,
      RgbColor,
      RgbColor,
    ];
    colors[slot] = rgb;
    void setCurrentEffect({ ...currentEffect, colors });
  };

  const handleFillAll = (): void => {
    const count = device?.capabilities.ledCount ?? 192;
    const indices = Array.from({ length: count }, (_, i) => i);
    void paintCustomLeds(indices, parseCssColor(brushHex, { r: 0, g: 148, b: 242 }));
  };

  const handleClearAll = (): void => {
    const count = device?.capabilities.ledCount ?? 192;
    const indices = Array.from({ length: count }, (_, i) => i);
    void paintCustomLeds(indices, { r: 0, g: 0, b: 0 });
  };

  const handleSaveFlash = async (): Promise<void> => {
    if (device === null) return;
    try {
      await api.flashSave(device.id);
      notify('Lighting persisted to keyboard flash');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Flash save failed', 'error');
    }
  };

  return (
    <>
      <div className="view-header">
        <div>
          <h1 className="view-title">Lighting</h1>
          <p className="view-subtitle">
            {isCustom
              ? 'Custom Mode active — click keys or drag a lasso across the keyboard to paint RGB LEDs.'
              : 'Select a hardware lighting effect, tune brightness & speed, and commit to flash.'}
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => void handleSaveFlash()}>
          <Save size={14} /> Save to Flash
        </button>
      </div>

      <div className="keyboard-stage">
        {device !== null && isMaxFamily ? (
          <EverestMaxSvg
            effect={currentEffect}
            customColors={customColors}
            liveLedFrame={liveLedFrame}
            layout={device.activeProfile.layout}
            numpadSide={device.activeProfile.numpadSide}
            isMax={device.capabilities.hasDisplayDial}
            lassoEnabled={isCustom}
            edgeBarColor={edgeBar.mode === 'static' ? (edgeBar.colors[0] ?? null) : null}
            onLassoSelect={(indices) =>
              void paintCustomLeds(indices, parseCssColor(brushHex, { r: 0, g: 148, b: 242 }))
            }
          />
        ) : (
          <Everest60Svg
            effect={currentEffect}
            customColors={customColors}
            liveLedFrame={liveLedFrame}
            layout={device?.activeProfile.layout ?? 'US'}
            lassoEnabled={isCustom}
            onLassoSelect={(indices) =>
              void paintCustomLeds(indices, parseCssColor(brushHex, { r: 0, g: 148, b: 242 }))
            }
          />
        )}
      </div>

      <div className="grid-split">
        <div className="panel">
          <div className="panel-title">Effects</div>
          <div className="row wrap" style={{ marginBottom: 14 }}>
            {ALL_EVEREST_EFFECTS.map((idx) => (
              <button
                key={idx}
                type="button"
                className={`btn-chip ${currentEffect.effectIndex === idx ? 'active' : ''}`}
                onClick={() => void setCurrentEffect({ ...currentEffect, effectIndex: idx })}
              >
                {EFFECT_NAMES[idx]}
              </button>
            ))}
          </div>

          <div className="grid-2">
            <div>
              <div className="row-between" style={{ marginBottom: 4 }}>
                <span className="muted">Brightness</span>
                <span className="mono">{currentEffect.brightness}%</span>
              </div>
              <input
                className="slider"
                type="range"
                min={0}
                max={100}
                value={currentEffect.brightness}
                onChange={(e) =>
                  void setCurrentEffect({ ...currentEffect, brightness: Number(e.target.value) })
                }
              />
            </div>

            <div>
              <div className="row-between" style={{ marginBottom: 4 }}>
                <span className="muted">Speed</span>
                <span className="mono">{currentEffect.speed}%</span>
              </div>
              <input
                className="slider"
                type="range"
                min={0}
                max={100}
                value={currentEffect.speed}
                onChange={(e) =>
                  void setCurrentEffect({ ...currentEffect, speed: Number(e.target.value) })
                }
              />
            </div>
          </div>

          <div style={{ marginTop: 14 }}>
            <div className="muted" style={{ marginBottom: 6 }}>
              Direction
            </div>
            <div className="row wrap">
              {[
                { v: 0, l: 'Left' },
                { v: 1, l: 'Right' },
                { v: 2, l: 'Up' },
                { v: 3, l: 'Down' },
                { v: 4, l: 'CW' },
                { v: 5, l: 'CCW' },
              ].map((d) => (
                <button
                  key={d.v}
                  type="button"
                  className={`btn-chip ${currentEffect.direction === d.v ? 'active' : ''}`}
                  onClick={() => void setCurrentEffect({ ...currentEffect, direction: d.v })}
                >
                  {d.l}
                </button>
              ))}
            </div>
          </div>

          {device?.capabilities.hasEdgeBar && (
            <div
              style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}
            >
              <div className="panel-title">360° RGB Edge Bar (Core / Max)</div>
              <div className="row wrap">
                {(['follow-keyboard', 'static', 'wave', 'off'] as EdgeBarConfig['mode'][]).map(
                  (mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={`btn-chip ${edgeBar.mode === mode ? 'active' : ''}`}
                      onClick={() => void updateEdgeBar({ ...edgeBar, mode })}
                    >
                      {mode}
                    </button>
                  ),
                )}
              </div>
            </div>
          )}
        </div>

        <div className="panel">
          <div className="panel-title">
            <Paintbrush size={13} /> {isCustom ? 'Custom Lasso Brush' : 'Color Slots'}
          </div>

          {isCustom ? (
            <>
              <div className="row" style={{ marginBottom: 10 }}>
                <input
                  type="color"
                  value={brushHex}
                  onChange={(e) => setBrushHex(e.target.value)}
                  style={{
                    width: 42,
                    height: 30,
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                  }}
                />
                <input
                  className="input mono"
                  value={brushHex}
                  onChange={(e) => {
                    if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) setBrushHex(e.target.value);
                    else setBrushHex(e.target.value);
                  }}
                />
              </div>
              <div className="row wrap" style={{ marginBottom: 12 }}>
                {SWATCH_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`swatch ${brushHex.toLowerCase() === hex ? 'active' : ''}`}
                    style={{ background: hex }}
                    onClick={() => setBrushHex(hex)}
                    aria-label={`Select color ${hex}`}
                  />
                ))}
              </div>
              <div className="row">
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  onClick={handleFillAll}
                >
                  Fill All
                </button>
                <button type="button" className="btn" style={{ flex: 1 }} onClick={handleClearAll}>
                  Clear All
                </button>
              </div>
            </>
          ) : (
            <>
              {([0, 1, 2] as const).map((slot) => {
                const hex = formatHexColor(currentEffect.colors[slot]);
                return (
                  <div key={slot} className="row-between" style={{ marginBottom: 10 }}>
                    <span className="muted">Color {slot + 1}</span>
                    <div className="row">
                      <span className="mono" style={{ fontSize: 11 }}>
                        {hex}
                      </span>
                      <input
                        type="color"
                        value={hex}
                        onChange={(e) => setColorSlot(slot, e.target.value)}
                        style={{
                          width: 32,
                          height: 24,
                          border: 'none',
                          background: 'none',
                          cursor: 'pointer',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
              <div className="row wrap" style={{ marginTop: 8 }}>
                {SWATCH_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className="swatch"
                    style={{ background: hex }}
                    onClick={() => setColorSlot(0, hex)}
                    aria-label={`Set primary color ${hex}`}
                  />
                ))}
              </div>
            </>
          )}

          <div className="switch-row" style={{ marginTop: 12 }}>
            <span className="muted">Sync across profiles</span>
            <button
              type="button"
              className={`switch ${currentEffect.syncAcrossProfiles ? 'on' : ''}`}
              onClick={() =>
                void setCurrentEffect({
                  ...currentEffect,
                  syncAcrossProfiles: !currentEffect.syncAcrossProfiles,
                })
              }
              aria-label="Toggle sync across profiles"
            />
          </div>
        </div>
      </div>
    </>
  );
};
