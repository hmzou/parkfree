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
  isTestDevice(): boolean;
  readText(photo: string, longSide: number, part: number[] | null): Promise<PhotoLine[]>;
  readPicture(grey: Uint8Array, width: number): Promise<PhotoLine[]>;
  readPixels(photo: string, longSide: number, part: number[] | null): Promise<Uint8Array>;
  cutOut(photo: string, longSide: number, part: number[], light: number): Promise<string>;
}

const native = requireOptionalNativeModule<ParkFreeNative>('ParkFreeNative');

/** False only when Android would hold reminders back to save battery. */
export function canScheduleExactAlarms(): boolean {
  return native?.canScheduleExactAlarms?.() ?? true;
}

export function openExactAlarmSettings(): void {
  native?.openExactAlarmSettings?.();
}

/** A simulator, or one of the phones on which Google tries out every new version */
export function isTestDevice(): boolean {
  return native?.isTestDevice?.() ?? false;
}

const toNumbers = ({ x, y, across, down, ratio }: Part) => [x, y, ...across, ...down, ratio];
const numbers = (part: Part | null) => part && toNumbers(part);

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

/** A part of a photo as a picture to show, `light` times as light. Null where that isn't possible. */
export async function cutOut(photo: string, longSide: number, part: Part, light: number): Promise<string | null> {
  return native ? native.cutOut(photo, longSide, toNumbers(part), light) : null;
}
