import { BLUE, blobsOf, GREEN, plainMask } from './mask';
import type { SignPicture } from './symbol';

/**
 * The green plate Ottawa hangs below a sign where parking is paid: "PAY AT MACHINE", with a white
 * P$ on a blue disc. Its colours are still there on a photo that's too blurred for its words.
 */
export interface GreenPlate {
  /** The rows it takes up on the picture */
  top: number;
  bottom: number;
  /** The blue disc is there, so it's about paying */
  pays: boolean;
}

/** On a picture of what's below a ring, with the middle of the sign at `center` and the ring's radius `unit`, in pixels. */
export function greenPlate(picture: SignPicture, center: number, unit: number): GreenPlate | null {
  const { width, height, rgb } = picture;
  const mask = plainMask(picture);
  const [left, right] = [Math.max(0, Math.round(center - unit * 1.1)), Math.min(width - 1, Math.round(center + unit * 1.1))];
  const shareOf = (y: number, color: number) => {
    let count = 0;
    for (let x = left; x <= right; x++) if (mask[y * width + x] === color) count++;
    return count / (right - left + 1);
  };
  // The widest gap between two rows of green: a line of letters, or the disc
  let best: [from: number, to: number] = [0, -1];
  let [from, last] = [-1, -1];
  for (let y = 0; y < height; y++) {
    if (shareOf(y, GREEN) + shareOf(y, BLUE) < 0.45) continue;
    if (from < 0 || y - last > unit * 0.25) from = y;
    last = y;
    if (last - from > best[1] - best[0]) best = [from, last];
  }
  const [top, bottom] = best;
  if (bottom - top < unit * 1.5) return null;
  const disc = blobsOf(mask, width, height, BLUE, unit * 0.7).some(blob => {
    const [wide, tall] = [blob.right - blob.left + 1, blob.bottom - blob.top + 1];
    return Math.min(wide, tall) > unit * 0.7 && Math.max(wide, tall) < unit * 1.6 && blob.top > top && (blob.top + blob.bottom) / 2 < bottom + unit * 0.3;
  });
  if (disc) return { top, bottom, pays: true };
  // Leaves and lawns are green too, but not as even as paint, and behind the post instead of in front of it
  let [n, sum, squares, before] = [0, 0, 0, 0];
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      if (mask[y * width + x] !== GREEN) continue;
      if (Math.abs(x - center) < unit * 0.25) before++;
      const i = (y * width + x) * 3;
      const light = rgb[i] * 0.3 + rgb[i + 1] * 0.59 + rgb[i + 2] * 0.11;
      n++;
      sum += light;
      squares += light * light;
    }
  }
  const spread = Math.sqrt(Math.max(0, squares / n - (sum / n) ** 2)) / (sum / n);
  return spread < 0.16 && before > (bottom - top) * unit * 0.5 * 0.4 ? { top, bottom, pays: false } : null;
}
