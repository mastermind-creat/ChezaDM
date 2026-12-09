import { useEffect, useRef } from 'react';
import { addListener, removeListener, send } from '../services/wsClient';

/**
 * Registers a WS listener for `type` on mount and removes it on unmount.
 * `cb` is captured via ref so changing it doesn't trigger a re-subscribe.
 */
export function useWS<T = unknown>(type: string, cb: (data: T) => void): void {
  const cbRef = useRef(cb);
  cbRef.current = cb;

  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handler = (data: any) => cbRef.current(data as T);
    addListener(type, handler);
    return () => {
      removeListener(type, handler);
    };
  }, [type]);
}

/** Returns a stable reference to the wsClient `send` function. */
export function useSendWS(): (msg: object) => void {
  // `send` is a module-level function — its reference never changes.
  return send;
}
