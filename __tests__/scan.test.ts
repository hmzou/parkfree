import { cityRecordNotes } from '../src/services/signs/cityRecord';
import { decodeSign, encodeSign, SignPlate } from '../src/services/signs/plate';
import type { SignLine } from '../src/services/signs/post';
import { findSymbols } from '../src/services/signs/symbol';
import {
  correctScan, isTooFar, needsArrow, needsCheck, newPlate, provinceOf, ScannedPlate, scanPlates, sidesOf,
} from '../src/services/signs/scan';
import { streetParking } from '../src/services/streetParking';
import { setLocale } from '../src/i18n';
import { letterP, photo, RED } from './support/signPhoto';

const line = (text: string, y: number): SignLine => ({ text, x: 0.3, y, width: 0.3, height: 0.04 });
const scan = (...lines: string[]) => scanPlates({ lines: lines.map((text, i) => line(text, 0.1 + i * 0.05)), symbols: [] });
/** What counts all around the sign */
const rulesAt = (plates: ScannedPlate[]) => {
  const sides = sidesOf(plates);
  return sides && sides.map(({ side, rules }) => { expect(side).toBe('both'); return rules; })[0];
};

describe('a scanned photo', () => {
  it('gives an answer when everything on the sign is clear', () => {
    const plates = scan('NO PARKING', '7 AM - 9 AM', 'MON-FRI');
    expect(plates).toHaveLength(1);
    expect(encodeSign(rulesAt(plates)!)).toBe('N|12345:420-540|||');
  });

  it('has nothing to say about a shop front', () => {
    expect(scan('ICE CREAM', 'POUTINE')).toEqual([]);
    expect(scan()).toEqual([]);
  });

  it('holds back the answer until the driver checked what is doubtful', () => {
    const [plate] = scan('NO PARKING', '9 AM - 5 PM', 'MON FRI');
    expect(needsCheck(plate)).toBe(true);
    expect(rulesAt([plate])).toBeNull();
    expect(rulesAt([{ ...plate, confirmed: true }])).toHaveLength(1);
    // Other words can bring other doubts
    expect(correctScan({ ...plate, confirmed: true }, { text: 'NO PARKING\n9 AM - 5 PM\nMON' }).confirmed).toBe(false);
    expect(rulesAt([correctScan(plate, { text: 'NO PARKING\n9 AM - 5 PM\nMON-FRI' })])).toHaveLength(1);
  });

  it('knows when a photo from closer would tell', () => {
    const at = (pixels: number, text = '9h-17h') => scanPlates({
      lines: [line(text, 0.4)], symbols: [{ color: 'red', action: 'noParking', x: 0.35, y: 0.1, width: 0.2, height: 0.2, pixels }],
    })[0];
    expect(isTooFar(at(90))).toBe(false);
    expect(isTooFar(at(90, '9h-'))).toBe(true);
    // Another photo of a large sign shows the same words
    expect(isTooFar(at(200, '9h-'))).toBe(false);
    // Hours, but no symbol in sight. Words say it all on a sign without one.
    expect(isTooFar(scan('8 AM - 4 PM', 'MON-FRI')[0])).toBe(true);
    expect(isTooFar(scan('NO PARKING', '8 AM -')[0])).toBe(false);
    // The driver would rather say it, or has no photo
    expect(isTooFar(correctScan(at(90, '9h-'), { text: '9h-1' }))).toBe(false);
    expect(isTooFar(newPlate())).toBe(false);
    expect(isTooFar(scanPlates({ lines: null, symbols: [{ color: 'red', action: null, x: 0.35, y: 0.1, width: 0.2, height: 0.2, pixels: 40 }] })[0])).toBe(false);
  });

  it('never takes a lone P for permission to park', () => {
    const [plate] = scan('P', '9h-17h');
    expect(rulesAt([{ ...plate, confirmed: true }])).toBeNull();
    const seen = correctScan(plate, { seen: { action: 'noParking', reserved: null } });
    expect(encodeSign(rulesAt([seen])!)).toBe('N|0123456:540-1020|||');
  });

  it('never answers from the symbols alone when nothing could read the words', () => {
    const picture = photo([{ ring: RED, inside: letterP, slash: true, radius: 34, x: 120, y: 80 }]);
    const [plate] = scanPlates({ lines: null, symbols: findSymbols(picture) });
    expect(plate.action).toBe('noParking');
    expect(rulesAt([plate])).toBeNull();
    expect(rulesAt([correctScan(plate, { seen: { action: 'noStopping', reserved: null } })])).toBeNull();
    expect(encodeSign(rulesAt([correctScan(plate, { text: '23h - 7h' })])!)).toBe('N|0123456:1380-1860|||');
    expect(rulesAt([{ ...plate, confirmed: true }])).toHaveLength(1);
  });

  it('asks what else is on a green P before calling a street free', () => {
    const plate = correctScan(newPlate(), { seen: { action: 'parking', reserved: null } });
    expect(plate.doubts).toEqual(['words']);
    expect(rulesAt([plate])).toBeNull();
    expect(rulesAt([correctScan(plate, { text: '2 HR' })])).toHaveLength(1);
    // Nor is a crossed-out P picked by hand "at all times" until the driver says so
    expect(rulesAt([correctScan(newPlate(), { seen: { action: 'noParking', reserved: null } })])).toBeNull();
  });

  describe('with signs that point different ways', () => {
    const [stay] = scan('2 HR PARKING', '9 AM - 5 PM');
    const [never] = scan('NO PARKING');
    const sides = (...plates: ScannedPlate[]) => sidesOf(plates)?.map(({ side, rules }) => [side, encodeSign(rules)]);

    it('has an answer for each side of the post', () => {
      expect(sides({ ...stay, arrow: 'left' }, { ...never, arrow: 'right' })).toEqual([['left', 'P120|0123456:540-1020|||'], ['right', 'N||||']]);
      // One that counts both ways belongs to both answers
      expect(sides({ ...never, arrow: 'both' }, { ...stay, arrow: 'right' })).toEqual([['left', 'N||||'], ['right', 'N||||/P120|0123456:540-1020|||']]);
      expect(sides({ ...never, arrow: 'left' })).toEqual([['left', 'N||||'], ['right', '']]);
    });

    it('has one answer where both sides are the same', () => {
      expect(sides({ ...never, arrow: 'both' }, { ...stay, arrow: null })).toEqual([['both', 'N||||/P120|0123456:540-1020|||']]);
      expect(sides({ ...never, arrow: 'left' }, { ...never, arrow: 'right' })).toEqual([['both', 'N||||']]);
    });

    it('asks where a sign points instead of guessing', () => {
      const unknown = { ...never, arrow: null };
      expect(sidesOf([unknown, { ...stay, arrow: 'left' }])).toBeNull();
      expect(needsArrow(unknown, [unknown, { ...stay, arrow: 'left' }])).toBe(true);
      expect(needsArrow(unknown, [unknown, { ...stay, arrow: 'both' }])).toBe(false);
      // What the driver says about its words doesn't change its arrow
      expect(correctScan({ ...never, arrow: 'right' }, { text: 'NO STOPPING' }).arrow).toBe('right');
    });

    it('says nothing about either side while one of the signs is not clear', () => {
      const [doubtful] = scan('NO PARKING', '9 AM - 5 PM', 'MON FRI');
      expect(sidesOf([{ ...doubtful, arrow: 'right' }, { ...stay, arrow: 'left' }])).toBeNull();
    });
  });

  it('looks signs up in the list of the right province', () => {
    expect(provinceOf('Gatineau', scan('NO PARKING'))).toBe('QC');
    expect(provinceOf('Ottawa', scan('STATIONNEMENT INTERDIT'))).toBe('ON');
    expect(provinceOf('', scan('STATIONNEMENT INTERDIT'))).toBe('QC');
    expect(provinceOf('', scan('90 MIN', '8h - 17h'))).toBe('QC');
    expect(provinceOf('', scan('2 HR PARKING', '9 AM - 5 PM'))).toBe('ON');
    // Ottawa says it in both languages
    expect(provinceOf('', scan('ARRÊT INTERDIT', '6 AM - 6 PM', 'MON-FRI', 'LUN-VEN'))).toBe('ON');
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
