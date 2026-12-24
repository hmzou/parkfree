import { useEffect, useSyncExternalStore } from 'react';
import { clearParkedCar, loadParkedCar, ParkedCar, saveParkedCar } from '../services/parkedCar';

// One copy for every screen
let car: ParkedCar | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function show(next: ParkedCar | null): void {
  car = next;
  listeners.forEach(listener => listener());
}

function load(): Promise<void> {
  loading ??= loadParkedCar().then(show);
  return loading;
}

async function remember(next: Omit<ParkedCar, 'savedAt'>): Promise<void> {
  await load();
  show(await saveParkedCar(next));
}

async function forget(): Promise<void> {
  await load();
  await clearParkedCar();
  show(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useParkedCar() {
  useEffect(() => { void load(); }, []);
  return { car: useSyncExternalStore(subscribe, () => car, () => car), remember, forget };
}
