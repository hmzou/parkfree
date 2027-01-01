import { useEffect } from 'react';
import { AppState } from 'react-native';
import { isEnabled } from 'expo-updates';
import { fetchUpdate } from '../services/appUpdates';

const ASK_AGAIN_MS = 15 * 60_000;

/** Phones keep an app open for days, so it also looks for a newer version when the driver comes back to it. */
export function useAppUpdates(): void {
  useEffect(() => {
    if (!isEnabled) return;
    // The library asks by itself when the app starts
    let askedAt = Date.now();
    const appState = AppState.addEventListener('change', state => {
      if (state !== 'active' || Date.now() - askedAt < ASK_AGAIN_MS) return;
      askedAt = Date.now();
      fetchUpdate().catch(err => console.warn('No newer version:', err));
    });
    return () => appState.remove();
  }, []);
}
