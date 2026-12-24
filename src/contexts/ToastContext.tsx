/** Short messages at the bottom of the screen. Unlike Alert.alert, they also work on the web. */
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../i18n';

export interface ToastMessage {
  title: string;
  detail?: string;
  tone?: 'ok' | 'warn' | 'error';
  action?: { label: string; onPress: () => void };
}

const TONES = {
  ok: { icon: 'checkmark-circle', color: '#00E676' },
  warn: { icon: 'alert-circle', color: '#FFB300' },
  error: { icon: 'close-circle', color: '#FF5252' },
} as const;

const SHOW_MS = 4_500;
/** Messages with a button stay long enough to read and reach it */
const SHOW_WITH_ACTION_MS = 10_000;

const ToastContext = createContext<(message: ToastMessage) => void>(() => {});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const [current, setCurrent] = useState<ToastMessage | null>(null);
  const [opacity] = useState(() => new Animated.Value(0));

  const show = useCallback((message: ToastMessage) => setCurrent({ ...message }), []);
  const hide = useCallback(() => setCurrent(null), []);

  useEffect(() => {
    if (!current) return;
    opacity.setValue(0);
    Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    const timer = setTimeout(hide, current.action ? SHOW_WITH_ACTION_MS : SHOW_MS);
    return () => clearTimeout(timer);
  }, [current, hide, opacity]);

  const tone = TONES[current?.tone ?? 'ok'];

  return (
    <ToastContext.Provider value={show}>
      {children}
      {current && (
        <View style={[styles.wrap, { bottom: insets.bottom + 148 }]} pointerEvents="box-none">
          <Animated.View
            style={[styles.toast, { opacity, borderLeftColor: tone.color }]}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            <Ionicons name={tone.icon} size={20} color={tone.color} />
            <View style={styles.texts}>
              <Text style={styles.title}>{current.title}</Text>
              {current.detail && <Text style={styles.detail}>{current.detail}</Text>}
              {current.action && (
                <TouchableOpacity
                  onPress={() => { hide(); current.action?.onPress(); }}
                  accessibilityRole="button"
                  hitSlop={8}
                >
                  <Text style={styles.action}>{current.action.label}</Text>
                </TouchableOpacity>
              )}
            </View>
            <TouchableOpacity onPress={hide} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('common.close')}>
              <Ionicons name="close" size={18} color="#AAA" />
            </TouchableOpacity>
          </Animated.View>
        </View>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): (message: ToastMessage) => void {
  return useContext(ToastContext);
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 900,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    width: '100%',
    maxWidth: 480,
    backgroundColor: '#222',
    borderRadius: 14,
    borderLeftWidth: 4,
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 12,
  },
  texts: {
    flex: 1,
    gap: 3,
  },
  title: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  detail: {
    color: '#CCC',
    fontSize: 13,
    lineHeight: 18,
  },
  action: {
    color: '#00E676',
    fontSize: 14,
    fontWeight: '700',
    paddingVertical: 4,
  },
});
