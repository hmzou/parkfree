import { NO_BAN } from '../src/services/ottawaBan';
import type { BanNotice } from '../src/services/ottawaBan';
import { streetVerdict } from '../src/services/parkingRules';
import { winterRuleContext, winterStatus } from '../src/services/winter';

const now = new Date(2026, 11, 23, 14, 0);
const notice = (start: Date, end: Date): BanNotice => ({
  kind: 'declared', start, end, exactStart: true, postedAt: new Date(2026, 11, 23, 9, 0), url: 'https://example.test/1',
} as BanNotice);

describe('winterStatus', () => {
  it('finds the first day of heavy snow, not counting yesterday', () => {
    const forecast = [
      { date: '2026-12-22', snowCm: 20 },
      { date: '2026-12-23', snowCm: 2 },
      { date: '2026-12-24', snowCm: 9 },
    ];
    expect(winterStatus(now, forecast, []).heavySnow).toEqual({ date: '2026-12-24', snowCm: 9 });
  });

  it('says nothing about snow in summer', () => {
    const july = new Date(2026, 6, 1, 12, 0);
    expect(winterStatus(july, [{ date: '2026-07-01', snowCm: 50 }], [])).toEqual({
      ottawaSeason: false, gatineauSeason: false, heavySnow: null, ban: NO_BAN,
    });
  });
});

describe('winterRuleContext', () => {
  const street = { kind: 'street', city: 'Ottawa' };
  const tonight = new Date(2026, 11, 23, 19, 0);
  const morning = new Date(2026, 11, 24, 7, 0);

  it('passes a declared ban on to the street rules', () => {
    const context = winterRuleContext(winterStatus(now, [], [notice(tonight, morning)]));
    expect(context.ottawaBan).toEqual({ start: tonight, end: morning });
    expect(streetVerdict(street, new Date(2026, 11, 23, 20, 0), context).level).toBe('banned');
    // Parked at 2 p.m.: the 3-hour limit comes before the ban
    expect(streetVerdict(street, now, context).leaveBy).toEqual(new Date(2026, 11, 23, 17, 0));
  });

  it('knows there is no ban only when the City\'s notices could be read', () => {
    const snow = [{ date: '2026-12-23', snowCm: 15 }];
    const unread = winterRuleContext(winterStatus(now, snow, null));
    expect(unread).toEqual({ ottawaBanLikely: true, ottawaBan: undefined });
    expect(streetVerdict(street, now, unread).level).toBe('unclear');
    const read = winterRuleContext(winterStatus(now, snow, []));
    expect(read).toEqual({ ottawaBanLikely: true, ottawaBan: null });
    expect(streetVerdict(street, now, read).level).toBe('limited');
  });
});
