import type { CSSProperties } from 'react';
import { TrainIcon } from '@phosphor-icons/react/dist/csr/Train';
import { isToeiRailway, ToeiSymbolArt, toeiLineIconCode } from './ToeiSymbolArt';

export function RailMark({
  color,
  symbol,
  railwayId,
}: {
  color: string;
  symbol: string;
  railwayId?: string;
}) {
  const externalSymbol = !!symbol && !isToeiRailway(railwayId);
  const longSymbol = symbol.length > 2;
  return (
    <span
      className="rail-mark"
      data-external-symbol={externalSymbol || undefined}
      style={
        {
          '--line-color': color,
          ...(longSymbol ? { fontSize: '8px' } : {}),
        } as CSSProperties
      }
    >
      <ToeiSymbolArt code={toeiLineIconCode(railwayId, symbol)}>
        {externalSymbol && longSymbol ? (
          <span className="rail-mark-long-code">{symbol}</span>
        ) : (
          symbol || <TrainIcon size="70%" aria-hidden="true" />
        )}
      </ToeiSymbolArt>
    </span>
  );
}
