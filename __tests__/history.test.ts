import { getSessionHistory } from '../src/services/firebase';
import { loadHistory, mergeHistory } from '../src/services/history';
import { saveEndedSessions } from '../src/services/localSession';
import type { ParkingSession } from '../src/types';

jest.mock('../src/services/firebase', () => ({ getSessionHistory: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
}));

const START = new Date(2026, 11, 23, 10, 0);
const past = (id: string, hoursAgo: number, overrides: Partial<ParkingSession> = {}): ParkingSession => ({
  id, spotId: 'x', userId: 'anna', lat: 45.4, lng: -75.7, active: false, leaveBy: null,
  startTime: new Date(START.getTime() - hoursAgo * 3_600_000),
  endTime: new Date(START.getTime() - (hoursAgo - 1) * 3_600_000),
  ...overrides,
});

describe('mergeHistory', () => {
  it('lists each stay once, newest first, trusting the phone for what it still holds', () => {
    const merged = mergeHistory(
      [past('server', 5), past('both', 3, { spotCity: 'server copy' })],
      [past('both', 3, { spotCity: 'phone copy' }), past('phone', 1, { userId: '' })],
      'anna',
    );
    expect(merged.map(s => s.id)).toEqual(['phone', 'both', 'server']);
    expect(merged[1].spotCity).toBe('phone copy');
  });

  it('never shows another account\'s parking', () => {
    expect(mergeHistory([], [past('ben', 1, { userId: 'ben' })], 'anna')).toEqual([]);
  });
});

describe('loadHistory', () => {
  beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('shows what the phone has when the server does not answer', async () => {
    (getSessionHistory as jest.Mock).mockRejectedValue(new Error('timed out'));
    await saveEndedSessions([past('phone', 1, { localOnly: true })]);
    const history = await loadHistory('anna');
    expect(history.offline).toBe(true);
    expect(history.sessions.map(s => s.id)).toEqual(['phone']);
  });
});
