import { fetchJson } from './http';
import { BanNotice, BanStatus, banStatus } from './ottawaBan';
import { isGatineauWinter, isOttawaBanSeason, RuleContext } from './parkingRules';

/**
 * Winter parking: Ottawa's declared bans (see ottawaBan.ts), plus the snowfall
 * forecast they are based on (Ottawa calls one at 7 cm or more). Open-Meteo is
 * free without a key for non-commercial use, up to 10k calls/day.
 */
const FORECAST_URL =
  'https://api.open-meteo.com/v1/forecast?latitude=45.42&longitude=-75.69' +
  '&daily=snowfall_sum&timezone=America%2FToronto&forecast_days=3';
const FORECAST_TIMEOUT_MS = 12_000;
export const OTTAWA_BAN_SNOW_CM = 7;

export const OTTAWA_WINTER_PARKING_URL =
  'https://ottawa.ca/en/parking-roads-and-travel/parking/winter-parking/winter-weather-parking-bans';
export const GATINEAU_WINTER_PARKING_URL = 'https://www.gatineau.ca/stationnementhivernal';

export interface SnowDay {
  /** YYYY-MM-DD in Eastern time */
  date: string;
  snowCm: number;
}

export interface WinterStatus {
  ottawaSeason: boolean;
  gatineauSeason: boolean;
  /** First forecast day with enough snow for Ottawa to call a ban. */
  heavySnow: SnowDay | null;
  /** Null when the City's notices couldn't be read, so nobody knows. */
  ban: BanStatus | null;
}

export async function fetchSnowForecast(): Promise<SnowDay[]> {
  const json = await fetchJson(FORECAST_URL, FORECAST_TIMEOUT_MS) as {
    daily?: { time?: string[]; snowfall_sum?: (number | null)[] };
  } | null;
  const snow = json?.daily?.snowfall_sum ?? [];
  return (json?.daily?.time ?? []).map((date, i) => ({ date, snowCm: snow[i] ?? 0 }));
}

export function dateKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function winterStatus(now: Date, forecast: SnowDay[], notices: BanNotice[] | null): WinterStatus {
  const ottawaSeason = isOttawaBanSeason(now);
  const today = dateKey(now);
  return {
    ottawaSeason,
    gatineauSeason: isGatineauWinter(now),
    heavySnow: ottawaSeason
      // A forecast read yesterday still lists yesterday's snow
      ? forecast.find(day => day.date >= today && day.snowCm >= OTTAWA_BAN_SNOW_CM) ?? null
      : null,
    ban: notices && banStatus(notices, now),
  };
}

/** What the parking rules need to know about the weather. */
export function winterRuleContext(status: WinterStatus): RuleContext {
  const { ban } = status;
  return {
    ottawaBanLikely: status.heavySnow !== null,
    ottawaBan: ban === null
      ? undefined
      : ban.state === 'none' || !ban.start ? null : { start: ban.start, end: ban.end },
  };
}
