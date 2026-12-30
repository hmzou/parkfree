import { useEffect, useSyncExternalStore } from 'react';
import { readText, writeText } from './storage';

/** What people set in Profile. Kept on this phone. */

interface Preference<T> {
  get: () => Promise<T>;
  set: (value: T) => void;
  use: () => T;
}

/** `read` gives null for a saved text that isn't a valid choice (any more). */
function preference<T extends string | number | boolean>(
  key: string, start: T, read: (text: string) => T | null,
): Preference<T> {
  let value = start;
  let loaded: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const change = (next: T) => {
    value = next;
    listeners.forEach(listener => listener());
  };
  const load = () => {
    loaded ??= readText(key).then(text => {
      const saved = text === null ? null : read(text);
      if (saved !== null) change(saved);
    });
    return loaded;
  };
  return {
    get: async () => {
      await load();
      return value;
    },
    set: next => {
      // What was saved before must not come back over it
      loaded = Promise.resolve();
      change(next);
      void writeText(key, String(next));
    },
    use: function usePreference() {
      useEffect(() => { void load(); }, []);
      return useSyncExternalStore(subscribe, () => value, () => value);
    },
  };
}

/** How long before the limit the reminder comes, wherever parking starts */
export const WARN_CHOICES = [5, 10, 15, 30];
const warn = preference('warn_minutes_v1', 10, text => (WARN_CHOICES.includes(Number(text)) ? Number(text) : null));
export const setWarnMinutes = warn.set;
export const useWarnMinutes = warn.use;

/** Whether this phone adds to the anonymous totals, see usage.ts */
const counting = preference<boolean>('counting_v1', true, text => text === 'true');
export const isCounting = counting.get;
export const setCounting = counting.set;
export const useCounting = counting.use;
