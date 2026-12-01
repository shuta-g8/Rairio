import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { timetableEditionForDate } from '../../shared/timetable-editions';
import type { TrainPositionsSnapshot } from '../../shared/train-positions';
import { fetchStation } from '../lib/data';
import { serviceDate } from '../lib/time';
import { resolveToeiSpecialCalls, toeiSpecialCallStationIds } from '../lib/toei-special-calls';
import type { Route, StationData } from '../types';

const empty = new Map<string, StationData>();
export function useToeiSpecialCalls(
  route: Route,
  positions: TrainPositionsSnapshot | null | undefined,
  now: Date,
) {
  const date = serviceDate(now);
  const scope = JSON.stringify([
    route.id,
    route.sourceStationId,
    date,
    timetableEditionForDate(route, date)?.id ?? route.sourceUpdated,
  ]);
  const eligible = useRef<{ scope: string; snapshot: TrainPositionsSnapshot } | undefined>(
    undefined,
  );
  const prior = eligible.current?.scope === scope ? eligible.current.snapshot : undefined;
  const receivedAt = Date.parse(positions?.fetchedAt ?? '');
  const priorAt = Date.parse(prior?.fetchedAt ?? '');
  const nowMs = now.getTime();
  // The feed can arrive ahead of the board's next clock tick. In that interval
  // keep evaluating the previous observation against its original expiry.
  const snapshot =
    !positions || !Number.isFinite(receivedAt)
      ? undefined
      : receivedAt <= nowMs && (!prior || receivedAt >= priorAt)
        ? positions
        : priorAt <= nowMs
          ? prior
          : undefined;
  useLayoutEffect(() => {
    eligible.current = snapshot ? { scope, snapshot } : undefined;
  }, [scope, snapshot]);

  const [loaded, setLoaded] = useState<{ scope: string; stations: Map<string, StationData> }>();
  const stations = loaded?.scope === scope ? loaded.stations : empty;
  const missing = toeiSpecialCallStationIds(route, snapshot, now, 'pass')
    .filter((id) => !stations.has(id))
    .sort()
    .join(',');
  const fetchedAt = snapshot?.fetchedAt;

  useEffect(() => {
    if (!missing) return;
    const controller = new AbortController();
    void Promise.allSettled(
      missing.split(',').map((id) => fetchStation(id, controller.signal, date)),
    ).then((results) => {
      if (controller.signal.aborted) return;
      const found = results.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : [],
      );
      if (!found.length) return;
      setLoaded((previous) => {
        const stations = new Map(previous?.scope === scope ? previous.stations : undefined);
        for (const station of found) stations.set(station.id, station);
        return { scope, stations };
      });
    });
    return () => controller.abort();
  }, [date, fetchedAt, missing, scope]);

  return resolveToeiSpecialCalls(route, snapshot, now, stations, 'pass');
}
