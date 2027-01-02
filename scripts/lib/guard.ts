/** Compares a new map with the one before, so a source that suddenly answers half can't empty the app. */
import type { ParkFreeDataset } from '../../src/services/dataset';
import { lineParts, metresBetween } from './geometry';

export type Summary = Record<string, number>;

/** Kilometres of street per kind and city, and counts of everything else. */
export function summarize({ spots, overlays, undrawn, places }: ParkFreeDataset): Summary {
  const summary: Summary = {};
  const add = (name: string, amount: number) => { summary[name] = (summary[name] ?? 0) + amount; };
  for (const spot of spots) add(`spots in ${spot.city}`, 1);
  for (const place of places) add(`places: ${place.kind}`, 1);
  for (const { geometry, properties } of [...overlays.features, ...undrawn]) {
    const { kind, basis, city, meter, permit, banExempt } = properties ?? {};
    const km = lineParts(geometry).reduce(
      (sum, line) => line.reduce((length, p, i) => length + (i > 0 ? metresBetween(line[i - 1], p) : 0), sum), 0,
    ) / 1000;
    if (km === 0) {
      add(`points: ${kind}`, 1);
      continue;
    }
    add(['km', kind, basis, city].filter(Boolean).join(' '), km);
    if (meter) add('km with meter hours', km);
    if (permit) add('km in permit areas', km);
    if (banExempt) add('km open during winter bans', km);
  }
  return summary;
}

const TOLERATED_DROP = 0.2;
/** Small counts move by more than a fifth on their own */
const TOO_SMALL = 5;

export function bigDrops(before: Summary, after: Summary): string[] {
  return Object.entries(before)
    .filter(([name, amount]) => amount >= TOO_SMALL && (after[name] ?? 0) < amount * (1 - TOLERATED_DROP))
    .map(([name, amount]) => `${name}: ${amount.toFixed(0)} → ${(after[name] ?? 0).toFixed(0)}`);
}
