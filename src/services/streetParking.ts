import type { Coordinate } from '../types';
import { prettyRoad } from './nearestStreet';
import { nearLimit, streetSpotId } from './occupancy';
import { buildStreetRecord } from './parkingRecord';
import type { StreetVerdict } from './parkingRules';
import type { NewParking } from './sessionManager';

interface StreetParking {
  /** The street as the driver saw it: map line, or scanned sign */
  info: Record<string, unknown> & { kind: string; city: string };
  verdict: StreetVerdict;
  /** The point on the street */
  at: { lat: number; lng: number };
  /** The phone's own position, when it is next to the car */
  phone: { coordinate: Coordinate; accuracyMeters: number | null } | null;
  dataAsOf: string;
}

/** What to save when someone parks on a street. */
export function streetParking({ info, verdict, at, phone, dataAsOf }: StreetParking, now: Date): NewParking {
  const road = prettyRoad(info.road);
  return {
    // Everyone can see this id, so it is the point on the street and not where the phone is
    spotId: streetSpotId(at.lat, at.lng),
    lat: phone?.coordinate.latitude ?? at.lat,
    lng: phone?.coordinate.longitude ?? at.lng,
    leaveBy: nearLimit(verdict.leaveBy, now),
    spotType: 'street',
    spotCity: info.city,
    label: road && `${road} · ${info.city}`,
    record: buildStreetRecord(info, verdict, {
      positionSource: phone ? 'gps' : 'map',
      accuracyMeters: phone?.accuracyMeters ?? null,
      dataAsOf,
    }, now),
  };
}
