import { orAskAgain, PhonePosition } from '../src/services/position';

const mockAsk = jest.fn();

jest.mock('expo-location', () => ({
  Accuracy: { Highest: 6 },
  requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
  getHeadingAsync: async () => ({ trueHeading: 90, magHeading: 80 }),
  getCurrentPositionAsync: () => mockAsk(),
}));

const place = (lat: number): PhonePosition => ({ lat, lng: -75.69, accuracyMeters: 5, headingDeg: 90 });
const answer = (lat: number) => ({ coords: { latitude: lat, longitude: -75.69, accuracy: 5 } });

beforeEach(() => {
  jest.useFakeTimers();
  mockAsk.mockReset();
});

afterEach(() => jest.useRealTimers());

describe('where a photo was taken', () => {
  it('is where the phone was while the camera was open', async () => {
    expect(await orAskAgain(Promise.resolve(place(45.1)))).toEqual(place(45.1));
    expect(mockAsk).not.toHaveBeenCalled();
  });

  it('is asked again after the camera, when Android kept it to itself', async () => {
    mockAsk.mockResolvedValue(answer(45.2));
    expect(await orAskAgain(Promise.resolve(null))).toEqual(place(45.2));
    // still waiting for an answer that never comes
    expect(await orAskAgain(new Promise(() => {}))).toEqual(place(45.2));
  });

  it('takes whichever answer comes first', async () => {
    let tell: (where: PhonePosition | null) => void = () => {};
    mockAsk.mockReturnValue(new Promise(() => {}));
    const asked = orAskAgain(new Promise(resolve => { tell = resolve; }));
    await Promise.resolve();
    tell(place(45.3));
    expect(await asked).toEqual(place(45.3));
  });

  it('stays unknown when the phone never says', async () => {
    mockAsk.mockRejectedValue(new Error('no signal'));
    expect(await orAskAgain(Promise.resolve(null))).toBeNull();
  });
});
