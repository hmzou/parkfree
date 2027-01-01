import { exactVersion, fetchUpdate, lastUpdate, onReturn, storeVersion } from '../src/services/appUpdates';

jest.mock('expo-updates', () => ({
  __esModule: true,
  updateId: '3f9a1c20-1111-4222-8333-444455556666',
  createdAt: new Date(2027, 0, 1, 10, 12),
  checkForUpdateAsync: jest.fn(),
  fetchUpdateAsync: jest.fn(async () => ({ isNew: true })),
}));
jest.mock('expo-application', () => ({ __esModule: true }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0' } } }));

const updates = jest.requireMock('expo-updates');
const store = jest.requireMock('expo-application');
const minutes = (count: number) => count * 60_000;

beforeEach(() => {
  Object.assign(updates, { isEnabled: true, isEmbeddedLaunch: true });
  Object.assign(store, { nativeApplicationVersion: '1.0.0', nativeBuildVersion: '20' });
  updates.fetchUpdateAsync.mockClear();
});

describe('coming back to the app', () => {
  it('starts a newer version only after a long break', () => {
    expect(onReturn({ waiting: true, awayMs: minutes(31), askedMsAgo: minutes(31) })).toBe('restart');
    expect(onReturn({ waiting: true, awayMs: minutes(5), askedMsAgo: minutes(200) })).toBeNull();
  });

  it('asks for one now and then, never at every glance', () => {
    expect(onReturn({ waiting: false, awayMs: minutes(1), askedMsAgo: minutes(16) })).toBe('ask');
    expect(onReturn({ waiting: false, awayMs: minutes(1), askedMsAgo: minutes(3) })).toBeNull();
  });
});

describe('asking for an update', () => {
  it('downloads what is new, and learns when an update was taken back', async () => {
    updates.checkForUpdateAsync.mockResolvedValueOnce({ isAvailable: false, isRollBackToEmbedded: false });
    await fetchUpdate();
    expect(updates.fetchUpdateAsync).not.toHaveBeenCalled();

    updates.checkForUpdateAsync.mockResolvedValueOnce({ isAvailable: true, isRollBackToEmbedded: false });
    await fetchUpdate();
    updates.checkForUpdateAsync.mockResolvedValueOnce({ isAvailable: false, isRollBackToEmbedded: true });
    await fetchUpdate();
    expect(updates.fetchUpdateAsync).toHaveBeenCalledTimes(2);
  });
});

describe('the version', () => {
  it('is the one of the store, with the running update for us', () => {
    expect(storeVersion()).toBe('1.0.0 (20)');
    expect(exactVersion()).toBe('1.0.0 (20)');
    updates.isEmbeddedLaunch = false;
    expect(exactVersion()).toBe('1.0.0 (20) 3f9a1c');
  });

  it('fits into what firestore.rules accept', () => {
    Object.assign(store, { nativeApplicationVersion: '10.10.10', nativeBuildVersion: '1234' });
    updates.isEmbeddedLaunch = false;
    expect(exactVersion().length).toBeLessThanOrEqual(20);
  });

  it('has no build number in a browser, and no date without updates', () => {
    Object.assign(store, { nativeApplicationVersion: null, nativeBuildVersion: null });
    expect(storeVersion()).toBe('1.0.0');
    expect(lastUpdate()).toBe(updates.createdAt);
    updates.isEnabled = false;
    expect(lastUpdate()).toBeNull();
  });
});
