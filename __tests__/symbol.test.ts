import { inFront } from '../src/services/signs/post';
import { findSymbols, SignPicture } from '../src/services/signs/symbol';
import { BLUE, Drawing, GREEN, letterP, octagon, photo, RED, Shape, turnArrow, WHITE } from './support/signPhoto';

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

  it('knows them behind a windshield, where hardly any colour is left', () => {
    for (const [symbol, action] of [
      [{ ring: RED, inside: letterP, slash: true }, 'noParking'], [{ ring: RED, inside: octagon, slash: true }, 'noStopping'], [{ ring: GREEN, inside: letterP, slash: false }, 'parking'],
    ] as const) {
      for (const haze of [0.5, 0.7, 0.8]) expect(findSymbols(photo([{ ...symbol, ...at }], { haze }))).toMatchObject([{ action }]);
      const [clear] = findSymbols(photo([{ ...symbol, ...at }]));
      const [pale] = findSymbols(photo([{ ...symbol, ...at }], { haze: 0.7 }));
      expect(clear.veil!).toBeLessThan(0.3);
      expect(pale.veil!).toBeGreaterThan(0.5);
    }
  });

  it('knows them in the blue shade beside a sunny wall', () => {
    const shade = photo([{ ring: GREEN, inside: letterP, slash: false, ...at }], { light: [0.3, 0.36, 0.52] });
    for (let y = 0; y < shade.height; y++) shade.rgb.set(Uint8Array.from({ length: 65 * 3 }, (_, i) => [255, 246, 228][i % 3]), (y * shade.width + 172) * 3);
    expect(inFront(findSymbols(shade)).map(({ action }) => action)).toEqual(['parking']);
  });

  it('takes an unclear red ring on the post of a known one for a sign too', () => {
    const [known, blurred] = [{ ring: RED, inside: octagon, slash: true, ...at }, { ring: RED, inside: () => false, slash: false, ...at, y: 220 }];
    const both = photo([known, blurred]);
    const found = findSymbols(both, { x: at.x, y: at.y, radius: at.radius });
    expect(found.map(({ action }) => action)).toEqual(['noStopping', null]);
    // Next to the post it's something else
    expect(findSymbols(photo([known, { ...blurred, x: 200, y: 260 }]), { x: at.x, y: at.y, radius: at.radius })).toHaveLength(1);
  });

  it('takes no pale ring without a letter for a sign', () => {
    expect(findSymbols(photo([{ ring: RED, inside: () => false, slash: true, ...at }], { haze: 0.85 }))).toEqual([]);
    expect(findSymbols(photo([{ ring: RED, inside: letterP, slash: false, ...at }], { haze: 0.85 }))).toEqual([]);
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

  it('knows the narrow P of some red signs, but takes no such letter for permission to park', () => {
    const narrow: Shape = (u, v) => letterP((u + 0.05) * 1.4, v);
    expect(actions(photo([{ ring: RED, inside: narrow, slash: true, ...at }]))).toEqual(['noParking']);
    expect(actions(photo([{ ring: GREEN, inside: narrow, slash: false, ...at }]))).toEqual([null]);
  });

  it('measures how large a sign is on the photo', () => {
    const pixelsAt = (radius: number) => findSymbols(photo([{ ring: RED, inside: letterP, slash: true, ...at, radius }]))[0].pixels;
    expect(Math.abs(pixelsAt(34)! - 68)).toBeLessThan(4);
    expect(Math.abs(pixelsAt(25)! - 50)).toBeLessThan(4);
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
