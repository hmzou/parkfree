/**
 * When a paid block's meters run, from the City's own machine data.
 *
 * The dataset stores hours as "weekday|saturday|sunday", each a comma-separated
 * list of minute ranges: "510-1050|600-1050|" is Mon–Fri 8:30–17:30,
 * Sat 10:00–17:30, nothing on Sunday.
 *
 * A meter that is off does not always mean free parking. Blocks whose weekday
 * hours start late (9:00 or 9:30) or stop mid-afternoon (15:00 or 15:30) do so
 * because rush-hour no-stopping signs take over, so those gaps are reported as
 * `peak` and never as free.
 *
 * The City states that parking regulations apply on statutory holidays, so
 * holidays get no special treatment here.
 */
export type MeterPhase = 'paying' | 'free' | 'peak';

type Range = [start: number, end: number];

export interface MeterHours {
  weekday: Range[];
  saturday: Range[];
  sunday: Range[];
}

export interface MeterStatus {
  phase: MeterPhase;
  /** When this phase ends; null when it never does */
  until: Date | null;
  /** The phase after that */
  next: MeterPhase | null;
}

/** Ordinary meters start by 8:30; a later start leaves room for a morning rush-hour rule. */
const ORDINARY_START = 8 * 60 + 30;
const MORNING_PEAK_START = 7 * 60;
/** Ordinary meters run to 17:30; one that stops earlier makes way for the evening rush. */
const ORDINARY_END = 17 * 60 + 30;
/** The latest any metered block's evening rush-hour rule ends (some resume paying at 18:00). */
const EVENING_PEAK_END = 18 * 60;
const DAY = 24 * 60;

function parseRanges(part: string): Range[] | null {
  if (part === '') return [];
  const ranges: Range[] = [];
  for (const piece of part.split(',')) {
    const match = /^(\d{1,4})-(\d{1,4})$/.exec(piece);
    if (!match) return null;
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (start >= end || end > DAY || (ranges.length > 0 && start < ranges[ranges.length - 1][1])) return null;
    ranges.push([start, end]);
  }
  return ranges;
}

const cache = new Map<string, MeterHours | null>();

export function parseMeterHours(value: unknown): MeterHours | null {
  if (typeof value !== 'string' || value === '') return null;
  const known = cache.get(value);
  if (known !== undefined) return known;
  const parts = value.split('|').map(parseRanges);
  const hours = parts.length === 3 && parts.every(p => p !== null) && parts.some(p => p!.length > 0)
    ? { weekday: parts[0]!, saturday: parts[1]!, sunday: parts[2]! }
    : null;
  cache.set(value, hours);
  return hours;
}

/** One day as consecutive [end, phase] pieces covering 0:00 to 24:00. */
function dayPhases(hours: MeterHours, day: Date): Array<[end: number, phase: MeterPhase]> {
  const dow = day.getDay();
  const weekday = dow >= 1 && dow <= 5;
  const paying = weekday ? hours.weekday : dow === 6 ? hours.saturday : hours.sunday;
  const pieces: Array<[number, MeterPhase]> = [];
  const push = (end: number, phase: MeterPhase) => {
    const last = pieces[pieces.length - 1];
    if (end <= (last?.[0] ?? 0)) return;
    if (last && last[1] === phase) last[0] = end;
    else pieces.push([end, phase]);
  };

  paying.forEach(([start, end], i) => {
    const previousEnd = i === 0 ? 0 : paying[i - 1][1];
    if (i > 0) {
      // Paying stops and starts again on the same day only around a rush hour
      push(start, 'peak');
    } else if (weekday && start > ORDINARY_START) {
      push(MORNING_PEAK_START, 'free');
      push(start, 'peak');
    } else if (start > previousEnd) {
      push(start, 'free');
    }
    push(end, 'paying');
  });

  const lastEnd = paying.length > 0 ? paying[paying.length - 1][1] : 0;
  if (weekday && lastEnd > 0 && lastEnd < ORDINARY_END) push(EVENING_PEAK_END, 'peak');
  push(DAY, 'free');
  return pieces;
}

function atMinute(day: Date, minute: number): Date {
  const d = new Date(day);
  d.setHours(0, minute, 0, 0);
  return d;
}

export function meterStatus(hours: MeterHours, now: Date): MeterStatus {
  let phase: MeterPhase | null = null;
  // Eight days cover a full week from any starting moment
  for (let offset = 0; offset < 8; offset++) {
    const day = new Date(now);
    day.setDate(day.getDate() + offset);
    let start = 0;
    for (const [end, piece] of dayPhases(hours, day)) {
      const startsAt = atMinute(day, start);
      start = end;
      if (phase === null) {
        if (now < atMinute(day, end)) phase = piece;
      } else if (piece !== phase) {
        return { phase, until: startsAt, next: piece };
      }
    }
  }
  return { phase: phase ?? 'free', until: null, next: null };
}
