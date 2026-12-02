import { findStation } from './stations.ts';
import { readStoredValue, writeStoredValue } from './storage.ts';

export const STATION_PREFERENCE_KEY = 'rairio:station:v1';

export function loadPreferredStation(): string | undefined {
  const saved = readStoredValue(STATION_PREFERENCE_KEY);
  return saved ? findStation(saved)?.id : undefined;
}

export function savePreferredStation(id: string): void {
  writeStoredValue(STATION_PREFERENCE_KEY, id);
}
