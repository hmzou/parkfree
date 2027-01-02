import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLatest } from '../hooks/useLatest';
import type { PlacePickerProps } from './PlacePicker';
import { loadMapbox, MAPBOX_TOKEN } from './mapboxWeb';
import { GLIDE_MS, PICKED_LINE, pickedLine, PickerPin, pickerStyles } from './PickerPin';

/** The same small map in a browser. */
export const PlacePicker: React.FC<PlacePickerProps> = ({ start, at, onRest, line }) => {
  const containerRef = useRef<View>(null);
  const mapRef = useRef<any>(null);
  const resting = useRef(at);
  const latestLine = useLatest(line);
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
      map.on('load', () => {
        map.addSource('picked-line', { type: 'geojson', data: pickedLine(latestLine.current) });
        map.addLayer({
          id: 'picked-line',
          type: 'line',
          source: 'picked-line',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': PICKED_LINE.color, 'line-width': PICKED_LINE.width, 'line-opacity': PICKED_LINE.opacity },
        });
        mapRef.current = map;
      });
      map.on('moveend', () => {
        const { lat, lng } = map.getCenter();
        resting.current = { latitude: lat, longitude: lng };
        latest.current(resting.current);
      });
    }).catch((err: Error) => console.warn(err.message));
    return () => {
      cancelled = true;
      mapRef.current = null;
      map?.remove();
    };
  }, [latest, latestLine, opening]);

  useEffect(() => { mapRef.current?.getSource('picked-line')?.setData(pickedLine(line)); }, [line]);
  useEffect(() => {
    if (at && at !== resting.current) mapRef.current?.easeTo({ center: [at.longitude, at.latitude], duration: GLIDE_MS });
  }, [at]);

  return (
    <View style={pickerStyles.frame}>
      <View ref={containerRef} />
      <PickerPin />
    </View>
  );
};
