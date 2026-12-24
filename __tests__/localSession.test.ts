import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  clearPastSessions,
  loadActiveSession,
  loadEndedSessions,
  loadPhoneEnds,
  reviveSession,
  saveActiveSession,
  saveEndedSessions,
  savePhoneEnd,
  sessionTimes,
} from '../src/services/localSession';
import type { ParkingSession } from '../src/types';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
}));

const START = new Date(2026, 11, 23, 10, 0);
const minutes = (n: number) => new Date(START.getTime() + n * 60_000);

const session = (overrides: Partial<ParkingSession> = {}): ParkingSession => ({
  id: 's1', spotId: 'osm_way_1', userId: 'anna', lat: 45.4, lng: -75.7, startTime: START, endTime: null, active: true,
  leaveBy: minutes(180), spotType: 'lot', spotCity: 'Ottawa', ...overrides,
});

beforeEach(() => AsyncStorage.clear());

describe('keeping sessions on the phone', () => {
  it('brings back the session in progress with real dates', async () => {
    await saveActiveSession(session());
    expect(await loadActiveSession()).toEqual(session());
    await saveActiveSession(null);
    expect(await loadActiveSession()).toBeNull();
  });

  it('ignores a damaged copy', async () => {
    await AsyncStorage.setItem('active_session_v1', '{"id":"s1","startTime":"yesterday"');
    expect(await loadActiveSession()).toBeNull();
    expect(reviveSession({ ...session(), startTime: 'not a date' })).toBeNull();
    expect(reviveSession({ ...session(), startTime: START.toISOString(), lat: 'x' })).toBeNull();
    expect(reviveSession(null)).toBeNull();
  });

  it('keeps the 50 most recent ended sessions', async () => {
    const ended = Array.from({ length: 60 }, (_, i) =>
      session({ id: `s${i}`, active: false, endTime: minutes(i) }));
    await saveEndedSessions(ended);
    const kept = await loadEndedSessions();
    expect(kept).toHaveLength(50);
    expect(kept[49].id).toBe('s59');
  });

  it('clears past parking but not the session in progress', async () => {
    await saveActiveSession(session());
    await saveEndedSessions([session({ id: 's0', active: false, endTime: START })]);
    await savePhoneEnd('s0', START);
    await clearPastSessions();
    expect(await loadEndedSessions()).toEqual([]);
    expect(await loadPhoneEnds()).toEqual({});
    expect(await loadActiveSession()).not.toBeNull();
  });
});

describe('sessionTimes', () => {
  const record = (phoneStart: Date) => ({ phoneStart: phoneStart.toISOString() }) as ParkingSession['record'];

  it('trusts the server when it heard right away', () => {
    const s = session({ endTime: minutes(60), record: record(minutes(-1)) });
    expect(sessionTimes(s, { s1: minutes(59).toISOString() })).toEqual({
      start: START, end: minutes(60), serverStart: null, serverEnd: null,
    });
  });

  it('uses the phone\'s times when the server heard late, and says so', () => {
    const s = session({ endTime: minutes(300), record: record(minutes(-40)) });
    expect(sessionTimes(s, { s1: minutes(90).toISOString() })).toEqual({
      start: minutes(-40), end: minutes(90), serverStart: START, serverEnd: minutes(300),
    });
  });

  it('ignores a phone clock that runs ahead', () => {
    const s = session({ record: record(minutes(30)) });
    expect(sessionTimes(s).start).toEqual(START);
  });
});
