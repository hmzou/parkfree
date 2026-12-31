import React from 'react';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '../i18n';
import { useLocale } from '../contexts/LocaleContext';
import { LegendItem, legendItems, MAP_COLORS } from './mapStyle';
import { CloseButton, COLORS } from './ui';

export const LegendRow: React.FC<{ item: LegendItem }> = ({ item }) => (
  <View style={styles.row}>
    <View
      style={[
        item.shape === 'line' ? styles.line : styles.dot,
        item.shape === 'ring'
          ? { backgroundColor: MAP_COLORS.unclearFill, borderColor: item.color, borderWidth: 2 }
          : { backgroundColor: item.color },
        item.shape === 'mark' && styles.mark,
      ]}
    >
      {item.shape === 'mark' && <Text style={styles.markText} allowFontScaling={false}>!</Text>}
    </View>
    <Text style={styles.label}>{t(item.key)}</Text>
  </View>
);

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  showLayers: boolean;
  onToggleLayers: (value: boolean) => void;
  showWinterParking: boolean;
}

export const MapLegend: React.FC<Props> = ({ open, onOpenChange, showLayers, onToggleLayers, showWinterParking }) => {
  useLocale();
  const { height } = useWindowDimensions();
  if (!open) {
    return (
      <TouchableOpacity style={styles.toggle} onPress={() => onOpenChange(true)} activeOpacity={0.85} accessibilityRole="button">
        <Ionicons name="information-circle-outline" size={18} color="#fff" />
        <Text style={styles.toggleText}>{t('map.legend')}</Text>
      </TouchableOpacity>
    );
  }
  return (
    <View style={styles.panel}>
      <View style={styles.row}>
        <Text style={styles.title}>{t('map.legend')}</Text>
        <CloseButton onPress={() => onOpenChange(false)} />
      </View>
      {/* On a short screen the list scrolls, so the close button above it stays in reach */}
      <ScrollView style={{ maxHeight: height * 0.42 }} contentContainerStyle={styles.list}>
        {legendItems(showLayers, showWinterParking).map(item => <LegendRow key={item.key} item={item} />)}
      </ScrollView>
      <View style={styles.divider} />
      <View style={styles.row}>
        <Text style={[styles.label, styles.grow]}>{t('map.cityLayers')}</Text>
        <Switch
          value={showLayers}
          onValueChange={onToggleLayers}
          trackColor={{ false: '#333', true: '#00C853' }}
          thumbColor="#fff"
          accessibilityLabel={t('map.cityLayers')}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  // Beside the round buttons and above the wide one, so it takes no room from either
  toggle: {
    position: 'absolute',
    left: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    backgroundColor: COLORS.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: 12,
  },
  toggleText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
  },
  panel: {
    alignSelf: 'flex-start',
    maxWidth: 300,
    flexShrink: 1,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: 12,
    gap: 7,
  },
  list: {
    gap: 7,
  },
  title: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  mark: {
    width: 16,
    height: 16,
    borderRadius: 8,
    marginHorizontal: -2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markText: {
    color: MAP_COLORS.blockedMark,
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '900',
  },
  line: {
    width: 14,
    height: 4,
    borderRadius: 2,
  },
  label: {
    color: '#EEE',
    fontSize: 13,
    flexShrink: 1,
  },
  grow: {
    flex: 1,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.line,
  },
});
