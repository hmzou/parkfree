/**
 * Ottawa's declared Winter Weather Parking Bans, read from the City's own
 * notices. The City has no data feed for bans, but it posts every declaration,
 * reminder and lifting on its verified Bluesky account, whose public API needs
 * no key.
 *
 * Bans run 19:00–7:00 (overnight) or 10:00–19:00 (daytime) and last "until the
 * City issues notice that it has been lifted", so a ban past its planned end
 * stays in force here until that notice, or until END_GRACE_MS has gone by.
 */
export interface BanNotice {
  kind: 'declared' | 'lifted';
  postedAt: Date;
  start: Date | null;
  /** Planned end. Null when the notice gives no hours. */
  end: Date | null;
  /** The notice itself named the start time */
  exactStart: boolean;
  url: string;
}

export type BanState = 'none' | 'scheduled' | 'active' | 'overdue';

export interface BanStatus {
  /** `overdue`: past the planned end with no word that it was lifted */
  state: BanState;
  start: Date | null;
  end: Date | null;
  postedAt: Date | null;
  url: string | null;
}

export const NO_BAN: BanStatus = { state: 'none', start: null, end: null, postedAt: null, url: null };

type NoticeLang = 'en' | 'fr';

/**
 * Bluesky handles are domain names, so only the City can post under these. Both
 * are read because either one may announce a ban first: on 2026-01-25 only the
 * French account gave a day's warning.
 */
const CITY_ACCOUNTS: Record<string, NoticeLang> = { 'en.ottawa.ca': 'en', 'fr.ottawa.ca': 'fr' };

function feedUrl(handle: string): string {
  return `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${handle}`
    + '&limit=20&filter=posts_no_replies';
}

const HOUR = 60 * 60 * 1000;
const END_GRACE_MS = 6 * HOUR;
/** A notice without hours only counts for as long as one ban can last. */
const NO_HOURS_MS = 12 * HOUR;
/** Bans are announced at most a day or two ahead; anything else was misread. */
const MAX_LEAD_MS = 72 * HOUR;
const MAX_LENGTH_MS = 48 * HOUR;

interface TimeToken {
  hour: number;
  minute: number;
  /** Introduced by a word like "until", as opposed to "at 7 pm" */
  isEnd: boolean;
}

interface Wording {
  mentions: RegExp;
  lifted: RegExp;
  notInEffect: RegExp;
  declared: RegExp;
  /** Words right before "ban" that make it an explanation: "when a ban is in effect" */
  hypothetical: RegExp;
  /** Month and day; `dayFirst` says which group is which */
  date: RegExp;
  dayFirst: boolean;
  months: string[];
  tomorrow: RegExp;
  today: RegExp;
  times: (text: string) => TimeToken[];
}

const EN_MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];
const FR_MONTHS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];

const WORDING: Record<NoticeLang, Wording> = {
  en: {
    mentions: /parking ban/,
    lifted: /\bban\b[^.!]{0,40}\b(lifted|no longer in effect)\b/,
    notInEffect: /\bnot (currently )?in effect\b|\bno\b[^.!]{0,40}\bban/,
    declared: /\bban\b[^.!]{0,30}\b(will be|is|are|goes|comes) (now )?(in|into) effect\b/g,
    hypothetical: /\b(when|whenever|if|whether|once|while)\s+(an?\s+|the\s+|any\s+)?(winter\s+)?(weather\s+)?(parking\s+)?$/,
    date: new RegExp(`\\b(${EN_MONTHS.join('|')})\\s+(\\d{1,2})\\b`),
    dayFirst: false,
    months: EN_MONTHS,
    tomorrow: /\btomorrow\b/,
    today: /\b(today|tonight)\b/,
    times: text => [...text.matchAll(/(until|to|and|-|–)?\s*\b(\d{1,2})(?::(\d{2}))?\s*(a|p)\.?m\b\.?/g)].map(m => ({
      hour: (Number(m[2]) % 12) + (m[4] === 'p' ? 12 : 0),
      minute: Number(m[3] ?? 0),
      isEnd: m[1] !== undefined,
    })),
  },
  fr: {
    mentions: /interdiction[^.!]{0,30}\bstationne/,
    lifted: /\binterdiction\b[^.!]{0,60}(\blevée\b|n'est plus en vigueur)/,
    notInEffect: /\baucune interdiction\b|n'est pas en vigueur/,
    declared: /\binterdiction\b[^.!]{0,40}\b(sera|est|entre|entrera) en vigueur\b/g,
    hypothetical: /(\bquand\s+|\bsi\s+|\blorsqu['e]\s*|\bpendant qu['e]\s*|\bdès qu['e]\s*)(une\s+|l'|cette\s+)?$/,
    date: new RegExp(`\\b(\\d{1,2})(?:er)?\\s+(${FR_MONTHS.join('|')})`),
    dayFirst: true,
    months: FR_MONTHS,
    tomorrow: /\bdemain\b/,
    today: /aujourd'hui|\bauj\b|ce soir|cette nuit/,
    times: text => [...text.matchAll(/(jusqu'à|à|et|-|–)?\s*\b(\d{1,2})\s*h\b(?:\s*(\d{2})\b)?/g)].map(m => ({
      hour: Number(m[2]) % 24,
      minute: Number(m[3] ?? 0),
      isEnd: m[1] !== undefined,
    })),
  },
};

function readDay(text: string, postedAt: Date, words: Wording): Date {
  const day = new Date(postedAt);
  day.setHours(0, 0, 0, 0);
  const named = words.date.exec(text);
  if (named) {
    const [dayText, monthText] = words.dayFirst ? [named[1], named[2]] : [named[2], named[1]];
    const date = new Date(day.getFullYear(), words.months.indexOf(monthText), Number(dayText));
    // A notice posted on December 31 about January 1
    if (day.getTime() - date.getTime() > 180 * 24 * HOUR) date.setFullYear(date.getFullYear() + 1);
    return date;
  }
  if (words.tomorrow.test(text) && !words.today.test(text)) day.setDate(day.getDate() + 1);
  return day;
}

function at(day: Date, time: TimeToken): Date {
  const d = new Date(day);
  d.setHours(time.hour, time.minute, 0, 0);
  return d;
}

/** Reads one City post. Null when it isn't declaring or lifting a parking ban. */
export function parseBanNotice(
  rawText: string,
  postedAt: Date,
  url: string,
  lang: NoticeLang = 'en',
): BanNotice | null {
  const words = WORDING[lang];
  const text = rawText.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
  if (!words.mentions.test(text)) return null;
  const base = { postedAt, url, start: null, end: null, exactStart: false };
  if (words.lifted.test(text)) return { ...base, kind: 'lifted' };
  if (words.notInEffect.test(text)) return null;
  const declared = [...text.matchAll(words.declared)]
    .find(match => !words.hypothetical.test(text.slice(0, match.index)));
  if (!declared) return null;

  // Dates and hours follow the declaration; anything before it is about the weather
  const rest = text.slice(declared.index);
  const day = readDay(rest, postedAt, words);
  const times = words.times(rest);
  const unknownHours: BanNotice = { ...base, kind: 'declared', start: postedAt };
  if (times.length === 0) return unknownHours;

  let start: Date;
  let end: Date;
  let exactStart = true;
  if (times.length === 1 && times[0].isEnd) {
    // "in effect today until 7 pm"
    start = new Date(postedAt);
    end = at(day, times[0]);
    exactStart = false;
  } else {
    start = at(day, times[0]);
    end = times.length > 1
      ? at(day, times[1])
      // "in effect tonight at 7 pm": the two shapes the City uses
      : at(day, times[0].hour >= 17 ? { hour: 7, minute: 0, isEnd: true } : { hour: 19, minute: 0, isEnd: true });
  }
  if (end <= start) end.setDate(end.getDate() + 1);
  if (end.getTime() - start.getTime() > MAX_LENGTH_MS || start.getTime() - postedAt.getTime() > MAX_LEAD_MS) {
    return unknownHours;
  }
  return { ...base, kind: 'declared', start, end, exactStart };
}

/** Where things stand now, given the City's recent notices in any order. */
export function banStatus(notices: BanNotice[], now: Date): BanStatus {
  let current: BanNotice | null = null;
  const byTime = [...notices].sort((a, b) => a.postedAt.getTime() - b.postedAt.getTime());
  for (const notice of byTime) {
    if (notice.postedAt > now) continue;
    if (notice.kind === 'lifted') {
      current = null;
      continue;
    }
    // A reminder about the same ban keeps the announced start time
    const reminder: boolean = !!current?.end && !notice.exactStart
      && (notice.end === null || notice.end.getTime() === current.end.getTime());
    current = reminder && current ? { ...notice, start: current.start, end: current.end } : notice;
  }
  if (!current?.start) return NO_BAN;

  const { start, end, postedAt, url } = current;
  const status = (state: BanState): BanStatus => ({ state, start, end, postedAt, url });
  if (now < start) return status('scheduled');
  if (!end) return now.getTime() - start.getTime() < NO_HOURS_MS ? status('active') : NO_BAN;
  if (now < end) return status('active');
  return now.getTime() - end.getTime() < END_GRACE_MS ? status('overdue') : NO_BAN;
}

interface FeedItem {
  /** Set on reposts, which may be other people's words */
  reason?: unknown;
  post?: {
    uri?: string;
    author?: { handle?: string };
    record?: { text?: unknown; createdAt?: unknown };
  };
}

export function noticesFromFeed(feed: unknown): BanNotice[] {
  const items = (feed as { feed?: FeedItem[] } | null)?.feed;
  if (!Array.isArray(items)) throw new Error('Unexpected City notice feed');
  const notices: BanNotice[] = [];
  for (const item of items) {
    const post = item.post;
    const handle = post?.author?.handle ?? '';
    const lang = CITY_ACCOUNTS[handle];
    if (item.reason || !post || !lang) continue;
    const { text, createdAt } = post.record ?? {};
    if (typeof text !== 'string' || typeof createdAt !== 'string') continue;
    const postedAt = new Date(createdAt);
    if (Number.isNaN(postedAt.getTime())) continue;
    const id = post.uri?.split('/').pop() ?? '';
    const notice = parseBanNotice(text, postedAt, `https://bsky.app/profile/${handle}/post/${id}`, lang);
    if (notice) notices.push(notice);
  }
  return notices;
}

const FEED_TIMEOUT_MS = 12_000;

async function fetchFeed(handle: string): Promise<BanNotice[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);
  try {
    const response = await fetch(feedUrl(handle), { signal: controller.signal });
    if (!response.ok) throw new Error(`City notices error: ${response.status}`);
    return noticesFromFeed(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

/** Notices from both City accounts. Rejects only when neither could be read. */
export async function fetchBanNotices(): Promise<BanNotice[]> {
  const results = await Promise.allSettled(Object.keys(CITY_ACCOUNTS).map(fetchFeed));
  const read = results.filter(r => r.status === 'fulfilled');
  if (read.length === 0) throw (results[0] as PromiseRejectedResult).reason;
  return read.flatMap(r => r.value);
}
