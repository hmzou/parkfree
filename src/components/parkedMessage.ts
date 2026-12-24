import { Linking } from 'react-native';
import { t } from '../i18n';
import type { ToastMessage } from '../contexts/ToastContext';
import { openExactAlarmSettings } from '../services/native';
import type { ReminderResult } from '../services/notifications';

/** What to say after "I parked here": the place, and whether a reminder will really come. */
export function parkedMessage(place: string, hasLimit: boolean, reminders: ReminderResult): ToastMessage {
  const title = t('session.started', { place });
  if (!hasLimit) return { title, detail: t('session.startedNoLimit') };
  switch (reminders) {
    case 'scheduled':
      return { title, detail: t('reminders.set') };
    case 'late':
      return {
        title, detail: t('reminders.late'), tone: 'warn',
        action: { label: t('reminders.allowAlarms'), onPress: openExactAlarmSettings },
      };
    case 'denied':
      return {
        title, detail: t('reminders.denied'), tone: 'warn',
        action: { label: t('common.openSettings'), onPress: () => { void Linking.openSettings(); } },
      };
    case 'unavailable':
      return { title, detail: t('reminders.web') };
    case 'failed':
      return { title, detail: t('reminders.failed'), tone: 'warn' };
    default:
      return { title };
  }
}
