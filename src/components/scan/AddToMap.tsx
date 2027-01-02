import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import * as ImageManipulator from 'expo-image-manipulator';
import { t } from '../../i18n';
import { prettyRoad } from '../../i18n/roads';
import { useAuth } from '../../contexts/AuthContext';
import type { PhonePosition } from '../../services/position';
import type { SignArrow } from '../../services/signs/arrow';
import { pointOnStreet, SignPlace, signStretch } from '../../services/signs/placement';
import { SideMethod, submitSignReport } from '../../services/signs/reports';
import { Button, cardStyles, Chip, COLORS } from '../ui';

/** Readable for whoever checks the sign, small enough for a phone connection */
const PHOTO_WIDTH = 960;

const ARROWS: { arrow: SignArrow; icon: 'arrow-back' | 'arrow-forward' | 'swap-horizontal' }[] = [
  { arrow: 'left', icon: 'arrow-back' },
  { arrow: 'right', icon: 'arrow-forward' },
  { arrow: 'both', icon: 'swap-horizontal' },
];

interface Props {
  photo: string;
  position: PhonePosition;
  place: SignPlace;
  sideMethod: SideMethod;
  /** The street and the curb are certain, or the driver said so */
  settled: boolean;
  city: string;
  /** What the sign says, see plate.ts */
  sign: string;
  onSent: () => void;
  /** Leaves for the map, which then opens the new sign */
  onShow: () => void;
}

/** Lets a driver with an account colour this curb for everyone. */
export const AddToMap: React.FC<Props> = ({ photo, position, place, sideMethod, settled, city, sign, onSent, onShow }) => {
  const { account, uid } = useAuth();
  const [arrow, setArrow] = useState<SignArrow | null>(null);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const { street, side } = place;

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
          sideMethod,
        },
      });
      setState('sent');
      onSent();
    } catch (err) {
      console.warn('Sign report failed:', err);
      setState('failed');
    }
  };

  return (
    <View style={cardStyles.card}>
      <Text style={cardStyles.title}>{t('scan.map.title')}</Text>
      <Text style={cardStyles.line}>{t('scan.map.blurb')}</Text>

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

      {!settled && <Text style={styles.first}>{t('scan.place.first')}</Text>}
      {state === 'failed' && <Text style={styles.failed}>{t('scan.map.failed')}</Text>}
      {state === 'sending'
        ? <ActivityIndicator color={COLORS.accent} style={styles.sending} />
        : <Button label={t('scan.map.send')} icon="map-outline" onPress={() => void send()} disabled={!arrow || !settled} />}
      <Text style={cardStyles.subtitle}>{t('scan.map.privacy')}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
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
  first: {
    color: COLORS.warn,
    fontSize: 13,
    lineHeight: 18,
  },
  failed: {
    color: COLORS.danger,
    fontSize: 13,
    lineHeight: 18,
  },
});
