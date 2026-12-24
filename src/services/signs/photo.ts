import { readPixels, readText } from '../native';
import type { SignLine } from './post';
import { PICTURE_SIZE, SignPicture } from './symbol';

export interface PhotoReading {
  /** Null when this device can't read text on a photo */
  lines: SignLine[] | null;
  picture: SignPicture | null;
}

/** What the phone itself can see on a photo: lines of text, and its colours. */
export async function readPhoto(uri: string): Promise<PhotoReading> {
  const [lines, picture] = await Promise.all([readText(uri), readPixels(uri, PICTURE_SIZE)]);
  return { lines, picture };
}
