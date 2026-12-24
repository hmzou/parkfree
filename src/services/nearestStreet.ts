import { Coordinate } from '../types';
import { isFreeNow, restsOnDefault, RuleContext, ruleKey, StreetProps, streetVerdict } from './parkingRules';

/** City data spells roads in capitals ("GLEBE AVE", "O'CONNOR ST"); show "Glebe Ave". */
export function prettyRoad(name: unknown): string | null {
  if (typeof name !== 'string' || !name.trim()) return null;
  return name
    .toLowerCase()
    .replace(/(^|[\s\-.(/])([a-zà-ÿ])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase())
    // Irish surnames only ("O'Connor"); a possessive "'s" stays lower-case
    .replace(/\bO['’]([a-z])/g, (_, ch: string) => `O'${ch.toUpperCase()}`);
}

export interface NearestStreet {
  /** Closest point on the street to the query point */
  lat: number;
  lng: number;
  distanceMeters: number;
  kind: string;
  road: string | null;
  properties: Record<string, unknown>;
}

/** Ignore streets farther than this; a "nearest" 3 km away isn't useful on foot. */
const MAX_DISTANCE_M = 1500;
/** A driver's sign photo speaks for the curb this close to it, whatever the line underneath says */
const SIGN_REACH_M = 12;

function lineParts(geometry: GeoJSON.Geometry): number[][][] {
  if (geometry.type === 'LineString') return [geometry.coordinates];
  if (geometry.type === 'MultiLineString') return geometry.coordinates;
  return [];
}

interface Search {
  count: number;
  maxMeters: number;
  /** Called at most once per line */
  accept: (properties: Record<string, unknown>) => boolean;
  acceptPoint?: (lat: number, lng: number) => boolean;
}

/**
 * The closest accepted streets to `from`, one per road name and at most one
 * without a name, measured to the line itself (not its endpoints). Uses a flat
 * projection around `from`, accurate to well under a metre at street scale.
 */
export function closestStreets(
  overlays: GeoJSON.FeatureCollection,
  from: Coordinate,
  { count, maxMeters, accept, acceptPoint }: Search,
): NearestStreet[] {
  const kx = 111_320 * Math.cos((from.latitude * Math.PI) / 180);
  const ky = 110_540;
  let found: NearestStreet[] = [];

  for (const { properties, geometry } of overlays.features) {
    if (!properties?.kind || !geometry) continue;
    let accepted: boolean | null = null;
    let best: { lat: number; lng: number; d: number } | null = null;

    for (const line of lineParts(geometry)) {
      for (let i = 1; i < line.length; i++) {
        const reach: number = best?.d ?? (found.length >= count ? found[count - 1].distanceMeters : maxMeters);
        const ax = (line[i - 1][0] - from.longitude) * kx;
        const ay = (line[i - 1][1] - from.latitude) * ky;
        const bx = (line[i][0] - from.longitude) * kx;
        const by = (line[i][1] - from.latitude) * ky;
        // Cheap reject: the whole segment lies to one side, out of reach
        if ((ax > reach && bx > reach) || (ax < -reach && bx < -reach)
          || (ay > reach && by > reach) || (ay < -reach && by < -reach)) continue;
        const dx = bx - ax;
        const dy = by - ay;
        const length = Math.hypot(dx, dy);
        const closest = length === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (length * length)));
        const pointAt = (t: number) => {
          const x = ax + t * dx;
          const y = ay + t * dy;
          return { lat: from.latitude + y / ky, lng: from.longitude + x / kx, d: Math.hypot(x, y) };
        };
        const point = pointAt(closest);
        if (point.d >= reach) continue;
        accepted ??= accept(properties);
        if (!accepted) break;
        if (!acceptPoint || acceptPoint(point.lat, point.lng)) {
          best = point;
          continue;
        }
        // Only that spot is refused: look farther along the block, a few metres at a time
        for (let step = SIGN_REACH_M / length; step <= 1 && !(best && best.d < reach); step += SIGN_REACH_M / length) {
          const beside = [closest - step, closest + step]
            .filter(t => t >= 0 && t <= 1)
            .map(pointAt)
            .filter(p => p.d < reach)
            .sort((a, b) => a.d - b.d);
          if (beside.length === 0) break;
          best = beside.find(p => acceptPoint(p.lat, p.lng)) ?? best;
        }
      }
      if (accepted === false) break;
    }
    if (!best) continue;

    const road = prettyRoad(properties.road);
    const street: NearestStreet = {
      lat: best.lat, lng: best.lng, distanceMeters: best.d, kind: String(properties.kind), road, properties,
    };
    const same = found.find(other => other.road === road);
    if (same && same.distanceMeters <= street.distanceMeters) continue;
    found = [...found.filter(other => other !== same), street]
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, count);
  }
  return found;
}

/** Answers `test` once per distinct rule: thousands of lines share a few hundred. */
function perRule(test: (props: StreetProps) => boolean): (properties: Record<string, unknown>) => boolean {
  const answers = new Map<string, boolean>();
  return properties => {
    const key = ruleKey(properties as StreetProps);
    let answer = answers.get(key);
    if (answer === undefined) {
      answer = test(properties as StreetProps);
      answers.set(key, answer);
    }
    return answer;
  };
}

/** Streets that pass `test`, leaving out curbs where a sign photo says otherwise. */
function streetsWhere(
  overlays: GeoJSON.FeatureCollection,
  from: Coordinate,
  count: number,
  test: (props: StreetProps) => boolean,
): NearestStreet[] {
  const accept = perRule(test);
  const refused: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: overlays.features.filter(({ properties }) => properties?.basis === 'ambassador' && !accept(properties)),
  };
  return closestStreets(overlays, from, {
    count,
    maxMeters: MAX_DISTANCE_M,
    accept,
    acceptPoint: refused.features.length === 0 ? undefined : (latitude, longitude) =>
      closestStreets(refused, { latitude, longitude }, { count: 1, maxMeters: SIGN_REACH_M, accept: () => true }).length === 0,
  });
}

/**
 * The closest street where a car can be left for free right now: paid blocks
 * count while their meters are off, and streets under a winter ban don't.
 * `confirmedOnly` leaves out streets known only by the city's default rule.
 */
export function nearestFreeStreet(
  overlays: GeoJSON.FeatureCollection,
  from: Coordinate,
  now: Date = new Date(),
  context: RuleContext = {},
  confirmedOnly = false,
): NearestStreet | null {
  const test = (props: StreetProps) => isFreeNow(props, now, context) && !(confirmedOnly && restsOnDefault(props));
  return streetsWhere(overlays, from, 1, test)[0] ?? null;
}

/** The closest streets where a car can stay `stayMinutes` for free. */
export function streetsForStay(
  overlays: GeoJSON.FeatureCollection,
  from: Coordinate,
  stayMinutes: number,
  now: Date,
  context: RuleContext,
  count = 4,
): NearestStreet[] {
  const until = now.getTime() + stayMinutes * 60_000;
  return streetsWhere(overlays, from, count, props => {
    if (!isFreeNow(props, now, context)) return false;
    const { leaveBy } = streetVerdict(props, now, context);
    // The clock moves on while people read the list
    return !leaveBy || leaveBy.getTime() >= until - 60_000;
  });
}
