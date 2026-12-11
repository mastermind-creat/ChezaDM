import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export interface MobileNotification {
  id: string;
  kind: 'message' | 'presence' | 'bot' | 'success' | 'error' | 'info';
  title: string;
  body: string;
  roomId?: string;
  read: boolean;
  timestamp: number;
}

interface NotificationContextValue {
  notifications: MobileNotification[];
  addNotification: (n: Omit<MobileNotification, 'id' | 'timestamp' | 'read'>) => void;
  markAllRead: () => void;
  markRead: (id: string) => void;
  clearAll: () => void;
  unreadCount: number;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<MobileNotification[]>([]);

  const addNotification = useCallback(
    (n: Omit<MobileNotification, 'id' | 'timestamp' | 'read'>) => {
      const newItem: MobileNotification = {
        ...n,
        id: Math.random().toString(36).slice(2),
        timestamp: Date.now(),
        read: false,
      };
      setNotifications((prev) => [newItem, ...prev].slice(0, 100));
    },
    []
  );

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const markRead = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
  }, []);

  const clearAll = useCallback(() => {
    setNotifications([]);
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  return (
    <NotificationContext.Provider
      value={{ notifications, addNotification, markAllRead, markRead, clearAll, unreadCount }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used within NotificationProvider');
  return ctx;
}
