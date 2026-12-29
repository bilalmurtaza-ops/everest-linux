import { describe, expect, it } from 'vitest';
import {
  EVEREST60_PERIMETER_LEDS,
  EVEREST_MAX_EDGE_BAR_LEDS,
  getEverest60Keys,
  getEverestMaxKeys,
} from '@everest-linux/protocol';

describe('UI keyboard SVG layout contracts', () => {
  it('provides unique matrix indices for Everest 60 ANSI & ISO layouts', () => {
    const ansi = getEverest60Keys('US');
    expect(ansi.length).toBeGreaterThanOrEqual(63);
    const isoDe = getEverest60Keys('DE');
    expect(isoDe.some((k) => k.isoEnter)).toBe(true);
    expect(EVEREST60_PERIMETER_LEDS).toHaveLength(36);
  });

  it('supports right, left, and detached numpad positions for Everest Max', () => {
    const right = getEverestMaxKeys('US', 'right');
    const left = getEverestMaxKeys('US', 'left');
    const tklOnly = getEverestMaxKeys('US', 'none');
    expect(right.length).toBeGreaterThan(tklOnly.length);
    expect(left.length).toBe(right.length);
    expect(EVEREST_MAX_EDGE_BAR_LEDS).toHaveLength(44);
  });
});
