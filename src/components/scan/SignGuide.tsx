import React, { useState } from 'react';
import { FlatList, Linking, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getLocale, t } from '../../i18n';
import { OFFICIAL_SIGNS, OfficialSign, Province } from '../../services/signs/catalogue';
import { SignDrawing } from '../SignDrawing';
import { cardStyles, Chip, CloseButton, COLORS } from '../ui';

const Row: React.FC<{ sign: OfficialSign }> = ({ sign }) => {
  const locale = getLocale() === 'fr' ? 'fr' : 'en';
  return (
    <TouchableOpacity style={styles.sign} onPress={() => void Linking.openURL(sign.link)} activeOpacity={0.8} accessibilityRole="link">
      <SignDrawing sign={sign.example} />
      <View style={cardStyles.grow}>
        <Text style={styles.name}>{sign.name[locale]}</Text>
        <Text style={styles.meaning}>{sign.meaning[locale]}</Text>
        <Text style={cardStyles.subtitle}>{sign.code}</Text>
      </View>
    </TouchableOpacity>
  );
};

interface Props {
  visible: boolean;
  /** Where the driver is, or the province their sign looks like */
  province: Province;
  onClose: () => void;
}

/** The two provinces' official parking signs, explained. */
export const SignGuide: React.FC<Props> = ({ visible, province, onClose }) => {
  const insets = useSafeAreaInsets();
  const [chosen, setChosen] = useState<Province | null>(null);
  const shown = chosen ?? province;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
        <View style={styles.header}>
          <Text style={[cardStyles.title, cardStyles.grow]} accessibilityRole="header">{t('scan.guide.title')}</Text>
          <CloseButton onPress={onClose} />
        </View>
        <View style={cardStyles.row}>
          <Chip label={t('scan.guide.ontario')} selected={shown === 'ON'} onPress={() => setChosen('ON')} />
          <Chip label={t('scan.guide.quebec')} selected={shown === 'QC'} onPress={() => setChosen('QC')} />
        </View>
        <FlatList
          data={OFFICIAL_SIGNS.filter(sign => sign.province === shown)}
          keyExtractor={sign => sign.code}
          renderItem={({ item }) => <Row sign={item} />}
          contentContainerStyle={{ gap: 14, paddingVertical: 8, paddingBottom: insets.bottom + 24 }}
          ListFooterComponent={<Text style={cardStyles.subtitle}>{t(`scan.guide.source${shown}`)}</Text>}
        />
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.background,
    paddingHorizontal: 16,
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
  sign: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  name: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '700',
  },
  meaning: {
    color: COLORS.textSoft,
    fontSize: 14,
    lineHeight: 19,
    marginTop: 2,
  },
});
