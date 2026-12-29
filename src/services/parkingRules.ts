import { ParkingSpot } from '../types';
import {
  addDays,
  addMinutes,
  atHour,
  earliest,
  gatineauBanAt,
  isGatineauWinter,
  isOttawaBanSeason,
  nextGatineauBan,
  ottawaBanEffect,
  ottawaDefaultLeaveBy,
  RuleContext,
  RuleLevel,
  RuleNote,
  RuleVerdict,
} from './cityRules';
import { haversineMeters } from './geo';
import { ottawaHoliday } from './holidays';
import { MeterStatus, meterStatus, parseMeterHours } from './meters';
import { parsePlate } from './signs/parse';
import { decodeSign, SignPlate } from './signs/plate';
import { signVerdict } from './signs/rules';

/** What a driver may do at a pin or on a street line, on top of the city-wide rules. */

export type { RuleContext, RuleLevel, RuleNote, RuleVerdict } from './cityRules';

/** Parse limits like "Max 2 hours", "30 min", "0.5 h", "1 h 30", "1.5 hours" or "1 day" into minutes. */
export function parseMaxstayMinutes(restrictions: string | null | undefined): number | null {
  if (!restrictions) return null;
  const s = restrictions.toLowerCase().replace(',', '.');
  const days = s.match(/(\d+)\s*(?:day|jour)/);
  if (days) return parseInt(days[1], 10) * 24 * 60;
  const hours = s.match(/(\d+(?:\.\d+)?|\.\d+)\s*h/);
  if (hours) {
    const extra = s.slice(hours.index! + hours[0].length).match(/^[a-z.]*\s*(\d{1,2})(?:\s*m|\s*$)/);
    return Math.round(parseFloat(hours[1]) * 60) + (extra ? parseInt(extra[1], 10) : 0);
  }
  const minutes = s.match(/(\d+)\s*m(?:in|$|\b)/);
  return minutes ? parseInt(minutes[1], 10) : null;
}

/**
 * A limit written with its days or hours, like "2h Mon-Fri 8am-6pm": it counts
 * only then, just like the sign it was copied from.
 */
function timedLimit(restrictions: string | null): SignPlate | null {
  if (!restrictions) return null;
  const { action, actionFrom, doubts, unread, ...rest } = parsePlate(restrictions);
  if (action === null || actionFrom === 'letter' || doubts.length > 0 || unread.length > 0) return null;
  const timed = rest.times.length > 0 || rest.season !== null;
  return timed || action !== 'parking' ? { action, ...rest } : null;
}

type SpotRules = Pick<ParkingSpot, 'type' | 'city' | 'timeRestrictions' | 'feeUnknown' | 'seasonalBan'>;

export function evaluateSpot(spot: SpotRules, now: Date = new Date(), context: RuleContext = {}): RuleVerdict {
  const verdict = limitsAt(spot, now, context);
  if (verdict.level === 'banned') return verdict;
  const doubts: RuleNote[] = [];
  if (spot.seasonalBan && (isOttawaBanSeason(now) || isGatineauWinter(now))) doubts.push({ key: 'rules.seasonalBan' });
  if (spot.feeUnknown) doubts.push({ key: 'rules.feeUnknown' });
  return doubts.length === 0 ? verdict : { ...verdict, level: 'unclear', notes: [...verdict.notes, ...doubts] };
}

function limitsAt(spot: SpotRules, now: Date, context: RuleContext): RuleVerdict {
  const notes: RuleNote[] = [];
  const deadlines: Date[] = [];
  const isStreet = spot.type === 'street';

  const sign = timedLimit(spot.timeRestrictions);
  if (sign) {
    // A lot has its own rules: the city's are for the street
    const verdict = isStreet ? signVerdict([sign], spot.city, now, context) : signVerdict([sign], '', now);
    const posted = { key: 'rules.posted', params: { limit: spot.timeRestrictions ?? '' } };
    return { ...verdict, notes: [posted, ...verdict.notes] };
  }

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
  /** Who says so: 'default' when it is only the city's rule for unsigned streets, 'osm' for a mapped curb */
  basis?: unknown;
  /** Posted limit mapped in OpenStreetMap, e.g. "2 h" */
  maxstay?: unknown;
  /** Paid blocks: longest stay in hours, and when the meters run (see meters.ts) */
  maxStayHours?: unknown;
  meter?: unknown;
  /** Paid blocks: 5 = Monday to Friday, 6 = also Saturday, 7 = every day */
  daysInEffect?: unknown;
  /** Permit area where residents may stay longer: signs there usually limit visitors to 1 to 3 h by day */
  permit?: unknown;
  /** 1 on the commercial streets where parking stays allowed during a winter ban */
  banExempt?: unknown;
  /** What a photographed sign says (see signs/plate.ts) */
  sign?: unknown;
}

export interface StreetVerdict extends RuleVerdict {
  /** Paid blocks with known hours: what the meters are doing now */
  meter?: MeterStatus;
  /** Only the sign knows the limit. `leaveBy` is then a careful guess: never show it as the rule */
  limitOnSign?: boolean;
}

/** What to count on by day until somebody reads the sign in a permit area. */
const UNREAD_SIGN_MINUTES = 60;
/** The by-law's own limit is for streets without signs, and permit areas have them */
const UNSIGNED_NOTES = new Set(['rules.ottawaDefault', 'rules.ottawaHoliday']);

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
  if (props.kind === 'sign') {
    const plates = decodeSign(props.sign);
    if (plates) return signVerdict(plates, city, now, ctx);
  }
  if (props.kind === 'unknown' || props.kind === 'sign') {
    return { level: 'unclear', leaveBy: null, allowedFrom: null, notes: [] };
  }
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
    const careful = ottawaDefaultLeaveBy(now, () => UNREAD_SIGN_MINUTES);
    return {
      ...verdict,
      leaveBy: earliest([careful, ...(verdict.leaveBy ? [verdict.leaveBy] : [])]),
      limitOnSign: true,
      notes: [{ key: 'rules.permitZone' }, ...verdict.notes.filter(({ key }) => !UNSIGNED_NOTES.has(key))],
    };
  }
  return verdict;
}

export function isFree(verdict: RuleVerdict): boolean {
  return verdict.level === 'ok' || verdict.level === 'limited';
}

const PARKING_KINDS = new Set<unknown>(['street', 'free15', 'paid', 'sign']);

/** Can a car be left here for free right now (within the time limit)? */
export function isFreeNow(props: StreetProps, now: Date, context: RuleContext = {}): boolean {
  return PARKING_KINDS.has(props.kind) && isFree(streetVerdict(props, now, context));
}

/** True when a sign nobody has recorded may set another limit than the one we know. */
export function restsOnDefault(props: StreetProps): boolean {
  return props.basis === 'default' || !!props.permit || props.kind === 'paid';
}

/**
 * Lines that share these properties share a verdict, so callers can work it out
 * once per distinct rule instead of once per line.
 */
export function ruleKey(props: StreetProps): string {
  return [
    props.kind, props.city, props.basis, props.maxstay, props.maxStayHours, props.meter,
    props.daysInEffect, props.permit ? 1 : 0, props.banExempt, props.sign,
  ].map(value => value ?? '').join('|');
}
