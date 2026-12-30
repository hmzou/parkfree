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

/** The map has no more than the city's usual rule for it, or not even that */
export function isUnchecked({ feature }: SnappedStreet): boolean {
  const { kind, basis } = feature.properties ?? {};
  return basis === 'default' || basis === 'permit' || (kind === 'unknown' && !basis);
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
    if (!kind || kind === 'cityLot' || kind === 'banAlternate' || kind === 'sign') continue;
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
  if (!best || best.road || !named) return best;
  // Some lines have no name of their own, but run along one that does
  const turn = angleBetween(streetBearing(best), streetBearing(named));
  const along = Math.min(turn, 180 - turn) < SAME_STREET_DEGREES;
  return along && named.distanceMeters - best.distanceMeters < SAME_STREET_METRES ? { ...best, road: named.road } : best;
}

/** Compass bearing (0 = north, clockwise) of the street at the snapped segment. */
export function streetBearing(snap: SnappedStreet): number {
  const a = snap.line[snap.segment];
  const b = snap.line[snap.segment + 1];
  const { toXY } = projector({ lng: a[0], lat: a[1] });
  const [bx, by] = toXY(b);
  return (Math.atan2(bx, by) * 180 / Math.PI + 360) % 360;
}

/** Which side of the line's drawing direction a point is on. */
export function sideOfLine(snap: SnappedStreet, at: Pt): CurbSide {
  const { toXY } = projector(at);
  const [ax, ay] = toXY(snap.line[snap.segment]);
  const [bx, by] = toXY(snap.line[snap.segment + 1]);
  // Cross product of (B − A) × (P − A), with P at the origin
  const cross = (bx - ax) * (0 - ay) - (by - ay) * (0 - ax);
  return cross > 0 ? 'left' : 'right';
}

function angleBetween(a: number, b: number): number {
  const d = Math.abs(((a - b) % 360 + 360) % 360);
  return d > 180 ? 360 - d : d;
}

export interface SideGuess {
  side: CurbSide;
  /** How the side was decided, shown to the driver so they can flip it */
  method: 'position' | 'heading';
}

/**
 * Which curb the sign is on. You usually photograph a sign on your own
 * sidewalk, so the side you're standing on wins — unless the phone points
 * across the street (within 50° of straight across), in which case the sign is
 * on the far curb.
 */
export function guessSignSide(snap: SnappedStreet, at: Pt, headingDeg: number | null): SideGuess {
  const mySide = sideOfLine(snap, at);
  if (headingDeg === null || !Number.isFinite(headingDeg) || snap.distanceMeters < 1) {
    return { side: mySide, method: 'position' };
  }
  const bearing = streetBearing(snap);
  // The far curb lies toward the opposite side's normal
  const farNormal = mySide === 'right' ? bearing - 90 : bearing + 90;
  if (angleBetween(headingDeg, farNormal) <= 50) {
    return { side: mySide === 'right' ? 'left' : 'right', method: 'heading' };
  }
  return { side: mySide, method: 'position' };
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
