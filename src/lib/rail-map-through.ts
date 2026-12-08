import type { Route } from '../types';
import type { MapStation, RailMapPath, RailMapTrain } from './rail-map-preview';
import { trainTypeName } from './train-type.ts';

// Layout emitted by scripts/prepare-rail-map-through.py from Tokyo Rail GTFS.
type Service = [
  calendar: string,
  destination: string,
  type: string,
  trainNumber: string,
  pattern: number,
];

export interface RailMapThroughData {
  paths: (RailMapPath & { stops: MapStation[] })[];
  patterns: number[][];
  services: Service[];
  departures: Record<string, Record<number, number[]>>;
  calendars: Record<string, [start: string, end: string, days: number]>;
  exceptions: Record<string, Record<string, boolean>>;
}

const minute = 60_000;
const numberKey = (number: string) => number.replace(/^0+(?=\d)/, '');

export function matchRailMapThrough(
  data: RailMapThroughData | null | undefined,
  route: Pick<Route, 'sourceStationId' | 'railwayId'>,
  train: RailMapTrain,
): RailMapTrain {
  if (!data || !train.through || !route.sourceStationId) return train;
  const { departure } = train;
  const stopId = route.sourceStationId.split(':').at(-1)!;
  const midnight = Date.parse(`${departure.serviceDate}T00:00:00+09:00`);
  const serviceMinute = Math.floor((departure.timestamp - midnight) / minute);
  const serviceIds = data.departures[stopId]?.[serviceMinute];
  if (!serviceIds) return train;
  const weekday = new Date(`${departure.serviceDate}T00:00:00Z`).getUTCDay();
  const trainNumber = /^odpt\.Train:Toei\.[A-Za-z]+\.([0-9]+[A-Za-z])(?:[ab])?$/.exec(
    departure.trainId ?? '',
  )?.[1];
  const patterns = new Set<number>();
  for (const serviceId of serviceIds) {
    const [calendar, destination, type, number, pattern] = data.services[serviceId];
    if (
      destination !== departure.destination ||
      (trainNumber && numberKey(number) !== numberKey(trainNumber))
    )
      continue;
    const boardType = trainTypeName(departure.type, route.railwayId);
    if (boardType && boardType !== trainTypeName(type, route.railwayId)) continue;
    const override = data.exceptions[departure.serviceDate]?.[calendar];
    const [start, end, days] = data.calendars[calendar] ?? [];
    if (
      override ??
      (start &&
        end &&
        days &&
        start <= departure.serviceDate &&
        departure.serviceDate <= end &&
        Boolean(days & (1 << weekday)))
    )
      patterns.add(pattern);
  }
  if (patterns.size !== 1) return train;
  const [pattern] = patterns;
  const paths = [...train.paths];
  const stops = [...train.stops];
  for (const index of data.patterns[pattern]) {
    const { stops: sectionStops, ...path } = data.paths[index];
    const previous = paths.at(-1)?.coordinates.at(-1);
    paths.push(previous ? { ...path, coordinates: [previous, ...path.coordinates] } : path);
    stops.push(...sectionStops);
  }
  return { ...train, paths, stops, throughMatched: true };
}
