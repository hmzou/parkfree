import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useToast } from '../contexts/ToastContext';
import { t } from '../i18n';
import { ensureAnonymousAuth, submitUserSpot } from '../services/firebase';
import { detectCity } from '../services/geo';
import { Coordinate, SpotType } from '../types';
import { CloseButton, COLORS } from './ui';

interface Props {
  /** Where the spot is; null keeps the form closed */
  coordinate: Coordinate | null;
  onClose: () => void;
}

const SPOT_TYPES: SpotType[] = ['street', 'lot', 'garage'];

export const AddSpotModal: React.FC<Props> = ({ coordinate, onClose }) => {
  const toast = useToast();
  const [selectedType, setSelectedType] = useState<SpotType>('street');
  const [restrictions, setRestrictions] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);

  const close = () => {
    setFailed(false);
    onClose();
  };

  const submit = async () => {
    if (!coordinate) return;
    setSubmitting(true);
    setFailed(false);
    try {
      const user = await ensureAnonymousAuth();
      await submitUserSpot({
        submittedBy: user.uid,
        lat: coordinate.latitude,
        lng: coordinate.longitude,
        type: selectedType,
        notes: notes.trim(),
        timeRestrictions: restrictions.trim() || null,
        city: detectCity(coordinate.latitude, coordinate.longitude),
      });
      setRestrictions('');
      setNotes('');
      setSelectedType('street');
      close();
      toast({ title: t('addSpot.submitted'), detail: t('addSpot.submittedMessage') });
    } catch (err) {
      console.warn('Spot not submitted:', err);
      setFailed(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={coordinate !== null}
      animationType="slide"
      transparent
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={close} accessible={false} />

        <View style={styles.sheet}>
          <View style={styles.handle} />

          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.headerRow}>
              <View style={styles.flex}>
                <Text style={styles.title}>{t('addSpot.title')}</Text>
                <Text style={styles.subtitle}>{t('addSpot.subtitle')}</Text>
              </View>
              <CloseButton onPress={close} />
            </View>

            {coordinate && (
              <View style={styles.coordRow}>
                <Ionicons name="location-outline" size={14} color="#AAA" />
                <Text style={styles.coordText}>
                  {coordinate.latitude.toFixed(5)}, {coordinate.longitude.toFixed(5)}
                </Text>
              </View>
            )}

            {/* Type selector */}
            <Text style={styles.fieldLabel}>{t('addSpot.type')}</Text>
            <View style={styles.typeRow}>
              {SPOT_TYPES.map(type => (
                <TouchableOpacity
                  key={type}
                  style={[styles.typeChip, selectedType === type && styles.typeChipSelected]}
                  onPress={() => setSelectedType(type)}
                  activeOpacity={0.8}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selectedType === type }}
                >
                  <Text style={[styles.typeChipText, selectedType === type && styles.typeChipTextSelected]}>
                    {t(`addSpot.${type}`)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Restrictions */}
            <Text style={styles.fieldLabel}>{t('addSpot.restrictions')}</Text>
            <TextInput
              style={styles.textInput}
              placeholder={t('addSpot.restrictionsPlaceholder')}
              placeholderTextColor="#888"
              value={restrictions}
              onChangeText={setRestrictions}
              maxLength={100}
              accessibilityLabel={t('addSpot.restrictions')}
              returnKeyType="next"
            />

            {/* Notes */}
            <Text style={styles.fieldLabel}>{t('addSpot.notes')}</Text>
            <TextInput
              style={[styles.textInput, styles.textArea]}
              placeholder={t('addSpot.notesPlaceholder')}
              placeholderTextColor="#888"
              value={notes}
              onChangeText={setNotes}
              maxLength={300}
              accessibilityLabel={t('addSpot.notes')}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
            />

            {failed && <Text style={styles.error}>{t('errors.submitFailed')} · {t('errors.tryAgain')}</Text>}
            <TouchableOpacity
              style={[styles.submitBtn, submitting && styles.submitBtnDisabled]}
              onPress={() => void submit()}
              disabled={submitting || !coordinate}
              activeOpacity={0.8}
            >
              {submitting
                ? <ActivityIndicator color="#fff" size="small" />
                : <Ionicons name="add-circle-outline" size={20} color="#fff" />
              }
              <Text style={styles.submitBtnText}>
                {submitting ? t('addSpot.submitting') : t('actions.submit')}
              </Text>
            </TouchableOpacity>

            <View style={{ height: 20 }} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  sheet: {
    backgroundColor: '#1A1A1A',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingBottom: 40,
    maxHeight: '85%',
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#333',
    alignSelf: 'center',
    marginVertical: 16,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#fff',
  },
  subtitle: {
    fontSize: 13,
    color: '#AAA',
    marginTop: 2,
  },
  coordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 16,
  },
  coordText: {
    color: COLORS.textDim,
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  fieldLabel: {
    color: '#AAA',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
    marginTop: 4,
  },
  typeRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  typeChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#222',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#333',
  },
  typeChipSelected: {
    backgroundColor: 'rgba(0,200,83,0.15)',
    borderColor: '#00C853',
  },
  typeChipText: {
    color: '#AAA',
    fontWeight: '600',
    fontSize: 13,
  },
  typeChipTextSelected: {
    color: '#00C853',
  },
  textInput: {
    backgroundColor: '#111',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#333',
    color: '#fff',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    marginBottom: 16,
  },
  textArea: {
    height: 80,
    paddingTop: 12,
  },
  error: {
    color: COLORS.danger,
    fontSize: 13,
    marginBottom: 8,
  },
  submitBtn: {
    backgroundColor: '#00C853',
    borderRadius: 14,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
  },
  submitBtnDisabled: {
    opacity: 0.6,
  },
  submitBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
});
