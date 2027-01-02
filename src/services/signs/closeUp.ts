import { arrowOn, SignArrow } from './arrow';
import { blurredHours, CLEAR_VIEW, flatten, GreyPicture, printRows, wordsOver, wordsUnder } from './ink';
import { normaliseSign, parsePlate, ParsedPlate } from './parse';
import { greenPlate } from './payment';
import { completePlates, inFront, parsePost, SignLine, startsLoadingZone } from './post';
import { calmed, hoursFrom, onOneLine, RaisedClock, raisedRows } from './raised';
import { Plane, pointOn, turnedBy } from './ring';
import { Area, boxFrom, boxOn, lineFrom, lineOn, moved, Part, partOf, PhotoLine, placeOn, planeFrom, sheetOfWords, slopeOn } from './sheet';
import { Box, CLOSE_UP_SIZE, findSymbols, isSame, Known, PICTURE_SIZE, SignPicture, SignSymbol } from './symbol';
import { SignView, viewOf } from './view';

/**
 * Reads the signs on a photo the way a person would: find them on the whole
 * picture, then look at each one straight and from close up, more than once if
 * the looks don't agree. A wrong hour can cost a ticket, so what stays unclear is
 * left for the driver to check.
 */

/** What was seen on a photo, all of it turned to face us (sheet.ts) */
export interface Look {
  /** Null when this device can't read text on a photo */
  lines: SignLine[] | null;
  symbols: SignSymbol[];
  /** Null when there is no sign */
  view: SignView | null;
}

/** How this device looks at the photo. Sizes are for the long side, in pixels. */
export interface Eyes {
  /** Null when this device can't read text */
  text(size: number, part: Part | null): Promise<PhotoLine[] | null>;
  /** Never enlarged */
  pixels(size: number, part: Part | null): Promise<SignPicture | null>;
  /** The text on a picture this app drew */
  drawn(picture: GreyPicture): Promise<PhotoLine[] | null>;
}

/** Enough detail for a sign's small print from a few metres away */
const READING_SIZE = 2400;
const PIECE_SIZE = 2000;
/** A photo of more signs than this shows a street, not one parking spot. */
const MOST_SIGNS = 4;
/** From the middle of the ring to its edge on the two close-ups, in pixels. Readers slip up on different sizes. */
const CLOSE = 150;
const LESS_CLOSE = 105;
/** The words of a sign don't run steeper than this below its ring, in radians */
const MOST_SLOPE = 0.22;
/** This close to the side of a close-up, a word may be cut off. */
const EDGE = 0.012;

/** A symbol that shows how its sign lies on the photo */
type Ring = SignSymbol & { plane: Plane };
const isRing = (symbol: SignSymbol): symbol is Ring => symbol.plane !== undefined && !symbol.shows;

const middle = ({ x, y, width, height }: Box) => ({ x: x + width / 2, y: y + height / 2 });

function isIn(area: Area, box: Box): boolean {
  const { x, y } = middle(box);
  return x > area.left && x < area.right && y > area.top && y < area.bottom;
}

/** What hangs together with these: right above or below, with no more than `gap` in between. A shop's name further down doesn't. */
function attached(lines: SignLine[], to: Box[], gap: number, beside: number): SignLine[] {
  const kept: SignLine[] = [];
  for (let rest = lines; ;) {
    const near = rest.filter(line => [...to, ...kept].some(box => (
      Math.max(line.y - box.y - box.height, box.y - line.y - line.height) < gap && Math.abs(middle(line).x - middle(box).x) < beside
    )));
    if (near.length === 0) return kept;
    kept.push(...near);
    rest = rest.filter(line => !near.includes(line));
  }
}

const RING: Box = { x: -1, y: -1, width: 2, height: 2 };

/** Without the letter inside the ring, which the symbol already stands for. Only "P$" says more. */
function withoutLetter(lines: SignLine[]): SignLine[] {
  return lines.flatMap(line => {
    const { x, y } = middle(line);
    if (Math.hypot(x, y) > 0.75) return [line];
    return parsePlate(line.text).paid ? [{ ...line, y: 1, height: 0.3 }] : [];
  });
}

/** The words of a sign aren't further below its ring than this */
const LOWEST_WORDS = 6.8;

const longSide = ({ left, right, top, bottom }: Area, radius: number) => Math.round(Math.max(right - left, bottom - top) * radius);

/** The plate around a ring: its words are below, down to the next ring. */
function plateArea(others: Box[], lines: SignLine[], from = 0): Area {
  const area: Area = { left: -1.9, right: 1.9, top: -1.35, bottom: from + LOWEST_WORDS };
  for (const other of others) {
    const { x, y } = middle(other);
    if (y > 1.2 && Math.abs(x) < 1.6) area.bottom = Math.min(area.bottom, y - other.height * 0.6);
  }
  // Some plates are much wider than their ring
  for (const line of lines) {
    const { x, y } = middle(line);
    if (Math.abs(x) > 1 || y < 1 || y > Math.min(area.bottom, 5)) continue;
    area.left = Math.max(-4, Math.min(area.left, line.x - 0.3));
    area.right = Math.min(4, Math.max(area.right, line.x + line.width + 0.3));
  }
  for (const other of others) {
    const { x, y } = middle(other);
    if (Math.abs(y) > 1 || Math.abs(x) < 1.6) continue;
    if (x > 0) area.right = Math.min(area.right, x / 2);
    else area.left = Math.max(area.left, x / 2);
  }
  return area;
}

// ─── One sign, read more than once ────────────────────────────────────────────

/** Says something about when, how long or for whom */
const speaks = ({ action, actionFrom, limit, paid, times, season, except, schoolDays, tow }: ParsedPlate) => (
  (action !== null && actionFrom !== 'letter') || limit !== null || paid || times.length > 0 || season !== null || except.length > 0 || schoolDays || tow
);

interface Reading { text: string; meaning: string | null; plate: ParsedPlate }

function readingOf(text: string): Reading {
  const plate = parsePlate(text);
  const { doubts, unread, ...said } = plate;
  return { text, plate, meaning: doubts.length === 0 && speaks(plate) ? JSON.stringify(said) : null };
}

/** The same row of the sign, as each look read it */
interface Row extends Box { texts: (string | null)[] }

function rowsOf(looks: SignLine[][]): Row[] {
  const rows: { y: number; height: number; found: { line: SignLine; look: number }[] }[] = [];
  const all = looks.flatMap((lines, look) => lines.map(line => ({ line, look }))).sort((a, b) => middle(a.line).y - middle(b.line).y);
  /** The share of the shorter one that's right above or below the other */
  const shared = (a: Box, b: Box) => (Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) / Math.min(a.width, b.width);
  for (const next of all) {
    const { y } = middle(next.line);
    // What one look saw above each other are two rows, even when a street sign beside them hangs in between
    const row = rows.filter(({ y: at, height, found }) => (
      y - at < Math.min(height, next.line.height) * 0.55 && !found.some(({ line, look }) => look === next.look && shared(line, next.line) > 0.4)
    )).sort((a, b) => Math.max(...b.found.map(({ line }) => shared(line, next.line))) - Math.max(...a.found.map(({ line }) => shared(line, next.line))) || b.y - a.y)[0];
    if (row) {
      row.found.push(next);
      row.y += (y - row.y) / row.found.length;
      row.height += (next.line.height - row.height) / row.found.length;
    } else {
      rows.push({ y, height: next.line.height, found: [next] });
    }
  }
  return rows.map(({ y, height, found }) => {
    const left = Math.min(...found.map(({ line }) => line.x));
    const right = Math.max(...found.map(({ line }) => line.x + line.width));
    return {
      x: left,
      y: y - height / 2,
      width: right - left,
      height,
      texts: looks.map((_, look) => found.filter(piece => piece.look === look).map(piece => piece.line)
        .sort((a, b) => a.x - b.x).map(({ text }) => text).join(' ') || null),
    };
  });
}

/** What the looks say together about one row. Null if it's nothing but a scrap. */
function agreed({ texts, ...box }: Row): SignLine | null {
  const readings = texts.flatMap(text => (text === null ? [] : [readingOf(text)]));
  const votes = new Map<string, Reading[]>();
  // The last looks are the closest ones
  for (const reading of [...readings].reverse()) {
    const key = reading.meaning ?? normaliseSign(reading.text);
    votes.set(key, [...votes.get(key) ?? [], reading]);
  }
  const ranked = [...votes.values()].sort((a, b) => Number(b[0].meaning !== null) - Number(a[0].meaning !== null) || b.length - a.length);
  const [best, next] = ranked;
  // An arrow or a screw, seen as a letter only once
  if (!best[0].meaning && best.length === 1 && readings.length === 1 && texts.length > 1 && !/[A-Z]{3}|\d|^NO$/.test(normaliseSign(best[0].text).trim())) return null;
  const line: SignLine = { ...box, text: best[0].text };
  // Hours that every look read another way, and none of them in full
  if (!best[0].meaning && votes.size > 1 && readings.some(({ text }) => /\d\s?-\s?\d/.test(normaliseSign(text)))) line.unsure = 'hours';
  // Seen by more than one look, but by none the right way up
  if (line.text === '?') line.unsure = 'words';
  if (next?.[0].meaning && next.length >= best.length) {
    const [a, b] = [best[0].plate, next[0].plate];
    const differ = (of: (plate: ParsedPlate) => unknown) => JSON.stringify(of(a)) !== JSON.stringify(of(b));
    line.unsure = differ(plate => [plate.limit, plate.times.map(({ hours }) => hours)]) ? 'hours'
      : differ(plate => plate.times) ? 'days' : differ(plate => plate.season) ? 'season' : 'words';
  }
  return line;
}

/** Days and no hours, however blurred */
function namesDays(text: string): boolean {
  const { times, doubts } = parsePlate(text);
  return times.every(({ hours }) => hours.length === 0) && (times.length > 0 || doubts.includes('days'));
}

/** The days are there in English and right below in French. Where looks differ, the readings that say the same in both are right. */
function inBothLanguages(rows: { row: Row; line: SignLine | null }[]): void {
  for (const [i, { row, line }] of rows.entries()) {
    const below = rows[i + 1];
    if (!line || !below?.line || parsePlate(`${line.text}\n${below.line.text}`).doubts.every(doubt => doubt !== 'days')) continue;
    const daysIn = ({ texts }: Row) => texts.flatMap(text => (text && namesDays(text) ? [text] : []));
    const same = daysIn(row).flatMap(a => daysIn(below.row).flatMap(b => {
      const { times, doubts, unread } = parsePlate(`${a}\n${b}`);
      return times.length === 1 && times[0].hours.length === 0 && doubts.length === 0 ? [{ a, b, days: String(times[0].days), unread: unread.length }] : [];
    }));
    if (new Set(same.map(({ days }) => days)).size !== 1) continue;
    const [best] = same.sort((a, b) => a.unread - b.unread);
    [[line, best.a], [below.line, best.b]].forEach(([to, text]) => Object.assign(to, { text, unsure: undefined }));
  }
}

/** The same print once more, a little higher or lower, and read as something else by one look only: "DAVE7" for "PAYEZ À LA" */
function isStray(row: Row, rows: Row[]): boolean {
  const seen = ({ texts }: Row) => texts.filter(text => text !== null).length;
  if (seen(row) > 1 || row.texts.some(text => text !== null && readingOf(text).meaning !== null)) return false;
  const shared = (a: Box, b: Box, at: 'x' | 'y', size: 'width' | 'height') => (Math.min(a[at] + a[size], b[at] + b[size]) - Math.max(a[at], b[at])) / Math.min(a[size], b[size]);
  return rows.some(other => seen(other) > 1 && shared(row, other, 'y', 'height') > 0.5 && shared(row, other, 'x', 'width') > 0.5);
}

function agreement(looks: SignLine[][]): SignLine[] {
  const all = rowsOf(looks);
  const rows = all.filter(row => !isStray(row, all)).map(row => ({ row, line: agreed(row) }));
  inBothLanguages(rows);
  return rows.flatMap(({ line }) => line ?? []);
}

/** Both looks read the same on every row, and nothing is left to wonder about. */
function isSettled(looks: SignLine[][], symbol: SignSymbol | null): boolean {
  const same = rowsOf(looks).every(({ texts }) => {
    const [first, ...others] = texts.map(text => (text === null ? null : readingOf(text)));
    return others.every(other => first && other && (first.meaning ?? normaliseSign(first.text)) === (other.meaning ?? normaliseSign(other.text)));
  });
  if (!same) return false;
  const plates = parsePost(agreement(looks), symbol ? [symbol] : []);
  return completePlates(plates) !== null && plates.every(plate => plate.doubts.length === 0);
}

/** "15 MIN.", with small letters beside a large 5 */
function isLimit(text: string): boolean {
  const { limit, times, doubts } = parsePlate(text);
  return limit !== null && times.length === 0 && doubts.length === 0;
}

/** Whether one of these lines stands where the days are and has something to say there, if only that it's unclear */
function sayDays(lines: SignLine[], days: Box): boolean {
  const isThere = ({ y, height }: Box) => y <= days.y + days.height && days.y <= y + height;
  const says = ({ text }: SignLine) => {
    const plate = parsePlate(text);
    const words = normaliseSign(text).match(/[A-Z]{3,}/g) ?? [];
    return speaks(plate) || plate.doubts.length > 0 || (words.length > 0 && plate.unread.length === 0);
  };
  if (lines.some(line => isThere(line) && says(line))) return true;
  // Half-read in both languages, they can still be clear together
  const both = lines.filter(line => isThere(line) || (line.y > days.y && line.y < days.y + days.height + 0.5));
  const { times, doubts } = parsePlate(both.map(({ text }) => text).join('\n'));
  return both.some(isThere) && times.length === 1 && times[0].hours.length === 0 && doubts.length === 0;
}

/** How far these lines run downhill on a sheet. A ring shows which way is up: words that run far from level under it are none. */
function slopeOf(sheet: Plane, lines: PhotoLine[], hasRing: boolean): number {
  const slopes = lines.map(line => slopeOn(sheet, line)).sort((a, b) => a - b);
  const slope = slopes[Math.floor(slopes.length / 2)] ?? 0;
  return hasRing && Math.abs(slope) > MOST_SLOPE ? 0 : slope;
}

/**
 * Whether a look read the same large digits before and after the dash as the raised hours say. Readers stumble
 * over the small minutes, hardly ever over these: "928 - 3PM" is "9:00 AM - 3:00 PM". Null for a side it doesn't show.
 */
function sameDigits(raised: RaisedRow, line: SignLine): (boolean | null)[] {
  const text = normaliseSign(line.text);
  const [, from, to] = raised.text!.match(/^(\d).*- (\d)/)!;
  const before = line.x - raised.x;
  const first = before < 0.15 ? text.match(/^[^\d-]*(\d)(\d?)/) : null;
  const second = text.match(/-\D*(\d)/);
  return [
    // The edge of the sign can look like a 1
    first && (first[1] === from || (before < -0.15 && first[2] === from)),
    second && second[1] === to,
  ];
}

/** From the middle of the ring to its edge on the picture shapes are looked for on, in pixels: they're large and solid. */
const SHAPES = 60;
/** How far down a plate with words alone can go that hangs below a parking sign */
const LOWEST = 10;

/** What a sign shows besides its ring and its words */
interface Shapes {
  /** The arrows, and the height they stand at */
  arrow: (Box & { way: SignArrow }) | null;
  /** The green plate below a sign where parking is paid. Without the P$ on it, it may say anything. */
  green: (Box & { pays: boolean }) | null;
}

async function findShapes(eyes: Eyes, sheet: Plane, area: Area, symbol: SignSymbol | null): Promise<Shapes> {
  // Arrows can stand beside the lower half of the ring. Words alone say less about how far the plate goes.
  const plate: Area = symbol ? { ...area, top: 0.5 } : { ...area, left: area.left - 0.6, right: area.right + 0.6 };
  const isParking = symbol?.action === 'parking';
  // The next ring is another sign, but the disc with the P$ is further down than any words
  const strip = isParking && area.bottom >= LOWEST_WORDS ? { ...plate, bottom: LOWEST } : plate;
  const picture = await eyes.pixels(longSide(strip, SHAPES), partOf(sheet, strip));
  if (!picture) return { arrow: null, green: null };
  const [wide, unit] = [strip.right - strip.left, picture.width / (strip.right - strip.left)];
  const center = symbol ? -strip.left : wide / 2;
  const rows = ({ top, bottom }: { top: number; bottom: number }, size: number): Box => (
    { x: strip.left, width: wide, y: strip.top + top / size, height: (bottom - top + 1) / size }
  );
  const height = Math.min(picture.height, Math.round((plate.bottom - plate.top) * unit));
  const own = { ...picture, height, rgb: picture.rgb.subarray(0, height * picture.width * 3) };
  const arrow = arrowOn(flatten(own, Math.round(wide * SHAPES), SHAPES * 0.5, symbol?.veil), center * SHAPES, SHAPES);
  const green = isParking ? greenPlate(picture, center * unit, unit) : null;
  return { arrow: arrow && { ...rows(arrow, SHAPES), way: arrow.way }, green: green && { ...rows(green, unit), pays: green.pays } };
}

/** How to look at nothing but one row of hours, found by trying on rows that no other look had read: nearly all need only the first */
const ROW_LOOKS: ['straight' | 'level', number][] = [['straight', 60], ['level', 120]];

/** What one sign says, on its own sheet, and its longer lines where they stand on the photo. `first` is what the whole photo showed there. */
async function readSign(eyes: Eyes, sheet: Plane, area: Area, first: SignLine[], symbol: SignSymbol | null, { arrow, green }: Shapes): Promise<{ words: SignLine[]; long: PhotoLine[] }> {
  const look = async (from: Plane, radius: number): Promise<{ lines: SignLine[]; long: PhotoLine[] }> => {
    const part = partOf(from, area);
    const read = await eyes.text(longSide(area, radius), part) ?? [];
    const whole = read.filter(({ place: [x, y, ax, ay] }) => Math.min(x, x + ax) > EDGE && Math.max(x, x + ax) < 1 - EDGE && Math.min(y, y + ay) > 0);
    const long = whole.map(line => lineFrom(part, line)).filter(line => lineOn(from, line).width > 0.8);
    const lines = whole.map(line => lineOn(sheet, lineFrom(part, line)));
    return { lines: symbol ? withoutLetter(lines) : lines, long };
  };
  const near = await look(sheet, CLOSE);
  const { long } = near;
  let straight = turnedBy(sheet, slopeOf(sheet, long, symbol !== null));
  let print = await readPrint(eyes, straight, area, symbol);
  if (symbol && print.raised.some(({ text }) => text === null)) {
    // The ring may know better what's level than a line that was read across two rows
    const asRing = await readPrint(eyes, sheet, area, symbol);
    const hours = ({ raised }: Below) => raised.filter(({ text }) => text !== null).length;
    if (hours(asRing) > hours(print)) [straight, print] = [sheet, asRing];
  }
  const raised = print.raised.map(row => moved(row, straight, sheet));
  const isAt = (row: Box, line: Box) => middle(line).y > row.y - row.height * 0.1 && middle(line).y < row.y + row.height * 1.1;
  // Arrows read as "<" would only get in the way of the days between them
  const isMark = (line: SignLine) => arrow !== null && isAt(arrow, line) && !/[A-Z0-9]/.test(normaliseSign(line.text));
  /** For each row of raised hours, the large digits as the other looks read them: how often the same, and how often another one */
  const digits = raised.map(() => [{ same: 0, other: 0 }, { same: 0, other: 0 }]);
  const withRaised = (lines: SignLine[]) => [
    ...lines.filter(line => {
      const at = raised.findIndex(row => row.text !== null && isAt(row, line));
      if (at < 0) return !isMark(line);
      sameDigits(raised[at], line).forEach((isSame, side) => {
        if (isSame !== null) digits[at][side][isSame ? 'same' : 'other']++;
      });
      return false;
    }),
    ...raised.flatMap(({ text, half: _, ...box }) => (text === null ? [] : [{ ...box, text }])),
  ];
  const looks = [first, near.lines].map(withRaised);
  const days = print.days && moved(print.days, straight, sheet);
  const limit = print.limit && moved(print.limit, straight, sheet);
  const isDone = () => {
    if (!isSettled(looks, symbol)) return false;
    const words = agreement(looks);
    return (!days || sayDays(words, days)) && (!limit || words.some(line => isAt(limit, line)));
  };
  if (!isDone()) looks.push(withRaised((await look(straight, LESS_CLOSE)).lines));
  // Small print that's pale on the photo is clearer once the light is evened out
  if (!isDone() && (symbol?.veil ?? 0) > CLEAR_VIEW) looks.push(withRaised(withoutLetter((await print.lines()).map(line => lineOn(sheet, line)))));
  const words = agreement(looks);
  // Large digits that only the drawing showed can be wrong: an 8 whose left half is pale is a 3
  const isSeen = (i: number) => digits[i].some(({ same, other }) => same + other > 0);
  for (const [i, { text, x, y, width, height }] of raised.entries()) {
    const strip: Area = { left: x - 0.5, right: x + width + 0.5, top: y - 0.1, bottom: y + height + 0.1 };
    for (const [from, radius] of ROW_LOOKS) {
      if (text === null || isSeen(i)) break;
      const part = partOf(from === 'straight' ? straight : sheet, strip);
      withRaised((await eyes.text(longSide(strip, radius), part) ?? []).map(line => lineOn(sheet, lineFrom(part, line))));
    }
  }
  raised.forEach(({ text, half: _, ...row }, i) => {
    if (text === null || (isSeen(i) && digits[i].every(({ same, other }) => same >= other))) return;
    for (const line of words) if (isAt(row, line) && /\d/.test(line.text)) line.unsure = 'hours';
  });
  for (const { text, half, ...row } of raised) {
    if (text !== null) continue;
    const there = words.filter(line => isAt(row, line));
    // Hours it can see but not read are never left out
    if (there.length === 0 && !half) words.push({ ...row, text: '?', unsure: 'hours' });
    for (const line of there) if (/\d/.test(line.text) && !isLimit(line.text)) line.unsure = 'hours';
  }
  // Without the "2 H" above them, hours would seem to have no limit
  if (limit && !words.some(line => isAt(limit, line))) words.push({ ...limit, text: '?', unsure: 'hours' });
  // Without the days under them, hours would count every day
  if (days && !sayDays(words, days)) words.push({ ...days, text: '?', unsure: 'days' });
  if (!symbol) return { words, long };
  for (const row of print.hours.map(box => moved(box, straight, sheet))) {
    // Two arrows with a bolt between them look like hours, too
    const isArrows = arrow !== null && isAt(arrow, row);
    if (!isArrows && !words.some(line => isAt(row, line))) words.push({ ...row, text: '?', unsure: 'hours' });
  }
  const own = attached(words, [RING], 2.8, 1.3);
  // Print on the plate that no look could read
  for (const row of print.rows.map(box => moved(box, straight, sheet))) {
    // With nothing read at all, the hours in between may be too pale to see
    const gap = own.length > 0 ? 0.9 : 3;
    const isNext = [RING, ...own].some(box => row.y - box.y - box.height < gap && row.y > box.y + box.height * 0.5);
    if (isNext && !own.some(line => middle(row).y > line.y - 0.1 && middle(row).y < line.y + line.height + 0.1)) own.push({ ...row, text: '?', unsure: 'words' });
  }
  if (green && !own.some(({ text }) => parsePlate(text).paid)) {
    if (green.pays) own.push({ ...green, height: 0.5, text: 'PAY AT MACHINE' });
    else if (!own.some(line => isAt(green, line))) own.push({ ...green, height: 0.5, text: '?', unsure: 'words' });
  }
  return { words: own, long };
}

/** Hours with small raised minutes. The text is null where they're too blurred to tell. */
interface RaisedRow extends Box {
  text: string | null;
  /** Only half of a range, where there may be no more than words */
  half: boolean;
}

/** From the middle of the ring to its edge on the picture they're looked for on, in pixels */
const RAISED = 130;

/** What the evened-out print under the ring shows */
interface Below {
  raised: RaisedRow[];
  /** Every line of print, read or not */
  rows: Box[];
  /** Two hours with a dash between them, even when they're no more than blurred shapes */
  hours: Box[];
  /** Where the days stand under the last hours, read or not */
  days: Box | null;
  /** Where it says for how long, above the first hours, read or not */
  limit: Box | null;
  /** What the text reader makes of all of it, where it stands on the photo */
  lines(): Promise<PhotoLine[]>;
}

const NO_PRINT: Below = { raised: [], rows: [], hours: [], days: null, limit: null, lines: async () => [] };

async function readPrint(eyes: Eyes, sheet: Plane, area: Area, symbol: SignSymbol | null): Promise<Below> {
  const hasRing = symbol !== null;
  const strip = hasRing ? { ...area, top: Math.max(area.top, 0.95), bottom: Math.min(area.bottom - 0.2, 5.8) } : { ...area, bottom: Math.min(area.bottom, area.top + 9) };
  if (strip.bottom - strip.top < 0.5) return NO_PRINT;
  const part = partOf(sheet, strip);
  const picture = await eyes.pixels(longSide(strip, RAISED), part);
  if (!picture) return NO_PRINT;
  const wide = Math.round((strip.right - strip.left) * RAISED);
  const print = flatten(picture, wide, RAISED * 0.3, symbol?.veil);
  const radius = RAISED;
  const readRow = async (clocks: RaisedClock[]): Promise<RaisedRow> => {
    const pieces = clocks.flatMap(({ hour, minutes, half }) => [hour, minutes, half]);
    const [left, right] = [Math.min(...pieces.map(piece => piece.left)), Math.max(...pieces.map(piece => piece.right))];
    const [top, bottom] = [Math.min(...pieces.map(piece => piece.top)), Math.max(...pieces.map(piece => piece.bottom))];
    const read = clocks.length === 2 ? await eyes.drawn(onOneLine(print, clocks)) ?? [] : [];
    const words = read.sort((a, b) => a.place[0] - b.place[0]).map(line => line.text).join(' ');
    const text = hoursFrom(normaliseSign(words), print, clocks);
    return { text, half: !hasRing && clocks.length < 2, x: strip.left + left / radius, y: strip.top + top / radius, width: (right - left) / radius, height: (bottom - top) / radius };
  };
  const raised: RaisedRow[] = [];
  const calm = calmed(print);
  for (const clocks of raisedRows(calm, radius)) raised.push(await readRow(clocks));
  for (const clocks of raisedRows(calm, radius, true).filter(({ length }) => length === 2)) {
    const row = await readRow(clocks);
    const at = raised.findIndex(other => Math.abs(middle(other).y - middle(row).y) < other.height / 2);
    if (row.text !== null && at >= 0 && raised[at].text === null) raised[at] = row;
    // Where all of the photo is pale, hours too pale to read are still hours
    else if (at < 0 && (row.text !== null || (symbol?.veil ?? 0) > CLEAR_VIEW)) raised.push(row);
  }
  const across = ([top, bottom]: [number, number]): Box => ({ x: -1.1, y: strip.top + top / radius, width: 2.2, height: (bottom - top) / radius });
  const rows = printRows(print, -strip.left * radius, radius).map(across);
  const blurred = hasRing ? blurredHours(print, -strip.left * radius, radius).map(across) : [];
  // Large hours with small minutes are Ottawa's, and those name their days right below
  const read = raised.filter(({ text }) => text !== null).sort((a, b) => a.y - b.y);
  const rowsAt = ({ y, height }: Box): [number, number] => [(y - strip.top) * radius, (y + height - strip.top) * radius];
  const under = read.length > 0 && wordsUnder(print, -strip.left * radius, radius, rowsAt(read[read.length - 1]));
  const over = hasRing && read.length > 0 && wordsOver(print, -strip.left * radius, radius, rowsAt(read[0]), (1.1 - strip.top) * radius);
  const lines = async () => (await eyes.drawn(print) ?? []).map(line => lineFrom(part, line));
  return { raised, rows, hours: blurred, days: under ? across(under) : null, limit: over ? across(over) : null, lines };
}

/** The symbols on a piece of the photo, where they stand on the photo itself */
async function symbolsOn(eyes: Eyes, size: number, part: Part, known?: (picture: SignPicture) => Known): Promise<SignSymbol[]> {
  const picture = await eyes.pixels(size, part);
  return (picture ? findSymbols(picture, known?.(picture)) : []).map((near): SignSymbol => ({
    ...near, ...boxFrom(part, near), ...(near.plane ? { plane: planeFrom(part, near.plane) } : {}),
  }));
}

/** A symbol that was too small to tell, seen from closer, and what's right below it */
async function closerSymbols(eyes: Eyes, symbol: Ring, area: Area): Promise<SignSymbol[]> {
  const part = partOf(symbol.plane, { ...area, bottom: Math.min(area.bottom, 4) });
  const found = await symbolsOn(eyes, CLOSE_UP_SIZE, part);
  const isIt = (near: SignSymbol) => {
    const { x, y } = middle(boxOn(symbol.plane, near));
    return Math.hypot(x, y) < 0.5;
  };
  const near = found.find(isIt);
  return [
    near ? { ...near, action: near.action ?? symbol.action, plane: near.plane ?? symbol.plane, veil: near.veil ?? symbol.veil } : symbol,
    ...found.filter(other => other !== near && other.shows),
  ];
}

// ─── The whole photo ──────────────────────────────────────────────────────────

/** Says when, how long or that nobody may: not just for whom, as any shop front could */
const isRule = ({ actionFrom, except, limit, paid, times, season }: ParsedPlate) => (
  limit !== null || paid || times.length > 0 || season !== null || (actionFrom === 'words' && except.length === 0)
);
const SIGN_WORDS = /\b(?:PARKING|STOPPING|STANDING|STATIONNEMENT|STATIONNER|ARRET|INTERDIT|HANDICAP(?:PED|EE?S?)?)\b/;
/** On a plate that may have no ring. Shops say so too, but not right above or below one. */
const isZoneLine = ({ text }: { text: string }) => /\b(?:LOADING|CHARGEMENT|LIVRAISON)\b/.test(normaliseSign(text));
const isSignLine = ({ text }: { text: string }) => isRule(parsePlate(text)) || SIGN_WORDS.test(normaliseSign(text));
/** "LOADING / ZONE DE CHARGEMENT", or one of them with hours. A shop's door says only one. */
function isZone(lines: { text: string }[]): boolean {
  const zones = lines.filter(isZoneLine);
  return zones.length > 1 || (zones.length === 1 && lines.some(({ text }) => /\d\S?\s?[-–]\s?\d/.test(text)));
}

/** Lines that say a rule only together with the one right below: "DO NOT / BLOCK / DRIVEWAY" */
function saidTogether<T extends { text: string }>(lines: T[], boxOf: (line: T) => Box): T[] {
  // For whom it is can be on any shop's door
  const isSaid = ({ actionFrom, except }: ParsedPlate) => actionFrom === 'words' && except.length === 0;
  return lines.flatMap(line => {
    const above = boxOf(line);
    const under = lines.find(other => {
      const below = boxOf(other);
      const down = (middle(below).y - middle(above).y) / above.height;
      return down > 0.7 && down < 2.5 && Math.abs(middle(below).x - middle(above).x) < Math.max(below.width, above.width) / 2;
    });
    return under && isSaid(parsePlate(`${line.text}\n${under.text}`)) ? [line, under] : [];
  });
}
const onPhoto = ({ place: [x, y, width, , , height] }: PhotoLine): Box => ({ x, y, width, height });
const onSheet = (line: SignLine): Box => line;

const pieceAt = (x: number, y: number, size: number, shape: number): Part => ({ x, y, across: [size, 0], down: [0, size], ratio: shape });

/** The photo again in four overlapping pieces, for a sign too small or too dark to make out on the whole of it */
function piecesOf(shape: number): Part[] {
  const size = 0.58;
  return [0, 1 - size].flatMap(y => [0, 1 - size].map(x => pieceAt(x, y, size, shape)));
}

async function inPieces(eyes: Eyes, shape: number): Promise<PhotoLine[]> {
  const kept: PhotoLine[] = [];
  for (const part of piecesOf(shape)) {
    const found = (await eyes.text(PIECE_SIZE, part) ?? []).map(line => lineFrom(part, line));
    for (const line of found) {
      const center = ({ place: [left, top, ax, ay, dx, dy] }: PhotoLine) => [left + (ax + dx) / 2, top + (ay + dy) / 2];
      const twice = kept.findIndex(other => (
        Math.abs(center(other)[1] - center(line)[1]) < Math.abs(line.place[5]) / 2 && Math.abs(center(other)[0] - center(line)[0]) < Math.max(line.place[2], other.place[2]) * 0.6
      ));
      if (twice < 0) kept.push(line);
      else if (line.place[2] > kept[twice].place[2]) kept[twice] = line;
    }
  }
  return kept;
}

/** On a post with a ring narrower than this, in pixels, others may be too small to show on the whole photo. */
const SMALL_RING = 55;

/** Every symbol on the photo, with a closer look where the signs are small. From closer, only a clear one counts: leaves and bricks make rings too. */
async function allSymbols(eyes: Eyes, picture: SignPicture): Promise<SignSymbol[]> {
  let found = findSymbols(picture);
  const shape = picture.height / picture.width;
  const nearest = found.filter(({ action }) => action !== null).reduce<SignSymbol | null>((a, b) => (a && a.height >= b.height ? a : b), null);
  const around = (box: Box) => {
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2].map(at => Math.min(0.6, Math.max(0, at - 0.2)));
    return pieceAt(x, y, 0.4, shape);
  };
  const parts = !nearest ? piecesOf(shape) : (nearest.pixels ?? SMALL_RING) < SMALL_RING ? [around(nearest)] : [];
  for (const part of parts) {
    for (const near of await symbolsOn(eyes, PICTURE_SIZE, part)) {
      if (near.action === null) continue;
      const same = found.filter(other => !other.shows && (isSame(near, other) || isSame(other, near)));
      // Where a piece ends, half a ring can look like a smaller one
      if (same.some(other => other.action !== null && other.height * 1.15 >= near.height)) continue;
      found = [...found.filter(other => !same.includes(other)), near];
    }
  }
  return onSamePost(eyes, found);
}

/** How far up and down a post from one ring to look for the next, and how large to draw it, in pixels for a ring's radius */
const NEXT_RING = 9;
const ON_POST = 32;

/** One sign of a post alone can give the wrong answer. Where one was found, the post above and below it gets a look of its own. */
async function onSamePost(eyes: Eyes, found: SignSymbol[]): Promise<SignSymbol[]> {
  const clear = found.filter(isRing).filter(({ action }) => action !== null).sort((a, b) => b.width * b.height - a.width * a.height)[0];
  if (!clear) return found;
  const places = found.filter(isRing).map(ring => middle(boxOn(clear.plane, ring))).filter(({ x }) => Math.abs(x) < 1.2).map(({ y }) => y);
  const area: Area = { left: -1.7, right: 1.7, top: Math.max(-20, Math.min(...places) - NEXT_RING), bottom: Math.min(20, Math.max(...places) + NEXT_RING) };
  const isOnPhoto = (v: number) => pointOn(clear.plane, 0, v).every(at => at > 0 && at < 1);
  while (area.top < -1.5 && !isOnPhoto(area.top)) area.top += 0.5;
  while (area.bottom > 1.5 && !isOnPhoto(area.bottom)) area.bottom -= 0.5;
  let all = found;
  const itself = ({ width }: SignPicture) => {
    const radius = width / (area.right - area.left);
    return { x: -area.left * radius, y: -area.top * radius, radius };
  };
  for (const near of await symbolsOn(eyes, longSide(area, ON_POST), partOf(clear.plane, area), itself)) {
    const { x, width, height } = boxOn(clear.plane, near);
    const isNext = near.color !== 'blue' && !near.shows && Math.abs(x + width / 2) < 0.9 && Math.min(width, height) > 1.3 && Math.max(width, height) < 2.8;
    if (!isNext || (near.color === 'green' && near.action === null)) continue;
    // A green house around the sign is something else
    const same = all.filter(other => !other.shows && Math.max(other.height, near.height) < Math.min(other.height, near.height) * 2 && (isSame(near, other) || isSame(other, near)));
    if (same.some(({ action }) => action !== null || near.action === null)) continue;
    all = [...all.filter(other => !same.includes(other)), near];
  }
  return all;
}

/** Two plates of the height a loading zone has */
const ROOM_ABOVE = 8.5;
/** From its name down to the last line of a loading zone's plate */
const ZONE_HOURS = 3.5;
/** A plate with words goes further down than this from the middle of its ring. One with an arrow at most ends at about 2. */
const SHORTEST = 2.5;

/** Plates without a ring are easy to miss on the whole photo. Looks for one in the free room above a ring, from `free` down. */
async function withPlateAbove(eyes: Eyes, ring: Plane, free: number, lines: PhotoLine[]): Promise<PhotoLine[]> {
  const area: Area = { left: -1.9, right: 1.9, top: Math.max(-ROOM_ABOVE, free), bottom: -1.2 };
  const isOnPhoto = (v: number) => pointOn(ring, 0, v).every(at => at > 0 && at < 1);
  while (area.top < area.bottom && !isOnPhoto(area.top + 0.4)) area.top += 0.4;
  const isThere = (line: PhotoLine) => isIn(area, lineOn(ring, line));
  const isPlate = (line: PhotoLine) => isSignLine(line) || isZoneLine(line);
  if (area.bottom - area.top < 1.2 || lines.some(line => isThere(line) && isPlate(line))) return lines;
  const part = partOf(ring, area);
  const found = (await eyes.text(longSide(area, LESS_CLOSE), part) ?? []).map(line => lineFrom(part, line));
  return found.some(isPlate) ? [...lines.filter(line => !isThere(line)), ...found] : lines;
}

export async function readSigns(eyes: Eyes): Promise<Look> {
  const [read, picture] = await Promise.all([eyes.text(READING_SIZE, null), eyes.pixels(PICTURE_SIZE, null)]);
  let symbols = inFront(picture ? await allSymbols(eyes, picture) : []);
  const rings = symbols.filter(isRing).sort((a, b) => b.width * b.height - a.width * a.height);
  const shape = picture ? picture.height / picture.width : 4 / 3;
  let lines = read;
  const isSaidIn = (all: PhotoLine[]) => {
    // Next to a ring, that's the door of a shop
    const together = rings.length === 0 ? saidTogether(all, onPhoto) : [];
    return all.filter(line => isSignLine(line) || (isZoneLine(line) && isZone(all)) || together.includes(line));
  };
  if (lines && rings.length === 0 && isSaidIn(lines).length === 0) lines = await inPieces(eyes, shape);
  const rules = isSaidIn(lines ?? []);
  const sheet = (rings.find(ring => ring.action !== null) ?? rings[0])?.plane
    ?? sheetOfWords(rules.length > 0 ? rules : lines ?? [], shape);
  if (!sheet) return { lines: lines && [], symbols, view: null };

  const done: SignLine[] = [];
  const long: PhotoLine[] = [];
  /** What was read on the post, from top to bottom on the common sheet */
  const taken: { top: number; bottom: number }[] = [];
  const readPlate = async (plane: Plane, area: Area, symbol: SignSymbol | null): Promise<SignArrow | undefined> => {
    const onPlate = lines!.map(line => ({ line, on: lineOn(plane, line) })).filter(({ on }) => isIn(area, on));
    // What sticks out isn't on the plate
    const first = onPlate.map(({ on }) => on).filter(({ x, width }) => x > area.left - 0.2 && x + width < area.right + 0.2);
    const shapes = await findShapes(eyes, plane, area, symbol);
    const sign = await readSign(eyes, plane, area, symbol ? withoutLetter(first) : first, symbol, shapes);
    let { words } = sign;
    long.push(...sign.long);
    // Around words without a ring, only what hangs together with them is on the plate
    if (!symbol) {
      const together = saidTogether(words, onSheet);
      words = attached(words, words.filter(line => line.unsure || isSignLine(line) || together.includes(line)), 1.2, 1.7);
    }
    const down = [...words].sort((a, b) => middle(a).y - middle(b).y);
    // Always further down, or the same plate would be read again and again
    const next = down.findIndex((line, i) => (symbol || (i > 0 && line.y > area.top + 0.3)) && startsLoadingZone(down.slice(0, i).map(({ text }) => text), line.text, line.y - 1));
    if (next >= 0) words = down.slice(0, next);
    const way = shapes.arrow && (next < 0 || shapes.arrow.y < down[next].y) ? shapes.arrow.way : undefined;
    const end = next >= 0 ? down[next].y - 0.05 : Math.max(symbol ? 1 : area.top, ...words.map(({ y, height }) => y + height)) + 0.2;
    lines = lines!.filter(line => !onPlate.some(mine => mine.line === line && mine.on.y < end));
    if (symbol && next < 0) {
      // The tow truck's words can be far below the ring. Any hours down there belong to a sign whose symbol wasn't seen
      const under = lines.map(line => ({ line, on: lineOn(plane, line) })).filter(({ on }) => on.y > end - 0.3 && on.y < 11);
      const tab = attached(under.map(({ on }) => on), [RING, ...words], 3.2, 1.3);
      const next = tab.find(isSignLine)?.y ?? Infinity;
      if (tab.some(line => line.y < next && parsePlate(line.text).tow)) {
        const own = under.filter(({ on }) => tab.includes(on) && on.y < next);
        words.push(...own.map(({ on }) => on));
        lines = lines.filter(line => !own.some(mine => mine.line === line));
      }
    }
    done.push(...words.map(line => moved(symbol ? line : { ...line, arrow: way }, plane, sheet)));
    const place = moved({ x: -1, y: symbol ? -1.35 : area.top, width: 2, height: end - (symbol ? -1.35 : area.top) }, plane, sheet);
    taken.push({ top: place.y, bottom: place.y + place.height });
    if (next >= 0) {
      // As wide as any plate, and down to the next ring
      const { x } = middle(down[next]);
      const others = symbols.filter(other => other.plane && !other.shows).map(other => boxOn(plane, other));
      const before = done.length;
      await readPlate(plane, { left: x - 1.7, right: x + 1.7, top: end, bottom: plateArea(others, [], end).bottom }, null);
      if (done.length === before) done.push(...[down[next], { ...down[next], y: down[next].y + down[next].height, text: '?', unsure: 'words' as const }].map(line => moved(line, plane, sheet)));
    }
    return way;
  };

  // One after the other: each close-up holds a large picture in memory
  for (const ring of rings.slice(0, MOST_SIGNS)) {
    const others = symbols.filter(other => other !== ring && !other.shows).map(other => boxOn(ring.plane, other));
    const area = plateArea(others, (lines ?? []).map(line => lineOn(ring.plane, line)));
    let known: SignSymbol = ring;
    try {
      if (ring.action === null || (ring.pixels ?? 0) < 60) {
        const nearer = await closerSymbols(eyes, ring, area);
        symbols = [...symbols.filter(symbol => symbol !== ring), ...nearer];
        known = nearer.find(isRing) ?? ring;
      }
      if (lines) {
        const arrow = await readPlate(known.plane ?? ring.plane, area, { ...known, ...RING });
        symbols = symbols.map(symbol => (symbol === known ? { ...symbol, arrow, bare: area.bottom < SHORTEST } : symbol));
      }
    } catch (err) {
      console.warn('Close-up of a sign failed:', err);
      // Whatever it says, nobody has read it
      done.push(moved({ ...RING, y: 1, height: 0.3, text: '?', unsure: 'words' }, ring.plane, sheet));
    }
  }

  if (lines) {
    for (const { plane } of rings.slice(0, MOST_SIGNS)) {
      const top = moved(RING, plane, sheet).y;
      const next = taken.map(({ bottom }) => bottom).filter(bottom => bottom < top + 0.5);
      const free = next.length > 0 ? placeOn(plane, ...pointOn(sheet, 0, Math.max(...next)))[1] : -Infinity;
      try {
        lines = await withPlateAbove(eyes, plane, free, lines);
      } catch (err) {
        console.warn('Look above a sign failed:', err);
      }
    }
    const seen = symbols.filter(isRing).map(({ plane }) => moved(RING, plane, sheet));
    const unused = lines.map(line => lineOn(sheet, line));
    const left = seen.length > 0 ? withoutLetter(unused) : unused;
    const above = attached(left, seen, 1.2, 1.3);
    // A street name or a zone above the first ring is part of its plate. A lone P there isn't:
    // it ends the word "STOP", or belongs to a ring that got a look of its own
    if (!above.some(line => isSignLine(line) || isZoneLine(line))) done.push(...above.splice(0).filter(({ text }) => parsePlate(text).actionFrom !== 'letter'));
    // Any other rule is a sign in words only, or one whose symbol is cut off or can't be made out
    const rest = left.filter(line => !done.includes(line));
    // Shops have hours too, but not in letters like the sign's, close to one of its rings
    const isNear = (line: Box) => seen.length === 0 || (line.height > 0.2 && line.height < 1.3
      && seen.some(ring => Math.hypot(middle(line).x - middle(ring).x, middle(line).y - middle(ring).y) < 8));
    const isOnPost = (line: Box) => seen.some(ring => Math.abs(middle(line).x - middle(ring).x) < 1);
    const together = seen.length === 0 ? saidTogether(rest, onSheet) : [];
    const said = rest.filter(line => together.includes(line) || (isSignLine(line) && (isNear(line) || parsePlate(line.text).actionFrom === 'words')) || (isZoneLine(line) && (seen.length > 0 ? isNear(line) : isZone(rest))));
    const isSign = seen.length === 0 || parsePost(said).some(({ actionFrom }) => actionFrom === 'words')
      || said.some(line => said.some(other => other !== line && Math.abs(middle(other).x - middle(line).x) < 1.5) || Math.abs(middle(line).x) < 1.3);
    if (said.length > 0 && isSign) {
      // Between two rings can be more than one of them
      for (let left = attached(rest, said, 1.2, 1.5); left.length > 0;) {
        const first = left.reduce((a, b) => (b.y < a.y ? b : a));
        const above = Math.max(-Infinity, ...taken.map(({ bottom }) => bottom).filter(bottom => bottom < middle(first).y));
        const below = Math.min(Infinity, ...taken.map(({ top }) => top).filter(top => top > middle(first).y));
        const all = left.filter(line => middle(line).y < below);
        const center = all.map(line => middle(line).x).sort((a, b) => a - b)[Math.floor(all.length / 2)];
        const reach = seen.length > 0 ? 1.6 : 0;
        // So may the hours of a loading zone
        const under = seen.length === 0 ? 1 : all.some(isZoneLine) ? ZONE_HOURS : 0.4;
        const area: Area = {
          left: Math.min(center - reach, ...all.map(({ x }) => x - 0.4)),
          right: Math.max(center + reach, ...all.map(({ x, width }) => x + width + 0.4)),
          // Its first words may have been too small to read on the whole photo
          top: Math.max(above, first.y - (seen.length > 0 && !/^\s*LOADING/i.test(first.text) ? 3 : 0.5)),
          bottom: Math.min(below, Math.max(...all.map(({ y, height }) => y + height)) + under),
        };
        const before = done.length;
        try {
          await readPlate(sheet, area, null);
          // On the post it's a sign, even if no look could read its hours
          if (done.length === before) done.push(...all.filter(line => said.includes(line) && isOnPost(line)).map((line): SignLine => ({ ...line, unsure: 'words' })));
        } catch (err) {
          console.warn('Close-up of a sign failed:', err);
          done.push(...all.map((line): SignLine => ({ ...line, unsure: 'hours' })));
        }
        left = left.filter(line => line !== first && !all.includes(line));
      }
    }
  }

  const placed = symbols.map(symbol => ({ ...symbol, ...(symbol.plane ? moved(RING, symbol.plane, sheet) : boxOn(sheet, symbol)) }));
  // On a sign without words, the arrow is right below the ring
  const signs: Box[] = [...placed.filter(symbol => symbol.plane).map(ring => ({ ...ring, height: ring.height + 0.6 })), ...done];
  const level = turnedBy(sheet, slopeOf(sheet, long, rings.length > 0));
  const view = picture && signs.length > 0 ? viewOf(level, rings.length > 0, signs.map(box => moved(box, sheet, level)), picture) : null;
  return { lines: lines && done, symbols: placed, view };
}
