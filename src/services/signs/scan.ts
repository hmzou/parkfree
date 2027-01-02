import type { SignArrow } from './arrow';
import type { Province } from './catalogue';
import type { Look } from './closeUp';
import { encodeSign, SignPlate } from './plate';
import { completePlates, Correction, correctPlate, emptyPlate, parsePost, ReadPlate } from './post';

/** One plate of the scanned post, with what the driver said about it. */
export interface ScannedPlate extends ReadPlate {
  id: number;
  /** The driver compared the doubtful parts with the sign */
  confirmed: boolean;
  /** The photo shows its symbol small, from the side or not at all */
  small: boolean;
}

let lastId = 0;

export function newPlate(plate: ReadPlate = emptyPlate(), small = false): ScannedPlate {
  lastId += 1;
  return { ...plate, id: lastId, confirmed: false, small };
}

/** On the test photos, every printed sign that was misread had a ring narrower than this, in pixels. */
const CLEAR = 120;

/** A sign without a symbol, such as "NO PARKING", is clear once its words are. */
const isSmall = ({ symbol, action }: ReadPlate) => (symbol ? (symbol.pixels ?? CLEAR) < CLEAR : action === null);

const wordless = (plate: ScannedPlate): ScannedPlate => ({ ...plate, doubts: [...new Set([...plate.doubts, 'words' as const])] });

/**
 * The plates on a photo. Empty when nothing on it looks like a parking sign.
 * Without a text reader the symbols alone never give an answer: the words matter.
 */
export function scanPlates({ lines, symbols }: Pick<Look, 'lines' | 'symbols'>): ScannedPlate[] {
  const plates = parsePost(lines ?? [], symbols);
  const speaks = plates.some(plate => (
    plate.symbol !== null || plate.action !== null || plate.times.length > 0 || plate.limit !== null || plate.except.length > 0
  ));
  if (!speaks) return [];
  return plates.map(plate => (lines ? newPlate(plate, isSmall(plate)) : wordless(newPlate(plate))));
}

/** New words can bring new doubts, so an earlier "that's right" no longer counts. The driver sees the sign better than any photo. */
export function correctScan(plate: ScannedPlate, correction: Correction): ScannedPlate {
  const corrected = { ...plate, ...correctPlate(plate, correction), confirmed: false, small: false };
  // Picking the symbol doesn't say what else is on the sign
  return !corrected.text && plate.doubts.includes('words') ? wordless(corrected) : corrected;
}

/** The plate as a rule, or null while its symbol is unknown. */
export function ruleOf(plate: ScannedPlate): SignPlate | null {
  return completePlates([plate])?.[0] ?? null;
}

export function needsCheck(plate: ScannedPlate): boolean {
  return ruleOf(plate) === null || (plate.doubts.length > 0 && !plate.confirmed);
}

/** Its words or hours are there, but nobody could read them: there's nothing to compare with the sign. */
export function isUnread({ doubts, times, limit }: ScannedPlate): boolean {
  return doubts.includes('words') || (doubts.includes('hours') && limit === null && !times.some(({ hours }) => hours.length > 0));
}

/** Not clear, and a photo from closer can tell */
export function isTooFar(plate: ScannedPlate): boolean {
  return plate.small && needsCheck(plate);
}

const pointsOneWay = ({ arrow }: ScannedPlate) => arrow === 'left' || arrow === 'right';

/** Another sign on the post points one way only, so it matters where this one points, and nobody could tell. */
export function needsArrow(plate: ScannedPlate, plates: ScannedPlate[]): boolean {
  return plate.arrow === null && plates.some(pointsOneWay);
}

/** What counts for a car on one side of the post, seen facing the signs, or on both. */
export interface PostSide {
  side: SignArrow;
  /** Empty where none of the signs count */
  rules: SignPlate[];
}

/**
 * The rules on each side of the post: signs often hang there together because
 * one counts to its left and the other to its right. Null while one of them
 * still needs a look: never guess.
 */
export function sidesOf(plates: ScannedPlate[]): PostSide[] | null {
  if (plates.some(plate => needsCheck(plate) || needsArrow(plate, plates))) return null;
  const beside = (side: SignArrow): PostSide => ({
    side,
    rules: plates.filter(({ arrow }) => side === 'both' || arrow === 'both' || arrow === side).map(plate => ruleOf(plate)!),
  });
  if (!plates.some(pointsOneWay)) return [beside('both')];
  const [left, right] = [beside('left'), beside('right')];
  // Two signs that say the same, one for each side
  const codeOf = ({ rules }: PostSide) => rules.map(rule => encodeSign([rule])).sort().join('/');
  return codeOf(left) === codeOf(right) ? [{ ...left, side: 'both' }] : [left, right];
}

const FRENCH = /\d\s?h\b|\b(?:lun|mar|mer|jeu|ven|sam|dim)\b|except[eé]\b|stationne/i;
/** Ottawa's signs say it in both languages, Quebec's never do */
const ENGLISH = /\d\s?[ap]m\b|\b(?:mon|tue|wed|thu|fri|sat|sun|monday|friday|parking|stopping|standing|tow)\b/i;

/** Which province's list to look a sign up in: where the driver is, or else its language. */
export function provinceOf(city: string, plates: ReadPlate[]): Province {
  if (city === 'Gatineau') return 'QC';
  if (city === 'Ottawa') return 'ON';
  return plates.some(plate => FRENCH.test(plate.text)) && !plates.some(plate => ENGLISH.test(plate.text)) ? 'QC' : 'ON';
}
