import { deleteAccount } from '../src/services/auth';
import { auth } from '../src/services/firebase';

/** What was done, in order */
const mockSteps: string[] = [];
const mockStep = (name: string) => { mockSteps.push(name); };
const mockDocs: Record<string, string[]> = { signPhotos: ['sign1'], sessions: ['a', 'b'] };

jest.mock('../src/services/firebase', () => ({
  auth: { currentUser: null },
  db: {},
  withTimeout: (promise: Promise<unknown>) => promise,
  firestoreSessions: {
    fetchActive: async () => ({ id: 'a' }),
    release: async ({ id }: { id: string }) => mockStep(`spot of ${id}`),
  },
}));
jest.mock('../src/services/localSession', () => ({ clearPastSessions: async () => mockStep('this phone') }));
jest.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => name,
  query: (name: string) => name,
  where: () => null,
  getDocsFromServer: async (name: string) => ({ docs: mockDocs[name].map(id => ({ id })) }),
  doc: (_db: unknown, name: string, id: string) => `${name}/${id}`,
  deleteDoc: async (path: string) => mockStep(path),
}));
jest.mock('firebase/auth', () => ({
  EmailAuthProvider: { credential: (email: string, password: string) => ({ email, password }) },
  GoogleAuthProvider: class {},
  OAuthProvider: class {},
  reauthenticateWithCredential: async (_user: unknown, { password }: { password: string }) => {
    if (password !== 'made-up-1') throw Object.assign(new Error('no'), { code: 'auth/invalid-credential' });
    mockStep('confirmed');
  },
  reauthenticateWithPopup: async () => mockStep('signed in again'),
  deleteUser: async () => mockStep('account'),
}));

function signIn(providerId: string, minutesAgo: number) {
  Object.assign(auth, {
    currentUser: {
      uid: 'u1',
      email: 'driver@example.com',
      providerData: [{ providerId }],
      metadata: {},
      getIdTokenResult: async () => ({ authTime: new Date(Date.now() - minutesAgo * 60_000).toUTCString() }),
    },
  });
}

const EVERYTHING = ['spot of a', 'signReports/sign1', 'signPhotos/sign1', 'sessions/a', 'sessions/b', 'this phone', 'account'];

beforeEach(() => { mockSteps.length = 0; });

describe('deleteAccount', () => {
  it.each([
    ['a wrong password', 'made-up-2', 'auth/invalid-credential'],
    ['no password', '', 'auth/missing-password'],
  ])('touches nothing with %s', async (_label, password, code) => {
    signIn('password', 1);
    await expect(deleteAccount(password)).rejects.toMatchObject({ code });
    expect(mockSteps).toEqual([]);
  });

  it('deletes everything, and the account last', async () => {
    signIn('password', 60);
    await deleteAccount('made-up-1');
    expect(mockSteps).toEqual(['confirmed', ...EVERYTHING]);
  });

  it('trusts a sign-in with Google from a moment ago', async () => {
    signIn('google.com', 1);
    await deleteAccount();
    expect(mockSteps).toEqual(EVERYTHING);
  });
});
