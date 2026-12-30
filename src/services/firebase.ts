import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import {
  connectAuthEmulator,
  initializeAuth,
  getAuth,
  signInAnonymously,
  Auth,
  User,
  onAuthStateChanged,
  type Persistence,
} from 'firebase/auth';
import { Platform } from 'react-native';
import {
  connectFirestoreEmulator,
  getFirestore,
  Firestore,
  collection,
  doc,
  setDoc,
  updateDoc,
  onSnapshot,
  query,
  where,
  serverTimestamp,
  Timestamp,
  addDoc,
  deleteDoc,
  getDocFromServer,
  getDocsFromServer,
  waitForPendingWrites,
  getCountFromServer,
  orderBy,
  limit,
  DocumentData,
  QuerySnapshot,
} from 'firebase/firestore';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { ParkingSpot, ParkingSession, UserSpotSubmission } from '../types';
import { computeOccupiedUntil } from './occupancy';
import type { SessionServer } from './sessionManager';

/**
 * Use AsyncStorage-backed auth when the native module exists (current dev/release build).
 * If the binary predates the dependency (Expo Go, old dev client, broken link), require() throws
 * — fall back to getAuth (in-memory) so the app still loads. Rebuild the app to get persistence.
 */
function createAuth(firebaseApp: FirebaseApp): Auth {
  if (Platform.OS === 'web') {
    return getAuth(firebaseApp);
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    // Only the React Native build of firebase/auth has this, so its types omit it
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getReactNativePersistence } = require('firebase/auth') as {
      getReactNativePersistence: (storage: typeof AsyncStorage) => Persistence;
    };
    return initializeAuth(firebaseApp, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  } catch {
    return getAuth(firebaseApp);
  }
}

// ─── Firebase init ────────────────────────────────────────────────────────────

const {
  firebaseApiKey,
  firebaseAuthDomain,
  firebaseProjectId,
  firebaseStorageBucket,
  firebaseMessagingSenderId,
  firebaseAppId,
} = Constants.expoConfig?.extra ?? {};

const firebaseConfig = {
  apiKey: firebaseApiKey as string,
  authDomain: firebaseAuthDomain as string,
  projectId: firebaseProjectId as string,
  storageBucket: firebaseStorageBucket as string,
  messagingSenderId: firebaseMessagingSenderId as string,
  appId: firebaseAppId as string,
};

let app: FirebaseApp;
let auth: Auth;

if (getApps().length === 0) {
  app = initializeApp(firebaseConfig);
  auth = createAuth(app);
} else {
  app = getApps()[0];
  auth = getAuth(app);
}

export { auth };
export const db: Firestore = getFirestore(app);

// Set this to `localhost` (or `localhost:8085` for another database port) while the
// Firebase emulators run on this computer, so trying things out never touches real drivers' data
const emulator = __DEV__ ? process.env.EXPO_PUBLIC_FIREBASE_EMULATOR : undefined;
export const usesEmulator = !!emulator;
if (emulator) {
  const [host, port = '8080'] = emulator.split(':');
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, Number(port));
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

export async function ensureAnonymousAuth(): Promise<User> {
  // Until the saved user is read back, signing in anonymously would replace their account
  await auth.authStateReady();
  if (auth.currentUser) return auth.currentUser;
  const cred = await signInAnonymously(auth);
  return cred.user;
}

export function subscribeToAuthState(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, callback);
}

/**
 * Stands in for a user in public documents and in reports meant for review. It
 * differs in every square kilometre or so: enough to tell one eager reporter
 * from two people who agree, but not to follow anyone across town.
 * firestore.rules work out the same value.
 */
export function reporterNear(userId: string, lat: number, lng: number): Promise<string> {
  const cell = `${Math.floor(lat * 100)}:${Math.floor(lng * 100)}`;
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${userId}_${cell}`);
}

// ─── Spots helpers ────────────────────────────────────────────────────────────

function spotFromDoc(id: string, data: DocumentData): ParkingSpot {
  return {
    id,
    source: data.source ?? 'osm',
    lat: data.lat,
    lng: data.lng,
    type: data.type ?? 'street',
    feeRequired: data.feeRequired ?? false,
    timeRestrictions: data.timeRestrictions ?? null,
    seasonalBan: data.seasonalBan ?? false,
    occupied: data.occupied ?? false,
    occupiedSince: data.occupiedSince instanceof Timestamp
      ? data.occupiedSince.toDate()
      : null,
    occupiedBy: data.occupiedBy ?? null,
    occupiedUntil: data.occupiedUntil instanceof Timestamp
      ? data.occupiedUntil.toDate()
      : null,
    city: data.city ?? 'Unknown',
    verified: data.verified ?? false,
    notes: data.notes ?? '',
  };
}

/**
 * Subscribe to spots whose hold had not expired when the listener started.
 * Spot docs only exist once someone parks, and filtering on occupiedUntil keeps
 * each app open to a handful of reads instead of the whole collection (the
 * Spark plan allows 50k reads/day). Holds that expire later are dropped
 * client-side by isOccupiedNow.
 */
export function subscribeToSpots(onUpdate: (spots: ParkingSpot[]) => void): () => void {
  const q = query(
    collection(db, 'spots'),
    where('occupiedUntil', '>', Timestamp.now()),
  );

  return onSnapshot(
    q,
    (snapshot: QuerySnapshot) => {
      const spots = snapshot.docs.map(d => spotFromDoc(d.id, d.data()));
      onUpdate(spots);
    },
    err => {
      console.warn('Taken spots unavailable:', err);
      onUpdate([]);
    },
  );
}

/**
 * Subscribe to verified user-submitted spots.
 */
export function subscribeToUserSpots(
  onUpdate: (spots: ParkingSpot[]) => void,
): () => void {
  const q = query(
    collection(db, 'user_spots'),
    where('verified', '==', true),
  );

  return onSnapshot(q, (snapshot) => {
    const spots: ParkingSpot[] = snapshot.docs.map(d => {
      const data = d.data();
      return {
        id: d.id,
        source: 'user',
        lat: data.lat,
        lng: data.lng,
        type: data.type ?? 'street',
        feeRequired: false,
        timeRestrictions: data.timeRestrictions ?? null,
        seasonalBan: false,
        occupied: false,
        occupiedSince: null,
        occupiedBy: null,
        city: data.city ?? 'Unknown',
        verified: true,
        notes: data.notes ?? '',
      };
    });
    onUpdate(spots);
  }, err => {
    console.warn('Community spots unavailable:', err);
    onUpdate([]);
  });
}

// ─── Occupancy ────────────────────────────────────────────────────────────────

/**
 * Show a spot as taken to other drivers. These documents are public, so they
 * name the session (which only its owner can open), never the user. Security
 * rules check that the session belongs to whoever writes this, and only accept
 * it when the spot is free or its previous hold has expired.
 */
export async function markSpotOccupied(spotId: string, sessionId: string, until: Date): Promise<void> {
  await setDoc(doc(db, 'spots', spotId), {
    occupied: true,
    occupiedSince: serverTimestamp(),
    occupiedBy: sessionId,
    occupiedUntil: Timestamp.fromDate(until),
  });
}

/** Leaving removes the public trace. Refused unless this user holds the spot or the hold expired. */
export async function markSpotFree(spotId: string): Promise<void> {
  await deleteDoc(doc(db, 'spots', spotId));
}

/** Counts towards the occupancy meter of a lot: one document per parked session. */
export async function joinSpotOccupants(spotId: string, sessionId: string, until: Date): Promise<void> {
  await setDoc(doc(db, 'spotOccupants', spotId, 'users', sessionId), {
    startedAt: serverTimestamp(),
    until: Timestamp.fromDate(until),
  });
}

export async function leaveSpotOccupants(spotId: string, sessionId: string): Promise<void> {
  await deleteDoc(doc(db, 'spotOccupants', spotId, 'users', sessionId));
}

/** Live count of unexpired occupants at a spot. */
export function subscribeToSpotOccupantCount(
  spotId: string,
  onUpdate: (activeCount: number) => void,
): () => void {
  return onSnapshot(
    collection(db, 'spotOccupants', spotId, 'users'),
    (snapshot) => {
      const now = Date.now();
      const active = snapshot.docs.filter(d => {
        const until = d.data().until;
        return until instanceof Timestamp && until.toMillis() > now;
      });
      onUpdate(active.length);
    },
    () => onUpdate(0),
  );
}

// ─── Sessions ─────────────────────────────────────────────────────────────────

/** Rejects when the server doesn't answer. Firestore itself would wait forever. */
async function createSession(session: ParkingSession, userId: string): Promise<void> {
  await withTimeout(setDoc(doc(db, 'sessions', session.id), {
    ...(session.record ? { record: session.record } : {}),
    spotId: session.spotId,
    userId,
    lat: session.lat,
    lng: session.lng,
    startTime: serverTimestamp(),
    endTime: null,
    active: true,
    leaveBy: session.leaveBy ? Timestamp.fromDate(session.leaveBy) : null,
    spotType: session.spotType ?? 'street',
    spotCity: session.spotCity ?? 'Unknown',
    label: session.label ?? null,
    hitLimit: false,
  }), 'Saving the session');
}

async function endSession(sessionId: string, hitLimit: boolean): Promise<void> {
  await withTimeout(updateDoc(doc(db, 'sessions', sessionId), {
    endTime: serverTimestamp(),
    active: false,
    hitLimit,
  }), 'Ending the session');
}

async function fetchSession(sessionId: string): Promise<ParkingSession | null> {
  try {
    // A write still on its way would make an existing session look missing
    await withTimeout(waitForPendingWrites(db), 'Saving');
    const snap = await withTimeout(getDocFromServer(doc(db, 'sessions', sessionId)), 'Session');
    return snap.exists() ? sessionFromDoc(snap.id, snap.data()) : null;
  } catch (err) {
    // The rules can't tell a missing session from someone else's
    if ((err as { code?: string }).code === 'permission-denied') return null;
    throw err;
  }
}

/** What sessionManager.ts needs from Firestore. */
export const firestoreSessions: SessionServer = {
  newId: () => doc(collection(db, 'sessions')).id,
  signIn: async () => (await withTimeout(ensureAnonymousAuth(), 'Sign-in')).uid,
  create: createSession,
  fetch: fetchSession,
  fetchActive: getActiveSession,
  end: endSession,
  // One car takes a street spot, but a lot or garage only gets one car fuller
  hold: async session => {
    const until = computeOccupiedUntil(session.startTime, session.leaveBy);
    if (until <= new Date()) return;
    await withTimeout(session.spotType === 'street'
      ? markSpotOccupied(session.spotId, session.id, until)
      : joinSpotOccupants(session.spotId, session.id, until), 'Showing the spot as taken');
  },
  release: session => withTimeout(session.spotType === 'street'
    ? markSpotFree(session.spotId)
    : leaveSpotOccupants(session.spotId, session.id), 'Freeing the spot'),
};

function sessionFromDoc(id: string, data: DocumentData): ParkingSession {
  const startTime = data.startTime instanceof Timestamp ? data.startTime.toDate() : new Date();
  return {
    id,
    spotId: data.spotId,
    userId: data.userId,
    lat: data.lat,
    lng: data.lng,
    startTime,
    endTime: data.endTime instanceof Timestamp ? data.endTime.toDate() : null,
    active: Boolean(data.active),
    leaveBy: data.leaveBy instanceof Timestamp
      ? data.leaveBy.toDate()
      // Sessions saved before leaveBy existed only had a timer length
      : data.timerMinutes > 0 ? new Date(startTime.getTime() + data.timerMinutes * 60_000) : null,
    label: data.label ?? undefined,
    spotType: data.spotType ?? 'street',
    spotCity: data.spotCity ?? 'Unknown',
    hitLimit: data.hitLimit ?? false,
    record: data.record ?? undefined,
  };
}

const HISTORY_LIMIT = 50;
const READ_TIMEOUT_MS = 8_000;

/** Firestore keeps retrying when the API is disabled; screens must not spin forever. */
export function withTimeout<T>(promise: Promise<T>, label: string, timeoutMs = READ_TIMEOUT_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), timeoutMs);
    promise.then(
      value => { clearTimeout(timer); resolve(value); },
      err => { clearTimeout(timer); reject(err); },
    );
  });
}

/** Equality-only filters are served by single-field indexes, no composite needed. */
export async function getActiveSession(userId: string): Promise<ParkingSession | null> {
  const q = query(
    collection(db, 'sessions'),
    where('userId', '==', userId),
    where('active', '==', true),
    limit(1),
  );
  const snap = await withTimeout(getDocsFromServer(q), 'Active session');
  if (snap.empty) return null;
  const d = snap.docs[0];
  return sessionFromDoc(d.id, d.data());
}

function isMissingIndexError(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === 'failed-precondition';
}

/**
 * Uses the userId + startTime index from firestore.indexes.json. Until that
 * index is deployed, falls back to loading every session for the user.
 */
export async function getSessionHistory(userId: string): Promise<ParkingSession[]> {
  let sessions: ParkingSession[];
  try {
    const q = query(
      collection(db, 'sessions'),
      where('userId', '==', userId),
      orderBy('startTime', 'desc'),
      // +1 so an active session in the window does not shorten the list
      limit(HISTORY_LIMIT + 1),
    );
    const snap = await withTimeout(getDocsFromServer(q), 'Session history');
    sessions = snap.docs.map(d => sessionFromDoc(d.id, d.data()));
  } catch (err) {
    if (!isMissingIndexError(err)) throw err;
    console.warn('sessions index missing; deploy firestore.indexes.json');
    const snap = await withTimeout(
      getDocsFromServer(query(collection(db, 'sessions'), where('userId', '==', userId))),
      'Session history',
    );
    sessions = snap.docs.map(d => sessionFromDoc(d.id, d.data()));
  }
  return sessions
    .filter(session => !session.active)
    .sort((a, b) => b.startTime.getTime() - a.startTime.getTime())
    .slice(0, HISTORY_LIMIT);
}

/** Total sessions this user has started, including an active one. */
export async function countUserSessions(userId: string): Promise<number> {
  const snap = await withTimeout(
    getCountFromServer(query(collection(db, 'sessions'), where('userId', '==', userId))),
    'Session count',
  );
  return snap.data().count;
}

// ─── Occupancy reports ────────────────────────────────────────────────────────

/**
 * Submit a crowd-sourced "this spot is taken" report.
 * One doc per user per spot; reporting again refreshes the timestamp. Reports
 * are public, so the id is a hash that firestore.rules can check but nobody can
 * trace back to a user.
 */
export async function submitOccupancyReport(spotId: string): Promise<void> {
  const { uid } = await ensureAnonymousAuth();
  const docId = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${uid}_${spotId}`);
  await withTimeout(setDoc(doc(db, 'occupancyReports', docId), {
    spotId,
    reportedAt: serverTimestamp(),
  }), 'Report');
}

export interface TakenReport {
  spotId: string;
  at: Date;
}

/** A spot reported full longer ago than this has probably changed hands */
const REPORT_LIFETIME_MS = 2 * 60 * 60_000;

/** How many people reported each spot full lately. Old reports drop out as `now` moves on. */
export function countReports(reports: TakenReport[], now: Date): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { spotId, at } of reports) {
    if (now.getTime() - at.getTime() < REPORT_LIFETIME_MS) counts[spotId] = (counts[spotId] ?? 0) + 1;
  }
  return counts;
}

export function subscribeToRecentReports(onUpdate: (reports: TakenReport[]) => void): () => void {
  const q = query(
    collection(db, 'occupancyReports'),
    where('reportedAt', '>=', Timestamp.fromMillis(Date.now() - REPORT_LIFETIME_MS)),
  );

  return onSnapshot(
    q,
    (snapshot: QuerySnapshot) => {
      onUpdate(snapshot.docs.map(d => {
        const data = d.data({ serverTimestamps: 'estimate' });
        return { spotId: String(data.spotId), at: (data.reportedAt as Timestamp).toDate() };
      }));
    },
    (err) => {
      console.warn('Occupancy reports unavailable:', err);
      onUpdate([]);
    },
  );
}

// ─── User-submitted spots ─────────────────────────────────────────────────────

export type StreetColor = 'free' | 'noParking' | 'paid';

/**
 * "Wrong colour?" — a driver says a street line is wrong, like SpotAngels'
 * "Suggest an edit". Stored for review; the bundled dataset is rebuilt from it.
 */
export async function submitMapCorrection(correction: {
  kind: string;
  road: string | null;
  lat: number;
  lng: number;
  shouldBe: StreetColor;
}): Promise<void> {
  const { uid } = await ensureAnonymousAuth();
  await withTimeout(addDoc(collection(db, 'mapCorrections'), {
    ...correction,
    by: await reporterNear(uid, correction.lat, correction.lng),
    createdAt: serverTimestamp(),
  }), 'Correction');
}

export async function submitUserSpot(
  submission: Omit<UserSpotSubmission, 'createdAt' | 'verified'>,
): Promise<void> {
  const { uid } = await ensureAnonymousAuth();
  await withTimeout(addDoc(collection(db, 'user_spots'), {
    ...submission,
    by: await reporterNear(uid, submission.lat, submission.lng),
    createdAt: serverTimestamp(),
    verified: false,
  }), 'New spot');
}

// ─── Feedback ─────────────────────────────────────────────────────────────────

export type FeedbackKind = 'idea' | 'problem' | 'other';

/** firestore.rules refuses anything longer */
export const FEEDBACK_MAX_LENGTH = 1000;

/** A message to the makers of the app. Only they can read it. */
export async function submitFeedback(feedback: {
  kind: FeedbackKind;
  message: string;
  appVersion: string;
  platform: string;
  locale: string;
}): Promise<void> {
  const { uid } = await ensureAnonymousAuth();
  await withTimeout(addDoc(collection(db, 'feedback'), {
    ...feedback,
    // Tells repeated messages apart without naming the sender
    by: await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${uid}_feedback`),
    createdAt: serverTimestamp(),
  }), 'Feedback');
}
