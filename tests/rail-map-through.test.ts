import assert from 'node:assert/strict';
import test from 'node:test';
import through from '../assets/rail-map/through.json' with { type: 'json' };
import type { RailMapTrain } from '../src/lib/rail-map-preview.ts';
import { matchRailMapThrough, type RailMapThroughData } from '../src/lib/rail-map-through.ts';

const source = through as unknown as RailMapThroughData;
const route = { railwayId: 'Asakusa', sourceStationId: 'odpt.Station:Toei.Asakusa.Mita' };
const serviceDate = '2026-12-09';
const train: RailMapTrain = {
  role: '先発',
  departure: {
    day: 'weekday',
    serviceDate,
    time: '10:08',
    timestamp: Date.parse(`${serviceDate}T10:08:00+09:00`),
    trainId: 'odpt.Train:Toei.Asakusa.836H',
    destination: '三崎口',
    type: '快特',
  },
  paths: [
    {
      line: '都営浅草線',
      coordinates: [
        [139.748, 35.648],
        [139.74, 35.639],
      ],
    },
  ],
  stops: [{ name: '泉岳寺', coordinates: [139.74, 35.639] }],
  passed: [],
  through: true,
  throughMatched: false,
};

test('京急の連続した直通経路を該当時刻・列車番号から表示する', () => {
  const result = matchRailMapThrough(source, route, train);
  assert.equal(result.throughMatched, true);
  assert.deepEqual(
    result.paths.map(({ line }) => line),
    ['都営浅草線', '京急本線', '京急久里浜線'],
  );
  for (const [index, path] of result.paths.slice(1).entries()) {
    assert.deepEqual(path.coordinates[0], result.paths[index].coordinates.at(-1));
  }
  assert.equal(result.stops.at(-1)?.name, '三崎口');
});

test('未一致・有効日外は手元の都営区間を維持する', () => {
  const alteredNumber = {
    ...train,
    departure: { ...train.departure, trainId: 'odpt.Train:Toei.Asakusa.123H' },
  };
  const date = '2026-12-10';
  const onDate = {
    ...train,
    departure: {
      ...train.departure,
      serviceDate: date,
      timestamp: Date.parse(`${date}T10:08:00+09:00`),
    },
  };
  assert.equal(matchRailMapThrough(source, route, alteredNumber), alteredNumber);
  assert.equal(matchRailMapThrough(source, { ...route, sourceStationId: 'other' }, train), train);
  assert.equal(matchRailMapThrough(null, route, train), train);
  assert.equal(
    matchRailMapThrough({ ...source, exceptions: { [date]: { Weekday: false } } }, route, onDate),
    onDate,
  );
  const future = '2028-01-01';
  const expired = {
    ...train,
    departure: {
      ...train.departure,
      serviceDate: future,
      timestamp: Date.parse(`${future}T10:08:00+09:00`),
    },
  };
  assert.equal(matchRailMapThrough(source, route, expired), expired);
});
