import { setLocale } from '../src/i18n';
import { buildSpotRecord, buildStreetRecord, integrityText, recordLines, recordText } from '../src/services/parkingRecord';
import { evaluateSpot, streetVerdict } from '../src/services/parkingRules';
import { ParkingSession, ParkingSpot } from '../src/types';

const start = new Date(2026, 5, 10, 10, 0);

function session(endMinutes: number | null): ParkingSession {
  const street = { kind: 'street', city: 'Ottawa', basis: 'default', road: 'av. Glebe Ave.' };
  const verdict = streetVerdict(street, start);
  const record = buildStreetRecord(
    street,
    verdict,
    { positionSource: 'gps', accuracyMeters: 8.4, dataAsOf: '2026-11-06T12:00:00.000Z' },
    start,
  );
  return {
    id: 'abc123',
    spotId: 'street_45.40000_-75.70000',
    userId: 'u1',
    lat: 45.4,
    lng: -75.7,
    startTime: start,
    endTime: endMinutes === null ? null : new Date(start.getTime() + endMinutes * 60_000),
    active: endMinutes === null,
    leaveBy: verdict.leaveBy,
    record,
  };
}

describe('parking record', () => {
  afterEach(() => setLocale('en'));

  it('snapshots the street, rule and limit', () => {
    const { record } = session(null);
    expect(record).toMatchObject({
      road: 'av. Glebe Ave.',
      city: 'Ottawa',
      basis: 'default',
      positionSource: 'gps',
      accuracyMeters: 8.4,
      leaveBy: new Date(2026, 5, 10, 13, 0).toISOString(),
    });
    expect(record!.verdict).toMatch(/^Free now · until 1:00/);
  });

  it('records no time where only the sign knows the limit', () => {
    const permit = { kind: 'street', city: 'Ottawa', basis: 'default', permit: 'Glebe' };
    const record = buildStreetRecord(
      permit, streetVerdict(permit, start), { positionSource: 'map', accuracyMeters: null, dataAsOf: null }, start,
    );
    expect(record).toMatchObject({ basis: 'city', leaveBy: null, verdict: 'Free now · the sign sets the limit' });
  });

  it('snapshots a pin with its own rule', () => {
    const lot: ParkingSpot = {
      id: 'osm_way_1', source: 'osm', lat: 45.4, lng: -75.7, type: 'lot', feeRequired: false,
      timeRestrictions: 'Max 2 hours', seasonalBan: false, occupied: false, occupiedSince: null, occupiedBy: null,
      city: 'Ottawa',
    };
    const record = buildSpotRecord(
      { ...lot, rule: evaluateSpot(lot, start) },
      { positionSource: 'map', accuracyMeters: null, dataAsOf: null },
      start,
    );
    expect(record).toMatchObject({
      kind: 'lot', basis: 'osm', maxstay: 'Max 2 hours', leaveBy: new Date(2026, 5, 10, 12, 0).toISOString(),
    });
  });

  it('says whether the car left before the limit', () => {
    const lines = (s: ParkingSession) => Object.fromEntries(recordLines(s).map(l => [l.label, l.value]));
    expect(lines(session(120))['Left before the limit']).toBe('Yes');
    expect(lines(session(200))['Left before the limit']).toBe('No');
    expect(lines(session(null))['Left before the limit']).toBeUndefined();
  });

  it('is written in the chosen language', () => {
    setLocale('fr');
    const text = recordText(session(60));
    expect(text).toContain('Preuve de stationnement');
    expect(text).toContain('Avenue Glebe, Ottawa');
    expect(text).toContain('GPS du téléphone');
    expect(text).toContain('abc123');
  });

  describe('honest times', () => {
    const minutes = (n: number) => new Date(start.getTime() + n * 60_000);
    const values = (s: ParkingSession, phoneEnds?: Record<string, string>) =>
      Object.fromEntries(recordLines(s, phoneEnds).map(l => [l.label, l.value]));

    it('says which clock set the times when the server heard late', () => {
      const s = session(200);
      const late: ParkingSession = {
        ...s,
        startTime: minutes(45),
        record: { ...s.record!, phoneStart: start.toISOString() },
      };
      const lines = values(late, { [s.id]: minutes(120).toISOString() });
      expect(lines['Parked at']).toContain('(phone clock)');
      expect(lines['Received by the server']).toBeDefined();
      expect(lines['Left at']).toContain('(phone clock)');
      // The car left after two hours; the server only heard after the limit
      expect(lines['Left before the limit']).toBe('Yes');
      expect(integrityText(late)).toContain('no connection');
    });

    it('does not claim server times for a session only this phone knows', () => {
      const s: ParkingSession = { ...session(60), localOnly: true };
      expect(values(s)['Parked at']).toContain('(phone clock)');
      expect(integrityText(s)).toContain('only on this phone');
    });

    it('claims them when the server set both', () => {
      expect(values(session(60))['Parked at']).not.toContain('phone clock');
      expect(integrityText(session(60))).toContain("ParkFree's server clock");
    });
  });
});
