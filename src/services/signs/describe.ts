import { t } from '../../i18n';
import { formatClock, formatDate, formatDays, formatDuration, joinList } from '../../i18n/time';
import type { Doubt } from './parse';
import type { SignPlate, SignTimes } from './plate';

/** What a plate says, in plain words and the app's language. */

const describeHours = ({ hours }: SignTimes) => joinList(hours.map(([start, end]) => t('sign.fromTo', { from: formatClock(start), to: formatClock(end) })));

function describeTimes({ days, hours }: SignTimes): string {
  const ranges = describeHours({ days, hours });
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

/** What could be read of a plate that leaves a question. With hours or days nobody could make out, "at all times" and "every day" would be guesses. */
export function readDetails(plate: SignPlate, doubts: Doubt[]): string[] {
  const always = t('sign.always');
  const times = plate.times.filter(({ days, hours }) => days.length < 7 || hours.length > 0);
  const lines = plateDetails({ ...plate, times }).filter(line => line !== always || !doubts.some(doubt => doubt !== 'words'));
  if (!doubts.includes('days')) return lines;
  return lines.map(line => {
    const daily = times.find(time => time.days.length === 7 && describeTimes(time) === line);
    return daily ? describeHours(daily) : line;
  });
}

/** One line per plate: "No parking · Mon to Fri, 7:00 a.m. to 9:00 a.m." */
export function describePlate(plate: SignPlate): string {
  return [plateTitle(plate), ...plateDetails(plate)].join(' · ');
}
