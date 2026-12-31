import { deleteAccount } from '../src/services/auth';
import { auth } from '../src/services/firebase';

/** What was done, in order */
const mockSteps: string[] = [];
const mockStep = (name: string) => { mockSteps.push(name); };
const mockDocs: Record<string, string[]> = { signPhotos: ['sign1'], sessions: ['a', 'b'] };

jest.mock('../src/services/firebase', () => ({
  auth: { currentUser: null, app: { options: { apiKey: 'made-up-key' } } },
  db: {},
  withTimeout: (promise: Promise<unknown>) => promise,
  firestoreSessions: {
    fetchActive: async () => ({ id: 'a' }),
    release: async ({ id }: { id: string }) => mockStep(`spot of ${id}`),
  },
}));
jest.mock('../src/services/localSession', () => ({ clearPastSessions: async () => mockStep('this phone') }));
jest.mock('../src/services/feedback', () => ({ deleteFeedback: async (uid: string) => mockStep(`feedback of ${uid}`) }));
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
  OAuthProvider: class { credential = ({ idToken }: { idToken: string }) => ({ idToken }); },
  reauthenticateWithCredential: async (_user: unknown, { password, idToken }: { password?: string; idToken?: string }) => {
    if (idToken) { mockStep(`confirmed by ${idToken}`); return; }
    if (password !== 'made-up-1') throw Object.assign(new Error('no'), { code: 'auth/invalid-credential' });
    mockStep('confirmed');
  },
  reauthenticateWithPopup: async () => mockStep('signed in again'),
  deleteUser: async () => mockStep('account'),
}));

const mockAppleSheet = jest.fn();
jest.mock('expo-apple-authentication', () => ({
  isAvailableAsync: async () => true,
  signInAsync: () => mockAppleSheet(),
  AppleAuthenticationScope: {},
}));
jest.mock('expo-crypto', () => ({
  getRandomValues: (bytes: Uint8Array) => bytes,
  digestStringAsync: async () => 'hashed',
  CryptoDigestAlgorithm: {},
}));

function signIn(providerIds: string | string[], minutesAgo: number) {
  Object.assign(auth, {
    currentUser: {
      uid: 'u1',
      email: 'driver@example.com',
      providerData: [providerIds].flat().map(providerId => ({ providerId })),
      metadata: {},
      getIdToken: async () => 'firebase-token',
      getIdTokenResult: async () => ({ authTime: new Date(Date.now() - minutesAgo * 60_000).toUTCString() }),
    },
  });
}

const EVERYTHING = [
  'spot of a', 'signReports/sign1', 'signPhotos/sign1', 'sessions/a', 'sessions/b', 'feedback of u1', 'this phone', 'account',
];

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

  describe('with Apple, on an iPhone', () => {
    const DATA = EVERYTHING.slice(0, -1);
    const appleServer = jest.fn();
    const realFetch = global.fetch;

    beforeEach(() => {
      mockAppleSheet.mockReset().mockResolvedValue({ identityToken: 'Apple', authorizationCode: 'apple-code' });
      appleServer.mockReset().mockImplementation(async () => { mockStep('Apple link'); return { ok: true }; });
      global.fetch = appleServer;
    });
    afterEach(() => { global.fetch = realFetch; });

    it('asks again, even right after a sign-in, and cancels the link with Apple', async () => {
      signIn('apple.com', 1);
      await deleteAccount();
      expect(mockSteps).toEqual(['confirmed by Apple', ...DATA, 'Apple link', 'account']);
      const [url, request] = appleServer.mock.calls[0];
      expect(url).toBe('https://identitytoolkit.googleapis.com/v2/accounts:revokeToken?key=made-up-key');
      expect(JSON.parse(request.body)).toEqual({
        providerId: 'apple.com', tokenType: 'CODE', token: 'apple-code', idToken: 'firebase-token',
      });
    });

    it('checks the password first when the account has one too', async () => {
      signIn(['password', 'apple.com'], 60);
      await expect(deleteAccount('made-up-2')).rejects.toMatchObject({ code: 'auth/invalid-credential' });
      expect(mockAppleSheet).not.toHaveBeenCalled();
      await deleteAccount('made-up-1');
      expect(mockSteps).toEqual(['confirmed', 'confirmed by Apple', ...DATA, 'Apple link', 'account']);
    });

    it('touches nothing when Apple\'s sheet is closed', async () => {
      signIn('apple.com', 60);
      mockAppleSheet.mockRejectedValue(Object.assign(new Error('closed'), { code: 'ERR_REQUEST_CANCELED' }));
      await expect(deleteAccount()).rejects.toMatchObject({ code: 'cancelled' });
      expect(mockSteps).toEqual([]);
    });

    it.each([
      ['refuses', async () => ({ ok: false, status: 400 })],
      ['can\'t be reached', async () => { throw new Error('offline'); }],
    ])('still deletes the account when Apple\'s side %s', async (_label, answer) => {
      signIn('apple.com', 60);
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      appleServer.mockImplementation(answer);
      await deleteAccount();
      expect(mockSteps).toEqual(['confirmed by Apple', ...EVERYTHING]);
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
    });
  });
});
