import { blockageAt, blockagesNow, BlockedReport, blockedUntil, mayBeBlocked } from '../src/services/blockages';

// Thursday December 31, 2026, 2:30 p.m.
const now = new Date(2026, 11, 31, 14, 30);
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
const inHours = (hours: number) => ago(-hours * 60);

const BANK = { lat: 45.41, lng: -75.69, road: 'BANK ST' };
/** About this many metres north */
const north = (metres: number, at = BANK) => ({ ...at, lat: at.lat + metres / 111_195 });

const report = (id: string, extra: Partial<BlockedReport> = {}): BlockedReport => ({
  id, ...BANK, reason: 'works', until: inHours(9), open: false, by: `driver ${id}`, createdAt: ago(60), ...extra,
});

describe('blockedUntil', () => {
  it('ends with a day', () => {
    expect(blockedUntil('today', now)).toEqual(new Date(2026, 11, 31, 23, 59));
    expect(blockedUntil('days', now)).toEqual(new Date(2027, 0, 3, 23, 59));
    expect(blockedUntil('week', now)).toEqual(new Date(2027, 0, 7, 23, 59));
  });

  it('is never over in a few minutes', () => {
    const late = new Date(2026, 11, 31, 22, 0);
    expect(blockedUntil('today', late)).toEqual(new Date(2027, 0, 1, 4, 0));
  });

  it('stays within what firestore.rules accept', () => {
    const early = new Date(2026, 11, 31, 0, 1);
    expect(blockedUntil('week', early).getTime() - early.getTime()).toBeLessThan(9 * 24 * 3600_000);
  });
});

describe('blockagesNow', () => {
  it('makes one mark of what drivers say about the same place', () => {
    const [mark, ...others] = blockagesNow([
      report('a', { reason: 'other', createdAt: ago(90) }),
      report('b', { ...north(30), reason: 'snow', until: inHours(4) }),
      report('c', { createdAt: ago(80), by: 'driver a' }),
    ], now);
    expect(others).toEqual([]);
    // The last word counts, and one driver counts once
    expect(mark).toMatchObject({ id: 'b', reason: 'snow', until: inHours(4), reportedAt: ago(60), drivers: 2, lastUntil: inHours(9) });
  });

  it('keeps the cross street and the next block apart', () => {
    const marks = blockagesNow([report('a'), report('b', { road: 'SPARKS ST' }), report('c', north(80))], now);
    expect(marks.map(mark => mark.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('forgets a report when its time is over', () => {
    expect(blockagesNow([report('a', { until: ago(1) })], now)).toEqual([]);
  });

  it('takes the mark away when a driver saw it clear, until someone reports it again', () => {
    const before = report('a', { until: inHours(100), createdAt: ago(120) });
    const clear = report('b', { open: true, createdAt: ago(30) });
    expect(blockagesNow([before, clear], now)).toEqual([]);
    const again = report('c', { reason: 'event', createdAt: ago(5) });
    // Whoever reported the earlier one isn't counted
    expect(blockagesNow([before, clear, again], now)).toMatchObject([{ id: 'c', drivers: 1, lastUntil: inHours(100) }]);
  });
});

describe('blockageAt', () => {
  const marks = blockagesNow([report('far', north(100)), report('near', north(20)), report('lot', { ...north(300), road: null })], now);

  it('finds the closest on the same street', () => {
    expect(blockageAt(marks, BANK)?.id).toBe('near');
    expect(blockageAt(marks, north(70))?.id).toBe('far');
    expect(blockageAt(marks, { ...BANK, road: 'SPARKS ST' })).toBeNull();
    expect(blockageAt(marks, north(200))).toBeNull();
  });

  it('looks less far around a place without a street name', () => {
    expect(blockageAt(marks, north(310))?.id).toBe('lot');
    expect(blockageAt(marks, north(335))).toBeNull();
    expect(blockageAt(marks, { ...north(50), road: null })).toBeNull();
  });
});

describe('mayBeBlocked', () => {
  const marks = blockagesNow([report('a')], now);

  it('keeps drivers away from the rest of the block, but not from the cross street', () => {
    expect(mayBeBlocked(marks, north(110))).toBe(true);
    expect(mayBeBlocked(marks, north(130))).toBe(false);
    expect(mayBeBlocked(marks, { ...north(10), road: 'SPARKS ST' })).toBe(false);
    expect(mayBeBlocked(marks, { ...north(10), road: null })).toBe(true);
    expect(mayBeBlocked(marks, { ...north(40), road: null })).toBe(false);
  });
});
