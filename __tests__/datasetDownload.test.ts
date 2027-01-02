import type { ParkFreeDataset } from '../src/services/dataset';
import { packDataset } from '../src/services/datasetCodec';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
}));

const file = (generatedAt: string) => JSON.stringify(packDataset({
  generatedAt, spotsGeneratedAt: null, spots: [], undrawn: [], places: [], overlays: { type: 'FeatureCollection', features: [] },
} as ParkFreeDataset));
const answer = (text: string, status = 200) => ({
  ok: status === 200, status, text: async () => text, headers: { get: () => '"tag"' },
}) as unknown as Response;

/** The app after a restart: storage stays, memory does not */
function start(): typeof import('../src/services/dataset') {
  let service!: typeof import('../src/services/dataset');
  jest.isolateModules(() => { service = require('../src/services/dataset'); });
  return service;
}

describe('newer map data', () => {
  const realFetch = global.fetch;
  // One storage for every restart
  const storage = require('@react-native-async-storage/async-storage').default;
  beforeEach(async () => {
    await storage.clear();
    jest.doMock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: storage }));
  });
  afterEach(() => { global.fetch = realFetch; });

  it('is used at once and still there after a restart', async () => {
    global.fetch = jest.fn().mockResolvedValue(answer(file('2099-01-01T00:00:00Z')));
    const app = start();
    const changed = jest.fn();
    app.onDatasetChange(changed);
    await app.refreshDataset();
    expect(changed).toHaveBeenCalledTimes(1);

    const again = start();
    await again.loadDataset();
    expect(again.currentDataset().generatedAt).toBe('2099-01-01T00:00:00Z');
    // Checked a moment ago
    await again.refreshDataset();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('never replaces the bundled data with something older or unreadable', async () => {
    for (const text of [file('2001-01-01T00:00:00Z'), '{"version":1,"spots":[]}']) {
      await storage.clear();
      global.fetch = jest.fn().mockResolvedValue(answer(text));
      const app = start();
      const bundled = app.currentDataset();
      await app.refreshDataset();
      expect(app.currentDataset()).toBe(bundled);
    }
  });

  it('reports a failed download and keeps what it has', async () => {
    global.fetch = jest.fn().mockResolvedValue(answer('', 500));
    const app = start();
    await expect(app.refreshDataset()).rejects.toThrow('500');
    expect(app.currentDataset().spots.length).toBeGreaterThan(0);
  });
});
