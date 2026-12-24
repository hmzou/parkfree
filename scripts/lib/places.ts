/** Named places from OpenStreetMap, so the app can search for "Rideau Centre" without a paid service. */
import { detectCity } from '../../src/services/geo';
import type { Place, PlaceKind } from '../../src/services/dataset';
import { metresBetween, NearestSource } from './geometry';
import { BBox, OverpassElement, REGION_BBOX } from './overpass';
import type { RoadFinder } from './roadNames';

type Tags = Record<string, string>;

/** Tag values per kind, the most telling kinds first: a museum in a park is a museum. */
const KINDS: [PlaceKind, Record<string, string[]>][] = [
  ['landmark', {
    shop: ['mall', 'department_store'],
    amenity: [
      'hospital', 'university', 'college', 'conference_centre', 'exhibition_centre', 'events_venue', 'townhall', 'courthouse',
      'marketplace', 'casino',
    ],
    aeroway: ['aerodrome', 'terminal'],
    tourism: ['museum', 'attraction', 'theme_park', 'zoo', 'aquarium'],
    leisure: ['stadium', 'water_park'],
    railway: ['station'],
    public_transport: ['station'],
  }],
  ['health', { amenity: ['clinic', 'doctors', 'dentist', 'pharmacy', 'veterinary'] }],
  ['school', { amenity: ['school', 'kindergarten', 'language_school', 'music_school'] }],
  ['culture', { amenity: ['arts_centre', 'cinema', 'theatre', 'library', 'music_venue'], tourism: ['gallery'] }],
  ['sport', { leisure: ['sports_centre', 'sports_hall', 'ice_rink', 'fitness_centre', 'bowling_alley', 'golf_course', 'swimming_area'] }],
  ['worship', { amenity: ['place_of_worship'] }],
  ['public', { amenity: ['community_centre', 'police', 'post_office', 'fire_station'], office: ['government', 'diplomatic'] }],
  ['stay', { tourism: ['hotel', 'motel', 'hostel', 'guest_house'] }],
  ['food', { amenity: ['restaurant', 'cafe', 'fast_food', 'bar', 'pub', 'food_court', 'ice_cream', 'nightclub'] }],
  ['shop', { amenity: ['bank'], shop: ['*'] }],
  ['park', { leisure: ['park', 'garden', 'nature_reserve', 'marina', 'beach_resort'], natural: ['beach'] }],
];

const NOT_SHOPS = new Set(['vacant', 'no', 'storage_rental']);

export function placeKind(tags: Tags): PlaceKind | null {
  for (const [kind, wanted] of KINDS) {
    for (const [key, values] of Object.entries(wanted)) {
      const value = tags[key];
      if (value && (values.includes(value) || (values[0] === '*' && !NOT_SHOPS.has(value)))) return kind;
    }
  }
  return null;
}

export function buildPlacesQuery(bbox: BBox = REGION_BBOX): string {
  const values = new Map<string, Set<string>>();
  for (const [, wanted] of KINDS) {
    for (const [key, list] of Object.entries(wanted)) {
      values.set(key, new Set([...(values.get(key) ?? []), ...list]));
    }
  }
  const filters = [...values].map(([key, list]) => (
    list.has('*') ? `nwr["name"]["${key}"];` : `nwr["name"]["${key}"~"^(${[...list].join('|')})$"];`
  ));
  return `[out:json][timeout:180][bbox:${bbox.south},${bbox.west},${bbox.north},${bbox.east}];(${filters.join('')});out center tags;`;
}

const isStation = (tags: Tags) => tags.railway === 'station' || tags.public_transport === 'station';
const SAYS_STATION = /station|gare|terminal/i;

const clean = (text: string | undefined) => (text ?? '').split(';')[0].replace(/\s+/g, ' ').trim();
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** A building and the point in front of its door are one place */
const SAME_PLACE_METRES = 250;
const NEAREST_ROAD_METRES = 100;
const MAX_NAME = 70;

export function parsePlaces(elements: OverpassElement[], findRoad: RoadFinder, nearestRoad: NearestSource): Place[] {
  // Areas know their centre better than a point somebody dropped
  const areasFirst = [...elements].sort((a, b) => Number(a.type === 'node') - Number(b.type === 'node'));
  const byName = new Map<string, Place[]>();
  for (const { lat, lon, center, tags = {} } of areasFirst) {
    const at = { lat: lat ?? center?.lat, lng: lon ?? center?.lon };
    const kind = placeKind(tags);
    if (!kind || at.lat === undefined || at.lng === undefined || detectCity(at.lat, at.lng) === 'Unknown') continue;
    let name = clean(tags['name:en']) || clean(tags.name);
    if (!plain(name) || name.length > MAX_NAME) continue;
    let nameFr = clean(tags['name:fr']) || clean(tags.name);
    if (isStation(tags)) {
      // A platform, such as "ST. LAURENT 4E"
      if (/ \d[A-Z]$/.test(name)) continue;
      // Stations are mapped by their bare name, such as "Airport"
      if (!SAYS_STATION.test(name)) name = `${name} Station`;
      if (!SAYS_STATION.test(nameFr)) nameFr = `Station ${nameFr}`;
    }
    const alias = clean(tags.short_name) || clean(tags.alt_name);

    const known = byName.get(plain(name)) ?? [];
    const here = [at.lng, at.lat];
    if (known.some(other => metresBetween([other.lng, other.lat], here) < SAME_PLACE_METRES)) continue;

    const place: Place = { kind, name, lat: at.lat, lng: at.lng };
    if (plain(nameFr) !== plain(name) && nameFr.length <= MAX_NAME) place.nameFr = nameFr;
    if (plain(alias) && !plain(name).includes(plain(alias)) && !plain(nameFr).includes(plain(alias))) place.alias = alias;
    const address = clean(tags['addr:street']);
    const road = address ? findRoad(address, here) ?? address : nearestRoad(here, NEAREST_ROAD_METRES)?.properties?.road;
    if (road) place.road = String(road);
    byName.set(plain(name), [...known, place]);
  }
  return [...byName.values()].flat();
}
