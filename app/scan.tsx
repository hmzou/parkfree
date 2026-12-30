import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';

import { RulePanel } from '../src/components/RulePanel';
import { AddToMap } from '../src/components/scan/AddToMap';
import { PlateCard } from '../src/components/scan/PlateCard';
import { SignGuide } from '../src/components/scan/SignGuide';
import { SignPhoto } from '../src/components/scan/SignPhoto';
import { Button, cardStyles, CloseButton, COLORS, ScrollScreen } from '../src/components/ui';
import { useLocale } from '../src/contexts/LocaleContext';
import { useSessionContext } from '../src/contexts/SessionContext';
import { useDataset } from '../src/hooks/useDataset';
import { useNow } from '../src/hooks/useNow';
import { useParkHere } from '../src/hooks/useParkHere';
import { useWinter } from '../src/hooks/useWinter';
import { t } from '../src/i18n';
import { detectCity } from '../src/services/geo';
import { orAskAgain, PhonePosition, readPosition } from '../src/services/position';
import { cityRecordNotes, RecordNote } from '../src/services/signs/cityRecord';
import { readPhoto } from '../src/services/signs/photo';
import { isUnchecked, pointOnStreet, snapToStreet } from '../src/services/signs/placement';
import { encodeSign } from '../src/services/signs/plate';
import { collectAddedSign, isConfirmedAt } from '../src/services/signs/reports';
import { signVerdict } from '../src/services/signs/rules';
import { isTooFar, needsCheck, newPlate, provinceOf, ruleOf, rulesHere, ScannedPlate, scanPlates } from '../src/services/signs/scan';
import { collectPhotoFromBefore, Photo, takePhoto } from '../src/services/signs/takePhoto';
import type { CutOut } from '../src/services/signs/view';
import { streetParking } from '../src/services/streetParking';
import { countSign } from '../src/services/usage';

type Notice = 'nothingFound' | 'noReader' | 'photoFailed' | 'cameraDenied';

const RECORD_ICON: Record<RecordNote['match'], { name: 'checkmark-circle' | 'alert-circle' | 'information-circle'; color: string }> = {
  same: { name: 'checkmark-circle', color: COLORS.accent },
  differs: { name: 'alert-circle', color: COLORS.warn },
  more: { name: 'information-circle', color: '#81D4FA' },
};

/** The street the driver tapped before opening this screen */
function useTappedStreet(): PhonePosition | null {
  const params = useLocalSearchParams<{ lat?: string; lng?: string }>();
  const [lat, lng] = [parseFloat(params.lat ?? ''), parseFloat(params.lng ?? '')];
  return useMemo(
    () => (Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng, accuracyMeters: null, headingDeg: null } : null),
    [lat, lng],
  );
}

/** Null outside the two cities whose rules the app knows */
function cityAt(at: PhonePosition | null): 'Ottawa' | 'Gatineau' | null {
  const city = at ? detectCity(at.lat, at.lng) : 'Unknown';
  return city === 'Ottawa' || city === 'Gatineau' ? city : null;
}

export default function ScanScreen() {
  const { locale } = useLocale();
  const insets = useSafeAreaInsets();
  const now = useNow();
  const { context } = useWinter(now);
  const { session } = useSessionContext();
  const { overlays, generatedAt } = useDataset();
  const parkHere = useParkHere();
  const tapped = useTappedStreet();

  const [photo, setPhoto] = useState<Photo | null>(null);
  const [cutOut, setCutOut] = useState<CutOut | null>(null);
  const [plates, setPlates] = useState<ScannedPlate[] | null>(null);
  const [phone, setPhone] = useState<PhonePosition | null>(null);
  const [locating, setLocating] = useState(false);
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  // ─── Where the sign is ──────────────────────────────────────────────────────

  const at = phone ?? tapped;
  const city = cityAt(at);
  const street = useMemo(() => (at && city ? snapToStreet(overlays, at) : null), [overlays, at, city]);
  const province = provinceOf(city ?? '', plates ?? []);

  // ─── What it means ──────────────────────────────────────────────────────────

  const rules = useMemo(() => plates && rulesHere(plates), [plates]);
  const verdict = useMemo(() => rules && signVerdict(rules, city ?? '', now, context), [rules, city, now, context]);
  const records = useMemo(
    () => (rules && at && city === 'Ottawa' ? cityRecordNotes(overlays, at, street?.road ?? null, rules) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the notes are in the app's language
    [rules, at, city, overlays, street, locale],
  );

  // ─── Reading a photo ────────────────────────────────────────────────────────

  const scan = async (source: Photo['source']) => {
    setNotice(null);
    try {
      if (source === 'camera' && Platform.OS !== 'web') {
        const { granted } = await ImagePicker.requestCameraPermissionsAsync();
        if (!granted) return setNotice('cameraDenied');
      }
      // The sign is where the photo is taken, so ask for the position while the camera is open
      const asked = source === 'camera' ? readPosition() : null;
      const taken = await takePhoto(source, tapped);
      if (taken) await read(taken, asked ? orAskAgain(asked) : readPosition());
    } catch (err) {
      console.warn('Taking a photo failed:', err);
      setNotice('photoFailed');
    }
  };

  const read = async (taken: Photo, position: Promise<PhonePosition | null>) => {
    setPhoto(taken);
    setCutOut(null);
    setPlates(null);
    setReading(true);
    setLocating(true);
    void position.then(found => {
      setPhone(found);
      setLocating(false);
    });
    try {
      const seen = await readPhoto(taken.uri);
      const found = scanPlates(seen);
      if (seen.lines) {
        const here = found.length > 0 ? rulesHere(found) : null;
        void position.then(where => countSign(here ? signVerdict(here, cityAt(where ?? tapped) ?? '', now, context).level : 'unclear'));
      }
      if (!seen.lines) setNotice('noReader');
      else if (found.length === 0) return setNotice('nothingFound');
      setCutOut(seen.cutOut);
      setPlates(found.length > 0 ? found : [newPlate()]);
    } catch (err) {
      console.warn('Sign photo failed:', err);
      setNotice('photoFailed');
      setPlates(null);
    } finally {
      setReading(false);
    }
  };

  // The app was ended while the camera was open: go on with that photo
  useEffect(() => {
    const before = collectPhotoFromBefore();
    if (before) void read(before, readPosition());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the screen opens
  }, []);

  const describeByHand = () => {
    setNotice(null);
    setPhoto(null);
    setPlates([newPlate()]);
    void readPosition().then(setPhone);
  };

  const change = (next: ScannedPlate) => setPlates(all => all && all.map(plate => (plate.id === next.id ? next : plate)));
  const remove = (id: number) => setPlates(all => all && all.filter(plate => plate.id !== id));

  // ─── Parking ────────────────────────────────────────────────────────────────

  const canPark = !session && verdict !== null && verdict.level !== 'banned' && phone !== null && city !== null;
  const park = () => {
    if (!rules || !verdict || !phone || !city) return;
    const [lng, lat] = street ? pointOnStreet(street) : [phone.lng, phone.lat];
    void parkHere(streetParking({
      info: { kind: 'sign', basis: 'driver', city, road: street?.road, sign: encodeSign(rules) },
      verdict,
      at: { lat, lng },
      phone: { coordinate: { latitude: phone.lat, longitude: phone.lng }, accuracyMeters: phone.accuracyMeters },
      dataAsOf: generatedAt,
    }, now), verdict.level);
    // The map shows the parked car then, not the sign
    collectAddedSign();
    close();
  };

  // ─── Screen ─────────────────────────────────────────────────────────────────

  const start = !plates && !reading;
  const unclear = plates?.filter(plate => plate.here && needsCheck(plate)) ?? [];
  // Another photo comes first: reading the sign is the app's job, not the driver's
  const question = unclear.some(isTooFar) ? 'closer' : unclear.some(plate => ruleOf(plate) === null) ? 'pick' : 'check';
  const canAdd = photo?.source === 'camera' && rules !== null && rules.length > 0;
  const forMap = canAdd && !locating && at && city && street
    ? { photo: photo.uri, position: at, street, city, sign: encodeSign(rules) }
    : null;
  const [lng, lat] = forMap ? pointOnStreet(forMap.street) : [0, 0];
  const isNew = forMap !== null && isUnchecked(forMap.street) && !isConfirmedAt(forMap.street.road, lat, lng);
  return (
    <>
      <ScrollScreen sheet contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">{t('scan.title')}</Text>
          <CloseButton onPress={close} />
        </View>

        {photo && (!start || notice === 'nothingFound') && <SignPhoto key={photo.uri} photo={photo.uri} cutOut={cutOut} />}
        {reading && (
          <View style={styles.reading}>
            <ActivityIndicator color={COLORS.accent} />
            <Text style={styles.body}>{t('scan.reading')}</Text>
          </View>
        )}
        {notice && (
          <View style={styles.notice}>
            <Ionicons name="alert-circle" size={20} color={COLORS.warn} />
            <Text style={[styles.body, cardStyles.grow]}>{t(`scan.${notice}`)}</Text>
          </View>
        )}

        {start && (
          <>
            {notice !== 'nothingFound' && (
              <>
                <Text style={styles.body}>{t('scan.intro')}</Text>
                {(['close', 'all', 'arrow'] as const).map(tip => (
                  <View key={tip} style={styles.tip}>
                    <Ionicons name="checkmark" size={18} color={COLORS.accent} />
                    <Text style={[styles.body, cardStyles.grow]}>{t(`scan.tip.${tip}`)}</Text>
                  </View>
                ))}
              </>
            )}
            <Button label={t('scan.takePhoto')} icon="camera" kind="solid" onPress={() => void scan('camera')} />
            <Button label={t('scan.choosePhoto')} icon="images-outline" onPress={() => void scan('gallery')} />
            <Button label={t('scan.byHand')} icon="create-outline" onPress={describeByHand} />
          </>
        )}

        {plates && (
          <>
            {verdict ? (
              <RulePanel verdict={verdict} now={now}>
                {!city && <Text style={cardStyles.line}>{t('scan.noCity')}</Text>}
                {rules?.length === 0 && <Text style={cardStyles.line}>{t('scan.noneHere')}</Text>}
                {isNew && <Text style={cardStyles.line}>{t('scan.map.unsure')}</Text>}
              </RulePanel>
            ) : (
              <View style={styles.check}>
                <Text style={styles.checkTitle}>{t(`scan.${question}`)}</Text>
                <Text style={cardStyles.line}>{t(`scan.${question}Detail`)}</Text>
                {question === 'closer' && (
                  <Button label={t('scan.takeCloser')} icon="camera" kind="solid" color={COLORS.warn} onPress={() => void scan('camera')} />
                )}
              </View>
            )}

            {plates.map(plate => (
              <PlateCard
                // Another sign on the post starts the cards afresh: only the unfinished ones stay open
                key={`${plate.id}/${plates.length}`}
                plate={plate}
                province={province}
                several={plates.length > 1}
                onChange={change}
                onRemove={() => remove(plate.id)}
              />
            ))}
            {plates.length > 1 && <Text style={cardStyles.subtitle}>{t('scan.hereHint')}</Text>}

            {records.map(({ match, key, params }) => (
              <View key={key} style={styles.tip}>
                <Ionicons name={RECORD_ICON[match].name} size={18} color={RECORD_ICON[match].color} />
                <Text style={[cardStyles.line, cardStyles.grow]}>{t(key, params)}</Text>
              </View>
            ))}

            {canPark && <Button label={t('actions.parkHere')} icon="car" kind="solid" onPress={park} />}
            {forMap && <AddToMap key={forMap.photo} {...forMap} fromPhone={phone !== null} onShow={close} />}
            {canAdd && locating && (
              <View style={styles.reading}>
                <ActivityIndicator color={COLORS.accent} />
                <Text style={styles.body}>{t('scan.locating')}</Text>
              </View>
            )}
            <View style={styles.actions}>
              <Button label={t('scan.addPlate')} icon="add" onPress={() => setPlates([...plates, newPlate()])} style={cardStyles.share} />
              <Button label={t('scan.again')} icon="camera" onPress={() => void scan('camera')} style={cardStyles.share} />
            </View>

            <Text style={cardStyles.subtitle}>{t(photo ? 'scan.photoPrivacy' : 'scan.signWins')}</Text>
          </>
        )}

        <Button label={t('scan.guide.open')} icon="book-outline" onPress={() => setGuideOpen(true)} />
      </ScrollScreen>
      <SignGuide visible={guideOpen} province={province} onClose={() => setGuideOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 12,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  title: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '800',
    flex: 1,
  },
  body: {
    color: COLORS.textSoft,
    fontSize: 15,
    lineHeight: 21,
  },
  tip: {
    flexDirection: 'row',
    gap: 10,
  },
  reading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 12,
  },
  notice: {
    flexDirection: 'row',
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.warn,
    borderRadius: 14,
    padding: 12,
  },
  check: {
    backgroundColor: 'rgba(255,179,0,0.12)',
    borderRadius: 10,
    padding: 12,
    gap: 6,
  },
  checkTitle: {
    color: COLORS.warn,
    fontSize: 15,
    fontWeight: '700',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});
