import crypto from 'node:crypto';
import type express from 'express';
import {
  getDefaultExecutor,
  hashToken,
  isPostgresMode,
  mapUserRow,
  type UserRecord,
} from './db.ts';
import { decryptSecret as decryptLegacySecret, encryptSecret as encryptLegacySecret } from './securityAuth.ts';
import type { UserRole, UserStatus } from '../types.ts';

export type AdminRole = 'super_admin' | 'admin' | 'moderator' | 'support' | 'finance';

export type AdminPermission =
  | 'users:read'
  | 'users:suspend'
  | 'users:reset'
  | 'users:delete'
  | 'rooms:manage'
  | 'reports:review'
  | 'themes:read'
  | 'themes:write'
  | 'themes:grant'
  | 'payments:read'
  | 'payments:refund'
  | 'announcements:send'
  | 'flags:write'
  | 'settings:write'
  | 'admins:manage'
  | 'audit:read'
  | 'scam:read'
  | 'scam:rules:write'
  | 'scam:reports:review'
  | 'alerts:publish'
  | 'verification:review'
  | 'verification:revoke'
  | 'chamas:read'
  | 'chamas:inspect'
  | 'chamas:suspend'
  | 'plans:write';

export const ADMIN_ROLES: readonly AdminRole[] = [
  'super_admin',
  'admin',
  'moderator',
  'support',
  'finance',
];

export const ALL_ADMIN_PERMISSIONS: readonly AdminPermission[] = [
  'users:read',
  'users:suspend',
  'users:reset',
  'users:delete',
  'rooms:manage',
  'reports:review',
  'themes:read',
  'themes:write',
  'themes:grant',
  'payments:read',
  'payments:refund',
  'announcements:send',
  'flags:write',
  'settings:write',
  'admins:manage',
  'audit:read',
  'scam:read',
  'scam:rules:write',
  'scam:reports:review',
  'alerts:publish',
  'verification:review',
  'verification:revoke',
  'chamas:read',
  'chamas:inspect',
  'chamas:suspend',
  'plans:write',
];

export const ROLE_PERMISSIONS: Record<UserRole, readonly AdminPermission[]> = {
  super_admin: ALL_ADMIN_PERMISSIONS,
  admin: [
    'users:read',
    'users:suspend',
    'users:reset',
    'users:delete',
    'rooms:manage',
    'reports:review',
    'themes:read',
    'themes:write',
    'themes:grant',
    'payments:read',
    'payments:refund',
    'announcements:send',
    'flags:write',
    'audit:read',
    'scam:read',
    'scam:rules:write',
    'scam:reports:review',
    'alerts:publish',
    'verification:review',
    'verification:revoke',
    'chamas:read',
    'chamas:inspect',
    'chamas:suspend',
  ],
  moderator: [
    'users:read',
    'users:suspend',
    'rooms:manage',
    'reports:review',
    'audit:read',
    'scam:read',
    'scam:reports:review',
    'alerts:publish',
    'chamas:read',
    'chamas:suspend',
  ],
  support: [
    'users:read',
    'users:reset',
    'reports:review',
    'themes:read',
    'payments:read',
    'announcements:send',
    'scam:read',
    'scam:reports:review',
    'verification:review',
    'chamas:read',
  ],
  finance: [
    'users:read',
    'payments:read',
    'payments:refund',
    'themes:read',
    'themes:grant',
    'audit:read',
    'chamas:read',
    'plans:write',
  ],
  user: [],
};

export const ADMIN_SESSION_IDLE_MS = 30 * 60 * 1000;
export const ADMIN_SESSION_ABSOLUTE_MS = 8 * 60 * 60 * 1000;
export const ADMIN_REAUTH_WINDOW_MS = 10 * 60 * 1000;
export const ADMIN_CSRF_COOKIE_NAME = 'chezadm_csrf';
export const SESSION_COOKIE_NAME = 'chezadm_session';

export function isAdminRole(role?: string | null): role is AdminRole {
  return (
    role === 'super_admin' ||
    role === 'admin' ||
    role === 'moderator' ||
    role === 'support' ||
    role === 'finance'
  );
}

export function hasPermission(role: string | undefined | null, permission: AdminPermission): boolean {
  if (!role) return false;
  const list = ROLE_PERMISSIONS[role as UserRole];
  if (!list) return false;
  return list.includes(permission);
}

export function isAdmin2faRequired(): boolean {
  const raw = (process.env.ADMIN_REQUIRE_2FA ?? 'true').trim().toLowerCase();
  return raw !== 'false' && raw !== '0' && raw !== 'no';
}

// =========================================================================
// Reserved Usernames
// =========================================================================

const RESERVED_USERNAMES = new Set([
  'chezadm',
  'cheza',
  'chezadmin',
  'admin',
  'administrator',
  'root',
  'support',
  'staff',
  'moderator',
  'system',
  'security',
  'billing',
  'api',
  'null',
  'undefined',
]);

function normalizeLeetspeak(value: string, oneAs: 'i' | 'l'): string {
  return value
    .replace(/0/g, 'o')
    .replace(/1/g, oneAs)
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's');
}

export function isReservedUsername(raw: string): boolean {
  if (typeof raw !== 'string') return false;
  const nfkc = raw.normalize('NFKC').trim().replace(/^@+/, '').toLowerCase();
  if (!nfkc) return false;
  const noSep = nfkc.replace(/[._\-\s]+/g, '');
  if (!noSep) return false;
  const noTrailingDigits = noSep.replace(/\d+$/, '');
  const candidates = [
    nfkc,
    noSep,
    noTrailingDigits,
    normalizeLeetspeak(noSep, 'i'),
    normalizeLeetspeak(noSep, 'l'),
    normalizeLeetspeak(noTrailingDigits, 'i'),
    normalizeLeetspeak(noTrailingDigits, 'l'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (RESERVED_USERNAMES.has(candidate)) {
      return true;
    }
  }
  return false;
}

// =========================================================================
// Admin Password Policy
// =========================================================================

const COMMON_PASSWORDS = new Set([
  '123456789012',
  '1234567890123',
  'password1234',
  'password12345',
  'administrator',
  'administrator1',
  'chezadm12345',
  'chezadmadmin',
  'qwertyuiop12',
  'letmein12345',
  'welcome12345',
  'passw0rd1234',
  'changeme1234',
  'iloveyou1234',
  'superadmin12',
  'admin1234567',
  '000000000000',
  '111111111111',
  'abcdefghijkl',
]);

export function validateAdminPasswordPolicy(
  password: string,
  username?: string | null
): { valid: true } | { valid: false; error: string } {
  if (typeof password !== 'string' || password.length < 12) {
    return { valid: false, error: 'Admin password must be at least 12 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, error: 'Admin password must be 128 characters or fewer.' };
  }
  const lower = password.toLowerCase();
  const compact = lower.replace(/[\s._-]+/g, '');
  if (COMMON_PASSWORDS.has(lower) || COMMON_PASSWORDS.has(compact)) {
    return { valid: false, error: 'That password is too common. Choose a unique passphrase.' };
  }
  if (/^(.)\1{9,}$/.test(password)) {
    return { valid: false, error: 'Password cannot consist of repeated identical characters.' };
  }
  const cleanUser = (username || '').normalize('NFKC').trim().replace(/^@+/, '').toLowerCase();
  if (cleanUser.length >= 3 && lower.includes(cleanUser)) {
    return { valid: false, error: 'Admin password cannot contain your username.' };
  }
  const strippedUser = cleanUser.replace(/[._-]+/g, '');
  if (strippedUser.length >= 3 && compact.includes(strippedUser)) {
    return { valid: false, error: 'Admin password cannot contain your username.' };
  }
  return { valid: true };
}

// =========================================================================
// TOTP Encryption with TOTP_ENC_KEY
// =========================================================================

function getAdminTotpKey(): Buffer | null {
  const raw = process.env.TOTP_ENC_KEY?.trim();
  if (!raw) return null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return crypto.createHash('sha256').update(`chezadm-totp-v1:${raw}`, 'utf8').digest();
}

export function encryptAdminTotpSecret(plaintext: string): string {
  const key = getAdminTotpKey();
  if (!key) {
    return encryptLegacySecret(plaintext);
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `totp1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptAdminTotpSecret(payload: string): string | null {
  if (!payload) return null;
  if (payload.startsWith('totp1:')) {
    const parts = payload.split(':');
    if (parts.length !== 4) return null;
    const key = getAdminTotpKey();
    if (!key) return null;
    try {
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
  return decryptLegacySecret(payload);
}

// =========================================================================
// Request Classification, Cookies, CSRF, and Headers
// =========================================================================

export function isNativeClientRequest(req: express.Request): boolean {
  const bodyClient =
    typeof (req.body as Record<string, unknown> | undefined)?.client === 'string'
      ? String((req.body as Record<string, unknown>).client).trim().toLowerCase()
      : '';
  if (bodyClient === 'native' || bodyClient === 'mobile' || bodyClient === 'android' || bodyClient === 'ios') {
    return true;
  }

  const headerClient = String(
    req.headers['x-cheza-client'] ||
      req.headers['x-chezadm-client'] ||
      req.headers['x-client-platform'] ||
      ''
  )
    .trim()
    .toLowerCase();
  if (
    headerClient === 'native' ||
    headerClient === 'mobile' ||
    headerClient === 'android' ||
    headerClient === 'ios' ||
    headerClient === 'expo' ||
    headerClient === 'react-native'
  ) {
    return true;
  }

  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return true;
  }

  const ua = String(req.headers['user-agent'] || '').toLowerCase();
  if (/\b(okhttp|dalvik|cfnetwork|expo|react-native|reactnative|chezadm-mobile|cheza-mobile)\b/i.test(ua)) {
    return true;
  }

  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
  const secFetchSite = typeof req.headers['sec-fetch-site'] === 'string' ? req.headers['sec-fetch-site'].trim() : '';
  const hasCookie = typeof req.headers.cookie === 'string' && req.headers.cookie.trim().length > 0;
  const isBrowserUa = ua.includes('mozilla/') || ua.includes('chrome/') || ua.includes('safari/') || ua.includes('firefox/') || ua.includes('edg/');

  if (!origin && !referer && !secFetchSite && !hasCookie && !isBrowserUa) {
    return true;
  }
  return false;
}

function isEmbeddedPreviewHost(req?: express.Request): boolean {
  if (process.env.RENDER === 'true') return false;
  if (req) {
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const hostname = host.replace(/:\d+$/, '');
    if (
      hostname.endsWith('.run.app') &&
      (hostname.startsWith('ais-dev-') || hostname.startsWith('ais-pre-'))
    ) {
      return true;
    }
  }
  return process.env.NODE_ENV !== 'production';
}

export function applyAdminSecurityHeaders(res: express.Response, req?: express.Request): void {
  const allowPreviewFrame = isEmbeddedPreviewHost(req);
  if (!allowPreviewFrame) {
    res.setHeader('X-Frame-Options', 'DENY');
  } else {
    res.removeHeader('X-Frame-Options');
  }
  const frameAncestors = allowPreviewFrame
    ? "'self' https://aistudio.google.com https://*.google.com"
    : "'none'";
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' ws: wss: https:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors ${frameAncestors};`
  );
}

export function parseAllCookieValuesByName(cookieHeader: string | undefined, name: string): string[] {
  if (!cookieHeader) return [];
  const seen = new Set<string>();
  const values: string[] = [];
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    if (part.slice(0, eqIdx).trim() !== name) continue;
    const raw = part.slice(eqIdx + 1).trim();
    if (!raw) continue;
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      decoded = raw;
    }
    if (decoded && !seen.has(decoded)) {
      seen.add(decoded);
      values.push(decoded);
    }
  }
  return values;
}

export function parseCookieValueByName(cookieHeader: string | undefined, name: string): string | null {
  return parseAllCookieValuesByName(cookieHeader, name)[0] ?? null;
}

function isSecureRequest(req: express.Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function buildAdminCookieFlags(req: express.Request): string {
  const secure = isSecureRequest(req);
  if (isEmbeddedPreviewHost(req) && secure) {
    return '; Secure; SameSite=None; Partitioned';
  }
  return `; SameSite=Strict${secure ? '; Secure' : ''}`;
}

function buildOppositeCookieFlags(req: express.Request): string | null {
  if (!isSecureRequest(req)) return null;
  if (isEmbeddedPreviewHost(req)) {
    return '; SameSite=Strict; Secure';
  }
  return '; Secure; SameSite=None; Partitioned';
}

export function setAdminSessionCookies(req: express.Request, res: express.Response, token: string): string {
  const flags = buildAdminCookieFlags(req);
  const oppositeFlags = buildOppositeCookieFlags(req);
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const headers = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=28800; HttpOnly${flags}`,
    `${ADMIN_CSRF_COOKIE_NAME}=${encodeURIComponent(csrfToken)}; Path=/; Max-Age=28800${flags}`,
  ];
  if (oppositeFlags) {
    headers.push(
      `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly${oppositeFlags}`,
      `${ADMIN_CSRF_COOKIE_NAME}=; Path=/; Max-Age=0${oppositeFlags}`
    );
  }
  res.setHeader('Set-Cookie', headers);
  return csrfToken;
}

export function ensureCsrfCookie(req: express.Request, res: express.Response): string {
  const existingValues = parseAllCookieValuesByName(req.headers.cookie, ADMIN_CSRF_COOKIE_NAME).filter(
    (v) => v.length >= 16
  );
  if (existingValues.length === 1) return existingValues[0];
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const flags = buildAdminCookieFlags(req);
  const oppositeFlags = buildOppositeCookieFlags(req);
  if (existingValues.length > 1 && oppositeFlags) {
    res.append(
      'Set-Cookie',
      `${ADMIN_CSRF_COOKIE_NAME}=; Path=/; Max-Age=0${oppositeFlags}`
    );
  }
  res.append(
    'Set-Cookie',
    `${ADMIN_CSRF_COOKIE_NAME}=${encodeURIComponent(csrfToken)}; Path=/; Max-Age=28800${flags}`
  );
  return csrfToken;
}

export function clearAdminCookies(req: express.Request, res: express.Response): void {
  const flags = buildAdminCookieFlags(req);
  const oppositeFlags = buildOppositeCookieFlags(req);
  const headers = [
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly${flags}`,
    `${ADMIN_CSRF_COOKIE_NAME}=; Path=/; Max-Age=0${flags}`,
  ];
  if (oppositeFlags) {
    headers.push(
      `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly${oppositeFlags}`,
      `${ADMIN_CSRF_COOKIE_NAME}=; Path=/; Max-Age=0${oppositeFlags}`
    );
  }
  res.setHeader('Set-Cookie', headers);
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyAdminCsrf(req: express.Request): boolean {
  const cookieValues = parseAllCookieValuesByName(req.headers.cookie, ADMIN_CSRF_COOKIE_NAME);
  const headerCsrf =
    typeof req.headers['x-csrf-token'] === 'string' ? req.headers['x-csrf-token'].trim() : '';
  if (!headerCsrf || cookieValues.length === 0) return false;
  return cookieValues.some((val) => val.length >= 16 && safeEqualStrings(val, headerCsrf));
}

// =========================================================================
// Append-Only Audit Log + PII/Secret Redaction
// =========================================================================

const SECRET_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'secret',
  'totpsecret',
  'totp_secret',
  'totppendingsecret',
  'totp_pending_secret',
  'backupcodes',
  'totpbackupcodes',
  'totp_backup_codes',
  'token',
  'tokenhash',
  'token_hash',
  'apikey',
  'wabotapikey',
  'wa_bot_api_key',
  'e2eekeybackup',
  'e2ee_key_backup',
  'challengetoken',
  'temppassword',
  'csrftoken',
]);

export function maskEmailForAudit(email: string): string {
  const clean = email.trim();
  const at = clean.indexOf('@');
  if (at <= 0) return clean ? '***' : '';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  return `${local[0]}***@${domain}`;
}

export function maskPhoneForAudit(phone: string): string {
  const clean = phone.trim();
  if (!clean) return '';
  if (clean.length <= 4) return '****';
  return `***${clean.slice(-4)}`;
}

export function redactAuditPayload(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 5) return '[truncated]';
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactAuditPayload(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      const normalizedKey = key.toLowerCase().replace(/[^a-z0-9_]/g, '');
      const compactKey = normalizedKey.replace(/_/g, '');
      if (SECRET_KEYS.has(normalizedKey) || SECRET_KEYS.has(compactKey)) {
        out[key] = '[redacted]';
      } else if (compactKey === 'email' && typeof val === 'string') {
        out[key] = maskEmailForAudit(val);
      } else if (compactKey === 'phone' && typeof val === 'string') {
        out[key] = maskPhoneForAudit(val);
      } else {
        out[key] = redactAuditPayload(val, depth + 1);
      }
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 500) {
    return `${value.slice(0, 500)}…`;
  }
  return value;
}

export function getClientIp(req: express.Request): string {
  const forwarded =
    typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0].trim()
      : '';
  return (forwarded || req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 120);
}

export function getRequestId(req: express.Request): string {
  const raw = typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'].trim() : '';
  if (raw && /^[a-zA-Z0-9._:-]{6,64}$/.test(raw)) return raw;
  return crypto.randomUUID();
}

export async function recordAuditLog(input: {
  actorId: string;
  actorUsername: string;
  action: string;
  targetType: string;
  targetId: string;
  before?: unknown;
  after?: unknown;
  ip?: string;
  userAgent?: string;
  requestId?: string;
}): Promise<string> {
  const exec = getDefaultExecutor();
  const id = crypto.randomUUID();
  const at = Date.now();
  const beforeJson =
    input.before !== undefined ? JSON.stringify(redactAuditPayload(input.before)) : null;
  const afterJson =
    input.after !== undefined ? JSON.stringify(redactAuditPayload(input.after)) : null;

  await exec.run(
    `INSERT INTO admin_audit_log (
       id, at, actor_id, actor_username, action, target_type, target_id,
       before_json, after_json, ip, user_agent, request_id
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      at,
      input.actorId,
      input.actorUsername || '',
      input.action,
      input.targetType,
      input.targetId || '',
      beforeJson,
      afterJson,
      (input.ip || '').slice(0, 120),
      (input.userAgent || '').slice(0, 250),
      (input.requestId || crypto.randomUUID()).slice(0, 64),
    ]
  );
  return id;
}

// =========================================================================
// Rate Limits & Progressive Admin Lockout
// =========================================================================

const loginIpHits = new Map<string, number[]>();
const loginUserHits = new Map<string, number[]>();

const LOCKOUT_SWEEP = setInterval(() => {
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const map of [loginIpHits, loginUserHits]) {
    for (const [k, list] of map.entries()) {
      const kept = list.filter((ts) => ts > cutoff);
      if (kept.length === 0) map.delete(k);
      else map.set(k, kept);
    }
  }
}, 60_000);
LOCKOUT_SWEEP.unref();

export function checkLoginBucketLimit(ip: string, identifierLower: string): boolean {
  const now = Date.now();
  const ipWindow = 5 * 60 * 1000;
  const userWindow = 10 * 60 * 1000;

  const ipRecent = (loginIpHits.get(ip) || []).filter((ts) => ts > now - ipWindow);
  if (ipRecent.length >= 25) return false;

  const userRecent = identifierLower
    ? (loginUserHits.get(identifierLower) || []).filter((ts) => ts > now - userWindow)
    : [];
  if (userRecent.length >= 15) return false;

  ipRecent.push(now);
  loginIpHits.set(ip, ipRecent);
  if (identifierLower) {
    userRecent.push(now);
    loginUserHits.set(identifierLower, userRecent);
  }
  return true;
}

export function computeProgressiveLockoutMs(failedCount: number): number {
  if (failedCount < 5) return 0;
  if (failedCount < 8) return 60 * 1000;
  if (failedCount < 10) return 5 * 60 * 1000;
  if (failedCount < 12) return 15 * 60 * 1000;
  return 30 * 60 * 1000;
}

// =========================================================================
// Admin Onboarding Challenges (Forced Password Change -> TOTP Setup)
// =========================================================================

export interface AdminOnboardingChallenge {
  userId: string;
  username: string;
  role: AdminRole;
  step: 'CHANGE_PASSWORD' | 'SETUP_2FA';
  clientType: 'web';
  createdAt: number;
}

const ONBOARDING_TTL_MS = 15 * 60 * 1000;
const onboardingChallenges = new Map<string, AdminOnboardingChallenge>();

function pruneOnboardingChallenges(): void {
  const cutoff = Date.now() - ONBOARDING_TTL_MS;
  for (const [k, v] of onboardingChallenges.entries()) {
    if (v.createdAt < cutoff) onboardingChallenges.delete(k);
  }
}

export function createAdminOnboardingChallenge(
  input: Omit<AdminOnboardingChallenge, 'createdAt'>
): string {
  pruneOnboardingChallenges();
  const token = crypto.randomBytes(32).toString('base64url');
  onboardingChallenges.set(token, { ...input, createdAt: Date.now() });
  return token;
}

export function getAdminOnboardingChallenge(token: string): AdminOnboardingChallenge | null {
  if (!token) return null;
  pruneOnboardingChallenges();
  return onboardingChallenges.get(token) || null;
}

export function updateAdminOnboardingStep(token: string, step: 'CHANGE_PASSWORD' | 'SETUP_2FA'): void {
  const item = onboardingChallenges.get(token);
  if (item) {
    item.step = step;
    item.createdAt = Date.now();
  }
}

export function consumeAdminOnboardingChallenge(token: string): AdminOnboardingChallenge | null {
  const entry = getAdminOnboardingChallenge(token);
  if (!entry) return null;
  onboardingChallenges.delete(token);
  return entry;
}

// =========================================================================
// Admin Request Auth + RBAC Middleware
// =========================================================================

export interface AdminAuthContext {
  record: UserRecord;
  role: AdminRole;
  status: UserStatus;
  mustChangePassword: boolean;
  totpEnabled: boolean;
  lastAuthAt: number;
  tokenHash: string;
  sessionCreatedAt: number;
  sessionLastActiveAt: number;
  clientType: string;
}

export interface AdminAuthenticatedRequest extends express.Request {
  adminAuth?: AdminAuthContext;
}

export async function resolveAdminContextFromRequest(
  req: express.Request
): Promise<
  | { ok: true; ctx: AdminAuthContext }
  | { ok: false; status: number; error: string; code?: string }
> {
  if (req.headers.authorization && req.headers.authorization.toLowerCase().startsWith('bearer ')) {
    return { ok: false, status: 401, error: 'Web session required for admin access.' };
  }
  if (isNativeClientRequest(req)) {
    return { ok: false, status: 401, error: 'Web session required for admin access.' };
  }

  const cookieTokens = parseAllCookieValuesByName(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieTokens.length === 0) {
    return { ok: false, status: 401, error: 'Authentication required' };
  }

  const exec = getDefaultExecutor();
  const tokenHashes = Array.from(new Set(cookieTokens.map((t) => hashToken(t))));
  const now = Date.now();
  const placeholders = tokenHashes.map(() => '?').join(', ');
  const rows = await exec.all<any>(
    `SELECT u.*, s.token_hash AS session_token_hash, s.created_at AS session_created_at,
            s.expires_at AS session_expires_at, s.client_type AS session_client_type,
            s.last_active_at AS session_last_active_at, s.revoked_at AS session_revoked_at
     FROM user_sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash IN (${placeholders})`,
    tokenHashes
  );

  const rowByHash = new Map<string, any>();
  for (const r of rows) {
    rowByHash.set(String(r.session_token_hash), r);
  }

  const expiredHashes: string[] = [];
  let selected: { row: any; tokenHash: string; sessionCreatedAt: number; clientType: string } | null = null;
  let fallbackError: { ok: false; status: number; error: string; code?: string } = {
    ok: false,
    status: 401,
    error: 'Invalid or expired session',
  };
  let sawSpecificExpiryError = false;

  for (const tokenHash of tokenHashes) {
    const row = rowByHash.get(tokenHash);
    if (!row || row.session_revoked_at) {
      continue;
    }

    const sessionExpiresAt = Number(row.session_expires_at || 0);
    const sessionCreatedAt = Number(row.session_created_at || 0);
    const sessionLastActiveAt = Number(row.session_last_active_at || sessionCreatedAt || 0);
    const clientType = String(row.session_client_type || 'web');

    if (clientType !== 'web') {
      if (!sawSpecificExpiryError) {
        fallbackError = { ok: false, status: 401, error: 'Admin API accepts only web sessions.' };
      }
      continue;
    }
    if (sessionExpiresAt <= now || (sessionCreatedAt > 0 && now - sessionCreatedAt > ADMIN_SESSION_ABSOLUTE_MS)) {
      expiredHashes.push(tokenHash);
      fallbackError = {
        ok: false,
        status: 401,
        error: 'Admin session expired (8-hour limit). Sign in again.',
      };
      sawSpecificExpiryError = true;
      continue;
    }
    if (sessionLastActiveAt > 0 && now - sessionLastActiveAt > ADMIN_SESSION_IDLE_MS) {
      expiredHashes.push(tokenHash);
      fallbackError = {
        ok: false,
        status: 401,
        error: 'Admin session expired due to inactivity. Sign in again.',
      };
      sawSpecificExpiryError = true;
      continue;
    }

    if (!selected) {
      selected = { row, tokenHash, sessionCreatedAt, clientType };
    }
  }

  for (const expiredHash of expiredHashes) {
    await exec.run('DELETE FROM user_sessions WHERE token_hash = ?', [expiredHash]).catch(() => {});
  }

  if (!selected) {
    return fallbackError;
  }

  const { row, tokenHash, sessionCreatedAt, clientType } = selected;

  const role = String(row.role || 'user');
  if (!isAdminRole(role)) {
    return { ok: false, status: 403, error: 'Forbidden' };
  }

  const status = (String(row.status || 'active') as UserStatus);
  if (status !== 'active') {
    return { ok: false, status: 403, error: 'Account is suspended or banned.' };
  }

  if (Boolean(row.must_change_password)) {
    return { ok: false, status: 403, error: 'Password change required before accessing admin.', code: 'MUST_CHANGE_PASSWORD' };
  }
  if (isAdmin2faRequired() && !Boolean(row.totp_enabled)) {
    return { ok: false, status: 403, error: 'Two-factor authentication enrollment required.', code: 'MUST_SETUP_2FA' };
  }

  const isMutating =
    req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE';
  if (isMutating && !verifyAdminCsrf(req)) {
    return { ok: false, status: 403, error: 'CSRF validation failed.' };
  }

  await exec.run('UPDATE user_sessions SET last_active_at = ? WHERE token_hash = ?', [now, tokenHash]);

  return {
    ok: true,
    ctx: {
      record: mapUserRow(row),
      role,
      status,
      mustChangePassword: Boolean(row.must_change_password),
      totpEnabled: Boolean(row.totp_enabled),
      lastAuthAt: Number(row.last_auth_at || 0),
      tokenHash,
      sessionCreatedAt,
      sessionLastActiveAt: now,
      clientType,
    },
  };
}

export function requirePermission(permission: AdminPermission) {
  const middleware = async (
    req: AdminAuthenticatedRequest,
    res: express.Response,
    next: express.NextFunction
  ): Promise<void> => {
    applyAdminSecurityHeaders(res, req);
    try {
      let ctx = req.adminAuth;
      if (!ctx) {
        const resolved = await resolveAdminContextFromRequest(req);
        if ('error' in resolved) {
          res.status(resolved.status).json({ error: resolved.error, ...(resolved.code ? { code: resolved.code } : {}) });
          return;
        }
        ctx = resolved.ctx;
        req.adminAuth = ctx;
      }

      if (!hasPermission(ctx.role, permission)) {
        res.status(403).json({ error: 'Insufficient permissions.' });
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
  (middleware as { requiredPermission?: AdminPermission }).requiredPermission = permission;
  return middleware;
}

export function requireAdminSession() {
  const middleware = async (
    req: AdminAuthenticatedRequest,
    res: express.Response,
    next: express.NextFunction
  ): Promise<void> => {
    applyAdminSecurityHeaders(res, req);
    try {
      const resolved = await resolveAdminContextFromRequest(req);
      if ('error' in resolved) {
        res.status(resolved.status).json({ error: resolved.error, ...(resolved.code ? { code: resolved.code } : {}) });
        return;
      }
      req.adminAuth = resolved.ctx;
      next();
    } catch (err) {
      next(err);
    }
  };
  (middleware as { requiresAdminSession?: boolean }).requiresAdminSession = true;
  return middleware;
}

export function requireRecentPasswordAuth() {
  const middleware = (
    req: AdminAuthenticatedRequest,
    res: express.Response,
    next: express.NextFunction
  ): void => {
    const ctx = req.adminAuth;
    if (!ctx) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const now = Date.now();
    if (!ctx.lastAuthAt || now - ctx.lastAuthAt > ADMIN_REAUTH_WINDOW_MS) {
      res.status(403).json({
        error: 'Please re-enter your password to confirm this sensitive action.',
        code: 'REAUTH_REQUIRED',
      });
      return;
    }
    next();
  };
  (middleware as { requiresRecentAuth?: boolean }).requiresRecentAuth = true;
  return middleware;
}

export function getDbModeLabel(): 'postgres' | 'sqlite' {
  return isPostgresMode() ? 'postgres' : 'sqlite';
}
