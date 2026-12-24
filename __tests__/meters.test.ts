import { meterStatus, parseMeterHours } from '../src/services/meters';

// December 2026: the 21st is a Monday, the 26th a Saturday
const at = (d: number, h: number, mi = 0) => new Date(2026, 11, d, h, mi);
const status = (hours: string, now: Date) => meterStatus(parseMeterHours(hours)!, now);

describe('parseMeterHours', () => {
  it('reads weekday, Saturday and Sunday ranges', () => {
    expect(parseMeterHours('510-1050|600-1050|')).toEqual({
      weekday: [[510, 1050]], saturday: [[600, 1050]], sunday: [],
    });
    expect(parseMeterHours('510-930,1050-1170|600-1170|')?.weekday).toEqual([[510, 930], [1050, 1170]]);
  });

  it('rejects anything it cannot trust', () => {
    for (const bad of [undefined, '', '||', '510-1050', '1050-510||', '510-1050,900-1000||', 'x-y||', 510]) {
      expect(parseMeterHours(bad)).toBeNull();
    }
  });
});

describe('meterStatus', () => {
  it('charges during weekday hours and says when it stops', () => {
    expect(status('510-1050||', at(23, 10))).toEqual({ phase: 'paying', until: at(23, 17, 30), next: 'free' });
  });

  it('is free from the evening until the next morning', () => {
    expect(status('510-1050||', at(23, 18))).toEqual({ phase: 'free', until: at(24, 8, 30), next: 'paying' });
  });

  it('is free all weekend when only weekdays are charged', () => {
    expect(status('510-1050||', at(25, 17, 30))).toEqual({ phase: 'free', until: at(28, 8, 30), next: 'paying' });
  });

  it('charges on Saturday where the City does', () => {
    expect(status('510-1050|600-1050|', at(26, 9)).phase).toBe('free');
    expect(status('510-1050|600-1050|', at(26, 11)).phase).toBe('paying');
    expect(status('510-1050|600-1050|', at(27, 11))).toEqual({ phase: 'free', until: at(28, 8, 30), next: 'paying' });
  });

  it('never calls the afternoon rush free when meters stop at 15:30', () => {
    expect(status('510-930||', at(23, 15, 0))).toEqual({ phase: 'paying', until: at(23, 15, 30), next: 'peak' });
    expect(status('510-930||', at(23, 16))).toEqual({ phase: 'peak', until: at(23, 18), next: 'free' });
    expect(status('510-930||', at(23, 18)).phase).toBe('free');
  });

  it('never calls the morning rush free when meters start at 9:30', () => {
    expect(status('570-1050||', at(23, 6)).phase).toBe('free');
    expect(status('570-1050||', at(23, 8))).toEqual({ phase: 'peak', until: at(23, 9, 30), next: 'paying' });
  });

  it('treats the gap between two weekday ranges as rush hour', () => {
    const split = '510-930,1050-1170|600-1170|';
    expect(status(split, at(23, 16))).toEqual({ phase: 'peak', until: at(23, 17, 30), next: 'paying' });
    expect(status(split, at(23, 19)).phase).toBe('paying');
    expect(status(split, at(23, 19, 30)).phase).toBe('free');
  });

  it('has no rush hour at the weekend', () => {
    expect(status('570-930|600-930|', at(26, 8)).phase).toBe('free');
    expect(status('570-930|600-930|', at(26, 16)).phase).toBe('free');
  });
});
