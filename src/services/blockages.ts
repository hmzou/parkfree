import { haversineMeters } from './geo';

/**
 * Streets that can't be used for a while: road work, snow removal, an event.
 * Every driver sees them on the map, so they hold a place, a reason from a short
 * list and an end, never a name, a text or a photo. They go away by themselves.
 */

export const BLOCKED_REASONS = ['works', 'snow', 'event', 'other'] as const;
export type BlockedReason = (typeof BLOCKED_REASONS)[number];

export interface BlockedPlace {
  lat: number;
  lng: number;
  /** As in the map data: `prettyRoad` turns it into the name to show */
  road: string | null;
  reason: BlockedReason;
  until: Date;
}

/** What one driver said about one place */
export interface BlockedReport extends BlockedPlace {
  id: string;
  /** This driver saw that the street is clear again */
  open: boolean;
  /** Tells two drivers apart without saying who they are */
  by: string;
  createdAt: Date;
}

/** One mark on the map: what drivers said last about the same place */
export interface Blockage extends BlockedPlace {
  id: string;
  reportedAt: Date;
  drivers: number;
  /** The latest end in any report about it. Until then, "it's clear" has to outlast them all. */
  lastUntil: Date;
}

// ─── For how long ─────────────────────────────────────────────────────────────

export const BLOCKED_LENGTHS = ['today', 'days', 'week'] as const;
export type BlockedLength = (typeof BLOCKED_LENGTHS)[number];

const DAYS: Record<BlockedLength, number> = { today: 0, days: 3, week: 7 };
/** Late in the evening, "today" is more than the last few minutes of the day */
const AT_LEAST_MS = 6 * 60 * 60_000;

/** The end of that day. firestore.rules take up to nine days. */
export function blockedUntil(length: BlockedLength, now: Date): Date {
  const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + DAYS[length], 23, 59);
  return new Date(Math.max(endOfDay.getTime(), now.getTime() + AT_LEAST_MS));
}

// ─── What the map shows ───────────────────────────────────────────────────────

/** Reports this close together on one street are about the same thing */
const ALONG_STREET_M = 50;
/** The same around a place without a street name, such as a lot */
const AROUND_M = 20;
/** Work or snow removal often takes a whole block, and nobody said where it ends */
const WHOLE_BLOCK_M = 120;

/** A street point, or a pin when it has no street */
export type StreetPoint = Pick<BlockedPlace, 'lat' | 'lng' | 'road'>;

const metresApart = (a: StreetPoint, b: StreetPoint) => haversineMeters(a.lat, a.lng, b.lat, b.lng);

/** The cross street at a corner is another place, however close. */
function samePlace(a: StreetPoint, b: StreetPoint, alongStreet = ALONG_STREET_M): boolean {
  if (a.road && b.road && a.road !== b.road) return false;
  return metresApart(a, b) <= (a.road && b.road ? alongStreet : AROUND_M);
}

/** The newest report about each place counts, so one driver who saw it clear takes the mark away. */
export function blockagesNow(reports: BlockedReport[], now: Date): Blockage[] {
  const places: BlockedReport[][] = [];
  const newestFirst = reports
    .filter(report => report.until > now)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  for (const report of newestFirst) {
    const place = places.find(([newest]) => samePlace(newest, report));
    if (place) place.push(report);
    else places.push([report]);
  }
  return places.flatMap((about): Blockage[] => {
    const [{ id, lat, lng, road, reason, until, open, createdAt }] = about;
    if (open) return [];
    // Whoever reported it before it was clear meant something else
    const cleared = about.findIndex(report => report.open);
    const agree = cleared < 0 ? about : about.slice(0, cleared);
    return [{
      id, lat, lng, road, reason, until,
      reportedAt: createdAt,
      drivers: new Set(agree.map(report => report.by)).size,
      lastUntil: new Date(Math.max(...about.map(report => report.until.getTime()))),
    }];
  });
}

/** What drivers say about this street or pin, if it is blocked */
export function blockageAt(blockages: Blockage[], at: StreetPoint): Blockage | null {
  return blockages
    .filter(blockage => samePlace(blockage, at))
    .sort((a, b) => metresApart(a, at) - metresApart(b, at))[0] ?? null;
}

/** Too close to something blocked to send anyone there */
export function mayBeBlocked(blockages: Blockage[], at: StreetPoint): boolean {
  return blockages.some(blockage => samePlace(blockage, at, WHOLE_BLOCK_M));
}
