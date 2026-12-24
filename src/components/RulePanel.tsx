import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { RuleLevel, StreetVerdict } from '../services/parkingRules';
import { verdictHeadline, verdictNotes } from '../services/verdictText';

export const RULE_TONE: Record<RuleLevel, { color: string; bg: string; icon: keyof typeof Ionicons.glyphMap }> = {
  ok: { color: '#00E676', bg: 'rgba(0,230,118,0.1)', icon: 'checkmark-circle' },
  limited: { color: '#00E676', bg: 'rgba(0,230,118,0.1)', icon: 'time' },
  pay: { color: '#64B5F6', bg: 'rgba(100,181,246,0.12)', icon: 'card' },
  unclear: { color: '#B0BEC5', bg: 'rgba(176,190,197,0.12)', icon: 'help-circle' },
  banned: { color: '#FF6E6E', bg: 'rgba(255,82,82,0.12)', icon: 'ban' },
};

interface Props {
  verdict: StreetVerdict;
  now: Date;
  /** Extra lines after the reasons */
  children?: React.ReactNode;
}

/** The answer first, then why. */
export const RulePanel: React.FC<Props> = ({ verdict, now, children }) => {
  const tone = RULE_TONE[verdict.level];
  return (
    <View style={[styles.panel, { backgroundColor: tone.bg }]}>
      <View style={styles.headline}>
        <Ionicons name={tone.icon} size={18} color={tone.color} />
        <Text style={[styles.headlineText, { color: tone.color }]}>{verdictHeadline(verdict, now)}</Text>
      </View>
      {verdictNotes(verdict, now).map(note => <Text key={note} style={styles.note}>{note}</Text>)}
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  panel: {
    borderRadius: 10,
    padding: 12,
    gap: 6,
  },
  headline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headlineText: {
    fontWeight: '700',
    fontSize: 15,
    flex: 1,
  },
  note: {
    color: '#CCC',
    fontSize: 13,
    lineHeight: 18,
  },
});
