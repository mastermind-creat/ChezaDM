import { AppState, type AppStateStatus } from 'react-native';

type WsMessage = { type: string; [key: string]: unknown };
type Listener = (data: WsMessage) => void;

let ws: WebSocket | null = null;
let _token: string | null = null;
let isAuthenticated = false;
let pendingQueue: WsMessage[] = [];
let pingInterval: ReturnType<typeof setInterval> | null = null;
let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
let backoffMs = 1000;
const MAX_BACKOFF = 30_000;
const listeners = new Map<string, Set<Listener>>();

function getWsUrl(): string {
  const base = process.env.EXPO_PUBLIC_API_URL ?? '';
  return base.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://') + '/ws';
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
  // Never queue transient typing/pings, and keep only the latest JOIN_ROOM
  if (payload.type === 'PING' || payload.type === 'TYPING_INDICATOR') return;
  if (payload.type === 'JOIN_ROOM') {
    pendingQueue = pendingQueue.filter((item) => item.type !== 'JOIN_ROOM' && item.type !== 'LEAVE_ROOM');
  }
  pendingQueue.push(payload);
  if (pendingQueue.length > 25) pendingQueue = pendingQueue.slice(-25);
}

export function isConnected(): boolean {
  return ws !== null && ws.readyState === WebSocket.OPEN && isAuthenticated;
}

export function connect(authToken: string): void {
  _token = authToken;
  isAuthenticated = false;
  clearReconnect();

  const wsUrl = getWsUrl();
  // Guard: if the base URL isn't set yet the WS URL will be malformed — skip and let the
  // AppState listener or the next token-change effect retry once the env var is loaded.
  if (!wsUrl || wsUrl === '/ws' || wsUrl === 'wss:///ws' || wsUrl === 'ws:///ws') {
    return;
  }

  if (ws && ws.readyState <= WebSocket.OPEN) {
    ws.close();
  }

  const socket = new WebSocket(wsUrl);
  ws = socket;

  socket.onopen = () => {
    if (ws !== socket || socket.readyState !== WebSocket.OPEN || !_token) return;
    try {
      socket.send(JSON.stringify({ type: 'AUTH', token: _token }));
    } catch {
      // ignore if socket transitioned out of OPEN mid-callback
    }
  };

  socket.onmessage = (event: MessageEvent<string>) => {
    if (ws !== socket) return;
    let msg: WsMessage;
    try {
      msg = JSON.parse(event.data) as WsMessage;
    } catch {
      return;
    }

    if (msg.type === 'AUTH_OK') {
      isAuthenticated = true;
      backoffMs = 1000; // reset backoff on successful auth
      clearPing();
      pingInterval = setInterval(() => {
        if (ws?.readyState === WebSocket.OPEN && isAuthenticated) {
          try {
            ws.send(JSON.stringify({ type: 'PING' }));
          } catch {
            // ignore
          }
        }
      }, 25_000);

      // Flush any messages (e.g. JOIN_ROOM) queued before AUTH_OK completed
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
    }

    emit(msg.type, msg);
  };

  socket.onerror = () => {
    // onclose will follow; handle reconnect there
  };

  socket.onclose = () => {
    if (ws !== socket) return;
    isAuthenticated = false;
    clearPing();
    if (_token) {
      reconnectTimeout = setTimeout(() => {
        if (_token) connect(_token);
      }, backoffMs);
      backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF);
    }
  };
}

export function disconnect(): void {
  _token = null;
  isAuthenticated = false;
  pendingQueue = [];
  clearPing();
  clearReconnect();
  ws?.close();
  ws = null;
}

// Reconnect when app comes back to foreground
AppState.addEventListener('change', (state: AppStateStatus) => {
  if (state === 'active' && _token) {
    const isConnected = ws !== null && ws.readyState <= WebSocket.OPEN;
    if (!isConnected) {
      clearReconnect();
      connect(_token);
    }
  }
});
