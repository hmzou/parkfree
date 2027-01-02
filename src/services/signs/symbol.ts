import type { SignArrow } from './arrow';
import { badLightMask, Blob, blobsOf, BLUE, GREEN, Light, lightIn, lightOf, plainMask, RED, SignColor } from './mask';
import type { SignAction } from './plate';
import { circleShare, Plane, planeOf, pointOn, ringShare, turnedBy, Vector } from './ring';

/**
 * Finds the symbols on a photographed parking sign by colour and shape: a red
 * ring with a slash forbids, a green ring allows. What's inside is compared with
 * the two shapes the official signs use, the letter P and the "no stopping"
 * octagon, so "no left turn" and the like aren't taken for a parking sign.
 * Below a crossed-out P, a wheelchair or a car says whom the space is kept for.
 *
 * A sign is seldom photographed from straight ahead. Its ring shows how it lies
 * on the photo (ring.ts), so everything is compared as if it were.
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
  /** How the sign lies on the photo, in shares of its width and height. Unknown for a blue square. */
  plane?: Plane;
  /** How light its black is next to its white: near 0 on a clear photo, about half behind a windshield or in fog */
  veil?: number;
  /** Which way the arrows on its plate point, if any were seen */
  arrow?: SignArrow;
  /** The next sign starts right below the ring, so there's no room for words */
  bare?: boolean;
}

/** Pixels on the picture's long side: enough for a sign across the street */
export const PICTURE_SIZE = 960;
/** The same for a close-up of one sign */
export const CLOSE_UP_SIZE = 640;
/** A ring smaller than this share of the picture's long side is too far away to read. */
const MIN_SIZE = 0.025;
/** The part of the disc the ring itself never reaches */
const INNER = 0.66;
/** From the middle of the slash to where its red no longer shows */
const BESIDE_SLASH = 0.15;
/** How alike a shape has to be, and how much more so than the other one */
const ENOUGH = 0.8;
const APART = 0.06;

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
interface Match { score: number; turn: number }

/** How well the dark cells match a shape, 1 being perfect, and how far it's turned then, in radians. */
function likeness(cells: Cell[], partAt: (u: number, v: number) => number, turns: number[]): Match {
  const best: Match = { score: 0, turn: turns[0] };
  for (const turn of turns) {
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    for (const du of [-0.06, 0, 0.06]) {
      for (const dv of [-0.06, 0, 0.06]) {
        const right = [0, 0, 0, 0, 0];
        const total = [0, 0, 0, 0, 0];
        for (const { u, v, dark } of cells) {
          const part = partAt(u * cos + v * sin + du, v * cos - u * sin + dv);
          total[part]++;
          if (dark === (part > 0)) right[part]++;
        }
        const darkTotal = cells.length - total[0];
        if (total[0] === 0 || darkTotal === 0) continue;
        // An arrow has the stem and the top bar of a P, but not the rest of it
        if (total.some((count, part) => part > 0 && count > 2 && right[part] < count / 2)) continue;
        // Dark and light count the same, or a mostly white disc would match anything mostly white
        const darkRight = right[1] + right[2] + right[3] + right[4];
        const score = (right[0] / total[0] + darkRight / darkTotal) / 2;
        if (score > best.score) Object.assign(best, { score, turn });
      }
    }
  }
  return best;
}

const SLASH_TILTS = [10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80];
/** Nobody holds a phone more askew than this */
const GREEN_TURNS = [-0.5, -0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4, 0.5];

/** The direction the slash really runs in, from all its pixels. `tilt` is about right already. */
function slashAngle(isColor: (u: number, v: number) => boolean, tilt: number): number {
  let angle = (tilt * Math.PI) / 180;
  for (let round = 0; round < 2; round++) {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    let [weight, slope] = [0, 0];
    for (let along = -0.6; along <= 0.6; along += 0.06) {
      for (let beside = -0.24; beside <= 0.24; beside += 0.04) {
        if (!isColor(along * cos - beside * sin, along * sin + beside * cos)) continue;
        weight += along * along;
        slope += along * beside;
      }
    }
    if (weight > 0) angle += Math.atan2(slope, weight);
  }
  return angle;
}

type Candidate = SignSymbol & { score: number };

/** The symbol in a group of red or green pixels, or null for anything that isn't one. */
function symbolIn(blob: Blob, color: typeof RED | typeof GREEN, mask: Uint8Array, { width, height, rgb }: SignPicture, faint: boolean): Candidate | null {
  const isAt = (x: number, y: number) => {
    const [i, j] = [Math.round(x), Math.round(y)];
    return i >= 0 && j >= 0 && i < width && j < height && mask[j * width + i] === color;
  };
  const plane = planeOf(blob, isAt);
  if (!plane) return null;
  const { across, down } = plane;
  const isColor = (u: number, v: number) => isAt(
    plane.x + u * across[0] + v * down[0], plane.y + u * across[1] + v * down[1],
  );
  if (ringShare(isColor) < 0.85) return null;
  // So many things are a little red or green that a faint ring has to stand out from both sides, but for its slash
  if (faint && (circleShare(isColor, 1.18) > 0.08 || circleShare(isColor, 0.58) > 0.25)) return null;
  const [w, h] = [2 * Math.hypot(across[0], down[0]), 2 * Math.hypot(across[1], down[1])];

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
      if (u * u + v * v > INNER * INNER) continue;
      const [x, y] = pointOn(plane, u, v).map(Math.round);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      inside++;
      if (mask[y * width + x] === color) colored++;
      else samples.push({ u, v, light: lightAt(y * width + x) });
    }
  }
  // Stop signs and "do not enter" are solid
  if (samples.length < 20 || colored / inside > 0.6) return null;

  const slash = SLASH_TILTS.map(tilt => ({ tilt, share: lineShare(isColor, tilt) }))
    .reduce((best, next) => (next.share > best.share ? next : best));
  // The body of a green car runs from side to side too, but not quite to the ring. A faint slash gets lost on the black behind it
  const hasSlash = slash.share >= (color === GREEN ? 0.9 : faint ? 0.35 : 0.6) && slash.share > lineShare(isColor, slash.tilt - 90) + 0.2;
  // A red ring that crosses nothing out, or a crossed-out green one, is another kind of sign
  if (hasSlash !== (color === RED)) return null;
  const angle = slashAngle(isColor, slash.tilt);

  const lights = samples.map(({ light }) => light).sort((x, y) => x - y);
  const black = percentile(lights, 0.05);
  const white = percentile(lights, 0.95);
  // Beside the slash, a blurred photo mixes its red into the white
  const cells = samples
    .filter(({ u, v }) => color === GREEN || Math.abs(u * Math.sin(angle) - v * Math.cos(angle)) > BESIDE_SLASH)
    .map(({ u, v, light }) => ({ u, v, dark: light < (black + white) / 2 }));
  // With nothing darker than the rest there is no shape to compare
  const contrast = (white - black) / Math.max(white, 1);
  // On an upright sign the slash runs at 45 degrees
  const turned = angle - Math.PI / 4;
  const isFlat = contrast < (faint ? 0.15 : 0.25);
  const none: Match = { score: 0, turn: color === RED ? turned : 0 };
  const turns = color === RED ? [turned, turned - 0.1, turned + 0.1] : GREEN_TURNS;
  // A letter on a green awning can look like a narrow P, and "parking allowed" is the wrong thing to guess
  const letters = color === RED ? [letterP, narrowP] : [letterP];
  const letter = isFlat ? none : letters.map(shape => likeness(cells, shape, turns)).reduce((a, b) => (b.score > a.score ? b : a));
  const block = isFlat || color === GREEN ? none : likeness(cells, octagon, turns);

  let action: SignAction | null = null;
  if (Math.max(letter.score, block.score) >= ENOUGH && Math.abs(letter.score - block.score) >= APART) {
    if (block.score > letter.score) action = 'noStopping';
    else action = color === GREEN ? 'parking' : 'noParking';
  }
  // Leaves, bricks and red letters have no white on both sides of a ring
  if (!action && (circleShare(isColor, 1.18) > 0.3 || circleShare(isColor, 0.58) > 0.4)) return null;
  // Quebec draws the wheelchair in black and the electric car in the ring's own green
  const shows = color === RED || action ? undefined
    : colored / inside > 0.15 ? 'car'
    : contrast > 0.25 ? 'wheelchair' : undefined;

  const upright = turnedBy(plane, color === RED ? turned : action ? letter.turn : 0);
  const share = ([x, y]: Vector): Vector => [x / width, y / height];
  return {
    color: color === RED ? 'red' : 'green',
    action,
    ...(shows ? { shows } : {}),
    ...(action ? { veil: black / Math.max(white, 1) } : {}),
    x: (plane.x - w / 2) / width,
    y: (plane.y - h / 2) / height,
    width: w / width,
    height: h / height,
    // Seen from the side, it can only be read as well as its short side allows
    pixels: Math.round((2 * Math.abs(across[0] * down[1] - across[1] * down[0])) / Math.max(Math.hypot(...across), Math.hypot(...down))),
    plane: { x: plane.x / width, y: plane.y / height, across: share(upright.across), down: share(upright.down) },
    score: Math.max(letter.score, block.score) + (action ? 1 : 0),
  };
}

/** Ontario's wheelchair. Under a crooked photo's crossed-out P it only shows on the straightened close-up. */
function squareIn({ left, right, top, bottom }: Blob, mask: Uint8Array, { width, height }: SignPicture): Candidate | null {
  const [w, h] = [right - left + 1, bottom - top + 1];
  if (w / h < 0.42 || w / h > 1.5) return null;
  const isColor = (u: number, v: number) => {
    const x = Math.round((left + right + u * w) / 2);
    const y = Math.round((top + bottom + v * h) / 2);
    return x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === BLUE;
  };
  if (!isWheelchairSquare(isColor)) return null;
  const place = { x: left / width, y: top / height, width: w / width, height: h / height, pixels: Math.min(w, h) };
  return { color: 'blue', action: null, shows: 'wheelchair', ...place, score: 0 };
}

/** Whether two finds are the same thing on the photo */
export function isSame(a: Box, b: Box): boolean {
  return Math.abs(a.x + a.width / 2 - b.x - b.width / 2) < b.width / 2 && Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < b.height / 2;
}

/** A ring on the picture, in pixels */
export interface Known { x: number; y: number; radius: number }

/**
 * A red ring right above or below a known one, as large as that, is a sign too, even when it's too blurred to tell which.
 * Stop signs are red all over, and around red words there are more of them.
 */
function unclearRing({ left, right, top, bottom }: Blob, mask: Uint8Array, { width, height }: SignPicture, { x, radius }: Known): Candidate | null {
  const [w, h] = [right - left + 1, bottom - top + 1];
  const center = { x: (left + right) / 2, y: (top + bottom) / 2 };
  if (Math.min(w, h) < radius * 1.3 || Math.max(w, h) > radius * 2.7 || Math.abs(center.x - x) > radius * 0.7) return null;
  const isRed = (u: number, v: number) => {
    const [i, j] = [Math.round(center.x + (u * w) / 2), Math.round(center.y + (v * h) / 2)];
    return i >= 0 && j >= 0 && i < width && j < height && mask[j * width + i] === RED;
  };
  let [inside, red] = [0, 0];
  for (let v = -INNER; v <= INNER; v += 0.12) {
    for (let u = -INNER; u <= INNER; u += 0.12) {
      if (u * u + v * v > INNER * INNER) continue;
      inside++;
      if (isRed(u, v)) red++;
    }
  }
  if (ringShare(isRed) < 0.75 || red / inside > 0.75 || circleShare(isRed, 1.3) > 0.15) return null;
  return {
    color: 'red', action: null, pixels: Math.min(w, h), score: 0,
    x: left / width, y: top / height, width: w / width, height: h / height,
    plane: { x: center.x / width, y: center.y / height, across: [w / 2 / width, 0], down: [0, h / 2 / height] },
  };
}

/** With a `known` ring, looks for others on its post. They hang in the same light. */
export function findSymbols(picture: SignPicture, known?: Known): SignSymbol[] {
  const { width, height } = picture;
  const smallest = Math.max(12, MIN_SIZE * Math.max(width, height));
  const found: Candidate[] = [];
  const search = (mask: Uint8Array, colors: SignColor[], faint = false, needsLetter = faint) => {
    for (const color of colors) {
      for (const blob of blobsOf(mask, width, height, color, smallest, faint ? 3 : 2)) {
        const next = color === BLUE ? squareIn(blob, mask, picture) : symbolIn(blob, color, mask, picture, faint);
        // Bricks are as red as a faint ring and lawns as green, so there it takes a letter inside
        if (!next || (needsLetter && !next.action)) continue;
        const at = found.findIndex(other => isSame(next, other));
        if (at < 0) found.push(next);
        else if (next.score > found[at].score && !(faint && found[at].action)) found[at] = next;
      }
    }
  };
  search(plainMask(picture), [RED, GREEN, BLUE]);
  // Street lamps and dusk change colours too much for that
  const searchIn = (light: Light, needsLetter = false) => {
    const { mask, faint } = badLightMask(picture, light);
    search(mask, [RED, GREEN], false, needsLetter);
    // Behind a windshield there is hardly any colour left
    search(faint, [RED, GREEN], true);
    return faint;
  };
  const { around, near } = lightOf(picture);
  searchIn(around);
  // Next to itself, the middle of a stop sign isn't red: that makes a ring of it
  if (known || !found.some(({ action }) => action)) searchIn(near, true);
  if (known) {
    const red = searchIn(lightIn(picture, known.x, known.y, known.radius * INNER));
    for (const blob of blobsOf(red, width, height, RED, known.radius)) {
      const ring = unclearRing(blob, red, picture, known);
      if (ring && !found.some(other => isSame(ring, other) || isSame(other, ring))) found.push(ring);
    }
  }
  return found
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map(({ score, ...symbol }) => symbol);
}
