import { Plane, pointOn } from './ring';
import { Area, Part, partOf } from './sheet';
import type { Box, SignPicture } from './symbol';

/** The signs on a photo as one picture to show: from close up, straight, and light enough to read */
export interface SignView {
  part: Part;
  /** How many times as light as on the photo */
  light: number;
}

/** From the edge of a ring, or from the words, to the edge of their plate */
const PLATE_EDGE = 0.45;
const LIGHTEST = 4;

export function viewOf(sheet: Plane, signs: Box[], { width, height, rgb }: SignPicture): SignView {
  const area: Area = {
    left: Math.min(...signs.map(({ x }) => x)) - PLATE_EDGE,
    right: Math.max(...signs.map(box => box.x + box.width)) + PLATE_EDGE,
    top: Math.min(...signs.map(({ y }) => y)) - PLATE_EDGE,
    bottom: Math.max(...signs.map(box => box.y + box.height)) + PLATE_EDGE,
  };
  const shades: number[] = [];
  const GRID = 30;
  for (let i = 0; i < GRID * GRID; i++) {
    const [across, down] = [((i % GRID) + 0.5) / GRID, (Math.floor(i / GRID) + 0.5) / GRID];
    const [x, y] = pointOn(sheet, area.left + (area.right - area.left) * across, area.top + (area.bottom - area.top) * down);
    if (x < 0 || x >= 1 || y < 0 || y >= 1) continue;
    const at = (Math.floor(y * height) * width + Math.floor(x * width)) * 3;
    shades.push(Math.max(rgb[at], rgb[at + 1], rgb[at + 2]));
  }
  // The plate is the lightest part, and should look white at night too
  const plate = shades.sort((a, b) => a - b)[Math.floor(shades.length * 0.8)] ?? 255;
  return { part: partOf(sheet, area), light: Math.min(LIGHTEST, Math.max(1, 235 / Math.max(1, plate))) };
}

export interface CutOut {
  uri: string;
  /** Its height for a width of 1 */
  ratio: number;
}

const CUT_OUT_SIZE = 1000;

/** The picture of the signs, or null if it can't be made: the photo itself can be shown instead. */
export async function cutOutOf(
  view: SignView | null, draw: (size: number, part: Part, light: number) => Promise<string | null>,
): Promise<CutOut | null> {
  if (!view) return null;
  try {
    const uri = await draw(CUT_OUT_SIZE, view.part, view.light);
    return uri === null ? null : { uri, ratio: view.part.ratio };
  } catch (err) {
    console.warn('Cutting out the sign failed:', err);
    return null;
  }
}
