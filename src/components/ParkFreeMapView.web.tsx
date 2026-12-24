import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Constants from 'expo-constants';
import { useLatest } from '../hooks/useLatest';
import { t } from '../i18n';
import {
  buildTakenGeoJSON,
  LINE_OFFSET,
  LINE_WIDTH,
  MAP_COLORS,
  OverlayInfo,
  pinStyle,
  pointGeoJSON,
  STREET_MIN_ZOOM,
} from './mapStyle';
import { DEFAULT_CENTER, ParkFreeMapViewHandle, ParkFreeMapViewProps, StreetLayer } from './mapTypes';

export type { ParkFreeMapViewHandle } from './mapTypes';

const MAPBOX = 'https://api.mapbox.com/mapbox-gl-js/v3.11.0/mapbox-gl';
const STREET_LAYERS = ['streets-line', 'signs-line'];
const PLACE_LAYERS = ['place-area', 'place-lot', 'place-lot-label'];
const OVERLAY_LAYERS = [...STREET_LAYERS, ...PLACE_LAYERS];
const PIN_LAYERS = ['taken-dot', 'pin', 'cluster-circle'];
/** Street lines are a few pixels wide; accept taps this close */
const TAP_TOLERANCE_PX = 10;
const LONG_PRESS_MS = 650;
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Mapbox GL metres per pixel at zoom 0 on the equator (512 px tiles) */
const METRES_PER_PX_Z0 = 78271.517;

function userGeoJSON(coord: { latitude: number; longitude: number } | null, accuracy: number | null | undefined) {
  const geoJSON = pointGeoJSON(coord);
  if (coord) {
    const cos = Math.cos((coord.latitude * Math.PI) / 180);
    const metres = accuracy && accuracy > 0 ? accuracy : 0;
    geoJSON.features[0].properties = {
      r0: metres / (METRES_PER_PX_Z0 * cos),
      r22: metres / ((METRES_PER_PX_Z0 / 2 ** 22) * cos),
    };
  }
  return geoJSON;
}

let mapboxPromise: Promise<any> | null = null;

function loadMapbox(): Promise<any> {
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

const circle = (color: unknown, radius: unknown, strokeWidth: number, stroke: unknown = '#fff') => ({
  'circle-color': color,
  'circle-radius': radius,
  'circle-stroke-width': strokeWidth,
  'circle-stroke-color': stroke,
});

/** Every source and layer, bottom to top. The effects in the component fill them. */
function addLayers(map: any): void {
  const source = (id: string, options = {}) => map.addSource(id, { type: 'geojson', data: EMPTY, ...options });
  source('streets');
  source('signs');
  source('places');
  source('taken');
  source('spots', { cluster: true, clusterMaxZoom: 15, clusterRadius: 40 });
  for (const id of ['selected', 'user', 'car', 'search']) source(id);

  for (const id of ['streets', 'signs']) {
    map.addLayer({
      id: `${id}-line`,
      type: 'line',
      source: id,
      minzoom: STREET_MIN_ZOOM,
      layout: { 'line-cap': 'round' },
      paint: { 'line-width': LINE_WIDTH, 'line-offset': LINE_OFFSET },
    });
  }
  map.addLayer({
    id: 'place-area',
    type: 'fill',
    source: 'places',
    minzoom: STREET_MIN_ZOOM,
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'fill-color': MAP_COLORS.banAlternate, 'fill-opacity': 0.35 },
  });
  const isLot = ['==', ['get', 'kind'], 'cityLot'];
  map.addLayer({ id: 'place-lot', type: 'circle', source: 'places', filter: isLot, paint: circle(MAP_COLORS.cityLot, 11, 1.5) });
  map.addLayer({
    id: 'place-lot-label',
    type: 'symbol',
    source: 'places',
    filter: isLot,
    layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-offset': [0, 1.6] },
    paint: { 'text-color': '#fff', 'text-halo-color': '#000', 'text-halo-width': 1 },
  });
  map.addLayer({
    id: 'taken-dot',
    type: 'circle',
    source: 'taken',
    minzoom: STREET_MIN_ZOOM,
    paint: circle(MAP_COLORS.taken, ['interpolate', ['linear'], ['zoom'], 13, 4, 17, 8], 2),
  });
  // The number says how many; a colour would look like a parking answer
  map.addLayer({
    id: 'cluster-circle',
    type: 'circle',
    source: 'spots',
    filter: ['has', 'point_count'],
    paint: circle(
      MAP_COLORS.clusterFill,
      ['interpolate', ['linear'], ['get', 'point_count'], 1, 15, 20, 21, 200, 27],
      1.5,
      MAP_COLORS.streetFree,
    ),
  });
  map.addLayer({
    id: 'cluster-count',
    type: 'symbol',
    source: 'spots',
    filter: ['has', 'point_count'],
    layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 13, 'text-allow-overlap': true },
    paint: { 'text-color': '#fff' },
  });
  map.addLayer({
    id: 'pin',
    type: 'circle',
    source: 'spots',
    filter: ['!', ['has', 'point_count']],
    paint: circle(['get', 'pinColor'], 9, 2, ['get', 'pinStroke']),
  });
  map.addLayer({ id: 'selected-pin', type: 'circle', source: 'selected', paint: circle(MAP_COLORS.streetFree, 14, 3) });
  map.addLayer({
    id: 'user-accuracy',
    type: 'circle',
    source: 'user',
    paint: {
      // Metres turned into pixels at every zoom
      ...circle(
        'rgba(33,150,243,0.12)',
        ['interpolate', ['exponential', 2], ['zoom'], 0, ['get', 'r0'], 22, ['get', 'r22']],
        1,
        'rgba(33,150,243,0.4)',
      ),
      'circle-pitch-alignment': 'map',
    },
  });
  map.addLayer({ id: 'user-dot', type: 'circle', source: 'user', paint: circle(MAP_COLORS.user, 8, 2) });
  map.addLayer({ id: 'car-halo', type: 'circle', source: 'car', paint: circle('rgba(255,109,0,0.25)', 22, 2, MAP_COLORS.car) });
  map.addLayer({ id: 'car-dot', type: 'circle', source: 'car', paint: circle(MAP_COLORS.car, 8, 2) });
  map.addLayer({ id: 'search-dot', type: 'circle', source: 'search', paint: circle(MAP_COLORS.user, 9, 3) });
}

const MAPBOX_TOKEN = (Constants.expoConfig?.extra?.mapboxAccessToken as string | undefined) ?? '';

const WebMap = forwardRef<ParkFreeMapViewHandle, ParkFreeMapViewProps>(function ParkFreeMapView(props, ref) {
  const {
    userCoordinate, userAccuracyMeters, spots, selectedSpot, streets, signs, places,
    showLayers, takenSpots, showTaken, searchMarker, parkedCar,
  } = props;
  const containerRef = useRef<View>(null);
  const mapRef = useRef<any>(null);
  /** The map's own listeners are attached once, so they read the latest props here */
  const latest = useLatest(props);
  /** A request made before the map was ready */
  const waitingRef = useRef<((map: any) => void) | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>(MAPBOX_TOKEN ? 'loading' : 'failed');
  const ready = state === 'ready';

  const move = useCallback((action: (map: any) => void) => {
    if (mapRef.current) action(mapRef.current);
    else waitingRef.current = action;
  }, []);

  useImperativeHandle(ref, () => ({
    flyTo: (latitude, longitude, zoomLevel = 15, covered = 0) => {
      move(map => map.flyTo({
        center: [longitude, latitude], zoom: zoomLevel, offset: [0, -covered / 2], essential: true,
      }));
    },
    reveal: (latitude, longitude, covered) => {
      const map = mapRef.current;
      if (!map) return;
      const visible = map.getContainer().clientHeight - covered;
      if (map.project([longitude, latitude]).y < visible) return;
      map.easeTo({ center: [longitude, latitude], offset: [0, -covered / 2], duration: 300 });
    },
  }), [move]);

  useEffect(() => {
    const node = containerRef.current as unknown as HTMLElement | null;
    if (!node || !MAPBOX_TOKEN) return;
    let cancelled = false;
    let pressTimer: ReturnType<typeof setTimeout> | undefined;
    // mapbox-gl.css sets `.mapboxgl-map { position: relative }`, which beats
    // react-native-web's class-based absolute fill and collapses the map to 0px.
    Object.assign(node.style, { position: 'absolute', top: '0', right: '0', bottom: '0', left: '0' });
    const resizeObserver = new ResizeObserver(() => mapRef.current?.resize());
    resizeObserver.observe(node);

    loadMapbox().then(mapboxgl => {
      if (cancelled) return;
      mapboxgl.accessToken = MAPBOX_TOKEN;
      const { longitude, latitude } = latest.current.userCoordinate ?? DEFAULT_CENTER;
      const map = new mapboxgl.Map({
        container: node,
        style: 'mapbox://styles/mapbox/dark-v11',
        center: [longitude, latitude],
        zoom: 14,
        attributionControl: false,
      });
      // No zoom buttons: pinch and scroll zoom, and the app's own buttons own that corner
      map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-left');

      map.on('load', () => {
        if (cancelled) return;
        addLayers(map);
        mapRef.current = map;
        map.resize();
        waitingRef.current?.(map);
        waitingRef.current = null;
        setState('ready');
      });

      map.on('click', (event: any) => {
        const { x, y } = event.point;
        const layers = [...PIN_LAYERS, ...OVERLAY_LAYERS].filter(id => map.getLayer(id));
        const [hit] = map.queryRenderedFeatures(
          [[x - TAP_TOLERANCE_PX, y - TAP_TOLERANCE_PX], [x + TAP_TOLERANCE_PX, y + TAP_TOLERANCE_PX]],
          { layers },
        );
        if (!hit) return;
        const { onSpotPress, onOverlayPress, takenSpots: taken } = latest.current;
        switch (hit.layer.id) {
          case 'pin':
            onSpotPress(String(hit.properties.id));
            break;
          case 'cluster-circle':
            map.getSource('spots').getClusterExpansionZoom(hit.properties.cluster_id, (err: Error | null, zoom: number) => {
              if (!err) map.easeTo({ center: hit.geometry.coordinates, zoom: zoom + 1 });
            });
            break;
          case 'taken-dot': {
            const spot = taken.find(item => item.id === hit.properties.id);
            if (spot) onOverlayPress({ kind: 'taken', until: spot.until?.toISOString() ?? null, tapLat: spot.lat, tapLng: spot.lng });
            break;
          }
          default:
            if (hit.properties?.kind) {
              onOverlayPress({ ...hit.properties, tapLat: event.lngLat.lat, tapLng: event.lngLat.lng } as OverlayInfo);
            }
        }
      });
      map.on('mousemove', (event: any) => {
        const layers = [...PIN_LAYERS, ...OVERLAY_LAYERS].filter(id => map.getLayer(id));
        map.getCanvas().style.cursor = map.queryRenderedFeatures(event.point, { layers }).length > 0 ? 'pointer' : '';
      });

      map.on('moveend', () => {
        const center = map.getCenter();
        latest.current.onMapMoved({ latitude: center.lat, longitude: center.lng });
      });

      const longPress = ({ lngLat }: any) => latest.current.onLongPress({ latitude: lngLat.lat, longitude: lngLat.lng });
      const cancelPress = () => clearTimeout(pressTimer);
      const startPress = (event: any) => {
        cancelPress();
        if ((event.points?.length ?? 1) > 1) return;
        pressTimer = setTimeout(() => longPress(event), LONG_PRESS_MS);
      };
      map.on('contextmenu', (event: any) => {
        event.originalEvent?.preventDefault?.();
        cancelPress();
        longPress(event);
      });
      for (const name of ['mousedown', 'touchstart']) map.on(name, startPress);
      for (const name of ['mouseup', 'touchend', 'touchcancel', 'movestart']) map.on(name, cancelPress);
    }).catch((err: Error) => {
      console.warn(err.message);
      if (!cancelled) setState('failed');
    });

    return () => {
      cancelled = true;
      clearTimeout(pressTimer);
      resizeObserver.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
      // React may run this again without a fresh start: everything has to be drawn on the new map
      setState('loading');
    };
  }, [attempt, latest, move]);

  const setData = (id: string, data: unknown) => mapRef.current?.getSource(id)?.setData(data);
  const setVisible = (ids: string[], visible: boolean) => {
    for (const id of ids) mapRef.current?.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
  };
  const setLineStyle = (id: string, { style }: StreetLayer) => {
    const map = mapRef.current;
    if (!map) return;
    map.setPaintProperty(id, 'line-color', style.color);
    map.setPaintProperty(id, 'line-opacity', style.opacity);
    map.setLayoutProperty(id, 'line-sort-key', style.sortKey);
  };

  /* eslint-disable react-hooks/exhaustive-deps -- the helpers above only read refs */
  useEffect(() => { if (ready) setData('streets', streets.geoJSON); }, [ready, streets.geoJSON]);
  useEffect(() => { if (ready) setLineStyle('streets-line', streets); }, [ready, streets.style]);
  useEffect(() => { if (ready) setData('signs', signs.geoJSON); }, [ready, signs.geoJSON]);
  useEffect(() => { if (ready) setLineStyle('signs-line', signs); }, [ready, signs.style]);
  useEffect(() => { if (ready) setData('places', places); }, [ready, places]);
  useEffect(() => { if (ready) setVisible(OVERLAY_LAYERS, showLayers); }, [ready, showLayers]);
  useEffect(() => { if (ready) setData('spots', spots); }, [ready, spots]);
  useEffect(() => { if (ready) setData('taken', buildTakenGeoJSON(takenSpots)); }, [ready, takenSpots]);
  useEffect(() => { if (ready) setVisible(['taken-dot'], showTaken); }, [ready, showTaken]);
  useEffect(() => { if (ready) setData('user', userGeoJSON(userCoordinate, userAccuracyMeters)); }, [ready, userCoordinate, userAccuracyMeters]);
  useEffect(() => { if (ready) setData('car', pointGeoJSON(parkedCar)); }, [ready, parkedCar]);
  useEffect(() => { if (ready) setData('search', pointGeoJSON(searchMarker)); }, [ready, searchMarker]);
  useEffect(() => {
    if (!ready) return;
    setData('selected', pointGeoJSON(selectedSpot && { latitude: selectedSpot.lat, longitude: selectedSpot.lng }));
    if (selectedSpot) mapRef.current?.setPaintProperty('selected-pin', 'circle-color', pinStyle(selectedSpot, 0).fill);
  }, [ready, selectedSpot]);
  /* eslint-enable react-hooks/exhaustive-deps */

  return (
    <View style={styles.fill}>
      <View ref={containerRef} style={styles.map} />
      {state === 'loading' && <ActivityIndicator style={styles.center} size="large" color={MAP_COLORS.streetFree} />}
      {state === 'failed' && (
        <View style={[styles.center, styles.failed]}>
          <Text style={styles.failedText}>{t('map.loadFailed')}</Text>
          <TouchableOpacity
            style={styles.retry}
            onPress={() => { setState('loading'); setAttempt(n => n + 1); }}
            accessibilityRole="button"
          >
            <Text style={styles.retryText}>{t('errors.retry')}</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
});

/** Skips redraws when only the cards around the map change. */
export const ParkFreeMapView = memo(WebMap);

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  map: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  center: {
    position: 'absolute',
    top: '45%',
    alignSelf: 'center',
  },
  failed: {
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 24,
  },
  failedText: {
    color: '#fff',
    fontSize: 15,
    textAlign: 'center',
  },
  retry: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#00E676',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  retryText: {
    color: '#00E676',
    fontWeight: '700',
    fontSize: 14,
  },
});
