/**
 * Street-side parking from OpenStreetMap curb tags. Mappers record each side of
 * a street separately (`parking:left=no`, `parking:right=lane`, …), which is
 * far closer to the posted signs than any city-wide default, so these lines
 * override the "unsigned street" default wherever they exist.
 *
 * Both tagging schemes are read:
 *   current:  parking:<side>=lane|street_side|on_kerb|half_on_kerb|shoulder|no|separate
 *             parking:<side>:restriction=no_parking|no_stopping|loading_only|…
 *             parking:<side>:maxstay=2 h, parking:<side>:fee=yes
 *   legacy:   parking:lane:<side>=parallel|diagonal|perpendicular|no_parking|no_stopping|fire_lane|no
 *             parking:condition:<side>=free|ticket|no_parking|residents|…
 *             parking:condition:<side>:maxstay=1 h
 *             parking:condition:<side>:time_interval=Mo-Fr 08:00-16:00 or apr1-nov30
 * `both` applies to left and right unless a side is tagged on its own.
 */

/** `unclear`: mapped, but the answer depends on the date. `unknown`: nobody mapped this side. */
export type CurbStatus = 'free' | 'paid' | 'no' | 'unclear' | 'unknown';

export interface CurbSide {
  status: CurbStatus;
  /** Posted limit, e.g. "2 h" or "1 h Mon-Fri 8:00-16:00" */
  maxstay?: string;
}

export interface CurbSides {
  left: CurbSide;
  right: CurbSide;
}

const PARKING_YES = new Set([
  'lane', 'street_side', 'on_kerb', 'half_on_kerb', 'shoulder', 'yes',
  'parallel', 'diagonal', 'perpendicular', 'marked', 'on_street', 'inline',
]);
const PARKING_NO = new Set(['no', 'no_parking', 'no_stopping', 'fire_lane', 'none']);
const RESTRICTION_NO = new Set([
  'no_parking', 'no_stopping', 'no_standing', 'loading_only', 'charging_only', 'fire_lane',
]);
const CONDITION_NO = new Set(['no_parking', 'no_stopping', 'no_standing', 'loading', 'fire_lane']);
const CONDITION_PAID = new Set(['ticket', 'fee', 'paid', 'meter']);
/** Reserved for someone else: not a place a visitor can use */
const CONDITION_PRIVATE = new Set(['residents', 'customers', 'private', 'disabled', 'permit']);

function sideTag(tags: Record<string, string>, base: string, side: 'left' | 'right', suffix = ''): string | undefined {
  return tags[`${base}:${side}${suffix}`] ?? tags[`${base}:both${suffix}`];
}

const DAYS: Record<string, string> = { mo: 'Mon', tu: 'Tue', we: 'Wed', th: 'Thu', fr: 'Fri', sa: 'Sat', su: 'Sun' };

/** "Mo-Fr 08:00-16:00" as a sign would say it: "Mon-Fri 08:00-16:00". Null for dates and anything else. */
function postedHours(interval: string): string | null {
  const match = /^(?:(mo|tu|we|th|fr|sa|su)-(mo|tu|we|th|fr|sa|su)\s+)?(\d{1,2}:\d\d-\d{1,2}:\d\d)$/i.exec(interval.trim());
  if (!match) return null;
  const [, from, to, hours] = match;
  if (!from || (/mo/i.test(from) && /su/i.test(to))) return hours;
  return `${DAYS[from.toLowerCase()]}-${DAYS[to.toLowerCase()]} ${hours}`;
}

const CONDITIONAL = ['', ':restriction', ':maxstay', ':fee', ':access'].map(key => `${key}:conditional`);

export function parseCurbSide(tags: Record<string, string>, side: 'left' | 'right'): CurbSide {
  const current = sideTag(tags, 'parking', side);
  const legacy = sideTag(tags, 'parking:lane', side);
  const restriction = sideTag(tags, 'parking', side, ':restriction');
  const condition = sideTag(tags, 'parking:condition', side);
  const fee = sideTag(tags, 'parking', side, ':fee');
  const access = sideTag(tags, 'parking', side, ':access');
  const maxstay = sideTag(tags, 'parking', side, ':maxstay')
    ?? sideTag(tags, 'parking:condition', side, ':maxstay');

  const interval = sideTag(tags, 'parking:condition', side, ':time_interval');

  const value = current ?? legacy;
  if (CONDITIONAL.some(suffix => sideTag(tags, 'parking', side, suffix))) return { status: 'unclear' };
  if (!value || value === 'separate') return { status: 'unknown' };
  if (PARKING_NO.has(value)) return { status: 'no' };
  if (!PARKING_YES.has(value)) return { status: 'unknown' };

  // Parking exists on this side; work out whether a visitor may use it for free
  if (restriction && RESTRICTION_NO.has(restriction)) return { status: 'no' };
  if (condition && CONDITION_NO.has(condition)) return { status: interval ? 'unclear' : 'no' };
  if (access && ['private', 'no', 'customers'].includes(access)) return { status: 'no' };
  if (condition && CONDITION_PRIVATE.has(condition)) return { status: 'no' };
  if (fee === 'yes' || (condition && CONDITION_PAID.has(condition))) return { status: 'paid', maxstay };
  if (interval) {
    // A limit with its hours reads like a sign; a season without one can mean either half of the year
    const hours = postedHours(interval);
    return maxstay && hours ? { status: 'free', maxstay: `${maxstay} ${hours}` } : { status: 'unclear' };
  }
  return maxstay ? { status: 'free', maxstay } : { status: 'free' };
}

export function parseCurbSides(tags: Record<string, string>): CurbSides {
  return { left: parseCurbSide(tags, 'left'), right: parseCurbSide(tags, 'right') };
}

export interface OsmWay {
  id: number;
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
}

const NOT_A_STREET = new Set(['track', 'construction', 'proposed', 'footway', 'path', 'cycleway', 'pedestrian', 'steps']);

/** Lot aisles, driveways and alleys carry the same tags as streets, but what is painted there is somebody's lot. */
export function isPublicStreet(tags: Record<string, string>): boolean {
  if (NOT_A_STREET.has(tags.highway) || tags.access === 'private' || tags.access === 'no') return false;
  return tags.highway !== 'service' || (!!tags.name && !tags.service);
}

/** Pedestrian malls, and roads whose sign says private or no entry. A square beside a road closes nothing. */
export function isClosedToCars(tags: Record<string, string>): boolean {
  if (tags.area === 'yes') return false;
  // The most exact tag counts: a bus street has access=no and may still have motorcar=yes
  const cars = tags.motorcar ?? tags.motor_vehicle ?? tags.vehicle ?? tags.access;
  return tags.highway === 'pedestrian' || cars === 'no' || cars === 'private';
}

/** Mapbox `line-offset` is positive to the right of the drawing direction. */
const SIDE_OFFSET: Record<'left' | 'right', number> = { left: -1, right: 1 };

/** A side nobody mapped, on a street whose other side is: it follows the city's own data (see lib/streets.ts). */
export const OTHER_SIDE = 'otherSide';

/**
 * Streets where a driver on the spot reported other signs than the mapped ones
 * ("Wrong colour?" in the app). Only the signs can tell who is right, so both
 * curbs stay grey until somebody photographs one. Next to each stands what was
 * mapped at the time: once a mapper changes that, the entry no longer counts.
 */
const DISPUTED: Record<number, Record<'left' | 'right', CurbStatus>> = {
  // Clarendon Avenue, northern block, mapped in 2017. Reports of 2026-12-31: it is the other way round.
  539027576: { left: 'no', right: 'free' },
};

function isDisputed(way: OsmWay, { left, right }: CurbSides): boolean {
  const mapped = DISPUTED[way.id];
  return !!mapped && mapped.left === left.status && mapped.right === right.status;
}

/**
 * Map features for one OSM way: one line per side, drawn on that curb. Paid
 * sides are left to the city's meter layer (Ottawa), which has rates and hours.
 */
export function curbFeatures(way: OsmWay, city: string): GeoJSON.Feature[] {
  if (!way.tags || !way.geometry || way.geometry.length < 2 || !isPublicStreet(way.tags)) return [];
  const sides = parseCurbSides(way.tags);
  if (sides.left.status === 'unknown' && sides.right.status === 'unknown') return [];
  const coordinates = way.geometry.map(p => [Number(p.lon.toFixed(5)), Number(p.lat.toFixed(5))]);
  const disputed = isDisputed(way, sides);
  const features: GeoJSON.Feature[] = [];
  for (const side of ['left', 'right'] as const) {
    const { status, maxstay } = sides[side];
    if (status === 'paid') continue;
    const properties: Record<string, string | number> = {
      kind: disputed ? 'unknown' : { free: 'street', no: 'noParking', unclear: 'unknown', unknown: OTHER_SIDE }[status],
      basis: 'osm',
      curb: SIDE_OFFSET[side],
      city,
    };
    if (way.tags.name) properties.road = way.tags.name;
    if (disputed) properties.disputed = 1;
    else if (maxstay) properties.maxstay = maxstay;
    features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates }, properties });
  }
  return features;
}
