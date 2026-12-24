import { Coordinate } from '../types';
import { readJson, removeKeys, writeJson } from './storage';

/**
 * Where the car was left, stored only on this phone, for people who want to
 * find it again without starting a parking session.
 */
export interface ParkedCar {
  lat: number;
  lng: number;
  label: string;
  spotId?: string;
  savedAt: string;
}

const STORAGE_KEY = 'parked_car_v1';

function isCar(value: unknown): value is ParkedCar {
  const car = value as ParkedCar | null;
  return !!car && Number.isFinite(car.lat) && Number.isFinite(car.lng) && typeof car.label === 'string';
}

export async function loadParkedCar(): Promise<ParkedCar | null> {
  const car = await readJson(STORAGE_KEY);
  return isCar(car) ? car : null;
}

export async function saveParkedCar(car: Omit<ParkedCar, 'savedAt'>): Promise<ParkedCar> {
  const stored: ParkedCar = { ...car, savedAt: new Date().toISOString() };
  await writeJson(STORAGE_KEY, stored);
  return stored;
}

export async function clearParkedCar(): Promise<void> {
  await removeKeys(STORAGE_KEY);
}

export function parkedCarCoordinate(car: Pick<ParkedCar, 'lat' | 'lng'> | null): Coordinate | null {
  return car ? { latitude: car.lat, longitude: car.lng } : null;
}
