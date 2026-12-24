import { liveSpots, takenStreetSpots } from '../src/hooks/useSpots';
import { countReports } from '../src/services/firebase';
import type { ParkingSpot } from '../src/types';

jest.mock('firebase/firestore', () => ({ getFirestore: () => ({}) }));
jest.mock('firebase/app', () => ({ getApps: () => [{}], getApp: () => ({}) }));
jest.mock('firebase/auth', () => ({ getAuth: () => ({}) }));

const now = new Date(2026, 5, 10, 10, 0);
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

const spot = (id: string, overrides: Partial<ParkingSpot> = {}): ParkingSpot => ({
  id, source: 'osm', lat: 45.42, lng: -75.69, type: 'street', feeRequired: false, timeRestrictions: null,
  seasonalBan: false, occupied: false, occupiedSince: null, occupiedBy: null, city: 'Ottawa', ...overrides,
});
const hold = (id: string, until: Date) =>
  spot(id, { occupied: true, occupiedSince: now, occupiedBy: 'session', occupiedUntil: until });

describe('takenStreetSpots', () => {
  it('reads the position from the id and drops expired holds and pins', () => {
    const taken = takenStreetSpots([
      hold('street_45.41234_-75.69876', later(60)),
      hold('street_45.40000_-75.70000', later(-1)),
      hold('osm_way_123', later(60)),
    ], now);
    expect(taken).toEqual([{ id: 'street_45.41234_-75.69876', lat: 45.41234, lng: -75.69876, until: later(60) }]);
  });
});

describe('liveSpots', () => {
  it('fills in the rule and other drivers\' cars, and frees spots as time passes', () => {
    const known = [spot('a'), spot('b', { type: 'lot' })];
    const remote = [hold('a', later(30))];
    const [a, b] = liveSpots(known, remote, now, {});
    expect(a).toMatchObject({ occupied: true, occupiedUntil: later(30) });
    expect(a.rule?.leaveBy).toEqual(new Date(2026, 5, 10, 13, 0));
    expect(b).toMatchObject({ occupied: false, rule: { leaveBy: null } });
    expect(liveSpots(known, remote, later(31), {})[0].occupied).toBe(false);
  });
});

describe('countReports', () => {
  it('forgets reports after two hours', () => {
    const reports = [
      { spotId: 'a', at: later(-10) },
      { spotId: 'a', at: later(-119) },
      { spotId: 'b', at: later(-121) },
    ];
    expect(countReports(reports, now)).toEqual({ a: 2 });
    expect(countReports(reports, later(2))).toEqual({ a: 1 });
  });
});
