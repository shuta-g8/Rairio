import type { Departure, Route, Station } from '../types';
import { STATIONS } from '../../shared/stations.ts';
import { toeiStopGuide } from './toei-stops.ts';
import { toeiThroughDestinationCode } from './toei-through-destinations.ts';

export type MapPoint = [longitude: number, latitude: number];
export type MapBounds = [west: number, south: number, east: number, north: number];
export type MapStation = { name: string; coordinates: MapPoint };
export type RailMapPath = { line: string; color?: string; coordinates: MapPoint[] };

export interface RailMapGeometry {
  bounds: MapBounds;
  paths: MapPoint[][];
  source: { name: string; url: string; license: string };
}

export interface RailMapTrain {
  role: string;
  departure: Departure;
  paths: RailMapPath[];
  stops: MapStation[];
  passed: MapStation[];
  through: boolean;
  throughMatched: boolean;
}

const stations = new Map(STATIONS.map((station) => [station.id, station]));

export function railMapStation(station: Station, railwayId?: string): MapStation | undefined {
  const memberships = stations.get(station.id)?.memberships;
  const membership = railwayId
    ? memberships?.find((item) => item.railwayId === railwayId)
    : memberships?.[0];
  if (!membership || !isMapPoint([membership.longitude, membership.latitude])) return;
  return { name: station.name, coordinates: [membership.longitude, membership.latitude] };
}

export function localRailMapTrain(route: Route, departure: Departure, role: string): RailMapTrain {
  const guide = toeiStopGuide(route, departure);
  const stops: MapStation[] = [];
  const passed: MapStation[] = [];
  const coordinates: MapPoint[] = [];
  for (const stop of guide?.stations ?? []) {
    const station = stations.get(stop.id);
    const place = station && railMapStation(station, route.railwayId);
    if (!place) continue;
    coordinates.push(place.coordinates);
    if (stop.kind === 'pass') passed.push(place);
    else stops.push(place);
  }
  return {
    role,
    departure,
    through: toeiThroughDestinationCode(route, departure.destination) !== undefined,
    throughMatched: false,
    stops,
    passed,
    paths: coordinates.length >= 2 ? [{ line: route.line, color: route.color, coordinates }] : [],
  };
}

export function railMapPathColor(path: RailMapPath) {
  return path.color && /^#[0-9a-f]{6}$/i.test(path.color) ? path.color : '#176589';
}

export function isMapPoint(value: unknown): value is MapPoint {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    Number.isFinite(value[0]) &&
    Math.abs(value[0]) <= 180 &&
    Number.isFinite(value[1]) &&
    Math.abs(value[1]) <= 90
  );
}
