import { Platform } from 'react-native';
import { collectPhotoFromBefore, findPhotoFromBefore, takePhoto } from '../src/services/signs/takePhoto';

/** What the phone keeps when Android ends the app */
const mockKept = new Map<string, string>();
const mockPicker = { launchCameraAsync: jest.fn(), launchImageLibraryAsync: jest.fn() };
/** The folder the camera writes to: name → [size, time] */
let mockFolder: Record<string, [size: number, modificationTime: number]> | null = {};

jest.mock('expo-image-picker', () => ({
  launchCameraAsync: (...args: unknown[]) => mockPicker.launchCameraAsync(...args),
  launchImageLibraryAsync: (...args: unknown[]) => mockPicker.launchImageLibraryAsync(...args),
}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    name: string;
    constructor(name: string) {
      this.name = name;
      this.uri = `file:///cache/ImagePicker/${name}`;
    }
    info() {
      const [size, modificationTime] = mockFolder![this.name];
      return { exists: true, size, modificationTime };
    }
  }
  class Directory {
    exists = mockFolder !== null;
    constructor(...path: string[]) { expect(path).toEqual(['cache', 'ImagePicker']); }
    list() { return [new Directory('cache', 'ImagePicker'), ...Object.keys(mockFolder ?? {}).map(name => new File(name))]; }
  }
  return { File, Directory, Paths: { cache: 'cache' } };
});
jest.mock('../src/services/storage', () => ({
  readJson: async (key: string) => JSON.parse(mockKept.get(key) ?? 'null'),
  writeJson: async (key: string, value: unknown) => !!mockKept.set(key, JSON.stringify(value)),
  removeKeys: async (...keys: string[]) => keys.forEach(key => mockKept.delete(key)),
}));

const picture = { canceled: false, assets: [{ uri: 'file:///sign.jpg' }] };
const street = { lat: 45.41, lng: -75.69 };
const NOON = new Date('2026-12-30T12:00:00').getTime();
const MINUTE = 60_000;

beforeEach(() => {
  jest.useFakeTimers({ now: NOON });
  mockKept.clear();
  mockFolder = {};
  Platform.OS = 'android';
  Object.values(mockPicker).forEach(fn => fn.mockReset());
});

afterEach(() => jest.useRealTimers());
afterAll(() => { Platform.OS = 'ios'; });

describe('taking a photo', () => {
  it('gives the photo, and nothing when the driver changes their mind', async () => {
    mockPicker.launchCameraAsync.mockResolvedValueOnce(picture);
    expect(await takePhoto('camera', street)).toEqual({ uri: 'file:///sign.jpg', source: 'camera' });
    mockPicker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: true, assets: null });
    expect(await takePhoto('gallery', null)).toBeNull();
    expect(mockKept.size).toBe(0);
  });

  it('forgets what it was doing when the camera fails', async () => {
    mockPicker.launchCameraAsync.mockRejectedValueOnce(new Error('no camera'));
    await expect(takePhoto('camera', street)).rejects.toThrow('no camera');
    expect(mockKept.size).toBe(0);
  });
});

describe('Android ends the app while the camera is open', () => {
  /** The camera opened at noon, and the app is gone before it answers */
  async function endedDuring(source: 'camera' | 'gallery', tapped: typeof street | null) {
    const never = new Promise(() => {});
    mockPicker.launchCameraAsync.mockReturnValueOnce(never);
    mockPicker.launchImageLibraryAsync.mockReturnValueOnce(never);
    void takePhoto(source, tapped);
    await Promise.resolve();
  }

  it('goes on with the photo and the tapped street at the next start', async () => {
    await endedDuring('camera', street);
    mockFolder = { 'older.jpg': [900, NOON - MINUTE], 'first.jpg': [900, NOON + 5_000], 'sign.jpg': [900, NOON + 20_000], 'empty.jpg': [0, NOON + 30_000] };
    jest.setSystemTime(NOON + 25_000);
    expect(await findPhotoFromBefore()).toEqual({ tapped: street });
    expect(collectPhotoFromBefore()).toEqual({ uri: 'file:///cache/ImagePicker/sign.jpg', source: 'camera' });
    // once
    expect(collectPhotoFromBefore()).toBeNull();
    expect(await findPhotoFromBefore()).toBeNull();
  });

  it('works without a tapped street', async () => {
    await endedDuring('camera', null);
    mockFolder = { 'sign.jpg': [900, NOON] };
    expect(await findPhotoFromBefore()).toEqual({ tapped: null });
    expect(collectPhotoFromBefore()?.source).toBe('camera');
  });

  it.each<[string, typeof mockFolder, number]>([
    ['the driver changed their mind', { 'empty.jpg': [0, NOON] }, 1],
    ['only older photos are there', { 'older.jpg': [900, NOON - MINUTE] }, 1],
    ['the driver has long moved on', { 'sign.jpg': [900, NOON + MINUTE] }, 15],
    ['the folder is gone', null, 1],
  ])('starts as usual when %s', async (_why, folder, minutesLater) => {
    await endedDuring('camera', street);
    mockFolder = folder;
    jest.setSystemTime(NOON + minutesLater * MINUTE);
    expect(await findPhotoFromBefore()).toBeNull();
    expect(collectPhotoFromBefore()).toBeNull();
    expect(mockKept.size).toBe(0);
  });

  it('looks for nothing when no photo was being taken, or on another phone', async () => {
    mockFolder = { 'sign.jpg': [900, NOON] };
    expect(await findPhotoFromBefore()).toBeNull();
    await endedDuring('gallery', street);
    expect(await findPhotoFromBefore()).toBeNull();
    await endedDuring('camera', street);
    Platform.OS = 'ios';
    expect(await findPhotoFromBefore()).toBeNull();
  });
});
