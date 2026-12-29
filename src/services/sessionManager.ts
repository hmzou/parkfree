import type { ParkingRecord, ParkingSession } from '../types';
import { LATE_AFTER_MS } from './localSession';

/**
 * Starting and ending parking works without a connection: the phone's copy
 * changes first and the server is told afterwards, as often as it takes.
 *
 * Session ids are made on the phone, so repeating a write that did get through
 * can't create a second session.
 */

export interface NewParking {
  /** Public id of the spot: a map pin, or a point on the street (see streetSpotId) */
  spotId: string;
  /** Exact position, private to the driver */
  lat: number;
  lng: number;
  /** When the car must move; null = no limit known */
  leaveBy: Date | null;
  spotType: string;
  spotCity: string;
  /** The street's name; null to say "Parking lot · Gatineau" in the app's language */
  label: string | null;
  record?: ParkingRecord;
}

export interface SessionServer {
  newId(): string;
  /** Resolves to the user id, creating an anonymous user when there is none */
  signIn(): Promise<string>;
  create(session: ParkingSession, uid: string): Promise<void>;
  /** Null when the server has no such session for this user. Rejects when offline. */
  fetch(id: string): Promise<ParkingSession | null>;
  fetchActive(uid: string): Promise<ParkingSession | null>;
  end(id: string, hitLimit: boolean): Promise<void>;
  /** Show the spot as taken / free again on other drivers' maps */
  hold(session: ParkingSession): Promise<void>;
  release(session: ParkingSession): Promise<void>;
}

export interface SessionStore {
  loadActive(): Promise<ParkingSession | null>;
  saveActive(session: ParkingSession | null): Promise<void>;
  loadEnded(): Promise<ParkingSession[]>;
  saveEnded(sessions: ParkingSession[]): Promise<void>;
  savePhoneEnd(sessionId: string, endedAt: Date): Promise<void>;
}

/** The server said no, as opposed to not answering. Trying again won't help. */
function isRefused(err: unknown): boolean {
  const code = String((err as { code?: unknown } | null)?.code ?? '');
  return code === 'permission-denied' || code === 'invalid-argument';
}

export class SessionManager {
  private active: ParkingSession | null = null;
  private loading: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  private syncing: Promise<void> | null = null;
  private again = false;
  private uid: string | null = null;

  constructor(
    private server: SessionServer,
    private store: SessionStore,
    private clock: () => Date = () => new Date(),
  ) {}

  getSession = (): ParkingSession | null => this.active;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private async setActive(next: ParkingSession | null): Promise<void> {
    this.active = next;
    this.listeners.forEach(listener => listener());
    await this.store.saveActive(next);
  }

  /** Reads the phone's copy, once. */
  load(): Promise<void> {
    this.loading ??= this.store.loadActive().then(session => {
      if (session && !this.active) {
        this.active = session;
        this.listeners.forEach(listener => listener());
      }
    });
    return this.loading;
  }

  async start(parking: NewParking): Promise<ParkingSession> {
    // One car, one session: parking again means the car has moved
    await this.end();
    const startTime = this.clock();
    const session: ParkingSession = {
      ...parking,
      record: parking.record && { ...parking.record, phoneStart: startTime.toISOString() },
      id: this.server.newId(),
      userId: '',
      startTime,
      endTime: null,
      active: true,
      pending: true,
    };
    await this.setActive(session);
    return session;
  }

  /** Always works: neither the network nor the server can keep a driver "parked". */
  async end(): Promise<void> {
    await this.load();
    const session = this.active;
    if (!session) return;
    const endTime = this.clock();
    // The limit the driver was shown: their own countdown may end before or after it
    const limit = session.record ? session.record.leaveBy : session.leaveBy;
    const ended: ParkingSession = {
      ...session,
      endTime,
      active: false,
      hitLimit: !!limit && endTime > new Date(limit),
    };
    await this.store.saveEnded([...await this.store.loadEnded(), ended]);
    await this.setActive(null);
  }

  /**
   * After signing in: picks up a session started on another phone, or drops one
   * that was ended there. `null` means signed out; the phone's session stays.
   */
  async setUser(uid: string | null): Promise<void> {
    this.uid = uid;
    await this.load();
    if (!uid) return;
    const local = this.active;
    if (!local) {
      const remote = await this.server.fetchActive(uid);
      const endedHere = (await this.store.loadEnded()).some(s => s.id === remote?.id);
      if (remote && !endedHere && !this.active) await this.setActive(remote);
      return;
    }
    if (local.pending || local.localOnly || local.userId !== uid) return;
    const remote = await this.server.fetch(local.id);
    if (remote && !remote.active && this.active?.id === local.id) await this.setActive(null);
  }

  /** Tells the server what it missed. Rejects when it can't be reached: try again later. */
  sync(): Promise<void> {
    if (this.syncing) {
      this.again = true;
      return this.syncing;
    }
    this.syncing = (async () => {
      try {
        do {
          this.again = false;
          await this.syncOnce();
        } while (this.again);
      } finally {
        this.syncing = null;
      }
    })();
    return this.syncing;
  }

  /** Sessions of another account wait on this phone until that account is back. */
  private async waitingToEnd(uid: string | null): Promise<ParkingSession[]> {
    return (await this.store.loadEnded())
      .filter(s => !s.localOnly && (!s.userId || s.userId === uid));
  }

  private async syncOnce(): Promise<void> {
    await this.load();
    if (!this.active?.pending && (await this.waitingToEnd(this.uid)).length === 0) return;

    const uid = await this.server.signIn();
    this.uid = uid;
    // Ended sessions first, so a spot freed here can be taken again below
    for (const session of await this.waitingToEnd(uid)) await this.syncEnded(session, uid);

    const session = this.active;
    if (!session?.pending) return;
    const saved = await this.syncStart(session, uid);
    // The driver may have left while this was being sent; the ended copy goes next
    if (this.active?.id === session.id) await this.setActive({ ...this.active, ...saved });
    else this.again = true;
  }

  private async syncStart(session: ParkingSession, uid: string): Promise<Partial<ParkingSession>> {
    try {
      await this.server.create(session, uid);
    } catch (err) {
      if (!isRefused(err)) throw err;
      // An earlier try may have arrived after all: times can't be written twice
      if (!await this.server.fetch(session.id)) {
        console.warn('The server refused this session, keeping it on the phone:', err);
        return { userId: uid, pending: false, localOnly: true };
      }
    }
    // Another driver's old hold can block this one. The car is still here.
    await this.server.hold(session).catch(err => console.warn('Spot not shown as taken:', err));
    return { userId: uid, pending: false };
  }

  private async syncEnded(session: ParkingSession, uid: string): Promise<void> {
    const keepOnPhone = () => this.updateEnded(session.id, { userId: uid, pending: false, localOnly: true });
    const remote = await this.server.fetch(session.id);
    if (!remote) return keepOnPhone();
    if (remote.active) {
      try {
        await this.server.end(session.id, !!session.hitLimit);
      } catch (err) {
        if (isRefused(err)) return keepOnPhone();
        throw err;
      }
      const endedAt = session.endTime!;
      if (this.clock().getTime() - endedAt.getTime() > LATE_AFTER_MS) {
        await this.store.savePhoneEnd(session.id, endedAt);
      }
    }
    await this.server.release(session).catch(err => console.warn('Spot not freed yet:', err));
    await this.updateEnded(session.id, null);
  }

  /** Changes one ended session; null removes it because the server has it now. */
  private async updateEnded(id: string, change: Partial<ParkingSession> | null): Promise<void> {
    const list = await this.store.loadEnded();
    await this.store.saveEnded(
      change ? list.map(s => (s.id === id ? { ...s, ...change } : s)) : list.filter(s => s.id !== id),
    );
  }
}
