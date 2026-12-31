import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Coordinate, ParkingSpot } from '../types';
import { t } from '../i18n';
import { formatDistance } from '../i18n/distance';
import { spotTypeName } from '../i18n/places';
import { formatDuration } from '../i18n/time';
import type { Blockage } from '../services/blockages';
import { NearestStreet, streetsForStay } from '../services/nearestStreet';
import { findSpotsForStay, restsOnDefault, RuleContext, StreetProps, streetVerdict, StreetVerdict } from '../services/parkingRules';
import { verdictShort } from '../services/verdictText';
import { streetName } from './ResultCards';
import { cardStyles, Chip, CloseButton, COLORS } from './ui';

const STAY_OPTIONS_MINUTES = [60, 120, 180, 240, 480];
const RESULTS = 8;

interface Choice {
  key: string;
  title: string;
  detail: string;
  distanceMeters: number;
  /** Someone checked the signs or the City's records, as opposed to the default rule */
  checked: boolean;
  select: () => void;
}

/** "free until 3:40 p.m. · Check the signs" */
function answer(verdict: StreetVerdict | undefined, checked: boolean, now: Date): string {
  const saysSo = checked || verdict?.limitOnSign;
  return [verdict && verdictShort(verdict, now), !saysSo && t('stay.checkSigns')].filter(Boolean).join(' · ');
}

interface Props {
  visible: boolean;
  spots: ParkingSpot[];
  streets: GeoJSON.FeatureCollection;
  /** Places to leave out */
  blockages: Blockage[];
  /** Where the user is looking, which is where they want to park */
  origin: Coordinate;
  now: Date;
  context: RuleContext;
  onSelectSpot: (spot: ParkingSpot) => void;
  onSelectStreet: (street: NearestStreet) => void;
  onClose: () => void;
}

/** "How long are you staying?" and the closest places that allow it. */
export const StayFinder: React.FC<Props> = ({
  visible, spots, streets, blockages, origin, now, context, onSelectSpot, onSelectStreet, onClose,
}) => {
  const insets = useSafeAreaInsets();
  const [stayMinutes, setStayMinutes] = useState<number | null>(null);

  const choices = useMemo((): Choice[] => {
    if (!visible || stayMinutes === null) return [];
    const fromStreets = streetsForStay(streets, origin, stayMinutes, now, context, blockages).map((street, i): Choice => {
      const checked = !restsOnDefault(street.properties);
      return {
        key: `street-${i}`,
        title: streetName(street),
        detail: answer(streetVerdict(street.properties as StreetProps, now, context), checked, now),
        distanceMeters: street.distanceMeters,
        checked,
        select: () => onSelectStreet(street),
      };
    });
    const fromSpots = findSpotsForStay(spots, origin, stayMinutes, now).map(({ spot, distanceMeters, confirmed }): Choice => ({
      key: spot.id,
      title: spotTypeName(spot.type),
      detail: answer(spot.rule, confirmed, now),
      distanceMeters,
      checked: confirmed,
      select: () => onSelectSpot(spot),
    }));
    return [...fromStreets, ...fromSpots]
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, RESULTS);
  }, [visible, spots, streets, blockages, origin, stayMinutes, now, context, onSelectSpot, onSelectStreet]);

  const aboveHomeBar = { paddingBottom: insets.bottom + 20 };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" style={cardStyles.sheetBackdrop} onPress={onClose} accessibilityLabel={t('common.close')} />
      <View style={[styles.sheet, stayMinutes === null ? aboveHomeBar : styles.scrolls]}>
        <View style={cardStyles.header}>
          <Text style={[cardStyles.title, cardStyles.grow]} accessibilityRole="header">{t('stay.title')}</Text>
          <CloseButton onPress={onClose} />
        </View>

        <View style={styles.options}>
          {STAY_OPTIONS_MINUTES.map(minutes => (
            <Chip
              key={minutes}
              label={minutes >= 480 ? t('stay.allDay') : formatDuration(minutes)}
              selected={minutes === stayMinutes}
              onPress={() => setStayMinutes(minutes)}
            />
          ))}
        </View>

        {stayMinutes !== null && (
          <ScrollView style={styles.results} contentContainerStyle={[styles.resultsContent, aboveHomeBar]}>
            <Text style={cardStyles.subtitle}>{t('stay.results', { duration: formatDuration(stayMinutes) })}</Text>
            {choices.length === 0 && <Text style={cardStyles.line}>{t('stay.none')}</Text>}
            {choices.map(choice => (
              <TouchableOpacity
                key={choice.key}
                style={styles.row}
                onPress={choice.select}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <Ionicons
                  name={choice.checked ? 'checkmark-circle' : 'help-circle-outline'}
                  size={22}
                  color={choice.checked ? COLORS.accent : '#90A4AE'}
                />
                <View style={cardStyles.grow}>
                  <Text style={styles.rowTitle}>{choice.title}</Text>
                  <Text style={cardStyles.subtitle}>
                    {[formatDistance(choice.distanceMeters), choice.detail].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={COLORS.textDim} />
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 16,
    maxHeight: '70%',
  },
  // The list goes on behind the home bar
  scrolls: {
    paddingBottom: 0,
  },
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  results: {
    flexGrow: 0,
  },
  resultsContent: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#111',
    borderRadius: 12,
    padding: 12,
  },
  rowTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
  },
});
