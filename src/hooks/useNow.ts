import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

const MINUTE = 60_000;

/** The time, updated as each minute starts and whenever the app comes back to the front. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(timer);
      setNow(new Date());
      timer = setTimeout(tick, MINUTE - (Date.now() % MINUTE));
    };
    timer = setTimeout(tick, MINUTE - (Date.now() % MINUTE));
    const appState = AppState.addEventListener('change', state => { if (state === 'active') tick(); });
    return () => {
      clearTimeout(timer);
      appState.remove();
    };
  }, []);

  return now;
}
