import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '../i18n';
import { Button, COLORS } from './ui';

/** Stands outside every provider, so it can only use plain texts and views. */
export const ErrorScreen: React.FC<{ error: Error; onRetry: () => void }> = ({ error, onRetry }) => (
  <View style={styles.root}>
    <Ionicons name="warning-outline" size={48} color={COLORS.warn} />
    <Text style={styles.title}>{t('errors.crashTitle')}</Text>
    <Text style={styles.body}>{t('errors.crashBody')}</Text>
    <Button label={t('errors.retry')} icon="refresh" kind="solid" onPress={onRetry} />
    <Text style={styles.detail} selectable>{error.message}</Text>
  </View>
);

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 14,
  },
  title: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  body: {
    color: COLORS.textSoft,
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
  },
  detail: {
    color: COLORS.textDim,
    fontSize: 12,
    textAlign: 'center',
  },
});
