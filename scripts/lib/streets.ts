/**
 * Turns the raw street lines into one answer per curb: every line gets its
 * official road name, permit area and winter-ban exemption, and where two
 * sources cover the same block only the better one is kept.
 */
import { OTHER_SIDE } from '../curbs';
import {
  compactLine, coveredShare, coveringSource, lineParts, metresBetween, NearestSource, samplePoints, segmentIndex,
  toLineGeometry,
} from './geometry';
import { roadKey, sameRoad } from './roadNames';

type Street = GeoJSON.Feature;
type Properties = Record<string, string | number>;

const props = (street: Street) => (street.properties ?? {}) as Properties;
const withProps = (street: Street, properties: Properties): Street => ({ ...street, properties });

/** Mapped streets and the City's centrelines are rarely farther apart than this */
const SAME_ROAD_METRES = 12;
/** Meters are drawn along the curb, not the centreline */
const CURB_TO_ROAD_METRES = 20;
/** How much of a block another line must follow to speak for it */
const HALF = 0.5;

// ─── Names ────────────────────────────────────────────────────────────────────

/** One street, one name: lines take the name of the official road they follow, unless theirs is another road's. */
export function nameFromRoads(streets: Street[], roads: Street[]): Street[] {
  const near = segmentIndex(roads.filter(road => props(road).road));
  return streets.map(street => {
    const { road, kind } = props(street);
    const metres = kind === 'paid' || kind === 'free15' ? CURB_TO_ROAD_METRES : SAME_ROAD_METRES;
    const official = props(coveringSource(street, near, metres, HALF) ?? street).road;
    if (!official || official === road || (road && !sameRoad(road, official))) return street;
    return withProps(street, { ...props(street), road: official });
  });
}

// ─── Closed streets ───────────────────────────────────────────────────────────

/**
 * The cities' lists still have pedestrian malls, private roads and roads that
 * were closed. Only a closed road of the same name counts: a square or a path
 * beside a street says nothing about it. A bus road that already says no
 * parking stays: that is still true.
 */
export function openToCars(roads: Street[], closed: Street[]): Street[] {
  const near = segmentIndex(closed);
  return roads.filter(road => {
    if (props(road).kind === 'noParking') return true;
    const source = coveringSource(road, near, SAME_ROAD_METRES, HALF);
    return !source || !sameRoad(props(road).road, props(source).road);
  });
}

// ─── Permit areas and winter bans ─────────────────────────────────────────────

/**
 * Streets where the City lets permit holders stay longer have signs with a limit
 * for everyone else. That also answers a bigger road nobody has checked: there
 * is parking, and the signs say for how long.
 */
export function markPermitAreas(streets: Street[], permitRoads: Street[]): Street[] {
  const near = segmentIndex(permitRoads);
  return streets.map(street => {
    const own = props(street);
    const uncheckedRoad = own.kind === 'unknown' && own.basis !== 'osm';
    if (own.kind !== 'street' && !uncheckedRoad) return street;
    const zone = coveringSource(street, near, SAME_ROAD_METRES, HALF);
    if (!zone) return street;
    const { area, areaFr } = props(zone);
    return withProps(street, {
      ...own,
      ...(uncheckedRoad ? { kind: 'street', basis: 'permit' } : null),
      permit: area,
      ...(areaFr && areaFr !== area ? { permitFr: areaFr } : null),
    });
  });
}

/**
 * Where signs ban stopping at rush hour, neither a permit area nor the default
 * rule says enough. Grey until somebody checks; meters and curbs mapped from
 * the signs keep their answer.
 */
export function uncheckedAtRushHour(streets: Street[], hasRushHour: (street: Street) => boolean): Street[] {
  return streets.map(street => {
    const { basis, permit, permitFr, ...own } = props(street);
    return own.kind === 'street' && basis !== 'osm' && hasRushHour(street) ? withProps(street, { ...own, kind: 'unknown' }) : street;
  });
}

/** Commercial blocks where a car may stay during a winter parking ban. */
export function markBanExempt(streets: Street[], exemptRoads: Street[]): Street[] {
  const near = segmentIndex(exemptRoads);
  return streets.map(street => {
    const own = props(street);
    if (own.kind !== 'street' && own.kind !== 'paid' && own.kind !== 'free15') return street;
    return coveredShare(street, near, CURB_TO_ROAD_METRES) >= HALF ? withProps(street, { ...own, banExempt: 1 }) : street;
  });
}

// ─── One answer per curb ──────────────────────────────────────────────────────

/**
 * A mapped parking lane is only free on a public street. The same lanes on a
 * campus, a government complex or a private road have an owner with other rules.
 */
export function onPublicStreets(curbs: Street[], roads: Street[]): Street[] {
  const near = segmentIndex(roads.filter(road => props(road).kind !== 'noParking'));
  return curbs.filter(curb => props(curb).kind === 'noParking' || coveredShare(curb, near, SAME_ROAD_METRES) >= HALF);
}

/** Leaves out each `target` that `sources` cover for at least half its length. */
function withoutCovered(
  streets: Street[],
  isTarget: (own: Properties) => boolean,
  isSource: (own: Properties) => boolean,
  metres: number,
): Street[] {
  const near = segmentIndex(streets.filter(street => isSource(props(street))));
  return streets.filter(street => !isTarget(props(street)) || coveredShare(street, near, metres) < HALF);
}

/** Where only one side of a street is mapped, the other keeps what the city's own data says about the road. */
export function fillOtherSides(curbs: Street[], roads: Street[]): Street[] {
  const near = segmentIndex(roads);
  return curbs.flatMap(curb => {
    const own = props(curb);
    if (own.kind !== OTHER_SIDE) return [curb];
    const road = props(coveringSource(curb, near, SAME_ROAD_METRES, HALF) ?? curb);
    if (road.kind !== 'street' && road.kind !== 'unknown') return [];
    return [withProps(curb, { ...road, curb: own.curb })];
  });
}

/** About one block, so the streets on both sides count */
const AMONG_METERS_METRES = 120;

/**
 * Among meters, a block without any has signs against parking rather than no
 * signs at all. Grey until somebody checks, instead of free by default. Meters
 * of its own street are enough; one other street with meters is not, because
 * most side streets of a shopping street are homes. `signed` tells where every
 * block has signs, meters or not.
 */
function uncheckedAmongMeters(streets: Street[], signed: (line: number[][]) => boolean): Street[] {
  const meters = new Map<string, Street[]>();
  for (const street of streets) {
    const { kind, road } = props(street);
    if (kind === 'paid') meters.set(roadKey(road), [...(meters.get(roadKey(road)) ?? []), street]);
  }
  const anyMeter = segmentIndex([...meters.values()].flat());
  const byRoad = [...meters].map(([road, blocks]): [string, NearestSource] => [road, segmentIndex(blocks)]);
  const amongMeters = (point: number[], own: string) => {
    if (!anyMeter(point, AMONG_METERS_METRES)) return false;
    const roads = byRoad.filter(([, near]) => near(point, AMONG_METERS_METRES)).map(([road]) => road);
    return roads.length > 1 || (own !== '' && roads.includes(own));
  };
  return streets.map(street => {
    const { basis, ...own } = props(street);
    // Where the City gives permits, the signs do allow parking for a while
    if (own.kind !== 'street' || basis !== 'default' || own.permit) return street;
    const lines = lineParts(street.geometry);
    const points = lines.flatMap(samplePoints);
    const among = points.filter(point => amongMeters(point, roadKey(own.road))).length;
    return among < points.length * HALF && !lines.some(signed) ? street : withProps(street, { ...own, kind: 'unknown' });
  });
}

/** Longer pieces have room for a few cars between the corners */
const CROSSOVER_METRES = 30;

/**
 * Between the two halves of a divided road, or two corners of the same cross
 * street, a short piece of a side street is the inside of a junction. It isn't
 * offered as free parking.
 */
export function withoutCrossovers(roads: Street[]): Street[] {
  const node = ([lng, lat]: number[]) => `${lng.toFixed(5)},${lat.toFixed(5)}`;
  const roadsAt = new Map<string, Set<string>>();
  for (const road of roads) {
    const key = roadKey(props(road).road);
    if (!key) continue;
    for (const line of lineParts(road.geometry)) {
      for (const end of [line[0], line[line.length - 1]]) roadsAt.set(node(end), (roadsAt.get(node(end)) ?? new Set()).add(key));
    }
  }
  const isCrossover = (line: number[][], own: string) => {
    const metres = line.slice(1).reduce((sum, point, i) => sum + metresBetween(line[i], point), 0);
    const across = roadsAt.get(node(line[line.length - 1]));
    return metres < CROSSOVER_METRES && [...roadsAt.get(node(line[0])) ?? []].some(key => key !== own && across?.has(key));
  };
  return roads.filter(road => {
    const { kind, basis, permit, road: name } = props(road);
    return kind !== 'street' || basis !== 'default' || permit
      || !lineParts(road.geometry).every(line => isCrossover(line, roadKey(name)));
  });
}

/**
 * `curbs` come from people who read the signs, `roads` from a city-wide default.
 * `signed` tells where every block has signs, so that the default says nothing.
 */
export function onePerCurb(
  curbs: Street[],
  roads: Street[],
  city: Street[],
  signed: (line: number[][]) => boolean = () => false,
): Street[] {
  const isCurb = ({ curb }: Properties) => curb !== undefined;
  // Mapped curbs replace the default rule of the road they belong to
  let streets = withoutCovered(
    [...withoutCrossovers(roads), ...curbs],
    own => own.kind === 'street' && !isCurb(own),
    isCurb,
    SAME_ROAD_METRES,
  );
  // A block with meters must not look free as well
  streets = withoutCovered(
    [...streets, ...city],
    own => own.kind === 'street' || (own.kind === 'unknown' && isCurb(own)),
    own => own.kind === 'paid',
    CURB_TO_ROAD_METRES,
  );
  // A road nobody checked stays out of the way of any answer
  return withoutCovered(
    uncheckedAmongMeters(streets, signed),
    own => own.kind === 'unknown' && !isCurb(own),
    own => own.kind !== 'unknown' || isCurb(own),
    SAME_ROAD_METRES,
  );
}

// ─── Blocks without a line ────────────────────────────────────────────────────

/** A block is drawn when its own street's lines cover this much of it */
const NEARLY_ALL = 0.9;

/**
 * Blocks the map draws nothing for, or not all along, such as those with meters here and there.
 * The app has to know that they are there, or it takes somebody on one of them to be on the next street.
 */
export function undrawnBlocks(roads: Street[], streets: Street[]): Street[] {
  const lines = new Map<string, Street[]>();
  for (const street of streets) {
    const { kind, road } = props(street);
    // Meters come in pieces of a few cars each
    if (kind !== 'paid' && road) lines.set(roadKey(road), [...(lines.get(roadKey(road)) ?? []), street]);
  }
  const drawn = new Map([...lines].map(([key, own]) => [key, segmentIndex(own)]));
  return withoutCrossovers(roads).flatMap(block => {
    const { road } = props(block);
    const own = drawn.get(roadKey(road));
    return road && (!own || coveredShare(block, own, SAME_ROAD_METRES) < NEARLY_ALL) ? [withProps(block, { kind: 'undrawn', road })] : [];
  });
}

// ─── Size ─────────────────────────────────────────────────────────────────────

/** Rounds and simplifies the lines, and joins blocks of a street that say the same. */
export function joinBlocks(streets: Street[]): Street[] {
  const joined = new Map<string, { properties: Properties; lines: number[][][] }>();
  streets.forEach((street, i) => {
    const lines = lineParts(street.geometry).map(compactLine).filter(line => line.length >= 2);
    if (lines.length === 0) return;
    const properties = props(street);
    // Unnamed lines are different places
    const key = properties.road ? JSON.stringify(Object.entries(properties).sort(([a], [b]) => (a < b ? -1 : 1))) : `#${i}`;
    const group = joined.get(key);
    if (group) group.lines.push(...lines);
    else joined.set(key, { properties, lines });
  });
  return [...joined.values()].map(({ properties, lines }) => ({
    type: 'Feature', geometry: toLineGeometry(lines), properties,
  }));
}
