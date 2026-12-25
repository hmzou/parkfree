import type { Province } from './catalogue';
import { normaliseSign } from './parse';
import type { SignAction } from './plate';
import { correctScan, isUnread, needsCheck, ruleOf, ScannedPlate } from './scan';

/**
 * Whole signs that are common in each province, so a driver whose photo leaves
 * a question can tap the right one instead of typing its words. Quebec's come
 * from Montréal's public record of 145,000 signs. Ontario's hours are those the
 * City of Ottawa names for rush hour and in its by-law, and the provincial
 * manual's examples.
 */
const each = (times: string[], limits: string[]) => times.flatMap(time => limits.map(limit => `${limit}\n${time}`));

/** The words under the symbol, most common first. An empty one has nothing but its symbol. */
export const USUAL: Record<Province, Record<SignAction, string[]>> = {
  ON: {
    noStopping: [
      '', '7 AM - 9 AM\nMON - FRI', '3:30 PM - 5:30 PM\nMON - FRI', '7 AM - 9 AM\n3:30 PM - 5:30 PM\nMON - FRI',
      '7 AM - 9:30 AM\n3:30 PM - 6 PM\nMON - FRI', '7 AM - 9:30 AM\nMON - FRI', '3:30 PM - 6 PM\nMON - FRI',
      '4 PM - 6 PM\nMON - FRI', '7 AM - 9 AM\n4 PM - 6 PM\nMON - FRI',
    ],
    noStanding: ['', '7 AM - 9 AM\nMON - FRI', '4 PM - 6 PM\nMON - FRI'],
    noParking: [
      '', '7 AM - 7 PM\nMON - FRI', '7 AM - 9 AM\nMON - FRI', '3:30 PM - 5:30 PM\nMON - FRI', 'EXCEPT BY PERMIT',
      '9 AM - 6 PM\nMON - FRI', '8 AM - 4 PM\nSCHOOL DAYS',
    ],
    parking: [
      ...each(['7 AM - 7 PM\nMON - FRI'], ['1 HR', '2 HR', '3 HR', '30 MIN']), '',
      ...each(['8 AM - 6 PM\nMON - FRI', '9 AM - 4 PM\nMON - FRI', '7 AM - 7 PM'], ['1 HR', '2 HR', '3 HR', '30 MIN', '15 MIN']),
      '15 MIN\n7 AM - 7 PM\nMON - FRI', '15 MIN', '1 HR', '2 HR',
    ],
  },
  QC: {
    noStopping: [
      '', '7h-9h30\nLUN À VEN', '15h30-18h30\nLUN À VEN', '6h30-9h30\n15h30-18h30\nLUN À VEN', 'RÉSERVÉ AUTOBUS',
      '16h-18h30\nLUN À VEN', '6h30-9h30\nLUN À VEN', '8h-9h30\nLUN À VEN', '16h-18h\nLUN À VEN', '6h30-9h\nLUN À VEN',
      '15h30-18h\nLUN À VEN', '6h-20h\nLUN À VEN', '7h-9h30\n16h-18h30\nLUN À VEN', '7h-9h\nLUN À VEN',
    ],
    // Quebec has no such sign
    noStanding: [''],
    noParking: [
      '', 'EXCEPTÉ DÉTENTEURS DE PERMIS', '8h-17h\nLUN À VEN', '13h-16h\nLUN À VEN', 'EXCEPTÉ LIVRAISON',
      '9h-11h30\nLUN À VEN', '8h-19h\nLUN À VEN', '7h-18h\nLUN À VEN', '8h-18h\nLUN À VEN', '7h-17h\nLUN À VEN',
      '9h-17h\nLUN À VEN', '9h-23h\nEXCEPTÉ DÉTENTEURS DE PERMIS', '9h-21h\nLUN À VEN\nEXCEPTÉ DÉTENTEURS DE PERMIS', 'EXCEPTÉ TAXIS',
    ],
    parking: [
      ...each(['9h-18h\nLUN À VEN'], ['60 MIN', '2 H', '15 MIN', '30 MIN']), '',
      ...each(['8h-18h\nLUN À VEN', '8h-17h\nLUN À VEN', '9h-18h\nLUN À SAM', '8h-22h', '9h-21h'], ['60 MIN', '2 H', '15 MIN', '30 MIN']),
      '15 MIN\n7h-18h\nLUN À VEN', '15 MIN', '60 MIN', '2 H',
    ],
  },
};

/** Few enough to compare with the sign at a glance */
const MOST = 5;
const MOST_ALIKE = 3;

/** The numbers with their units and the start of each word: 8AM, 6PM, MON and FRI */
function partsOf(words: string): Set<string> {
  const text = normaliseSign(words).replace(/(\d)[ ](?=H|[AP]M|MIN)/g, '$1').replace(/:00|(?<=H)00/g, '');
  return new Set((text.match(/\d+(?:[H:]\d+)?(?:H|[AP]M|MIN)?|[A-Z]{3,}/g) ?? []).map(part => (/\d/.test(part) ? part : part.slice(0, 3))));
}

/** The signs that share the most with the words that were read, simple ones first. */
function mostAlike(signs: string[], read: string): string[] {
  const known = partsOf(read);
  return signs
    .map(words => {
      const parts = [...partsOf(words)];
      const shared = parts.filter(part => known.has(part)).length;
      return { words, shared, score: shared * 2 - parts.length };
    })
    .filter(({ shared }) => shared > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MOST_ALIKE)
    .map(({ words }) => words);
}

/** What this plate can be when a question is left: the plate as it would be after the driver's tap. */
export function usualSigns(plate: ScannedPlate, province: Province): ScannedPlate[] {
  const { action, reserved, doubts, text } = plate;
  if (action === null || ruleOf(plate) === null || !needsCheck(plate)) return [];
  const signs = reserved ? [''] : USUAL[province][action];
  const alike = doubts.includes('words') ? signs.slice(0, MOST) : mostAlike(signs, text);
  // It does have hours, but not one digit of them could be read
  const all = alike.length === 0 && isUnread(plate) && !/\d/.test(text) ? signs.filter(words => /\d ?(?:[AP]M|h)/.test(words)).slice(0, MOST) : alike;
  return all
    .map(words => ({ ...correctScan(plate, { text: words, seen: { action, reserved } }), confirmed: true }));
}
