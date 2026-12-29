/** Flat-earth geometry helpers for the dataset build, accurate at street scale. */

export function metresBetween(a: number[], b: number[]): number {
  const dx = (a[0] - b[0]) * 111_320 * Math.cos((a[1] * Math.PI) / 180);
  const dy = (a[1] - b[1]) * 110_540;
  return Math.hypot(dx, dy);
}

export function pointToSegmentMetres(p: number[], a: number[], b: number[]): number {
  const kx = 111_320 * Math.cos((p[1] * Math.PI) / 180);
  const ky = 110_540;
  const ax = (a[0] - p[0]) * kx, ay = (a[1] - p[1]) * ky;
  const bx = (b[0] - p[0]) * kx, by = (b[1] - p[1]) * ky;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

export function lineParts(geometry: GeoJSON.Geometry | null | undefined): number[][][] {
  if (geometry?.type === 'LineString') return [geometry.coordinates];
  if (geometry?.type === 'MultiLineString') return geometry.coordinates;
  return [];
}

export function toLineGeometry(lines: number[][][]): GeoJSON.Geometry {
  return lines.length === 1
    ? { type: 'LineString', coordinates: lines[0] }
    : { type: 'MultiLineString', coordinates: lines };
}

const SAMPLE_EVERY_METRES = 10;

export function samplePoints(line: number[][]): number[][] {
  const out: number[][] = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const steps = Math.max(1, Math.ceil(metresBetween(a, b) / SAMPLE_EVERY_METRES));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  if (line.length) out.push(line[line.length - 1]);
  return out;
}

const GRID_DEG = 0.001; // ~110 m cells

function cellKey(p: number[]): string {
  return `${Math.floor(p[0] / GRID_DEG)}:${Math.floor(p[1] / GRID_DEG)}`;
}

export type NearestSource = (p: number[], metres: number) => GeoJSON.Feature | null;

/** Grid index of line segments: which source feature, if any, is within `metres` of a point? */
export function segmentIndex(features: GeoJSON.Feature[]): NearestSource {
  const grid = new Map<string, [number[], number[], GeoJSON.Feature][]>();
  for (const f of features) {
    for (const line of lineParts(f.geometry)) {
      for (let i = 1; i < line.length; i++) {
        const seg: [number[], number[], GeoJSON.Feature] = [line[i - 1], line[i], f];
        // Long segments cross cells their endpoints don't touch
        for (const key of new Set(samplePoints([seg[0], seg[1]]).map(cellKey))) {
          const list = grid.get(key) ?? [];
          list.push(seg);
          grid.set(key, list);
        }
      }
    }
  }
  return (p, metres) => {
    const cx = Math.floor(p[0] / GRID_DEG), cy = Math.floor(p[1] / GRID_DEG);
    const reachX = Math.ceil(metres / (GRID_DEG * 111_320 * Math.cos((p[1] * Math.PI) / 180)));
    const reachY = Math.ceil(metres / (GRID_DEG * 110_540));
    let best: GeoJSON.Feature | null = null;
    let bestDistance = metres;
    for (let dx = -reachX; dx <= reachX; dx++) {
      for (let dy = -reachY; dy <= reachY; dy++) {
        for (const [a, b, feature] of grid.get(`${cx + dx}:${cy + dy}`) ?? []) {
          const d = pointToSegmentMetres(p, a, b);
          if (d < bestDistance) { best = feature; bestDistance = d; }
        }
      }
    }
    return best;
  };
}

/** Share (0..1) of a feature's length lying within `metres` of any source feature. */
export function coveredShare(feature: GeoJSON.Feature, near: NearestSource, metres: number): number {
  const samples = lineParts(feature.geometry).flatMap(samplePoints);
  if (samples.length === 0) return 0;
  return samples.filter(p => near(p, metres) !== null).length / samples.length;
}

/** The source feature covering most of `feature`, when it covers at least `share` of it. */
export function coveringSource(
  feature: GeoJSON.Feature,
  near: NearestSource,
  metres: number,
  share: number,
): GeoJSON.Feature | null {
  const samples = lineParts(feature.geometry).flatMap(samplePoints);
  const hits = new Map<GeoJSON.Feature, number>();
  let covered = 0;
  for (const p of samples) {
    const source = near(p, metres);
    if (!source) continue;
    covered += 1;
    hits.set(source, (hits.get(source) ?? 0) + 1);
  }
  if (samples.length === 0 || covered / samples.length < share) return null;
  return [...hits].sort((a, b) => b[1] - a[1])[0][0];
}

const SIMPLIFY_METRES = 3;

/** Douglas–Peucker: drop points within `tolerance` metres of the simplified line. */
export function simplify(line: number[][], tolerance = SIMPLIFY_METRES): number[][] {
  if (line.length <= 2) return line;
  let maxD = 0, index = 0;
  for (let i = 1; i < line.length - 1; i++) {
    const d = pointToSegmentMetres(line[i], line[0], line[line.length - 1]);
    if (d > maxD) { maxD = d; index = i; }
  }
  if (maxD <= tolerance) return [line[0], line[line.length - 1]];
  const left = simplify(line.slice(0, index + 1), tolerance);
  return [...left.slice(0, -1), ...simplify(line.slice(index), tolerance)];
}

/** Round to ~1 m, drop repeated points and simplify to keep the bundled file small. */
export function compactLine(line: number[][]): number[][] {
  const out: number[][] = [];
  for (const [lng, lat] of line) {
    const p = [Number(lng.toFixed(5)), Number(lat.toFixed(5))];
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  return simplify(out);
}
