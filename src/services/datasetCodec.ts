import type { DatasetSpot, ParkFreeDataset, Place, PlaceKind } from './dataset';

/**
 * How parkfree-data.json stores the map: every distinct rule and name once, and
 * positions as short texts of differences (Google's polyline format). That takes
 * a quarter of the room of plain GeoJSON, so a phone can keep the copy it
 * downloads. Shared by the app and scripts/build-dataset.ts.
 */
export const DATASET_VERSION = 2;

type Properties = Record<string, string | number>;
/** Position in `texts`, or -1 */
type TextRef = number;

export interface PackedDataset {
  version: number;
  generatedAt: string;
  spotsGeneratedAt: string | null;
  texts: string[];
  /** What lines say about parking, without their road, from and to */
  rules: Properties[];
  lines: [rule: number, shape: string, ...TextRef[]][];
  /** Not in files from before 2027 */
  undrawn?: [shape: string, road: TextRef][];
  /** Lots to use during a winter parking ban */
  points: GeoJSON.Feature[];
  spots: { about: Omit<DatasetSpot, 'id' | 'lat' | 'lng'>; ids: string; at: string }[];
  places: { kind: PlaceKind; names: (string | [name: string, nameFr: string, alias: string])[]; roads: TextRef[]; at: string }[];
}

// ─── Positions ────────────────────────────────────────────────────────────────

/** Five decimals, about a metre */
const SCALE = 1e5;
/** Between two lines of one shape; the polyline alphabet starts later */
const NEXT_LINE = ' ';

function encodeNumber(value: number): string {
  let rest = value < 0 ? ~(value << 1) : value << 1;
  let out = '';
  while (rest >= 0x20) {
    out += String.fromCharCode((0x20 | (rest & 0x1f)) + 63);
    rest >>>= 5;
  }
  return out + String.fromCharCode(rest + 63);
}

export function encodeLines(lines: number[][][]): string {
  let lastLng = 0, lastLat = 0;
  return lines.map(line => line.map(([lng, lat]) => {
    const x = Math.round(lng * SCALE), y = Math.round(lat * SCALE);
    const text = encodeNumber(x - lastLng) + encodeNumber(y - lastLat);
    lastLng = x;
    lastLat = y;
    return text;
  }).join('')).join(NEXT_LINE);
}

export function decodeLines(shape: string): number[][][] {
  const lines: number[][][] = [];
  let line: number[][] = [];
  let i = 0, x = 0, y = 0;
  const next = (): number => {
    let result = 0, shift = 0, chunk: number;
    do {
      chunk = shape.charCodeAt(i++) - 63;
      result |= (chunk & 0x1f) << shift;
      shift += 5;
    } while (chunk >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < shape.length) {
    if (shape[i] === NEXT_LINE) {
      lines.push(line);
      line = [];
      i++;
      continue;
    }
    x += next();
    y += next();
    line.push([x / SCALE, y / SCALE]);
  }
  lines.push(line);
  return lines;
}

type LineGeometry = GeoJSON.LineString | GeoJSON.MultiLineString;

const encodeShape = (geometry: LineGeometry) => encodeLines(geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates);

function decodeShape(shape: string): LineGeometry {
  const lines = decodeLines(shape);
  return lines.length === 1 ? { type: 'LineString', coordinates: lines[0] } : { type: 'MultiLineString', coordinates: lines };
}

const encodePoints = (points: { lat: number; lng: number }[]) => encodeLines([points.map(p => [p.lng, p.lat])]);
const decodePoints = (at: string) => decodeLines(at)[0].map(([lng, lat]) => ({ lat, lng }));

// ─── Whole file ───────────────────────────────────────────────────────────────

/** Gives each distinct value a number, in order of appearance. */
function numbered<T>(keyOf: (value: T) => string) {
  const numbers = new Map<string, number>();
  const values: T[] = [];
  const add = (value: T): number => {
    const key = keyOf(value);
    let n = numbers.get(key);
    if (n === undefined) {
      n = values.push(value) - 1;
      numbers.set(key, n);
    }
    return n;
  };
  return { values, add };
}

const TEXT_KEYS = ['road', 'from', 'to'] as const;

function groupBy<T>(items: T[], keyOf: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) group.push(item);
    else groups.set(keyOf(item), [item]);
  }
  return [...groups.values()];
}

const SPOT_ID = /^osm_(node|way|relation)_(\d+)$/;
const ELEMENTS: Record<string, string> = { n: 'node', w: 'way', r: 'relation' };

function packSpotId(id: string): string {
  const match = SPOT_ID.exec(id);
  if (!match) throw new Error(`Unexpected spot id: ${id}`);
  return match[1][0] + match[2];
}

export function packDataset(dataset: ParkFreeDataset): PackedDataset {
  const texts = numbered<string>(text => text);
  const textRef = (text: unknown): TextRef => (text === undefined || text === null || text === '' ? -1 : texts.add(String(text)));
  const rules = numbered<Properties>(rule => JSON.stringify(Object.entries(rule).sort(([a], [b]) => (a < b ? -1 : 1))));
  const lines: PackedDataset['lines'] = [];
  const points: GeoJSON.Feature[] = [];

  for (const feature of dataset.overlays.features) {
    const { geometry } = feature;
    if (geometry.type !== 'LineString' && geometry.type !== 'MultiLineString') {
      points.push(feature);
      continue;
    }
    const { road, from, to, ...rule } = feature.properties as Properties;
    const refs = [road, from, to].map(textRef);
    while (refs[refs.length - 1] === -1) refs.pop();
    lines.push([rules.add(rule), encodeShape(geometry), ...refs]);
  }

  return {
    version: DATASET_VERSION,
    generatedAt: dataset.generatedAt,
    spotsGeneratedAt: dataset.spotsGeneratedAt,
    spots: groupBy(dataset.spots, ({ id, lat, lng, ...about }) => JSON.stringify(about)).map(group => {
      const { id, lat, lng, ...about } = group[0];
      return { about, ids: group.map(spot => packSpotId(spot.id)).join(' '), at: encodePoints(group) };
    }),
    places: groupBy(dataset.places, place => place.kind).map(group => ({
      kind: group[0].kind,
      names: group.map(({ name, nameFr, alias }) => (nameFr || alias ? [name, nameFr ?? '', alias ?? ''] : name)),
      roads: group.map(place => textRef(place.road)),
      at: encodePoints(group),
    })),
    points,
    undrawn: dataset.undrawn.map(({ geometry, properties }) => [encodeShape(geometry as LineGeometry), textRef(properties?.road)]),
    rules: rules.values,
    lines,
    texts: texts.values,
  };
}

function unpackLines({ lines, rules, texts }: PackedDataset): GeoJSON.Feature[] {
  return lines.map(([rule, shape, ...refs]) => {
    const properties: Properties = { ...rules[rule] };
    refs.forEach((ref, i) => { if (ref >= 0) properties[TEXT_KEYS[i]] = texts[ref]; });
    return { type: 'Feature', geometry: decodeShape(shape), properties };
  });
}

function unpackPlaces({ places, texts }: PackedDataset): Place[] {
  return places.flatMap(({ kind, names, roads, at }) => decodePoints(at).map((point, i) => {
    const [name, nameFr, alias] = typeof names[i] === 'string' ? [names[i]] : names[i];
    const place: Place = { kind, name, ...point };
    if (nameFr) place.nameFr = nameFr;
    if (alias) place.alias = alias;
    if (roads[i] >= 0) place.road = texts[roads[i]];
    return place;
  }));
}

/** Null when the file is not one this version of the app can read. */
export function unpackDataset(data: unknown): ParkFreeDataset | null {
  const packed = data as PackedDataset | null;
  if (packed?.version !== DATASET_VERSION) return null;
  try {
    return {
      generatedAt: packed.generatedAt,
      spotsGeneratedAt: packed.spotsGeneratedAt,
      spots: packed.spots.flatMap(({ about, ids, at }) => {
        const names = ids.split(' ');
        return decodePoints(at).map((point, i) => ({
          id: `osm_${ELEMENTS[names[i][0]]}_${names[i].slice(1)}`, ...point, ...about,
        }));
      }),
      overlays: { type: 'FeatureCollection', features: [...unpackLines(packed), ...packed.points] },
      undrawn: (packed.undrawn ?? []).map(([shape, road]) => (
        { type: 'Feature', geometry: decodeShape(shape), properties: { kind: 'undrawn', road: packed.texts[road] } }
      )),
      places: unpackPlaces(packed),
    };
  } catch (err) {
    console.warn('Unreadable map data:', err);
    return null;
  }
}
