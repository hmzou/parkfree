import type { Blob } from './mask';

export type Vector = [x: number, y: number];

/**
 * A ring on a sign is a circle, but on a photo from below or from the side it's
 * an ellipse, often a slanted one. Finding that ellipse tells how the whole sign
 * lies on the photo, so its words can be turned to face us.
 */
export interface Plane {
  /** The middle of the ring */
  x: number;
  y: number;
  /** From the middle to its edge, along the sign's lines of text and down the sign */
  across: Vector;
  down: Vector;
}

/** Where a point of the sign is on the picture, in rings: 1 is the ring's edge. */
export function pointOn({ x, y, across, down }: Plane, u: number, v: number): Vector {
  return [x + u * across[0] + v * down[0], y + u * across[1] + v * down[1]];
}

/** The same place, with the sign's right and down turned by an angle on the sign itself. */
export function turnedBy({ x, y, across, down }: Plane, angle: number): Plane {
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  return {
    x,
    y,
    across: [across[0] * cos + down[0] * sin, across[1] * cos + down[1] * sin],
    down: [down[0] * cos - across[0] * sin, down[1] * cos - across[1] * sin],
  };
}

/** The outline around all its pixels, without the dents where dirt or a sticker hides a piece. */
function outline({ top, from, to }: Blob): Vector[] {
  const points = from.flatMap((left, i): Vector[] => {
    if (to[i] < left) return [];
    return to[i] > left ? [[left, top + i], [to[i], top + i]] : [[left, top + i]];
  });
  const half = (list: Vector[]) => {
    const kept: Vector[] = [];
    for (const point of list) {
      while (kept.length > 1) {
        const [a, b] = [kept[kept.length - 2], kept[kept.length - 1]];
        if ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]) > 0) break;
        kept.pop();
      }
      kept.push(point);
    }
    return kept.slice(0, -1);
  };
  return [...half(points), ...half(points.reverse())];
}

/** The ellipse that covers a group of pixels: same middle, same spread. */
function ellipseOf(blob: Blob): Plane | null {
  const corners = outline(blob);
  let [area, x, y, xx, yy, xy] = [0, 0, 0, 0, 0, 0];
  corners.forEach(([x1, y1], i) => {
    const [x2, y2] = corners[(i + 1) % corners.length];
    const cross = x1 * y2 - x2 * y1;
    area += cross / 2;
    x += ((x1 + x2) * cross) / 6;
    y += ((y1 + y2) * cross) / 6;
    xx += ((x1 * x1 + x1 * x2 + x2 * x2) * cross) / 12;
    yy += ((y1 * y1 + y1 * y2 + y2 * y2) * cross) / 12;
    xy += ((x1 * y2 + 2 * x1 * y1 + 2 * x2 * y2 + x2 * y1) * cross) / 24;
  });
  if (Math.abs(area) < 1) return null;
  [x, y, xx, yy, xy] = [x / area, y / area, xx / area, yy / area, xy / area];
  [xx, yy, xy] = [xx - x * x, yy - y * y, xy - x * y];
  // Twice the square root of the spread is the way from the middle to the edge
  const root = Math.sqrt(Math.max(0, xx * yy - xy * xy));
  const scale = 2 / Math.sqrt(xx + yy + 2 * root);
  // The outline runs through the middle of the pixels at the edge
  return {
    x, y, across: [(xx + root) * scale + 0.5, xy * scale], down: [xy * scale, (yy + root) * scale + 0.5],
  };
}

const DIRECTIONS = 48;

/** Moves the edge of the ellipse to where the ring's colour ends. */
function fitted(plane: Plane, isColor: (x: number, y: number) => boolean): Plane {
  let [middle, across, down, stretch, slant] = [0, 0, 0, 0, 0];
  for (let i = 0; i < DIRECTIONS; i++) {
    const angle = (2 * Math.PI * i) / DIRECTIONS;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    for (let radius = 1.2; radius >= 0.8; radius -= 0.02) {
      if (!isColor(...pointOn(plane, radius * cos, radius * sin))) continue;
      const off = (radius - 1) / DIRECTIONS;
      middle += off;
      across += 2 * off * cos;
      down += 2 * off * sin;
      stretch += 2 * off * Math.cos(2 * angle);
      slant += 2 * off * Math.sin(2 * angle);
      break;
    }
  }
  const [x, y] = pointOn(plane, across, down);
  const mix = (a: number, b: number): Vector => [a * plane.across[0] + b * plane.down[0], a * plane.across[1] + b * plane.down[1]];
  return { x, y, across: mix(1 + middle + stretch, slant), down: mix(slant, 1 + middle - stretch) };
}

/** How a ring lies on the picture, still without knowing which way up. Null for what can't be one. */
export function planeOf(blob: Blob, isColor: (x: number, y: number) => boolean): Plane | null {
  let plane = ellipseOf(blob);
  if (!plane) return null;
  // A wooden post or a brick wall right behind the sign can be as red as the ring
  const isRing = (x: number, y: number) => {
    const row = Math.round(y) - blob.top;
    return x >= blob.from[row] - 0.5 && x <= blob.to[row] + 0.5 && isColor(x, y);
  };
  for (let i = 0; i < 3; i++) plane = fitted(plane, isRing);
  const [[a, c], [b, d]] = [plane.across, plane.down];
  // The long and the short way across. A sign seen flatter than this can't be read
  const [sum, area] = [a * a + b * b + c * c + d * d, Math.abs(a * d - b * c)];
  const long = Math.sqrt((sum + Math.sqrt(Math.max(0, sum * sum - 4 * area * area))) / 2);
  return area > 0 && area / long / long > 0.36 ? plane : null;
}

/** Share of a circle around the middle that has the colour. */
export function circleShare(isColor: (u: number, v: number) => boolean, radius: number): number {
  let found = 0;
  for (let i = 0; i < DIRECTIONS; i++) {
    const angle = (2 * Math.PI * i) / DIRECTIONS;
    if (isColor(radius * Math.cos(angle), radius * Math.sin(angle))) found++;
  }
  return found / DIRECTIONS;
}

/** Share of directions in which the edge of the ring is there. */
export function ringShare(isColor: (u: number, v: number) => boolean): number {
  let found = 0;
  for (let i = 0; i < DIRECTIONS; i++) {
    const angle = (2 * Math.PI * i) / DIRECTIONS;
    for (let radius = 0.98; radius >= 0.74; radius -= 0.04) {
      if (isColor(radius * Math.cos(angle), radius * Math.sin(angle))) {
        found++;
        break;
      }
    }
  }
  return found / DIRECTIONS;
}
