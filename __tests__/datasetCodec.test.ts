import type { ParkFreeDataset } from '../src/services/dataset';
import { DATASET_VERSION, decodeLines, encodeLines, packDataset, unpackDataset } from '../src/services/datasetCodec';

const DATASET: ParkFreeDataset = {
  generatedAt: '2026-12-24T09:00:00.000Z',
  spotsGeneratedAt: '2026-12-24T09:00:00.000Z',
  spots: [
    { id: 'osm_way_123', lat: 45.4215, lng: -75.6972, type: 'lot', city: 'Ottawa', feeUnknown: true },
    { id: 'osm_node_4567890123', lat: 45.42151, lng: -75.69721, type: 'street', city: 'Ottawa', timeRestrictions: 'Max 2 h' },
    { id: 'osm_relation_9', lat: 45.48, lng: -75.65, type: 'lot', city: 'Gatineau', feeUnknown: true },
  ],
  overlays: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[-75.7, 45.4], [-75.70012, 45.40034]] },
        properties: { kind: 'street', basis: 'default', city: 'Ottawa', road: 'THIRD AVE' },
      },
      {
        type: 'Feature',
        geometry: { type: 'MultiLineString', coordinates: [[[-75.69, 45.41], [-75.69, 45.411]], [[-75.68, 45.42], [-75.67, 45.43], [-75.66, 45.43]]] },
        properties: { kind: 'paid', curb: -1, hourlyRate: 4, meter: '540-1050||', road: 'BANK ST', to: 'THIRD AVE' },
      },
      {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[-75.6, 45.4], [-75.61, 45.4]] },
        properties: { kind: 'street', basis: 'default', city: 'Ottawa' },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-75.65, 45.43] },
        properties: { kind: 'banAlternate', name: 'Arena', spaces: 40 },
      },
    ],
  },
  undrawn: [
    { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-75.69, 45.409], [-75.69, 45.41]] }, properties: { kind: 'undrawn', road: 'BANK ST' } },
    {
      type: 'Feature',
      geometry: { type: 'MultiLineString', coordinates: [[[-75.61, 45.4], [-75.61, 45.401]], [[-75.61, 45.402], [-75.61, 45.403]]] },
      properties: { kind: 'undrawn', road: 'ELGIN ST' },
    },
  ],
  places: [
    { kind: 'landmark', name: 'Rideau Centre', nameFr: 'Centre Rideau', road: 'Rideau Street', lat: 45.42543, lng: -75.69187 },
    { kind: 'health', name: 'Children’s Hospital of Eastern Ontario', alias: 'CHEO', lat: 45.40111, lng: -75.65123 },
    { kind: 'landmark', name: 'Lansdowne Park', road: 'BANK ST', lat: 45.39811, lng: -75.68398 },
  ],
};

/** Grouping by kind may change the order, which means nothing */
const byName = <T extends { id?: string; name?: string }>(items: T[]) =>
  [...items].sort((a, b) => String(a.id ?? a.name).localeCompare(String(b.id ?? b.name)));

describe('map data format', () => {
  it('gives back exactly what was packed', () => {
    const restored = unpackDataset(JSON.parse(JSON.stringify(packDataset(DATASET))))!;
    expect(restored.overlays).toEqual(DATASET.overlays);
    expect(restored.undrawn).toEqual(DATASET.undrawn);
    expect(byName(restored.spots)).toEqual(byName(DATASET.spots));
    expect(byName(restored.places)).toEqual(byName(DATASET.places));
    expect(restored.generatedAt).toBe(DATASET.generatedAt);
  });

  it('reads a file from before it had blocks without a line', () => {
    const { undrawn: _new, ...older } = packDataset(DATASET);
    expect(unpackDataset(older)).toMatchObject({ undrawn: [], overlays: DATASET.overlays });
  });

  it('stores each rule and name once', () => {
    const packed = packDataset(DATASET);
    expect(packed.rules).toHaveLength(2);
    expect(packed.texts).toEqual(['Rideau Street', 'BANK ST', 'ELGIN ST', 'THIRD AVE'].sort((a, b) => packed.texts.indexOf(a) - packed.texts.indexOf(b)));
  });

  it('keeps positions to a metre in very little text', () => {
    const lines = [[[-75.69719, 45.42153], [-75.69725, 45.42159], [-75.69901, 45.4231]], [[-75.4, 45.5], [-75.39999, 45.5]]];
    const text = encodeLines(lines);
    expect(decodeLines(text)).toEqual(lines);
    expect(text.length).toBeLessThan(40);
  });

  it('refuses a file of another version and damaged data', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const packed = packDataset(DATASET);
    expect(unpackDataset({ ...packed, version: DATASET_VERSION + 1 })).toBeNull();
    expect(unpackDataset({ version: 1, spots: [], overlays: {} })).toBeNull();
    expect(unpackDataset(null)).toBeNull();
    expect(unpackDataset({ ...packed, spots: undefined })).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('refuses to pack a spot it could not name again', () => {
    const [spot] = DATASET.spots;
    expect(() => packDataset({ ...DATASET, spots: [{ ...spot, id: 'user_1' }] })).toThrow('user_1');
  });
});
