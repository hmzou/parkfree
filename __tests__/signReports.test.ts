import {
  curbAround,
  placePin,
  placeSign,
  pointOnCurb,
  signStretch,
  snapToStreet,
  streetBearing,
} from '../src/services/signs/placement';
import { blankPlate, encodeSign } from '../src/services/signs/plate';
import {
  ambassadorLevel,
  collectAddedSign,
  isConfirmedAt,
  reportFromData,
  SignReport,
  signReportFeatures,
  submitSignReport,
  subscribeToSignReports,
} from '../src/services/signs/reports';

const mockCommit = jest.fn();
const mockSet = jest.fn();
/** What the server tells everyone who listens */
let mockTell: (snap: { docs: { id: string; data: () => object }[] }) => void = () => {};

jest.mock('../src/services/firebase', () => ({
  db: {},
  reporterNear: async () => 'me',
  withTimeout: (promise: Promise<unknown>) => promise,
}));
jest.mock('firebase/firestore', () => ({
  Timestamp: class Timestamp {},
  collection: jest.fn(),
  doc: () => ({ id: 'new' }),
  limit: jest.fn(),
  orderBy: jest.fn(),
  query: jest.fn(),
  serverTimestamp: jest.fn(),
  writeBatch: () => ({ set: mockSet, commit: () => mockCommit() }),
  onSnapshot: (_query: unknown, listener: typeof mockTell) => { mockTell = listener; },
}));

// A straight east–west street drawn west → east along latitude 45.42
const LAT = 45.42;
const street: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    properties: { kind: 'unknown', road: 'BANK ST' },
    geometry: { type: 'LineString', coordinates: [[-75.700, LAT], [-75.698, LAT], [-75.696, LAT]] },
  }],
};
// ~11 m north and south of the centreline
const north = { lat: LAT + 0.0001, lng: -75.699 };
const south = { lat: LAT - 0.0001, lng: -75.699 };

describe('snapToStreet', () => {
  it('finds the street, its name and distance', () => {
    const snap = snapToStreet(street, north)!;
    expect(snap.road).toBe('BANK ST');
    expect(snap.distanceMeters).toBeGreaterThan(10);
    expect(snap.distanceMeters).toBeLessThan(12);
    expect(streetBearing(snap)).toBeCloseTo(90, 0); // drawn eastward
  });

  it('ignores streets farther than 35 m', () => {
    expect(snapToStreet(street, { lat: LAT + 0.001, lng: -75.699 })).toBeNull();
  });

  const lines = (...features: [Record<string, unknown>, number[][]][]): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection',
    features: features.map(([properties, coordinates]) => ({
      type: 'Feature', properties, geometry: { type: 'LineString', coordinates },
    })),
  });

  it('finds a straight block whose ends are far away', () => {
    const long = lines([{ kind: 'street', road: 'THIRD AVE' }, [[-75.704, LAT], [-75.696, LAT]]]);
    expect(snapToStreet(long, { lat: LAT, lng: -75.7 })?.road).toBe('THIRD AVE');
  });

  it('takes the name of the line it runs along, never that of the cross street', () => {
    const unnamed: [Record<string, unknown>, number[][]] = [{ kind: 'free15' }, [[-75.7, LAT], [-75.698, LAT]]];
    const alongside: [Record<string, unknown>, number[][]] = [{ kind: 'street', road: 'THIRD AVE' }, [[-75.7, LAT + 0.00003], [-75.698, LAT + 0.00003]]];
    const across: [Record<string, unknown>, number[][]] = [{ kind: 'street', road: 'BANK ST' }, [[-75.699, LAT - 0.001], [-75.699, LAT + 0.001]]];
    const at = { lat: LAT - 0.00002, lng: -75.69903 };
    expect(snapToStreet(lines(unnamed, alongside), at)).toMatchObject({ road: 'THIRD AVE', feature: { properties: { kind: 'free15' } } });
    expect(snapToStreet(lines(unnamed, across), at)?.road ?? null).toBeNull();
  });
});

/** The metres from `middle`: to the east and to the north */
const from = (middle: { lat: number; lng: number }, east: number, north: number) => ({
  lat: middle.lat + north / 110_540,
  lng: middle.lng + east / (111_320 * Math.cos((LAT * Math.PI) / 180)),
});
const roads = (...features: [Record<string, unknown>, [number, number][]][]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: features.map(([properties, metres]) => ({
    type: 'Feature',
    properties: { kind: 'street', ...properties },
    geometry: { type: 'LineString', coordinates: metres.map(([x, y]) => { const { lat, lng } = from(corner, x, y); return [lng, lat]; }) },
  })),
});
const corner = { lat: LAT, lng: -75.7 };
const photo = (east: number, north: number, headingDeg: number | null = null, accuracyMeters = 5) => ({ ...from(corner, east, north), headingDeg, accuracyMeters });

describe('placeSign', () => {
  // Drawn eastward and northward: on Bank St north is left, on Elgin St east is right
  const crossing = roads([{ road: 'BANK ST' }, [[-150, 0], [150, 0]]], [{ road: 'ELGIN ST' }, [[0, -150], [0, 150]]]);

  it('takes the curb in front of the phone', () => {
    expect(placeSign(crossing, photo(60, 4, 330))).toMatchObject({ street: { road: 'BANK ST' }, side: 'left', sure: true });
    expect(placeSign(crossing, photo(60, -4, 150))).toMatchObject({ street: { road: 'BANK ST' }, side: 'right', sure: true });
    expect(placeSign(crossing, photo(4, 60, 60))).toMatchObject({ street: { road: 'ELGIN ST' }, side: 'right', sure: true });
  });

  it('sees a sign across the street', () => {
    expect(placeSign(crossing, photo(60, 3, 150))?.side).toBe('right');
  });

  it('goes by where the phone looks next to a corner, not by the closest street', () => {
    // 7 m from the middle of both streets, a little closer to Elgin
    expect(placeSign(crossing, photo(6.5, 7.5, 335))).toMatchObject({ street: { road: 'BANK ST' }, side: 'left' });
    expect(placeSign(crossing, photo(7.5, 6.5, 65))).toMatchObject({ street: { road: 'ELGIN ST' }, side: 'right' });
  });

  it('asks where the phone can\'t tell', () => {
    expect(placeSign(crossing, photo(60, 0))?.sure).toBe(false); // in the middle of the street, without a compass
    expect(placeSign(crossing, photo(7, 7, 20))?.sure).toBe(false); // at the corner, looking between both
    expect(placeSign(crossing, { ...photo(60, 4), accuracyMeters: null })?.sure).toBe(false);
    const parallel = roads([{ road: 'BANK ST' }, [[-150, 0], [150, 0]]], [{ road: 'BACK LANE' }, [[-150, 30], [150, 30]]]);
    expect(placeSign(parallel, photo(0, 12, 330, 20))?.sure).toBe(false);
    expect(placeSign(parallel, photo(0, 3, 330, 4))).toMatchObject({ street: { road: 'BANK ST' }, side: 'left', sure: true });
  });

  it('finds no street far from every one', () => {
    expect(placeSign(crossing, photo(80, 60, 0))).toBeNull();
  });

  it('knows the street of a line without a name', () => {
    const paid = roads([{ kind: 'paid', curb: -1 }, [[-50, 1], [50, 1]]], [{ road: 'BANK ST' }, [[-150, 0], [150, 0]]]);
    expect(placeSign(paid, photo(0, 5, 330))).toMatchObject({ street: { road: 'BANK ST', feature: { properties: { kind: 'paid' } } }, side: 'left', sure: true });
  });

  const north = photo(0, 5, 330), south = photo(0, -5, 150);
  const meter = (from: number, to: number, curb = -1): Parameters<typeof roads>[0] => [{ kind: 'paid', road: 'BANK ST', curb }, [[from, 0], [to, 0]]];
  const usual: Parameters<typeof roads>[0] = [{ road: 'BANK ST', basis: 'default' }, [[-150, 0], [150, 0]]];

  it('keeps what the city says about one side to that side', () => {
    for (const map of [roads(meter(-50, 50)), roads(meter(-50, 50), usual), roads(usual, meter(-50, 50))]) {
      expect(placeSign(map, north)).toMatchObject({ side: 'left', sure: true, unchecked: false });
      expect(placeSign(map, south)).toMatchObject({ side: 'right', sure: true, unchecked: true });
    }
  });

  it('knows where the map only has the usual rule, or none', () => {
    const unchecked = (properties: object) => placeSign(roads([{ road: 'BANK ST', ...properties }, [[-150, 0], [150, 0]]]), north)!.unchecked;
    expect([{ kind: 'unknown' }, { basis: 'default' }, { basis: 'permit' }, { kind: 'undrawn' }].map(unchecked)).toEqual([true, true, true, true]);
    expect([{ kind: 'noParking' }, { basis: 'osm' }, { kind: 'unknown', basis: 'osm' }, { kind: 'free15' }].map(unchecked)).toEqual([false, false, false, false]);
  });

  it('follows the whole block where meters come in pieces', () => {
    const block: Parameters<typeof roads>[0] = [{ kind: 'undrawn', road: 'BANK ST' }, [[-60, 1], [60, 1]]];
    const metres = (place: ReturnType<typeof placeSign>) => {
      const line = signStretch(place!.street, place!);
      return Math.round((line[line.length - 1][0] - line[0][0]) * 111_320 * Math.cos((LAT * Math.PI) / 180));
    };
    const map = roads(meter(-4, 5), meter(30, 38, 1), block);
    expect(metres(placeSign(roads(meter(-4, 5)), north))).toBe(9);
    expect(metres(placeSign(map, north))).toBe(60);
    expect(placeSign(map, north)).toMatchObject({ street: { road: 'BANK ST' }, side: 'left', unchecked: false });
    // Between two pieces
    expect(placeSign(map, photo(19, 5, 330))).toMatchObject({ street: { road: 'BANK ST' }, side: 'left', unchecked: true });
  });

  it('is not fooled where the map draws nothing for the street itself', () => {
    const lane: Parameters<typeof roads>[0] = [{ road: 'BACK LANE', basis: 'default' }, [[-150, 20], [150, 20]]];
    expect(placeSign(roads(lane), north)).toMatchObject({ street: { road: 'BACK LANE' } });
    expect(placeSign(roads(lane, [{ kind: 'undrawn', road: 'BANK ST' }, [[-60, 0], [60, 0]]]), north)).toMatchObject({ street: { road: 'BANK ST' }, side: 'left', sure: true });
  });
});

describe('the pin on the map', () => {
  const map = roads([{ road: 'BANK ST' }, [[-150, 0], [0, 0], [150, 20]]]);

  it('is on the closest curb', () => {
    expect(placePin(map, from(corner, -60, 5))).toMatchObject({ street: { road: 'BANK ST' }, side: 'left', sure: true });
    expect(placePin(map, from(corner, -60, -9))).toMatchObject({ side: 'right', sure: true });
    expect(placePin(map, from(corner, -60, 50))).toBeNull();
  });

  it('can go to the other side and back', () => {
    const near = placePin(map, from(corner, 70, 20))!;
    expect(near.side).toBe('left');
    const [lng, lat] = pointOnCurb({ ...near, side: 'right' });
    const far = placePin(map, { lat, lng })!;
    expect(far.side).toBe('right');
    const [backLng, backLat] = pointOnCurb({ ...far, side: 'left' });
    expect(placePin(map, { lat: backLat, lng: backLng })?.side).toBe('left');
  });

  it('shows the curb it means', () => {
    const line = curbAround(placePin(map, from(corner, -60, -5))!);
    line.forEach(([, lat]) => expect((lat - LAT) * 110_540).toBeCloseTo(-6, 0));
    expect((line[line.length - 1][0] - line[0][0]) * 111_320 * Math.cos((LAT * Math.PI) / 180)).toBeCloseTo(60, 0);
  });
});

describe('signStretch', () => {
  const metresPerDegLng = 111_320 * Math.cos((LAT * Math.PI) / 180);
  const ends = (stretch: number[][]) => {
    const lngs = stretch.map(p => p[0]);
    return [Math.min(...lngs), Math.max(...lngs)];
  };

  it('covers about 30 m either way along the street', () => {
    const snap = snapToStreet(street, { lat: LAT + 0.0001, lng: -75.698 })!;
    const stretch = signStretch(snap, { side: 'left' });
    const [west, east] = ends(stretch);
    expect((east - west) * metresPerDegLng).toBeGreaterThan(58);
    expect((east - west) * metresPerDegLng).toBeLessThan(62);
    stretch.forEach(([, lat]) => expect(lat).toBeCloseTo(LAT, 5));
  });

  it('follows the arrow, seen facing the sign', () => {
    const snap = snapToStreet(street, south)!;
    // Facing the south curb, east is on your left
    const [west, east] = ends(signStretch(snap, { side: 'right', arrow: 'left' }));
    expect(west).toBeCloseTo(-75.699, 5);
    expect((east - west) * metresPerDegLng).toBeCloseTo(30, 0);
    // Facing the north curb, east is on your right
    expect(ends(signStretch(snap, { side: 'left', arrow: 'right' }))[0]).toBeCloseTo(-75.699, 5);
    expect(ends(signStretch(snap, { side: 'left', arrow: 'left' }))[1]).toBeCloseTo(-75.699, 5);
  });

  it('stops at the end of the street', () => {
    const snap = snapToStreet(street, { lat: LAT, lng: -75.6961 })!;
    expect(ends(signStretch(snap, { side: 'right' }))[1]).toBeLessThanOrEqual(-75.696);
  });
});

describe('signReportFeatures', () => {
  const noParking = encodeSign([blankPlate('noParking')]);
  const twoHours = encodeSign([{ ...blankPlate('parking'), limit: 120 }]);
  const base: SignReport = {
    id: 'a', by: 'one', lat: LAT, lng: -75.699, side: 'right', road: 'Bank St', city: 'Ottawa',
    sign: noParking, stretch: [[-75.6993, LAT], [-75.6987, LAT]],
    createdAt: new Date('2026-11-01T10:00:00Z'),
  };
  const later = new Date('2026-11-05T10:00:00Z');

  it('draws the sign on its own curb', () => {
    const [f] = signReportFeatures([base]);
    expect(f.properties).toMatchObject({ kind: 'sign', basis: 'ambassador', sign: noParking, curb: 1, road: 'Bank St', oneReport: 1 });
    expect(signReportFeatures([{ ...base, side: 'left' }])[0].properties?.curb).toBe(-1);
  });

  it('lets the newest photo of a sign win', () => {
    const features = signReportFeatures([base, { ...base, id: 'b', by: 'two', sign: twoHours, createdAt: later }]);
    expect(features).toHaveLength(1);
    expect(features[0].properties).toMatchObject({ sign: twoHours, oneReport: 1 });
  });

  it('counts a sign as confirmed only when somebody else read the same', () => {
    const again = { ...base, id: 'b', lng: base.lng + 0.0001, createdAt: later };
    expect(signReportFeatures([base, again])[0].properties?.oneReport).toBe(1);
    expect(signReportFeatures([base, { ...again, by: 'two' }])[0].properties?.oneReport).toBeUndefined();
  });

  it('keeps both sides of the street and signs farther along', () => {
    expect(signReportFeatures([base, { ...base, id: 'c', side: 'left' }])).toHaveLength(2);
    expect(signReportFeatures([base, { ...base, id: 'd', lng: base.lng + 0.0004 }])).toHaveLength(2);
  });

  /** To the left no parking, to the right two hours */
  const split: SignReport = { ...base, way: 'left', other: { sign: twoHours, stretch: [[-75.6993, LAT], [-75.699, LAT]] } };

  it('draws both sides of a post whose signs point different ways', () => {
    const features = signReportFeatures([split]);
    expect(features.map(({ properties }) => properties?.sign)).toEqual([noParking, twoHours]);
    expect(features.map(({ geometry }) => (geometry as GeoJSON.LineString).coordinates)).toEqual([split.stretch, split.other!.stretch]);
    // A newer photo of the same post replaces both
    expect(signReportFeatures([split, { ...base, id: 'b', way: 'both', createdAt: later }])).toHaveLength(1);
  });

  it('takes two drivers to agree on both sides', () => {
    const again = { ...split, id: 'b', by: 'two', createdAt: later };
    const confirmed = (report: SignReport) => signReportFeatures([split, report]).every(({ properties }) => !properties?.oneReport);
    expect(confirmed(again)).toBe(true);
    expect(confirmed({ ...again, way: 'right' })).toBe(false);
    expect(confirmed({ ...again, other: { ...split.other!, sign: noParking } })).toBe(false);
    expect(confirmed({ ...again, other: undefined })).toBe(false);
  });

  it('drops reports it cannot read', () => {
    const stretch = [{ lng: -75.7, lat: LAT }, { lng: -75.69, lat: LAT }];
    const data = { ...base, stretch };
    expect(reportFromData('a', data)?.sign).toBe(noParking);
    expect(reportFromData('a', { ...data, sign: 'Z|9' })).toBeNull();
    expect(reportFromData('a', { ...data, stretch: [] })).toBeNull();
    expect(reportFromData('a', { ...data, way: 'left', other: { sign: twoHours, stretch } })).toMatchObject({
      way: 'left', other: { sign: twoHours, stretch: [[-75.7, LAT], [-75.69, LAT]] },
    });
    // The side it can read still counts
    const half = reportFromData('a', { ...data, way: 'left', other: { sign: 'Z|9', stretch } });
    expect(half?.sign).toBe(noParking);
    expect(half?.other).toBeUndefined();
  });
});

describe('after a driver has added a sign', () => {
  const sign = encodeSign([blankPlate('noParking')]);
  const report = {
    sign, way: 'both' as const, lat: LAT, lng: -75.699, side: 'left' as const, road: 'Bank St', city: 'Ottawa', stretch: [[-75.6993, LAT], [-75.6987, LAT]],
    evidence: { image: '', lat: LAT, lng: -75.699, accuracyMeters: 5, headingDeg: null, sideMethod: 'position' as const },
  };

  it('hands the new sign to the map, once', async () => {
    mockCommit.mockResolvedValue(undefined);
    await submitSignReport('user', report);
    const added = collectAddedSign()!;
    expect(signReportFeatures([added])[0]).toMatchObject({
      geometry: { coordinates: report.stretch },
      properties: { kind: 'sign', sign, road: 'Bank St', curb: -1, oneReport: 1 },
    });
    expect(added).not.toHaveProperty('evidence');
    expect(collectAddedSign()).toBeNull();
  });

  it('sends both sides of the post in one report', async () => {
    mockCommit.mockResolvedValue(undefined);
    mockSet.mockClear();
    const other = { sign: 'P120||||', stretch: [[-75.699, LAT], [-75.6987, LAT]] };
    await submitSignReport('user', { ...report, way: 'left', other });
    expect(mockSet.mock.calls[1][1]).toMatchObject({
      way: 'left', sign, other: { sign: 'P120||||', stretch: [{ lng: -75.699, lat: LAT }, { lng: -75.6987, lat: LAT }] },
    });
    expect(signReportFeatures([collectAddedSign()!]).map(({ properties }) => properties?.sign)).toEqual([sign, 'P120||||']);
  });

  it('shows nothing when the sign was not saved', async () => {
    mockCommit.mockRejectedValue(new Error('offline'));
    await expect(submitSignReport('user', report)).rejects.toThrow('offline');
    expect(collectAddedSign()).toBeNull();
  });

  it('knows a place as confirmed once two drivers agree there', () => {
    const { evidence: _evidence, ...data } = report;
    const told = (...by: string[]) => mockTell({
      docs: by.map((who, i) => ({ id: `${i}`, data: () => ({ ...data, by: who, stretch: data.stretch.map(([lng, lat]) => ({ lng, lat })) }) })),
    });
    subscribeToSignReports(() => {});
    told('one', 'one');
    expect(isConfirmedAt('Bank St', LAT, -75.699)).toBe(false);
    told('one', 'two');
    expect(isConfirmedAt('Bank St', LAT, -75.699)).toBe(true);
    expect(isConfirmedAt('Third Ave', LAT, -75.699)).toBe(false);
    expect(isConfirmedAt('Bank St', LAT, -75.698)).toBe(false);
  });
});

describe('ambassadorLevel', () => {
  it('goes up with more signs', () => {
    expect(ambassadorLevel(0)).toEqual({ level: 0, next: 1 });
    expect(ambassadorLevel(3)).toEqual({ level: 1, next: 15 });
    expect(ambassadorLevel(20)).toEqual({ level: 2, next: 50 });
    expect(ambassadorLevel(80)).toEqual({ level: 3, next: null });
  });
});
