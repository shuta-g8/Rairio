import type { MapPoint } from './rail-map-preview';

const tilePixels = 256;
const radians = Math.PI / 180;

export function mercatorLatitude(latitude: number) {
  const bounded = Math.max(-85.05112878, Math.min(85.05112878, latitude));
  return Math.asinh(Math.tan(bounded * radians)) / radians;
}

export function geographicLatitude(projectedLatitude: number) {
  return Math.atan(Math.sinh(projectedLatitude * radians)) / radians;
}

export function railMapTileLevel(pixelsPerDegree: number) {
  return Math.max(9, Math.min(18, Math.round(Math.log2((360 * pixelsPerDegree) / tilePixels))));
}

export function visibleRailMapTiles(
  [longitude, latitude]: MapPoint,
  { width, height }: { width: number; height: number },
  pixelsPerDegree: number,
  level: number,
) {
  const tileCount = 2 ** level;
  const side = (360 * pixelsPerDegree) / tileCount;
  const left = width / 2 - (longitude + 180) * pixelsPerDegree;
  const top = height / 2 - (180 - mercatorLatitude(latitude)) * pixelsPerDegree;
  const tiles = [];
  for (
    let x = Math.max(0, Math.floor(-left / side));
    x < tileCount && left + x * side < width;
    x++
  ) {
    for (
      let y = Math.max(0, Math.floor(-top / side));
      y < tileCount && top + y * side < height;
      y++
    ) {
      // Snap shared edges to the same screen pixel to avoid seams between tiles.
      const tileLeft = Math.round(left + x * side);
      const tileTop = Math.round(top + y * side);
      tiles.push({
        url: `https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${level}/${x}/${y}.jpg`,
        left: tileLeft,
        top: tileTop,
        width: Math.round(left + (x + 1) * side) - tileLeft,
        height: Math.round(top + (y + 1) * side) - tileTop,
      });
    }
  }
  return tiles;
}
