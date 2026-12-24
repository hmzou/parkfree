/**
 * What one plate of a parking sign says, in a form the app can judge by the
 * clock (rules.ts), explain in either language (describe.ts) and store as a
 * short code in a public report.
 */
export type SignAction = 'noStopping' | 'noStanding' | 'noParking' | 'parking';

/** Whom a plate lets off. "Permit parking only" is stored as "no parking, except with a permit". */
export const GROUPS = [
  'permit', 'accessible', 'electric', 'delivery', 'dropOff', 'bus', 'taxi', 'carShare', 'motorcycle', 'other',
] as const;
export type Group = (typeof GROUPS)[number];

export interface SignTimes {
  /** Days of the week it starts on, 0 = Sunday */
  days: number[];
  /** Minutes after midnight; an end past 1440 runs into the next day. Empty = all day */
  hours: [start: number, end: number][];
}

export interface SignPlate {
  action: SignAction;
  /** Longest stay in minutes, for plates that allow parking */
  limit: number | null;
  paid: boolean;
  /** When it is in force. Empty = at all times */
  times: SignTimes[];
  /** First and last day of the year it is in force, as month × 100 + day */
  season: [from: number, to: number] | null;
  except: Group[];
  schoolDays: boolean;
  tow: boolean;
}

export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
export const DAY_MINUTES = 24 * 60;

const ACTION_CODE: Record<SignAction, string> = { noStopping: 'S', noStanding: 'T', noParking: 'N', parking: 'P' };
const ACTIONS = Object.fromEntries(
  Object.entries(ACTION_CODE).map(([action, code]) => [code, action]),
) as Record<string, SignAction>;

/** Longest code a report may carry. firestore.rules checks the same number. */
export const MAX_CODE_LENGTH = 300;

function encodePlate(plate: SignPlate): string {
  return [
    `${ACTION_CODE[plate.action]}${plate.limit ?? ''}${plate.paid ? '$' : ''}`,
    plate.times.map(({ days, hours }) => (
      `${days.join('')}:${hours.map(([start, end]) => `${start}-${end}`).join(',')}`
    )).join(';'),
    plate.season ? plate.season.join('-') : '',
    plate.except.join(','),
    `${plate.schoolDays ? 's' : ''}${plate.tow ? 't' : ''}`,
  ].join('|');
}

/** "N|2:510-690|401-1201||" is no parking on Tuesdays 8:30–11:30, April 1 to December 1. */
export function encodeSign(plates: SignPlate[]): string {
  return plates.map(encodePlate).join('/');
}

function isDate(value: number): boolean {
  const month = Math.floor(value / 100);
  const day = value % 100;
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

function decodeTimes(code: string): SignTimes[] | null {
  if (code === '') return [];
  const times: SignTimes[] = [];
  for (const part of code.split(';')) {
    const match = /^([0-6]{1,7}):([\d,-]*)$/.exec(part);
    if (!match) return null;
    const hours: [number, number][] = [];
    for (const range of match[2] === '' ? [] : match[2].split(',')) {
      const ends = /^(\d{1,4})-(\d{1,4})$/.exec(range);
      const start = Number(ends?.[1]);
      const end = Number(ends?.[2]);
      if (!ends || start >= DAY_MINUTES || end <= start || end - start > DAY_MINUTES) return null;
      hours.push([start, end]);
    }
    times.push({ days: [...new Set([...match[1]].map(Number))].sort(), hours });
  }
  return times;
}

function decodePlate(code: string): SignPlate | null {
  const fields = code.split('|');
  if (fields.length !== 5) return null;
  const [head, when, dates, groups, flags] = fields;
  const kind = /^([NSTP])(\d{1,4})?(\$)?$/.exec(head);
  const times = decodeTimes(when);
  const season = dates === '' ? null : /^(\d{3,4})-(\d{3,4})$/.exec(dates)?.slice(1).map(Number);
  const except = groups === '' ? [] : groups.split(',');
  if (!kind || !times || season === undefined || (season && !season.every(isDate))) return null;
  if (!except.every(group => (GROUPS as readonly string[]).includes(group)) || !/^s?t?$/.test(flags)) return null;
  return {
    action: ACTIONS[kind[1]],
    limit: kind[2] ? Number(kind[2]) : null,
    paid: !!kind[3],
    times,
    season: season as [number, number] | null,
    except: except as Group[],
    schoolDays: flags.includes('s'),
    tow: flags.includes('t'),
  };
}

const decoded = new Map<string, SignPlate[] | null>();

/** Null for anything this version doesn't fully understand: never guess what a sign says. */
export function decodeSign(code: unknown): SignPlate[] | null {
  if (typeof code !== 'string' || code === '' || code.length > MAX_CODE_LENGTH) return null;
  const known = decoded.get(code);
  if (known !== undefined) return known;
  const plates = code.split('/').map(decodePlate);
  const result = plates.every((plate): plate is SignPlate => plate !== null) ? plates : null;
  decoded.set(code, result);
  return result;
}

/** A plate with nothing on it but its symbol. */
export function blankPlate(action: SignAction): SignPlate {
  return { action, limit: null, paid: false, times: [], season: null, except: [], schoolDays: false, tow: false };
}
