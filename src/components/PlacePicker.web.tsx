import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLatest } from '../hooks/useLatest';
import type { PlacePickerProps } from './PlacePicker';
import { loadMapbox, MAPBOX_TOKEN } from './mapboxWeb';
import { PickerPin, pickerStyles } from './PickerPin';

/** The same small map in a browser. */
export const PlacePicker: React.FC<PlacePickerProps> = ({ start, onRest }) => {
  const containerRef = useRef<View>(null);
  const [opening] = useState(start);
  const latest = useLatest(onRest);

  useEffect(() => {
    const node = containerRef.current as unknown as HTMLElement | null;
    if (!node || !MAPBOX_TOKEN) return;
    let map: any;
    let cancelled = false;
    // As in ParkFreeMapView.web.tsx: mapbox-gl.css would collapse it otherwise
    Object.assign(node.style, { position: 'absolute', top: '0', right: '0', bottom: '0', left: '0' });
    loadMapbox().then(mapboxgl => {
      if (cancelled) return;
      mapboxgl.accessToken = MAPBOX_TOKEN;
      map = new mapboxgl.Map({
        container: node,
        style: 'mapbox://styles/mapbox/dark-v11',
        center: [opening.longitude, opening.latitude],
        zoom: opening.zoom,
        dragRotate: false,
        touchPitch: false,
        attributionControl: false,
      });
      map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right');
      map.on('moveend', () => {
        const { lat, lng } = map.getCenter();
        latest.current({ latitude: lat, longitude: lng });
      });
    }).catch((err: Error) => console.warn(err.message));
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [latest, opening]);

  return (
    <View style={pickerStyles.frame}>
      <View ref={containerRef} />
      <PickerPin />
    </View>
  );
};
