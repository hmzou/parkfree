import { blurredHours, flatten, GreyPicture, wordsOver, wordsUnder } from '../src/services/signs/ink';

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

describe('words that are no more than a grey band', () => {
  const HOURS: [number, number] = [0.5 * UNIT, UNIT];
  /** From its first to its last row, in rings */
  const inRings = (rows: [number, number] | null) => rows && rows.map(y => Math.round((y / UNIT) * 10) / 10);
  const under = (...shapes: Box[]) => inRings(wordsUnder(plateWith([[-1, 0.5, 1, 1], ...shapes]), WIDTH / 2, UNIT, HOURS));
  const band = (top: number): Box => [-0.6, top, 0.6, top + 0.3];

  it('are found under the hours, where the days stand', () => {
    expect(under(band(1.2))).toEqual([1.2, 1.5]);
    expect(under()).toBeNull();
  });

  it('are not a bolt, the edge of the sign or the frame around a tow truck', () => {
    expect(under([-0.1, 1.2, 0.1, 1.4])).toBeNull();
    expect(under([-1.5, 1.3, 1.5, 1.35])).toBeNull();
    expect(under([-1.2, 1.2, 1.2, 1.25], band(1.4))).toBeNull();
  });

  it('are found above the hours, where it says for how long', () => {
    const over = (...shapes: Box[]) => inRings(wordsOver(plateWith([[-1, 0.9, 1, 1.4], ...shapes]), WIDTH / 2, UNIT, [0.9 * UNIT, 1.4 * UNIT], 0.1 * UNIT));
    expect(over([-0.3, 0.3, 0.3, 0.7])).toEqual([0.3, 0.7]);
    expect(over()).toBeNull();
  });
});

describe('evening out the light', () => {
  /** A white plate with a black stroke down its middle, darker from left to right */
  const shaded = (width: number, height: number) => {
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      const x = i % width;
      rgb.fill(Math.abs(x - width / 2) < 2 ? 15 : 240 - (150 * x) / width, i * 3, i * 3 + 3);
    }
    return { width, height, rgb };
  };

  it('leaves the plate white and the print black, whatever the shade', () => {
    const { width, height, grey } = flatten(shaded(80, 40), 160, 12);
    expect([width, height]).toEqual([160, 80]);
    const row = Array.from(grey.subarray(40 * width, 41 * width));
    expect(Math.min(...row.slice(8, 70), ...row.slice(92, 150))).toBeGreaterThan(225);
    expect(Math.max(...row.slice(79, 82))).toBeLessThan(70);
  });

  it('copes with a picture no wider than a stroke', () => {
    expect(flatten(shaded(3, 2), 4, 40).grey).toHaveLength(4 * 3);
    expect(flatten(shaded(1, 1), 1, 40).grey).toHaveLength(1);
  });
});
