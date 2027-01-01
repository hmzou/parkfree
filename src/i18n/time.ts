import { getLocale, t } from './index';

function intlLocale(): string {
  return getLocale() === 'fr' ? 'fr-CA' : 'en-CA';
}

/** A line on a small screen never breaks inside "18 h 33", "6:33 p.m." or "2 h 15 min" */
function unbroken(text: string): string {
  return text.replace(/\s/g, '\u00a0');
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

/** "7:30 a.m."; in French "7 h 30", and "7 h" on the hour, as on the signs. */
function clock(date: Date): string {
  if (getLocale() !== 'fr') return unbroken(date.toLocaleTimeString(intlLocale(), { hour: 'numeric', minute: '2-digit' }));
  const minutes = date.getMinutes();
  return unbroken(minutes === 0 ? `${date.getHours()} h` : `${date.getHours()} h ${String(minutes).padStart(2, '0')}`);
}

/** "3:00 p.m.", "midnight", "tomorrow 10:00 a.m." or "Sat 1:00 p.m." relative to `now`. */
export function formatWhen(date: Date, now: Date = new Date()): string {
  const time = clock(date);
  if (sameDay(date, now)) return time;
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (sameDay(date, tomorrow)) {
    // "Tomorrow 12:00 a.m." sounds like a whole day later than it is
    const isMidnight = date.getHours() === 0 && date.getMinutes() === 0;
    return isMidnight ? t('time.midnight') : t('time.tomorrowAt', { time });
  }
  const weekday = date.toLocaleDateString(intlLocale(), { weekday: 'short' });
  return `${weekday} ${time}`;
}

/** "45 min", "3 h" or "2 h 15 min". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return unbroken(t('time.minutes', { m }));
  if (m === 0) return unbroken(t('time.hours', { h }));
  return unbroken(t('time.hoursMinutes', { h, m }));
}

/** "7:30 a.m." from minutes after midnight; an end past midnight belongs to the next day. */
export function formatClock(minutes: number): string {
  if (minutes % 1440 === 0) return t('time.midnight');
  if (minutes === 720) return t('time.noon');
  return clock(new Date(2026, 0, 1, 0, minutes % 1440));
}

/** "April 1" from month × 100 + day */
export function formatDate(monthDay: number): string {
  // A leap year, so February 29 is a date
  const date = new Date(2028, Math.floor(monthDay / 100) - 1, monthDay % 100)
    .toLocaleDateString(intlLocale(), { month: 'long', day: 'numeric' });
  return getLocale() === 'fr' ? date.replace(/^1(?=\s)/, '1er') : date;
}

/** The same from a date: "January 7", or in French "7 janvier" */
export function formatDay(date: Date): string {
  return formatDate((date.getMonth() + 1) * 100 + date.getDate());
}

/** "January 7, 6:33 p.m.", or in French "7 janvier, 18 h 33" */
export function formatMoment(date: Date): string {
  return `${formatDay(date)}, ${clock(date)}`;
}

export function joinList(items: string[]): string {
  if (items.length < 2) return items[0] ?? '';
  return t('time.and', { first: items.slice(0, -1).join(', '), last: items[items.length - 1] });
}

/** "Mon to Fri", "Sat and Sun" or "every day" (0 = Sunday) */
export function formatDays(days: number[]): string {
  if (days.length === 7) return t('time.everyDay');
  // Monday first, so a weekend stays together. Jan 4, 2026 is a Sunday
  const name = (day: number) => new Date(2026, 0, 4 + day).toLocaleDateString(intlLocale(), { weekday: 'short' });
  const runs: number[][] = [];
  for (const day of [1, 2, 3, 4, 5, 6, 0].filter(d => days.includes(d))) {
    const last = runs[runs.length - 1];
    if (last && (last[last.length - 1] + 1) % 7 === day) last.push(day);
    else runs.push([day]);
  }
  return joinList(runs.flatMap(run => (
    run.length > 2 ? [t('time.dayRange', { first: name(run[0]), last: name(run[run.length - 1]) })] : run.map(name)
  )));
}
