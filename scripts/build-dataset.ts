/**
 * Builds assets/data/parkfree-data.json: street lines and city lots from
 * Ottawa's and Gatineau's open data, and curbs, free parking and places from
 * OpenStreetMap. The app bundles this file, so it works offline, and fetches
 * newer copies from GitHub.
 *
 *   npm run build:data
 *
 * Nothing is written when a source is missing or when much of the map would
 * disappear. If something really did shrink: ALLOW_DROPS=1 npm run build:data
 * SKIP_OSM=1 keeps everything from OpenStreetMap as it is in the current file.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatasetSpot, ParkFreeDataset, Place } from '../src/services/dataset';
import { packDataset, unpackDataset } from '../src/services/datasetCodec';
import { curbFeatures, isClosedToCars, OsmWay, OTHER_SIDE } from './curbs';
import { fetchJson, fetchLayer, LayerQuery } from './lib/arcgis';
import { lineParts, samplePoints, segmentIndex, toLineGeometry } from './lib/geometry';
import { bigDrops, summarize } from './lib/guard';
import { hoursForLine, Machine, readMachines } from './lib/meterHours';
import { neverParking, RoadFinder, roadFinder, roadKey, signName } from './lib/roadNames';
import { parseOverpassElements, REGION_BBOX, runOverpassQuery } from './lib/overpass';
import { buildPlacesQuery, parsePlaces } from './lib/places';
import {
  fillOtherSides, joinBlocks, markBanExempt, markPermitAreas, nameFromRoads, onePerCurb, onPublicStreets, openToCars,
  uncheckedAtRushHour, undrawnBlocks,
} from './lib/streets';
import { contains, fetchParkingTiles } from './lib/tiles';

const OUT_FILE = join(__dirname, '..', 'assets', 'data', 'parkfree-data.json');
const PARKING = 'https://maps.ottawa.ca/arcgis/rest/services/Parking/MapServer';
const STREETS = 'https://maps.ottawa.ca/arcgis/rest/services/Streets/MapServer';

type Feature = GeoJSON.Feature;
type Properties = Record<string, string | number>;

const label = (features: Feature[], extra: Properties): Feature[] =>
  features.map(feature => ({ ...feature, properties: { ...extra, ...feature.properties } }));

// ─── City of Ottawa ───────────────────────────────────────────────────────────

const LAYERS = {
  // IN_USE 'b' = meters taken away
  paid: [`${PARKING}/2`, {
    where: "IN_USE='a'",
    fields: {
      road: 'ROAD', from: 'FROM1', to: 'TO1', maxStayHours: 'MAX_STAY', side: 'SIDE',
      daysInEffect: 'DAYS_IN_EFFECT', hourlyRate: 'HOURLY_RATE', zone: 'ZONE',
    },
  }],
  machines: [`${PARKING}/0`, {
    fields: {
      STATUS: 'STATUS', Details: 'Details', RATE_DESC: 'RATE_DESC', BLOCKFACE: 'BLOCKFACE', GROUP_ID: 'GROUP_ID',
      ZONES: 'ZONES', DAYS: 'DAYS',
    },
  }],
  free15: [`${PARKING}/1`, { where: "IN_USE<>'b'", fields: {} }],
  winterLots: [`${PARKING}/6`, {
    fields: {
      name: 'PARK_FACILITY_NAME', nameFr: 'PARK_FACILITY_NAME_FR', address: 'ADDRESS', addressFr: 'ADDRESS_FR',
      spaces: 'PARKING_SPOTS',
    },
  }],
  banExempt: [`${PARKING}/12`, { fields: { id: 'Rd_Roads_All_Ext.OBJECTID' } }],
  // 1 = permit holders may stay longer here; elsewhere in the area a permit changes nothing
  permitRoads: [`${PARKING}/14`, { where: 'PARKING_REGULATIONS=1', fields: { area: 'AREA_NAME', areaFr: 'AREA_NAME_FR' } }],
  // By-law 2017-301 lets anyone park on a public street without signs (3 h on
  // weekdays 7–19, 6 h on weekends), so local roads count as free by default.
  local: [`${STREETS}/3`, {
    where: "SUBCLASS='LOCAL' AND OWNERSHIP='PUBLIC' AND CURRENT_STATUS='OPERATIONAL'",
    fields: { road: 'ROAD_NAME_FULL', blade: 'STREET_BLADE_BIL' },
    tolerance: 0.00003,
  }],
  // Bigger roads often have no-parking or rush-hour signs: grey until somebody checks.
  bigger: [`${STREETS}/3`, {
    where: "SUBCLASS IN ('ARTERIAL','MAJCOLLECTOR','COLLECTOR','ROUNDABOUT') AND OWNERSHIP='PUBLIC' AND CURRENT_STATUS='OPERATIONAL'",
    fields: { road: 'ROAD_NAME_FULL', blade: 'STREET_BLADE_BIL' },
    tolerance: 0.00003,
  }],
  // Never any parking on freeways, ramps and transit roads
  freeways: [`${STREETS}/3`, {
    where: "SUBCLASS IN ('FREEWAY','HIGHWAY','RAMP','TRANSITWAY','BUSONLY','PARKWAY') AND CURRENT_STATUS='OPERATIONAL'",
    fields: { road: 'ROAD_NAME_FULL', blade: 'STREET_BLADE_BIL' },
    tolerance: 0.00003,
  }],
} satisfies Record<string, [string, LayerQuery]>;

type LayerName = keyof typeof LAYERS;

async function fetchOttawa(): Promise<Record<LayerName, Feature[]>> {
  const layers = {} as Record<LayerName, Feature[]>;
  for (const [name, [url, query]] of Object.entries(LAYERS) as [LayerName, [string, LayerQuery]][]) {
    layers[name] = await fetchLayer(url, query);
    console.log(`Ottawa ${name}: ${layers[name].length}`);
  }
  return layers;
}

/** Street lines with the names their signs have. Ramps and bridges are in every class, so they are sorted out here. */
function ottawaRoads({ local, bigger, freeways }: Record<LayerName, Feature[]>): Feature[] {
  const classes = [
    [local, { kind: 'street', basis: 'default' }], [bigger, { kind: 'unknown' }], [freeways, { kind: 'noParking' }],
  ] as const;
  // A few blocks lack the sign's text that others of the same road have
  const blades = new Map<unknown, string>();
  for (const { properties } of [...local, ...bigger, ...freeways]) {
    if (properties?.blade) blades.set(properties.road, properties.blade);
  }
  return classes.flatMap(([streets, answer]) => streets.map(({ geometry, properties }): Feature => {
    const name = properties?.road ? signName(properties.road, blades.get(properties.road)) : null;
    return {
      type: 'Feature', geometry,
      properties: { ...(neverParking(properties?.road) ? { kind: 'noParking' } : answer), city: 'Ottawa', ...(name ? { road: name } : null) },
    };
  }));
}

const CURB_NORMALS: Record<string, [number, number]> = { N: [0, 1], S: [0, -1], E: [1, 0], W: [-1, 0] };

/**
 * Mapbox `line-offset` shifts a line to the right of its drawing direction when
 * positive. Which sign puts a paid block on the side of the street the City
 * recorded (N/S/E/W)?
 */
function curbOffsetSign(geometry: GeoJSON.Geometry, side: unknown): number {
  const normal = CURB_NORMALS[String(side)];
  const line = lineParts(geometry)[0];
  if (!normal || !line || line.length < 2) return 0;
  const [x0, y0] = line[0];
  const [x1, y1] = line[line.length - 1];
  const dx = (x1 - x0) * Math.cos((y0 * Math.PI) / 180);
  const dy = y1 - y0;
  // Right-hand normal of the drawing direction
  return Math.sign(dy * normal[0] - dx * normal[1]);
}

function paidBlocks(lines: Feature[], machines: Machine[], findRoad: RoadFinder): Feature[] {
  let known = 0;
  const blocks = lines.map(({ geometry, properties }): Feature => {
    const { zone, side, from, to, ...rest } = properties as Properties;
    const meter = hoursForLine({ geometry, road: rest.road, side, zone, days: rest.daysInEffect }, machines);
    if (meter) known += 1;
    const middle = lineParts(geometry)[0][0];
    const crossStreet = (name: unknown) => (name ? findRoad(name, middle) ?? signName(String(name)) : null);
    const [start, end] = [crossStreet(from), crossStreet(to)];
    return {
      type: 'Feature', geometry,
      properties: {
        kind: 'paid', curb: curbOffsetSign(geometry, side), ...rest,
        ...(start ? { from: start } : null), ...(end ? { to: end } : null), ...(meter ? { meter } : null),
      },
    };
  });
  console.log(`Meter hours known for ${known} of ${lines.length} paid blocks`);
  return blocks;
}

/**
 * From Parliament to Laurier and in the ByWard Market every block has signs, so
 * a street without any data is grey there rather than free by default.
 * [west, south, east, north]
 */
const OTTAWA_CORE = [-75.7110, 45.4165, -75.6890, 45.4320];

/**
 * The City's downtown corridors, where no-stopping signs apply at rush hour:
 * since September 2026 until 9:30 and until 18:00, with a fine of $195.
 * https://www.ctvnews.ca/ottawa/article/hundreds-of-tickets-issued-for-no-stopping-no-parking-violations-in-downtown-ottawa-since-sept-1/
 * Road key and the part it is about: [west, south, east, north]
 */
const RUSH_HOUR_STREETS: Record<string, number[]> = {
  ALBERT: [-75.7245, 45.4075, -75.6915, 45.4240], // Bayview Station to Mackenzie King Bridge
  BANK: [-75.7030, 45.3880, -75.6760, 45.4230], // Wellington to Riverside
  BRONSON: [-75.7100, 45.3898, -75.6930, 45.4180], // Wellington to Sunnyside
  CATHERINE: [-75.7030, 45.4050, -75.6830, 45.4130], // Bronson to Elgin
  DALHOUSIE: [-75.6965, 45.4260, -75.6885, 45.4350], // Boteler to Besserer
  ELGIN: [-75.6970, 45.4110, -75.6840, 45.4250], // Wellington to Queen Elizabeth
  GLADSTONE: [-75.7285, 45.3990, -75.6876, 45.4160], // Parkdale to Elgin
  ISABELLA: [-75.6920, 45.4080, -75.6840, 45.4116], // Bank to Elgin
  KENT: [-75.7050, 45.4087, -75.6930, 45.4220], // Wellington to Catherine
  KINGEDWARD: [-75.6970, 45.4190, -75.6770, 45.4352], // Cathcart to Mann
  LAURIER: [-75.7080, 45.4145, -75.6735, 45.4295], // Bronson to Charlotte
  LYON: [-75.7065, 45.4079, -75.6950, 45.4202], // Wellington to Catherine
  MAIN: [-75.6820, 45.4027, -75.6740, 45.4155], // Colonel By to Riverdale
  METCALFE: [-75.6985, 45.4106, -75.6860, 45.4240], // Wellington to Isabella
  RIDEAU: [-75.6950, 45.4247, -75.6745, 45.4335], // Elgin to Wurtemburg
  SCOTT: [-75.7556, 45.3945, -75.7240, 45.4082], // Churchill to Bayview
  SLATER: [-75.7090, 45.4150, -75.6920, 45.4232], // Bronson to Mackenzie King Bridge
  SOMERSET: [-75.6986, 45.4144, -75.6903, 45.4180], // Kent to Elgin
  STPATRICK: [-75.6968, 45.4290, -75.6777, 45.4385], // Sussex to Vanier Parkway
  SUSSEX: [-75.6970, 45.4254, -75.6920, 45.4386], // Rideau to King Edward
  WELLINGTON: [-75.7093, 45.4186, -75.6945, 45.4250], // Commissioner to Elgin
};

function hasRushHour({ geometry, properties }: Feature): boolean {
  const box = properties?.city === 'Ottawa' && RUSH_HOUR_STREETS[roadKey(properties.road)];
  if (!box) return false;
  const points = lineParts(geometry).flatMap(samplePoints);
  return points.filter(point => touches(box)([point])).length > points.length / 2;
}

// ─── Ville de Gatineau ────────────────────────────────────────────────────────

const GATINEAU_ROADS =
  'https://www.donneesquebec.ca/recherche/dataset/35695cd5-531e-45c9-9f2c-6cb82ffcedbf/resource/fbbb839a-3b66-47cc-baab-cd4021b09205/download/voie_publique.json';

/**
 * Downtown Hull has meters and time limits that Gatineau does not publish, so
 * its streets are left grey rather than guessed. [west, south, east, north]
 */
const HULL_PAID_CORE = [-75.7400, 45.4180, -75.7080, 45.4420];
const touches = ([west, south, east, north]: number[]) => (line: number[][]) => line.some(([lng, lat]) => (
  lng >= west && lng <= east && lat >= south && lat <= north
));

const GATINEAU_LOCAL = new Set(['Standard', 'Cul-de-sac carré', 'Cul-de-sac circulaire', 'Jointure']);

/**
 * By-law 300-2006 sets no time limit on Gatineau streets without signs (section
 * 52 needs a sign), so local streets are free by default; the app adds the
 * winter overnight ban. Highways and ramps never allow parking.
 */
async function fetchGatineau(): Promise<Feature[]> {
  const { features = [] } = await fetchJson(GATINEAU_ROADS);
  if (features.length < 1000) throw new Error(`Gatineau sent only ${features.length} roads`);
  const streets = (features as Feature[]).filter(feature => lineParts(feature.geometry).length > 0).map((feature): Feature => {
    const { HIERARCHI, TYPE, NOM_TOPO } = feature.properties ?? {};
    const highway = HIERARCHI === 'Autoroute' || TYPE === 'Bretelle';
    const local = HIERARCHI === 'Rue locale' && GATINEAU_LOCAL.has(TYPE)
      // A car left in a back lane blocks it
      && !/^Ruelle /.test(NOM_TOPO ?? '')
      && !lineParts(feature.geometry).some(touches(HULL_PAID_CORE));
    const answer: Properties = highway ? { kind: 'noParking' } : local ? { kind: 'street', basis: 'default' } : { kind: 'unknown' };
    const name = NOM_TOPO ? signName(NOM_TOPO) : null;
    return {
      type: 'Feature',
      geometry: feature.geometry,
      properties: { ...answer, city: 'Gatineau', ...(name ? { road: name } : null) },
    };
  });
  console.log(`Gatineau roads: ${streets.length}`);
  return streets;
}

// ─── OpenStreetMap ────────────────────────────────────────────────────────────

const CURB_KEYS = '^parking:(both|left|right|lane:both|lane:left|lane:right)$';
const CITY_CELL_DEG = 0.004; // ~400 m

/** Which city's roads are around a point? Null where neither has any (Chelsea, Cantley…): rules unknown. */
function cityLocator(roads: Feature[]): (lng: number, lat: number) => string | null {
  const votes = new Map<string, number>();
  for (const { geometry, properties } of roads) {
    const vote = properties?.city === 'Gatineau' ? -1 : 1;
    for (const [lng, lat] of lineParts(geometry).flat()) {
      const key = `${Math.floor(lng / CITY_CELL_DEG)}:${Math.floor(lat / CITY_CELL_DEG)}`;
      votes.set(key, (votes.get(key) ?? 0) + vote);
    }
  }
  return (lng, lat) => {
    const cx = Math.floor(lng / CITY_CELL_DEG), cy = Math.floor(lat / CITY_CELL_DEG);
    let balance: number | null = null;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const vote = votes.get(`${cx + dx}:${cy + dy}`);
        if (vote === undefined) continue;
        // The point's own cell counts double, so the river's edge leans the right way
        balance = (balance ?? 0) + vote * (dx === 0 && dy === 0 ? 2 : 1);
      }
    }
    return balance === null ? null : balance < 0 ? 'Gatineau' : 'Ottawa';
  };
}

async function fetchCurbs(roads: Feature[]): Promise<Feature[]> {
  const { south, west, north, east } = REGION_BBOX;
  const cityAt = cityLocator(roads);
  const ways = await runOverpassQuery(
    `[out:json][timeout:180];way(${south},${west},${north},${east})[highway][~"${CURB_KEYS}"~"."];out tags geom;`,
  ) as unknown as OsmWay[];
  return ways.flatMap(way => {
    const middle = way.geometry?.[Math.floor(way.geometry.length / 2)];
    const city = middle && cityAt(middle.lon, middle.lat);
    return city ? curbFeatures(way, city) : [];
  });
}

const ROAD_CLASSES = '^(primary|secondary|tertiary|unclassified|residential|living_street|road)$';

/** Streets the cities list although no car may use them. */
async function fetchClosedRoads(): Promise<Feature[]> {
  const { south, west, north, east } = REGION_BBOX;
  const box = `(${south},${west},${north},${east})`;
  const ways = await runOverpassQuery(
    `[out:json][timeout:90];(way${box}[highway=pedestrian][name];`
    + `way${box}[highway~"${ROAD_CLASSES}"][name][~"^(access|vehicle|motor_vehicle|motorcar)$"~"^(no|private)$"];);out tags geom;`,
  ) as unknown as OsmWay[];
  return ways.flatMap(({ tags = {}, geometry = [] }) => {
    const line = geometry.map(({ lon, lat }) => [lon, lat]);
    const ring = line.length > 2 && String(line[0]) === String(line[line.length - 1]);
    if (line.length < 2 || ring || !isClosedToCars(tags)) return [];
    return [{ type: 'Feature', geometry: toLineGeometry([line]), properties: { road: tags.name } }];
  });
}

/** Without OpenStreetMap: the roads that the last map has under the same name. */
function previouslyOpen(previous: ParkFreeDataset, roads: Feature[]): Feature[] {
  const byRoad = (paid: boolean) => {
    const lines = new Map<string, Feature[]>();
    for (const line of previous.overlays.features) {
      const key = roadKey(line.properties?.road);
      if ((line.properties?.kind === 'paid') === paid) lines.set(key, [...(lines.get(key) ?? []), line]);
    }
    return new Map([...lines].map(([key, features]) => [key, segmentIndex(features)]));
  };
  const [streets, meters] = [byRoad(false), byRoad(true)];
  return roads.filter(road => {
    const key = roadKey(road.properties?.road);
    const points = lineParts(road.geometry).flatMap(samplePoints);
    // Meters stand at the curb, up to 20 m from the middle of a wide road
    const kept = points.filter(point => streets.get(key)?.(point, 12) || meters.get(key)?.(point, 20));
    return kept.length >= points.length / 2;
  });
}

/** The mapped curbs of the last map, one line each and without what this script adds to them. */
function previousCurbs(previous: ParkFreeDataset): Feature[] {
  return previous.overlays.features
    .filter(({ properties }) => properties?.curb !== undefined && properties.kind !== 'paid')
    .flatMap(({ geometry, properties }) => {
      const { permit, permitFr, banExempt, ...own } = properties as Properties;
      // The unmapped side of a street got the city's answer, which may have changed
      const kind = own.basis === 'osm' ? own.kind : OTHER_SIDE;
      return lineParts(geometry).map((line): Feature => ({
        type: 'Feature', geometry: toLineGeometry([line]), properties: { ...own, kind },
      }));
    });
}

async function fetchSpots(previous: ParkFreeDataset | null): Promise<DatasetSpot[]> {
  const { elements, missing } = await fetchParkingTiles();
  const spots = parseOverpassElements(elements).map((spot): DatasetSpot => ({
    id: spot.id,
    lat: spot.lat,
    lng: spot.lng,
    type: spot.type,
    city: spot.city,
    ...(spot.feeUnknown ? { feeUnknown: true } : null),
    ...(spot.timeRestrictions ? { timeRestrictions: spot.timeRestrictions } : null),
    ...(spot.seasonalBan ? { seasonalBan: true } : null),
  }));
  if (missing.length === 0) return spots;
  if (!previous) throw new Error(`${missing.length} OSM tiles missing, and no earlier map to fall back on`);
  const known = new Set(spots.map(spot => spot.id));
  const kept = previous.spots.filter(spot => !known.has(spot.id) && missing.some(tile => contains(tile, spot.lat, spot.lng)));
  console.warn(`Kept ${kept.length} spots of the last map in ${missing.length} missing tiles`);
  return [...spots, ...kept];
}

/** Uses the last map's answer when a source is down, if there is one. */
async function orPrevious<T>(what: string, fetchIt: () => Promise<T>, kept: T | undefined): Promise<T> {
  if (process.env.SKIP_OSM) {
    if (kept === undefined) throw new Error(`SKIP_OSM needs an earlier map for ${what}`);
    return kept;
  }
  try {
    return await fetchIt();
  } catch (err) {
    if (kept === undefined) throw err;
    console.warn(`Kept the last map's ${what}: ${(err as Error).message}`);
    return kept;
  }
}

// ─── Build ────────────────────────────────────────────────────────────────────

/** Neighbours next to each other make shorter position differences */
function byPlace<T extends { lat: number; lng: number }>(items: T[]): T[] {
  const row = ({ lat }: T) => Math.floor(lat * 200);
  return [...items].sort((a, b) => row(a) - row(b) || a.lng - b.lng);
}

function readPrevious(): ParkFreeDataset | null {
  return existsSync(OUT_FILE) ? unpackDataset(JSON.parse(readFileSync(OUT_FILE, 'utf8'))) : null;
}

async function main() {
  const previous = readPrevious();
  const now = new Date().toISOString();

  const ottawa = await fetchOttawa();
  const roads = [...ottawaRoads(ottawa), ...await fetchGatineau()];
  const findRoad = roadFinder(roads);

  const mapped = await orPrevious('curbs', () => fetchCurbs(roads), previous ? previousCurbs(previous) : undefined);
  // The same name as the official street, even where the two lines are too far apart to match
  const named = nameFromRoads(onPublicStreets(mapped, roads), roads).map((curb): Feature => {
    const road = curb.properties?.road ? findRoad(curb.properties.road, lineParts(curb.geometry)[0][0]) : null;
    return road ? { ...curb, properties: { ...curb.properties, road } } : curb;
  });
  const curbs = fillOtherSides(named, roads);
  console.log(`Mapped curbs: ${mapped.length}, on public streets: ${curbs.length}`);

  const openRoads = await orPrevious(
    'open roads',
    async () => openToCars(roads, await fetchClosedRoads()),
    previous ? previouslyOpen(previous, roads) : undefined,
  );
  console.log(`Roads closed to cars: ${roads.length - openRoads.length} of ${roads.length}`);

  const city = nameFromRoads([
    ...paidBlocks(ottawa.paid, readMachines(ottawa.machines), findRoad),
    ...label(ottawa.free15, { kind: 'free15' }),
  ], roads);
  const withPermits = (lines: Feature[]) => uncheckedAtRushHour(markPermitAreas(lines, ottawa.permitRoads), hasRushHour);
  const streets = markBanExempt(
    onePerCurb(withPermits(curbs), withPermits(openRoads), city, touches(OTTAWA_CORE)),
    ottawa.banExempt,
  );

  const nearestRoad = segmentIndex(roads.filter(road => road.properties?.road && road.properties.kind !== 'noParking'));
  const spots = await orPrevious('spots', () => fetchSpots(previous), previous?.spots);
  const places = await orPrevious<Place[]>(
    'places',
    async () => parsePlaces(await runOverpassQuery(buildPlacesQuery(), { timeoutMs: 180_000 }), findRoad, nearestRoad),
    previous?.places,
  );
  console.log(`Spots: ${spots.length}, places: ${places.length}`);

  const dataset: ParkFreeDataset = {
    generatedAt: now,
    spotsGeneratedAt: process.env.SKIP_OSM ? previous?.spotsGeneratedAt ?? null : now,
    spots: byPlace(spots),
    overlays: {
      type: 'FeatureCollection',
      features: [...joinBlocks(streets), ...label(ottawa.winterLots, { kind: 'banAlternate' })],
    },
    undrawn: joinBlocks(undrawnBlocks(openRoads, streets)),
    places: byPlace(places),
  };

  const summary = summarize(dataset);
  for (const [name, amount] of Object.entries(summary).sort()) console.log(`  ${name}: ${amount.toFixed(0)}`);
  const drops = previous ? bigDrops(summarize(previous), summary) : [];
  if (drops.length > 0 && !process.env.ALLOW_DROPS) {
    throw new Error(`Much of the map would disappear, so nothing was written:\n  ${drops.join('\n  ')}`);
  }

  const json = JSON.stringify(packDataset(dataset));
  writeFileSync(OUT_FILE, json);
  console.log(`Wrote ${OUT_FILE} (${(json.length / 1024).toFixed(0)} KB)`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
