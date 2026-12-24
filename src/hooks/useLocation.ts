import { useState, useEffect, useCallback, useRef } from 'react';
import { AppState } from 'react-native';
import * as Location from 'expo-location';
import { Coordinate } from '../types';

/** Android emulators / BlueStacks often never return a GPS fix — avoid hanging forever */
const CURRENT_POSITION_TIMEOUT_MS = 12_000;
/** On web this wraps navigator.geolocation too, which can also never answer */
const LAST_KNOWN_TIMEOUT_MS = 3_000;
/**
 * Android can leave the permission request unanswered behind its own "Location
 * Accuracy" dialog; never let that keep the app waiting.
 */
const PERMISSION_TIMEOUT_MS = 15_000;

type PermissionStatus = 'undetermined' | 'granted' | 'denied';

interface Fix {
  coordinate: Coordinate;
  /** Horizontal accuracy in metres */
  accuracy: number | null;
}

interface UseLocationResult {
  /**
   * Null until a real position has arrived. A permission can be granted while
   * the OS still refuses (e.g. macOS Location Services off for the browser).
   */
  coordinate: Coordinate | null;
  accuracyMeters: number | null;
  permissionStatus: PermissionStatus;
  /** Asking the phone where it is, at launch or on request */
  locating: boolean;
  /** Asks again, showing the permission question if the system still allows it */
  locate: () => Promise<void>;
}

function toFix({ coords }: Location.LocationObject): Fix {
  return {
    coordinate: { latitude: coords.latitude, longitude: coords.longitude },
    accuracy: coords.accuracy ?? null,
  };
}

/** expo-location's web remove() throws ("removeSubscription is not a function") */
function stopWatcher(sub: Location.LocationSubscription | null): void {
  try {
    sub?.remove();
  } catch {
    // Nothing to clean up; the browser watch dies with the page
  }
}

function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise.catch(() => null),
    new Promise<null>(resolve => { setTimeout(() => resolve(null), ms); }),
  ]);
}

/** A quick coarse fix gets the map to the right place; the watcher refines it within seconds. */
async function currentFix(): Promise<Fix | null> {
  const found = await within(
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
    CURRENT_POSITION_TIMEOUT_MS,
  ) ?? await within(Location.getLastKnownPositionAsync(), LAST_KNOWN_TIMEOUT_MS);
  return found && toFix(found);
}

export function useLocation(): UseLocationResult {
  const [fix, setFix] = useState<Fix | null>(null);
  const [permissionStatus, setPermissionStatus] = useState<PermissionStatus>('undetermined');
  const [locating, setLocating] = useState(true);
  const watcherRef = useRef<Location.LocationSubscription | null>(null);
  const goneRef = useRef(false);
  const busyRef = useRef(false);

  const startWatching = useCallback(async () => {
    // GPS-level accuracy: a Wi-Fi or cell fix can be a few blocks off, which
    // matters when the question is which side of the street you're on.
    const watcher = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, distanceInterval: 10 },
      position => setFix(toFix(position)),
    ).catch(() => null);
    // A retry must not stack a second watcher on top of the first
    stopWatcher(watcherRef.current);
    watcherRef.current = watcher;
    if (goneRef.current) stopWatcher(watcher);
  }, []);

  const start = useCallback(async (ask: boolean) => {
    busyRef.current = true;
    try {
      let permission = await within(Location.getForegroundPermissionsAsync(), PERMISSION_TIMEOUT_MS);
      if (ask && permission?.status !== 'granted') {
        permission = await within(Location.requestForegroundPermissionsAsync(), PERMISSION_TIMEOUT_MS);
      }
      // No answer is not a "no": keep what we knew
      if (!permission) return;
      setPermissionStatus(permission.status === 'granted' ? 'granted' : permission.status === 'denied' ? 'denied' : 'undetermined');
      if (permission.status !== 'granted') return;
      const found = await currentFix();
      if (found) setFix(found);
      await startWatching();
    } finally {
      busyRef.current = false;
      setLocating(false);
    }
  }, [startWatching]);

  useEffect(() => {
    goneRef.current = false;
    void start(true);
    // Back from Settings, where location may have just been turned on
    const appState = AppState.addEventListener('change', state => {
      if (state !== 'active' || watcherRef.current || busyRef.current) return;
      setLocating(true);
      void start(false);
    });
    return () => {
      goneRef.current = true;
      appState.remove();
      stopWatcher(watcherRef.current);
      watcherRef.current = null;
    };
  }, [start]);

  const locate = useCallback(() => {
    setLocating(true);
    return start(true);
  }, [start]);

  return {
    coordinate: fix?.coordinate ?? null,
    accuracyMeters: fix?.accuracy ?? null,
    permissionStatus,
    locating,
    locate,
  };
}
