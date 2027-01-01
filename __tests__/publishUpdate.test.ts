import { readFileSync } from 'fs';
import { join } from 'path';
import { badSettings, manifestIn, NativeParts, needsStoreVersion, updateTitle } from '../scripts/lib/updates';

const saved: NativeParts = { runtimeVersion: '1', android: 'a1', ios: 'i1' };

describe('what may go out as an update', () => {
  it('is everything that leaves the native part alone', () => {
    expect(needsStoreVersion(saved, { ...saved })).toBeNull();
  });

  it('is nothing that needs a new library, permission or icon', () => {
    expect(needsStoreVersion(saved, { ...saved, ios: 'i2' })).toContain('(iPhone)');
    expect(needsStoreVersion(saved, { ...saved, android: 'a2', ios: 'i2' })).toContain('(Android, iPhone)');
    expect(needsStoreVersion(saved, { runtimeVersion: '2', android: 'a2', ios: 'i1' })).toContain('native:save');
  });

  it('has every setting, and none of a test database', () => {
    const extra = {
      mapboxAccessToken: 'pk.x', firebaseApiKey: 'k', firebaseAuthDomain: 'x.firebaseapp.com', firebaseProjectId: 'x',
      firebaseAppId: '1:2:web:3', googleWebClientId: 'w', googleIosClientId: 'i', appleSignIn: true, microsoftClientId: '',
    };
    expect(badSettings(extra)).toEqual([]);
    expect(badSettings({ ...extra, mapboxAccessToken: '', firebaseProjectId: 'demo-parkfree', appleSignIn: false }))
      .toEqual(['mapboxAccessToken', 'firebaseProjectId', 'appleSignIn']);
    expect(badSettings(undefined)).toContain('firebaseApiKey');
  });

  it('is named after the pull request', () => {
    expect(updateTitle('Merge pull request #41 from hmzou/x', '\nSmall updates without the stores\n')).toBe('Small updates without the stores');
    expect(updateTitle('Fix the colour of Bank Street', '')).toBe('Fix the colour of Bank Street');
  });

  it('is read back from what Expo tells a phone', () => {
    const part = (name: string, body: string) => `--b1\r\nContent-Disposition: form-data; name="${name}"\r\nContent-Type: application/json\r\n\r\n${body}\r\n`;
    expect(manifestIn(`${part('manifest', '{"id":"a--b"}')}${part('extensions', '{}')}--b1--\r\n`)).toBe('{"id":"a--b"}');
    expect(manifestIn(`${part('directive', '{"type":"rollBackToEmbedded"}')}--b1--\r\n`)).toBeNull();
  });

  it('is compared with the store versions that app.config.ts means', () => {
    const settings = readFileSync(join(__dirname, '..', 'app.config.ts'), 'utf8');
    const { runtimeVersion } = JSON.parse(readFileSync(join(__dirname, '..', 'native-parts.json'), 'utf8')) as NativeParts;
    expect(settings).toContain(`runtimeVersion: '${runtimeVersion}'`);
  });
});
