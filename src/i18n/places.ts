import { t } from './index';
import type { ParkingSession } from '../types';

/** "Parking lot", "Street parking"… */
export function spotTypeName(type: string | null | undefined): string {
  return t(`spot.${type === 'garage' || type === 'lot' ? type : 'street'}`);
}

/** Null where the city isn't known, such as a lot in Chelsea. */
export function cityName(city: string | null | undefined): string | null {
  return city && city !== 'Unknown' ? city : null;
}

/** Where a car is parked: the street's name, or "Parking lot · Gatineau". */
export function sessionPlace(session: Pick<ParkingSession, 'label' | 'spotType' | 'spotCity'>): string {
  return session.label || [spotTypeName(session.spotType), cityName(session.spotCity)].filter(Boolean).join(' · ');
}
