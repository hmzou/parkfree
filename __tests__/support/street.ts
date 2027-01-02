import type { SignArrow } from '../../src/services/signs/arrow';
import { Eyes, readSigns } from '../../src/services/signs/closeUp';
import type { GreyPicture } from '../../src/services/signs/ink';
import { encodeSign } from '../../src/services/signs/plate';
import { Plane, pointOn } from '../../src/services/signs/ring';
import { needsCheck, ruleOf, scanPlates } from '../../src/services/signs/scan';
import { Part, PhotoLine, placeOn } from '../../src/services/signs/sheet';
import type { SignPicture } from '../../src/services/signs/symbol';
import { BLACK, Color, colorOf, GREEN, letterP, octagon, RED, Symbol, through, WHITE } from './signPhoto';

/**
 * A street with signs, and a phone that looks at it: its text reader only sees
 * letters that are large enough. For tests of the scanner from photo to answer.
 */

/** The photo's own size */
const [WIDTH, HEIGHT] = [480, 640];

export const NO_PARKING: Symbol = { ring: RED, inside: letterP, slash: true };
export const NO_STOPPING: Symbol = { ring: RED, inside: octagon, slash: true };
export const PARKING: Symbol = { ring: GREEN, inside: letterP, slash: false };

/** A row of a sign. Places and sizes are in rings: 1 is from the middle of the ring to its edge. */
export interface Row {
  text: string;
  /** Its middle, below the middle of the ring */
  v: number;
  u?: number;
  height?: number;
  /** What the reader makes of it on each look, one after the other. Null when it sees nothing. */
  read?: (string | null)[];
  upsideDown?: boolean;
  /** Two hours with a dash between them, such as ['600AM', '630PM']: a large 6 with a small 00 above AM beside it */
  raised?: [string, string];
  /** A thin line between the small minutes and the AM or PM */
  underlined?: boolean;
}

export interface StreetSign {
  /** Its ring, as shares of the photo */
  plane: Plane;
  symbol: Symbol | null;
  rows?: Row[];
  /** Ottawa's arrows: short and thick, in one or both corners, this far below the middle of the ring */
  arrows?: { way: SignArrow; v: number };
  plate?: Color;
  /** How far down it goes, in rings */
  end?: number;
}

/** A sign straight ahead. `radius` is its ring's, as a share of the photo's width. */
export const ahead = (x: number, y: number, radius: number): Plane => ({ x, y, across: [radius, 0], down: [0, (radius * WIDTH) / HEIGHT] });

/** The same sign seen from the side, by someone holding the phone at an angle */
export function fromTheSide({ x, y, across: [radius] }: Plane, squeeze: number, lean: number): Plane {
  const [sin, cos] = [Math.sin(lean), Math.cos(lean)];
  const shape = WIDTH / HEIGHT;
  return { x, y, across: [radius * squeeze * cos, radius * squeeze * sin * shape], down: [-radius * sin, radius * cos * shape] };
}

/** The characters whose shapes the app compares itself */
const SHAPES: Record<string, string[]> = {
  0: [' ### ', '#   #', '#   #', '#   #', '#   #', '#   #', ' ### '],
  3: ['#### ', '    #', '    #', ' ### ', '    #', '    #', '#### '],
  6: ['#####', '#    ', '#    ', '#####', '#   #', '#   #', '#####'],
  A: ['  #  ', ' # # ', ' # # ', '#   #', '#####', '#   #', '#   #'],
  P: ['#### ', '#   #', '#   #', '#### ', '#    ', '#    ', '#    '],
  M: ['#   #', '## ##', '# # #', '#   #', '#   #', '#   #', '#   #'],
};
const isIn = (character: string, across: number, down: number) => SHAPES[character][Math.floor(down * 7)]?.[Math.floor(across * 5)] === '#';

/** All others are like an E, one after the other: a reader isn't needed to see that it's print */
const LETTER = 0.18;
const isInk = (s: number, t: number) => s > 0 && s < 0.8 && t > 0 && t < 1 && (s < 0.3 || t < 0.18 || t > 0.82 || Math.abs(t - 0.5) < 0.09);

function isPrinted({ text, v: middle, u: center = 0, height = 0.36, raised, underlined }: Row, u: number, v: number): boolean {
  if (raised) {
    const top = middle - 0.25;
    if (Math.abs(u) < 0.09 && Math.abs(v - middle) < 0.035) return true;
    return raised.some(([hour, ...small], i) => {
      const left = [-1.02, 0.24][i];
      if (underlined && Math.abs(v - middle) < 0.015 && u > left + 0.36 && u < left + 0.72) return true;
      return isIn(hour, (u - left) / 0.32, (v - top) / 0.5)
        || small.some((character, k) => isIn(character, (u - left - [0.38, 0.55][k % 2]) / 0.14, (v - top - (k < 2 ? 0 : 0.3)) / 0.2));
    });
  }
  const at = u - center + (text.length * LETTER) / 2;
  const letter = Math.floor(at / LETTER);
  return letter >= 0 && letter < text.length && text[letter] !== ' ' && isInk(at / LETTER - letter, (v - middle) / height + 0.5);
}

/** A short thick arrow to the left: its point at 0, its stem from a third on, 1 long and as tall. */
export const isArrowInk = (along: number, off: number) => along > 0 && along < 1 && Math.abs(off) < (along < 0.55 ? along * 0.9 : 0.2);

function isArrow({ way, v: middle }: NonNullable<StreetSign['arrows']>, u: number, v: number): boolean {
  const size = 0.55;
  const inCorner = (side: -1 | 1) => isArrowInk((1.45 - side * u) / size, (v - middle) / size);
  return (way !== 'right' && inCorner(-1)) || (way !== 'left' && inCorner(1));
}

export interface Phone extends Eyes {
  /** Every part it read text on, or null for the whole photo */
  looks: (Part | null)[];
}

/** `light` darkens the photo, `haze` is a windshield in between. `clock` is what the reader makes of a picture of hours the app drew. */
export function phoneOn(signs: StreetSign[], { light = 1, haze = 0, clock = '' } = {}): Phone {
  const looks: (Part | null)[] = [];
  const seen = new Map<Row, number>();
  const whole: Part = { x: 0, y: 0, across: [1, 0], down: [0, 1], ratio: HEIGHT / WIDTH };
  const sizeOf = ({ ratio }: Part, long: number) => ({ width: long / Math.max(1, ratio), height: (long / Math.max(1, ratio)) * ratio });

  const colorAt = (x: number, y: number): Color => {
    let color: Color = [96, 100, 104];
    for (const { plane, symbol, rows = [], arrows, plate = WHITE, end = Math.max(1.4, ...rows.map(row => row.v + 0.5), (arrows?.v ?? 0) + 0.5) } of signs) {
      const [u, v] = placeOn(plane, x, y);
      if (Math.abs(u) > 1.6 || v < -1.4 || v > end) continue;
      color = (symbol && colorOf(symbol, u, v)) ?? (rows.some(row => isPrinted(row, u, v)) || (arrows && isArrow(arrows, u, v)) ? BLACK : plate);
    }
    return color;
  };

  return {
    looks,
    async text(long, given) {
      looks.push(given);
      const part = given ?? whole;
      const size = sizeOf(part, given ? long : Math.min(long, HEIGHT));
      return signs.flatMap(({ plane, rows = [] }) => rows.flatMap((row): PhotoLine[] => {
        const { text, v, u = 0, height = 0.36, read = [text], upsideDown } = row;
        const wide = Math.max(text.length * LETTER, 0.5);
        const corner = (du: number, dv: number) => placeOn(part, ...pointOn(plane, u + du * wide, v + dv * height));
        const [a, b, c] = upsideDown ? [corner(0.5, 0.5), corner(-0.5, 0.5), corner(0.5, -0.5)] : [corner(-0.5, -0.5), corner(0.5, -0.5), corner(-0.5, 0.5)];
        const [x, y] = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2];
        const letters = Math.hypot((c[0] - a[0]) * size.width, (c[1] - a[1]) * size.height);
        if (letters < 14 || x < 0 || x > 1 || y < 0 || y > 1) return [];
        const times = seen.get(row) ?? 0;
        seen.set(row, times + 1);
        const said = read[Math.min(times, read.length - 1)];
        return said === null ? [] : [{ text: said, place: [...a, b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1]] }];
      }));
    },
    async pixels(long, given): Promise<SignPicture> {
      const part = given ?? whole;
      const most = given ? Math.min(Math.hypot(part.across[0] * WIDTH, part.across[1] * HEIGHT), Math.hypot(part.down[0] * WIDTH, part.down[1] * HEIGHT) / part.ratio) : WIDTH;
      const width = Math.round(Math.min(sizeOf(part, long).width, most));
      const height = Math.round(width * part.ratio);
      const rgb = new Uint8Array(width * height * 3);
      for (let i = 0; i < width * height; i++) {
        const [x, y] = pointOn(part, ((i % width) + 0.5) / width, (Math.floor(i / width) + 0.5) / height);
        const [r, g, b] = colorAt(x, y);
        through(haze, [r * light, g * light, b * light]).forEach((value, c) => { rgb[i * 3 + c] = value; });
      }
      return { width, height, rgb };
    },
    async drawn({ width, height }: GreyPicture) {
      return clock && width > height ? [{ text: clock, place: [0.05, 0.3, 0.9, 0, 0, 0.4] }] : [];
    },
  };
}

/** The rule on each plate of the photo, with what the app asks about it */
export async function read(phone: Phone): Promise<string[]> {
  return scanPlates(await readSigns(phone)).map(plate => {
    const rule = ruleOf(plate);
    return `${rule ? encodeSign([rule]) : '?'}${needsCheck(plate) ? ` ${plate.doubts.join('+')}?` : ''}`;
  });
}

export const signWith = (rows: StreetSign['rows'], rest: Partial<StreetSign> = {}): StreetSign => ({ plane: ahead(0.5, 0.35, 0.16), symbol: NO_PARKING, rows, ...rest });
export const WEEKDAYS = { text: 'MON-FRI', v: 1.9 };

/** How far the piece of the photo is turned against the sign, in degrees on the sign itself */
export function turnBetween(sign: Plane, part: Part): number {
  const [x, y] = placeOn({ ...sign, x: 0, y: 0 }, ...part.across);
  return (Math.atan2(y, x) * 180) / Math.PI;
}
