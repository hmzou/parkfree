import { facing, followPhone } from '../src/services/position';

type Fix = { timestamp: number; coords: { latitude: number; longitude: number; accuracy: number } };
let mockAllowed = 'granted';
let mockTellFix: ((fix: Fix) => void) | null = null;
/** What the phone answers when it's asked for its position */
let mockAsked: () => Promise<Fix> = () => new Promise(() => {});
let mockTellHeading: ((reading: { trueHeading: number; magHeading: number }) => void) | null = null;
const mockRemove = jest.fn();

jest.mock('expo-location', () => ({
  Accuracy: { Highest: 6 },
  getForegroundPermissionsAsync: async () => ({ status: mockAllowed }),
  requestForegroundPermissionsAsync: async () => ({ status: mockAllowed }),
  getCurrentPositionAsync: () => mockAsked(),
  watchPositionAsync: async (_: unknown, tell: typeof mockTellFix) => { mockTellFix = tell; return { remove: mockRemove }; },
  watchHeadingAsync: async (tell: typeof mockTellHeading) => { mockTellHeading = tell; return { remove: mockRemove }; },
}));

const fixAt = (latitude: number, accuracy: number, ago = 0): Fix => ({ timestamp: Date.now() - ago, coords: { latitude, longitude: -75.69, accuracy } });
const point = (trueHeading: number) => mockTellHeading!({ trueHeading, magHeading: 1 });
const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  jest.useFakeTimers();
  mockAllowed = 'granted';
  mockTellFix = null;
  mockAsked = () => new Promise(() => {});
  mockTellHeading = null;
  mockRemove.mockReset();
});

afterEach(() => jest.useRealTimers());

describe('where a photo was taken', () => {
  it('is the most exact position around it, and the way the phone pointed before and after', async () => {
    const phone = followPhone();
    await wait(0);
    point(80);
    phone.photoComing();
    mockTellFix!(fixAt(45.1, 30));
    mockTellFix!(fixAt(45.2, 5));
    mockTellFix!(fixAt(45.3, 20));
    // Held up to the sign, it points backwards
    point(260);
    const asked = phone.photoTaken();
    await wait(100);
    point(100);
    await wait(1000);
    expect(await asked).toEqual({ lat: 45.2, lng: -75.69, accuracyMeters: 5, headingDeg: 90 });
    phone.stop();
    expect(mockRemove).toHaveBeenCalledTimes(2);
  });

  it('gives a rough position a few seconds to get better', async () => {
    const phone = followPhone();
    await wait(0);
    mockTellFix!(fixAt(45.1, 40));
    const asked = phone.photoTaken();
    await wait(1500);
    mockTellFix!(fixAt(45.2, 12));
    await wait(3000);
    const found = await asked;
    expect(found!.lat).toBe(45.2);
    expect(found!.accuracyMeters).toBeCloseTo(12.1, 1);
  });

  it('is not where the phone was before its owner walked up to the sign', async () => {
    const phone = followPhone();
    await wait(0);
    phone.photoComing();
    mockTellFix!(fixAt(45.1, 5));
    await wait(15_000);
    mockTellFix!(fixAt(45.2, 9));
    const asked = phone.photoTaken();
    await wait(4000);
    expect(await asked).toMatchObject({ lat: 45.2, accuracyMeters: 9 });
  });

  it('is asked for once more, because a phone at rest may have nothing new to tell', async () => {
    const phone = followPhone();
    await wait(0);
    mockTellFix!(fixAt(45.1, 6, 15_000));
    mockAsked = async () => fixAt(45.2, 6);
    const asked = phone.photoTaken();
    await wait(1000);
    expect(await asked).toMatchObject({ lat: 45.2, accuracyMeters: 6 });
  });

  it('waits for the first one after the camera, when Android kept it to itself, but not for an old one', async () => {
    const phone = followPhone();
    await wait(0);
    mockTellFix!(fixAt(45.1, 5, 60_000));
    const asked = phone.photoTaken();
    await wait(8000);
    mockTellFix!(fixAt(45.2, 6));
    await wait(10);
    expect(await asked).toMatchObject({ lat: 45.2, headingDeg: null });
  });

  it('is better known roughly than not at all', async () => {
    const phone = followPhone();
    await wait(0);
    mockTellFix!(fixAt(45.1, 65));
    const asked = phone.photoTaken();
    await wait(13_000);
    expect(await asked).toMatchObject({ lat: 45.1, accuracyMeters: 65 });
  });

  it('stays unknown when the phone never says, or may not', async () => {
    const phone = followPhone();
    await wait(0);
    // From before a long drive
    mockTellFix!(fixAt(45.1, 5, 600_000));
    const asked = phone.photoTaken();
    await wait(13_000);
    expect(await asked).toBeNull();
    mockAllowed = 'denied';
    const other = followPhone();
    other.photoComing();
    const refused = other.photoTaken();
    await wait(13_000);
    expect(await refused).toBeNull();
  });

  it('can be asked for when the camera opens', async () => {
    mockAllowed = 'undetermined';
    const phone = followPhone();
    await wait(0);
    expect(mockTellFix).toBeNull();
    mockAllowed = 'granted';
    phone.photoComing();
    await wait(0);
    mockTellFix!(fixAt(45.4, 4));
    const asked = phone.photoTaken();
    await wait(1000);
    expect(await asked).toMatchObject({ lat: 45.4 });
  });
});

describe('which way a photo was taken', () => {
  it('needs both readings to agree', () => {
    expect(facing(350, 10)).toBe(0);
    expect(facing(10, 350)).toBe(0);
    expect(facing(90, 270)).toBeNull();
    expect(facing(null, 45)).toBe(45);
    expect(facing(45, null)).toBe(45);
    expect(facing(null, null)).toBeNull();
  });
});
