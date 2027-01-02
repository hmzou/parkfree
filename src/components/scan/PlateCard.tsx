import React, { useState } from 'react';
import { Linking, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getLocale, t } from '../../i18n';
import type { SignArrow } from '../../services/signs/arrow';
import { officialSign, Province } from '../../services/signs/catalogue';
import { plateDetails, plateTitle, readDetails } from '../../services/signs/describe';
import { isForEntrance } from '../../services/signs/parse';
import type { Group, SignAction, SignPlate } from '../../services/signs/plate';
import { correctScan, isTooFar, isUnread, needsCheck, ruleOf, ScannedPlate } from '../../services/signs/scan';
import { usualSigns } from '../../services/signs/usual';
import { SignDrawing } from '../SignDrawing';
import { Button, ButtonRow, cardStyles, CloseButton, COLORS } from '../ui';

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

const ARROWS: { arrow: SignArrow; icon: 'arrow-back' | 'arrow-forward' | 'swap-horizontal' }[] = [
  { arrow: 'left', icon: 'arrow-back' },
  { arrow: 'both', icon: 'swap-horizontal' },
  { arrow: 'right', icon: 'arrow-forward' },
];

/** What sets a sign apart from others with its symbol */
function linesOf(sign: SignPlate): string[] {
  return [...(sign.action === 'parking' ? [plateTitle(sign)] : []), ...plateDetails(sign)];
}

interface Props {
  plate: ScannedPlate;
  province: Province;
  /** More than one sign on the post: each can be left out */
  several: boolean;
  /** The answer waits for the way its arrow points */
  asksArrow: boolean;
  onChange: (plate: ScannedPlate) => void;
  onRemove: () => void;
}

/** One sign of the post: what it says, which official sign it is, and a way to put it right. */
export const PlateCard: React.FC<Props> = ({ plate, province, several, asksArrow, onChange, onRemove }) => {
  const rule = ruleOf(plate);
  const { fontScale } = useWindowDimensions();
  const tooFar = isTooFar(plate);
  // Picking a symbol and typing words is for what neither the photo nor the usual signs could settle
  const [open, setOpen] = useState(rule === null && !tooFar);
  const unsure = rule !== null && needsCheck(plate);
  const unread = unsure && isUnread(plate);
  const details = rule === null || (unsure && plate.doubts.includes('words')) ? [] : unsure ? readDetails(rule, plate.doubts) : plateDetails(rule);
  const usual = open ? [] : usualSigns(plate, province);
  const entrance = rule !== null && !unsure && isForEntrance(plate.text);
  const official = rule && !unsure && !entrance && officialSign(rule, province);
  const locale = getLocale() === 'fr' ? 'fr' : 'en';

  return (
    <View style={[cardStyles.card, (unsure || asksArrow) && styles.unsure]}>
      <View style={cardStyles.header}>
        {rule && <SignDrawing sign={rule} />}
        <View style={cardStyles.grow}>
          <Text style={cardStyles.title} accessibilityRole="header">
            {rule ? plateTitle(rule) : t(tooFar ? 'scan.unclear' : plate.actionFrom === 'letter' ? 'scan.crossedOut' : 'scan.whichSymbol')}
          </Text>
          {details.map(line => <Text key={line} style={styles.detail}>{line}</Text>)}
          {unsure && tooFar && plate.doubts.map(doubt => <Text key={doubt} style={styles.notClear}>{t(`scan.notClear.${doubt}`)}</Text>)}
        </View>
        {several && <CloseButton onPress={onRemove} label={t('scan.remove')} />}
      </View>

      {entrance && <Text style={cardStyles.line}>{t('scan.entrance')}</Text>}
      {official && (
        <TouchableOpacity onPress={() => void Linking.openURL(official.link)} accessibilityRole="link" activeOpacity={0.7}>
          <Text style={cardStyles.line}>
            {t('scan.official', { code: official.code, name: official.name[locale] })}
            <Text style={styles.link}>{`  ${t('scan.officialSheet')}`}</Text>
          </Text>
        </TouchableOpacity>
      )}

      {tooFar && (
        <Button
          label={t('scan.pickMyself')}
          icon="create-outline"
          onPress={() => {
            onChange({ ...plate, small: false });
            setOpen(rule === null);
          }}
        />
      )}
      {unsure && !tooFar && (
        <View style={styles.doubts}>
          {plate.doubts.map(doubt => (
            <View key={doubt} style={styles.doubt}>
              <Ionicons name="alert-circle" size={17} color={COLORS.warn} />
              <Text style={styles.doubtText}>{t(doubt === 'words' && !plate.symbol ? 'scan.whatElse' : doubt === 'hours' && unread ? 'scan.doubt.unreadHours' : `scan.doubt.${doubt}`)}</Text>
            </View>
          ))}
          {usual.length > 0 && !plate.doubts.includes('words') && <Text style={styles.label}>{t(unread ? 'scan.oneOfThese' : 'scan.usual')}</Text>}
          {usual.map(sign => (
            <TouchableOpacity
              key={sign.text}
              style={styles.usual}
              onPress={() => onChange(sign)}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <View style={cardStyles.grow}>
                {linesOf(ruleOf(sign)!).map((line, i) => <Text key={line} style={i > 0 ? styles.detail : styles.usualText}>{line}</Text>)}
              </View>
              <Ionicons name="chevron-forward" size={17} color={COLORS.warn} />
            </TouchableOpacity>
          ))}
          <ButtonRow>
            {!unread && (
              <Button
                label={t('scan.right')}
                icon="checkmark"
                color={COLORS.warn}
                onPress={() => onChange({ ...plate, confirmed: true })}
                style={cardStyles.share}
              />
            )}
            {!open && (
              <Button
                label={t(unread && usual.length > 0 ? 'scan.noneOfThese' : 'scan.correct')}
                icon="create-outline"
                onPress={() => setOpen(true)}
                style={cardStyles.share}
              />
            )}
          </ButtonRow>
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
                  onPress={() => {
                    onChange(correctScan(plate, { seen: { action, reserved } }));
                    if (rule === null) setOpen(false);
                  }}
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
      {!tooFar && plate.unread.length > 0 && <Text style={cardStyles.subtitle}>{t('scan.unused', { words: plate.unread.join(', ') })}</Text>}

      {(asksArrow || (rule && !tooFar && !entrance)) && (
        <View style={styles.arrowRow}>
          <Text style={[styles.arrowText, asksArrow && styles.arrowAsked]}>{t(`scan.arrow.${plate.arrow ?? 'unknown'}`)}</Text>
          <View style={styles.arrows}>
            {ARROWS.map(({ arrow, icon }) => {
              const selected = plate.arrow === arrow;
              return (
                <TouchableOpacity
                  key={arrow}
                  style={[styles.arrow, selected && styles.chosen]}
                  onPress={() => onChange({ ...plate, arrow })}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={t(`scan.arrow.pick.${arrow}`)}
                >
                  <Ionicons name={icon} size={20} color={selected ? COLORS.accent : asksArrow ? COLORS.warn : COLORS.textDim} />
                </TouchableOpacity>
              );
            })}
          </View>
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
  detail: {
    color: COLORS.textSoft,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 2,
  },
  notClear: {
    color: COLORS.warn,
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
  usual: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    borderWidth: 1.5,
    borderColor: COLORS.line,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  usualText: {
    color: COLORS.text,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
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
  arrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  arrowText: {
    color: COLORS.text,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    flex: 1,
  },
  arrowAsked: {
    color: COLORS.warn,
  },
  arrows: {
    flexDirection: 'row',
    gap: 6,
  },
  arrow: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.line,
    borderRadius: 12,
  },
});
