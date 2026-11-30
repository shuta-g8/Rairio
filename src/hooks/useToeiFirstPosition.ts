import { useLayoutEffect, useRef } from 'react';
import type { StationDepartureBoardDisplay } from '../../shared/departure-board';
import {
  trainPositionIsFresh,
  TRAIN_POSITION_MAX_AGE,
  type TrainPosition,
  type TrainPositionsSnapshot,
} from '../../shared/train-positions';
import { departureIdentity, serviceDate } from '../lib/time';
import { observedToeiTrainGuidance, type TrainStationProgress } from '../lib/toei-position';
import type { Departure, Route } from '../types';

interface FirstPosition {
  key: string;
  position?: TrainPosition;
  coordinate?: number;
  progress: TrainStationProgress;
  seenAt: number;
  validUntil: number;
  conflict?: 'movement' | 'identity';
}

const stationProgress = { before: 0, approaching: 1, here: 2, departed: 3 };

export function useToeiFirstPosition(
  route: Route,
  train: Departure | undefined,
  positions: TrainPositionsSnapshot | null | undefined,
  now: Date,
  firstObservation?: StationDepartureBoardDisplay['firstObservation'],
) {
  const saved = useRef<FirstPosition | undefined>(undefined);
  const key =
    train?.serviceDate === serviceDate(now)
      ? `${route.id}/${route.sourceStationId}/${departureIdentity(train)}`
      : undefined;
  const prior = saved.current?.key === key ? saved.current : undefined;
  const nowMs = now.getTime();
  const fetchedAt = Date.parse(positions?.fetchedAt ?? '');
  const snapshot = fetchedAt <= nowMs ? positions : undefined;
  const { observation, progress, coordinate } = observedToeiTrainGuidance(
    route,
    train,
    snapshot,
    now,
    prior?.conflict ? undefined : prior,
  );
  const stamp = Date.parse(observation?.updatedAt ?? '');
  const local =
    key &&
    observation &&
    progress &&
    coordinate !== undefined &&
    observation.trainType === train?.type &&
    stamp <= fetchedAt &&
    stamp <= nowMs
      ? {
          key,
          position: observation,
          progress,
          coordinate,
          seenAt: stamp,
          validUntil: Math.min(Date.parse(observation.validUntil), stamp + TRAIN_POSITION_MAX_AGE),
        }
      : undefined;
  const resolved =
    key &&
    firstObservation &&
    firstObservation.sourceAt <= nowMs &&
    nowMs < firstObservation.validUntil
      ? {
          key,
          progress: firstObservation.progress,
          seenAt: firstObservation.sourceAt,
          validUntil: firstObservation.validUntil,
        }
      : undefined;
  // Both sources refer to this departure. A live position at the station or
  // beyond it can end an older warning, even if the source times are equal.
  const newest: FirstPosition | undefined =
    resolved &&
    (!local ||
      resolved.seenAt > local.seenAt ||
      (resolved.seenAt === local.seenAt &&
        stationProgress[resolved.progress] > stationProgress[local.progress]))
      ? resolved
      : local;
  let current = prior;
  if (newest && (!prior || newest.seenAt >= prior.seenAt)) {
    const regressed =
      prior &&
      (stationProgress[newest.progress] < stationProgress[prior.progress] ||
        (newest.coordinate !== undefined &&
          prior.coordinate !== undefined &&
          newest.coordinate < prior.coordinate));
    if (regressed) {
      // Rejected movement cannot extend the last verified position's validity.
      current = { ...prior, seenAt: newest.seenAt, conflict: prior.conflict ?? 'movement' };
    } else if (
      !prior ||
      newest.seenAt > prior.seenAt ||
      (newest.seenAt === prior.seenAt &&
        stationProgress[newest.progress] > stationProgress[prior.progress])
    ) {
      current = newest;
    }
  }
  if (!local && current && snapshot) {
    let reportedAt = -Infinity;
    for (const entry of snapshot.trains) {
      if (entry.id !== train?.trainId) continue;
      const updatedAt = Date.parse(entry.updatedAt);
      if (updatedAt <= fetchedAt && trainPositionIsFresh(entry, nowMs))
        reportedAt = Math.max(reportedAt, updatedAt);
    }
    // A new unmatched report invalidates this identity. An independent
    // resolved observation at least as recent can still verify the train.
    const contradictsResolved =
      !observation ||
      (observation.trainType !== undefined && observation.trainType !== train?.type);
    if (
      reportedAt >= current.seenAt &&
      (reportedAt > (resolved?.seenAt ?? -Infinity) ||
        (contradictsResolved && reportedAt === resolved?.seenAt))
    )
      current = { ...current, seenAt: reportedAt, conflict: 'identity' };
  }

  useLayoutEffect(() => {
    saved.current = current;
  }, [current]);

  if (
    !current ||
    current.conflict === 'identity' ||
    current.seenAt > nowMs ||
    current.validUntil <= nowMs
  )
    return { occupyingFirst: false, approaching: false };
  return {
    occupyingFirst: current.progress === 'approaching' || current.progress === 'here',
    approaching: current.progress === 'approaching',
  };
}
