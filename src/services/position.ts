import { Platform } from 'react-native';
import * as Location from 'expo-location';

/** Android emulators and indoor phones often never return a GPS fix: don't wait forever */
const POSITION_TIMEOUT_MS = 12_000;
const HEADING_TIMEOUT_MS = 3_000;

export interface PhonePosition {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  /** Which way the phone points, 0 = north */
  headingDeg: number | null;
}

/** The answer, or null when it fails or takes too long. */
export function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise.catch(() => null),
    new Promise<null>(resolve => { setTimeout(() => resolve(null), ms); }),
  ]);
}

async function readHeading(): Promise<number | null> {
  if (Platform.OS === 'web') return null;
  const heading = await within(Location.getHeadingAsync(), HEADING_TIMEOUT_MS);
  // trueHeading is -1 while the phone can't correct for magnetic north yet
  return heading && (heading.trueHeading >= 0 ? heading.trueHeading : heading.magHeading);
}

/** Where the phone is and which way it points right now, as exactly as it can tell. */
export async function readPosition(): Promise<PhonePosition | null> {
  const permission = await Location.requestForegroundPermissionsAsync().catch(() => null);
  if (permission?.status !== 'granted') return null;
  const [position, headingDeg] = await Promise.all([
    within(Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Highest, mayShowUserSettingsDialog: false,
    }), POSITION_TIMEOUT_MS),
    readHeading(),
  ]);
  if (!position) return null;
  const { latitude, longitude, accuracy } = position.coords;
  return { lat: latitude, lng: longitude, accuracyMeters: accuracy ?? null, headingDeg };
}

/** The first answer that isn't null, or null when none has one. */
function firstAnswer<T>(promises: Promise<T | null>[]): Promise<T | null> {
  return new Promise(resolve => {
    let open = promises.length;
    for (const promise of promises) {
      void promise.then(answer => {
        open -= 1;
        if (answer !== null || open === 0) resolve(answer);
      });
    }
  });
}

/**
 * The position that was asked for when the camera opened. Android's camera is
 * another app, and while it's in front Android doesn't tell ours where the phone
 * is. Then this asks again: the driver is back, and still next to the sign.
 */
export async function orAskAgain(asked: Promise<PhonePosition | null>): Promise<PhonePosition | null> {
  const known = await Promise.race([asked, Promise.resolve(null)]);
  return known ?? firstAnswer([asked, readPosition()]);
}
