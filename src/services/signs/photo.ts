import { cutOut, readPicture, readPixels, readText } from '../native';
import { Look, readSigns } from './closeUp';
import { CutOut, cutOutOf } from './view';

/** What the phone itself can see on a photo: lines of text, and the symbols of parking signs. */
export async function readPhoto(uri: string): Promise<Look & { cutOut: CutOut | null }> {
  const look = await readSigns({
    text: (size, part) => readText(uri, size, part),
    pixels: (size, part) => readPixels(uri, size, part),
    drawn: readPicture,
  });
  return { ...look, cutOut: await cutOutOf(look.view, (size, part, light) => cutOut(uri, size, part, light)) };
}
