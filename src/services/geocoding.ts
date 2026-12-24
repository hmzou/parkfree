import Constants from 'expo-constants';
import { Coordinate } from '../types';
import { getLocale } from '../i18n';
import { fetchJson } from './http';
import { REGION_LAT_MAX, REGION_LAT_MIN, REGION_LNG_MAX, REGION_LNG_MIN } from './geo';

const MAPBOX_TOKEN = (Constants.expoConfig?.extra?.mapboxAccessToken as string) ?? '';
const GEOCODING_BASE = 'https://api.mapbox.com/geocoding/v5/mapbox.places';
const TIMEOUT_MS = 10_000;
export const MIN_QUERY_LENGTH = 3;

export interface GeocodingResult {
  placeName: string;
  latitude: number;
  longitude: number;
  /** Likely a business or landmark rather than an address */
  isBusiness: boolean;
  /** "Rideau Centre", without the rest of the address */
  shortName: string;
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
  return features.map(feature => {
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
