import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { MapState } from '@rnmapbox/maps';
import type { Coordinate } from '../types';
import MapboxGL from './mapboxNative';
import { GLIDE_MS, PICKED_LINE, pickedLine, PickerPin, pickerStyles } from './PickerPin';

/** Small, so Mapbox's credits stay in the corners */
const LOGO_POSITION = { bottom: 6, left: 6 };
const ATTRIBUTION_POSITION = { bottom: 6, right: 6 };

export interface PlacePickerProps {
  /** Where the map opens; it isn't followed afterwards */
  start: Coordinate & { zoom: number };
  /** Moves the map there when it changes, unless it came from `onRest` */
  at?: Coordinate | null;
  /** The middle of the map, each time it comes to rest */
  onRest: (at: Coordinate) => void;
  /** A line to show under the pin, in [lng, lat] */
  line?: number[][] | null;
}

/** A small map to move under a pin that stays in the middle. */
export const PlacePicker: React.FC<PlacePickerProps> = ({ start, at, onRest, line }) => {
  const cameraRef = useRef<MapboxGL.Camera>(null);
  const resting = useRef(at);
  const shape = useMemo(() => pickedLine(line), [line]);
  const [camera] = useState(() => ({
    centerCoordinate: [start.longitude, start.latitude] as [number, number],
    zoomLevel: start.zoom,
  }));

  const handleIdle = useCallback((state: MapState) => {
    const [longitude, latitude] = state?.properties?.center ?? [];
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    resting.current = { latitude, longitude };
    onRest(resting.current);
  }, [onRest]);

  useEffect(() => {
    if (!at || at === resting.current) return;
    cameraRef.current?.setCamera({ centerCoordinate: [at.longitude, at.latitude], animationDuration: GLIDE_MS });
  }, [at]);

  return (
    <View style={pickerStyles.frame}>
      <MapboxGL.MapView
        style={StyleSheet.absoluteFill}
        styleURL={MapboxGL.StyleURL.Dark}
        // Android: keeps its round corners, and moves instead of the form around it
        surfaceView={false}
        requestDisallowInterceptTouchEvent
        rotateEnabled={false}
        pitchEnabled={false}
        scaleBarEnabled={false}
        logoPosition={LOGO_POSITION}
        attributionPosition={ATTRIBUTION_POSITION}
        onMapIdle={handleIdle}
      >
        <MapboxGL.Camera ref={cameraRef} defaultSettings={camera} />
        <MapboxGL.ShapeSource id="picked-line-source" shape={shape}>
          <MapboxGL.LineLayer
            id="picked-line"
            style={{ lineColor: PICKED_LINE.color, lineWidth: PICKED_LINE.width, lineOpacity: PICKED_LINE.opacity, lineCap: 'round', lineJoin: 'round' }}
          />
        </MapboxGL.ShapeSource>
        <MapboxGL.LocationPuck visible />
      </MapboxGL.MapView>
      <PickerPin />
    </View>
  );
};
