import type { SignAction } from './plate';

/**
 * Finds the symbols on a photographed parking sign by colour and shape: a red
 * ring with a slash forbids, a green ring allows. What's inside is compared with
 * the two shapes the official signs use, the letter P and the "no stopping"
 * octagon, so "no left turn" and the like aren't taken for a parking sign.
 * Below a crossed-out P, a wheelchair or a car says whom the space is kept for.
 *
 * Works on a small copy of the photo (PICTURE_SIZE), on the phone itself, with
 * nothing sent anywhere.
 */
export interface SignPicture {
  width: number;
  height: number;
  /** Red, green, blue for each pixel, row by row */
  rgb: Uint8Array;
}

/** Where something is on the photo, as shares of its width and height */
export interface Box { x: number; y: number; width: number; height: number }

export interface SignSymbol extends Box {
  color: 'red' | 'green' | 'blue';
  /** Null when the ring is clear but what's inside isn't */
  action: SignAction | null;
  /** What a green ring or a blue square shows, if it isn't a P. Only means something below a crossed-out P. */
  shows?: 'wheelchair' | 'car';
  /** How wide it is in pixels, on the closest look at it */
  pixels?: number;
}

/** Pixels on the picture's long side: enough for a sign across the street */
export const PICTURE_SIZE = 960;
/** The same for a close-up of one sign */
export const CLOSE_UP_SIZE = 640;
/** A ring smaller than this share of the picture's long side is too far away to read. */
const MIN_SIZE = 0.025;
const DIRECTIONS = 48;
/** The part of the disc the ring itself never reaches */
const INNER = 0.66;
/** From the middle of the slash to where its red no longer shows */
const BESIDE_SLASH = 0.15;
/** How alike a shape has to be, and how much more so than the other one */
const ENOUGH = 0.8;
const APART = 0.06;

const RED = 1;
const GREEN = 2;
const BLUE = 3;

/** Sign colours, from fresh to sun-faded and from full sun to dusk. The shape tests weed out everything else. */
function colorOf(r: number, g: number, b: number): 0 | typeof RED | typeof GREEN | typeof BLUE {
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

interface Blob { left: number; right: number; top: number; bottom: number; count: number }

/** Groups of touching pixels of one colour. A gap of one pixel, from glare or a scratch, still counts as touching. */
function blobsOf(mask: Uint8Array, width: number, height: number, color: number): Blob[] {
  const seen = new Uint8Array(mask.length);
  const stack: number[] = [];
  const blobs: Blob[] = [];
  for (let first = 0; first < mask.length; first++) {
    if (mask[first] !== color || seen[first]) continue;
    const blob: Blob = { left: width, right: 0, top: height, bottom: 0, count: 0 };
    seen[first] = 1;
    stack.push(first);
    while (stack.length > 0) {
      const at = stack.pop()!;
      const x = at % width;
      const y = (at - x) / width;
      blob.count++;
      blob.left = Math.min(blob.left, x);
      blob.right = Math.max(blob.right, x);
      blob.top = Math.min(blob.top, y);
      blob.bottom = Math.max(blob.bottom, y);
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (mask[next] === color && !seen[next]) {
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
    }
    blobs.push(blob);
  }
  return blobs;
}

/** Share of directions in which the edge of the ring is there. */
function ringShare(isColor: (u: number, v: number) => boolean): number {
  let found = 0;
  for (let i = 0; i < DIRECTIONS; i++) {
    const angle = (2 * Math.PI * i) / DIRECTIONS;
    for (let radius = 0.98; radius >= 0.74; radius -= 0.04) {
      if (isColor(radius * Math.cos(angle), radius * Math.sin(angle))) {
        found++;
        break;
      }
    }
  }
  return found / DIRECTIONS;
}

/** Share of a line through the middle that has the colour, `tilt` degrees below horizontal. */
function lineShare(isColor: (u: number, v: number) => boolean, tilt: number): number {
  const angle = (tilt * Math.PI) / 180;
  let found = 0;
  const steps = 24;
  for (let i = 0; i < steps; i++) {
    const radius = -0.62 + (1.24 * i) / (steps - 1);
    if (isColor(radius * Math.cos(angle), radius * Math.sin(angle))) found++;
  }
  return found / steps;
}

/** Ontario's wheelchair: a square, blue to its corners, with something lighter in the middle. */
function isWheelchairSquare(isColor: (u: number, v: number) => boolean): boolean {
  let edge = 0;
  let figure = 0;
  const steps = 12;
  for (let i = 0; i < steps; i++) {
    const along = -0.84 + (1.68 * i) / (steps - 1);
    for (const [u, v] of [[along, -0.84], [along, 0.84], [-0.84, along], [0.84, along]]) if (isColor(u, v)) edge++;
    for (let j = 0; j < steps; j++) if (!isColor(along * 0.75, -0.63 + (1.26 * j) / (steps - 1))) figure++;
  }
  return edge / (steps * 4) > 0.85 && figure / (steps * steps) > 0.1 && figure / (steps * steps) < 0.7;
}

function percentile(values: number[], share: number): number {
  return values[Math.min(values.length - 1, Math.floor(values.length * share))];
}

// The official shapes, measured from the manual: the ring's outer edge is at 1, v points down

// 0 where the shape is light; its dark parts are numbered from 1

function letterP(u: number, v: number): number {
  if (u < -0.33 || v < -0.5 || v > 0.5) return 0;
  if (u < -0.12) return 1;
  if (v > 0.17) return 0;
  // The bowl, and the hole in it
  const bend = (v + 0.165) / 0.335;
  if (u > 0.29 + 0.21 * Math.sqrt(Math.max(0, 1 - bend * bend))) return 0;
  if (v < -0.27) return 2;
  if (v > 0) return 3;
  return u > 0.29 ? 4 : 0;
}

/** Some signs, many of Quebec's among them, have a narrower P. Measured from photos. */
function narrowP(u: number, v: number): number {
  return letterP(u * 1.4 + 0.076, v);
}

function octagon(u: number, v: number): number {
  return Math.abs(u) < 0.53 && Math.abs(v) < 0.53 && Math.abs(u) + Math.abs(v) < 0.75 ? 1 : 0;
}

interface Cell { u: number; v: number; dark: boolean }

/**
 * How well the dark cells match a shape, 1 being perfect. `turned` is how far the
 * sign is turned, in radians. A sign seen from the side can also lean.
 */
function likeness(cells: Cell[], partAt: (u: number, v: number) => number, turned: number, fromSide: boolean): number {
  let best = 0;
  for (const turn of [turned - 0.12, turned, turned + 0.12]) {
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    for (const lean of fromSide ? [-0.3, -0.15, 0, 0.15, 0.3] : [0]) {
      for (const du of [-0.06, 0, 0.06]) {
        for (const dv of [-0.06, 0, 0.06]) {
          const right = [0, 0, 0, 0, 0];
          const total = [0, 0, 0, 0, 0];
          for (const { u, v, dark } of cells) {
            const down = v * cos - u * sin;
            const part = partAt(u * cos + v * sin + lean * down + du, down + dv);
            total[part]++;
            if (dark === (part > 0)) right[part]++;
          }
          const darkTotal = cells.length - total[0];
          if (total[0] === 0 || darkTotal === 0) continue;
          // An arrow has the stem and the top bar of a P, but not the rest of it
          if (total.some((count, part) => part > 0 && count > 2 && right[part] < count / 2)) continue;
          // Dark and light count the same, or a mostly white disc would match anything mostly white
          const darkRight = right[1] + right[2] + right[3] + right[4];
          best = Math.max(best, (right[0] / total[0] + darkRight / darkTotal) / 2);
        }
      }
    }
  }
  return best;
}

export function findSymbols({ width, height, rgb }: SignPicture): SignSymbol[] {
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) mask[i] = colorOf(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);

  const smallest = Math.max(12, MIN_SIZE * Math.max(width, height));
  const symbols: SignSymbol[] = [];
  for (const color of [RED, GREEN, BLUE] as const) {
    for (const blob of blobsOf(mask, width, height, color)) {
      const w = blob.right - blob.left + 1;
      const h = blob.bottom - blob.top + 1;
      // Seen from the side a ring gets narrow, never this flat
      if (h < smallest || w < smallest * 0.5 || w / h < 0.42 || w / h > 1.5) continue;

      const cx = (blob.left + blob.right) / 2;
      const cy = (blob.top + blob.bottom) / 2;
      const indexAt = (u: number, v: number) => {
        const x = Math.round(cx + (u * w) / 2);
        const y = Math.round(cy + (v * h) / 2);
        return x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x;
      };
      const isColor = (u: number, v: number) => {
        const at = indexAt(u, v);
        return at >= 0 && mask[at] === color;
      };
      const place = {
        x: blob.left / width, y: blob.top / height, width: w / width, height: h / height, pixels: Math.min(w, h),
      };
      if (color === BLUE) {
        if (isWheelchairSquare(isColor)) symbols.push({ color: 'blue', action: null, shows: 'wheelchair', ...place });
        continue;
      }
      if (ringShare(isColor) < 0.85) continue;

      // Grain in a dark photo evens out over a few pixels
      const reach = Math.floor(Math.min(w, h) / 40);
      const lightAt = (at: number) => {
        let sum = 0;
        let count = 0;
        for (let dy = -reach; dy <= reach; dy++) {
          for (let dx = -reach; dx <= reach; dx++) {
            const i = at + dy * width + dx;
            if (i < 0 || i >= mask.length || mask[i] === color) continue;
            sum += rgb[i * 3] * 0.3 + rgb[i * 3 + 1] * 0.59 + rgb[i * 3 + 2] * 0.11;
            count++;
          }
        }
        return sum / count;
      };

      // Everything inside the ring that isn't the slash
      const samples: { u: number; v: number; light: number }[] = [];
      let colored = 0;
      let inside = 0;
      const step = 2 / Math.min(32, Math.max(w, h));
      for (let v = -INNER; v <= INNER; v += step) {
        for (let u = -INNER; u <= INNER; u += step) {
          const at = u * u + v * v > INNER * INNER ? -1 : indexAt(u, v);
          if (at < 0) continue;
          inside++;
          if (mask[at] === color) colored++;
          else samples.push({ u, v, light: lightAt(at) });
        }
      }
      // Stop signs and "do not enter" are solid
      if (samples.length < 20 || colored / inside > 0.6) continue;

      const tilts = [15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75].map(tilt => ({ tilt, share: lineShare(isColor, tilt) }));
      const slash = tilts.reduce((best, next) => (next.share > best.share ? next : best));
      const hasSlash = slash.share >= 0.6 && slash.share > lineShare(isColor, -45) + 0.2;
      // A red ring that crosses nothing out, or a crossed-out green one, is another kind of sign
      if (hasSlash !== (color === RED)) continue;

      const lights = samples.map(({ light }) => light).sort((x, y) => x - y);
      const black = percentile(lights, 0.05);
      const white = percentile(lights, 0.95);
      // Beside the slash, a blurred photo mixes its red into the white
      const [along, down] = [Math.cos((slash.tilt * Math.PI) / 180), Math.sin((slash.tilt * Math.PI) / 180)];
      const cells = samples
        .filter(({ u, v }) => color === GREEN || Math.abs(u * down - v * along) > BESIDE_SLASH)
        .map(({ u, v, light }) => ({ u, v, dark: light < (black + white) / 2 }));
      // With nothing darker than the rest there is no shape to compare
      const contrast = (white - black) / Math.max(white, 1);
      // On an upright sign the slash runs at 45 degrees
      const turned = color === GREEN ? 0 : ((slash.tilt - 45) * Math.PI) / 180;
      const fromSide = w / h < 0.85;
      // A letter on a green awning can look like a narrow P, and "parking allowed" is the wrong thing to guess
      const letters = color === RED ? [letterP, narrowP] : [letterP];
      const letter = contrast < 0.25 ? 0 : Math.max(...letters.map(shape => likeness(cells, shape, turned, fromSide)));
      const block = contrast < 0.25 || color === GREEN ? 0 : likeness(cells, octagon, turned, fromSide);

      let action: SignAction | null = null;
      if (Math.max(letter, block) >= ENOUGH && Math.abs(letter - block) >= APART) {
        if (block > letter) action = 'noStopping';
        else action = color === GREEN ? 'parking' : 'noParking';
      }

      // Quebec draws the wheelchair in black and the electric car in the ring's own green
      const shows = color === RED || action ? undefined
        : colored / inside > 0.15 ? 'car'
        : contrast > 0.25 ? 'wheelchair' : undefined;
      symbols.push({ color: color === RED ? 'red' : 'green', action, ...(shows ? { shows } : {}), ...place });
    }
  }
  return symbols.sort((a, b) => a.y - b.y || a.x - b.x);
}
