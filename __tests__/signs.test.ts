import { encodeSign, decodeSign, MAX_CODE_LENGTH, SignPlate } from '../src/services/signs/plate';
import { parsePlate } from '../src/services/signs/parse';
import { completePlates, parsePost, parseTyped } from '../src/services/signs/post';
import { signVerdict } from '../src/services/signs/rules';
import { officialSign } from '../src/services/signs/catalogue';
import { describePlate } from '../src/services/signs/describe';
import type { SignSymbol } from '../src/services/signs/symbol';
import { setLocale } from '../src/i18n';

const codeOf = (text: string) => {
  const plates = completePlates(parseTyped(text));
  return plates && encodeSign(plates);
};
/** Dates in 2026: June 8 is a Monday */
const at = (day: string, time: string) => new Date(`2026-${day}T${time}:00`);
const verdict = (text: string, now: Date, city = 'Gatineau', context = {}) => signVerdict(completePlates(parseTyped(text))!, city, now, context);

describe('the words on Ontario signs', () => {
  it.each([
    ['NO PARKING', 'N||||'],
    ['NO PARKING\nMON-FRI', 'N|12345:|||'],
    ['NO PARKING\n9 AM - 4 PM\nMON-FRI', 'N|12345:540-960|||'],
    ['NO STANDING\n7 AM - 9 AM\n3 PM - 7 PM\nMON-FRI', 'T|12345:420-540,900-1140|||'],
    ['NO STOPPING\n7:00-9:00\n15:30-17:30\nMON-FRI / LUN-VEN', 'S|12345:420-540,930-1050|||'],
    ['30 min\n9 AM - 6 PM\nMON-FRI', 'P30|12345:540-1080|||'],
    ['2 h\n7 AM - 7 PM', 'P120|0123456:420-1140|||'],
    ['15 MIN MAX', 'P15||||'],
    ['NO PARKING\nEXCEPT WHILE CHARGING', 'N|||electric|'],
    ['PERMIT PARKING ONLY', 'N|||permit|'],
    ['2 HR PARKING\n8AM-6PM MON-SAT\nPERMIT HOLDERS EXEMPT', 'P120|123456:480-1080||permit|'],
    ['NO PARKING\nTOW AWAY ZONE', 'N||||t'],
    ['NO PARKING\nNOV 15 - APR 1\n12 AM - 7 AM', 'N|0123456:0-420|1115-401||'],
    ['PAY & DISPLAY\n2 H MAX\n9 AM - 5:30 PM\nMON - SAT', 'P120$|123456:540-1050|||'],
    ['NO PARKING 11 PM TO 6 AM', 'N|0123456:1380-1800|||'],
    ['NO PARKING EXCEPT SUNDAYS', 'N|123456:|||'],
  ])('reads %j', (text, code) => expect(codeOf(text)).toBe(code));
});

describe('the words on Quebec signs', () => {
  it.each([
    ['\\P 8h30-11h30 LUNDI 1AVRIL AU 1DEC', 'N|1:510-690|401-1201||'],
    ['\\P 13h-14h MAR. 1 AVRIL AU 1 DEC.', 'N|2:780-840|401-1201||'],
    ['\\p 08h - 12h mercredi 1er mars - 1er déc', 'N|3:480-720|301-1201||'],
    ['\\A 07h-09h30  16h-18h30 LUN. AU VEN.', 'S|12345:420-570,960-1110|||'],
    ['P 60 min 09h-18h LUN.AU SAM.', 'P60|123456:540-1080|||'],
    ['\\P 9h-23h EXCEPTE S3R', 'N|0123456:540-1380||permit|'],
    ['\\P 15h-23h LUN A VEN ET 9h-23h SAM DIM EXCEPTE S3R', 'N|12345:900-1380;06:540-1380||permit|'],
    ['P 60 min 09h-18h LUN. MAR. MER. SAM. 09h-21h JEU. VEN.', 'P60|1236:540-1080;45:540-1260|||'],
    ['\\A 7h-16h JOURS D\'ECOLE', 'S|0123456:420-960|||s'],
    ['P 15 MIN   7h-9h30 ET 15h-18h  LUN A VEN  GARDERIE SEULEMENT', 'N|12345:420-570,900-1080||other|'],
    ['P 2H - 8H @ 18H LUN AU VEN', 'P120|12345:480-1080|||'],
    ['Stationnement interdit\nde 0 h à 6 h\ndu 1er décembre au 1er avril', 'N|0123456:0-360|1201-401||'],
    ['\\A EN TOUT TEMPS', 'S||||'],
    // In force all week but for the hours named
    ['\\P EXCEPTE 09h-17h MARDI', 'N|013456:;2:0-540,1020-1440|||'],
  ])('reads %j', (text, code) => expect(codeOf(text)).toBe(code));

  it('puts right what a camera gets wrong', () => {
    expect(codeOf('\\P 8H3O-1OH30 LUND1\n1 AVIL AU 1 DEC')).toBe('N|1:510-630|401-1201||');
    expect(codeOf('N0 PARKlNG\n7 AM - 9 AM\nMON-FRl')).toBe('N|12345:420-540|||');
  });

  it('flags what it cannot be sure of', () => {
    expect(parsePlate('NO PARKING 4-6 MON-FRI').doubts).toEqual(['hours']);
    expect(parsePlate('P 15 MIN 7H-9H 15H 17H').doubts).toEqual(['hours']);
    expect(parsePlate('\\P 9h-12h 1 AVRIL').doubts).toEqual(['season']);
  });
});

describe('a post with several plates', () => {
  const line = (text: string, y: number, x = 0.3) => ({ text, x, y, width: 0.3, height: 0.04 });
  const ring = (color: 'red' | 'green', action: SignSymbol['action'], y: number, x = 0.35): SignSymbol => (
    { color, action, x, y, width: 0.2, height: 0.15 });
  const read = (lines: ReturnType<typeof line>[], symbols: SignSymbol[]) => {
    const plates = completePlates(parsePost(lines, symbols));
    return plates && encodeSign(plates);
  };

  it('gives each symbol the words below it', () => {
    expect(read(
      [line('7 AM - 9 AM', 0.27), line('MON-FRI', 0.32), line('1 h', 0.62), line('9 AM - 4 PM', 0.67), line('MON-FRI', 0.72)],
      [ring('red', 'noStopping', 0.1), ring('green', 'parking', 0.45)],
    )).toBe('S|12345:420-540|||/P60|12345:540-960|||');
  });

  it('starts a new plate for a time limit when its symbol was missed', () => {
    expect(read(
      [line('7 AM - 9 AM', 0.27), line('MON-FRI', 0.32), line('1 h', 0.62), line('9 AM - 4 PM', 0.67)],
      [ring('red', 'noParking', 0.1)],
    )).toBe('N|12345:420-540|||/P60|0123456:540-960|||');
  });

  it('takes the same rule in two languages as one', () => {
    expect(codeOf('NO PARKING\n7 AM - 9 AM MON-FRI\nSTATIONNEMENT INTERDIT\n7h - 9h LUN-VEN')).toBe('N|12345:420-540|||');
    expect(read([line('NO PARKING', 0.27), line('STATIONNEMENT INTERDIT', 0.32)], [ring('red', 'noParking', 0.1)])).toBe('N||||');
  });

  it('reads signs side by side separately', () => {
    expect(read(
      [line('9h-12h', 0.3, 0.1), line('13h-16h', 0.31, 0.6), line('LUNDI', 0.35, 0.1), line('MARDI', 0.36, 0.6)],
      [ring('red', 'noParking', 0.1, 0.1), ring('red', 'noParking', 0.11, 0.6)],
    )).toBe('N|1:540-720|||/N|2:780-960|||');
  });

  it('knows a crossed-out P over a green ring is reserved', () => {
    expect(read([], [ring('red', 'noParking', 0.1), ring('green', 'parking', 0.27)])).toBe('N|||accessible|');
  });

  it('asks when neither symbol nor words settle it', () => {
    expect(read([line('9h-12h', 0.3)], [ring('red', null, 0.1)])).toBeNull();
    expect(read([line('9h-12h', 0.3)], [])).toBeNull();
    // A camera reads a crossed-out P as a plain one
    expect(parsePost([line('P', 0.1), line('9h-12h', 0.3)])[0].actionFrom).toBe('letter');
  });

  it('lets the words "no standing" outrank the symbol', () => {
    expect(read([line('NO STANDING', 0.27)], [ring('red', 'noParking', 0.1)])).toBe('T||||');
  });
});

describe('sign codes', () => {
  it('survive the trip', () => {
    const plates: SignPlate[] = [
      { action: 'noParking', limit: null, paid: false, times: [{ days: [2], hours: [[510, 690]] }], season: [401, 1201], except: [], schoolDays: false, tow: true },
      { action: 'parking', limit: 120, paid: true, times: [], season: null, except: ['permit', 'accessible'], schoolDays: true, tow: false },
    ];
    expect(decodeSign(encodeSign(plates))).toEqual(plates);
  });

  it.each(['', 'X||||', 'N|8:|||', 'N|1:600-500|||', 'N||1340-101||', 'N|||vip|', 'N|||', 'N||||/', 'N'.repeat(MAX_CODE_LENGTH + 1), 7, null])(
    'refuse %j', code => expect(decodeSign(code)).toBeNull());
});

describe('what a sign means right now', () => {
  it('forbids during the hours shown and says when it ends', () => {
    const sign = '\\P 8h-12h LUNDI';
    expect(verdict(sign, at('06-08', '09:00'))).toMatchObject({ level: 'banned', allowedFrom: at('06-08', '12:00') });
    // Parked the evening before, the car has to go by Monday at 8
    expect(verdict(sign, at('06-07', '20:00'))).toMatchObject({ level: 'limited', leaveBy: at('06-08', '08:00') });
  });

  it('does not apply out of season', () => {
    expect(verdict('\\P 8h-12h LUNDI 1 JUILLET AU 1 DEC', at('06-08', '09:00')).level).toBe('ok');
  });

  it('counts a limit only while the plate is in force', () => {
    const sign = 'P 60 min 9h-17h LUN A VEN';
    expect(verdict(sign, at('06-08', '10:00')).leaveBy).toEqual(at('06-08', '11:00'));
    // From 16:30 only half an hour counts today; tomorrow the hour starts over at 9
    expect(verdict(sign, at('06-08', '16:30')).leaveBy).toEqual(at('06-09', '10:00'));
  });

  it('takes the strictest plate on the post', () => {
    const post = 'NO STOPPING 7 AM - 9 AM MON-FRI\n1 h 9 AM - 4 PM MON-FRI';
    expect(verdict(post, at('06-08', '08:00'), 'Ottawa')).toMatchObject({ level: 'banned', allowedFrom: at('06-08', '09:00') });
    expect(verdict(post, at('06-08', '10:00'), 'Ottawa').leaveBy).toEqual(at('06-08', '11:00'));
  });

  it("fills hours no plate covers with Ottawa's own limit", () => {
    const { level, leaveBy, notes } = verdict('NO PARKING 7 AM - 9 AM MON-FRI', at('06-08', '10:00'), 'Ottawa');
    expect(level).toBe('limited');
    expect(leaveBy).toEqual(at('06-08', '13:00'));
    expect(notes).toContainEqual({ key: 'rules.ottawaDefault' });
  });

  it('puts the winter ban above what the sign allows', () => {
    expect(verdict('P 2h', new Date('2026-01-14T02:00:00'))).toMatchObject({ level: 'banned', allowedFrom: new Date('2026-01-14T06:00:00') });
    const ottawaBan = { start: at('01-14', '19:00'), end: null };
    expect(verdict('2 h 9 AM - 5 PM', at('01-14', '20:00'), 'Ottawa', { ottawaBan }).level).toBe('banned');
  });

  it('names who may stay', () => {
    expect(verdict('PERMIT PARKING ONLY', at('06-08', '10:00'))).toEqual({
      level: 'banned', leaveBy: null, allowedFrom: null, notes: [{ key: 'sign.except.permit' }],
    });
  });

  it('charges while the meter runs', () => {
    const sign = 'PAY & DISPLAY 9 AM - 5 PM MON-SAT';
    expect(verdict(sign, at('06-08', '10:00')).level).toBe('pay');
    expect(verdict(sign, at('06-08', '18:00'))).toMatchObject({ level: 'limited', leaveBy: at('06-09', '09:00') });
  });
});

describe('explaining a sign', () => {
  afterAll(() => { setLocale('en'); });
  const [plate] = completePlates(parseTyped('\\P 8h30-11h30 MARDI 1 AVRIL AU 1 DEC EXCEPTE S3R'))!;

  it('says it in both languages', () => {
    setLocale('en');
    expect(describePlate(plate).replace(/\u202f/g, ' '))
      .toBe('No parking · Tue, 8:30 a.m. to 11:30 a.m. · Only from April 1 to December 1 · Except with a permit for this area');
    setLocale('fr');
    expect(describePlate(plate).replace(/[\u202f\u00a0]/g, ' '))
      .toBe('Stationnement interdit · mar., de 8 h 30 à 11 h 30 · Seulement du 1 avril au 1 décembre · Sauf avec un permis pour ce secteur');
  });

  it('finds the official sign', () => {
    expect(officialSign(plate, 'QC')?.code).toBe('P-150-4');
    expect(officialSign(plate, 'ON')?.code).toBe('Rb-52');
    const [stop] = completePlates(parseTyped('NO STOPPING'))!;
    expect([officialSign(stop, 'QC')?.code, officialSign(stop, 'ON')?.code]).toEqual(['P-160-1', 'Rb-55']);
    const [pay] = completePlates(parseTyped('PAY & DISPLAY'))!;
    expect(officialSign(pay, 'ON')).toBeNull();
  });
});
