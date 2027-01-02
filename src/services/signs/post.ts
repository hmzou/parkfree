import type { SignArrow } from './arrow';
import { Doubt, normaliseSign, ParsedPlate, parsePlate } from './parse';
import type { Group, SignAction, SignPlate } from './plate';
import type { Box, SignSymbol } from './symbol';

/**
 * Puts together everything read from a photo of a post: which words belong to
 * which symbol, and where one plate ends and the next begins.
 */
export interface SignLine extends Box {
  text: string;
  /** What two looks at it didn't agree on */
  unsure?: Doubt;
  /** Which way the arrows on its plate point, if any were seen and the plate has no symbol */
  arrow?: SignArrow;
}

export interface ReadPlate extends ParsedPlate {
  /** The words it was read from, one line each */
  text: string;
  /** What else it was read from, so a correction can start again from there */
  symbol: SignSymbol | null;
  /** Whom the wheelchair or the car below a crossed-out P keeps the space for */
  reserved: Group | null;
  /** On which side of the post it counts. Null if no arrow was seen. */
  arrow: SignArrow | null;
}

type Piece = SignLine | (Box & { symbol: SignSymbol });

const middle = ({ y, height }: Box) => y + height / 2;

/** Posts next to each other: pieces that stand above one another belong together. */
function posts(pieces: Piece[]): Piece[][] {
  const groups: { left: number; right: number; pieces: Piece[] }[] = [];
  for (const piece of [...pieces].sort((a, b) => a.x - b.x)) {
    const group = groups[groups.length - 1];
    if (group && piece.x < group.right) {
      group.pieces.push(piece);
      group.right = Math.max(group.right, piece.x + piece.width);
    } else {
      groups.push({ left: piece.x, right: piece.x + piece.width, pieces: [piece] });
    }
  }
  // Words with a space between them on the same line are no post of their own
  const standsAlone = (group: Piece[]) => group.some(a => group.some(b => middle(b) - middle(a) > (a.height + b.height) / 2));
  return groups.length > 1 && groups.every(group => standsAlone(group.pieces)) ? groups.map(group => group.pieces) : [pieces];
}

/** Side by side on the same post: split into columns, each read from top to bottom. */
function columns(pieces: Piece[]): Piece[][] {
  const symbols = pieces.filter(piece => 'symbol' in piece);
  const pair = symbols.flatMap((a, i) => symbols.slice(i + 1).map(b => [a, b] as const)).find(([a, b]) => (
    Math.abs(middle(a) - middle(b)) < Math.min(a.height, b.height) * 0.6
    && Math.abs(a.x - b.x) > Math.max(a.width, b.width)
  ));
  if (!pair) return [pieces];
  const [left, right] = pair[0].x < pair[1].x ? pair : [pair[1], pair[0]];
  const border = (left.x + left.width + right.x) / 2;
  const isLeft = (piece: Box) => piece.x + piece.width / 2 < border;
  return [pieces.filter(isLeft), pieces.filter(piece => !isLeft(piece))];
}

/** Top to bottom, with words on the same line joined from left to right. */
function inReadingOrder(pieces: Piece[]): Piece[] {
  const rows: Piece[][] = [];
  for (const piece of [...pieces].sort((a, b) => middle(a) - middle(b))) {
    const row = rows[rows.length - 1];
    const last = row?.[row.length - 1];
    const sameRow = last && 'text' in piece && 'text' in last
      && middle(piece) - middle(last) < Math.min(piece.height, last.height) * 0.5;
    if (sameRow) row.push(piece);
    else rows.push([piece]);
  }
  return joined(rows.map(row => {
    const words = row.flatMap(piece => ('text' in piece ? [piece] : [])).sort((a, b) => a.x - b.x);
    return words.length > 1 ? { ...words[0], text: words.map(word => word.text).join(' '), unsure: words.find(word => word.unsure)?.unsure } : row[0];
  }));
}

/** "NO" above "PARKING" is one thing to say. */
function joined(pieces: Piece[]): Piece[] {
  const all: Piece[] = [];
  const says = (text: string) => parsePlate(text).actionFrom === 'words';
  for (const piece of pieces) {
    const last = all[all.length - 1];
    if (last && 'text' in last && 'text' in piece && !says(last.text) && !says(piece.text)
      && normaliseSign(last.text).split(' ').length < 3 && says(`${last.text} ${piece.text}`)) {
      all[all.length - 1] = { ...last, height: piece.y + piece.height - last.y, text: `${last.text}\n${piece.text}`, unsure: last.unsure ?? piece.unsure };
    } else all.push(piece);
  }
  return all;
}

interface Draft extends Pick<ReadPlate, 'symbol' | 'reserved'> { lines: string[]; unsure?: Doubt[]; bottom?: number; ring?: Box; arrow?: SignArrow | null }

/** The words under a ring this wide, in pixels, came out right on photos of real signs, made smaller step by step. */
const READABLE = 60;
/** The same for the symbol alone, when there's no room for words */
const CLEAR_RING = 36;

const isEmpty = (plate: ParsedPlate) => (
  plate.times.length === 0 && plate.limit === null && !plate.season && plate.except.length === 0 && plate.doubts.length === 0 && !plate.always
);

/** No sign says this twice in one language, so the second time is the next sign. */
const PHRASES = [/\bNO (?:PARKING|STOPPING|STANDING)\b/, /\b(?:STATIONNEMENT INTERDIT|INTERDICTION DE STATIONNER|DEFENSE DE STATIONNER|ARRET INTERDIT)\b/];

function isSaidAgain(before: string[], text: string): boolean {
  const [earlier, now] = [normaliseSign(before.join(' ')), normaliseSign(text)];
  return PHRASES.some(phrase => phrase.test(earlier) && phrase.test(now));
}

/** Words this many ring radiuses below a ring, with nothing in between, are on the next plate */
const NEXT_PLATE = 0.65;

/** A loading zone's plate has no ring. Under the hours of another one, or well below its ring, it's the next plate. */
export function startsLoadingZone(before: string[], text: string, belowRing: number): boolean {
  if (!/^(?:LOADING(?: ZONE)?|ZONE DE (?:CHARGEMENT|LIVRAISON)|CHARGEMENT)$/.test(normaliseSign(text).trim())) return false;
  if (before.length === 0) return belowRing > NEXT_PLATE;
  return !/\b(?:EXCEPT|EXCEPTE|SAUF)$/.test(normaliseSign(before.join(' ')).trim()) && parsePlate(before.join('\n')).times.length > 0;
}

/** True if these words start a plate of their own under what's been read so far. */
function startsPlate(draft: Draft, { text, y }: SignLine, after: string): boolean {
  const next = parsePlate(text);
  const before = parsePlate(draft.lines.join('\n'));
  const action = draft.symbol ? draft.symbol.action ?? 'noParking' : before.action;
  switch (next.actionFrom) {
    case 'words':
      if (startsLoadingZone(draft.lines, text, draft.ring ? (y - draft.ring.y - draft.ring.height) / (draft.ring.height / 2) : 0)
        && (draft.lines.length > 0 || parsePlate(after).times.length > 0)) return true;
      // Whom the plate lets off, or "NO PARKING" under its own symbol or once more in French
      if (next.except.length > 0) return false;
      if (before.actionFrom === 'words' && next.action !== before.action) return true;
      if (isSaidAgain(draft.lines, text)) return true;
      return !isEmpty(before) && (next.action !== action || !isEmpty(next));
    // "2 H" can't belong to a plate that forbids, unless it's for those it lets off
    case 'limit': return action !== null && action !== 'parking' && before.except.length === 0 && next.doubts.length === 0;
    // Right under a symbol, a lone P is that symbol's own letter
    case 'letter': return !isEmpty(before) && next.times.length === 0;
    default: return false;
  }
}

/** Words above the first symbol, such as a street name or a zone. Hours above it are those of another sign, unless they're beside it. */
function isPartOf(words: Draft, symbol: Box): boolean {
  const plate = parsePlate(words.lines.join('\n'));
  return plate.action === null && (isEmpty(plate) || (words.bottom ?? 0) > symbol.y + symbol.height * 0.15);
}

/** What symbol and words say together. Null when it takes a person to tell. */
function settle(symbol: SignSymbol | null, { action, actionFrom }: ParsedPlate): Pick<ParsedPlate, 'action' | 'actionFrom'> {
  const words = actionFrom === 'words';
  if (!symbol) return { action, actionFrom };
  if (symbol.color === 'green') return words ? { action, actionFrom } : { action: symbol.action, actionFrom: 'symbol' };
  // Only the words "no stopping" or "no standing" can say more than a crossed-out symbol
  if (words && (action === 'noStopping' || action === 'noStanding')) return { action, actionFrom };
  if (symbol.action) return { action: symbol.action, actionFrom: 'symbol' };
  return words && action === 'noParking' ? { action, actionFrom } : { action: null, actionFrom: null };
}

function finish({ symbol, reserved, lines, unsure = [], arrow }: Draft, picked: SignAction | null = null): ReadPlate {
  const text = lines.join('\n');
  const plate = parsePlate(text);
  const { action, actionFrom } = picked
    ? { action: picked, actionFrom: 'person' as const }
    : settle(symbol, plate);
  // Next to a wheelchair, "by permit only" is about the accessible permit
  const others = plate.except.filter(group => group !== 'permit' && group !== 'other' && group !== reserved);
  const doubts = new Set([...plate.doubts, ...unsure]);
  // Parking signs always say how long, when or for whom, and small letters can't be read from afar
  if (isEmpty(plate) && (action === 'parking' || (symbol?.pixels ?? READABLE) < (symbol?.bare ? CLEAR_RING : READABLE))) doubts.add('words');
  // "7H" where nobody may park is no time limit, but what's left of "7H-9H"
  if (action && action !== 'parking' && plate.limit !== null && plate.except.length === 0) doubts.add('hours');
  // A time limit that names its days names its hours too: "2 H / MON-FRI" has lost them
  if (action === 'parking' && plate.limit !== null && plate.times.length > 0 && plate.times.every(({ hours }) => hours.length === 0)) doubts.add('hours');
  return {
    ...plate,
    action,
    actionFrom,
    except: reserved ? [reserved, ...others] : plate.except,
    doubts: [...doubts],
    limit: action === 'parking' ? plate.limit : null,
    paid: action === 'parking' && plate.paid,
    text,
    symbol,
    reserved,
    arrow: symbol?.arrow ?? arrow ?? null,
  };
}

export interface Correction {
  text?: string;
  /** The symbol the driver sees on the sign */
  seen?: Pick<ReadPlate, 'reserved'> & { action: SignAction };
}

/** The plate again, after the driver corrected its words or picked its symbol. */
export function correctPlate(plate: ReadPlate, { text = plate.text, seen }: Correction): ReadPlate {
  const picked = seen?.action ?? (plate.actionFrom === 'person' ? plate.action : null);
  const reserved = seen ? seen.reserved : plate.reserved;
  return { ...finish({ symbol: plate.symbol, reserved, lines: text.split('\n') }, picked), arrow: plate.arrow };
}

/** Nothing on it yet, for a sign described by hand. */
export function emptyPlate(): ReadPlate {
  return { ...finish({ symbol: null, reserved: null, lines: [] }), doubts: ['words'] };
}

/** Below another symbol of about its size, with room for no more than the word "except" in between */
function isJustUnder(below: Box, above: Box): boolean {
  const gap = below.y - (above.y + above.height);
  return gap > -above.height * 0.2 && gap < above.height
    && below.height > above.height * 0.5 && below.height < above.height * 1.5
    && Math.abs(below.x + below.width / 2 - (above.x + above.width / 2)) < above.width * 0.5;
}

/** The symbols of the sign in front, without what only looks like one or stands further down the street. */
export function inFront(symbols: SignSymbol[]): SignSymbol[] {
  // Leaves, green paint and even the letter O make green rings, so one without a P says nothing
  // by itself. Reserved spaces have a wheelchair or an electric car under a crossed-out P.
  const real = symbols.filter(symbol => symbol.color === 'red' || symbol.action !== null
    || (symbol.shows && symbols.some(above => above.color === 'red' && above.action !== 'noStopping' && isJustUnder(symbol, above))));
  const known = real.filter(symbol => symbol.action !== null);
  const nearest = (known.length > 0 ? known : real).reduce<SignSymbol | null>((a, b) => (a && a.height >= b.height ? a : b), null);
  if (!nearest) return [];
  const onSamePost = ({ x, width }: Box) => x < nearest.x + nearest.width && x + width > nearest.x;
  return real.filter(symbol => symbol.height > nearest.height * (onSamePost(symbol) ? 0.4 : 0.6));
}

/** Without the maker's codes, such as "PP-AJ" in tiny print, which look like days cut short. */
function withoutCodes(lines: SignLine[]): SignLine[] {
  const heights = lines.map(line => line.height).sort((a, b) => a - b);
  const usual = heights[Math.floor(heights.length / 2)];
  return lines.filter(({ text, height }) => height > usual * 0.3 || !/^\s*[A-Z]{2}\s?-\s?[A-Z]{2}\s*$/.test(text));
}

/** The plates on a post, top to bottom. */
export function parsePost(read: SignLine[], found: SignSymbol[] = []): ReadPlate[] {
  const lines = withoutCodes(read);
  const symbols = inFront(found);
  const pieces: Piece[] = [
    ...lines.filter(line => normaliseSign(line.text) !== '').map(line => ({ ...line })),
    ...symbols.map(symbol => ({ x: symbol.x, y: symbol.y, width: symbol.width, height: symbol.height, symbol })),
  ];
  const perPost = posts(pieces).map(post => columns(post).flatMap(column => {
    const drafts: Draft[] = [];
    const ordered = inReadingOrder(column);
    for (const [i, piece] of ordered.entries()) {
      const draft = drafts[drafts.length - 1];
      if ('symbol' in piece) {
        if (draft && piece.symbol.shows) {
          draft.reserved = piece.symbol.shows === 'car' ? 'electric' : 'accessible';
        } else if (draft && !draft.symbol && drafts.length === 1 && isPartOf(draft, piece)) {
          draft.symbol = piece.symbol;
        } else {
          drafts.push({ symbol: piece.symbol, reserved: null, lines: [], ring: piece });
        }
      } else {
        const unsure = piece.unsure ? [piece.unsure] : [];
        const bottom = piece.y + piece.height;
        const next = ordered.slice(i).findIndex(other => 'symbol' in other);
        const after = ordered.slice(i, next < 0 ? undefined : i + next).flatMap(other => ('text' in other ? [other.text] : [])).join('\n');
        if (!draft || startsPlate(draft, piece, after)) {
          drafts.push({ symbol: null, reserved: null, lines: [piece.text], unsure, bottom, arrow: piece.arrow });
        } else {
          draft.bottom = bottom;
          draft.lines.push(piece.text);
          draft.arrow ??= piece.arrow;
          draft.unsure = [...draft.unsure ?? [], ...unsure];
        }
      }
    }
    return drafts.map(draft => ({ plate: finish(draft), silent: !draft.symbol }));
  }));
  // A shop front or a street name next to the post says nothing about parking
  const speaks = perPost.filter(post => post.some(({ plate, silent }) => plate.action !== null || !silent || !isEmpty(plate)));
  const all = (speaks.length > 0 ? speaks : perPost).flat();
  // Nor does a poster above the sign that mentions the police
  const isPoster = ({ plate, silent }: typeof all[number]) => (
    silent && plate.action === null && plate.times.length === 0 && plate.limit === null && !plate.season && plate.doubts.length === 0
  );
  const signs = all.filter(entry => !isPoster(entry));
  return (signs.length > 0 ? signs : all).map(({ plate }) => plate);
}

/** The same for words typed by hand, one line of the sign per line. */
export function parseTyped(text: string): ReadPlate[] {
  return parsePost(text.split('\n').map((line, i) => ({ text: line, x: 0, y: i, width: 1, height: 0.8 })));
}

/** Ready to judge once every plate says what it's about. A lone P doesn't: it could be crossed out. */
export function completePlates(plates: ReadPlate[]): SignPlate[] | null {
  if (plates.length === 0) return null;
  const complete: SignPlate[] = [];
  for (const { action, actionFrom, limit, paid, times, season, except, schoolDays, tow } of plates) {
    if (action === null || actionFrom === 'letter') return null;
    complete.push({ action, limit, paid, times, season, except, schoolDays, tow });
  }
  return complete;
}
