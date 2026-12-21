import * as FileSystem from 'expo-file-system';
import type { Message, Moment, Room, RoomMemberSummary, RoomReadReceipt } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';

export interface CachedRoomSnapshot {
  room: Room;
  messages: Message[];
  members?: RoomMemberSummary[];
  readReceipts?: RoomReadReceipt[];
  updatedAt: number;
}

const roomMemoryCache = new Map<string, CachedRoomSnapshot>();
const inflightPrefetch = new Map<string, Promise<CachedRoomSnapshot | null>>();
let cachedRoomsList: Room[] = [];
let cachedRoomsUserId: string | null = null;
let cachedMomentsList: Moment[] = [];
let cachedMomentsUserId: string | null = null;

const MAX_CACHED_MESSAGES = 80;
const PREFETCH_TTL_MS = 20_000;

function normalizeRoomId(roomId: string): string {
  return String(roomId || '').trim().toUpperCase();
}

function safeId(value?: string | null): string {
  return String(value || '').replace(/[^a-zA-Z0-9_-]/g, '');
}

function getRoomDiskPath(roomId: string): string | null {
  if (!FileSystem.cacheDirectory) return null;
  const safe = normalizeRoomId(roomId).replace(/[^A-Z0-9_-]/g, '');
  if (!safe) return null;
  return `${FileSystem.cacheDirectory}chezadm_room_${safe}.json`;
}

function getRoomsListDiskPath(userId?: string | null): string | null {
  if (!FileSystem.cacheDirectory) return null;
  const safe = safeId(userId);
  if (!safe) return null;
  return `${FileSystem.cacheDirectory}chezadm_rooms_list_${safe}.json`;
}

function getMomentsListDiskPath(userId?: string | null): string | null {
  if (!FileSystem.cacheDirectory) return null;
  const safe = safeId(userId);
  if (!safe) return null;
  return `${FileSystem.cacheDirectory}chezadm_moments_list_${safe}.json`;
}

// ── Rooms list cache (memory + disk) ─────────────────────────────────────────

export function getCachedRoomsList(userId?: string | null): Room[] {
  if (userId && cachedRoomsUserId && cachedRoomsUserId !== userId) {
    return [];
  }
  return cachedRoomsList;
}

export function setCachedRoomsList(rooms: Room[], userId?: string | null): void {
  cachedRoomsList = rooms;
  if (userId) cachedRoomsUserId = userId;
  const targetUser = userId || cachedRoomsUserId;
  const path = getRoomsListDiskPath(targetUser);
  if (path) {
    FileSystem.writeAsStringAsync(
      path,
      JSON.stringify({ updatedAt: Date.now(), rooms })
    ).catch(() => {});
  }
}

export async function hydrateRoomsListFromDisk(userId?: string | null): Promise<Room[]> {
  if (!userId) return [];
  if (cachedRoomsUserId === userId && cachedRoomsList.length > 0) {
    return cachedRoomsList;
  }
  const path = getRoomsListDiskPath(userId);
  if (!path) return [];
  try {
    const raw = await FileSystem.readAsStringAsync(path);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { rooms?: Room[] };
    const list = Array.isArray(parsed?.rooms) ? parsed.rooms : [];
    if (list.length > 0 && cachedRoomsList.length === 0) {
      cachedRoomsList = list;
      cachedRoomsUserId = userId;
    }
    return list;
  } catch {
    return [];
  }
}

// ── Moments list cache (memory + disk) ───────────────────────────────────────

export function getCachedMomentsList(userId?: string | null): Moment[] {
  if (userId && cachedMomentsUserId && cachedMomentsUserId !== userId) {
    return [];
  }
  return cachedMomentsList;
}

export function setCachedMomentsList(moments: Moment[], userId?: string | null): void {
  cachedMomentsList = moments;
  if (userId) cachedMomentsUserId = userId;
  const targetUser = userId || cachedMomentsUserId;
  const path = getMomentsListDiskPath(targetUser);
  if (path) {
    FileSystem.writeAsStringAsync(
      path,
      JSON.stringify({ updatedAt: Date.now(), moments })
    ).catch(() => {});
  }
}

export async function hydrateMomentsListFromDisk(userId?: string | null): Promise<Moment[]> {
  if (!userId) return [];
  if (cachedMomentsUserId === userId && cachedMomentsList.length > 0) {
    return cachedMomentsList;
  }
  const path = getMomentsListDiskPath(userId);
  if (!path) return [];
  try {
    const raw = await FileSystem.readAsStringAsync(path);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { moments?: Moment[] };
    const list = Array.isArray(parsed?.moments) ? parsed.moments : [];
    if (list.length > 0 && cachedMomentsList.length === 0) {
      cachedMomentsList = list;
      cachedMomentsUserId = userId;
    }
    return list;
  } catch {
    return [];
  }
}

// ── Individual room snapshot cache (memory + disk) ───────────────────────────

export function findRoomInListCache(roomId: string): Room | null {
  const key = normalizeRoomId(roomId);
  return cachedRoomsList.find((r) => normalizeRoomId(r.id) === key) ?? null;
}

export function getRoomSnapshotSync(roomId: string): CachedRoomSnapshot | null {
  const key = normalizeRoomId(roomId);
  const existing = roomMemoryCache.get(key);
  if (existing) return existing;
  const fromList = findRoomInListCache(key);
  if (fromList) {
    return { room: fromList, messages: [], updatedAt: 0 };
  }
  return null;
}

export function saveRoomSnapshot(
  roomId: string,
  room: Room,
  messages: Message[],
  members?: RoomMemberSummary[],
  persistToDisk = true,
  readReceipts?: RoomReadReceipt[]
): void {
  const key = normalizeRoomId(roomId);
  if (!key) return;
  const sorted = [...messages]
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-MAX_CACHED_MESSAGES);

  const prev = roomMemoryCache.get(key);
  const snapshot: CachedRoomSnapshot = {
    room,
    messages: sorted,
    members: members && members.length > 0 ? members : prev?.members,
    readReceipts: Array.isArray(readReceipts) ? readReceipts : prev?.readReceipts,
    updatedAt: Date.now(),
  };
  roomMemoryCache.set(key, snapshot);

  if (cachedRoomsList.length > 0) {
    const idx = cachedRoomsList.findIndex((r) => normalizeRoomId(r.id) === key);
    if (idx !== -1) {
      const next = [...cachedRoomsList];
      next[idx] = { ...next[idx], ...room };
      cachedRoomsList = next;
    }
  }

  if (persistToDisk) {
    const path = getRoomDiskPath(key);
    if (path) {
      FileSystem.writeAsStringAsync(path, JSON.stringify(snapshot)).catch(() => {});
    }
  }
}

export function patchCachedRoomMeta(roomId: string, patch: Partial<Room>): void {
  const key = normalizeRoomId(roomId);
  if (!key) return;

  const existing = roomMemoryCache.get(key);
  if (existing) {
    const updated: CachedRoomSnapshot = {
      ...existing,
      room: { ...existing.room, ...patch },
      updatedAt: Date.now(),
    };
    roomMemoryCache.set(key, updated);
    const path = getRoomDiskPath(key);
    if (path) {
      FileSystem.writeAsStringAsync(path, JSON.stringify(updated)).catch(() => {});
    }
  }

  if (cachedRoomsList.length > 0) {
    const idx = cachedRoomsList.findIndex((r) => normalizeRoomId(r.id) === key);
    if (idx !== -1) {
      const next = [...cachedRoomsList];
      next[idx] = { ...next[idx], ...patch };
      cachedRoomsList = next;
    }
  }
}

export async function loadRoomDiskSnapshot(roomId: string): Promise<CachedRoomSnapshot | null> {
  const key = normalizeRoomId(roomId);
  const mem = roomMemoryCache.get(key);
  if (mem && mem.messages.length > 0) return mem;

  const path = getRoomDiskPath(key);
  if (!path) return null;
  try {
    const raw = await FileSystem.readAsStringAsync(path);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedRoomSnapshot;
    if (!parsed?.room || !Array.isArray(parsed.messages)) return null;
    const current = roomMemoryCache.get(key);
    if (!current || current.messages.length === 0) {
      roomMemoryCache.set(key, parsed);
    }
    return parsed;
  } catch {
    return null;
  }
}

export function fetchRoomHttp(
  roomId: string,
  token: string,
  signal?: AbortSignal
): Promise<CachedRoomSnapshot | null> {
  const key = normalizeRoomId(roomId);
  if (!key || !token) return Promise.resolve(null);

  const apiBase = (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
  if (!apiBase) return Promise.resolve(null);

  return fetch(`${apiBase}/api/rooms/${encodeURIComponent(key)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Requested-With': 'ChezaDM',
    },
    signal,
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as {
        room?: Room;
        messages?: Message[];
        members?: RoomMemberSummary[];
        readReceipts?: RoomReadReceipt[];
      };
      if (!data.room) return null;
      const messages = Array.isArray(data.messages) ? data.messages : [];
      saveRoomSnapshot(key, data.room, messages, data.members, true, data.readReceipts);
      return getRoomSnapshotSync(key);
    })
    .catch(() => null);
}

export function prefetchRoom(roomId: string, token: string): Promise<CachedRoomSnapshot | null> {
  const key = normalizeRoomId(roomId);
  if (!key || !token) return Promise.resolve(null);
  const existing = roomMemoryCache.get(key);
  if (existing && existing.updatedAt > 0 && Date.now() - existing.updatedAt < PREFETCH_TTL_MS) {
    return Promise.resolve(existing);
  }
  const inflight = inflightPrefetch.get(key);
  if (inflight) return inflight;

  const task = fetchRoomHttp(key, token).finally(() => {
    inflightPrefetch.delete(key);
  });
  inflightPrefetch.set(key, task);
  return task;
}

export function clearRoomCache(userId?: string | null): void {
  const roomsPath = getRoomsListDiskPath(userId || cachedRoomsUserId);
  const momentsPath = getMomentsListDiskPath(userId || cachedMomentsUserId);
  roomMemoryCache.clear();
  cachedRoomsList = [];
  cachedRoomsUserId = null;
  cachedMomentsList = [];
  cachedMomentsUserId = null;
  if (roomsPath) FileSystem.deleteAsync(roomsPath, { idempotent: true }).catch(() => {});
  if (momentsPath) FileSystem.deleteAsync(momentsPath, { idempotent: true }).catch(() => {});
}
