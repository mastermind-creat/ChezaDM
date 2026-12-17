import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  hasNativeNotificationBridge,
  isAndroidShell,
  openNativeNotificationSettings,
} from '../utils/androidApp';

const SYS_ALERTS_OPT_OUT_KEY = 'chezadm:sys-alerts-opted-out';

export type NotificationKind =
  | 'message'
  | 'presence'
  | 'bot'
  | 'success'
  | 'error'
  | 'info'
  | 'call'
  | 'missed_call';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  roomId?: string;
  timestamp: number;
  read: boolean;
}

export interface NotificationPrefs {
  soundEnabled: boolean;
  desktopEnabled: boolean;
  quietHoursEnabled: boolean;
}

interface NotifyInput {
  kind: NotificationKind;
  title: string;
  body: string;
  roomId?: string;
  silent?: boolean;
  urgent?: boolean;
  skipInbox?: boolean;
}

interface NotificationContextType {
  toasts: AppNotification[];
  notifications: AppNotification[];
  unreadCount: number;
  prefs: NotificationPrefs;
  desktopPermission: NotificationPermission | 'unsupported';
  notify: (input: NotifyInput) => void;
  dismissToast: (id: string) => void;
  markAsRead: (id: string) => void;
  markAllRead: () => void;
  clearNotifications: () => void;
  toggleSound: () => void;
  toggleQuietHours: () => void;
  requestDesktopPermission: () => Promise<void>;
  toggleDesktopAlerts: () => Promise<void>;
  sendTestNotification: () => Promise<boolean>;
}

const PREFS_KEY = 'cheza_notif_prefs';

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

function playNotificationChime(kind: NotificationKind) {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';

    if (kind === 'error') {
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.14);
    } else if (kind === 'message') {
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.setValueAtTime(880, now + 0.08);
    } else {
      osc.frequency.setValueAtTime(659.25, now);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 300);
  } catch {
    // Ignore audio context restrictions before user gesture
  }
}

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<AppNotification[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => {
    try {
      const saved = localStorage.getItem(PREFS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
          desktopEnabled: typeof parsed.desktopEnabled === 'boolean' ? parsed.desktopEnabled : true,
          quietHoursEnabled:
            typeof parsed.quietHoursEnabled === 'boolean' ? parsed.quietHoursEnabled : false,
        };
      }
    } catch {
      // ignore
    }
    return { soundEnabled: true, desktopEnabled: true, quietHoursEnabled: false };
  });

  const [desktopPermission, setDesktopPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const syncPermission = () => {
      const next = Notification.permission;
      setDesktopPermission(next);
      if (next === 'granted') {
        try {
          if (window.localStorage.getItem(SYS_ALERTS_OPT_OUT_KEY) !== '1') {
            setPrefs((prev) => (prev.desktopEnabled ? prev : { ...prev, desktopEnabled: true }));
          }
        } catch {
          // ignore
        }
      }
    };
    syncPermission();
    window.addEventListener('focus', syncPermission);
    document.addEventListener('visibilitychange', syncPermission);
    let permStatus: PermissionStatus | null = null;
    let cancelled = false;
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'notifications' as PermissionName })
        .then((status) => {
          if (cancelled) return;
          permStatus = status;
          status.onchange = syncPermission;
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
      window.removeEventListener('focus', syncPermission);
      document.removeEventListener('visibilitychange', syncPermission);
      if (permStatus) permStatus.onchange = null;
    };
  }, []);

  const showSystemNotification = useCallback(
    async (
      title: string,
      body: string,
      tag: string,
      requireInteraction = false,
      silent = false
    ): Promise<boolean> => {
      if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
        return false;
      }
      const options: NotificationOptions = {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag,
        requireInteraction,
        silent,
      };
      // Android Chrome & TWAs forbid `new Notification(...)` and require ServiceWorkerRegistration.showNotification.
      if ('serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.ready;
          await reg.showNotification(title, options);
          return true;
        } catch {
          // Fallback below for environments without an active SW
        }
      }
      try {
        new Notification(title, options);
        return true;
      } catch {
        return false;
      }
    },
    []
  );

  const prefsRef = useRef(prefs);
  useEffect(() => {
    prefsRef.current = prefs;
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }, [prefs]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    ({ kind, title, body, roomId, silent = false, urgent = false, skipInbox = false }: NotifyInput) => {
      const item: AppNotification = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        kind,
        title,
        body,
        roomId,
        timestamp: Date.now(),
        read: false,
      };

      setToasts((prev) => [item, ...prev].slice(0, 3));
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== item.id));
      }, 4200);

      if (!skipInbox) {
        setNotifications((prev) => [item, ...prev].slice(0, 50));
      }

      const isQuiet = prefsRef.current.quietHoursEnabled && !urgent;

      if (
        !silent &&
        !isQuiet &&
        prefsRef.current.soundEnabled &&
        (kind === 'message' || kind === 'bot' || kind === 'error' || kind === 'missed_call')
      ) {
        playNotificationChime(kind);
      }

      if (
        !isQuiet &&
        prefsRef.current.desktopEnabled &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        document.hidden &&
        (kind === 'message' || kind === 'bot' || kind === 'call' || kind === 'missed_call')
      ) {
        void showSystemNotification(
          title,
          body,
          kind === 'call' ? 'chezadm-incoming-call' : roomId || 'chezadm',
          kind === 'call' || urgent,
          silent
        );
      }
    },
    [showSystemNotification]
  );

  const markAsRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  const toggleSound = useCallback(() => {
    setPrefs((prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }));
  }, []);

  const toggleQuietHours = useCallback(() => {
    setPrefs((prev) => ({ ...prev, quietHoursEnabled: !prev.quietHoursEnabled }));
  }, []);

  const requestDesktopPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setDesktopPermission('unsupported');
      return;
    }
    try {
      window.localStorage.removeItem(SYS_ALERTS_OPT_OUT_KEY);
    } catch {
      // ignore
    }
    const result = await Notification.requestPermission();
    setDesktopPermission(result);
    if (result === 'granted') {
      setPrefs((prev) => ({ ...prev, desktopEnabled: true }));
    } else if (isAndroidShell() && hasNativeNotificationBridge()) {
      openNativeNotificationSettings(result === 'denied' ? 'settings' : 'prompt');
    }
  }, []);

  const toggleDesktopAlerts = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setDesktopPermission('unsupported');
      return;
    }
    if (Notification.permission !== 'granted') {
      await requestDesktopPermission();
      return;
    }
    setPrefs((prev) => {
      const nextEnabled = !prev.desktopEnabled;
      try {
        if (nextEnabled) window.localStorage.removeItem(SYS_ALERTS_OPT_OUT_KEY);
        else window.localStorage.setItem(SYS_ALERTS_OPT_OUT_KEY, '1');
      } catch {
        // ignore
      }
      return { ...prev, desktopEnabled: nextEnabled };
    });
  }, [requestDesktopPermission]);

  const sendTestNotification = useCallback(async (): Promise<boolean> => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setDesktopPermission('unsupported');
      return false;
    }
    let perm = Notification.permission;
    if (perm === 'default') {
      perm = await Notification.requestPermission();
      setDesktopPermission(perm);
    }
    if (perm !== 'granted') {
      if (isAndroidShell() && hasNativeNotificationBridge()) {
        openNativeNotificationSettings(perm === 'denied' ? 'settings' : 'prompt');
      }
      return false;
    }
    setPrefs((prev) => ({ ...prev, desktopEnabled: true }));
    if (prefsRef.current.soundEnabled) {
      playNotificationChime('message');
    }
    return showSystemNotification(
      'ChezaDM Notifications Active',
      'New messages, mentions, and calls will alert you here.',
      'chezadm-test-alert'
    );
  }, [showSystemNotification]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <NotificationContext.Provider
      value={{
        toasts,
        notifications,
        unreadCount,
        prefs,
        desktopPermission,
        notify,
        dismissToast,
        markAsRead,
        markAllRead,
        clearNotifications,
        toggleSound,
        toggleQuietHours,
        requestDesktopPermission,
        toggleDesktopAlerts,
        sendTestNotification,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used within NotificationProvider');
  return ctx;
};
