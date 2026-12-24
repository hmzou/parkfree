import React, { useState } from 'react';
import { Linking, StyleSheet, Switch, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getLocale, t } from '../../i18n';
import { officialSign, Province } from '../../services/signs/catalogue';
import { plateDetails, plateTitle } from '../../services/signs/describe';
import type { Group, SignAction } from '../../services/signs/plate';
import { correctScan, needsCheck, ruleOf, ScannedPlate } from '../../services/signs/scan';
import { SignDrawing } from '../SignDrawing';
import { Button, cardStyles, CloseButton, COLORS } from '../ui';

interface Choice { action: SignAction; reserved: Group | null; key: string }

const CHOICES: Choice[] = [
  { action: 'noParking', reserved: null, key: 'sign.action.noParking' },
  { action: 'noStopping', reserved: null, key: 'sign.action.noStopping' },
  { action: 'parking', reserved: null, key: 'sign.action.parking' },
  { action: 'noParking', reserved: 'accessible', key: 'scan.symbol.accessible' },
  { action: 'noParking', reserved: 'electric', key: 'scan.symbol.electric' },
];
/** Quebec has no such sign */
const ONTARIO_CHOICES: Choice[] = [...CHOICES, { action: 'noStanding', reserved: null, key: 'sign.action.noStanding' }];

/**
 * Two choices per row where both fit, one where they don't: a small phone or
 * large text. "Stationnement" is the word that needs the most room.
 */
const DRAWING = 36;
const CHOICE_FRAME = DRAWING + 25;
const LONGEST_WORD = 88;

interface Props {
  plate: ScannedPlate;
  province: Province;
  /** More than one sign on the post: each can be left out */
  several: boolean;
  onChange: (plate: ScannedPlate) => void;
  onRemove: () => void;
}

/** One sign of the post: what it says, which official sign it is, and a way to put it right. */
export const PlateCard: React.FC<Props> = ({ plate, province, several, onChange, onRemove }) => {
  const rule = ruleOf(plate);
  const { fontScale } = useWindowDimensions();
  // Stays open once the symbol is picked: the words come next
  const [open, setOpen] = useState(rule === null || plate.doubts.includes('words'));
  const unsure = rule !== null && needsCheck(plate);
  // Without its words, "at any time" would be a guess
  const known = unsure && plate.doubts.includes('words') ? null : rule;
  const official = known && officialSign(known, province);
  const locale = getLocale() === 'fr' ? 'fr' : 'en';

  return (
    <View style={[cardStyles.card, unsure && styles.unsure, !plate.here && styles.off]}>
      <View style={cardStyles.header}>
        {rule && <SignDrawing sign={rule} />}
        <View style={cardStyles.grow}>
          <Text style={cardStyles.title} accessibilityRole="header">
            {rule ? plateTitle(rule) : t(plate.actionFrom === 'letter' ? 'scan.crossedOut' : 'scan.whichSymbol')}
          </Text>
          {known && plateDetails(known).map(line => <Text key={line} style={styles.detail}>{line}</Text>)}
        </View>
        {several && <CloseButton onPress={onRemove} label={t('scan.remove')} />}
      </View>

      {official && (
        <TouchableOpacity onPress={() => void Linking.openURL(official.link)} accessibilityRole="link" activeOpacity={0.7}>
          <Text style={cardStyles.line}>
            {t('scan.official', { code: official.code, name: official.name[locale] })}
            <Text style={styles.link}>{`  ${t('scan.officialSheet')}`}</Text>
          </Text>
        </TouchableOpacity>
      )}

      {unsure && (
        <View style={styles.doubts}>
          {plate.doubts.map(doubt => (
            <View key={doubt} style={styles.doubt}>
              <Ionicons name="alert-circle" size={17} color={COLORS.warn} />
              <Text style={styles.doubtText}>{t(`scan.doubt.${doubt}`)}</Text>
            </View>
          ))}
          <View style={cardStyles.row}>
            <Button
              label={t('scan.right')}
              icon="checkmark"
              color={COLORS.warn}
              onPress={() => onChange({ ...plate, confirmed: true })}
              style={cardStyles.share}
            />
            {!open && <Button label={t('scan.correct')} icon="create-outline" onPress={() => setOpen(true)} style={cardStyles.share} />}
          </View>
        </View>
      )}

      {open && (
        <>
          <View style={styles.choices}>
            {(province === 'ON' ? ONTARIO_CHOICES : CHOICES).map(({ action, reserved, key }) => {
              const selected = plate.action === action && plate.reserved === reserved && plate.actionFrom !== 'letter';
              return (
                <TouchableOpacity
                  key={key}
                  style={[styles.choice, { flexBasis: CHOICE_FRAME + LONGEST_WORD * fontScale }, selected && styles.chosen]}
                  onPress={() => onChange(correctScan(plate, { seen: { action, reserved } }))}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <SignDrawing sign={{ action, except: reserved ? [reserved] : [] }} size={DRAWING} />
                  <Text style={styles.choiceText}>{t(key)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.label}>{t('scan.words')}</Text>
          <TextInput
            style={styles.input}
            value={plate.text}
            onChangeText={text => onChange(correctScan(plate, { text }))}
            placeholder={t(province === 'QC' ? 'scan.wordsExampleQuebec' : 'scan.wordsExample')}
            placeholderTextColor={COLORS.textDim}
            accessibilityLabel={t('scan.words')}
            multiline
            autoCorrect={false}
            autoCapitalize="characters"
            maxLength={300}
          />
        </>
      )}
      {rule && (open || !unsure) && (
        <TouchableOpacity onPress={() => setOpen(!open)} hitSlop={8} accessibilityRole="button">
          <Text style={styles.link}>{t(open ? 'scan.done' : 'scan.correct')}</Text>
        </TouchableOpacity>
      )}
      {plate.unread.length > 0 && <Text style={cardStyles.subtitle}>{t('scan.unused', { words: plate.unread.join(', ') })}</Text>}

      {several && (
        <View style={styles.here}>
          <Text style={styles.hereText}>{t('scan.here')}</Text>
          <Switch
            value={plate.here}
            onValueChange={here => onChange({ ...plate, here })}
            trackColor={{ false: '#444', true: COLORS.accent }}
            thumbColor="#fff"
            accessibilityLabel={t('scan.here')}
          />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  unsure: {
    borderWidth: 1,
    borderColor: COLORS.warn,
  },
  off: {
    opacity: 0.55,
  },
  detail: {
    color: COLORS.textSoft,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 2,
  },
  link: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: '600',
  },
  doubts: {
    gap: 8,
  },
  doubt: {
    flexDirection: 'row',
    gap: 8,
  },
  doubtText: {
    color: COLORS.text,
    fontSize: 14,
    lineHeight: 19,
    flex: 1,
  },
  choices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: 1.5,
    borderColor: COLORS.line,
    borderRadius: 12,
    padding: 7,
    flexGrow: 1,
    flexShrink: 1,
  },
  chosen: {
    borderColor: COLORS.accent,
    backgroundColor: 'rgba(0,230,118,0.1)',
  },
  choiceText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  label: {
    color: COLORS.textDim,
    fontSize: 13,
    fontWeight: '600',
  },
  input: {
    backgroundColor: '#111',
    color: COLORS.text,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    minHeight: 72,
    textAlignVertical: 'top',
  },
  here: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  hereText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
});
