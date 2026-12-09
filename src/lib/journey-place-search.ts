import { STATIONS } from './stations.ts';
import { KANTO_NETWORK, PREFECTURES } from './kanto-network.ts';
import { servesToeiSurfaceRail } from '../../shared/journey-online.ts';
export const JOURNEY_PLACES = [
  ...STATIONS.map((s) => ({
    id: s.id,
    name: s.name,
    english: s.english,
    search: `${s.name} ${s.reading} ${s.english} `,
    lines: (s.memberships || []).map((m) => `Toei.${m.railwayId}`),
    detail: '都営地下鉄',
    toei: true,
  })),
  ...KANTO_NETWORK.stations
    .filter((s) => s.lines.some((l) => !['99301', '99302', '99303', '99304'].includes(l)))
    .flatMap((s) =>
      [...new Set([s.name, ...s.names])].map((name) => ({
        id: `kanto:${s.id}${name === s.name ? '' : `:${encodeURIComponent(name)}`}`,
        name: `${name}（${PREFECTURES[s.pref]}）`,
        english: name === s.name ? s.english[0] || '' : '',
        search: [name, ...(name === s.name ? [...s.reading, ...s.english] : [])].join(' '),
        lines: s.lines
          .filter((l) => !['99301', '99302', '99303', '99304'].includes(l))
          .slice(0, 4)
          .map((l) => `network:${l}`),
        detail: servesToeiSurfaceRail(s.lines) ? '東京都交通局' : '鉄道駅',
        toei: servesToeiSurfaceRail(s.lines),
      })),
    ),
];
const placesById = new Map(JOURNEY_PLACES.map((place) => [place.id, place]));
export const findJourneyPlace = (id: string) => placesById.get(id);
const prefectureSuffix = /（(東京都|神奈川県|埼玉県|千葉県|茨城県|栃木県|群馬県)）$/;
export const journeyPlaceName = (name: string) => name.replace(prefectureSuffix, '');
const prefecturesByName = new Map<string, Set<string>>();
for (const { name } of JOURNEY_PLACES) {
  const prefecture = prefectureSuffix.exec(name)?.[1];
  if (!prefecture) continue;
  const baseName = journeyPlaceName(name);
  const prefectures = prefecturesByName.get(baseName) ?? new Set<string>();
  prefectures.add(prefecture);
  prefecturesByName.set(baseName, prefectures);
}

export function journeyPlacePrefecture(name: string) {
  if ((prefecturesByName.get(journeyPlaceName(name))?.size ?? 0) > 1)
    return prefectureSuffix.exec(name)?.[1];
}

export function placeName(id: string) {
  const name = findJourneyPlace(id)?.name ?? '';
  return journeyPlacePrefecture(name) ? name : journeyPlaceName(name);
}
export const isExternalJourneyPlace = (id: string) =>
  id.startsWith('kanto:') || id.startsWith('jr:') || id.startsWith('line:');
export const normalizeJourneyPlace = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/\s/g, '');

interface IndexedPlace {
  place: (typeof JOURNEY_PLACES)[number];
  name: string;
  baseName: string;
  search: string;
}

let searchIndex: IndexedPlace[] | undefined;
function indexedPlaces() {
  return (searchIndex ??= JOURNEY_PLACES.map((place) => ({
    place,
    name: normalizeJourneyPlace(place.name),
    baseName: normalizeJourneyPlace(place.name.split('（')[0]),
    search: normalizeJourneyPlace(place.search),
  })));
}

export function searchJourneyPlaces(query: string) {
  const needle = normalizeJourneyPlace(query.replace(/[（(][^）)]*[）)]/g, ''));
  if (!needle) return [];
  const rank = (p: IndexedPlace) => (p.baseName === needle ? 0 : p.name.startsWith(needle) ? 1 : 2);
  return indexedPlaces()
    .filter((p) => p.search.includes(needle))
    .sort((a, b) => rank(a) - rank(b))
    .map((p) => p.place);
}
export function exactJourneyPlace(query: string) {
  const needle = normalizeJourneyPlace(query);
  if (!needle) return undefined;
  const places = indexedPlaces();
  const displayMatch = places.find((p) => p.name === needle);
  if (displayMatch) return displayMatch.place;
  const baseMatches = places.filter((p) => p.baseName === needle);
  return baseMatches.length === 1 ? baseMatches[0].place : undefined;
}
