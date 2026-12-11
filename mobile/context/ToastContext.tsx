import React, {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from 'react';
import { Animated } from 'react-native';
import ToastContainer from '../components/Toast';

export interface ToastOptions {
  title: string;
  body?: string;
  kind: 'message' | 'success' | 'error' | 'info';
  roomId?: string;
  duration?: number;
}

export interface ToastItem extends ToastOptions {
  id: string;
  anim: Animated.Value;
}

interface ToastContextValue {
  toasts: ToastItem[];
  showToast: (options: ToastOptions) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => {
      const item = prev.find((t) => t.id === id);
      if (!item) return prev;
      Animated.spring(item.anim, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start(() => {
        setToasts((current) => current.filter((t) => t.id !== id));
      });
      return prev;
    });
  }, []);

  const showToast = useCallback(
    (options: ToastOptions) => {
      const id = Math.random().toString(36).slice(2);
      const anim = new Animated.Value(0);

      setToasts((prev) => {
        // Drop oldest if already at 3
        const trimmed = prev.length >= 3 ? prev.slice(0, 2) : prev;
        return [{ ...options, id, anim }, ...trimmed];
      });

      Animated.spring(anim, { toValue: 1, useNativeDriver: true, bounciness: 4 }).start();

      setTimeout(() => {
        Animated.spring(anim, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start(() => {
          setToasts((current) => current.filter((t) => t.id !== id));
        });
      }, options.duration ?? 4000);
    },
    []
  );

  return (
    <ToastContext.Provider value={{ toasts, showToast, dismissToast }}>
      {children}
      <ToastContainer />
    </ToastContext.Provider>
  );
}

export function useToast(): { showToast: (options: ToastOptions) => void } {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return { showToast: ctx.showToast };
}

/** Internal hook used by ToastContainer */
export function useToastInternal(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToastInternal must be used within ToastProvider');
  return ctx;
}
