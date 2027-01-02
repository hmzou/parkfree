import { readSigns } from '../src/services/signs/closeUp';
import { encodeSign } from '../src/services/signs/plate';
import { needsCheck, ruleOf, rulesHere, scanPlates } from '../src/services/signs/scan';
import { placeOn } from '../src/services/signs/sheet';
import { cutOutOf, SignView } from '../src/services/signs/view';
import { ahead, fromTheSide, NO_PARKING, NO_STOPPING, PARKING, Phone, phoneOn, StreetSign, turnBetween } from './support/street';

/** The rule on each plate of the photo, with what the app asks about it */
async function read(phone: Phone): Promise<string[]> {
  return scanPlates(await readSigns(phone)).map(plate => {
    const rule = ruleOf(plate);
    return `${rule ? encodeSign([rule]) : '?'}${needsCheck(plate) ? ` ${plate.doubts.join('+')}?` : ''}`;
  });
}

const near = ahead(0.5, 0.35, 0.16);
const signWith = (rows: StreetSign['rows'], rest: Partial<StreetSign> = {}): StreetSign => ({ plane: near, symbol: NO_PARKING, rows, ...rest });
const WEEKDAYS = { text: 'MON-FRI', v: 1.9 };

describe('reading a sign from close up', () => {
  it('finds the words that were too small on the whole photo', async () => {
    const small = signWith([{ text: '10h30 - 11h30', v: 1.4 }, { text: 'JEUDI', v: 1.9 }, { text: '1 AVRIL AU 1 DEC', v: 2.4 }], { plane: ahead(0.55, 0.4, 0.07) });
    const phone = phoneOn([small]);
    expect(await phone.text(2400, null)).toEqual([]);
    expect(await read(phone)).toEqual(['N|4:630-690|401-1201||']);
  });

  it('turns a slanted sign to face us before reading it', async () => {
    const plane = fromTheSide(near, 0.7, 0.2);
    const phone = phoneOn([signWith([{ text: '7 AM - 9 AM', v: 1.4 }, WEEKDAYS], { plane, symbol: NO_STOPPING })]);
    expect(await read(phone)).toEqual(['S|12345:420-540|||']);
    const [whole, closeUp] = phone.looks;
    expect(whole).toBeNull();
    expect(Math.abs(turnBetween(plane, closeUp!))).toBeLessThan(4);
  });

  it('looks again when two looks differ, and asks if that settles nothing', async () => {
    const hours = (...looks: string[]) => phoneOn([signWith([{ text: '', v: 1.4, read: looks }, WEEKDAYS])]);
    const agreeing = hours('7 AM - 9 AM', '7 AM - 9 AM');
    expect(await read(agreeing)).toEqual(['N|12345:420-540|||']);
    // The whole photo, the sign, and the room for another plate above it
    expect(agreeing.looks).toHaveLength(3);
    expect(await read(hours('1 AM - 9 AM', '7 AM - 9 AM', '7 AM - 9 AM'))).toEqual(['N|12345:420-540|||']);
    expect(await read(hours('1 AM - 9 AM', '7 AM - 9 AM', '4 AM - 9 AM'))).toEqual([expect.stringContaining('hours?')]);
  });

  it('reads the small raised minutes of Ottawa signs, or asks', async () => {
    const sign = signWith([{ text: '', v: 1.5, raised: ['600AM', '630PM'], read: ['6%-6%', '68-6B'] }, { ...WEEKDAYS, v: 2.05 }]);
    // The reader may miss a small character, not mistake it for another
    for (const clock of ['6:00 AM - 6:30 PM', '6:0 AN - 6:30 P']) expect(await read(phoneOn([sign], { clock }))).toEqual(['N|12345:360-1110|||']);
    for (const clock of ['6:00 AM - 6:', '6:30 AM - 6:30 PM', '6:00 AM - 6:00 PM', '6:00 PM - 6:30 PM', '']) {
      expect(await read(phoneOn([sign], { clock }))).toEqual([expect.stringContaining('hours?')]);
    }
  });

  it('is not confused by the line under the small minutes', async () => {
    const hours: StreetSign['rows'] = [{ text: '', v: 1.5, raised: ['600AM', '630PM'], underlined: true, read: ['6%-6%', '68-6B'] }, { ...WEEKDAYS, v: 2.05 }];
    expect(await read(phoneOn([signWith(hours)], { clock: '6:00 AM - 6:30 PM' }))).toEqual(['N|12345:360-1110|||']);
  });

  it('reads the hours behind a windshield', async () => {
    const sign = signWith([{ text: '', v: 1.5, raised: ['600AM', '630PM'], read: [null] }, { ...WEEKDAYS, v: 2.05 }]);
    expect(await read(phoneOn([sign], { haze: 0.7, clock: '6:00 AM - 6:30 PM' }))).toEqual(['N|12345:360-1110|||']);
  });

  it('asks for the days under the hours when nobody can read them', async () => {
    const sign = signWith([{ text: '', v: 1.5, raised: ['600AM', '630PM'], read: [null] }, { ...WEEKDAYS, v: 2.05, read: [null] }]);
    expect(await read(phoneOn([sign], { clock: '6:00 AM - 6:30 PM' }))).toEqual([expect.stringMatching(/days.*\?$/)]);
  });

  it('takes no hours it cannot read for days in the other language', async () => {
    const hours = { text: '15h - 18h', v: 1.5, read: ['URI e USL', null, 'bh a l8h'], upsideDown: true };
    expect(await read(phoneOn([signWith([hours, { text: 'LUN À VEN', v: 2, read: ['LUN A VEN', null, 'N A VEN'] }])]))).toEqual([expect.stringMatching(/(hours|words).*\?$/)]);
  });

  it('asks about print it can see but not read', async () => {
    expect(await read(phoneOn([signWith([])]))).toEqual(['N||||']);
    expect(await read(phoneOn([signWith([{ text: '7h - 9h', v: 1.5, read: [null] }])]))).toEqual([expect.stringContaining('words?')]);
  });

  it('reads for whom a space is kept, below the wheelchair', async () => {
    expect(await read(phoneOn([signWith([{ text: 'BY PERMIT', v: 3.6 }, { text: 'ONLY', v: 4.1 }])]))).toEqual(['N|||permit|']);
  });

  it('turns hours back that were seen upside down', async () => {
    const hours = { text: '6h - 9h', v: 1.4, read: ['46 - 49', 'Ч6 - Ч9'], upsideDown: true };
    expect(await read(phoneOn([signWith([hours, { text: 'LUN À VEN', v: 1.9 }])]))).toEqual(['N|12345:360-540|||']);
  });

  it('still answers when a close-up fails, or when this device has no text reader', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const phone = phoneOn([signWith([{ text: '7h-9h', v: 1.4 }])]);
    const { text } = phone;
    phone.text = async (size, part) => { if (part) throw new Error('out of memory'); return text(size, null); };
    expect(await read(phone)).toEqual([expect.stringMatching(/^N\|.*words.*\?$/)]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();

    const seen = await readSigns({ ...phone, text: async () => null, drawn: async () => null });
    expect(seen.lines).toBeNull();
    expect(rulesHere(scanPlates(seen))).toBeNull();
  });
});

describe('a post with more than one sign', () => {
  const upper = ahead(0.5, 0.2, 0.1);
  const lower = ahead(0.5, 0.52, 0.1);

  it('keeps their words apart', async () => {
    expect(await read(phoneOn([
      { plane: upper, symbol: PARKING, rows: [{ text: '2 H', v: 1.4 }, { text: '9 AM - 4 PM', v: 1.9 }], end: 2.6 },
      { plane: lower, symbol: NO_STOPPING, rows: [{ text: '4 PM - 6 PM', v: 1.4 }, WEEKDAYS] },
    ]))).toEqual(['P120|0123456:540-960|||', 'S|12345:960-1080|||']);
  });

  it('reads a loading zone above or below a sign, even when it was too small on the whole photo', async () => {
    const zone = (rows: string[]): StreetSign['rows'] => ['LOADING', 'ZONE', 'ZONE DE', 'CHARGEMENT', ...rows].map((text, i) => ({ text, v: i * 0.5 - 0.9 }));
    const [high, low] = [ahead(0.5, 0.25, 0.07), ahead(0.5, 0.52, 0.07)];
    const morning: StreetSign = { plane: high, symbol: null, rows: zone(['7 AM - 9 AM', 'MON-FRI']), end: 2.2 };
    const stop: StreetSign = { plane: low, symbol: NO_STOPPING, rows: [{ text: '4 PM - 6 PM', v: 1.4 }, WEEKDAYS] };
    const above = phoneOn([morning, stop]);
    expect(await above.text(2400, null)).toEqual([]);
    expect(await read(above)).toEqual(['N|12345:420-540||delivery|', 'S|12345:960-1080|||']);
    expect(await read(phoneOn([
      { plane: high, symbol: NO_STOPPING, rows: [{ text: '4 PM - 6 PM', v: 1.4 }, WEEKDAYS], end: 2.3 },
      { ...morning, plane: ahead(0.5, 0.44, 0.07) },
    ]))).toEqual(['S|12345:960-1080|||', 'N|12345:420-540||delivery|']);
  });

  it('gets past small print beside the first word of a loading zone', async () => {
    const words = ['LOADING', 'ZONE', 'ZONE DE', 'CHARGEMENT', '7 AM - 9 AM', 'MON-FRI'].map((text, i) => ({ text, v: i * 0.5 - 0.9 }));
    const signs = await read(phoneOn([
      { plane: ahead(0.5, 0.25, 0.07), symbol: NO_STOPPING, rows: [{ text: '4 PM - 6 PM', v: 1.4 }, WEEKDAYS], end: 2.3 },
      { plane: ahead(0.5, 0.44, 0.07), symbol: null, rows: [{ text: '2 AM - 3 AM', v: -1.02, u: 0.6, height: 0.15 }, ...words], end: 2.2 },
    ]));
    expect(signs.slice(1)).toEqual(['N|12345:420-540||delivery|']);
  });

  it('asks when only half of the small minutes on a loading zone can be seen', async () => {
    const zone = (hours: StreetSign['rows']): StreetSign => ({
      plane: ahead(0.5, 0.52, 0.12), symbol: null, end: 2.2,
      rows: [...['LOADING', 'ZONE', 'CHARGEMENT'].map((text, i) => ({ text, v: i * 0.5 - 0.9 })), ...hours!, { text: 'MON-FRI', v: 1.4 }],
    });
    const stop: StreetSign = { plane: ahead(0.5, 0.18, 0.12), symbol: NO_STOPPING, rows: [], end: 1.3 };
    expect((await read(phoneOn([stop, zone([{ text: '6 AM - 6 PM', v: 0.8 }])])))[1]).toBe('N|12345:360-1080||delivery|');
    expect((await read(phoneOn([stop, zone([{ text: '', v: 0.8, raised: ['630AM', '6'], read: ['6 AM - 6 PM'] }])])))[1]).toMatch(/hours\?$/);
  });

  it('asks about hours without the symbol they belong to', async () => {
    const plates = await read(phoneOn([
      { plane: upper, symbol: null, rows: [{ text: '9 AM TO 5 PM', v: 0.4 }, { text: 'FRIDAY', v: 0.9 }], end: 1.4 },
      { plane: lower, symbol: NO_STOPPING, rows: [{ text: '4 PM - 6 PM', v: 1.4 }, WEEKDAYS] },
    ]));
    expect(plates).toHaveLength(2);
    expect(plates[0]).toMatch(/^\?/);
    expect(plates[1]).toBe('S|12345:960-1080|||');
  });

  it('finds the tow-away zone far below, but no hours of a shop', async () => {
    const sign = signWith([{ text: '6 AM - 6 PM', v: 1.4 }, WEEKDAYS, { text: 'TOW AWAY ZONE', v: 4.6 }], { symbol: NO_STOPPING, plane: upper });
    expect(await read(phoneOn([sign]))).toEqual(['S|12345:360-1080|||t']);
    const shop: StreetSign = { plane: ahead(0.85, 0.75, 0.1), symbol: null, rows: [{ text: 'HOTEL', v: 0 }, { text: 'BAR 11 AM - 2 AM', v: 2 }] };
    expect(await read(phoneOn([sign, shop]))).toEqual(['S|12345:360-1080|||t']);
  });

  it('looks closely at no more than four', async () => {
    const places = [0.1, 0.26, 0.42, 0.58, 0.74, 0.9];
    const phone = phoneOn(places.map((x): StreetSign => ({ plane: ahead(x, 0.4, 0.05), symbol: NO_PARKING })));
    await readSigns(phone);
    const seen = phone.looks.flatMap(part => (part ? [places.findIndex(x => Math.abs(x - part.x - part.across[0] / 2) < 0.05)] : []));
    expect(new Set(seen).size).toBe(4);
  });
});

describe('a sign without a symbol', () => {
  it('is read by its words', async () => {
    expect(await read(phoneOn([{ plane: near, symbol: null, rows: [{ text: 'NO PARKING', v: -0.6, height: 0.5 }, { text: '4 PM - 6 PM', v: 0.2 }, { text: 'MON - FRI', v: 0.8 }] }])))
      .toEqual(['N|12345:960-1080|||']);
  });

  it('is looked for in pieces of the photo when the whole shows nothing', async () => {
    const phone = phoneOn([{ plane: ahead(0.75, 0.75, 0.05), symbol: null, rows: [{ text: 'NO STOPPING', v: 0 }] }]);
    expect(await phone.text(2400, null)).toEqual([]);
    expect(await read(phone)).toEqual(['S||||']);
  });

  it('can be a loading zone, but not a door that says so', async () => {
    const rows = ['LOADING', 'ZONE', 'ZONE DE', 'CHARGEMENT', '7 AM - 9 AM', 'MON-FRI'].map((text, i) => ({ text, v: i * 0.5 }));
    expect(await read(phoneOn([{ plane: near, symbol: null, rows, end: 3 }]))).toEqual(['N|12345:420-540||delivery|']);
    expect(await read(phoneOn([{ plane: near, symbol: null, rows: [{ text: 'LOADING', v: 0 }, { text: 'KNOCK TWICE', v: 0.5 }] }]))).toEqual([]);
  });

  it('is not every text on the street', async () => {
    expect(await read(phoneOn([{ plane: near, symbol: null, rows: [{ text: 'BANK STREET', v: 0 }, { text: 'PIZZA', v: 1 }] }]))).toEqual([]);
    expect((await readSigns(phoneOn([]))).view).toBeNull();
  });
});

describe('the picture of the sign', () => {
  it('shows all of it, straight, and lighter when the photo is dark', async () => {
    const plane = fromTheSide(near, 0.75, -0.25);
    const signs = [signWith([{ text: '7 AM - 9 AM', v: 1.4 }, WEEKDAYS], { plane })];
    const day = (await readSigns(phoneOn(signs))).view!;
    expect(day.light).toBeLessThan(1.05);
    expect(Math.abs(turnBetween(plane, day.part))).toBeLessThan(4);
    // From above the ring to below the last word
    expect(day.part.ratio).toBeGreaterThan(1.2);
    expect(day.part.ratio).toBeLessThan(2);
    const night = (await readSigns(phoneOn(signs, { light: 0.4 }))).view!;
    expect(night.light).toBeGreaterThan(2);
    expect(night.light).toBeLessThan(3);
  });

  const HOURS = [{ text: '2 H', v: 1.4 }, { text: '9 AM - 4 PM', v: 1.9 }, { text: 'MON-FRI', v: 2.4 }];
  const viewOn = async (phone: Phone) => (await readSigns(phone)).view!.part;

  it('stands upright, however the phone was held', async () => {
    for (const symbol of [PARKING, NO_PARKING]) {
      for (const lean of [-0.25, 0, 0.05]) {
        const plane = fromTheSide(near, 0.95, lean);
        expect(Math.abs(turnBetween(plane, await viewOn(phoneOn([signWith(HOURS, { plane, symbol })]))))).toBeLessThan(1);
      }
    }
  });

  it('stands upright when its words run downhill, as on a photo from the side', async () => {
    const phone = phoneOn([signWith(HOURS)]);
    const { text } = phone;
    phone.text = async (size, part) => (await text(size, part))!.map(({ text: said, place: [x, y, ax, ay, dx, dy] }) => ({ text: said, place: [x, y, ax, ay + ax * 0.07, dx, dy] }));
    expect(Math.abs(turnBetween(near, await viewOn(phone)))).toBeLessThan(1);
  });

  it('shows a sign without a ring as from straight ahead', async () => {
    // Seen from the side, its words and its edges aren't at a right angle
    const plane = { ...near, down: [near.across[0] * 0.15, near.down[1]] as [number, number] };
    const part = await viewOn(phoneOn([{ plane, symbol: null, rows: ['NO PARKING', '7 AM - 9 AM', 'MON-FRI'].map((text, i) => ({ text, v: i * 0.6 })), end: 1.8 }]));
    expect(Math.abs(turnBetween(plane, part))).toBeLessThan(1);
    const [u, v] = placeOn({ ...plane, x: 0, y: 0 }, ...part.down);
    expect(Math.abs(u / v)).toBeLessThan(0.02);
  });

  it('is left out when it cannot be made', async () => {
    const view: SignView = { part: { x: 0.2, y: 0.2, across: [0.5, 0], down: [0, 0.5], ratio: 1.5 }, light: 2 };
    const draw = async () => 'data:image/jpeg;base64,AA';
    expect(await cutOutOf(view, draw)).toEqual({ uri: 'data:image/jpeg;base64,AA', ratio: 1.5 });
    expect(await cutOutOf(null, draw)).toBeNull();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await cutOutOf(view, async () => { throw new Error('out of memory'); })).toBeNull();
    warn.mockRestore();
  });
});
