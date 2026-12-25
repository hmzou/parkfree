import { encodeSign, SignAction } from '../src/services/signs/plate';
import { correctScan, isUnread, newPlate, rulesHere, ruleOf, ScannedPlate, scanPlates } from '../src/services/signs/scan';
import type { Province } from '../src/services/signs/catalogue';
import { USUAL, usualSigns } from '../src/services/signs/usual';

const picked = (action: SignAction, reserved: 'accessible' | null = null) => correctScan(newPlate(), { seen: { action, reserved } });
const scan = (...lines: string[]) => scanPlates({ lines: lines.map((text, i) => ({ text, x: 0.3, y: 0.1 + i * 0.05, width: 0.3, height: 0.04 })), symbols: [] })[0];
const codes = (plate: ScannedPlate, province: Province) => usualSigns(plate, province).map(sign => encodeSign([ruleOf(sign)!]));

describe('the usual signs', () => {
  const all = Object.entries(USUAL).flatMap(([province, byAction]) => (
    Object.entries(byAction).map(([action, signs]) => [province, action, signs] as const)
  ));

  it.each(all)('of %s for %s are read without a doubt, each only once', (_, action, signs) => {
    const read = signs.map(words => correctScan(picked(action as SignAction), { text: words }));
    expect(read.filter(({ text, doubts, unread }) => (text && doubts.length > 0) || unread.length > 0)).toEqual([]);
    expect(new Set(read.map(plate => encodeSign([ruleOf(plate)!]))).size).toBe(signs.length);
    // Signs with nothing but their symbol are always among the choices
    expect(signs.slice(0, 5)).toContain('');
  });

  it('give an answer with one tap', () => {
    const plate = picked('parking');
    expect(rulesHere([plate])).toBeNull();
    expect(codes(plate, 'ON')).toEqual(['P60|12345:420-1140|||', 'P120|12345:420-1140|||', 'P180|12345:420-1140|||', 'P30|12345:420-1140|||', 'P||||']);
    for (const sign of usualSigns(plate, 'QC')) expect(rulesHere([sign])).toHaveLength(1);
  });

  it('keep whom a space is reserved for', () => {
    expect(codes(picked('noParking', 'accessible'), 'QC')).toEqual(['N|||accessible|']);
  });

  it('start with the ones closest to what was read', () => {
    // "7 AM - 9 AM" without its second half, and with a day cut off
    expect(codes(scan('NO STOPPING', '7 AM', 'MON-F'), 'ON')[0]).toBe('S|12345:420-540|||');
    expect(codes(scan('ARRÊT INTERDIT', '15h30-', 'LUN À VEN'), 'QC')[0]).toBe('S|12345:930-1110|||');
    // Nothing like it
    expect(codes(scan('NO PARKING', '2 AM - 6'), 'ON')).toEqual([]);
  });

  it('all have hours when the sign has some that nobody could read', () => {
    const [plate] = scanPlates({
      lines: [{ text: 'NO STOPPING', x: 0.3, y: 0.1, width: 0.3, height: 0.04 }, { text: '?', x: 0.3, y: 0.15, width: 0.3, height: 0.04, unsure: 'hours' }],
      symbols: [],
    });
    expect(isUnread(plate)).toBe(true);
    expect(codes(plate, 'ON')).toHaveLength(5);
    for (const sign of usualSigns(plate, 'ON')) expect(ruleOf(sign)!.times).not.toEqual([]);
    expect(isUnread(scan('NO STOPPING', '7 AM - 9 AM', 'MON-ERI'))).toBe(false);
  });

  it('are not needed when the sign is clear, or while its symbol is unknown', () => {
    expect(usualSigns(scan('NO PARKING', '7 AM - 9 AM', 'MON-FRI'), 'ON')).toEqual([]);
    expect(usualSigns(newPlate(), 'ON')).toEqual([]);
  });
});
