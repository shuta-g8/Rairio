import { readFile, writeFile } from 'node:fs/promises';
import { format, resolveConfig } from 'prettier';

// Download the full TopoJSON from tjDownloadURL in the geoBoundaries JPN ADM1 metadata:
// https://www.geoboundaries.org/api/current/gbOpen/JPN/ADM1/
// Source boundary JPN-ADM1-47310658 (2017), OpenStreetMap / Wambacher, ODbL 1.0.
const input = process.argv[2] ?? '.cache/rail-map/geoboundaries-jpn-adm1.topojson';
const output = 'assets/rail-map/kanto-region.json';
const prefectures = new Set(['JP-08', 'JP-09', 'JP-10', 'JP-11', 'JP-12', 'JP-13', 'JP-14']);
const bounds = [138.25, 34.68, 141.15, 37.32];
const toleranceMeters = 18;
const source = {
  name: '© OpenStreetMap contributors（geoBoundaries）',
  url: 'https://www.openstreetmap.org/copyright',
  license: 'ODbL 1.0',
};

const topology = JSON.parse(await readFile(input, 'utf8'));
const { scale, translate } = topology.transform;

function decodeArc(index) {
  const arc = topology.arcs[index < 0 ? ~index : index];
  let x = 0;
  let y = 0;
  const coordinates = arc.map(([dx, dy]) => {
    x += dx;
    y += dy;
    return [x, y];
  });
  return index < 0 ? coordinates.reverse() : coordinates;
}

function toLonLat([x, y]) {
  return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
}

function intersectsMap(ring) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lon, lat] of ring) {
    west = Math.min(west, lon);
    south = Math.min(south, lat);
    east = Math.max(east, lon);
    north = Math.max(north, lat);
  }
  return east >= bounds[0] && north >= bounds[1] && west <= bounds[2] && south <= bounds[3];
}

function distanceSquared(point, start, end) {
  // Near Kanto's latitude, one degree is roughly 90 km east-west and 111 km north-south.
  const dx = (end[0] - start[0]) * 90_000;
  const dy = (end[1] - start[1]) * 111_000;
  const px = (point[0] - start[0]) * 90_000;
  const py = (point[1] - start[1]) * 111_000;
  const length = dx * dx + dy * dy;
  const fraction = length ? Math.max(0, Math.min(1, (px * dx + py * dy) / length)) : 0;
  return (px - fraction * dx) ** 2 + (py - fraction * dy) ** 2;
}

function side(a, b, point) {
  return (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]);
}

function restoreCrossings(ring, keep) {
  let restored;
  do {
    restored = false;
    const indices = [...keep].sort((a, b) => a - b);
    const segments = indices.slice(1).map((end, i) => {
      const start = indices[i];
      const a = ring[start];
      const b = ring[end];
      return {
        start,
        end,
        a,
        b,
        west: Math.min(a[0], b[0]),
        east: Math.max(a[0], b[0]),
        south: Math.min(a[1], b[1]),
        north: Math.max(a[1], b[1]),
      };
    });
    segments.sort((a, b) => a.west - b.west);
    for (let i = 0; i < segments.length; i++) {
      const a = segments[i];
      for (let j = i + 1; j < segments.length && segments[j].west <= a.east; j++) {
        const b = segments[j];
        if (b.south > a.north || a.south > b.north) continue;
        if (side(a.a, a.b, b.a) * side(a.a, a.b, b.b) >= 0) continue;
        if (side(b.a, b.b, a.a) * side(b.a, b.b, a.b) >= 0) continue;
        // Recover source detail where simplification crosses a narrow inlet.
        for (const { start, end } of [a, b]) {
          const midpoint = Math.floor((start + end) / 2);
          if (keep.has(midpoint)) continue;
          keep.add(midpoint);
          restored = true;
        }
      }
    }
  } while (restored);
}

function simplify(ring) {
  const keep = new Set([0, ring.length - 1]);
  const ranges = [[0, ring.length - 1]];
  while (ranges.length) {
    const [start, end] = ranges.pop();
    let greatestDistance = toleranceMeters ** 2;
    let furthest;
    for (let i = start + 1; i < end; i++) {
      const distance = distanceSquared(ring[i], ring[start], ring[end]);
      if (distance > greatestDistance) {
        greatestDistance = distance;
        furthest = i;
      }
    }
    if (furthest === undefined) continue;
    keep.add(furthest);
    ranges.push([start, furthest], [furthest, end]);
  }
  restoreCrossings(ring, keep);
  return ring.filter((_, i) => keep.has(i));
}

const outlineArcs = new Set();
for (const { properties, type, arcs } of topology.objects.JPNADM1gbOpen.geometries) {
  if (!prefectures.delete(properties.shapeISO)) continue;
  const polygons = type === 'Polygon' ? [arcs] : arcs;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      for (const index of ring) {
        // Two prefectures traverse a shared TopoJSON arc in opposite directions.
        if (!outlineArcs.delete(~index)) outlineArcs.add(index);
      }
    }
  }
}
if (prefectures.size) throw new Error(`Missing prefectures: ${[...prefectures].join(', ')}`);

const rings = [];
function addRing(coordinates) {
  const ring = coordinates
    .map((point) => toLonLat(point).map((value) => Math.round(value * 1e5) / 1e5))
    .filter(
      ([lon, lat], i, rounded) => i === 0 || lon !== rounded[i - 1][0] || lat !== rounded[i - 1][1],
    );
  if (!intersectsMap(ring)) return;
  const simplified = simplify(ring);
  if (simplified.length >= 4) rings.push(simplified);
}

const arcsByStart = new Map();
for (const index of outlineArcs) {
  const arc = decodeArc(index);
  const start = arc[0].join(',');
  if (start === arc.at(-1).join(',')) {
    addRing(arc);
    continue;
  }
  if (arcsByStart.has(start)) throw new Error(`Ambiguous boundary at ${start}`);
  arcsByStart.set(start, arc);
}

while (arcsByStart.size) {
  const start = arcsByStart.keys().next().value;
  let point = start;
  const ring = [];
  do {
    const arc = arcsByStart.get(point);
    if (!arc) throw new Error(`Open boundary at ${point}`);
    arcsByStart.delete(point);
    for (const coordinate of arc.slice(0, -1)) ring.push(coordinate);
    point = arc.at(-1).join(',');
  } while (point !== start);
  ring.push(ring[0]);
  addRing(ring);
}
if (!rings.length) throw new Error('No boundaries found in the map bounds');

const formatted = await format(JSON.stringify({ rings, source }), {
  ...(await resolveConfig(output)),
  filepath: output,
});
await writeFile(output, formatted);
console.log(`Prepared ${rings.length} boundary rings (${Buffer.byteLength(formatted)} bytes)`);
