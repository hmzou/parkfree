import { readSigns } from '../src/services/signs/closeUp';
import { scanPlates, sidesOf } from '../src/services/signs/scan';
import { placeOn } from '../src/services/signs/sheet';
import { cutOutOf, SignView } from '../src/services/signs/view';
import { ahead, fromTheSide, NO_PARKING, NO_STOPPING, PARKING, Phone, phoneOn, read, signWith, StreetSign, turnBetween, WEEKDAYS } from './support/street';

const near = ahead(0.5, 0.35, 0.16);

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

  it('asks when its looks at the large digits say something else than the drawn hours', async () => {
    const sign = (...read: string[]) => signWith([{ text: '6%AM - 6%PM', v: 1.5, raised: ['600AM', '630PM'], read }, { ...WEEKDAYS, v: 2.05 }]);
    const clock = '6:00 AM - 6:30 PM';
    expect(await read(phoneOn([sign('6%-6%')], { clock }))).toEqual(['N|12345:360-1110|||']);
    expect(await read(phoneOn([sign('8%-6%')], { clock }))).toEqual([expect.stringContaining('hours?')]);
    expect(await read(phoneOn([sign('6%-9%')], { clock }))).toEqual([expect.stringContaining('hours?')]);
  });

  it('is not confused by the line under the small minutes', async () => {
    const hours: StreetSign['rows'] = [{ text: '', v: 1.5, raised: ['600AM', '630PM'], underlined: true, read: ['6%-6%', '68-6B'] }, { ...WEEKDAYS, v: 2.05 }];
    expect(await read(phoneOn([signWith(hours)], { clock: '6:00 AM - 6:30 PM' }))).toEqual(['N|12345:360-1110|||']);
  });

  it('reads the hours behind a windshield', async () => {
    const sign = signWith([{ text: '6%AM - 6%PM', v: 1.5, raised: ['600AM', '630PM'], read: [null, '6%-6%'] }, { ...WEEKDAYS, v: 2.05 }]);
    expect(await read(phoneOn([sign], { haze: 0.7, clock: '6:00 AM - 6:30 PM' }))).toEqual(['N|12345:360-1110|||']);
  });

  it('looks once more at hours that only its drawing showed', async () => {
    // After the whole photo and the sign come up to two looks at nothing but this row
    const sign = (...row: (string | null)[]) => phoneOn(
      [signWith([{ text: '6%AM - 6%PM', v: 1.5, raised: ['600AM', '630PM'], read: [null, null, ...row] }, { ...WEEKDAYS, v: 2.05 }])],
      { clock: '6:00 AM - 6:30 PM' },
    );
    for (const row of [['6%-6%'], [null, '6%-6%']]) expect(await read(sign(...row))).toEqual(['N|12345:360-1110|||']);
    // An 8 whose left half is pale is a 3 on the drawing, too
    for (const row of [['8%-6%'], [null, '8%-6%'], [null, null]]) expect(await read(sign(...row))).toEqual(['N|12345:360-1110||| hours?']);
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
    expect(sidesOf(scanPlates(seen))).toBeNull();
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
