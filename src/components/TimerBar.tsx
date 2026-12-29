import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ParkingSession } from '../types';
import { t } from '../i18n';
import { formatDuration, formatWhen } from '../i18n/time';
import { useLocale } from '../contexts/LocaleContext';
import { sessionPlace } from '../i18n/places';
import { useWarnMinutes } from '../services/preferences';

interface Props {
  session: ParkingSession;
  onLeave: () => void;
  onFindCar?: () => void;
}

const COLORS = { green: '#00C853', yellow: '#FFC107', red: '#FF5252' };
/** Being offline for a moment is normal; only then is it worth mentioning */
const PENDING_NOTICE_MS = 15_000;

interface Countdown {
  text: string;
  color: string;
  /** Share of the time left, 1 to 0; null without a limit */
  left: number | null;
}

/** `warnMinutes`: when the countdown turns yellow, along with the reminder */
export function describeSession(session: ParkingSession, warnMinutes: number, now: Date): Countdown {
  const { startTime, leaveBy } = session;
  if (!leaveBy) {
    const minutes = Math.max(0, Math.floor((now.getTime() - startTime.getTime()) / 60_000));
    return { text: t('session.parkedFor', { duration: formatDuration(minutes) }), color: COLORS.green, left: null };
  }
  const seconds = Math.ceil((leaveBy.getTime() - now.getTime()) / 1000);
  if (seconds <= 0) {
    const over = Math.floor(-seconds / 60);
    return {
      text: over > 0 ? t('session.overBy', { duration: formatDuration(over) }) : t('session.timeUp'),
      color: COLORS.red,
      left: 0,
    };
  }
  const total = (leaveBy.getTime() - startTime.getTime()) / 1000;
  return {
    // Seconds only matter in the final hour
    text: seconds >= 3600
      ? t('session.timeLeftLong', { duration: formatDuration(Math.floor(seconds / 60)) })
      : t('session.timeRemaining', { minutes: Math.floor(seconds / 60), seconds: String(seconds % 60).padStart(2, '0') }),
    color: seconds <= warnMinutes * 60 ? COLORS.yellow : COLORS.green,
    left: total > 0 ? Math.min(1, seconds / total) : 0,
  };
}

/** The parked car's countdown. It keeps its own clock so the map doesn't redraw every second. */
export const TimerBar: React.FC<Props> = ({ session, onLeave, onFindCar }) => {
  useLocale();
  const warnMinutes = useWarnMinutes();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const { text, color, left } = describeSession(session, warnMinutes, now);
  const notShared = (session.pending || session.localOnly)
    && now.getTime() - session.startTime.getTime() > PENDING_NOTICE_MS;

  return (
    <View style={styles.container}>
      {left !== null && (
        <View style={styles.trackOuter}>
          <View style={[styles.trackFill, { width: `${left * 100}%`, backgroundColor: color }]} />
        </View>
      )}

      <View style={styles.row}>
        <View style={styles.info}>
          <Text style={[styles.time, { color }]}>{text}</Text>
          <View style={styles.dotRow}>
            <View style={[styles.dot, { backgroundColor: color }]} />
            {/* The time to leave comes first: on a small phone the end is what gets cut */}
            <Text style={styles.label} numberOfLines={2}>
              {session.leaveBy ? `${t('session.until', { time: formatWhen(session.leaveBy, now) })} · ` : ''}
              {sessionPlace(session)}
            </Text>
          </View>
        </View>

        {onFindCar && (
          <TouchableOpacity
            style={styles.findBtn}
            onPress={onFindCar}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('map.findCar')}
          >
            <Ionicons name="locate" size={18} color="#FF6D00" />
          </TouchableOpacity>
        )}

        <TouchableOpacity style={styles.leaveBtn} onPress={onLeave} activeOpacity={0.8} accessibilityRole="button">
          <Ionicons name="log-out-outline" size={18} color="#fff" />
          <Text style={styles.leaveBtnText}>{t('actions.leaving')}</Text>
        </TouchableOpacity>
      </View>
      {notShared && <Text style={styles.offline}>{t('session.onPhoneOnly')}</Text>}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#1A1A1A',
    borderTopWidth: 1,
    borderTopColor: '#2A2A2A',
  },
  trackOuter: {
    height: 3,
    backgroundColor: '#2A2A2A',
  },
  trackFill: {
    height: 3,
    borderRadius: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  info: {
    flex: 1,
    gap: 4,
    marginRight: 12,
  },
  dotRow: {
    flexDirection: 'row',
    gap: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 4,
    flexShrink: 0,
  },
  label: {
    // Never just as wide as its text: Android would then sometimes hide the last word
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    color: '#AAA',
    fontWeight: '500',
  },
  time: {
    fontSize: 18,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  offline: {
    color: '#FFB300',
    fontSize: 12,
    marginTop: -6,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  findBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,109,0,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,109,0,0.35)',
    marginRight: 8,
  },
  leaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F44336',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    gap: 6,
    flexShrink: 0,
  },
  leaveBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
  },
});
