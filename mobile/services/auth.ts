import * as SecureStore from 'expo-secure-store';
import type { User } from '@shared/types';

const TOKEN_KEY = 'chezadm_token';
const USER_KEY = 'chezadm_user';

function apiBase(): string {
  return process.env.EXPO_PUBLIC_API_URL ?? '';
}

export async function login(
  username: string,
  password: string,
): Promise<{ user: User; token: string }> {
  const res = await fetch(`${apiBase()}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
    body: JSON.stringify({ username, password }),
  });
  const data: { user?: User; token?: string; error?: string } = await res.json();
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error ?? 'Login failed');
  }
  await SecureStore.setItemAsync(TOKEN_KEY, data.token);
  await SecureStore.setItemAsync(USER_KEY, JSON.stringify(data.user));
  return { user: data.user, token: data.token };
}

export async function register(
  username: string,
  password: string,
  name: string,
): Promise<{ user: User; token: string }> {
  const res = await fetch(`${apiBase()}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
    body: JSON.stringify({ username, password, name }),
  });
  const data: { user?: User; token?: string; error?: string } = await res.json();
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error ?? 'Registration failed');
  }
  await SecureStore.setItemAsync(TOKEN_KEY, data.token);
  await SecureStore.setItemAsync(USER_KEY, JSON.stringify(data.user));
  return { user: data.user, token: data.token };
}

export async function logout(token: string): Promise<void> {
  try {
    await fetch(`${apiBase()}/api/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ChezaDM',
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
