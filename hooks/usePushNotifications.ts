import { useState, useEffect, useCallback } from 'react';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1)
  );
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as any).standalone === true
  );
}

export interface UsePushNotificationsResult {
  isSupported: boolean;
  needsIosInstall: boolean;
  serverConfigured: boolean;
  permission: NotificationPermission | 'unsupported';
  isSubscribed: boolean;
  isBusy: boolean;
  error: string | null;
  enablePush: () => Promise<boolean>;
  disablePush: () => Promise<void>;
}

export function usePushNotifications(
  authToken: string | null,
  isAuthenticated: boolean
): UsePushNotificationsResult {
  const isIos = isIosDevice();
  const isStandalone = isStandalonePwa();
  const hasPushApi =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;
  const needsIosInstall = isIos && !isStandalone;
  const isSupported = hasPushApi && !needsIosInstall;

  const [serverConfigured, setServerConfigured] = useState(false);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const syncPermission = () => setPermission(Notification.permission);
    window.addEventListener('focus', syncPermission);
    document.addEventListener('visibilitychange', syncPermission);
    return () => {
      window.removeEventListener('focus', syncPermission);
      document.removeEventListener('visibilitychange', syncPermission);
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setIsSubscribed(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const headers: Record<string, string> = { 'X-Requested-With': 'ChezaDM' };
        if (authToken) headers.Authorization = `Bearer ${authToken}`;
        const res = await fetch('/api/push/vapid-public-key', {
          credentials: 'include',
          headers,
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        setServerConfigured(Boolean(data.enabled && data.publicKey));
        setPublicKey(data.publicKey || null);
      } catch {
        // ignore
      }

      if (hasPushApi) {
        try {
          const reg = await navigator.serviceWorker.ready;
          const existing = await reg.pushManager.getSubscription();
          if (!cancelled) {
            setIsSubscribed(Boolean(existing));
          }
        } catch {
          // ignore
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authToken, isAuthenticated, hasPushApi]);

  const enablePush = useCallback(async (): Promise<boolean> => {
    setError(null);
    if (needsIosInstall) {
      setError('On iPhone/iPad, install ChezaDM to your Home Screen first (Share > Add to Home Screen) to enable push notifications.');
      return false;
    }
    if (!hasPushApi) {
      setError('Push notifications are not supported in this browser.');
      return false;
    }
    if (!serverConfigured || !publicKey) {
      setError('Web Push VAPID keys are not configured on the server yet.');
      return false;
    }

    setIsBusy(true);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') {
        setError('Notification permission was declined in your browser.');
        return false;
      }

      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        const appKey = urlBase64ToUint8Array(publicKey);
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appKey.buffer as ArrayBuffer,
        });
      }

      const json = sub.toJSON();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ChezaDM',
      };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;

      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: json.keys,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Could not save push subscription');
      }
      setIsSubscribed(true);
      return true;
    } catch (err: any) {
      setError(err?.message || 'Unable to enable push notifications');
      return false;
    } finally {
      setIsBusy(false);
    }
  }, [authToken, hasPushApi, needsIosInstall, publicKey, serverConfigured]);

  const disablePush = useCallback(async () => {
    setError(null);
    if (!hasPushApi) return;
    setIsBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => {});
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
        };
        if (authToken) headers.Authorization = `Bearer ${authToken}`;
        await fetch('/api/push/subscribe', {
          method: 'DELETE',
          credentials: 'include',
          headers,
          body: JSON.stringify({ endpoint }),
        }).catch(() => {});
      }
      setIsSubscribed(false);
    } finally {
      setIsBusy(false);
    }
  }, [authToken, hasPushApi]);

  return {
    isSupported,
    needsIosInstall,
    serverConfigured,
    permission,
    isSubscribed,
    isBusy,
    error,
    enablePush,
    disablePush,
  };
}
