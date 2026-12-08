import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { format, resolveConfig } from 'prettier';

// Extract the UTF-8 RailroadSection GeoJSON from N02-25_GML.zip before running.
const input = process.argv[2] ?? '.cache/rail-map/N02-25_GML/UTF-8/N02-25_RailroadSection.geojson';
const output = 'assets/rail-map/kanto.json';
const bounds = [138.46, 34.9, 140.93, 37.12];
const source = {
  name: '国土交通省 国土数値情報「鉄道データ（2025年度版）」を加工',
  url: 'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html',
  license: 'CC BY 4.0',
};

function clipSegment(from, to) {
  let start = 0;
  let end = 1;
  for (let axis = 0; axis < 2; axis++) {
    const delta = to[axis] - from[axis];
    if (delta === 0) {
      if (from[axis] < bounds[axis] || from[axis] > bounds[axis + 2]) return;
      continue;
    }
    const a = (bounds[axis] - from[axis]) / delta;
    const b = (bounds[axis + 2] - from[axis]) / delta;
    start = Math.max(start, Math.min(a, b));
    end = Math.min(end, Math.max(a, b));
    if (start >= end) return;
  }
  const pointAt = (fraction) => from.map((value, i) => value + fraction * (to[i] - value));
  return [start === 0 ? from : pointAt(start), end === 1 ? to : pointAt(end)];
}

const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1];

function* clippedPaths(points) {
  let path = [];
  for (let i = 1; i < points.length; i++) {
    const segment = clipSegment(points[i - 1], points[i]);
    if (!segment) continue;
    const [from, to] = segment;
    if (path.length && samePoint(path.at(-1), from)) {
      path.push(to);
    } else {
      if (path.length) yield path;
      path = segment;
    }
  }
  if (path.length) yield path;
}

function segmentDistanceSquared(point, from, to) {
  // Scale longitude near central Kantō so tolerance is comparable on both axes.
  const dx = (to[0] - from[0]) * 0.81;
  const dy = to[1] - from[1];
  const x = (point[0] - from[0]) * 0.81;
  const y = point[1] - from[1];
  const lengthSquared = dx * dx + dy * dy;
  const position = lengthSquared ? Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared)) : 0;
  return (x - dx * position) ** 2 + (y - dy * position) ** 2;
}

function simplify(points) {
  const keep = new Set([0, points.length - 1]);
  const ranges = [[0, points.length - 1]];
  while (ranges.length) {
    const [start, end] = ranges.pop();
    let furthest = 0;
    let maximum = 0.0004 ** 2;
    for (let i = start + 1; i < end; i++) {
      const distance = segmentDistanceSquared(points[i], points[start], points[end]);
      if (distance <= maximum) continue;
      maximum = distance;
      furthest = i;
    }
    if (!furthest) continue;
    keep.add(furthest);
    ranges.push([start, furthest], [furthest, end]);
  }
  return points
    .filter((_, i) => keep.has(i))
    .map((point) => point.map((value) => Math.round(value * 1e5) / 1e5))
    .filter((point, i, rounded) => i === 0 || !samePoint(rounded[i - 1], point));
}

const { features } = JSON.parse(await readFile(input, 'utf8'));
const paths = [];
for (const { geometry } of features) {
  if (!geometry) continue;
  const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
  if (geometry.type !== 'LineString' && geometry.type !== 'MultiLineString') continue;
  for (const line of lines) {
    for (const clipped of clippedPaths(line)) {
      const path = simplify(clipped);
      if (path.length > 1) paths.push(path);
    }
  }
}
if (!paths.length) throw new Error('No railway sections found in the map bounds');
const formatted = await format(JSON.stringify({ bounds, paths, source }), {
  ...(await resolveConfig(output)),
  filepath: output,
});
await mkdir(dirname(output), { recursive: true });
await writeFile(output, formatted);
console.log(`Prepared ${paths.length} railway sections (${Buffer.byteLength(formatted)} bytes)`);
