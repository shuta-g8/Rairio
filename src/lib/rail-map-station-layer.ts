import { STATIONS } from '../../shared/stations';
import type { MapPoint, MapStation, RailMapTrain } from './rail-map-preview';

export const allStationLabelZoom = 14;

const transferStations = STATIONS.filter((station) =>
  station.memberships?.some((line) => (line.connectingRailwayIds?.length ?? 0) >= 2),
);
const majorStationNames = new Set([
  ...transferStations.map(({ name }) => name),
  // Main interchange stations and terminals on lines with Toei through services.
  '新宿',
  '品川',
  '京急蒲田',
  '京急川崎',
  '横浜',
  '上大岡',
  '金沢文庫',
  '金沢八景',
  '横須賀中央',
  '京急久里浜',
  '羽田空港第1・第2ターミナル',
  '羽田空港第3ターミナル',
  '青砥',
  '京成高砂',
  '京成船橋',
  '京成津田沼',
  '勝田台',
  '京成佐倉',
  '京成成田',
  '空港第2ビル',
  '成田空港',
  '東松戸',
  '新鎌ヶ谷',
  '千葉ニュータウン中央',
  '印旛日本医大',
  '笹塚',
  '明大前',
  '調布',
  '京王稲田堤',
  '京王多摩センター',
  '橋本',
  '武蔵小杉',
  '日吉',
  '新横浜',
  '西谷',
  '二俣川',
  '大和',
  '海老名',
  '湘南台',
]);

type MarkerKind = 'origin' | 'terminal' | 'major' | 'stop' | 'pass' | 'majorPass';
type Marker = { name: string; point: MapPoint; kind: MarkerKind };
export type RailMapLabelBox = { left: number; top: number; right: number; bottom: number };

const stationPriority: Record<MarkerKind, number> = {
  origin: 0,
  terminal: 1,
  major: 2,
  majorPass: 3,
  stop: 4,
  pass: 5,
};

function drawStationLabel(
  ctx: CanvasRenderingContext2D,
  marker: Marker,
  boxes: RailMapLabelBox[],
  width: number,
  height: number,
  gap: number,
) {
  const tryAlternatePositions = stationPriority[marker.kind] <= stationPriority.major;
  const fontSize = 15;
  ctx.font = `700 ${fontSize}px sans-serif`;
  const textWidth = ctx.measureText(marker.name).width;
  const [x, y] = marker.point;
  const offset = marker.kind === 'origin' ? 9 : 6;
  const positions = tryAlternatePositions
    ? [
        [x + offset, y + 4],
        [x - textWidth - offset, y + 4],
        [x - textWidth / 2, y - offset],
        [x - textWidth / 2, y + fontSize + offset],
        [x - textWidth / 2, y - offset - 12],
        [x - textWidth / 2, y + fontSize + offset + 12],
      ]
    : [[x + offset, y + 4]];
  for (const [labelX, baseline] of positions) {
    const left = labelX - gap;
    const right = labelX + textWidth + gap;
    const top = baseline - fontSize - 3;
    const bottom = baseline + 5;
    if (left < 0 || right > width || top < 0 || bottom > height) continue;
    if (
      boxes.some(
        (box) => left < box.right && right > box.left && top < box.bottom && bottom > box.top,
      )
    )
      continue;
    boxes.push({ left, right, top, bottom });
    ctx.fillStyle = '#172e45';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 4;
    ctx.strokeText(marker.name, labelX, baseline);
    ctx.fillText(marker.name, labelX, baseline);
    break;
  }
}

export function drawRailMapStations(
  ctx: CanvasRenderingContext2D,
  { width, height }: { width: number; height: number },
  zoom: number,
  project: (point: MapPoint) => MapPoint,
  origin: MapStation,
  trains: RailMapTrain[],
  occupied: RailMapLabelBox[],
) {
  const showAllLabels = zoom >= allStationLabelZoom;
  const stations = new Map<string, Marker>();
  function mark(station: MapStation, kind: MarkerKind) {
    if (stations.has(station.name)) return;
    const point = project(station.coordinates);
    if (point[0] < 0 || point[0] > width || point[1] < 0 || point[1] > height) return;
    stations.set(station.name, { name: station.name, point, kind });
  }

  mark(origin, 'origin');
  for (const train of trains) {
    const terminal = train.stops.at(-1);
    if (terminal) mark(terminal, 'terminal');
  }
  for (const train of trains) {
    for (const stop of train.stops) {
      mark(stop, majorStationNames.has(stop.name) ? 'major' : 'stop');
    }
  }
  for (const train of trains) {
    for (const pass of train.passed) {
      mark(pass, majorStationNames.has(pass.name) ? 'majorPass' : 'pass');
    }
  }

  const ordered = [...stations.values()].sort(
    (a, b) => stationPriority[a.kind] - stationPriority[b.kind],
  );
  for (const marker of [...ordered].reverse()) {
    const isOrigin = marker.kind === 'origin';
    const passing = marker.kind === 'pass' || marker.kind === 'majorPass';
    const radius = isOrigin ? 6 : passing ? 1.8 : marker.kind === 'stop' ? 3.4 : 4;
    ctx.beginPath();
    ctx.arc(...marker.point, radius, 0, 2 * Math.PI);
    ctx.fillStyle = isOrigin ? '#172e45' : '#fff';
    ctx.strokeStyle = isOrigin ? '#fff' : '#4e6270';
    ctx.lineWidth = isOrigin ? 2 : passing ? 1.2 : 1.7;
    if (!passing) ctx.fill();
    ctx.stroke();
  }

  for (const marker of ordered) {
    if (!showAllLabels && (marker.kind === 'stop' || marker.kind === 'pass')) continue;
    drawStationLabel(ctx, marker, occupied, width, height, showAllLabels ? 4 : 8);
  }
  for (const {
    point: [x, y],
  } of ordered) {
    occupied.push({ left: x - 7, top: y - 7, right: x + 7, bottom: y + 7 });
  }
}
