import { Look, readSigns } from './closeUp';
import type { Part } from './sheet';
import type { SignPicture } from './symbol';

const WHOLE: Part = { x: 0, y: 0, across: [1, 0], down: [0, 1], ratio: 0 };

/** Browsers can look at the colours of a photo, but have no text reader. */
export async function readPhoto(uri: string): Promise<Look> {
  const image = new Image();
  image.src = uri;
  await image.decode();
  const { naturalWidth, naturalHeight } = image;

  const pixels = async (size: number, part: Part | null): Promise<SignPicture | null> => {
    const { x, y, across, down, ratio } = part ?? { ...WHOLE, ratio: naturalHeight / naturalWidth };
    const [ax, ay, dx, dy] = [across[0] * naturalWidth, across[1] * naturalHeight, down[0] * naturalWidth, down[1] * naturalHeight];
    const wide = Math.min(size / Math.max(1, ratio), Math.hypot(ax, ay), Math.hypot(dx, dy) / ratio);
    const [width, height] = [Math.max(1, Math.round(wide)), Math.max(1, Math.round(wide * ratio))];
    const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d');
    const flat = ax * dy - ay * dx;
    if (!context || flat === 0) return null;
    // From the photo to the part, which is what a canvas wants to know
    const [left, top] = [x * naturalWidth, y * naturalHeight];
    context.imageSmoothingQuality = 'high';
    context.setTransform(
      (dy / flat) * width, (-ay / flat) * height, (-dx / flat) * width, (ax / flat) * height,
      ((dx * top - dy * left) / flat) * width, ((ay * left - ax * top) / flat) * height,
    );
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, width, height);
    const rgb = new Uint8Array(width * height * 3);
    for (let from = 0, to = 0; from < data.length; from += 4) {
      rgb[to++] = data[from];
      rgb[to++] = data[from + 1];
      rgb[to++] = data[from + 2];
    }
    return { width, height, rgb };
  };
  return readSigns({ text: async () => null, pixels, drawn: async () => null });
}
