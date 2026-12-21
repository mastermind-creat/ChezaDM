import * as SecureStore from 'expo-secure-store';
import type { E2eeSyncMode, User } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';

const TOKEN_KEY = 'chezadm_token';
const USER_KEY = 'chezadm_user';

export interface TwoFactorMethods {
  totp: boolean;
  passkey: boolean;
}

export type LoginOutcome =
  | { requiresTwoFactor: false; user: User; token: string }
  | { requiresTwoFactor: true; challengeToken: string; methods: TwoFactorMethods };

export interface AuthProvidersResponse {
  google: boolean;
  github: boolean;
  passkey: boolean;
}

export interface MobilePollResult {
  status: 'pending' | 'ready';
  type?:
    | 'OAUTH_AUTH_SUCCESS'
    | 'OAUTH_2FA_REQUIRED'
    | 'OAUTH_LINK_SUCCESS'
    | 'OAUTH_AUTH_ERROR'
    | 'PASSKEY_AUTH_SUCCESS'
    | 'PASSKEY_REGISTER_SUCCESS'
    | 'E2EE_UNLOCK_SUCCESS';
  provider?: 'google' | 'github';
  ticket?: string;
  challengeToken?: string;
  methods?: TwoFactorMethods;
  error?: string;
  passkeyName?: string;
  e2eeSyncMode?: E2eeSyncMode;
  e2eeUnlockTicket?: string;
}

export interface PasskeySummary {
  id: string;
  label: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: number;
  lastUsedAt?: number;
}

export interface LinkedAccountSummary {
  provider: 'google' | 'github';
  email?: string;
  createdAt?: number;
}

export interface E2eeSyncState {
  syncMode: E2eeSyncMode;
  e2eeKeyFingerprint: string;
  hasSyncedBundle: boolean;
  hasPasskeyVault: boolean;
  hasPasskey: boolean;
  hasBackup: boolean;
  bundle?: unknown;
}

function apiBase(): string {
  return (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
}

const DEFAULT_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'ChezaDM',
};

function authHeaders(token: string, json = true): Record<string, string> {
  return {
    ...(json ? DEFAULT_HEADERS : { 'X-Requested-With': 'ChezaDM' }),
    Authorization: `Bearer ${token}`,
  };
}

export async function saveSession(user: User, token: string): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(TOKEN_KEY, token),
    SecureStore.setItemAsync(USER_KEY, JSON.stringify(user)),
  ]);
}

export async function fetchAuthProviders(): Promise<AuthProvidersResponse> {
  try {
    const res = await fetch(`${apiBase()}/api/auth/providers`, {
      headers: { 'X-Requested-With': 'ChezaDM' },
    });
    if (!res.ok) return { google: false, github: false, passkey: true };
    const data = (await res.json().catch(() => ({}))) as Partial<AuthProvidersResponse>;
    return {
      google: Boolean(data.google),
      github: Boolean(data.github),
      passkey: data.passkey !== false,
    };
  } catch {
    return { google: false, github: false, passkey: true };
  }
}

export async function login(identifier: string, password: string): Promise<LoginOutcome> {
  const res = await fetch(`${apiBase()}/api/auth/login`, {
    method: 'POST',
    headers: DEFAULT_HEADERS,
    body: JSON.stringify({ username: identifier, identifier, password }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    user?: User;
    token?: string;
    requiresTwoFactor?: boolean;
    challengeToken?: string;
    methods?: Partial<TwoFactorMethods>;
    error?: string;
  };
  if (res.ok && data.requiresTwoFactor && data.challengeToken) {
    return {
      requiresTwoFactor: true,
      challengeToken: data.challengeToken,
      methods: {
        totp: data.methods ? Boolean(data.methods.totp) : true,
        passkey: Boolean(data.methods?.passkey),
      },
    };
  }
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error ?? 'Login failed');
  }
  await saveSession(data.user, data.token);
  return { requiresTwoFactor: false, user: data.user, token: data.token };
}

export async function verifyTwoFactorLogin(
  challengeToken: string,
  code: string
): Promise<{ user: User; token: string; usedBackupCode?: boolean }> {
  const res = await fetch(`${apiBase()}/api/auth/2fa/verify-login`, {
    method: 'POST',
    headers: DEFAULT_HEADERS,
    body: JSON.stringify({ challengeToken, code: code.trim() }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    user?: User;
    token?: string;
    usedBackupCode?: boolean;
    error?: string;
  };
  if (!res.ok || !data.user || !data.token) {
    throw new Error(data.error ?? 'Invalid authenticator or backup code.');
  }
  await saveSession(data.user, data.token);
  return { user: data.user, token: data.token, usedBackupCode: Boolean(data.usedBackupCode) };
}

export async function startMobileHandoff(
  params: {
    kind:
      | 'oauth_login'
      | 'oauth_link'
      | 'passkey_login'
      | 'passkey_step_up'
      | 'passkey_register'
      | 'passkey_unlock_e2ee';
    provider?: 'google' | 'github';
    challengeToken?: string;
    deviceLabel?: string;
  },
  token?: string | null
): Promise<{ handoffId: string; pollId: string; url: string }> {
  const res = await fetch(`${apiBase()}/api/auth/mobile-handoff`, {
    method: 'POST',
    headers: token ? authHeaders(token, true) : DEFAULT_HEADERS,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    handoffId?: string;
    pollId?: string;
    url?: string;
    error?: string;
  };
  if (!res.ok || !data.pollId || !data.url || !data.handoffId) {
    throw new Error(data.error ?? 'Could not start secure browser handoff.');
  }
  return { handoffId: data.handoffId, pollId: data.pollId, url: data.url };
}

export async function pollMobileAuth(pollId: string): Promise<MobilePollResult> {
  const res = await fetch(`${apiBase()}/api/auth/oauth/poll`, {
    method: 'POST',
    headers: DEFAULT_HEADERS,
    body: JSON.stringify({ pollId }),
  });
  if (!res.ok) return { status: 'pending' };
  const data = (await res.json().catch(() => ({}))) as MobilePollResult;
  return data.status === 'ready' ? data : { status: 'pending' };
}

export async function exchangeOAuthTicket(ticket: string): Promise<{ user: User; token: string }> {
  const res = await fetch(`${apiBase()}/api/auth/oauth/exchange`, {
    method: 'POST',
    headers: DEFAULT_HEADERS,
    body: JSON.stringify({ ticket }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    user?: User;
    token?: string;
    error?: string;
  };
  if (!res.ok || !data.user || !data.token) {
    throw new Error(data.error ?? 'Sign-in link expired. Please try again.');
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

// ── 2FA (Google Authenticator / TOTP) ────────────────────────────────────────

export async function fetchTwoFactorStatus(
  token: string
): Promise<{ enabled: boolean; backupCodesRemaining: number }> {
  const res = await fetch(`${apiBase()}/api/auth/2fa/status`, {
    headers: authHeaders(token, false),
  });
  const data = (await res.json().catch(() => ({}))) as {
    enabled?: boolean;
    backupCodesRemaining?: number;
  };
  if (!res.ok) throw new Error('Could not load 2FA status.');
  return {
    enabled: Boolean(data.enabled),
    backupCodesRemaining: Number(data.backupCodesRemaining ?? 0),
  };
}

export async function startTwoFactorSetup(
  token: string
): Promise<{ secret: string; otpauthUri: string; qrDataUrl: string }> {
  const res = await fetch(`${apiBase()}/api/auth/2fa/setup`, {
    method: 'POST',
    headers: authHeaders(token, true),
    body: JSON.stringify({}),
  });
  const data = (await res.json().catch(() => ({}))) as {
    secret?: string;
    otpauthUri?: string;
    qrDataUrl?: string;
    error?: string;
  };
  if (!res.ok || !data.secret || !data.qrDataUrl) {
    throw new Error(data.error ?? 'Could not start 2FA setup.');
  }
  return {
    secret: data.secret,
    otpauthUri: data.otpauthUri || '',
    qrDataUrl: data.qrDataUrl,
  };
}

export async function enableTwoFactor(
  token: string,
  code: string
): Promise<{ backupCodes: string[] }> {
  const res = await fetch(`${apiBase()}/api/auth/2fa/enable`, {
    method: 'POST',
    headers: authHeaders(token, true),
    body: JSON.stringify({ code: code.trim() }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    backupCodes?: string[];
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? 'Invalid 6-digit code.');
  return { backupCodes: Array.isArray(data.backupCodes) ? data.backupCodes : [] };
}

export async function disableTwoFactor(token: string, code: string): Promise<void> {
  const res = await fetch(`${apiBase()}/api/auth/2fa/disable`, {
    method: 'POST',
    headers: authHeaders(token, true),
    body: JSON.stringify({ code: code.trim() }),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? 'Could not disable 2FA.');
}

export async function regenerateBackupCodes(
  token: string,
  code: string
): Promise<{ backupCodes: string[]; backupCodesRemaining: number }> {
  const res = await fetch(`${apiBase()}/api/auth/2fa/backup-codes/regenerate`, {
    method: 'POST',
    headers: authHeaders(token, true),
    body: JSON.stringify({ code: code.trim() }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    backupCodes?: string[];
    backupCodesRemaining?: number;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? 'Could not regenerate backup codes.');
  return {
    backupCodes: Array.isArray(data.backupCodes) ? data.backupCodes : [],
    backupCodesRemaining: Number(data.backupCodesRemaining ?? 0),
  };
}

// ── Passkeys & Linked Accounts ───────────────────────────────────────────────

export async function fetchPasskeys(token: string): Promise<PasskeySummary[]> {
  const res = await fetch(`${apiBase()}/api/auth/passkeys`, {
    headers: authHeaders(token, false),
  });
  const data = (await res.json().catch(() => ({}))) as {
    passkeys?: Array<Partial<PasskeySummary> & { name?: string }>;
  };
  if (!res.ok || !Array.isArray(data.passkeys)) return [];
  return data.passkeys.map((pk) => ({
    id: String(pk.id ?? ''),
    label: String(pk.label || pk.name || 'Passkey'),
    deviceType: String(pk.deviceType || 'singleDevice'),
    backedUp: Boolean(pk.backedUp),
    createdAt: Number(pk.createdAt ?? 0),
    lastUsedAt: pk.lastUsedAt ? Number(pk.lastUsedAt) : undefined,
  }));
}

export async function deletePasskey(token: string, passkeyId: string): Promise<void> {
  const res = await fetch(`${apiBase()}/api/auth/passkeys/${encodeURIComponent(passkeyId)}`, {
    method: 'DELETE',
    headers: authHeaders(token, false),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? 'Could not remove passkey.');
}

export async function fetchLinkedAccounts(token: string): Promise<{
  accounts: LinkedAccountSummary[];
  hasPassword: boolean;
  providers: { google: boolean; github: boolean };
}> {
  const res = await fetch(`${apiBase()}/api/auth/linked-accounts`, {
    headers: authHeaders(token, false),
  });
  const data = (await res.json().catch(() => ({}))) as {
    accounts?: LinkedAccountSummary[];
    hasPassword?: boolean;
    providers?: { google: boolean; github: boolean };
  };
  if (!res.ok) {
    return { accounts: [], hasPassword: true, providers: { google: false, github: false } };
  }
  return {
    accounts: Array.isArray(data.accounts) ? data.accounts : [],
    hasPassword: Boolean(data.hasPassword),
    providers: {
      google: Boolean(data.providers?.google),
      github: Boolean(data.providers?.github),
    },
  };
}

export async function unlinkOAuthAccount(
  token: string,
  provider: 'google' | 'github'
): Promise<LinkedAccountSummary[]> {
  const res = await fetch(`${apiBase()}/api/auth/linked-accounts/${provider}`, {
    method: 'DELETE',
    headers: authHeaders(token, false),
  });
  const data = (await res.json().catch(() => ({}))) as {
    accounts?: LinkedAccountSummary[];
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? 'Could not unlink account.');
  return Array.isArray(data.accounts) ? data.accounts : [];
}

// ── End-to-End Encryption Sync Mode ──────────────────────────────────────────

export async function fetchE2eeSyncState(token: string): Promise<E2eeSyncState> {
  const res = await fetch(`${apiBase()}/api/users/me/e2ee-sync`, {
    headers: authHeaders(token, false),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<E2eeSyncState>;
  if (!res.ok) {
    throw new Error('Could not load encryption settings.');
  }
  return {
    syncMode: data.syncMode === 'current_device' ? 'current_device' : 'all_devices',
    e2eeKeyFingerprint: data.e2eeKeyFingerprint || '',
    hasSyncedBundle: Boolean(data.hasSyncedBundle),
    hasPasskeyVault: Boolean(data.hasPasskeyVault),
    hasPasskey: Boolean(data.hasPasskey),
    hasBackup: Boolean(data.hasBackup),
    bundle: data.bundle,
  };
}

export async function claimMobileE2eeUnlock(
  token: string,
  ticket: string
): Promise<{ bundle: unknown; syncMode: E2eeSyncMode; e2eeKeyFingerprint: string }> {
  const res = await fetch(`${apiBase()}/api/users/me/e2ee-passkey/mobile-claim`, {
    method: 'POST',
    headers: authHeaders(token, true),
    body: JSON.stringify({ ticket }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    bundle?: unknown;
    syncMode?: E2eeSyncMode;
    e2eeKeyFingerprint?: string;
    error?: string;
  };
  if (!res.ok || !data.bundle) {
    throw new Error(data.error ?? 'Could not unlock encrypted chat keys.');
  }
  return {
    bundle: data.bundle,
    syncMode: data.syncMode === 'current_device' ? 'current_device' : 'all_devices',
    e2eeKeyFingerprint: data.e2eeKeyFingerprint || '',
  };
}

export async function updateE2eeSyncMode(
  token: string,
  syncMode: E2eeSyncMode
): Promise<{ user?: User; syncMode: E2eeSyncMode }> {
  const res = await fetch(`${apiBase()}/api/users/me/e2ee-sync-mode`, {
    method: 'PUT',
    headers: authHeaders(token, true),
    body: JSON.stringify({ syncMode }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    user?: User;
    syncMode?: E2eeSyncMode;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? 'Could not update encryption visibility mode.');
  return {
    user: data.user,
    syncMode: data.syncMode === 'current_device' ? 'current_device' : 'all_devices',
  };
}

export async function removeE2eePasskeyVault(token: string): Promise<User | undefined> {
  const res = await fetch(`${apiBase()}/api/users/me/e2ee-passkey-vault`, {
    method: 'DELETE',
    headers: authHeaders(token, false),
  });
  const data = (await res.json().catch(() => ({}))) as { user?: User; error?: string };
  if (!res.ok) throw new Error(data.error ?? 'Could not disable passkey unlock.');
  return data.user;
}

export async function fetchMe(token: string): Promise<User | null> {
  try {
    const res = await fetch(`${apiBase()}/api/auth/me`, {
      headers: authHeaders(token, false),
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
      headers: authHeaders(token, true),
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
