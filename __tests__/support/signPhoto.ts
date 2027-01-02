import type { SignPicture } from '../../src/services/signs/symbol';

/** Photos of signs for the tests, drawn pixel by pixel. */

export type Color = [number, number, number];
export type Shape = (u: number, v: number) => boolean;

export const WHITE: Color = [240, 240, 236];
export const BLACK: Color = [25, 25, 28];
export const RED: Color = [186, 32, 46];
export const GREEN: Color = [0, 110, 82];
export const BLUE: Color = [20, 70, 160];

export const letterP: Shape = (u, v) => (
  (u > -0.32 && u < -0.13 && Math.abs(v) < 0.5)
  || (u > -0.32 && u < 0.45 && v > -0.5 && v < 0.16 && !(u > -0.13 && u < 0.28 && v > -0.27 && v < 0))
);
export const octagon: Shape = (u, v) => Math.abs(u) < 0.5 && Math.abs(v) < 0.5 && Math.abs(u) + Math.abs(v) < 0.72;
export const turnArrow: Shape = (u, v) => (
  (u > -0.42 && u < -0.22 && v > -0.3 && v < 0.5) || (v > -0.35 && v < -0.17 && u > -0.42 && u < 0.3)
  || (u > 0.15 && u < 0.5 && Math.abs(v + 0.26) < 0.5 - u)
);

export interface Symbol {
  ring: Color;
  inside: Shape;
  /** Black unless given */
  ink?: Color;
  slash: boolean;
  /** A filled square in place of a ring */
  square?: boolean;
}

/** The colour of a symbol at a place on it, where 1 is its edge. Null where the plate shows. */
export function colorOf({ ring, inside, ink = BLACK, slash, square }: Symbol, u: number, v: number): Color | null {
  const r = Math.hypot(u, v);
  if (square) return Math.max(Math.abs(u), Math.abs(v)) >= 1 ? null : inside(u, v) ? ink : ring;
  if (r >= 1) return null;
  if (r > 0.8 || (slash && Math.abs(u - v) < 0.11)) return ring;
  return inside(u, v) && !(slash && Math.abs(u - v) < 0.18) ? ink : null;
}

export interface Drawing extends Symbol {
  radius: number;
  x: number;
  y: number;
}

/** What a windshield adds to every colour: the sky it reflects */
const HAZE: Color = [176, 184, 190];
/** A colour seen through glass. `haze` is the share of it that's reflection. */
export const through = (haze: number, color: Color): Color => [0, 1, 2].map(i => color[i] * (1 - haze) + HAZE[i] * haze) as Color;

/** Signs on a grey street. `light` darkens and tints the photo, `squeeze` is seen from the side, `haze` through a windshield. */
export function photo(drawings: Drawing[], { light = [1, 1, 1] as Color, squeeze = 1, haze = 0 } = {}): SignPicture {
  const [width, height] = [240, 320];
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let color: Color = [120, 124, 128];
      for (const drawing of drawings) {
        const [u, v] = [(x - drawing.x) / (drawing.radius * squeeze), (y - drawing.y) / drawing.radius];
        if (Math.abs(u) < 1.3 && Math.abs(v) < 1.3) color = WHITE;
        color = colorOf(drawing, u, v) ?? color;
      }
      through(haze, [color[0] * light[0], color[1] * light[1], color[2] * light[2]]).forEach((value, i) => { rgb[(y * width + x) * 3 + i] = value; });
    }
  }
  return { width, height, rgb };
}
