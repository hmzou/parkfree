import { easterSunday, ottawaHoliday } from '../src/services/holidays';

const on = (y: number, mo: number, d: number) => ottawaHoliday(new Date(y, mo - 1, d, 12));

describe('ottawaHoliday', () => {
  it('finds Easter', () => {
    expect(easterSunday(2026)).toEqual(new Date(2026, 3, 5));
    expect(easterSunday(2027)).toEqual(new Date(2027, 2, 28));
    expect(easterSunday(2030)).toEqual(new Date(2030, 3, 21));
  });

  it('knows every holiday the by-law lists for 2027', () => {
    expect(on(2027, 1, 1)).toBe('newYear');
    expect(on(2027, 2, 15)).toBe('familyDay');
    expect(on(2027, 3, 26)).toBe('goodFriday');
    expect(on(2027, 3, 29)).toBe('easterMonday');
    expect(on(2027, 5, 24)).toBe('victoriaDay');
    expect(on(2027, 7, 1)).toBe('canadaDay');
    expect(on(2027, 8, 2)).toBe('civicHoliday');
    expect(on(2027, 9, 6)).toBe('labourDay');
    expect(on(2027, 10, 11)).toBe('thanksgiving');
    expect(on(2027, 11, 11)).toBe('remembranceDay');
    expect(on(2026, 12, 25)).toBe('christmas');
    expect(on(2026, 12, 26)).toBe('boxingDay');
  });

  it('puts Victoria Day on the Monday before May 25', () => {
    expect(on(2026, 5, 18)).toBe('victoriaDay');
    expect(on(2026, 5, 25)).toBeNull();
  });

  it('carries a Sunday holiday over to Monday, but not Remembrance Day', () => {
    // Boxing Day 2027 and Canada Day 2029 fall on Sundays
    expect(on(2027, 12, 27)).toBe('boxingDay');
    expect(on(2029, 7, 2)).toBe('canadaDay');
    // Remembrance Day 2029 is a Sunday
    expect(on(2029, 11, 12)).toBeNull();
  });

  it('leaves ordinary days alone', () => {
    expect(on(2026, 12, 23)).toBeNull();
    expect(on(2026, 12, 28)).toBeNull();
  });
});
