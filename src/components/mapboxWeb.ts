import Constants from 'expo-constants';

/** Mapbox GL JS for the maps in a browser. The phone app has its own library. */

const MAPBOX = 'https://api.mapbox.com/mapbox-gl-js/v3.11.0/mapbox-gl';
export const MAPBOX_TOKEN = (Constants.expoConfig?.extra?.mapboxAccessToken as string | undefined) ?? '';

let mapboxPromise: Promise<any> | null = null;

export function loadMapbox(): Promise<any> {
  mapboxPromise ??= new Promise((resolve, reject) => {
    const win = window as Window & { mapboxgl?: any };
    if (win.mapboxgl) {
      resolve(win.mapboxgl);
      return;
    }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `${MAPBOX}.css`;
    document.head.appendChild(link);
    const script = document.createElement('script');
    script.src = `${MAPBOX}.js`;
    script.async = true;
    script.onload = () => resolve(win.mapboxgl);
    script.onerror = () => {
      script.remove();
      mapboxPromise = null; // so the next try starts over
      reject(new Error('Mapbox GL failed to load'));
    };
    document.head.appendChild(script);
  });
  return mapboxPromise;
}
