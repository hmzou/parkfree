import React, { useEffect, useState } from 'react';
import {
  View,
  Switch,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useUpdates } from 'expo-updates';
import * as WebBrowser from 'expo-web-browser';
import { FeedbackModal } from '../../src/components/FeedbackModal';
import { LegendRow } from '../../src/components/MapLegend';
import { legendItems } from '../../src/components/mapStyle';
import { Button, COLORS, ScrollScreen } from '../../src/components/ui';
import { useAuth } from '../../src/contexts/AuthContext';
import { useLocale } from '../../src/contexts/LocaleContext';
import { useSessionContext } from '../../src/contexts/SessionContext';
import { t } from '../../src/i18n';
import { formatDuration, formatMoment } from '../../src/i18n/time';
import { PRIVACY_URL } from '../../src/links';
import { lastUpdate, restart, storeVersion } from '../../src/services/appUpdates';
import { ambassadorLevel, countMySignReports } from '../../src/services/signs/reports';
import { countUserSessions } from '../../src/services/firebase';
import { setWarnMinutes, useCounting, useWarnMinutes, WARN_CHOICES } from '../../src/services/preferences';
import { allowCounting } from '../../src/services/usage';

interface Choice<T> {
  value: T;
  label: string;
}

/** A row of options of which one is picked. */
function Choices<T extends string | number>({ options, value, onChange }: {
  options: Choice<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.choices} accessibilityRole="radiogroup">
      {options.map(option => {
        const checked = option.value === value;
        return (
          <TouchableOpacity
            key={option.value}
            style={[styles.choice, checked && styles.choiceChecked]}
            onPress={() => onChange(option.value)}
            activeOpacity={0.8}
            accessibilityRole="radio"
            accessibilityState={{ checked }}
          >
            <Text style={[styles.choiceText, checked && styles.choiceTextChecked]}>{option.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export default function ProfileScreen() {
  const { userId, session } = useSessionContext();
  const { locale, setLocale } = useLocale();
  const warnMinutes = useWarnMinutes();
  const counting = useCounting();
  const [writing, setWriting] = useState(false);
  const updated = lastUpdate();
  const { isUpdatePending } = useUpdates();

  const { account } = useAuth();
  const [signs, setSigns] = useState<{ uid: string; count: number } | null>(null);
  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    countMySignReports(account.uid)
      .then(count => { if (!cancelled) setSigns({ uid: account.uid, count }); })
      .catch(err => console.warn('Sign count unavailable:', err));
    return () => { cancelled = true; };
  }, [account]);
  // Not the previous account's
  const signCount = account && signs?.uid === account.uid ? signs.count : null;
  const level = ambassadorLevel(signCount ?? 0);

  const [sessionCount, setSessionCount] = useState<number | null>(null);
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    countUserSessions(userId)
      .then(count => { if (!cancelled) setSessionCount(count); })
      .catch((err) => {
        console.warn('Session count error:', err);
        if (!cancelled) setSessionCount(null);
      });
    return () => { cancelled = true; };
  }, [userId, session?.id]);

  return (
    <ScrollScreen contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <Text style={styles.screenTitle} accessibilityRole="header">{t('profile.title')}</Text>

      {/* Account card */}
      <TouchableOpacity
        style={styles.card}
        onPress={() => router.push('/account')}
        activeOpacity={0.85}
        accessibilityRole="button"
      >
        <View style={styles.cardHeader}>
          <Ionicons name="person-circle-outline" size={22} color="#00C853" />
          <Text style={[styles.cardTitle, { flex: 1 }]}>{t('account.title')}</Text>
          <Ionicons name="chevron-forward" size={18} color="#666" />
        </View>
        {account ? (
          <>
            <Text style={styles.accountName}>{account.displayName || account.email}</Text>
            {account.displayName && account.email && <Text style={styles.rowLabel}>{account.email}</Text>}
            {account.email && !account.emailVerified && (
              <Text style={styles.warn}>{t('account.notVerifiedShort')}</Text>
            )}
          </>
        ) : (
          <>
            <Text style={styles.rowLabel}>{t('account.signedOutHint')}</Text>
            <View style={styles.signInBtn}>
              <Text style={styles.signInText}>{t('account.signInOrCreate')}</Text>
            </View>
          </>
        )}
        <View style={styles.row}>
          <Text style={styles.rowLabel}>{t('profile.sessionsParked')}</Text>
          <Text style={styles.rowValue}>{sessionCount ?? '—'}</Text>
        </View>
      </TouchableOpacity>

      {/* Ambassador card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Ionicons name="ribbon-outline" size={22} color="#00C853" />
          <Text style={styles.cardTitle}>{t('ambassador.title')}</Text>
        </View>
        <Text style={styles.rowLabel}>{t('ambassador.profileBlurb')}</Text>
        {account && (
          <>
            <View style={styles.row}>
              <Text style={styles.rowLabel}>{t('ambassador.signsPhotographed')}</Text>
              <Text style={styles.rowValue}>{signCount ?? '—'}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.rowLabel}>{t('ambassador.levelLabel')}</Text>
              <Text style={styles.rowValue}>{t(`ambassador.level${level.level}`)}</Text>
            </View>
            {level.next !== null && signCount !== null && (
              <Text style={styles.openSource}>{t('ambassador.nextLevel', { count: level.next - signCount })}</Text>
            )}
          </>
        )}
        <Button
          label={t('map.scanSign')}
          icon="scan"
          kind="solid"
          onPress={() => router.push('/scan')}
        />
      </View>

      {/* Language card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Ionicons name="language-outline" size={22} color="#00C853" />
          <Text style={styles.cardTitle}>{t('profile.language')}</Text>
        </View>

        <Choices
          options={[{ value: 'en', label: 'English' }, { value: 'fr', label: 'Français' }]}
          value={locale}
          onChange={setLocale}
        />
      </View>

      {/* Reminder card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Ionicons name="notifications-outline" size={22} color="#00C853" />
          <Text style={styles.cardTitle}>{t('profile.reminder')}</Text>
        </View>
        <Text style={styles.rowLabel}>{t('profile.reminderHint')}</Text>
        <Choices
          options={WARN_CHOICES.map(minutes => ({ value: minutes, label: formatDuration(minutes) }))}
          value={warnMinutes}
          onChange={setWarnMinutes}
        />
      </View>

      {/* Pin legend card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Ionicons name="map-outline" size={22} color="#00C853" />
          <Text style={styles.cardTitle}>{t('map.legend')}</Text>
        </View>

        {legendItems(true, true).map(item => <LegendRow key={item.key} item={item} />)}
      </View>

      {/* Feedback card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Ionicons name="chatbubble-ellipses-outline" size={22} color="#00C853" />
          <Text style={styles.cardTitle}>{t('feedback.title')}</Text>
        </View>
        <Text style={styles.rowLabel}>{t('feedback.blurb')}</Text>
        <Button label={t('feedback.open')} icon="create-outline" onPress={() => setWriting(true)} />
        <FeedbackModal visible={writing} onClose={() => setWriting(false)} />
      </View>

      {/* About card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Ionicons name="information-circle-outline" size={22} color="#00C853" />
          <Text style={styles.cardTitle}>{t('profile.about')}</Text>
        </View>

        <View style={styles.row}>
          <Text style={styles.rowLabel}>{t('profile.version')}</Text>
          <Text style={styles.rowValue}>{storeVersion() || '—'}</Text>
        </View>
        {updated && (
          <View style={styles.row}>
            <Text style={styles.rowLabel}>{t('profile.updated')}</Text>
            <Text style={styles.rowValue}>{formatMoment(updated)}</Text>
          </View>
        )}
        {isUpdatePending && (
          <Button label={t('profile.newVersion')} icon="refresh" kind="solid" onPress={() => void restart()} />
        )}

        <View style={styles.row}>
          <Text style={[styles.rowLabel, styles.switchLabel]}>{t('profile.counting')}</Text>
          <Switch
            value={counting}
            onValueChange={on => void allowCounting(on)}
            accessibilityLabel={t('profile.counting')}
            trackColor={{ false: '#333', true: '#00C853' }}
            thumbColor="#fff"
          />
        </View>
        <Text style={styles.openSource}>{t('profile.countingHint')}</Text>

        <Text style={styles.openSource}>{t('profile.openSource')}</Text>
        <Button
          label={t('profile.privacy')}
          icon="shield-checkmark-outline"
          onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_URL)}
        />
      </View>
    </ScrollScreen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 32,
    gap: 16,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  screenTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: '#fff',
    marginBottom: 4,
  },
  card: {
    backgroundColor: '#1A1A1A',
    borderRadius: 16,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: '#2A2A2A',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  cardTitle: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rowLabel: {
    color: '#AAA',
    fontSize: 14,
  },
  switchLabel: {
    flex: 1,
    paddingRight: 12,
  },
  rowValue: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    maxWidth: '60%',
    textAlign: 'right',
  },
  choices: {
    flexDirection: 'row',
    gap: 8,
  },
  choice: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
    backgroundColor: '#111',
    borderWidth: 1,
    borderColor: '#333',
  },
  choiceChecked: {
    backgroundColor: 'rgba(0,200,83,0.15)',
    borderColor: '#00C853',
  },
  choiceText: {
    color: '#BBB',
    fontWeight: '600',
    fontSize: 14,
  },
  choiceTextChecked: {
    color: COLORS.accent,
  },
  accountName: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '700',
  },
  warn: {
    color: '#FFB300',
    fontSize: 13,
  },
  signInBtn: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: '#00E676',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signInText: {
    flexShrink: 1,
    textAlign: 'center',
    color: '#111',
    fontWeight: '700',
    fontSize: 15,
  },
  openSource: {
    color: COLORS.textDim,
    fontSize: 12,
    lineHeight: 18,
  },
});
