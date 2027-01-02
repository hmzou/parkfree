/**
 * Which street a photographed sign belongs to, which curb, and how much of it.
 * Worked out from the GPS position and the compass heading at the photo.
 */
export type CurbSide = 'left' | 'right';
/** Where the arrow on the sign points, seen facing it. Signs without one count both ways. */
export type SignArrow = 'left' | 'right' | 'both';

/** How far along the street one sign is taken to apply */
export const SIGN_REACH_METRES = 30;
/** A sign farther than this from every street can't be placed */
export const MAX_SNAP_METRES = 35;

interface Pt { lng: number; lat: number }

/** Kinds of lines that say nothing about where a street runs */
const NOT_STREETS = new Set(['cityLot', 'banAlternate', 'sign']);

function lineParts(geometry: GeoJSON.Geometry | null | undefined): number[][][] {
  if (!geometry) return [];
  if (geometry.type === 'LineString') return [geometry.coordinates];
  if (geometry.type === 'MultiLineString') return geometry.coordinates;
  return [];
}

/** Local flat projection in metres around `origin` (sub-metre accurate at street scale). */
function projector(origin: Pt) {
  const kx = 111_320 * Math.cos((origin.lat * Math.PI) / 180);
  const ky = 110_540;
  return {
    toXY: ([lng, lat]: number[]) => [(lng - origin.lng) * kx, (lat - origin.lat) * ky] as const,
    toLngLat: (x: number, y: number) => [origin.lng + x / kx, origin.lat + y / ky],
  };
}

export interface SnappedStreet {
  feature: GeoJSON.Feature;
  /** The line part the sign is on, in [lng, lat] */
  line: number[][];
  /** Segment index i: the sign projects between line[i] and line[i+1] */
  segment: number;
  /** 0..1 along that segment */
  t: number;
  distanceMeters: number;
  /** As in the map data: `prettyRoad` turns it into the name to show */
  road: string | null;
}

/** Lines drawn for one street can lie this far apart */
const SAME_STREET_METRES = 8;
const SAME_STREET_DEGREES = 25;

/** The street line closest to `at`, within MAX_SNAP_METRES. Lots and other drivers' signs are ignored. */
export function snapToStreet(overlays: GeoJSON.FeatureCollection, at: Pt): SnappedStreet | null {
  const { toXY } = projector(at);
  let best: SnappedStreet | null = null;
  let named: SnappedStreet | null = null;
  for (const feature of overlays.features) {
    const kind = feature.properties?.kind;
    if (!kind || NOT_STREETS.has(kind)) continue;
    const road: string | null = feature.properties?.road ?? null;
    for (const line of lineParts(feature.geometry)) {
      for (let i = 0; i < line.length - 1; i++) {
        const [ax, ay] = toXY(line[i]);
        const [bx, by] = toXY(line[i + 1]);
        // The whole segment lies out of reach on one side. Its ends may be a long block away.
        if (Math.min(ax, bx) > MAX_SNAP_METRES || Math.max(ax, bx) < -MAX_SNAP_METRES
          || Math.min(ay, by) > MAX_SNAP_METRES || Math.max(ay, by) < -MAX_SNAP_METRES) continue;
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
        const d = Math.hypot(ax + t * dx, ay + t * dy);
        if (d > MAX_SNAP_METRES) continue;
        const snap = { feature, line, segment: i, t, distanceMeters: d, road };
        if (!best || d < best.distanceMeters) best = snap;
        if (road && (!named || d < named.distanceMeters)) named = snap;
      }
    }
  }
  return best && withName(best, named ? [named] : []);
}

/** Some lines have no name of their own, but run along one that does. */
function withName(snap: SnappedStreet, around: SnappedStreet[]): SnappedStreet {
  if (snap.road) return snap;
  const named = around.filter(other => {
    const turn = angleBetween(streetBearing(snap), streetBearing(other));
    return other.road && Math.min(turn, 180 - turn) < SAME_STREET_DEGREES && other.distanceMeters - snap.distanceMeters < SAME_STREET_METRES;
  }).sort((a, b) => a.distanceMeters - b.distanceMeters)[0];
  return named ? { ...snap, road: named.road } : snap;
}

/** Compass bearing (0 = north, clockwise) of the street at the snapped segment. */
export function streetBearing(snap: SnappedStreet): number {
  const a = snap.line[snap.segment];
  const b = snap.line[snap.segment + 1];
  const { toXY } = projector({ lng: a[0], lat: a[1] });
  const [bx, by] = toXY(b);
  return (Math.atan2(bx, by) * 180 / Math.PI + 360) % 360;
}

function angleBetween(a: number, b: number): number {
  const d = Math.abs(((a - b) % 360 + 360) % 360);
  return d > 180 ? 360 - d : d;
}

/** Where the phone was when it took the photo */
export interface PhotoSpot extends Pt {
  accuracyMeters: number | null;
  /** Which way it pointed, 0 = north. Null when that's unknown. */
  headingDeg: number | null;
}

export interface SignPlace {
  street: SnappedStreet;
  side: CurbSide;
  /** Nothing else fits nearly as well. Otherwise the driver has a look first. */
  sure: boolean;
  /** The map has no more than the city's usual rule for this curb, or not even that */
  unchecked: boolean;
}

// How people photograph a sign. It stands beside the street and is turned a little towards the
// traffic it's for, so they look at the curb and somewhat along it.
/** From the middle of the street to a sign, in metres, and how much that varies */
const TO_SIGN = 6;
const TO_SIGN_SPREAD = 2;
/** From the phone to the sign */
const TO_PHONE = 3.5;
const TO_PHONE_SPREAD = 2;
/** How far from straight at the curb people look, towards where the traffic on their right goes, in degrees */
const LOOK = 28;
const LOOK_SPREAD = 36;
/** Signs on the left of a one-way street are turned the other way */
const LEFT_OF_TRAFFIC = 0.15;
/** A compass next to a car or a lamp post can point anywhere */
const BAD_COMPASS = 0.15;
/** No position is better than this, whatever the phone says */
const LEAST_ERROR = 3.5;
const SURE = 0.9;

const bell = (x: number, spread: number) => Math.exp(-(x * x) / (2 * spread * spread)) / (spread * Math.sqrt(2 * Math.PI));

interface Curb {
  street: SnappedStreet;
  side: CurbSide;
  /** The middle of the street there, in metres from the phone */
  x: number;
  y: number;
  /** From there straight at the curb, as a compass bearing */
  out: number;
  /** How well a sign on it goes with the photo */
  fit: number;
}

/**
 * The street and the curb a photographed sign stands on. Weighs every curb around by where the
 * phone was and which way it pointed: next to a corner, the closest street can be the wrong one.
 */
export function placeSign(overlays: GeoJSON.FeatureCollection, spot: PhotoSpot): SignPlace | null {
  const curbs = curbsAround(overlays, spot).sort((a, b) => b.fit - a.fit);
  const [first] = curbs;
  if (!first || first.street.distanceMeters > MAX_SNAP_METRES) return null;
  // The map draws some curbs in pieces, and some twice. What counts against the first is every other curb.
  const different = curbs.filter((curb, i) => !curbs.slice(0, i).some(better => isSameCurb(curb, better)));
  const share = first.fit / different.reduce((sum, { fit }) => sum + fit, 0);
  const here = curbs.filter(curb => (
    isSameCurb(curb, first) && Math.hypot(curb.x - first.x, curb.y - first.y) < SAME_STREET_METRES
    // A lane beside a street is another street
    && (!curb.street.road || !first.street.road || curb.street.road === first.street.road)
  ));
  // Meters come in pieces of a few cars each, but a sign counts along the whole block
  const { street, side } = here.reduce((a, b) => (metresAround(b) > metresAround(a) + 1 ? b : a));
  return {
    street: withName(street, curbs.map(curb => curb.street)),
    side,
    sure: share >= SURE,
    unchecked: !here.some(isChecked),
  };
}

/** Both curbs of every street near enough */
function curbsAround(overlays: GeoJSON.FeatureCollection, { lat, lng, accuracyMeters, headingDeg }: PhotoSpot): Curb[] {
  const { toXY } = projector({ lat, lng });
  const looks = headingDeg !== null && Number.isFinite(headingDeg);
  const heading = looks ? (headingDeg * Math.PI) / 180 : 0;
  const [sx, sy] = looks ? [Math.sin(heading) * TO_PHONE, Math.cos(heading) * TO_PHONE] : [0, 0];
  const error = Math.max(LEAST_ERROR, (accuracyMeters ?? 10) * 0.8);
  const spread = Math.hypot(error, TO_SIGN_SPREAD, TO_PHONE_SPREAD, looks ? 0 : 2);
  const reach = MAX_SNAP_METRES + TO_SIGN;

  const curbs: Curb[] = [];
  for (const feature of overlays.features) {
    const { kind, road = null } = feature.properties ?? {};
    if (!kind || NOT_STREETS.has(kind)) continue;
    for (const line of lineParts(feature.geometry)) {
      const best: Partial<Record<CurbSide, Curb>> = {};
      for (let i = 0; i < line.length - 1; i++) {
        const [ax, ay] = toXY(line[i]);
        const [bx, by] = toXY(line[i + 1]);
        if (Math.min(ax, bx) > reach || Math.max(ax, bx) < -reach || Math.min(ay, by) > reach || Math.max(ay, by) < -reach) continue;
        const [dx, dy] = [bx - ax, by - ay];
        const length = Math.hypot(dx, dy);
        if (length === 0) continue;
        const t = Math.max(0, Math.min(1, ((sx - ax) * dx + (sy - ay) * dy) / (length * length)));
        const [x, y] = [ax + t * dx, ay + t * dy];
        for (const side of ['left', 'right'] as const) {
          const turn = side === 'right' ? 1 : -1;
          const [ox, oy] = [(dy / length) * turn, (-dx / length) * turn];
          const out = (Math.atan2(ox, oy) * 180) / Math.PI;
          const fit = bell(Math.hypot(sx - x - ox * TO_SIGN, sy - y - oy * TO_SIGN), spread) * (looks ? lookingAt(headingDeg, out) : 1);
          if (fit <= (best[side]?.fit ?? 0)) continue;
          best[side] = { street: { feature, line, segment: i, t, distanceMeters: Math.hypot(x, y), road }, side, x, y, out, fit };
        }
      }
      curbs.push(...Object.values(best));
    }
  }
  return curbs;
}

/** How likely people look this way when the curb lies towards `out`, both as compass bearings */
function lookingAt(heading: number, out: number): number {
  // The traffic on that curb goes to the left of `out`
  const along = ((out - heading + 540) % 360) - 180;
  const turned = (1 - LEFT_OF_TRAFFIC) * bell(along - LOOK, LOOK_SPREAD) + LEFT_OF_TRAFFIC * bell(along + LOOK, LOOK_SPREAD);
  return (1 - BAD_COMPASS) * turned + BAD_COMPASS / 360;
}

/** Facing the same way, and not farther out */
function isSameCurb(a: Curb, b: Curb): boolean {
  const out = (b.out * Math.PI) / 180;
  const across = (a.x - b.x) * Math.sin(out) + (a.y - b.y) * Math.cos(out);
  return angleBetween(a.out, b.out) < SAME_STREET_DEGREES && Math.abs(across) < SAME_STREET_METRES;
}

/** The line has a sign, a meter or a record of the city for this very curb */
function isChecked({ street, side }: Curb): boolean {
  const { kind, basis, curb } = street.feature.properties ?? {};
  if (curb && (curb > 0) !== (side === 'right')) return false;
  return kind !== 'undrawn' && basis !== 'default' && basis !== 'permit' && (kind !== 'unknown' || !!basis);
}

/** How much of the street a sign there would count for */
function metresAround({ street, side }: Curb): number {
  const line = signStretch(street, { side });
  const { toXY } = projector({ lng: line[0][0], lat: line[0][1] });
  const points = line.map(toXY);
  return points.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - points[i][0], y - points[i][1]), 0);
}

/** Where the driver put the pin: on the sign itself, so only the closest curb counts */
export function placePin(overlays: GeoJSON.FeatureCollection, at: Pt): SignPlace | null {
  const place = placeSign(overlays, { ...at, accuracyMeters: 0, headingDeg: null });
  return place && { ...place, sure: true };
}

/** A line along the middle of the street, moved to one of its curbs */
function toCurb(line: number[][], side: CurbSide): number[][] {
  const { toXY, toLngLat } = projector({ lng: line[0][0], lat: line[0][1] });
  const xy = line.map(toXY);
  const out = side === 'right' ? TO_SIGN : -TO_SIGN;
  return xy.map(([x, y], i) => {
    const [[ax, ay], [bx, by]] = [xy[Math.max(0, i - 1)], xy[Math.min(xy.length - 1, i + 1)]];
    const length = Math.hypot(bx - ax, by - ay) || 1;
    return toLngLat(x + ((by - ay) / length) * out, y - ((bx - ax) / length) * out);
  });
}

/** The curb on both sides of a sign, for drawing */
export const curbAround = ({ street, side }: SignPlace): number[][] => toCurb(signStretch(street, { side }), side);

/** Where the sign itself stands, in [lng, lat] */
export function pointOnCurb({ street, side }: SignPlace): number[] {
  const { line, segment, t } = street;
  const [a, b] = toCurb([line[segment], line[segment + 1]], side);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Where a sign lands on its street, in [lng, lat]. */
export function pointOnStreet({ line, segment, t }: SnappedStreet): number[] {
  const a = line[segment];
  const b = line[segment + 1];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/**
 * The stretch of street a sign covers: SIGN_REACH_METRES from where it stands,
 * following the street's bends, on the side its arrow points to or on both.
 */
export function signStretch(
  snap: SnappedStreet,
  { side, arrow = 'both', reach = SIGN_REACH_METRES }: { side: CurbSide; arrow?: SignArrow; reach?: number },
): number[][] {
  const { line, segment } = snap;
  const centre = pointOnStreet(snap);
  const { toXY, toLngLat } = projector({ lng: centre[0], lat: centre[1] });
  const xy = line.map(p => toXY(p));

  const walk = (fromIdx: number, step: 1 | -1): number[][] => {
    const out: number[][] = [];
    let left = reach;
    let [px, py] = [0, 0];
    for (let i = fromIdx; i >= 0 && i < xy.length; i += step) {
      const [qx, qy] = xy[i];
      const seg = Math.hypot(qx - px, qy - py);
      if (seg >= left) {
        const f = seg === 0 ? 0 : left / seg;
        out.push(toLngLat(px + (qx - px) * f, py + (qy - py) * f));
        return out;
      }
      out.push(line[i]);
      left -= seg;
      [px, py] = [qx, qy];
    }
    return out;
  };

  // Facing a sign on the right-hand curb, the street runs on to your left
  const forwardArrow: SignArrow = side === 'right' ? 'left' : 'right';
  const forward = arrow === 'both' || arrow === forwardArrow ? walk(segment + 1, 1) : [];
  const backward = arrow === 'both' || arrow !== forwardArrow ? walk(segment, -1).reverse() : [];
  const stretch = [...backward, centre, ...forward].map(([lng, lat]) => [Number(lng.toFixed(6)), Number(lat.toFixed(6))]);
  // Drop repeats (the sign can sit exactly on a vertex)
  return stretch.filter((p, i) => i === 0 || p[0] !== stretch[i - 1][0] || p[1] !== stretch[i - 1][1]);
}
