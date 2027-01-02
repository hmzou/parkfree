import { arrowOn } from '../src/services/signs/arrow';
import type { GreyPicture } from '../src/services/signs/ink';
import { isArrowInk } from './support/street';

/** A plate with its ring's middle at the top, and shapes on it. Places and sizes are in rings. */
const UNIT = 60;
const [WIDTH, HEIGHT] = [UNIT * 3.4, UNIT * 4];
type Ink = (u: number, v: number) => boolean;

function plateWith(...shapes: Ink[]): GreyPicture {
  const grey = new Uint8Array(WIDTH * HEIGHT).fill(255);
  for (let i = 0; i < grey.length; i++) {
    const [u, v] = [((i % WIDTH) + 0.5 - WIDTH / 2) / UNIT, (Math.floor(i / WIDTH) + 0.5) / UNIT];
    if (shapes.some(shape => shape(u, v))) grey[i] = 40;
  }
  return { width: WIDTH, height: HEIGHT, grey };
}

const box = (left: number, top: number, right: number, bottom: number): Ink => (u, v) => u > left && u < right && v > top && v < bottom;
const toLeft = (at: number, v0: number, size = 0.55): Ink => (u, v) => isArrowInk((u - at) / size, (v - v0) / size);
const toRight = (at: number, v0: number, size = 0.55): Ink => (u, v) => isArrowInk((at - u) / size, (v - v0) / size);
/** Quebec's: one line across the plate with a point at one end or both */
const long = (...ends: ('left' | 'right')[]): Ink => (u, v) => (
  (Math.abs(u) < 1 && Math.abs(v - 2.6) < 0.06)
  || (ends.includes('left') && u > -1.1 && Math.abs(v - 2.6) < (u + 1.1) * 0.6 && u < -0.75)
  || (ends.includes('right') && u < 1.1 && Math.abs(v - 2.6) < (1.1 - u) * 0.6 && u > 0.75)
);
const wayOn = (...shapes: Ink[]) => arrowOn(plateWith(...shapes), WIDTH / 2, UNIT)?.way ?? null;

describe('the arrows on a sign', () => {
  it('are found in the corners of Ottawa signs', () => {
    expect(wayOn(toLeft(-1.45, 2.4))).toBe('left');
    expect(wayOn(toRight(1.45, 2.4))).toBe('right');
    expect(wayOn(toLeft(-1.45, 2.4), toRight(1.45, 2.4))).toBe('both');
  });

  it('are found below the words of Quebec signs', () => {
    expect(wayOn(long('left'))).toBe('left');
    expect(wayOn(long('right'))).toBe('right');
    expect(wayOn(long('left', 'right'))).toBe('both');
  });

  it('say on which rows they stand', () => {
    const { top, bottom } = arrowOn(plateWith(toLeft(-1.45, 2.4)), WIDTH / 2, UNIT)!;
    expect(top / UNIT).toBeCloseTo(2.13, 1);
    expect(bottom / UNIT).toBeCloseTo(2.67, 1);
  });

  it('are not letters, bolts or the edge of the plate', () => {
    const letterE: Ink = (u, v) => box(-0.2, 1, -0.1, 1.5)(u, v) || [1, 1.2, 1.4].some(top => box(-0.2, top, 0.2, top + 0.1)(u, v));
    const bolt: Ink = (u, v) => Math.hypot(u, v - 2.4) < 0.15;
    expect(wayOn(letterE, bolt)).toBeNull();
    expect(wayOn(box(-1.6, 0, -1.55, 3.5), box(1.55, 0, 1.6, 3.5), box(-1.6, 3.45, 1.6, 3.5))).toBeNull();
  });

  it('are left out when a short one stands on the wrong side, as on a torn sticker', () => {
    expect(wayOn(toLeft(1, 2.4))).toBeNull();
    expect(wayOn(toRight(-1, 2.4))).toBeNull();
  });

  it('belong to this plate, not to the next one down the post', () => {
    const edge: Ink = (u, v) => box(-1.6, 0, -1.54, 2)(u, v) || box(1.54, 0, 1.6, 2)(u, v) || box(-1.6, 1.94, 1.6, 2)(u, v);
    expect(wayOn(edge, toLeft(-1.45, 3))).toBeNull();
    expect(wayOn(edge, toLeft(-1.45, 1.5))).toBe('left');
  });
});
