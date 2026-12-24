import type { Province } from './catalogue';
import type { SignPlate } from './plate';
import { completePlates, Correction, correctPlate, emptyPlate, parsePost, ReadPlate } from './post';
import type { PhotoReading } from './photo';
import { findSymbols } from './symbol';

/** One plate of the scanned post, with what the driver said about it. */
export interface ScannedPlate extends ReadPlate {
  id: number;
  /** Off for a sign whose arrow points away from the car */
  here: boolean;
  /** The driver compared the doubtful parts with the sign */
  confirmed: boolean;
}

let lastId = 0;

export function newPlate(plate: ReadPlate = emptyPlate()): ScannedPlate {
  lastId += 1;
  return { ...plate, id: lastId, here: true, confirmed: false };
}

const wordless = (plate: ScannedPlate): ScannedPlate => ({ ...plate, doubts: [...new Set([...plate.doubts, 'words' as const])] });

/**
 * The plates on a photo. Empty when nothing on it looks like a parking sign.
 * Without a text reader the symbols alone never give an answer: the words matter.
 */
export function scanPlates({ lines, picture }: PhotoReading): ScannedPlate[] {
  const plates = parsePost(lines ?? [], picture ? findSymbols(picture) : []);
  const speaks = plates.some(plate => (
    plate.symbol !== null || plate.action !== null || plate.times.length > 0 || plate.limit !== null || plate.except.length > 0
  ));
  if (!speaks) return [];
  return plates.map(plate => (lines ? newPlate(plate) : wordless(newPlate(plate))));
}

/** New words can bring new doubts, so an earlier "that's right" no longer counts. */
export function correctScan(plate: ScannedPlate, correction: Correction): ScannedPlate {
  const corrected = { ...plate, ...correctPlate(plate, correction), confirmed: false };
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

/** The rules for the driver's own spot. Null while one of them still needs a look: never guess. */
export function rulesHere(plates: ScannedPlate[]): SignPlate[] | null {
  const here = plates.filter(plate => plate.here);
  return here.some(needsCheck) ? null : here.map(plate => ruleOf(plate)!);
}

const FRENCH = /\d\s?h\b|\b(?:lun|mar|mer|jeu|ven|sam|dim)\b|except[eé]\b|stationne/i;

/** Which province's list to look a sign up in: where the driver is, or else its language. */
export function provinceOf(city: string, plates: ReadPlate[]): Province {
  if (city === 'Gatineau') return 'QC';
  if (city === 'Ottawa') return 'ON';
  return plates.some(plate => FRENCH.test(plate.text)) ? 'QC' : 'ON';
}
