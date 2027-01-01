import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';

/**
 * Small changes reach the app straight from Expo, without the stores (see SETUP.md).
 * The library asks for them whenever the app starts and uses what it got from the
 * next start on. Phones keep an app open for days, though, so `useAppUpdates` also
 * asks when the driver comes back to it.
 */

/** Nobody is in the middle of something any more after that long */
const LONG_AWAY_MS = 30 * 60_000;
const ASK_AGAIN_MS = 15 * 60_000;

/** What to do when the driver comes back: start the newer version that is `waiting`, or ask for one */
export function onReturn({ waiting, awayMs, askedMsAgo }: {
  waiting: boolean;
  awayMs: number;
  askedMsAgo: number;
}): 'restart' | 'ask' | null {
  if (waiting) return awayMs >= LONG_AWAY_MS ? 'restart' : null;
  return askedMsAgo >= ASK_AGAIN_MS ? 'ask' : null;
}

/** Gets a newer version ready, or learns that the last one was taken back. */
export async function fetchUpdate(): Promise<void> {
  const { isAvailable, isRollBackToEmbedded } = await Updates.checkForUpdateAsync();
  if (isAvailable || isRollBackToEmbedded) await Updates.fetchUpdateAsync();
}

export function restart(): Promise<void> {
  // With `spinner` or `image` Android's store version refuses to restart: shrinking breaks those options
  return Updates.reloadAsync({ reloadScreenOptions: { backgroundColor: '#0A0A0A' } });
}

/** "1.0.0 (20)", as the store knows it. A browser only has the first part. */
export function storeVersion(): string {
  const version = Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '';
  return Application.nativeBuildVersion ? `${version} (${Application.nativeBuildVersion})` : version;
}

/** For feedback: also says which update runs, "1.0.0 (20) 3f9a1c". firestore.rules take 20 characters. */
export function exactVersion(): string {
  const update = Updates.isEmbeddedLaunch ? null : Updates.updateId?.slice(0, 6);
  return [storeVersion(), update].filter(Boolean).join(' ').slice(0, 20);
}

/** When the version that runs was made. Null in a browser and while developing. */
export function lastUpdate(): Date | null {
  return Updates.isEnabled ? Updates.createdAt : null;
}
