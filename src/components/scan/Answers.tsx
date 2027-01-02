import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '../../i18n';
import type { RuleVerdict } from '../../services/cityRules';
import type { PostSide } from '../../services/signs/scan';
import { RulePanel } from '../RulePanel';
import { cardStyles, COLORS } from '../ui';

export interface SideAnswer extends PostSide {
  /** Null where none of the signs count */
  verdict: RuleVerdict | null;
}

interface Props {
  answers: SideAnswer[];
  now: Date;
  /** Extra lines */
  children?: React.ReactNode;
}

/** The answer for a car at the sign, or one for each side of it when the signs on the post point different ways. */
export const Answers: React.FC<Props> = ({ answers, now, children }) => {
  const [only] = answers;
  if (answers.length === 1 && only.verdict) return <RulePanel verdict={only.verdict} now={now}>{children}</RulePanel>;
  return (
    <>
      {answers.map(({ side, verdict }) => (
        <View key={side} style={styles.side}>
          <View style={styles.heading}>
            {side === 'left' && <Ionicons name="arrow-back" size={20} color={COLORS.text} />}
            <Text style={styles.title} accessibilityRole="header">{t(`scan.side.${side}`)}</Text>
            {side === 'right' && <Ionicons name="arrow-forward" size={20} color={COLORS.text} />}
          </View>
          {verdict ? <RulePanel verdict={verdict} now={now} /> : <Text style={cardStyles.line}>{t('scan.side.none')}</Text>}
        </View>
      ))}
      <Text style={cardStyles.subtitle}>{t('scan.side.hint')}</Text>
      {children}
    </>
  );
};

const styles = StyleSheet.create({
  side: {
    gap: 6,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '700',
  },
});
