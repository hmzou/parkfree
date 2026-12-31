import React, { useState } from 'react';
import {
  ActivityIndicator, Image, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import Constants from 'expo-constants';
import { useLocale } from '../contexts/LocaleContext';
import { useToast } from '../contexts/ToastContext';
import { useDataset } from '../hooks/useDataset';
import { usePlace } from '../hooks/usePlace';
import { t } from '../i18n';
import { prettyRoad } from '../i18n/roads';
import { BLOCKED_LENGTHS, BLOCKED_REASONS, BlockedLength, BlockedReason, blockedUntil } from '../services/blockages';
import { FEEDBACK_MAX_LENGTH, FeedbackKind, FeedbackPlace, submitFeedback } from '../services/feedback';
import { PickedPhoto, photoToSend, pickPhoto } from '../services/pickPhoto';
import { pointOnStreet, snapToStreet } from '../services/signs/placement';
import { DEFAULT_CENTER } from './mapTypes';
import { PlacePicker } from './PlacePicker';
import { Button, ButtonRow, cardStyles, Chip, CloseButton, COLORS, KeyboardSafe } from './ui';

const KINDS: FeedbackKind[] = ['problem', 'blocked', 'idea', 'other'];
const STREET_ZOOM = 17;
const CITY_ZOOM = 12;

interface Props {
  visible: boolean;
  onClose: () => void;
  /** A street or pin on the map that the driver found blocked. Give each one its own `key`. */
  blockedAt?: FeedbackPlace;
}

/**
 * Write to the makers of the app, with the place and a photo when they help. A blocked
 * street also goes on everyone's map. What couldn't be sent stays in the form.
 */
export const FeedbackModal: React.FC<Props> = ({ visible, onClose, blockedAt = null }) => {
  const toast = useToast();
  const { locale } = useLocale();
  const { overlays } = useDataset();
  const { place, state: placeState, locate, move, reset: resetPlace } = usePlace(blockedAt);
  const [kind, setKind] = useState<FeedbackKind>(blockedAt ? 'blocked' : 'problem');
  const [reason, setReason] = useState<BlockedReason | null>(null);
  const [length, setLength] = useState<BlockedLength>('today');
  const [message, setMessage] = useState('');
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [photoNotice, setPhotoNotice] = useState<'feedback.cameraDenied' | 'scan.photoFailed' | null>(null);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  const isBlocked = kind === 'blocked';
  const canSend = !sending && (isBlocked ? place !== null : message.trim() !== '' || photo !== null);

  const close = () => {
    setFailed(false);
    onClose();
  };

  const chooseKind = (next: FeedbackKind) => {
    setKind(next);
    // Nothing to report without the place
    if (next === 'blocked' && placeState === 'closed') void locate();
  };

  const addPhoto = async (source: 'camera' | 'gallery') => {
    setPhotoNotice(null);
    try {
      const picked = await pickPhoto(source);
      if (picked === 'denied') setPhotoNotice('feedback.cameraDenied');
      else if (picked) setPhoto(picked);
    } catch (err) {
      console.warn('Adding a photo failed:', err);
      setPhotoNotice('scan.photoFailed');
    }
  };

  /** On the line of its street, where drivers look for it. A pin on the map stays where it is. */
  const markAt = ({ lat, lng, road }: FeedbackPlace) => {
    const street = road ? snapToStreet(overlays, { lat, lng }) : null;
    const [markLng, markLat] = street ? pointOnStreet(street) : [lng, lat];
    return { lat: markLat, lng: markLng, road };
  };

  const send = async () => {
    setSending(true);
    setFailed(false);
    try {
      await submitFeedback({
        kind,
        message: message.trim(),
        place,
        photo: photo && await photoToSend(photo),
        blocked: isBlocked && place ? { ...markAt(place), reason: reason ?? 'other', until: blockedUntil(length, new Date()) } : null,
        appVersion: Constants.expoConfig?.version ?? '',
        platform: Platform.OS,
        locale,
      });
      setKind(blockedAt ? 'blocked' : 'problem');
      setReason(null);
      setLength('today');
      setMessage('');
      setPhoto(null);
      resetPlace();
      close();
      toast(isBlocked
        ? { title: t('blocked.added'), detail: t('blocked.addedDetail') }
        : { title: t('feedback.sent'), detail: t('feedback.sentDetail') });
    } catch (err) {
      console.warn('Feedback not sent:', err);
      setFailed(true);
    } finally {
      setSending(false);
    }
  };

  const road = prettyRoad(place?.road);
  const placeField = placeState === 'closed' ? (
    <Button icon="location" label={t('feedback.addPlace')} onPress={() => void locate()} />
  ) : (
    <View style={styles.field}>
      <View style={styles.header}>
        <Text style={styles.label}>{[t('feedback.place'), road].filter(Boolean).join(' · ')}</Text>
        {placeState === 'open' && !isBlocked && <RemoveLink onPress={resetPlace} />}
      </View>
      {placeState === 'locating' ? (
        <View style={styles.waiting}><ActivityIndicator color={COLORS.accent} /></View>
      ) : (
        <>
          <PlacePicker
            start={place
              ? { latitude: place.lat, longitude: place.lng, zoom: STREET_ZOOM }
              : { ...DEFAULT_CENTER, zoom: CITY_ZOOM }}
            onRest={move}
          />
          {!place && <Text style={styles.error}>{t('map.noFixMoved')}</Text>}
          <Text style={styles.hint}>{t('feedback.movePin')}</Text>
        </>
      )}
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <KeyboardSafe>
        <TouchableOpacity style={cardStyles.sheetBackdrop} activeOpacity={1} onPress={close} accessible={false} />
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <View style={styles.header}>
              <Text style={styles.title} accessibilityRole="header">{t('feedback.title')}</Text>
              <CloseButton onPress={close} />
            </View>

            <Text style={styles.label}>{t('feedback.kind')}</Text>
            <View style={styles.chips}>
              {KINDS.map(option => (
                <Chip
                  key={option}
                  label={t(`feedback.${option}`)}
                  selected={option === kind}
                  onPress={() => chooseKind(option)}
                />
              ))}
            </View>

            {isBlocked && (
              <>
                {placeField}
                <Text style={styles.label}>{t('blocked.why')}</Text>
                <View style={styles.chips}>
                  {BLOCKED_REASONS.map(option => (
                    <Chip
                      key={option}
                      label={t(`blocked.reason.${option}`)}
                      selected={option === reason}
                      onPress={() => setReason(option)}
                    />
                  ))}
                </View>
                <Text style={styles.label}>{t('blocked.howLong')}</Text>
                <View style={styles.chips}>
                  {BLOCKED_LENGTHS.map(option => (
                    <Chip
                      key={option}
                      label={t(`blocked.length.${option}`)}
                      selected={option === length}
                      onPress={() => setLength(option)}
                    />
                  ))}
                </View>
              </>
            )}

            <Text style={styles.label}>{t(isBlocked ? 'feedback.details' : 'feedback.message')}</Text>
            <TextInput
              style={[styles.input, isBlocked && styles.short]}
              placeholder={t(isBlocked ? 'feedback.detailsPlaceholder' : 'feedback.placeholder')}
              placeholderTextColor="#888"
              value={message}
              onChangeText={setMessage}
              maxLength={FEEDBACK_MAX_LENGTH}
              accessibilityLabel={t(isBlocked ? 'feedback.details' : 'feedback.message')}
              multiline
              textAlignVertical="top"
            />

            {!isBlocked && placeField}

            {photo ? (
              <View style={styles.field}>
                <View style={styles.header}>
                  <Text style={styles.label}>{t('feedback.photo')}</Text>
                  <RemoveLink onPress={() => setPhoto(null)} />
                </View>
                <Image source={{ uri: photo.uri }} style={styles.photo} accessibilityLabel={t('feedback.photo')} />
              </View>
            ) : (
              <ButtonRow>
                <Button style={cardStyles.share} icon="camera" label={t('scan.takePhoto')} onPress={() => void addPhoto('camera')} />
                <Button style={cardStyles.share} icon="images" label={t('scan.choosePhoto')} onPress={() => void addPhoto('gallery')} />
              </ButtonRow>
            )}
            {photoNotice && <Text style={styles.error}>{t(photoNotice)}</Text>}

            <Text style={styles.hint}>{t(isBlocked ? 'feedback.public' : 'feedback.private')}</Text>

            {failed && <Text style={styles.error}>{t('feedback.failed')} · {t('errors.tryAgain')}</Text>}
            <Button
              label={sending ? t('feedback.sending') : t('feedback.send')}
              icon="send"
              kind="solid"
              onPress={() => void send()}
              disabled={!canSend}
            />
          </ScrollView>
        </View>
      </KeyboardSafe>
    </Modal>
  );
};

const RemoveLink: React.FC<{ onPress: () => void }> = ({ onPress }) => (
  <TouchableOpacity onPress={onPress} hitSlop={12} accessibilityRole="button">
    <Text style={styles.link}>{t('feedback.remove')}</Text>
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '85%',
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  content: {
    padding: 20,
    paddingBottom: 48,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  title: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
  },
  label: {
    color: COLORS.textSoft,
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  link: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: '600',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  field: {
    gap: 8,
  },
  waiting: {
    height: 60,
    justifyContent: 'center',
  },
  input: {
    backgroundColor: '#111',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.line,
    color: COLORS.text,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    minHeight: 120,
    maxHeight: 220,
  },
  short: {
    minHeight: 64,
  },
  photo: {
    height: 180,
    borderRadius: 12,
    backgroundColor: '#111',
    resizeMode: 'contain',
  },
  hint: {
    color: COLORS.textDim,
    fontSize: 12,
    lineHeight: 17,
  },
  error: {
    color: COLORS.danger,
    fontSize: 13,
  },
});
