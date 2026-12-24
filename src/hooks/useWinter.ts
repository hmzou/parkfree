import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { BanNotice, fetchBanNotices } from '../services/ottawaBan';
import { isGatineauWinter, isOttawaBanSeason, RuleContext } from '../services/cityRules';
import { fetchSnowForecast, SnowDay, winterRuleContext, winterStatus, WinterStatus } from '../services/winter';

const NOTICES_EVERY_MS = 15 * 60_000;
const FORECAST_EVERY_MS = 60 * 60_000;
/** Without an answer, ask again soon: a phone often starts with no signal, and a ban means a tow. */
const RETRY_MS = 60_000;
/** After this long without an answer, an old "no ban" is no longer worth trusting. */
const NOTICES_EXPIRE_MS = 2 * 60 * 60_000;

interface Reading<T> { value: T; readAt: number }

// Shared by every screen, so opening one doesn't ask the City again
let notices: Reading<BanNotice[]> | null = null;
let forecast: Reading<SnowDay[]> | null = null;
let updating: Promise<void> | null = null;

const isStale = (reading: Reading<unknown> | null, ms: number) => !reading || Date.now() - reading.readAt > ms;
const untilNextCheck = () => Math.max(RETRY_MS, notices ? notices.readAt + NOTICES_EVERY_MS - Date.now() : 0);

function update(): Promise<void> {
  updating ??= Promise.all([
    isStale(notices, NOTICES_EVERY_MS - 30_000)
      ? fetchBanNotices()
        .then(value => { notices = { value, readAt: Date.now() }; })
        .catch(err => console.warn('City ban notices unavailable:', err))
      : null,
    isStale(forecast, FORECAST_EVERY_MS)
      ? fetchSnowForecast()
        .then(value => { forecast = { value, readAt: Date.now() }; })
        .catch(err => console.warn('Snow forecast unavailable:', err))
      : null,
  ]).then(() => { updating = null; });
  return updating;
}

export interface Winter {
  status: WinterStatus;
  /** For parkingRules.ts. Keeps its identity until something in it changes. */
  context: RuleContext;
  /** The first answer (or failure) is in */
  checked: boolean;
}

/** Winter parking bans in force or coming, re-read while the season lasts. */
export function useWinter(now: Date): Winter {
  const [checks, setChecks] = useState(0);
  const inSeason = isOttawaBanSeason(now) || isGatineauWinter(now);

  useEffect(() => {
    if (!inSeason) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      void update().then(() => {
        if (cancelled) return;
        setChecks(n => n + 1);
        clearTimeout(timer);
        timer = setTimeout(check, untilNextCheck());
      });
    };
    check();
    const appState = AppState.addEventListener('change', state => { if (state === 'active') check(); });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      appState.remove();
    };
  }, [inSeason]);

  const status = useMemo(
    () => winterStatus(
      now,
      forecast?.value ?? [],
      // Out of season there is nothing to ask about
      !inSeason ? [] : isStale(notices, NOTICES_EXPIRE_MS) ? null : notices!.value,
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `checks` says the readings changed
    [now, inSeason, checks],
  );

  const { ottawaBanLikely, ottawaBan } = winterRuleContext(status);
  const start = ottawaBan?.start.getTime();
  const end = ottawaBan?.end?.getTime();
  const known = ottawaBan !== undefined;
  const context = useMemo((): RuleContext => ({
    ottawaBanLikely,
    ottawaBan: !known ? undefined
      : start === undefined ? null : { start: new Date(start), end: end === undefined ? null : new Date(end) },
  }), [ottawaBanLikely, known, start, end]);

  return { status, context, checked: !inSeason || checks > 0 };
}
