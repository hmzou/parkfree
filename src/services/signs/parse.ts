import { DAY_MINUTES, EVERY_DAY, Group, SignAction, SignPlate, SignTimes } from './plate';

/**
 * Turns the words on a parking sign, in English or French, into rules. It works
 * on what a camera reads, so accents, spacing and digits can be off. Whatever it
 * can't be sure of ends up in `doubts` or `unread` for the driver to check.
 */
export type Doubt = 'hours' | 'days' | 'season'
  /** The sign was too far away for its words */
  | 'words';

export interface ParsedPlate extends Omit<SignPlate, 'action'> {
  /** Null when neither the words nor a time limit tell; the symbol has to */
  action: SignAction | null;
  /** 'letter' is a lone P, which is also what a camera reads on a crossed-out one. 'person' picked it by hand. */
  actionFrom: 'words' | 'symbol' | 'limit' | 'letter' | 'person' | null;
  /** "Any time", in so many words */
  always: boolean;
  doubts: Doubt[];
  /** Words that mean nothing to the parser */
  unread: string[];
}

// ─── Clean-up ─────────────────────────────────────────────────────────────────

/** Long words a camera can get a letter wrong in. Short ones are too alike to guess. */
const SPELLINGS = (
  'SUNDAY MONDAY TUESDAY WEDNESDAY THURSDAY FRIDAY SATURDAY LUNDI MARDI MERCREDI JEUDI VENDREDI SAMEDI DIMANCHE '
  + 'JANUARY FEBRUARY MARCH APRIL AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER JANVIER FEVRIER AVRIL JUILLET SEPTEMBRE OCTOBRE NOVEMBRE DECEMBRE '
  + 'PARKING STOPPING STANDING STATIONNEMENT STATIONNER INTERDIT INTERDITE ARRET ARRETER DEFENSE AUTORISE EXCEPT EXCEPTE PERMIT PERMIS '
  + 'VIGNETTE VIGNETTES DETENTEURS RESIDENTS HOLDERS RESERVE RESERVED SEULEMENT LIVRAISON LIVRAISONS LOADING DELIVERY CHARGEMENT DEBARCADERE '
  + 'AUTOBUS HANDICAPES DISABLED ACCESSIBLE ELECTRIC ELECTRIQUE ELECTRIQUES CHARGING RECHARGE REMORQUAGE CONSTRUCTION SCHOOL ECOLE MINUTES HEURES HOURS ORDER ORDRE TOWAWAY'
).split(' ');

/** True if no more than this many wrong, missing, extra or swapped letters separate them. */
function almostSame(a: string, b: string, mistakes = 1): boolean {
  if (a === b) return true;
  if (mistakes === 0 || Math.abs(a.length - b.length) > mistakes) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [restA, restB] = [a.slice(i), b.slice(i)];
  const same = (x: string, y: string) => almostSame(x, y, mistakes - 1);
  return same(restA.slice(1), restB.slice(1)) || same(restA, restB.slice(1)) || same(restA.slice(1), restB)
    || (restA[0] === restB[1] && restA[1] === restB[0] && same(restA.slice(2), restB.slice(2)));
}

function fixSpelling(word: string): string {
  if (word.length < 4 || SPELLINGS.includes(word) || NOISE.has(word)) return word;
  let close = SPELLINGS.filter(known => known.length > 4 && almostSame(word, known));
  // "REMOROUAE": nothing else is this close to so long a word
  if (close.length === 0 && word.length > 7) close = SPELLINGS.filter(known => known.length > 8 && almostSame(word, known, 2));
  // EXCEPTS could be either EXCEPT or EXCEPTE; both mean the same here
  return close.length > 0 && new Set(close.map(known => known.slice(0, 5))).size === 1 ? close[0] : word;
}

/** Russian and Greek letters that look like ours: iPhones read "ЗAM" for "3AM" */
const LOOK_ALIKES: Record<string, string> = {};
[
  ['АВЕЗКМНОРСТУХІЈЅ', 'ABE3KMHOPCTYXIJS'],
  ['авеокмнрстухіјздчЧ', 'abeokmhpctyxij3A44'],
  ['ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ', 'ABEZHIKMNOPTYX'],
].forEach(([foreign, ours]) => [...foreign].forEach((letter, i) => { LOOK_ALIKES[letter] = ours[i]; }));

/** Capitals without accents, and the letters and digits a camera mixes up put right. */
export function normaliseSign(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0370-\u04ff]/g, letter => LOOK_ALIKES[letter] ?? letter)
    // Android phones read "P$" as "Ps"
    .replace(/^\s*P\s?[sS]\s*$/gm, 'P$')
    // A small l among capitals is an I
    .replace(/([A-Z])l(?![a-z])/g, '$1I')
    .replace(/(^|[^A-Za-z])l(?=[A-Z])/g, '$1I')
    .toUpperCase()
    .replace(/[‐‑‒–—−~]/g, '-')
    .replace(/[‘’`´]/g, "'")
    .replace(/[•·*_"“”«»]/g, ' ')
    // "20NE DE REMORQUAGE"
    .replace(/(^|[^A-Z\d])[27Z][O0]N[EF](?![A-Z\d])/g, '$1ZONE')
    .replace(/(^|[^A-Z\d])0(?=CT(?![A-Z\d])|CTOB)/g, '$1O')
    .replace(/(\d)O(?=[\dH:\s-]|$)/g, '$10')
    // "9:30 ANM", and "6 Рн" in Russian letters
    .replace(/(\d\s?[AP])(?:N|NM|MN|NN|MM|H|K|И|Л)(?![A-Z])/g, '$1M')
    // "B AM - 9 AM"
    .replace(/(^|[^A-Z\d])B(?=\s?[AP]\.?M\b)/g, '$18')
    // "9 AM - 12 P"
    .replace(/(\d\s?[AP])(?=\s?-\s?\d)/g, '$1M')
    .replace(/([AP]M?\s?-\s?\d{1,2}(?::\d\d)?\s?[AP])(?![A-Z])/g, '$1M')
    .replace(/(^|[^A-Z])O(?=\d)/g, '$10')
    // "1lIh30" and "IIh30" are both 11h30
    .replace(/(^|[^A-Z\d'])[1IL|]{2,3}(?=\s?(?:H\b|H\d|:\d\d|[AP]\.?M\b))/g, (_, before) => `${before}11`)
    .replace(/(^|[^A-Z'])[IL|](?=\d?\s?(?:H\b|H\d|:\d|[AP]\.?M|MIN|-\s?\d))/g, '$11')
    // "I AVRIL AU IDEC". MAR is left out: it can be a Tuesday
    .replace(/(^|[^A-Z0-9'])[IL|]\s?(?=(?:JANV|FEV|MARS|AVR|MAI|JUIN|JUIL|AOUT|SEPT|OCT|NOV|DEC)[A-Z]*\b)/g, '$11 ')
    // "6h7h" lost its dash
    .replace(/(\dH)(?=\d{1,2}H)/g, '$1 ')
    // The edge of the sign next to a word
    .replace(/(^|[^A-Z'])[IL|](?=STATIONN)/g, '$1')
    .replace(/(\d)\s?N(?=[0-5]\d|\s?-)/g, '$1H')
    .replace(/(\d)B(?=H|:|\s?[AP]\.?M)/g, '$18')
    .replace(/(\d)S(?=\s?MIN)/g, '$15')
    .replace(/([A-Z])0(?=[A-Z ]|$)/g, '$1O')
    .replace(/[|]/g, ' ')
    .replace(/([A-Z]{3,})1(?!\d)/g, (whole, word) => (SPELLINGS.includes(`${word}I`) ? `${word}I` : whole))
    // "SEPT1-JUNE30", "23HLUN"
    .replace(/([A-Z]{3,})(?=\d)/g, '$1 ')
    .replace(/(\dH)(?=[A-Z]{3})(?!OUR|EUR)/g, '$1 ')
    .replace(/[A-Z]+/g, fixSpelling)
    .replace(/\s+/g, ' ')
    .trim();
}

// ─── Vocabulary ───────────────────────────────────────────────────────────────

const MONTHS: [pattern: string, month: number][] = [
  ['JAN(?:UARY|VIER|V)?', 1],
  ['FEB(?:RUARY)?|FEV(?:RIER|R)?', 2],
  ['MARCH|MARS', 3],
  ['APR(?:IL)?|AVR(?:IL)?', 4],
  ['MAY|MAI', 5],
  ['JUNE?|JUIN', 6],
  ['JULY?|JUIL(?:LET)?', 7],
  ['AUG(?:UST)?|AOUT', 8],
  ['SEPT?(?:EMBER|EMBRE)?', 9],
  ['OCT(?:OBER|OBRE)?', 10],
  ['NOV(?:EMBER|EMBRE)?', 11],
  ['DEC(?:EMBER|EMBRE)?', 12],
];
const MONTH = `(?:${MONTHS.map(([pattern]) => pattern).join('|')})\\b\\.?`;
const LAST_DAY = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** From Sunday to Saturday */
const DAYS = {
  english: ['SUN(?:DAYS?)?', 'MON(?:DAYS?)?', 'TUE(?:S(?:DAYS?)?)?', 'WED(?:NESDAYS?)?', 'THU(?:R(?:S(?:DAYS?)?)?)?', 'FRI(?:DAYS?)?', 'SAT(?:URDAYS?)?'],
  french: ['DIM(?:ANCHES?)?', 'LUN(?:DIS?)?', 'MAR(?:DIS?)?', 'MER(?:CREDIS?)?', 'JEU(?:DIS?)?', 'VEN(?:D(?:REDIS?)?)?', 'SAM(?:EDIS?)?'],
};
type Language = keyof typeof DAYS;
const LANGUAGES: Language[] = ['english', 'french'];
const dayIn = (...languages: Language[]) => `(?:${languages.flatMap(language => DAYS[language]).join('|')})\\b\\.?`;
const DAY = dayIn(...LANGUAGES);

const TO = "\\s*(?:-|A|AU|TO|THRU|THROUGH|UNTIL|TIL|JUSQU'AU|JUSQU'A|@)\\s*";

const DAY_SETS: [pattern: RegExp, days: number[]][] = [
  [/\b(?:DAILY|EVERY ?DAY|TOUS LES JOURS|(?:7|SEVEN) DAYS(?: (?:A|PER) WEEK| \/ WEEK)?|(?:7|SEPT) JOURS(?: ?(?:SUR|\/) ?(?:7|SEMAINE))?)\b/g, EVERY_DAY],
  [/\b(?:WEEK ?DAYS?|JOURS? (?:DE (?:LA )?SEMAINE|OUVRABLES?)|EN SEMAINE)\b/g, [1, 2, 3, 4, 5]],
  [/\b(?:WEEK-? ?ENDS?|FINS? DE SEMAINE)\b/g, [0, 6]],
  [/\b(?:M ?- ?F|L ?(?:-|A) ?V)\b/g, [1, 2, 3, 4, 5]],
];

/** In front of a driveway, a garage or a gate. Who blocks an intersection is waiting in traffic, not parking. */
const KEEP_CLEAR = /\b(?:NE[ .]+(?:PAS )?(?:BLOQUER|OBSTRUER|ENCOMBRER)(?: PAS)?|DO(?: NOT|N'?T) (?:BLOCK|OBSTRUCT))\b(?!(?: THE| LE| L ?'?)? ?(?:INTERSECTION|CARREFOUR))/g;

const ACTIONS: [pattern: RegExp, action: SignAction][] = [
  [/\\+ ?A(?![A-Z])|\bNO STOPPING\b|\bARRETS? (?:EST )?INTERDITS?\b|\b(?:DEFENSE|INTERDICTION|INTERDIT) D(?:E S)?'? ?ARRETER\b/g, 'noStopping'],
  [/\bNO STANDING\b|\bIMMOBILISATION INTERDITE\b/g, 'noStanding'],
  [/\\+ ?P(?![A-Z])|\bNO PARKING\b|\bPARKING (?:IS )?PROHIBITED\b|\bSTATIONNEMENT (?:EST )?(?:INTERDIT|PROHIBE)\b|\b(?:DEFENSE|INTERDICTION|INTERDIT) DE STATIONNER\b/g, 'noParking'],
  [/\bNE[ .]+(?:PAS )?STATIONNER(?: PAS)?\b|\bDO(?: NOT|N'?T) PARK\b/g, 'noParking'],
  [KEEP_CLEAR, 'noParking'],
  // Kept clear for fire trucks, by by-law
  [/\bFIRE (?:ROUTE|LANE|ACCESS)\b|\b(?:VOIE|ROUTE|CHEMIN|PARCOURS|ACCES)(?: D'? ?ACCES)?(?: RESERVEE?)?(?: (?:POUR|AUX|DES|LES|D)\b)* ?'? ?(?:INCENDIES?|POMPIERS?)\b/g, 'noParking'],
  [/\bPARKING (?:IS )?(?:PERMITTED|ALLOWED)\b|\bSTATIONNEMENT (?:EST )?(?:PERMIS|AUTORISE)\b(?! AVEC)/g, 'parking'],
];
const PAID = /\bP ?\$|\$ ?\/ ?H\b|\bPAY(?: (?:AND|&) DISPLAY| BY (?:PHONE|PLATE|CELL)| PARKING| HERE| AT)?\b|\bPAID\b|\bPAYEZ(?: ET AFFICHEZ)?\b|\bPAYANT\b|\bTARIFE\b|\bHORODATEURS?\b|\bPARC(?:O|H)?METRES?\b|\bMETER(?:ED|S)?\b/g;

const GROUP_WORDS: [pattern: RegExp, group: Group][] = [
  [/\b(?:ELECTRI(?:C|QUES?)|EVS?|CHARGING|RECHARGE|BORNES?)\b/g, 'electric'],
  [/\b(?:HANDICAP(?:PED|E?E?S?)|DISABLED|ACCESSIBLES?|WHEELCHAIRS?|MOBILITE REDUITE|FAUTEUILS? ROULANTS?)\b(?: (?:UN)?LOADING\b| AND\b)*/g, 'accessible'],
  [/\b(?:LIVRAISONS?|DELIVER(?:Y|IES)|(?:UN)?LOADING|(?:DE)?CHARGEMENT|COMMERCIA(?:L|UX)|CAMIONS?|TRUCKS?)\b/g, 'delivery'],
  [/\b(?:DEBARCADERES?|DROP[ -]?OFFS?|PICK[ -]?UPS?|PASSENGERS?|PASSAGERS?)\b/g, 'dropOff'],
  [/\b(?:AUTO)?BUS(?:ES)?\b|\b(?:AUTOCARS?|OC TRANSPO|STO|COACH(?:ES)?)\b/g, 'bus'],
  [/\bTAXIS?\b/g, 'taxi'],
  [/\b(?:COMMUNAUTO|AUTO-?PARTAGE|CAR[ -]?SHAR(?:E|ING)|LIBRE-?SERVICE)\b/g, 'carShare'],
  [/\b(?:MOTOS?|MOTOCYCLETTES?|MOTORCYCLES?)\b/g, 'motorcycle'],
  [/\b(?:PERMITS?|PERMIS|VIGNETTES?|S3R|SRRR|RESIDENTS?|RESIDENTIAL|DETENTEURS?|TITULAIRES?|HOLDERS?)\b/g, 'permit'],
  [/\bPRIVATE (?:PROPERTY )?PARKING\b|\bSTATIONNEMENT PRIVE\b/g, 'other'],
  [/\b(?:POLICE|DIPLOMAT(?:S|IC|IQUES?|ES?)?|CD|EMBASSY|AMBASSADES?|CONSUL(?:AR|ATE|AT|AIRES?)|HOTELS?|GARDERIES?|DAY ?CARE|AMBULANCES?|CLERGY|CLERGE|MEDIAS?|CLIENTS?|CUSTOMERS?|VISITORS?|VISITEURS?|EMPLOYEE?S?|EMPLOYES?|FUNERA(?:L|IRES?)|AUTORISES?|AUTHORIZED)\b/g, 'other'],
];

/** Who says so, how to park and what it costs to ignore the sign: nothing about when or for whom */
const ASIDES = new RegExp([
  "\\b(?:BY ORDER|PAR ORDRE|CHIEF OF|CHEF DE)\\b(?:[ ,.:]+(?:OF|DU|DE|DES|THE|LA|LE|CHIEF|CHEF|DIRECTEUR|DIRECTOR|SERVICE|POLICE|CITY|VILLE|DIRECTION|MANAGEMENT|OWNER|PROPRIETAIRE)\\b)*",
  "\\b(?:UNAUTHORIZED|NON[ -]AUTORISE(?:E?S?))\\b",
  "\\b(?:(?:BACK|HEAD|FACE|NOSE)[ -]?IN )?(?:ANGLED?|PARALLEL|DIAGONAL) PARKING\\b(?: ONLY\\b)?",
  "\\bSTATIONNEMENT (?:EN |A )?(?:ANGLE|OBLIQUE|PARALLELE|EPI|BIAIS|MARCHE ARRIERE|45)\\b(?: SEULEMENT\\b)?",
].join('|'), 'g');

/** On a bus lane's sign or a poster, these are named without a word about parking */
const PASSING: Group[] = ['bus', 'taxi', 'other'];
const SPACE = /\b(?:PARKING|STATIONNEMENT|ZONES?|STANDS?|STOPS?|ARRETS?|SPACES?|PLACES?|POSTES?|STATION|S?TERMINUS)\b/;

const EXCEPT = /\b(?:EXCEPT(?:E|ED|ES|ING|IONS?)?|EXC|EXEMPT(?:E|ED|ES|S)?|SAUF|UNLESS)\b/;
const RESERVED = /\b(?:RESERVE(?:D|E?S?)|ONLY|SEULEMENT|EXCLUSI(?:F|VE|VEMENT|VELY)|UNIQUEMENT)\b/;
/** Numbers that say who, where or how much, not when */
const OTHER_NUMBERS = new RegExp([
  // A phone number
  "(?:\\b1[ -])?\\(?\\b\\d{3}\\)?[ .-]*\\d{3}[ .-]*\\d{4}\\b",
  "\\b(?:ZONES?|SECTEURS?|SECTORS?|AREA|PERMIS|PERMITS?|NO|NUMERO|VIGNETTES?|ROUTE|HWY|HIGHWAY|FINE|AMENDE|SPACES?|PLACES?)\\b[\\s#.:$]*\\d+",
  "[#$]\\s?\\d+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?\\s?(?:\\$|M\\b|METRES?|METERS?|PIEDS|FEET|FT|KM|TONNES?|T\\b|KG|SPACES?|PLACES?|SECTEURS?|ZONES?|VEHICULES?|VEHICLES?|AUTOBUS|BUS(?:ES)?|TAXIS?)",
  `\\d{1,2}\\s*${MONTH}|${MONTH}\\s*\\d{1,2}`,
  // "BY-LAW 2017-301" or "REGLEMENT 63-04", which no hours look like
  "\\b(?:BY[ -]?LAWS?|REGLEMENTS?)\\b(?: (?:MUNICIPAL|NUMERO|NUMBER|NO)\\b\\.?)*[\\s#.:]*(?:\\d{3,}(?:\\s?[-/]\\s?\\d+)?|(?:\\d{1,2}\\s?[-/]\\s?\\d{3,}|(?:2[5-9]|[3-9]\\d)\\s?[-/]\\s?\\d\\d))",
  // A house number, but not "1830-24H"
  "\\bS3R\\b|(?:^|[^-\\d])\\d{3,}(?!\\d|\\s?-)",
].join('|'), 'g');
const HOLIDAYS = /\b(?:(?:PUBLIC |STATUTORY )?HOLIDAYS?|(?:JOURS? )?FERIES?)\b/g;
const SCHOOL = /\bSCHOOL (?:DAYS?|YEAR|HOURS)\b|\bJOURS? (?:D'? ?ECOLES?|DE CLASSE|SCOLAIRES?)\b|\b(?:PERIODE|ANNEE|CALENDRIER) SCOLAIRE\b/g;
const TOW = /\bTOW(?:ED|ING)?(?:[ -]?AWAY)?\b(?: ZONE)?|\b(?:ZONE DE )?(?:REMORQUAGE|TOUAGE|REMORQUES?)\b|\bIMPOUNDED\b(?: BY\b)?|\b(?:MISE? EN )?FOURRIERE\b/g;
const ALWAYS = /\b(?:(?:AT )?ANY ?TIMES?|AT ALL TIMES|EN TOU[ST] TEMPS|24 ?H(?:OU)?(?:RS?|EURES)? ?(?:\/|SUR|X) ?(?:24|7)(?: ?H)?)\b/g;

/** Words that carry no rule of their own */
const NOISE = new Set((
  'PARKING STATIONNEMENT ZONE ZONES MAX MAXIMUM MINIMUM LIMIT LIMITE TIME DUREE HOUR HOURS HEURE HEURES THE FOR AND WITH BY OF ON IN IS OR '
  + 'LES DES DU DE LA LE AUX AU ET AVEC POUR SUR OU PAR EST SECTEUR SECTEURS SECTOR AREA STAND ARRET STOP SIGN VEHICULE VEHICULES VEHICLE VEHICLES '
  + 'SIDE SIDES THIS COTE COTES DEUX BOTH FINE AMENDE VOITURE VOITURES CARS CAR STREET RUE WINTER HIVER SNOW NEIGE ROUTE DISPLAY AFFICHEZ PHONE '
  + 'MARCHE PICTO PICTOGRAMME JOURS JOUR DAYS DAY SEMAINE WEEK WHILE EN TEMPORAIRE TEMPORARY PERSONNES PERSONS ENTRE BETWEEN FROM NON NOT '
  + 'CONSTRUCTION TRAVAUX ROADWORK OTTAWA GATINEAU '
  + 'BYLAW BYLAWS LAW LAWS REGLEMENT REGLEMENTS MUNICIPAL PRIVATE PRIVE PRIVEE PROPERTY PROPRIETE TERRAIN CITY TOWN VILLE '
  + 'MERCI THANK YOU PLEASE SVP '
  + 'HERE ICI VIOLATORS CONTREVENANTS WILL SERONT TICKETED TAGGED OWNER OWNERS EXPENSE FRAIS DEPENS PROPRIETAIRE PROPRIETAIRES '
  + 'DRIVEWAY DRIVEWAYS LANEWAY ENTRANCE ENTRANCES ENTREE ENTREES ALLEE GARAGE GARAGES GATE ACCESS ACCES '
  // "PAY AT MACHINE" and "STREET FOOD STAND" on Ottawa's signs
  + 'MACHINE MACHINES DISTRIBUTRICE DISTRIBUTRICES FOOD ETAL ETALS RESTAURATION AMBULANTE'
).split(' '));

/** In tiny letters at the bottom of their signs: "OTTANA", "OFTAWA" */
const CITY_NAMES = ['OTTAWA', 'GATINEAU'];

// ─── Reading ──────────────────────────────────────────────────────────────────

type Item =
  | { type: 'hours'; start: number; end: number }
  | { type: 'days'; days: number[]; language?: Language; excluded?: boolean };

/** Recognised pieces are swapped for one private-use character, so their order is kept. */
const FIRST_MARK = 0xe000;
const MARK = '[\\ue000-\\uf8ff]';

class Reading {
  readonly items: Item[] = [];
  readonly doubts = new Set<Doubt>();
  season: [number, number] | null = null;
  limit: number | null = null;
  /** "Except 9h-17h": the plate is in force the rest of the time */
  inverted = false;

  constructor(public text: string) {}

  /** Replaces every match; `read` returns what to leave behind, or null to leave the match alone. */
  take(pattern: RegExp, read: (match: string[], before: string) => string | null): void {
    this.text = this.text.replace(pattern, (whole: string, ...rest: unknown[]) => {
      const at = rest.findIndex(value => typeof value === 'number') as number;
      const left = read([whole, ...rest.slice(0, at) as string[]], this.text.charAt((rest[at] as number) - 1));
      return left === null ? whole : left;
    });
  }

  mark(item: Item): string {
    this.items.push(item);
    return ` ${String.fromCharCode(FIRST_MARK + this.items.length - 1)} `;
  }

  /** True, and removed, if the text has it. */
  has(pattern: RegExp): boolean {
    const found = this.text.search(pattern) >= 0;
    if (found) this.text = this.text.replace(pattern, ' ');
    return found;
  }
}

function monthOf(name: string): number {
  return MONTHS.find(([pattern]) => new RegExp(`^(?:${pattern})\\b`).test(name))?.[1] ?? 0;
}

/** "1 MARS AU 1 DEI": next to another date, a short word one letter off is a month too */
function fixMonth(text: string): string {
  const short = ['JAN', 'FEB', 'FEV', 'MARS', 'APR', 'AVR', 'MAY', 'MAI', 'JUN', 'JUIN', 'JUL', 'JUIL', 'AUG', 'AOUT', 'SEP', 'SEPT', 'OCT', 'NOV', 'DEC'];
  return text.replace(new RegExp(`(\\d{1,2} ${MONTH}${TO}\\d{1,2} )([A-Z]{3,4})\\b`, 'g'), (whole, before: string, word: string) => {
    if (monthOf(word) > 0) return whole;
    const close = new Set(short.filter(name => almostSame(word, name)).map(monthOf));
    return close.size === 1 ? before + short.find(name => almostSame(word, name)) : whole;
  });
}

const DATE = '(\\d{1,2})\\s?(?:ER|ST|ND|RD|TH|E)?\\s*';
/** A day number, not the start of "8H" or "7-9" */
const DATE_END = '(\\d{1,2})(?:ST|ND|RD|TH|ER)?(?![\\dH:]|\\s?(?:H\\b|H\\d|-\\s?\\d|[AP]\\.?\\s?M\\b|MIN))';

/** "1 AVRIL AU 1 DEC", "NOV 15 - APR 1" or "SEPT A JUIN" */
function readSeason(reading: Reading): void {
  // MAR is Tuesday, unless it pairs up with a month
  reading.take(new RegExp(`(${MONTH}(?:\\s*${DATE_END})?${TO}(?:${DATE})?)MAR\\b\\.?`, 'g'), ([, before]) => `${before}MARS`);
  reading.take(new RegExp(`\\bMAR\\b\\.?((?:\\s*${DATE_END})?${TO}(?:${DATE})?${MONTH})`, 'g'), ([, after]) => `MARS${after}`);

  const use = (d1: string | undefined, m1: string, d2: string | undefined, m2: string) => {
    const [from, to] = [monthOf(m1), monthOf(m2)];
    const first = d1 ? Number(d1) : 1;
    const last = d2 ? Number(d2) : LAST_DAY[to - 1];
    if (first < 1 || last < 1 || first > LAST_DAY[from - 1] || last > LAST_DAY[to - 1]) {
      reading.doubts.add('season');
      return ' ';
    }
    // "1 AVRIL AU DEC": a sign names both days or neither
    if (!d1 !== !d2) reading.doubts.add('season');
    const season: [number, number] = [from * 100 + first, to * 100 + last];
    if (reading.season && season.join() !== reading.season.join()) reading.doubts.add('season');
    reading.season ??= season;
    return ' ';
  };
  const month = `(${MONTH})`;
  // The number before a month could be the minutes of "11H30"
  const alone = (before: string) => !/[\dH:]/.test(before);
  reading.take(new RegExp(`${DATE}${month}${TO}${DATE}${month}`, 'g'),
    ([, d1, m1, d2, m2], before) => (alone(before) ? use(d1, m1, d2, m2) : null));
  reading.take(new RegExp(`${month}\\s*${DATE_END}${TO}${month}\\s*${DATE_END}`, 'g'),
    ([, m1, d1, m2, d2]) => use(d1, m1, d2, m2));
  reading.take(new RegExp(`(?:${DATE})?${month}${TO}(?:${DATE})?${month}`, 'g'),
    ([, d1, m1, d2, m2], before) => (alone(before) ? use(d1, m1, d2, m2) : null));
  reading.take(new RegExp(`\\b${month}(?:\\s*${DATE_END})?${TO}${month}(?:\\s*${DATE_END})?`, 'g'),
    ([, m1, d1, m2, d2]) => use(d1, m1, d2, m2));
}

interface Clock { hour: number; minute: number; unit: 'H' | 'AM' | 'PM' | null }

function readClock(text: string): Clock | null {
  if (/^(?:NOON|MIDI)/.test(text)) return { hour: 12, minute: 0, unit: 'H' };
  if (/^(?:MIDNIGHT|MINUIT)/.test(text)) return { hour: 24, minute: 0, unit: 'H' };
  const match = /^(\d{1,2})(?:\s?([H:.])\s?([0-5]\d)?)?.*?(?:([AP])\.?\s?M\.?)?$/.exec(text);
  if (!match) return null;
  const hour = Number(match[1]);
  const half = match[4] ? (match[4] === 'A' ? 'AM' : 'PM') : null;
  if (hour > 24 || (half && hour > 12)) return null;
  return { hour, minute: Number(match[3] ?? 0), unit: half ?? (match[2] === 'H' ? 'H' : null) };
}

const NOON = 12 * 60;

/** Minutes from and to, and whether the sign left no choice about morning or afternoon. */
function clockRange(from: Clock, to: Clock): { start: number; end: number; sure: boolean } {
  const plain = ({ hour, minute }: Clock) => hour * 60 + minute;
  const on = ({ hour, minute }: Clock, half: 'AM' | 'PM') => (hour % 12) * 60 + minute + (half === 'PM' ? NOON : 0);
  const halfOf = ({ unit }: Clock) => (unit === 'AM' || unit === 'PM' ? unit : null);
  const other = (half: 'AM' | 'PM') => (half === 'AM' ? 'PM' : 'AM');

  let start: number;
  let end: number;
  let sure = true;
  const [half1, half2] = [halfOf(from), halfOf(to)];
  if (half1 || half2) {
    // "7-9 AM" and "11-1 PM": the unmarked end takes the half that keeps the range short
    // "4 PM - 5" is rather what a camera left of "4 PM - 5:30 PM". No sign says "0 PM" or "3 PM - 6 H"
    sure = (half2 !== null || to.unit === 'H') && [from, to].every(({ hour, unit }) => hour > 0 && (unit !== 'H' || hour === 12 || hour === 24));
    if (half1 && half2) [start, end] = [on(from, half1), on(to, half2)];
    else if (half2) {
      end = on(to, half2) || DAY_MINUTES;
      start = from.unit === 'H' || from.hour > 12 ? plain(from) : on(from, half2);
      if (start >= end) start = on(from, other(half2));
    } else {
      start = on(from, half1!);
      end = to.unit === 'H' || to.hour > 12 ? plain(to) : on(to, half1!);
      if (end <= start) end = on(to, other(half1!));
    }
  } else {
    [start, end] = [plain(from), plain(to)];
    // "3-6 H" and "0 - 6": the first one lost something
    if (!from.unit && from.hour <= 12 && (to.unit ? to.hour <= 12 : from.hour === 0)) sure = false;
    if (!from.unit && !to.unit && from.hour > 0 && from.hour <= 12 && to.hour <= 12) {
      // Nothing says which half of the day. Street rules run by day: 4-6 is the evening rush
      sure = false;
      if (end <= start) end += NOON;
      else if (from.hour < 7) [start, end] = [start + NOON, end + NOON];
    }
  }
  start %= DAY_MINUTES;
  if (end <= start) end += DAY_MINUTES;
  // No sign says 7:42, or rules from 18:30 to 14:30
  return { start, end, sure: sure && start % 5 === 0 && end % 5 === 0 && end - start < 20 * 60 };
}

const CLOCK = '(NOON|MIDI|MIDNIGHT|MINUIT|\\d{1,2}(?:\\s?[H:.]\\s?[0-5]\\d(?!\\d|\\s?[H:])|\\s?H(?:EURES?|OURS?|RS?)?(?![A-Z]))?(?:\\s?[AP]\\.?\\s?M\\b\\.?)?)';

function readHours(reading: Reading): void {
  // "2H - 8H @ 18H": the first is how long, the others are when
  reading.take(new RegExp(`(\\d{1,2} ?H(?:RS?|OURS?|EURES?)?|\\d{1,3} ?MIN)\\s*[-,:]\\s*(?=${CLOCK}${TO}${CLOCK})`, 'g'), ([, limit]) => `${limit} / `);
  reading.take(new RegExp(`${CLOCK}${TO}${CLOCK}(?![\\d:])`, 'g'), ([, a, b], before) => {
    const from = readClock(a);
    const to = readClock(b);
    if (!from || !to || /[\d:$]/.test(before)) return null;
    const { start, end, sure } = clockRange(from, to);
    if (!sure) reading.doubts.add('hours');
    return reading.mark({ type: 'hours', start, end });
  });
  // "8AM 4PM" on two lines: the dash between them went missing
  reading.take(new RegExp(`${CLOCK}\\s+${CLOCK}(?![\\d:])`, 'g'), ([, a, b], before) => {
    const from = readClock(a);
    const to = readClock(b);
    if (!from?.unit || !to?.unit || /[\d:$]/.test(before)) return null;
    reading.doubts.add('hours');
    const { start, end } = clockRange(from, to);
    return reading.mark({ type: 'hours', start, end });
  });
  // Half of a range
  if (/\b\d{1,2}(?:[:.]\d\d)?\s?[AP]\.?\s?M\b/.test(reading.text)) reading.doubts.add('hours');
}

/** "2 H", "60 MIN" or "1 H 30", once the hours of the day are out of the way */
function readLimit(reading: Reading): void {
  const use = (minutes: number) => {
    // Bilingual signs say it twice; two different limits need a person, and so does "1 MIN".
    // "7H" is rather half of a range than how long you may stay.
    if ((reading.limit !== null && reading.limit !== minutes) || minutes < 5 || minutes % 5 > 0 || (minutes > 240 && minutes < 720)) {
      reading.doubts.add('hours');
    }
    reading.limit = Math.min(reading.limit ?? Infinity, minutes);
    return ' ';
  };
  reading.take(/(\d{1,3})\s?-?(?:MINUTES?|MINS?|MN)\b\.?/g, ([, minutes]) => use(Number(minutes)));
  reading.take(/(\d{1,2})(?:[.,](5))?\s?-?(?:HOURS?|HEURES?|HRS?|H)(?:\s?([0-5]\d)(?!\d)|(?![A-Z0-9]))\.?/g, ([, hours, half, extra]) => {
    const whole = Number(hours);
    if (whole === 24) return ' ';
    if (whole === 0 || (extra && whole > 4) || (whole > 12 && whole % 24 !== 0)) {
      // "8H30" or "17H" on its own is half of a range the camera missed
      reading.doubts.add('hours');
      return ' ';
    }
    return use(whole * 60 + (half ? 30 : 0) + Number(extra ?? 0));
  });
}

const isDay = (pattern: string, name: string) => new RegExp(`^(?:${pattern})\\b`).test(name);
const languageOf = (name: string): Language => (DAYS.english.some(pattern => isDay(pattern, name)) ? 'english' : 'french');
const dayOf = (name: string): number => DAYS[languageOf(name)].findIndex(pattern => isDay(pattern, name));

/** Next to a day or an hour, any other short word may be a day that was misread */
const SHORT_WORDS = 'ET|AND|OU|OR|DE|DU|DES|LES|LE|LA|AUX|THE|FOR|SUR|PAR|BY|OF|ON|IN|EN|EXC|MAX|FIN|END|NON|NOT|NO|DAY|BUS|STO|PAY|ONLY|CAR|TOW|AWAY|AM|PM';

function daysBetween(first: number, last: number): number[] {
  const days = [first];
  for (let day = first; day !== last;) days.push(day = (day + 1) % 7);
  return days;
}

const SHORT_DAYS = LANGUAGES.map(language => ({ language, names: DAYS[language].map(pattern => pattern.slice(0, 3)) }));

/** "MON-FRT", "CUN-VEN" or "MONKFRE": one of the two is certain, and tells the language of the other */
function readBlurredDays(reading: Reading): void {
  const found: { days: number[]; language: Language }[] = [];
  /** The last day where only the first one was certain */
  const ends: { language: Language; day: number }[] = [];
  const use = (first: string, last: string): string | null => {
    for (const { language, names } of SHORT_DAYS) {
      const at = (word: string) => {
        const close = names.filter(name => almostSame(word, name));
        return names.includes(word) ? names.indexOf(word) : close.length === 1 ? names.indexOf(close[0]) : -1;
      };
      if ((names.includes(first) || names.includes(last)) && at(first) >= 0 && at(last) >= 0) {
        const days = daysBetween(at(first), at(last));
        found.push({ days, language });
        if (!names.includes(last)) ends.push({ language, day: at(last) });
        return reading.mark({ type: 'days', days, language });
      }
    }
    return null;
  };
  // The dash was missed, or read as a letter
  reading.take(/\b([A-Z]{5,7})\b/g, ([, word]) => (
    new RegExp(`^${DAY}$`).test(word) ? null : use(word.slice(0, 3), word.slice(3)) ?? use(word.slice(0, 3), word.slice(4))
  ));
  for (const between of ['\\s*-\\s*', '\\s+']) {
    reading.take(new RegExp(`\\b([A-Z]{2,4})\\.?${between}([A-Z]{2,4})\\b\\.?`, 'g'), ([, first, last]) => {
      // Two good days need no help, whatever their languages
      if ([first, last].every(word => SHORT_DAYS.some(({ names }) => names.includes(word)))) return null;
      return use(first, last);
    });
  }
  if (found.length === 0) return;
  // The other language says the same, so both were read right
  const written = [...reading.text.matchAll(new RegExp(`\\b(${DAY})${TO}(${DAY})`, 'g'))].map(([, first, last]) => daysBetween(dayOf(first), dayOf(last)));
  // Next to "LUNEN", "WON-FE" can only be MON-FRI: no other day starts with an F
  for (const { days, language } of [...found]) {
    const other = SHORT_DAYS.find(names => names.language !== language)!;
    const [start, end] = [other.names[days[0]], other.names[days[days.length - 1]]];
    if (other.names.filter(name => name[0] === end[0]).length > 1) continue;
    reading.take(new RegExp(`\\b([A-Z]{3})\\s?-\\s?${end[0]}[A-Z]{1,3}\\b`, 'g'), ([, first]) => {
      if (!almostSame(first, start)) return null;
      found.push({ days, language: other.language });
      return ' ';
    });
  }
  const all = [...found.map(({ days }) => days), ...written].map(String);
  // Of "MON-FEI" and "DOVEN", one tells how it starts and both how it ends
  const isEnd = ({ language, day }: typeof ends[number]) => SHORT_DAYS.some(other => (
    other.language !== language && new RegExp(`\\b[A-Z]{1,4}${other.names[day]}\\b`).test(reading.text)
  ));
  if ((all.length < 2 && !ends.some(isEnd)) || new Set(all).size > 1) reading.doubts.add('days');
}

function readDays(reading: Reading): void {
  readBlurredDays(reading);
  for (const [pattern, days] of DAY_SETS) reading.take(pattern, () => reading.mark({ type: 'days', days }));
  for (const language of LANGUAGES) {
    reading.take(new RegExp(`\\b(${dayIn(language)})${TO}(${dayIn(language)})`, 'g'), ([, first, last]) => (
      reading.mark({ type: 'days', days: daysBetween(dayOf(first), dayOf(last)), language })
    ));
  }
  // "LUNDI - MONDAY" is one day in both languages. No range starts in one and ends in the other
  reading.take(new RegExp(`\\b(${DAY})${TO}(${DAY})`, 'g'), ([, first, last]) => {
    const [from, to] = [dayOf(first), dayOf(last)];
    if (from !== to) reading.doubts.add('days');
    return reading.mark({ type: 'days', days: daysBetween(from, to) });
  });
  // "MON-" is a range cut short. The other language may still have all of it: "LUN-VEN"
  const cut = (name: string, isStart: boolean) => {
    // "LUNDI - 8h à 9h" is only Monday
    if (name.length > 4) return null;
    const day = dayOf(name);
    if (reading.items.some(item => item.type === 'days' && item.days.length > 1 && item.days[isStart ? 0 : item.days.length - 1] === day)) return ' ';
    reading.doubts.add('days');
    return reading.mark({ type: 'days', days: [day], language: languageOf(name) });
  };
  reading.take(new RegExp(`\\b(${DAY})\\s*-(?!\\s*[A-Z0-9])`, 'g'), ([, name]) => cut(name, true));
  reading.take(new RegExp(`-\\s*(${DAY})`, 'g'), ([, name]) => cut(name, false));
  // "LUN I VEN" or "MON FRI": what stood between them was misread or missed
  reading.take(new RegExp(`\\b(${DAY})(\\s+(?!ET\\b|AND\\b|OU\\b|OR\\b)[A-Z0-9]{1,2}\\.?)?\\s*(${DAY})`, 'g'), ([, first, between, last]) => {
    const [from, to] = [dayOf(first), dayOf(last)];
    if (!between && (from !== 1 || (to > 0 && to < 5))) return null;
    // Written in full, "LUNDI VENDREDI" can be two days
    const days = between || first.length < 5 ? daysBetween(from, to) : [from, to];
    if (!reading.items.some(item => item.type === 'days' && String(item.days) === String(days))) reading.doubts.add('days');
    return reading.mark({ type: 'days', days, language: languageOf(first) });
  });
  reading.take(new RegExp(`\\b(${DAY})`, 'g'), ([, name]) => reading.mark({ type: 'days', days: [dayOf(name)], language: languageOf(name) }));
  // Both languages say the same on every sign
  const [english, french] = LANGUAGES.map(language => sorted(reading.items.flatMap(item => (item.type === 'days' && item.language === language ? item.days : []))));
  if (english.length > 0 && french.length > 0 && english.join() !== french.join()) reading.doubts.add('days');
  // "JN. AU VEN", "MON-F" or "LU. MAR. MER.": a day next to these is missing
  const halves = new RegExp([
    `(?:\\bA[UO]?|\\bTO|[A-Z0-9]-)\\s+(${MARK})`,
    `\\b(?!(?:${SHORT_WORDS})\\b)[A-Z]{2,3}\\.?\\s+(?:(?:ET|AND)\\s+)?(${MARK})`,
    `(${MARK})(?=\\s*(?:A[UO]?\\b|TO\\b|-[A-Z0-9])|\\s+(?:(?:ET|AND)\\s+)?(?!(?:${SHORT_WORDS})\\b)[A-Z]{2,3}(?![A-Z0-9]))`,
  ].join('|'), 'g');
  for (const [, ...marks] of reading.text.matchAll(halves)) {
    const mark = marks.find(Boolean)!;
    const atDay = reading.items[mark.charCodeAt(0) - FIRST_MARK].type === 'days';
    if (atDay || !reading.items.some(item => item.type === 'days')) reading.doubts.add('days');
  }

  // "EXCEPT SUNDAYS" is every day but those, "EXCEPT 9H-17H" is every hour but those
  reading.take(new RegExp(`${EXCEPT.source}\\s*:?\\s*(?:DE |FROM |BETWEEN |ENTRE )?((?:${MARK}[\\s,/&]*(?:ET |AND )?)+)`, 'g'), ([, run]) => {
    const marks = [...run].filter(ch => ch.charCodeAt(0) >= FIRST_MARK).map(ch => reading.items[ch.charCodeAt(0) - FIRST_MARK]);
    if (marks.some(item => item.type === 'hours')) reading.inverted = true;
    else marks.forEach(item => { if (item.type === 'days') item.excluded = true; });
    return ` ${run} `;
  });
}

/** Every minute of the week the given times leave out. */
function otherTimes(times: SignTimes[]): SignTimes[] {
  const inside: [number, number][][] = EVERY_DAY.map(() => []);
  for (const { days, hours } of times) {
    for (const day of days) {
      for (const [start, end] of hours.length > 0 ? hours : [[0, DAY_MINUTES]]) {
        inside[day].push([start, Math.min(end, DAY_MINUTES)]);
        if (end > DAY_MINUTES) inside[(day + 1) % 7].push([0, end - DAY_MINUTES]);
      }
    }
  }
  return inside.map((ranges, day) => {
    const hours: [number, number][] = [];
    let at = 0;
    for (const [start, end] of ranges.sort((a, b) => a[0] - b[0])) {
      if (start > at) hours.push([at, start]);
      at = Math.max(at, end);
    }
    if (at > 0 && at < DAY_MINUTES) hours.push([at, DAY_MINUTES]);
    return { days: at >= DAY_MINUTES && hours.length === 0 ? [] : [day], hours };
  });
}

function sorted(days: Iterable<number>): number[] {
  return [...new Set(days)].sort((a, b) => a - b);
}

function sameHours(a: SignTimes, b: SignTimes): boolean {
  return JSON.stringify(a.hours) === JSON.stringify(b.hours);
}

/** Pairs hours with their days: "15h-23h LUN A VEN ET 9h-23h SAM DIM" is two rules. */
function buildTimes(reading: Reading): SignTimes[] {
  const items = [...reading.text]
    .filter(ch => ch >= '\ue000' && ch <= '\uf8ff')
    .map(ch => reading.items[ch.charCodeAt(0) - FIRST_MARK]);
  if (items.length === 0) return [];

  const excluded = items.flatMap(item => (item.type === 'days' && item.excluded ? item.days : []));
  const runs: { type: Item['type']; items: Item[] }[] = [];
  for (const item of items) {
    if (item.type === 'days' && item.excluded) continue;
    const last = runs[runs.length - 1];
    if (last?.type === item.type) last.items.push(item);
    else runs.push({ type: item.type, items: [item] });
  }
  const hourRuns = runs.filter(run => run.type === 'hours').map(run => {
    const hours = run.items.flatMap(item => (item.type === 'hours' ? [[item.start, item.end] as [number, number]] : []));
    const distinct = new Map(hours.map(range => [range.join('-'), range]));
    return [...distinct.values()].sort((a, b) => a[0] - b[0]);
  });
  const dayRuns = runs.filter(run => run.type === 'days')
    .map(run => sorted(run.items.flatMap(item => (item.type === 'days' ? item.days : []))));

  let times: SignTimes[];
  if (dayRuns.length === 0) times = [{ days: EVERY_DAY, hours: hourRuns.flat() }];
  else if (hourRuns.length === 0) times = [{ days: sorted(dayRuns.flat()), hours: [] }];
  else if (dayRuns.length === hourRuns.length) times = hourRuns.map((hours, i) => ({ days: dayRuns[i], hours }));
  else if (dayRuns.length === 1) times = [{ days: dayRuns[0], hours: hourRuns.flat() }];
  else {
    if (new Set(dayRuns.map(days => days.join(''))).size > 1) reading.doubts.add('days');
    times = [{ days: sorted(dayRuns.flat()), hours: hourRuns.flat() }];
  }

  if (reading.inverted) {
    // Hours outside the exception too: which ones it covers isn't clear
    if (hourRuns.length > 1 || excluded.length > 0) reading.doubts.add('hours');
    times = otherTimes(times);
  }

  // The same rule in two languages, or the same hours on more days
  const joined: SignTimes[] = [];
  for (const time of times) {
    const same = joined.find(other => sameHours(other, time));
    if (same) same.days = sorted([...same.days, ...time.days]);
    else joined.push(time);
  }
  // "All day, every day" is the same as no times at all
  return joined
    .map(({ days, hours }) => ({ days: days.filter(day => !excluded.includes(day)), hours }))
    .filter(({ days, hours }) => days.length > 0 && (days.length < 7 || hours.length > 0));
}

/** True for a sign that keeps one entrance clear. It says nothing about the street next to it. */
export const isForEntrance = (text: string) => normaliseSign(text).search(KEEP_CLEAR) >= 0;

/** One plate. For everything on a post, see post.ts. */
export function parsePlate(text: string): ParsedPlate {
  const reading = new Reading(fixMonth(` ${normaliseSign(text)} `));
  reading.has(ASIDES);

  let action: SignAction | null = null;
  for (const [pattern, meaning] of ACTIONS) {
    if (reading.has(pattern)) action ??= meaning;
  }
  const tow = reading.has(TOW);
  const schoolDays = reading.has(SCHOOL);
  const always = reading.has(ALWAYS);
  readSeason(reading);
  readHours(reading);
  readLimit(reading);
  readDays(reading);
  const times = buildTimes(reading);
  const paid = reading.has(PAID);
  const letter = reading.has(/(?:^| )P(?= |$)/);
  reading.has(HOLIDAYS);

  const words = reading.text.replace(new RegExp(MARK, 'g'), ' ');
  const exceptAt = words.search(EXCEPT);
  const reservedAt = words.search(RESERVED);
  const groups: Group[] = [];
  for (const [pattern, group] of GROUP_WORDS) {
    if (reading.has(pattern) && !groups.includes(group)) groups.push(group);
  }
  // "Permis de livraison", "accessible parking permit": the permit is only the paperwork
  const except = groups.length > 1 ? groups.filter(group => group !== 'permit' || groups.every(g => g === 'permit' || g === 'other')) : groups;
  // A month left over is half of a season
  if (new RegExp(`\\b${MONTH}`).test(words)) reading.doubts.add('season');
  const unread = reading.text.replace(EXCEPT, ' ').replace(RESERVED, ' ')
    .replace(new RegExp(MARK, 'g'), ' ')
    // Letters of another alphabet are words too, just none this can read
    .split(/[^A-Z\u0370-\u1fff]+/)
    .filter(word => word.length > 2 && !NOISE.has(word) && !CITY_NAMES.some(name => almostSame(word, name, 2)));
  // "EXCEPT SUNDAY" is about the times. Anything else, or nothing it could read, is about someone
  const forTimes = reading.inverted || reading.items.some(item => item.type === 'days' && item.excluded);
  // "MONER" is what's left of "MON-FRI"
  if (!reading.items.some(item => item.type === 'days') && unread.some(word => SHORT_DAYS.some(({ names }) => (
    names.includes(word.slice(0, 3)) || names.includes(word.slice(-3))
  )))) reading.doubts.add('days');
  // Ottawa's signs name each day in both languages. "MON" beside a word it can't read may be all that's left of "MON-FRI"
  const named = reading.items.flatMap(item => (item.type === 'days' ? [item] : []));
  if (unread.some(word => word.length < 8) && named.length > 0 && named.every(item => item.days.length === 1) && new Set(named.map(item => item.language)).size === 1) reading.doubts.add('days');
  if (except.length === 0 && (reservedAt >= 0
    || (exceptAt >= 0 && (!forTimes || /[A-Z]{3}/.test(words.slice(exceptAt).replace(EXCEPT, '')))))) {
    except.push('other');
  }

  let actionFrom: ParsedPlate['actionFrom'] = action ? 'words' : null;
  if (!action && (reading.limit !== null || paid)) [action, actionFrom] = ['parking', 'limit'];
  if (!action && letter) [action, actionFrom] = ['parking', 'letter'];
  // Parking for some people only is no parking for everyone else. "DAYCARE ONLY, EXCEPT SUNDAYS" is still for daycares only
  const forSome = except.length > 0 && (exceptAt < 0 || (reservedAt >= 0 && reservedAt < exceptAt));
  const inPassing = reservedAt < 0 && except.every(group => PASSING.includes(group)) && !SPACE.test(words);
  if (forSome && (action === 'parking' || (action === null && !inPassing))) [action, actionFrom] = ['noParking', 'words'];

  // Digits left over next to the times were part of them: "9H-16F30", "P 02R 10H-20H"
  const extra = words.replace(OTHER_NUMBERS, ' ');
  // "- 920" is the end of "8:00 - 9:00"
  if (times.length === 0 && /(?:^|[^\d\s])\s*-\s?\d{1,4}(?!\d)/.test(words)) reading.doubts.add('hours');
  if ((times.length > 0 || paid || letter || reading.limit !== null ? /\d/ : /\d\s?-|-\s?\d/).test(extra)) reading.doubts.add('hours');
  // "3 PM - 5 3M" was no distance, and "3 30" was a time
  if (new RegExp(`${MARK}\\s*\\d\\s?M\\b`).test(reading.text) || (reading.limit === null && /(?:^|[^\d:.])\d{1,2}[ :.](?:00|15|30|45)(?!\d)/.test(extra))) reading.doubts.add('hours');
  // "7H" where nobody may park is no time limit, but what's left of "7H-9H"
  if (action && action !== 'parking' && reading.limit !== null && except.length === 0) reading.doubts.add('hours');

  return {
    action,
    actionFrom,
    limit: action === 'parking' ? reading.limit : null,
    paid: action === 'parking' && paid,
    times,
    season: reading.season,
    except,
    schoolDays,
    tow,
    always,
    doubts: [...reading.doubts],
    unread,
  };
}
