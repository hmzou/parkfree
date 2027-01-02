import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MAP_COLORS } from './mapStyle';

const PIN_SIZE = 40;

/** Its tip points at the middle of the map underneath. */
export const PickerPin: React.FC = () => (
  <View style={styles.over} pointerEvents="none">
    <Ionicons name="location-sharp" size={PIN_SIZE} color={MAP_COLORS.blocked} style={styles.pin} />
    <View style={styles.tip} />
  </View>
);

// Shared by the native and the web map

/** How long the map takes to another place */
export const GLIDE_MS = 400;

/** What's under the pin */
export const pickedLine = (line: number[][] | null | undefined): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: line ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } }] : [],
});
/** As the pin: this is the place meant, not what the map says about it */
export const PICKED_LINE = { color: MAP_COLORS.blocked, width: 5, opacity: 0.85 };

export const pickerStyles = StyleSheet.create({
  frame: {
    height: 190,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#111',
  },
});

const styles = StyleSheet.create({
  over: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pin: {
    position: 'absolute',
    top: '50%',
    marginTop: -PIN_SIZE + 3,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 6,
  },
  tip: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#fff',
  },
});
