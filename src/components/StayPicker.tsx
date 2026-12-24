import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '../i18n';
import { formatDuration, formatWhen } from '../i18n/time';
import { MAX_HOLD_MINUTES } from '../services/occupancy';
import { COLORS } from './ui';

const MINUTE = 60_000;
const STEP = 15 * MINUTE;
const FIRST_GUESS = 60 * MINUTE;

/** The quarter hour before or after `time`. */
export function stepTime(time: Date, direction: 1 | -1): Date {
  const quarters = time.getTime() / STEP;
  return new Date((direction === 1 ? Math.floor(quarters) + 1 : Math.ceil(quarters) - 1) * STEP);
}

interface Props {
  /** When to leave; null = no limit, no countdown */
  value: Date | null;
  /** The latest time the rules allow, if known */
  limit: Date | null;
  now: Date;
  onChange: (value: Date | null) => void;
}

/** "Leave by 3:45 p.m." with a button either side. */
export const StayPicker: React.FC<Props> = ({ value, limit, now, onChange }) => {
  const earlier = value && stepTime(value, -1);
  const later = value ? stepTime(value, 1) : stepTime(new Date(now.getTime() + FIRST_GUESS), 1);
  const canGoEarlier = !!earlier && earlier.getTime() - now.getTime() >= 5 * MINUTE;
  const canGoLater = later.getTime() - now.getTime() <= MAX_HOLD_MINUTES * MINUTE;
  const tooLong = !!limit && (!value || value > limit);

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <Step icon="remove" label={t('session.earlier')} disabled={!canGoEarlier} onPress={() => onChange(earlier)} />
        <View style={styles.middle}>
          <Text style={styles.time}>
            {value ? t('session.leaveBy', { time: formatWhen(value, now) }) : t('session.noCountdown')}
          </Text>
          {value && (
            <Text style={styles.sub}>
              {formatDuration(Math.max(1, Math.round((value.getTime() - now.getTime()) / MINUTE)))}
            </Text>
          )}
        </View>
        <Step icon="add" label={t('session.later')} disabled={!canGoLater} onPress={() => onChange(later)} />
      </View>
      {tooLong ? (
        <TouchableOpacity onPress={() => onChange(limit)} accessibilityRole="button">
          <Text style={styles.warn}>{t('session.pastLimit', { time: formatWhen(limit!, now) })}</Text>
        </TouchableOpacity>
      ) : value && !limit && (
        <TouchableOpacity onPress={() => onChange(null)} accessibilityRole="button">
          <Text style={styles.link}>{t('session.dropCountdown')}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const Step: React.FC<{ icon: 'add' | 'remove'; label: string; disabled: boolean; onPress: () => void }> = ({
  icon, label, disabled, onPress,
}) => (
  <TouchableOpacity
    style={[styles.step, disabled && styles.stepOff]}
    onPress={onPress}
    disabled={disabled}
    accessibilityRole="button"
    accessibilityLabel={label}
    activeOpacity={0.8}
  >
    <Ionicons name={icon} size={22} color="#fff" />
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  middle: {
    flex: 1,
    alignItems: 'center',
  },
  time: {
    color: COLORS.text,
    fontWeight: '700',
    fontSize: 15,
  },
  sub: {
    color: COLORS.textDim,
    fontSize: 12,
    marginTop: 1,
  },
  step: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepOff: {
    opacity: 0.3,
  },
  warn: {
    color: COLORS.warn,
    fontSize: 13,
    textAlign: 'center',
  },
  link: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
});
