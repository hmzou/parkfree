import React from 'react';
import { Linking } from 'react-native';
import { t } from '../i18n';
import { formatWhen } from '../i18n/time';
import { dateKey, GATINEAU_WINTER_PARKING_URL, OTTAWA_WINTER_PARKING_URL, WinterStatus } from '../services/winter';
import { Banner } from './Banner';

interface Props {
  status: WinterStatus;
  /** False until the City's notices have been asked for once */
  checked: boolean;
  /** Each city's rules only matter when the user is looking at that city */
  nearGatineau: boolean;
  now: Date;
}

function dayLabel(date: string, now: Date): string {
  if (date === dateKey(now)) return t('winter.today');
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (date === dateKey(tomorrow)) return t('winter.tomorrow');
  return new Date(`${date}T12:00:00`).toLocaleDateString(t('common.dateLocale'), { weekday: 'long' });
}

/** A declared ban first, then what could become one. */
export const WinterBanner: React.FC<Props> = ({ status, checked, nearGatineau, now }) => {
  const open = (url: string) => () => { void Linking.openURL(url); };

  if (nearGatineau) {
    return status.gatineauSeason ? (
      <Banner
        icon="snow"
        text={t('winter.gatineauSeason')}
        actionLabel={t('winter.officialInfo')}
        onPress={open(GATINEAU_WINTER_PARKING_URL)}
      />
    ) : null;
  }

  const { ban, heavySnow, ottawaSeason } = status;
  if (ban && ban.state !== 'none') {
    const time = ban.end ? formatWhen(ban.end, now) : '';
    const text = ban.state === 'scheduled' ? t('winter.banSoon', { time: formatWhen(ban.start!, now) })
      : ban.state === 'overdue' ? t('winter.banOverdue', { time })
        : ban.end ? t('winter.banActive', { time }) : t('winter.banActiveNoEnd');
    return (
      <Banner
        icon="snow"
        tone={ban.state === 'scheduled' ? 'warn' : 'danger'}
        text={text}
        actionLabel={t('winter.cityNotice')}
        onPress={open(ban.url ?? OTTAWA_WINTER_PARKING_URL)}
      />
    );
  }
  if (heavySnow) {
    return (
      <Banner
        icon="snow"
        tone="warn"
        text={t('winter.snowWarning', { cm: Math.round(heavySnow.snowCm), day: dayLabel(heavySnow.date, now) })}
        actionLabel={t('winter.officialInfo')}
        onPress={open(OTTAWA_WINTER_PARKING_URL)}
      />
    );
  }
  if (ottawaSeason && checked && !ban) {
    return (
      <Banner
        icon="cloud-offline"
        text={t('winter.noNotices')}
        actionLabel={t('winter.officialInfo')}
        onPress={open(OTTAWA_WINTER_PARKING_URL)}
      />
    );
  }
  return null;
};
