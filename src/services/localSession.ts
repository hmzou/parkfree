import type { ParkingSession } from '../types';
import { readJson, removeKeys, writeJson } from './storage';

/**
 * Parking sessions kept on this phone. People park where there is no signal
 * (garages, basements), so the phone's copy is what the app shows and
 * sessionManager.ts passes it on to the server when it can.
 */

const ACTIVE_KEY = 'active_session_v1';
const ENDED_KEY = 'ended_sessions_v1';
const PHONE_ENDS_KEY = 'phone_end_times_v1';
const ENDED_LIMIT = 50;
const PHONE_ENDS_LIMIT = 200;

function toDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Rebuilds a session from its stored JSON; null when it can't be trusted. */
export function reviveSession(value: unknown): ParkingSession | null {
  const s = value as Record<string, unknown> | null;
  const startTime = toDate(s?.startTime);
  if (!s || !startTime || typeof s.id !== 'string' || typeof s.spotId !== 'string'
    || !Number.isFinite(s.lat) || !Number.isFinite(s.lng)) return null;
  return {
    ...(s as unknown as ParkingSession),
    startTime,
    endTime: toDate(s.endTime),
    leaveBy: toDate(s.leaveBy),
  };
}

export async function loadActiveSession(): Promise<ParkingSession | null> {
  const session = reviveSession(await readJson(ACTIVE_KEY));
  return session?.active ? session : null;
}

export async function saveActiveSession(session: ParkingSession | null): Promise<void> {
  if (session) await writeJson(ACTIVE_KEY, session);
  else await removeKeys(ACTIVE_KEY);
}

/** Ended sessions the server hasn't confirmed, or never will (`localOnly`). */
export async function loadEndedSessions(): Promise<ParkingSession[]> {
  const list = await readJson(ENDED_KEY);
  if (!Array.isArray(list)) return [];
  return list.map(reviveSession).filter((s): s is ParkingSession => !!s?.endTime);
}

export async function saveEndedSessions(sessions: ParkingSession[]): Promise<void> {
  await writeJson(ENDED_KEY, sessions.slice(-ENDED_LIMIT));
}

/** When the car really left, for sessions whose end reached the server late. */
export async function loadPhoneEnds(): Promise<Record<string, string>> {
  const map = await readJson(PHONE_ENDS_KEY);
  return map && typeof map === 'object' && !Array.isArray(map) ? map as Record<string, string> : {};
}

export async function savePhoneEnd(sessionId: string, endedAt: Date): Promise<void> {
  const entries = Object.entries({ ...await loadPhoneEnds(), [sessionId]: endedAt.toISOString() });
  await writeJson(PHONE_ENDS_KEY, Object.fromEntries(entries.slice(-PHONE_ENDS_LIMIT)));
}

/** Past parking stored on this phone; the session in progress stays. */
export async function clearPastSessions(): Promise<void> {
  await removeKeys(ENDED_KEY, PHONE_ENDS_KEY);
}

// ─── Honest times ─────────────────────────────────────────────────────────────

/** A smaller gap than this is just the trip to the server. */
export const LATE_AFTER_MS = 2 * 60_000;

export interface SessionTimes {
  start: Date;
  end: Date | null;
  /** When the server heard about it, set only if that was late enough to matter */
  serverStart: Date | null;
  serverEnd: Date | null;
}

/**
 * The server stamps times when it hears about them, so after parking without a
 * signal its times are late. The phone's earlier time is the true one then; a
 * phone clock that runs ahead of the server is ignored.
 */
export function sessionTimes(session: ParkingSession, phoneEnds: Record<string, string> = {}): SessionTimes {
  if (session.localOnly || session.pending) {
    return { start: session.startTime, end: session.endTime, serverStart: null, serverEnd: null };
  }
  const late = (phone: Date | null, server: Date) =>
    phone !== null && server.getTime() - phone.getTime() > LATE_AFTER_MS;
  const phoneStart = toDate(session.record?.phoneStart);
  const phoneEnd = toDate(phoneEnds[session.id]);
  const startLate = late(phoneStart, session.startTime);
  const endLate = session.endTime !== null && late(phoneEnd, session.endTime);
  return {
    start: startLate ? phoneStart! : session.startTime,
    end: endLate ? phoneEnd : session.endTime,
    serverStart: startLate ? session.startTime : null,
    serverEnd: endLate ? session.endTime : null,
  };
}
