import type { PhotoReading } from './photo';
import { PICTURE_SIZE } from './symbol';

/** Browsers can look at the colours of a photo, but have no text reader. */
export async function readPhoto(uri: string): Promise<PhotoReading> {
  const image = new Image();
  image.src = uri;
  await image.decode();
  const scale = Math.min(1, PICTURE_SIZE / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.round(image.naturalWidth * scale);
  const height = Math.round(image.naturalHeight * scale);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  if (!context) return { lines: null, picture: null };
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const rgb = new Uint8Array(width * height * 3);
  for (let from = 0, to = 0; from < data.length; from += 4) {
    rgb[to++] = data[from];
    rgb[to++] = data[from + 1];
    rgb[to++] = data[from + 2];
  }
  return { lines: null, picture: { width, height, rgb } };
}
