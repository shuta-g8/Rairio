import { useCallback, useState } from 'react';
import { trackAnalytics } from '../lib/analytics';
import { findStation } from '../lib/stations';
import type { Route } from '../types';
import { useStationNavigation } from './useStationNavigation';

/** Keep station navigation, line selection, and its dialogs in one place. */
export function useStationView() {
  const [filter, setFilter] = useState('all');
  const [openRoute, setOpenRoute] = useState<Route | null>(null);
  const [selection, setSelection] = useState<{ id: string } | null>(null);
  const resetStationView = useCallback(() => {
    setFilter('all');
    setOpenRoute(null);
  }, []);
  const { stationId, changeStation, nearby } = useStationNavigation(resetStationView);

  const chooseStation = useCallback(
    (id: string) => {
      changeStation(id);
      setSelection({ id });
    },
    [changeStation],
  );
  const openTimetable = useCallback((route: Route) => {
    setOpenRoute(route);
    trackAnalytics('timetable_open');
  }, []);
  const closeTimetable = useCallback(() => setOpenRoute(null), []);

  return {
    stationId,
    nearby,
    station: findStation(stationId)!,
    chooseStation,
    selection,
    filter,
    filterDepartures: setFilter,
    openRoute,
    openTimetable,
    closeTimetable,
  };
}
