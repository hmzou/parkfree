import type { GreyPicture } from './ink';
import { groupsOf } from './touch';

/**
 * Ottawa prints 3:30 PM as a large 3 with a small 30 and PM on top of each other
 * beside it. Text readers skip the 30 or make "3%" of it, and an hour that's half
 * an hour off can cost a ticket. So these pieces are found by their size and put
 * side by side, like a clock time in any text: "3:30 PM".
 */
export interface Piece { left: number; right: number; top: number; bottom: number }

/** One time of day on the picture. `half` is AM or PM. */
export interface RaisedClock {
  hour: Piece;
  minutes: Piece;
  half: Piece;
  /** Found by looking for print that is hardly there */
  pale: boolean;
}

const heightOf = ({ top, bottom }: Piece) => bottom - top + 1;
const around = (pieces: Piece[]): Piece => ({
  left: Math.min(...pieces.map(piece => piece.left)),
  right: Math.max(...pieces.map(piece => piece.right)),
  top: Math.min(...pieces.map(piece => piece.top)),
  bottom: Math.max(...pieces.map(piece => piece.bottom)),
});

/** Specks of a dark photo hold no letters together */
export function calmed({ width, height, grey }: GreyPicture): GreyPicture {
  const calm = grey.slice();
  // Three pixels beside each other, then three such rows
  const threes = new Uint16Array(grey.length);
  for (let y = 0; y < height; y++) {
    const end = (y + 1) * width - 1;
    for (let i = y * width + 1; i < end; i++) threes[i] = grey[i - 1] + grey[i] + grey[i + 1];
  }
  for (let y = 1; y < height - 1; y++) {
    const end = (y + 1) * width - 1;
    for (let i = y * width + 1; i < end; i++) calm[i] = (threes[i - width] + threes[i] + threes[i + width]) / 9;
  }
  return { width, height, grey: calm };
}

/** Everything darker than `cut` in a rectangle, each shape on its own, from left to right */
export function shapes({ width, height, grey }: GreyPicture, within: Piece, cut: number): Piece[] {
  const [left, top] = [Math.max(0, Math.round(within.left)), Math.max(0, Math.round(within.top))];
  const [right, bottom] = [Math.min(width - 1, Math.round(within.right)), Math.min(height - 1, Math.round(within.bottom))];
  if (right < left || bottom < top) return [];
  const starts: number[] = [];
  const ends: number[] = [];
  const firstOn = new Int32Array(bottom - top + 2);
  for (let y = top; y <= bottom; y++) {
    const row = y * width;
    const end = row + right;
    for (let i = row + left; i <= end; i++) {
      if (grey[i] >= cut) continue;
      starts.push(i - row);
      while (i < end && grey[i + 1] < cut) i++;
      ends.push(i - row);
    }
    firstOn[y - top + 1] = starts.length;
  }
  const group = groupsOf(starts, ends, firstOn, 1);
  const pieces = new Map<number, Piece>();
  for (let y = top; y <= bottom; y++) {
    for (let run = firstOn[y - top]; run < firstOn[y - top + 1]; run++) {
      const piece = pieces.get(group[run]);
      if (!piece) pieces.set(run, { left: starts[run], right: ends[run], top: y, bottom: y });
      else {
        if (starts[run] < piece.left) piece.left = starts[run];
        if (ends[run] > piece.right) piece.right = ends[run];
        piece.bottom = y;
      }
    }
  }
  return [...pieces.values()].sort((a, b) => a.left - b.left);
}

/** Without the thin line between the minutes and the AM or PM, which a blurred photo joins to either. */
function withoutLine(picture: GreyPicture, within: Piece, cut: number, large: number): GreyPicture {
  const { width, height, grey } = picture;
  const middle = (within.top + within.bottom) / 2;
  const [left, right] = [Math.max(0, Math.round(within.left)), Math.min(width - 1, Math.round(within.right))];
  /** The longest stretch of ink that starts close to the digit */
  const runAt = (y: number): Piece => {
    const best: Piece = { left: 0, right: -1, top: y, bottom: y };
    let from = -1;
    for (let x = left; x <= right + 1; x++) {
      if (x <= right && grey[y * width + x] < cut) {
        if (from < 0) from = x;
      } else if (from >= 0) {
        if (from - left < large * 0.45 && x - from > best.right - best.left + 1) Object.assign(best, { left: from, right: x - 1 });
        from = -1;
      }
    }
    return best;
  };
  const runs: Piece[] = [];
  for (let y = Math.max(0, Math.round(middle - large * 0.16)); y <= Math.min(height - 1, middle + large * 0.16); y++) runs.push(runAt(y));
  const long = (run: Piece | undefined) => run !== undefined && run.right - run.left + 1 > large * 0.5;
  const longest = runs.reduce((a, b, i) => (runs[i].right - runs[i].left > runs[a].right - runs[a].left ? i : a), 0);
  if (!long(runs[longest])) return picture;
  let [first, last] = [longest, longest];
  while (long(runs[first - 1]) || long(runs[last + 1])) {
    // Thicker than that, it's the letters themselves
    if (last - first + 1 > large * 0.14) return picture;
    if (long(runs[first - 1])) first--;
    else last++;
  }
  // The bar of an h or an H goes on up or down at its ends
  const { left: from, right: to } = runs[longest];
  const end = Math.max(2, Math.round((to - from + 1) * 0.15));
  const goesOn = (x: number, y: number) => {
    let ink = 0;
    for (let i = 0; i < end; i++) if (grey[Math.min(height - 1, Math.max(0, y)) * width + x + i] < cut) ink++;
    return ink > end / 2;
  };
  const off = Math.max(2, Math.round(large * 0.05));
  const ends = [from, to - end + 1].flatMap(x => [runs[first].top - off, runs[last].top + off].map(y => goesOn(x, y)));
  if (ends.filter(Boolean).length > 1) return picture;
  const without = grey.slice();
  for (const run of runs.slice(first, last + 1)) without.fill(255, run.top * width + run.left, run.top * width + run.right + 1);
  return { width, height, grey: without };
}

/** The minutes and the AM or PM right beside a large digit. Null if there's anything else. */
function smallPrint(picture: GreyPicture, digit: Piece, pale: boolean): Pick<RaisedClock, 'minutes' | 'half'> | null {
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
  for (const piece of shapes(withoutLine(picture, beside, cut, large), beside, cut)) {
    const tall = heightOf(piece);
    if (tall < large * 0.06 || (tall < large * 0.2 && piece.right - piece.left < large * 0.2)) continue;
    const center = (piece.top + piece.bottom) / 2;
    const row = center < middle && piece.bottom < middle + large * 0.16 ? 'minutes' : center > middle && piece.top > middle - large * 0.16 ? 'half' : null;
    const edge = row && rows[row].length > 0 ? Math.max(...rows[row].map(({ right }) => right)) : digit.right;
    const isNext = piece.left - edge < large * (row && rows[row].length > 0 ? 0.3 : 0.5);
    const isThin = tall < large * 0.2 && Math.abs(center - middle) < large * 0.15;
    // What's left of the line between them
    if (isThin && piece.left - digit.right < large * 0.75) continue;
    // The dash, the next hour, an arrow or the edge of the sign ends it
    if (!row || isThin || tall > large * 0.62) break;
    if (isNext && tall >= large * 0.2) rows[row].push(piece);
  }
  if (rows.minutes.length === 0 || rows.half.length === 0) return null;
  const [minutes, half] = [around(rows.minutes), around(rows.half)];
  // A blurred dash runs into the AM before it, and starts higher
  if (half.right > minutes.right + large * 0.35) half.right = Math.min(picture.width - 1, Math.round(minutes.right + large * 0.2));
  if (heightOf(half) > heightOf(minutes) * 1.2) half.top = half.bottom - heightOf(minutes) + 1;
  // On Ottawa's signs both start at the same place. Without its pale first half, 30 would be read as 00
  const wideOf = ({ left, right }: Piece) => right - left + 1;
  if (pale || wideOf(minutes) < wideOf(half) * 0.58) minutes.left = Math.min(minutes.left, half.left);
  if (pale) half.left = minutes.left;
  // Two characters each, even when a blurred photo makes one shape of them, and both about half as tall as the digit
  const isSmallPrint = (piece: Piece) => {
    const [wide, tall] = [piece.right - piece.left + 1, heightOf(piece)];
    return wide > tall * 0.75 && wide < large * 1.1 && tall > large * 0.25 && tall < large * 0.68;
  };
  return isSmallPrint(minutes) && isSmallPrint(half) && minutes.left < half.right && half.left < minutes.right ? { minutes, half } : null;
}

/** An arrow is as tall as a digit and has the days beside it, but it's solid: from its point to its end, each column is one piece around the middle. */
function isArrow({ width, grey }: GreyPicture, { left, right, top, bottom }: Piece, cut: number): boolean {
  const tall = bottom - top + 1;
  const wide = right - left + 1;
  // A 1 is solid too
  if (wide < tall * 0.5) return false;
  let solid = 0;
  for (let x = left; x <= right; x++) {
    let [first, last, count] = [-1, -1, 0];
    for (let y = top; y <= bottom; y++) {
      if (grey[y * width + x] >= cut) continue;
      if (first < 0) first = y;
      last = y;
      count++;
    }
    if (count > 0 && count > (last - first + 1) * 0.9 && Math.abs((first + last) / 2 - (top + bottom) / 2) < tall * 0.12) solid++;
  }
  return solid > wide * 0.75;
}

/** The same by their place, for a pale photo on which each letter falls to pieces: two lines on top of each other, about as wide as the digit is tall. */
function palePrint({ width, height, grey }: GreyPicture, digit: Piece): Pick<RaisedClock, 'minutes' | 'half'> | null {
  const large = heightOf(digit);
  const [left, right] = [digit.right + 1 + Math.round(large * 0.03), Math.min(width - 1, Math.round(digit.right + large * 1.5))];
  const inkAt = (x: number, y: number) => Math.max(0, 246 - grey[y * width + x]);
  /** From its first to its last ink, within a band this far down the digit */
  const lineIn = (from: number, to: number): Piece | null => {
    const [top, bottom] = [Math.max(0, Math.round(digit.top + large * from)), Math.min(height - 1, Math.round(digit.top + large * to))];
    const columns = Array.from({ length: Math.max(0, right - left + 1) }, (_, i) => {
      let sum = 0;
      for (let y = top; y <= bottom; y++) sum += inkAt(left + i, y);
      return sum / (bottom - top + 1);
    });
    const most = [...columns].sort((a, b) => b - a)[Math.floor(columns.length * 0.15)] ?? 0;
    if (most < 5) return null;
    const isInk = (i: number) => columns[i] > most * 0.25;
    // The digit's own blurred edge comes first
    let start = 0;
    while (start < large * 0.2 && columns[start + 1] < columns[start]) start++;
    const first = columns.findIndex((_, i) => i >= start && isInk(i));
    let last = first;
    for (let i = first; i < columns.length && i - last <= large * 0.2; i++) if (isInk(i)) last = i;
    return { left: left + first, right: left + last, top, bottom };
  };
  const [minutes, half] = [lineIn(-0.06, 0.46), lineIn(0.58, 1.06)];
  if (!minutes || !half || Math.abs(minutes.left - half.left) > large * 0.3) return null;
  // Both are as wide on every sign. A scratch or the dash can make one of them longer, and half a 3 gone would leave a 0 behind
  const from = Math.min(minutes.left, half.left);
  const [short, long] = [Math.min(minutes.right, half.right), Math.max(minutes.right, half.right)];
  const to = long - short > large * 0.2 ? Math.round(short + large * 0.06) : long;
  const wide = (to - from + 1) / large;
  if (wide < 0.7 || wide > 1.35 || from - digit.right > large * 0.4) return null;
  const fitted = [minutes, half].map(({ top, bottom }): Piece => {
    const rows = Array.from({ length: bottom - top + 1 }, (_, i) => {
      let sum = 0;
      for (let x = from; x <= to; x++) sum += inkAt(x, top + i);
      return sum;
    });
    const fullest = Math.max(...rows);
    const inked = rows.flatMap((ink, i) => (ink > fullest * 0.3 ? [i] : []));
    return { left: from, right: to, top: top + inked[0], bottom: top + inked[inked.length - 1] };
  });
  return fitted.every(line => heightOf(line) > large * 0.25 && heightOf(line) < large * 0.55) ? { minutes: fitted[0], half: fitted[1] } : null;
}

/** How dark a large digit is, at least. Behind a windshield or in fog, black is no more than grey. */
const DARK = 140;
const PALE = [DARK, 175, 210];

/** The clock times with small raised minutes, on a calm picture. `ring` is the radius of the sign's ring, or what it would be, in pixels. */
function raisedClocks(calm: GreyPicture, ring: number, pale: boolean): RaisedClock[] {
  const found: RaisedClock[] = [];
  for (const cut of pale ? PALE : [DARK]) {
    const large = shapes(calm, { left: 0, right: calm.width, top: 0, bottom: calm.height }, cut).filter(piece => (
      heightOf(piece) >= ring * 0.28 && heightOf(piece) <= ring * 0.8 && piece.right - piece.left < heightOf(piece) * 1.1
    ));
    for (const digit of large) {
      // Found already, where it's darker
      if (found.some(({ hour }) => cut > DARK && hour.left <= digit.right && digit.left <= hour.right && hour.top <= digit.bottom && digit.top <= hour.bottom)) continue;
      const small = isArrow(calm, digit, cut) ? null : smallPrint(calm, digit, pale) ?? (pale ? palePrint(calm, digit) : null);
      if (!small) continue;
      // The 1 of 10, 11 and 12
      const tall = heightOf(digit);
      const before = large.filter(piece => (
        piece !== digit && Math.abs(piece.top - digit.top) < tall * 0.2 && Math.abs(piece.bottom - digit.bottom) < tall * 0.2
        && piece.right < digit.left + tall * 0.1 && piece.right > digit.left - tall * 0.4
        // Not the edge of the sign
        && piece.right - piece.left > tall * 0.1
      ));
      found.push({ hour: around([...before.slice(-1), digit]), ...small, pale });
    }
  }
  // "00" and "30" are about as wide: one that's much narrower than the other on its row lost a digit
  const wideOf = ({ minutes }: RaisedClock) => minutes.right - minutes.left + 1;
  return found.flatMap(clock => {
    const row = found.filter(({ hour }) => Math.abs(hour.top - clock.hour.top) < heightOf(clock.hour) * 0.4);
    if (wideOf(clock) > Math.max(...row.map(wideOf)) * 0.6) return [clock];
    const whole = pale ? palePrint(calm, clock.hour) : null;
    return whole ? [{ ...clock, ...whole }] : [];
  });
}

/**
 * The same, row by row. "From" and "to" make two; with any other number, some weren't found.
 * `pale` looks for print that is hardly there as well. It finds words and dirt too, so that only counts once it's read.
 */
export function raisedRows(calm: GreyPicture, ring: number, pale = false): RaisedClock[][] {
  const rows: RaisedClock[][] = [];
  for (const clock of raisedClocks(calm, ring, pale).sort((a, b) => a.hour.top - b.hour.top)) {
    const row = rows.find(([first]) => Math.abs(first.hour.top - clock.hour.top) < heightOf(first.hour) * 0.4);
    if (row) row.push(clock);
    else rows.push([clock]);
  }
  return rows.map(row => {
    // Both hours are as tall. The dash between them can look like a small pale one
    const least = pale ? Math.max(...row.map(({ hour }) => heightOf(hour))) * 0.7 : 0;
    return row.filter(({ hour }) => heightOf(hour) > least).sort((a, b) => a.hour.left - b.hour.left);
  });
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

// ─── What they say ────────────────────────────────────────────────────────────

const [COLUMNS, ROWS] = [10, 14];

/** How dark one character of a piece is, on a grid of 10 by 14. `from` and `to` are shares of the piece's width. */
function character({ width, height, grey }: GreyPicture, piece: Piece, from: number, to: number): Float32Array {
  const dark = new Float32Array(COLUMNS * ROWS);
  const wide = piece.right - piece.left + 1;
  for (let i = 0; i < dark.length * 9; i++) {
    const cell = Math.floor(i / 9);
    const [across, down] = [((cell % COLUMNS) + ((i % 3) + 0.5) / 3) / COLUMNS, (Math.floor(cell / COLUMNS) + (Math.floor((i % 9) / 3) + 0.5) / 3) / ROWS];
    const x = Math.min(width - 1, Math.floor(piece.left + wide * (from + (to - from) * across)));
    const y = Math.min(height - 1, Math.floor(piece.top + heightOf(piece) * down));
    dark[cell] += (255 - grey[y * width + x]) / 9;
  }
  return dark;
}

/** 1 for the same character, 0 for nothing in common */
function likeness(a: Float32Array, b: Float32Array): number {
  const mean = (values: Float32Array) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const [meanA, meanB] = [mean(a), mean(b)];
  let [ab, aa, bb] = [0, 0, 0];
  a.forEach((value, i) => {
    ab += (value - meanA) * (b[i] - meanB);
    aa += (value - meanA) ** 2;
    bb += (b[i] - meanB) ** 2;
  });
  return ab / Math.sqrt(aa * bb + 1e-6);
}

const drawn = (cells: string) => Float32Array.from(cells, Number);
/**
 * The small print of Ottawa's signs: the first digit of "00" and "30", and the first letter of AM and PM.
 * From 0 to 9 for how dark each cell is, on average over sharp photos.
 */
const PRINT = {
  zero: drawn('01456652001477667620378433685159611148726940002782793000179379300017937930001783793000178369410038825862115961377434784125766676211245665311'),
  three: drawn('13566541002687777510366324882023200278301101148820000367961000036895100002347730321011595055200059715752227960466556873024556663102344443111'),
  a: drawn('00146410000017871000003898300000598850000179787100028848820003974794000597479500179767971038855688205962226940694000496177200027614410001441'),
  p: drawn('45555542016876677611795334784179311159517830016961795334794179766786217965555311794222110179300000017930000001783000000168300000014520000001'),
};

/** Which of two shapes a piece of print starts with. Null unless it's clearly more like one of them. */
function shapeOf<T>(start: Float32Array, [a, ifA]: [Float32Array, T], [b, ifB]: [Float32Array, T]): T | null {
  const [likeA, likeB] = [likeness(start, a), likeness(start, b)];
  if (Math.max(likeA, likeB) < 0.5 || Math.abs(likeA - likeB) < 0.3) return null;
  return likeA > likeB ? ifA : ifB;
}

function inkIn(dark: Float32Array, left: number, right: number, top: number, bottom: number): number {
  let sum = 0;
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) sum += dark[y * COLUMNS + x];
  return sum / ((right - left) * (bottom - top));
}

const MINUTES = ['00', '15', '30', '45'];

/** The small digits, from what the reader made of them and from their shape. Null when that leaves a choice. */
function minutesFrom(read: string, picture: GreyPicture, { minutes: piece, pale }: RaisedClock): string | null {
  const first = character(picture, piece, 0, 0.46);
  const shape = shapeOf(first, [PRINT.zero, '00'], [PRINT.three, '30']);
  // No other minutes start with either of them
  if (shape) return read === shape || !MINUTES.includes(read) ? shape : null;
  // A 0 is closed on both sides, the 3 of "30" is open to the left
  const closed = inkIn(first, 0, 4, 4, 10) / (inkIn(first, 6, 10, 4, 10) + 1);
  // "00" is one character twice, which no other minutes are
  let alike = 0;
  for (let next = 0.44; next < 0.63; next += 0.02) {
    alike = Math.max(alike, likeness(character(picture, piece, 0, 1 - next), character(picture, piece, next, 1)));
  }
  if (read === '00') return closed > 0.72 || (closed > 0.6 && alike > 0.7) ? read : null;
  if (read === '30') return closed < 0.64 ? read : null;
  // Readers often drop one of the two. Of all minutes on signs, only "00" and "30" have a 0 or a 3.
  // Where the print is hardly there, a 0 can look as open as a 3
  if (closed < 0.56) return read === '0' || read === '3' ? (pale ? null : '30') : MINUTES.includes(read) ? read : null;
  if (closed > 0.8 && read === '0') return '00';
  if (closed > 0.8 && alike > 0.75) return /[135]/.test(read) ? null : '00';
  return MINUTES.includes(read) ? read : null;
}

/** AM or PM, from the letter the reader made of it and from its shape. Null when the two disagree or neither can tell. */
function halfFrom(read: string | undefined, picture: GreyPicture, piece: Piece): 'A' | 'P' | null {
  const letter = character(picture, piece, 0, 0.44);
  const shape = shapeOf(letter, [PRINT.a, 'A' as const], [PRINT.p, 'P' as const]);
  if (shape) return read && /[AP]/.test(read) && read !== shape ? null : shape;
  // An A has a leg at the lower right, where a P has nothing. Measured on blurred signs: always over 0.9 for an A, never over 0.75 for a P
  const leg = inkIn(letter, 5, 10, 8, 14) / (inkIn(letter, 0, 5, 0, 7) + 1);
  if (leg > 0.9) return read === 'P' ? null : 'A';
  return read !== 'A' && leg < (read === 'P' ? 0.8 : 0.55) ? 'P' : null;
}

/**
 * The hours in full, such as "6:00 AM - 3:30 PM", from what a reader made of
 * them side by side and from the shapes of the small print. A reader may drop
 * half of it, but where the two disagree, or neither can tell, it's null.
 */
export function hoursFrom(read: string, picture: GreyPicture, clocks: RaisedClock[]): string | null {
  const times = [...read.matchAll(/(\d{1,2}) ?: ?(\d{0,2})[^\dAP]*([AP])?/g)];
  if (times.length !== 2 || clocks.length !== 2) return null;
  const said = clocks.map((clock, i) => {
    const [, hour, digits, letter] = times[i];
    const [minutes, half] = [minutesFrom(digits, picture, clock), halfFrom(letter, picture, clock.half)];
    return minutes && half && +hour >= 1 && +hour <= 12 ? `${hour}:${minutes} ${half}M` : null;
  });
  // From 6 AM to 6 AM: one of the two is a PM
  return said.includes(null) || said[0] === said[1] ? null : said.join(' - ');
}
