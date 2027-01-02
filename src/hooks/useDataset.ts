import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { currentDataset, loadDataset, onDatasetChange, ParkFreeDataset, refreshDataset } from '../services/dataset';

let started = false;

/** The newest map data on this phone. A newer copy is fetched once per launch at most. */
export function useDataset(): ParkFreeDataset {
  useEffect(() => {
    if (started) return;
    started = true;
    loadDataset()
      .then(refreshDataset)
      .catch(err => console.warn('Dataset update failed:', err));
  }, []);
  return useSyncExternalStore(onDatasetChange, currentDataset, currentDataset);
}

/** Every street, also where the map draws nothing: tells where something is, not what counts there. */
export function useEveryStreet(): GeoJSON.FeatureCollection {
  const { overlays, undrawn } = useDataset();
  return useMemo(() => ({ ...overlays, features: [...overlays.features, ...undrawn] }), [overlays, undrawn]);
}
