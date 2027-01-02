import {
  collection,
  doc,
  getCountFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, reporterNear, withTimeout } from '../firebase';
import { haversineMeters } from '../geo';
import type { SignArrow } from './arrow';
import type { CurbSide } from './placement';
import { decodeSign } from './plate';

/** How the curb was worked out: from where the phone was, also from where it pointed, or by the driver */
export type SideMethod = 'position' | 'heading' | 'manual';

/**
 * Signs drivers photographed for everyone's map. What the sign says and which
 * curb it's on is public, without naming anyone. The photo, the exact position
 * and the user id go into a private document of the same name.
 */
export interface SignReportInput {
  /** What the sign says, see plate.ts */
  sign: string;
  /** Which way from the post that counts, seen facing the signs */
  way: SignArrow;
  /** Where the sign stands on the street line */
  lat: number;
  lng: number;
  side: CurbSide;
  road: string | null;
  city: string;
  /** The part of the street it covers, in [lng, lat] */
  stretch: number[][];
  /** What counts the other way, if the signs on the post say something else there */
  other?: { sign: string; stretch: number[][] };
  /** Only for whoever checks the photo */
  evidence: {
    /** Base64 JPEG, already shrunk */
    image: string;
    lat: number;
    lng: number;
    accuracyMeters: number | null;
    headingDeg: number | null;
    sideMethod: SideMethod;
  };
}

export interface SignReport extends Omit<SignReportInput, 'evidence' | 'way'> {
  id: string;
  /** Older versions don't say */
  way?: SignArrow;
  /** Tells two reporters of the same curb apart without saying who they are */
  by: string;
  createdAt: Date | null;
}

/** A photo takes a while to upload on a phone connection. */
const UPLOAD_TIMEOUT_MS = 30_000;

let justAdded: SignReport | null = null;

/** Firestore can't store a list of lists */
const packStretch = (stretch: number[][]) => stretch.map(([lng, lat]) => ({ lng, lat }));

function unpackStretch(data: unknown): number[][] {
  if (!Array.isArray(data)) return [];
  return (data as { lng: number; lat: number }[])
    .filter(p => typeof p?.lng === 'number' && typeof p?.lat === 'number')
    .map(p => [p.lng, p.lat]);
}

export async function submitSignReport(userId: string, report: SignReportInput): Promise<void> {
  const { evidence, stretch, other, ...rest } = report;
  const { id } = doc(collection(db, 'signReports'));
  const by = await reporterNear(userId, report.lat, report.lng);
  // Both or neither: firestore.rules only accept a report with its photo
  const batch = writeBatch(db);
  batch.set(doc(db, 'signPhotos', id), { userId, ...evidence, createdAt: serverTimestamp() });
  batch.set(doc(db, 'signReports', id), {
    ...rest,
    stretch: packStretch(stretch),
    ...(other ? { other: { sign: other.sign, stretch: packStretch(other.stretch) } } : {}),
    by,
    createdAt: serverTimestamp(),
  });
  await withTimeout(batch.commit(), 'Sign report', UPLOAD_TIMEOUT_MS);
  justAdded = { id, by, stretch, ...(other ? { other } : {}), ...rest, createdAt: new Date() };
}

/** The sign this driver has just added, once: the map opens it when they come back. */
export function collectAddedSign(): SignReport | null {
  const added = justAdded;
  justAdded = null;
  return added;
}

export function reportFromData(id: string, data: Record<string, unknown>): SignReport | null {
  /** A newer app may write signs this one can't read. Never guess what they allow. */
  const partOf = (part: Record<string, unknown> | null | undefined) => {
    const stretch = unpackStretch(part?.stretch);
    return part && stretch.length >= 2 && decodeSign(part.sign) ? { sign: String(part.sign), stretch } : null;
  };
  const first = partOf(data);
  if (!first) return null;
  const other = partOf(data.other as Record<string, unknown> | undefined);
  return {
    id,
    ...first,
    ...(data.way === 'left' || data.way === 'right' || data.way === 'both' ? { way: data.way } : {}),
    ...(other ? { other } : {}),
    lat: Number(data.lat),
    lng: Number(data.lng),
    side: data.side === 'left' ? 'left' : 'right',
    road: typeof data.road === 'string' ? data.road : null,
    city: data.city === 'Gatineau' ? 'Gatineau' : 'Ottawa',
    by: String(data.by ?? ''),
    createdAt: data.createdAt instanceof Timestamp ? data.createdAt.toDate() : null,
  };
}

const REPORT_LIMIT = 1000;

/** What the map shows right now */
let onTheMap: SignReport[] = [];

/** The most recent sign reports, newest first. */
export function subscribeToSignReports(onUpdate: (reports: SignReport[]) => void): () => void {
  return onSnapshot(
    query(collection(db, 'signReports'), orderBy('createdAt', 'desc'), limit(REPORT_LIMIT)),
    snap => {
      onTheMap = snap.docs
        .map(d => reportFromData(d.id, d.data({ serverTimestamps: 'estimate' })))
        .filter((report): report is SignReport => report !== null);
      onUpdate(onTheMap);
    },
    err => { console.warn('Sign reports unavailable:', err); onUpdate([]); },
  );
}

/** Only the private half says whose report it is. */
export async function countMySignReports(userId: string): Promise<number> {
  const mine = query(collection(db, 'signPhotos'), where('userId', '==', userId));
  return (await withTimeout(getCountFromServer(mine), 'Sign count')).data().count;
}

/** Ambassador level from the number of signs photographed. */
export function ambassadorLevel(count: number): { level: 0 | 1 | 2 | 3; next: number | null } {
  if (count >= 50) return { level: 3, next: null };
  if (count >= 15) return { level: 2, next: 50 };
  if (count >= 1) return { level: 1, next: 15 };
  return { level: 0, next: 1 };
}

/** Photos of one sign from slightly different spots land this close together. */
const SAME_SIGN_METRES = 15;

const cellOf = ({ lat, lng }: SignReport) => `${Math.floor(lat * 100)}:${Math.floor(lng * 100)}`;

/** Two people who read the same thing. Across a cell border the ids can't be compared, so that doesn't count. */
function agrees(a: SignReport, b: SignReport): boolean {
  return a.sign === b.sign && a.way === b.way && a.other?.sign === b.other?.sign && a.by !== b.by && cellOf(a) === cellOf(b);
}

/** Whether two drivers already agree on a sign at this point of the street */
export function isConfirmedAt(road: string | null, lat: number, lng: number): boolean {
  const here = onTheMap.filter(report => (
    report.road === road && haversineMeters(report.lat, report.lng, lat, lng) < SAME_SIGN_METRES
  ));
  return here.some(a => here.some(b => agrees(a, b)));
}

/**
 * Sign reports as map lines: one for each side of a post whose signs point
 * different ways. For each curb the newest report counts, so a later photo of a
 * changed sign replaces the old answer. One nobody has confirmed yet is marked
 * `oneReport`.
 */
export function signReportFeatures(reports: SignReport[]): GeoJSON.Feature[] {
  const newestFirst = [...reports].sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
  const curbs: { newest: SignReport; confirmed: boolean }[] = [];
  for (const report of newestFirst) {
    const curb = curbs.find(({ newest }) => (
      newest.side === report.side && newest.road === report.road
      && haversineMeters(newest.lat, newest.lng, report.lat, report.lng) < SAME_SIGN_METRES
    ));
    if (!curb) curbs.push({ newest: report, confirmed: false });
    else curb.confirmed ||= agrees(curb.newest, report);
  }
  return curbs.flatMap(({ newest, confirmed }) => [newest, ...(newest.other ? [newest.other] : [])].map(({ sign, stretch }) => ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: stretch },
    properties: {
      kind: 'sign',
      basis: 'ambassador',
      sign,
      curb: newest.side === 'right' ? 1 : -1,
      city: newest.city,
      ...(newest.road ? { road: newest.road } : {}),
      ...(newest.createdAt ? { reportedAt: newest.createdAt.toISOString() } : {}),
      ...(confirmed ? {} : { oneReport: 1 }),
    },
  })));
}
