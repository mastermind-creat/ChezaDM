import { useEffect, useRef } from 'react';

interface BackEntry {
  token: number;
  onClose: () => void;
}

let nextToken = 1;
const stack: BackEntry[] = [];
let opChain: Promise<void> = Promise.resolve();
let pendingProgrammaticResolve: (() => void) | null = null;
let listenerAttached = false;

function ensurePopstateListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  listenerAttached = true;

  window.addEventListener('popstate', () => {
    if (pendingProgrammaticResolve) {
      const resolve = pendingProgrammaticResolve;
      pendingProgrammaticResolve = null;
      resolve();
      return;
    }

    const stateToken = Number(window.history.state?.chezaBackToken) || 0;
    const top = stack[stack.length - 1];
    if (!top) return;

    // Pop any layers whose token is strictly newer than the restored history state.
    if (top.token > stateToken) {
      stack.pop();
      try {
        top.onClose();
      } catch {
        // Ignore handler errors so history state stays consistent
      }
    }
  });
}

function enqueue(fn: () => Promise<void> | void) {
  opChain = opChain.then(() => fn()).catch(() => {});
}

function pushBackEntry(entry: BackEntry) {
  enqueue(() => {
    if (typeof window === 'undefined') return;
    ensurePopstateListener();
    // Skip if already removed before the queued push executed.
    if (!stack.some((item) => item.token === entry.token)) return;
    const currentState =
      window.history.state && typeof window.history.state === 'object'
        ? window.history.state
        : {};
    window.history.pushState({ ...currentState, chezaBackToken: entry.token }, '');
  });
}

function popBackEntryIfAtTop(token: number) {
  enqueue(
    () =>
      new Promise<void>((resolve) => {
        if (typeof window === 'undefined') {
          resolve();
          return;
        }
        const currentToken = Number(window.history.state?.chezaBackToken) || 0;
        if (currentToken !== token) {
          resolve();
          return;
        }

        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          pendingProgrammaticResolve = null;
          resolve();
        };

        pendingProgrammaticResolve = finish;
        window.setTimeout(finish, 150);
        window.history.back();
      })
  );
}

/**
 * Registers an active UI layer (modal, drawer, sheet, sub-view) on the browser/Android
 * back-button stack so pressing Hardware Back closes the top-most layer instead of exiting.
 */
export function useBackHandler(active: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;

    let cancelled = false;
    let pushedToken: number | null = null;

    // Defer registration by one macrotask so React StrictMode's immediate
    // mount->cleanup->mount cycle never churns browser history.
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const token = nextToken++;
      pushedToken = token;
      const entry: BackEntry = {
        token,
        onClose: () => onCloseRef.current(),
      };
      stack.push(entry);
      pushBackEntry(entry);
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (pushedToken === null) return;

      const idx = stack.findIndex((item) => item.token === pushedToken);
      if (idx !== -1) {
        stack.splice(idx, 1);
        popBackEntryIfAtTop(pushedToken);
      }
    };
  }, [active]);
}
