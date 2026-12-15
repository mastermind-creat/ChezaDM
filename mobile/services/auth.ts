import * as SecureStore from 'expo-secure-store';
import type { User } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';

const TOKEN_KEY = 'chezadm_token';
const USER_KEY = 'chezadm_user';

function apiBase(): string {
  return (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
}

const DEFAULT_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'ChezaDM',
};

export async function saveSession(user: User, token: string): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(TOKEN_KEY, token),
    SecureStore.setItemAsync(USER_KEY, JSON.stringify(user)),
  ]);
}

export async function login(
  identifier: string,
  password: string
): Promise<{ user: User; token: string }> {
  const res = await fetch(`${apiBase()}/api/auth/login`, {
    method: 'POST',
    headers: DEFAULT_HEADERS,
    body: JSON.stringify({ username: identifier, identifier, password }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    user?: User;
    token?: string;
    error?: string;
  };
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error ?? 'Login failed');
  }
  await saveSession(data.user, data.token);
  return { user: data.user, token: data.token };
}

export async function register(
  username: string,
  password: string,
  name: string,
  email?: string
): Promise<{ user: User; token: string }> {
  const res = await fetch(`${apiBase()}/api/auth/register`, {
    method: 'POST',
    headers: DEFAULT_HEADERS,
    body: JSON.stringify({
      username,
      password,
      name,
      ...(email ? { email: email.trim() } : {}),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    user?: User;
    token?: string;
    error?: string;
  };
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error ?? 'Registration failed');
  }
  await saveSession(data.user, data.token);
  return { user: data.user, token: data.token };
}

export async function requestPasswordResetOtp(email: string): Promise<{
  ok: boolean;
  expiresInMinutes: number;
  cooldownSec: number;
  message: string;
}> {
  const res = await fetch(`${apiBase()}/api/auth/forgot-password`, {
    method: 'POST',
    headers: DEFAULT_HEADERS,
    body: JSON.stringify({ email: email.trim() }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    expiresInMinutes?: number;
    cooldownSec?: number;
    retryAfterSec?: number;
    message?: string;
    error?: string;
  };
  if (!res.ok) {
    const err = new Error(data.error ?? 'Could not send reset code.') as Error & {
      retryAfterSec?: number;
    };
    err.retryAfterSec = data.retryAfterSec;
    throw err;
  }
  return {
    ok: Boolean(data.ok ?? true),
    expiresInMinutes: Number(data.expiresInMinutes ?? 10),
    cooldownSec: Number(data.cooldownSec ?? 45),
    message: data.message ?? 'If an account matches this email, a verification code has been sent.',
  };
}

export async function verifyPasswordResetOtpCode(email: string, otp: string): Promise<void> {
  const res = await fetch(`${apiBase()}/api/auth/forgot-password/verify`, {
    method: 'POST',
    headers: DEFAULT_HEADERS,
    body: JSON.stringify({ email: email.trim(), otp: otp.trim() }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? 'Invalid or expired verification code.');
  }
}

export async function resetPasswordWithOtp(
  email: string,
  otp: string,
  newPassword: string
): Promise<{ user: User; token: string }> {
  const res = await fetch(`${apiBase()}/api/auth/reset-password`, {
    method: 'POST',
    headers: DEFAULT_HEADERS,
    body: JSON.stringify({ email: email.trim(), otp: otp.trim(), newPassword }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    user?: User;
    token?: string;
    code?: string;
    error?: string;
  };
  if (!res.ok || !data.user || !data.token) {
    const err = new Error(data.error ?? 'Could not reset password.') as Error & { code?: string };
    err.code = data.code;
    throw err;
  }
  await saveSession(data.user, data.token);
  return { user: data.user, token: data.token };
}

export async function fetchMe(token: string): Promise<User | null> {
  try {
    const res = await fetch(`${apiBase()}/api/auth/me`, {
      headers: {
        'X-Requested-With': 'ChezaDM',
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { user?: User };
    if (data.user) {
      await SecureStore.setItemAsync(USER_KEY, JSON.stringify(data.user));
      return data.user;
    }
    return null;
  } catch {
    return null;
  }
}

export async function logout(token: string): Promise<void> {
  try {
    await fetch(`${apiBase()}/api/auth/logout`, {
      method: 'POST',
      headers: {
        ...DEFAULT_HEADERS,
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    // Ignore network errors on logout — still clear local state
  }
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await SecureStore.deleteItemAsync(USER_KEY);
}

export async function getStoredToken(): Promise<string | null> {
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function getStoredUser(): Promise<User | null> {
  const raw = await SecureStore.getItemAsync(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}
