import { readSigns } from '../src/services/signs/closeUp';
import { encodeSign } from '../src/services/signs/plate';
import { scanPlates, sidesOf } from '../src/services/signs/scan';
import { GREEN, RED } from './support/signPhoto';
import { ahead, NO_PARKING, NO_STOPPING, PARKING, phoneOn, read, signWith, StreetSign, WEEKDAYS } from './support/street';

const near = ahead(0.5, 0.35, 0.16);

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

  it('finds a loading zone at the top of a tall post, or asks about it', async () => {
    const post = (...hours: NonNullable<StreetSign['rows']>) => phoneOn([
      { plane: ahead(0.5, 0.14, 0.06), symbol: null, end: 2, rows: [{ text: 'LOADING', v: -0.9, read: ['OADING', 'LOADING'] }, ...hours] },
      { plane: ahead(0.5, 0.34, 0.06), symbol: PARKING, rows: [{ text: '30 MIN', v: 1.4 }, { text: '9 AM - 4 PM', v: 1.9 }], end: 2.4 },
      { plane: ahead(0.5, 0.58, 0.065), symbol: PARKING, rows: [{ text: '2 H', v: 1.4 }, { text: '4 PM - 6 PM', v: 1.9 }], end: 2.4 },
    ]);
    const below = ['P30|0123456:540-960|||', 'P120|0123456:960-1080|||'];
    expect(await read(post({ text: '7 AM - 9 AM', v: 0.2 }, { text: 'MON-FRI', v: 0.8 }))).toEqual(['N|12345:420-540||delivery|', ...below]);
    expect(await read(post({ text: '7 AM - 9 AM', v: 0.2, read: [null] }))).toEqual([expect.stringMatching(/\?$/), ...below]);
  });

  it('counts a small sign in front of something round and green once', async () => {
    expect(await read(phoneOn([
      { plane: ahead(0.5, 0.42, 0.3), symbol: { ring: GREEN, inside: () => false, slash: false }, rows: [], end: 1.1 },
      signWith([{ text: '9 AM - 4 PM', v: 1.5 }, WEEKDAYS], { plane: ahead(0.5, 0.3, 0.05), end: 2.4 }),
    ]))).toEqual(['N|12345:540-960|||']);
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

  it('tells on which side of the post each of them counts', async () => {
    const plates = scanPlates(await readSigns(phoneOn([
      { plane: upper, symbol: NO_PARKING, arrows: { way: 'right', v: 1.3 }, end: 1.8 },
      { plane: lower, symbol: PARKING, rows: [{ text: '1 H', v: 1.4 }, { text: '7 AM - 7 PM', v: 1.9 }], arrows: { way: 'left', v: 2.6 } },
    ])));
    expect(plates.map(({ arrow }) => arrow)).toEqual(['right', 'left']);
    expect(sidesOf(plates)!.map(({ side, rules }) => [side, encodeSign(rules)])).toEqual([['left', 'P60|0123456:420-1140|||'], ['right', 'N||||']]);
  });

  it('has one answer when all of them count on both sides', async () => {
    const plates = scanPlates(await readSigns(phoneOn([
      { plane: upper, symbol: NO_PARKING, arrows: { way: 'both', v: 1.3 }, end: 1.8 },
      { plane: lower, symbol: PARKING, rows: [{ text: '1 H', v: 1.4 }, { text: '7 AM - 7 PM', v: 1.9 }], arrows: { way: 'both', v: 2.6 } },
    ])));
    expect(plates.map(({ arrow }) => arrow)).toEqual(['both', 'both']);
    expect(sidesOf(plates)).toMatchObject([{ side: 'both' }]);
  });

  it('gives no answer from one sign while the other is too blurred to tell', async () => {
    const blurred = { ring: RED, inside: () => false, slash: false };
    const readable: StreetSign = { plane: lower, symbol: PARKING, rows: [{ text: '1 H', v: 1.4 }, { text: '7 AM - 7 PM', v: 1.9 }] };
    for (const plane of [upper, ahead(0.5, 0.2, 0.075)]) {
      const plates = scanPlates(await readSigns(phoneOn([{ plane, symbol: blurred, end: 1.5 }, readable])));
      expect(plates).toHaveLength(2);
      expect(sidesOf(plates)).toBeNull();
    }
  });

  it('knows paid parking by the green plate below, even when its words are too blurred', async () => {
    const paid = (read: (string | null)[]): StreetSign => ({
      plane: upper, symbol: PARKING, rows: [{ text: '2 H', v: 1.4 }, { text: '9 AM - 4 PM', v: 1.9 }, { text: 'PAY AT MACHINE', v: 2.9, read }], end: 3.3,
    });
    expect(await read(phoneOn([paid(['PAY AT MACHINE'])]))).toEqual(['P120$|0123456:540-960|||']);
    expect(await read(phoneOn([paid([null])]))).not.toEqual(['P120|0123456:540-960|||']);
  });

  it('is not joined by the last letter of "STOP" on a sign above them', async () => {
    const stopHere: StreetSign = { plane: ahead(0.5, 0.1, 0.05), symbol: null, rows: [{ text: 'P', v: -0.4, height: 0.9 }, { text: 'FEU ROU', v: 0.8, height: 0.9 }], end: 1.4 };
    expect(await read(phoneOn([stopHere, { plane: ahead(0.5, 0.4, 0.12), symbol: NO_STOPPING, rows: [{ text: '4 PM - 6 PM', v: 1.4 }, WEEKDAYS] }]))).toEqual(['S|12345:960-1080|||']);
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

  it('can say it on two lines, as in front of a driveway', async () => {
    const driveway = (plane: StreetSign['plane']): StreetSign => ({ plane, symbol: null, rows: ['DO NOT', 'BLOCK', 'DRIVEWAY'].map((text, i) => ({ text, v: i * 0.5 - 0.5 })) });
    expect(await read(phoneOn([driveway(near)]))).toEqual(['N||||']);
    expect(await read(phoneOn([driveway(ahead(0.75, 0.75, 0.05))]))).toEqual(['N||||']);
    // Not a door next to a real sign, nor a no-entry sign
    expect(await read(phoneOn([signWith([{ text: '7 AM - 9 AM', v: 1.4 }, WEEKDAYS], { plane: ahead(0.3, 0.3, 0.12) }), driveway(ahead(0.8, 0.7, 0.08))]))).toEqual(['N|12345:420-540|||']);
    expect(await read(phoneOn([{ plane: near, symbol: null, rows: [{ text: 'DO NOT', v: -0.3 }, { text: 'ENTER', v: 0.2 }] }]))).toEqual([]);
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
