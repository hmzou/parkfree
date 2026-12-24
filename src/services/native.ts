import { requireOptionalNativeModule } from 'expo';
import type { SignLine } from './signs/post';
import type { Box, SignPicture } from './signs/symbol';

/**
 * The app's own native code (modules/parkfree-native). It is missing on the web,
 * in tests and in Expo Go, so everything here has an answer without it.
 */
interface ParkFreeNative {
  /** Android only */
  canScheduleExactAlarms?(): boolean;
  openExactAlarmSettings?(): void;
  /** A part is given as its x, y, width and height, as shares of the photo's */
  readText(photo: string, part: number[] | null): Promise<SignLine[]>;
  readPixels(photo: string, longSide: number, part: number[] | null): Promise<Uint8Array>;
}

const native = requireOptionalNativeModule<ParkFreeNative>('ParkFreeNative');

/** False only when Android would hold reminders back to save battery. */
export function canScheduleExactAlarms(): boolean {
  return native?.canScheduleExactAlarms?.() ?? true;
}

export function openExactAlarmSettings(): void {
  native?.openExactAlarmSettings?.();
}

const corners = (part: Box | null) => part && [part.x, part.y, part.width, part.height];

/** The lines of text on a photo or a part of it, read on the phone itself. Null where that isn't possible. */
export async function readText(photo: string, part: Box | null): Promise<SignLine[] | null> {
  return native ? native.readText(photo, corners(part)) : null;
}

/** Four bytes of size, low byte first, then three for each pixel */
export function unpackPixels(data: Uint8Array): SignPicture {
  return { width: data[0] + data[1] * 256, height: data[2] + data[3] * 256, rgb: data.subarray(4) };
}

/** A small copy of a photo or a part of it as plain pixels, never enlarged. Null where that isn't possible. */
export async function readPixels(photo: string, longSide: number, part: Box | null): Promise<SignPicture | null> {
  return native ? unpackPixels(await native.readPixels(photo, longSide, corners(part))) : null;
}
