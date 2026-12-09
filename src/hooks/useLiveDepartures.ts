import { useEffect, useRef, useState } from 'react';
import type { Route } from '../types';
import type { TrainPositionsSnapshot } from '../../shared/train-positions';
import type { CurrentDepartureBoard } from '../../shared/departure-board';
import { resolveLiveDepartures, type DepartureBoardDisplay } from '../lib/live-departures';
import {
  APPROACH_END_LEAD_MS,
  rememberServerDepartures,
  resolveHybridDepartures,
} from '../lib/hybrid-departures';
import {
  departureDiagnosticsEnabled,
  earlyApproachEndEnabled,
  readDeparturePolicy,
} from '../lib/departure-policy';
import { departureIdentity } from '../lib/time';

type Positions = TrainPositionsSnapshot | null | undefined;

/** A response can arrive between board ticks. Until its timestamp, keep evaluating
 * the last eligible observations on their original leases. */
function positionsAt(received: Positions, at: number, previous: Positions): Positions {
  if (!received) return received;
  const directPending = Date.parse(received.fetchedAt) > at;
  const collectedPending = received.collected && Date.parse(received.collected.fetchedAt) > at;
  if (!directPending && !collectedPending) return received;
  if (directPending && (!received.collected || collectedPending)) return previous;

  // The direct and collector feeds have independent timestamps.
  const direct = directPending ? previous : received;
  const collector = collectedPending ? previous : received;
  return {
    fetchedAt: direct?.fetchedAt ?? received.fetchedAt,
    trains: direct?.trains ?? [],
    collected: collector?.collected,
    serverEstimates: received.serverEstimates && collector?.serverEstimates,
  };
}

export function useLiveDepartures(
  route: Route,
  received: Positions,
  now: Date,
  useEstimates = true,
  serverBoard?: CurrentDepartureBoard,
) {
  const [policy] = useState(readDeparturePolicy);
  const [diagnostics] = useState(departureDiagnosticsEnabled);
  const [earlyApproachEnd] = useState(earlyApproachEndEnabled);
  const approachEndLeadMs = earlyApproachEnd ? APPROACH_END_LEAD_MS : 0;
  type Frame = {
    route: Route;
    at: number;
    received: Positions;
    positions: Positions;
    serverBoard: typeof serverBoard;
    hybrid?: ReturnType<typeof resolveHybridDepartures>;
    baselineHybrid?: ReturnType<typeof resolveHybridDepartures>;
    legacy?: ReturnType<typeof resolveLiveDepartures>;
  };
  const calculate = (previous?: Frame): Frame => {
    const positions = positionsAt(
      received,
      now.getTime(),
      previous?.route === route ? previous.positions : undefined,
    );
    return {
      route,
      at: now.getTime(),
      received,
      positions,
      serverBoard,
      hybrid:
        policy === 'hybrid' || diagnostics
          ? rememberServerDepartures(
              resolveHybridDepartures(
                route,
                now,
                positions,
                previous?.hybrid?.session,
                useEstimates,
                approachEndLeadMs,
              ),
              serverBoard?.display,
              now.getTime(),
              previous?.serverBoard?.display,
              serverBoard?.firstSince,
            )
          : undefined,
      baselineHybrid:
        diagnostics && earlyApproachEnd
          ? resolveHybridDepartures(
              route,
              now,
              positions,
              previous?.baselineHybrid?.session,
              useEstimates,
              0,
            )
          : undefined,
      legacy:
        policy === 'legacy' || diagnostics
          ? resolveLiveDepartures(route, now, positions, previous?.legacy?.session)
          : undefined,
    };
  };
  const [stored, setStored] = useState(() => calculate());
  const changed =
    stored.route !== route ||
    stored.at !== now.getTime() ||
    stored.received !== received ||
    stored.serverBoard !== serverBoard;
  const clockReanchored = serverBoard && !stored.serverBoard && now.getTime() < stored.at;
  const frame = changed ? calculate(clockReanchored ? undefined : stored) : stored;
  if (changed) setStored(frame);
  const lastDiagnostic = useRef('');
  useEffect(() => {
    if (!diagnostics) return;
    const summary = (display: DepartureBoardDisplay | undefined) =>
      display && {
        board: display.board.kind,
        first:
          display.board.kind === 'active'
            ? departureIdentity(display.board.departures[0])
            : undefined,
        presentation: display.presentation?.kind,
      };
    const baseline = frame.baselineHybrid ?? frame.hybrid;
    const detail = {
      route: route.id,
      station: route.sourceStationId,
      policy,
      approachEndLeadMs,
      hybrid: frame.hybrid?.diagnostic,
      turnover: frame.hybrid?.session.lastTurnover,
      hybridDisplay: summary(frame.hybrid),
      baselineHybrid: baseline?.diagnostic,
      baselineTurnover: baseline?.session.lastTurnover,
      baselineDisplay: summary(baseline),
      legacy: summary(frame.legacy),
    };
    const serialized = JSON.stringify(detail);
    if (serialized === lastDiagnostic.current) return;
    lastDiagnostic.current = serialized;
    window.dispatchEvent(
      new CustomEvent('rairio:departure-diagnostic', { detail: { ...detail, at: now.getTime() } }),
    );
  }, [diagnostics, approachEndLeadMs, frame, policy, route.id, route.sourceStationId, now]);
  return (policy === 'hybrid' ? frame.hybrid : frame.legacy)!;
}
