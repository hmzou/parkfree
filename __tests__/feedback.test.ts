import { answerBlockage, blockedFromData } from '../src/services/blockageReports';
import type { Blockage } from '../src/services/blockages';
import { deleteFeedback, Feedback, submitFeedback } from '../src/services/feedback';

/** What was sent or deleted, in order */
const mockSteps: [string, Record<string, unknown>?][] = [];
let mockFound: { id: string; photo?: boolean }[] = [];
const mockCommit = jest.fn();

jest.mock('../src/services/firebase', () => ({
  db: {},
  ensureAnonymousAuth: async () => ({ uid: 'u1' }),
  reporterNear: async (uid: string) => `${uid} near`,
  withTimeout: (promise: Promise<unknown>) => promise,
}));
jest.mock('expo-crypto', () => ({
  digestStringAsync: async (_algorithm: unknown, text: string) => `#${text}`,
  CryptoDigestAlgorithm: {},
}));
jest.mock('firebase/firestore', () => {
  class Timestamp {
    date: Date;
    constructor(date: Date) { this.date = date; }
    static fromDate(date: Date) { return new Timestamp(date); }
    toDate() { return this.date; }
  }
  return {
    Timestamp,
    collection: (_db: unknown, name: string) => name,
    doc: (_db: unknown, name?: string, id?: string) => (name ? `${name}/${id}` : { id: 'new' }),
    serverTimestamp: () => 'now',
    query: (...parts: unknown[]) => parts,
    where: (...parts: unknown[]) => parts.join(' '),
    getDocsFromServer: async ([name, mine]: [string, string]) => {
      mockSteps.push([`find ${name} ${mine}`]);
      return { docs: mockFound.map(({ id, photo }) => ({ id, ref: `${name}/${id}`, data: () => ({ photo }) })) };
    },
    setDoc: async (path: string, data: Record<string, unknown>) => { mockSteps.push([path, data]); },
    deleteDoc: async (path: string) => { mockSteps.push([`delete ${path}`]); },
    writeBatch: () => {
      const writes: typeof mockSteps = [];
      return {
        set: (path: string, data: Record<string, unknown>) => { writes.push([path, data]); },
        commit: async () => { await mockCommit(); mockSteps.push(...writes); },
      };
    },
  };
});

const { Timestamp } = jest.requireMock('firebase/firestore');
const tonight = new Date(2026, 11, 31, 23, 59);
const place = { lat: 45.41234, lng: -75.69876, accuracyMeters: 8, road: 'BANK ST' };
const words = { kind: 'problem', message: 'Wrong here', appVersion: '1.0.0', platform: 'ios', locale: 'fr' } as const;
const feedback = (extra: Partial<Feedback> = {}): Feedback => ({ ...words, place: null, photo: null, blocked: null, ...extra });
const signed = { by: '#u1_feedback', createdAt: 'now' };

beforeEach(() => {
  mockSteps.length = 0;
  mockFound = [];
  mockCommit.mockReset();
});

describe('submitFeedback', () => {
  it('sends the words alone as before', async () => {
    await submitFeedback(feedback());
    expect(mockSteps).toEqual([['feedback/new', { ...words, ...signed }]]);
  });

  it('adds the place, and keeps the photo in a document of its own', async () => {
    await submitFeedback(feedback({ place, photo: 'JPEG' }));
    expect(mockSteps).toEqual([
      ['feedback/new', { ...words, ...place, photo: true, ...signed }],
      ['feedbackPhotos/new', { image: 'JPEG', createdAt: 'now' }],
    ]);
  });

  it('puts a blocked street on the map without the words, the photo or the sender', async () => {
    const mark = { lat: 45.4124, lng: -75.6988, road: 'BANK ST', reason: 'snow', until: tonight } as const;
    await submitFeedback(feedback({ kind: 'blocked', place, photo: 'JPEG', blocked: mark }));
    const until = new Timestamp(tonight);
    expect(mockSteps[0][1]).toEqual({ ...words, kind: 'blocked', ...place, photo: true, reason: 'snow', until, ...signed });
    expect(mockSteps[2]).toEqual([
      'blockages/#u1_blocked_45412:-75699_BANK ST',
      { ...mark, until, open: false, by: 'u1 near', createdAt: 'now' },
    ]);
  });

  it('says so when it fails', async () => {
    mockCommit.mockRejectedValue(new Error('offline'));
    await expect(submitFeedback(feedback())).rejects.toThrow('offline');
  });
});

describe('deleteFeedback', () => {
  it('deletes each photo before its message', async () => {
    mockFound = [{ id: 'a', photo: true }, { id: 'b' }];
    await deleteFeedback('u1');
    expect(mockSteps.map(([step]) => step)).toEqual([
      'find feedback by == #u1_feedback', 'delete feedbackPhotos/a', 'delete feedback/a', 'delete feedback/b',
    ]);
  });
});

describe('answerBlockage', () => {
  const now = new Date(2026, 11, 31, 14, 30);
  const nextWeek = new Date(2027, 0, 7, 23, 59);
  const blockage = (until: Date, lastUntil = until): Blockage => ({
    id: 'x', lat: 45.41234, lng: -75.69876, road: null, reason: 'works', until, reportedAt: now, drivers: 1, lastUntil,
  });
  const sent = () => mockSteps[0][1] as { until: { toDate: () => Date }; open: boolean };

  it('keeps it on the map at least for today', async () => {
    await answerBlockage(blockage(new Date(2026, 11, 31, 15, 0)), true, now);
    expect(sent()).toMatchObject({ open: false, reason: 'works', road: null });
    expect(sent().until.toDate()).toEqual(tonight);
    mockSteps.length = 0;
    await answerBlockage(blockage(nextWeek), true, now);
    expect(sent().until.toDate()).toEqual(nextWeek);
  });

  it('says it is clear for as long as anyone called it blocked', async () => {
    await answerBlockage(blockage(tonight, nextWeek), false, now);
    expect(sent().open).toBe(true);
    expect(sent().until.toDate()).toEqual(nextWeek);
  });

  it('reads back what it wrote', async () => {
    await answerBlockage(blockage(tonight), false, now);
    const [, data] = mockSteps[0];
    expect(blockedFromData('id', { ...data, createdAt: new Timestamp(now) })).toEqual({
      id: 'id', lat: 45.41234, lng: -75.69876, road: null, reason: 'works', open: true, until: tonight, by: 'u1 near', createdAt: now,
    });
    expect(blockedFromData('id', { ...data, reason: 'flood' })?.reason).toBe('other');
    expect(blockedFromData('id', { ...data, lat: 'here' })).toBeNull();
  });
});
