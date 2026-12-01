import { schedulesForDate } from '../../shared/timetable-editions.ts';
import type { DayKind, Departure, Route } from '../types.ts';
import { departureTimestamp, serviceDate, timetableDay } from './time.ts';
import type { ToeiInformationMessage } from './toei-guidance.ts';
import { toeiStopGuide } from './toei-stops.ts';

const SHINJUKU_REVISION = '2025-03-17T03:00:00.000Z';
type WaitingStation = 'ojima' | 'iwamotocho';
type Direction = 'Toei.Shinjuku.Eastbound' | 'Toei.Shinjuku.Westbound';
type Calendar = 'weekday' | 'weekend';
type WaitingTrips = Readonly<Record<WaitingStation, readonly string[]>>;
type ShinjukuTrip = { direction: Direction; day: DayKind; calendar: Calendar; number: string };
type KeioService = '快速' | '区間急行' | '急行';

// The trip IDs are matched to the official table's ▼ (wait) and □/▽ (pass-wait)
// departures for the published March 2025 timetable, separately by calendar.
const WAITING_TRIPS: Readonly<Record<Direction, Record<Calendar, WaitingTrips>>> = {
  'Toei.Shinjuku.Eastbound': {
    // https://www.kotsu.metro.tokyo.jp/subway/timetable/shinjuku/n/S01ED.html
    weekday: {
      ojima: ['1710T', '1750T', '1776K', '1858T'],
      iwamotocho: ['1678K', '1762T', '1814T', '1860T'],
    },
    // https://www.kotsu.metro.tokyo.jp/subway/timetable/shinjuku/n/S01EH.html
    weekend: {
      ojima: ['1660K', '1622T'],
      iwamotocho: ['1500T', '1694K', '1628T', '1708T', '1766K'],
    },
  },
  'Toei.Shinjuku.Westbound': {
    // https://www.kotsu.metro.tokyo.jp/subway/timetable/shinjuku/S21WD.html
    weekday: {
      ojima: ['863K', '969K'],
      iwamotocho: ['621T', '831T', '911T', '929T', '1741T'],
    },
    // https://www.kotsu.metro.tokyo.jp/subway/timetable/shinjuku/S21WH.html
    weekend: {
      ojima: ['601T', '815T', '965K', '1097K'],
      iwamotocho: ['729T', '803T', '1061K'],
    },
  },
};

function keioTripIndex(
  groups: readonly [destination: string, type: KeioService, numbers: string][],
) {
  const trips = new Map<string, { destination: string; type: KeioService }>();
  for (const [destination, type, numbers] of groups) {
    for (const number of numbers.trim().split(/\s+/)) trips.set(number, { destination, type });
  }
  return trips;
}

// Match the official westbound A/B/C marks at Shinjuku-sanchome by departure
// time, destination and local service to obtain the ODPT trip IDs for this revision.
const KEIO_TRIPS = {
  // https://www.kotsu.metro.tokyo.jp/subway/timetable/shinjuku/S02WD.html
  weekday: keioTripIndex([
    [
      '橋本',
      '区間急行',
      `509T 607T 661K 601T 703T 781K 783K 737T 815T 817T 877K 863K 951T 989K 1061K
       1005T 1023T 1183K 1137T 1115T 1277K 1263K 1225T 1351T 1313T 1365K 1405T 1423T
       1569K 1591K 1561K 1657T 1685K 1717T 1977K 1963K 1981K 2023T 2061T 2041T 2065T
       2191K 2187K`,
    ],
    [
      '京王多摩センター',
      '区間急行',
      `733T 739T 967K 953T 1663K 1653T 1713T 1767K 1825T 1869K 1867T 1961K 1915T 2089K`,
    ],
    ['若葉台', '区間急行', '1483K'],
    ['橋本', '急行', '735T 1687K 1761T 1741T 1765K 1771K 1875K 1879K 1851T 1939T'],
    ['橋本', '快速', '925T 1481K 1479K 1537T 1589K 1577K 1659T 2261K'],
    [
      '京王多摩センター',
      '快速',
      `969K 1073K 1041T 1031T 1181K 1179K 1185K 1291K 1267K 1271K 1387K 1373K 1341T 1431T`,
    ],
  ]),
  // https://www.kotsu.metro.tokyo.jp/subway/timetable/shinjuku/n/S02WH.html
  weekend: keioTripIndex([
    [
      '橋本',
      '区間急行',
      `607T 723T 771K 729T 817T 863K 913T 987K 1077K 1369K 1477K 1465K 1429T 1425T
       1509T 1517T 1563K 1681K 1631T 1693K 1711T 1769K 1765K 1887K 1825T 1809T 1917T
       1963K 1981K 2083K 2029T 2075K 2169K`,
    ],
    [
      '京王多摩センター',
      '区間急行',
      '803T 1001T 1123T 1129T 1115T 1273K 1221T 1279K 1371K 1385K 1301T 1497K',
    ],
    [
      '橋本',
      '快速',
      `601T 815T 873K 991K 993K 907T 1069K 1081K 1125T 1109T 1117T 1263K 1283K 1213T
       1393K 1311T 1415T 1573K 1567K 1503T 1671K 1685K 1761K 1797K 1723T 2031T 2273K`,
    ],
    ['若葉台', '快速', '719T'],
    [
      '京王多摩センター',
      '快速',
      '979K 1061K 1095K 1423T 1779K 1891K 1815T 1973K 1967K 1995K 2071K',
    ],
    ['橋本', '急行', '1089K'],
  ]),
};

function shinjukuTrip(route: Route, train: Departure, now: Date): ShinjukuTrip | undefined {
  const direction = route.id;
  if (
    train.type !== '普通' ||
    train.serviceDate !== serviceDate(now) ||
    route.sourceUpdated !== SHINJUKU_REVISION ||
    (direction !== 'Toei.Shinjuku.Eastbound' && direction !== 'Toei.Shinjuku.Westbound')
  )
    return;

  const day = timetableDay(route, train.serviceDate);
  const calendar = day === 'weekday' ? 'weekday' : 'weekend';
  const effective = calendar === 'weekday' ? '2025-03-17' : '2025-03-15';
  if (day !== train.day || train.serviceDate < effective) return;
  const number = /^odpt\.Train:Toei\.Shinjuku\.(\w+)$/.exec(train.trainId ?? '')?.[1];
  if (number) return { direction, day, calendar, number };
}

function matchesScheduledDeparture(route: Route, train: Departure, day: DayKind) {
  const entries = schedulesForDate(route, train.serviceDate)?.[day]?.filter(
    (entry) => entry.trainId === train.trainId,
  );
  if (entries?.length !== 1) return false;
  const [scheduled] = entries;
  return (
    scheduled.type === train.type &&
    scheduled.destination === train.destination &&
    departureTimestamp(train.serviceDate, scheduled.time, scheduled.dayOffset) === train.timestamp
  );
}

function waitingStation(
  route: Route,
  train: Departure,
  { direction, day, calendar, number }: ShinjukuTrip,
) {
  const trips = WAITING_TRIPS[direction][calendar];
  const stationId = (['ojima', 'iwamotocho'] as const).find((id) => trips[id].includes(number));
  if (!stationId || !matchesScheduledDeparture(route, train, day)) return;

  return toeiStopGuide(route, train)?.stations.find(
    (stop) => stop.id === stationId && stop.kind === 'stop',
  );
}

export function toeiWaitingNotice(
  route: Route,
  train: Departure | undefined,
  now: Date,
): ToeiInformationMessage | undefined {
  if (!train) return;
  const trip = shinjukuTrip(route, train, now);
  const station = trip && waitingStation(route, train, trip);
  if (!station) return;
  return {
    id: `waiting-${station.id}`,
    segments: [
      { text: `${station.name}で`, tone: 'white' },
      { text: '急行', tone: 'orange' },
      { text: `の${station.id === 'ojima' ? '待ち合わせ' : '通過待ち'}をします。`, tone: 'white' },
    ],
  };
}

export function toeiShinjukuRowNote(
  route: Route,
  train: Departure,
  now: Date,
): readonly [string, string] | undefined {
  if (train.extra) return;
  const trip = shinjukuTrip(route, train, now);
  if (!trip) return;

  const keio =
    trip.direction === 'Toei.Shinjuku.Westbound' && KEIO_TRIPS[trip.calendar].get(trip.number);
  if (keio && keio.destination === train.destination) {
    if (matchesScheduledDeparture(route, train, trip.day))
      return ['京王線内は', `${keio.type}運転`];
    return;
  }

  const station = waitingStation(route, train, trip);
  if (station)
    return [`${station.name}で急行の`, station.id === 'ojima' ? '待ち合わせ' : '通過待ち'];
}
