import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Coordinate, ParkingSpot } from '../types';
import { t } from '../i18n';
import { formatDistance } from '../i18n/distance';
import { cityName, spotTypeName } from '../i18n/places';
import { formatWhen } from '../i18n/time';
import { submitOccupancyReport } from '../services/firebase';
import { haversineMeters } from '../services/geo';
import { nearLimit } from '../services/occupancy';
import { countStreet } from '../services/usage';
import { BlockedNotice, BlockedProps } from './Blocked';
import { LOT_FULL_RATIO, OccupancyMeter } from './OccupancyMeter';
import { RULE_TONE, RulePanel } from './RulePanel';
import { StayPicker } from './StayPicker';
import { Button, ButtonRow, cardStyles, CloseButton, COLORS } from './ui';
import { pinStyle } from './mapStyle';

/** You have to be at the spot to say you're parked in it */
const PARK_WITHIN_M = 150;
/** Longer explanations scroll, so the buttons below stay in view */
const BODY_HEIGHT = 230;

interface Props extends BlockedProps {
  spot: ParkingSpot;
  now: Date;
  /** Null without a real position: distances would be fiction */
  userCoordinate: Coordinate | null;
  reportCount: number;
  /** Closest free pins, offered when this one is taken */
  nearby: ParkingSpot[];
  /** Cars counted in this lot, for businesses that share their capacity */
  businessLot?: { activeCount: number; capacity: number } | null;
  /** Leaves out "I parked here" while another session runs */
  onPark?: (leaveBy: Date | null) => void;
  carRemembered: boolean;
  onToggleCar?: () => void;
  onDirections: () => void;
  onSelectSpot: (spot: ParkingSpot) => void;
  onDismiss: () => void;
}

/** What a tapped pin means and what you can do there. Give it a `key` per spot. */
export const SpotCard: React.FC<Props> = ({
  spot, now, userCoordinate, reportCount, nearby, businessLot, blockage,
  onPark, carRemembered, onToggleCar, onDirections, onSelectSpot, onShowBlockage, onReportBlocked, onDismiss,
}) => {
  const { fontScale } = useWindowDimensions();
  const [chosenLeaveBy, setChosenLeaveBy] = useState<Date | null | undefined>(undefined);
  const [report, setReport] = useState<'idle' | 'sending' | 'done' | 'failed'>('idle');

  useEffect(() => {
    countStreet(spot.id, spot.rule?.level);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per card, with its first answer
  }, []);

  const limit = nearLimit(spot.rule?.leaveBy ?? null, now);
  const leaveBy = chosenLeaveBy === undefined ? limit : chosenLeaveBy;
  const distance = userCoordinate
    ? haversineMeters(userCoordinate.latitude, userCoordinate.longitude, spot.lat, spot.lng)
    : null;
  const free = !spot.occupied && spot.rule?.level !== 'banned';
  const lotFull = !!businessLot && businessLot.activeCount >= businessLot.capacity * LOT_FULL_RATIO;
  const closeEnough = distance !== null && distance <= PARK_WITHIN_M;
  const where = [cityName(spot.city), distance !== null && t('map.fromYou', { distance: formatDistance(distance) })]
    .filter(Boolean).join(' · ');

  const sendReport = async () => {
    setReport('sending');
    try {
      await submitOccupancyReport(spot.id);
      setReport('done');
    } catch (err) {
      console.warn('Occupancy report failed:', err);
      setReport('failed');
    }
  };

  return (
    <View style={[cardStyles.card, styles.edge, { borderLeftColor: pinStyle(spot, reportCount).fill }]}>
      <View style={cardStyles.header}>
        <View style={cardStyles.grow}>
          <Text style={cardStyles.title} accessibilityRole="header">{spotTypeName(spot.type)}</Text>
          {where !== '' && <Text style={cardStyles.subtitle}>{where}</Text>}
        </View>
        <CloseButton onPress={onDismiss} />
      </View>

      <ScrollView
        style={{ maxHeight: BODY_HEIGHT * fontScale, flexGrow: 0 }}
        contentContainerStyle={styles.bodyContent}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
      >
        {blockage && <BlockedNotice blockage={blockage} now={now} onPress={() => onShowBlockage(blockage)} />}
        {spot.occupied && (
          <View style={styles.notice}>
            <Ionicons name="car" size={17} color="#FF9100" />
            <Text style={styles.noticeText}>
              {spot.occupiedUntil
                ? t('spot.takenUntil', { time: formatWhen(spot.occupiedUntil, now) })
                : t('spot.occupied')}
            </Text>
          </View>
        )}
        {spot.rule && <RulePanel verdict={spot.rule} now={now} />}
        {reportCount > 0 && (
          <View style={styles.notice}>
            <Ionicons name="alert-circle" size={17} color={COLORS.warn} />
            <Text style={styles.noticeText}>
              {reportCount === 1 ? t('reports.oneReported') : t('reports.manyReported', { count: reportCount })}
            </Text>
          </View>
        )}
        {spot.source === 'user' && <Text style={cardStyles.line}>{t('spot.userSubmitted')}</Text>}
        {businessLot && <OccupancyMeter activeCount={businessLot.activeCount} capacity={businessLot.capacity} />}
        {(spot.occupied || lotFull) && nearby.length > 0 && (
          <View style={styles.nearby}>
            <Text style={styles.nearbyTitle}>{t('spot.nearbySpots')}</Text>
            {nearby.map(other => (
              <TouchableOpacity
                key={other.id}
                style={styles.nearbyRow}
                onPress={() => onSelectSpot(other)}
                accessibilityRole="button"
              >
                <Text style={cardStyles.line}>
                  {spotTypeName(other.type)} · {formatDistance(haversineMeters(spot.lat, spot.lng, other.lat, other.lng))}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={COLORS.accent} />
              </TouchableOpacity>
            ))}
          </View>
        )}
      </ScrollView>

      {onPark && free && (closeEnough ? (
        <>
          <StayPicker value={leaveBy} limit={limit} now={now} onChange={setChosenLeaveBy} />
          <Button
            kind="solid"
            icon="car"
            label={t('actions.parkHere')}
            color={spot.rule ? RULE_TONE[spot.rule.level].color : COLORS.accent}
            onPress={() => onPark(leaveBy)}
          />
        </>
      ) : (
        <Text style={cardStyles.subtitle}>
          {distance === null
            ? t('actions.needLocation')
            : t('actions.tooFar', { distance: formatDistance(distance) })}
        </Text>
      ))}

      <ButtonRow>
        <Button style={cardStyles.share} icon="navigate" label={t('actions.getDirections')} onPress={onDirections} />
        {onToggleCar && (
          <Button
            style={cardStyles.share}
            icon={carRemembered ? 'checkmark-circle' : 'car-sport'}
            color="#FF6D00"
            label={t(carRemembered ? 'actions.forgetCar' : 'actions.rememberCar')}
            onPress={onToggleCar}
          />
        )}
      </ButtonRow>

      <View style={styles.reports}>
        {!spot.occupied && (
          <TouchableOpacity
            onPress={() => void sendReport()}
            disabled={report === 'sending' || report === 'done'}
            accessibilityRole="button"
            hitSlop={6}
          >
            <Text style={[styles.report, report === 'done' && styles.reportDone, report === 'failed' && styles.reportFailed]}>
              {t(report === 'done' ? 'reports.thanks' : report === 'failed' ? 'reports.failed' : 'reports.reportTaken')}
            </Text>
          </TouchableOpacity>
        )}
        {!blockage && (
          <TouchableOpacity onPress={onReportBlocked} accessibilityRole="button" hitSlop={6}>
            <Text style={styles.report}>{t('blocked.ask')}</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  edge: {
    borderLeftWidth: 4,
  },
  bodyContent: {
    gap: 10,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  noticeText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  nearby: {
    gap: 2,
  },
  nearbyTitle: {
    color: COLORS.textDim,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  nearbyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 36,
  },
  reports: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: 20,
    rowGap: 8,
  },
  report: {
    color: COLORS.textDim,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  reportDone: {
    color: COLORS.accent,
  },
  reportFailed: {
    color: COLORS.danger,
  },
});
