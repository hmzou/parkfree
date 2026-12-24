/** Street lines for tests, placed in metres east and north of a corner in Ottawa. */
const ORIGIN = [-75.7, 45.4];

export const at = (east: number, north: number): number[] => [
  ORIGIN[0] + east / (111_320 * Math.cos((ORIGIN[1] * Math.PI) / 180)),
  ORIGIN[1] + north / 110_540,
];

type Metres = [east: number, north: number];

export function street(properties: Record<string, unknown>, ...points: Metres[]): GeoJSON.Feature {
  return {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: points.map(([east, north]) => at(east, north)) },
    properties,
  };
}
