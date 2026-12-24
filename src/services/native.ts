import { requireOptionalNativeModule } from 'expo';

/**
 * The app's own native code (modules/parkfree-native). It is missing on the web,
 * in tests and in Expo Go, so everything here has an answer without it.
 */
interface ParkFreeNative {
  canScheduleExactAlarms(): boolean;
  openExactAlarmSettings(): void;
}

const native = requireOptionalNativeModule<ParkFreeNative>('ParkFreeNative');

/** False only when Android would hold reminders back to save battery. */
export function canScheduleExactAlarms(): boolean {
  return native?.canScheduleExactAlarms?.() ?? true;
}

export function openExactAlarmSettings(): void {
  native?.openExactAlarmSettings?.();
}
