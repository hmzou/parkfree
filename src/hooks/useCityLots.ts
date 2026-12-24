import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { CITY_LOTS_TTL_MS, CityLot, fetchCityLots } from '../services/cityLots';

/** Municipal lots with their live free-space counts, re-read while the app is in front. */
export function useCityLots(): CityLot[] {
  const [lots, setLots] = useState<CityLot[]>([]);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetchCityLots()
        .then(next => { if (!cancelled) setLots(next); })
        .catch(err => {
          console.warn('City lots unavailable:', err);
          // The lots don't move; only their counts go stale
          if (!cancelled) setLots(old => (old.some(lot => lot.freeSpaces !== null)
            ? old.map(lot => ({ ...lot, freeSpaces: null })) : old));
        });
    };
    load();
    const timer = setInterval(load, CITY_LOTS_TTL_MS);
    const appState = AppState.addEventListener('change', state => { if (state === 'active') load(); });
    return () => {
      cancelled = true;
      clearInterval(timer);
      appState.remove();
    };
  }, []);

  return lots;
}
