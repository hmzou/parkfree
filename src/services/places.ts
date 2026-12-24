import type { Coordinate } from '../types';
import type { Place } from './dataset';
import { haversineMeters } from './geo';

/**
 * Finds places by name without a connection, from the list in the map data.
 * Every typed word must start a word of the name, in English or in French:
 * "centre rid" finds Rideau Centre, "musee hist" the Musée canadien de l'histoire.
 */

/** Lower case, no accents; "McDonald's" is one word and "l'histoire" two */
export function searchWords(text: string): string[] {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/['’]s\b/g, 's')
    // St. Laurent, Saint-Laurent
    .replace(/\bsaint(e?)\b/g, 'st$1')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

interface Entry {
  place: Place;
  /** The words of each of its names */
  names: string[][];
}

const indexes = new WeakMap<Place[], Entry[]>();

function indexOf(places: Place[]): Entry[] {
  let index = indexes.get(places);
  if (!index) {
    index = places.map(place => ({
      place,
      names: [place.name, place.nameFr, place.alias].filter((name): name is string => !!name).map(searchWords),
    }));
    indexes.set(places, index);
  }
  return index;
}

/** Can `a` become a start of `b` by changing, adding, dropping or swapping one letter? */
function nearlyStarts(a: string, b: string): boolean {
  if (a.length < 5) return false;
  for (let i = 0; i <= a.length; i++) {
    if (i < a.length && a[i] === b[i]) continue;
    const [restA, restB] = [a.slice(i), b.slice(i)];
    return restB.startsWith(restA.slice(1)) // one letter too many
      || restB.slice(1).startsWith(restA) // one missing
      || restB.slice(1).startsWith(restA.slice(1)) // one wrong
      || (restA.length > 1 && restB[0] === restA[1] && restB[1] === restA[0] && restB.slice(2).startsWith(restA.slice(2)));
  }
  return true;
}

type WordTest = (typed: string, word: string) => boolean;
const starts: WordTest = (typed, word) => word.startsWith(typed);
const nearly: WordTest = (typed, word) => word.startsWith(typed) || nearlyStarts(typed, word);

/** 0: the whole name, 1: how the name starts, 2: words inside it, null: another place */
function matchLevel(query: string[], names: string[][], test: WordTest): 0 | 1 | 2 | null {
  let best: 0 | 1 | 2 | null = null;
  for (const words of names) {
    if (!query.every(typed => words.some(word => test(typed, word)))) continue;
    const level = query.every((typed, i) => i < words.length && test(typed, words[i]))
      ? (words.length === query.length && query.every((typed, i) => typed === words[i]) ? 0 : 1)
      : 2;
    if (best === null || level < best) best = level;
  }
  return best;
}

const MIN_LETTERS = 2;

export function searchPlaces(places: Place[], text: string, near: Coordinate, limit = 5): Place[] {
  const query = searchWords(text);
  if (query.join('').length < MIN_LETTERS) return [];
  const index = indexOf(places);

  const find = (test: WordTest) => {
    const found: { place: Place; level: number; distance: number }[] = [];
    for (const { place, names } of index) {
      const level = matchLevel(query, names, test);
      if (level === null) continue;
      found.push({ place, level, distance: haversineMeters(near.latitude, near.longitude, place.lat, place.lng) });
    }
    return found;
  };
  let found = find(starts);
  // Nothing by that name: maybe a typo ("Landsdowne")
  if (found.length === 0) found = find(nearly);

  const known = ({ kind }: Place) => (kind === 'landmark' ? 0 : 1);
  return found
    .sort((a, b) => a.level - b.level || known(a.place) - known(b.place) || a.distance - b.distance)
    .slice(0, limit)
    .map(({ place }) => place);
}
