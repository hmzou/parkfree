import { formatDuration } from '../../i18n/time';
import { getLocale } from '../../i18n';
import { closestStreets } from '../nearestStreet';
import type { SignPlate } from './plate';

/**
 * Compares a scanned sign with what the City of Ottawa publishes about the same
 * block: meters, permit areas and 15-minute spots. Neither Ottawa nor Gatineau
 * publishes a list of its signs.
 */
export interface RecordNote {
  /** Whether the City's record says the same as the sign, something else, or more */
  match: 'same' | 'differs' | 'more';
  key: string;
  params?: Record<string, string>;
}

/** The record's lines run along the curb or the middle of the road */
const REACH_METRES = 20;

export function cityRecordNotes(
  overlays: GeoJSON.FeatureCollection,
  at: { lat: number; lng: number },
  road: string | null,
  plates: SignPlate[],
): RecordNote[] {
  const recordFor = (accept: (properties: Record<string, unknown>) => boolean) => closestStreets(
    overlays,
    { latitude: at.lat, longitude: at.lng },
    {
      count: 1,
      maxMeters: REACH_METRES,
      // Next to an intersection the cross street is just as close
      accept: properties => accept(properties) && (!road || !properties.road || properties.road === road),
    },
  )[0]?.properties;

  const notes: RecordNote[] = [];
  const paid = recordFor(({ kind }) => kind === 'paid');
  if (paid) {
    const minutes = Math.round(parseFloat(String(paid.maxStayHours ?? '')) * 60) || null;
    const params: Record<string, string> = minutes ? { limit: formatDuration(minutes) } : {};
    const meter = plates.find(plate => plate.paid);
    if (!meter) notes.push({ match: plates.some(plate => plate.action === 'parking') ? 'differs' : 'more', key: 'scan.record.paidMissing' });
    else if (!minutes) notes.push({ match: 'same', key: 'scan.record.paid' });
    else notes.push(meter.limit === null || meter.limit === minutes
      ? { match: 'same', key: 'scan.record.paidLimit', params }
      : { match: 'differs', key: 'scan.record.paidOther', params });
  }

  const residential = recordFor(({ permit }) => !!permit);
  if (residential) {
    const area = String((getLocale() === 'fr' ? residential.permitFr : null) ?? residential.permit);
    notes.push(plates.some(plate => plate.except.includes('permit'))
      ? { match: 'same', key: 'scan.record.permitSame', params: { area } }
      : { match: 'more', key: 'scan.record.permit', params: { area } });
  }

  if (plates.some(plate => plate.limit === 15 && !plate.paid) && recordFor(({ kind }) => kind === 'free15')) {
    notes.push({ match: 'same', key: 'scan.record.free15' });
  }
  return notes;
}
