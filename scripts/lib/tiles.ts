/**
 * Free parking from OpenStreetMap. Public servers refuse the whole region in one
 * request, so it is read in tiles. A run that breaks off picks up where it
 * stopped, and a tile that keeps failing keeps the spots of the last map.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BBox, buildRegionQuery, OverpassElement, REGION_BBOX, runOverpassQuery } from './overpass';

const ROWS = 3;
const COLS = 6;
const TILE_DIR = join(__dirname, '..', '..', 'assets', 'data', 'osm-tiles');
const FRESH_MS = 12 * 60 * 60 * 1000;
const BETWEEN_TILES_MS = 8_000;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export function regionTiles({ south, west, north, east }: BBox = REGION_BBOX): BBox[] {
  const height = (north - south) / ROWS;
  const width = (east - west) / COLS;
  return Array.from({ length: ROWS * COLS }, (_, i) => {
    const row = Math.floor(i / COLS), col = i % COLS;
    return {
      south: south + row * height,
      west: west + col * width,
      north: south + (row + 1) * height,
      east: west + (col + 1) * width,
    };
  });
}

export const contains = (box: BBox, lat: number, lng: number) =>
  lat >= box.south && lat < box.north && lng >= box.west && lng < box.east;

function readFresh(path: string): OverpassElement[] | null {
  try {
    if (!existsSync(path) || Date.now() - statSync(path).mtimeMs > FRESH_MS) return null;
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

export async function fetchParkingTiles(): Promise<{ elements: OverpassElement[]; missing: BBox[] }> {
  mkdirSync(TILE_DIR, { recursive: true });
  const elements: OverpassElement[] = [];
  const missing: BBox[] = [];
  const tiles = regionTiles();
  let asked = false;
  for (const [i, tile] of tiles.entries()) {
    const path = join(TILE_DIR, `tile-${String(i).padStart(2, '0')}.json`);
    let found = readFresh(path);
    if (!found) {
      if (asked) await sleep(BETWEEN_TILES_MS);
      asked = true;
      try {
        found = await runOverpassQuery(buildRegionQuery(tile));
        writeFileSync(path, JSON.stringify(found));
      } catch (err) {
        console.warn(`OSM tile ${i + 1}/${tiles.length} failed: ${(err as Error).message}`);
        missing.push(tile);
        continue;
      }
    }
    elements.push(...found);
    console.log(`OSM tile ${i + 1}/${tiles.length}: ${found.length} parking areas`);
  }
  return { elements, missing };
}
