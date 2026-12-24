/**
 * Holidays as Ottawa's Traffic and Parking By-law 2017-301 s.1 lists them. On
 * these days the unsigned-street limit is 6 h instead of 3 h (s.16(2)).
 *
 * The by-law also counts "the next following day when any such holiday, except
 * Remembrance Day, falls on a Sunday", and any day proclaimed by the Governor
 * General. Proclaimed days can't be computed, so they fall back to the
 * stricter 3 h limit.
 */
export type HolidayKey =
  | 'newYear' | 'familyDay' | 'goodFriday' | 'easterMonday' | 'victoriaDay' | 'canadaDay'
  | 'civicHoliday' | 'labourDay' | 'thanksgiving' | 'remembranceDay' | 'christmas' | 'boxingDay';

const MONDAY = 1;

/** Day of the month of the nth Monday. */
function nthMonday(year: number, month: number, n: number): number {
  const first = new Date(year, month, 1).getDay();
  return 1 + ((MONDAY - first + 7) % 7) + (n - 1) * 7;
}

/** Easter Sunday (Gregorian calendar, Meeus/Jones/Butcher). */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31) - 1;
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month, day);
}

function listedHoliday(date: Date): HolidayKey | null {
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();

  if (month === 0 && day === 1) return 'newYear';
  if (month === 1 && day === nthMonday(year, 1, 3)) return 'familyDay';
  // The Monday before May 25
  if (month === 4 && date.getDay() === MONDAY && day >= 18 && day <= 24) return 'victoriaDay';
  if (month === 6 && day === 1) return 'canadaDay';
  if (month === 7 && day === nthMonday(year, 7, 1)) return 'civicHoliday';
  if (month === 8 && day === nthMonday(year, 8, 1)) return 'labourDay';
  if (month === 9 && day === nthMonday(year, 9, 2)) return 'thanksgiving';
  if (month === 10 && day === 11) return 'remembranceDay';
  if (month === 11 && day === 25) return 'christmas';
  if (month === 11 && day === 26) return 'boxingDay';

  if (month === 2 || month === 3) {
    const easter = easterSunday(year);
    const at = (offset: number) => {
      const d = new Date(easter);
      d.setDate(d.getDate() + offset);
      return d.getMonth() === month && d.getDate() === day;
    };
    if (at(-2)) return 'goodFriday';
    if (at(1)) return 'easterMonday';
  }
  return null;
}

/** The by-law holiday falling on (or carried over to) this local date, if any. */
export function ottawaHoliday(date: Date): HolidayKey | null {
  const today = listedHoliday(date);
  if (today) return today;
  if (date.getDay() !== MONDAY) return null;
  const sunday = new Date(date);
  sunday.setDate(sunday.getDate() - 1);
  const carried = listedHoliday(sunday);
  return carried && carried !== 'remembranceDay' ? carried : null;
}
