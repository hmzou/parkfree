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
  ])('%s is in %s', (_name, lat, lng, city) => {
    expect(detectCity(lat, lng)).toBe(city);
  });

  it('returns Unknown elsewhere', () => {
    expect(detectCity(43.6532, -79.3832)).toBe('Unknown');
  });
});

describe('inRegion', () => {
  it('covers both cities and nothing far away', () => {
    expect(inRegion(45.4215, -75.6972)).toBe(true);
    expect(inRegion(45.4765, -75.7013)).toBe(true);
    // Google's reviewers open the app in California
    expect(inRegion(37.4220, -122.0841)).toBe(false);
  });
});

describe('haversineMeters', () => {
  it('measures a hundredth of a degree of latitude', () => {
    expect(haversineMeters(45.42, -75.7, 45.43, -75.7)).toBeCloseTo(1112, 0);
  });
});
