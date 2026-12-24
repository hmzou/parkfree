import { ParkingSpot } from '../types';

/** How long an untimed session holds a spot before it is treated as free again */
export const UNTIMED_HOLD_MINUTES = 4 * 60;
/** Extra time after the limit before the spot is released */
export const TIMER_GRACE_MINUTES = 15;
/** Upper bound on any hold; firestore.rules enforces the same limit */
export const MAX_HOLD_MINUTES = 24 * 60;

/** Null when the limit is so far off that it can't matter to a car parked now. */
export function nearLimit(leaveBy: Date | null, now: Date): Date | null {
  return leaveBy && leaveBy.getTime() - now.getTime() <= MAX_HOLD_MINUTES * 60_000 ? leaveBy : null;
}

/** When a new session should stop marking its spot as occupied. */
export function computeOccupiedUntil(start: Date, leaveBy: Date | null): Date {
  const holdMs = leaveBy
    ? leaveBy.getTime() - start.getTime() + TIMER_GRACE_MINUTES * 60_000
    : UNTIMED_HOLD_MINUTES * 60_000;
  return new Date(start.getTime() + Math.min(holdMs, MAX_HOLD_MINUTES * 60_000));
}

/**
 * True while the spot is held. Spots written before occupiedUntil existed fall
 * back to occupiedSince + the untimed hold, so abandoned sessions expire.
 */
export function isOccupiedNow(
  spot: Pick<ParkingSpot, 'occupied' | 'occupiedSince' | 'occupiedUntil'>,
  now: Date = new Date(),
): boolean {
  if (!spot.occupied) return false;
  if (spot.occupiedUntil) return spot.occupiedUntil.getTime() > now.getTime();
  if (spot.occupiedSince) {
    return spot.occupiedSince.getTime() + UNTIMED_HOLD_MINUTES * 60_000 > now.getTime();
  }
  return false;
}

/**
 * Public id of a street spot. It is also its position (see takenStreetSpots in
 * useSpots.ts), so pass a point on the street line, not the phone's exact fix.
 */
export function streetSpotId(lat: number, lng: number): string {
  return `street_${lat.toFixed(5)}_${lng.toFixed(5)}`;
}
