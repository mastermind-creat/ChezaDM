import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';

export type TurnstileWidgetAction = 'login' | 'register' | 'forgot_password' | 'guest';

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      theme?: 'light' | 'dark' | 'auto';
      size?: 'normal' | 'compact' | 'flexible';
      callback?: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: (code?: string) => boolean | void;
      'timeout-callback'?: () => void;
    }
  ) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let scriptLoadPromise: Promise<TurnstileApi> | null = null;

function loadTurnstileScript(): Promise<TurnstileApi> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${TURNSTILE_SCRIPT_SRC}"]`
    );

    const resolveWhenReady = () => {
      if (window.turnstile) {
        resolve(window.turnstile);
        return;
      }
      // Cloudflare occasionally finishes attaching window.turnstile on the next tick.
      let attempts = 0;
      const timer = window.setInterval(() => {
        attempts += 1;
        if (window.turnstile) {
          window.clearInterval(timer);
          resolve(window.turnstile);
        } else if (attempts >= 40) {
          window.clearInterval(timer);
          scriptLoadPromise = null;
          reject(new Error('Turnstile failed to initialize'));
        }
      }, 50);
    };

    if (existing) {
      existing.addEventListener('load', resolveWhenReady, { once: true });
      existing.addEventListener(
        'error',
        () => {
          scriptLoadPromise = null;
          reject(new Error('Could not load verification script'));
        },
        { once: true }
      );
      resolveWhenReady();
      return;
    }

    const script = document.createElement('script');
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = resolveWhenReady;
    script.onerror = () => {
      scriptLoadPromise = null;
      reject(new Error('Could not load verification script'));
    };
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

interface TurnstileWidgetProps {
  siteKey: string;
  action: TurnstileWidgetAction;
  isDark: boolean;
  resetKey: number;
  onTokenChange: (token: string) => void;
}

export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({
  siteKey,
  action,
  isDark,
  resetKey,
  onTokenChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onTokenChange);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    onTokenRef.current = onTokenChange;
  }, [onTokenChange]);

  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;
    setLoadFailed(false);
    onTokenRef.current('');

    loadTurnstileScript()
      .then((api) => {
        if (cancelled || !containerRef.current) return;
        if (widgetIdRef.current) {
          try {
            api.remove(widgetIdRef.current);
          } catch {
            // ignore stale removal errors
          }
          widgetIdRef.current = null;
        }
        widgetIdRef.current = api.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme: isDark ? 'dark' : 'light',
          size: 'flexible',
          callback: (token: string) => {
            if (!cancelled) {
              setLoadFailed(false);
              onTokenRef.current(token);
            }
          },
          'expired-callback': () => {
            if (!cancelled) onTokenRef.current('');
          },
          'timeout-callback': () => {
            if (!cancelled) onTokenRef.current('');
          },
          'error-callback': () => {
            if (!cancelled) {
              onTokenRef.current('');
              setLoadFailed(true);
            }
            return true;
          },
        });
      })
      .catch(() => {
        if (!cancelled) {
          onTokenRef.current('');
          setLoadFailed(true);
        }
      });

    return () => {
      cancelled = true;
      const widgetId = widgetIdRef.current;
      widgetIdRef.current = null;
      if (widgetId && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          // ignore
        }
      }
    };
  }, [siteKey, action, isDark]);

  // Reset the widget after each form submission (Turnstile tokens are single-use)
  useEffect(() => {
    if (resetKey <= 0) return;
    onTokenRef.current('');
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // ignore
      }
    }
  }, [resetKey]);

  return (
    <div className="w-full flex flex-col items-center gap-1.5 pt-0.5">
      <div
        ref={containerRef}
        className="w-full min-h-[65px] flex items-center justify-center overflow-hidden rounded-2xl"
      />
      {loadFailed ? (
        <p
          role="alert"
          className="text-[11px] font-medium text-rose-400 flex items-center gap-1.5 text-center"
        >
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Security check could not load. Check your connection or ad blocker and refresh.</span>
        </p>
      ) : null}
    </div>
  );
};
