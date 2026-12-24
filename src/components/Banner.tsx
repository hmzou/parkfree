import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const TONES = {
  info: '#81D4FA',
  warn: '#FFB300',
  danger: '#FF6E6E',
} as const;

interface Props {
  icon: keyof typeof Ionicons.glyphMap;
  tone?: keyof typeof TONES;
  text: string;
  actionLabel?: string;
  onPress?: () => void;
  disabled?: boolean;
}

/** One message over the map. Solid background: streets behind it made the old one hard to read. */
export const Banner: React.FC<Props> = ({ icon, tone = 'info', text, actionLabel, onPress, disabled }) => {
  const color = TONES[tone];
  const body = (
    <>
      <Ionicons name={icon} size={18} color={color} />
      <Text style={styles.text}>{text}</Text>
      {actionLabel && <Text style={[styles.action, { color }]}>{actionLabel}</Text>}
    </>
  );
  const style = [styles.banner, { borderColor: color }, tone === 'danger' && styles.danger];
  return onPress ? (
    <TouchableOpacity style={style} onPress={onPress} disabled={disabled} activeOpacity={0.85} accessibilityRole="button">
      {body}
    </TouchableOpacity>
  ) : <View style={style}>{body}</View>;
};

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#1A1A1A',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  danger: {
    backgroundColor: '#3A1517',
  },
  text: {
    color: '#fff',
    fontSize: 13,
    lineHeight: 18,
    flex: 1,
  },
  action: {
    fontSize: 13,
    fontWeight: '700',
  },
});
