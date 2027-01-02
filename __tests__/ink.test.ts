import { blurredHours, GreyPicture } from '../src/services/signs/ink';

/** The plate under a ring whose radius is `UNIT`. Shapes are [left, top, right, bottom] in rings, from below its middle. */
const [UNIT, WIDTH, HEIGHT] = [130, 494, 240];
type Box = [left: number, top: number, right: number, bottom: number];

function plateWith(shapes: Box[], ink = 60): GreyPicture {
  const grey = new Uint8Array(WIDTH * HEIGHT).fill(255);
  for (const [left, top, right, bottom] of shapes) {
    for (let y = Math.round(top * UNIT); y < bottom * UNIT; y++) {
      for (let x = Math.round(WIDTH / 2 + left * UNIT); x < WIDTH / 2 + right * UNIT; x++) grey[y * WIDTH + x] = 255 - ink;
    }
  }
  return { width: WIDTH, height: HEIGHT, grey };
}

const CLOCK: Box[] = [[0, 0, 0.3, 0.5], [0.38, 0, 0.62, 0.18], [0.38, 0.3, 0.68, 0.46]];
const clockAt = (x: number, y: number) => CLOCK.map(([left, top, right, bottom]): Box => [left + x, top + y, right + x, bottom + y]);
const hoursAt = (y: number): Box[] => [...clockAt(-1, y), ...clockAt(0.27, y), [-0.13, y + 0.2, 0.13, y + 0.28]];
const arrowsAt = (y: number): Box[] => [[-1, y, -0.55, y + 0.36], [0.55, y, 1, y + 0.36]];

describe('hours too blurred to read', () => {
  const found = (...shapes: Box[]) => blurredHours(plateWith(shapes), WIDTH / 2, UNIT).map(([top]) => Math.round((top / UNIT) * 10) / 10);

  it('are still seen, however pale', () => {
    expect(found(...hoursAt(0.2))).toEqual([0.2]);
    expect(found(...hoursAt(0.2), ...hoursAt(0.8), ...arrowsAt(1.4))).toEqual([0.2, 0.8]);
    expect(blurredHours(plateWith(hoursAt(0.2), 45), WIDTH / 2, UNIT)).toHaveLength(1);
  });

  it('are not the arrows, a bolt between them or the days', () => {
    expect(found(...arrowsAt(0.3))).toEqual([]);
    expect(found(...arrowsAt(0.3), [-0.08, 0.4, 0.08, 0.56])).toEqual([]);
    expect(found(...arrowsAt(0.3), [-0.45, 0.3, 0.45, 0.64])).toEqual([]);
  });
});
