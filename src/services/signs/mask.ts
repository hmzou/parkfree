import type { SignPicture } from './symbol';

/** Which pixels of a photo have the colour of a parking sign, and which of them touch. */

export const RED = 1;
export const GREEN = 2;
export const BLUE = 3;
export type SignColor = typeof RED | typeof GREEN | typeof BLUE;

/** Sign colours, from fresh to sun-faded and from full sun to dusk. The shape tests weed out everything else. */
function colorOf(r: number, g: number, b: number): 0 | SignColor {
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  if (max < 28 || range < 16 || range / max < 0.2) return 0;
  if (max === r) {
    const hue = (60 * (g - b)) / range;
    return hue > -42 && hue < 20 && range / max > 0.24 ? RED : 0;
  }
  const hue = max === g ? 120 + (60 * (b - r)) / range : 240 + (60 * (r - g)) / range;
  if (hue > 95 && hue < 190) return GREEN;
  // Darker than the sky
  return hue > 200 && hue < 245 && range / max > 0.45 ? BLUE : 0;
}

/** The colour of each pixel taken as it is: right by day. */
export function plainMask({ width, height, rgb }: SignPicture): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) mask[i] = colorOf(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
  return mask;
}

/** Side of the squares in which the light counts as the same, in pixels */
const PATCH = 16;
/** How many of them around count: the white of the plate is right next to the ring */
const AROUND = 2;

/** What white looks like in each patch of the picture. */
function whiteOf({ width, height, rgb }: SignPicture): { columns: number; white: Uint8Array } {
  const columns = Math.ceil(width / PATCH);
  const rows = Math.ceil(height / PATCH);
  const own = new Uint8Array(columns * rows * 3);
  // White is bright in all three colours, a lamp or an orange plate isn't
  const least = new Uint8Array(columns * rows);
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      // Two pixels together, so that a single bright speck isn't white
      const i = (y * width + x) * 3;
      const j = i + (width + 1) * 3;
      const r = (rgb[i] + rgb[j]) >> 1;
      const g = (rgb[i + 1] + rgb[j + 1]) >> 1;
      const b = (rgb[i + 2] + rgb[j + 2]) >> 1;
      const low = Math.min(r, g, b);
      const at = Math.floor(y / PATCH) * columns + Math.floor(x / PATCH);
      if (low <= least[at]) continue;
      least[at] = low;
      own[at * 3] = r;
      own[at * 3 + 1] = g;
      own[at * 3 + 2] = b;
    }
  }
  const white = new Uint8Array(own.length);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      let best = row * columns + column;
      for (let y = Math.max(0, row - AROUND); y <= Math.min(rows - 1, row + AROUND); y++) {
        for (let x = Math.max(0, column - AROUND); x <= Math.min(columns - 1, column + AROUND); x++) {
          if (least[y * columns + x] > least[best]) best = y * columns + x;
        }
      }
      white.set(own.subarray(best * 3, best * 3 + 3), (row * columns + column) * 3);
    }
  }
  return { columns, white };
}

/**
 * The colour of each pixel next to the white around it. A street lamp makes a
 * red ring brown and a white plate yellow, but the ring is still redder than the plate.
 */
export function badLightMask(picture: SignPicture): Uint8Array {
  const { width, height, rgb } = picture;
  const { columns, white } = whiteOf(picture);
  const mask = new Uint8Array(width * height);
  const down = width * 3;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const at = (Math.floor(y / PATCH) * columns + Math.floor(x / PATCH)) * 3;
      if (white[at] < 24 || white[at + 1] < 24 || white[at + 2] < 12) continue;
      const i = (y * width + x) * 3;
      // Grain in a dark photo evens out over the pixels around
      const r = (2 * rgb[i] + rgb[i - 3] + rgb[i + 3] + rgb[i - down] + rgb[i + down]) / 6 / white[at];
      const g = (2 * rgb[i + 1] + rgb[i - 2] + rgb[i + 4] + rgb[i + 1 - down] + rgb[i + 1 + down]) / 6 / white[at + 1];
      const b = (2 * rgb[i + 2] + rgb[i - 1] + rgb[i + 5] + rgb[i + 2 - down] + rgb[i + 2 + down]) / 6 / white[at + 2];
      const max = Math.max(r, g, b);
      const range = max - Math.min(r, g, b);
      if (range < 0.09 || range / max < 0.16) continue;
      if (max === r) {
        const hue = (60 * (g - b)) / range;
        if (hue > -45 && hue < 24) mask[y * width + x] = RED;
      } else {
        const hue = max === g ? 120 + (60 * (b - r)) / range : 240 + (60 * (r - g)) / range;
        if (hue > 90 && hue < 195) mask[y * width + x] = GREEN;
      }
    }
  }
  return mask;
}

export interface Blob {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Its first and last pixel on each row from the top */
  from: number[];
  to: number[];
}

/** Groups of touching pixels of one colour. A gap of one pixel, from glare or a scratch, still counts as touching. */
export function blobsOf(mask: Uint8Array, width: number, height: number, color: SignColor, smallest: number): Blob[] {
  const seen = new Uint8Array(mask.length);
  const stack: number[] = [];
  const blobs: Blob[] = [];
  const from = new Int32Array(height).fill(width);
  const to = new Int32Array(height).fill(-1);
  for (let first = 0; first < mask.length; first++) {
    if (mask[first] !== color || seen[first]) continue;
    let [left, right, top, bottom] = [width, 0, height, 0];
    seen[first] = 1;
    stack.push(first);
    while (stack.length > 0) {
      const at = stack.pop()!;
      const x = at % width;
      const y = (at - x) / width;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      if (x < from[y]) from[y] = x;
      if (x > to[y]) to[y] = x;
      for (let ny = Math.max(0, y - 2); ny <= Math.min(height - 1, y + 2); ny++) {
        for (let nx = Math.max(0, x - 2); nx <= Math.min(width - 1, x + 2); nx++) {
          const next = ny * width + nx;
          if (mask[next] === color && !seen[next]) {
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
    }
    if (bottom - top + 1 >= smallest && right - left + 1 >= smallest * 0.5) {
      blobs.push({ left, right, top, bottom, from: [...from.subarray(top, bottom + 1)], to: [...to.subarray(top, bottom + 1)] });
    }
    from.fill(width, top, bottom + 1);
    to.fill(-1, top, bottom + 1);
  }
  return blobs;
}
