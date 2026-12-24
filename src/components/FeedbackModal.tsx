import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Constants from 'expo-constants';
import { useLocale } from '../contexts/LocaleContext';
import { useToast } from '../contexts/ToastContext';
import { t } from '../i18n';
import { FEEDBACK_MAX_LENGTH, FeedbackKind, submitFeedback } from '../services/firebase';
import { Button, Chip, CloseButton, COLORS } from './ui';

const KINDS: FeedbackKind[] = ['idea', 'problem', 'other'];

/** Write to the makers of the app. A message that couldn't be sent stays in the form. */
export const FeedbackModal: React.FC<{ visible: boolean; onClose: () => void }> = ({ visible, onClose }) => {
  const toast = useToast();
  const { locale } = useLocale();
  const [kind, setKind] = useState<FeedbackKind>('idea');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  const close = () => {
    setFailed(false);
    onClose();
  };

  const send = async () => {
    setSending(true);
    setFailed(false);
    try {
      await submitFeedback({
        kind,
        message: message.trim(),
        appVersion: Constants.expoConfig?.version ?? '',
        platform: Platform.OS,
        locale,
      });
      setMessage('');
      setKind('idea');
      close();
      toast({ title: t('feedback.sent'), detail: t('feedback.sentDetail') });
    } catch (err) {
      console.warn('Feedback not sent:', err);
      setFailed(true);
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={close} accessible={false} />
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <View style={styles.header}>
              <Text style={styles.title} accessibilityRole="header">{t('feedback.title')}</Text>
              <CloseButton onPress={close} />
            </View>

            <Text style={styles.label}>{t('feedback.kind')}</Text>
            <View style={styles.kinds}>
              {KINDS.map(option => (
                <Chip
                  key={option}
                  label={t(`feedback.${option}`)}
                  selected={option === kind}
                  onPress={() => setKind(option)}
                />
              ))}
            </View>

            <Text style={styles.label}>{t('feedback.message')}</Text>
            <TextInput
              style={styles.input}
              placeholder={t('feedback.placeholder')}
              placeholderTextColor="#888"
              value={message}
              onChangeText={setMessage}
              maxLength={FEEDBACK_MAX_LENGTH}
              accessibilityLabel={t('feedback.message')}
              multiline
              textAlignVertical="top"
            />
            <Text style={styles.hint}>{t('feedback.private')}</Text>

            {failed && <Text style={styles.error}>{t('feedback.failed')} · {t('errors.tryAgain')}</Text>}
            <Button
              label={sending ? t('feedback.sending') : t('feedback.send')}
              icon="send"
              kind="solid"
              onPress={() => void send()}
              disabled={sending || !message.trim()}
            />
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
  },
  kinds: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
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
