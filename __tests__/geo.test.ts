import { detectCity, haversineMeters, inRegion } from '../src/services/geo';

describe('detectCity', () => {
  it('labels Ottawa and Gatineau', () => {
    expect(detectCity(45.4215, -75.6972)).toBe('Ottawa');
    expect(detectCity(45.4765, -75.7013)).toBe('Gatineau');
  });

  // Downtown Ottawa sits inside a naive Gatineau bounding box, so these guard
  // against labelling by box overlap instead of by river side.
  it.each([
    ['Parliament Hill', 45.4236, -75.7009, 'Ottawa'],
    ['ByWard Market', 45.4289, -75.6920, 'Ottawa'],
    ['Rockcliffe Park', 45.4520, -75.6800, 'Ottawa'],
    ['Orléans', 45.4700, -75.5200, 'Ottawa'],
    ['Kanata', 45.3100, -75.9100, 'Ottawa'],
    ['Aylmer', 45.3960, -75.8450, 'Gatineau'],
    ['Gatineau sector', 45.4900, -75.6500, 'Gatineau'],
    ['Canadian Museum of History', 45.4300, -75.7090, 'Gatineau'],
    // Next to the river, where a rough line puts them on the wrong side
    ['24 Sussex Drive', 45.4445, -75.6936, 'Ottawa'],
    ['Rideau Hall gate', 45.4437, -75.6888, 'Ottawa'],
    ['Westboro Beach', 45.3950, -75.7620, 'Ottawa'],
    ['Lemieux Island', 45.4150, -75.7290, 'Ottawa'],
    ['Victoria Island', 45.4200, -75.7130, 'Ottawa'],
    ['Aylmer marina', 45.3930, -75.8530, 'Gatineau'],
    ['Old Hull', 45.4290, -75.7130, 'Gatineau'],
    // Far from the centres, still inside the two cities
    ['Half Moon Bay', 45.2480, -75.7360, 'Ottawa'],
    ['Manotick', 45.2260, -75.6840, 'Ottawa'],
    ['Osgoode', 45.1480, -75.6000, 'Ottawa'],
    ['Constance Bay', 45.4990, -76.0850, 'Ottawa'],
    ['Buckingham', 45.5870, -75.4180, 'Gatineau'],
  ])('%s is in %s', (_name, lat, lng, city) => {
    expect(detectCity(lat, lng)).toBe(city);
  });

  it.each([
    ['Toronto', 43.6532, -79.3832],
    ['Chelsea', 45.5010, -75.7850],
    ['Rockland', 45.5480, -75.2910],
    ['Kemptville', 45.0170, -75.6430],
  ])('knows that %s is in neither city', (_name, lat, lng) => {
    expect(detectCity(lat, lng)).toBe('Unknown');
  });
});

describe('inRegion', () => {
  it('covers both cities and nothing far away', () => {
    expect(inRegion(45.4215, -75.6972)).toBe(true);
    expect(inRegion(45.4765, -75.7013)).toBe(true);
    // Villages in the south of Ottawa and the north of Gatineau
    expect(inRegion(45.1480, -75.6000)).toBe(true);
    expect(inRegion(45.5870, -75.4180)).toBe(true);
    // Lots of Gatineau Park and of the next towns are on the map too
    expect(inRegion(45.5010, -75.7850)).toBe(true);
    // Ashton Station Road runs along the border, partly just outside it
    expect(inRegion(45.16432, -76.04179)).toBe(true);
    // Close by, but nothing on the map there
    expect(inRegion(45.0170, -75.6430)).toBe(false);
    expect(inRegion(45.1400, -76.1440)).toBe(false);
    // Google's reviewers open the app in California
    expect(inRegion(37.4220, -122.0841)).toBe(false);
  });
});

describe('haversineMeters', () => {
  it('measures a hundredth of a degree of latitude', () => {
    expect(haversineMeters(45.42, -75.7, 45.43, -75.7)).toBeCloseTo(1112, 0);
  });
});
