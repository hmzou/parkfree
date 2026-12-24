/** Cards at the bottom of the map that lead to a place to park. */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DirectionsTarget, ParkingSpot } from '../types';
import { t } from '../i18n';
import { formatDistance } from '../i18n/distance';
import { spotTypeName } from '../i18n/places';
import { RuleContext, StreetProps, streetVerdict } from '../services/parkingRules';
import { verdictShort } from '../services/verdictText';
import type { NearestStreet } from '../services/nearestStreet';
import { MAP_COLORS } from './mapStyle';
import { Button, cardStyles, CloseButton, COLORS } from './ui';

export function streetName(street: NearestStreet): string {
  return street.road ?? t('spot.street');
}

function freeOn(street: NearestStreet): string {
  return t('map.nearestFree', { road: street.road ?? t('spot.thisStreet') });
}

function streetAnswer(street: NearestStreet, now: Date, context: RuleContext): string {
  return verdictShort(streetVerdict(street.properties as StreetProps, now, context), now);
}

interface GlanceProps {
  street: NearestStreet;
  /** Measured from the person, or from the middle of the map they moved to */
  fromUser: boolean;
  now: Date;
  context: RuleContext;
  onPress: () => void;
}

/** The everyday answer: the closest free street, without tapping anything. */
export const GlanceCard: React.FC<GlanceProps> = ({ street, fromUser, now, context, onPress }) => {
  const distance = formatDistance(street.distanceMeters);
  return (
    <TouchableOpacity style={[cardStyles.card, styles.glance]} activeOpacity={0.85} onPress={onPress} accessibilityRole="button">
      <View style={styles.dot} />
      <View style={cardStyles.grow}>
        <Text style={styles.title} numberOfLines={1}>{freeOn(street)}</Text>
        <Text style={cardStyles.subtitle} numberOfLines={2}>
          {t(fromUser ? 'map.fromYou' : 'map.fromCentre', { distance })} · {streetAnswer(street, now, context)}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={COLORS.accent} />
    </TouchableOpacity>
  );
};

interface SearchProps {
  /** What the person searched for */
  name: string;
  street: NearestStreet | null;
  spot: { spot: ParkingSpot; distanceMeters: number } | null;
  now: Date;
  context: RuleContext;
  onSelectStreet: (street: NearestStreet) => void;
  onSelectSpot: (spot: ParkingSpot) => void;
  onDirections: (target: DirectionsTarget) => void;
  onDismiss: () => void;
}

/** Where to park for the place someone searched: the closer of a street and a pin. */
export const SearchResultCard: React.FC<SearchProps> = ({
  name, street, spot, now, context, onSelectStreet, onSelectSpot, onDirections, onDismiss,
}) => {
  const streetIsCloser = !!street && street.distanceMeters <= (spot?.distanceMeters ?? Infinity);
  const best = streetIsCloser ? {
    title: freeOn(street),
    detail: `${t('search.fromThere', { distance: formatDistance(street.distanceMeters) })} · ${streetAnswer(street, now, context)}`,
    target: { lat: street.lat, lng: street.lng, label: streetName(street) },
    show: () => onSelectStreet(street),
  } : spot ? {
    title: spotTypeName(spot.spot.type),
    detail: `${t('search.fromThere', { distance: formatDistance(spot.distanceMeters) })}${spot.spot.rule ? ` · ${verdictShort(spot.spot.rule, now)}` : ''}`,
    target: { lat: spot.spot.lat, lng: spot.spot.lng, label: spotTypeName(spot.spot.type) },
    show: () => onSelectSpot(spot.spot),
  } : null;

  return (
    <View style={cardStyles.card}>
      <View style={cardStyles.header}>
        <Ionicons name="location" size={18} color={MAP_COLORS.user} />
        <Text style={[cardStyles.subtitle, cardStyles.grow]} numberOfLines={1}>{name}</Text>
        <CloseButton onPress={onDismiss} />
      </View>
      {best ? (
        <>
          <View style={styles.result}>
            <View style={styles.dot} />
            <View style={cardStyles.grow}>
              <Text style={styles.title}>{best.title}</Text>
              <Text style={cardStyles.subtitle}>{best.detail}</Text>
            </View>
          </View>
          <View style={cardStyles.row}>
            <Button style={cardStyles.share} icon="eye" label={t('search.viewSpot')} onPress={best.show} />
            <Button
              style={cardStyles.share}
              kind="solid"
              icon="navigate"
              label={t('actions.getDirections')}
              onPress={() => onDirections(best.target)}
            />
          </View>
        </>
      ) : (
        <Text style={cardStyles.line}>{t('search.noNearbySpots')}</Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  glance: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#24513A',
  },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: MAP_COLORS.streetFree,
  },
  title: {
    color: COLORS.text,
    fontWeight: '700',
    fontSize: 15,
  },
});
