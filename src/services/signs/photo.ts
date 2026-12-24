import { readPixels, readText } from '../native';
import { Look, readSigns } from './closeUp';
import { CLOSE_UP_SIZE, findSymbols, PICTURE_SIZE } from './symbol';

/** What the phone itself can see on a photo: lines of text, and the symbols of parking signs. */
export function readPhoto(uri: string): Promise<Look> {
  return readSigns(async part => {
    const [lines, picture] = await Promise.all([readText(uri, part), readPixels(uri, part ? CLOSE_UP_SIZE : PICTURE_SIZE, part)]);
    return { lines, symbols: picture ? findSymbols(picture) : [] };
  });
}
