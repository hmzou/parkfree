/** What has to be true before an update goes to everybody at once. */

/** The part of the app that only a store version can change, as a number and one fingerprint per phone system */
export interface NativeParts {
  runtimeVersion: string;
  android: string;
  ios: string;
}

/** Why this state of the app can't go out as an update, or null */
export function needsStoreVersion(saved: NativeParts, now: NativeParts): string | null {
  const changed = [
    ...(saved.android !== now.android ? ['Android'] : []),
    ...(saved.ios !== now.ios ? ['iPhone'] : []),
  ];
  if (now.runtimeVersion !== saved.runtimeVersion) {
    return `runtimeVersion is ${now.runtimeVersion}, but native-parts.json knows ${saved.runtimeVersion}: run npm run native:save and build the store versions.`;
  }
  return changed.length === 0 ? null
    : `Something changed that only a store version can bring (${changed.join(', ')}): a library, permission, plugin or icon. Raise runtimeVersion in app.config.ts, run npm run native:save and build the store versions.`;
}

/** Without these the app opens, but shows no map or can't reach its database or Google sign-in */
const NEEDED = [
  'mapboxAccessToken', 'firebaseApiKey', 'firebaseAuthDomain', 'firebaseProjectId', 'firebaseAppId',
  'googleWebClientId', 'googleIosClientId', 'appleSignIn',
];

/** Settings that are missing or belong to a test database, by name: never print the values */
export function badSettings(extra: Record<string, unknown> | undefined): string[] {
  return NEEDED.filter(name => {
    const value = extra?.[name];
    return !value || /\b(demo|localhost|127\.0\.0\.1)\b/i.test(String(value));
  });
}

/** Expo answers a phone in several parts. This is the one that describes the update, if there is any. */
export function manifestIn(answer: string): string | null {
  const part = answer.split('\r\n--').find(text => text.includes('name="manifest"'));
  return part ? part.slice(part.indexOf('\r\n\r\n')).trim() : null;
}

/** What the update is called in Expo's list: the title of the merged pull request, or of the last commit */
export function updateTitle(subject: string, body: string): string {
  const title = /^Merge pull request #\d+/.test(subject) ? body.split('\n').find(line => line.trim()) : subject;
  return (title ?? subject).trim().slice(0, 200);
}
