import { useEffect, useState } from 'react';

const SHOW_BUBBLE_EXPIRY_TIMER_KEY = 'chezadm_show_bubble_expiry_v1';
const CHAT_PREFS_UPDATED_EVENT = 'chezadm:chat-prefs-updated';

export function getShowBubbleExpiryTimer(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SHOW_BUBBLE_EXPIRY_TIMER_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setShowBubbleExpiryTimer(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SHOW_BUBBLE_EXPIRY_TIMER_KEY, enabled ? 'true' : 'false');
    window.dispatchEvent(new Event(CHAT_PREFS_UPDATED_EVENT));
  } catch {
    // ignore storage quota/privacy mode errors
  }
}

export function useShowBubbleExpiryTimer(): boolean {
  const [enabled, setEnabled] = useState<boolean>(() => getShowBubbleExpiryTimer());

  useEffect(() => {
    const sync = () => setEnabled(getShowBubbleExpiryTimer());
    window.addEventListener(CHAT_PREFS_UPDATED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHAT_PREFS_UPDATED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return enabled;
}
