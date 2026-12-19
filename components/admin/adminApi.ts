import type { User, UserRole, UserStatus } from '../../types';

export class AdminApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
    this.code = code;
  }
}

function readCookie(name: string): string {
  if (typeof document === 'undefined') return '';
  const parts = document.cookie ? document.cookie.split(';') : [];
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() !== name) continue;
    const raw = part.slice(idx + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return '';
}

export async function adminFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const isMutating = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';

  const headers: Record<string, string> = {
    'X-Requested-With': 'ChezaDM',
    ...(options.headers ? (options.headers as Record<string, string>) : {}),
  };

  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (isMutating) {
    const csrf = readCookie('chezadm_csrf');
    if (csrf) {
      headers['X-CSRF-Token'] = csrf;
    }
  }

  const res = await fetch(path, {
    ...options,
    method,
    credentials: 'include',
    cache: 'no-store',
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new AdminApiError(
      typeof data.error === 'string' ? data.error : `Request failed (${res.status})`,
      res.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }

  return data as T;
}

export interface AdminMeResponse {
  user: User;
  role: Exclude<UserRole, 'user'>;
  status: UserStatus;
  permissions: string[];
  lastAuthAt: number;
  csrfToken: string;
}

export interface StaffMember {
  id: string;
  name: string;
  username: string;
  email: string;
  role: Exclude<UserRole, 'user'>;
  status: UserStatus;
  mustChangePassword: boolean;
  totpEnabled: boolean;
  lastSeen: number;
  lastAuthAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface AuditEntry {
  id: string;
  at: number;
  actorId: string;
  actorUsername: string;
  action: string;
  targetType: string;
  targetId: string;
  beforeJson: string | null;
  afterJson: string | null;
  ip: string;
  userAgent: string;
  requestId: string;
}
