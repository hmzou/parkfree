import { bigDrops, summarize } from '../scripts/lib/guard';
import type { OverpassElement } from '../scripts/lib/overpass';
import { parsePlaces, placeKind } from '../scripts/lib/places';
import type { ParkFreeDataset, Place } from '../src/services/dataset';
import { placeSuggestions } from '../src/services/geocoding';
import { searchPlaces, searchWords } from '../src/services/places';

const near = { latitude: 45.42, longitude: -75.69 };
const element = (tags: Record<string, string>, east = 0, type: 'node' | 'way' = 'node'): OverpassElement => {
  const [lat, lon] = [45.42, -75.69 + east / 78_000];
  return type === 'node' ? { type, id: 1, lat, lon, tags } : { type, id: 1, center: { lat, lon }, tags };
};
const parse = (...elements: OverpassElement[]) => parsePlaces(
  elements,
  name => (name === 'Bank Street' ? 'rue Bank St.' : null),
  () => ({ type: 'Feature', properties: { road: 'rue Elgin St.' }, geometry: { type: 'Point', coordinates: [0, 0] } }),
);

describe('reading places from OpenStreetMap', () => {
  it('sorts them by what they are', () => {
    expect(placeKind({ leisure: 'park', tourism: 'museum' })).toBe('landmark');
    expect(placeKind({ amenity: 'casino' })).toBe('landmark');
    expect(placeKind({ aeroway: 'aerodrome' })).toBe('landmark');
    expect(placeKind({ shop: 'florist' })).toBe('shop');
    expect(placeKind({ shop: 'vacant' })).toBeNull();
    expect(placeKind({ highway: 'bus_stop' })).toBeNull();
  });

  it('keeps both names and the official road', () => {
    const [centre, cafe] = parse(
      element({ shop: 'mall', name: 'Rideau Centre', 'name:fr': 'Centre Rideau' }),
      element({ amenity: 'cafe', name: 'Café Test', 'addr:street': 'Bank Street' }, 400),
    );
    expect(centre).toMatchObject({ kind: 'landmark', name: 'Rideau Centre', nameFr: 'Centre Rideau', road: 'rue Elgin St.' });
    expect(cafe).toMatchObject({ kind: 'food', road: 'rue Bank St.' });
    expect(cafe.nameFr).toBeUndefined();
  });

  it('calls stations stations and skips their platforms', () => {
    expect(parse(
      element({ railway: 'station', name: 'Bayshore' }),
      element({ public_transport: 'station', name: 'ST. LAURENT 4E' }, 1000),
      element({ railway: 'station', name: 'Gare Fallowfield' }, 2000),
    ).map(({ name, nameFr }) => [name, nameFr])).toEqual([['Bayshore Station', 'Station Bayshore'], ['Gare Fallowfield', undefined]]);
  });

  it('lists a building and its entrance once, but every branch of a chain', () => {
    const shop = { shop: 'supermarket', name: 'Metro' };
    const found = parse(element(shop, 50), element(shop, 0, 'way'), element(shop, 2000));
    expect(found).toHaveLength(2);
    expect(found[0].lng).toBeCloseTo(-75.69, 6);
  });
});

describe('searching places', () => {
  const place = (name: string, more: Partial<Place> = {}): Place => ({ kind: 'shop', name, lat: 45.42, lng: -75.69, ...more });
  const places = [
    place('Rideau Bakery'), place('Rideau Centre', { kind: 'landmark', nameFr: 'Centre Rideau' }),
    place("McDonald's", { lat: 45.5 }), place("McDonald's", { lat: 45.421 }),
    place('Canadian Museum of History', { kind: 'landmark', nameFr: "Musée canadien de l'histoire" }),
    place('Lansdowne Park', { kind: 'landmark' }), place('St. Laurent Shopping Centre'),
  ];
  const names = (text: string) => searchPlaces(places, text, near).map(found => found.name);

  it('splits names into words without accents', () => {
    expect(searchWords("Musée de l'histoire")).toEqual(['musee', 'de', 'l', 'histoire']);
    expect(searchWords("McDonald's")).toEqual(['mcdonalds']);
  });

  it('finds a place by the start of its words in either language', () => {
    expect(names('centre rid')).toEqual(['Rideau Centre']);
    expect(names('musee hist')).toEqual(['Canadian Museum of History']);
    expect(names('Saint-Laurent')).toEqual(['St. Laurent Shopping Centre']);
  });

  it('puts landmarks first and then what is closest', () => {
    expect(names('rideau')).toEqual(['Rideau Centre', 'Rideau Bakery']);
    expect(searchPlaces(places, 'mcdonalds', near).map(found => found.lat)).toEqual([45.421, 45.5]);
  });

  it('forgives one typo, and only when nothing else matches', () => {
    expect(names('landsdowne')).toEqual(['Lansdowne Park']);
    expect(names('rideua')).toEqual(['Rideau Centre', 'Rideau Bakery']);
    expect(names('xyzzyx')).toEqual([]);
    expect(names('r')).toEqual([]);
  });
});

describe('the guard on new map data', () => {
  it('notices when a source answers half', () => {
    expect(bigDrops({ a: 100, b: 100, c: 4 }, { a: 79, b: 81, c: 0 })).toEqual(['a: 100 → 79']);
    expect(bigDrops({ gone: 10 }, {})).toEqual(['gone: 10 → 0']);
  });

  it('measures streets in kilometres', () => {
    const overlays: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [{
      type: 'Feature', properties: { kind: 'street', city: 'Ottawa', permit: 'Glebe' },
      geometry: { type: 'LineString', coordinates: [[-75.7, 45.4], [-75.7, 45.41]] },
    }] };
    const summary = summarize({ spots: [], undrawn: [], places: [], overlays } as Partial<ParkFreeDataset> as ParkFreeDataset);
    expect(summary['km street Ottawa']).toBeCloseTo(1.11, 1);
    expect(summary['km in permit areas']).toBeCloseTo(1.11, 1);
  });
});

describe('what the search shows under a place', () => {
  const at = (name: string, lat: number, lng: number): Place => ({ name, kind: 'landmark', road: 'Main St', lat, lng } as Place);
  const under = (place: Place) => placeSuggestions([place], place.name, near).map(result => result.placeName);

  it('names the city, also right at the river, and none outside both cities', () => {
    expect(under(at('Rideau Hall', 45.4437, -75.6888))).toEqual([expect.stringMatching(/ · Ottawa$/)]);
    expect(under(at('Aylmer Marina', 45.3930, -75.8530))).toEqual([expect.stringMatching(/ · Gatineau$/)]);
    expect(under(at('Chelsea Nature Spa', 45.5010, -75.7850))).toEqual([expect.not.stringMatching(/Ottawa|Gatineau|Unknown/)]);
  });
});
