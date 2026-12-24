import type { ParkingSession } from '../types';
import { t } from '../i18n';
import { sessionPlace } from '../i18n/places';
import { formatDuration, formatWhen } from '../i18n/time';

/** Which reminders a parked car gets, as plain data (notifications.ts schedules them). */

export type ReminderId = 'parking-soon' | 'parking-up' | 'parking-still';
export const REMINDER_IDS: ReminderId[] = ['parking-soon', 'parking-up', 'parking-still'];

export interface Reminder {
  id: ReminderId;
  at: Date;
  title: string;
  body: string;
}

/** With no limit to count down to, ask once whether the car is still there. */
const STILL_PARKED_MINUTES = 3 * 60;
const MINUTE = 60_000;

/** Ottawa by-law 2017-301 s. 16(3): moving a few metres doesn't restart the limit. */
function hasMoveAwayRule(session: ParkingSession): boolean {
  return session.spotType === 'street' && session.spotCity === 'Ottawa';
}

/**
 * Everything counts from when the car was parked, so planning again later (a
 * restart, another language) gives the same reminders and never one twice.
 */
export function planReminders(session: ParkingSession, warnMinutes: number, now: Date): Reminder[] {
  const place = sessionPlace(session);
  const { leaveBy, startTime } = session;
  if (!leaveBy) {
    const at = new Date(startTime.getTime() + STILL_PARKED_MINUTES * MINUTE);
    return at > now ? [{
      id: 'parking-still',
      at,
      title: t('reminders.stillTitle'),
      body: t('reminders.stillBody', { place, duration: formatDuration(STILL_PARKED_MINUTES) }),
    }] : [];
  }
  if (leaveBy <= now) return [];

  const stay = leaveBy.getTime() - startTime.getTime();
  const warn = warnMinutes * MINUTE;
  // Too short a stop for the usual warning: warn halfway
  const soon = new Date(leaveBy.getTime() - (warn < stay ? warn : stay / 2));
  const moveAway = hasMoveAwayRule(session) ? ` ${t('reminders.moveAway')}` : '';
  const reminders: Reminder[] = [
    {
      id: 'parking-soon',
      at: soon,
      title: t('reminders.soonTitle', { time: formatWhen(leaveBy, soon) }),
      body: t('reminders.soonBody', {
        place,
        duration: formatDuration(Math.max(1, Math.round((leaveBy.getTime() - soon.getTime()) / MINUTE))),
      }) + moveAway,
    },
    {
      id: 'parking-up',
      at: leaveBy,
      title: t('reminders.upTitle'),
      body: t('reminders.upBody', { place }) + moveAway,
    },
  ];
  return reminders.filter(reminder => reminder.at > now);
}
