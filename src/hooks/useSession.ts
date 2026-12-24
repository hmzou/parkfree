import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { ParkingSession } from '../types';
import { useLocale } from '../contexts/LocaleContext';
import { firestoreSessions, subscribeToAuthState } from '../services/firebase';
import {
  loadActiveSession,
  loadEndedSessions,
  saveActiveSession,
  saveEndedSessions,
  savePhoneEnd,
} from '../services/localSession';
import { clearReminders, ReminderResult, setReminders } from '../services/notifications';
import { useWarnMinutes } from '../services/preferences';
import { NewParking, SessionManager } from '../services/sessionManager';

const RETRY_MS = 60_000;

const manager = new SessionManager(firestoreSessions, {
  loadActive: loadActiveSession,
  saveActive: saveActiveSession,
  loadEnded: loadEndedSessions,
  saveEnded: saveEndedSessions,
  savePhoneEnd,
});

let retryTimer: ReturnType<typeof setTimeout> | null = null;

/** Brings the server up to date, trying again every minute while it can't be reached. */
async function syncWithServer(uid?: string | null): Promise<void> {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  try {
    if (uid !== undefined) await manager.setUser(uid);
    await manager.sync();
  } catch (err) {
    console.warn('Parking not synced yet:', err);
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => { void syncWithServer(uid); }, RETRY_MS);
  }
}

interface UseSessionResult {
  /** Null until this phone has used something that needs a (possibly anonymous) user */
  userId: string | null;
  session: ParkingSession | null;
  /** Always succeeds, with or without a connection. The result is about the reminders. */
  startParking: (parking: NewParking) => Promise<ReminderResult>;
  stopParking: () => Promise<void>;
}

export function useSession(): UseSessionResult {
  const { locale } = useLocale();
  const warnMinutes = useWarnMinutes();
  const [userId, setUserId] = useState<string | null>(null);
  const session = useSyncExternalStore(manager.subscribe, manager.getSession, manager.getSession);

  useEffect(() => {
    void manager.load();
    let current: string | null = null;
    const unsubscribe = subscribeToAuthState(user => {
      current = user?.uid ?? null;
      setUserId(current);
      void syncWithServer(current);
    });
    // Another phone may have ended the session, or the signal may be back
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active') void syncWithServer(current);
    });
    return () => {
      unsubscribe();
      appState.remove();
    };
  }, []);

  // Also after a restart, a new setting or language, or a change made on another phone
  const sessionId = session?.id;
  useEffect(() => {
    let replaced = false;
    // Until the phone's copy is read, "no session" means nothing
    void manager.load().then(() => {
      if (replaced) return;
      const current = manager.getSession();
      if (current) void setReminders(current, { warnMinutes, ask: false });
      else void clearReminders();
    });
    return () => { replaced = true; };
  }, [sessionId, locale, warnMinutes]);

  const startParking = useCallback(async (parking: NewParking) => {
    const started = await manager.start(parking);
    void syncWithServer();
    return setReminders(started, { warnMinutes, ask: true });
  }, [warnMinutes]);

  const stopParking = useCallback(async () => {
    await manager.end();
    void syncWithServer();
  }, []);

  return { userId, session, startParking, stopParking };
}
