import { photoToSend, pickPhoto } from '../src/services/pickPhoto';

const mockPicker = {
  requestCameraPermissionsAsync: jest.fn(), launchCameraAsync: jest.fn(), launchImageLibraryAsync: jest.fn(),
};
const mockShrink = jest.fn();
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: () => mockPicker.requestCameraPermissionsAsync(),
  launchCameraAsync: (options: unknown) => mockPicker.launchCameraAsync(options),
  launchImageLibraryAsync: (options: unknown) => mockPicker.launchImageLibraryAsync(options),
}));
jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: (...args: unknown[]) => mockShrink(...args),
  SaveFormat: { JPEG: 'jpeg' },
}));

beforeEach(() => [...Object.values(mockPicker), mockShrink].forEach(fn => fn.mockReset()));

describe('pickPhoto', () => {
  it('asks for the camera, and only for the camera', async () => {
    mockPicker.requestCameraPermissionsAsync.mockResolvedValue({ granted: false });
    expect(await pickPhoto('camera')).toBe('denied');
    expect(mockPicker.launchCameraAsync).not.toHaveBeenCalled();
    mockPicker.launchImageLibraryAsync.mockResolvedValue({ canceled: true, assets: null });
    expect(await pickPhoto('gallery')).toBeNull();
    expect(mockPicker.requestCameraPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it('gives the photo and how it is turned', async () => {
    mockPicker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true });
    mockPicker.launchCameraAsync.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.jpg', width: 3000, height: 4000 }] });
    expect(await pickPhoto('camera')).toEqual({ uri: 'file:///a.jpg', wide: false });
    // Never the place the camera wrote into it
    expect(mockPicker.launchCameraAsync).toHaveBeenCalledWith(expect.objectContaining({ exif: false }));
  });
});

describe('photoToSend', () => {
  it('shrinks the longer side', async () => {
    mockShrink.mockResolvedValue({ base64: 'small' });
    expect(await photoToSend({ uri: 'a', wide: true })).toBe('small');
    await photoToSend({ uri: 'a', wide: false });
    expect(mockShrink.mock.calls.map(call => call[1])).toEqual([[{ resize: { width: 1280 } }], [{ resize: { height: 1280 } }]]);
  });

  it('presses harder when the database would refuse it, and then gives up', async () => {
    mockShrink.mockResolvedValueOnce({ base64: 'x'.repeat(900_001) }).mockResolvedValueOnce({ base64: 'smaller' });
    expect(await photoToSend({ uri: 'a', wide: true })).toBe('smaller');
    expect(mockShrink.mock.calls[1][2].compress).toBeLessThan(mockShrink.mock.calls[0][2].compress);
    mockShrink.mockResolvedValue({ base64: 'x'.repeat(900_001) });
    await expect(photoToSend({ uri: 'a', wide: true })).rejects.toThrow('too large');
  });
});
