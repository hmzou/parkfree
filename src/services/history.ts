import type { ParkingSession } from '../types';
import { getSessionHistory } from './firebase';
import { loadEndedSessions, loadPhoneEnds, sessionTimes } from './localSession';

export interface ParkingHistory {
  sessions: ParkingSession[];
  /** When the car really left, for departures the server heard about late */
  phoneEnds: Record<string, string>;
  /** The server didn't answer: only what this phone still holds is listed */
  offline: boolean;
}

/**
 * Past parking, newest first. A session this phone still holds is one the
 * server doesn't know well yet, so the phone's copy wins.
 */
export function mergeHistory(
  onServer: ParkingSession[],
  onPhone: ParkingSession[],
  userId: string | null,
  phoneEnds: Record<string, string> = {},
): ParkingSession[] {
  const mine = onPhone.filter(session => !session.userId || session.userId === userId);
  const held = new Set(mine.map(session => session.id));
  const startOf = (session: ParkingSession) => sessionTimes(session, phoneEnds).start.getTime();
  return [...mine, ...onServer.filter(session => !held.has(session.id))].sort((a, b) => startOf(b) - startOf(a));
}

export async function loadHistory(userId: string | null): Promise<ParkingHistory> {
  let offline = false;
  const [onServer, onPhone, phoneEnds] = await Promise.all([
    userId
      ? getSessionHistory(userId).catch(err => {
        console.warn('History not loaded from the server:', err);
        offline = true;
        return [];
      })
      : [],
    loadEndedSessions(),
    loadPhoneEnds(),
  ]);
  return { sessions: mergeHistory(onServer, onPhone, userId, phoneEnds), phoneEnds, offline };
}
