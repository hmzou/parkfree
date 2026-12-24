import { cityRecordNotes } from '../src/services/signs/cityRecord';
import { decodeSign, encodeSign, SignPlate } from '../src/services/signs/plate';
import type { SignLine } from '../src/services/signs/post';
import { correctScan, needsCheck, newPlate, provinceOf, rulesHere, scanPlates } from '../src/services/signs/scan';
import { streetParking } from '../src/services/streetParking';
import { setLocale } from '../src/i18n';
import { letterP, photo, RED } from './support/signPhoto';

const line = (text: string, y: number): SignLine => ({ text, x: 0.3, y, width: 0.3, height: 0.04 });
const scan = (...lines: string[]) => scanPlates({ lines: lines.map((text, i) => line(text, 0.1 + i * 0.05)), picture: null });

describe('a scanned photo', () => {
  it('gives an answer when everything on the sign is clear', () => {
    const plates = scan('NO PARKING', '7 AM - 9 AM', 'MON-FRI');
    expect(plates).toHaveLength(1);
    expect(encodeSign(rulesHere(plates)!)).toBe('N|12345:420-540|||');
  });

  it('has nothing to say about a shop front', () => {
    expect(scan('ICE CREAM', 'POUTINE')).toEqual([]);
    expect(scan()).toEqual([]);
  });

  it('holds back the answer until the driver checked what is doubtful', () => {
    const [plate] = scan('NO PARKING', '9 AM - 5 PM', 'MON FRI');
    expect(needsCheck(plate)).toBe(true);
    expect(rulesHere([plate])).toBeNull();
    expect(rulesHere([{ ...plate, confirmed: true }])).toHaveLength(1);
    // Other words can bring other doubts
    expect(correctScan({ ...plate, confirmed: true }, { text: 'NO PARKING\n9 AM - 5 PM\nMON' }).confirmed).toBe(false);
    expect(rulesHere([correctScan(plate, { text: 'NO PARKING\n9 AM - 5 PM\nMON-FRI' })])).toHaveLength(1);
  });

  it('never takes a lone P for permission to park', () => {
    const [plate] = scan('P', '9h-17h');
    expect(rulesHere([{ ...plate, confirmed: true }])).toBeNull();
    const seen = correctScan(plate, { seen: { action: 'noParking', reserved: null } });
    expect(encodeSign(rulesHere([seen])!)).toBe('N|0123456:540-1020|||');
  });

  it('never answers from the symbols alone when nothing could read the words', () => {
    const picture = photo([{ ring: RED, inside: letterP, slash: true, radius: 34, x: 120, y: 80 }]);
    const [plate] = scanPlates({ lines: null, picture });
    expect(plate.action).toBe('noParking');
    expect(rulesHere([plate])).toBeNull();
    expect(rulesHere([correctScan(plate, { seen: { action: 'noStopping', reserved: null } })])).toBeNull();
    expect(encodeSign(rulesHere([correctScan(plate, { text: '23h - 7h' })])!)).toBe('N|0123456:1380-1860|||');
    expect(rulesHere([{ ...plate, confirmed: true }])).toHaveLength(1);
  });

  it('asks what else is on a green P before calling a street free', () => {
    const plate = correctScan(newPlate(), { seen: { action: 'parking', reserved: null } });
    expect(plate.doubts).toEqual(['words']);
    expect(rulesHere([plate])).toBeNull();
    expect(rulesHere([correctScan(plate, { text: '2 HR' })])).toHaveLength(1);
    // A crossed-out P often stands alone: it forbids parking at any time
    expect(rulesHere([correctScan(newPlate(), { seen: { action: 'noParking', reserved: null } })])).toHaveLength(1);
  });

  it('leaves out signs for the other side of the post, clear or not', () => {
    const [near] = scan('2 HR PARKING', '9 AM - 5 PM');
    const away = { ...newPlate(), here: false };
    expect(rulesHere([near, away])).toHaveLength(1);
    expect(rulesHere([{ ...near, here: false }, away])).toEqual([]);
  });

  it('looks signs up in the list of the right province', () => {
    expect(provinceOf('Gatineau', scan('NO PARKING'))).toBe('QC');
    expect(provinceOf('Ottawa', scan('STATIONNEMENT INTERDIT'))).toBe('ON');
    expect(provinceOf('', scan('STATIONNEMENT INTERDIT'))).toBe('QC');
    expect(provinceOf('', scan('90 MIN', '8h - 17h'))).toBe('QC');
    expect(provinceOf('', scan('2 HR PARKING', '9 AM - 5 PM'))).toBe('ON');
  });
});

describe("the City's record of the same block", () => {
  const at = { lat: 45.4, lng: -75.7 };
  const street = (properties: Record<string, unknown>, lat = 45.4): GeoJSON.Feature => ({
    type: 'Feature', properties, geometry: { type: 'LineString', coordinates: [[-75.701, lat], [-75.699, lat]] },
  });
  const notes = (sign: string, features: GeoJSON.Feature[], road: string | null = 'BANK ST') => (
    cityRecordNotes({ type: 'FeatureCollection', features }, at, road, decodeSign(sign) as SignPlate[])
      .map(({ match, key, params }) => [match, key, ...Object.values(params ?? {})])
  );
  const meter = street({ kind: 'paid', road: 'BANK ST', maxStayHours: '2' });

  it('says when the meters agree with the sign', () => {
    expect(notes('P120$||||', [meter])).toEqual([['same', 'scan.record.paidLimit', '2\u00a0h']]);
    expect(notes('P$||||', [meter])).toEqual([['same', 'scan.record.paidLimit', '2\u00a0h']]);
    expect(notes('P60$||||', [meter])).toEqual([['differs', 'scan.record.paidOther', '2\u00a0h']]);
  });

  it('warns about a pay station the sign does not mention', () => {
    expect(notes('P60||||', [meter])).toEqual([['differs', 'scan.record.paidMissing']]);
    expect(notes('S|12345:420-540|||', [meter])).toEqual([['more', 'scan.record.paidMissing']]);
  });

  it('names the permit area in the language of the app', () => {
    const permit = street({ kind: 'street', permit: 'Glebe', permitFr: 'Glebe (fr)' });
    expect(notes('P60|||permit|', [permit])).toEqual([['same', 'scan.record.permitSame', 'Glebe']]);
    setLocale('fr');
    expect(notes('P60||||', [permit])).toEqual([['more', 'scan.record.permit', 'Glebe (fr)']]);
    setLocale('en');
  });

  it('ignores the cross street and blocks further away', () => {
    expect(notes('P60||||', [street({ kind: 'paid', road: 'SOMERSET ST', maxStayHours: '2' })])).toEqual([]);
    expect(notes('P60||||', [street({ kind: 'paid', road: 'BANK ST', maxStayHours: '2' }, 45.401)])).toEqual([]);
    expect(notes('P15||||', [street({ kind: 'free15' })])).toEqual([['same', 'scan.record.free15']]);
  });
});

describe('parking on a street', () => {
  const now = new Date('2026-06-08T10:00:00');
  const verdict = { level: 'limited' as const, leaveBy: new Date('2026-06-08T12:00:00'), allowedFrom: null, notes: [] };
  const info = { kind: 'sign', basis: 'driver', city: 'Ottawa', road: 'BANK ST', sign: 'P120||||' };
  const at = { lat: 45.4, lng: -75.7 };

  it('shares the point on the street, never where the phone is', () => {
    const phone = { coordinate: { latitude: 45.40011, longitude: -75.70022 }, accuracyMeters: 6 };
    const parking = streetParking({ info, verdict, at, phone, dataAsOf: '2026-06-01T00:00:00Z' }, now);
    expect(parking.spotId).toBe('street_45.40000_-75.70000');
    expect(parking).toMatchObject({ lat: 45.40011, lng: -75.70022, leaveBy: verdict.leaveBy, label: 'BANK ST' });
    expect(parking.record).toMatchObject({ basis: 'driver', sign: 'P120||||', positionSource: 'gps', accuracyMeters: 6 });
  });

  it('falls back on the street when the phone is elsewhere', () => {
    const parking = streetParking({ info, verdict, at, phone: null, dataAsOf: '2026-06-01T00:00:00Z' }, now);
    expect(parking).toMatchObject({ lat: 45.4, lng: -75.7 });
    expect(parking.record).toMatchObject({ positionSource: 'map', accuracyMeters: null });
  });
});
