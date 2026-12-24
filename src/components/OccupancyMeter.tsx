import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { t } from '../i18n';
import { COLORS } from './ui';

/** From here on a lot counts as full, and the card offers somewhere else */
export const LOT_FULL_RATIO = 0.85;

interface Props {
  /** ParkFree users parked in this lot right now */
  activeCount: number;
  capacity: number;
}

export const OccupancyMeter: React.FC<Props> = ({ activeCount, capacity }) => {
  const ratio = Math.min(activeCount / Math.max(capacity, 1), 1);
  const color = ratio >= LOT_FULL_RATIO ? COLORS.danger : ratio >= 0.6 ? COLORS.warn : COLORS.accent;
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.label}>{t(ratio >= LOT_FULL_RATIO ? 'occupancy.lotFull' : 'occupancy.lotOccupancy')}</Text>
        <Text style={[styles.share, { color }]}>{Math.round(ratio * 100)} %</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${ratio * 100}%`, backgroundColor: color }]} />
      </View>
      <Text style={styles.count}>{t('occupancy.spotsUsed', { used: activeCount, total: capacity })}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: 6,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  label: {
    color: COLORS.textSoft,
    fontSize: 13,
    fontWeight: '600',
  },
  share: {
    fontSize: 13,
    fontWeight: '800',
  },
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: '#2A2A2A',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 4,
  },
  count: {
    color: COLORS.textDim,
    fontSize: 12,
  },
});
