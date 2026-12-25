import type { SignLine } from './post';
import type { Plane, Vector } from './ring';
import { pointOn } from './ring';
import type { Box } from './symbol';

/**
 * Turns what's on a slanted photo to face us. On the sheet of a sign, x runs
 * along its lines of text and y down the post; 0 is the middle of its ring and
 * 1 the ring's edge. On the photo, places are shares of its width and height.
 */

/** A piece of a photo, possibly slanted: its top left corner, and the ways from there to its top right and bottom left ones */
export interface Part extends Plane {
  /** Its height for a width of 1, as seen from straight ahead */
  ratio: number;
}

/** A line of text where it stands on a photo, or on the piece of it that was read */
export interface PhotoLine {
  text: string;
  /** Its top left corner, and the ways from there to its top right and bottom left ones */
  place: [x: number, y: number, acrossX: number, acrossY: number, downX: number, downY: number];
}

/** Part of a sheet */
export interface Area { left: number; right: number; top: number; bottom: number }

export function partOf(sheet: Plane, { left, right, top, bottom }: Area): Part {
  const [x, y] = pointOn(sheet, left, top);
  const times = ([a, b]: Vector, by: number): Vector => [a * by, b * by];
  return { x, y, across: times(sheet.across, right - left), down: times(sheet.down, bottom - top), ratio: (bottom - top) / (right - left) };
}

/** From a step on the photo to the same step on the sheet */
function stepOn({ across, down }: Plane, [x, y]: Vector): Vector {
  const size = across[0] * down[1] - across[1] * down[0];
  return [(x * down[1] - y * down[0]) / size, (y * across[0] - x * across[1]) / size];
}

/** A place on the photo, on the sheet */
export function placeOn(sheet: Plane, x: number, y: number): Vector {
  return stepOn(sheet, [x - sheet.x, y - sheet.y]);
}

/** Upright around its middle, whatever is left of the slant */
const upright = ([x, y]: Vector, width: number, height: number): Box => ({ x: x - width / 2, y: y - height / 2, width, height });

/** "6h - 9h" is text upside down too: readers make "Ч6 - Ч9" of it, or "46 - 49", and say it runs from right to left. */
const UPSIDE_DOWN: Record<string, string> = { 0: '0', 1: '1', 6: '9', 8: '8', 9: '6', 4: 'h', Ч: 'h', ' ': ' ', '-': '-', '–': '-', '—': '-' };
const turnedBack = (text: string) => {
  const letters = [...text].reverse().map(letter => UPSIDE_DOWN[letter]);
  return letters.every(Boolean) ? letters.join('') : '?';
};

export function lineOn(sheet: Plane, { text, place: [x, y, ax, ay, dx, dy] }: PhotoLine): SignLine {
  return {
    text: stepOn(sheet, [ax, ay])[0] < 0 ? turnedBack(text) : text,
    ...upright(placeOn(sheet, x + (ax + dx) / 2, y + (ay + dy) / 2), Math.hypot(...stepOn(sheet, [ax, ay])), Math.hypot(...stepOn(sheet, [dx, dy]))),
  };
}

/** How far a line still runs downhill on the sheet, in radians */
export function slopeOn(sheet: Plane, { place: [, , ax, ay] }: PhotoLine): number {
  const [x, y] = stepOn(sheet, [ax, ay]);
  return Math.atan(y / x);
}

/** What was found on a piece of a photo, where it stands on the photo itself */
export function lineFrom(part: Part, { text, place: [x, y, ax, ay, dx, dy] }: PhotoLine): PhotoLine {
  const step = (a: number, b: number): Vector => [a * part.across[0] + b * part.down[0], a * part.across[1] + b * part.down[1]];
  return { text, place: [...pointOn(part, x, y), ...step(ax, ay), ...step(dx, dy)] };
}

export function planeFrom(part: Part, { x, y, across, down }: Plane): Plane {
  const step = ([a, b]: Vector): Vector => [a * part.across[0] + b * part.down[0], a * part.across[1] + b * part.down[1]];
  const [px, py] = pointOn(part, x, y);
  return { x: px, y: py, across: step(across), down: step(down) };
}

export function boxFrom(part: Part, { x, y, width, height }: Box): Box {
  return upright(
    pointOn(part, x + width / 2, y + height / 2),
    Math.hypot(width * part.across[0], height * part.down[0]),
    Math.hypot(width * part.across[1], height * part.down[1]),
  );
}

/** From one sign's sheet to another's */
export function moved<T extends Box>(box: T, from: Plane, to: Plane): T {
  const scale = Math.sqrt(Math.abs((from.across[0] * from.down[1] - from.across[1] * from.down[0]) / (to.across[0] * to.down[1] - to.across[1] * to.down[0])));
  const middle = placeOn(to, ...pointOn(from, box.x + box.width / 2, box.y + box.height / 2));
  return { ...box, ...upright(middle, box.width * scale, box.height * scale) };
}

/** A box on the photo, such as a blue square's, on the sheet */
export function boxOn(sheet: Plane, { x, y, width, height }: Box): Box {
  const [w, h] = [Math.hypot(...stepOn(sheet, [width, 0])), Math.hypot(...stepOn(sheet, [0, height]))];
  return upright(placeOn(sheet, x + width / 2, y + height / 2), w, h);
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** The sheet of a sign without a ring, from the way its words run. `shape` is the photo's height for a width of 1. */
export function sheetOfWords(lines: PhotoLine[], shape: number): Plane | null {
  if (lines.length === 0) return null;
  const angle = median(lines.map(({ place: [, , ax, ay] }) => Math.atan((ay * shape) / ax)));
  // On official signs, the ring's edge is about this many letters from its middle
  const size = 2.6 * median(lines.map(({ place: [, , , , dx, dy] }) => Math.hypot(dx, dy * shape)));
  const middle = (at: 0 | 1) => lines.reduce((sum, { place }) => sum + place[at] + (place[at === 0 ? 2 : 3] + place[at === 0 ? 4 : 5]) / 2, 0) / lines.length;
  const [cos, sin] = [Math.cos(angle) * size, Math.sin(angle) * size];
  return size > 0 ? { x: middle(0), y: middle(1), across: [cos, sin / shape], down: [-sin, cos / shape] } : null;
}
