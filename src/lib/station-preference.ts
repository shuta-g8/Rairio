import { findStation } from './stations.ts';
import { readStoredValue, writeStoredValue } from './storage.ts';

const LEGACY_STATION_PREFERENCE_KEY = 'rairio:station:v1';
export const STATION_PREFERENCE_KEY = 'rairio:station:v2';

export function loadPreferredStation(): string | undefined {
  const saved = readStoredValue(STATION_PREFERENCE_KEY);
  if (saved !== null) return findStation(saved)?.id;

  const legacy = readStoredValue(LEGACY_STATION_PREFERENCE_KEY);
  // Older releases also saved automatic and URL-driven visits to Daimon.
  return legacy && legacy !== 'daimon' ? findStation(legacy)?.id : undefined;
}

export function savePreferredStation(id: string): void {
  writeStoredValue(STATION_PREFERENCE_KEY, id);
}
