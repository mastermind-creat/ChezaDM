import { AppState, type AppStateStatus } from 'react-native';

export type WsConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'offline';

type WsMessage = { type: string; [key: string]: unknown };
type Listener = (data: WsMessage) => void;
type StateListener = (state: WsConnectionState) => void;

let ws: WebSocket | null = null;
let _token: string | null = null;
let isAuthenticated = false;
let connectionState: WsConnectionState = 'idle';
let lastActivityAt = 0;
let consecutiveFailures = 0;
let pendingQueue: WsMessage[] = [];
let pingInterval: ReturnType<typeof setInterval> | null = null;
let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
let backoffMs = 600;
const MIN_BACKOFF = 600;
const MAX_BACKOFF = 12_000;
const PING_INTERVAL_MS = 20_000;
const STALE_TIMEOUT_MS = 45_000;

const listeners = new Map<string, Set<Listener>>();
const stateListeners = new Set<StateListener>();

function getApiBaseUrl(): string {
  return (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
}

function getWsUrl(): string {
  const base = getApiBaseUrl();
  return base.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://') + '/ws';
}

function setConnectionState(next: WsConnectionState): void {
  if (connectionState === next) return;
  connectionState = next;
  stateListeners.forEach((cb) => cb(next));
}

function clearPing() {
  if (pingInterval !== null) {
    clearInterval(pingInterval);
    pingInterval = null;
  }
}

function clearReconnect() {
  if (reconnectTimeout !== null) {
    clearTimeout(reconnectTimeout);
    reconnectTimeout = null;
  }
}

function emit(type: string, data: WsMessage) {
  listeners.get(type)?.forEach((cb) => cb(data));
}

export function getConnectionState(): WsConnectionState {
  return connectionState;
}

export function getLastActivityAt(): number {
  return lastActivityAt;
}

export function getConsecutiveFailures(): number {
  return consecutiveFailures;
}

export function subscribeConnectionState(cb: StateListener): () => void {
  stateListeners.add(cb);
  cb(connectionState);
  return () => {
    stateListeners.delete(cb);
  };
}

export async function checkServerReachable(timeoutMs = 3500): Promise<boolean> {
  const base = getApiBaseUrl();
  if (!base) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/api/health?_=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function addListener(type: string, cb: Listener): void {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type)!.add(cb);
}

export function removeListener(type: string, cb: Listener): void {
  listeners.get(type)?.delete(cb);
}

export function send(msg: object): void {
  const payload = msg as WsMessage;
  if (ws?.readyState === WebSocket.OPEN && isAuthenticated) {
    try {
      ws.send(JSON.stringify(payload));
      return;
    } catch {
      // fall through to queue
    }
  }
  if (payload.type === 'PING' || payload.type === 'TYPING_INDICATOR') return;
  if (payload.type === 'JOIN_ROOM') {
    pendingQueue = pendingQueue.filter(
      (item) => item.type !== 'JOIN_ROOM' && item.type !== 'LEAVE_ROOM'
    );
  }
  pendingQueue.push(payload);
  if (pendingQueue.length > 25) pendingQueue = pendingQueue.slice(-25);
}

export function isConnected(): boolean {
  return ws !== null && ws.readyState === WebSocket.OPEN && isAuthenticated;
}

export function connect(authToken: string, force = false): void {
  if (!authToken) return;
  // Avoid tearing down an already healthy authenticated socket
  if (
    !force &&
    _token === authToken &&
    ws !== null &&
    (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }

  _token = authToken;
  isAuthenticated = false;
  clearReconnect();

  const wsUrl = getWsUrl();
  if (!wsUrl || wsUrl === '/ws' || wsUrl === 'wss:///ws' || wsUrl === 'ws:///ws') {
    return;
  }

  setConnectionState(consecutiveFailures >= 2 ? 'reconnecting' : 'connecting');

  if (ws && ws.readyState <= WebSocket.OPEN) {
    try {
      ws.close();
    } catch {
      // ignore
    }
  }

  const socket = new WebSocket(wsUrl);
  ws = socket;

  socket.onopen = () => {
    if (ws !== socket || socket.readyState !== WebSocket.OPEN || !_token) return;
    lastActivityAt = Date.now();
    try {
      socket.send(JSON.stringify({ type: 'AUTH', token: _token }));
    } catch {
      // ignore if socket transitioned out of OPEN mid-callback
    }
  };

  socket.onmessage = (event: MessageEvent<string>) => {
    if (ws !== socket) return;
    lastActivityAt = Date.now();
    let msg: WsMessage;
    try {
      msg = JSON.parse(event.data) as WsMessage;
    } catch {
      return;
    }

    if (msg.type === 'AUTH_OK') {
      isAuthenticated = true;
      consecutiveFailures = 0;
      backoffMs = MIN_BACKOFF;
      setConnectionState('connected');
      clearPing();
      pingInterval = setInterval(() => {
        if (ws !== socket) return;
        if (Date.now() - lastActivityAt > STALE_TIMEOUT_MS) {
          // Stale half-open TCP socket — quietly recycle it
          clearPing();
          try {
            socket.close();
          } catch {
            // ignore
          }
          return;
        }
        if (ws.readyState === WebSocket.OPEN && isAuthenticated) {
          try {
            ws.send(JSON.stringify({ type: 'PING' }));
          } catch {
            // ignore
          }
        }
      }, PING_INTERVAL_MS);

      if (pendingQueue.length > 0 && ws.readyState === WebSocket.OPEN) {
        const queued = pendingQueue;
        pendingQueue = [];
        for (const item of queued) {
          try {
            ws.send(JSON.stringify(item));
          } catch {
            // ignore
          }
        }
      }
    } else if (msg.type === 'AUTH_ERROR') {
      isAuthenticated = false;
      setConnectionState('offline');
    }

    emit(msg.type, msg);
  };

  socket.onerror = () => {
    // onclose will follow; handle reconnect there
  };

  socket.onclose = () => {
    if (ws !== socket) return;
    ws = null;
    isAuthenticated = false;
    clearPing();
    if (_token) {
      consecutiveFailures += 1;
      setConnectionState(consecutiveFailures >= 2 ? 'reconnecting' : 'connecting');
      const jitter = Math.floor(Math.random() * 250);
      const delay = backoffMs + jitter;
      reconnectTimeout = setTimeout(() => {
        if (_token) connect(_token, true);
      }, delay);
      backoffMs = Math.min(Math.round(backoffMs * 1.7), MAX_BACKOFF);
    } else {
      setConnectionState('idle');
    }
  };
}

export function forceReconnect(): void {
  if (!_token) return;
  backoffMs = MIN_BACKOFF;
  clearReconnect();
  connect(_token, true);
}

export function disconnect(): void {
  _token = null;
  isAuthenticated = false;
  consecutiveFailures = 0;
  backoffMs = MIN_BACKOFF;
  pendingQueue = [];
  clearPing();
  clearReconnect();
  const prev = ws;
  ws = null;
  if (prev) {
    try {
      prev.close();
    } catch {
      // ignore
    }
  }
  setConnectionState('idle');
}

AppState.addEventListener('change', (state: AppStateStatus) => {
  if (state === 'active' && _token) {
    backoffMs = MIN_BACKOFF;
    const healthy =
      ws !== null &&
      ws.readyState === WebSocket.OPEN &&
      isAuthenticated &&
      Date.now() - lastActivityAt < STALE_TIMEOUT_MS;
    if (!healthy) {
      clearReconnect();
      connect(_token, true);
    }
  }
});
