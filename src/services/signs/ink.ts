import type { SignPicture } from './symbol';

/**
 * The print on a sign, whatever the light: 255 is the plate's own colour right
 * there, 0 the black of its letters.
 */
export interface GreyPicture { width: number; height: number; grey: Uint8Array }

export interface Print extends GreyPicture {
  /** How light the plate itself is behind each pixel */
  plate: Float32Array;
}

/**
 * The brightest value within `reach` pixels to either side of each one, along the rows. The picture it returns has
 * them as columns, so that a second time does the same up and down. In blocks as wide as that window (van Herk's
 * way), for each window is the end of one block and the start of the next.
 */
function brightestAcross(picture: Float32Array, width: number, height: number, reach: number): Float32Array {
  const out = new Float32Array(picture.length);
  const window = 2 * reach + 1;
  const row = new Float32Array(width + 2 * reach).fill(-Infinity);
  // The brightest from each place to the end of its block
  const ends = new Float32Array(row.length);
  for (let y = 0; y < height; y++) {
    row.set(picture.subarray(y * width, (y + 1) * width), reach);
    for (let start = 0; start < row.length; start += window) {
      let most = -Infinity;
      for (let i = Math.min(row.length, start + window) - 1; i >= start; i--) {
        const value = row[i];
        if (value > most) most = value;
        ends[i] = most;
      }
    }
    let to = y;
    for (let first = 0; first < width; first += window) {
      let most = -Infinity;
      const end = Math.min(width, first + window);
      // The window that starts at `i` ends at `last`, in the next block for all but the first one
      for (let i = first, last = first + window - 1; i < end; i++, last++) {
        if (i > first) {
          const value = row[last];
          if (value > most) most = value;
        }
        const value = ends[i];
        out[to] = value > most ? value : most;
        to += height;
      }
    }
  }
  return out;
}

const brightest = (picture: Float32Array, width: number, height: number, reach: number) => (
  brightestAcross(brightestAcross(picture, width, height, reach), height, width, reach)
);

/** How light each pixel is, on a picture made this wide */
function lightness({ width, height, rgb }: SignPicture, wide: number): { light: Float32Array; tall: number } {
  const tall = Math.max(1, Math.round((height * wide) / width));
  // Between which two columns each new one is, and how close to the second
  const lefts = new Int32Array(wide);
  const besides = new Int32Array(wide);
  const rights = new Float64Array(wide);
  for (let x = 0; x < wide; x++) {
    const px = Math.min(width - 1, Math.max(0, ((x + 0.5) * width) / wide - 0.5));
    const left = Math.floor(px);
    lefts[x] = left * 3;
    besides[x] = Math.min(width - 1, left + 1) * 3;
    rights[x] = px - left;
  }
  const lineOf = (y: number) => {
    const line = new Float64Array(wide);
    const start = y * width * 3;
    for (let x = 0; x < wide; x++) {
      const i = start + lefts[x];
      const j = start + besides[x];
      const right = rights[x];
      line[x] = (rgb[i] * 0.3 + rgb[i + 1] * 0.59 + rgb[i + 2] * 0.11) * (1 - right) + (rgb[j] * 0.3 + rgb[j + 1] * 0.59 + rgb[j + 2] * 0.11) * right;
    }
    return line;
  };
  const light = new Float32Array(wide * tall);
  // A picture made larger has several rows between the same two
  let [upper, above] = [-1, new Float64Array(0)];
  let [lower, below] = [-1, above];
  for (let y = 0, at = 0; y < tall; y++) {
    const py = Math.min(height - 1, Math.max(0, ((y + 0.5) * height) / tall - 0.5));
    const top = Math.floor(py);
    const under = Math.min(height - 1, top + 1);
    const low = py - top;
    if (top !== upper) [upper, above] = [top, top === lower ? below : lineOf(top)];
    if (under !== lower) [lower, below] = [under, lineOf(under)];
    for (let x = 0; x < wide; x++) light[at++] = above[x] * (1 - low) + below[x] * low;
  }
  return { light, tall };
}

/** A veil this thin is left alone: black paint is never quite black. */
export const CLEAR_VIEW = 0.3;

/**
 * Evens out the light on a close-up, made this wide. Dark shapes less than
 * `stroke` pixels thick count as print. `veil` is how light black is on this
 * photo (SignSymbol): behind a windshield the print is made as dark as it is outside.
 */
export function flatten(picture: SignPicture, width: number, stroke: number, veil = 0): Print {
  const { light, tall: height } = lightness(picture, width);
  // Specks of a dark photo are no white
  const calm = light.slice();
  // Three pixels beside each other, then three such rows
  const threes = new Float64Array(light.length);
  for (let y = 0; y < height; y++) {
    const end = (y + 1) * width - 1;
    for (let i = y * width + 1; i < end; i++) threes[i] = light[i - 1] + light[i] + light[i + 1];
  }
  for (let y = 1; y < height - 1; y++) {
    const end = (y + 1) * width - 1;
    for (let i = y * width + 1; i < end; i++) calm[i] = (threes[i - width] + threes[i] + threes[i + width]) / 9;
  }
  // Growing the bright parts swallows the print; shrinking them again keeps a bright sky off the plate.
  // That's the same as growing the dark ones
  const reach = Math.max(1, Math.round(stroke / 2));
  const grown = brightest(calm, width, height, reach);
  for (let i = 0; i < grown.length; i++) grown[i] = -grown[i];
  const plate = brightest(grown, width, height, reach);
  const grey = new Uint8ClampedArray(light.length);
  const lift = (1 - CLEAR_VIEW) / (1 - Math.min(0.7, Math.max(CLEAR_VIEW, veil)));
  for (let i = 0; i < grey.length; i++) {
    const white = -plate[i];
    plate[i] = white;
    const ink = 1 - light[i] / (white > 1 ? white : 1);
    grey[i] = Math.round((1 - ink * lift) * 268);
  }
  return { width, height, grey: new Uint8Array(grey.buffer), plate };
}

/** The first and the last row of something on a picture, in pixels */
type Rows = [top: number, bottom: number];

/**
 * The words right under the hours, which are the days they count on, even when they're no more
 * than a grey band in the middle of the plate. `hours` are the rows the hours stand on. Null if
 * it's bare there: the edge of the sign and its bolts are too thin to be words. Null too if a line
 * across the plate comes first: that's the frame around a tow truck, or the end of the plate.
 */
export function wordsUnder(print: GreyPicture, center: number, unit: number, hours: Rows): Rows | null {
  return wordsFrom(print, center, unit, hours, [hours[1] + unit * 0.03, hours[1] + unit * 1.7], hours[1] + unit * 0.75);
}

/** The words between the ring and the hours, which say for how long: "2 H". They start at `top`. */
export function wordsOver(print: GreyPicture, center: number, unit: number, hours: Rows, top: number): Rows | null {
  return wordsFrom(print, center, unit, hours, [top, hours[0] - unit * 0.03], hours[0]);
}

/** The first words on these rows, as dark as the hours or nearly so. They don't start below `last`. */
function wordsFrom({ width, height, grey }: GreyPicture, center: number, unit: number, hours: Rows, [first, end]: Rows, last: number): Rows | null {
  const inkOf = (y: number, reach: number): number[] => {
    const [left, right] = [Math.max(0, Math.round(center - unit * reach)), Math.min(width - 1, Math.round(center + unit * reach))];
    return Array.from(grey.subarray(y * width + left, y * width + right + 1), value => Math.max(0, 235 - value));
  };
  const rows = (top: number, bottom: number) => Array.from({ length: Math.max(0, Math.min(height - 1, Math.round(bottom)) - Math.round(top) + 1) }, (_, i) => Math.round(top) + i);
  const darkest = rows(...hours).flatMap(y => inkOf(y, 1)).sort((a, b) => b - a);
  const dark = darkest[Math.floor(darkest.length * 0.05)];
  /** Words run on to both sides, a bolt doesn't */
  const isWide = (top: number, bottom: number) => {
    const lines = rows(top, bottom).map(y => inkOf(y, 0.35));
    return lines[0].filter((_, x) => lines.some(ink => ink[x] > dark * 0.3)).length > lines[0].length * 0.6;
  };
  const isAcross = (ink: number[]) => ink.filter(value => value > dark * 0.4).length > ink.length * 0.9;
  let from = -1;
  for (const y of rows(first, end)) {
    const ink = inkOf(y, 0.35);
    if (ink.reduce((sum, value) => sum + value, 0) / ink.length > dark * 0.12) {
      if (from < 0) from = y;
      continue;
    }
    if (from >= 0 && y - from > unit * 0.16 && isWide(from, y - 1)) return [from, y - 1];
    if (from >= 0 && rows(from, y - 1).some(line => isAcross(inkOf(line, 0.85)))) return null;
    from = -1;
    if (y > last) break;
  }
  const tall = end - from;
  return from >= 0 && tall > unit * 0.16 && tall < unit * 0.9 && isWide(from, end) ? [from, Math.round(end)] : null;
}

/**
 * Two hours with a dash between them, however blurred: ink to both sides, and a small flat mark
 * halfway. Arrows stand at the sides too, but with nothing or a round bolt in between.
 */
export function blurredHours({ width, height, grey }: GreyPicture, center: number, unit: number): [top: number, bottom: number][] {
  // Everything above and to the left of each place, which gives the sum of any square in four steps
  const sums = new Float64Array((width + 1) * (height + 1));
  for (let y = 0, i = 0; y < height; y++) {
    let row = 0;
    for (let to = (y + 1) * (width + 1) + 1, end = to + width; to < end; to++) {
      row += grey[i++];
      sums[to] = sums[to - width - 1] + row;
    }
  }
  const inkAt = (x: number, y: number) => {
    const top = (y - 2) * (width + 1) + x - 2;
    const low = top + 5 * (width + 1);
    const ink = 232 - (sums[low + 5] - sums[low] - sums[top + 5] + sums[top]) / 25;
    return ink > 0 ? ink : 0;
  };
  const columns = (from: number, to: number) => {
    const [left, right] = [Math.max(2, Math.round(center + unit * from)), Math.min(width - 3, Math.round(center + unit * to))];
    return Array.from({ length: Math.max(0, right - left + 1) }, (_, i) => left + i);
  };
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const [onLeft, onRight, between] = [columns(-1.15, -0.25), columns(0.25, 1.15), columns(-0.25, 0.25)];
  const sides = Array.from({ length: height }, (_, y) => (y < 2 || y > height - 3 ? 0 : Math.min(mean(onLeft.map(x => inkAt(x, y))), mean(onRight.map(x => inkAt(x, y))))));
  const found: [number, number][] = [];
  const close = (top: number, bottom: number) => {
    const tall = bottom - top + 1;
    if (tall < unit * 0.36 || tall > unit * 0.8) return;
    const lines = Array.from({ length: tall }, (_, i) => mean(between.map(x => inkAt(x, top + i))));
    const darkest = Math.max(...lines);
    const middle = lines.indexOf(darkest);
    if (middle < tall * 0.3 || middle > tall * 0.7) return;
    let [from, to] = [middle, middle];
    while (from > 0 && lines[from - 1] > darkest * 0.5) from--;
    while (to < tall - 1 && lines[to + 1] > darkest * 0.5) to++;
    const across = between.map(x => inkAt(x, top + middle));
    const inked = across.filter(ink => ink > Math.max(...across) * 0.5).length;
    const clear = mean(lines.filter((_, i) => i < from - 2 || i > to + 2));
    if (darkest > 8 && clear < darkest * 0.3 && to - from + 1 < tall * 0.36 && inked > unit * 0.13 && inked < unit * 0.42 && inked > (to - from + 1) * 1.3) found.push([top, bottom]);
  };
  const most = Math.max(...sides);
  let from = -1;
  for (let y = 0; y < height; y++) {
    if (sides[y] > Math.max(5, most * 0.09)) {
      if (from < 0) from = y;
    } else if (from >= 0) {
      close(from, y - 1);
      from = -1;
    }
  }
  return found;
}

/**
 * Where lines of print run below the ring, however blurred, on a picture with the
 * ring's middle at `center` and its radius `unit`. It stops where the plate ends:
 * what's behind the sign isn't as light.
 */
export function printRows({ width, height, grey, plate }: Print, center: number, unit: number): [top: number, bottom: number][] {
  const [left, right] = [Math.max(1, Math.round(center - unit * 0.9)), Math.min(width - 2, Math.round(center + unit * 0.9))];
  const lightOf = (y: number) => {
    const values = Array.from({ length: 12 }, (_, i) => plate[y * width + left + Math.floor(((i + 0.5) * (right - left)) / 12)]);
    return values.sort((a, b) => a - b)[4];
  };
  const reference = lightOf(Math.min(height - 1, Math.round(unit * 0.12)));
  const inkAt = (x: number, y: number) => {
    const i = y * width + x;
    return Math.max(0, 225 - (grey[i - width - 1] + grey[i - width] + grey[i - width + 1] + grey[i - 1] + grey[i] + grey[i + 1]
      + grey[i + width - 1] + grey[i + width] + grey[i + width + 1]) / 9);
  };
  /** Words fill the middle and have gaps in between. Arrows stand at the sides, a bolt is a dot, and the edge of the sign is thin. */
  const isPrint = (top: number, bottom: number): boolean => {
    const columns = new Float32Array(right - left + 1);
    let darkest = 0;
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const ink = inkAt(x, y);
        columns[x - left] += ink;
        if (ink > darkest) darkest = ink;
      }
    }
    const full = columns.map(ink => ink / (darkest * (bottom - top + 1)));
    const inked = full.filter(share => share > 0.12);
    const thick = inked.reduce((sum, share) => sum + share, 0) / inked.length;
    const inMiddle = full.subarray(Math.floor(full.length * 0.25), Math.ceil(full.length * 0.75));
    if (thick < 0.28 || inMiddle.filter(share => share > 0.12).length < inMiddle.length * 0.5) return false;
    const fullest = Math.max(...full);
    let strokes = 0;
    let wide = 0;
    for (const share of full) {
      if (wide === 0 && share > fullest * 0.6) strokes++;
      wide = share > fullest * (wide > 0 ? 0.4 : 0.6) ? wide + 1 : 0;
      // Dark to both sides of the post: the gap between two plates
      if (wide > unit * 0.55) return false;
    }
    return strokes >= 2;
  };
  const rows: [number, number][] = [];
  const totals = new Float32Array(height);
  const isLine = (tall: number) => tall >= unit * 0.18 && tall <= unit * 0.62;
  let from = -1;
  const close = (top: number, end: number) => {
    const tall = end - top;
    if (isLine(tall)) {
      if (isPrint(top, end - 1)) rows.push([top, end - 1]);
      return;
    }
    if (tall < unit * 0.62 || tall > unit * 1.1) return;
    // "MON-FRI" over "LUN-VEN", run together on a blurred photo: there's less ink between them
    let middle = top + Math.round(tall * 0.3);
    for (let y = middle; y < top + tall * 0.7; y++) if (totals[y] < totals[middle]) middle = y;
    const fullest = (a: number, b: number) => Math.max(...totals.subarray(a, b));
    if (totals[middle] < 0.6 * Math.min(fullest(top, middle), fullest(middle, end))) [[top, middle], [middle, end]].forEach(([a, b]) => { if (isLine(b - a) && isPrint(a, b - 1)) rows.push([a, b - 1]); });
  };
  for (let y = 1; y < height - 1; y++) {
    const light = lightOf(y);
    if (light < reference * 0.66 || light > reference * 1.5) break;
    for (let x = left; x <= right; x++) totals[y] += inkAt(x, y);
    if (totals[y] / (right - left + 1) > 7) {
      if (from < 0) from = y;
    } else if (from >= 0) {
      close(from, y);
      from = -1;
    }
  }
  return rows;
}
