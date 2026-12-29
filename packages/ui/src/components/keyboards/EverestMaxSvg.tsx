import type React from 'react';
import { useMemo } from 'react';
import {
  EVEREST_MAX_EDGE_BAR_LEDS,
  getEverestMaxKeys,
  type KeyboardLayoutCode,
  type NumpadSide,
} from '@everest-linux/protocol';
import { BaseKeyboardSvg, type KeyboardSvgProps } from './BaseKeyboardSvg';

export type EverestMaxSvgProps = Omit<KeyboardSvgProps, 'keys' | 'perimeterLeds'> & {
  readonly layout?: KeyboardLayoutCode | undefined;
  readonly numpadSide?: NumpadSide | undefined;
  readonly isMax?: boolean | undefined;
};

export const EverestMaxSvg: React.FC<EverestMaxSvgProps> = ({
  layout = 'US',
  numpadSide = 'right',
  isMax = true,
  ...rest
}) => {
  const keys = useMemo(() => getEverestMaxKeys(layout, numpadSide), [layout, numpadSide]);
  return (
    <BaseKeyboardSvg
      {...rest}
      keys={keys}
      perimeterLeds={EVEREST_MAX_EDGE_BAR_LEDS}
      hasMediaDock={isMax}
      chassisLabel={isMax ? `Everest Max · ${layout}` : `Everest Core · ${layout}`}
    />
  );
};
