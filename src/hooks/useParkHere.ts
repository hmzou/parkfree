import { parkedMessage } from '../components/parkedMessage';
import { useSessionContext } from '../contexts/SessionContext';
import { useToast } from '../contexts/ToastContext';
import { sessionPlace } from '../i18n/places';
import type { NewParking } from '../services/sessionManager';
import { useParkedCar } from './useParkedCar';

/** "I parked here", the same from the map and from a scanned sign. */
export function useParkHere(): (parking: NewParking) => Promise<void> {
  const { startParking } = useSessionContext();
  const { forget } = useParkedCar();
  const toast = useToast();
  return async parking => {
    const reminders = await startParking(parking);
    // The session now says where the car is
    void forget();
    toast(parkedMessage(sessionPlace(parking), parking.leaveBy !== null, reminders));
  };
}
