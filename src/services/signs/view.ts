import { Plane, pointOn, turnedBy } from './ring';
import { Area, moved, Part, partOf } from './sheet';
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

const areaOf = (signs: Box[]): Area => ({
  left: Math.min(...signs.map(({ x }) => x)) - PLATE_EDGE,
  right: Math.max(...signs.map(box => box.x + box.width)) + PLATE_EDGE,
  top: Math.min(...signs.map(({ y }) => y)) - PLATE_EDGE,
  bottom: Math.max(...signs.map(box => box.y + box.height)) + PLATE_EDGE,
});

/** The light on a part of the photo, in rows of cells. -1 is outside the photo. */
function lightOn(part: Part, { width, height, rgb }: SignPicture, columns: number, rows: number): Float32Array {
  const cells = new Float32Array(columns * rows).fill(-1);
  for (let i = 0; i < cells.length; i++) {
    const [x, y] = pointOn(part, ((i % columns) + 0.5) / columns, (Math.floor(i / columns) + 0.5) / rows);
    if (x < 0 || x >= 1 || y < 0 || y >= 1) continue;
    const at = (Math.floor(y * height) * width + Math.floor(x * width)) * 3;
    cells[i] = Math.max(rgb[at], rgb[at + 1], rgb[at + 2]);
  }
  return cells;
}

/** The furthest and the smallest lean that's looked for, in radians */
const MOST_LEAN = 0.3;
const LEAN_STEP = 0.01;
/** How much more an edge has to stand out in its own direction than in most others */
const CLEAR = 2;

/**
 * How far the plates lean on a part of the photo, in radians. What's inside a ring
 * shows only roughly which way is up, and words run downhill on a photo from the
 * side, but the left and right edges of a plate stand upright. Along them, the
 * columns of light and dark are the sharpest. On a photo from below they lean
 * towards each other, and upright is in between.
 */
function leanOf(part: Part, picture: SignPicture): number {
  const [columns, rows] = [96, 64];
  const cells = lightOn(part, picture, columns, rows);
  const leans: number[] = [];
  const sharpness: [left: number[], right: number[]] = [[], []];
  for (let step = -Math.round(MOST_LEAN / LEAN_STEP); step * LEAN_STEP <= MOST_LEAN; step++) {
    leans.push(step * LEAN_STEP);
    const shift = (Math.tan(step * LEAN_STEP) * part.ratio * columns) / rows;
    const sum = new Float64Array(columns);
    const count = new Uint8Array(columns);
    for (let row = 0; row < rows; row++) {
      const by = (row + 0.5 - rows / 2) * shift;
      for (let column = 0; column < columns; column++) {
        const from = Math.round(column - by);
        const light = from >= 0 && from < columns ? cells[row * columns + from] : -1;
        if (light < 0) continue;
        sum[column] += light;
        count[column]++;
      }
    }
    sharpness.forEach((side, i) => {
      let total = 0;
      for (let column = (i * columns) / 2 + 1; column < ((i + 1) * columns) / 2; column++) {
        if (Math.min(count[column], count[column - 1]) > rows / 2) total += (sum[column] / count[column] - sum[column - 1] / count[column - 1]) ** 2;
      }
      side.push(total);
    });
  }
  const clear = sharpness.flatMap(side => {
    const best = Math.max(...side);
    const usual = [...side].sort((a, b) => a - b)[Math.floor(side.length / 2)];
    return best > usual * CLEAR ? leans[side.indexOf(best)] : [];
  });
  return clear.length > 0 ? clear.reduce((a, b) => a + b) / clear.length : 0;
}

/** `sheet` is about level already. */
export function viewOf(sheet: Plane, hasRing: boolean, signs: Box[], picture: SignPicture): SignView {
  const upright = turnedBy(sheet, leanOf(partOf(sheet, areaOf(signs)), picture));
  // Without a ring, nothing has shown yet how far the sign was seen from the side: its words and its edges do
  if (!hasRing) upright.across = sheet.across;
  const part = partOf(upright, areaOf(signs.map(box => moved(box, sheet, upright))));
  const shades = lightOn(part, picture, 30, 30).filter(shade => shade >= 0).sort();
  // The plate is the lightest part, and should look white at night too
  const plate = shades[Math.floor(shades.length * 0.8)] ?? 255;
  return { part, light: Math.min(LIGHTEST, Math.max(1, 235 / Math.max(1, plate))) };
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
