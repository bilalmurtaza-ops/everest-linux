/**
 * Shared clean-room interactive SVG keyboard renderer supporting:
 * - Precision ANSI & ISO L-shaped Enter keycap geometry
 * - Per-key RGB illumination & perimeter LED strip / 360° Edge Bar
 * - L1 (blue) & L3 FN (red) custom binding indicator dots
 * - Pointer drag-lasso selection for batch Custom RGB painting
 */

import type React from 'react';
import { useMemo, useRef, useState } from 'react';
import {
  formatHexColor,
  type KeyboardLayoutCode,
  type KeyLayer,
  type LightingEffectConfig,
  type NumpadSide,
  type PerimeterLed,
  type PhysicalKey,
  type RgbColor,
  EffectIndex,
} from '@everest-linux/protocol';
import type { KeyBindingRecord } from '../../lib/api';

export interface KeyboardSvgProps {
  readonly keys: readonly PhysicalKey[];
  readonly perimeterLeds: readonly PerimeterLed[];
  readonly effect: LightingEffectConfig;
  readonly customColors: Readonly<Record<number, RgbColor>>;
  readonly liveLedFrame?: readonly RgbColor[] | undefined;
  readonly keyBindings?: readonly KeyBindingRecord[] | undefined;
  readonly activeLayer?: KeyLayer | undefined;
  readonly selectedKeyId?: number | null | undefined;
  readonly lassoEnabled?: boolean | undefined;
  readonly onKeyClick?: ((key: PhysicalKey) => void) | undefined;
  readonly onLassoSelect?: ((matrixIndices: number[]) => void) | undefined;
  readonly chassisLabel?: string | undefined;
  readonly hasMediaDock?: boolean | undefined;
  readonly numpadSide?: NumpadSide | undefined;
  readonly layout?: KeyboardLayoutCode | undefined;
  readonly edgeBarColor?: RgbColor | null | undefined;
}

const UNIT = 44;
const GAP = 3;
const PAD = 24;

function resolveLedColor(
  matrixIndex: number,
  effect: LightingEffectConfig,
  customColors: Readonly<Record<number, RgbColor>>,
  liveLedFrame: readonly RgbColor[] | undefined,
  xRatio: number,
): RgbColor {
  if (effect.effectIndex === EffectIndex.Off) {
    return { r: 22, g: 26, b: 30 };
  }
  if (effect.effectIndex === EffectIndex.Custom) {
    return customColors[matrixIndex] ?? { r: 16, g: 20, b: 24 };
  }
  const live = liveLedFrame?.[matrixIndex];
  if (live !== undefined) {
    return live;
  }
  if (effect.effectIndex === EffectIndex.ColorWave || effect.effectIndex === EffectIndex.Tornado) {
    const hue = (xRatio * 300 + (effect.direction % 4) * 45) % 360;
    return hslToRgb(hue, 0.9, 0.52);
  }
  if (effect.effectIndex === EffectIndex.Matrix) {
    return { r: 0, g: 210, b: 95 };
  }
  if (effect.effectIndex === EffectIndex.YetiMode) {
    return xRatio < 0.5 ? { r: 0, g: 148, b: 242 } : { r: 210, g: 235, b: 255 };
  }
  return effect.colors[0];
}

function hslToRgb(h: number, s: number, l: number): RgbColor {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = h / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp >= 0 && hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  };
}

interface LassoRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const BaseKeyboardSvg: React.FC<KeyboardSvgProps> = ({
  keys,
  perimeterLeds,
  effect,
  customColors,
  liveLedFrame,
  keyBindings,
  activeLayer = 1,
  selectedKeyId = null,
  lassoEnabled = false,
  onKeyClick,
  onLassoSelect,
  chassisLabel,
  hasMediaDock = false,
  edgeBarColor = null,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [lasso, setLasso] = useState<LassoRect | null>(null);

  const bounds = useMemo(() => {
    let maxX = 15;
    let maxY = 5;
    for (const k of keys) {
      if (k.x + k.w > maxX) maxX = k.x + k.w;
      if (k.y + k.h > maxY) maxY = k.y + k.h;
    }
    const width = maxX * UNIT + PAD * 2;
    const dockHeight = hasMediaDock ? 32 : 0;
    const height = maxY * UNIT + PAD * 2 + dockHeight;
    return { maxX, maxY, width, height, dockHeight };
  }, [keys, hasMediaDock]);

  const bindingByKey = useMemo(() => {
    const map = new Map<string, KeyBindingRecord>();
    if (keyBindings === undefined) return map;
    for (const kb of keyBindings) {
      if (kb.action.type !== 'default') {
        map.set(`${kb.layer}:${kb.keyId}`, kb);
      }
    }
    return map;
  }, [keyBindings]);

  const brightnessScale = Math.max(0.12, effect.brightness / 100);

  const toSvgCoords = (clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current;
    if (svg === null) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * bounds.width,
      y: ((clientY - rect.top) / rect.height) * bounds.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>): void => {
    if (!lassoEnabled) return;
    const pt = toSvgCoords(e.clientX, e.clientY);
    setLasso({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>): void => {
    if (!lassoEnabled || lasso === null) return;
    const pt = toSvgCoords(e.clientX, e.clientY);
    setLasso((prev) => (prev === null ? null : { ...prev, x1: pt.x, y1: pt.y }));
  };

  const handlePointerUp = (): void => {
    if (!lassoEnabled || lasso === null) return;
    const minX = Math.min(lasso.x0, lasso.x1);
    const maxX = Math.max(lasso.x0, lasso.x1);
    const minY = Math.min(lasso.y0, lasso.y1);
    const maxY = Math.max(lasso.y0, lasso.y1);
    setLasso(null);

    if (maxX - minX < 6 && maxY - minY < 6) {
      return;
    }

    const hit: number[] = [];
    for (const k of keys) {
      const kx = PAD + k.x * UNIT;
      const ky = PAD + bounds.dockHeight + k.y * UNIT;
      const kw = k.w * UNIT;
      const kh = k.h * UNIT;
      if (kx + kw >= minX && kx <= maxX && ky + kh >= minY && ky <= maxY) {
        hit.push(k.matrixIndex);
      }
    }
    if (hit.length > 0) {
      onLassoSelect?.(hit);
    }
  };

  const topY = PAD + bounds.dockHeight - 10;
  const bottomY = bounds.height - PAD + 10;
  const leftX = PAD - 10;
  const rightX = bounds.width - PAD + 10;

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${bounds.width} ${bounds.height}`}
      style={{
        width: '100%',
        maxHeight: 310,
        display: 'block',
        cursor: lassoEnabled ? 'crosshair' : 'default',
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      role="img"
      aria-label={chassisLabel ?? 'Mountain Everest keyboard layout'}
    >
      <defs>
        <linearGradient id="chassisGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#262c32" />
          <stop offset="100%" stopColor="#14191e" />
        </linearGradient>
        <filter id="ledGlow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Media Dock bar for Everest Max */}
      {hasMediaDock && (
        <g>
          <rect
            x={bounds.width - PAD - 230}
            y={8}
            width={230}
            height={28}
            rx={6}
            fill="#151b20"
            stroke="#363f47"
            strokeWidth={1.2}
          />
          <circle
            cx={bounds.width - PAD - 208}
            cy={22}
            r={9}
            fill="#0b1014"
            stroke="#0094f2"
            strokeWidth={1.5}
          />
          <text
            x={bounds.width - PAD - 190}
            y={26}
            fill="#9cb0be"
            fontSize={9.5}
            fontFamily="Ropa Sans, sans-serif"
            letterSpacing="0.08em"
          >
            MEDIA DOCK · DISPLAY DIAL
          </text>
        </g>
      )}

      {/* Aluminum Chassis */}
      <rect
        x={leftX}
        y={topY}
        width={rightX - leftX}
        height={bottomY - topY}
        rx={12}
        fill="url(#chassisGrad)"
        stroke="#3e464e"
        strokeWidth={1.6}
      />

      {/* Perimeter RGB side strip / 360° Edge Bar */}
      {perimeterLeds.map((led) => {
        const col =
          edgeBarColor ??
          resolveLedColor(led.matrixIndex, effect, customColors, liveLedFrame, led.t);
        const hex = formatHexColor(col);
        let cx = leftX;
        let cy = topY;
        let w = 12;
        let h = 3.5;
        if (led.side === 'top') {
          cx = leftX + 16 + led.t * (rightX - leftX - 32);
          cy = topY + 2;
        } else if (led.side === 'bottom') {
          cx = leftX + 16 + led.t * (rightX - leftX - 32);
          cy = bottomY - 5.5;
        } else if (led.side === 'left') {
          cx = leftX + 2;
          cy = topY + 14 + led.t * (bottomY - topY - 28);
          w = 3.5;
          h = 12;
        } else {
          cx = rightX - 5.5;
          cy = topY + 14 + led.t * (bottomY - topY - 28);
          w = 3.5;
          h = 12;
        }
        return (
          <rect
            key={led.matrixIndex}
            x={cx - w / 2}
            y={cy}
            width={w}
            height={h}
            rx={1.5}
            fill={hex}
            opacity={effect.effectIndex === EffectIndex.Off ? 0.15 : brightnessScale * 0.9}
            filter={effect.effectIndex === EffectIndex.Off ? undefined : 'url(#ledGlow)'}
            style={{ cursor: lassoEnabled ? 'crosshair' : 'pointer' }}
            onClick={() => onLassoSelect?.([led.matrixIndex])}
          />
        );
      })}

      {/* Keycaps */}
      {keys.map((k) => {
        const x = PAD + k.x * UNIT + GAP / 2;
        const y = PAD + bounds.dockHeight + k.y * UNIT + GAP / 2;
        const w = k.w * UNIT - GAP;
        const h = k.h * UNIT - GAP;
        const col = resolveLedColor(
          k.matrixIndex,
          effect,
          customColors,
          liveLedFrame,
          k.x / Math.max(1, bounds.maxX),
        );
        const hex = formatHexColor(col);
        const isSelected = selectedKeyId === k.keyId;
        const hasL1 = bindingByKey.has(`1:${k.keyId}`);
        const hasL3 = bindingByKey.has(`3:${k.keyId}`);
        const showFn = activeLayer === 3 && k.fnLabel !== undefined;
        const isDisplayKey = k.zone === 'display-key';

        const isoPath = `M ${x} ${y} H ${x + w} V ${y + h} H ${x + w * 0.22} V ${y + UNIT - GAP} H ${x} Z`;

        return (
          <g
            key={`${k.zone}-${k.keyId}`}
            style={{ cursor: lassoEnabled ? 'crosshair' : 'pointer' }}
            onClick={() => {
              if (lassoEnabled) {
                onLassoSelect?.([k.matrixIndex]);
              } else {
                onKeyClick?.(k);
              }
            }}
          >
            {k.isoEnter ? (
              <path
                d={isoPath}
                fill={isDisplayKey ? '#0d141a' : '#181e23'}
                stroke={isSelected ? '#ffffff' : hex}
                strokeWidth={isSelected ? 2.4 : 1.5}
                strokeOpacity={isSelected ? 1 : brightnessScale * 0.92}
              />
            ) : (
              <rect
                x={x}
                y={y}
                width={w}
                height={h}
                rx={5}
                fill={isDisplayKey ? '#0c1318' : '#181e23'}
                stroke={isSelected ? '#ffffff' : hex}
                strokeWidth={isSelected ? 2.4 : 1.5}
                strokeOpacity={isSelected ? 1 : brightnessScale * 0.92}
              />
            )}

            {/* Inner backlight diffusion strip */}
            {!k.isoEnter && (
              <rect
                x={x + 4}
                y={y + h - 5}
                width={Math.max(4, w - 8)}
                height={2}
                rx={1}
                fill={hex}
                opacity={effect.effectIndex === EffectIndex.Off ? 0.1 : brightnessScale * 0.85}
              />
            )}

            {/* Primary legend */}
            <text
              x={x + (k.isoEnter ? w * 0.58 : w / 2)}
              y={y + (showFn ? h * 0.44 : h * 0.56)}
              textAnchor="middle"
              fill={isDisplayKey ? '#0094f2' : '#eef2f5'}
              fontSize={k.label.length > 4 ? 8.5 : 10}
              fontFamily="Ropa Sans, Roboto, sans-serif"
              letterSpacing="0.02em"
              pointerEvents="none"
            >
              {k.label}
            </text>

            {/* FN secondary legend */}
            {showFn && (
              <text
                x={x + w / 2}
                y={y + h * 0.78}
                textAnchor="middle"
                fill="#efbf17"
                fontSize={7.5}
                fontFamily="Roboto, sans-serif"
                pointerEvents="none"
              >
                {k.fnLabel}
              </text>
            )}

            {/* Custom Keybinding indicators: blue=L1, red=L3 FN */}
            {hasL1 && (
              <circle cx={x + w - 7} cy={y + 7} r={2.8} fill="#0094f2" pointerEvents="none" />
            )}
            {hasL3 && <circle cx={x + 7} cy={y + 7} r={2.8} fill="#e74c3c" pointerEvents="none" />}
          </g>
        );
      })}

      {/* Drag-lasso selection overlay */}
      {lasso !== null && (
        <rect
          x={Math.min(lasso.x0, lasso.x1)}
          y={Math.min(lasso.y0, lasso.y1)}
          width={Math.abs(lasso.x1 - lasso.x0)}
          height={Math.abs(lasso.y1 - lasso.y0)}
          fill="rgba(0, 148, 242, 0.18)"
          stroke="#0094f2"
          strokeDasharray="4 3"
          strokeWidth={1.4}
          pointerEvents="none"
        />
      )}

      {chassisLabel !== undefined && (
        <text
          x={leftX + 14}
          y={bottomY - 11}
          fill="#55606a"
          fontSize={8.5}
          fontFamily="Ropa Sans, sans-serif"
          letterSpacing="0.14em"
          pointerEvents="none"
        >
          {chassisLabel.toUpperCase()}
        </text>
      )}
    </svg>
  );
};
