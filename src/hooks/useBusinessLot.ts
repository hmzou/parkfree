import { useEffect, useState } from 'react';
import { BusinessParkingRecord, getBusinessParking, subscribeToLotOccupancy } from '../services/businessParking';
import type { GeocodingResult } from '../services/geocoding';

export interface BusinessLot extends BusinessParkingRecord {
  /** ParkFree users parked there now; null until the first count */
  activeCount: number | null;
}

/** The searched business's own lot, for the few that share their capacity with ParkFree. */
export function useBusinessLot(search: GeocodingResult | null): BusinessLot | null {
  const [found, setFound] = useState<{ search: GeocodingResult; lot: BusinessLot } | null>(null);

  useEffect(() => {
    if (!search?.isBusiness) return;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    getBusinessParking(search.shortName)
      .then(record => {
        if (cancelled || !record) return;
        const show = (activeCount: number | null) => setFound({ search, lot: { ...record, activeCount } });
        show(null);
        unsubscribe = subscribeToLotOccupancy(record.spotId, show);
      })
      .catch(err => console.warn('Business parking unavailable:', err));
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [search]);

  // The previous search's lot says nothing about this one
  return found?.search === search ? found?.lot ?? null : null;
}
