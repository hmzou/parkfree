import type { GreyPicture } from './ink';

/**
 * Ottawa prints 3:30 PM as a large 3 with a small 30 and PM on top of each other
 * beside it. Text readers skip the 30 or make "3%" of it, and an hour that's half
 * an hour off can cost a ticket. So these pieces are found by their size and put
 * side by side, like a clock time in any text: "3:30 PM".
 */
interface Piece { left: number; right: number; top: number; bottom: number }

/** One time of day on the picture. `half` is AM or PM. */
export interface RaisedClock { hour: Piece; minutes: Piece; half: Piece }

const heightOf = ({ top, bottom }: Piece) => bottom - top + 1;
const around = (pieces: Piece[]): Piece => ({
  left: Math.min(...pieces.map(piece => piece.left)),
  right: Math.max(...pieces.map(piece => piece.right)),
  top: Math.min(...pieces.map(piece => piece.top)),
  bottom: Math.max(...pieces.map(piece => piece.bottom)),
});

/** Specks of a dark photo hold no letters together */
function calmed({ width, height, grey }: GreyPicture): GreyPicture {
  const calm = grey.slice();
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      calm[i] = (grey[i - width - 1] + grey[i - width] + grey[i - width + 1] + grey[i - 1] + grey[i] + grey[i + 1]
        + grey[i + width - 1] + grey[i + width] + grey[i + width + 1]) / 9;
    }
  }
  return { width, height, grey: calm };
}

/** Everything darker than `cut` in a rectangle, each shape on its own, from left to right */
function shapes({ width, height, grey }: GreyPicture, within: Piece, cut: number): Piece[] {
  const [left, top] = [Math.max(0, Math.round(within.left)), Math.max(0, Math.round(within.top))];
  const [right, bottom] = [Math.min(width - 1, Math.round(within.right)), Math.min(height - 1, Math.round(within.bottom))];
  const across = right - left + 1;
  if (across <= 0 || bottom < top) return [];
  const seen = new Uint8Array(across * (bottom - top + 1));
  const found: Piece[] = [];
  const stack: number[] = [];
  const visit = (x: number, y: number) => {
    const at = (y - top) * across + x - left;
    if (seen[at] || grey[y * width + x] >= cut) return false;
    seen[at] = 1;
    stack.push(at);
    return true;
  };
  for (let firstY = top; firstY <= bottom; firstY++) {
    for (let firstX = left; firstX <= right; firstX++) {
      if (!visit(firstX, firstY)) continue;
      const piece: Piece = { left: firstX, right: firstX, top: firstY, bottom: firstY };
      while (stack.length > 0) {
        const at = stack.pop()!;
        const x = left + (at % across);
        const y = top + Math.floor(at / across);
        if (x < piece.left) piece.left = x;
        if (x > piece.right) piece.right = x;
        if (y < piece.top) piece.top = y;
        if (y > piece.bottom) piece.bottom = y;
        for (let ny = Math.max(top, y - 1); ny <= Math.min(bottom, y + 1); ny++) {
          for (let nx = Math.max(left, x - 1); nx <= Math.min(right, x + 1); nx++) visit(nx, ny);
        }
      }
      found.push(piece);
    }
  }
  return found.sort((a, b) => a.left - b.left);
}

/** The minutes and the AM or PM right beside a large digit. Null if there's anything else. */
function smallPrint(picture: GreyPicture, digit: Piece): Pick<RaisedClock, 'minutes' | 'half'> | null {
  const large = heightOf(digit);
  const middle = (digit.top + digit.bottom) / 2;
  // Small print is paler than large print once a photo is blurred
  const counts = new Uint32Array(256);
  let total = 0;
  for (let y = Math.max(0, Math.round(digit.top)); y <= Math.min(picture.height - 1, digit.bottom); y++) {
    for (let x = digit.right + 1; x <= Math.min(picture.width - 1, digit.right + large); x++) {
      counts[picture.grey[y * picture.width + x]]++;
      total++;
    }
  }
  let dark = 0;
  for (let seen = 0; dark < 255 && seen + counts[dark] < total * 0.04; dark++) seen += counts[dark];
  if (dark > 225) return null;
  const cut = (dark + 250) / 2;
  // By that measure the large digit itself is a little wider too
  const itself = shapes(picture, { ...digit, right: digit.right + large * 0.12 }, cut);
  const edgeOfDigit = Math.max(digit.right, ...itself.filter(piece => piece.left < digit.right - large * 0.1).map(({ right }) => right));
  const beside: Piece = { left: edgeOfDigit + 1, right: digit.right + large * 1.6, top: digit.top - large * 0.2, bottom: digit.bottom + large * 0.2 };

  const rows: Record<'minutes' | 'half', Piece[]> = { minutes: [], half: [] };
  for (const piece of shapes(picture, beside, cut)) {
    const tall = heightOf(piece);
    if (tall < large * 0.06 || (tall < large * 0.2 && piece.right - piece.left < large * 0.2)) continue;
    const center = (piece.top + piece.bottom) / 2;
    const row = center < middle && piece.bottom < middle + large * 0.16 ? 'minutes' : center > middle && piece.top > middle - large * 0.16 ? 'half' : null;
    const edge = row && rows[row].length > 0 ? Math.max(...rows[row].map(({ right }) => right)) : digit.right;
    const isNext = piece.left - edge < large * (row && rows[row].length > 0 ? 0.3 : 0.5);
    // The dash, the next hour, an arrow or the edge of the sign ends it
    if (!row || (tall < large * 0.2 && Math.abs(center - middle) < large * 0.15) || tall > large * 0.62) break;
    if (isNext && tall >= large * 0.2) rows[row].push(piece);
  }
  if (rows.minutes.length === 0 || rows.half.length === 0) return null;
  const [minutes, half] = [around(rows.minutes), around(rows.half)];
  // A blurred dash runs into the AM before it
  if (half.right > minutes.right + large * 0.35) half.right = Math.round(minutes.right + large * 0.2);
  // Two characters each, even when a blurred photo makes one shape of them, and both about half as tall as the digit
  const isSmallPrint = (piece: Piece) => {
    const [wide, tall] = [piece.right - piece.left + 1, heightOf(piece)];
    return wide > tall * 0.75 && wide < large * 1.1 && tall > large * 0.25 && tall < large * 0.68;
  };
  return isSmallPrint(minutes) && isSmallPrint(half) && minutes.left < half.right && half.left < minutes.right ? { minutes, half } : null;
}

/** The clock times with small raised minutes. `ring` is the radius of the sign's ring, or what it would be, in pixels. */
function raisedClocks(picture: GreyPicture, ring: number): RaisedClock[] {
  const calm = calmed(picture);
  const large = shapes(calm, { left: 0, right: picture.width, top: 0, bottom: picture.height }, 140).filter(piece => (
    heightOf(piece) >= ring * 0.28 && heightOf(piece) <= ring * 0.8 && piece.right - piece.left < heightOf(piece) * 1.1
  ));
  return large.flatMap(digit => {
    const small = smallPrint(calm, digit);
    if (!small) return [];
    // The 1 of 10, 11 and 12
    const tall = heightOf(digit);
    const before = large.filter(piece => (
      piece !== digit && Math.abs(piece.top - digit.top) < tall * 0.2 && Math.abs(piece.bottom - digit.bottom) < tall * 0.2
      && piece.right < digit.left + tall * 0.1 && piece.right > digit.left - tall * 0.4
    ));
    return [{ hour: around([...before.slice(-1), digit]), ...small }];
  });
}

/** The same, row by row. "From" and "to" make two; with any other number, some weren't found. */
export function raisedRows(picture: GreyPicture, ring: number): RaisedClock[][] {
  const rows: RaisedClock[][] = [];
  for (const clock of raisedClocks(picture, ring).sort((a, b) => a.hour.top - b.hour.top)) {
    const row = rows.find(([first]) => Math.abs(first.hour.top - clock.hour.top) < heightOf(first.hour) * 0.4);
    if (row) row.push(clock);
    else rows.push([clock]);
  }
  return rows.map(row => row.sort((a, b) => a.hour.left - b.hour.left));
}

/** From the top of a line of text to the bottom, in pixels */
const LETTER = 44;

/** The clock times as a reader knows them: all the same size on one line, with a colon and a dash. */
export function onOneLine({ width, height, grey }: GreyPicture, clocks: RaisedClock[]): GreyPicture {
  const gap = LETTER * 0.3;
  const drawn: { piece: Piece; at: number; scale: number }[] = [];
  const marks: { left: number; right: number; top: number; bottom: number }[] = [];
  let x = LETTER;
  const draw = (piece: Piece) => {
    const scale = LETTER / heightOf(piece);
    drawn.push({ piece, at: x, scale });
    x += (piece.right - piece.left + 1) * scale + gap;
  };
  clocks.forEach(({ hour, minutes, half }, i) => {
    if (i > 0) {
      marks.push({ left: x + gap * 0.5, right: x + gap * 0.5 + LETTER * 0.4, top: LETTER * 1.42, bottom: LETTER * 1.55 });
      x += gap * 2 + LETTER * 0.4;
    }
    draw(hour);
    x -= gap * 0.4;
    for (const top of [1.25, 1.75]) marks.push({ left: x, right: x + LETTER * 0.14, top: LETTER * top, bottom: LETTER * (top + 0.14) });
    x += LETTER * 0.14 + gap * 0.6;
    draw(minutes);
    x += gap * 0.4;
    draw(half);
  });
  const line = { width: Math.ceil(x + LETTER - gap), height: LETTER * 3 };
  const out = new Uint8Array(line.width * line.height).fill(255);
  for (const { piece, at, scale } of drawn) {
    // Small print is paler than large print once it's blurred
    let [dark, bright] = [255, 0];
    for (let y = piece.top; y <= piece.bottom; y++) {
      for (let px = piece.left; px <= piece.right; px++) {
        dark = Math.min(dark, grey[y * width + px]);
        bright = Math.max(bright, grey[y * width + px]);
      }
    }
    const range = Math.max(40, Math.min(bright, 235) - dark);
    const edge = 0.5;
    for (let row = Math.floor(LETTER - edge * scale); row < LETTER * 2 + edge * scale; row++) {
      for (let column = Math.floor(at - edge * scale); column < at + (piece.right - piece.left + 1 + edge) * scale; column++) {
        const [px, py] = [piece.left + (column + 0.5 - at) / scale - 0.5, piece.top + (row + 0.5 - LETTER) / scale - 0.5];
        const [left, top] = [Math.floor(px), Math.floor(py)];
        if (left < 0 || top < 0 || left + 1 >= width || top + 1 >= height) continue;
        const [right, low] = [px - left, py - top];
        const i = top * width + left;
        const value = (grey[i] * (1 - right) + grey[i + 1] * right) * (1 - low) + (grey[i + width] * (1 - right) + grey[i + width + 1] * right) * low;
        const to = row * line.width + column;
        out[to] = Math.min(out[to], Math.max(0, ((value - dark) / range) * 255));
      }
    }
  }
  for (const { left, right, top, bottom } of marks) {
    for (let row = Math.round(top); row < bottom; row++) out.fill(20, row * line.width + Math.round(left), row * line.width + Math.round(right));
  }
  return { ...line, grey: out };
}
