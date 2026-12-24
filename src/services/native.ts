import { requireOptionalNativeModule } from 'expo';
import type { SignLine } from './signs/post';
import type { SignPicture } from './signs/symbol';

/**
 * The app's own native code (modules/parkfree-native). It is missing on the web,
 * in tests and in Expo Go, so everything here has an answer without it.
 */
interface ParkFreeNative {
  /** Android only */
  canScheduleExactAlarms?(): boolean;
  openExactAlarmSettings?(): void;
  readText(photo: string): Promise<SignLine[]>;
  readPixels(photo: string, longSide: number): Promise<Uint8Array>;
}

const native = requireOptionalNativeModule<ParkFreeNative>('ParkFreeNative');

/** False only when Android would hold reminders back to save battery. */
export function canScheduleExactAlarms(): boolean {
  return native?.canScheduleExactAlarms?.() ?? true;
}

export function openExactAlarmSettings(): void {
  native?.openExactAlarmSettings?.();
}

/** The lines of text on a photo, read on the phone itself. Null where that isn't possible. */
export async function readText(photo: string): Promise<SignLine[] | null> {
  return native ? native.readText(photo) : null;
}

/** Four bytes of size, low byte first, then three for each pixel */
export function unpackPixels(data: Uint8Array): SignPicture {
  return { width: data[0] + data[1] * 256, height: data[2] + data[3] * 256, rgb: data.subarray(4) };
}

/** A small copy of a photo as plain pixels. Null where that isn't possible. */
export async function readPixels(photo: string, longSide: number): Promise<SignPicture | null> {
  return native ? unpackPixels(await native.readPixels(photo, longSide)) : null;
}
