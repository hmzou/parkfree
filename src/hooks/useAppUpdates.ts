import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { isEnabled, useUpdates } from 'expo-updates';
import { fetchUpdate, onReturn, restart } from '../services/appUpdates';
import { useLatest } from './useLatest';

/** Keeps an app that is never closed up to date. */
export function useAppUpdates(): void {
  const waiting = useLatest(useUpdates().isUpdatePending);
  const leftAt = useRef<number | null>(null);

  useEffect(() => {
    if (!isEnabled) return;
    // The library asks by itself when the app starts
    let askedAt = Date.now();
    const appState = AppState.addEventListener('change', state => {
      const now = Date.now();
      if (state === 'background') leftAt.current = now;
      if (state !== 'active' || leftAt.current === null) return;
      const next = onReturn({ waiting: waiting.current, awayMs: now - leftAt.current, askedMsAgo: now - askedAt });
      leftAt.current = null;
      if (next === null) return;
      askedAt = now;
      // Without a connection there is simply no news
      void (next === 'restart' ? restart() : fetchUpdate()).catch(() => null);
    });
    return () => appState.remove();
  }, [waiting]);
}
