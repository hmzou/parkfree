import { getLocale } from './index';

/**
 * Street names as drivers read them. Ottawa's come from its bilingual
 * street-name signs, which hold both names in one: "ch. de Montréal Rd." is
 * Montréal Rd in English and Chemin de Montréal in French.
 */

/** The French word in front, as shortened on the signs */
const FRENCH_TYPES: Record<string, string> = {
  rue: 'Rue', 'av.': 'Avenue', 'boul.': 'Boulevard', 'ch.': 'Chemin', 'prom.': 'Promenade', 'crois.': 'Croissant',
  'privé': 'Privé', voie: 'Voie', cour: 'Cour', cours: 'Cours', 'rle.': 'Ruelle', place: 'Place', 'plct.': 'Placette',
  'tsse.': 'Terrasse', 'cerc.': 'Cercle', porte: 'Porte', bois: 'Bois', 'côte': 'Côte', 'plat.': 'Plateau', rang: 'Rang',
  'sent.': 'Sentier', 'jard.': 'Jardin', 'pass.': 'Passage', 'car.': 'Carré', parc: 'Parc', vert: 'Vert', pont: 'Pont',
  rocade: 'Rocade',
};

/** The English word at the end */
const ENGLISH_TYPES = [
  'St', 'Ave', 'Blvd', 'Rd', 'Dr', 'Cres', 'Priv', 'Way', 'Crt', 'Lane', 'Pl', 'Terr', 'Cir', 'Walk', 'Gate', 'Grove',
  'Ridge', 'Hts', 'Row', 'Mews', 'Trail', 'Gdn', 'Bay', 'Drwy', 'Sq', 'Green', 'Pky', 'Pk', 'Bridge', 'Loop', 'Bypass',
];

/** French type, linking words that English leaves out, name, English type, direction */
const SIGN = new RegExp(
  `^(\\S+) (de la |de l['’]|des |du |de |d['’])?(.+) (${ENGLISH_TYPES.join('|')})\\.?(?: ([NSEW])\\.)?$`,
);
const HIGHWAY = /^(aut|rte)\.\/Hwy\. (\d+)$/;

function fromSign(name: string): { en: string; fr: string } | null {
  const highway = HIGHWAY.exec(name);
  if (highway) return { en: `Hwy ${highway[2]}`, fr: `${highway[1] === 'aut' ? 'Autoroute' : 'Route'} ${highway[2]}` };
  const sign = SIGN.exec(name);
  const frenchType = sign && FRENCH_TYPES[sign[1]];
  if (!sign || !frenchType) return null;
  const [, , link = '', own, englishType, direction] = sign;
  return {
    en: [own, englishType, direction].filter(Boolean).join(' '),
    fr: [frenchType, link + own.replace(/^D(es|u) /, 'd$1 '), direction === 'W' ? 'O' : direction].filter(Boolean).join(' '),
  };
}

/** "GLEBE AVE" → "Glebe Ave" */
function titleCase(name: string): string {
  return name
    .toLowerCase()
    .replace(/(^|[\s\-.(/])([a-zà-ÿ])/g, (_, before: string, letter: string) => before + letter.toUpperCase())
    // Irish surnames only ("O'Connor"); a possessive "'s" stays lower-case
    .replace(/\bO['’]([a-z])/g, (_, letter: string) => `O'${letter.toUpperCase()}`);
}

/** The name to show for a road in the map data, in the app's language. */
export function prettyRoad(name: unknown): string | null {
  if (typeof name !== 'string' || !name.trim()) return null;
  const sign = fromSign(name);
  if (sign) return getLocale() === 'fr' ? sign.fr : sign.en;
  // Gatineau and OpenStreetMap already write names properly
  return name === name.toUpperCase() ? titleCase(name) : name;
}
