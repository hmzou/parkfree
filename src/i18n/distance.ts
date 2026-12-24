import { t } from './index';

/** "350 m" or "1.4 km" ("1,4 km" in French) */
export function formatDistance(metres: number): string {
  const rounded = Math.max(10, Math.round(metres / 10) * 10);
  if (rounded < 1000) return `${rounded} m`;
  const km = (metres / 1000).toLocaleString(t('common.dateLocale'), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${km} km`;
}
