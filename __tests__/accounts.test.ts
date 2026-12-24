import { authErrorKey, availableProviders, isEmail, validateSignUp } from '../src/services/auth';

jest.mock('../src/services/firebase', () => ({ auth: {}, db: {} }));
jest.mock('firebase/auth', () => ({
  EmailAuthProvider: {},
  GoogleAuthProvider: class {},
  OAuthProvider: class {},
}));
jest.mock('firebase/firestore', () => ({}));

describe('validateSignUp', () => {
  const ok = { name: 'Hamza', email: 'h@example.com', password: 'parking123', confirm: 'parking123' };
  it('accepts a complete form', () => expect(validateSignUp(ok)).toBeNull());
  it('needs a name', () => expect(validateSignUp({ ...ok, name: ' ' })).toBe('account.errors.nameShort'));
  it('needs a real email', () => expect(validateSignUp({ ...ok, email: 'nope' })).toBe('account.errors.emailInvalid'));
  it('needs 8+ characters', () => {
    expect(validateSignUp({ ...ok, password: 'ab1', confirm: 'ab1' })).toBe('account.errors.passwordShort');
  });
  it('needs letters and numbers', () => {
    expect(validateSignUp({ ...ok, password: 'abcdefgh', confirm: 'abcdefgh' })).toBe('account.errors.passwordWeak');
  });
  it('needs matching passwords', () => {
    expect(validateSignUp({ ...ok, confirm: 'parking124' })).toBe('account.errors.passwordMismatch');
  });
});

describe('isEmail', () => {
  it('trims and checks the shape', () => {
    expect(isEmail(' a@b.ca ')).toBe(true);
    expect(isEmail('a@b')).toBe(false);
    expect(isEmail('a b@c.com')).toBe(false);
  });
});

describe('authErrorKey', () => {
  it('turns Firebase codes into messages', () => {
    expect(authErrorKey({ code: 'auth/email-already-in-use' })).toBe('account.errors.emailInUse');
    expect(authErrorKey({ code: 'auth/invalid-credential' })).toBe('account.errors.wrongCredentials');
    expect(authErrorKey({ code: 'auth/operation-not-allowed' })).toBe('account.errors.providerOff');
    expect(authErrorKey({ code: 'auth/popup-closed-by-user' })).toBe('account.errors.cancelled');
    expect(authErrorKey(new Error('?'))).toBe('account.errors.generic');
  });
});

describe('availableProviders', () => {
  it('shows no provider buttons until they are configured (email always works)', () => {
    expect(availableProviders('web')).toEqual([]);
    expect(availableProviders('ios')).toEqual([]);
    expect(availableProviders('android')).toEqual([]);
  });

  /** The buttons an app built with these settings shows on each platform */
  const buttonsWith = (extra: Record<string, unknown>) => {
    let shown: Record<string, string[]> = {};
    jest.isolateModules(() => {
      jest.doMock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra } } }));
      const auth = jest.requireActual<typeof import('../src/services/auth')>('../src/services/auth');
      shown = Object.fromEntries(['android', 'ios', 'web'].map(os => [os, auth.availableProviders(os)]));
    });
    jest.dontMock('expo-constants');
    return shown;
  };

  it('keeps Google off the iPhone until its own client id is there', () => {
    expect(buttonsWith({ googleWebClientId: 'web-id', appleSignIn: true }))
      .toEqual({ android: ['google'], ios: ['apple'], web: ['google', 'apple'] });
    expect(buttonsWith({ googleWebClientId: 'web-id', googleIosClientId: 'ios-id', appleSignIn: true }))
      .toEqual({ android: ['google'], ios: ['google', 'apple'], web: ['google', 'apple'] });
  });

  it('shows no other company on the iPhone without Apple next to it, as Apple asks', () => {
    expect(buttonsWith({ googleWebClientId: 'web-id', googleIosClientId: 'ios-id', microsoftClientId: 'ms-id' }))
      .toEqual({ android: ['google', 'microsoft'], ios: [], web: ['google', 'microsoft'] });
  });
});
