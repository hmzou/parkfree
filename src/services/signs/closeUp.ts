import { completePlates, parsePost, SignLine } from './post';
import type { Box, SignSymbol } from './symbol';

/**
 * A sign across the street is easy to find by its symbol, but its words are too
 * small on a picture of the whole street. So the app looks again, from close
 * up, at each sign that leaves a question.
 */

/** What was seen on a photo, or on a part of it */
export interface Look {
  /** Null when this device can't read text on a photo */
  lines: SignLine[] | null;
  symbols: SignSymbol[];
}

/** A photo of more signs than this shows a street, not one parking spot. */
const MOST_CLOSE_UPS = 4;
/** This close to the side of a close-up, something belongs to the sign next to it. */
const EDGE = 0.01;

const middle = ({ x, y, width, height }: Box) => ({ x: x + width / 2, y: y + height / 2 });

function isInside(box: Box, part: Box): boolean {
  const { x, y } = middle(box);
  return x > part.x && x < part.x + part.width && y > part.y && y < part.y + part.height;
}

/** The same symbol, seen from closer */
function isSame(near: Box, far: Box): boolean {
  const [a, b] = [middle(near), middle(far)];
  return Math.abs(a.x - b.x) < far.width / 2 && Math.abs(a.y - b.y) < far.height / 2;
}

/** The plate around a symbol: its words are mostly below, down to the next plate. */
function plateAround(symbol: Box, others: Box[]): Box {
  const below = others.filter(other => (
    other.y > symbol.y + symbol.height * 0.8 && Math.abs(middle(other).x - middle(symbol).x) < symbol.width
  ));
  const x = Math.max(0, symbol.x - symbol.width * 0.9);
  const y = Math.max(0, symbol.y - symbol.height * 0.3);
  const bottom = Math.min(1, symbol.y + symbol.height * 3.4, ...below.map(other => other.y));
  return { x, y, width: Math.min(1, symbol.x + symbol.width * 1.9) - x, height: bottom - y };
}

/** Where to look again: the largest signs whose symbol or words aren't clear yet. */
export function unclearSigns({ lines, symbols }: Look): Box[] {
  const plates = parsePost(lines ?? [], symbols);
  const found = plates.flatMap(({ symbol }) => symbol ?? []);
  return plates
    .filter(plate => plate.doubts.length > 0 || completePlates([plate]) === null)
    .flatMap(({ symbol }) => symbol ?? [])
    .sort((a, b) => b.height - a.height)
    .slice(0, MOST_CLOSE_UPS)
    .map(symbol => plateAround(symbol, found));
}

/** What both looks say together. The close-up counts, except for what only the first look could tell. */
export function withCloseUp(whole: Look, part: Box, closeUp: Look): Look {
  const onPhoto = <T extends Box>(box: T): T => ({
    ...box,
    x: part.x + box.x * part.width,
    y: part.y + box.y * part.height,
    width: box.width * part.width,
    height: box.height * part.height,
  });
  const isCut = ({ x, width }: Box) => x < EDGE || x + width > 1 - EDGE;

  const near = closeUp.symbols.flatMap(symbol => {
    const placed = onPhoto(symbol);
    const far = whole.symbols.find(other => isSame(placed, other));
    if (!far && isCut(symbol)) return [];
    return { ...placed, action: symbol.action ?? far?.action ?? null };
  });
  const words = (closeUp.lines ?? []).filter(line => !isCut(line)).map(onPhoto);

  return {
    symbols: [...whole.symbols.filter(far => !near.some(symbol => isSame(symbol, far))), ...near],
    lines: words.length > 0 ? [...(whole.lines ?? []).filter(line => !isInside(line, part)), ...words] : whole.lines,
  };
}

/** Looks at the whole photo, then from close up at what isn't clear. */
export async function readSigns(look: (part: Box | null) => Promise<Look>): Promise<Look> {
  let seen = await look(null);
  // One after the other: each close-up holds a large picture in memory
  for (const part of unclearSigns(seen)) {
    try {
      seen = withCloseUp(seen, part, await look(part));
    } catch (err) {
      console.warn('Close-up of a sign failed:', err);
    }
  }
  return seen;
}
