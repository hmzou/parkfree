import { Look, readSigns } from './closeUp';
import type { Part } from './sheet';
import { CutOut, cutOutOf } from './view';

const WHOLE: Part = { x: 0, y: 0, across: [1, 0], down: [0, 1], ratio: 0 };

/** Browsers can look at the colours of a photo, but have no text reader. */
export async function readPhoto(uri: string): Promise<Look & { cutOut: CutOut | null }> {
  const image = new Image();
  image.src = uri;
  await image.decode();
  const { naturalWidth, naturalHeight } = image;

  const draw = (size: number, part: Part | null): CanvasRenderingContext2D | null => {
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
    return context;
  };

  const look = await readSigns({
    text: async () => null,
    drawn: async () => null,
    pixels: async (size, part) => {
      const context = draw(size, part);
      if (!context) return null;
      const { width, height } = context.canvas;
      const { data } = context.getImageData(0, 0, width, height);
      const rgb = new Uint8Array(width * height * 3);
      for (let from = 0, to = 0; from < data.length; from += 4) {
        rgb[to++] = data[from];
        rgb[to++] = data[from + 1];
        rgb[to++] = data[from + 2];
      }
      return { width, height, rgb };
    },
  });
  const cutOut = await cutOutOf(look.view, async (size, part, light) => {
    const context = draw(size, part);
    if (!context) return null;
    const { width, height } = context.canvas;
    const picture = context.getImageData(0, 0, width, height);
    for (let at = 0; at < picture.data.length; at++) if (at % 4 < 3) picture.data[at] *= light;
    context.putImageData(picture, 0, 0);
    return context.canvas.toDataURL('image/jpeg', 0.85);
  });
  return { ...look, cutOut };
}
