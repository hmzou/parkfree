import React, { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Banner } from '../../src/components/Banner';
import { ParkingRecordModal } from '../../src/components/ParkingRecordModal';
import { COLORS } from '../../src/components/ui';
import { useLocale } from '../../src/contexts/LocaleContext';
import { useSessionContext } from '../../src/contexts/SessionContext';
import { t } from '../../src/i18n';
import { sessionPlace } from '../../src/i18n/places';
import { formatDuration } from '../../src/i18n/time';
import { loadHistory, ParkingHistory } from '../../src/services/history';
import { sessionTimes } from '../../src/services/localSession';
import { ParkingSession } from '../../src/types';

function formatStart(date: Date): string {
  return date.toLocaleString(t('common.dateLocale'), {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

const SessionCard: React.FC<{
  session: ParkingSession;
  phoneEnds: Record<string, string>;
  onPress: () => void;
}> = ({ session, phoneEnds, onPress }) => {
  const { start, end } = sessionTimes(session, phoneEnds);
  const minutes = end && Math.max(1, Math.round((end.getTime() - start.getTime()) / 60_000));
  return (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.8}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityHint={t('record.open')}
    >
      <View style={styles.row}>
        <Ionicons name="car-outline" size={18} color={COLORS.accent} />
        <Text style={styles.place} numberOfLines={2}>{sessionPlace(session)}</Text>
        {session.hitLimit && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{t('history.limitHit')}</Text>
          </View>
        )}
      </View>
      <Text style={styles.when}>
        {[formatStart(start), minutes && formatDuration(minutes)].filter(Boolean).join(' · ')}
      </Text>
      {session.localOnly && <Text style={styles.phoneOnly}>{t('history.phoneOnly')}</Text>}
      <View style={styles.row}>
        <Ionicons name="document-text-outline" size={14} color={COLORS.accent} />
        <Text style={styles.link}>{t('record.open')}</Text>
      </View>
    </TouchableOpacity>
  );
};

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  useLocale();
  const { userId, session: current } = useSessionContext();
  const currentId = current?.id;
  const [loaded, setLoaded] = useState<{ userId: string | null; history: ParkingHistory } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [recordFor, setRecordFor] = useState<ParkingSession | null>(null);

  // Every time the tab opens, and again when a parking ends or the account changes
  useFocusEffect(useCallback(() => {
    let left = false;
    void loadHistory(userId).then(history => {
      if (!left) setLoaded({ userId, history });
    });
    return () => { left = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `currentId` changes when a parking starts or ends
  }, [userId, currentId]));

  const refresh = async () => {
    setRefreshing(true);
    const history = await loadHistory(userId);
    setLoaded({ userId, history });
    setRefreshing(false);
  };

  // Never the previous account's parking
  const history = loaded?.userId === userId ? loaded.history : null;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 16 }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={COLORS.accent} />}
    >
      <Text style={styles.title} accessibilityRole="header">{t('history.title')}</Text>

      {!history && <ActivityIndicator size="large" color={COLORS.accent} style={styles.empty} />}
      {history?.offline && (
        <Banner
          icon="cloud-offline-outline"
          tone="warn"
          text={t('history.offline')}
          actionLabel={t('errors.retry')}
          onPress={() => void refresh()}
          disabled={refreshing}
        />
      )}
      {history && !history.offline && history.sessions.length === 0 && (
        <View style={styles.empty}>
          <Ionicons name="car-outline" size={48} color="#555" />
          <Text style={styles.emptyText}>{t('history.empty')}</Text>
        </View>
      )}
      {history?.sessions.map(session => (
        <SessionCard
          key={session.id}
          session={session}
          phoneEnds={history.phoneEnds}
          onPress={() => setRecordFor(session)}
        />
      ))}

      <ParkingRecordModal
        session={recordFor}
        phoneEnds={history?.phoneEnds}
        onClose={() => setRecordFor(null)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 32,
    gap: 12,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.text,
    marginBottom: 4,
  },
  empty: {
    paddingTop: 60,
    alignItems: 'center',
    gap: 12,
  },
  emptyText: {
    color: COLORS.textDim,
    fontSize: 16,
    textAlign: 'center',
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 16,
    gap: 8,
    borderWidth: 1,
    borderColor: '#2A2A2A',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  place: {
    color: COLORS.text,
    fontWeight: '700',
    fontSize: 15,
    flex: 1,
  },
  badge: {
    backgroundColor: 'rgba(244,67,54,0.15)',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: {
    color: COLORS.danger,
    fontSize: 11,
    fontWeight: '700',
  },
  when: {
    color: COLORS.textSoft,
    fontSize: 14,
  },
  phoneOnly: {
    color: COLORS.textDim,
    fontSize: 12,
  },
  link: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: '600',
  },
});
