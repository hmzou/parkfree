import { blobsOf, RED } from '../src/services/signs/mask';
import { shapes } from '../src/services/signs/raised';

/** Pictures drawn with characters: # is ink, or red */
const size = (rows: string[]) => ({ width: rows[0].length, height: rows.length });
const inked = (...rows: string[]) => ({ ...size(rows), grey: Uint8Array.from(rows.join(''), c => (c === '#' ? 20 : 250)) });
const piecesOf = (...rows: string[]) => shapes(inked(...rows), { left: 0, right: 99, top: 0, bottom: 99 }, 128).map(({ left, right, top, bottom }) => [left, top, right, bottom]);
const redOn = (rows: string[], reach?: number) => {
  const { width, height } = size(rows);
  return blobsOf(Uint8Array.from(rows.join(''), c => (c === '#' ? RED : 0)), width, height, RED, 1, reach);
};

describe('pixels that touch', () => {
  it('are one shape, by their corners too, from left to right', () => {
    expect(piecesOf(
      '.#...##',
      '#......',
      '....#..',
    )).toEqual([[0, 0, 1, 1], [4, 2, 4, 2], [5, 0, 6, 0]]);
  });

  it('are one shape when its parts only meet further down', () => {
    expect(piecesOf(
      '#.#.#..#',
      '#.#.#..#',
      '#.###..#',
      '###....#',
    )).toEqual([[0, 0, 4, 3], [7, 0, 7, 3]]);
  });

  it('are looked for in one part of the picture only', () => {
    expect(shapes(inked('##.##', '##.##'), { left: 1, right: 3, top: 1, bottom: 1 }, 128)).toEqual([
      { left: 1, right: 1, top: 1, bottom: 1 }, { left: 3, right: 3, top: 1, bottom: 1 },
    ]);
    expect(shapes(inked('##'), { left: 5, right: 9, top: 0, bottom: 0 }, 128)).toEqual([]);
  });

  it('of one colour may have a gap of a scratch between them', () => {
    const scratched = ['##.##', '##.##', '.....', '##.##'];
    expect(redOn(scratched)).toEqual([{ left: 0, right: 4, top: 0, bottom: 3, from: [0, 0, 5, 0], to: [4, 4, -1, 4] }]);
    expect(redOn(scratched, 1)).toHaveLength(4);
  });

  it('end where a row ends, not on the next one', () => {
    expect(redOn(['..#', '...', '...', '#..'], 1)).toHaveLength(2);
    expect(redOn(['...#', '#...'], 1)).toHaveLength(2);
  });
});
