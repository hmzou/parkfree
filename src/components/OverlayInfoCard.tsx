import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getLocale, t } from '../i18n';
import { formatDuration, formatWhen } from '../i18n/time';
import { isFree, RuleContext, RuleLevel, streetVerdict, StreetVerdict } from '../services/parkingRules';
import { verdictHeadline, verdictNotes } from '../services/verdictText';
import { prettyRoad } from '../services/nearestStreet';
import { StreetColor, submitMapCorrection } from '../services/firebase';
import { describePlate } from '../services/signs/describe';
import { decodeSign } from '../services/signs/plate';
import { RULE_TONE } from './RulePanel';
import { MAP_COLORS, OverlayInfo } from './mapStyle';

const PARKING_KINDS = new Set(['street', 'paid', 'permit', 'free15', 'sign']);
/** Lines that have a sign to scan and a colour to correct */
const STREET_KINDS = new Set([...PARKING_KINDS, 'noParking', 'permitOnly', 'unknown']);
const CORRECTIONS: { color: StreetColor; key: string; swatch: string }[] = [
  { color: 'free', key: 'map.colorFree', swatch: MAP_COLORS.streetFree },
  { color: 'noParking', key: 'map.colorNo', swatch: MAP_COLORS.streetNo },
  { color: 'paid', key: 'map.colorPaid', swatch: MAP_COLORS.streetPaid },
];
/** Limits commonly posted, in minutes, for a sign the map doesn't know */
const SIGN_LIMITS = [30, 60, 120, 180];

const LEVEL_COLOR: Record<RuleLevel, string> = {
  ok: MAP_COLORS.streetFree,
  limited: MAP_COLORS.streetFree,
  pay: MAP_COLORS.streetPaid,
  banned: MAP_COLORS.streetNo,
  unclear: MAP_COLORS.streetUnknown,
};

/** Where the answer comes from: someone who read the signs, or the city's default rule. */
function basisLines(info: OverlayInfo): string[] {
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
  if (info.basis === 'default') {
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
  if (info.hourlyRate) facts.push(t('overlay.paidRate', { rate: Number(info.hourlyRate).toFixed(2) }));
  if (info.maxStayHours) facts.push(t('overlay.maxStay', { hours: parseFloat(String(info.maxStayHours)) }));
  if (days >= 5 && days <= 7) facts.push(t(`overlay.paidDays${days}`));
  if (facts.length) lines.push(facts.join(' · '));
  if (info.from || info.to) {
    lines.push(t('overlay.paidDetail', { from: prettyRoad(info.from) ?? '?', to: prettyRoad(info.to) ?? '?' }));
  }
  return lines;
}

function streetTitle(info: OverlayInfo): string {
  const road = prettyRoad(info.road);
  if (info.kind === 'permit' && !road) {
    const area = getLocale() === 'fr' ? info.areaFr ?? info.area : info.area;
    return t('overlay.permit', { area: area ?? '' });
  }
  return road ?? t(info.kind === 'paid' ? 'overlay.paid' : info.kind === 'free15' ? 'overlay.free15' : 'spot.street');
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
    return {
      title: streetTitle(info), color, icon,
      headline: t('overlay.unknown'),
      lines: [t('overlay.unknownDetail'), t('overlay.unknownHelp')],
    };
  }
  const lines = [...verdictNotes(verdict, now)];
  if (info.kind === 'paid') lines.push(...meterFacts(info));
  if (info.kind === 'noParking' && !info.basis) lines.push(t('overlay.streetNoDetail'));
  return { title: streetTitle(info), color, icon, headline: verdictHeadline(verdict, now), lines: [...lines, ...basisLines(info)] };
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

interface Props {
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
  info, now, context, onDismiss, onParkHere, onScanSign, onDirections,
}) => {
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
  const { title, color, headline, icon, lines } = isStreet
    ? describeStreet(signLimit === null ? info : asRead, verdict, now)
    : describeOther(info, now);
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
        <TouchableOpacity onPress={onDismiss} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('common.close')}>
          <Ionicons name="close" size={20} color="#AAA" />
        </TouchableOpacity>
      </View>
      {headline && (
        <View style={styles.headline}>
          {icon && <Ionicons name={icon} size={17} color={RULE_TONE[verdict.level].color} />}
          <Text style={[styles.headlineText, { color: RULE_TONE[verdict.level].color }]}>{headline}</Text>
        </View>
      )}
      <ScrollView style={styles.lines} contentContainerStyle={styles.linesContent} showsVerticalScrollIndicator={false}>
        {lines.map(line => <Text key={line} style={styles.line}>{line}</Text>)}
      </ScrollView>

      {canPark && (
        <TouchableOpacity
          style={[styles.parkBtn, { backgroundColor: isFree(verdict) ? MAP_COLORS.streetFree : RULE_TONE[verdict.level].color }]}
          onPress={() => onParkHere?.(verdict, asRead)}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <Ionicons name="car" size={18} color="#111" />
          <Text style={styles.parkBtnText}>{t('actions.parkHere')}</Text>
        </TouchableOpacity>
      )}

      {canPickLimit && (pickingLimit || info.kind === 'unknown' ? (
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
        </View>
      ) : (
        <TouchableOpacity onPress={() => setPickingLimit(true)} hitSlop={8} accessibilityRole="button">
          <Text style={styles.link}>{t('overlay.otherLimit')}</Text>
        </TouchableOpacity>
      ))}

      {(onDirections || (isStreet && onScanSign)) && (
        <View style={styles.actions}>
          {isStreet && onScanSign && (
            <TouchableOpacity
              style={[styles.action, info.kind === 'unknown' && styles.actionStrong]}
              onPress={onScanSign}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Ionicons name="scan" size={16} color={info.kind === 'unknown' ? '#111' : '#fff'} />
              <Text style={[styles.actionText, info.kind === 'unknown' && styles.actionTextStrong]}>{t('map.scanSign')}</Text>
            </TouchableOpacity>
          )}
          {onDirections && (
            <TouchableOpacity style={styles.action} onPress={() => onDirections(title)} activeOpacity={0.85} accessibilityRole="button">
              <Ionicons name="navigate" size={16} color="#fff" />
              <Text style={styles.actionText}>{t('actions.getDirections')}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      <View style={styles.footer}>
        <Text style={styles.source}>{t(sourceKey(info))}</Text>
        {canCorrect && sent !== 'done' && !correcting && (
          <TouchableOpacity onPress={() => setCorrecting(true)} hitSlop={8} accessibilityRole="button">
            <Text style={styles.link}>{t('overlay.wrongColour')}</Text>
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
  lines: {
    maxHeight: 170,
    flexGrow: 0,
  },
  linesContent: {
    gap: 4,
  },
  line: {
    color: '#CCC',
    fontSize: 13,
    lineHeight: 18,
  },
  parkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 13,
  },
  parkBtnText: {
    color: '#111',
    fontWeight: '700',
    fontSize: 15,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  action: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: '#444',
  },
  actionStrong: {
    backgroundColor: '#00E676',
    borderColor: '#00E676',
  },
  actionText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
  },
  actionTextStrong: {
    color: '#111',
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
