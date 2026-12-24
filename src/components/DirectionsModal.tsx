import React from 'react';
import { Linking, Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DirectionsTarget } from '../types';
import { t } from '../i18n';
import { CloseButton, COLORS } from './ui';

/** These links open the app when it is installed and its website when it isn't. */
const NAV_APPS: { name: string; icon: keyof typeof Ionicons.glyphMap; url: (at: string) => string; appleOnly?: boolean }[] = [
  {
    name: 'Google Maps',
    icon: 'navigate-circle-outline',
    url: at => `https://www.google.com/maps/dir/?api=1&destination=${at}&travelmode=driving`,
  },
  { name: 'Waze', icon: 'car-outline', url: at => `https://waze.com/ul?ll=${at}&navigate=yes` },
  { name: 'Apple Maps', icon: 'map-outline', url: at => `https://maps.apple.com/?daddr=${at}&dirflg=d`, appleOnly: true },
];

interface Props {
  target: DirectionsTarget | null;
  onClose: () => void;
}

export const DirectionsModal: React.FC<Props> = ({ target, onClose }) => {
  const insets = useSafeAreaInsets();
  if (!target) return null;
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <TouchableOpacity accessibilityRole="button" style={styles.backdrop} activeOpacity={1} onPress={onClose} accessibilityLabel={t('common.close')} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.header}>
          <View style={styles.titles}>
            <Text style={styles.title} accessibilityRole="header">{t('directions.title')}</Text>
            <Text style={styles.subtitle} numberOfLines={2}>{target.label}</Text>
          </View>
          <CloseButton onPress={onClose} />
        </View>
        <View style={styles.apps}>
          {NAV_APPS.filter(app => !app.appleOnly || Platform.OS === 'ios').map(app => (
            <TouchableOpacity
              key={app.name}
              style={styles.app}
              onPress={() => {
                void Linking.openURL(app.url(`${target.lat},${target.lng}`));
                onClose();
              }}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Ionicons name={app.icon} size={28} color={COLORS.accent} />
              <Text style={styles.appName}>{app.name}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 18,
  },
  header: {
    flexDirection: 'row',
    gap: 10,
  },
  titles: {
    flex: 1,
    gap: 3,
  },
  title: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  subtitle: {
    color: COLORS.textDim,
    fontSize: 14,
  },
  apps: {
    flexDirection: 'row',
    gap: 10,
  },
  app: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#3A3A3A',
    paddingVertical: 16,
  },
  appName: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
  },
});
