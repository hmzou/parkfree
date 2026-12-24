import { useLayoutEffect, useRef } from 'react';

/** The latest value, for callbacks and listeners that must not change with it. */
export function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value);
  useLayoutEffect(() => { ref.current = value; });
  return ref;
}
