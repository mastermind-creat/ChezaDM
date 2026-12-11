import * as SecureStore from 'expo-secure-store';
import { getApiBase } from '@shared/services/apiClient';
import type { User } from '@shared/types';

export async function loginAsGuest(name: string): Promise<{ user: User; token: string }> {
  const res = await fetch(`${getApiBase()}/api/auth/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
    body: JSON.stringify({ name: name.trim() || 'Guest' }),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = await res.json() as { user?: User; token?: string; error?: string };
  if (!res.ok || !data.token || !data.user) throw new Error(data.error ?? 'Guest session failed');
  await SecureStore.setItemAsync('chezadm_token', data.token);
  await SecureStore.setItemAsync('chezadm_user', JSON.stringify(data.user));
  return { user: data.user, token: data.token };
}
