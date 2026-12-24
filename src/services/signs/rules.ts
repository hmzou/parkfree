import {
  addDays,
  atHour,
  gatineauBanWindow,
  isGatineauWinter,
  isOttawaBanSeason,
  OTTAWA_LIMIT_END_HOUR,
  OTTAWA_LIMIT_START_HOUR,
  ottawaLimitMinutes,
  RuleContext,
  RuleNote,
  RuleVerdict,
} from '../cityRules';
import { ottawaHoliday } from '../holidays';
import { DAY_MINUTES, EVERY_DAY, SignAction, SignPlate, SignTimes } from './plate';

/**
 * What the plates on a post mean for a car parked right now, together with the
 * city-wide rules: those fill the hours no plate covers, and winter bans apply
 * whatever the sign says.
 */

/** Long enough to meet every weekly rule at least once. */
const HORIZON_DAYS = 8;

const STRICTNESS: Record<SignAction, number> = { noStopping: 3, noStanding: 2, noParking: 1, parking: 0 };

/** A stretch of time in milliseconds, end excluded */
interface Window { from: number; to: number }

function atMinute(day: Date, minute: number): number {
  const d = new Date(day);
  d.setHours(0, minute, 0, 0);
  return d.getTime();
}

function startsOn(plate: SignPlate, times: SignTimes, day: Date): boolean {
  const weekday = day.getDay();
  const month = day.getMonth() + 1;
  if (!times.days.includes(weekday)) return false;
  // School calendars differ, so every weekday from September to June counts
  if (plate.schoolDays && (weekday === 0 || weekday === 6 || month === 7 || month === 8)) return false;
  if (!plate.season) return true;
  const [from, to] = plate.season;
  const date = month * 100 + day.getDate();
  return from <= to ? date >= from && date <= to : date >= from || date <= to;
}

/** Joins windows that touch, so a rule for every day is one long window. */
function merge(windows: Window[]): Window[] {
  const merged: Window[] = [];
  for (const window of windows.sort((a, b) => a.from - b.from)) {
    const last = merged[merged.length - 1];
    if (last && window.from <= last.to) last.to = Math.max(last.to, window.to);
    else merged.push({ ...window });
  }
  return merged;
}

/** The days around `now`, yesterday included: its overnight rules may still run. */
function daysAround(now: Date): Date[] {
  const today = atHour(now, 0);
  return Array.from({ length: HORIZON_DAYS + 2 }, (_, i) => addDays(today, i - 1));
}

function plateWindows(plate: SignPlate, now: Date): Window[] {
  const allTimes = plate.times.length > 0 ? plate.times : [{ days: EVERY_DAY, hours: [] }];
  return merge(daysAround(now).flatMap(day => (
    allTimes.filter(times => startsOn(plate, times, day)).flatMap(({ hours }) => (
      (hours.length > 0 ? hours : [[0, DAY_MINUTES]]).map(([start, end]) => ({
        from: atMinute(day, start), to: atMinute(day, end),
      }))
    ))
  )));
}

function cityBans(city: string, now: Date, { ottawaBan }: RuleContext): Window[] {
  if (city === 'Gatineau') {
    return daysAround(now)
      .map(day => gatineauBanWindow(day))
      .filter(({ start }) => isGatineauWinter(start))
      .map(({ start, end }) => ({ from: start.getTime(), to: end.getTime() }));
  }
  if (!ottawaBan) return [];
  // Past its planned end, only the City's notice reopens the streets
  const { start, end } = ottawaBan;
  return [{ from: start.getTime(), to: end && end > now ? end.getTime() : Infinity }];
}

/** Ottawa's limit for hours no sign covers. Each day counts on its own. */
function cityLimits(city: string, now: Date): (Window & { minutes: number })[] {
  if (city !== 'Ottawa') return [];
  return daysAround(now).map(day => ({
    from: atHour(day, OTTAWA_LIMIT_START_HOUR).getTime(),
    to: atHour(day, OTTAWA_LIMIT_END_HOUR).getTime(),
    minutes: ottawaLimitMinutes(day),
  }));
}

function running<T extends Window>(windows: T[], time: number): T | undefined {
  return windows.find(({ from, to }) => from <= time && time < to);
}

export function signVerdict(
  plates: SignPlate[],
  city: string,
  now: Date = new Date(),
  context: RuleContext = {},
): RuleVerdict {
  const start = now.getTime();
  const horizon = addDays(atHour(now, 0), HORIZON_DAYS).getTime();
  const posted = plates.map(plate => ({ plate, windows: plateWindows(plate, now) }));
  const bans = cityBans(city, now, context);
  const defaults = cityLimits(city, now);

  // Between two edges nothing changes
  const edges = [...new Set([...posted.flatMap(p => p.windows), ...bans, ...defaults].flatMap(w => [w.from, w.to]))]
    .filter(time => time > start && time < horizon)
    .sort((a, b) => a - b);

  const inForce = (time: number) => posted.filter(({ windows }) => running(windows, time)).map(({ plate }) => plate);
  const forbidding = (time: number) => inForce(time)
    .filter(plate => plate.action !== 'parking')
    .sort((a, b) => STRICTNESS[b.action] - STRICTNESS[a.action]);
  const isBlocked = (time: number) => !!running(bans, time) || forbidding(time).length > 0;
  const isPaid = (time: number) => inForce(time).some(plate => plate.paid);

  if (isBlocked(start)) {
    const open = edges.find(time => !isBlocked(time));
    const notes: RuleNote[] = running(bans, start)
      ? [{ key: city === 'Gatineau' ? 'rules.gatineauNightBan' : 'rules.ottawaBanActive' }]
      : (forbidding(start)[0]?.except ?? []).map(group => ({ key: `sign.except.${group}` }));
    return { level: 'banned', leaveBy: null, allowedFrom: open === undefined ? null : new Date(open), notes };
  }

  /** The limits that count at this moment. The city's own only fills in for a missing sign. */
  const limitsAt = (time: number): { key: string; ms: number }[] => {
    const allowing = posted.filter(({ plate, windows }) => plate.action === 'parking' && running(windows, time));
    if (allowing.length > 0) {
      return allowing
        .filter(({ plate }) => plate.limit !== null)
        .map(({ plate }) => ({ key: `sign${plates.indexOf(plate)}`, ms: plate.limit! * 60_000 }));
    }
    const byLaw = running(defaults, time);
    return byLaw ? [{ key: `city${byLaw.from}`, ms: byLaw.minutes * 60_000 }] : [];
  };

  // Follow the parked car from edge to edge until something makes it leave
  const parked = new Map<string, number>();
  let leaveBy: number | null = null;
  let reason: 'city' | 'sign' | 'ban' = 'sign';
  let time = start;
  for (const next of [...edges, horizon]) {
    const limits = limitsAt(time);
    const stillCounting = new Set(limits.map(limit => limit.key));
    [...parked.keys()].filter(key => !stillCounting.has(key)).forEach(key => parked.delete(key));
    for (const { key, ms } of limits) {
      const before = parked.get(key) ?? 0;
      const runsOut = time + ms - before;
      if (runsOut <= next && (leaveBy === null || runsOut < leaveBy)) {
        leaveBy = runsOut;
        reason = key.startsWith('city') ? 'city' : 'sign';
      }
      parked.set(key, before + next - time);
    }
    if (leaveBy !== null || next === horizon) break;
    // Meters that start again want a new payment, so the free time ends there
    if (isBlocked(next) || (isPaid(next) && !isPaid(time))) {
      leaveBy = next;
      reason = running(bans, next) ? 'ban' : 'sign';
      break;
    }
    time = next;
  }

  const notes: RuleNote[] = [];
  let unclear = false;
  if (city === 'Ottawa') {
    if (context.ottawaBan) notes.push({ key: 'rules.ottawaBanSoon' });
    if (reason === 'city') notes.push({ key: ottawaHoliday(now) ? 'rules.ottawaHoliday' : 'rules.ottawaDefault' });
    if (context.ottawaBanLikely && !context.ottawaBan && isOttawaBanSeason(now)) {
      notes.push({ key: 'rules.ottawaSnowBan' });
      // Without the City's notices, a ban may already be running
      unclear = context.ottawaBan === undefined;
    }
  } else if (reason === 'ban') {
    notes.push({ key: 'rules.gatineauNightBanSoon' });
  }

  const level = unclear ? 'unclear' : isPaid(start) ? 'pay' : leaveBy !== null ? 'limited' : 'ok';
  return { level, leaveBy: leaveBy === null ? null : new Date(leaveBy), allowedFrom: null, notes };
}
