"""Extract the Toei through-services from the Tokyo Rail GTFS archive.

Download https://mkuran.pl/gtfs/tokyo/rail.zip and pass the zip as the first argument.
The GTFS and schedules are MIT-licensed. See public/licenses/tokyo-rail-gtfs.txt.
"""

import csv
import hashlib
import io
import json
import re
import sys
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

ARCHIVE = Path(sys.argv[1] if len(sys.argv) > 1 else '.cache/rail-map/tokyo-rail.zip')
OUTPUT = Path('assets/rail-map/through.json')
TOEI = {'Toei.Asakusa', 'Toei.Mita', 'Toei.Shinjuku'}
ALIASES = {
    '羽田空港第1・第2ターミナル': '羽田空港第１・第２ターミナル(京急)',
    '成田空港': '成田空港(鉄道)',
    '笹塚': '笹塚',
}
WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']


def japanese(text):
    return re.split(r'\s+[A-Za-zÀ-ž]', text, maxsplit=1)[0]


def headsign(trip):
    match = re.fullmatch(r'\(([^)]+)\) (.+)', trip['trip_headsign'])
    if not match:
        return '', ''
    kind, name = map(japanese, match.groups())
    return kind, ALIASES.get(name, name)


def rounded(lon, lat):
    return [round(float(lon), 5), round(float(lat), 5)]


def service_minute(time):
    hours, minutes, _ = map(int, time.split(':'))
    return hours * 60 + minutes


def iso_date(compact):
    return f'{compact[:4]}-{compact[4:6]}-{compact[6:]}'


def unique_index(values, lookup, value):
    key = json.dumps(value, ensure_ascii=False, separators=(',', ':'))
    if key not in lookup:
        lookup[key] = len(values)
        values.append(value)
    return lookup[key]


with ZipFile(ARCHIVE) as archive:
    def table(name):
        with io.TextIOWrapper(archive.open(f'{name}.txt'), encoding='utf-8-sig') as stream:
            yield from csv.DictReader(stream)

    routes = {row['route_id']: row for row in table('routes')}
    stops = {row['stop_id']: row for row in table('stops')}
    trips = {row['trip_id']: row for row in table('trips')}
    continuations = defaultdict(set)
    for row in table('transfers'):
        if row['transfer_type'] == '4':  # GTFS defines this as an in-seat transfer.
            continuations[row['from_trip_id']].add(row['to_trip_id'])

    chains = {}
    for trip_id, trip in trips.items():
        if trip['route_id'] not in TOEI:
            continue
        kind, terminal = headsign(trip)
        if not kind or not terminal:
            continue
        chain = [trip_id]
        while len(continuations[chain[-1]]) == 1:
            [next_id] = continuations[chain[-1]]
            next_trip = trips.get(next_id)
            if not next_trip or next_id in chain or headsign(next_trip)[1] != terminal:
                break
            chain.append(next_id)
        if len(chain) > 1:
            chains[trip_id] = chain

    trip_ids = set().union(*chains.values())
    visits = defaultdict(list)
    for visit in table('stop_times'):
        if visit['trip_id'] in trip_ids:
            visits[visit['trip_id']].append(visit)
    for rows in visits.values():
        rows.sort(key=lambda row: int(row['stop_sequence']))

    shape_ids = {trips[trip_id]['shape_id'] for trip_id in trip_ids - chains.keys()}
    shapes = defaultdict(list)
    for point in table('shapes'):
        if point['shape_id'] in shape_ids:
            shapes[point['shape_id']].append(point)
    for points in shapes.values():
        points.sort(key=lambda point: int(point['shape_pt_sequence']))

    def stop_place(visit):
        stop = stops[visit['stop_id']]
        return {
            'name': japanese(stop['stop_name']),
            'coordinates': rounded(stop['stop_lon'], stop['stop_lat']),
        }

    def path_for(trip_id):
        data = trips[trip_id]
        route = routes[data['route_id']]
        rows = visits[trip_id]
        places = [stop_place(visit) for visit in rows]
        origin, end = (float(rows[index]['shape_dist_traveled']) for index in (0, -1))
        vertices = [places[0]['coordinates']]
        vertices += [
            rounded(point['shape_pt_lon'], point['shape_pt_lat'])
            for point in shapes[data['shape_id']]
            if origin < float(point['shape_dist_traveled']) < end
        ]
        vertices.append(places[-1]['coordinates'])
        path = [point for i, point in enumerate(vertices) if not i or point != vertices[i - 1]]
        return {
            'line': japanese(route['route_long_name']),
            'color': f"#{route['route_color']}",
            'coordinates': path,
            'stops': places[1:],
        }

    paths, path_indexes = [], {}
    patterns, pattern_indexes = [], {}
    services = []
    departures = defaultdict(lambda: defaultdict(list))
    for trip_id, chain in chains.items():
        trip = trips[trip_id]
        kind, terminal = headsign(trip)
        last_place = stop_place(visits[chain[-1]][-1])['name']
        if ALIASES.get(last_place, last_place) != terminal:
            continue  # Partial chains cannot establish travel to the advertised destination.
        sections = [path_for(leg) for leg in chain[1:]]
        if any(len(section['coordinates']) < 2 for section in sections):
            continue
        # Match transfers at the same physical station, even across operators' platform records.
        pairs = zip(chain, chain[1:])
        if any(
            stops[visits[a][-1]['stop_id']]['parent_station']
            != stops[visits[b][0]['stop_id']]['parent_station']
            for a, b in pairs
        ):
            continue
        pattern = unique_index(
            patterns, pattern_indexes,
            [unique_index(paths, path_indexes, section) for section in sections],
        )
        service = len(services)
        services.append([trip['service_id'], terminal, kind, trip['trip_short_name'], pattern])
        for visit in visits[trip_id][:-1]:
            minute = service_minute(visit['departure_time'])
            departures[visit['stop_id']][minute].append(service)

    calendars = {
        row['service_id']: [
            iso_date(row['start_date']),
            iso_date(row['end_date']),
            sum(2 ** index for index, day in enumerate(WEEK) if row[day] == '1'),
        ]
        for row in table('calendar')
    }
    exceptions = defaultdict(dict)
    for row in table('calendar_dates'):
        exceptions[iso_date(row['date'])][row['service_id']] = row['exception_type'] == '1'

if not departures or not paths:
    raise ValueError('No complete Toei through-services were found')

with ARCHIVE.open('rb') as archive:
    sha256 = hashlib.file_digest(archive, 'sha256').hexdigest()

asset = {
    'source': {'url': 'https://mkuran.pl/gtfs/tokyo/rail.zip', 'sha256': sha256},
    'paths': paths,
    'patterns': patterns,
    'services': services,
    'departures': departures,
    'calendars': calendars,
    'exceptions': exceptions,
}
OUTPUT.write_text(json.dumps(asset, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
print(f'Saved {len(paths)} distinct line sections and {len(patterns)} stopping patterns')
