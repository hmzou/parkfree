import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** What the phone keeps between two starts of the app */
const mockKept = new Map<string, string>();
const mockSend = jest.fn();
const mockPhone = { emulator: true, robot: false };

jest.mock('../src/services/storage', () => ({
  readText: async (key: string) => mockKept.get(key) ?? null,
  writeText: async (key: string, value: string) => !!mockKept.set(key, value),
  readJson: async (key: string) => JSON.parse(mockKept.get(key) ?? 'null'),
  writeJson: async (key: string, value: unknown) => !!mockKept.set(key, JSON.stringify(value)),
}));
jest.mock('../src/services/firebase', () => ({ db: {}, get usesEmulator() { return mockPhone.emulator; } }));
jest.mock('../src/services/native', () => ({ isTestDevice: () => mockPhone.robot }));
jest.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  increment: (n: number) => n,
  setDoc: (...args: unknown[]) => mockSend(...args),
}));

type Usage = typeof import('../src/services/usage');

/** The app, just started */
function start(): Usage {
  jest.resetModules();
  return require('../src/services/usage');
}

/** Hours behind UTC on the phone's clock */
const clock = (winter: number, summer: number) => jest.spyOn(Date.prototype, 'getTimezoneOffset')
  .mockImplementation(function (this: Date) { return 60 * (this.getMonth() === 6 ? summer : winter); });
const OTTAWA = [5, 4] as const;

const settle = () => jest.advanceTimersByTimeAsync(0);
const at = (day: string, time = '12:00') => jest.setSystemTime(new Date(`${day}T${time}:00`));
/** What reached the server, in order */
const sent = () => mockSend.mock.calls.map(([path, sums]) => {
  const { day, ...rest } = sums as Record<string, unknown>;
  expect(path).toBe(`stats/${day}`);
  return [day, rest];
});

beforeEach(() => {
  jest.useFakeTimers();
  at('2026-12-30'); // a Wednesday
  mockKept.clear();
  mockSend.mockReset().mockResolvedValue(undefined);
  Object.assign(mockPhone, { emulator: true, robot: false });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  (globalThis as { __DEV__?: boolean }).__DEV__ = true;
});

describe('people', () => {
  it('counts a phone once a day, and says when it is new this week, this month and ever', async () => {
    const usage = start();
    const open = async (day: string, time?: string) => {
      at(day, time);
      await usage.countOpening();
      await usage.sendCounts();
      const [, sums] = sent().at(-1) ?? [];
      mockSend.mockClear();
      return Object.keys((sums ?? {}) as object).sort();
    };
    expect(await open('2026-12-30')).toEqual(['day_ios', 'first_ios', 'month_ios', 'week_ios']);
    expect(await open('2026-12-30', '23:59')).toEqual([]);
    expect(await open('2026-12-31', '00:01')).toEqual(['day_ios']);
    expect(await open('2027-01-01')).toEqual(['day_ios', 'month_ios']);
    expect(await open('2027-01-03')).toEqual(['day_ios']); // Sunday still belongs to that week
    expect(await open('2027-01-04')).toEqual(['day_ios', 'week_ios']);
  });

  it('remembers across a restart that it was counted', async () => {
    await start().countOpening();
    await jest.advanceTimersByTimeAsync(30_000);
    expect(mockSend).toHaveBeenCalledTimes(1);
    await start().countOpening();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it("leaves out Google's robots, simulators and developers", async () => {
    clock(...OTTAWA);
    mockPhone.emulator = false;
    let usage = start();
    await usage.countOpening();
    usage.countSign('ok');
    (globalThis as { __DEV__?: boolean }).__DEV__ = false;
    mockPhone.robot = true;
    usage = start();
    await usage.countOpening();
    usage.countParked('ok');
    await jest.advanceTimersByTimeAsync(60_000);
    expect(mockSend).not.toHaveBeenCalled();
    expect(mockKept.size).toBe(0);

    mockPhone.robot = false;
    await start().countOpening();
    await jest.advanceTimersByTimeAsync(30_000);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['in California', 8, 7],
    ['in a data centre', 0, 0],
    ['in Ireland', 0, -1],
    ['in Colombia, which shares our winter time', 5, 5],
  ])('leaves out reviewers %s', async (_where, winter, summer) => {
    (globalThis as { __DEV__?: boolean }).__DEV__ = false;
    clock(winter, summer);
    const usage = start();
    await usage.countOpening();
    usage.countStreet('a', 'ok');
    await jest.advanceTimersByTimeAsync(60_000);
    expect(mockSend).not.toHaveBeenCalled();
    expect(mockKept.size).toBe(0);
  });

  it.each(['2026-12-30', '2027-07-15'])('counts a phone on Ottawa time on %s', async day => {
    (globalThis as { __DEV__?: boolean }).__DEV__ = false;
    clock(...OTTAWA);
    at(day);
    await start().countOpening();
    await jest.advanceTimersByTimeAsync(30_000);
    expect(sent()).toEqual([[day, expect.objectContaining({ first_ios: 1 })]]);
  });
});

describe('streets, signs and cars', () => {
  it('adds them up by answer and sends the sums together', async () => {
    const usage = start();
    usage.countStreet('Bank', 'pay');
    usage.countStreet('Bank', 'pay'); // the same card again
    usage.countStreet('Percy', 'ok');
    usage.countStreet('Elgin', 'limited');
    usage.countStreet('Slater', 'banned');
    usage.countStreet('Rideau', undefined);
    usage.countSign('banned');
    usage.countSign('unclear');
    usage.countParked('ok');
    usage.countParked('ok');
    await jest.advanceTimersByTimeAsync(29_000);
    expect(mockSend).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1_000);
    expect(sent()).toEqual([['2026-12-30', {
      street_paid: 1, street_free: 2, street_banned: 1, street_unclear: 1, sign_banned: 1, sign_unclear: 1, parked_free: 2,
    }]]);
    await jest.advanceTimersByTimeAsync(120_000);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('never sends a street, a place or anything else about the person', async () => {
    const usage = start();
    await usage.countOpening();
    usage.countStreet('rue Lisgar St. 45.418 -75.694', 'pay');
    await usage.sendCounts();
    expect(JSON.stringify(mockSend.mock.calls)).not.toMatch(/Lisgar|45\.4|75\.6/);
    expect([...mockKept.values()].join()).not.toMatch(/Lisgar|45\.4|75\.6/);
  });

  it('waits for a connection without counting anything twice', async () => {
    let arrive = () => {};
    mockSend.mockReturnValueOnce(new Promise<void>(resolve => { arrive = resolve; }));
    const usage = start();
    usage.countParked('ok');
    await jest.advanceTimersByTimeAsync(30_000);
    usage.countParked('ok');
    usage.countParked('pay');
    await jest.advanceTimersByTimeAsync(600_000);
    expect(sent()).toEqual([['2026-12-30', { parked_free: 1 }]]);
    arrive();
    await jest.advanceTimersByTimeAsync(30_000);
    expect(sent()).toEqual([['2026-12-30', { parked_free: 1 }], ['2026-12-30', { parked_free: 1, parked_paid: 1 }]]);
  });

  it('sends what was left when the app closed without a connection, under its own day', async () => {
    mockSend.mockReturnValueOnce(new Promise(() => {}));
    const before = start();
    await before.countOpening();
    before.countSign('pay');
    await jest.advanceTimersByTimeAsync(30_000);
    mockSend.mockClear();
    at('2026-12-31');
    await start().countOpening();
    await jest.advanceTimersByTimeAsync(30_000);
    expect(sent()).toEqual([
      ['2026-12-30', { day_ios: 1, week_ios: 1, month_ios: 1, first_ios: 1, sign_paid: 1 }],
      ['2026-12-31', { day_ios: 1 }],
    ]);
  });

  it('gives up on what the server refuses', async () => {
    mockSend.mockRejectedValueOnce(Object.assign(new Error('no'), { code: 'permission-denied' }));
    const usage = start();
    usage.countSign('ok');
    await jest.advanceTimersByTimeAsync(300_000);
    expect(mockSend).toHaveBeenCalledTimes(1);
    usage.countSign('ok');
    await jest.advanceTimersByTimeAsync(30_000);
    expect(sent().at(-1)).toEqual(['2026-12-30', { sign_free: 1 }]);
  });

  it('sends a very large sum in parts the rules accept', async () => {
    const usage = start();
    for (let i = 0; i < 450; i++) usage.countStreet(`street ${i}`, 'ok');
    await jest.advanceTimersByTimeAsync(120_000);
    expect(sent().map(([, sums]) => sums)).toEqual([{ street_free: 200 }, { street_free: 200 }, { street_free: 50 }]);
  });
});

describe('the switch in Profile', () => {
  it('stops counting and forgets what was not sent yet', async () => {
    const usage = start();
    await usage.countOpening();
    usage.countStreet('Bank', 'pay');
    await settle();
    await usage.allowCounting(false);
    usage.countStreet('Percy', 'ok');
    await jest.advanceTimersByTimeAsync(120_000);
    expect(mockSend).not.toHaveBeenCalled();
    // Also after a restart
    const again = start();
    await again.countOpening();
    again.countParked('ok');
    await jest.advanceTimersByTimeAsync(120_000);
    expect(mockSend).not.toHaveBeenCalled();
    await again.allowCounting(true);
    again.countParked('ok');
    await jest.advanceTimersByTimeAsync(30_000);
    expect(sent()).toEqual([['2026-12-30', { parked_free: 1 }]]);
  });
});

it('only uses names firestore.rules accept', async () => {
  const usage = start();
  await usage.countOpening();
  for (const level of ['ok', 'limited', 'pay', 'banned', 'unclear'] as const) {
    usage.countStreet(level, level);
    usage.countSign(level);
    usage.countParked(level);
  }
  await settle();
  await usage.sendCounts();
  const rules = readFileSync(join(__dirname, '../firestore.rules'), 'utf8');
  const [, sums] = sent()[0];
  const names = Object.keys(sums as object);
  expect(names).toHaveLength(16);
  for (const name of names) expect(rules).toContain(`'${name}'`);
  expect(rules).toContain(`_free', ${usage.MOST_AT_ONCE}, before`);
});
