import Constants from 'expo-constants';
import { City, ParkingSpot, SpotType } from '../types';

/**
 * Pre-built spot + city-layer data (scripts/build-dataset.ts). The copy bundled
 * in the app works offline; a newer copy is fetched from the repo at most
 * twice a day, so OSM edits reach users without an app release.
 */

/** `street`: unsigned public street, free by default; `noParking`: freeways, ramps, transit roads */
export type OverlayKind = 'paid' | 'permit' | 'free15' | 'banAlternate' | 'street' | 'noParking' | 'unknown';

export interface DatasetSpot {
  id: string;
  lat: number;
  lng: number;
  type: SpotType;
  city: City;
  feeUnknown?: boolean;
  timeRestrictions?: string;
  seasonalBan?: boolean;
}

export interface ParkFreeDataset {
  version: number;
  generatedAt: string;
  /** When the OSM spots were last fetched; null if never */
  spotsGeneratedAt: string | null;
  spots: DatasetSpot[];
  overlays: GeoJSON.FeatureCollection;
}

const DATASET_VERSION = 1;
const DEFAULT_DATASET_URL =
  'https://raw.githubusercontent.com/hmzou/parkfree/master/assets/data/parkfree-data.json';
const REMOTE_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;
const STORAGE_KEY = `dataset_v${DATASET_VERSION}`;
const CHECKED_AT_KEY = `dataset_v${DATASET_VERSION}_checked_at`;
const ETAG_KEY = `dataset_v${DATASET_VERSION}_etag`;
/**
 * Android's AsyncStorage cannot read back rows over ~2 MB and web localStorage
 * caps at ~5 MB, so larger downloads are used for this session only.
 */
const MAX_STORED_CHARS = 1_800_000;

const AsyncStorage = (() => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@react-native-async-storage/async-storage').default;
  } catch {
    return null;
  }
})();

const bundled: ParkFreeDataset = require('../../assets/data/parkfree-data.json');

function datasetUrl(): string {
  return (Constants.expoConfig?.extra?.datasetUrl as string | undefined) || DEFAULT_DATASET_URL;
}

function isValid(data: unknown): data is ParkFreeDataset {
  const d = data as ParkFreeDataset | null;
  return !!d && d.version === DATASET_VERSION && Array.isArray(d.spots)
    && d.overlays?.type === 'FeatureCollection';
}

function isNewer(a: ParkFreeDataset, b: ParkFreeDataset): boolean {
  return Date.parse(a.generatedAt) > Date.parse(b.generatedAt);
}

// Shared by every screen
let current = bundled;
const listeners = new Set<() => void>();

export function currentDataset(): ParkFreeDataset {
  return current;
}

export function onDatasetChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function switchTo(dataset: ParkFreeDataset): void {
  if (!isNewer(dataset, current)) return;
  current = dataset;
  listeners.forEach(listener => listener());
}

async function readStored(): Promise<ParkFreeDataset | null> {
  if (!AsyncStorage) return null;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return isValid(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Switches to the last downloaded copy if it is newer than the bundled one. */
export async function loadDataset(): Promise<void> {
  const stored = await readStored();
  if (stored) switchTo(stored);
}

/** Downloads the hosted copy if it has not been checked recently, and switches to it when it is newer. */
export async function refreshDataset(): Promise<void> {
  let etag: string | null = null;
  if (AsyncStorage) {
    const checkedAt = Number(await AsyncStorage.getItem(CHECKED_AT_KEY).catch(() => null));
    if (Number.isFinite(checkedAt) && Date.now() - checkedAt < REMOTE_CHECK_INTERVAL_MS) return;
    etag = await AsyncStorage.getItem(ETAG_KEY).catch(() => null);
    // Record the attempt up front so a failing server isn't retried on every launch
    await AsyncStorage.setItem(CHECKED_AT_KEY, String(Date.now())).catch(() => null);
  }
  // Conditional request: an unchanged file costs a 304, not a multi-MB download
  const response = await fetch(datasetUrl(), etag ? { headers: { 'If-None-Match': etag } } : undefined);
  if (response.status === 304) return;
  if (!response.ok) throw new Error(`Dataset download failed: ${response.status}`);
  const text = await response.text();
  const remote = JSON.parse(text);
  if (!isValid(remote) || !isNewer(remote, current)) return;
  const newEtag = response.headers.get('ETag');
  if (text.length <= MAX_STORED_CHARS) {
    await AsyncStorage?.setItem(STORAGE_KEY, text).catch(() => null);
    if (newEtag) await AsyncStorage?.setItem(ETAG_KEY, newEtag).catch(() => null);
  }
  switchTo(remote);
}

export function datasetToSpots(dataset: ParkFreeDataset): ParkingSpot[] {
  return dataset.spots.map(s => ({
    id: s.id,
    source: 'osm',
    lat: s.lat,
    lng: s.lng,
    type: s.type,
    feeRequired: false,
    feeUnknown: s.feeUnknown ?? false,
    timeRestrictions: s.timeRestrictions ?? null,
    seasonalBan: s.seasonalBan ?? false,
    occupied: false,
    occupiedSince: null,
    occupiedBy: null,
    city: s.city,
    verified: true,
  }));
}
