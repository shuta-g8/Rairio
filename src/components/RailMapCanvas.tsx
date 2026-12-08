import { CornersOutIcon } from '@phosphor-icons/react/dist/csr/CornersOut';
import kantoRegion from '../../assets/rail-map/kanto-region.json';
import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  railMapPathColor,
  type MapBounds,
  type MapPoint,
  type MapStation,
  type RailMapGeometry,
  type RailMapTrain,
} from '../lib/rail-map-preview';
import { drawRailMapLineLabels } from '../lib/rail-map-line-layer';
import {
  allStationLabelZoom,
  drawRailMapStations,
  type RailMapLabelBox,
} from '../lib/rail-map-station-layer';
import {
  geographicLatitude,
  mercatorLatitude,
  railMapTileLevel,
  visibleRailMapTiles,
} from '../lib/rail-map-tiles';
import { lineName } from '../lib/stations';

type View = { center: MapPoint; zoom: number };
type Size = { width: number; height: number };
type Props = {
  map: RailMapGeometry;
  origin: MapStation;
  trains: RailMapTrain[];
  departureLabel?: string;
};

const longitudeScale = Math.cos((36 * Math.PI) / 180);
const maxZoom = 256;
const regionRings = kantoRegion.rings.map((ring) =>
  ring.map(([longitude, latitude]): MapPoint => [longitude, mercatorLatitude(latitude)]),
);

function baseScale(size: Size, bounds: MapBounds) {
  return Math.max(
    1,
    Math.min(
      (size.width - 38) / ((bounds[2] - bounds[0]) * longitudeScale),
      (size.height - 38) /
        ((mercatorLatitude(bounds[3]) - mercatorLatitude(bounds[1])) * longitudeScale),
    ),
  );
}

function focusedView(
  origin: MapStation,
  trains: RailMapTrain[],
  region: MapBounds,
  size: Size,
): View {
  const points = [
    origin.coordinates,
    ...trains.flatMap(({ paths, stops }) => [
      ...paths.flatMap(({ coordinates }) => coordinates),
      ...stops.map(({ coordinates }) => coordinates),
    ]),
  ];
  let [west, south, east, north] = [
    origin.coordinates[0],
    origin.coordinates[1],
    origin.coordinates[0],
    origin.coordinates[1],
  ];
  for (const [lon, lat] of points) {
    west = Math.min(west, lon);
    south = Math.min(south, lat);
    east = Math.max(east, lon);
    north = Math.max(north, lat);
  }
  const southProjected = mercatorLatitude(south);
  const northProjected = mercatorLatitude(north);
  const center: MapPoint = [
    (west + east) / 2,
    geographicLatitude((southProjected + northProjected) / 2),
  ];
  const minimumSpan = 0.018;
  const width = Math.max(minimumSpan, (east - west) * longitudeScale);
  const height = Math.max(minimumSpan, (northProjected - southProjected) * longitudeScale);
  // Reserve screen space for station labels and the map controls at any zoom level.
  const usableWidth = size.width - Math.min(108, size.width * 0.28);
  const usableHeight = size.height - 128;
  const fit = Math.min(usableWidth / width, usableHeight / height) / baseScale(size, region);
  return { center, zoom: Math.max(1, Math.min(maxZoom, fit)) };
}

export const RailMapCanvas = memo(function RailMapCanvas({
  map,
  origin,
  trains,
  departureLabel,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const fallbackCanvas = useRef<HTMLCanvasElement>(null);
  const shadeCanvas = useRef<HTMLCanvasElement>(null);
  const mapStatus = useRef<HTMLDivElement>(null);
  const zoomControls = useRef<HTMLDivElement>(null);
  const credits = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [manualView, setManualView] = useState<View>();
  const drag = useRef<{ points: Map<number, MapPoint>; view: View; touch: boolean }>(undefined);
  const [dragging, setDragging] = useState(false);
  const view = manualView ?? focusedView(origin, trains, map.bounds, size);
  const scale = baseScale(size, map.bounds) * view.zoom * longitudeScale;
  const requestedTileLevel = railMapTileLevel(scale);
  const showMajorStations = size.width > 0 && requestedTileLevel < allStationLabelZoom;
  const lineNames = new Set(
    trains.flatMap((train) => train.paths.map(({ line }) => lineName(line))),
  );
  const [tileLevel, setTileLevel] = useState<number>();

  useEffect(() => {
    if (!size.width) return;
    const timer = window.setTimeout(() => setTileLevel(requestedTileLevel), 120);
    return () => window.clearTimeout(timer);
  }, [requestedTileLevel, size.width]);

  const displayTileLevel =
    tileLevel !== undefined && Math.abs(tileLevel - requestedTileLevel) <= 1
      ? tileLevel
      : requestedTileLevel;
  const tiles = size.width ? visibleRailMapTiles(view.center, size, scale, displayTileLevel) : [];

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = canvas.current;
    const background = fallbackCanvas.current;
    const shadeLayer = shadeCanvas.current;
    const ctx = element?.getContext('2d');
    const fallback = background?.getContext('2d');
    const shade = shadeLayer?.getContext('2d');
    if (
      !element ||
      !background ||
      !shadeLayer ||
      !ctx ||
      !fallback ||
      !shade ||
      !size.width ||
      !size.height
    )
      return;
    const { width, height } = size;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    for (const [layer, context] of [
      [element, ctx],
      [background, fallback],
      [shadeLayer, shade],
    ] as const) {
      if (layer.width !== pixelWidth) layer.width = pixelWidth;
      if (layer.height !== pixelHeight) layer.height = pixelHeight;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
    }
    const centerLatitude = mercatorLatitude(view.center[1]);
    const projectMercator = ([lon, projectedLatitude]: MapPoint): MapPoint => [
      width / 2 + (lon - view.center[0]) * scale,
      height / 2 - (projectedLatitude - centerLatitude) * scale,
    ];
    const project = ([lon, lat]: MapPoint): MapPoint =>
      projectMercator([lon, mercatorLatitude(lat)]);
    const trace = (path: CanvasPath, points: MapPoint[]) => {
      if (points.length < 2) return;
      path.moveTo(...points[0]);
      for (const point of points.slice(1)) path.lineTo(...point);
    };
    fallback.strokeStyle = '#c9d2de';
    fallback.lineWidth = view.zoom > 3 ? 1.25 : 0.9;
    fallback.beginPath();
    for (const path of map.paths) trace(fallback, path.map(project));
    fallback.stroke();

    const outside = new Path2D();
    outside.rect(0, 0, width, height);
    for (const ring of regionRings) {
      trace(outside, ring.map(projectMercator));
      outside.closePath();
    }
    shade.fillStyle = 'rgb(0 0 0 / 50%)';
    shade.fill(outside, 'evenodd');

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const layers = trains.flatMap((train) =>
      train.paths.map((path) => ({
        name: lineName(path.line),
        points: path.coordinates.map(project),
        color: railMapPathColor(path),
      })),
    );
    const strokeWidth = 4.5;
    for (const { points } of layers) {
      ctx.beginPath();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = strokeWidth + 3;
      trace(ctx, points);
      ctx.stroke();
    }
    for (const { points, color } of layers) {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = strokeWidth;
      trace(ctx, points);
      ctx.stroke();
    }
    const occupied: RailMapLabelBox[] = [];
    const canvasBounds = element.getBoundingClientRect();
    function reserveOverlay(overlay: HTMLElement | null) {
      if (!overlay) return;
      const bounds = overlay.getBoundingClientRect();
      occupied.push({
        left: bounds.left - canvasBounds.left - 4,
        top: bounds.top - canvasBounds.top - 4,
        right: bounds.right - canvasBounds.left + 4,
        bottom: bounds.bottom - canvasBounds.top + 4,
      });
    }
    reserveOverlay(credits.current);
    reserveOverlay(mapStatus.current);
    reserveOverlay(zoomControls.current);
    drawRailMapStations(ctx, size, requestedTileLevel, project, origin, trains, occupied);
    drawRailMapLineLabels(ctx, size, layers, occupied);
  }, [map, origin, requestedTileLevel, scale, size, trains, view.center, view.zoom]);

  function zoom(factor: number) {
    setManualView({ ...view, zoom: Math.max(1, Math.min(maxZoom, view.zoom * factor)) });
  }

  function pan(center: MapPoint, zoomLevel: number, dx: number, dy: number) {
    const pixelsPerDegree = baseScale(size, map.bounds) * zoomLevel * longitudeScale;
    const next: View = {
      center: [
        Math.max(map.bounds[0], Math.min(map.bounds[2], center[0] - dx / pixelsPerDegree)),
        Math.max(
          map.bounds[1],
          Math.min(
            map.bounds[3],
            geographicLatitude(mercatorLatitude(center[1]) + dy / pixelsPerDegree),
          ),
        ),
      ],
      zoom: zoomLevel,
    };
    setManualView(next);
    return next;
  }

  function beginDrag(event: PointerEvent<HTMLCanvasElement>) {
    const touch = event.pointerType === 'touch';
    if (
      event.button !== 0 ||
      (drag.current && (!touch || !drag.current.touch || drag.current.points.size >= 2))
    )
      return;
    drag.current ??= { view, touch, points: new Map() };
    drag.current.points.set(event.pointerId, [event.clientX, event.clientY]);
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }

  function moveDrag(event: PointerEvent<HTMLCanvasElement>) {
    const active = drag.current;
    const previous = active?.points.get(event.pointerId);
    if (!active || !previous) return;
    const [x, y] = previous;
    const { clientX, clientY } = event;
    active.points.set(event.pointerId, [clientX, clientY]);
    let dx = clientX - x;
    let dy = clientY - y;
    let level = active.view.zoom;
    const other = [...active.points].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const [otherX, otherY] = other;
      const before = Math.hypot(x - otherX, y - otherY);
      const after = Math.hypot(clientX - otherX, clientY - otherY);
      level = Math.max(1, Math.min(maxZoom, (level * after) / Math.max(1, before)));
      const factor = level / active.view.zoom;
      const bounds = event.currentTarget.getBoundingClientRect();
      const offsetX = (x + otherX) / 2 - bounds.left - bounds.width / 2;
      const offsetY = (y + otherY) / 2 - bounds.top - bounds.height / 2;
      // Keep the map point under the midpoint anchored while the fingers move and zoom.
      dx = dx / 2 + offsetX * (1 - factor);
      dy = dy / 2 + offsetY * (1 - factor);
    }
    active.view = pan(active.view.center, level, dx, dy);
  }

  function finishDrag(event: PointerEvent<HTMLCanvasElement>) {
    if (!drag.current?.points.delete(event.pointerId) || drag.current.points.size) return;
    drag.current = undefined;
    setDragging(false);
  }

  function handleKeys(event: KeyboardEvent<HTMLCanvasElement>) {
    const movement = {
      ArrowUp: [0, 48],
      ArrowDown: [0, -48],
      ArrowLeft: [48, 0],
      ArrowRight: [-48, 0],
    }[event.key];
    if (movement) pan(view.center, view.zoom, movement[0], movement[1]);
    else if (event.key === '+' || event.key === '=') zoom(1.4);
    else if (event.key === '-') zoom(1 / 1.4);
    else if (event.key === 'Home') setManualView(undefined);
    else return;
    event.preventDefault();
  }

  return (
    <div className="rail-map-viewport">
      <canvas className="rail-map-fallback" ref={fallbackCanvas} aria-hidden="true" />
      <div className="rail-map-tiles" aria-hidden="true">
        {tiles.map(({ url, ...rectangle }) => (
          <img
            key={url}
            src={url}
            style={rectangle}
            alt=""
            referrerPolicy="no-referrer"
            draggable={false}
            onError={(event) => {
              event.currentTarget.hidden = true;
            }}
          />
        ))}
      </div>
      <canvas className="rail-map-shade" ref={shadeCanvas} aria-hidden="true" />
      <canvas
        ref={canvas}
        className="rail-map-canvas"
        data-dragging={dragging || undefined}
        tabIndex={0}
        aria-label={`関東の路線図。現在駅は${origin.name}。${lineNames.size ? `経由路線は${[...lineNames].join('、')}。` : ''}矢印キーで移動、プラスとマイナスで拡大・縮小`}
        onPointerDown={beginDrag}
        onPointerMove={moveDrag}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onLostPointerCapture={finishDrag}
        onKeyDown={handleKeys}
      />
      <div className="rail-map-top">
        {(departureLabel || showMajorStations) && (
          <div ref={mapStatus} className="rail-map-status">
            {departureLabel && <span className="rail-map-departure-label">{departureLabel}</span>}
            {showMajorStations && <span className="rail-map-station-detail">主要駅のみ表示中</span>}
          </div>
        )}
        <div ref={zoomControls} className="rail-map-zoom" role="group" aria-label="地図の操作">
          <button type="button" aria-label="地図を拡大" onClick={() => zoom(1.4)}>
            ＋
          </button>
          <button type="button" aria-label="地図を縮小" onClick={() => zoom(1 / 1.4)}>
            −
          </button>
          <button
            type="button"
            className="rail-map-fit"
            aria-label="経路全体"
            title="選択した経路を画面に収める"
            onClick={() => setManualView(undefined)}
          >
            <CornersOutIcon size={18} weight="bold" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div ref={credits} className="rail-map-credits">
        <a
          href="https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto"
          target="_blank"
          rel="noreferrer"
        >
          背景写真 国土地理院
        </a>{' '}
        <span>Landsat 8（GSI、TSIC、GEO Grid/AIST、USGS）、海底地形（GEBCO）</span>{' '}
        <a href={map.source.url} target="_blank" rel="noreferrer">
          {map.source.name}（{map.source.license}）
        </a>{' '}
        <a href={kantoRegion.source.url} target="_blank" rel="noreferrer">
          {kantoRegion.source.name}
        </a>{' '}
        <a href="https://mkuran.pl/gtfs/" target="_blank" rel="noreferrer">
          直通データ 東京広域鉄道GTFS
        </a>{' '}
        <a
          href={`${import.meta.env.BASE_URL}licenses/tokyo-rail-gtfs.txt`}
          target="_blank"
          rel="noreferrer"
        >
          MIT
        </a>
      </div>
    </div>
  );
});
