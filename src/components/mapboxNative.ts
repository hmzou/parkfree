import MapboxGL from '@rnmapbox/maps';
import Constants from 'expo-constants';

/** Mapbox's library for the phone app, with its key set before the first map opens. */

// Expo Router evaluates every file under app/ on web too, where Metro resolves
// @rnmapbox/maps to an empty module.
MapboxGL?.setAccessToken?.(
  (Constants.expoConfig?.extra?.mapboxAccessToken as string) ?? '',
);

export default MapboxGL;
