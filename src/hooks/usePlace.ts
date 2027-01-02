import { useCallback, useState } from 'react';
import type { Coordinate } from '../types';
import { DEFAULT_CENTER } from '../components/mapTypes';
import type { FeedbackPlace } from '../services/feedback';
import { haversineMeters, inRegion } from '../services/geo';
import { readPosition } from '../services/position';
import { snapToStreet } from '../services/signs/placement';
import { useEveryStreet } from './useDataset';

/** The map comes to rest where it opened, too: that is no move */
const NOT_MOVED_M = 3;

/** The place a message is about: where the phone is, until the driver moves the pin. */
export function usePlace(start: FeedbackPlace | null) {
  const streets = useEveryStreet();
  const [place, setPlace] = useState(start);
  const [state, setState] = useState<'closed' | 'locating' | 'open'>(start ? 'open' : 'closed');

  const pointAt = useCallback((lat: number, lng: number, accuracyMeters: number | null): FeedbackPlace => (
    { lat, lng, accuracyMeters, road: snapToStreet(streets, { lat, lng })?.road ?? null }
  ), [streets]);

  /** Without a position the map opens downtown, and there is no place until the driver moves it. */
  const locate = async () => {
    setState('locating');
    const phone = await readPosition();
    if (phone && inRegion(phone.lat, phone.lng)) setPlace(pointAt(phone.lat, phone.lng, phone.accuracyMeters));
    setState('open');
  };

  const move = useCallback(({ latitude, longitude }: Coordinate) => setPlace(from => {
    const [lat, lng] = from ? [from.lat, from.lng] : [DEFAULT_CENTER.latitude, DEFAULT_CENTER.longitude];
    return haversineMeters(lat, lng, latitude, longitude) < NOT_MOVED_M ? from : pointAt(latitude, longitude, null);
  }), [pointAt]);

  const reset = () => {
    setPlace(start);
    setState(start ? 'open' : 'closed');
  };

  return { place, state, locate, move, reset };
}
