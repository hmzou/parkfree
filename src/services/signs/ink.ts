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

/** The brightest (or darkest) value within `reach` pixels to either side, along one line of a picture. */
function extreme(from: Float32Array, to: Float32Array, start: number, step: number, length: number, reach: number, sign: 1 | -1) {
  // The places that can still be the best one of a window, best first
  const queue = new Int32Array(length);
  let first = 0;
  let last = 0;
  for (let at = 0; at < length + reach; at++) {
    if (at < length) {
      const value = from[start + at * step] * sign;
      while (last > first && from[start + queue[last - 1] * step] * sign <= value) last--;
      queue[last++] = at;
    }
    const middle = at - reach;
    if (middle < 0) continue;
    while (queue[first] < middle - reach) first++;
    to[start + middle * step] = from[start + queue[first] * step];
  }
}

function spread(picture: Float32Array, width: number, height: number, reach: number, sign: 1 | -1): Float32Array {
  const rows = new Float32Array(picture.length);
  const out = new Float32Array(picture.length);
  for (let y = 0; y < height; y++) extreme(picture, rows, y * width, 1, width, reach, sign);
  for (let x = 0; x < width; x++) extreme(rows, out, x, width, height, reach, sign);
  return out;
}

/** How light each pixel is, on a picture made this wide */
function lightness({ width, height, rgb }: SignPicture, wide: number): { light: Float32Array; tall: number } {
  const tall = Math.max(1, Math.round((height * wide) / width));
  const at = (x: number, y: number) => {
    const i = (y * width + x) * 3;
    return rgb[i] * 0.3 + rgb[i + 1] * 0.59 + rgb[i + 2] * 0.11;
  };
  const light = new Float32Array(wide * tall);
  for (let y = 0; y < tall; y++) {
    const py = Math.min(height - 1, Math.max(0, ((y + 0.5) * height) / tall - 0.5));
    const [top, low] = [Math.floor(py), py - Math.floor(py)];
    const under = Math.min(height - 1, top + 1);
    for (let x = 0; x < wide; x++) {
      const px = Math.min(width - 1, Math.max(0, ((x + 0.5) * width) / wide - 0.5));
      const [left, right] = [Math.floor(px), px - Math.floor(px)];
      const beside = Math.min(width - 1, left + 1);
      light[y * wide + x] = (at(left, top) * (1 - right) + at(beside, top) * right) * (1 - low)
        + (at(left, under) * (1 - right) + at(beside, under) * right) * low;
    }
  }
  return { light, tall };
}

/**
 * Evens out the light on a close-up, made this wide. Dark shapes less than
 * `stroke` pixels thick count as print.
 */
export function flatten(picture: SignPicture, width: number, stroke: number): Print {
  const { light, tall: height } = lightness(picture, width);
  // Specks of a dark photo are no white
  const calm = light.slice();
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      calm[i] = (light[i - width - 1] + light[i - width] + light[i - width + 1] + light[i - 1] + light[i] + light[i + 1]
        + light[i + width - 1] + light[i + width] + light[i + width + 1]) / 9;
    }
  }
  // Growing the bright parts swallows the print; shrinking them again keeps a bright sky off the plate
  const reach = Math.max(1, Math.round(stroke / 2));
  const plate = spread(spread(calm, width, height, reach, 1), width, height, reach, -1);
  const grey = new Uint8Array(light.length);
  for (let i = 0; i < grey.length; i++) grey[i] = Math.max(0, Math.min(255, Math.round((light[i] / Math.max(1, plate[i])) * 268)));
  return { width, height, grey, plate };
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
    let isStroke = false;
    for (const share of full) {
      if (!isStroke && share > fullest * 0.6) strokes++;
      isStroke = share > fullest * (isStroke ? 0.4 : 0.6);
    }
    return strokes >= 2;
  };
  const rows: [number, number][] = [];
  let from = -1;
  const close = (y: number) => {
    const tall = y - from;
    if (from >= 0 && tall >= unit * 0.18 && tall <= unit * 0.62 && isPrint(from, y - 1)) rows.push([from, y - 1]);
    from = -1;
  };
  for (let y = 1; y < height - 1; y++) {
    const light = lightOf(y);
    if (light < reference * 0.66 || light > reference * 1.5) break;
    let total = 0;
    for (let x = left; x <= right; x++) total += inkAt(x, y);
    if (total / (right - left + 1) > 7) {
      if (from < 0) from = y;
    } else close(y);
  }
  return rows;
}
