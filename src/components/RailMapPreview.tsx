import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  editionServiceDate,
  schedulesForDate,
  timetableEditionForDate,
} from '../../shared/timetable-editions';
import type { CurrentDepartureBoard } from '../../shared/departure-board';
import geometryUrl from '../../assets/rail-map/kanto.json?url';
import throughUrl from '../../assets/rail-map/through.json?url';
import type { Departure, Route, Station, StationData } from '../types';
import { useClock } from '../hooks/useClock';
import { useLiveDepartures } from '../hooks/useLiveDepartures';
import { useTrainPositions } from '../hooks/useTrainPositions';
import { asakusaTrainType } from '../lib/asakusa-train-types';
import type { BoardMode } from '../lib/board-mode';
import {
  localRailMapTrain,
  railMapPathColor,
  railMapStation,
  type RailMapGeometry,
} from '../lib/rail-map-preview';
import { matchRailMapThrough, type RailMapThroughData } from '../lib/rail-map-through';
import { lineName } from '../lib/stations';
import { reconcileToeiDisplay } from '../lib/toei-display';
import { matchedTrainPosition } from '../lib/toei-position';
import { LoadingStatus } from './LoadingStatus';
import { RailMapCanvas } from './RailMapCanvas';
import { RailMapRoutePicker } from './RailMapRoutePicker';
import { StationHeading } from './StationHeading';
import '../rail-map-preview.css';

const noSchedules: Route['schedules'] = { weekday: [], saturday: [], holiday: [] };
const clock = new Intl.DateTimeFormat('ja-JP', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Tokyo',
});

function useRailMapGeometry() {
  const [geometry, setGeometry] = useState<RailMapGeometry>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(geometryUrl, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Rail map geometry is unavailable');
        const data: RailMapGeometry = await response.json();
        if (!data.paths?.length || !data.source || data.bounds?.length !== 4)
          throw new Error('Invalid rail map geometry');
        if (!controller.signal.aborted) setGeometry(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);
  return {
    geometry,
    failed,
    retry: () => {
      setFailed(false);
      setAttempt((count) => count + 1);
    },
  };
}

function useRailMapThroughData() {
  const [data, setData] = useState<RailMapThroughData | null>();
  useEffect(() => {
    const controller = new AbortController();
    fetch(throughUrl, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Through-service data is unavailable');
        const result: RailMapThroughData = await response.json();
        if (!result.departures || !result.services?.length || !result.paths?.length)
          throw new Error('Invalid through-service data');
        if (!controller.signal.aborted) setData(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setData(null);
      });
    return () => controller.abort();
  }, []);
  return data;
}

interface Props {
  station: Station;
  stationSaved: boolean;
  stationSaveDisabled: boolean;
  onToggleSave: () => void;
  data: StationData | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  boardMode: BoardMode;
  serverClock?: Date;
  serverBoards: Record<string, CurrentDepartureBoard>;
  initialLine: string;
  children: ReactNode;
}

export function RailMapPreview({
  station,
  stationSaved,
  stationSaveDisabled,
  onToggleSave,
  data,
  loading,
  error,
  onRefresh,
  boardMode,
  serverClock,
  serverBoards,
  initialLine,
  children,
}: Props) {
  const [selection, setSelection] = useState('');
  const routes = data?.routes ?? [];
  const route =
    routes.find((item) => item.id === selection) ??
    routes.find((item) => lineName(item.line) === initialLine) ??
    routes[0];
  const { geometry, failed, retry } = useRailMapGeometry();
  const throughData = useRailMapThroughData();
  return (
    <section className="rail-map-preview" aria-labelledby="rail-map-station-heading">
      {children}
      <StationHeading
        station={station}
        saved={stationSaved}
        saveDisabled={stationSaveDisabled}
        onToggleSave={onToggleSave}
        headingId="rail-map-station-heading"
      />
      {loading && <LoadingStatus>駅の時刻表を読み込んでいます…</LoadingStatus>}
      {error && (
        <div className="rail-map-notice" role="alert">
          {error}{' '}
          <button type="button" onClick={onRefresh}>
            読み込み直す
          </button>
        </div>
      )}
      {failed && (
        <div className="rail-map-notice" role="alert">
          路線図を読み込めませんでした。{' '}
          <button type="button" onClick={retry}>
            読み込み直す
          </button>
        </div>
      )}
      {route && (
        <>
          <RailMapRoutePicker routes={routes} selected={route} onSelect={setSelection} />
          <RailMapDepartureView
            key={route.id}
            {...{ station, route, geometry, throughData, boardMode, serverClock }}
            serverBoard={serverBoards[route.id]}
          />
        </>
      )}
      {!geometry && !failed && <LoadingStatus>路線図を読み込んでいます…</LoadingStatus>}
    </section>
  );
}

function RailMapDepartureView({
  station,
  route,
  geometry,
  throughData,
  boardMode,
  serverClock,
  serverBoard,
}: {
  station: Station;
  route: Route;
  geometry?: RailMapGeometry;
  throughData?: RailMapThroughData | null;
  boardMode: BoardMode;
  serverClock?: Date;
  serverBoard?: CurrentDepartureBoard;
}) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const localNow = useClock(!serverClock);
  const now = serverClock ?? localNow;
  const positions = useTrainPositions(
    Boolean(route.railwayId) && (boardMode === 'toei' || !serverBoard),
  );
  const day = editionServiceDate(now.getTime());
  const schedules = schedulesForDate(route, day);
  const scoped = useMemo(
    () => ({ ...route, schedules: schedules ?? noSchedules }),
    [route, schedules],
  );
  const [legacy] = useState(() => {
    try {
      return sessionStorage.getItem('rairio:position-display') === 'legacy';
    } catch {
      return false;
    }
  });
  const local = useLiveDepartures(scoped, positions, now, !legacy, serverBoard);
  const edition = timetableEditionForDate(route, day);
  const displayScope = JSON.stringify([route.id, route.sourceStationId, day, edition?.sha256]);
  const last = useRef<{ scope: string; frame: ReturnType<typeof reconcileToeiDisplay> }>(undefined);
  const frame =
    boardMode === 'toei' && (serverBoard || last.current || 'observedDepartures' in local)
      ? reconcileToeiDisplay(
          now.getTime(),
          local,
          serverBoard,
          last.current?.scope === displayScope ? last.current.frame : undefined,
        )
      : undefined;
  useLayoutEffect(() => {
    last.current = frame && { scope: displayScope, frame };
  }, [frame, displayScope]);
  const board = (frame?.display ?? serverBoard?.display ?? local).board;
  const source = frame?.source ?? (serverBoard ? 'server' : 'local');
  const departures = !schedules
    ? []
    : board.kind === 'active'
      ? board.departures.slice(0, 2)
      : board.kind === 'ended'
        ? [board.nextDeparture]
        : [];
  const serialized = JSON.stringify(
    departures.map((departure) => {
      const type =
        source === 'local' && departure.gtfs
          ? (board.kind === 'active' &&
              matchedTrainPosition(scoped, departure, positions, now)?.trainType) ||
            asakusaTrainType(
              timetableEditionForDate(route, departure.serviceDate),
              departure.day,
              departure,
            )
          : undefined;
      return type ? { ...departure, type } : departure;
    }),
  );
  const stableDepartures = useMemo(() => JSON.parse(serialized) as Departure[], [serialized]);
  const trains = useMemo(
    () =>
      stableDepartures.map((departure, index) => {
        const train = localRailMapTrain(
          scoped,
          departure,
          board.kind === 'ended' ? '翌営業日の始発' : index === 0 ? '先発' : '次発',
        );
        return matchRailMapThrough(throughData, scoped, train);
      }),
    [throughData, scoped, stableDepartures, board.kind],
  );
  const origin = useMemo(
    () => railMapStation(station, route.railwayId) ?? railMapStation(station),
    [station, route.railwayId],
  );
  const selectedTrain = trains[selectedIndex] ?? trains[0];
  const mapTrains = useMemo(() => (selectedTrain ? [selectedTrain] : []), [selectedTrain]);
  const departureLabel =
    selectedTrain &&
    [
      `${clock.format(selectedTrain.departure.timestamp)}発`,
      selectedTrain.departure.type,
      `${selectedTrain.departure.destination}行`,
    ]
      .filter(Boolean)
      .join('　');

  return (
    <>
      {trains.length ? (
        <ul className="rail-map-trains" aria-label="地図に表示する列車">
          {trains.map((train, index) => (
            <li key={train.role}>
              <button
                type="button"
                className="rail-map-train"
                aria-pressed={train === selectedTrain}
                onClick={() => setSelectedIndex(index)}
              >
                <strong className="rail-map-role">{train.role}</strong>
                <time dateTime={new Date(train.departure.timestamp).toISOString()}>
                  {clock.format(train.departure.timestamp)}
                </time>
                <span className="rail-map-train-type">{train.departure.type}</span>
                <strong className="rail-map-destination">{train.departure.destination}行</strong>
                {train.throughMatched ? (
                  <span className="rail-map-train-lines">
                    {train.paths.map((path, pathIndex) => (
                      <span className="rail-map-train-line" key={`${path.line}-${pathIndex}`}>
                        <span
                          className="rail-map-line-color"
                          style={{ color: railMapPathColor(path) }}
                        />
                        {lineName(path.line)}
                      </span>
                    ))}
                  </span>
                ) : train.through ? (
                  <small>
                    {throughData === undefined
                      ? '直通先を照合中'
                      : train.paths.length
                        ? '都営区間を表示'
                        : '直通先の経路を確認できませんでした'}
                  </small>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rail-map-notice" role="status">
          {schedules ? '表示できる先発・次発がありません。' : 'この日の時刻表は未収録です。'}
        </p>
      )}
      {geometry && origin && (
        <div className="rail-map-frame">
          <RailMapCanvas
            key={selectedTrain?.role}
            map={geometry}
            origin={origin}
            trains={mapTrains}
            departureLabel={departureLabel}
          />
        </div>
      )}
    </>
  );
}
