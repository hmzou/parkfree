import { encodeSign, decodeSign, MAX_CODE_LENGTH, SignPlate } from '../src/services/signs/plate';
import { Doubt, isForEntrance, parsePlate } from '../src/services/signs/parse';
import { completePlates, correctPlate, emptyPlate, parsePost, parseTyped } from '../src/services/signs/post';
import { signVerdict } from '../src/services/signs/rules';
import { officialSign } from '../src/services/signs/catalogue';
import { describePlate, readDetails } from '../src/services/signs/describe';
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
    ['PERMIT PARKING ONLY EXCEPT SUNDAYS', 'N|123456:||permit|'],
    ['NO PARKING EXCEPT PERMIT HOLDERS ONLY', 'N|||permit|'],
    ['FIRE ROUTE\nVEHICLES WILL BE TOWED', 'N||||t'],
    ['VISITOR PARKING ONLY\nUNAUTHORIZED VEHICLES WILL BE TICKETED', 'N|||other|'],
    ['DO NOT\nBLOCK\nDRIVEWAY', 'N||||'],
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
    ['NE STATIONNEZ PAS ICI\nPAR ORDRE DU CHEF DE POLICE', 'N||||'],
    ["VOIE D'ACCÈS POUR POMPIERS", 'N||||'],
    ["NE PAS BLOQUER L'ENTRÉE", 'N||||'],
    ['STATIONNEMENT INTERDIT\nLES VÉHICULES NON AUTORISÉS SERONT REMORQUÉS', 'N||||t'],
    ['RÉSERVÉE AUX VISITEURS', 'N|||other|'],
    ['P 15 MIN 7h-9h30 LUN À VEN\nGARDERIE SEULEMENT\nEXCEPTÉ PÉRIODE INTERDITE', 'N|12345:420-570||other|'],
    // In force all week but for the hours named
    ['\\P EXCEPTE 09h-17h MARDI', 'N|013456:;2:0-540,1020-1440|||'],
  ])('reads %j', (text, code) => expect(codeOf(text)).toBe(code));

  it('puts right what a camera gets wrong', () => {
    expect(codeOf('\\P 8H3O-1OH30 LUND1\n1 AVIL AU 1 DEC')).toBe('N|1:510-630|401-1201||');
    expect(codeOf('N0 PARKlNG\n7 AM - 9 AM\nMON-FRl')).toBe('N|12345:420-540|||');
    expect(codeOf('\\P 7h - 8h LUN A VEN\n1 MARS Au 1 DElª')).toBe('N|12345:420-480|301-1201||');
    expect(codeOf('NO STOPPING\n8AM-4PM\nSEPT1-JUNE30 Mon-Fri')).toBe('S|12345:480-960|901-630||');
    // Russian letters that look like ours, as iPhones sometimes answer
    expect(codeOf('NO PARKING\n\u0417AM-6\u0420M')).toBe('N|0123456:180-1080|||');
    expect(codeOf('NO PARKING\n7\u0434\u043c - 6 \u0420\u043d')).toBe('N|0123456:420-1080|||');
    expect(codeOf('P \u0437 \u041d.')).toBe('P180||||');
    expect(codeOf('NE STATIONNEZ PAS\nPAR ORDRE, DIRECTEUR DE POLICE')).toBe('N||||');
    // Not a sign for the police only
    expect(codeOf('NO PARKING\nSTATIONNEMENT INTERDIT\nPAR GRDRE DU CHEF DE POLICE')).toBe('N||||');
    expect(codeOf('NO PARKING\nBY CRDER OF CHIEF OF POLICE')).toBe('N||||');
  });

  it('flags what it cannot be sure of', () => {
    expect(parsePlate('NO PARKING 4-6 MON-FRI').doubts).toEqual(['hours']);
    expect(parsePlate('P 15 MIN 7H-9H 15H 17H').doubts).toEqual(['hours']);
    expect(parsePlate('\\P 9h-12h 1 AVRIL').doubts).toEqual(['season']);
    expect(parsePlate('\\P 9h-12h 1 AVRIL AU DEC').doubts).toEqual(['season']);
  });

  it("leaves out the city's name in small print", () => {
    for (const name of ['OTTAWA', 'OTTANA', 'OFTANA', 'Gatineau']) expect(parsePlate(`NO PARKING\n${name}`)).toMatchObject({ unread: [], doubts: [] });
    expect(parsePlate('NO PARKING\nLOCAL TRAFFIC').unread).toEqual(['LOCAL', 'TRAFFIC']);
  });

  it('tells a sign that keeps one entrance clear from one for the street', () => {
    for (const text of ['DO NOT\nBLOCK\nDRIVEWAY', "NE PAS OBSTRUER L'ALLÉE", 'NO PARKING\nDO NOT BLOCK GATE']) expect([text, isForEntrance(text)]).toEqual([text, true]);
    for (const text of ['NO PARKING', 'FIRE ROUTE', 'DO NOT BLOCK INTERSECTION', "NE PAS BLOQUER L'INTERSECTION"]) expect([text, isForEntrance(text)]).toEqual([text, false]);
    // Waiting in traffic isn't parking
    expect(parsePlate('DO NOT BLOCK INTERSECTION').action).toBeNull();
  });

  it('knows every word on paid signs, food stands and driveways', () => {
    for (const text of ['2 H\n9 AM - 4 PM\nPAY AT\nMACHINE\nPAYEZ À LA\nDISTRIBUTRICE', 'NO STOPPING\n9 AM - 6 PM\nSTREET FOOD\nSTAND\nÉTAL DE\nRESTAURATION\nAMBULANTE', 'DO NOT BLOCK DRIVEWAY']) {
      expect([text, parsePlate(text).unread]).toEqual([text, []]);
    }
  });

  it('asks when a camera cut something off the hours', () => {
    // "3:00 - 4 PM", "3 PM - 6 PM", "4 PM - 5:30 PM" and "3 PM - 5:30 PM", as phones have read them
    for (const hours of [', 00 - 4 PM', '3-6H', '3 PM - 6H', '4 PM - 5', '3 PM - 5 3M', '3 30', '0 - 6']) {
      expect([hours, parsePlate(`NO PARKING\n${hours}\nMON-FRI`).doubts]).toEqual([hours, ['hours']]);
    }
    for (const hours of ['9 - 5 PM', '11 PM - 7 AM', '0h - 6h', '8-17h', '7 AM - NOON', '7 AM - 9 AM\n15 M']) {
      expect([hours, parsePlate(`NO PARKING\n${hours}`).doubts]).toEqual([hours, []]);
    }
  });

  it('never drops part of a sign without a word', () => {
    // A dash, a letter or half of the hours went missing
    for (const text of ['2H\n6=\nRIN PR', '\\P 7AM\n9AM', '\\P 9h-16F30', '\\P 7h', '\\P 7h-9h 4PM', '\\P 1830-24h', 'P 02R 10h-20h', '\\P 18h30-14h30']) {
      expect([text, parsePlate(text).doubts]).toEqual([text, ['hours']]);
    }
    // Tuesday to Thursday must not look free because "A" was read as "I"
    expect(parsePlate('\\P 9h-18h LUN I VEN')).toMatchObject({ times: [{ days: [1, 2, 3, 4, 5] }], doubts: ['days'] });
    expect(parsePlate('NO PARKING 9AM-5PM MON FRI')).toMatchObject({ times: [{ days: [1, 2, 3, 4, 5] }], doubts: ['days'] });
    for (const text of ['\\P 7h-9h JN. AU VEN', '\\P 7h-9h LUN-VFN', '\\P 7h-9h LU MAR JEU', '\\P 7h-18h MR']) {
      expect([text, parsePlate(text).doubts]).toEqual([text, ['days']]);
    }
    expect(parsePlate('\\P EXCEPTÉ').except).toEqual(['other']);
    // Nothing missing from these
    for (const law of ['BY-LAW 2017-301', 'Bylaw No. 118-90', 'TOWN OF VERMILION BY-LAW 16-2004', 'RÈGLEMENT 63-04']) {
      expect([law, parsePlate(`NO PARKING\nPRIVATE PROPERTY\n${law}`)]).toEqual([law, expect.objectContaining({ doubts: [], times: [] })]);
    }
    expect(parsePlate('NO PARKING\nBY-LAW 7-9').doubts).toContain('hours');
    for (const text of ['\\P 9h-23h EXCEPTE S3R (2 SECTEURS)', '\\P LUNDI - 15 AVR AU 15 NOV', 'NO PARKING 9AM-5PM ZONE 5 FINE $50', 'P 15 MIN 7h-9h LUN. MAR. ET JEU.']) {
      expect([text, parsePlate(text).doubts]).toEqual([text, []]);
    }
  });
});

/** Word for word what Google's reader made of photos of real signs */
describe('what Android phones read', () => {
  it.each([
    ['1Oh30 - 1lh30\nJEUDI\nI AVRIL AU 1DEC.', { times: [{ days: [4], hours: [[630, 690]] }], season: [401, 1201], doubts: [] }],
    ['10h30- 1lIh30\nJEUDI\nIAVRIL A 1 DEC', { times: [{ days: [4], hours: [[630, 690]] }], season: [401, 1201], doubts: [] }],
    ['10H30-IIH30\nJEUDI', { times: [{ days: [4], hours: [[630, 690]] }], doubts: [] }],
    ['12h30-15h30\nJEUDI\nIAVRIL AU 1 DEC', { times: [{ days: [4], hours: [[750, 930]] }], season: [401, 1201], doubts: [] }],
    ['DEFENSE DE\nISTATIONNE"', { action: 'noParking', doubts: [] }],
    ['NE.STATIONNEZ PAS TE\nPAR ORDRE DU CHEF DE POLICES', { action: 'noParking', doubts: [] }],
    ['3.30 PM-6 PM\nMON- FRI\nTOW AWAY\n20NE DE\nREMOROUAGE', { tow: true, times: [{ days: [1, 2, 3, 4, 5], hours: [[930, 1080]] }], doubts: [], unread: [] }],
    ['3:00 PM - 6:00 PM\nMON-FRI\nLUN-VEN\nTOWANAY\nREMOROUAE', { tow: true, times: [{ days: [1, 2, 3, 4, 5], hours: [[900, 1080]] }], doubts: [], unread: [] }],
    ['7 AM - 6 PM\nWEONESOAY\nMERCREDI', { times: [{ days: [3], hours: [[420, 1080]] }], doubts: [], unread: [] }],
    ['12h- 15h\n1 MAI AU 31 0CT', { times: [{ hours: [[720, 900]] }], season: [501, 1031], doubts: [] }],
    ['8 AM- 9:30 ANM\nMON-FRI', { times: [{ days: [1, 2, 3, 4, 5], hours: [[480, 570]] }], doubts: [] }],
    ['Ps\n7h-22h', { action: 'parking', paid: true, times: [{ days: [0, 1, 2, 3, 4, 5, 6], hours: [[420, 1320]] }], doubts: [] }],
  ])('reads %j', (text, expected) => expect(parsePlate(text)).toMatchObject(expected));

  it('asks about hours that lost their dash', () => {
    expect(parsePlate('6h7h\nLUN. VEN')).toMatchObject({ limit: null, times: [{ days: [1, 2, 3, 4, 5], hours: [[360, 420]] }] });
    expect(parsePlate('6h7h').doubts).toContain('hours');
  });

  it('keeps paid parking apart from the sign above it', () => {
    const symbol: SignSymbol = { x: 0.42, y: 0.03, width: 0.25, height: 0.17, color: 'red', action: 'noParking' };
    const line = (text: string, y: number, height = 0.06) => ({ text, x: 0.4, y, width: 0.28, height });
    const read = parsePost([line('23h - 7h', 0.25), line('SD-NE', 0.4, 0.01), line('Ps', 0.54, 0.17), line('7h-22h', 0.75), line('PP-AJ', 0.95, 0.01)], [symbol]);
    const plates = completePlates(read);
    expect(plates && encodeSign(plates)).toBe('N|0123456:1380-1860|||/P$|0123456:420-1320|||');
    // The tiny codes are the sign maker's, not days
    expect(read.flatMap(plate => plate.doubts)).toEqual([]);
  });
});

describe('the days of a sign in two languages', () => {
  /** From Sunday, 0, to Saturday, 6, with "?" when it asks */
  const daysOf = (text: string) => {
    const { times, doubts } = parsePlate(text);
    return times.map(({ days }) => days.join('')).join(' ') + (doubts.includes('days') ? '?' : '');
  };

  it.each([
    ['MON-FRI LUN-VEN', '12345'],
    ['SAT-SUN SAM-DIM', '06'],
    ['LUNDI - MONDAY', '1'],
    ['LUNDI - 8h à 9h', '1'],
    ['SAMEDI 8h-9h', '6'],
    ['MON & WED LUN ET MER', '13'],
    ['MON-FRI 7-9 AM SAT 9 AM-12 PM', '12345 6'],
    ['EXCEPT SUNDAY SAUF DIMANCHE', '123456'],
  ])('reads %j', (text, days) => expect(daysOf(text)).toBe(days));

  it.each([
    ['MON- LUN-VEN', '12345'],
    ['MON-FRI LUN-', '12345'],
    ['-FRI LUN-VEN', '12345'],
    ['MON FRY TUN-VEN', '12345'],
    ['MON FRI 8 AM-6 PM LUN-VEN', '12345'],
    ['7 AM-6 PM MONFRI LUNVEN', '12345'],
    ['7 AM-6 PM MONFR LINVEN', '12345'],
    // One tells how it starts, and both how it ends
    ['MON-FEI DOVEN', '12345'],
    // Next to it, no other day starts with an F
    ['WON-FE LUNEN', '12345'],
  ])('needs only one of the two whole: %j', (text, days) => expect(daysOf(text)).toBe(days));

  it.each([
    ['-FRI', '5?'],
    ['MON-FRT', '12345?'],
    ['CUN-VEN', '12345?'],
    ['UN-VEN', '12345?'],
    ['7 AM-6 PM MONKFRE', '12345?'],
    ['8 AM-6 PM MONER', '0123456?'],
    ['TUE-FRI LUN-VEN', '12345?'],
    ['MON-SAT 8 AM-6 PM LUN-VEN', '123456?'],
    ['MON-FEI DOSAM', '12345?'],
    ['WON-SE LUNEN', '12345?'],
    // All that's left of "MON-FRI LUN-VEN"
    ['MON LONTN', '1?'],
  ])('asks when neither is certain, or they differ: %j', (text, days) => expect(daysOf(text)).toBe(days));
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

  it('keeps the words of two posts apart', () => {
    expect(read(
      [
        line('18h-21h', 0.5, 0.05), line('EXCEPTÉ', 0.6, 0.05), line('LIVRAISON', 0.65, 0.05),
        line('15 min', 0.4, 0.5), line('7h-9h30', 0.52, 0.5), line('LUN À VEN', 0.58, 0.5), line('GARDERIE SEULEMENT', 0.67, 0.5),
      ],
      [ring('red', 'noParking', 0.3, 0.1)],
    )).toBe('N|0123456:1080-1260||delivery|/N|12345:420-570||other|');
    // The building behind the sign, and another sign further down the street
    expect(read(
      [line('LOADING ZONE', 0.5, 0.05), line('Commission scolaire', 0.3, 0.6), line('(867) 873-6555', 0.36, 0.6)],
      [ring('red', 'noParking', 0.3, 0.1), { ...ring('red', null, 0.6, 0.8), width: 0.05, height: 0.04 }],
    )).toBe('N|||delivery|');
    const near = ring('red', 'noParking', 0.3, 0.1);
    expect(read([], [near, { ...ring('red', 'noStopping', 0.35, 0.8), width: 0.1, height: 0.08 }])).toBe('N||||');
    // A small one above it is on the same post
    expect(read([], [near, { ...ring('red', 'noStopping', 0.1, 0.15), width: 0.1, height: 0.08 }])).toBe('S||||/N||||');
    // One post, with a gap in the line
    expect(read([line('7h', 0.3, 0.1), line('-9h30', 0.3, 0.6)], [ring('red', 'noParking', 0.1)])).toBe('N|0123456:420-570|||');
  });

  it('takes a loading zone below a sign for a plate of its own', () => {
    const zone = (y: number) => [line('LOADING', y), line('ZONE', y + 0.05), line('ZONE DE', y + 0.1), line('CHARGEMENT', y + 0.15), line('9 AM - 5:30 PM', y + 0.2), line('MON-FRI', y + 0.25)];
    expect(read([line('7 AM - 9 AM', 0.27), line('MON-FRI', 0.32), ...zone(0.4)], [ring('red', 'noStopping', 0.1)])).toBe('S|12345:420-540|||/N|12345:540-1050||delivery|');
    // Below a sign without words
    expect(read(zone(0.4), [ring('red', 'noStopping', 0.1)])).toBe('S||||/N|12345:540-1050||delivery|');
    // These say whom the sign itself is for
    expect(read([line('LOADING ZONE', 0.27), line('9 AM - 5:30 PM', 0.32)], [ring('red', 'noParking', 0.1)])).toBe('N|0123456:540-1050||delivery|');
    expect(read([line('9h-17h', 0.27), line('EXCEPTÉ', 0.32), line('LIVRAISON', 0.37)], [ring('red', 'noParking', 0.1)])).toBe('N|0123456:540-1020||delivery|');
  });

  it('drops what no sign for drivers says', () => {
    const poster = [line('Report a crime to the city', 0.8, 1.2), line('and your local police', 0.85, 1.2)];
    expect(read([line('7h - 9h', 0.27), ...poster], [ring('red', 'noParking', 0.1)])).toBe('N|0123456:420-540|||');
    // A lane kept for buses, not a parking spot
    expect(read([line('BUS', 0.2), line('TAXI', 0.25), line('6h30-9h30', 0.3)], [])).toBeNull();
    expect(codeOf('RESERVED PARKING\nPOLICE')).toBe('N|||other|');
    expect(codeOf('PRIVATE PARKING')).toBe('N|||other|');
    // The police put it up, it isn't kept for them
    expect(codeOf('NO PARKING\nPAR GRDRE DU CHEF DE POLICE')).toBe('N||||');
  });

  it('knows whom a space under a crossed-out P is kept for', () => {
    const crossedP = ring('red', 'noParking', 0.1);
    const below = (color: SignSymbol['color'], shows: SignSymbol['shows'], y: number): SignSymbol => ({ ...ring('green', null, y), color, shows });
    expect(read([], [crossedP, below('green', 'wheelchair', 0.27)])).toBe('N|||accessible|');
    expect(read([line('EXCEPTÉ', 0.26)], [crossedP, below('green', 'car', 0.32)])).toBe('N|||electric|');
    // The permit here is the accessible one, not the neighbourhood's
    expect(read([line('BY PERMIT ONLY', 0.45)], [crossedP, below('blue', 'wheelchair', 0.27)])).toBe('N|||accessible|');
    // Too far down to belong to it
    expect(read([], [crossedP, below('green', 'wheelchair', 0.7)])).toBe('N||||');
  });

  it('says so when a sign is too far away for its words', () => {
    expect(parsePost([], [{ ...ring('red', 'noParking', 0.1), pixels: 40 }])[0].doubts).toEqual(['words']);
    expect(parsePost([], [{ ...ring('red', 'noParking', 0.1), pixels: 80 }])[0].doubts).toEqual([]);
  });

  it('starts again from the symbol when the driver corrects the words', () => {
    const [plate] = parsePost([line('7h-9h', 0.3), line('LUN I VEN', 0.35)], [ring('red', 'noParking', 0.1)]);
    expect(plate).toMatchObject({ action: 'noParking', doubts: ['days'] });
    const fixed = correctPlate(plate, { text: '7h-9h\nLUN À VEN' });
    expect(fixed).toMatchObject({ action: 'noParking', actionFrom: 'symbol', doubts: [], times: [{ days: [1, 2, 3, 4, 5] }] });
    // What the driver sees counts more than what the camera saw, also after another correction
    const seen = correctPlate(fixed, { seen: { action: 'noStopping', reserved: null } });
    expect(correctPlate(seen, { text: '7h-10h' })).toMatchObject({ action: 'noStopping', actionFrom: 'person', times: [{ hours: [[420, 600]] }] });
  });

  it('can be described by hand from nothing', () => {
    expect(completePlates([emptyPlate()])).toBeNull();
    const accessible = correctPlate(emptyPlate(), { seen: { action: 'noParking', reserved: 'accessible' } });
    expect(encodeSign(completePlates([accessible])!)).toBe('N|||accessible|');
    expect(encodeSign(completePlates([correctPlate(emptyPlate(), { text: '2 HR PARKING\n9AM-5PM' })])!)).toBe('P120|0123456:540-1020|||');
  });

  it('takes no time limit from a plate that forbids', () => {
    expect(parsePost([line('7h', 0.3)], [ring('red', 'noParking', 0.1)])[0].doubts).toEqual(['hours']);
    // A limit that names its days has hours too
    expect(parsePost([line('2 H', 0.3), line('MON-FRI', 0.35)], [ring('green', 'parking', 0.1)])[0].doubts).toEqual(['hours']);
    expect(parsePost([line('2 H', 0.3)], [ring('green', 'parking', 0.1)])[0].doubts).toEqual([]);
  });

  it('never takes something green for permission to park', () => {
    const letterO = ring('green', null, 0.52, 0.5);
    expect(read([line('NO PARKING', 0.1), line('COMMUNITY GARDENS', 0.52)], [letterO])).toBe('N||||');
    expect(read([line('9h-12h', 0.3)], [ring('green', null, 0.1)])).toBeNull();
  });

  it('asks when neither symbol nor words settle it', () => {
    expect(read([line('9h-12h', 0.3)], [ring('red', null, 0.1)])).toBeNull();
    expect(read([line('9h-12h', 0.3)], [])).toBeNull();
    // A camera reads a crossed-out P as a plain one
    expect(read([line('P', 0.1), line('9h-12h', 0.3)], [])).toBeNull();
    // It says how to park, not whether you may
    expect(codeOf('ANGLE PARKING ONLY')).toBeNull();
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
    expect(describePlate(plate).replace(/[\u202f\u00a0]/g, ' '))
      .toBe('No parking · Tue, 8:30 a.m. to 11:30 a.m. · Only from April 1 to December 1 · Except with the permit shown on the sign');
    setLocale('fr');
    expect(describePlate(plate).replace(/[\u202f\u00a0]/g, ' '))
      .toBe('Stationnement interdit · mar., de 8 h 30 à 11 h 30 · Seulement du 1er avril au 1er décembre · Sauf avec le permis indiqué sur le panneau');
  });

  it('never fills in hours or days that nobody could read', () => {
    setLocale('en');
    const read = (text: string, doubts: Doubt[]) => readDetails(completePlates(parseTyped(text))![0], doubts).join(' · ').replace(/[\u202f\u00a0]/g, ' ');
    expect(read('NO STOPPING', [])).toBe('At all times');
    expect(read('NO STOPPING', ['hours'])).toBe('');
    expect(read('NO STOPPING\nMON-FRI\nTOW AWAY ZONE', ['hours'])).toBe('Mon to Fri · Tow-away zone');
    expect(read('NO PARKING\n11 PM - 6:30 AM', ['days'])).toBe('11:00 p.m. to 6:30 a.m.');
    expect(read('NO PARKING\n7 AM - 9 AM\nMON-FRI', ['hours'])).toBe('Mon to Fri, 7:00 a.m. to 9:00 a.m.');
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
