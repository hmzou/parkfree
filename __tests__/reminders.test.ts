import { describeSession } from '../src/components/TimerBar';
import { stepTime } from '../src/components/StayPicker';
import { setLocale } from '../src/i18n';
import { planReminders } from '../src/services/reminders';
import type { ParkingSession } from '../src/types';

const START = new Date(2026, 11, 23, 10, 0);
const minutes = (n: number) => new Date(START.getTime() + n * 60_000);

const parked = (overrides: Partial<ParkingSession> = {}): ParkingSession => ({
  id: 's1', spotId: 'x', userId: '', lat: 45.4, lng: -75.7, startTime: START, endTime: null, active: true,
  leaveBy: minutes(180), spotType: 'street', spotCity: 'Ottawa', label: 'av. Glebe Ave.', ...overrides,
});

beforeEach(() => setLocale('en'));

describe('planReminders', () => {
  it('warns before the limit and at the limit', () => {
    const [soon, up] = planReminders(parked(), 10, START);
    expect(soon).toMatchObject({ id: 'parking-soon', at: minutes(170) });
    expect(soon.body).toContain('10\u00a0min left on Glebe Ave · Ottawa');
    // Moving the car a few metres doesn't restart Ottawa's limit
    expect(soon.body).toContain('300 m');
    expect(up).toMatchObject({ id: 'parking-up', at: minutes(180) });
  });

  it('warns halfway through a stop too short for the usual warning', () => {
    const [soon] = planReminders(parked({ leaveBy: minutes(10) }), 15, START);
    expect(soon.at).toEqual(minutes(5));
  });

  it('gives the same plan after a restart, without repeating a warning', () => {
    expect(planReminders(parked(), 10, minutes(60))).toEqual(planReminders(parked(), 10, START));
    expect(planReminders(parked(), 10, minutes(172)).map(r => r.id)).toEqual(['parking-up']);
    expect(planReminders(parked(), 10, minutes(181))).toEqual([]);
  });

  it('asks once whether the car is still there when there is no limit', () => {
    const untimed = parked({ leaveBy: null, spotType: 'lot', spotCity: 'Gatineau', label: null });
    const [still] = planReminders(untimed, 10, START);
    expect(still).toMatchObject({ id: 'parking-still', at: minutes(180) });
    expect(still.body).toContain('Parking lot · Gatineau');
    expect(planReminders(untimed, 10, minutes(181))).toEqual([]);
  });

  it('only mentions the 300 m rule on Ottawa streets', () => {
    const [soon] = planReminders(parked({ spotCity: 'Gatineau' }), 10, START);
    expect(soon.body).not.toContain('300 m');
  });
});

describe('describeSession', () => {
  it('shows hours, then seconds in the last hour, then how late it is', () => {
    expect(describeSession(parked(), 10, START)).toMatchObject({ text: '3\u00a0h left', left: 1 });
    expect(describeSession(parked(), 10, minutes(150))).toMatchObject({ text: '30m 00s left' });
    expect(describeSession(parked(), 10, minutes(180))).toMatchObject({ text: "Time's up!", left: 0 });
    expect(describeSession(parked(), 10, minutes(195)).text).toBe('15\u00a0min over the limit');
  });

  it('turns yellow with the reminder', () => {
    const at165 = (warn: number) => describeSession(parked(), warn, minutes(165)).color;
    expect(at165(10)).not.toBe(at165(15));
  });

  it('counts up without a limit', () => {
    const s = describeSession(parked({ leaveBy: null }), 10, minutes(75));
    expect(s).toMatchObject({ text: 'Parked 1\u00a0h\u00a015\u00a0min · no time limit', left: null });
  });
});

describe('stepTime', () => {
  it('moves to the next or previous quarter hour', () => {
    expect(stepTime(minutes(7), 1)).toEqual(minutes(15));
    expect(stepTime(minutes(7), -1)).toEqual(minutes(0));
    expect(stepTime(minutes(15), 1)).toEqual(minutes(30));
    expect(stepTime(minutes(15), -1)).toEqual(minutes(0));
  });
});
