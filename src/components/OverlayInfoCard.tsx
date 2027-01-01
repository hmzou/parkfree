import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getLocale, t } from '../i18n';
import { prettyRoad } from '../i18n/roads';
import { formatDuration, formatWhen } from '../i18n/time';
import { isFree, RuleContext, RuleLevel, streetVerdict, StreetVerdict } from '../services/parkingRules';
import { verdictHeadline, verdictNotes } from '../services/verdictText';
import { StreetColor, submitMapCorrection } from '../services/firebase';
import { describePlate } from '../services/signs/describe';
import { decodeSign } from '../services/signs/plate';
import { countStreet } from '../services/usage';
import { BlockedNotice, BlockedProps } from './Blocked';
import { RULE_TONE } from './RulePanel';
import { MAP_COLORS, OverlayInfo } from './mapStyle';
import { Button, ButtonRow, cardStyles, CloseButton } from './ui';

const PARKING_KINDS = new Set(['street', 'paid', 'free15', 'sign']);
/** Lines that have a sign to scan and a colour to correct */
const STREET_KINDS = new Set([...PARKING_KINDS, 'noParking', 'permitOnly', 'unknown']);
const CORRECTIONS: { color: StreetColor; key: string; swatch: string }[] = [
  { color: 'free', key: 'map.colorFree', swatch: MAP_COLORS.streetFree },
  { color: 'noParking', key: 'map.colorNo', swatch: MAP_COLORS.streetNo },
  { color: 'paid', key: 'map.colorPaid', swatch: MAP_COLORS.streetPaid },
];
/** Limits commonly posted, in minutes, for a sign the map doesn't know */
const SIGN_LIMITS = [30, 60, 120, 180];
/** Longer explanations scroll, so the buttons below stay in view */
const LINES_HEIGHT = 170;

const LEVEL_COLOR: Record<RuleLevel, string> = {
  ok: MAP_COLORS.streetFree,
  limited: MAP_COLORS.streetFree,
  pay: MAP_COLORS.streetPaid,
  banned: MAP_COLORS.streetNo,
  unclear: MAP_COLORS.streetUnknown,
};

/** Where the answer comes from: someone who read the signs, or the city's default rule. */
function basisLines(info: OverlayInfo, limitOnSign = false): string[] {
  if (info.basis === 'ambassador') {
    const lines = (decodeSign(info.sign) ?? []).map(plate => t('overlay.signSays', { note: describePlate(plate) }));
    lines.push(info.reportedAt
      ? t('overlay.ambassadorDetailWhen', {
        date: new Date(String(info.reportedAt)).toLocaleDateString(t('common.dateLocale'), { month: 'long', day: 'numeric', year: 'numeric' }),
      })
      : t('overlay.ambassadorDetail'));
    if (info.oneReport) lines.push(t('overlay.oneReport'));
    return lines;
  }
  if (info.basis === 'osm') return [t(info.kind === 'noParking' ? 'overlay.mappedNoDetail' : 'overlay.mappedFreeDetail')];
  if (limitOnSign) return [t('overlay.permitBasis')];
  if (info.basis === 'default' || info.basis === 'permit') {
    return info.city === 'Gatineau'
      ? [t('overlay.gatineauDefaultDetail'), t('overlay.defaultBasis')]
      : [t('overlay.defaultBasis')];
  }
  return [];
}

function meterFacts(info: OverlayInfo): string[] {
  const lines: string[] = [];
  const facts: string[] = [];
  const days = Number(info.daysInEffect);
  if (info.hourlyRate) facts.push(t('overlay.paidRate', { rate: Number(info.hourlyRate).toLocaleString(t('common.dateLocale'), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }));
  if (info.maxStayHours) facts.push(t('overlay.maxStay', { hours: parseFloat(String(info.maxStayHours)) }));
  if (days >= 5 && days <= 7) facts.push(t(`overlay.paidDays${days}`));
  if (facts.length) lines.push(facts.join(' · '));
  const [from, to] = [prettyRoad(info.from), prettyRoad(info.to)];
  const near = from ?? to;
  if (from && to) lines.push(t('overlay.paidDetail', { from, to }));
  else if (near) lines.push(t('overlay.paidNear', { road: near }));
  return lines;
}

function streetTitle(info: OverlayInfo): string {
  const road = prettyRoad(info.road);
  if (road) return road;
  if (info.kind === 'noParking') return t(info.basis ? 'spot.thisStreet' : 'overlay.ramp');
  return t(info.kind === 'paid' ? 'overlay.paid' : info.kind === 'free15' ? 'overlay.free15' : 'spot.street');
}

interface Description {
  title: string;
  color: string;
  headline?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  lines: string[];
}

function describeStreet(info: OverlayInfo, verdict: StreetVerdict, now: Date): Description {
  const color = LEVEL_COLOR[verdict.level];
  const { icon } = RULE_TONE[verdict.level];
  if (info.kind === 'unknown') {
    // Mapped from the sign, but its dates or hours can't be read reliably
    const varies = info.basis === 'osm' && !info.disputed;
    return {
      title: streetTitle(info), color, icon,
      headline: t(varies ? 'overlay.varies' : 'overlay.unknown'),
      lines: [
        t(info.disputed ? 'overlay.disputedDetail' : varies ? 'overlay.variesDetail' : 'overlay.unknownDetail'),
        t('overlay.unknownHelp'),
      ],
    };
  }
  const lines = [...verdictNotes(verdict, now)];
  if (info.kind === 'paid') lines.push(...meterFacts(info));
  if (info.permit) {
    lines.push(t('overlay.permit', { area: (getLocale() === 'fr' ? info.permitFr : null) ?? info.permit }));
  }
  if (info.kind === 'noParking' && !info.basis) lines.push(t('overlay.streetNoDetail'));
  return { title: streetTitle(info), color, icon, headline: verdictHeadline(verdict, now), lines: [...lines, ...basisLines(info, verdict.limitOnSign)] };
}

function describeOther(info: OverlayInfo, now: Date): Description {
  const fr = getLocale() === 'fr';
  switch (info.kind) {
    case 'taken': {
      const until = info.until ? new Date(String(info.until)) : null;
      return {
        title: t('overlay.taken'),
        color: MAP_COLORS.taken,
        lines: [until && until > now
          ? t('overlay.takenUntil', { time: formatWhen(until, now) })
          : t('overlay.takenDetail')],
      };
    }
    case 'banAlternate':
      return {
        title: String((fr ? info.nameFr : info.name) ?? info.name ?? ''),
        color: MAP_COLORS.banAlternate,
        lines: [t('overlay.banAlternateDetail', {
          address: (fr ? info.addressFr : info.address) ?? info.address ?? '',
          spaces: info.spaces ?? '?',
        })],
      };
    case 'cityLot': {
      const free = Number(info.freeSpaces);
      return {
        title: `${t('overlay.cityLot')} · ${info.address ?? ''}`,
        color: MAP_COLORS.cityLot,
        lines: [free >= 0
          ? t('overlay.cityLotFree', { free, capacity: info.capacity ?? '?' })
          : t('overlay.cityLotNoCount', { capacity: info.capacity ?? '?' })],
      };
    }
    default:
      return { title: info.kind, color: '#fff', lines: [] };
  }
}

function sourceKey(info: OverlayInfo): string {
  if (info.basis === 'ambassador') return 'overlay.sourceAmbassador';
  if (info.kind === 'taken') return 'overlay.sourceTaken';
  if (info.basis === 'osm') return 'overlay.sourceOsm';
  if (info.city === 'Gatineau') return 'overlay.sourceGatineau';
  return 'overlay.source';
}

interface Props extends BlockedProps {
  info: OverlayInfo;
  /** Shared clock and city-wide bans, so the card agrees with the map colours */
  now: Date;
  context: RuleContext;
  onDismiss: () => void;
  /** `info` is the street as the driver read it, with the limit they picked from the sign */
  onParkHere?: (verdict: StreetVerdict, info: OverlayInfo) => void;
  onScanSign?: () => void;
  onDirections?: (label: string) => void;
}

/** What a tapped street, lot or marker means. Give it a `key` per tap: its small state must not carry over. */
export const OverlayInfoCard: React.FC<Props> = ({
  info, now, context, blockage, onDismiss, onParkHere, onScanSign, onDirections, onShowBlockage, onReportBlocked,
}) => {
  const { fontScale } = useWindowDimensions();
  const isStreet = STREET_KINDS.has(info.kind);
  const [signLimit, setSignLimit] = useState<number | null>(null);
  const [pickingLimit, setPickingLimit] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [sent, setSent] = useState<'idle' | 'sending' | 'done' | 'failed'>('idle');

  // The driver has read the sign; the city-wide bans still apply on top of it
  const asRead: OverlayInfo = signLimit === null
    ? info
    : {
      ...info,
      basis: 'driver',
      kind: info.kind === 'paid' ? 'paid' : 'street',
      maxstay: formatDuration(signLimit),
      maxStayHours: signLimit / 60,
      permit: null,
    };
  const verdict = streetVerdict(asRead, now, context);
  const asksLimit = pickingLimit || info.kind === 'unknown' || !!streetVerdict(info, now, context).limitOnSign;
  const { title, color, headline, icon, lines } = isStreet
    ? describeStreet(signLimit === null ? info : asRead, verdict, now)
    : describeOther(info, now);
  useEffect(() => {
    if (isStreet) countStreet(`${info.road} ${Number(info.tapLat).toFixed(3)} ${Number(info.tapLng).toFixed(3)}`, verdict.level);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per card, with its first answer
  }, []);
  const canPark = !!onParkHere && verdict.level !== 'banned'
    && (PARKING_KINDS.has(info.kind) || (info.kind === 'unknown' && signLimit !== null));
  const canPickLimit = !!onParkHere && verdict.level !== 'banned' && info.kind !== 'sign'
    && (PARKING_KINDS.has(info.kind) || info.kind === 'unknown');
  const canCorrect = isStreet && typeof info.tapLat === 'number';

  const sendCorrection = async (shouldBe: StreetColor) => {
    setSent('sending');
    try {
      await submitMapCorrection({
        kind: info.kind,
        road: (info.road as string | undefined) ?? null,
        lat: info.tapLat as number,
        lng: info.tapLng as number,
        shouldBe,
      });
      setSent('done');
    } catch (err) {
      console.warn('Map correction failed:', err);
      setSent('failed');
    }
  };

  return (
    <View style={[styles.card, { borderLeftColor: color }]}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">{title}</Text>
        <CloseButton onPress={onDismiss} />
      </View>
      {isStreet && blockage && <BlockedNotice blockage={blockage} now={now} onPress={() => onShowBlockage(blockage)} />}
      {headline && (
        <View style={styles.headline}>
          {icon && <Ionicons name={icon} size={17} color={RULE_TONE[verdict.level].color} />}
          <Text style={[styles.headlineText, { color: RULE_TONE[verdict.level].color }]}>{headline}</Text>
        </View>
      )}
      <ScrollView
        style={{ maxHeight: LINES_HEIGHT * fontScale, flexGrow: 0 }}
        contentContainerStyle={styles.linesContent}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
      >
        {lines.map(line => <Text key={line} style={styles.line}>{line}</Text>)}
      </ScrollView>

      {canPickLimit && asksLimit && (
        <View style={styles.chipRow}>
          <Text style={styles.line}>{t('overlay.signLimit')}</Text>
          {SIGN_LIMITS.map(minutes => {
            const active = minutes === signLimit;
            return (
              <TouchableOpacity
                key={minutes}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setSignLimit(active ? null : minutes)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{formatDuration(minutes)}</Text>
              </TouchableOpacity>
            );
          })}
          {verdict.limitOnSign && <Text style={styles.line}>{t('overlay.signLimitUnread')}</Text>}
        </View>
      )}

      {canPark && (
        <Button
          label={t('actions.parkHere')}
          icon="car"
          kind="solid"
          color={isFree(verdict) ? MAP_COLORS.streetFree : RULE_TONE[verdict.level].color}
          onPress={() => onParkHere?.(verdict, asRead)}
        />
      )}

      {canPickLimit && !asksLimit && (
        <TouchableOpacity onPress={() => setPickingLimit(true)} hitSlop={8} accessibilityRole="button">
          <Text style={styles.link}>{t('overlay.otherLimit')}</Text>
        </TouchableOpacity>
      )}

      {(onDirections || (isStreet && onScanSign)) && (
        <ButtonRow>
          {isStreet && onScanSign && (
            <Button
              label={t('map.scanSign')}
              icon="scan"
              kind={info.kind === 'unknown' ? 'solid' : 'outline'}
              onPress={onScanSign}
              style={cardStyles.share}
            />
          )}
          {onDirections && (
            <Button label={t('actions.getDirections')} icon="navigate" onPress={() => onDirections(title)} style={cardStyles.share} />
          )}
        </ButtonRow>
      )}

      <View style={styles.footer}>
        <Text style={styles.source}>{t(sourceKey(info))}</Text>
        {canCorrect && sent !== 'done' && !correcting && (
          <TouchableOpacity onPress={() => setCorrecting(true)} hitSlop={8} accessibilityRole="button">
            <Text style={styles.link}>{t('overlay.wrongColour')}</Text>
          </TouchableOpacity>
        )}
        {canCorrect && !blockage && (
          <TouchableOpacity onPress={onReportBlocked} hitSlop={8} accessibilityRole="button">
            <Text style={styles.link}>{t('blocked.ask')}</Text>
          </TouchableOpacity>
        )}
      </View>
      {sent === 'done' && <Text style={styles.thanks}>{t('overlay.correctionThanks')}</Text>}
      {correcting && sent !== 'done' && (
        <View style={styles.chipRow}>
          <Text style={styles.line}>{t('overlay.shouldBe')}</Text>
          {CORRECTIONS.map(c => (
            <TouchableOpacity
              key={c.color}
              style={[styles.chip, { borderColor: c.swatch }]}
              onPress={() => void sendCorrection(c.color)}
              disabled={sent === 'sending'}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <View style={[styles.swatch, { backgroundColor: c.swatch }]} />
              <Text style={styles.chipText}>{t(c.key)}</Text>
            </TouchableOpacity>
          ))}
          {sent === 'failed' && <Text style={styles.failed}>{t('errors.tryAgain')}</Text>}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#1A1A1A',
    borderRadius: 14,
    borderLeftWidth: 4,
    padding: 14,
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  title: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 17,
    flex: 1,
  },
  headline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headlineText: {
    fontWeight: '700',
    fontSize: 15,
    flex: 1,
  },
  linesContent: {
    gap: 4,
  },
  line: {
    color: '#CCC',
    fontSize: 13,
    lineHeight: 18,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: '#555',
    borderRadius: 16,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  chipActive: {
    backgroundColor: '#00E676',
    borderColor: '#00E676',
  },
  chipText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
  chipTextActive: {
    color: '#111',
  },
  swatch: {
    width: 10,
    height: 3,
    borderRadius: 2,
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  source: {
    color: '#8A8A8A',
    fontSize: 11,
    flexShrink: 1,
  },
  link: {
    color: '#00E676',
    fontSize: 13,
    fontWeight: '600',
  },
  thanks: {
    color: '#00E676',
    fontSize: 13,
  },
  failed: {
    color: '#FF6E6E',
    fontSize: 13,
  },
});
