import { requireOptionalNativeModule } from 'expo';
import type { GreyPicture } from './signs/ink';
import type { Part, PhotoLine } from './signs/sheet';
import type { SignPicture } from './signs/symbol';

/**
 * The app's own native code (modules/parkfree-native). It is missing on the web,
 * in tests and in Expo Go, so everything here has an answer without it.
 */
interface ParkFreeNative {
  /** Android only */
  canScheduleExactAlarms?(): boolean;
  openExactAlarmSettings?(): void;
  readText(photo: string, longSide: number, part: number[] | null): Promise<PhotoLine[]>;
  readPicture(grey: Uint8Array, width: number): Promise<PhotoLine[]>;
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

const numbers = (part: Part | null) => part && [part.x, part.y, ...part.across, ...part.down, part.ratio];

/** The lines of text on a photo or a part of it, read on the phone itself. Null where that isn't possible. */
export async function readText(photo: string, longSide: number, part: Part | null): Promise<PhotoLine[] | null> {
  return native ? native.readText(photo, longSide, numbers(part)) : null;
}

/** The same for a picture the app put together itself */
export async function readPicture({ grey, width }: GreyPicture): Promise<PhotoLine[] | null> {
  return native ? native.readPicture(grey, width) : null;
}

/** Four bytes of size, low byte first, then three for each pixel */
export function unpackPixels(data: Uint8Array): SignPicture {
  return { width: data[0] + data[1] * 256, height: data[2] + data[3] * 256, rgb: data.subarray(4) };
}

/** A small copy of a photo or a part of it as plain pixels, never enlarged. Null where that isn't possible. */
export async function readPixels(photo: string, longSide: number, part: Part | null): Promise<SignPicture | null> {
  return native ? unpackPixels(await native.readPixels(photo, longSide, numbers(part))) : null;
}
