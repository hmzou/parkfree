import {
  collection,
  deleteDoc,
  doc,
  getDocsFromServer,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import * as Crypto from 'expo-crypto';
import { blockedDocument } from './blockageReports';
import type { BlockedPlace } from './blockages';
import { db, ensureAnonymousAuth, withTimeout } from './firebase';

/** Messages to the makers of the app, with the place and a photo when they help. Other drivers never see them. */

export type FeedbackKind = 'problem' | 'blocked' | 'idea' | 'other';

/** firestore.rules refuse anything longer */
export const FEEDBACK_MAX_LENGTH = 1000;

export interface FeedbackPlace {
  lat: number;
  lng: number;
  /** How exact the phone was, null once the driver moved the pin */
  accuracyMeters: number | null;
  /** As in the map data */
  road: string | null;
}

export interface Feedback {
  kind: FeedbackKind;
  message: string;
  place: FeedbackPlace | null;
  /** Base64 JPEG, already shrunk */
  photo: string | null;
  /** Only for something blocked: its mark on everyone's map */
  blocked: BlockedPlace | null;
  appVersion: string;
  platform: string;
  locale: string;
}

/** A photo takes a while to upload on a phone connection. */
const UPLOAD_TIMEOUT_MS = 30_000;

/** Tells repeated messages apart, and finds them again when the account is deleted, without naming the sender */
function senderCode(uid: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${uid}_feedback`);
}

export async function submitFeedback({ place, photo, blocked, ...words }: Feedback): Promise<void> {
  const { uid } = await ensureAnonymousAuth();
  const { id } = doc(collection(db, 'feedback'));
  // All of it or nothing
  const batch = writeBatch(db);
  batch.set(doc(db, 'feedback', id), {
    ...words,
    ...place,
    ...(photo ? { photo: true } : {}),
    ...(blocked ? { reason: blocked.reason, until: Timestamp.fromDate(blocked.until) } : {}),
    by: await senderCode(uid),
    createdAt: serverTimestamp(),
  });
  // On its own, so that a list of messages doesn't load every photo
  if (photo) batch.set(doc(db, 'feedbackPhotos', id), { image: photo, createdAt: serverTimestamp() });
  if (blocked) batch.set(...await blockedDocument(uid, { ...blocked, open: false }));
  await withTimeout(batch.commit(), 'Feedback', photo ? UPLOAD_TIMEOUT_MS : undefined);
}

/** Part of deleting an account. The photo goes first: only its message says whose it is. */
export async function deleteFeedback(uid: string): Promise<void> {
  const mine = query(collection(db, 'feedback'), where('by', '==', await senderCode(uid)));
  const { docs } = await withTimeout(getDocsFromServer(mine), 'Your messages');
  for (const message of docs) {
    if (message.data().photo) await withTimeout(deleteDoc(doc(db, 'feedbackPhotos', message.id)), 'Deleting');
    await withTimeout(deleteDoc(message.ref), 'Deleting');
  }
}
