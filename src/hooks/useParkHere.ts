import { parkedMessage } from '../components/parkedMessage';
import { useSessionContext } from '../contexts/SessionContext';
import { useToast } from '../contexts/ToastContext';
import { sessionPlace } from '../i18n/places';
import type { RuleLevel } from '../services/parkingRules';
import type { NewParking } from '../services/sessionManager';
import { countParked } from '../services/usage';
import { useParkedCar } from './useParkedCar';

/** "I parked here", the same from the map and from a scanned sign. `level` is what the map said about the place. */
export function useParkHere(): (parking: NewParking, level: RuleLevel | undefined) => Promise<void> {
  const { startParking } = useSessionContext();
  const { forget } = useParkedCar();
  const toast = useToast();
  return async (parking, level) => {
    const reminders = await startParking(parking);
    countParked(level);
    // The session now says where the car is
    void forget();
    toast(parkedMessage(sessionPlace(parking), parking.leaveBy !== null, reminders));
  };
}
