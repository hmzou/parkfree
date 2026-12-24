import { findSymbols, SignPicture } from '../src/services/signs/symbol';

type Color = [number, number, number];
type Shape = (u: number, v: number) => boolean;

const WHITE: Color = [240, 240, 236];
const BLACK: Color = [25, 25, 28];
const RED: Color = [186, 32, 46];
const GREEN: Color = [0, 110, 82];
const BLUE: Color = [20, 70, 160];

const letterP: Shape = (u, v) => (
  (u > -0.32 && u < -0.13 && Math.abs(v) < 0.5)
  || (u > -0.32 && u < 0.45 && v > -0.5 && v < 0.16 && !(u > -0.13 && u < 0.28 && v > -0.27 && v < 0))
);
const octagon: Shape = (u, v) => Math.abs(u) < 0.5 && Math.abs(v) < 0.5 && Math.abs(u) + Math.abs(v) < 0.72;
const turnArrow: Shape = (u, v) => (
  (u > -0.42 && u < -0.22 && v > -0.3 && v < 0.5) || (v > -0.35 && v < -0.17 && u > -0.42 && u < 0.3)
  || (u > 0.15 && u < 0.5 && Math.abs(v + 0.26) < 0.5 - u)
);

interface Drawing {
  ring: Color;
  inside: Shape;
  /** Black unless given */
  ink?: Color;
  slash: boolean;
  /** A filled square in place of a ring */
  square?: boolean;
  radius: number;
  x: number;
  y: number;
}

/** Signs on a grey street, `light` darkens and tints the photo, `squeeze` is seen from the side. */
function photo(drawings: Drawing[], { light = [1, 1, 1] as Color, squeeze = 1 } = {}): SignPicture {
  const [width, height] = [240, 320];
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let color: Color = [120, 124, 128];
      for (const { ring, inside, ink = BLACK, slash, square, radius, x: cx, y: cy } of drawings) {
        const u = (x - cx) / (radius * squeeze);
        const v = (y - cy) / radius;
        const r = Math.hypot(u, v);
        if (Math.abs(u) < 1.3 && Math.abs(v) < 1.3) color = WHITE;
        if (square && Math.max(Math.abs(u), Math.abs(v)) < 1) color = inside(u, v) ? ink : ring;
        else if (square) continue;
        else if (r < 1 && r > 0.8) color = ring;
        else if (r < 0.8 && slash && Math.abs(u - v) < 0.11) color = ring;
        else if (r < 0.8 && inside(u, v) && !(slash && Math.abs(u - v) < 0.18)) color = ink;
      }
      color.forEach((value, i) => { rgb[(y * width + x) * 3 + i] = value * light[i]; });
    }
  }
  return { width, height, rgb };
}

const at = { radius: 34, x: 120, y: 80 };
const actions = (picture: SignPicture) => findSymbols(picture).map(symbol => symbol.action);

describe('findSymbols', () => {
  it.each<[string, Omit<Drawing, 'radius' | 'x' | 'y'>, string]>([
    ['a crossed-out P', { ring: RED, inside: letterP, slash: true }, 'noParking'],
    ['a crossed-out octagon', { ring: RED, inside: octagon, slash: true }, 'noStopping'],
    ['a P in a green ring', { ring: GREEN, inside: letterP, slash: false }, 'parking'],
  ])('knows %s, in daylight, at dusk, under street lights and from the side', (_, drawing, action) => {
    const sign = [{ ...drawing, ...at }];
    expect(actions(photo(sign))).toEqual([action]);
    expect(actions(photo(sign, { light: [0.35, 0.36, 0.45] }))).toEqual([action]);
    expect(actions(photo(sign, { light: [1, 0.85, 0.65] }))).toEqual([action]);
    expect(actions(photo(sign, { squeeze: 0.65 }))).toEqual([action]);
  });

  it('lists the symbols on a post from top to bottom, with their place', () => {
    const found = findSymbols(photo([
      { ring: GREEN, inside: letterP, slash: false, radius: 30, x: 120, y: 230 },
      { ring: RED, inside: octagon, slash: true, ...at },
    ]));
    expect(found.map(symbol => symbol.action)).toEqual(['noStopping', 'parking']);
    expect(found[0].x + found[0].width / 2).toBeCloseTo(0.5, 1);
    expect(found[0].y + found[0].height / 2).toBeCloseTo(0.25, 1);
  });

  it('tells a wheelchair from an electric car', () => {
    // The wheelchair is black in a green ring; the car has the ring's own green, and its ring is open at the top
    const wheelchair: Shape = (u, v) => Math.hypot(u, v - 0.12) < 0.38 && Math.hypot(u, v - 0.12) > 0.24;
    const body: Shape = (u, v) => Math.abs(u) < 0.42 && v > -0.2 && v < 0.35;
    expect(findSymbols(photo([{ ring: GREEN, inside: wheelchair, slash: false, ...at }]))).toMatchObject([{ action: null, shows: 'wheelchair' }]);
    expect(findSymbols(photo([{ ring: GREEN, inside: body, ink: GREEN, slash: false, ...at }]))).toMatchObject([{ action: null, shows: 'car' }]);
    // Ontario's is white on a blue square
    expect(findSymbols(photo([{ ring: BLUE, inside: wheelchair, ink: WHITE, slash: false, square: true, ...at }])))
      .toMatchObject([{ color: 'blue', shows: 'wheelchair' }]);
    expect(findSymbols(photo([{ ring: BLUE, inside: () => false, slash: false, square: true, ...at }]))).toEqual([]);
  });

  it('is unsure about other crossed-out signs', () => {
    expect(actions(photo([{ ring: RED, inside: turnArrow, slash: true, ...at }]))).toEqual([null]);
    expect(actions(photo([{ ring: RED, inside: () => false, slash: true, ...at }]))).toEqual([null]);
  });

  it('ignores solid red shapes, empty rings and signs too far away', () => {
    const solid = photo([{ ring: RED, inside: () => false, slash: false, ...at }]);
    for (let i = 0; i < solid.rgb.length; i += 3) {
      const x = (i / 3) % solid.width;
      const y = Math.floor(i / 3 / solid.width);
      if (Math.hypot(x - at.x, y - at.y) < at.radius) solid.rgb.set(RED, i);
    }
    expect(actions(solid)).toEqual([]);
    expect(actions(photo([{ ring: RED, inside: letterP, slash: false, ...at }]))).toEqual([]);
    expect(actions(photo([{ ring: RED, inside: letterP, slash: true, ...at, radius: 5 }]))).toEqual([]);
  });
});
