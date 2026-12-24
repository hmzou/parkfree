/**
 * Road names for the map data. The City of Ottawa's database has capitals
 * without accents and French names back to front ("MONTREAL, CH DE"), but also
 * the text of the street-name signs ("ch. de Montréal Rd."), which the app
 * splits into an English and a French name (see src/i18n/roads.ts).
 */
import { lineParts, pointToSegmentMetres } from './geometry';

/** Names the City gives to roads that have none */
const NOT_A_NAME = /^(NO NAME|DEAD ?END( ST)?|RAMP|TURN LANE|(HWY|OR)\d+ IC.*|Ruelle Sans nom)$/i;
/** Roads where nobody may park, whatever class the City gives them. By-law 2017-301 forbids it on bridges. */
export const neverParking = (name: unknown) => /^(RAMP|TURN LANE|TRANSITWAY|.+ BR)$/.test(String(name ?? ''));

/** Spellings that appear on a few signs only, made like the rest */
const TIDY: [RegExp, string][] = [
  [/^av[.e]* ?(?=\S)/, 'av. '], [/^prom[. ]+/, 'prom. '], [/^crois?[. ]+/, 'crois. '], [/^cer[.] /, 'cerc. '],
  [/^cour[.] /, 'cour '], [/^pl[.] /, 'place '], [/^plct[,.] /, 'plct. '], [/^plat[.] ?/, 'plat. '],
  [/^ch(em(in)?)?[.]? /, 'ch. '], [/^pri+v(é|[.]) /, 'privé '], [/^terr[.] /, 'tsse. '],
  [/ O[.]\/W[.]$/, ' W.'], [/ Crt,$/, ' Crt.'],
  [/ (Crescent|Cresc[.]|cres[.])$/, ' Cres.'], [/ (Private|Pr[.])$/, ' Priv.'], [/ (Avenue|Aven[.])(?=$| [NSEW][.]$)/, ' Ave.'],
  [/ Drive(?=$| [NSEW][.]$)/, ' Dr.'], [/ Street$/, ' St.'], [/ Road$/, ' Rd.'], [/ Driveway$/, ' Drwy.'], [/ Court$/, ' Crt.'],
  [/ Terrace$/, ' Terr.'], [/ Heights$/, ' Hts.'], [/ Place$/, ' Pl.'], [/ Parkway$/, ' Pky.'],
];

/** The sign's text for a road, or its database name where the sign isn't recorded. */
export function signName(name: string, blade?: string | null): string | null {
  if (NOT_A_NAME.test(name)) return null;
  const numbered = /^(?:HIGHWAY|REGIONAL ROAD|OTTAWA ROAD) (\d+)$/.exec(name);
  if (numbered) return `${/^4\d\d$/.test(numbered[1]) ? 'aut.' : 'rte.'}/Hwy. ${numbered[1]}`;
  let sign = (blade ?? '').replace(/\s+/g, ' ').trim();
  if (!sign) return name;
  // "The Driveway" has no French half
  if (/^[a-zé]/.test(sign)) for (const [pattern, tidy] of TIDY) sign = sign.replace(pattern, tidy);
  // "DES EPINETTES, AV": here "des" belongs to the name; in "PRAIRIES, AV DES" it only links the type to it
  if (/^(DES|DU) .*,/.test(name)) sign = sign.replace(/^(\S+) d(es|u) /, '$1 D$2 ');
  return sign;
}

const FRENCH_TYPES = new Set((
  'RUE AV AVENUE BOUL BOULEVARD CH CHEMIN PROM PROMENADE CROIS CROISSANT PRIVE VOIE COUR COURS RLE RUELLE PLACE PLCT PLACETTE '
  + 'TSSE TERRASSE CERC CERCLE PORTE BOIS COTE PLAT PLATEAU RANG SENT SENTIER JARD JARDIN PASS PASSAGE CAR CARRE PARC VERT PONT '
  + 'IMPASSE ALLEE MONTEE ROUTE AUTOROUTE CORRIDOR').split(' '));
const ENGLISH_TYPES = new Set((
  'ST STREET AVE AVENUE BLVD BOULEVARD RD ROAD DR DRIVE CRES CRESCENT PRIV PRIVATE WAY CRT COURT LANE PL PLACE TERR TERRACE '
  + 'CIR CIRCLE WALK GATE GT GROVE RIDGE HTS HEIGHTS ROW MEWS TRAIL TRL GDN GARDENS BAY DRWY DRIVEWAY SQ SQUARE GREEN GR '
  + 'PKY PKWY PARKWAY PK PARK BRIDGE BR').split(' '));
const DIRECTION = /^(N|S|E|W|O|NORTH|SOUTH|EAST|WEST|NORD|SUD|EST|OUEST)$/;
const LINK = /^(DE|DU|DES|LA|LE|LES|L|D)$/;

/** What tells one road from another, however it is written: "rue St. Patrick St." and "Saint Patrick Street" give STPATRICK */
export function roadKey(name: unknown): string {
  const text = String(name ?? '').trim();
  const words = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    // The City also writes OCONNOR
    .replace(/\bO['’]/g, 'O')
    .split(/[^A-Z0-9]+/)
    .filter(Boolean)
    .map(word => (word === 'SAINT' ? 'ST' : word === 'SAINTE' ? 'STE' : word));
  const last = () => words[words.length - 1];
  if (words.length > 1 && DIRECTION.test(last())) words.pop();
  // In front of an English name only a sign has a French type, and signs start in lower case
  if (words.length > 1 && FRENCH_TYPES.has(words[0]) && (/^[a-zé]/.test(text) || !ENGLISH_TYPES.has(last()))) {
    words.shift();
    while (words.length > 1 && LINK.test(words[0])) words.shift();
  }
  if (words.length > 1 && ENGLISH_TYPES.has(last())) words.pop();
  return words.join('');
}

export function sameRoad(a: unknown, b: unknown): boolean {
  const [x, y] = [roadKey(a), roadKey(b)];
  return x !== '' && y !== '' && (x.startsWith(y) || y.startsWith(x));
}

export type RoadFinder = (name: unknown, at: number[]) => string | null;

/** Looks up how the map writes a road that another source calls "BANK" or "Bank Street", close to a point. */
export function roadFinder(roads: GeoJSON.Feature[], metres = 300): RoadFinder {
  const byKey = new Map<string, { road: string; line: number[][] }[]>();
  for (const { geometry, properties } of roads) {
    if (!properties?.road) continue;
    const key = roadKey(properties.road);
    const known = byKey.get(key) ?? [];
    for (const line of lineParts(geometry)) known.push({ road: String(properties.road), line });
    byKey.set(key, known);
  }
  return (name, at) => {
    let best: string | null = null;
    let bestMetres = metres;
    for (const { road, line } of byKey.get(roadKey(name)) ?? []) {
      for (let i = 1; i < line.length; i++) {
        const d = pointToSegmentMetres(at, line[i - 1], line[i]);
        if (d < bestMetres) { best = road; bestMetres = d; }
      }
    }
    return best;
  };
}
