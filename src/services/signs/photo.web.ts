import { Look, readSigns } from './closeUp';
import { CLOSE_UP_SIZE, findSymbols, PICTURE_SIZE } from './symbol';

/** Browsers can look at the colours of a photo, but have no text reader. */
export async function readPhoto(uri: string): Promise<Look> {
  const image = new Image();
  image.src = uri;
  await image.decode();
  return readSigns(async part => {
    const { x, y, width: across, height: down } = part ?? { x: 0, y: 0, width: 1, height: 1 };
    const [fullWidth, fullHeight] = [across * image.naturalWidth, down * image.naturalHeight];
    const scale = Math.min(1, (part ? CLOSE_UP_SIZE : PICTURE_SIZE) / Math.max(fullWidth, fullHeight));
    const width = Math.max(1, Math.round(fullWidth * scale));
    const height = Math.max(1, Math.round(fullHeight * scale));
    const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d');
    if (!context) return { lines: null, symbols: [] };
    context.drawImage(image, x * image.naturalWidth, y * image.naturalHeight, fullWidth, fullHeight, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    const rgb = new Uint8Array(width * height * 3);
    for (let from = 0, to = 0; from < data.length; from += 4) {
      rgb[to++] = data[from];
      rgb[to++] = data[from + 1];
      rgb[to++] = data[from + 2];
    }
    return { lines: null, symbols: findSymbols({ width, height, rgb }) };
  });
}
