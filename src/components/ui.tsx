/** Buttons and cards shared by everything that opens over the map. */
import React, { useRef } from 'react';
import {
  KeyboardAvoidingView, LayoutChangeEvent, Platform, ScrollView, ScrollViewProps, StyleProp, StyleSheet, Text,
  TouchableOpacity, useWindowDimensions, View, ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { t } from '../i18n';

type IconName = keyof typeof Ionicons.glyphMap;

export const COLORS = {
  accent: '#00E676',
  background: '#0A0A0A',
  card: '#1A1A1A',
  line: '#333',
  text: '#fff',
  textSoft: '#CCC',
  textDim: '#9E9E9E',
  danger: '#FF6E6E',
  warn: '#FFB300',
  onAccent: '#111',
} as const;

interface ButtonProps {
  label: string;
  icon?: IconName;
  onPress: () => void;
  /** solid = the main thing to do here; outline = everything else */
  kind?: 'solid' | 'outline';
  color?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const Button: React.FC<ButtonProps> = ({
  label, icon, onPress, kind = 'outline', color = COLORS.accent, disabled = false, style,
}) => {
  const solid = kind === 'solid';
  // One word has no space to wrap at: without its full width, a phone breaks it in the middle
  const oneWord = !/\s/.test(label);
  return (
    <TouchableOpacity
      style={[
        styles.button,
        solid ? { backgroundColor: color, borderColor: color } : styles.outline,
        disabled && styles.disabled,
        style,
        oneWord && styles.keepWidth,
      ]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
    >
      {icon && <Ionicons name={icon} size={solid ? 18 : 16} color={solid ? COLORS.onAccent : color} />}
      <Text style={[styles.buttonText, solid ? styles.solidText : styles.outlineText]} numberOfLines={2}>{label}</Text>
    </TouchableOpacity>
  );
};

/** Buttons side by side. With large text, those that don't fit go on the next line. */
export const ButtonRow: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { fontScale } = useWindowDimensions();
  return <View style={[cardStyles.row, fontScale > 1.15 && styles.wrap]}>{children}</View>;
};

export const Chip: React.FC<{
  label: string;
  icon?: IconName;
  iconColor?: string;
  dot?: string;
  selected?: boolean;
  onPress: () => void;
}> = ({ label, icon, iconColor = COLORS.accent, dot, selected, onPress }) => (
  <TouchableOpacity
    style={[styles.chip, selected && styles.chipSelected]}
    onPress={onPress}
    activeOpacity={0.85}
    accessibilityRole="button"
    accessibilityState={selected === undefined ? undefined : { selected }}
  >
    {icon && <Ionicons name={icon} size={15} color={selected ? COLORS.onAccent : iconColor} />}
    {dot && <View style={[styles.dot, { backgroundColor: dot }]} />}
    <Text style={[styles.chipText, selected && styles.solidText]}>{label}</Text>
  </TouchableOpacity>
);

export const CloseButton: React.FC<{ onPress: () => void; label?: string }> = ({ onPress, label = t('common.close') }) => (
  <TouchableOpacity onPress={onPress} hitSlop={12} accessibilityRole="button" accessibilityLabel={label}>
    <Ionicons name="close" size={22} color="#AAA" />
  </TouchableOpacity>
);

interface KeyboardSafeProps {
  style?: StyleProp<ViewStyle>;
  /** How far below the top of the screen it starts */
  offset?: number;
  children: React.ReactNode;
}

/**
 * Fills the screen and keeps a form above the keyboard. Android needs it as much as iOS:
 * the app draws behind the system bars, so its window doesn't shrink for the keyboard.
 */
export const KeyboardSafe: React.FC<KeyboardSafeProps> = ({ style, offset = 0, children }) => (
  <KeyboardAvoidingView style={[styles.fill, style]} behavior="padding" keyboardVerticalOffset={offset}>
    {children}
  </KeyboardAvoidingView>
);

/**
 * A whole screen that scrolls, without its text sliding under the clock. A `sheet` opens
 * over the screen before it: below the clock on iPhone, behind it on Android.
 */
export const ScrollScreen: React.FC<ScrollViewProps & { sheet?: boolean }> = ({ sheet = false, ...props }) => {
  const { top } = useSafeAreaInsets();
  const belowClock = sheet && Platform.OS === 'ios';
  return (
    <KeyboardSafe style={[styles.screen, { paddingTop: belowClock ? 0 : top }]} offset={belowClock ? top : 0}>
      <ScrollView keyboardShouldPersistTaps="handled" {...props} />
    </KeyboardSafe>
  );
};

/**
 * Holds an open card. One that is taller than the room it has (a small phone, large text)
 * scrolls instead of losing its title and close button. Give each card its own `key`.
 */
export const CardFrame: React.FC<{
  style?: StyleProp<ViewStyle>;
  onLayout: (event: LayoutChangeEvent) => void;
  children: React.ReactNode;
}> = ({ style, onLayout, children }) => {
  const scrollRef = useRef<ScrollView>(null);
  const heightRef = useRef(0);
  return (
    <ScrollView
      ref={scrollRef}
      style={[styles.cardFrame, style]}
      onLayout={onLayout}
      // What a tap adds goes at the bottom: bring it into view
      onContentSizeChange={(_, height) => {
        if (heightRef.current > 0 && height > heightRef.current) scrollRef.current?.scrollToEnd();
        heightRef.current = height;
      }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      bounces={false}
    >
      {children}
    </ScrollView>
  );
};

export const cardStyles = StyleSheet.create({
  /** Dims the screen behind a sheet, also where the sheet's corners are round */
  sheetBackdrop: {
    flex: 1,
    marginBottom: -24,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 14,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  title: {
    color: COLORS.text,
    fontWeight: '700',
    fontSize: 17,
  },
  subtitle: {
    color: COLORS.textDim,
    fontSize: 13,
    marginTop: 2,
  },
  line: {
    color: COLORS.textSoft,
    fontSize: 13,
    lineHeight: 18,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  grow: {
    flex: 1,
  },
  /** Fills the row, with more room for the longer label */
  share: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
  },
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
  screen: {
    backgroundColor: COLORS.background,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: 12,
    borderWidth: 1,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  outline: {
    borderColor: '#444',
  },
  disabled: {
    opacity: 0.5,
  },
  keepWidth: {
    flexShrink: 0,
  },
  cardFrame: {
    flexGrow: 0,
    flexShrink: 1,
    borderRadius: 16,
  },
  wrap: {
    flexWrap: 'wrap',
  },
  buttonText: {
    fontWeight: '700',
    fontSize: 14,
    flexShrink: 1,
    textAlign: 'center',
  },
  solidText: {
    color: COLORS.onAccent,
  },
  outlineText: {
    color: COLORS.text,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: '#3A4A40',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
  },
  chipSelected: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  chipText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#fff',
  },
});
