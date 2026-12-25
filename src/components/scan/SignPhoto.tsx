import React, { useState } from 'react';
import { Image, StyleSheet, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '../../i18n';
import type { CutOut } from '../../services/signs/view';
import { COLORS } from '../ui';

/** The screen's margins on both sides */
const MARGINS = 32;
const WIDEST = 560;
const TALLEST = 400;

/** The signs from close up, as the app read them. A tap shows the whole photo. */
export const SignPhoto: React.FC<{ photo: string; cutOut: CutOut | null }> = ({ photo, cutOut }) => {
  const [whole, setWhole] = useState(false);
  const window = useWindowDimensions();
  if (!cutOut) return <Image source={{ uri: photo }} style={styles.whole} resizeMode="contain" accessibilityIgnoresInvertColors />;

  const width = Math.min(Math.min(window.width, WIDEST) - MARGINS, TALLEST / cutOut.ratio);
  return (
    <TouchableOpacity
      onPress={() => setWhole(!whole)}
      activeOpacity={0.9}
      accessibilityRole="imagebutton"
      accessibilityLabel={t(whole ? 'scan.showSign' : 'scan.showPhoto')}
    >
      <Image
        source={{ uri: whole ? photo : cutOut.uri }}
        style={whole ? styles.whole : [styles.sign, { width, height: width * cutOut.ratio }]}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
      <View style={styles.badge}>
        <Ionicons name={whole ? 'contract' : 'expand'} size={18} color={COLORS.text} />
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  whole: {
    width: '100%',
    height: 240,
    borderRadius: 14,
  },
  sign: {
    borderRadius: 14,
    alignSelf: 'center',
  },
  badge: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    borderRadius: 16,
    padding: 7,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
});
