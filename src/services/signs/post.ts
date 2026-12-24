import { normaliseSign, ParsedPlate, parsePlate } from './parse';
import type { SignPlate } from './plate';
import type { Box, SignSymbol } from './symbol';

/**
 * Puts together everything read from a photo of a post: which words belong to
 * which symbol, and where one plate ends and the next begins.
 */
export interface SignLine extends Box { text: string }

export interface ReadPlate extends ParsedPlate {
  /** The words it was read from, one line each */
  text: string;
}

type Piece = Box & ({ text: string } | { symbol: SignSymbol });

const middle = ({ y, height }: Box) => y + height / 2;

/** Side by side on the same post: split into columns, each read from top to bottom. */
function columns(pieces: Piece[], symbols: SignSymbol[]): Piece[][] {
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

/** Top to bottom, and left to right for words on the same line. */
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
  return rows.flatMap(row => row.sort((a, b) => a.x - b.x));
}

interface Draft { symbol: SignSymbol | null; accessible: boolean; lines: string[] }

const isEmpty = (plate: ParsedPlate) => (
  plate.times.length === 0 && plate.limit === null && !plate.season && plate.except.length === 0 && plate.doubts.length === 0
);

/** True if these words start a plate of their own under what's been read so far. */
function startsPlate(draft: Draft, text: string): boolean {
  const next = parsePlate(text);
  const before = parsePlate(draft.lines.join('\n'));
  const action = draft.symbol ? draft.symbol.action ?? 'noParking' : before.action;
  switch (next.actionFrom) {
    case 'words':
      // Whom the plate lets off, or "NO PARKING" under its own symbol or once more in French
      if (next.except.length > 0) return false;
      if (before.actionFrom === 'words' && next.action !== before.action) return true;
      return !isEmpty(before) && (next.action !== action || !isEmpty(next));
    // "2 H" can't belong to a plate that forbids, unless it's for those it lets off
    case 'limit': return action !== null && action !== 'parking' && before.except.length === 0;
    // Right under a symbol, a lone P is that symbol's own letter
    case 'letter': return !isEmpty(before);
    default: return false;
  }
}

/** What symbol and words say together. Null when it takes a person to tell. */
function settle(symbol: SignSymbol | null, { action, actionFrom }: ParsedPlate): Pick<ParsedPlate, 'action' | 'actionFrom'> {
  const words = actionFrom === 'words';
  if (!symbol) return { action, actionFrom };
  if (symbol.color === 'green') return words ? { action, actionFrom } : { action: 'parking', actionFrom: 'symbol' };
  // Only the words "no stopping" or "no standing" can say more than a crossed-out symbol
  if (words && (action === 'noStopping' || action === 'noStanding')) return { action, actionFrom };
  if (symbol.action) return { action: symbol.action, actionFrom: 'symbol' };
  return words && action === 'noParking' ? { action, actionFrom } : { action: null, actionFrom: null };
}

function finish({ symbol, accessible, lines }: Draft): ReadPlate {
  const text = lines.join('\n');
  const plate = parsePlate(text);
  const { action, actionFrom } = settle(symbol, plate);
  return {
    ...plate,
    action,
    actionFrom,
    except: accessible && plate.except.length === 0 ? ['accessible'] : plate.except,
    limit: action === 'parking' ? plate.limit : null,
    paid: action === 'parking' && plate.paid,
    text,
  };
}

/** The plates on a post, top to bottom. */
export function parsePost(lines: SignLine[], symbols: SignSymbol[] = []): ReadPlate[] {
  const pieces: Piece[] = [
    ...lines.filter(line => normaliseSign(line.text) !== '').map(line => ({ ...line })),
    ...symbols.map(symbol => ({ x: symbol.x, y: symbol.y, width: symbol.width, height: symbol.height, symbol })),
  ];
  return columns(pieces, symbols).flatMap(column => {
    const drafts: Draft[] = [];
    for (const piece of inReadingOrder(column)) {
      const draft = drafts[drafts.length - 1];
      if ('symbol' in piece) {
        const above = draft?.symbol;
        const gap = above ? piece.y - (above.y + above.height) : Infinity;
        if (draft && above?.color === 'red' && piece.symbol.color === 'green' && draft.lines.length === 0 && gap < above.height * 0.6) {
          // Quebec's sign for reserved spaces: a crossed-out P over a green ring
          draft.accessible = true;
        } else if (draft && !draft.symbol && drafts.length === 1 && parsePlate(draft.lines.join('\n')).action === null) {
          // Words above the first symbol, such as a street name or a zone
          draft.symbol = piece.symbol;
        } else {
          drafts.push({ symbol: piece.symbol, accessible: false, lines: [] });
        }
      } else if (!draft || startsPlate(draft, piece.text)) {
        drafts.push({ symbol: null, accessible: false, lines: [piece.text] });
      } else {
        draft.lines.push(piece.text);
      }
    }
    return drafts.map(finish);
  });
}

/** The same for words typed by hand, one line of the sign per line. */
export function parseTyped(text: string): ReadPlate[] {
  return parsePost(text.split('\n').map((line, i) => ({ text: line, x: 0, y: i, width: 1, height: 0.8 })));
}

/** Ready to judge once every plate says what it's about. */
export function completePlates(plates: ReadPlate[]): SignPlate[] | null {
  if (plates.length === 0) return null;
  const complete: SignPlate[] = [];
  for (const { action, limit, paid, times, season, except, schoolDays, tow } of plates) {
    if (action === null) return null;
    complete.push({ action, limit, paid, times, season, except, schoolDays, tow });
  }
  return complete;
}
