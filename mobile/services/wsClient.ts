import { AppState, type AppStateStatus } from 'react-native';

type WsMessage = { type: string; [key: string]: unknown };
type Listener = (data: WsMessage) => void;

let ws: WebSocket | null = null;
let _token: string | null = null;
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
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

export function isConnected(): boolean {
  return ws !== null && ws.readyState === WebSocket.OPEN;
}

export function connect(authToken: string): void {
  _token = authToken;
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

  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    ws!.send(JSON.stringify({ type: 'AUTH', token: _token }));
  };

  ws.onmessage = (event: MessageEvent<string>) => {
    let msg: WsMessage;
    try {
      msg = JSON.parse(event.data) as WsMessage;
    } catch {
      return;
    }

    if (msg.type === 'AUTH_OK') {
      backoffMs = 1000; // reset backoff on successful auth
      clearPing();
      pingInterval = setInterval(() => send({ type: 'PING' }), 25_000);
    }

    emit(msg.type, msg);
  };

  ws.onerror = () => {
    // onclose will follow; handle reconnect there
  };

  ws.onclose = () => {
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
