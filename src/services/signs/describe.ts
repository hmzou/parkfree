import { t } from '../../i18n';
import { formatClock, formatDate, formatDays, formatDuration, joinList } from '../../i18n/time';
import type { SignPlate, SignTimes } from './plate';

/** What a plate says, in plain words and the app's language. */

function describeTimes({ days, hours }: SignTimes): string {
  const ranges = joinList(hours.map(([start, end]) => t('sign.fromTo', { from: formatClock(start), to: formatClock(end) })));
  if (!ranges) return formatDays(days);
  return days.length === 7 ? t('sign.everyDayAt', { hours: ranges }) : `${formatDays(days)}, ${ranges}`;
}

export function plateTitle({ action, limit, paid }: SignPlate): string {
  if (action !== 'parking') return t(`sign.action.${action}`);
  const duration = limit === null ? null : formatDuration(limit);
  if (paid) return duration ? t('sign.action.paidLimit', { limit: duration }) : t('sign.action.paid');
  return duration ? t('sign.action.limit', { limit: duration }) : t('sign.action.parking');
}

export function plateDetails(plate: SignPlate): string[] {
  const { times, season, schoolDays, except, tow, action } = plate;
  const lines = times.map(describeTimes);
  if (season) lines.push(t('sign.season', { from: formatDate(season[0]), to: formatDate(season[1]) }));
  if (schoolDays) lines.push(t('sign.schoolDays'));
  if (lines.length === 0) lines.push(t('sign.always'));
  for (const group of except) lines.push(t(action === 'parking' ? `sign.noLimitFor.${group}` : `sign.except.${group}`));
  if (tow) lines.push(t('sign.tow'));
  return lines;
}

/** One line per plate: "No parking · Mon to Fri, 7:00 a.m. to 9:00 a.m." */
export function describePlate(plate: SignPlate): string {
  return [plateTitle(plate), ...plateDetails(plate)].join(' · ');
}
