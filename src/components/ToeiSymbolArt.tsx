import type { CSSProperties, ReactNode } from 'react';
import { NETWORK_LINE_REVIEWS } from '../lib/network-line-symbols';

const symbols = {
  A: { column: 0, stations: 20 },
  I: { column: 1, stations: 27 },
  S: { column: 2, stations: 21 },
  E: { column: 3, stations: 38 },
};

const toeiSubwayIds = /^(?:Toei\.)?(?:Asakusa|Mita|Shinjuku|Oedo)(?:\.|$)/;

function iconRailwayId(railwayId: string | undefined) {
  return railwayId?.startsWith('network:')
    ? NETWORK_LINE_REVIEWS[railwayId.slice(8)]?.railwayId
    : railwayId;
}

export function isToeiRailway(railwayId: string | undefined) {
  const id = iconRailwayId(railwayId);
  return !!id && (id.startsWith('Toei.') || toeiSubwayIds.test(id));
}

export function toeiLineIconCode(railwayId: string | undefined, symbol: string) {
  const id = iconRailwayId(railwayId);
  return id && toeiSubwayIds.test(id) ? symbol : undefined;
}

export function ToeiSymbolArt({ code, children }: { code?: string; children: ReactNode }) {
  const match = /^([AISE])(?:-(0[1-9]|[1-9]\d))?$/.exec(code ?? '');
  if (!match) return children;
  const { column, stations } = symbols[match[1] as keyof typeof symbols];
  const row = Number(match[2] ?? 0);
  if (row > stations) return children;

  return (
    <span
      className="toei-symbol-art"
      data-code={code}
      style={
        {
          '--toei-symbol-x': `${(column * 100) / 3}%`,
          '--toei-symbol-y': `${(row * 100) / 38}%`,
        } as CSSProperties
      }
    >
      <span className="toei-symbol-text">{children}</span>
    </span>
  );
}
