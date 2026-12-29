import type React from 'react';
import { useMemo } from 'react';
import {
  EVEREST60_PERIMETER_LEDS,
  getEverest60Keys,
  type KeyboardLayoutCode,
} from '@everest-linux/protocol';
import { BaseKeyboardSvg, type KeyboardSvgProps } from './BaseKeyboardSvg';

export type Everest60SvgProps = Omit<KeyboardSvgProps, 'keys' | 'perimeterLeds'> & {
  readonly layout?: KeyboardLayoutCode | undefined;
};

export const Everest60Svg: React.FC<Everest60SvgProps> = ({ layout = 'US', ...rest }) => {
  const keys = useMemo(() => getEverest60Keys(layout), [layout]);
  return (
    <BaseKeyboardSvg
      {...rest}
      keys={keys}
      perimeterLeds={EVEREST60_PERIMETER_LEDS}
      chassisLabel={`Everest 60 · ${layout}`}
    />
  );
};
