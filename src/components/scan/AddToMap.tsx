import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import * as ImageManipulator from 'expo-image-manipulator';
import { t } from '../../i18n';
import { prettyRoad } from '../../i18n/roads';
import { useAuth } from '../../contexts/AuthContext';
import type { PhonePosition } from '../../services/position';
import {
  CurbSide,
  guessSignSide,
  pointOnStreet,
  SignArrow,
  signStretch,
  SnappedStreet,
  streetBearing,
} from '../../services/signs/placement';
import { submitSignReport } from '../../services/signs/reports';
import { Button, cardStyles, Chip, COLORS } from '../ui';

/** Readable for whoever checks the sign, small enough for a phone connection */
const PHOTO_WIDTH = 960;

const ARROWS: { arrow: SignArrow; icon: 'arrow-back' | 'arrow-forward' | 'swap-horizontal' }[] = [
  { arrow: 'left', icon: 'arrow-back' },
  { arrow: 'right', icon: 'arrow-forward' },
  { arrow: 'both', icon: 'swap-horizontal' },
];

const DIRECTIONS = ['north', 'east', 'south', 'west'];

/** "north", "east"… of the curb, as seen from the middle of the street */
function curbDirection(street: SnappedStreet, side: CurbSide): string {
  const bearing = streetBearing(street) + (side === 'right' ? 90 : 270);
  return DIRECTIONS[Math.round((bearing % 360) / 90) % 4];
}

interface Props {
  photo: string;
  position: PhonePosition;
  /** False when the phone couldn't say where it is and the tapped street is used instead */
  fromPhone: boolean;
  street: SnappedStreet;
  city: string;
  /** What the sign says, see plate.ts */
  sign: string;
  /** Leaves for the map, which then opens the new sign */
  onShow: () => void;
}

/** Lets a driver with an account colour this curb for everyone. */
export const AddToMap: React.FC<Props> = ({ photo, position, fromPhone, street, city, sign, onShow }) => {
  const { account, uid } = useAuth();
  const guess = guessSignSide(street, position, position.headingDeg);
  /** Only when the driver corrects the guess */
  const [chosenSide, setChosenSide] = useState<CurbSide | null>(null);
  const [arrow, setArrow] = useState<SignArrow | null>(null);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const side = chosenSide ?? guess.side;

  if (!account || !uid) {
    return (
      <View style={cardStyles.card}>
        <Text style={cardStyles.title}>{t('scan.map.title')}</Text>
        <Text style={cardStyles.line}>{t('scan.map.account')}</Text>
        <Button label={t('scan.map.signIn')} icon="person-outline" onPress={() => router.push('/account')} />
      </View>
    );
  }

  if (state === 'sent') {
    return (
      <View style={cardStyles.card}>
        <Text style={cardStyles.title}>{t('scan.map.thanks')}</Text>
        <Text style={cardStyles.line}>{t('scan.map.thanksDetail', { road: prettyRoad(street.road) ?? t('spot.thisStreet') })}</Text>
        <Button label={t('scan.map.show')} icon="map-outline" onPress={onShow} />
      </View>
    );
  }

  const send = async () => {
    if (!arrow) return;
    setState('sending');
    try {
      const { base64 } = await ImageManipulator.manipulateAsync(
        photo,
        [{ resize: { width: PHOTO_WIDTH } }],
        { compress: 0.55, format: ImageManipulator.SaveFormat.JPEG, base64: true },
      );
      if (!base64) throw new Error('no image data');
      const [lng, lat] = pointOnStreet(street);
      await submitSignReport(uid, {
        sign,
        lat,
        lng,
        side,
        road: street.road,
        city,
        stretch: signStretch(street, { side, arrow }),
        evidence: {
          image: base64,
          lat: position.lat,
          lng: position.lng,
          accuracyMeters: position.accuracyMeters,
          headingDeg: position.headingDeg,
          sideMethod: chosenSide || !fromPhone ? 'manual' : guess.method,
        },
      });
      setState('sent');
    } catch (err) {
      console.warn('Sign report failed:', err);
      setState('failed');
    }
  };

  return (
    <View style={cardStyles.card}>
      <Text style={cardStyles.title}>{t('scan.map.title')}</Text>
      <Text style={cardStyles.line}>{t('scan.map.blurb')}</Text>

      <View style={styles.row}>
        <View style={cardStyles.grow}>
          <Text style={styles.value}>{prettyRoad(street.road) ?? t('spot.street')}</Text>
          <Text style={cardStyles.line}>{t('scan.map.side', { direction: t(`scan.map.${curbDirection(street, side)}`) })}</Text>
        </View>
        <Button
          label={t('scan.map.otherSide')}
          icon="swap-horizontal"
          onPress={() => setChosenSide(side === 'left' ? 'right' : 'left')}
        />
      </View>
      {!fromPhone && <Text style={cardStyles.subtitle}>{t('scan.map.usedTap')}</Text>}

      <Text style={styles.value}>{t('scan.map.arrow')}</Text>
      <View style={styles.arrows}>
        {ARROWS.map(choice => (
          <Chip
            key={choice.arrow}
            label={t(`scan.map.arrows.${choice.arrow}`)}
            icon={choice.icon}
            selected={arrow === choice.arrow}
            onPress={() => setArrow(choice.arrow)}
          />
        ))}
      </View>

      {state === 'failed' && <Text style={styles.failed}>{t('scan.map.failed')}</Text>}
      {state === 'sending'
        ? <ActivityIndicator color={COLORS.accent} style={styles.sending} />
        : <Button label={t('scan.map.send')} icon="map-outline" onPress={() => void send()} disabled={!arrow} />}
      <Text style={cardStyles.subtitle}>{t('scan.map.privacy')}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  value: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
  },
  arrows: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  sending: {
    minHeight: 44,
  },
  failed: {
    color: COLORS.danger,
    fontSize: 13,
    lineHeight: 18,
  },
});
