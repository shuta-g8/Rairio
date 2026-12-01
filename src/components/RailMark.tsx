import type { CSSProperties } from 'react';
import { TrainIcon } from '@phosphor-icons/react/dist/csr/Train';
import { ToeiSymbolArt, toeiLineIconCode } from './ToeiSymbolArt';

export function RailMark({
  color,
  symbol,
  railwayId,
}: {
  color: string;
  symbol: string;
  railwayId?: string;
}) {
  return (
    <span
      className="rail-mark"
      style={
        {
          '--line-color': color,
          ...(symbol.length > 2 ? { fontSize: '8px' } : {}),
        } as CSSProperties
      }
    >
      <ToeiSymbolArt code={toeiLineIconCode(railwayId, symbol)}>
        {symbol || <TrainIcon size="70%" aria-hidden="true" />}
      </ToeiSymbolArt>
    </span>
  );
}
