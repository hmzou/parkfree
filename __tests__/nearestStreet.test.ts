import type { Blockage } from '../src/services/blockages';
import { closestStreets, nearestFreeStreet, streetsForStay } from '../src/services/nearestStreet';

const line = (kind: string, road: string, coords: number[][]): GeoJSON.Feature => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: coords },
  properties: { kind, road },
});

// Two east-west streets ~110 m and ~330 m north of the origin, plus paid and
// no-parking lines right on top of it that must be ignored.
const origin = { latitude: 45.4, longitude: -75.7 };
const overlays: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    line('paid', 'PAID ST', [[-75.701, 45.4], [-75.699, 45.4]]),
    line('noParking', 'HWY', [[-75.701, 45.4001], [-75.699, 45.4001]]),
    line('street', 'NEAR ST', [[-75.702, 45.401], [-75.698, 45.401]]),
    line('street', 'FAR ST', [[-75.702, 45.403], [-75.698, 45.403]]),
  ],
};

describe('nearestFreeStreet', () => {
  it('picks the closest free street and measures to the line, not its ends', () => {
    const hit = nearestFreeStreet(overlays, origin)!;
    expect(hit.road).toBe('Near St');
    expect(hit.distanceMeters).toBeGreaterThan(105);
    expect(hit.distanceMeters).toBeLessThan(115);
    // Closest point is straight north of the origin
    expect(hit.lng).toBeCloseTo(-75.7, 5);
    expect(hit.lat).toBeCloseTo(45.401, 5);
  });

  it('ignores paid and no-parking lines', () => {
    const onlyBad: GeoJSON.FeatureCollection = { ...overlays, features: overlays.features.slice(0, 2) };
    expect(nearestFreeStreet(onlyBad, origin)).toBeNull();
  });

  it('returns null when nothing is within walking range', () => {
    expect(nearestFreeStreet(overlays, { latitude: 45.5, longitude: -75.7 })).toBeNull();
  });
});

describe('what counts as free', () => {
  // Wednesday June 10, 2026
  const at = (hour: number) => new Date(2026, 5, 10, hour, 0);
  const metered = {
    ...line('paid', 'BANK ST', [[-75.701, 45.4002], [-75.699, 45.4002]]),
  };
  metered.properties = { ...metered.properties, city: 'Ottawa', meter: '510-1050||' };
  const quiet = line('street', 'QUIET ST', [[-75.702, 45.403], [-75.698, 45.403]]);
  const both: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [metered, quiet] };

  it('counts a metered block once its meters are off', () => {
    expect(nearestFreeStreet(both, origin, at(12))?.road).toBe('Quiet St');
    expect(nearestFreeStreet(both, origin, at(20))?.road).toBe('Bank St');
  });

  it('can leave out streets known only by the default rule', () => {
    const checked = line('street', 'CHECKED ST', [[-75.702, 45.405], [-75.698, 45.405]]);
    checked.properties = { ...checked.properties, basis: 'osm' };
    const assumed = { ...quiet, properties: { ...quiet.properties, basis: 'default' } };
    const all: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [metered, assumed, checked] };
    expect(nearestFreeStreet(all, origin, at(12), {})?.road).toBe('Quiet St');
    expect(nearestFreeStreet(all, origin, at(12), {}, true)?.road).toBe('Checked St');
  });

  it('believes a sign photo over the line underneath', () => {
    const photo = line('noParking', 'QUIET ST', [[-75.7003, 45.403], [-75.6997, 45.403]]);
    photo.properties = { ...photo.properties, basis: 'ambassador' };
    const hit = nearestFreeStreet({ type: 'FeatureCollection', features: [quiet, photo] }, origin, at(12))!;
    expect(hit.road).toBe('Quiet St');
    // Not the closest point, which the sign forbids, but farther along the street
    expect(Math.abs(hit.lng + 75.7)).toBeGreaterThan(0.0003);
  });

  it('sends nobody to where a street is blocked', () => {
    const near = line('street', 'NEAR ST', [[-75.702, 45.401], [-75.698, 45.401]]);
    const streets: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [near, quiet] };
    const blocked = (road: string): Blockage[] => [{
      id: 'b', lat: 45.401, lng: -75.7, road, reason: 'works', until: at(23), reportedAt: at(11), drivers: 1, lastUntil: at(23),
    }];
    const hit = nearestFreeStreet(streets, origin, at(12), {}, false, blocked('NEAR ST'))!;
    // Farther along the same street, out of the way of the work
    expect(hit.road).toBe('Near St');
    expect(Math.abs(hit.lng + 75.7) * 78_000).toBeGreaterThan(115);
    expect(streetsForStay(streets, origin, 60, at(12), {}, blocked('NEAR ST'))[0].lng).toBeCloseTo(hit.lng, 6);
    // A cross street has its own reports
    expect(nearestFreeStreet(streets, origin, at(12), {}, false, blocked('SIDE ST'))!.lng).toBeCloseTo(-75.7, 5);
    // A block that is blocked from end to end is left out
    const short = line('street', 'NEAR ST', [[-75.7003, 45.401], [-75.6997, 45.401]]);
    expect(nearestFreeStreet({ ...streets, features: [short, quiet] }, origin, at(12), {}, false, blocked('NEAR ST'))?.road)
      .toBe('Quiet St');
  });

  it('passes a block for a few minutes while another street allows an hour', () => {
    const brief = line('street', 'BRIEF ST', [[-75.701, 45.401], [-75.699, 45.401]]);
    brief.properties = { ...brief.properties, basis: 'osm', city: 'Ottawa', maxstay: '15 min' };
    const nearest = (...features: GeoJSON.Feature[]) =>
      nearestFreeStreet({ type: 'FeatureCollection', features }, origin, at(12))?.road;
    expect(nearest(brief, quiet)).toBe('Quiet St');
    expect(nearest(brief)).toBe('Brief St');
  });

  it('finds streets that allow the whole stay', () => {
    const short = line('street', 'SHORT ST', [[-75.701, 45.401], [-75.699, 45.401]]);
    short.properties = { ...short.properties, basis: 'osm', city: 'Ottawa', maxstay: '1 h' };
    const long = { ...quiet, properties: { ...quiet.properties, city: 'Gatineau' } };
    const streets: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [short, long] };
    expect(streetsForStay(streets, origin, 60, at(12), {}).map(s => s.road)).toEqual(['Short St', 'Quiet St']);
    expect(streetsForStay(streets, origin, 240, at(12), {}).map(s => s.road)).toEqual(['Quiet St']);
  });

  it('lists a street once, however many lines it has', () => {
    const more = line('street', 'NEAR ST', [[-75.702, 45.4015], [-75.698, 45.4015]]);
    const hits = closestStreets(
      { ...overlays, features: [...overlays.features, more] },
      origin,
      { count: 5, maxMeters: 1500, accept: p => p.kind === 'street' },
    );
    expect(hits.map(h => h.road)).toEqual(['Near St', 'Far St']);
    expect(hits[0].distanceMeters).toBeLessThan(115);
  });
});
