import { ParkingSpot } from '../types';
import { ottawaHoliday } from './holidays';
import { MeterStatus, meterStatus, parseMeterHours } from './meters';
import { haversineMeters } from './geo';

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
const OTTAWA_LIMIT_START_HOUR = 7;
const OTTAWA_LIMIT_END_HOUR = 19;

function atHour(day: Date, hour: number): Date {
  const d = new Date(day);
  d.setHours(hour, 0, 0, 0);
  return d;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

/** Parse limits like "Max 2 hours", "30 min", "0.5 h", "1 h 30" or "1.5 hours" into minutes. */
export function parseMaxstayMinutes(restrictions: string | null | undefined): number | null {
  if (!restrictions) return null;
  const s = restrictions.toLowerCase().replace(',', '.');
  const hours = s.match(/(\d+(?:\.\d+)?|\.\d+)\s*h/);
  if (hours) {
    const extra = s.slice(hours.index! + hours[0].length).match(/^[a-z.]*\s*(\d{1,2})(?:\s*m|\s*$)/);
    return Math.round(parseFloat(hours[1]) * 60) + (extra ? parseInt(extra[1], 10) : 0);
  }
  const minutes = s.match(/(\d+)\s*m(?:in|$|\b)/);
  return minutes ? parseInt(minutes[1], 10) : null;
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
export function ottawaDefaultLeaveBy(start: Date): Date {
  for (let offset = 0; offset < 3; offset++) {
    const day = addDays(start, offset);
    const windowStart = atHour(day, OTTAWA_LIMIT_START_HOUR);
    const windowEnd = atHour(day, OTTAWA_LIMIT_END_HOUR);
    const from = start > windowStart ? start : windowStart;
    if (from >= windowEnd) continue;
    const deadline = addMinutes(from, ottawaLimitMinutes(day));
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

/** Dec 1 00:00 until Apr 1 00:00. */
export function isGatineauWinter(t: Date): boolean {
  const m = t.getMonth();
  return m === 11 || m <= 2;
}

function gatineauBanWindow(day: Date): { start: Date; end: Date } {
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
function ottawaBanEffect(now: Date, context: RuleContext): { verdict?: RuleVerdict; deadline?: Date } {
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

function earliest(dates: Date[]): Date | null {
  if (dates.length === 0) return null;
  return dates.reduce((a, b) => (b < a ? b : a));
}

export function evaluateSpot(
  spot: Pick<ParkingSpot, 'type' | 'city' | 'timeRestrictions' | 'feeUnknown' | 'seasonalBan'>,
  now: Date = new Date(),
  context: RuleContext = {},
): RuleVerdict {
  const notes: RuleNote[] = [];
  const deadlines: Date[] = [];
  const isStreet = spot.type === 'street';

  if (isStreet && spot.city === 'Gatineau') {
    const ban = gatineauBanAt(now);
    if (ban) {
      return {
        level: 'banned',
        leaveBy: null,
        allowedFrom: ban.end,
        notes: [{ key: 'rules.gatineauNightBan' }],
      };
    }
    const nextBan = nextGatineauBan(now);
    if (nextBan) {
      deadlines.push(nextBan);
      notes.push({ key: 'rules.gatineauNightBanSoon' });
    }
  }

  if (isStreet && spot.city === 'Ottawa') {
    const { verdict, deadline } = ottawaBanEffect(now, context);
    if (verdict) return verdict;
    if (deadline) {
      deadlines.push(deadline);
      notes.push({ key: 'rules.ottawaBanSoon' });
    }
  }

  const posted = parseMaxstayMinutes(spot.timeRestrictions);
  if (posted !== null && posted > 0) {
    deadlines.push(addMinutes(now, posted));
    notes.push({ key: 'rules.posted', params: { limit: spot.timeRestrictions ?? '' } });
  } else if (isStreet && spot.city === 'Ottawa') {
    deadlines.push(ottawaDefaultLeaveBy(now));
    notes.push({ key: ottawaHoliday(now) ? 'rules.ottawaHoliday' : 'rules.ottawaDefault' });
  }

  let unclear = false;
  if (isStreet && spot.city === 'Ottawa' && context.ottawaBanLikely && !context.ottawaBan && isOttawaBanSeason(now)) {
    notes.push({ key: 'rules.ottawaSnowBan' });
    // Without the City's notices, a ban may already be running
    if (context.ottawaBan === undefined) unclear = true;
  }
  if (spot.seasonalBan && (isOttawaBanSeason(now) || isGatineauWinter(now))) {
    notes.push({ key: 'rules.seasonalBan' });
    unclear = true;
  }
  if (spot.feeUnknown) {
    notes.push({ key: 'rules.feeUnknown' });
    unclear = true;
  }

  const leaveBy = earliest(deadlines);
  const level: RuleLevel = unclear ? 'unclear' : leaveBy ? 'limited' : 'ok';
  return { level, leaveBy, allowedFrom: null, notes };
}

/** Minutes a car parked now may stay; Infinity when no limit is known. */
export function allowedStayMinutes(verdict: RuleVerdict, now: Date = new Date()): number {
  if (verdict.level === 'banned') return 0;
  if (!verdict.leaveBy) return Infinity;
  return Math.max(0, Math.floor((verdict.leaveBy.getTime() - now.getTime()) / 60_000));
}

// ─── "Stay for X hours" search ────────────────────────────────────────────────

export interface StayCandidate {
  spot: ParkingSpot;
  distanceMeters: number;
  walkMinutes: number;
  allowedMinutes: number;
  confirmed: boolean;
}

const WALK_METERS_PER_MINUTE = 80;
export const STAY_SEARCH_RADIUS_METERS = 1500;

/**
 * Spots where a car parked now can stay at least `stayMinutes`. Spots with a
 * confirmed fee status come first, so a guess is only offered when nothing
 * certain is nearby.
 */
export function findSpotsForStay(
  spots: ParkingSpot[],
  origin: { latitude: number; longitude: number },
  stayMinutes: number,
  now: Date = new Date(),
  limit = 5,
  radiusMeters = STAY_SEARCH_RADIUS_METERS,
): StayCandidate[] {
  const candidates: StayCandidate[] = [];
  for (const spot of spots) {
    if (spot.occupied) continue;
    const verdict = spot.rule ?? evaluateSpot(spot, now);
    const allowedMinutes = allowedStayMinutes(verdict, now);
    if (allowedMinutes < stayMinutes) continue;
    const distanceMeters = haversineMeters(origin.latitude, origin.longitude, spot.lat, spot.lng);
    if (distanceMeters > radiusMeters) continue;
    candidates.push({
      spot,
      distanceMeters,
      walkMinutes: Math.max(1, Math.round(distanceMeters / WALK_METERS_PER_MINUTE)),
      allowedMinutes,
      confirmed: verdict.level !== 'unclear',
    });
  }
  return candidates
    .sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || a.distanceMeters - b.distanceMeters)
    .slice(0, limit);
}

// ─── Street lines ─────────────────────────────────────────────────────────────

/** The `n` closest pins that are free right now and that nobody has taken. */
export function nearestFreeSpots(
  spots: ParkingSpot[],
  lat: number,
  lng: number,
  n = 3,
  excludeId?: string,
): ParkingSpot[] {
  return spots
    .filter(s => !s.occupied && (!s.rule || isFree(s.rule)) && s.id !== excludeId)
    .map(s => ({ spot: s, dist: haversineMeters(lat, lng, s.lat, s.lng) }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, n)
    .map(x => x.spot);
}

/** Properties carried by a street line in the dataset (see scripts/build-dataset.ts). */
export interface StreetProps {
  kind?: unknown;
  city?: unknown;
  /** Who says so: 'default' when it is only the city's rule for unsigned streets */
  basis?: unknown;
  /** Posted limit mapped in OpenStreetMap, e.g. "2 h" */
  maxstay?: unknown;
  /** Paid blocks: longest stay in hours, and when the meters run (see meters.ts) */
  maxStayHours?: unknown;
  meter?: unknown;
  /** Paid blocks: 5 = Monday to Friday, 6 = also Saturday, 7 = every day */
  daysInEffect?: unknown;
  /** Permit zone name: signs there usually limit visitors to 1 to 3 h by day */
  permit?: unknown;
  /** 1 on the commercial streets where parking stays allowed during a winter ban */
  banExempt?: unknown;
}

export interface StreetVerdict extends RuleVerdict {
  /** Paid blocks with known hours: what the meters are doing now */
  meter?: MeterStatus;
}

/** For blocks whose meter hours are unknown: is this a day they charge at all? */
function chargesOn(daysInEffect: unknown, day: Date): boolean {
  const days = Number(daysInEffect);
  const dow = day.getDay();
  if (dow === 0) return !(days === 5 || days === 6);
  return !(dow === 6 && days === 5);
}

/** No meter hour in Ottawa starts before this. */
const FIRST_METER_HOUR = 7;

function paidVerdict(props: StreetProps, now: Date): StreetVerdict {
  const maxHours = parseFloat(String(props.maxStayHours ?? ''));
  const maxStay = Number.isFinite(maxHours) && maxHours > 0 ? addMinutes(now, maxHours * 60) : null;
  const hours = parseMeterHours(props.meter);
  if (!hours) {
    if (!chargesOn(props.daysInEffect, now)) {
      const deadlines = [ottawaDefaultLeaveBy(now)];
      const tomorrow = addDays(now, 1);
      if (chargesOn(props.daysInEffect, tomorrow)) deadlines.push(atHour(tomorrow, FIRST_METER_HOUR));
      return { level: 'limited', leaveBy: earliest(deadlines), allowedFrom: null, notes: [{ key: 'rules.meterNotToday' }] };
    }
    return { level: 'pay', leaveBy: maxStay, allowedFrom: null, notes: [{ key: 'rules.meterUnknown' }] };
  }

  const meter = meterStatus(hours, now);
  if (meter.phase === 'peak') {
    return { level: 'unclear', leaveBy: null, allowedFrom: meter.until, notes: [{ key: 'rules.rushHour' }], meter };
  }
  if (meter.phase === 'free') {
    const deadlines = [ottawaDefaultLeaveBy(now), ...(meter.until ? [meter.until] : [])];
    return { level: 'limited', leaveBy: earliest(deadlines), allowedFrom: null, notes: [{ key: 'rules.meterOff' }], meter };
  }

  // Paying now. If the meters stop before the maximum stay runs out, the car
  // may remain for free until they start again or the by-law limit is reached.
  const stops = meter.until;
  let leaveBy = maxStay;
  if (stops && meter.next === 'free' && (!maxStay || stops <= maxStay)) {
    const restart = meterStatus(hours, stops).until;
    leaveBy = earliest([ottawaDefaultLeaveBy(now), ...(restart ? [restart] : [])]);
  } else if (stops && meter.next === 'peak') {
    leaveBy = earliest([stops, ...(maxStay ? [maxStay] : [])]);
  }
  return { level: 'pay', leaveBy, allowedFrom: null, notes: [{ key: 'rules.meterOn' }], meter };
}

/** What a driver may do on this line right now. */
export function streetVerdict(
  props: StreetProps,
  now: Date = new Date(),
  context: RuleContext = {},
): StreetVerdict {
  const city = props.city === 'Gatineau' ? 'Gatineau' : 'Ottawa';
  const exempt = Number(props.banExempt) === 1;
  const ctx: RuleContext = exempt ? {} : context;

  if (props.kind === 'noParking') return { level: 'banned', leaveBy: null, allowedFrom: null, notes: [] };
  if (props.kind === 'permitOnly') {
    return { level: 'banned', leaveBy: null, allowedFrom: null, notes: [{ key: 'rules.permitOnly' }] };
  }
  if (props.kind === 'unknown') return { level: 'unclear', leaveBy: null, allowedFrom: null, notes: [] };
  if (props.kind === 'paid' || props.kind === 'free15') {
    // City meters and 15-minute bays exist only in Ottawa
    const ban = ottawaBanEffect(now, ctx);
    if (ban.verdict) return ban.verdict;
    const verdict: StreetVerdict = props.kind === 'paid'
      ? paidVerdict(props, now)
      : { level: 'limited', leaveBy: addMinutes(now, 15), allowedFrom: null, notes: [{ key: 'rules.free15' }] };
    if (ban.deadline && (!verdict.leaveBy || ban.deadline < verdict.leaveBy)) {
      return { ...verdict, leaveBy: ban.deadline, notes: [{ key: 'rules.ottawaBanSoon' }, ...verdict.notes] };
    }
    return verdict;
  }

  const maxstay = typeof props.maxstay === 'string' ? props.maxstay : null;
  const verdict = evaluateSpot(
    { type: 'street', city, timeRestrictions: maxstay, feeUnknown: false, seasonalBan: false },
    now,
    ctx,
  );
  if (props.permit && !maxstay && verdict.level !== 'banned') {
    return { ...verdict, notes: [{ key: 'rules.permitZone' }, ...verdict.notes] };
  }
  return verdict;
}

export function isFree(verdict: RuleVerdict): boolean {
  return verdict.level === 'ok' || verdict.level === 'limited';
}

const PARKING_KINDS = new Set<unknown>(['street', 'permit', 'free15', 'paid']);

/** Can a car be left here for free right now (within the time limit)? */
export function isFreeNow(props: StreetProps, now: Date, context: RuleContext = {}): boolean {
  return PARKING_KINDS.has(props.kind) && isFree(streetVerdict(props, now, context));
}

/** True when a sign nobody has recorded may set another limit than the one we know. */
export function restsOnDefault(props: StreetProps): boolean {
  return props.basis === 'default' || props.kind === 'permit' || !!props.permit || props.kind === 'paid';
}

/**
 * Lines that share these properties share a verdict, so callers can work it out
 * once per distinct rule instead of once per line.
 */
export function ruleKey(props: StreetProps): string {
  return [
    props.kind, props.city, props.basis, props.maxstay, props.maxStayHours, props.meter,
    props.daysInEffect, props.permit ? 1 : 0, props.banExempt,
  ].map(value => value ?? '').join('|');
}
