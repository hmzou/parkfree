import {
  collection,
  doc,
  type DocumentReference,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';
import * as Crypto from 'expo-crypto';
import { Blockage, BLOCKED_REASONS, BlockedPlace, BlockedReport, blockedUntil } from './blockages';
import { db, ensureAnonymousAuth, reporterNear, withTimeout } from './firebase';

/** What drivers say about blocked streets, in the database. See blockages.ts for what the map makes of it. */

/**
 * A report as it is stored. Each driver has one word per street and hundred
 * metres or so, and a new one takes the place of the last. The id is a hash that
 * firestore.rules can check but nobody can trace back to a driver.
 */
export async function blockedDocument(
  uid: string,
  { lat, lng, road, reason, until, open }: BlockedPlace & { open: boolean },
): Promise<[DocumentReference, Record<string, unknown>]> {
  const cell = `${Math.floor(lat * 1000)}:${Math.floor(lng * 1000)}`;
  const id = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256, `${uid}_blocked_${cell}_${road ?? ''}`,
  );
  return [doc(db, 'blockages', id), {
    lat, lng, road, reason, open,
    until: Timestamp.fromDate(until),
    by: await reporterNear(uid, lat, lng),
    createdAt: serverTimestamp(),
  }];
}

/** A driver who is there says whether it is still blocked. */
export async function answerBlockage(blockage: Blockage, still: boolean, now: Date): Promise<void> {
  const { uid } = await ensureAnonymousAuth();
  const restOfToday = blockedUntil('today', now);
  const until = still
    ? (blockage.until > restOfToday ? blockage.until : restOfToday)
    : blockage.lastUntil;
  const [ref, data] = await blockedDocument(uid, { ...blockage, until, open: !still });
  await withTimeout(setDoc(ref, data), 'Blocked street');
}

export function blockedFromData(id: string, data: Record<string, unknown>): BlockedReport | null {
  const { lat, lng, road, reason, open, until, by, createdAt } = data;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !(until instanceof Timestamp)) return null;
  return {
    id, lat, lng,
    road: typeof road === 'string' ? road : null,
    // A newer app may know more reasons
    reason: BLOCKED_REASONS.find(known => known === reason) ?? 'other',
    open: open === true,
    until: until.toDate(),
    by: String(by ?? ''),
    createdAt: createdAt instanceof Timestamp ? createdAt.toDate() : new Date(),
  };
}

const REPORT_LIMIT = 500;

/** Reports that hadn't run out when the app started listening. `blockagesNow` drops the rest as time goes by. */
export function subscribeToBlockages(onUpdate: (reports: BlockedReport[]) => void): () => void {
  return onSnapshot(
    query(collection(db, 'blockages'), where('until', '>', Timestamp.now()), limit(REPORT_LIMIT)),
    snap => onUpdate(snap.docs
      .map(d => blockedFromData(d.id, d.data({ serverTimestamps: 'estimate' })))
      .filter((report): report is BlockedReport => report !== null)),
    err => { console.warn('Blocked streets unavailable:', err); onUpdate([]); },
  );
}
