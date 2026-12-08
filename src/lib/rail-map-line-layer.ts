import type { MapPoint } from './rail-map-preview';
import type { RailMapLabelBox } from './rail-map-station-layer';

type LineLayer = { name: string; points: MapPoint[]; color: string };
type LineSegment = { from: MapPoint; dx: number; dy: number; length: number };

function visibleSegment(
  from: MapPoint,
  to: MapPoint,
  width: number,
  height: number,
): LineSegment | undefined {
  let start = 0;
  let end = 1;
  for (const [axis, limit] of [width, height].entries()) {
    const delta = to[axis] - from[axis];
    if (!delta) {
      if (from[axis] < 0 || from[axis] > limit) return;
      continue;
    }
    const near = -from[axis] / delta;
    const far = (limit - from[axis]) / delta;
    start = Math.max(start, Math.min(near, far));
    end = Math.min(end, Math.max(near, far));
    if (start >= end) return;
  }
  const rawX = to[0] - from[0];
  const rawY = to[1] - from[1];
  const dx = (end - start) * rawX;
  const dy = (end - start) * rawY;
  const length = Math.hypot(dx, dy);
  if (!length) return;
  return { from: [from[0] + start * rawX, from[1] + start * rawY], dx, dy, length };
}

function findLineLabel(
  segments: LineSegment[],
  width: number,
  height: number,
  labelWidth: number,
  labelHeight: number,
  occupied: RailMapLabelBox[],
): RailMapLabelBox | undefined {
  const totalLength = segments.reduce((total, segment) => total + segment.length, 0);
  for (const fraction of [0.5, 0.33, 0.67, 0.18, 0.82, 0.06, 0.94]) {
    let distance = totalLength * fraction;
    const segment = segments.find((part) => {
      if (distance <= part.length) return true;
      distance -= part.length;
      return false;
    });
    if (!segment) continue;
    const { from, dx, dy, length } = segment;
    const x = from[0] + (distance / length) * dx;
    const y = from[1] + (distance / length) * dy;
    const normalX = dy / length;
    const normalY = -dx / length;
    const directions = [
      [normalX, normalY],
      [-normalX, -normalY],
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
      [-Math.SQRT1_2, -Math.SQRT1_2],
      [Math.SQRT1_2, -Math.SQRT1_2],
      [-Math.SQRT1_2, Math.SQRT1_2],
      [Math.SQRT1_2, Math.SQRT1_2],
    ];

    for (const gap of [7, 18, 28, 40]) {
      for (const [offsetX, offsetY] of directions) {
        const radius = (Math.abs(offsetX) * labelWidth + Math.abs(offsetY) * labelHeight) / 2;
        const left = x + offsetX * (radius + gap) - labelWidth / 2;
        const top = y + offsetY * (radius + gap) - labelHeight / 2;
        const right = left + labelWidth;
        const bottom = top + labelHeight;
        if (left < 5 || right > width - 5 || top < 5 || bottom > height - 5) continue;
        if (
          !occupied.some(
            (box) =>
              left - 3 < box.right &&
              right + 3 > box.left &&
              top - 3 < box.bottom &&
              bottom + 3 > box.top,
          )
        ) {
          return { left, top, right, bottom };
        }
      }
    }
  }
}

export function drawRailMapLineLabels(
  ctx: CanvasRenderingContext2D,
  { width, height }: { width: number; height: number },
  layers: LineLayer[],
  occupied: RailMapLabelBox[],
) {
  const lines = new Map<string, { color: string; segments: LineSegment[] }>();
  for (const { name, color, points } of layers) {
    const line = lines.get(name) ?? { color, segments: [] };
    for (let index = 1; index < points.length; index++) {
      const segment = visibleSegment(points[index - 1], points[index], width, height);
      if (segment) line.segments.push(segment);
    }
    lines.set(name, line);
  }

  const labelHeight = 24;
  ctx.font = '700 18px sans-serif';
  for (const [name, { color, segments }] of lines) {
    if (!segments.length) continue;
    const labelWidth = Math.ceil(ctx.measureText(name).width) + 6;
    const label = findLineLabel(segments, width, height, labelWidth, labelHeight, occupied);
    if (!label) continue;
    const { left, top } = label;
    occupied.push(label);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 4;
    ctx.fillStyle = color;
    ctx.strokeText(name, left + 3, top + 18);
    ctx.fillText(name, left + 3, top + 18);
  }
}
