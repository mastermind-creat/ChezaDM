import { useCallback, useEffect, useState } from 'react';
import type { Room } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useWS } from './useWS';

type WsRoomEvent = { type: string };

export function useRooms(): {
  rooms: Room[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
} {
  const { token } = useAuth();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      setRooms(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load rooms');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchRooms();
  }, [fetchRooms]);

  // Refresh on relevant WS events
  const handleRoomEvent = useCallback(() => {
    fetchRooms();
  }, [fetchRooms]);

  useWS<WsRoomEvent>('ROOM_UPDATED', handleRoomEvent);
  useWS<WsRoomEvent>('ADDED_TO_ROOM', handleRoomEvent);
  useWS<WsRoomEvent>('ROOM_ENDED', handleRoomEvent);
  useWS<WsRoomEvent>('DISCOVER_ROOMS_UPDATED', handleRoomEvent);
  useWS<WsRoomEvent>('ROOM_NOTIFICATION', handleRoomEvent);

  return { rooms, loading, error, refresh: fetchRooms };
}
