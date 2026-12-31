import { Coordinate, ParkingSpot } from '../types';
import type { CityLot } from '../services/cityLots';
import { getLocale } from '../i18n';
import { isFree, restsOnDefault, RuleContext, ruleKey, StreetProps, streetVerdict } from '../services/parkingRules';

/** Shared by the native and web map views so both draw the same thing. */
export const MAP_COLORS = {
  /** One colour per answer to "can I park here?", for lines, pins and cards alike */
  streetFree: '#00E676',
  /** Legend swatch for the faint default-rule green (same hue at the line's opacity on the dark map) */
  streetFreeDefault: '#0E6B3B',
  streetNo: '#FF1744',
  streetPaid: '#2979FF',
  /** Roads nobody has checked yet: the signs decide */
  streetUnknown: '#B0BEC5',
  unclearFill: '#263238',
  banAlternate: '#AB47BC',
  cityLot: '#1E88E5',
  /** Someone is parked here right now */
  taken: '#FF9100',
  /** Can't be used for a while, says a driver. With a "!" on it, as on a warning sign. */
  blocked: '#FFD600',
  blockedMark: '#212121',
  clusterFill: '#14261C',
  car: '#FF6D00',
  user: '#2196F3',
} as const;

/** The mark on a blocked street grows with the map, like the dot of a parked car */
export const BLOCKED_RADIUS = ['interpolate', ['linear'], ['zoom'], 13, 6, 17, 11] as const;
export const BLOCKED_TEXT_SIZE = ['interpolate', ['linear'], ['zoom'], 13, 10, 17, 18] as const;
export const BLOCKED_FONT = ['DIN Pro Bold', 'Arial Unicode MS Bold'];

export type OverlayInfo = Record<string, string | number | null | undefined> & { kind: string };

/** The chips above the map. They apply to pins, lines and suggestions alike. */
export interface MapFilters {
  freeNow: boolean;
  confirmedOnly: boolean;
  showTaken: boolean;
}

export const STREET_MIN_ZOOM = 13;

export const LINE_WIDTH = [
  'interpolate', ['linear'], ['zoom'],
  13, 1.5,
  15, 3,
  18, 6,
] as const;

/** How far each side of a street is drawn from its middle: [zoom, points] */
const CURB_OFFSET = [[13, 1.5], [15, 4], [18, 10]] as const;
/** Segments sit on their recorded curb (`curb` = ±1), beside the street centreline */
const CURB = ['coalesce', ['get', 'curb'], 0];
export const LINE_OFFSET = [
  'interpolate', ['linear'], ['zoom'],
  ...CURB_OFFSET.flatMap(([zoom, points]) => [zoom, ['*', CURB, points]]),
];

function curbOffsetAt(zoom: number): number {
  const after = CURB_OFFSET.findIndex(([z]) => zoom < z);
  if (after === 0) return CURB_OFFSET[0][1];
  if (after < 0) return CURB_OFFSET[CURB_OFFSET.length - 1][1];
  const [[z0, p0], [z1, p1]] = [CURB_OFFSET[after - 1], CURB_OFFSET[after]];
  return p0 + ((zoom - z0) / (z1 - z0)) * (p1 - p0);
}

/** Lines this close together are the same curb, and the one given first wins */
const SAME_CURB_METRES = 0.5;

/**
 * The line drawn closest to a tap; list the ones drawn on top first. The two
 * sides of a street share one middle line and are drawn a few points apart, so a
 * finger touches both: without this, tapping the green side could answer for the
 * red one across the street.
 */
export function closestLine<F extends GeoJSON.Feature>(lines: F[], tap: Coordinate, zoom: number): F | undefined {
  const kx = 111_320 * Math.cos((tap.latitude * Math.PI) / 180);
  const ky = 110_540;
  // The map is 512 points wide at zoom 0
  const metresPerPoint = (kx * 360) / (512 * 2 ** zoom);
  const offset = curbOffsetAt(zoom) * metresPerPoint;

  const metresTo = ({ geometry, properties }: F): number => {
    const parts = geometry?.type === 'LineString' ? [geometry.coordinates]
      : geometry?.type === 'MultiLineString' ? geometry.coordinates : [];
    const shift = (Number(properties?.curb) || 0) * offset;
    let nearest = Infinity;
    for (const part of parts) {
      for (let i = 1; i < part.length; i++) {
        const dx = (part[i][0] - part[i - 1][0]) * kx;
        const dy = (part[i][1] - part[i - 1][1]) * ky;
        const length = Math.hypot(dx, dy);
        if (length === 0) continue;
        // A positive offset is to the right of the line's direction
        const ax = (part[i - 1][0] - tap.longitude) * kx + (dy / length) * shift;
        const ay = (part[i - 1][1] - tap.latitude) * ky - (dx / length) * shift;
        const along = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (length * length)));
        nearest = Math.min(nearest, Math.hypot(ax + along * dx, ay + along * dy));
      }
    }
    return nearest;
  };

  let closest: F | undefined;
  let reach = Infinity;
  for (const line of lines) {
    const metres = metresTo(line);
    if (metres < reach - SAME_CURB_METRES) {
      reach = metres;
      closest = line;
    }
  }
  return closest;
}

// ─── Street lines that follow the clock ───────────────────────────────────────

/**
 * How a line can look. Solid means someone checked the signs or the City's
 * records; faint means it rests on the city's default rule, so check the signs.
 * Paid draws over free, and no-parking over everything.
 */
const LOOKS = {
  free: { color: MAP_COLORS.streetFree, opacity: 0.95, sort: 1 },
  freeDefault: { color: MAP_COLORS.streetFree, opacity: 0.45, sort: 0 },
  pay: { color: MAP_COLORS.streetPaid, opacity: 0.95, sort: 3 },
  no: { color: MAP_COLORS.streetNo, opacity: 0.95, sort: 4 },
  unknown: { color: MAP_COLORS.streetUnknown, opacity: 0.6, sort: -1 },
  /** Filtered out. A tap still tells what the street is. */
  hidden: { color: MAP_COLORS.streetUnknown, opacity: 0, sort: -2 },
} as const;

export type Look = keyof typeof LOOKS;

const HIDDEN_BY: Record<'freeNow' | 'confirmedOnly', Look[]> = {
  freeNow: ['pay', 'no', 'unknown'],
  confirmedOnly: ['freeDefault', 'unknown'],
};

export function lineLook(
  props: OverlayInfo,
  now: Date,
  context: RuleContext,
  filters?: Pick<MapFilters, 'freeNow' | 'confirmedOnly'>,
): Look {
  const { level } = streetVerdict(props as StreetProps, now, context);
  const look: Look = level === 'banned' ? 'no'
    : level === 'pay' ? 'pay'
      : level === 'unclear' ? 'unknown'
        : restsOnDefault(props as StreetProps) ? 'freeDefault' : 'free';
  const hidden = (filters?.freeNow && HIDDEN_BY.freeNow.includes(look))
    || (filters?.confirmedOnly && HIDDEN_BY.confirmedOnly.includes(look));
  return hidden ? 'hidden' : look;
}

/** Street lines tagged with a rule number (`r`), and one sample of each rule. */
export interface RuledLines {
  geoJSON: GeoJSON.FeatureCollection;
  rules: OverlayInfo[];
}

/**
 * The map holds 116,000 street points but only a few hundred different rules.
 * Tagging each line with its rule lets the colours change with the clock
 * without sending the lines to the map again.
 */
export function tagRules(features: GeoJSON.Feature[]): RuledLines {
  const numbers = new Map<string, number>();
  const rules: OverlayInfo[] = [];
  const tagged: GeoJSON.Feature[] = [];
  for (const feature of features) {
    const type = feature.geometry?.type;
    if (type !== 'LineString' && type !== 'MultiLineString') continue;
    const props = feature.properties as OverlayInfo | null;
    if (!props?.kind) continue;
    const key = ruleKey(props as StreetProps);
    let r = numbers.get(key);
    if (r === undefined) {
      r = rules.length;
      numbers.set(key, r);
      rules.push(props);
    }
    tagged.push({ type: 'Feature', geometry: feature.geometry, properties: { ...props, r } });
  }
  return { geoJSON: { type: 'FeatureCollection', features: tagged }, rules };
}

export interface LineStyle {
  color: unknown;
  opacity: unknown;
  sortKey: unknown;
}

/** One look per rule number, as Mapbox expressions. */
export function lineStyle(looks: Look[]): LineStyle {
  const groups = new Map<Look, number[]>();
  looks.forEach((look, r) => groups.set(look, [...(groups.get(look) ?? []), r]));
  const pick = (field: 'color' | 'opacity' | 'sort') => {
    // `match` needs at least one branch
    if (groups.size < 2) return LOOKS[looks[0] ?? 'unknown'][field];
    const branches = [...groups].flatMap(([look, ids]) => [ids, LOOKS[look][field]]);
    return ['match', ['get', 'r'], ...branches, LOOKS.unknown[field]];
  };
  return { color: pick('color'), opacity: pick('opacity'), sortKey: pick('sort') };
}

// ─── Pins ─────────────────────────────────────────────────────────────────────

type PinCode = 'free' | 'unclear' | 'pay' | 'no' | 'taken';

const PINS: Record<PinCode, { fill: string; stroke: string }> = {
  free: { fill: MAP_COLORS.streetFree, stroke: '#fff' },
  /** The data can't confirm it's free: check the signs */
  unclear: { fill: MAP_COLORS.unclearFill, stroke: MAP_COLORS.streetFree },
  pay: { fill: MAP_COLORS.streetPaid, stroke: '#fff' },
  no: { fill: MAP_COLORS.streetNo, stroke: '#fff' },
  taken: { fill: MAP_COLORS.taken, stroke: '#fff' },
};

export function pinCode(spot: ParkingSpot, reportCount: number): PinCode {
  if (spot.occupied || reportCount >= 2) return 'taken';
  if (spot.rule?.level === 'banned') return 'no';
  if (spot.feeRequired || spot.rule?.level === 'pay') return 'pay';
  if (!spot.rule && spot.seasonalBan) return 'no';
  return spot.rule?.level === 'unclear' ? 'unclear' : 'free';
}

export function pinStyle(spot: ParkingSpot, reportCount: number): { fill: string; stroke: string } {
  return PINS[pinCode(spot, reportCount)];
}

export function showsSpot(spot: ParkingSpot, { freeNow, confirmedOnly }: MapFilters): boolean {
  if (confirmedOnly && spot.feeUnknown) return false;
  return !freeNow || (!spot.occupied && !spot.feeRequired && !!spot.rule && isFree(spot.rule));
}

/** Changes only when a pin would look different, so an unchanged minute sends nothing to the map. */
export function pinsSignature(spots: ParkingSpot[], reportCounts: Record<string, number>): string {
  const codes = Object.keys(PINS);
  let hash = 0;
  for (const spot of spots) {
    const code = codes.indexOf(pinCode(spot, reportCounts[spot.id] ?? 0));
    hash = (Math.imul(hash, 31) + Math.round(spot.lat * 1e5) * 7 + Math.round(spot.lng * 1e5) + code) | 0;
  }
  return `${spots.length}:${hash}`;
}

export function buildSpotsGeoJSON(
  spots: ParkingSpot[],
  reportCounts: Record<string, number>,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: spots.map(spot => {
      const style = pinStyle(spot, reportCounts[spot.id] ?? 0);
      return {
        type: 'Feature' as const,
        id: spot.id,
        geometry: { type: 'Point' as const, coordinates: [spot.lng, spot.lat] },
        properties: { id: spot.id, pinColor: style.fill, pinStroke: style.stroke },
      };
    }),
  };
}

// ─── Places: city lots and winter alternate parking ───────────────────────────

/** Paid city lots with their live counts, and in winter the lots to use during a ban. */
export function buildPlacesGeoJSON(
  overlays: GeoJSON.FeatureCollection,
  cityLots: CityLot[],
  showWinterParking: boolean,
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = showWinterParking
    ? overlays.features.filter(feature => feature.properties?.kind === 'banAlternate')
    : [];
  const fr = getLocale() === 'fr';
  for (const lot of cityLots) {
    features.push({
      type: 'Feature',
      id: `citylot_${lot.id}`,
      geometry: { type: 'Point', coordinates: [lot.lng, lot.lat] },
      properties: {
        kind: 'cityLot',
        label: lot.freeSpaces === null ? 'P' : `P ${lot.freeSpaces}`,
        address: fr ? lot.addressFr : lot.address,
        capacity: lot.capacity,
        freeSpaces: lot.freeSpaces ?? -1,
        lat: lot.lat,
        lng: lot.lng,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** One dot for each place where someone is parked, or where a street is blocked. */
export function buildDotsGeoJSON(
  places: { id: string; lat: number; lng: number }[],
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: places.map(spot => ({
      type: 'Feature' as const,
      id: spot.id,
      geometry: { type: 'Point' as const, coordinates: [spot.lng, spot.lat] },
      properties: { id: spot.id },
    })),
  };
}

export function pointGeoJSON(point: { latitude: number; longitude: number } | null | undefined): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: point ? [{
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [point.longitude, point.latitude] },
      properties: {},
    }] : [],
  };
}

// ─── Legend ───────────────────────────────────────────────────────────────────

export interface LegendItem {
  color: string;
  key: string;
  shape: 'dot' | 'ring' | 'line' | 'mark';
}

export function legendItems(showLayers: boolean, showWinterParking: boolean): LegendItem[] {
  // Lines and pins share the same colours, so one row covers both
  const items: LegendItem[] = [
    { color: MAP_COLORS.streetFree, key: 'map.legendStreetFree', shape: 'line' },
    { color: MAP_COLORS.streetFreeDefault, key: 'map.legendStreetDefault', shape: 'line' },
    { color: MAP_COLORS.streetPaid, key: 'map.legendStreetPaid', shape: 'line' },
    { color: MAP_COLORS.streetNo, key: 'map.legendStreetNo', shape: 'line' },
    { color: MAP_COLORS.streetUnknown, key: 'map.legendStreetUnknown', shape: 'line' },
    { color: MAP_COLORS.taken, key: 'map.legendTaken', shape: 'dot' },
    { color: MAP_COLORS.blocked, key: 'map.legendBlocked', shape: 'mark' },
    { color: MAP_COLORS.streetFree, key: 'map.legendUnclear', shape: 'ring' },
  ];
  if (showLayers) {
    items.push({ color: MAP_COLORS.cityLot, key: 'map.legendCityLot', shape: 'dot' });
    if (showWinterParking) {
      items.push({ color: MAP_COLORS.banAlternate, key: 'map.legendBanAlternate', shape: 'dot' });
    }
  }
  return items;
}
