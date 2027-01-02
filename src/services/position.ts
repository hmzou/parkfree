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
  return heading && headingOf(heading);
}

const askPosition = () => within(Location.getCurrentPositionAsync({
  accuracy: Location.Accuracy.Highest, mayShowUserSettingsDialog: false,
}), POSITION_TIMEOUT_MS);

/** Where the phone is and which way it points right now, as exactly as it can tell. */
export async function readPosition(): Promise<PhonePosition | null> {
  const permission = await Location.requestForegroundPermissionsAsync().catch(() => null);
  if (permission?.status !== 'granted') return null;
  const [position, headingDeg] = await Promise.all([askPosition(), readHeading()]);
  if (!position) return null;
  const { latitude, longitude, accuracy } = position.coords;
  return { lat: latitude, lng: longitude, accuracyMeters: accuracy ?? null, headingDeg };
}

/** No phone is more exact than this on a street */
const EXACT_METRES = 6;
/** A few seconds after the photo, one this good will do */
const FAIR_METRES = 40;
const SETTLE_MS = 4_000;
/** One this far off says nothing about the photo */
const LOST_METRES = 300;
/** The compass calms down in this time once the phone is held to read it again */
const TURN_MS = 800;

/** `trueHeading` is -1 while the phone can't correct for magnetic north yet */
const headingOf = ({ trueHeading, magHeading }: Location.LocationHeadingObject) => (trueHeading >= 0 ? trueHeading : magHeading);
/** How far from there something at that `moment` can have been: people walk about a metre per second */
const errorAt = (moment: number, { coords, timestamp }: Location.LocationObject) => Math.hypot(coords.accuracy ?? FAIR_METRES, (timestamp - moment) / 1000);

/** The direction before and after a photo. When they don't agree, nobody knows which way it was taken. */
export function facing(before: number | null, after: number | null): number | null {
  if (before === null || after === null) return before ?? after;
  const turn = ((after - before + 540) % 360) - 180;
  return Math.abs(turn) > 60 ? null : (before + turn / 2 + 360) % 360;
}

export interface PhotoFollower {
  /** Right before the camera opens */
  photoComing: () => void;
  /** Where the photo that was just taken is from, as exactly as the phone can tell */
  photoTaken: () => Promise<PhonePosition | null>;
  stop: () => void;
}

/**
 * Follows the phone around a photo. GPS gets more exact by the second, so the
 * best position of that time counts. And the compass is only right while the
 * phone is held to read it: held up to a sign, it can point backwards. Android
 * says nothing at all while the camera is open.
 */
export function followPhone(): PhotoFollower {
  let fixes: Location.LocationObject[] = [];
  let heading: number | null = null;
  let before: number | null = null;
  let started: Promise<boolean> | null = null;
  let stopped = false;
  let onFix = () => {};
  const add = (fix: Location.LocationObject | null) => {
    if (fix) fixes = [...fixes, fix].slice(-60);
    onFix();
  };
  const subscriptions: { remove: () => void }[] = [];
  const keep = (subscription: { remove: () => void }) => (stopped ? subscription.remove() : void subscriptions.push(subscription));

  const follow = async (): Promise<boolean> => {
    try {
      keep(await Location.watchPositionAsync({
        accuracy: Location.Accuracy.Highest, timeInterval: 500, distanceInterval: 0, mayShowUserSettingsDialog: false,
      }, add));
      if (Platform.OS !== 'web') keep(await Location.watchHeadingAsync(reading => { heading = headingOf(reading); }));
      return true;
    } catch (err) {
      console.warn('Following the phone failed:', err);
      return subscriptions.length > 0;
    }
  };
  const start = (permission: Promise<Location.LocationPermissionResponse>) => {
    started ??= permission.then(({ status }) => status === 'granted' && !stopped, () => false).then(async allowed => {
      if (allowed) return follow();
      // It may be asked for later
      started = null;
      return false;
    });
    return started;
  };
  void start(Location.getForegroundPermissionsAsync());
  return {
    photoComing: () => {
      before = heading;
      heading = null;
      void start(Location.requestForegroundPermissionsAsync());
    },
    photoTaken: async () => {
      const moment = Date.now();
      heading = null;
      if (!await start(Location.requestForegroundPermissionsAsync())) return null;
      // Standing still, a phone may have nothing new to tell until somebody asks
      void askPosition().then(add);
      const turned = new Promise<void>(resolve => { setTimeout(resolve, TURN_MS); });
      const best = () => fixes.reduce<Location.LocationObject | null>((a, b) => (a && errorAt(moment, a) < errorAt(moment, b) ? a : b), null);
      await new Promise<void>(resolve => {
        onFix = () => {
          const found = best();
          const enough = Date.now() - moment < SETTLE_MS ? EXACT_METRES : FAIR_METRES;
          if (found && errorAt(moment, found) <= enough) resolve();
        };
        onFix();
        setTimeout(() => onFix(), SETTLE_MS);
        setTimeout(resolve, POSITION_TIMEOUT_MS);
      });
      onFix = () => {};
      await turned;
      const fix = best();
      if (!fix || errorAt(moment, fix) > LOST_METRES) return null;
      const { latitude, longitude } = fix.coords;
      return { lat: latitude, lng: longitude, accuracyMeters: errorAt(moment, fix), headingDeg: facing(before, heading) };
    },
    stop: () => {
      stopped = true;
      subscriptions.splice(0).forEach(subscription => subscription.remove());
    },
  };
}
