import React, { useState } from 'react';
import { Modal, Platform, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../i18n';
import { ParkingSession } from '../types';
import { integrityText, recordLines, recordText } from '../services/parkingRecord';
import { Button, CloseButton, COLORS } from './ui';

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
}

/**
 * Share on phones; on the web, use the browser's share sheet when there is one,
 * otherwise open a printable page (which can be saved as PDF).
 */
async function shareRecord(text: string): Promise<'shared' | 'printed' | 'failed'> {
  if (Platform.OS !== 'web') {
    await Share.share({ title: t('record.title'), message: text });
    return 'shared';
  }
  const nav = globalThis.navigator as Navigator | undefined;
  if (nav?.share) {
    try {
      await nav.share({ title: t('record.title'), text });
      return 'shared';
    } catch {
      // Cancelled or not allowed: fall through to the printable page
    }
  }
  const win = globalThis.open?.('', '_blank');
  if (!win) return 'failed';
  win.document.write(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(t('record.title'))}</title>`
    + '<style>body{font:15px/1.5 -apple-system,Segoe UI,sans-serif;max-width:640px;margin:2rem auto;padding:0 1rem}'
    + 'pre{white-space:pre-wrap;font:inherit}</style></head><body>'
    + `<pre>${escapeHtml(text)}</pre></body></html>`,
  );
  win.document.close();
  win.focus();
  win.print();
  return 'printed';
}

interface Props {
  session: ParkingSession | null;
  phoneEnds?: Record<string, string>;
  onClose: () => void;
}

/** A session's parking record: what to show a by-law officer or attach to a dispute. */
export const ParkingRecordModal: React.FC<Props> = ({ session, phoneEnds, onClose }) => {
  const insets = useSafeAreaInsets();
  const [failed, setFailed] = useState(false);
  if (!session) return null;

  const share = async () => {
    const result = await shareRecord(recordText(session, phoneEnds)).catch(() => 'failed' as const);
    setFailed(result === 'failed');
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} transparent>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.header}>
            <Ionicons name="document-text-outline" size={22} color={COLORS.accent} />
            <Text style={styles.title}>{t('record.title')}</Text>
            <CloseButton onPress={onClose} />
          </View>
          <Text style={styles.intro}>{t('record.intro')}</Text>

          <ScrollView style={styles.body} contentContainerStyle={{ gap: 10 }}>
            {recordLines(session, phoneEnds).map(line => (
              <View key={line.label}>
                <Text style={styles.label}>{line.label}</Text>
                <Text style={styles.value} selectable>{line.value}</Text>
              </View>
            ))}
            {!session.record && <Text style={styles.note}>{t('record.noSnapshot')}</Text>}
            <Text style={styles.note}>{integrityText(session, phoneEnds)}</Text>
            <Text style={styles.note}>{t('record.disclaimer')}</Text>
          </ScrollView>

          <Button label={t('record.share')} icon="share-outline" kind="solid" onPress={() => void share()} />
          {failed && <Text style={styles.failed}>{t('record.shareFailed')}</Text>}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#141414',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '88%',
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    color: '#fff',
    fontSize: 19,
    fontWeight: '800',
    flex: 1,
  },
  intro: {
    color: '#AAA',
    fontSize: 13,
  },
  body: {
    flexGrow: 0,
  },
  label: {
    color: COLORS.textDim,
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  value: {
    color: '#EEE',
    fontSize: 15,
  },
  note: {
    color: COLORS.textDim,
    fontSize: 12,
    marginTop: 4,
  },
  failed: {
    color: COLORS.danger,
    fontSize: 13,
    textAlign: 'center',
  },
});
