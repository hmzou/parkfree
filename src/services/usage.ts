import { doc, increment, setDoc } from 'firebase/firestore';
import { Platform } from 'react-native';
import type { RuleLevel } from './cityRules';
import { db, usesEmulator } from './firebase';
import { isTestDevice } from './native';
import { isCounting, setCounting } from './preferences';
import { readJson, writeJson } from './storage';
import { dateKey } from './winter';

/**
 * How much ParkFree is used, without knowing by whom. Each phone adds up what
 * happens on it and sends only the sums. Everybody's land in one document a day,
 * `stats/2026-12-30`: no name, nothing that stands for the phone, no place.
 * People can switch it off in Profile, and only the owner can read the totals.
 *
 * firestore.rules know every name below.
 */

const STORAGE_KEY = 'usage_v1';
/** Everything of half a minute goes out together: the free plan has a limit on writes */
const SEND_AFTER_MS = 30_000;
/** firestore.rules take no more at once. The rest follows. */
export const MOST_AT_ONCE = 200;

/** What the map or a sign answered */
const ANSWER: Record<RuleLevel, 'free' | 'paid' | 'banned' | 'unclear'> = {
  ok: 'free',
  limited: 'free',
  pay: 'paid',
  banned: 'banned',
  unclear: 'unclear',
};

type Sums = Record<string, number>;

interface Kept {
  /** The last day this phone was counted as open. Never sent. */
  lastDay: string | null;
  /** Not sent yet, by day */
  days: Record<string, Sums>;
}

let kept: Promise<Kept> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let sending = false;

function load(): Promise<Kept> {
  kept ??= readJson(STORAGE_KEY).then(saved => {
    const { lastDay = null, days = {} } = (saved ?? {}) as Partial<Kept>;
    return { lastDay, days };
  });
  return kept;
}

/**
 * People at Google and Apple open every new version before it comes out, and
 * nothing marks their phones. But their clocks don't run on Ottawa's time: five
 * hours behind UTC in winter, four in summer. The time zone itself is never sent.
 */
function isOnOttawaTime(): boolean {
  const year = new Date().getFullYear();
  const behind = (month: number) => new Date(year, month, 1).getTimezoneOffset() / 60;
  return behind(0) === 5 && behind(6) === 4;
}

/** Reviewers, Google's robots, simulators and a developer's own phone are no drivers. */
function isDriver(): boolean {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return false;
  return __DEV__ ? usesEmulator : !isTestDevice() && isOnOttawaTime();
}

/** The Monday of that week */
function weekOf(day: string): string {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return dateKey(date);
}

async function add(...names: string[]): Promise<void> {
  if (!isDriver() || !(await isCounting())) return;
  const state = await load();
  const sums = (state.days[dateKey(new Date())] ??= {});
  for (const name of names) sums[name] = (sums[name] ?? 0) + 1;
  void writeJson(STORAGE_KEY, state);
  sendSoon();
}

function sendSoon(): void {
  timer ??= setTimeout(() => void sendCounts(), SEND_AFTER_MS);
}

/** Sends what has added up. Without a connection it waits for one, and what happens meanwhile goes out next. */
export async function sendCounts(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  if (sending) return;
  sending = true;
  try {
    const state = await load();
    for (const day of Object.keys(state.days)) {
      const part = Object.entries(state.days[day]).map(([name, n]) => [name, Math.min(n, MOST_AT_ONCE)] as const);
      if (part.length === 0) continue;
      const sums = Object.fromEntries(part.map(([name, n]) => [name, increment(n)]));
      try {
        // As long as it takes. Giving up would count twice what does arrive in the end.
        await setDoc(doc(db, 'stats', day), { day, ...sums }, { merge: true });
      } catch (err) {
        // Only a definite no ends up here, such as a day in the future on a phone with a wrong clock
        console.warn('Counts refused:', err);
      }
      const left = state.days[day] ?? {};
      for (const [name, n] of part) if ((left[name] ?? 0) > n) left[name] -= n; else delete left[name];
      if (Object.keys(left).length === 0) delete state.days[day];
      await writeJson(STORAGE_KEY, state);
    }
    if (Object.keys(state.days).length > 0) sendSoon();
  } finally {
    sending = false;
  }
}

/** Once a day for each phone. Also says whether it is the first time this week, this month and ever. */
export async function countOpening(): Promise<void> {
  if (!isDriver() || !(await isCounting())) return;
  const state = await load();
  const today = dateKey(new Date());
  const before = state.lastDay;
  // Something may be left from the last time
  if (before === today) return sendSoon();
  state.lastDay = today;
  const names = ['day'];
  if (!before || weekOf(before) !== weekOf(today)) names.push('week');
  if (!before || before.slice(0, 7) !== today.slice(0, 7)) names.push('month');
  if (!before) names.push('first');
  await add(...names.map(name => `${name}_${Platform.OS}`));
}

/** Opening the same card again is not another street */
const opened = new Set<string>();

/** A street or a lot somebody looked up. `id` only tells them apart on this phone. */
export function countStreet(id: string, level: RuleLevel | undefined): void {
  if (opened.has(id)) return;
  opened.add(id);
  void add(`street_${ANSWER[level ?? 'unclear']}`);
}

/** A sign that was photographed */
export function countSign(level: RuleLevel | undefined): void {
  void add(`sign_${ANSWER[level ?? 'unclear']}`);
}

/** A car somebody parked or asked the app to remember */
export function countParked(level: RuleLevel | undefined): void {
  void add(`parked_${ANSWER[level ?? 'unclear']}`);
}

/** The switch in Profile. Off also forgets what wasn't sent yet. */
export async function allowCounting(on: boolean): Promise<void> {
  setCounting(on);
  if (on) return;
  const state = await load();
  state.days = {};
  await writeJson(STORAGE_KEY, state);
}
