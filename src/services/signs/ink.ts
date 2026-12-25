import type { SignPicture } from './symbol';

/**
 * The print on a sign, whatever the light: 255 is the plate's own colour right
 * there, 0 the black of its letters.
 */
export interface GreyPicture { width: number; height: number; grey: Uint8Array }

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
export function flatten(picture: SignPicture, width: number, stroke: number): GreyPicture {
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
  return { width, height, grey };
}

/**
 * Where lines of print run between two columns, whatever they say. An arrow, a
 * bolt or the edge of the sign has too few strokes side by side to be one.
 */
export function printRows({ width, height, grey }: GreyPicture, left: number, right: number, smallest: number): [top: number, bottom: number][] {
  const rows: [number, number][] = [];
  let from = -1;
  let last = -1;
  const close = () => {
    if (from >= 0 && last - from + 1 >= smallest) rows.push([from, last]);
    from = -1;
  };
  for (let y = 1; y < height - 1; y++) {
    let strokes = 0;
    let dark = false;
    for (let x = Math.max(1, Math.round(left)); x < Math.min(width - 1, right); x++) {
      const i = y * width + x;
      const value = (grey[i - width] + grey[i - 1] + grey[i] * 2 + grey[i + 1] + grey[i + width]) / 6;
      const now = value < (dark ? 200 : 165);
      if (now && !dark) strokes++;
      dark = now;
    }
    if (strokes >= 4) {
      if (from < 0) from = y;
      last = y;
    } else if (y - last > smallest * 0.25) close();
  }
  close();
  return rows;
}
