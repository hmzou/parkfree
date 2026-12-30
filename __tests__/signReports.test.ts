import {
  guessSignSide,
  isUnchecked,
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
  writeBatch: () => ({ set: jest.fn(), commit: () => mockCommit() }),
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

describe('isUnchecked', () => {
  const like = (properties: object) => ({ feature: { properties } }) as unknown as Parameters<typeof isUnchecked>[0];

  it('is a street where the map only has the usual rule, or none', () => {
    expect(isUnchecked(like({ kind: 'unknown' }))).toBe(true);
    expect(isUnchecked(like({ kind: 'street', basis: 'default' }))).toBe(true);
    expect(isUnchecked(like({ kind: 'street', basis: 'permit' }))).toBe(true);
  });

  it('is not one with a sign, a meter or a record of the city', () => {
    expect(isUnchecked(like({ kind: 'sign', basis: 'ambassador' }))).toBe(false);
    expect(isUnchecked(like({ kind: 'paid' }))).toBe(false);
    expect(isUnchecked(like({ kind: 'noParking' }))).toBe(false);
    expect(isUnchecked(like({ kind: 'street', basis: 'osm' }))).toBe(false);
  });
});

describe('guessSignSide', () => {
  // Drawn eastward: north is on the left, south on the right
  it('uses the side you are standing on', () => {
    expect(guessSignSide(snapToStreet(street, north)!, north, null)).toEqual({ side: 'left', method: 'position' });
    expect(guessSignSide(snapToStreet(street, south)!, south, null)).toEqual({ side: 'right', method: 'position' });
  });

  it('keeps your side when the phone points along the street or at your own curb', () => {
    const snap = snapToStreet(street, north)!;
    expect(guessSignSide(snap, north, 90).side).toBe('left'); // facing east, along the street
    expect(guessSignSide(snap, north, 0).side).toBe('left'); // facing north, away from the street
  });

  it('picks the far side when the phone points across the street', () => {
    const snap = snapToStreet(street, north)!;
    // Standing on the north side and facing south (across): the sign is on the south curb
    expect(guessSignSide(snap, north, 180)).toEqual({ side: 'right', method: 'heading' });
    expect(guessSignSide(snap, north, 215).side).toBe('right'); // within 50°
    expect(guessSignSide(snap, north, 250).side).toBe('left'); // 70° off: not across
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

  it('drops reports it cannot read', () => {
    const data = { ...base, stretch: [{ lng: -75.7, lat: LAT }, { lng: -75.69, lat: LAT }] };
    expect(reportFromData('a', data)?.sign).toBe(noParking);
    expect(reportFromData('a', { ...data, sign: 'Z|9' })).toBeNull();
    expect(reportFromData('a', { ...data, stretch: [] })).toBeNull();
  });
});

describe('after a driver has added a sign', () => {
  const sign = encodeSign([blankPlate('noParking')]);
  const report = {
    sign, lat: LAT, lng: -75.699, side: 'left' as const, road: 'Bank St', city: 'Ottawa', stretch: [[-75.6993, LAT], [-75.6987, LAT]],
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
