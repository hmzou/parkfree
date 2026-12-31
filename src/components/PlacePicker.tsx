import React, { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { MapState } from '@rnmapbox/maps';
import type { Coordinate } from '../types';
import MapboxGL from './mapboxNative';
import { PickerPin, pickerStyles } from './PickerPin';

/** Small, so Mapbox's credits stay in the corners */
const LOGO_POSITION = { bottom: 6, left: 6 };
const ATTRIBUTION_POSITION = { bottom: 6, right: 6 };

export interface PlacePickerProps {
  /** Where the map opens; it isn't followed afterwards */
  start: Coordinate & { zoom: number };
  /** The middle of the map, each time it comes to rest */
  onRest: (at: Coordinate) => void;
}

/** A small map to move under a pin that stays in the middle. */
export const PlacePicker: React.FC<PlacePickerProps> = ({ start, onRest }) => {
  const [camera] = useState(() => ({
    centerCoordinate: [start.longitude, start.latitude] as [number, number],
    zoomLevel: start.zoom,
  }));

  const handleIdle = useCallback((state: MapState) => {
    const [longitude, latitude] = state?.properties?.center ?? [];
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) onRest({ latitude, longitude });
  }, [onRest]);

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
        <MapboxGL.Camera defaultSettings={camera} />
        <MapboxGL.LocationPuck visible />
      </MapboxGL.MapView>
      <PickerPin />
    </View>
  );
};
