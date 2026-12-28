import type { City } from '../types';
import { GATINEAU_BORDER, OTTAWA_BORDER } from './cityBorders';

// One box around both cities: Ottawa reaches south to Burritts Rapids, Gatineau north past Buckingham
export const REGION_LAT_MIN = 44.96;
export const REGION_LAT_MAX = 45.60;
export const REGION_LNG_MIN = -76.36;
export const REGION_LNG_MAX = -75.24;

// The towns around them, where the map still has parking lots and places (Chelsea, Rockland, Russell…)
const AROUND = { south: 45.2520, north: 45.5505, west: -76.3548, east: -75.2467 };

/** Is the point inside the border? Counts how often a line going east from it crosses the border. */
function inside(border: [number, number][], lat: number, lng: number): boolean {
  let odd = false;
  for (let i = 0, j = border.length - 1; i < border.length; j = i++) {
    const [lng1, lat1] = border[i];
    const [lng2, lat2] = border[j];
    if (lat1 > lat !== lat2 > lat && lng < lng1 + ((lat - lat1) / (lat2 - lat1)) * (lng2 - lng1)) odd = !odd;
  }
  return odd;
}

/** 'Unknown' outside both cities, also in towns next to them: their rules are not known here. */
export function detectCity(lat: number, lng: number): City {
  if (inside(OTTAWA_BORDER, lat, lng)) return 'Ottawa';
  return inside(GATINEAU_BORDER, lat, lng) ? 'Gatineau' : 'Unknown';
}

// Roads along the border lie partly outside it: some 500 m to each side still count
const MARGIN = 0.005;
const STEPS = [[0, 0], [MARGIN, 0], [-MARGIN, 0], [0, MARGIN], [0, -MARGIN]];

/** Where the map has something to show: both cities up to their borders, and the towns around them. */
export function inRegion(lat: number, lng: number): boolean {
  return (lat >= AROUND.south && lat <= AROUND.north && lng >= AROUND.west && lng <= AROUND.east)
    || STEPS.some(([north, east]) => detectCity(lat + north, lng + east) !== 'Unknown');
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
