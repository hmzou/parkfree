import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';

import { AddToMap } from '../src/components/scan/AddToMap';
import { Answers, SideAnswer } from '../src/components/scan/Answers';
import { PlateCard } from '../src/components/scan/PlateCard';
import { SignGuide } from '../src/components/scan/SignGuide';
import { SignPhoto } from '../src/components/scan/SignPhoto';
import { SignSpot } from '../src/components/scan/SignSpot';
import { Button, cardStyles, CloseButton, COLORS, ScrollScreen } from '../src/components/ui';
import { useLocale } from '../src/contexts/LocaleContext';
import { useSessionContext } from '../src/contexts/SessionContext';
import { useDataset, useEveryStreet } from '../src/hooks/useDataset';
import { useNow } from '../src/hooks/useNow';
import { useParkHere } from '../src/hooks/useParkHere';
import { useWinter } from '../src/hooks/useWinter';
import { t } from '../src/i18n';
import type { RuleLevel } from '../src/services/cityRules';
import { detectCity, haversineMeters } from '../src/services/geo';
import { followPhone, PhonePosition, PhotoFollower, readPosition } from '../src/services/position';
import { cityRecordNotes, RecordNote } from '../src/services/signs/cityRecord';
import { isForEntrance } from '../src/services/signs/parse';
import { readPhoto } from '../src/services/signs/photo';
import { CurbSide, placePin, placeSign, pointOnCurb, pointOnStreet } from '../src/services/signs/placement';
import { encodeSign } from '../src/services/signs/plate';
import { collectAddedSign, isConfirmedAt } from '../src/services/signs/reports';
import { signVerdict } from '../src/services/signs/rules';
import { isTooFar, needsArrow, needsCheck, newPlate, provinceOf, ruleOf, ScannedPlate, scanPlates, sidesOf } from '../src/services/signs/scan';
import { collectPhotoFromBefore, Photo, takePhoto } from '../src/services/signs/takePhoto';
import type { CutOut } from '../src/services/signs/view';
import { streetParking } from '../src/services/streetParking';
import { countSign } from '../src/services/usage';
import type { Coordinate } from '../src/types';

type Notice = 'nothingFound' | 'noReader' | 'photoFailed' | 'cameraDenied';

/** The map comes to rest where it opened, too: that is no move */
const NOT_MOVED_M = 2;
/** Nobody photographs a sign from farther away, even when the phone is wrong about where it is */
const FARTHEST_M = 120;

/** What counts as the answer of a post that allows more on one side than on the other */
const KINDEST: RuleLevel[] = ['ok', 'limited', 'pay', 'unclear', 'banned'];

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
  const streets = useEveryStreet();
  const parkHere = useParkHere();
  const tapped = useTappedStreet();

  const [photo, setPhoto] = useState<Photo | null>(null);
  const [cutOut, setCutOut] = useState<CutOut | null>(null);
  const [plates, setPlates] = useState<ScannedPlate[] | null>(null);
  const [phone, setPhone] = useState<PhonePosition | null>(null);
  /** Where the driver moved the map to */
  const [pin, setPin] = useState<Coordinate | null>(null);
  /** The driver said that the sign is there */
  const [confirmed, setConfirmed] = useState(false);
  const [sent, setSent] = useState(false);
  const [locating, setLocating] = useState(false);
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  // ─── Where the sign is ──────────────────────────────────────────────────────

  const at = phone ?? tapped;
  const city = cityAt(at);
  const guess = useMemo(() => (at && city ? placeSign(streets, at) : null), [streets, at, city]);
  const place = useMemo(() => (pin && city ? placePin(streets, { lat: pin.latitude, lng: pin.longitude }) : guess), [streets, pin, city, guess]);
  const tooFar = pin !== null && phone !== null
    && haversineMeters(pin.latitude, pin.longitude, phone.lat, phone.lng) > Math.max(FARTHEST_M, 2 * (phone.accuracyMeters ?? 0));
  /** Nobody has to wonder any more which street and which side it is */
  const settled = place !== null && !tooFar && (confirmed || (!pin && place.sure));
  const street = tooFar ? null : place?.street ?? null;
  /** Where the map under the pin opens: on the sign, or on the phone where no street is near */
  const spot = useMemo((): Coordinate | null => {
    if (!guess) return at && { latitude: at.lat, longitude: at.lng };
    const [longitude, latitude] = pointOnCurb(guess);
    return { latitude, longitude };
  }, [guess, at]);
  const province = provinceOf(city ?? '', plates ?? []);

  // ─── What it means ──────────────────────────────────────────────────────────

  const sides = useMemo(() => plates && sidesOf(plates), [plates]);
  const answers = useMemo((): SideAnswer[] | null => sides && sides.map(({ side, rules }) => (
    { side, rules, verdict: rules.length > 0 ? signVerdict(rules, city ?? '', now, context) : null }
  )), [sides, city, now, context]);
  const records = useMemo(
    () => {
      // Another street's record would only confuse
      if (!plates || !sides || !street || !settled || city !== 'Ottawa') return [];
      const [lng, lat] = pointOnStreet(street);
      return cityRecordNotes(overlays, { lat, lng }, street.road, plates.map(plate => ruleOf(plate)!));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the notes are in the app's language
    [plates, sides, city, overlays, street, settled, locale],
  );

  const movePin = useCallback((to: Coordinate) => {
    const from = pin ?? spot;
    if (from && haversineMeters(from.latitude, from.longitude, to.latitude, to.longitude) < NOT_MOVED_M) return;
    setPin(to);
    // A finger on its way down the page moves the map, too
    setConfirmed(false);
  }, [pin, spot]);
  const pickSide = (side: CurbSide) => {
    if (!place) return;
    const [longitude, latitude] = pointOnCurb({ ...place, side });
    setPin({ latitude, longitude });
    setConfirmed(true);
  };

  // ─── Reading a photo ────────────────────────────────────────────────────────

  // The sign is where the photo is taken, so follow the phone around it
  const follower = useRef<PhotoFollower | null>(null);
  useEffect(() => {
    follower.current = followPhone();
    return () => follower.current?.stop();
  }, []);

  const scan = async (source: Photo['source']) => {
    setNotice(null);
    try {
      if (source === 'camera' && Platform.OS !== 'web') {
        const { granted } = await ImagePicker.requestCameraPermissionsAsync();
        if (!granted) return setNotice('cameraDenied');
      }
      if (source === 'camera') follower.current?.photoComing();
      const taken = await takePhoto(source, tapped);
      if (taken) await read(taken, source === 'camera' && follower.current ? follower.current.photoTaken() : readPosition());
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
    setPin(null);
    setConfirmed(false);
    setSent(false);
    void position.then(found => {
      setPhone(found);
      setLocating(false);
    });
    try {
      const seen = await readPhoto(taken.uri);
      const found = scanPlates(seen);
      if (seen.lines) {
        const beside = (found.length > 0 && sidesOf(found)) || [];
        void position.then(where => {
          const levels = beside.filter(({ rules }) => rules.length > 0)
            .map(({ rules }) => signVerdict(rules, cityAt(where ?? tapped) ?? '', now, context).level);
          countSign(KINDEST.find(level => levels.includes(level)));
        });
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

  const allowed = session || !phone || !city ? [] : answers?.filter(({ verdict }) => verdict && verdict.level !== 'banned') ?? [];
  const park = ({ rules, verdict }: SideAnswer) => {
    if (!verdict || !phone || !city) return;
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
  const unclear = plates?.filter(needsCheck) ?? [];
  // Another photo comes first: reading the sign is the app's job, not the driver's
  const question = unclear.some(isTooFar) ? 'closer'
    : unclear.some(plate => ruleOf(plate) === null) ? 'pick'
      : unclear.length > 0 ? 'check' : 'whichWay';
  const forMap = photo?.source === 'camera' && plates && sides && !locating && at && city && place && !tooFar && !plates.some(({ text }) => isForEntrance(text))
    ? {
      photo: photo.uri,
      position: at,
      place,
      city,
      sides: sides.filter(({ rules }) => rules.length > 0),
      arrowUnknown: plates.some(({ arrow }) => arrow === null),
    }
    : null;
  const [lng, lat] = forMap ? pointOnStreet(forMap.place.street) : [0, 0];
  const isNew = forMap !== null && settled && forMap.place.unchecked && !isConfirmedAt(forMap.place.street.road, lat, lng);
  const showSpot = photo?.source === 'camera' && !locating && !sent && city !== null && spot !== null;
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
            {answers ? (
              <Answers answers={answers} now={now}>
                {!city && <Text style={cardStyles.line}>{t('scan.noCity')}</Text>}
                {isNew && <Text style={cardStyles.line}>{t('scan.map.unsure')}</Text>}
              </Answers>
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
                asksArrow={needsArrow(plate, plates)}
                onChange={change}
                onRemove={() => remove(plate.id)}
              />
            ))}

            {records.map(({ match, key, params }) => (
              <View key={key} style={styles.tip}>
                <Ionicons name={RECORD_ICON[match].name} size={18} color={RECORD_ICON[match].color} />
                <Text style={[cardStyles.line, cardStyles.grow]}>{t(key, params)}</Text>
              </View>
            ))}

            {showSpot && (
              <SignSpot
                key={`spot ${photo.uri}`}
                place={place}
                settled={settled}
                at={pin ?? spot}
                moved={pin !== null}
                tooFar={tooFar}
                usedTap={phone === null}
                onMove={movePin}
                onConfirm={() => setConfirmed(true)}
                onPickSide={pickSide}
              />
            )}
            {allowed.map(answer => (
              <Button
                key={answer.side}
                label={t(answer.side === 'both' ? 'actions.parkHere' : `scan.park.${answer.side}`)}
                icon="car"
                kind="solid"
                onPress={() => park(answer)}
              />
            ))}
            {forMap && (
              <AddToMap
                key={`sign ${forMap.photo}`}
                {...forMap}
                settled={settled}
                sideMethod={pin || confirmed ? 'manual' : forMap.position.headingDeg === null ? 'position' : 'heading'}
                onSent={() => setSent(true)}
                onShow={close}
              />
            )}
            {photo?.source === 'camera' && locating && (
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
