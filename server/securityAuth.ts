import crypto from 'node:crypto';
import fsSync from 'node:fs';
import path from 'node:path';
import type { Request } from 'express';
import QRCode from 'qrcode';

export type OAuthProvider = 'google' | 'github';

export const OAUTH_STATE_COOKIE_NAME = 'oauth_state_nonce';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_TICKET_TTL_MS = 2 * 60 * 1000;
const TWO_FACTOR_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const WEBAUTHN_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_PENDING_ENTRIES = 5000;

export interface PendingOAuthState {
  provider: OAuthProvider;
  nonceHash: string;
  codeVerifier?: string;
  mode: 'login' | 'link';
  linkUserId?: string;
  pollId?: string;
  createdAt: number;
}

export interface PendingOAuthPollResult {
  type:
    | 'OAUTH_AUTH_SUCCESS'
    | 'OAUTH_2FA_REQUIRED'
    | 'OAUTH_LINK_SUCCESS'
    | 'OAUTH_AUTH_ERROR'
    | 'PASSKEY_AUTH_SUCCESS'
    | 'PASSKEY_REGISTER_SUCCESS'
    | 'E2EE_UNLOCK_SUCCESS';
  provider?: OAuthProvider;
  ticket?: string;
  challengeToken?: string;
  methods?: { totp: boolean; passkey: boolean };
  error?: string;
  passkeyName?: string;
  e2eeSyncMode?: 'all_devices' | 'current_device';
  e2eeUnlockTicket?: string;
  createdAt: number;
}

export interface PendingE2eeUnlockTicket {
  userId: string;
  syncMode: 'all_devices' | 'current_device';
  createdAt: number;
}

export interface PendingMobileCallSession {
  userId: string;
  roomId: string;
  roomName: string;
  callId: string;
  kind: 'audio' | 'video';
  livekitUrl: string;
  livekitToken: string;
  displayName: string;
  peerName: string;
  peerAvatar?: string;
  createdAt: number;
}

export type MobileAuthHandoffKind =
  | 'oauth_login'
  | 'oauth_link'
  | 'passkey_login'
  | 'passkey_step_up'
  | 'passkey_register'
  | 'passkey_unlock_e2ee';

export interface MobileAuthHandoff {
  kind: MobileAuthHandoffKind;
  pollId: string;
  provider?: OAuthProvider;
  userId?: string;
  challengeToken?: string;
  deviceLabel?: string;
  createdAt: number;
}

export interface PendingOAuthTicket {
  provider: OAuthProvider;
  userId: string;
  isNewUser: boolean;
  mode: 'login' | 'link';
  createdAt: number;
}

export interface PendingTwoFactorChallenge {
  userId: string;
  provider?: OAuthProvider;
  isNewUser?: boolean;
  methods?: { totp: boolean; passkey: boolean };
  createdAt: number;
}

export interface PendingWebAuthnChallenge {
  challenge: string;
  userId?: string;
  mode: 'register' | 'login';
  createdAt: number;
}

interface SecurityAuthStores {
  oauthStates: Map<string, PendingOAuthState>;
  oauthPolls: Map<string, PendingOAuthPollResult>;
  oauthTickets: Map<string, PendingOAuthTicket>;
  twoFactorChallenges: Map<string, PendingTwoFactorChallenge>;
  webAuthnChallenges: Map<string, PendingWebAuthnChallenge>;
  mobileHandoffs: Map<string, MobileAuthHandoff>;
  e2eeUnlockTickets: Map<string, PendingE2eeUnlockTicket>;
  mobileCallSessions: Map<string, PendingMobileCallSession>;
}

const globalRef = globalThis as typeof globalThis & {
  __chezaSecurityAuthStores?: SecurityAuthStores;
};

function getStores(): SecurityAuthStores {
  if (!globalRef.__chezaSecurityAuthStores) {
    globalRef.__chezaSecurityAuthStores = {
      oauthStates: new Map(),
      oauthPolls: new Map(),
      oauthTickets: new Map(),
      twoFactorChallenges: new Map(),
      webAuthnChallenges: new Map(),
      mobileHandoffs: new Map(),
      e2eeUnlockTickets: new Map(),
      mobileCallSessions: new Map(),
    };
  }
  if (!globalRef.__chezaSecurityAuthStores.oauthPolls) {
    globalRef.__chezaSecurityAuthStores.oauthPolls = new Map();
  }
  if (!globalRef.__chezaSecurityAuthStores.mobileHandoffs) {
    globalRef.__chezaSecurityAuthStores.mobileHandoffs = new Map();
  }
  if (!globalRef.__chezaSecurityAuthStores.e2eeUnlockTickets) {
    globalRef.__chezaSecurityAuthStores.e2eeUnlockTickets = new Map();
  }
  if (!globalRef.__chezaSecurityAuthStores.mobileCallSessions) {
    globalRef.__chezaSecurityAuthStores.mobileCallSessions = new Map();
  }
  return globalRef.__chezaSecurityAuthStores;
}

function pruneMap<T extends { createdAt: number }>(map: Map<string, T>, ttlMs: number): void {
  const now = Date.now();
  for (const [key, value] of map) {
    if (now - value.createdAt > ttlMs) {
      map.delete(key);
    }
  }
  if (map.size > MAX_PENDING_ENTRIES) {
    const excess = map.size - MAX_PENDING_ENTRIES;
    let removed = 0;
    for (const key of map.keys()) {
      map.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function cleanEnvValue(value: string | undefined): string {
  const trimmed = (value || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function getAppUrl(): string {
  const raw =
    cleanEnvValue(process.env.APP_URL) ||
    cleanEnvValue(process.env.PUBLIC_URL) ||
    cleanEnvValue(process.env.CLIENT_URL) ||
    cleanEnvValue(process.env.RENDER_EXTERNAL_URL) ||
    '';
  return raw.replace(/\/+$/, '');
}

export function getOAuthRedirectUri(): string {
  const base = getAppUrl();
  if (!base) return '';
  return `${base}/auth/callback`;
}

export function getProviderCredentials(provider: OAuthProvider): {
  clientId: string;
  clientSecret: string;
} {
  if (provider === 'google') {
    return {
      clientId: cleanEnvValue(process.env.GOOGLE_CLIENT_ID),
      clientSecret: cleanEnvValue(process.env.GOOGLE_CLIENT_SECRET),
    };
  }
  return {
    clientId: cleanEnvValue(process.env.GITHUB_CLIENT_ID),
    clientSecret: cleanEnvValue(process.env.GITHUB_CLIENT_SECRET),
  };
}

export function getMissingOAuthEnvVars(provider: OAuthProvider): string[] {
  const missing: string[] = [];
  const { clientId, clientSecret } = getProviderCredentials(provider);
  const prefix = provider === 'google' ? 'GOOGLE' : 'GITHUB';
  if (!clientId) missing.push(`${prefix}_CLIENT_ID`);
  if (!clientSecret) missing.push(`${prefix}_CLIENT_SECRET`);
  if (!getAppUrl()) missing.push('APP_URL');
  return missing;
}

export function isOAuthProviderConfigured(provider: OAuthProvider): boolean {
  return getMissingOAuthEnvVars(provider).length === 0;
}

export function getConfiguredProviders(): { google: boolean; github: boolean } {
  return {
    google: isOAuthProviderConfigured('google'),
    github: isOAuthProviderConfigured('github'),
  };
}

export function parseCookieValue(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  const parts = header.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key !== name) continue;
    const raw = part.slice(eqIdx + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

export function buildOAuthStateCookie(nonce: string): string {
  return `${OAUTH_STATE_COOKIE_NAME}=${encodeURIComponent(nonce)}; Max-Age=600; HttpOnly; Secure; SameSite=None; Path=/auth/callback`;
}

export function clearOAuthStateCookie(): string {
  return `${OAUTH_STATE_COOKIE_NAME}=; Max-Age=0; HttpOnly; Secure; SameSite=None; Path=/auth/callback`;
}

export function generateCodeVerifier(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function generateCodeChallenge(verifier: string): string {
  return crypto.createHash('sha256').update(verifier, 'ascii').digest('base64url');
}

export function createPendingOAuthState(input: {
  provider: OAuthProvider;
  mode: 'login' | 'link';
  linkUserId?: string;
  pollId?: string;
}): { state: string; nonce: string; pollId: string; codeVerifier?: string; codeChallenge?: string } {
  const stores = getStores();
  pruneMap(stores.oauthStates, OAUTH_STATE_TTL_MS);

  const state = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(24).toString('base64url');
  const pollId = input.pollId && input.pollId.length >= 16
    ? input.pollId
    : crypto.randomBytes(32).toString('base64url');
  const nonceHash = sha256Hex(nonce);

  const entry: PendingOAuthState = {
    provider: input.provider,
    nonceHash,
    mode: input.mode,
    linkUserId: input.linkUserId,
    pollId,
    createdAt: Date.now(),
  };

  let codeVerifier: string | undefined;
  let codeChallenge: string | undefined;
  if (input.provider === 'google') {
    codeVerifier = generateCodeVerifier();
    codeChallenge = generateCodeChallenge(codeVerifier);
    entry.codeVerifier = codeVerifier;
  }

  stores.oauthStates.set(state, entry);
  return { state, nonce, pollId, codeVerifier, codeChallenge };
}

export function consumePendingOAuthState(
  state: string,
  cookieNonce: string | null
): PendingOAuthState | null {
  const stores = getStores();
  pruneMap(stores.oauthStates, OAUTH_STATE_TTL_MS);

  if (!state) return null;
  const entry = stores.oauthStates.get(state);
  if (!entry) return null;
  stores.oauthStates.delete(state);

  if (Date.now() - entry.createdAt > OAUTH_STATE_TTL_MS) return null;
  if (!cookieNonce || !safeEqualStrings(sha256Hex(cookieNonce), entry.nonceHash)) return null;
  return entry;
}

export function recordOAuthPollResult(
  pollId: string | undefined,
  result: Omit<PendingOAuthPollResult, 'createdAt'>
): void {
  if (!pollId) return;
  const stores = getStores();
  pruneMap(stores.oauthPolls, OAUTH_TICKET_TTL_MS);
  stores.oauthPolls.set(pollId, { ...result, createdAt: Date.now() });
}

export function consumeOAuthPollResult(pollId: string): PendingOAuthPollResult | null {
  if (!pollId) return null;
  const stores = getStores();
  pruneMap(stores.oauthPolls, OAUTH_TICKET_TTL_MS);
  const entry = stores.oauthPolls.get(pollId);
  if (!entry) return null;
  stores.oauthPolls.delete(pollId);
  if (Date.now() - entry.createdAt > OAUTH_TICKET_TTL_MS) return null;
  return entry;
}

const MOBILE_HANDOFF_TTL_MS = 5 * 60 * 1000;

export function createMobileAuthHandoff(
  input: Omit<MobileAuthHandoff, 'pollId' | 'createdAt'>
): { handoffId: string; pollId: string } {
  const stores = getStores();
  pruneMap(stores.mobileHandoffs, MOBILE_HANDOFF_TTL_MS);
  const handoffId = crypto.randomBytes(24).toString('base64url');
  const pollId = crypto.randomBytes(32).toString('base64url');
  stores.mobileHandoffs.set(handoffId, {
    ...input,
    pollId,
    createdAt: Date.now(),
  });
  return { handoffId, pollId };
}

export function peekMobileAuthHandoff(handoffId: string): MobileAuthHandoff | null {
  if (!handoffId) return null;
  const stores = getStores();
  pruneMap(stores.mobileHandoffs, MOBILE_HANDOFF_TTL_MS);
  const entry = stores.mobileHandoffs.get(handoffId);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > MOBILE_HANDOFF_TTL_MS) {
    stores.mobileHandoffs.delete(handoffId);
    return null;
  }
  return entry;
}

export function consumeMobileAuthHandoff(handoffId: string): MobileAuthHandoff | null {
  const entry = peekMobileAuthHandoff(handoffId);
  if (!entry) return null;
  getStores().mobileHandoffs.delete(handoffId);
  return entry;
}

export function createOAuthHandoffTicket(input: {
  provider: OAuthProvider;
  userId: string;
  isNewUser: boolean;
  mode: 'login' | 'link';
}): string {
  const stores = getStores();
  pruneMap(stores.oauthTickets, OAUTH_TICKET_TTL_MS);

  const ticket = crypto.randomBytes(32).toString('base64url');
  stores.oauthTickets.set(ticket, {
    provider: input.provider,
    userId: input.userId,
    isNewUser: input.isNewUser,
    mode: input.mode,
    createdAt: Date.now(),
  });
  return ticket;
}

export function consumeOAuthHandoffTicket(ticket: string): PendingOAuthTicket | null {
  const stores = getStores();
  pruneMap(stores.oauthTickets, OAUTH_TICKET_TTL_MS);

  if (!ticket) return null;
  const entry = stores.oauthTickets.get(ticket);
  if (!entry) return null;
  stores.oauthTickets.delete(ticket);

  if (Date.now() - entry.createdAt > OAUTH_TICKET_TTL_MS) return null;
  return entry;
}

export function createTwoFactorChallenge(input: {
  userId: string;
  provider?: OAuthProvider;
  isNewUser?: boolean;
  methods?: { totp: boolean; passkey: boolean };
}): string {
  const stores = getStores();
  pruneMap(stores.twoFactorChallenges, TWO_FACTOR_CHALLENGE_TTL_MS);

  const token = crypto.randomBytes(32).toString('base64url');
  stores.twoFactorChallenges.set(token, {
    userId: input.userId,
    provider: input.provider,
    isNewUser: input.isNewUser,
    methods: input.methods,
    createdAt: Date.now(),
  });
  return token;
}

export function peekTwoFactorChallenge(token: string): PendingTwoFactorChallenge | null {
  const stores = getStores();
  pruneMap(stores.twoFactorChallenges, TWO_FACTOR_CHALLENGE_TTL_MS);
  if (!token) return null;
  const entry = stores.twoFactorChallenges.get(token);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > TWO_FACTOR_CHALLENGE_TTL_MS) {
    stores.twoFactorChallenges.delete(token);
    return null;
  }
  return entry;
}

export function consumeTwoFactorChallenge(token: string): PendingTwoFactorChallenge | null {
  const entry = peekTwoFactorChallenge(token);
  if (!entry) return null;
  getStores().twoFactorChallenges.delete(token);
  return entry;
}

export function createWebAuthnChallenge(input: {
  challenge: string;
  userId?: string;
  mode: 'register' | 'login';
}): string {
  const stores = getStores();
  pruneMap(stores.webAuthnChallenges, WEBAUTHN_CHALLENGE_TTL_MS);

  const id = crypto.randomBytes(24).toString('base64url');
  stores.webAuthnChallenges.set(id, {
    challenge: input.challenge,
    userId: input.userId,
    mode: input.mode,
    createdAt: Date.now(),
  });
  return id;
}

export function consumeWebAuthnChallenge(
  id: string,
  expectedMode: 'register' | 'login',
  expectedUserId?: string
): PendingWebAuthnChallenge | null {
  const stores = getStores();
  pruneMap(stores.webAuthnChallenges, WEBAUTHN_CHALLENGE_TTL_MS);
  if (!id) return null;
  const entry = stores.webAuthnChallenges.get(id);
  if (!entry) return null;
  stores.webAuthnChallenges.delete(id);

  if (Date.now() - entry.createdAt > WEBAUTHN_CHALLENGE_TTL_MS) return null;
  if (entry.mode !== expectedMode) return null;
  if (expectedUserId && entry.userId !== expectedUserId) return null;
  return entry;
}

export function buildGoogleAuthUrl(params: {
  state: string;
  codeChallenge: string;
  redirectUri: string;
}): string {
  const { clientId } = getProviderCredentials('google');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('prompt', 'select_account');
  return url.toString();
}

export function buildGitHubAuthUrl(params: { state: string; redirectUri: string }): string {
  const { clientId } = getProviderCredentials('github');
  const url = new URL('https://github.com/login/oauth/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', 'read:user user:email');
  url.searchParams.set('state', params.state);
  url.searchParams.set('allow_signup', 'true');
  return url.toString();
}

export interface OAuthProfile {
  provider: OAuthProvider;
  providerAccountId: string;
  email: string;
  emailVerified: boolean;
  name: string;
  avatarUrl?: string;
}

export async function exchangeGoogleCode(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<OAuthProfile> {
  const { clientId, clientSecret } = getProviderCredentials('google');
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: params.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: params.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: params.codeVerifier,
    }),
  });

  if (!tokenRes.ok) {
    throw new Error(`Google token exchange failed (${tokenRes.status})`);
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    throw new Error('Google did not return an access token');
  }

  const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!profileRes.ok) {
    throw new Error(`Google profile lookup failed (${profileRes.status})`);
  }

  const profile = (await profileRes.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    given_name?: string;
    picture?: string;
  };
  if (!profile.sub) {
    throw new Error('Google profile is missing subject identifier');
  }

  const email = (profile.email || '').trim().toLowerCase();
  const displayName =
    (profile.name || profile.given_name || email.split('@')[0] || 'ChezaDM User').trim();

  return {
    provider: 'google',
    providerAccountId: String(profile.sub),
    email,
    emailVerified: Boolean(profile.email_verified),
    name: displayName,
    avatarUrl: profile.picture?.trim() || undefined,
  };
}

export async function exchangeGitHubCode(params: {
  code: string;
  redirectUri: string;
}): Promise<OAuthProfile> {
  const { clientId, clientSecret } = getProviderCredentials('github');
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code: params.code,
      redirect_uri: params.redirectUri,
    }),
  });

  if (!tokenRes.ok) {
    throw new Error(`GitHub token exchange failed (${tokenRes.status})`);
  }

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };
  if (!tokenData.access_token) {
    throw new Error(tokenData.error_description || tokenData.error || 'GitHub token missing');
  }

  const headers = {
    Authorization: `Bearer ${tokenData.access_token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'ChezaDM-Auth',
  };

  const userRes = await fetch('https://api.github.com/user', { headers });
  if (!userRes.ok) {
    throw new Error(`GitHub profile lookup failed (${userRes.status})`);
  }

  const ghUser = (await userRes.json()) as {
    id?: number;
    login?: string;
    name?: string | null;
    email?: string | null;
    avatar_url?: string | null;
  };
  if (!ghUser.id) {
    throw new Error('GitHub profile is missing account ID');
  }

  let email = (ghUser.email || '').trim().toLowerCase();
  let emailVerified = false;

  const emailsRes = await fetch('https://api.github.com/user/emails', { headers });
  if (emailsRes.ok) {
    const emails = (await emailsRes.json()) as Array<{
      email: string;
      primary: boolean;
      verified: boolean;
    }>;
    const primaryVerified = emails.find((e) => e.primary && e.verified);
    const anyVerified = emails.find((e) => e.verified);
    const chosen = primaryVerified || anyVerified || emails[0];
    if (chosen?.email) {
      email = chosen.email.trim().toLowerCase();
      emailVerified = Boolean(chosen.verified);
    }
  }

  const displayName = (ghUser.name || ghUser.login || email.split('@')[0] || 'GitHub User').trim();
  return {
    provider: 'github',
    providerAccountId: String(ghUser.id),
    email,
    emailVerified,
    name: displayName,
    avatarUrl: ghUser.avatar_url?.trim() || undefined,
  };
}

// =========================================================================
// AES-256-GCM Secret Encryption for TOTP Secrets at Rest
// =========================================================================

const AUTH_SECRET_FILE = path.resolve(process.cwd(), 'data', '.auth_encryption_secret');
let cachedEncryptionKey: Buffer | null = null;

function getEncryptionKey(): Buffer {
  if (cachedEncryptionKey) return cachedEncryptionKey;
  const fromEnv =
    process.env.AUTH_ENCRYPTION_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.DATABASE_URL?.trim();
  if (fromEnv) {
    cachedEncryptionKey = crypto
      .createHash('sha256')
      .update(`chezadm-auth-v1:${fromEnv}`, 'utf8')
      .digest();
    return cachedEncryptionKey;
  }
  try {
    const existing = fsSync.readFileSync(AUTH_SECRET_FILE, 'utf8').trim();
    if (existing.length >= 64) {
      cachedEncryptionKey = Buffer.from(existing.slice(0, 64), 'hex');
      return cachedEncryptionKey;
    }
  } catch {
    // create below
  }
  const generated = crypto.randomBytes(32);
  try {
    fsSync.mkdirSync(path.dirname(AUTH_SECRET_FILE), { recursive: true });
    fsSync.writeFileSync(AUTH_SECRET_FILE, generated.toString('hex'), { mode: 0o600 });
  } catch {
    // in-memory fallback if filesystem is read-only
  }
  cachedEncryptionKey = generated;
  return cachedEncryptionKey;
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string): string | null {
  if (!payload) return null;
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const key = getEncryptionKey();
    const iv = Buffer.from(parts[1], 'hex');
    const tag = Buffer.from(parts[2], 'hex');
    const ciphertext = Buffer.from(parts[3], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

// =========================================================================
// RFC 4648 Base32 + RFC 6238 TOTP (Google Authenticator compatible)
// =========================================================================

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function encodeBase32(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[\s=-]+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error('Invalid Base32 character');
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return encodeBase32(crypto.randomBytes(20));
}

function hotp(secretKey: Buffer, counter: number): string {
  const counterBuf = Buffer.alloc(8);
  let value = BigInt(counter);
  for (let i = 7; i >= 0; i--) {
    counterBuf[i] = Number(value & 0xffn);
    value >>= 8n;
  }
  const digest = crypto.createHmac('sha1', secretKey).update(counterBuf).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  codeInput: string,
  lastUsedStep?: number | null,
  window = 1
): { valid: boolean; step: number } {
  const normalized = codeInput.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) {
    return { valid: false, step: 0 };
  }
  let secretKey: Buffer;
  try {
    secretKey = decodeBase32(secretBase32);
  } catch {
    return { valid: false, step: 0 };
  }
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  for (let offset = -window; offset <= window; offset++) {
    const step = currentStep + offset;
    if (typeof lastUsedStep === 'number' && step <= lastUsedStep) {
      continue;
    }
    const candidate = hotp(secretKey, step);
    if (safeEqualStrings(candidate, normalized)) {
      return { valid: true, step };
    }
  }
  return { valid: false, step: 0 };
}

export function buildOtpAuthUri(params: {
  secret: string;
  accountName: string;
  issuer?: string;
}): string {
  const issuer = params.issuer || 'ChezaDM';
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(params.accountName)}`;
  return `otpauth://totp/${label}?secret=${encodeURIComponent(params.secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export async function generateQrDataUrl(otpauthUri: string): Promise<string> {
  return QRCode.toDataURL(otpauthUri, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#111827',
      light: '#FFFFFF',
    },
  });
}

// =========================================================================
// 2FA Backup Recovery Codes
// =========================================================================

interface StoredBackupCode {
  salt: string;
  hash: string;
}

const BACKUP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomBackupSegment(len = 4): string {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += BACKUP_ALPHABET[bytes[i] % BACKUP_ALPHABET.length];
  }
  return out;
}

export function normalizeBackupCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function hashBackupCode(normalized: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${normalized}`, 'utf8').digest('hex');
}

export function generateBackupCodes(count = 8): {
  plainCodes: string[];
  hashedJson: string;
} {
  const plainCodes: string[] = [];
  const stored: StoredBackupCode[] = [];
  for (let i = 0; i < count; i++) {
    const code = `${randomBackupSegment(4)}-${randomBackupSegment(4)}`;
    const normalized = normalizeBackupCode(code);
    const salt = crypto.randomBytes(12).toString('hex');
    plainCodes.push(code);
    stored.push({ salt, hash: hashBackupCode(normalized, salt) });
  }
  return { plainCodes, hashedJson: JSON.stringify(stored) };
}

export function countBackupCodes(hashedJson: string | null | undefined): number {
  if (!hashedJson) return 0;
  try {
    const parsed = JSON.parse(hashedJson);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

export function consumeBackupCode(
  hashedJson: string | null | undefined,
  inputCode: string
): { matched: boolean; remainingJson: string; remainingCount: number } {
  if (!hashedJson) {
    return { matched: false, remainingJson: '[]', remainingCount: 0 };
  }
  const normalized = normalizeBackupCode(inputCode);
  if (normalized.length < 6) {
    return { matched: false, remainingJson: hashedJson, remainingCount: countBackupCodes(hashedJson) };
  }
  let list: StoredBackupCode[] = [];
  try {
    const parsed = JSON.parse(hashedJson);
    if (Array.isArray(parsed)) list = parsed;
  } catch {
    return { matched: false, remainingJson: '[]', remainingCount: 0 };
  }
  let matchIdx = -1;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || typeof item.salt !== 'string' || typeof item.hash !== 'string') continue;
    if (safeEqualStrings(hashBackupCode(normalized, item.salt), item.hash)) {
      matchIdx = i;
      break;
    }
  }
  if (matchIdx === -1) {
    return { matched: false, remainingJson: hashedJson, remainingCount: list.length };
  }
  const remaining = list.filter((_, idx) => idx !== matchIdx);
  return {
    matched: true,
    remainingJson: JSON.stringify(remaining),
    remainingCount: remaining.length,
  };
}

// =========================================================================
// WebAuthn Relying Party Config
// =========================================================================

export function resolveWebAuthnRpConfig(req: Request): {
  rpID: string;
  rpName: string;
  expectedOrigins: string[];
} {
  const appUrl = getAppUrl();
  const originSet = new Set<string>();
  let rpID = 'localhost';

  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      rpID = parsed.hostname;
      originSet.add(parsed.origin);
    } catch {
      // ignore invalid APP_URL
    }
  }

  const reqOrigin = req.get('origin')?.trim();
  if (reqOrigin) {
    try {
      const parsed = new URL(reqOrigin);
      if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        if (!appUrl) {
          rpID = parsed.hostname;
        }
        originSet.add(parsed.origin);
      }
    } catch {
      // ignore invalid origin
    }
  }

  if (originSet.size === 0) {
    const host = (req.get('x-forwarded-host') || req.get('host') || 'localhost:3000').split(',')[0].trim();
    const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
    try {
      const parsed = new URL(`${proto}://${host}`);
      rpID = parsed.hostname;
      originSet.add(parsed.origin);
    } catch {
      originSet.add('http://localhost:3000');
    }
  }

  return {
    rpID,
    rpName: 'ChezaDM',
    expectedOrigins: Array.from(originSet),
  };
}

// =========================================================================
// OAuth Popup Callback HTML Renderer (Safe escaping, no raw tokens)
// =========================================================================

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function renderOAuthCallbackHtml(
  payload: Record<string, unknown>,
  options: { title: string; message: string; isError?: boolean }
): string {
  const appUrl = getAppUrl();
  let targetOrigin = '*';
  if (appUrl) {
    try {
      targetOrigin = new URL(appUrl).origin;
    } catch {
      targetOrigin = '*';
    }
  }
  const serializedPayload = safeJsonForInlineScript(payload);
  const serializedOrigin = safeJsonForInlineScript(targetOrigin);
  const safeTitle = escapeHtml(options.title);
  const safeMessage = escapeHtml(options.message);
  const accent = options.isError ? '#ef4444' : '#10b981';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #0b1120;
      color: #f8fafc;
      padding: 24px;
      text-align: center;
    }
    .card {
      max-width: 360px;
      width: 100%;
      background: #111827;
      border: 1px solid #1f2937;
      border-radius: 16px;
      padding: 28px 24px;
    }
    .dot {
      width: 14px;
      height: 14px;
      border-radius: 9999px;
      background: ${accent};
      margin: 0 auto 14px;
    }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 14px; color: #94a3b8; margin: 0; line-height: 1.5; }
    button {
      margin-top: 18px;
      background: #1e293b;
      color: #f8fafc;
      border: 1px solid #334155;
      border-radius: 10px;
      padding: 10px 18px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="dot"></div>
    <h1>${safeTitle}</h1>
    <p>${safeMessage}</p>
    <button type="button" onclick="window.close()">Close window</button>
  </div>
  <script>
    (function () {
      var payload = ${serializedPayload};
      var origin = ${serializedOrigin};
      var posted = false;
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, origin === '*' ? window.location.origin : origin);
          posted = true;
        }
      } catch (e) {}
      ${
        options.isError
          ? '// Keep error popup open so the user can read the message.'
          : `setTimeout(function () {
        try { window.close(); } catch (e) {}
      }, posted ? 350 : 900);`
      }
    })();
  </script>
</body>
</html>`;
}

export function createE2eeUnlockTicket(params: {
  userId: string;
  syncMode: 'all_devices' | 'current_device';
}): string {
  const { e2eeUnlockTickets } = getStores();
  pruneMap(e2eeUnlockTickets, OAUTH_TICKET_TTL_MS);
  const ticket = crypto.randomBytes(32).toString('base64url');
  e2eeUnlockTickets.set(sha256Hex(ticket), {
    userId: params.userId,
    syncMode: params.syncMode,
    createdAt: Date.now(),
  });
  return ticket;
}

export function consumeE2eeUnlockTicket(
  ticket: string,
  expectedUserId: string
): PendingE2eeUnlockTicket | null {
  const trimmed = String(ticket || '').trim();
  if (!trimmed) return null;
  const { e2eeUnlockTickets } = getStores();
  pruneMap(e2eeUnlockTickets, OAUTH_TICKET_TTL_MS);
  const hash = sha256Hex(trimmed);
  const entry = e2eeUnlockTickets.get(hash);
  if (!entry) return null;
  if (!safeEqualStrings(entry.userId, expectedUserId)) {
    return null;
  }
  e2eeUnlockTickets.delete(hash);
  return entry;
}

const MOBILE_CALL_SESSION_TTL_MS = 2 * 60 * 1000;

export function createMobileCallSession(
  params: Omit<PendingMobileCallSession, 'createdAt'>
): string {
  const { mobileCallSessions } = getStores();
  pruneMap(mobileCallSessions, MOBILE_CALL_SESSION_TTL_MS);
  const ticket = crypto.randomBytes(32).toString('base64url');
  mobileCallSessions.set(sha256Hex(ticket), {
    ...params,
    createdAt: Date.now(),
  });
  return ticket;
}

export function consumeMobileCallSession(ticket: string): PendingMobileCallSession | null {
  const trimmed = String(ticket || '').trim();
  if (!trimmed) return null;
  const { mobileCallSessions } = getStores();
  pruneMap(mobileCallSessions, MOBILE_CALL_SESSION_TTL_MS);
  const hash = sha256Hex(trimmed);
  const entry = mobileCallSessions.get(hash);
  if (!entry) return null;
  mobileCallSessions.delete(hash);
  return entry;
}
