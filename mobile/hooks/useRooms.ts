import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Room, RoomReadReceipt } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useWS } from './useWS';
import {
  getCachedRoomsList,
  prefetchRoom,
  setCachedRoomsList,
} from '../services/roomCache';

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
  error: string | null;
  typingByRoom: Record<string, string>;
  refresh: () => void;
} {
  const { token, user } = useAuth();
  const [rooms, setRooms] = useState<Room[]>(() => getCachedRoomsList());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typingMap, setTypingMap] = useState<Record<string, Record<string, string>>>({});
  const typingTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const fetchRooms = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${getApiBase()}/api/rooms`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { rooms: Room[] } | Room[];
      // Server returns { rooms: [...] } — handle both shapes defensively
      const list = Array.isArray(data) ? data : (data as { rooms: Room[] }).rooms ?? [];
      setCachedRoomsList(list);
      setRooms(list);

      // Quietly prefetch the top 5 most recent rooms so tapping any chat opens instantaneously
      const topRooms = list.slice(0, 5);
      for (const r of topRooms) {
        void prefetchRoom(r.id, token);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load rooms');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchRooms();
  }, [fetchRooms]);

  useEffect(() => {
    const timers = typingTimersRef.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    };
  }, []);

  // Refresh on relevant WS events
  const handleRoomEvent = useCallback(() => {
    fetchRooms();
  }, [fetchRooms]);

  useWS<WsRoomEvent>('ROOM_UPDATED', handleRoomEvent);
  useWS<WsRoomEvent>('ADDED_TO_ROOM', handleRoomEvent);
  useWS<WsRoomEvent>('ROOM_ENDED', handleRoomEvent);
  useWS<WsRoomEvent>('DISCOVER_ROOMS_UPDATED', handleRoomEvent);
  useWS<WsRoomEvent>('ROOM_NOTIFICATION', handleRoomEvent);

  // Live update read & delivery ticks in inbox rows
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
          if (changed) setCachedRoomsList(next);
          return changed ? next : prev;
        });
      },
      [user?.id]
    )
  );

  // Live typing indicator across inbox rows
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

  // Clear typing when sender's message lands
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

  return { rooms, loading, error, typingByRoom, refresh: fetchRooms };
}
