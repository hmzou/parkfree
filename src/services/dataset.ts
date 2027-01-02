import Constants from 'expo-constants';
import { City, ParkingSpot, SpotType } from '../types';
import { DATASET_VERSION, unpackDataset } from './datasetCodec';

/**
 * Pre-built map data (scripts/build-dataset.ts): spots, street lines and places
 * to search for. The copy bundled in the app works offline; a newer copy is
 * fetched from the repo at most twice a day, so the weekly refresh reaches
 * drivers without an app release.
 */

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

/** `landmark`: what people drive across town for (malls, museums, stadiums, campuses) */
export type PlaceKind =
  | 'landmark' | 'health' | 'school' | 'culture' | 'sport' | 'park' | 'public' | 'worship' | 'food' | 'shop' | 'stay';

/** A named place from OpenStreetMap, for the search bar */
export interface Place {
  kind: PlaceKind;
  name: string;
  /** When it differs from `name` */
  nameFr?: string;
  /** Another name people type, such as "CHEO" */
  alias?: string;
  /** Closest street */
  road?: string;
  lat: number;
  lng: number;
}

export interface ParkFreeDataset {
  generatedAt: string;
  /** When the OSM spots were last fetched; null if never */
  spotsGeneratedAt: string | null;
  spots: DatasetSpot[];
  /** Street lines (see StreetProps in parkingRules.ts) and `banAlternate` points */
  overlays: GeoJSON.FeatureCollection;
  /** Blocks without a line in `overlays`, or not all along. They only tell which street somebody is on. */
  undrawn: GeoJSON.Feature[];
  places: Place[];
}

const DEFAULT_DATASET_URL =
  'https://raw.githubusercontent.com/hmzou/parkfree/master/assets/data/parkfree-data.json';
const REMOTE_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;
const STORAGE_KEY = `dataset_v${DATASET_VERSION}`;
const CHECKED_AT_KEY = `dataset_v${DATASET_VERSION}_checked_at`;
const ETAG_KEY = `dataset_v${DATASET_VERSION}_etag`;
/** Android's AsyncStorage cannot read back rows over 2 MB; a file that outgrows it lasts until the app closes. */
const MAX_STORED_CHARS = 1_900_000;

const AsyncStorage = (() => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@react-native-async-storage/async-storage').default;
  } catch {
    return null;
  }
})();

function datasetUrl(): string {
  return (Constants.expoConfig?.extra?.datasetUrl as string | undefined) || DEFAULT_DATASET_URL;
}

function isNewer(a: ParkFreeDataset, b: ParkFreeDataset): boolean {
  return Date.parse(a.generatedAt) > Date.parse(b.generatedAt);
}

// Shared by every screen
let current: ParkFreeDataset | null = null;
const listeners = new Set<() => void>();

export function currentDataset(): ParkFreeDataset {
  current ??= unpackDataset(require('../../assets/data/parkfree-data.json'));
  if (!current) throw new Error('The bundled map data is from another version: run npm run build:data');
  return current;
}

export function onDatasetChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function switchTo(dataset: ParkFreeDataset): void {
  if (!isNewer(dataset, currentDataset())) return;
  current = dataset;
  listeners.forEach(listener => listener());
}

async function readStored(): Promise<ParkFreeDataset | null> {
  if (!AsyncStorage) return null;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return raw ? unpackDataset(JSON.parse(raw)) : null;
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
  const remote = unpackDataset(JSON.parse(text));
  if (!remote || !isNewer(remote, currentDataset())) return;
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
