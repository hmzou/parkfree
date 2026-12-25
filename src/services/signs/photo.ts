import { readPicture, readPixels, readText } from '../native';
import { Look, readSigns } from './closeUp';

/** What the phone itself can see on a photo: lines of text, and the symbols of parking signs. */
export function readPhoto(uri: string): Promise<Look> {
  return readSigns({
    text: (size, part) => readText(uri, size, part),
    pixels: (size, part) => readPixels(uri, size, part),
    drawn: readPicture,
  });
}
