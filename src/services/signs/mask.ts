import type { SignPicture } from './symbol';
import { groupsOf } from './touch';

/**
 * Which pixels of a photo have the colour of a parking sign, and which of them
 * touch. A phone goes through millions of them, one by one and without a
 * compiler's help: plain numbers and comparisons only, in here.
 */

export const RED = 1;
export const GREEN = 2;
export const BLUE = 3;
export type SignColor = typeof RED | typeof GREEN | typeof BLUE;

/**
 * The colour of each pixel taken as it is: right by day. Sign colours, from fresh to sun-faded
 * and from full sun to dusk. The shape tests weed out everything else.
 */
export function plainMask({ width, height, rgb }: SignPicture): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < mask.length; i++, j += 3) {
    const r = rgb[j];
    const g = rgb[j + 1];
    const b = rgb[j + 2];
    const max = r > g ? (r > b ? r : b) : g > b ? g : b;
    const range = max - (r < g ? (r < b ? r : b) : g < b ? g : b);
    // Too grey or too dark, as most of any photo is
    if (range < 16 || range * 5 < max || max < 28) continue;
    // Hues in degrees from red, green and blue, without the division
    if (max === r) {
      const hue = 60 * (g - b);
      if (hue > -42 * range && hue < 20 * range && range * 25 > max * 6) mask[i] = RED;
    } else if (max === g) {
      const hue = 60 * (b - r);
      if (hue > -25 * range && hue < 70 * range) mask[i] = GREEN;
    } else {
      const hue = 60 * (r - g);
      if (hue < -50 * range) mask[i] = GREEN;
      // Darker than the sky
      else if (hue > -40 * range && hue < 5 * range && range * 20 > max * 9) mask[i] = BLUE;
    }
  }
  return mask;
}

/** Side of the squares in which the light counts as the same, in pixels */
const PATCH = 16;
/** How many of them around count: the white of the plate is right next to the ring */
const AROUND = 2;

/** Share of a patch that may be brighter than its white: the glint of a bolt */
const GLINT = 0.1;

/** What white looks like on a picture, patch by patch */
export interface Light {
  /** How many patches there are side by side, and how wide and high each is */
  columns: number;
  side: number;
  /** Red, green and blue for each patch, row by row */
  white: Uint8Array;
}

/** The white right there in each patch, and how bright it is in its darkest colour */
function whites({ width, height, rgb }: SignPicture): { columns: number; rows: number; own: Uint8Array; least: Uint8Array } {
  const columns = Math.ceil(width / PATCH);
  const rows = Math.ceil(height / PATCH);
  const own = new Uint8Array(columns * rows * 3);
  // White is bright in all three colours, a lamp or an orange plate isn't
  const least = new Uint8Array(columns * rows);
  const counts = new Uint16Array(256);
  const sums = new Uint32Array(256 * 3);
  const next = (width + 1) * 3;
  for (let row = 0; row < rows; row++) {
    const bottom = Math.min(height - 1, (row + 1) * PATCH);
    for (let column = 0; column < columns; column++) {
      const left = column * PATCH;
      const right = Math.min(width - 1, left + PATCH);
      counts.fill(0);
      sums.fill(0);
      for (let y = row * PATCH; y < bottom; y++) {
        const end = (y * width + right) * 3;
        for (let i = (y * width + left) * 3; i < end; i += 3) {
          // Two pixels together, so that a single bright speck isn't white
          const r = (rgb[i] + rgb[i + next]) >> 1;
          const g = (rgb[i + 1] + rgb[i + 1 + next]) >> 1;
          const b = (rgb[i + 2] + rgb[i + 2 + next]) >> 1;
          const low = r < g ? (r < b ? r : b) : g < b ? g : b;
          counts[low]++;
          sums[low * 3] += r;
          sums[low * 3 + 1] += g;
          sums[low * 3 + 2] += b;
        }
      }
      const total = Math.max(0, bottom - row * PATCH) * Math.max(0, right - left);
      if (total === 0) continue;
      let low = 255;
      for (let brighter = counts[low]; low > 0 && brighter <= total * GLINT;) brighter += counts[--low];
      const at = row * columns + column;
      least[at] = low;
      for (let c = 0; c < 3; c++) own[at * 3 + c] = sums[low * 3 + c] / counts[low];
    }
  }
  return { columns, rows, own, least };
}

/**
 * White is the brightest there is in the patches around each one. `near` is only what's right there: that suits a
 * small sign in the blue shade beside a sunny wall, whose white isn't the sign's.
 */
export function lightOf(picture: SignPicture): { around: Light; near: Light } {
  const { columns, rows, own, least } = whites(picture);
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
  return { around: { columns, side: PATCH, white }, near: { columns, side: PATCH, white: own } };
}

/** The same for a whole picture, going by the plate inside a ring. Its middle and radius are in pixels. */
export function lightIn({ width, height, rgb }: SignPicture, x: number, y: number, radius: number): Light {
  const pixels: number[] = [];
  for (let j = Math.max(0, Math.ceil(y - radius)); j <= Math.min(height - 1, y + radius); j++) {
    for (let i = Math.max(0, Math.ceil(x - radius)); i <= Math.min(width - 1, x + radius); i++) {
      if (Math.hypot(i - x, j - y) <= radius) pixels.push((j * width + i) * 3);
    }
  }
  const least = (i: number) => Math.min(rgb[i], rgb[i + 1], rgb[i + 2]);
  // More than a fifth of a ring's inside is the plate itself. The very brightest may be the glint of a bolt
  const plate = pixels.sort((a, b) => least(b) - least(a)).slice(Math.floor(pixels.length * 0.03), Math.ceil(pixels.length * 0.2));
  return { columns: 1, side: Infinity, white: Uint8Array.from([0, 1, 2], c => plate.reduce((sum, i) => sum + rgb[i + c], 0) / Math.max(1, plate.length)) };
}

/** How much redder or greener than the plate a ring is at least, behind a windshield or on a sign the sun has bleached */
const FAINT = 0.045;

/**
 * The colour of each pixel next to the white around it. A street lamp makes a
 * red ring brown and a white plate yellow, but the ring is still redder than the plate.
 * `faint` holds everything that is redder or greener at all: bricks and lawns too, so it takes more than a ring there.
 */
export function badLightMask({ width, height, rgb }: SignPicture, { columns, side, white }: Light): { mask: Uint8Array; faint: Uint8Array } {
  const mask = new Uint8Array(width * height);
  const faint = new Uint8Array(width * height);
  const down = width * 3;
  for (let y = 1; y < height - 1; y++) {
    const row = Math.floor(y / side) * columns;
    let to = 1;
    for (let column = 0; to < width - 1; column++) {
      let x = to;
      to = Math.min(width - 1, (column + 1) * side);
      const at = (row + column) * 3;
      if (white[at] < 24 || white[at + 1] < 24 || white[at + 2] < 12) continue;
      const red = 1 / (6 * white[at]);
      const green = 1 / (6 * white[at + 1]);
      const blue = 1 / (6 * white[at + 2]);
      for (let i = (y * width + x) * 3; x < to; x++, i += 3) {
        // Grain in a dark photo evens out over the pixels around
        const r = (2 * rgb[i] + rgb[i - 3] + rgb[i + 3] + rgb[i - down] + rgb[i + down]) * red;
        const g = (2 * rgb[i + 1] + rgb[i - 2] + rgb[i + 4] + rgb[i + 1 - down] + rgb[i + 1 + down]) * green;
        const b = (2 * rgb[i + 2] + rgb[i - 1] + rgb[i + 5] + rgb[i + 2 - down] + rgb[i + 2 + down]) * blue;
        const max = r > g ? (r > b ? r : b) : g > b ? g : b;
        const range = max - (r < g ? (r < b ? r : b) : g < b ? g : b);
        if (range <= max * FAINT) continue;
        if (max === r) {
          if (r - (g + b) / 2 > FAINT * r && 60 * (g - b) < range * 24) faint[y * width + x] = RED;
        // Ottawa's green has some blue in it, but never more than green
        } else if (max === g && g - r > FAINT * g && g - b > range * 0.15) faint[y * width + x] = GREEN;
        if (range < 0.09 || range < max * 0.16) continue;
        if (max === r) {
          const hue = 60 * (g - b);
          if (hue > -45 * range && hue < 24 * range) mask[y * width + x] = RED;
        } else if (max === g ? 60 * (b - r) > -30 * range : 60 * (r - g) < -45 * range) mask[y * width + x] = GREEN;
      }
    }
  }
  return { mask, faint };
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

/** Groups of touching pixels of one colour. A gap of one pixel, from glare or a scratch, still counts as touching. `reach` allows wider ones. */
export function blobsOf(mask: Uint8Array, width: number, height: number, color: SignColor, smallest: number, reach = 2): Blob[] {
  const starts: number[] = [];
  const ends: number[] = [];
  const firstOn = new Int32Array(height + 1);
  let row = 0;
  for (let at = mask.indexOf(color); at >= 0;) {
    const y = Math.floor(at / width);
    while (row < y) firstOn[++row] = starts.length;
    const edge = (y + 1) * width;
    let last = at;
    let next = at + 1;
    for (; next < edge && next - last <= reach; next++) if (mask[next] === color) last = next;
    starts.push(at - y * width);
    ends.push(last - y * width);
    at = next < mask.length ? mask.indexOf(color, next) : -1;
  }
  while (row < height) firstOn[++row] = starts.length;
  const group = groupsOf(starts, ends, firstOn, reach);

  const blobs = new Map<number, Blob>();
  for (let y = 0; y < height; y++) {
    for (let run = firstOn[y]; run < firstOn[y + 1]; run++) {
      const blob = blobs.get(group[run]);
      if (!blob) blobs.set(run, { left: starts[run], right: ends[run], top: y, bottom: y, from: [], to: [] });
      else {
        if (starts[run] < blob.left) blob.left = starts[run];
        if (ends[run] > blob.right) blob.right = ends[run];
        blob.bottom = y;
      }
    }
  }
  const large = [...blobs].filter(([, { left, right, top, bottom }]) => bottom - top + 1 >= smallest && right - left + 1 >= smallest * 0.5);
  for (const [first, { top, bottom, from, to }] of large) {
    for (let y = top; y <= bottom; y++) {
      from.push(width);
      to.push(-1);
      for (let run = firstOn[y]; run < firstOn[y + 1]; run++) {
        if (group[run] !== first) continue;
        if (to[y - top] < 0) from[y - top] = starts[run];
        to[y - top] = ends[run];
      }
    }
  }
  return large.map(([, blob]) => blob);
}
