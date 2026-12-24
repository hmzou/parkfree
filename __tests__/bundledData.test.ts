import { summarize } from '../scripts/lib/guard';
import { currentDataset } from '../src/services/dataset';
import { inRegion } from '../src/services/geo';
import { streetVerdict, StreetProps } from '../src/services/parkingRules';

/** What ships with the app. The weekly refresh runs this before it publishes a new file. */
describe('the bundled map data', () => {
  const dataset = currentDataset();
  const streets = dataset.overlays.features.filter(({ properties }) => properties?.kind !== 'banAlternate');

  it('has both cities in full', () => {
    const summary = summarize(dataset);
    const atLeast: Record<string, number> = {
      'spots in Ottawa': 3000, 'spots in Gatineau': 700,
      'km street default Ottawa': 1800, 'km street default Gatineau': 600,
      'km street osm Ottawa': 150, 'km noParking osm Ottawa': 150,
      'km paid': 15, 'km with meter hours': 15, 'km in permit areas': 40,
      'places: landmark': 100, 'places: food': 1000,
    };
    const short = Object.entries(atLeast).filter(([name, amount]) => !((summary[name] ?? 0) >= amount));
    expect(short.map(([name]) => `${name}: ${summary[name] ?? 0}`)).toEqual([]);
  });

  it('stays small enough for a phone to keep', () => {
    expect(JSON.stringify(require('../assets/data/parkfree-data.json')).length).toBeLessThan(1_900_000);
  });

  it('only has points in the region', () => {
    for (const { lat, lng } of [...dataset.spots, ...dataset.places]) {
      if (!inRegion(lat, lng)) throw new Error(`${lat}, ${lng} is outside`);
    }
  });

  it('gives an answer for every street line', () => {
    const now = new Date(2026, 5, 10, 10, 0);
    const rules = new Map(streets.map(({ properties }) => [JSON.stringify({ ...properties, road: 0, from: 0, to: 0 }), properties]));
    for (const properties of rules.values()) {
      // Meters and 15-minute spots are published by Ottawa only
      const city = properties?.city ?? (/^(paid|free15)$/.test(properties?.kind) ? 'Ottawa' : null);
      expect(['Ottawa', 'Gatineau']).toContain(city);
      if (properties?.kind !== 'unknown') expect(streetVerdict(properties as StreetProps, now).level).toBeTruthy();
    }
  });

  it('never calls a ramp, a highway or a bridge free', () => {
    const free = streets.filter(({ properties }) => (
      properties?.kind === 'street' && /\b(ramp|bretelle|autoroute|Hwy|transitway)\b|^pont /i.test(String(properties.road ?? ''))
    ));
    expect(free.map(({ properties }) => properties?.road)).toEqual([]);
  });
});
