/**
 * Gives each paid block its real meter hours. The City publishes them only on
 * the pay-and-display machines ("Monday to Friday ( 8:30am - 5:30pm )"), so the
 * machines are matched to the paid lines they serve. A block the machines
 * disagree about, or have nothing to say about, is left without hours and the
 * app tells the driver to check the machine.
 */
import { metresBetween, lineParts } from './geometry';

function minutes(text: string): number | null {
  const m = /(\d{1,2})(?::(\d\d))?\s*(am|pm)/i.exec(text);
  if (!m) return null;
  return ((Number(m[1]) % 12) + (/pm/i.test(m[3]) ? 12 : 0)) * 60 + Number(m[2] ?? 0);
}

const DAY_GROUPS = new RegExp(
  '(Monday[^(]*Friday[^(]*|Monday[^(]*Saturday[^(]*|Monday[^(]*Sunday[^(]*|Saturday[^(]*|Sunday[^(]*)'
  + '((?:\\([^)]*\\)[\\s,&+/and]*)+)',
  'gi',
);

/** A machine's rate description as "weekday|saturday|sunday" minute ranges (see src/services/meters.ts). */
export function parseMachineHours(description: string | null | undefined): string | null {
  if (!description) return null;
  let weekday: string | null = null;
  let saturday = '';
  let sunday = '';
  for (const [, days, groups] of description.matchAll(DAY_GROUPS)) {
    const ranges = [...groups.matchAll(/(\d{1,2}(?::\d\d)?\s*[ap]m)\s*(?:-|to|–)\s*(\d{1,2}(?::\d\d)?\s*[ap]m)/gi)]
      .map(r => [minutes(r[1]), minutes(r[2])]);
    if (ranges.length === 0 || ranges.some(([a, b]) => a === null || b === null || a >= b)) return null;
    const value = ranges.map(r => r.join('-')).join(',');
    if (/monday/i.test(days)) {
      weekday = value;
      if (/saturday|sunday/i.test(days)) saturday = value;
      if (/sunday/i.test(days)) sunday = value;
    } else if (/saturday/i.test(days)) {
      saturday = value;
      if (/sunday/i.test(days)) sunday = value;
    } else {
      sunday = value;
    }
  }
  return weekday === null ? null : `${weekday}|${saturday}|${sunday}`;
}

export interface Machine {
  point: number[];
  /** First letters of the road, from its block-face code ("GEORG_S_SUSSE-DALHO") */
  road: string;
  side: string | null;
  zone: string | null;
  days: string | null;
  hours: string;
}

const letters = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z]/g, '');

export function readMachines(features: GeoJSON.Feature[]): Machine[] {
  const machines: Machine[] = [];
  for (const f of features) {
    const p = f.properties ?? {};
    if (p.STATUS !== 'a' || f.geometry?.type !== 'Point' || !/on-?\s?street/i.test(String(p.Details ?? ''))) continue;
    const hours = parseMachineHours(p.RATE_DESC);
    if (!hours) continue;
    const [road, side] = String(p.BLOCKFACE ?? p.GROUP_ID ?? '').split('_');
    machines.push({
      point: f.geometry.coordinates,
      road: letters(road),
      side: side ?? null,
      zone: p.ZONES ?? null,
      days: p.DAYS === null || p.DAYS === undefined ? null : String(p.DAYS),
      hours,
    });
  }
  return machines;
}

const MATCH_METRES = 130;
/** Machines about as close as the nearest one must agree with it */
const AGREE_METRES = 40;
const ROAD_LETTERS = 4;

export interface PaidLine {
  geometry: GeoJSON.Geometry;
  road: unknown;
  side: unknown;
  zone: unknown;
  days: unknown;
}

function daysCovered(hours: string): string {
  const [, saturday, sunday] = hours.split('|');
  return sunday ? '7' : saturday ? '6' : '5';
}

export function hoursForLine(line: PaidLine, machines: Machine[]): string | null {
  const coordinates = lineParts(line.geometry).flat();
  if (coordinates.length === 0) return null;
  const first = coordinates[0], last = coordinates[coordinates.length - 1];
  const anchors = [first, last, coordinates[Math.floor(coordinates.length / 2)],
    [(first[0] + last[0]) / 2, (first[1] + last[1]) / 2]];
  const road = letters(line.road).slice(0, ROAD_LETTERS);

  const onRoad = machines
    .filter(m => m.road.slice(0, ROAD_LETTERS) === road)
    .map(m => ({ m, d: Math.min(...anchors.map(a => metresBetween(a, m.point))) }))
    .filter(x => x.d < MATCH_METRES)
    .sort((a, b) => a.d - b.d);
  const sameSide = onRoad.filter(x => x.m.side === line.side);
  const candidates = sameSide.length > 0 ? sameSide : onRoad;

  let hours: string | null = null;
  if (candidates.length > 0) {
    const close = candidates.filter(x => x.d < candidates[0].d + AGREE_METRES).map(x => x.m.hours);
    if (new Set(close).size > 1) return null;
    hours = candidates[0].m.hours;
  } else {
    const zone = new Set(machines.filter(m => m.zone === line.zone && m.days === String(line.days)).map(m => m.hours));
    if (zone.size === 1) hours = [...zone][0];
  }
  // The paid line records how many days a week it charges; hours that say otherwise are wrong
  return hours && daysCovered(hours) === String(line.days) ? hours : null;
}
