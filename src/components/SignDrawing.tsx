import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { SignPlate } from '../services/signs/plate';

const RED = '#D5202C';
const GREEN = '#00764F';
const BLUE = '#14509F';
const INK = '#111';

/** A square turned by 45° inside another one leaves eight corners. */
const Octagon: React.FC<{ size: number }> = ({ size }) => (
  <View style={[styles.octagon, { width: size, height: size }]}>
    <View style={[styles.octagonInside, { width: size, height: size }]} />
  </View>
);

/** A simplified version of the official sign: its symbol, without the words. */
export const SignDrawing: React.FC<{ sign: Pick<SignPlate, 'action' | 'except'>; size?: number }> = ({
  sign: { action, except }, size = 52,
}) => {
  const frame = { width: size, borderRadius: size * 0.1, padding: size * 0.09 };
  if (action === 'noStanding') {
    return (
      <View style={[styles.sign, { ...frame, height: size, padding: size * 0.05 }]} aria-hidden>
        {['NO', 'STANDING'].map(word => (
          <Text key={word} style={[styles.words, { fontSize: size * 0.14 }]} numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false}>{word}</Text>
        ))}
      </View>
    );
  }
  const ring = size * 0.82;
  const width = size * 0.085;
  const color = action === 'parking' ? GREEN : RED;
  return (
    <View style={[styles.sign, frame]} aria-hidden>
      <View style={[styles.ring, { width: ring, height: ring, borderRadius: ring / 2, borderWidth: width, borderColor: color }]}>
        {action === 'noStopping'
          ? <Octagon size={ring * 0.52} />
          : <Text style={[styles.letter, { fontSize: ring * 0.6, lineHeight: ring * 0.72 }]} allowFontScaling={false}>P</Text>}
        {action !== 'parking' && <View style={[styles.slash, { width, height: ring - width }]} />}
      </View>
      {except.includes('accessible') && (
        <View style={[styles.reserved, { backgroundColor: BLUE, padding: size * 0.05, marginTop: size * 0.07 }]}>
          <FontAwesome name="wheelchair" size={size * 0.3} color="#fff" />
        </View>
      )}
      {except.includes('electric') && <Ionicons name="car-sport" size={size * 0.42} color={GREEN} />}
    </View>
  );
};

const styles = StyleSheet.create({
  sign: {
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  letter: {
    color: INK,
    fontWeight: '800',
    textAlign: 'center',
  },
  slash: {
    position: 'absolute',
    backgroundColor: RED,
    transform: [{ rotate: '-45deg' }],
  },
  octagon: {
    overflow: 'hidden',
  },
  octagonInside: {
    backgroundColor: INK,
    transform: [{ rotate: '45deg' }],
  },
  words: {
    color: RED,
    fontWeight: '800',
    textAlign: 'center',
  },
  reserved: {
    borderRadius: 3,
  },
});
