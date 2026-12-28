import Constants from 'expo-constants';
import { Coordinate } from '../types';
import { getLocale } from '../i18n';
import { cityName } from '../i18n/places';
import { prettyRoad } from '../i18n/roads';
import type { Place, PlaceKind } from './dataset';
import { fetchJson } from './http';
import { detectCity, inRegion, REGION_LAT_MAX, REGION_LAT_MIN, REGION_LNG_MAX, REGION_LNG_MIN } from './geo';
import { searchPlaces, searchWords } from './places';

const MAPBOX_TOKEN = (Constants.expoConfig?.extra?.mapboxAccessToken as string) ?? '';
const GEOCODING_BASE = 'https://api.mapbox.com/geocoding/v5/mapbox.places';
const TIMEOUT_MS = 10_000;
export const MIN_QUERY_LENGTH = 3;

export interface GeocodingResult {
  placeName: string;
  latitude: number;
  longitude: number;
  /** A business or landmark rather than an address */
  isBusiness: boolean;
  kind?: PlaceKind;
  /** "Rideau Centre", without the rest of the address */
  shortName: string;
}

const STREET_WORDS = new Set([
  'st', 'street', 'rue', 'ave', 'av', 'avenue', 'rd', 'road', 'chemin', 'dr', 'drive', 'promenade', 'blvd', 'boul',
  'boulevard', 'cres', 'crescent', 'croissant', 'pkwy', 'parkway', 'lane', 'terrace', 'terrasse', 'private',
]);

/** "111 Wellington" is an address; "Elgin St" is one too, but shops are called that as well. */
function addressLikeness(query: string): 'address' | 'street' | 'name' {
  if (/^\s*\d+\s+\S/.test(query)) return 'address';
  // "St. Laurent Centre" starts with one of these words, a street ends with it (or starts with "rue")
  const words = searchWords(query);
  return words.length > 1 && (STREET_WORDS.has(words[words.length - 1]) || (words[0] !== 'st' && STREET_WORDS.has(words[0])))
    ? 'street' : 'name';
}

const MAX_PLACES = 4;
const MAX_RESULTS = 7;

/** Places by that name in the map data, found without a connection. */
export function placeSuggestions(places: Place[], query: string, near: Coordinate): GeocodingResult[] {
  if (addressLikeness(query) === 'address') return [];
  const fr = getLocale() === 'fr';
  return searchPlaces(places, query, near, MAX_PLACES).map(({ name, nameFr, road, kind, lat, lng }) => ({
    shortName: (fr ? nameFr : null) ?? name,
    placeName: [prettyRoad(road), cityName(detectCity(lat, lng))].filter(Boolean).join(' · '),
    latitude: lat,
    longitude: lng,
    isBusiness: true,
    kind,
  }));
}

/** Places first, unless the driver typed the name of a street. */
export function mergeSuggestions(query: string, places: GeocodingResult[], addresses: GeocodingResult[]): GeocodingResult[] {
  const ordered = addressLikeness(query) === 'name' ? [...places, ...addresses] : [...addresses, ...places];
  return ordered.slice(0, MAX_RESULTS);
}

interface GeocodingFeature {
  place_type?: string[];
  text?: string;
  place_name?: string;
  /** [lng, lat] */
  center: [number, number];
}

/** Up to five places in Ottawa and Gatineau, the ones around `near` first. Throws when the service can't answer. */
export async function geocodeSuggestions(query: string, near: Coordinate, signal?: AbortSignal): Promise<GeocodingResult[]> {
  const text = query.trim();
  if (text.length < MIN_QUERY_LENGTH) return [];

  const params = new URLSearchParams({
    access_token: MAPBOX_TOKEN,
    country: 'ca',
    bbox: [REGION_LNG_MIN, REGION_LAT_MIN, REGION_LNG_MAX, REGION_LAT_MAX].join(','),
    // About a kilometre: enough to rank results, without sending where the person is
    proximity: `${near.longitude.toFixed(2)},${near.latitude.toFixed(2)}`,
    limit: '5',
    language: getLocale(),
  });
  const { features = [] } = await fetchJson(
    `${GEOCODING_BASE}/${encodeURIComponent(text)}.json?${params}`, TIMEOUT_MS, signal,
  ) as { features?: GeocodingFeature[] };
  // The box around both cities also holds towns the map knows nothing about, such as Kemptville
  return features.filter(({ center: [lng, lat] }) => inRegion(lat, lng)).map(feature => {
    const [longitude, latitude] = feature.center;
    const placeName = feature.place_name ?? text;
    const isBusiness = !!feature.place_type?.includes('poi');
    return {
      placeName,
      latitude,
      longitude,
      isBusiness,
      // For an address, `text` is only the street: "111" would be missing from "111 Wellington St"
      shortName: (isBusiness ? feature.text ?? placeName : placeName).split(',')[0].trim(),
    };
  });
}
