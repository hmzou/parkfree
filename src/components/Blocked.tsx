/** A street or pin that drivers reported as blocked for a while, when its mark or what is under it is tapped. */
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useToast } from '../contexts/ToastContext';
import { t } from '../i18n';
import { prettyRoad } from '../i18n/roads';
import { formatDay, formatWhen, sameDay } from '../i18n/time';
import { answerBlockage } from '../services/blockageReports';
import type { Blockage } from '../services/blockages';
import { MAP_COLORS } from './mapStyle';
import { Button, ButtonRow, cardStyles, CloseButton, COLORS } from './ui';

/** "Reported by one driver · 2:30 p.m." */
function reportedBy({ drivers, reportedAt }: Blockage, now: Date): string {
  const when = sameDay(reportedAt, now) ? formatWhen(reportedAt, now) : formatDay(reportedAt);
  return `${drivers === 1 ? t('blocked.byOne') : t('blocked.byMany', { count: drivers })} · ${when}`;
}

function reasonName({ reason }: Blockage): string | null {
  return reason === 'other' ? null : t(`blocked.reason.${reason}`);
}

/** What the cards of a street and of a pin need to know and to report about it */
export interface BlockedProps {
  blockage: Blockage | null;
  onShowBlockage: (blockage: Blockage) => void;
  onReportBlocked: () => void;
}

/** On the card of what is blocked. A tap opens the card below. */
export const BlockedNotice: React.FC<{ blockage: Blockage; now: Date; onPress: () => void }> = ({ blockage, now, onPress }) => (
  <TouchableOpacity style={styles.notice} onPress={onPress} activeOpacity={0.8} accessibilityRole="button">
    <Ionicons name="alert-circle" size={20} color={MAP_COLORS.blocked} />
    <View style={cardStyles.grow}>
      <Text style={styles.noticeTitle}>{[t('blocked.title'), reasonName(blockage)].filter(Boolean).join(' · ')}</Text>
      <Text style={cardStyles.subtitle}>{reportedBy(blockage, now)}</Text>
    </View>
    <Ionicons name="chevron-forward" size={16} color={COLORS.textDim} />
  </TouchableOpacity>
);

interface Props {
  blockage: Blockage;
  now: Date;
  onDismiss: () => void;
}

/** Who says so and until when, and a driver who is there can say how it is now. */
export const BlockedCard: React.FC<Props> = ({ blockage, now, onDismiss }) => {
  const toast = useToast();
  const [state, setState] = useState<'idle' | 'sending' | 'failed'>('idle');
  const about = [prettyRoad(blockage.road), reasonName(blockage)].filter(Boolean).join(' · ');

  const answer = async (still: boolean) => {
    setState('sending');
    try {
      await answerBlockage(blockage, still, now);
      toast({ title: t('reports.thanks'), detail: still ? undefined : t('blocked.cleared') });
      onDismiss();
    } catch (err) {
      console.warn('Answer about a blocked street failed:', err);
      setState('failed');
    }
  };

  return (
    <View style={[cardStyles.card, styles.edge]}>
      <View style={cardStyles.header}>
        <View style={cardStyles.grow}>
          <Text style={cardStyles.title} accessibilityRole="header">{t('blocked.title')}</Text>
          {about !== '' && <Text style={styles.about}>{about}</Text>}
        </View>
        <CloseButton onPress={onDismiss} />
      </View>
      <Text style={cardStyles.line}>
        {reportedBy(blockage, now)}{'\n'}
        {sameDay(blockage.until, now) ? t('blocked.untilTonight') : t('blocked.untilDay', { day: formatDay(blockage.until) })}
      </Text>
      <Text style={styles.question}>{t('blocked.there')}</Text>
      <ButtonRow>
        <Button
          style={cardStyles.share}
          icon="alert-circle"
          color={MAP_COLORS.blocked}
          label={t('blocked.still')}
          onPress={() => void answer(true)}
          disabled={state === 'sending'}
        />
        <Button
          style={cardStyles.share}
          icon="checkmark-circle"
          label={t('blocked.clear')}
          onPress={() => void answer(false)}
          disabled={state === 'sending'}
        />
      </ButtonRow>
      {state === 'failed' && <Text style={styles.failed}>{t('errors.tryAgain')}</Text>}
    </View>
  );
};

const styles = StyleSheet.create({
  edge: {
    borderLeftWidth: 4,
    borderLeftColor: MAP_COLORS.blocked,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 10,
    padding: 10,
    backgroundColor: 'rgba(255,214,0,0.1)',
  },
  noticeTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
  about: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
    marginTop: 2,
  },
  question: {
    color: COLORS.textSoft,
    fontSize: 13,
    fontWeight: '600',
  },
  failed: {
    color: COLORS.danger,
    fontSize: 13,
  },
});
