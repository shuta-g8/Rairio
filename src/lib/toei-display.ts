import type {
  CurrentDepartureBoard,
  StationDepartureBoardDisplay,
} from '../../shared/departure-board.ts';
import { APPROACH_OBSERVATION_MAX_AGE } from '../../shared/train-positions.ts';
import { HYBRID_LIMITS } from './hybrid-departures.ts';
import { departureIdentity } from './time.ts';

type Display = StationDepartureBoardDisplay;
type Source = 'server' | 'local';

function firstDeparture({ board }: Display) {
  return board.kind === 'active' ? board.departures[0] : undefined;
}

interface ToeiDisplayState {
  at: number;
  source: Source;
  display: Display;
  hadServer: boolean;
  promotionAt?: number;
  confirmedDepartures: ReadonlySet<string>;
  incoming?: Display['firstObservation'];
  approachStartedAt?: number;
  bridgingApproach: boolean;
  closed: boolean;
}

/** Keep the displayed train and its notice coherent when the active position source changes. */
export function reconcileToeiDisplay(
  at: number,
  local: Display,
  serverBoard: CurrentDepartureBoard | undefined,
  previous?: ToeiDisplayState,
): ToeiDisplayState {
  const server = serverBoard?.display;
  // A newly available server clock may correct a fast device clock.
  if (server && previous && !previous.hadServer && at < previous.at) previous = undefined;
  const priorFirst = previous && firstDeparture(previous.display);
  const retired = previous?.confirmedDepartures ?? new Set<string>();
  const isRollback = (candidate: Display) => {
    const first = firstDeparture(candidate);
    if (!first) return false;
    const key = departureIdentity(first);
    if (retired.has(key)) return true;
    if (
      previous?.promotionAt === undefined ||
      !priorFirst ||
      first.timestamp >= priorFirst.timestamp
    )
      return false;
    const evidence = candidate.firstObservation;
    return !(
      evidence &&
      evidence.progress !== 'before' &&
      evidence.sourceAt > previous.promotionAt &&
      evidence.sourceAt <= at &&
      at < evidence.validUntil
    );
  };
  const acceptedServer = server && !isRollback(server) ? server : undefined;
  const source = acceptedServer ? 'server' : 'local';
  let display = acceptedServer ?? local;
  if (!acceptedServer && previous && isRollback(local)) {
    // The retained rows have no current guidance. Give each an explicit status
    // so that the board cannot infer an arrival or departure from its clock.
    const { board } = previous.display;
    const presentations =
      board.kind === 'active'
        ? board.departures.map(({ timestamp }) => ({
            kind: timestamp > at ? ('countdown' as const) : ('expired' as const),
          }))
        : undefined;
    display = { board, presentations, presentation: presentations?.[0], livePhase: 'holding' };
  }
  const first = firstDeparture(display);
  const sameFirst =
    !!first && !!priorFirst && departureIdentity(first) === departureIdentity(priorFirst);
  const prior = sameFirst ? previous : undefined;
  const hadServer = !!acceptedServer || !!previous?.hadServer;
  const promotionAt =
    hadServer && first && priorFirst && first.timestamp > priorFirst.timestamp
      ? ((acceptedServer && serverBoard?.firstSince) ?? at)
      : previous?.promotionAt;
  const confirmedDepartures = display.observedDepartures?.some((key) => !retired.has(key))
    ? new Set([...retired, ...display.observedDepartures])
    : retired;
  const observation = display.firstObservation;
  const valid =
    observation &&
    observation.sourceAt <= at &&
    at < observation.validUntil &&
    (!prior?.incoming || observation.sourceAt >= prior.incoming.sourceAt);
  const incoming = valid
    ? observation.progress === 'approaching'
      ? observation
      : undefined
    : prior?.incoming;
  const requested = display.presentation?.kind === 'approaching';
  const approachStartedAt = prior?.approachStartedAt ?? (requested ? at : undefined);
  const closed = !!(
    prior?.closed ||
    display.closedApproaches?.[0] ||
    (valid && observation.progress === 'here')
  );
  const bridgingApproach = !!(
    !closed &&
    !requested &&
    incoming &&
    at < incoming.validUntil &&
    at < incoming.sourceAt + APPROACH_OBSERVATION_MAX_AGE &&
    approachStartedAt !== undefined &&
    at < approachStartedAt + HYBRID_LIMITS.maxApproachNoticeMs &&
    prior?.display.presentation?.kind === 'approaching' &&
    (prior.source !== source || prior.bridgingApproach)
  );
  if ((closed && requested) || bridgingApproach) {
    const presentation = { kind: bridgingApproach ? 'approaching' : 'countdown' } as const;
    display = {
      ...display,
      presentation,
      presentations: display.presentations && [presentation, ...display.presentations.slice(1)],
      firstObservation: bridgingApproach ? incoming : observation,
      livePhase: bridgingApproach ? 'approaching' : 'holding',
    };
  }
  return {
    at,
    source,
    display,
    hadServer,
    promotionAt,
    confirmedDepartures,
    incoming,
    approachStartedAt: bridgingApproach || (requested && !closed) ? approachStartedAt : undefined,
    bridgingApproach,
    closed,
  };
}
