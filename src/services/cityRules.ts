import { ottawaHoliday } from './holidays';

/**
 * City-wide parking rules that apply even where no sign is posted.
 *
 * Ottawa, Traffic and Parking By-law 2017-301:
 *   s.16(2) max 3 h between 7:00 and 19:00 Mon–Fri, 6 h on Saturdays and
 *   holidays (Sundays count as holidays, see holidays.ts).
 *   s.16(3) a car that leaves may not park within 300 m for an hour.
 *   s.16(6)-(9) winter bans Nov 15 – Apr 1 apply once the City declares one
 *   (see ottawaBan.ts), except on the commercial streets it exempts.
 * Gatineau, Règlement 300-2006 art. 5:
 *   Dec 1 – Apr 1 no street parking Mon–Fri 0:00–6:00 and Sat–Sun 3:00–6:00
 *   without a winter permit. Permits are not modelled.
 *
 * All times use the device clock, which is assumed to be on Eastern time.
 */

/** `pay`: allowed, at a running meter. `unclear`: only the signs can say. */
export type RuleLevel = 'ok' | 'limited' | 'pay' | 'banned' | 'unclear';

export interface RuleNote {
  key: string;
  params?: Record<string, string | number>;
}

export interface RuleVerdict {
  level: RuleLevel;
  /** Latest time a car parked now may stay. Null when no limit is known. */
  leaveBy: Date | null;
  /** While banned, when parking is allowed again. */
  allowedFrom: Date | null;
  notes: RuleNote[];
}

export interface RuleContext {
  /** Snow forecast is heavy enough that Ottawa may declare a parking ban. */
  ottawaBanLikely?: boolean;
  /**
   * A ban the City has declared, whether running or still to come. Null when its
   * notices say there is none, undefined when they couldn't be read.
   */
  ottawaBan?: { start: Date; end: Date | null } | null;
}

export const OTTAWA_WEEKDAY_LIMIT_MINUTES = 3 * 60;
export const OTTAWA_WEEKEND_LIMIT_MINUTES = 6 * 60;
export const OTTAWA_LIMIT_START_HOUR = 7;
export const OTTAWA_LIMIT_END_HOUR = 19;

export function atHour(day: Date, hour: number): Date {
  const d = new Date(day);
  d.setHours(hour, 0, 0, 0);
  return d;
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

/** Minutes the unsigned-street limit allows on this day. */
export function ottawaLimitMinutes(day: Date): number {
  const dow = day.getDay();
  return dow === 0 || dow === 6 || ottawaHoliday(day)
    ? OTTAWA_WEEKEND_LIMIT_MINUTES
    : OTTAWA_WEEKDAY_LIMIT_MINUTES;
}

/**
 * When a car parked at `start` on an unsigned Ottawa street must move. Each
 * day's 7:00–19:00 window is counted on its own, so parking at 17:00 on a
 * weekday runs into the next morning's window.
 */
export function ottawaDefaultLeaveBy(start: Date, limitMinutes = ottawaLimitMinutes): Date {
  for (let offset = 0; offset < 3; offset++) {
    const day = addDays(start, offset);
    const windowStart = atHour(day, OTTAWA_LIMIT_START_HOUR);
    const windowEnd = atHour(day, OTTAWA_LIMIT_END_HOUR);
    const from = start > windowStart ? start : windowStart;
    if (from >= windowEnd) continue;
    const deadline = addMinutes(from, limitMinutes(day));
    if (deadline <= windowEnd) return deadline;
  }
  // Every window is longer than its limit, so the loop always returns.
  return addMinutes(start, OTTAWA_WEEKDAY_LIMIT_MINUTES);
}

/** Nov 15 – Apr 1 inclusive. */
export function isOttawaBanSeason(t: Date): boolean {
  const m = t.getMonth();
  const d = t.getDate();
  return (m === 10 && d >= 15) || m === 11 || m <= 2 || (m === 3 && d === 1);
}

/**
 * Dec 1 00:00 until Apr 1 00:00: the usual season. The City can start it later or end it
 * earlier (in December 2026 it postponed the start). We keep the usual dates: the careful side.
 */
export function isGatineauWinter(t: Date): boolean {
  const m = t.getMonth();
  return m === 11 || m <= 2;
}

export function gatineauBanWindow(day: Date): { start: Date; end: Date } {
  const dow = day.getDay();
  const startHour = dow === 0 || dow === 6 ? 3 : 0;
  return { start: atHour(day, startHour), end: atHour(day, 6) };
}

/** The overnight ban window containing `t`, if any. */
export function gatineauBanAt(t: Date): { start: Date; end: Date } | null {
  if (!isGatineauWinter(t)) return null;
  const window = gatineauBanWindow(t);
  return t >= window.start && t < window.end ? window : null;
}

/** Start of the next overnight ban after `t`, or null if the season ends first. */
export function nextGatineauBan(t: Date): Date | null {
  for (let offset = 0; offset < 3; offset++) {
    const { start } = gatineauBanWindow(addDays(t, offset));
    if (start > t) return isGatineauWinter(start) ? start : null;
  }
  return null;
}

/**
 * A declared Ottawa ban as it affects a car parked now: a verdict when the ban
 * is running, a deadline when it is still to come.
 */
export function ottawaBanEffect(now: Date, context: RuleContext): { verdict?: RuleVerdict; deadline?: Date } {
  const ban = context.ottawaBan;
  if (!ban) return {};
  if (now < ban.start) return { deadline: ban.start };
  return {
    verdict: {
      level: 'banned',
      leaveBy: null,
      // Past its planned end, only the City's notice reopens the streets
      allowedFrom: ban.end && ban.end > now ? ban.end : null,
      notes: [{ key: 'rules.ottawaBanActive' }],
    },
  };
}

export function earliest(dates: Date[]): Date | null {
  if (dates.length === 0) return null;
  return dates.reduce((a, b) => (b < a ? b : a));
}
