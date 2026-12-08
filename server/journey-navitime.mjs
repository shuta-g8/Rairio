import { isUniqueKantoStation, stationDistance, stationNameKey } from './journey-stations.mjs';
import { japaneseLabel } from './journey-transitous.mjs';

export const navitimeHost = 'navitime-route-totalnavi.p.rapidapi.com';

// Reviewed equivalences between the providers. Other routes require identical line names.
const alternateLines = new Map([
  [
    'jp-tokyo-rail_JR-East.Tokaido',
    ['東海道本線(東京-熱海)', '東海道本線(上野東京ライン)', '上野東京ライン'],
  ],
  ['jp-tokyo-rail_JR-East.Yokosuka', ['横須賀線・総武線快速']],
  [
    'jp-tokyo-rail_JR-East.KeihinTohokuNegishi',
    ['京浜東北線・根岸線', '京浜東北・根岸線', '京浜東北線'],
  ],
  ['jp-tokyo-rail_JR-East.Utsunomiya', ['宇都宮線〔東北本線〕（東京-宇都宮）']],
  ['jp-tokyo-rail_JR-East.ShonanShinjuku', ['湘南新宿ライン(宇都宮-逗子)']],
  ['jp-tokyo-rail_JR-East.Nambu', ['南武線(川崎-立川)']],
  ['jp-tokyo-rail_JR-East.ChuoSobuLocal', ['中央総武線各停', '総武線各停(御茶ノ水-錦糸町)']],
  ['jp-tokyo-rail_Toei.Arakawa', ['都電荒川線']],
]);
const lineKey = (name) =>
  japaneseLabel(name)
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/^(?:JR|東京メトロ|都営地下鉄|都営)/, '')
    .replace(/(?:内回り|外回り)$/, '')
    .replace(/^大江戸線\((?:環状部|放射部)\)$/, '大江戸線');

const navitimeStationKey = (name) =>
  stationNameKey(name).replace(/^(豊島園|両国)〔(?:都営)?大江戸線〕$/, '$1');

const utsunomiyaTakasakiSharedStations = new Set([
  '東京',
  '上野',
  '尾久',
  '赤羽',
  '浦和',
  'さいたま新都心',
  '大宮',
]);

function matchesStation(point, link, expected, points) {
  if (point?.type !== 'point' || (link?.id && point.node_id && link.id !== point.node_id))
    return false;
  const expectedName = stationNameKey(expected.name);
  if (navitimeStationKey(point.name) !== expectedName) return false;
  if (link?.name && navitimeStationKey(link.name) !== expectedName) return false;
  if (point.coord != null) return stationDistance(point.coord, expected) <= 500;
  // Link endpoints contain IDs and names. Use coordinates elsewhere in this same
  // response only if the ID and name agree.
  const id = point.node_id ?? link?.id;
  const anchors = id && points.get(id);
  return Boolean(anchors?.length && anchorsMatch(anchors, expected));
}

function anchorsMatch(anchors, expected) {
  return anchors.every(
    (anchor) =>
      navitimeStationKey(anchor.name) === stationNameKey(expected.name) &&
      stationDistance(anchor.coord, expected) <= 500,
  );
}

function expectedLineNames(expected) {
  const names = [expected.line, ...(alternateLines.get(expected.routeId) ?? [])].map(lineKey);
  // NAVITIME's link names the common track even when the train's line differs.
  if (
    ['jp-tokyo-rail_JR-East.Utsunomiya', 'jp-tokyo-rail_JR-East.Takasaki'].includes(
      expected.routeId,
    ) &&
    [expected.from, expected.to].every(({ name }) =>
      utsunomiyaTakasakiSharedStations.has(stationNameKey(name)),
    )
  )
    names.push(lineKey('宇都宮線〔東北本線〕・ＪＲ上野東京ライン'));
  return names;
}

function matchesRide(section, links, from, to, expected, points) {
  const first = links[0];
  const last = links.at(-1);
  const names = expectedLineNames(expected);
  if (
    links.length > 1 &&
    !links.every(
      (link, index) =>
        names.includes(lineKey(link?.name)) &&
        (index === 0 || (link?.from?.id && link.from.id === links[index - 1]?.to?.id)),
    )
  )
    return false;
  const labels = [section.line_name, last?.name];
  if (!lineKey(last?.name)) labels.push(section.transport?.name, section.transport?.self_name);
  return (
    labels.some((name) => names.includes(lineKey(name))) &&
    matchesStation(from, first?.from, expected.from, points) &&
    matchesStation(to, last?.to, expected.to, points)
  );
}

function matchesThroughBoundary(arrival, departure, expectedArrival, expectedDeparture, points) {
  if (!arrival?.id || arrival.id !== departure?.id) return false;
  const name = stationNameKey(expectedArrival.name);
  if (
    !name ||
    name !== stationNameKey(expectedDeparture.name) ||
    name !== navitimeStationKey(arrival.name) ||
    name !== navitimeStationKey(departure.name) ||
    stationDistance(expectedArrival, expectedDeparture) > 500
  )
    return false;
  const anchors = points.get(arrival.id);
  return anchors
    ? anchorsMatch(anchors, expectedArrival) && anchorsMatch(anchors, expectedDeparture)
    : isUniqueKantoStation(expectedArrival) && isUniqueKantoStation(expectedDeparture);
}

function matchesThroughRides(links, from, to, rides, points) {
  // NAVITIME can put several railway links of one train into a single move.
  return (
    links.length >= 2 &&
    links.length === rides.length &&
    matchesStation(from, links[0]?.from, rides[0].from, points) &&
    matchesStation(to, links.at(-1)?.to, rides.at(-1).to, points) &&
    links.every((link, index) => {
      const ride = rides[index];
      return (
        expectedLineNames(ride).includes(lineKey(link?.name)) &&
        (index === 0 ||
          (ride.through &&
            matchesThroughBoundary(
              links[index - 1]?.to,
              link?.from,
              rides[index - 1].to,
              ride.from,
              points,
            )))
      );
    })
  );
}

function matchesRides(sections, rideIndices, changes, candidate, points) {
  let offset = 0;
  for (const [index, position] of rideIndices.entries()) {
    const ride = candidate.rides[offset];
    if (!ride || (index > 0 && changes[index - 1] !== !ride.through)) return false;
    const section = sections[position];
    const from = sections[position - 1];
    const to = sections[position + 1];
    const links = Array.isArray(section.transport?.links) ? section.transport.links : [];
    if (matchesRide(section, links, from, to, ride, points)) {
      offset++;
    } else {
      const rides = candidate.rides.slice(offset, offset + links.length);
      if (!matchesThroughRides(links, from, to, rides, points)) return false;
      offset += links.length;
    }
  }
  return offset === candidate.rides.length;
}

function isOrdinaryRailSection(section) {
  return (
    ['local_train', 'rapid_train'].includes(section.move) &&
    !section.transport?.fare_detail?.some?.(
      (detail) => detail?.default_extra_fare === true && detail.fare !== 0,
    )
  );
}

const positiveYen = (value) => (Number.isSafeInteger(value) && value > 0 ? value : undefined);

function price(move) {
  const ticket =
    positiveYen(move?.reference_fare?.lowest_total_ticket) ?? positiveYen(move?.fare?.unit_0);
  if (ticket === undefined) return;
  const ic = positiveYen(move?.reference_fare?.lowest_total_ic) ?? positiveYen(move?.fare?.unit_48);
  return { ticket, ic };
}

export function matchJourneyFares(items, expected) {
  const quotes = new Map();
  const routes = items.slice(0, 10);
  const points = new Map();
  for (const item of routes) {
    const sections = Array.isArray(item?.sections) ? item.sections.slice(0, 60) : [];
    for (const point of [item?.summary?.start, item?.summary?.goal, ...sections]) {
      if (point?.type !== 'point' || !point.node_id || point.coord == null) continue;
      const anchors = points.get(point.node_id) ?? [];
      anchors.push(point);
      points.set(point.node_id, anchors);
    }
  }
  for (const item of routes) {
    const sections = item?.sections;
    if (!Array.isArray(sections) || sections.length > 60) continue;
    const rideIndices = sections.flatMap((section, index) =>
      section?.type === 'move' && section.move !== 'walk' ? [index] : [],
    );
    if (!rideIndices.length || !rideIndices.every((i) => isOrdinaryRailSection(sections[i])))
      continue;
    const move = item.summary?.move;
    const flags = rideIndices.slice(0, -1).map((index) => sections[index].next_transit);
    const transfers = move?.transit_count ?? flags.filter((flag) => flag === true).length;
    const changes = flags.map((flag) => flag ?? transfers === flags.length);
    if (changes.filter(Boolean).length !== transfers) continue;
    const fare = price(move);
    if (!fare) continue;
    for (const candidate of expected) {
      if (
        rideIndices.length > candidate.rides.length ||
        transfers !== candidate.transfers ||
        !matchesRides(sections, rideIndices, changes, candidate, points)
      )
        continue;
      const previous = quotes.get(candidate.id);
      if (
        previous === null ||
        (previous &&
          (previous.ticket !== fare.ticket ||
            (previous.ic !== undefined && fare.ic !== undefined && previous.ic !== fare.ic)))
      ) {
        quotes.set(candidate.id, null);
      } else {
        quotes.set(candidate.id, {
          id: candidate.id,
          ticket: fare.ticket,
          ic: fare.ic ?? previous?.ic,
        });
      }
    }
  }
  return [...quotes.values()].filter(Boolean);
}

export function navitimeFareUrl(query) {
  const position = ({ lat, lon }) => `${lat.toFixed(5)},${lon.toFixed(5)}`;
  const url = new URL(`https://${navitimeHost}/route_transit`);
  url.search = new URLSearchParams({
    start: position(query.from.points[0]),
    goal: position(query.to.points[0]),
    start_time: query.time + ':00',
    limit: '10',
    coord_unit: 'degree',
  });
  if (query.conventionalOnly) url.searchParams.set('unuse', 'superexpress_train');
  return url;
}
