import { flatten, GreyPicture, printRows } from './ink';
import { normaliseSign, parsePlate, ParsedPlate } from './parse';
import { completePlates, inFront, parsePost, SignLine } from './post';
import { hoursFrom, onOneLine, raisedRows } from './raised';
import { Plane, turnedBy } from './ring';
import { Area, boxFrom, boxOn, lineFrom, lineOn, moved, Part, partOf, PhotoLine, planeFrom, sheetOfWords, slopeOn } from './sheet';
import { Box, CLOSE_UP_SIZE, findSymbols, PICTURE_SIZE, SignPicture, SignSymbol } from './symbol';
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

const longSide = ({ left, right, top, bottom }: Area, radius: number) => Math.round(Math.max(right - left, bottom - top) * radius);

/** The plate around a ring: its words are below, down to the next ring. */
function plateArea(others: Box[], lines: SignLine[]): Area {
  const area: Area = { left: -1.9, right: 1.9, top: -1.35, bottom: 6.8 };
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
  for (const next of all) {
    const row = rows[rows.length - 1];
    const { y } = middle(next.line);
    if (row && y - row.y < Math.min(row.height, next.line.height) * 0.55) {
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
  if (!best[0].meaning && best.length === 1 && readings.length === 1 && texts.length > 1 && !/[A-Z]{3}|\d/.test(normaliseSign(best[0].text))) return null;
  const line: SignLine = { ...box, text: best[0].text };
  if (next?.[0].meaning && next.length >= best.length) {
    const [a, b] = [best[0].plate, next[0].plate];
    const differ = (of: (plate: ParsedPlate) => unknown) => JSON.stringify(of(a)) !== JSON.stringify(of(b));
    line.unsure = differ(plate => [plate.limit, plate.times.map(({ hours }) => hours)]) ? 'hours'
      : differ(plate => plate.times) ? 'days' : differ(plate => plate.season) ? 'season' : 'words';
  }
  return line;
}

const agreement = (looks: SignLine[][]): SignLine[] => rowsOf(looks).flatMap(row => agreed(row) ?? []);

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

/** Every line of one sign, on its own sheet. `first` is what the whole photo showed there. */
async function readSign(eyes: Eyes, sheet: Plane, area: Area, first: SignLine[], symbol: SignSymbol | null): Promise<SignLine[]> {
  const look = async (from: Plane, radius: number): Promise<{ lines: SignLine[]; slope: number }> => {
    const part = partOf(from, area);
    const read = await eyes.text(longSide(area, radius), part) ?? [];
    const whole = read.filter(({ place: [x, y, ax, ay] }) => Math.min(x, x + ax) > EDGE && Math.max(x, x + ax) < 1 - EDGE && Math.min(y, y + ay) > 0);
    const long = whole.map(line => lineFrom(part, line)).filter(line => lineOn(from, line).width > 0.8);
    const slopes = long.map(line => slopeOn(from, line)).sort((a, b) => a - b);
    const lines = whole.map(line => lineOn(sheet, lineFrom(part, line)));
    return { lines: symbol ? withoutLetter(lines) : lines, slope: slopes[Math.floor(slopes.length / 2)] ?? 0 };
  };
  const near = await look(sheet, CLOSE);
  const straight = turnedBy(sheet, near.slope);
  const print = await readPrint(eyes, straight, area, symbol !== null);
  const raised = print.raised.map(row => moved(row, straight, sheet));
  const isAt = (row: Box, line: Box) => middle(line).y > row.y - row.height * 0.1 && middle(line).y < row.y + row.height * 1.1;
  const withRaised = (lines: SignLine[]) => [
    ...lines.filter(line => !raised.some(row => row.text !== null && isAt(row, line))),
    ...raised.flatMap(({ text, ...box }) => (text === null ? [] : [{ ...box, text }])),
  ];
  const looks = [first, near.lines].map(withRaised);
  if (!isSettled(looks, symbol)) looks.push(withRaised((await look(straight, LESS_CLOSE)).lines));
  const words = agreement(looks);
  for (const { text, ...row } of raised) {
    if (text !== null) continue;
    const there = words.filter(line => isAt(row, line));
    // Hours it can see but not read are never left out
    if (there.length === 0) words.push({ ...row, text: '?', unsure: 'hours' });
    for (const line of there) if (/\d/.test(line.text)) line.unsure = 'hours';
  }
  if (!symbol) return words;
  const own = attached(words, [RING], 2.2, 1.3);
  // Print on the plate that no look could read
  for (const row of print.rows.map(box => moved(box, straight, sheet))) {
    const isNext = [RING, ...own].some(box => row.y - box.y - box.height < 0.9 && row.y > box.y + box.height * 0.5);
    if (isNext && !own.some(line => middle(row).y > line.y - 0.1 && middle(row).y < line.y + line.height + 0.1)) own.push({ ...row, text: '?', unsure: 'words' });
  }
  return own;
}

/** Hours with small raised minutes. The text is null where they're too blurred to tell. */
interface RaisedRow extends Box { text: string | null }

/** From the middle of the ring to its edge on the picture they're looked for on, in pixels */
const RAISED = 130;

/** What the evened-out print under the ring shows */
interface Below {
  raised: RaisedRow[];
  /** Every line of print, read or not */
  rows: Box[];
}

async function readPrint(eyes: Eyes, sheet: Plane, area: Area, hasRing: boolean): Promise<Below> {
  const strip = { ...area, top: Math.max(area.top, 0.95), bottom: Math.min(area.bottom - 0.2, 4.2) };
  if (strip.bottom - strip.top < 0.5) return { raised: [], rows: [] };
  const picture = await eyes.pixels(longSide(strip, RAISED), partOf(sheet, strip));
  if (!picture) return { raised: [], rows: [] };
  const wide = Math.round((strip.right - strip.left) * RAISED);
  const print = flatten(picture, wide, RAISED * 0.3);
  const radius = RAISED;
  const raised: RaisedRow[] = [];
  for (const clocks of raisedRows(print, radius)) {
    // Half of a range, where only words would be
    if (!hasRing && clocks.length < 2) continue;
    const pieces = clocks.flatMap(({ hour, minutes, half }) => [hour, minutes, half]);
    const [left, right] = [Math.min(...pieces.map(piece => piece.left)), Math.max(...pieces.map(piece => piece.right))];
    const [top, bottom] = [Math.min(...pieces.map(piece => piece.top)), Math.max(...pieces.map(piece => piece.bottom))];
    const read = clocks.length === 2 ? await eyes.drawn(onOneLine(print, clocks)) ?? [] : [];
    const words = read.sort((a, b) => a.place[0] - b.place[0]).map(line => line.text).join(' ');
    const text = hoursFrom(normaliseSign(words), print, clocks);
    raised.push({ text, x: strip.left + left / radius, y: strip.top + top / radius, width: (right - left) / radius, height: (bottom - top) / radius });
  }
  const rows = printRows(print, -strip.left * radius, radius)
    .map(([top, bottom]) => ({ x: -1.1, y: strip.top + top / radius, width: 2.2, height: (bottom - top) / radius }));
  return { raised, rows };
}

/** A symbol that was too small to tell, seen from closer, and what's right below it */
async function closerSymbols(eyes: Eyes, symbol: Ring, area: Area): Promise<SignSymbol[]> {
  const part = partOf(symbol.plane, { ...area, bottom: Math.min(area.bottom, 4) });
  const picture = await eyes.pixels(CLOSE_UP_SIZE, part);
  if (!picture) return [symbol];
  const found = findSymbols(picture).map((near): SignSymbol => ({
    ...near, ...boxFrom(part, near), ...(near.plane ? { plane: planeFrom(part, near.plane) } : {}),
  }));
  const isIt = (near: SignSymbol) => {
    const { x, y } = middle(boxOn(symbol.plane, near));
    return Math.hypot(x, y) < 0.5;
  };
  const near = found.find(isIt);
  return [
    near ? { ...near, action: near.action ?? symbol.action, plane: near.plane ?? symbol.plane } : symbol,
    ...found.filter(other => other !== near && other.shows),
  ];
}

// ─── The whole photo ──────────────────────────────────────────────────────────

/** Says when, how long or that nobody may: not just for whom, as any shop front could */
const isRule = ({ actionFrom, except, limit, paid, times, season }: ParsedPlate) => (
  limit !== null || paid || times.length > 0 || season !== null || (actionFrom === 'words' && except.length === 0)
);
const SIGN_WORDS = /\b(?:PARKING|STOPPING|STANDING|STATIONNEMENT|STATIONNER|ARRET|INTERDIT)\b/;
const isSignLine = ({ text }: { text: string }) => isRule(parsePlate(text)) || SIGN_WORDS.test(normaliseSign(text));

/** The photo again in four overlapping pieces, for a sign too small or too dark to read on the whole of it */
async function inPieces(eyes: Eyes, shape: number): Promise<PhotoLine[]> {
  const size = 0.58;
  const kept: PhotoLine[] = [];
  for (const y of [0, 1 - size]) {
    for (const x of [0, 1 - size]) {
      const part: Part = { x, y, across: [size, 0], down: [0, size], ratio: shape };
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
  }
  return kept;
}

export async function readSigns(eyes: Eyes): Promise<Look> {
  const [read, picture] = await Promise.all([eyes.text(READING_SIZE, null), eyes.pixels(PICTURE_SIZE, null)]);
  let symbols = inFront(picture ? findSymbols(picture) : []);
  const rings = symbols.filter(isRing).sort((a, b) => b.width * b.height - a.width * a.height);
  const shape = picture ? picture.height / picture.width : 4 / 3;
  let lines = read;
  if (lines && rings.length === 0 && !lines.some(isSignLine)) lines = await inPieces(eyes, shape);
  const sheet = (rings.find(ring => ring.action !== null) ?? rings[0])?.plane
    ?? sheetOfWords(lines?.some(isSignLine) ? lines.filter(isSignLine) : lines ?? [], shape);
  if (!sheet) return { lines: lines && [], symbols, view: null };

  const done: SignLine[] = [];
  const readPlate = async (plane: Plane, area: Area, symbol: SignSymbol | null) => {
    const onPlate = lines!.map(line => ({ line, on: lineOn(plane, line) })).filter(({ on }) => isIn(area, on));
    // What sticks out isn't on the plate
    const first = onPlate.map(({ on }) => on).filter(({ x, width }) => x > area.left - 0.2 && x + width < area.right + 0.2);
    const words = await readSign(eyes, plane, area, symbol ? withoutLetter(first) : first, symbol);
    const end = Math.max(1, ...words.map(({ y, height }) => y + height)) + 0.2;
    lines = lines!.filter(line => !onPlate.some(mine => mine.line === line && mine.on.y < end));
    if (symbol) {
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
    done.push(...words.map(line => moved(line, plane, sheet)));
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
      if (lines) await readPlate(known.plane ?? ring.plane, area, { ...known, ...RING });
    } catch (err) {
      console.warn('Close-up of a sign failed:', err);
      // Whatever it says, nobody has read it
      done.push(moved({ ...RING, y: 1, height: 0.3, text: '?', unsure: 'words' }, ring.plane, sheet));
    }
  }

  if (lines) {
    const seen = symbols.filter(isRing).map(({ plane }) => moved(RING, plane, sheet));
    const unused = lines.map(line => lineOn(sheet, line));
    const left = seen.length > 0 ? withoutLetter(unused) : unused;
    const above = attached(left, seen, 1.2, 1.3);
    // A street name or a zone above the first ring is part of its plate
    if (!above.some(isSignLine)) done.push(...above.splice(0));
    // Any other rule is a sign in words only, or one whose symbol is cut off or can't be made out
    const rest = left.filter(line => !done.includes(line));
    // Shops have hours too, but not in letters like the sign's, close to it
    const isNear = ({ x, y, width, height }: Box) => seen.length === 0 || (Math.hypot(x + width / 2, y + height / 2) < 8 && height > 0.2 && height < 1.3);
    const said = rest.filter(line => isSignLine(line) && (isNear(line) || parsePlate(line.text).actionFrom === 'words'));
    const isSign = seen.length === 0 || parsePost(said).some(({ actionFrom }) => actionFrom === 'words')
      || said.some(line => said.some(other => other !== line && Math.abs(middle(other).x - middle(line).x) < 1.5) || Math.abs(middle(line).x) < 1.3);
    if (said.length > 0 && isSign) {
      const all = attached(rest, said, 1.2, 1.5);
      const area: Area = {
        left: Math.min(...all.map(({ x }) => x)) - 0.4,
        right: Math.max(...all.map(({ x, width }) => x + width)) + 0.4,
        top: Math.min(...all.map(({ y }) => y)) - (seen.length > 0 ? 0.2 : 1),
        bottom: Math.max(...all.map(({ y, height }) => y + height)) + (seen.length > 0 ? 0.2 : 1),
      };
      try {
        await readPlate(sheet, area, null);
      } catch (err) {
        console.warn('Close-up of a sign failed:', err);
        done.push(...all.map((line): SignLine => ({ ...line, unsure: 'hours' })));
      }
    }
  }

  const placed = symbols.map(symbol => ({ ...symbol, ...(symbol.plane ? moved(RING, symbol.plane, sheet) : boxOn(sheet, symbol)) }));
  // On a sign without words, the arrow is right below the ring
  const signs: Box[] = [...placed.filter(symbol => symbol.plane).map(ring => ({ ...ring, height: ring.height + 0.6 })), ...done];
  return { lines: lines && done, symbols: placed, view: picture && signs.length > 0 ? viewOf(sheet, signs, picture) : null };
}
