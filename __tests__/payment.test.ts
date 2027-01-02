import { greenPlate } from '../src/services/signs/payment';
import type { SignPicture } from '../src/services/signs/symbol';
import { BLUE, Color, GREEN, WHITE } from './support/signPhoto';

/** What's below a ring. Places and sizes are in rings, from the top of the picture and the middle of the sign. */
const UNIT = 24;
const [WIDTH, HEIGHT] = [UNIT * 4, UNIT * 10];
const STREET: Color = [120, 124, 128];

function below(colorAt: (u: number, v: number) => Color | null): SignPicture {
  const rgb = new Uint8Array(WIDTH * HEIGHT * 3);
  for (let i = 0; i < WIDTH * HEIGHT; i++) rgb.set(colorAt(((i % WIDTH) + 0.5) / UNIT - 2, (Math.floor(i / WIDTH) + 0.5) / UNIT) ?? STREET, i * 3);
  return { width: WIDTH, height: HEIGHT, rgb };
}
const find = (colorAt: (u: number, v: number) => Color | null) => greenPlate(below(colorAt), WIDTH / 2, UNIT);
const onPlate = (u: number, v: number) => Math.abs(u) < 1.5 && v > 3 && v < 8.5;

describe('the green plate below a sign where parking is paid', () => {
  it('is known by its colour and the blue disc, without its words', () => {
    const plate = find((u, v) => (onPlate(u, v) ? (Math.hypot(u, v - 7.4) < 0.5 ? BLUE : GREEN) : v < 3 ? WHITE : null));
    expect(plate).toMatchObject({ pays: true });
    expect(plate!.top / UNIT).toBeCloseTo(3, 0);
    expect(plate!.bottom / UNIT).toBeCloseTo(8.5, 0);
  });

  it('is there without the disc too, but then it may be about something else', () => {
    expect(find((u, v) => (onPlate(u, v) ? GREEN : null))).toMatchObject({ pays: false });
  });

  it('is not a lawn behind the post', () => {
    expect(find((u, v) => (Math.abs(u) < 0.3 ? STREET : v > 3 ? GREEN : null))).toBeNull();
  });

  it('is not leaves, which have light and shade in them', () => {
    const leaf = (u: number, v: number) => (Math.sin(u * 9) * Math.cos(v * 11) > 0 ? 1.5 : 0.5);
    expect(find((u, v) => (v > 3 ? [20 * leaf(u, v), 110 * leaf(u, v), 60 * leaf(u, v)] : null))).toBeNull();
  });

  it('is more than a green stripe', () => {
    expect(find((u, v) => (v > 3 && v < 4 ? GREEN : WHITE))).toBeNull();
  });
});
