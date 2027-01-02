import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { t } from '../../i18n';
import { prettyRoad } from '../../i18n/roads';
import { CurbSide, curbAround, SignPlace, streetBearing } from '../../services/signs/placement';
import type { Coordinate } from '../../types';
import { PlacePicker } from '../PlacePicker';
import { Button, cardStyles, COLORS } from '../ui';

/** Both curbs and the next corner fit on it */
const ZOOM = 17.5;

const DIRECTIONS = ['north', 'east', 'south', 'west'];

/** "north", "east"… of the curb, as seen from the middle of the street */
function curbDirection({ street, side }: SignPlace): string {
  const bearing = streetBearing(street) + (side === 'right' ? 90 : 270);
  return DIRECTIONS[Math.round((bearing % 360) / 90) % 4];
}

interface Props {
  /** Null where there's no street */
  place: SignPlace | null;
  /** The phone is sure, or the driver said so */
  settled: boolean;
  /** The middle of the map */
  at: Coordinate;
  /** By the driver */
  moved: boolean;
  /** The pin is somewhere the photo can't be from */
  tooFar: boolean;
  /** The phone couldn't say where it is, so this is the street the driver tapped */
  usedTap: boolean;
  onMove: (at: Coordinate) => void;
  onConfirm: () => void;
  onPickSide: (side: CurbSide) => void;
}

/** Shows which street and curb the photographed sign is taken to stand on, and lets the driver put it right. */
export const SignSpot: React.FC<Props> = ({ place, settled, at, moved, tooFar, usedTap, onMove, onConfirm, onPickSide }) => {
  const [start] = useState({ ...at, zoom: ZOOM });
  const line = useMemo(() => place && curbAround(place), [place]);
  const asks = !settled && !tooFar && place !== null;
  return (
    <View style={cardStyles.card}>
      <Text style={[cardStyles.title, !settled && styles.asks]}>{t(asks ? 'scan.place.question' : 'scan.place.title')}</Text>
      {!moved && (usedTap || asks) && <Text style={cardStyles.line}>{t(usedTap ? 'scan.map.usedTap' : 'scan.place.notSure')}</Text>}
      <PlacePicker start={start} at={at} onRest={onMove} line={line} />
      {tooFar || !place ? (
        <Text style={styles.wrong}>{t(tooFar ? 'scan.place.tooFar' : 'scan.place.noStreet')}</Text>
      ) : (
        <View style={styles.row}>
          <View style={cardStyles.grow}>
            <Text style={styles.road}>{prettyRoad(place.street.road) ?? t('spot.street')}</Text>
            <Text style={cardStyles.line}>{t('scan.map.side', { direction: t(`scan.map.${curbDirection(place)}`) })}</Text>
          </View>
          <Button
            label={t('scan.map.otherSide')}
            icon="swap-horizontal"
            onPress={() => onPickSide(place.side === 'left' ? 'right' : 'left')}
          />
        </View>
      )}
      {asks && <Button label={t('scan.place.yes')} icon="checkmark" kind="solid" onPress={onConfirm} />}
      <Text style={cardStyles.line}>{t('scan.place.move')}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  asks: {
    color: COLORS.warn,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  road: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
  },
  wrong: {
    color: COLORS.warn,
    fontSize: 14,
    lineHeight: 20,
  },
});
