import { useEffect, useSyncExternalStore } from 'react';
import { readText, writeText } from './storage';

/** How long before the limit the reminder comes. Kept on this phone, used wherever parking starts. */

export const WARN_CHOICES = [5, 10, 15, 30];
const DEFAULT_WARN_MINUTES = 10;
const WARN_KEY = 'warn_minutes_v1';

let warnMinutes = DEFAULT_WARN_MINUTES;
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();

const announce = () => listeners.forEach(listener => listener());

function load(): Promise<void> {
  loaded ??= readText(WARN_KEY).then(text => {
    const saved = Number(text);
    if (!WARN_CHOICES.includes(saved)) return;
    warnMinutes = saved;
    announce();
  });
  return loaded;
}

export function setWarnMinutes(minutes: number): void {
  warnMinutes = minutes;
  announce();
  void writeText(WARN_KEY, String(minutes));
}

export function useWarnMinutes(): number {
  useEffect(() => { void load(); }, []);
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    () => warnMinutes,
    () => warnMinutes,
  );
}
