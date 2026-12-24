import { ParkingSpot, SpotType } from '../../src/types';
import { detectCity, REGION_LAT_MAX, REGION_LAT_MIN, REGION_LNG_MAX, REGION_LNG_MIN } from '../../src/services/geo';

const OVERPASS_ENDPOINTS = [
  // mail.ru has been the mirror that actually answers from this network
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
// Slightly above the [timeout:25] in the query, so a busy server can still answer
const ENDPOINT_TIMEOUT_MS = 30_000;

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

export async function runOverpassQuery(
  query: string,
  timeoutMs = ENDPOINT_TIMEOUT_MS,
): Promise<OverpassElement[]> {
  const body = `data=${encodeURIComponent(query)}`;

  let lastError: Error | null = null;
  let elements: OverpassElement[] = [];

  for (let i = 0; i < OVERPASS_ENDPOINTS.length; i++) {
    const endpointIndex = (preferredEndpoint + i) % OVERPASS_ENDPOINTS.length;
    const endpoint = OVERPASS_ENDPOINTS[endpointIndex];
    // An overloaded mirror can hold the connection open for a minute before
    // answering 504, so give up early and try the next one.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        // Overpass rejects requests without a descriptive User-Agent (HTTP 406)
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'ParkFree/1.0 (https://github.com/hmzou/parkfree)',
        },
        body,
        signal: controller.signal,
      });

      if (!response.ok) {
        lastError = new Error(`Overpass API error: ${response.status}`);
        continue;
      }

      const json = await response.json();
      elements = json.elements ?? [];
      lastError = null;
      preferredEndpoint = endpointIndex;
      break;
    } catch (err) {
      lastError = controller.signal.aborted
        ? new Error('Overpass request timed out')
        : err instanceof Error ? err : new Error('Overpass request failed');
    } finally {
      clearTimeout(timer);
    }
  }

  if (lastError) throw lastError;

  return elements;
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
