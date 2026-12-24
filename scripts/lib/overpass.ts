import { ParkingSpot, SpotType } from '../../src/types';
import { detectCity, REGION_LAT_MAX, REGION_LAT_MIN, REGION_LNG_MAX, REGION_LNG_MIN } from '../../src/services/geo';

const OVERPASS_ENDPOINTS = [
  // mail.ru has been the mirror that actually answers from this network
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const STREET_PARKING = new Set(['street_side', 'lane', 'on_street', 'layby']);

function parseSpotType(tags: Record<string, string>): SpotType {
  const parking = tags['parking'] ?? '';
  if (parking === 'multi-storey' || parking === 'underground' || parking === 'rooftop') return 'garage';
  if (STREET_PARKING.has(parking)) return 'street';
  // amenity=parking without a parking=* tag is almost always a surface lot
  return 'lot';
}

function hasSeasonalBan(tags: Record<string, string>): boolean {
  // Check for seasonal/winter parking bans in OSM tags
  const keys = Object.keys(tags);
  for (const key of keys) {
    if (
      key.startsWith('parking:condition') &&
      (tags[key] === 'no_parking' || tags[key] === 'no_stopping')
    ) {
      return true;
    }
  }
  // Also check maxstay with conditional
  if (tags['maxstay:conditional'] || tags['access:conditional']) return true;
  if (tags['parking:condition:winter'] === 'no_parking') return true;
  return false;
}

function extractTimeRestrictions(tags: Record<string, string>): string | null {
  const maxstay = tags['maxstay'];
  const restriction = tags['restriction'] ?? tags['parking:condition:default'];
  if (maxstay) return `Max ${maxstay}`;
  if (restriction && restriction !== 'free') return restriction;
  return null;
}

export interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export const REGION_BBOX: BBox = {
  south: REGION_LAT_MIN,
  west: REGION_LNG_MIN,
  north: REGION_LAT_MAX,
  east: REGION_LNG_MAX,
};

/** Free or possibly free parking in a bounding box (default: the whole region). */
export function buildRegionQuery(bbox: BBox = REGION_BBOX): string {
  const box = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
  return `
[out:json][timeout:90];
(
  nwr["amenity"="parking"]["fee"="no"](${box});
  nwr["amenity"="parking"][!"fee"](${box});
);
out center tags;
`.trim();
}

// Start with the mirror that answered last, so one dead mirror does not cost
// a full timeout on every request.
let preferredEndpoint = 0;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function askMirror(endpoint: string, query: string, timeoutMs: number): Promise<OverpassElement[]> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      // Overpass rejects requests without a descriptive User-Agent (HTTP 406)
      'User-Agent': 'ParkFree/1.0 (https://github.com/hmzou/parkfree)',
    },
    body: `data=${encodeURIComponent(query)}`,
    // An overloaded mirror can hold the connection open for minutes before answering 504
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const { elements, remark } = await response.json();
  // A query that ran out of time or memory still answers 200, with part of the elements
  if (!Array.isArray(elements) || /error|timed out/i.test(remark ?? '')) throw new Error(remark ?? 'no elements');
  return elements;
}

/** Asks each mirror in turn, and all of them again after a pause. Throws when none has the whole answer. */
export async function runOverpassQuery(
  query: string,
  { timeoutMs = 100_000, rounds = 4, pauseMs = 20_000 } = {},
): Promise<OverpassElement[]> {
  let lastError: unknown;
  for (let round = 0; round < rounds; round++) {
    if (round > 0) await sleep(pauseMs * round);
    for (let i = 0; i < OVERPASS_ENDPOINTS.length; i++) {
      const index = (preferredEndpoint + i) % OVERPASS_ENDPOINTS.length;
      try {
        const elements = await askMirror(OVERPASS_ENDPOINTS[index], query, timeoutMs);
        preferredEndpoint = index;
        return elements;
      } catch (err) {
        lastError = err;
      }
    }
  }
  throw new Error(`OpenStreetMap didn't answer: ${(lastError as Error).message}`);
}

const RESTRICTED_ACCESS = new Set(['private', 'customers', 'permit', 'delivery', 'no']);

/** Turn raw Overpass elements into free (or possibly free) Ottawa/Gatineau spots. */
export function parseOverpassElements(elements: OverpassElement[]): ParkingSpot[] {
  const spots: ParkingSpot[] = [];
  const seen = new Set<string>();

  for (const el of elements) {
    const elLat = el.lat ?? el.center?.lat;
    const elLng = el.lon ?? el.center?.lon;

    if (elLat == null || elLng == null) continue;

    const tags = el.tags ?? {};
    const fee = tags['fee'];

    // Any fee value other than "no" (e.g. "yes", "Mo-Fr 08:00-18:00") means paid at least sometimes
    if (fee !== undefined && fee !== 'no') continue;
    if (RESTRICTED_ACCESS.has(tags['access'] ?? '')) continue;

    const type = parseSpotType(tags);
    const feeUnknown = fee === undefined || tags['fee:conditional'] !== undefined;
    // Untagged garages in Ottawa/Gatineau are nearly always paid
    if (fee === undefined && type === 'garage') continue;

    const key = `${elLat.toFixed(5)}_${elLng.toFixed(5)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const city = detectCity(elLat, elLng);
    // Only include Ottawa + Gatineau
    if (city === 'Unknown') continue;

    const spot: ParkingSpot = {
      id: `osm_${el.type}_${el.id}`,
      source: 'osm',
      lat: elLat,
      lng: elLng,
      type,
      feeRequired: false,
      feeUnknown,
      timeRestrictions: extractTimeRestrictions(tags),
      seasonalBan: hasSeasonalBan(tags),
      occupied: false,
      occupiedSince: null,
      occupiedBy: null,
      city,
      verified: true,
    };

    spots.push(spot);
  }

  return spots;
}
