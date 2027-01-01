import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { setLocale, t } from '../src/i18n';
import { formatDistance } from '../src/i18n/distance';
import en from '../src/i18n/en.json';
import fr from '../src/i18n/fr.json';
import { sessionPlace } from '../src/i18n/places';
import { formatClock, formatMoment, formatWhen } from '../src/i18n/time';
import { streetVerdict } from '../src/services/parkingRules';
import { verdictHeadline, verdictNotes, verdictShort } from '../src/services/verdictText';

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [key, value] of Object.entries(tree)) {
    if (typeof value === 'string') out[prefix + key] = value;
    else flatten(value, `${prefix}${key}.`, out);
  }
  return out;
}

const texts = { en: flatten(en as Tree), fr: flatten(fr as Tree) };
const placeholders = (text: string) => [...text.matchAll(/%\{(\w+)\}/g)].map(m => m[1]).sort();

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

const root = join(__dirname, '..');
const code = [...sourceFiles(join(root, 'src')), ...sourceFiles(join(root, 'app'))]
  .map(path => readFileSync(path, 'utf8')).join('\n');
const sections = new Set(Object.keys(en));
/** 'spot.street' anywhere in the code, as long as it starts with a section of the texts */
const usedKeys = new Set(
  [...code.matchAll(/['"`]([a-z]\w*(?:\.\w+)+)['"`]/gi)].map(m => m[1]).filter(key => sections.has(key.split('.')[0])),
);

describe('texts', () => {
  it('exist in both languages, with the same placeholders', () => {
    expect(Object.keys(texts.fr).sort()).toEqual(Object.keys(texts.en).sort());
    for (const key of Object.keys(texts.en)) {
      expect([key, placeholders(texts.fr[key])]).toEqual([key, placeholders(texts.en[key])]);
    }
  });

  it('exist for every key in the code', () => {
    expect([...usedKeys].filter(key => !(key in texts.en))).toEqual([]);
  });

  it('are all used somewhere', () => {
    // Keys put together in the code: t(`spot.${type}`), or `${note.key}Until` in verdictText.ts
    const built = [...code.matchAll(/`([a-z]\w*\.[\w.]*)\$\{/gi)].map(m => m[1]);
    const used = (key: string) => usedKeys.has(key)
      || built.some(prefix => key.startsWith(prefix))
      || (key.endsWith('Until') && usedKeys.has(key.slice(0, -'Until'.length)));
    expect(Object.keys(texts.en).filter(key => !used(key))).toEqual([]);
  });
});

describe('wording', () => {
  it('ends a sentence with one period', () => {
    expect(t('rules.meterOnUntil', { time: '5:30 p.m.' })).toBe('Meters run until 5:30 p.m.');
  });

  // Wednesday June 10, 2026
  const noon = new Date(2026, 5, 10, 12, 0);
  const evening = new Date(2026, 5, 10, 20, 0);
  const meter = { kind: 'paid', city: 'Ottawa', meter: '510-1050||', maxStayHours: 2 };
  afterEach(() => setLocale('en'));

  it('answers "can I park here?" in both languages', () => {
    expect(verdictHeadline(streetVerdict(meter, noon), noon)).toMatch(/^Pay the meter · until 2:00/);
    expect(verdictNotes(streetVerdict(meter, noon), noon)[0]).toMatch(/^Meters run until 5:30/);
    expect(verdictShort(streetVerdict(meter, evening), evening)).toMatch(/^free until tomorrow 8:30/);
    // The meters stop at 5:30, but the car may stay overnight
    const beforeFree = new Date(2026, 5, 10, 16, 45);
    expect(verdictHeadline(streetVerdict(meter, beforeFree), beforeFree)).toMatch(/^Pay until 5:30.*, then free$/);
    expect(verdictNotes(streetVerdict(meter, beforeFree), beforeFree)[0]).toMatch(/^You can stay until tomorrow 8:30/);
    // A time would be a guess where only the sign knows the limit
    const permit = streetVerdict({ kind: 'street', city: 'Ottawa', permit: 'Glebe' }, noon);
    expect(verdictHeadline(permit, noon)).toBe('Free now · the sign sets the limit');
    expect(verdictShort(permit, noon)).toBe('free, limit on the sign');
    setLocale('fr');
    expect(verdictHeadline(streetVerdict({ kind: 'noParking' }, noon), noon)).toBe('Stationnement interdit');
    expect(verdictShort(streetVerdict(meter, noon), noon)).toMatch(/^payant, jusqu’à 14/);
  });

  it('tells the time as people say it and as the signs show it', () => {
    const at = (day: number, hour: number, minute = 0) => formatWhen(new Date(2026, 5, day, hour, minute), noon).replace(/\s/g, ' ');
    expect([at(10, 17, 30), at(11, 8), at(11, 0)]).toEqual([expect.stringMatching(/^5:30 /), expect.stringMatching(/^tomorrow 8:00 /), 'midnight']);
    setLocale('fr');
    expect([at(10, 17, 30), at(10, 13, 5), at(11, 8), at(11, 0), at(12, 0)]).toEqual(['17 h 30', '13 h 05', 'demain 8 h', 'minuit', 'ven. 0 h']);
    expect([420, 570, 720, 1440].map(minutes => formatClock(minutes).replace(/\s/g, ' '))).toEqual(['7 h', '9 h 30', 'midi', 'minuit']);
  });

  it('tells when something was made', () => {
    const moment = () => formatMoment(new Date(2027, 0, 1, 18, 33)).replace(/\s/g, ' ');
    expect(moment()).toMatch(/^January 1, 6:33 /);
    setLocale('fr');
    expect(moment()).toBe('1er janvier, 18 h 33');
  });

  it('names a place without its street', () => {
    expect(sessionPlace({ label: 'av. Glebe Ave.', spotType: 'street', spotCity: 'Ottawa' })).toBe('Glebe Ave · Ottawa');
    expect(sessionPlace({ spotType: 'lot', spotCity: 'Unknown' })).toBe('Parking lot');
    setLocale('fr');
    expect(sessionPlace({ label: 'av. Glebe Ave.', spotType: 'street', spotCity: 'Ottawa' })).toBe('Avenue Glebe · Ottawa');
    expect(sessionPlace({ label: null, spotType: 'garage', spotCity: 'Gatineau' })).toBe('Garage de stationnement · Gatineau');
  });

  it('rounds distances the way people say them', () => {
    expect(formatDistance(3)).toBe('10 m');
    expect(formatDistance(347)).toBe('350 m');
    expect(formatDistance(996)).toBe('1.0 km');
    setLocale('fr');
    expect(formatDistance(1420)).toBe('1,4 km');
  });
});
