/** Filters above the map and buttons over it. */
import React from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '../i18n';
import { MAP_COLORS, MapFilters } from './mapStyle';
import { Button, Chip, COLORS } from './ui';

interface ChipsProps {
  filters: MapFilters;
  onChange: (filters: MapFilters) => void;
  takenCount: number;
  /** On a wide screen the chips fill several rows instead of scrolling sideways */
  wide: boolean;
  onStayFor: () => void;
  onFindCar?: () => void;
}

export const FilterChips: React.FC<ChipsProps> = ({ filters, onChange, takenCount, wide, onStayFor, onFindCar }) => {
  const toggle = (key: keyof MapFilters) => () => onChange({ ...filters, [key]: !filters[key] });
  const chips = (
    <>
      {onFindCar && <Chip icon="car-sport" iconColor={MAP_COLORS.car} label={t('map.findCar')} onPress={onFindCar} />}
      <Chip icon="hourglass-outline" label={t('map.stayFor')} onPress={onStayFor} />
      <Chip icon="leaf-outline" label={t('map.freeNow')} selected={filters.freeNow} onPress={toggle('freeNow')} />
      <Chip
        icon="shield-checkmark-outline"
        label={t('map.confirmedOnly')}
        selected={filters.confirmedOnly}
        onPress={toggle('confirmedOnly')}
      />
      <Chip
        dot={MAP_COLORS.taken}
        label={takenCount > 0 ? t('map.takenCount', { count: takenCount }) : t('map.taken')}
        selected={filters.showTaken}
        onPress={toggle('showTaken')}
      />
    </>
  );
  if (wide) return <View style={styles.chipRows}>{chips}</View>;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.chips}
      contentContainerStyle={styles.chipsContent}
    >
      {chips}
    </ScrollView>
  );
};

interface ButtonsProps {
  located: boolean;
  locating: boolean;
  onLocate: () => void;
  onAddSpot: () => void;
  onScan: () => void;
}

/** An iPhone SE or a small Android phone: a taller stack would cover the messages at the top */
const SHORT_SCREEN = 700;

export const MapButtons: React.FC<ButtonsProps> = ({ located, locating, onLocate, onAddSpot, onScan }) => {
  const short = useWindowDimensions().height < SHORT_SCREEN;
  return (
    <View style={styles.buttons} pointerEvents="box-none">
      <View style={[styles.pair, short && styles.beside]} pointerEvents="box-none">
        <RoundButton icon="add" label={t('map.addSpot')} onPress={onAddSpot} />
        <RoundButton
          icon={located ? 'locate' : 'locate-outline'}
          color={located ? MAP_COLORS.user : '#AAA'}
          label={t('map.locateMe')}
          busy={locating}
          onPress={onLocate}
        />
      </View>
      <Button kind="solid" icon="scan" label={t('map.scanSign')} onPress={onScan} style={styles.scan} />
    </View>
  );
};

const RoundButton: React.FC<{
  icon: keyof typeof Ionicons.glyphMap;
  color?: string;
  label: string;
  busy?: boolean;
  onPress: () => void;
}> = ({ icon, color = COLORS.text, label, busy = false, onPress }) => (
  <TouchableOpacity
    style={styles.round}
    onPress={onPress}
    disabled={busy}
    activeOpacity={0.85}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    {busy ? <ActivityIndicator size="small" color={color} /> : <Ionicons name={icon} size={22} color={color} />}
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  // Lets the row reach both screen edges while its first chip lines up with the search bar
  chips: {
    marginHorizontal: -12,
    flexGrow: 0,
  },
  chipsContent: {
    paddingHorizontal: 12,
    gap: 8,
  },
  chipRows: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  buttons: {
    marginLeft: 'auto',
    maxWidth: '100%',
    alignItems: 'flex-end',
    gap: 10,
  },
  pair: {
    gap: 10,
  },
  beside: {
    flexDirection: 'row',
  },
  round: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
  },
  scan: {
    borderRadius: 24,
    minHeight: 48,
    paddingHorizontal: 18,
    elevation: 8,
  },
});
