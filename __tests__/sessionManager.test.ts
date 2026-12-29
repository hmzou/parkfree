import { NewParking, SessionManager, SessionServer, SessionStore } from '../src/services/sessionManager';
import type { ParkingRecord, ParkingSession } from '../src/types';

const START = new Date(2026, 11, 23, 10, 0);
const PARKING: NewParking = {
  spotId: 'street_45.40000_-75.70000',
  lat: 45.40002,
  lng: -75.70001,
  leaveBy: new Date(2026, 11, 23, 13, 0),
  spotType: 'street',
  spotCity: 'Ottawa',
  label: 'Glebe Ave · Ottawa',
};

const RECORD: ParkingRecord = {
  road: 'Glebe Ave', city: 'Ottawa', kind: 'street', basis: 'default', verdict: '',
  leaveBy: PARKING.leaveBy!.toISOString(), maxstay: null, positionSource: 'map', accuracyMeters: null, dataAsOf: null, locale: 'en',
};

const refused = () => Object.assign(new Error('refused'), { code: 'permission-denied' });

/** Firestore as the app sees it, with a switch for the connection. */
class FakeServer implements SessionServer {
  online = true;
  uid = 'anna';
  sessions = new Map<string, ParkingSession>();
  held = new Map<string, string>();
  refuseCreate = false;
  loseNextReply = false;
  private ids = 0;

  constructor(private clock: () => Date) {}

  private reach() {
    if (!this.online) throw new Error('offline');
  }
  newId() { return `s${++this.ids}`; }
  async signIn() { this.reach(); return this.uid; }
  async create(session: ParkingSession, uid: string) {
    this.reach();
    if (this.refuseCreate || this.sessions.has(session.id)) throw refused();
    this.sessions.set(session.id, { ...session, userId: uid, startTime: this.clock(), pending: undefined });
    if (this.loseNextReply) {
      this.loseNextReply = false;
      throw new Error('timed out');
    }
  }
  async fetch(id: string) { this.reach(); return this.sessions.get(id) ?? null; }
  async fetchActive(uid: string) {
    this.reach();
    return [...this.sessions.values()].find(s => s.active && s.userId === uid) ?? null;
  }
  async end(id: string, hitLimit: boolean) {
    this.reach();
    this.sessions.set(id, { ...this.sessions.get(id)!, active: false, endTime: this.clock(), hitLimit });
  }
  async hold(session: ParkingSession) { this.reach(); this.held.set(session.spotId, session.id); }
  async release(session: ParkingSession) {
    this.reach();
    if (this.held.get(session.spotId) === session.id) this.held.delete(session.spotId);
  }
}

class FakePhone implements SessionStore {
  active: ParkingSession | null = null;
  ended: ParkingSession[] = [];
  phoneEnds: Record<string, string> = {};
  async loadActive() { return this.active; }
  async saveActive(session: ParkingSession | null) { this.active = session; }
  async loadEnded() { return this.ended; }
  async saveEnded(sessions: ParkingSession[]) { this.ended = sessions; }
  async savePhoneEnd(id: string, at: Date) { this.phoneEnds[id] = at.toISOString(); }
}

function setUp() {
  let now = START;
  const clock = () => now;
  const server = new FakeServer(clock);
  const phone = new FakePhone();
  return {
    server,
    phone,
    manager: new SessionManager(server, phone, clock),
    /** The same phone after the app was closed */
    restart: () => new SessionManager(server, phone, clock),
    after: (minutes: number) => { now = new Date(now.getTime() + minutes * 60_000); },
  };
}

beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

describe('with a connection', () => {
  it('starts, shows the spot as taken, and frees it again', async () => {
    const { manager, server, phone, after } = setUp();
    const { id } = await manager.start(PARKING);
    await manager.sync();
    expect(manager.getSession()).toMatchObject({ id, userId: 'anna', pending: false });
    expect(server.held.get(PARKING.spotId)).toBe(id);

    after(60);
    await manager.end();
    expect(manager.getSession()).toBeNull();
    await manager.sync();
    expect(server.sessions.get(id)).toMatchObject({ active: false, hitLimit: false });
    expect(server.held.size).toBe(0);
    expect(phone.ended).toEqual([]);
    expect(phone.phoneEnds).toEqual({});
  });

  it('notes that the car stayed past the limit', async () => {
    const { manager, server, after } = setUp();
    const { id } = await manager.start(PARKING);
    await manager.sync();
    after(181);
    await manager.end();
    await manager.sync();
    expect(server.sessions.get(id)?.hitLimit).toBe(true);
  });

  it('goes by the limit the driver was shown, not by their countdown', async () => {
    const { manager, server, after } = setUp();
    const record = { ...RECORD, leaveBy: null };
    const { id } = await manager.start({ ...PARKING, record });
    await manager.sync();
    after(181);
    await manager.end();
    await manager.sync();
    expect(server.sessions.get(id)?.hitLimit).toBe(false);
  });

  it('ends the first session when the car is parked somewhere else', async () => {
    const { manager, server } = setUp();
    const first = await manager.start(PARKING);
    await manager.sync();
    const second = await manager.start({ ...PARKING, spotId: 'osm_way_9', spotType: 'lot' });
    await manager.sync();
    expect(server.sessions.get(first.id)?.active).toBe(false);
    expect(server.sessions.get(second.id)?.active).toBe(true);
    expect([...server.held.keys()]).toEqual(['osm_way_9']);
  });
});

describe('without a connection', () => {
  it('parks and leaves on the phone alone, then tells the server', async () => {
    const { manager, server, phone, after } = setUp();
    server.online = false;
    const { id } = await manager.start(PARKING);
    await expect(manager.sync()).rejects.toThrow('offline');
    expect(manager.getSession()).toMatchObject({ id, pending: true });

    after(30);
    server.online = true;
    await manager.sync();
    expect(manager.getSession()).toMatchObject({ pending: false, userId: 'anna' });
    // The phone keeps the time the car was really parked
    expect(manager.getSession()?.startTime).toEqual(START);
    expect(phone.active?.id).toBe(id);
  });

  it('remembers when the car really left', async () => {
    const { manager, server, phone, after } = setUp();
    const { id } = await manager.start(PARKING);
    await manager.sync();
    server.online = false;
    after(60);
    await manager.end();
    await expect(manager.sync()).rejects.toThrow('offline');
    expect(phone.ended).toHaveLength(1);

    after(300);
    server.online = true;
    await manager.sync();
    expect(server.sessions.get(id)?.active).toBe(false);
    expect(phone.phoneEnds[id]).toBe(new Date(START.getTime() + 60 * 60_000).toISOString());
    expect(phone.ended).toEqual([]);
  });

  it('keeps a stay the server never heard of in this phone\'s history', async () => {
    const { manager, server, phone, after } = setUp();
    server.online = false;
    const { id } = await manager.start(PARKING);
    after(20);
    await manager.end();
    server.online = true;
    await manager.sync();
    expect(server.sessions.size).toBe(0);
    expect(phone.ended).toMatchObject([{ id, localOnly: true, userId: 'anna' }]);
    // …and doesn't ask about it again
    server.online = false;
    await manager.sync();
  });

  it('survives a restart', async () => {
    const { manager, server, restart } = setUp();
    server.online = false;
    const { id } = await manager.start(PARKING);
    const reopened = restart();
    await reopened.load();
    expect(reopened.getSession()?.id).toBe(id);
    server.online = true;
    await reopened.sync();
    expect(server.sessions.get(id)?.active).toBe(true);
  });
});

describe('when replies get lost', () => {
  it('does not start a second session', async () => {
    const { manager, server } = setUp();
    server.loseNextReply = true;
    const { id } = await manager.start(PARKING);
    await expect(manager.sync()).rejects.toThrow('timed out');
    await manager.sync();
    expect([...server.sessions.keys()]).toEqual([id]);
    expect(manager.getSession()).toMatchObject({ pending: false, userId: 'anna' });
    expect(manager.getSession()?.localOnly).toBeUndefined();
  });

  it('ends a session whose start did arrive', async () => {
    const { manager, server, phone } = setUp();
    server.loseNextReply = true;
    const { id } = await manager.start(PARKING);
    await expect(manager.sync()).rejects.toThrow('timed out');
    await manager.end();
    await manager.sync();
    expect(server.sessions.get(id)?.active).toBe(false);
    expect(phone.ended).toEqual([]);
  });

  it('keeps the countdown on the phone when the server refuses the session', async () => {
    const { manager, server } = setUp();
    server.refuseCreate = true;
    await manager.start(PARKING);
    await manager.sync();
    expect(manager.getSession()).toMatchObject({ localOnly: true, pending: false });
  });
});

describe('several phones or accounts', () => {
  it('picks up a session started on another phone', async () => {
    const { manager, server, restart } = setUp();
    const { id } = await manager.start(PARKING);
    await manager.sync();
    const other = new SessionManager(server, new FakePhone());
    await other.setUser('anna');
    expect(other.getSession()?.id).toBe(id);

    await other.end();
    await other.sync();
    // The first phone finds out when it is opened again
    const reopened = restart();
    await reopened.setUser('anna');
    expect(reopened.getSession()).toBeNull();
  });

  it('does not bring back a session that was just ended here', async () => {
    const { manager, server, restart } = setUp();
    await manager.start(PARKING);
    await manager.sync();
    server.online = false;
    await manager.end();
    server.online = true;
    const reopened = restart();
    await reopened.setUser('anna');
    expect(reopened.getSession()).toBeNull();
  });

  it('leaves another account\'s stay alone until that account is back', async () => {
    const { manager, server, phone } = setUp();
    const { id } = await manager.start(PARKING);
    await manager.sync();
    server.online = false;
    await manager.end();
    server.online = true;
    server.uid = 'ben';
    await manager.setUser('ben');
    await manager.sync();
    expect(server.sessions.get(id)?.active).toBe(true);
    expect(phone.ended).toHaveLength(1);
    server.uid = 'anna';
    await manager.setUser('anna');
    await manager.sync();
    expect(server.sessions.get(id)?.active).toBe(false);
  });

  it('keeps the countdown when signing out', async () => {
    const { manager } = setUp();
    const { id } = await manager.start(PARKING);
    await manager.sync();
    await manager.setUser(null);
    expect(manager.getSession()?.id).toBe(id);
  });
});
