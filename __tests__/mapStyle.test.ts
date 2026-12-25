import {
  buildPlacesGeoJSON,
  closestLine,
  lineLook,
  lineStyle,
  OverlayInfo,
  pinCode,
  pinsSignature,
  showsSpot,
  tagRules,
} from '../src/components/mapStyle';
import { evaluateSpot } from '../src/services/parkingRules';
import type { ParkingSpot } from '../src/types';

// Wednesday June 10, 2026
const at = (hour: number, day = 10) => new Date(2026, 5, day, hour, 0);
const line = (properties: Record<string, unknown>): GeoJSON.Feature => ({
  type: 'Feature', geometry: { type: 'LineString', coordinates: [[-75.7, 45.4], [-75.69, 45.4]] }, properties,
});
const street = (props: Partial<OverlayInfo> = {}): OverlayInfo =>
  ({ kind: 'street', city: 'Ottawa', basis: 'osm', ...props });
const meter = street({ kind: 'paid', basis: undefined, meter: '510-1050||' });

describe('lineLook', () => {
  it('follows the clock on a metered block', () => {
    expect(lineLook(meter, at(12), {})).toBe('pay');
    expect(lineLook(meter, at(20), {})).toBe('freeDefault');
  });

  it('only calls a street checked when somebody read its signs', () => {
    expect(lineLook(street(), at(12), {})).toBe('free');
    expect(lineLook(street({ basis: 'default' }), at(12), {})).toBe('freeDefault');
    expect(lineLook(street({ kind: 'unknown' }), at(12), {})).toBe('unknown');
    expect(lineLook(street({ kind: 'noParking' }), at(12), {})).toBe('no');
  });

  it('hides what the filters leave out', () => {
    const freeNow = { freeNow: true, confirmedOnly: false };
    const confirmedOnly = { freeNow: false, confirmedOnly: true };
    expect(lineLook(meter, at(12), {}, freeNow)).toBe('hidden');
    expect(lineLook(street({ basis: 'default' }), at(12), {}, freeNow)).toBe('freeDefault');
    expect(lineLook(street({ basis: 'default' }), at(12), {}, confirmedOnly)).toBe('hidden');
    expect(lineLook(street(), at(12), {}, confirmedOnly)).toBe('free');
  });
});

describe('tagRules and lineStyle', () => {
  it('numbers each distinct rule once and styles by number', () => {
    const { geoJSON, rules } = tagRules([
      line(street({ road: 'A ST' })),
      line(street({ road: 'B ST' })),
      line(street({ basis: 'default' })),
      line({ road: 'no kind' }),
    ]);
    expect(geoJSON.features.map(f => f.properties?.r)).toEqual([0, 0, 1]);
    expect(rules).toHaveLength(2);
    expect(lineStyle(['free', 'freeDefault']).opacity).toEqual(['match', ['get', 'r'], [0], 0.95, [1], 0.45, 0.6]);
    // Mapbox refuses a `match` with no branches
    expect(lineStyle(['free']).opacity).toBe(0.95);
    expect(lineStyle([]).opacity).toBe(0.6);
  });
});

describe('pins', () => {
  const pin = (id: string, overrides: Partial<ParkingSpot> = {}, now = at(12)): ParkingSpot => {
    const spot: ParkingSpot = {
      id, source: 'osm', lat: 45.4, lng: -75.7, type: 'lot', feeRequired: false, timeRestrictions: null,
      seasonalBan: false, occupied: false, occupiedSince: null, occupiedBy: null, city: 'Ottawa', ...overrides,
    };
    return { ...spot, rule: evaluateSpot(spot, now) };
  };

  it('needs two reports before a spot counts as full', () => {
    expect(pinCode(pin('a'), 1)).toBe('free');
    expect(pinCode(pin('a'), 2)).toBe('taken');
    expect(pinCode(pin('a', { feeUnknown: true }), 0)).toBe('unclear');
  });

  it('changes its signature only when a pin would look different', () => {
    const before = [pin('a'), pin('b', { type: 'street' })];
    const later = [pin('a', {}, at(13)), pin('b', { type: 'street' }, at(13))];
    expect(pinsSignature(later, {})).toBe(pinsSignature(before, {}));
    expect(pinsSignature([{ ...before[0], occupied: true }, before[1]], {})).not.toBe(pinsSignature(before, {}));
  });

  it('filters pins the same way as lines', () => {
    const all = { freeNow: false, confirmedOnly: false, showTaken: true };
    const unsure = pin('a', { feeUnknown: true });
    expect(showsSpot(unsure, all)).toBe(true);
    expect(showsSpot(unsure, { ...all, confirmedOnly: true })).toBe(false);
    expect(showsSpot(unsure, { ...all, freeNow: true })).toBe(false);
    expect(showsSpot({ ...pin('b'), occupied: true }, { ...all, freeNow: true })).toBe(false);
    expect(showsSpot(pin('b'), { ...all, freeNow: true })).toBe(true);
  });
});

describe('buildPlacesGeoJSON', () => {
  it('shows the lots to use during a ban only in winter', () => {
    const overlays: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection', features: [line(street()), line({ kind: 'banAlternate' })],
    };
    expect(buildPlacesGeoJSON(overlays, [], false).features).toHaveLength(0);
    expect(buildPlacesGeoJSON(overlays, [], true).features).toHaveLength(1);
  });
});

describe('closestLine', () => {
  // A street going east: the +1 side is drawn south of its middle, the -1 side north
  const side = (curb: number, coordinates = [[-75.7, 45.4], [-75.69, 45.4]]): GeoJSON.Feature =>
    ({ type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: { kind: 'street', curb } });
  const south = side(1);
  const north = side(-1);
  const tapAt = (metresNorth: number) => ({ latitude: 45.4 + metresNorth / 110_540, longitude: -75.695 });

  it('answers for the side that was touched, whichever comes first', () => {
    for (const lines of [[south, north], [north, south]]) {
      expect(closestLine(lines, tapAt(6), 16)).toBe(north);
      expect(closestLine(lines, tapAt(-6), 16)).toBe(south);
      expect(closestLine(lines, tapAt(1), 18)).toBe(north);
      expect(closestLine(lines, tapAt(-1), 18)).toBe(south);
    }
  });

  it('follows the direction the street was drawn in', () => {
    const west = [[-75.69, 45.4], [-75.7, 45.4]];
    expect(closestLine([side(1, west), side(-1, west)], tapAt(6), 16)?.properties?.curb).toBe(1);
    expect(closestLine([side(1, west), side(-1, west)], tapAt(-6), 16)?.properties?.curb).toBe(-1);
  });

  it('measures to the line itself, and copes with streets that have no side', () => {
    const middle = side(0);
    expect(closestLine([south, middle, north], tapAt(0), 16)).toBe(middle);
    const crossing = side(0, [[-75.6951, 45.399], [-75.6951, 45.401]]);
    expect(closestLine([south, crossing], tapAt(40), 16)).toBe(crossing);
    expect(closestLine([], tapAt(0), 16)).toBeUndefined();
  });

  it('lets a driver\'s sign answer for the curb it lies on, and only for that one', () => {
    // Its own copy of the curb, rounded a few centimetres away from the street's
    const sign = side(-1, [[-75.698, 45.399998], [-75.692, 45.399998]]);
    expect(closestLine([sign, south, north], tapAt(8), 16)).toBe(sign);
    expect(closestLine([sign, south, north], tapAt(-6), 16)).toBe(south);
  });

  it('reads streets made of several parts', () => {
    const parts: GeoJSON.Feature = {
      type: 'Feature', properties: { kind: 'street', curb: -1 },
      geometry: { type: 'MultiLineString', coordinates: [[[-75.71, 45.4], [-75.705, 45.4]], [[-75.7, 45.4], [-75.69, 45.4]]] },
    };
    expect(closestLine([south, parts], tapAt(6), 16)).toBe(parts);
  });
});
