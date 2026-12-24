import type { City } from '../types';

// Combined Ottawa + Gatineau service area
export const REGION_LAT_MIN = 45.2520;
export const REGION_LAT_MAX = 45.5505;
export const REGION_LNG_MIN = -76.3548;
export const REGION_LNG_MAX = -75.2467;

// Gatineau's west (Aylmer) and east (Masson-Angers) limits along the river
const GATINEAU_LNG_MIN = -76.0356;
const GATINEAU_LNG_MAX = -75.40;

/**
 * Approximate Ottawa River centreline as [lng, lat], west to east. The river is
 * the Ontario/Quebec border, so it separates Ottawa (south) from Gatineau
 * (north). Accurate to a few hundred metres, which is enough for a label.
 */
const OTTAWA_RIVER: [number, number][] = [
  [-76.36, 45.44],
  [-76.24, 45.48],
  [-76.10, 45.51],
  [-76.03, 45.475],
  [-75.95, 45.42],
  [-75.85, 45.375],
  [-75.80, 45.37],
  [-75.755, 45.395],
  [-75.72, 45.418],
  [-75.705, 45.43],
  [-75.69, 45.442],
  [-75.67, 45.462],
  [-75.65, 45.468],
  [-75.61, 45.478],
  [-75.50, 45.51],
  [-75.40, 45.53],
  [-75.24, 45.56],
];

function riverLatAt(lng: number): number {
  if (lng <= OTTAWA_RIVER[0][0]) return OTTAWA_RIVER[0][1];
  for (let i = 1; i < OTTAWA_RIVER.length; i++) {
    const [lng1, lat1] = OTTAWA_RIVER[i];
    if (lng <= lng1) {
      const [lng0, lat0] = OTTAWA_RIVER[i - 1];
      return lat0 + ((lng - lng0) / (lng1 - lng0)) * (lat1 - lat0);
    }
  }
  return OTTAWA_RIVER[OTTAWA_RIVER.length - 1][1];
}

/** Inside the area the map data covers */
export function inRegion(lat: number, lng: number): boolean {
  return lat >= REGION_LAT_MIN && lat <= REGION_LAT_MAX && lng >= REGION_LNG_MIN && lng <= REGION_LNG_MAX;
}

export function detectCity(lat: number, lng: number): City {
  if (!inRegion(lat, lng)) return 'Unknown';
  if (lat <= riverLatAt(lng)) return 'Ottawa';
  // North shore outside Gatineau is other Quebec municipalities
  return lng >= GATINEAU_LNG_MIN && lng <= GATINEAU_LNG_MAX ? 'Gatineau' : 'Unknown';
}

/**
 * Calculate distance between two coordinates in metres (Haversine).
 */
export function haversineMeters(
  lat1: number, lng1: number,
  lat2: number, lng2: number,
): number {
  const R = 6_371_000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
    Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
