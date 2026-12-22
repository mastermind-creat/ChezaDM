import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { Room, RoomReadReceipt } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useWS } from './useWS';
import {
  getCachedRoomsList,
  hydrateRoomsListFromDisk,
  prefetchRoom,
  setCachedRoomsList,
} from '../services/roomCache';
import { setAppBadgeCount } from '../services/nativeNotifications';

type WsRoomEvent = { type: string };

interface ReadReceiptWsEvent {
  type: 'READ_RECEIPT_UPDATED';
  roomId?: string;
  receipt?: RoomReadReceipt;
}

interface TypingWsEvent {
  type: 'TYPING_INDICATOR';
  roomId?: string;
  userId?: string;
  userName?: string;
  userUsername?: string;
  isTyping?: boolean;
}

interface ChatMessageWsEvent {
  type: 'CHAT_MESSAGE';
  message?: {
    roomId?: string;
    senderId?: string;
  };
}

export function useRooms(): {
  rooms: Room[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  typingByRoom: Record<string, string>;
  refresh: (opts?: { manual?: boolean; force?: boolean }) => void;
  updateRoomLocal: (roomId: string, patch: Partial<Room>) => void;
} {
  const { token, user } = useAuth();
  const [rooms, setRooms] = useState<Room[]>(() => getCachedRoomsList(user?.id));
  const [loading, setLoading] = useState<boolean>(
    () => getCachedRoomsList(user?.id).length === 0
  );
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typingMap, setTypingMap] = useState<Record<string, Record<string, string>>>({});
  const typingTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const inflightRef = useRef(false);
  const lastFetchAtRef = useRef(0);

  // Instant disk hydration on cold start before network finishes
  useEffect(() => {
    let active = true;
    if (!user?.id) return;
    const mem = getCachedRoomsList(user.id);
    if (mem.length > 0) {
      setRooms(mem);
      setLoading(false);
      return;
    }
    hydrateRoomsListFromDisk(user.id).then((cached) => {
      if (!active) return;
      if (cached.length > 0) {
        setRooms((prev) => (prev.length === 0 ? cached : prev));
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  const updateRoomLocal = useCallback(
    (roomId: string, patch: Partial<Room>) => {
      const target = String(roomId || '').trim().toUpperCase();
      if (!target) return;
      setRooms((prev) => {
        let changed = false;
        const next = prev.map((r) => {
          if (r.id.toUpperCase() !== target) return r;
          changed = true;
          return { ...r, ...patch };
        });
        if (changed) setCachedRoomsList(next, user?.id);
        return changed ? next : prev;
      });
    },
    [user?.id]
  );

  const fetchRooms = useCallback(
    async (opts?: { manual?: boolean; force?: boolean }) => {
      if (!token) return;
      const isManual = Boolean(opts?.manual);
      const isForce = Boolean(opts?.force);
      const now = Date.now();
      if (!isManual && !isForce && lastFetchAtRef.current > 0 && now - lastFetchAtRef.current < 3000) {
        return;
      }
      if (isManual) {
        setRefreshing(true);
      } else if (inflightRef.current) {
        return;
      }
      inflightRef.current = true;
      setError(null);
      try {
        const res = await fetch(`${getApiBase()}/api/rooms`, {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Requested-With': 'ChezaDM',
          },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { rooms: Room[] } | Room[];
        const list = Array.isArray(data) ? data : (data as { rooms: Room[] }).rooms ?? [];
        lastFetchAtRef.current = Date.now();
        setCachedRoomsList(list, user?.id);
        setRooms(list);

        // Quietly prefetch the top 6 most recent rooms so tapping any chat opens instantaneously
        for (const r of list.slice(0, 6)) {
          void prefetchRoom(r.id, token);
        }
      } catch (err) {
        // Keep cached rooms intact on transient network blips
        setError(err instanceof Error ? err.message : 'Failed to load rooms');
      } finally {
        inflightRef.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, user?.id]
  );

  useEffect(() => {
    void fetchRooms();
  }, [fetchRooms]);

  // Keep the home-screen launcher app icon badge synced with server unread counts
  const totalUnreadCount = useMemo(
    () => rooms.reduce((sum, r) => sum + Math.max(0, Number(r.unreadCount ?? 0)), 0),
    [rooms]
  );

  useEffect(() => {
    void setAppBadgeCount(totalUnreadCount);
  }, [totalUnreadCount]);

  // Silently re-sync when app comes back to foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void fetchRooms();
      }
    });
    return () => sub.remove();
  }, [fetchRooms]);

  useEffect(() => {
    const timers = typingTimersRef.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    };
  }, []);

  const handleRoomEvent = useCallback(() => {
    void fetchRooms({ force: true });
  }, [fetchRooms]);

  useWS<WsRoomEvent>('AUTH_OK', handleRoomEvent);
  useWS<WsRoomEvent>('ROOM_UPDATED', handleRoomEvent);
  useWS<WsRoomEvent>('ADDED_TO_ROOM', handleRoomEvent);
  useWS<WsRoomEvent>('ROOM_ENDED', handleRoomEvent);
  useWS<WsRoomEvent>('DISCOVER_ROOMS_UPDATED', handleRoomEvent);
  useWS<WsRoomEvent>('ROOM_NOTIFICATION', handleRoomEvent);

  useWS<ReadReceiptWsEvent>(
    'READ_RECEIPT_UPDATED',
    useCallback(
      (data) => {
        const targetRoomId = typeof data.roomId === 'string' ? data.roomId.trim().toUpperCase() : '';
        const receipt = data.receipt;
        if (!targetRoomId || !receipt || typeof receipt.userId !== 'string') return;
        if (user?.id && receipt.userId === user.id) return;

        const deliveredAt = Math.max(Number(receipt.lastDeliveredAt || 0), Number(receipt.lastReadAt || 0));
        const readAt = Number(receipt.lastReadAt || 0);

        setRooms((prev) => {
          let changed = false;
          const next = prev.map((r) => {
            if (r.id.toUpperCase() !== targetRoomId) return r;
            const nextDelivered = Math.max(r.peerLastDeliveredAt ?? 0, deliveredAt);
            const nextRead = Math.max(r.peerLastReadAt ?? 0, readAt);
            if (nextDelivered === (r.peerLastDeliveredAt ?? 0) && nextRead === (r.peerLastReadAt ?? 0)) {
              return r;
            }
            changed = true;
            return {
              ...r,
              peerLastDeliveredAt: nextDelivered,
              peerLastReadAt: nextRead,
            };
          });
          if (changed) setCachedRoomsList(next, user?.id);
          return changed ? next : prev;
        });
      },
      [user?.id]
    )
  );

  useWS<TypingWsEvent>(
    'TYPING_INDICATOR',
    useCallback(
      (data) => {
        const targetRoomId = typeof data.roomId === 'string' ? data.roomId.trim().toUpperCase() : '';
        const senderId = typeof data.userId === 'string' ? data.userId : '';
        if (!targetRoomId || !senderId || senderId === user?.id) return;

        const timerKey = `${targetRoomId}:${senderId}`;
        const existingTimer = typingTimersRef.current.get(timerKey);
        if (existingTimer) {
          clearTimeout(existingTimer);
          typingTimersRef.current.delete(timerKey);
        }

        const isTyping = Boolean(data.isTyping);
        if (isTyping) {
          const tid = setTimeout(() => {
            typingTimersRef.current.delete(timerKey);
            setTypingMap((prev) => {
              const roomEntry = prev[targetRoomId];
              if (!roomEntry || !roomEntry[senderId]) return prev;
              const nextRoom = { ...roomEntry };
              delete nextRoom[senderId];
              const next = { ...prev };
              if (Object.keys(nextRoom).length === 0) delete next[targetRoomId];
              else next[targetRoomId] = nextRoom;
              return next;
            });
          }, 5000);
          typingTimersRef.current.set(timerKey, tid);
        }

        const label = data.userUsername
          ? `@${data.userUsername}`
          : data.userName || 'Someone';

        setTypingMap((prev) => {
          const nextRoom = { ...(prev[targetRoomId] ?? {}) };
          if (isTyping) nextRoom[senderId] = label;
          else delete nextRoom[senderId];
          const next = { ...prev };
          if (Object.keys(nextRoom).length === 0) delete next[targetRoomId];
          else next[targetRoomId] = nextRoom;
          return next;
        });
      },
      [user?.id]
    )
  );

  useWS<ChatMessageWsEvent>(
    'CHAT_MESSAGE',
    useCallback((data) => {
      const targetRoomId =
        typeof data.message?.roomId === 'string' ? data.message.roomId.trim().toUpperCase() : '';
      const senderId = typeof data.message?.senderId === 'string' ? data.message.senderId : '';
      if (!targetRoomId || !senderId) return;

      const timerKey = `${targetRoomId}:${senderId}`;
      const existingTimer = typingTimersRef.current.get(timerKey);
      if (existingTimer) {
        clearTimeout(existingTimer);
        typingTimersRef.current.delete(timerKey);
      }

      setTypingMap((prev) => {
        const roomEntry = prev[targetRoomId];
        if (!roomEntry || !roomEntry[senderId]) return prev;
        const nextRoom = { ...roomEntry };
        delete nextRoom[senderId];
        const next = { ...prev };
        if (Object.keys(nextRoom).length === 0) delete next[targetRoomId];
        else next[targetRoomId] = nextRoom;
        return next;
      });
    }, [])
  );

  const typingByRoom = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [rid, map] of Object.entries(typingMap)) {
      const names = Object.values(map);
      if (names.length > 0) {
        out[rid] = names.join(', ');
      }
    }
    return out;
  }, [typingMap]);

  return {
    rooms,
    loading,
    refreshing,
    error,
    typingByRoom,
    refresh: fetchRooms,
    updateRoomLocal,
  };
}
