import { useEffect, useSyncExternalStore } from 'react';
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
