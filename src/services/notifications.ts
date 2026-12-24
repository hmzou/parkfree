import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { t } from '../i18n';
import type { ParkingSession } from '../types';
import { canScheduleExactAlarms } from './native';
import { planReminders, REMINDER_IDS } from './reminders';

/**
 * Parking reminders. They are scheduled with the phone itself, so they arrive
 * without a connection and with the app closed.
 */

const CHANNEL_ID = 'parking';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/**
 * `late`: Android may deliver the reminders late until the user allows exact
 * alarms. `denied`: notifications are off. `none`: nothing left to remind about.
 */
export type ReminderResult = 'scheduled' | 'late' | 'denied' | 'unavailable' | 'failed' | 'none';

async function hasPermission(ask: boolean): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || !ask || !current.canAskAgain) return current.granted;
  return (await Notifications.requestPermissionsAsync()).granted;
}

interface ReminderOptions {
  warnMinutes: number;
  /** Whether the phone may show its permission question now */
  ask: boolean;
}

async function schedule(session: ParkingSession, { warnMinutes, ask }: ReminderOptions): Promise<ReminderResult> {
  if (Platform.OS === 'android') {
    // Android 13+ only shows its permission question once a channel exists
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: t('reminders.channel'),
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 400, 200, 400],
    });
  }
  if (!await hasPermission(ask)) return 'denied';

  const planned = planReminders(session, warnMinutes, new Date());
  for (const id of REMINDER_IDS) {
    const reminder = planned.find(r => r.id === id);
    if (!reminder) {
      await Notifications.cancelScheduledNotificationAsync(id);
      continue;
    }
    // Reusing the identifier replaces the earlier reminder
    await Notifications.scheduleNotificationAsync({
      identifier: id,
      content: { title: reminder.title, body: reminder.body, sound: true, data: { sessionId: session.id } },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: reminder.at,
        channelId: CHANNEL_ID,
      },
    });
  }
  if (planned.length === 0) return 'none';
  return canScheduleExactAlarms() ? 'scheduled' : 'late';
}

/** One change at a time, so leaving can't be overtaken by a reminder still being set. */
let queue: Promise<unknown> = Promise.resolve();

function inOrder<T>(job: () => Promise<T>): Promise<T> {
  const result = queue.then(job);
  queue = result.catch(() => null);
  return result;
}

/** Sets this session's reminders, replacing earlier ones. Never throws. */
export function setReminders(session: ParkingSession, options: ReminderOptions): Promise<ReminderResult> {
  if (Platform.OS === 'web') return Promise.resolve('unavailable');
  return inOrder(() => schedule(session, options)).catch(err => {
    console.warn('Could not set the parking reminders:', err);
    return 'failed';
  });
}

/** Removes reminders that are waiting or already on the screen. Never throws. */
export function clearReminders(): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  return inOrder(async () => {
    await Notifications.cancelAllScheduledNotificationsAsync();
    await Notifications.dismissAllNotificationsAsync();
  }).catch(err => console.warn('Could not cancel the parking reminders:', err));
}
