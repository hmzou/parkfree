import type { GreyPicture } from './ink';
import { Piece, shapes } from './raised';

/**
 * Finds the arrows on a sign. Two signs on one post often point different ways,
 * so without them nobody knows on which side of the post a rule counts. Ontario
 * puts a short thick arrow into one or both bottom corners, Quebec a long one
 * below the words. All of them are solid, with a pointed end.
 */

/** Where a sign counts, seen facing it */
export type SignArrow = 'left' | 'right' | 'both';

/** One arrow on the picture, or a pair of them, and the rows it stands on */
export interface ArrowRow { way: SignArrow; top: number; bottom: number }

/** An arrow's black survives a blur that turns letters grey. */
const DARK = 150;

/** How much ink stands in each column of a shape. Null if it isn't one solid piece around its middle line, as letters aren't. */
function profileOf({ width, grey }: GreyPicture, { left, right, top, bottom }: Piece): { ink: number[]; tall: number } | null {
  let all = 0;
  const columns = Array.from({ length: right - left + 1 }, (_, i) => {
    // The longest run: a bolt or a sticker may touch the arrow
    let [best, end, run] = [0, 0, 0];
    for (let y = top; y <= bottom; y++) {
      run = grey[y * width + left + i] < DARK ? run + 1 : 0;
      if (run > 0) all++;
      if (run > best) [best, end] = [run, y];
    }
    return { ink: best, middle: end - (best - 1) / 2 };
  });
  const n = columns.length;
  const sum = (of: (column: typeof columns[number], i: number) => number) => columns.reduce((total, column, i) => total + of(column, i), 0);
  const tall = Math.max(...columns.map(({ ink }) => ink));
  if (n < tall * 0.5 || sum(({ ink }) => ink) < all * 0.85) return null;
  // On a slanted photo it can still run a little uphill or downhill
  const mean = sum(({ middle }) => middle) / n;
  const slope = sum(({ middle }, i) => (i - (n - 1) / 2) * (middle - mean)) / ((n * (n * n - 1)) / 12);
  const off = columns.filter(({ middle }, i) => Math.abs(middle - mean - slope * (i - (n - 1) / 2)) > tall * 0.12).length;
  return Math.abs(slope) < 0.3 && off < n * 0.15 ? { ink: columns.map(({ ink }) => ink), tall } : null;
}

/**
 * Starts with a point that widens evenly to the full height, and goes on with a narrower stem, the same all along.
 * How far it's off from that, or null if it's nothing like it.
 */
function headAt(ink: number[], tall: number): number | null {
  const base = ink.findIndex(count => count >= tall * 0.9);
  if (base < tall * 0.3 || base > tall * 1.7 || ink[0] > tall * 0.45) return null;
  const off = ink.slice(0, base + 1).reduce((sum, count, i) => sum + Math.abs(count / tall - (i + 1) / (base + 1)), 0) / (base + 1);
  const after = ink.slice(base, base + Math.round(tall * 0.5));
  if (off > 0.16 || after.filter(count => count < tall * 0.6).length < Math.max(2, tall * 0.07)) return null;
  const stem = ink.slice(base + Math.round(tall * 0.25), -Math.round(tall * 1.1)).sort((a, b) => a - b);
  const usual = stem[Math.floor(stem.length / 2)];
  return stem.length < tall * 0.3 || (usual < tall * 0.6 && stem.filter(count => Math.abs(count - usual) < tall * 0.1).length > stem.length * 0.85) ? off : null;
}

function wayOf(picture: GreyPicture, piece: Piece): SignArrow | null {
  const profile = profileOf(picture, piece);
  if (!profile) return null;
  const { ink, tall } = profile;
  const [left, right] = [ink, [...ink].reverse()].map(from => headAt(from, tall));
  if (left === null || right === null) return left !== null ? 'left' : right !== null ? 'right' : null;
  // Only a long one has room for two heads. The end of a short stem can look a little like one.
  return ink.length > tall * 2 ? 'both' : left < right ? 'left' : 'right';
}

/** Where the plate ends: its edge runs down both sides and along the bottom in one line. */
function endOf(all: Piece[], unit: number, height: number): number {
  const edges = all.filter(({ left, right, top, bottom }) => right - left > unit * 2.2 && top < unit * 0.15 && bottom < height - 2);
  return edges.length > 0 ? Math.min(...edges.map(({ bottom }) => bottom)) : height;
}

/** The arrows of the plate whose ring, or middle, is at `center`. `unit` is the radius of the ring. All in pixels. */
export function arrowOn(picture: GreyPicture, center: number, unit: number): ArrowRow | null {
  const all = shapes(picture, { left: 0, right: picture.width - 1, top: 0, bottom: picture.height - 1 }, DARK);
  const end = endOf(all, unit, picture.height);
  const found = all.flatMap(piece => {
    const [wide, tall] = [piece.right - piece.left + 1, piece.bottom - piece.top + 1];
    if (tall < unit * 0.2 || tall > unit * 0.95 || wide < unit * 0.22 || wide > unit * 2.4 || piece.bottom > end) return [];
    const way = wayOf(picture, piece);
    const middle = (piece.left + piece.right) / 2 - center;
    // A short one stands on the side it points to
    if (!way || (wide < unit * 0.8 && (way === 'both' || (way === 'left') !== middle < 0))) return [];
    return [{ way, top: piece.top, bottom: piece.bottom }];
  }).sort((a, b) => a.top - b.top);
  const row = found.filter(({ top, bottom }) => Math.abs(top + bottom - found[0].top - found[0].bottom) < unit * 0.6);
  if (row.length === 0) return null;
  const ways = new Set(row.map(({ way }) => way));
  return { way: ways.size > 1 ? 'both' : row[0].way, top: Math.min(...row.map(({ top }) => top)), bottom: Math.max(...row.map(({ bottom }) => bottom)) };
}
