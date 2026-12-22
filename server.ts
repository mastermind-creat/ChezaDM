import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import {
  addCallLogParticipant,
  addRoomResource,
  addUserToRoomByCreator,
  answerTrivia,
  areUsersFriends,
  attemptJoinRoom,
  authenticateUser,
  blockUser,
  cancelFriendRequest,
  cancelScheduledMessage,
  checkDirectRoomBlockStatus,
  clearRoomHistory,
  completePaystackPayment,
  countActiveMoments,
  countUnseenMissedCalls,
  checkDbConnection,
  consumeViewOnceMedia,
  createChatThemeImage,
  createChatThemeVideo,
  createMoment,
  createCallLog,
  createJoinRequest,
  createMessage,
  createPasswordResetOtp,
  createPendingPaystackPayment,
  createScheduledMessage,
  createRoom,
  createUserSession,
  createWalletWithdrawalHold,
  deleteMessage,
  deleteMoment,
  deletePushSubscriptionByEndpoint,
  deleteRoomResource,
  deleteSessionByToken,
  dropEmptyBroadcast,
  dropOutOfRoom,
  editMessage,
  endRoomSession,
  extendRoomExpiry,
  finalizeCallLog,
  finalizeWalletWithdrawal,
  findDirectRoomIdBetweenUsers,
  forwardMessageToRoom,
  completeScheduledMessage,
  claimScheduledMessages,
  getCachedLinkPreview,
  getChatThemeImage,
  getChatThemeVideo,
  getPaystackPaymentByReference,
  getPushSubscriptionsForUsers,
  getRoomMemberProfile,
  getOrCreateFriendRoom,
  getRoomById,
  getRoomMemberIds,
  getMomentMedia,
  getMonetizationStatus,
  getRoomReadReceipts,
  getRoomWithMessages,
  getUserByToken,
  getUserE2eeBackup,
  getUserProfileDetailed,
  getUserSummaryById,
  getUserWallet,
  getWalletPayoutRow,
  initDb,
  isPostgresMode,
  isRoomMember,
  failScheduledMessage,
  listScheduledMessages,
  listActiveBroadcastTracking,
  listBlockedUserIds,
  listBroadcastRooms,
  listCommunityUsers,
  listRoomJoinRequests,
  listRoomMembers,
  listRoomResources,
  listStarredMessages,
  listFriends,
  listCloseFriends,
  listMoments,
  listWalletTransactions,
  MAX_ACTIVE_MOMENTS,
  listUserCallLogs,
  listUserPresencePeerIds,
  listUserRooms,
  markAllUserRoomsDelivered,
  markCallAnswered,
  markCalleeDeclined,
  markPaystackPaymentFailed,
  markRoomAsDelivered,
  markRoomAsRead,
  markRoomAsUnread,
  markUserCallsSeen,
  markWalletWithdrawalProcessing,
  playDuelMove,
  purchaseMonetizationItemFromWalletOrFree,
  purgeExpiredMessages,
  purgeExpiredPasswordResetOtps,
  purgeExpiredSessions,
  purgeExpiredViewOnceMedia,
  purgeExpiredMoments,
  registerUserAccount,
  removeFriend,
  removePushSubscription,
  reportUser,
  resetPasswordWithOtp,
  retryScheduledMessage,
  renameRoom,
  respondToJoinRequest,
  respondToFriendRequest,
  revokePasswordResetOtpById,
  saveCachedLinkPreview,
  sendFriendRequest,
  sendTipFromWallet,
  setBroadcastEmptySince,
  storeViewOnceMedia,
  toggleMomentReaction,
  unblockUser,
  updateCloseFriends,
  ALLOWED_CHAT_THEME_IMAGE_MIMES,
  ALLOWED_CHAT_THEME_VIDEO_MIMES,
  ALLOWED_MOMENT_MEDIA_MIMES,
  MAX_CHAT_THEME_VIDEO_SECONDS,
  MOMENT_REACTION_EMOJIS,
  listMomentViewers,
  recordMomentView,
  repostMoment,
  togglePinMessage,
  toggleReaction,
  toggleSharedTimer,
  toggleSplitPayment,
  toggleStarMessage,
  updateCallKind,
  updateMessageMeta,
  updateRoomBots,
  updateRoomBroadcast,
  updateRoomMemberAdmin,
  updateRoomSharedTheme,
  updateUserE2eeKey,
  getUserE2eeSyncState,
  updateUserE2eeSyncMode,
  saveUserE2eeSyncedBundle,
  saveUserE2eePasskeyVault,
  updateUserLastSeen,
  updateUserProfile,
  updateUserRoomPrefs,
  updateWalletPayoutSettings,
  upgradeGuestAccount,
  upsertPushSubscription,
  upsertMobilePushToken,
  removeMobilePushToken,
  deleteMobilePushTokenByValue,
  getMobilePushTokensForUsers,
  getTotalUnreadCountForUser,
  verifyPasswordResetOtp,
  voteIcebreaker,
  votePoll,
  verifyUserCredentials,
  createSessionForUserId,
  getUserSecurityRow,
  getUserWithLinkedProviders,
  listUserOAuthAccounts,
  findOrCreateOAuthUser,
  linkOAuthAccount,
  unlinkOAuthProvider,
  setPendingTotpSecret,
  enableUserTotp,
  disableUserTotp,
  updateUserTotpLastStep,
  replaceUserTotpBackupCodes,
  listUserPasskeys,
  getPasskeyById,
  saveUserPasskey,
  updatePasskeyCounter,
  deleteUserPasskey,
} from './server/db.ts';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import type {
  AuthenticatorTransport,
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
} from '@simplewebauthn/server';
import {
  OAUTH_STATE_COOKIE_NAME,
  buildGitHubAuthUrl,
  buildGoogleAuthUrl,
  buildOAuthStateCookie,
  buildOtpAuthUri,
  clearOAuthStateCookie,
  consumeBackupCode,
  consumeE2eeUnlockTicket,
  consumeMobileAuthHandoff,
  consumeMobileCallSession,
  consumeOAuthHandoffTicket,
  consumeOAuthPollResult,
  consumePendingOAuthState,
  consumeTwoFactorChallenge,
  consumeWebAuthnChallenge,
  countBackupCodes,
  createE2eeUnlockTicket,
  createMobileAuthHandoff,
  createMobileCallSession,
  createOAuthHandoffTicket,
  createPendingOAuthState,
  createTwoFactorChallenge,
  createWebAuthnChallenge,
  decryptSecret,
  encryptSecret,
  exchangeGitHubCode,
  exchangeGoogleCode,
  generateBackupCodes,
  generateQrDataUrl,
  generateTotpSecret,
  getConfiguredProviders,
  getMissingOAuthEnvVars,
  getOAuthRedirectUri,
  isOAuthProviderConfigured,
  parseCookieValue,
  peekMobileAuthHandoff,
  peekTwoFactorChallenge,
  recordOAuthPollResult,
  renderOAuthCallbackHtml,
  resolveWebAuthnRpConfig,
  verifyTotpCode,
  type OAuthProvider,
  type MobileAuthHandoffKind,
} from './server/securityAuth.ts';
import {
  EmailNotConfiguredError,
  isEmailDeliveryConfigured,
  sendPasswordResetOtpEmail,
} from './server/email.ts';
import { mountAdminSecurityAndRoutes } from './server/admin-routes.ts';
import { getClientIp, isNativeClientRequest } from './server/admin.ts';
import {
  extractTurnstileToken,
  getTurnstilePublicConfig,
  verifyTurnstileToken,
} from './server/turnstile.ts';
import {
  handleTrustPaystackMetadataWebhook,
  mountTrustSuiteRoutes,
} from './server/trust-routes.ts';
import { seedInitialSuperAdmin } from './server/admin-seed.ts';
import { recordPaystackWebhookEvent, registerAdminRuntimeHooks } from './server/admin-phase2.ts';
import { grantThemeAfterVerifiedPaystackPurchase, seedInitialThemes } from './server/admin-themes.ts';
import { registerPaystackLiveNotifier } from './server/admin-payments.ts';
import {
  getEffectiveAppVersion,
  getUploadedReleaseFile,
  processDueScheduledAnnouncements,
  registerAppReleaseUpdatedHook,
  registerOpsRuntimeNotifier,
} from './server/admin-ops.ts';
import type { UserRecord } from './server/db.ts';
import type {
  MessageMeta,
  MomentAudience,
  MonetizationItemType,
  MonetizationPaymentMethod,
  Room,
  RoomMemberSummary,
  RoomReadReceipt,
} from './types.ts';
import {
  MONETIZATION_PRICING,
  findCuratedVideoThemeById,
  findCuratedVideoThemeByValue,
} from './shared/constants/videoThemes.ts';
import {
  DEFAULT_BUBBLE_STYLE_ID,
  findBubbleStyleById,
} from './shared/constants/bubbleStyles.ts';
import {
  checkModeration,
  editChatImage,
  generateBotResponse,
  getBotMeta,
  polishDraft,
} from './server/gemini.ts';
import {
  createLiveKitCallToken,
  extractFirstHttpUrl,
  fetchCachedDicebearAvatar,
  fetchGiphyGifs,
  fetchSafeLinkPreview,
  getVapidPublicKey,
  ALLOWED_MEDIA_MIME_TYPES,
  MAX_UPLOAD_BYTES,
  normalizeAllowedMime,
  readLocalMediaUpload,
  resolveImageInputToDataUrl,
  saveLocalMediaUpload,
  sendWebPushBatch,
  sendMobilePushBatch,
  signCloudinaryUploadParams,
  signUploadFileId,
  validatePublicHttpUrl,
  verifyFileMagicBytes,
  verifyUploadSignature,
} from './server/mediaAndPush.ts';
import {
  chargeMpesaStkPush,
  createPaystackTransferRecipient,
  initializePaystackTransaction,
  initiatePaystackTransfer,
  isPaystackConfigured,
  listKenyaPaystackBanks,
  normalizeKenyaPhoneForPaystack,
  verifyPaystackTransaction,
  verifyPaystackWebhookSignature,
} from './server/paystack.ts';
import type { WalletPayoutMethod } from './types.ts';

const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  process.env.RENDER === 'true' ||
  process.env.npm_lifecycle_event === 'start';
const PORT =
  process.env.NGINX_PORT && process.env.PORT === process.env.NGINX_PORT
    ? Number(process.env.DEFAULT_APP_PORT) || 3000
    : Number(process.env.PORT) || 3000;

const SESSION_COOKIE_NAME = 'chezadm_session';

interface AuthenticatedRequest extends express.Request {
  auth?: UserRecord;
  authToken?: string;
}

interface SocketSession {
  userId: string;
  userName: string;
  userUsername: string;
  avatarUrl: string;
  vibe: string;
  roomId: string | null;
}

function getRequestHost(req: http.IncomingMessage | express.Request): string {
  const forwardedHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim().toLowerCase()
      : '';
  return forwardedHost || (typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : '');
}

function isOriginAllowed(req: http.IncomingMessage | express.Request): boolean {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!origin) return true;
  const host = getRequestHost(req);
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

function createRateLimiter(opts: { windowMs: number; max: number; keyPrefix: string }) {
  const hits = new Map<string, number[]>();
  const sweep = setInterval(() => {
    const cutoff = Date.now() - opts.windowMs;
    for (const [k, stamps] of hits.entries()) {
      const active = stamps.filter((t) => t > cutoff);
      if (active.length === 0) hits.delete(k);
      else hits.set(k, active);
    }
  }, Math.max(30_000, opts.windowMs));
  sweep.unref();

  return (req: AuthenticatedRequest, res: express.Response, next: express.NextFunction): void => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const identity = req.auth?.user?.id || ip;
    const key = `${opts.keyPrefix}:${identity}:${ip}`;
    const now = Date.now();
    const cutoff = now - opts.windowMs;
    const recent = (hits.get(key) || []).filter((t) => t > cutoff);
    if (recent.length >= opts.max) {
      res.setHeader('Retry-After', String(Math.ceil(opts.windowMs / 1000)));
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

function verifyP256PublicJwk(rawKey: string, claimedFingerprint: string): {
  ok: true;
  canonicalJson: string;
  fingerprint: string;
} | { ok: false; error: string } {
  if (!rawKey || rawKey.length > 1024) {
    return { ok: false, error: 'Invalid public key payload.' };
  }
  let parsed: any;
  try {
    parsed = JSON.parse(rawKey);
  } catch {
    return { ok: false, error: 'Malformed public key JSON.' };
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    parsed.kty !== 'EC' ||
    parsed.crv !== 'P-256' ||
    typeof parsed.x !== 'string' ||
    typeof parsed.y !== 'string' ||
    'd' in parsed
  ) {
    return { ok: false, error: 'Public key must be a valid EC P-256 public JWK without private fields.' };
  }
  const canonicalObj = {
    crv: 'P-256',
    kty: 'EC',
    x: parsed.x.trim(),
    y: parsed.y.trim(),
  };
  if (!canonicalObj.x || !canonicalObj.y || canonicalObj.x.length > 96 || canonicalObj.y.length > 96) {
    return { ok: false, error: 'Invalid EC P-256 key coordinates.' };
  }
  const canonicalJson = JSON.stringify(canonicalObj);
  const computedFingerprint = crypto.createHash('sha256').update(canonicalJson, 'utf8').digest('base64url');
  if (claimedFingerprint && claimedFingerprint !== computedFingerprint) {
    return { ok: false, error: 'Public key fingerprint mismatch.' };
  }
  return { ok: true, canonicalJson, fingerprint: computedFingerprint };
}

function extractBearerToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

function parseAllCookieTokens(cookieHeader?: string): string[] {
  if (!cookieHeader) return [];
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key !== SESSION_COOKIE_NAME) continue;
    const val = part.slice(eqIdx + 1).trim();
    if (!val) continue;
    let decoded = val;
    try {
      decoded = decodeURIComponent(val);
    } catch {
      decoded = val;
    }
    if (decoded && !seen.has(decoded)) {
      seen.add(decoded);
      tokens.push(decoded);
    }
  }
  return tokens;
}

function parseCookieToken(cookieHeader?: string): string | null {
  return parseAllCookieTokens(cookieHeader)[0] ?? null;
}

function setSessionCookie(res: express.Response, token: string): void {
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=None; Partitioned`,
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict; Secure`,
  ]);
}

function clearSessionCookie(res: express.Response): void {
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`,
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict; Secure`,
  ]);
}

function isSameOriginOrCustomHeader(req: http.IncomingMessage | express.Request): boolean {
  if (!isOriginAllowed(req)) return false;
  const customHeader = req.headers['x-requested-with'];
  if (typeof customHeader === 'string' && customHeader.trim().length > 0) {
    return true;
  }
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const host = getRequestHost(req);
  if (!origin || !host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const bearerToken = extractBearerToken(req);
  const cookieTokens = parseAllCookieTokens(req.headers.cookie);
  const candidates = bearerToken ? [bearerToken] : cookieTokens;
  if (candidates.length === 0) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const isMutating =
    req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE';
  if (!bearerToken && cookieTokens.length > 0 && isMutating && !isSameOriginOrCustomHeader(req)) {
    res.status(403).json({ error: 'CSRF validation failed' });
    return;
  }

  try {
    for (const token of candidates) {
      const record = await getUserByToken(token);
      if (record) {
        req.auth = record;
        req.authToken = token;
        next();
        return;
      }
    }
    res.status(401).json({ error: 'Invalid or expired session' });
  } catch (err) {
    next(err);
  }
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (IS_PROD && (req.secure || req.headers['x-forwarded-proto'] === 'https')) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (!req.path.startsWith('/api/')) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' ws: wss: https: https://challenges.cloudflare.com; frame-src 'self' https://challenges.cloudflare.com; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors *;"
    );
  }
  next();
});

app.use('/api', (req, res, next) => {
  if (!isOriginAllowed(req)) {
    res.status(403).json({ error: 'Cross-origin request rejected' });
    return;
  }
  next();
});

const authRateLimit = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 20, keyPrefix: 'auth' });
const oauthPollRateLimit = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 300,
  keyPrefix: 'oauth_poll',
});
const otpRateLimit = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 10, keyPrefix: 'otp' });
const socialRateLimit = createRateLimiter({ windowMs: 60 * 1000, max: 30, keyPrefix: 'social' });
const tipRateLimit = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 12, keyPrefix: 'tip' });
const aiRateLimit = createRateLimiter({ windowMs: 60 * 1000, max: 24, keyPrefix: 'ai' });
const uploadRateLimit = createRateLimiter({ windowMs: 60 * 1000, max: 30, keyPrefix: 'upload' });

const jsonMiddleware = express.json({ limit: '15mb' });
app.use((req, res, next) => {
  if (
    req.path === '/api/uploads/local' ||
    req.path === '/api/view-once-media' ||
    req.path === '/api/moments/upload' ||
    req.path === '/api/chat-theme-videos/upload' ||
    req.path === '/api/chat-theme-videos/upload/chunk' ||
    req.path === '/api/chat-theme-images/upload' ||
    req.path === '/api/admin/ops/app-version/upload' ||
    req.path === '/api/payments/paystack/webhook'
  ) {
    next();
    return;
  }
  jsonMiddleware(req, res, next);
});

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, timestamp: Date.now() });
});

app.get('/api/health/db', async (_req, res) => {
  try {
    await checkDbConnection();
    res.json({ ok: true });
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
        ? error.code
        : 'unknown error';
    console.error(`Database health check failed (${code}).`);
    res.status(503).json({ ok: false });
  }
});

// --- Android TWA: Digital Asset Links ---
// Google's verifier requires a 200, application/json, no redirect and no auth on
// this exact path. It is registered before express.static and the SPA catch-all
// so neither can swallow or rewrite it.
const ASSETLINKS_PATH = '/.well-known/assetlinks.json';
const ASSETLINKS_DEFAULT_PACKAGE = 'com.mastermind.chezadm';
const ASSETLINKS_RELATION = 'delegate_permission/common.handle_all_urls';

// Accepts "AA:BB:..." or bare 64-char hex, any case, and normalises to
// upper-case colon-separated form (what keytool/Bubblewrap print).
function normalizeSha256Fingerprint(value: string): string | null {
  const hex = value.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (hex.length !== 64) return null;
  return hex.replace(/(.{2})(?=.)/g, '$1:');
}

function parseFingerprintList(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    if (!part.trim()) continue;
    const normalized = normalizeSha256Fingerprint(part);
    if (!normalized) {
      console.warn(`[assetlinks] Ignoring malformed SHA-256 fingerprint: ${part.slice(0, 16)}…`);
      continue;
    }
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

function buildAssetLinksStatementList(): unknown[] {
  const packageName =
    (process.env.ANDROID_APP_PACKAGE_NAME || '').trim() || ASSETLINKS_DEFAULT_PACKAGE;

  // Primary source: env var, comma/space separated, supports several keys
  // (local upload key + Play App Signing key).
  const envFingerprints = parseFingerprintList(process.env.ANDROID_SHA256_CERT_FINGERPRINTS);
  if (envFingerprints.length > 0) {
    return [
      {
        relation: [ASSETLINKS_RELATION],
        target: {
          namespace: 'android_app',
          package_name: packageName,
          sha256_cert_fingerprints: envFingerprints,
        },
      },
    ];
  }

  // Fallback: a checked-in config file, so the fingerprint can be changed
  // without touching code (still needs a redeploy).
  const configPath = path.resolve(
    process.cwd(),
    (process.env.ANDROID_ASSETLINKS_FILE || '').trim() || 'public/.well-known/assetlinks.json'
  );
  try {
    if (fs.existsSync(configPath)) {
      const parsed: unknown = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (Array.isArray(parsed) && parsed.length > 0) {
        console.warn(
          `[assetlinks] Serving ${configPath} (no ANDROID_SHA256_CERT_FINGERPRINTS set). ` +
            'Replace REPLACE_ME before shipping.'
        );
        return parsed;
      }
    }
  } catch (err) {
    console.error('[assetlinks] Failed to read config file:', err);
  }

  console.warn(
    '[assetlinks] No Android SHA-256 fingerprint configured; App Links verification will fail.'
  );
  return [
    {
      relation: [ASSETLINKS_RELATION],
      target: {
        namespace: 'android_app',
        package_name: packageName,
        sha256_cert_fingerprints: ['REPLACE_ME'],
      },
    },
  ];
}

const serveAssetLinks = (_req: express.Request, res: express.Response) => {
  res.status(200);
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Never cache: Google's verifier should see a fresh list right after a deploy.
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  // Buffer, not string: avoids Express appending "; charset=utf-8".
  res.send(Buffer.from(JSON.stringify(buildAssetLinksStatementList(), null, 2), 'utf8'));
};

app.get(ASSETLINKS_PATH, serveAssetLinks);
app.get(`${ASSETLINKS_PATH}/`, serveAssetLinks);
app.head(ASSETLINKS_PATH, serveAssetLinks);

const SERVER_BOOT_TIME = Date.now();
const DEV_BUILD_ID = `dev-${SERVER_BOOT_TIME.toString(36)}`;

function getDeployedVersionInfo() {
  let pkgVersion = '0.0.0';
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
    if (typeof pkg.version === 'string' && pkg.version.trim()) {
      pkgVersion = pkg.version.trim();
    }
  } catch {
    // ignore fallback
  }

  const commit = (process.env.RENDER_GIT_COMMIT || process.env.SOURCE_VERSION || '')
    .trim()
    .slice(0, 8) || null;

  if (!IS_PROD) {
    return {
      buildId: process.env.CHEZADM_DEV_BUILD_ID || DEV_BUILD_ID,
      builtAt: SERVER_BOOT_TIME,
      version: pkgVersion,
      commit,
      mode: 'development',
    };
  }

  const distDir = path.resolve(process.cwd(), 'dist');
  const buildInfoPath = path.join(distDir, 'build-info.json');
  try {
    if (fs.existsSync(buildInfoPath)) {
      const parsed = JSON.parse(fs.readFileSync(buildInfoPath, 'utf8'));
      if (parsed && typeof parsed.buildId === 'string') {
        return {
          buildId: parsed.buildId,
          builtAt: Number(parsed.builtAt) || SERVER_BOOT_TIME,
          version: typeof parsed.version === 'string' ? parsed.version : pkgVersion,
          commit: typeof parsed.commit === 'string' ? parsed.commit : commit,
          mode: 'production',
        };
      }
    }
  } catch {
    // fallback below
  }

  const indexPath = path.join(distDir, 'index.html');
  let indexMtime = SERVER_BOOT_TIME;
  try {
    if (fs.existsSync(indexPath)) {
      indexMtime = Math.round(fs.statSync(indexPath).mtimeMs);
    }
  } catch {
    // ignore
  }

  return {
    buildId: `${pkgVersion}${commit ? `-${commit}` : ''}-${indexMtime.toString(36)}`,
    builtAt: indexMtime,
    version: pkgVersion,
    commit,
    mode: 'production',
  };
}

app.get('/api/version', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  let android: AndroidShellInfo | null = getAndroidShellInfo();
  try {
    const dbCfg = await getEffectiveAppVersion();
    if (dbCfg.source === 'database' && dbCfg.latest && dbCfg.apkUrl) {
      const resolvedUrl = resolvePublicApkUrl(dbCfg.apkUrl, req);
      const isUploaded = Boolean(dbCfg.uploadedReleaseId);
      const hasUploadedFile = !isUploaded || dbCfg.uploadedFilePresent;
      if (hasUploadedFile) {
        android = {
          versionName: dbCfg.latest,
          versionCode: dbCfg.versionCode ?? android?.versionCode ?? 1,
          apkUrl: resolvedUrl,
          releasesUrl: isUploaded
            ? resolvedUrl
            : (process.env.ANDROID_RELEASES_URL || '').trim() || ANDROID_RELEASES_URL,
          sha256: dbCfg.sha256,
          fileSize: dbCfg.fileSize,
          releaseNotes: dbCfg.notes || null,
        };
      }
    }
  } catch {
    // fall back to static manifest info
  }
  res.json({ ...getDeployedVersionInfo(), android });
});

// --- Android TWA shell release ---
// The APK is a thin wrapper: it only needs rebuilding when the shell changes
// (name, icons, colours, start URL, SDK target), while every feature ships with
// a normal web deploy. So the shell version is the one declared in
// android-twa/twa-manifest.json, and the web app compares it with the version
// the running shell reports through its `?shell=` start-URL marker.
const ANDROID_RELEASES_URL = 'https://github.com/mastermind-creat/ChezaDM/releases';
const ANDROID_DEFAULT_APK_URL = `${ANDROID_RELEASES_URL}/latest/download/ChezaDM.apk`;

interface AndroidShellInfo {
  versionName: string;
  versionCode: number;
  apkUrl: string;
  releasesUrl: string;
  sha256?: string | null;
  fileSize?: number | null;
  releaseNotes?: string | null;
}

function resolvePublicApkUrl(apkUrl: string, req: express.Request): string {
  const trimmed = String(apkUrl || '').trim();
  if (!trimmed.startsWith('/')) return trimmed;
  const configuredBase = (
    process.env.PUBLIC_APP_URL ||
    process.env.APP_PUBLIC_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (configuredBase && /^https?:\/\//i.test(configuredBase)) {
    return `${configuredBase}${trimmed}`;
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : req.protocol || 'https';
  const host = req.get('host') || '';
  return host ? `${proto}://${host}${trimmed}` : trimmed;
}

let androidShellInfoCache: AndroidShellInfo | null | undefined;

function getAndroidShellInfo(): AndroidShellInfo | null {
  if (androidShellInfoCache !== undefined) return androidShellInfoCache;

  let versionName = (process.env.ANDROID_APP_VERSION_NAME || '').trim();
  let versionCode = Number.parseInt(process.env.ANDROID_APP_VERSION_CODE || '', 10) || 0;

  try {
    const twaManifestPath = path.resolve(process.cwd(), 'android-twa/twa-manifest.json');
    if (fs.existsSync(twaManifestPath)) {
      const twa = JSON.parse(fs.readFileSync(twaManifestPath, 'utf8'));
      if (!versionName && typeof twa.appVersionName === 'string') {
        versionName = twa.appVersionName.trim();
      }
      if (!versionName && typeof twa.appVersion === 'string') {
        versionName = twa.appVersion.trim();
      }
      if (!versionCode) versionCode = Number(twa.appVersionCode) || 0;
    }
  } catch (err) {
    console.warn('[android] Could not read android-twa/twa-manifest.json:', err);
  }

  if (!versionName || !versionCode) {
    androidShellInfoCache = null;
    return null;
  }

  androidShellInfoCache = {
    versionName,
    versionCode,
    apkUrl: (process.env.ANDROID_APK_URL || '').trim() || ANDROID_DEFAULT_APK_URL,
    releasesUrl: (process.env.ANDROID_RELEASES_URL || '').trim() || ANDROID_RELEASES_URL,
  };
  return androidShellInfoCache;
}

// --- Native Expo/React Native Android APK release ---
const NATIVE_ANDROID_GITHUB_LATEST_API =
  'https://api.github.com/repos/mastermind-creat/ChezaDM/releases/latest';
const NATIVE_ANDROID_DEFAULT_APK_URL = `${ANDROID_RELEASES_URL}/latest/download/app-release.apk`;
const NATIVE_RELEASE_CACHE_TTL_MS = 5 * 60 * 1000;

interface NativeAndroidReleaseInfo {
  versionName: string;
  versionCode: number | null;
  minSupportedVersion?: string | null;
  apkUrl: string;
  releasesUrl: string;
  releaseNotes?: string | null;
  publishedAt?: string | null;
  sha256?: string | null;
  fileSize?: number | null;
  fileName?: string | null;
  source?: 'database' | 'github' | 'fallback';
}

let nativeAndroidReleaseCache: { data: NativeAndroidReleaseInfo; fetchedAt: number } | null = null;
registerAppReleaseUpdatedHook(() => {
  nativeAndroidReleaseCache = null;
});

function readMobileAppJsonVersion(): { versionName: string; versionCode: number | null } {
  try {
    const appJsonPath = path.resolve(process.cwd(), 'mobile/app.json');
    if (fs.existsSync(appJsonPath)) {
      const parsed = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
      const versionName =
        typeof parsed?.expo?.version === 'string' ? parsed.expo.version.trim() : '';
      const versionCode = Number(parsed?.expo?.android?.versionCode) || null;
      return { versionName, versionCode };
    }
  } catch {
    // ignore read error
  }
  return { versionName: '', versionCode: null };
}

async function getNativeAndroidReleaseInfo(req?: express.Request): Promise<NativeAndroidReleaseInfo | null> {
  const releasesBaseUrl = (process.env.ANDROID_RELEASES_URL || '').trim() || ANDROID_RELEASES_URL;
  // Admin-configured DB release always takes priority so uploads propagate immediately.
  try {
    const dbCfg = await getEffectiveAppVersion();
    if (dbCfg.source === 'database' && dbCfg.latest && dbCfg.apkUrl) {
      const resolvedApkUrl = req ? resolvePublicApkUrl(dbCfg.apkUrl, req) : dbCfg.apkUrl;
      const isUploaded = Boolean(dbCfg.uploadedReleaseId);
      const fileAvailable = !isUploaded || dbCfg.uploadedFilePresent;
      if (fileAvailable) {
        return {
          versionName: dbCfg.latest,
          versionCode: dbCfg.versionCode,
          minSupportedVersion: dbCfg.minSupported,
          apkUrl: resolvedApkUrl,
          // Never send users to GitHub when an admin-uploaded APK is the active release.
          releasesUrl: isUploaded ? resolvedApkUrl : releasesBaseUrl,
          releaseNotes: dbCfg.notes || null,
          publishedAt: dbCfg.publishedAt ? new Date(dbCfg.publishedAt).toISOString() : null,
          sha256: dbCfg.sha256,
          fileSize: dbCfg.fileSize,
          fileName: dbCfg.fileName,
          source: 'database',
        };
      }
      console.warn(
        `[android] Uploaded APK release ${dbCfg.uploadedReleaseId} (v${dbCfg.latest}) is missing on disk; falling back.`
      );
    }
  } catch (err) {
    console.warn('[android] Could not read DB app version config:', err);
  }

  if (
    nativeAndroidReleaseCache &&
    Date.now() - nativeAndroidReleaseCache.fetchedAt < NATIVE_RELEASE_CACHE_TTL_MS
  ) {
    return nativeAndroidReleaseCache.data;
  }

  const localMeta = readMobileAppJsonVersion();
  const envVersionName = (process.env.MOBILE_ANDROID_VERSION_NAME || '').trim().replace(/^v/i, '');
  const envVersionCode = Number.parseInt(process.env.MOBILE_ANDROID_VERSION_CODE || '', 10) || null;
  const envApkUrl = (process.env.MOBILE_ANDROID_APK_URL || '').trim();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const ghRes = await fetch(NATIVE_ANDROID_GITHUB_LATEST_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'ChezaDM-Server',
      },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (ghRes.ok) {
      const release = (await ghRes.json()) as {
        tag_name?: string;
        html_url?: string;
        body?: string;
        published_at?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      const tagVersion = String(release.tag_name || '').trim().replace(/^v/i, '');
      const assets = Array.isArray(release.assets) ? release.assets : [];
      const apkAsset =
        assets.find((a) => typeof a.name === 'string' && a.name.toLowerCase() === 'app-release.apk') ||
        assets.find((a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk'));

      const versionName = envVersionName || tagVersion || localMeta.versionName;
      if (versionName) {
        const info: NativeAndroidReleaseInfo = {
          versionName,
          versionCode:
            envVersionCode ??
            (localMeta.versionName === versionName ? localMeta.versionCode : null),
          apkUrl: envApkUrl || apkAsset?.browser_download_url || NATIVE_ANDROID_DEFAULT_APK_URL,
          releasesUrl: release.html_url || releasesBaseUrl,
          releaseNotes: typeof release.body === 'string' ? release.body.slice(0, 600) : null,
          publishedAt: typeof release.published_at === 'string' ? release.published_at : null,
        };
        nativeAndroidReleaseCache = { data: info, fetchedAt: Date.now() };
        return info;
      }
    }
  } catch (err) {
    console.warn('[android] Could not fetch latest GitHub release:', err);
  }

  const fallbackVersion = envVersionName || localMeta.versionName;
  if (!fallbackVersion) return null;

  const fallback: NativeAndroidReleaseInfo = {
    versionName: fallbackVersion,
    versionCode: envVersionCode ?? localMeta.versionCode,
    apkUrl: envApkUrl || NATIVE_ANDROID_DEFAULT_APK_URL,
    releasesUrl: releasesBaseUrl,
    releaseNotes: null,
    publishedAt: null,
  };
  nativeAndroidReleaseCache = { data: fallback, fetchedAt: Date.now() - (NATIVE_RELEASE_CACHE_TTL_MS - 30_000) };
  return fallback;
}

app.get('/api/android-release/download/:id', async (req, res) => {
  const id = String(req.params.id || '').trim();
  const file = await getUploadedReleaseFile(id);
  if (!file) {
    res.status(404).json({ error: 'APK release file not found.' });
    return;
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', `attachment; filename="${file.downloadName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Length', String(file.size));
  res.setHeader('Cache-Control', 'no-store');
  if (file.sha256) {
    res.setHeader('X-Checksum-SHA256', file.sha256);
  }
  const stream = fs.createReadStream(file.filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
  stream.pipe(res);
});

app.get('/api/android-release', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  const info = await getNativeAndroidReleaseInfo(req);
  if (!info) {
    res.status(404).json({ error: 'No Android release configured' });
    return;
  }
  res.json(info);
});

mountAdminSecurityAndRoutes(app);
mountTrustSuiteRoutes(app, {
  requireAuth,
  postSystemMessage: async (roomId, text) => {
    broadcastToRoom(roomId, {
      type: 'CHAT_MESSAGE',
      message: {
        id: `sys_${Date.now()}`,
        roomId,
        senderId: 'SYSTEM',
        senderName: 'Chama Ledger',
        content: text,
        timestamp: Date.now(),
        type: 'SYSTEM',
      },
    });
  },
  notifyRoomMembers: async (roomId, title, body) => {
    if (!getVapidPublicKey()) return 0;
    const memberIds = await getRoomMemberIds(roomId);
    if (memberIds.length === 0) return 0;
    const subs = await getPushSubscriptionsForUsers(memberIds);
    if (subs.length === 0) return 0;
    await sendWebPushBatch(
      subs,
      {
        title,
        body,
        roomId,
        messageId: `chama_${Date.now()}`,
        url: `/?room=${encodeURIComponent(roomId)}`,
      },
      async (expiredEndpoint) => {
        await deletePushSubscriptionByEndpoint(expiredEndpoint);
      }
    );
    return subs.length;
  },
});

// Auth & User Profile
app.post('/api/auth/register', authRateLimit, async (req, res, next) => {
  try {
    const body = req.body || {};
    if (!isNativeClientRequest(req)) {
      const turnstileCheck = await verifyTurnstileToken({
        token: extractTurnstileToken(body),
        remoteIp: getClientIp(req),
        expectedAction: 'register',
      });
      if (!turnstileCheck.ok) {
        res.status(turnstileCheck.status).json({
          error: turnstileCheck.error || 'Please complete the verification check.',
          code: turnstileCheck.code,
        });
        return;
      }
    }
    const result = await registerUserAccount({
      username: typeof body.username === 'string' ? body.username : '',
      password: typeof body.password === 'string' ? body.password : '',
      name: typeof body.name === 'string' ? body.name : '',
      email: typeof body.email === 'string' ? body.email : '',
      phone: typeof body.phone === 'string' ? body.phone : '',
      location: typeof body.location === 'string' ? body.location : '',
      bio: typeof body.bio === 'string' ? body.bio : '',
      vibe: typeof body.vibe === 'string' ? body.vibe : '',
      avatarUrl: typeof body.avatarUrl === 'string' ? body.avatarUrl : undefined,
    });

    if ('error' in result) {
      const status =
        result.code === 'USERNAME_TAKEN' || result.code === 'EMAIL_TAKEN' ? 409 : 400;
      res.status(status).json({ error: result.error });
      return;
    }

    setSessionCookie(res, result.token);
    broadcastToAllAuthenticated({ type: 'COMMUNITY_UPDATED' });
    res.status(201).json({
      user: result.record.user,
      theme: result.record.theme,
      chatBg: result.record.chatBg,
      token: result.token,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/login', authRateLimit, async (req, res, next) => {
  try {
    if (!isNativeClientRequest(req)) {
      const turnstileCheck = await verifyTurnstileToken({
        token: extractTurnstileToken(req.body),
        remoteIp: getClientIp(req),
        expectedAction: 'login',
      });
      if (!turnstileCheck.ok) {
        res.status(turnstileCheck.status).json({
          error: turnstileCheck.error || 'Please complete the verification check.',
          code: turnstileCheck.code,
        });
        return;
      }
    }
    const identifier =
      typeof req.body?.identifier === 'string'
        ? req.body.identifier
        : typeof req.body?.username === 'string'
          ? req.body.username
          : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const verified = await verifyUserCredentials(identifier, password);
    if (!verified) {
      res.status(401).json({ error: 'Invalid username/email or password' });
      return;
    }

    const userPasskeys = await listUserPasskeys(verified.record.user.id);
    const hasPasskey = userPasskeys.length > 0;
    if (verified.totpEnabled || hasPasskey) {
      const methods = { totp: verified.totpEnabled, passkey: hasPasskey };
      const challengeToken = createTwoFactorChallenge({
        userId: verified.record.user.id,
        methods,
      });
      res.json({
        requiresTwoFactor: true,
        challengeToken,
        methods,
        userPreview: {
          name: verified.record.user.name,
          username: verified.record.user.username,
          avatarUrl: verified.record.user.avatarUrl,
        },
      });
      return;
    }

    const session = await createSessionForUserId(verified.record.user.id);
    if (!session) {
      res.status(401).json({ error: 'Invalid username/email or password' });
      return;
    }

    setSessionCookie(res, session.token);
    res.json({
      user: session.record.user,
      theme: session.record.theme,
      chatBg: session.record.chatBg,
      token: session.token,
    });
  } catch (err) {
    next(err);
  }
});

// =========================================================================
// OAuth 2.0 (Google & GitHub)
// =========================================================================

app.get('/api/auth/providers', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ...getConfiguredProviders(),
    passkey: true,
    turnstile: getTurnstilePublicConfig(),
  });
});

app.get('/api/auth/oauth/:provider/url', authRateLimit, async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const rawProvider = String(req.params.provider || '').toLowerCase();
    if (rawProvider !== 'google' && rawProvider !== 'github') {
      res.status(400).json({ error: 'Unsupported OAuth provider.' });
      return;
    }
    const provider: OAuthProvider = rawProvider;
    const missingEnv = getMissingOAuthEnvVars(provider);
    if (missingEnv.length > 0) {
      res.status(400).json({
        error: `${provider === 'google' ? 'Google' : 'GitHub'} sign-in is not configured yet (missing: ${missingEnv.join(', ')}).`,
      });
      return;
    }

    const mode = req.query.mode === 'link' ? 'link' : 'login';
    let linkUserId: string | undefined;

    if (mode === 'link') {
      const token = extractBearerToken(req) || parseCookieToken(req.headers.cookie);
      if (!token) {
        res.status(401).json({ error: 'Authentication required to link an account.' });
        return;
      }
      const userRecord = await getUserByToken(token);
      if (!userRecord) {
        res.status(401).json({ error: 'Invalid or expired session.' });
        return;
      }
      linkUserId = userRecord.user.id;
    }

    const redirectUri = getOAuthRedirectUri();
    const { state, nonce, pollId, codeChallenge } = createPendingOAuthState({
      provider,
      mode,
      linkUserId,
    });

    res.append('Set-Cookie', buildOAuthStateCookie(nonce));

    const url =
      provider === 'google'
        ? buildGoogleAuthUrl({ state, codeChallenge: codeChallenge!, redirectUri })
        : buildGitHubAuthUrl({ state, redirectUri });

    res.json({ provider, url, pollId });
  } catch (err) {
    next(err);
  }
});

app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  res.append('Set-Cookie', clearOAuthStateCookie());
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
  const errorDesc =
    typeof req.query.error_description === 'string' ? req.query.error_description : '';
  if (errorParam) {
    res.status(200).send(
      renderOAuthCallbackHtml(
        {
          type: 'OAUTH_AUTH_ERROR',
          error: errorDesc || errorParam || 'Sign-in was cancelled.',
        },
        {
          title: 'Sign-in cancelled',
          message: errorDesc || 'Authorization was not completed. You can close this window.',
          isError: true,
        }
      )
    );
    return;
  }

  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const cookieNonce = parseCookieValue(req, OAUTH_STATE_COOKIE_NAME);

  const pending = consumePendingOAuthState(state, cookieNonce);
  if (!pending || !code) {
    console.warn('[oauth] callback verification failed', {
      hasState: Boolean(state),
      hasCookieNonce: Boolean(cookieNonce),
      hasCode: Boolean(code),
    });
    res.status(200).send(
      renderOAuthCallbackHtml(
        {
          type: 'OAUTH_AUTH_ERROR',
          error: 'Sign-in session expired or failed security verification. Please try again.',
        },
        {
          title: 'Verification failed',
          message:
            !cookieNonce
              ? 'Your browser blocked the verification cookie. Allow cookies for this site or sign in directly on https://chezadm.onrender.com.'
              : 'Your sign-in session expired. Please close this window and try again.',
          isError: true,
        }
      )
    );
    return;
  }

  try {
    const redirectUri = getOAuthRedirectUri();
    const profile =
      pending.provider === 'google'
        ? await exchangeGoogleCode({
            code,
            codeVerifier: pending.codeVerifier || '',
            redirectUri,
          })
        : await exchangeGitHubCode({ code, redirectUri });

    if (pending.mode === 'link' && pending.linkUserId) {
      const linkResult = await linkOAuthAccount({
        userId: pending.linkUserId,
        provider: profile.provider,
        providerAccountId: profile.providerAccountId,
        email: profile.email,
      });
      if ('error' in linkResult) {
        recordOAuthPollResult(pending.pollId, {
          type: 'OAUTH_AUTH_ERROR',
          error: linkResult.error,
        });
        res.status(200).send(
          renderOAuthCallbackHtml(
            {
              type: 'OAUTH_AUTH_ERROR',
              error: linkResult.error,
            },
            {
              title: 'Could not link account',
              message: linkResult.error,
              isError: true,
            }
          )
        );
        return;
      }

      recordOAuthPollResult(pending.pollId, {
        type: 'OAUTH_LINK_SUCCESS',
        provider: profile.provider,
      });
      res.status(200).send(
        renderOAuthCallbackHtml(
          {
            type: 'OAUTH_LINK_SUCCESS',
            provider: profile.provider,
          },
          {
            title: 'Account linked',
            message: `${profile.provider === 'google' ? 'Google' : 'GitHub'} is now connected to your ChezaDM account.`,
          }
        )
      );
      return;
    }

    const resolved = await findOrCreateOAuthUser(profile);

    const resolvedPasskeys = await listUserPasskeys(resolved.userId);
    const resolvedHasPasskey = resolvedPasskeys.length > 0;
    if (resolved.totpEnabled || resolvedHasPasskey) {
      const methods = { totp: resolved.totpEnabled, passkey: resolvedHasPasskey };
      const challengeToken = createTwoFactorChallenge({
        userId: resolved.userId,
        provider: profile.provider,
        isNewUser: resolved.isNewUser,
        methods,
      });
      recordOAuthPollResult(pending.pollId, {
        type: 'OAUTH_2FA_REQUIRED',
        provider: profile.provider,
        challengeToken,
        methods,
      });
      res.status(200).send(
        renderOAuthCallbackHtml(
          {
            type: 'OAUTH_2FA_REQUIRED',
            provider: profile.provider,
            challengeToken,
            methods,
          },
          {
            title: 'Verification required',
            message: resolvedHasPasskey
              ? 'Complete passkey or 2FA verification in ChezaDM.'
              : 'Enter your authenticator code in ChezaDM.',
          }
        )
      );
      return;
    }

    const ticket = createOAuthHandoffTicket({
      provider: profile.provider,
      userId: resolved.userId,
      isNewUser: resolved.isNewUser,
      mode: 'login',
    });

    recordOAuthPollResult(pending.pollId, {
      type: 'OAUTH_AUTH_SUCCESS',
      provider: profile.provider,
      ticket,
    });

    res.status(200).send(
      renderOAuthCallbackHtml(
        {
          type: 'OAUTH_AUTH_SUCCESS',
          provider: profile.provider,
          ticket,
        },
        {
          title: 'Signed in',
          message: 'Returning to ChezaDM…',
        }
      )
    );
  } catch (err) {
    const message =
      err instanceof Error && err.message ? err.message : 'Unable to complete sign-in.';
    console.warn('[oauth] callback exchange failed:', {
      provider: pending.provider,
      reason: message.slice(0, 140),
    });
    recordOAuthPollResult(pending.pollId, {
      type: 'OAUTH_AUTH_ERROR',
      error: 'Unable to complete sign-in with the provider. Please try again.',
    });
    res.status(200).send(
      renderOAuthCallbackHtml(
        {
          type: 'OAUTH_AUTH_ERROR',
          error: 'Unable to complete sign-in with the provider. Please try again.',
        },
        {
          title: 'Sign-in failed',
          message: message.slice(0, 120),
          isError: true,
        }
      )
    );
  }
});

app.post('/api/auth/oauth/poll', oauthPollRateLimit, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const pollId = typeof req.body?.pollId === 'string' ? req.body.pollId : '';
  if (!pollId || pollId.length < 16) {
    res.json({ status: 'pending' });
    return;
  }
  const result = consumeOAuthPollResult(pollId);
  if (!result) {
    res.json({ status: 'pending' });
    return;
  }
  res.json({ status: 'ready', ...result });
});

app.post('/api/auth/oauth/exchange', authRateLimit, async (req, res, next) => {
  try {
    const ticket = typeof req.body?.ticket === 'string' ? req.body.ticket : '';
    const entry = consumeOAuthHandoffTicket(ticket);
    if (!entry) {
      res.status(401).json({ error: 'Sign-in link expired. Please try again.' });
      return;
    }
    const session = await createSessionForUserId(entry.userId);
    if (!session) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    setSessionCookie(res, session.token);
    if (entry.isNewUser) {
      broadcastToAllAuthenticated({ type: 'COMMUNITY_UPDATED' });
    }
    res.json({
      user: session.record.user,
      theme: session.record.theme,
      chatBg: session.record.chatBg,
      token: session.token,
      provider: entry.provider,
      isNewUser: entry.isNewUser,
    });
  } catch (err) {
    next(err);
  }
});

function resolveServerBaseUrl(req: express.Request): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim().toLowerCase();
  const proto = rawProto === 'http' ? 'http' : 'https';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}`;
}

function escapeHtmlSafe(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

app.post('/api/auth/mobile-handoff', authRateLimit, async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const rawKind = String(req.body?.kind || '') as MobileAuthHandoffKind;
    const validKinds: MobileAuthHandoffKind[] = [
      'oauth_login',
      'oauth_link',
      'passkey_login',
      'passkey_step_up',
      'passkey_register',
      'passkey_unlock_e2ee',
    ];
    if (!validKinds.includes(rawKind)) {
      res.status(400).json({ error: 'Unsupported mobile authentication action.' });
      return;
    }

    let provider: OAuthProvider | undefined;
    let userId: string | undefined;
    let challengeToken: string | undefined;
    let deviceLabel: string | undefined;

    if (rawKind === 'oauth_login' || rawKind === 'oauth_link') {
      const p = String(req.body?.provider || '').toLowerCase();
      if (p !== 'google' && p !== 'github') {
        res.status(400).json({ error: 'Unsupported OAuth provider.' });
        return;
      }
      const missingEnv = getMissingOAuthEnvVars(p);
      if (missingEnv.length > 0) {
        res.status(400).json({
          error: `${p === 'google' ? 'Google' : 'GitHub'} sign-in is not configured yet.`,
        });
        return;
      }
      provider = p;
    }

    if (rawKind === 'oauth_link' || rawKind === 'passkey_register' || rawKind === 'passkey_unlock_e2ee') {
      const bearer = extractBearerToken(req) || parseCookieToken(req.headers.cookie);
      if (!bearer) {
        res.status(401).json({ error: 'Sign in required.' });
        return;
      }
      const session = await getUserByToken(bearer);
      if (!session) {
        res.status(401).json({ error: 'Session expired. Please sign in again.' });
        return;
      }
      userId = session.user.id;
      if (rawKind === 'passkey_register') {
        deviceLabel =
          typeof req.body?.deviceLabel === 'string' && req.body.deviceLabel.trim()
            ? req.body.deviceLabel.trim().slice(0, 60)
            : 'Mobile Device';
      }
      if (rawKind === 'passkey_unlock_e2ee') {
        const userPasskeys = await listUserPasskeys(userId);
        if (userPasskeys.length === 0) {
          res.status(400).json({ error: 'Add a passkey first in Sign-in & Security.' });
          return;
        }
      }
    }

    if (rawKind === 'passkey_step_up') {
      challengeToken = typeof req.body?.challengeToken === 'string' ? req.body.challengeToken : '';
      const pending = peekTwoFactorChallenge(challengeToken);
      if (!pending) {
        res.status(401).json({ error: 'Verification expired. Please sign in again.' });
        return;
      }
      userId = pending.userId;
      const userPasskeys = await listUserPasskeys(userId);
      if (userPasskeys.length === 0) {
        res.status(400).json({ error: 'No passkey configured for this account.' });
        return;
      }
    }

    const { handoffId, pollId } = createMobileAuthHandoff({
      kind: rawKind,
      provider,
      userId,
      challengeToken,
      deviceLabel,
    });
    const base = resolveServerBaseUrl(req);
    const url =
      rawKind === 'oauth_login' || rawKind === 'oauth_link'
        ? `${base}/auth/mobile-oauth/${encodeURIComponent(handoffId)}`
        : `${base}/auth/mobile-passkey/${encodeURIComponent(handoffId)}`;

    res.json({ handoffId, pollId, url });
  } catch (err) {
    next(err);
  }
});

app.get('/auth/mobile-oauth/:handoffId', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const handoff = consumeMobileAuthHandoff(String(req.params.handoffId || ''));
  if (!handoff || (handoff.kind !== 'oauth_login' && handoff.kind !== 'oauth_link') || !handoff.provider) {
    res.status(400).send(
      renderOAuthCallbackHtml(
        { type: 'OAUTH_AUTH_ERROR', error: 'Sign-in link expired. Please try again.' },
        { title: 'Link expired', message: 'Return to ChezaDM and try again.', isError: true }
      )
    );
    return;
  }
  const redirectUri = getOAuthRedirectUri();
  const { state, nonce, codeChallenge } = createPendingOAuthState({
    provider: handoff.provider,
    mode: handoff.kind === 'oauth_link' ? 'link' : 'login',
    linkUserId: handoff.userId,
    pollId: handoff.pollId,
  });
  res.append('Set-Cookie', buildOAuthStateCookie(nonce));
  const authUrl =
    handoff.provider === 'google'
      ? buildGoogleAuthUrl({ state, codeChallenge: codeChallenge!, redirectUri })
      : buildGitHubAuthUrl({ state, redirectUri });
  res.redirect(302, authUrl);
});

app.get('/auth/mobile-passkey/:handoffId', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const handoffId = String(req.params.handoffId || '');
  const handoff = peekMobileAuthHandoff(handoffId);
  if (
    !handoff ||
    (handoff.kind !== 'passkey_login' &&
      handoff.kind !== 'passkey_step_up' &&
      handoff.kind !== 'passkey_register' &&
      handoff.kind !== 'passkey_unlock_e2ee')
  ) {
    res.status(400).send(
      renderOAuthCallbackHtml(
        { type: 'OAUTH_AUTH_ERROR', error: 'Passkey prompt expired.' },
        { title: 'Prompt expired', message: 'Return to ChezaDM and try again.', isError: true }
      )
    );
    return;
  }

  const labelMap: Record<string, { title: string; subtitle: string; btn: string }> = {
    passkey_login: {
      title: 'Sign in with Passkey',
      subtitle: 'Verify with Face ID, fingerprint, or device screen lock to enter ChezaDM.',
      btn: 'Continue with Passkey',
    },
    passkey_step_up: {
      title: 'Verify Your Identity',
      subtitle: 'Confirm with your passkey to finish signing in to ChezaDM.',
      btn: 'Verify Passkey',
    },
    passkey_register: {
      title: 'Add a Passkey',
      subtitle: 'Create a passkey on this device for passwordless sign-in and encrypted chat unlock.',
      btn: 'Create Passkey',
    },
    passkey_unlock_e2ee: {
      title: 'Unlock Encrypted Chats',
      subtitle: 'Verify with your passkey to sync and unlock your encrypted conversations.',
      btn: 'Unlock with Passkey',
    },
  };
  const copy = labelMap[handoff.kind];
  const isRegister = handoff.kind === 'passkey_register';

  res.status(200).send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1" />
<title>${escapeHtmlSafe(copy.title)} · ChezaDM</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#0a0f1e;color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
  .card{width:100%;max-width:380px;background:#111a2e;border:1px solid #1e2d4a;border-radius:24px;padding:28px 24px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.45)}
  .badge{width:56px;height:56px;border-radius:18px;margin:0 auto 16px;background:rgba(0,123,255,.16);color:#3b82f6;display:flex;align-items:center;justify-content:center;font-size:26px}
  h1{margin:0 0 8px;font-size:20px;font-weight:800;letter-spacing:-.02em}
  p{margin:0 0 22px;font-size:13.5px;line-height:1.5;color:#94a3b8}
  button{width:100%;min-height:50px;border:0;border-radius:14px;background:#007bff;color:#fff;font-size:15px;font-weight:700;cursor:pointer}
  button:disabled{opacity:.6}
  .status{margin-top:14px;font-size:12.5px;color:#94a3b8;min-height:18px}
  .ok{color:#34d399}.err{color:#fb7185}
  a.back{display:inline-block;margin-top:16px;font-size:12.5px;color:#60a5fa;text-decoration:none;font-weight:600}
</style>
</head>
<body>
<div class="card">
  <div class="badge">&#128273;</div>
  <h1>${escapeHtmlSafe(copy.title)}</h1>
  <p>${escapeHtmlSafe(copy.subtitle)}</p>
  <button id="go" type="button">${escapeHtmlSafe(copy.btn)}</button>
  <div id="status" class="status"></div>
  <a id="ret" class="back" href="chezadm://auth?done=1&amp;kind=${escapeHtmlSafe(handoff.kind)}" style="display:none">Return to ChezaDM</a>
</div>
<script>
(function(){
  const handoffId = ${JSON.stringify(handoffId)};
  const handoffKind = ${JSON.stringify(handoff.kind)};
  const isRegister = ${JSON.stringify(isRegister)};
  const btn = document.getElementById('go');
  const statusEl = document.getElementById('status');
  const retEl = document.getElementById('ret');

  function b64uToBuf(str){
    const pad = '='.repeat((4 - str.length % 4) % 4);
    const b64 = (str + pad).replace(/-/g,'+').replace(/_/g,'/');
    const raw = atob(b64);
    const arr = new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++) arr[i]=raw.charCodeAt(i);
    return arr.buffer;
  }
  function bufToB64u(buf){
    const bytes = new Uint8Array(buf);
    let bin='';
    for(let i=0;i<bytes.length;i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
  }

  async function run(){
    if(!window.PublicKeyCredential){
      statusEl.className='status err';
      statusEl.textContent='Passkeys are not supported in this browser.';
      return;
    }
    btn.disabled = true;
    statusEl.className='status';
    statusEl.textContent='Starting passkey prompt…';
    try{
      const optRes = await fetch('/api/auth/mobile-passkey/' + encodeURIComponent(handoffId) + '/options',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      const optData = await optRes.json();
      if(!optRes.ok) throw new Error(optData.error || 'Could not start passkey request.');
      const o = optData.options;
      let cred, payload;
      if(isRegister){
        o.challenge = b64uToBuf(o.challenge);
        if(o.user && o.user.id) o.user.id = b64uToBuf(o.user.id);
        if(Array.isArray(o.excludeCredentials)){
          o.excludeCredentials = o.excludeCredentials.map(c => Object.assign({}, c, { id: b64uToBuf(c.id) }));
        }
        cred = await navigator.credentials.create({ publicKey: o });
        payload = {
          id: cred.id,
          rawId: bufToB64u(cred.rawId),
          type: cred.type,
          clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
          response: {
            attestationObject: bufToB64u(cred.response.attestationObject),
            clientDataJSON: bufToB64u(cred.response.clientDataJSON),
            transports: cred.response.getTransports ? cred.response.getTransports() : []
          }
        };
      } else {
        o.challenge = b64uToBuf(o.challenge);
        if(Array.isArray(o.allowCredentials)){
          o.allowCredentials = o.allowCredentials.map(c => Object.assign({}, c, { id: b64uToBuf(c.id) }));
        }
        cred = await navigator.credentials.get({ publicKey: o });
        payload = {
          id: cred.id,
          rawId: bufToB64u(cred.rawId),
          type: cred.type,
          clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
          response: {
            authenticatorData: bufToB64u(cred.response.authenticatorData),
            clientDataJSON: bufToB64u(cred.response.clientDataJSON),
            signature: bufToB64u(cred.response.signature),
            userHandle: cred.response.userHandle ? bufToB64u(cred.response.userHandle) : undefined
          }
        };
      }
      const verRes = await fetch('/api/auth/mobile-passkey/' + encodeURIComponent(handoffId) + '/verify',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ challengeId: optData.challengeId, response: payload })
      });
      const verData = await verRes.json();
      if(!verRes.ok) throw new Error(verData.error || 'Verification failed.');
      statusEl.className='status ok';
      statusEl.textContent='Verified! Returning to ChezaDM…';
      retEl.style.display='inline-block';
      const returnUrl = 'chezadm://auth?done=1&kind=' + encodeURIComponent(handoffKind);
      setTimeout(function(){ window.location.href = returnUrl; }, 220);
    } catch(err){
      statusEl.className='status err';
      statusEl.textContent = (err && err.message) ? err.message : 'Passkey prompt cancelled.';
      btn.disabled = false;
    }
  }
  btn.addEventListener('click', run);
})();
</script>
</body>
</html>`);
});

app.post('/api/auth/mobile-passkey/:handoffId/options', authRateLimit, async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const handoff = peekMobileAuthHandoff(String(req.params.handoffId || ''));
    if (!handoff) {
      res.status(401).json({ error: 'Passkey prompt expired. Return to ChezaDM and try again.' });
      return;
    }
    const { rpID } = resolveWebAuthnRpConfig(req);

    if (handoff.kind === 'passkey_register' && handoff.userId) {
      const security = await getUserSecurityRow(handoff.userId);
      if (!security) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      const existing = await listUserPasskeys(handoff.userId);
      const options = await generateRegistrationOptions({
        rpName: 'ChezaDM',
        rpID,
        userID: new Uint8Array(Buffer.from(security.id, 'utf8')),
        userName: security.email || security.username || security.name || security.id,
        userDisplayName: security.name || security.username || 'ChezaDM User',
        attestationType: 'none',
        excludeCredentials: existing.map((pk) => ({
          id: pk.id,
          transports: pk.transports as AuthenticatorTransport[],
        })),
        authenticatorSelection: {
          residentKey: 'preferred',
          userVerification: 'preferred',
        },
      });
      const challengeId = createWebAuthnChallenge({
        challenge: options.challenge,
        userId: security.id,
        mode: 'register',
      });
      res.json({ options, challengeId });
      return;
    }

    let allowCredentials: { id: string; transports?: AuthenticatorTransport[] }[] | undefined;
    if (handoff.userId) {
      const userPasskeys = await listUserPasskeys(handoff.userId);
      if (userPasskeys.length === 0) {
        res.status(400).json({ error: 'No passkey found for this account.' });
        return;
      }
      allowCredentials = userPasskeys.map((pk) => ({
        id: pk.id,
        transports: pk.transports as AuthenticatorTransport[],
      }));
    }

    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials,
      userVerification: 'preferred',
    });
    const challengeId = createWebAuthnChallenge({
      challenge: options.challenge,
      userId: handoff.userId,
      mode: 'login',
    });
    res.json({ options, challengeId });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/mobile-passkey/:handoffId/verify', authRateLimit, async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const handoffId = String(req.params.handoffId || '');
    const handoff = peekMobileAuthHandoff(handoffId);
    if (!handoff) {
      res.status(401).json({ error: 'Passkey prompt expired.' });
      return;
    }
    const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId : '';
    const { rpID, expectedOrigins } = resolveWebAuthnRpConfig(req);

    if (handoff.kind === 'passkey_register' && handoff.userId) {
      const response = req.body?.response as RegistrationResponseJSON | undefined;
      if (!challengeId || !response?.id) {
        res.status(400).json({ error: 'Missing passkey registration response.' });
        return;
      }
      const pending = consumeWebAuthnChallenge(challengeId, 'register', handoff.userId);
      if (!pending) {
        res.status(401).json({ error: 'Passkey challenge expired.' });
        return;
      }
      const verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: pending.challenge,
        expectedOrigin: expectedOrigins,
        expectedRPID: rpID,
      });
      if (!verification.verified || !verification.registrationInfo) {
        res.status(400).json({ error: 'Could not verify passkey.' });
        return;
      }
      const { credential } = verification.registrationInfo;
      const saved = await saveUserPasskey({
        id: credential.id,
        userId: handoff.userId,
        publicKey: Buffer.from(credential.publicKey).toString('base64url'),
        counter: credential.counter,
        deviceType: verification.registrationInfo.credentialDeviceType || 'singleDevice',
        backedUp: Boolean(verification.registrationInfo.credentialBackedUp),
        transports: Array.isArray(response.response?.transports) ? response.response.transports : [],
        label: handoff.deviceLabel || 'Mobile Device',
      });
      consumeMobileAuthHandoff(handoffId);
      recordOAuthPollResult(handoff.pollId, {
        type: 'PASSKEY_REGISTER_SUCCESS',
        passkeyName: saved.label,
      });
      res.json({ ok: true });
      return;
    }

    const response = req.body?.response as AuthenticationResponseJSON | undefined;
    if (!challengeId || !response?.id) {
      res.status(400).json({ error: 'Missing passkey response.' });
      return;
    }
    const pending = consumeWebAuthnChallenge(challengeId, 'login', handoff.userId);
    if (!pending) {
      res.status(401).json({ error: 'Passkey challenge expired.' });
      return;
    }
    const stored = await getPasskeyById(response.id);
    if (!stored || (handoff.userId && stored.userId !== handoff.userId)) {
      res.status(401).json({ error: 'Passkey not recognized for this account.' });
      return;
    }
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: pending.challenge,
      expectedOrigin: expectedOrigins,
      expectedRPID: rpID,
      credential: {
        id: stored.id,
        publicKey: new Uint8Array(Buffer.from(stored.publicKey, 'base64url')),
        counter: stored.counter,
        transports: stored.transports as AuthenticatorTransport[],
      },
    });
    if (!verification.verified) {
      res.status(401).json({ error: 'Passkey verification failed.' });
      return;
    }
    await updatePasskeyCounter(stored.id, verification.authenticationInfo.newCounter);
    consumeMobileAuthHandoff(handoffId);

    if (handoff.kind === 'passkey_unlock_e2ee') {
      const state = await getUserE2eeSyncState(stored.userId);
      const hasAnySavedKey = Boolean(state?.e2eePasskeyVault || state?.e2eeSyncedBundle);
      if (!hasAnySavedKey) {
        recordOAuthPollResult(handoff.pollId, {
          type: 'OAUTH_AUTH_ERROR',
          error: 'No saved encryption key bundle found yet. Enable key sync or passkey unlock on web first.',
        });
        res.status(404).json({
          error: 'No saved encryption key bundle found yet. Enable key sync on web first.',
        });
        return;
      }
      const syncMode = state?.e2eeSyncMode || 'all_devices';
      const e2eeUnlockTicket = createE2eeUnlockTicket({
        userId: stored.userId,
        syncMode,
      });
      recordOAuthPollResult(handoff.pollId, {
        type: 'E2EE_UNLOCK_SUCCESS',
        e2eeSyncMode: syncMode,
        e2eeUnlockTicket,
      });
      res.json({ ok: true });
      return;
    }

    if (handoff.kind === 'passkey_step_up' && handoff.challengeToken) {
      consumeTwoFactorChallenge(handoff.challengeToken);
    }

    const ticket = createOAuthHandoffTicket({
      provider: 'google',
      userId: stored.userId,
      isNewUser: false,
      mode: 'login',
    });
    recordOAuthPollResult(handoff.pollId, {
      type: 'PASSKEY_AUTH_SUCCESS',
      ticket,
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/auth/linked-accounts', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const accounts = await listUserOAuthAccounts(req.auth!.user.id);
    const security = await getUserSecurityRow(req.auth!.user.id);
    res.json({
      accounts,
      hasPassword: Boolean(security?.hasPassword),
      providers: getConfiguredProviders(),
    });
  } catch (err) {
    next(err);
  }
});

app.delete(
  '/api/auth/linked-accounts/:provider',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const rawProvider = String(req.params.provider || '').toLowerCase();
      if (rawProvider !== 'google' && rawProvider !== 'github') {
        res.status(400).json({ error: 'Unsupported provider.' });
        return;
      }
      const result = await unlinkOAuthProvider(req.auth!.user.id, rawProvider);
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      const accounts = await listUserOAuthAccounts(req.auth!.user.id);
      res.json({ ok: true, accounts });
    } catch (err) {
      next(err);
    }
  }
);

// =========================================================================
// 2FA (Google Authenticator / TOTP)
// =========================================================================

app.get('/api/auth/2fa/status', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const security = await getUserSecurityRow(req.auth!.user.id);
    if (!security) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({
      enabled: security.totpEnabled,
      backupCodesRemaining: security.totpEnabled ? countBackupCodes(security.totpBackupCodes) : 0,
    });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/auth/2fa/setup',
  requireAuth,
  authRateLimit,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const security = await getUserSecurityRow(req.auth!.user.id);
      if (!security) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      const secret = generateTotpSecret();
      const accountName = security.email || security.username || security.name || security.id;
      const otpauthUri = buildOtpAuthUri({ secret, accountName, issuer: 'ChezaDM' });
      const qrDataUrl = await generateQrDataUrl(otpauthUri);
      await setPendingTotpSecret(security.id, encryptSecret(secret));

      res.json({ secret, otpauthUri, qrDataUrl });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/auth/2fa/enable',
  requireAuth,
  authRateLimit,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      const security = await getUserSecurityRow(req.auth!.user.id);
      if (!security) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      if (!security.totpPendingSecret) {
        res.status(400).json({ error: 'Start 2FA setup first to scan your QR code.' });
        return;
      }
      const secret = decryptSecret(security.totpPendingSecret);
      if (!secret) {
        res.status(400).json({ error: 'Pending 2FA setup expired. Please generate a new QR code.' });
        return;
      }
      const check = verifyTotpCode(secret, code);
      if (!check.valid) {
        res.status(400).json({ error: 'Invalid 6-digit code. Check Google Authenticator and try again.' });
        return;
      }
      const { plainCodes, hashedJson } = generateBackupCodes(8);
      await enableUserTotp({
        userId: security.id,
        encryptedSecret: encryptSecret(secret),
        hashedBackupCodesJson: hashedJson,
        lastStep: check.step,
      });
      res.json({
        enabled: true,
        backupCodes: plainCodes,
        backupCodesRemaining: plainCodes.length,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/auth/2fa/disable',
  requireAuth,
  authRateLimit,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      const security = await getUserSecurityRow(req.auth!.user.id);
      if (!security) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      if (!security.totpEnabled) {
        res.json({ enabled: false });
        return;
      }
      const secret = decryptSecret(security.totpSecret);
      let ok = false;
      if (secret) {
        const totpCheck = verifyTotpCode(secret, code, security.totpLastStep);
        if (totpCheck.valid) ok = true;
      }
      if (!ok) {
        const backupCheck = consumeBackupCode(security.totpBackupCodes, code);
        if (backupCheck.matched) ok = true;
      }
      if (!ok) {
        res.status(400).json({ error: 'Enter a valid 6-digit authenticator code or backup code.' });
        return;
      }
      await disableUserTotp(security.id);
      res.json({ enabled: false });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/auth/2fa/backup-codes/regenerate',
  requireAuth,
  authRateLimit,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      const security = await getUserSecurityRow(req.auth!.user.id);
      if (!security || !security.totpEnabled) {
        res.status(400).json({ error: 'Enable two-factor authentication first.' });
        return;
      }
      const secret = decryptSecret(security.totpSecret);
      const check = secret ? verifyTotpCode(secret, code, security.totpLastStep) : { valid: false, step: 0 };
      if (!check.valid) {
        res.status(400).json({ error: 'Enter a valid 6-digit Google Authenticator code.' });
        return;
      }
      const { plainCodes, hashedJson } = generateBackupCodes(8);
      await replaceUserTotpBackupCodes(security.id, hashedJson);
      await updateUserTotpLastStep(security.id, check.step);
      res.json({
        backupCodes: plainCodes,
        backupCodesRemaining: plainCodes.length,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post('/api/auth/2fa/verify-login', authRateLimit, async (req, res, next) => {
  try {
    const challengeToken =
      typeof req.body?.challengeToken === 'string' ? req.body.challengeToken : '';
    const code = typeof req.body?.code === 'string' ? req.body.code : '';

    const pending = peekTwoFactorChallenge(challengeToken);
    if (!pending) {
      res.status(401).json({ error: 'Verification session expired. Please sign in again.' });
      return;
    }

    const security = await getUserSecurityRow(pending.userId);
    if (!security || !security.totpEnabled) {
      consumeTwoFactorChallenge(challengeToken);
      res.status(401).json({ error: 'Two-factor configuration not found.' });
      return;
    }

    let verified = false;
    let usedBackupCode = false;
    const secret = decryptSecret(security.totpSecret);
    if (secret) {
      const check = verifyTotpCode(secret, code, security.totpLastStep);
      if (check.valid) {
        verified = true;
        await updateUserTotpLastStep(security.id, check.step);
      }
    }

    if (!verified) {
      const backupCheck = consumeBackupCode(security.totpBackupCodes, code);
      if (backupCheck.matched) {
        verified = true;
        usedBackupCode = true;
        await replaceUserTotpBackupCodes(security.id, backupCheck.remainingJson);
      }
    }

    if (!verified) {
      res.status(401).json({ error: 'Invalid authenticator or backup code. Please try again.' });
      return;
    }

    consumeTwoFactorChallenge(challengeToken);
    const session = await createSessionForUserId(security.id);
    if (!session) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    setSessionCookie(res, session.token);
    if (pending.isNewUser) {
      broadcastToAllAuthenticated({ type: 'COMMUNITY_UPDATED' });
    }
    res.json({
      user: session.record.user,
      theme: session.record.theme,
      chatBg: session.record.chatBg,
      token: session.token,
      usedBackupCode,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/step-up/passkey/options', authRateLimit, async (req, res, next) => {
  try {
    const challengeToken =
      typeof req.body?.challengeToken === 'string' ? req.body.challengeToken : '';
    const pending = peekTwoFactorChallenge(challengeToken);
    if (!pending) {
      res.status(401).json({ error: 'Verification expired. Please sign in again.' });
      return;
    }

    const userPasskeys = await listUserPasskeys(pending.userId);
    if (userPasskeys.length === 0) {
      res.status(400).json({ error: 'No passkey configured for this account.' });
      return;
    }

    const { rpID } = resolveWebAuthnRpConfig(req);
    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials: userPasskeys.map((pk) => ({
        id: pk.id,
        transports: pk.transports as AuthenticatorTransport[],
      })),
      userVerification: 'preferred',
    });

    const challengeId = createWebAuthnChallenge({
      challenge: options.challenge,
      userId: pending.userId,
      mode: 'login',
    });

    res.json({ options, challengeId });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/step-up/passkey/verify', authRateLimit, async (req, res, next) => {
  try {
    const challengeToken =
      typeof req.body?.challengeToken === 'string' ? req.body.challengeToken : '';
    const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId : '';
    const response = req.body?.response as AuthenticationResponseJSON | undefined;

    const pending = peekTwoFactorChallenge(challengeToken);
    if (!pending) {
      res.status(401).json({ error: 'Verification expired. Please sign in again.' });
      return;
    }

    if (!response?.id || !challengeId) {
      res.status(400).json({ error: 'Missing passkey response.' });
      return;
    }

    const webAuthnPending = consumeWebAuthnChallenge(challengeId, 'login', pending.userId);
    if (!webAuthnPending) {
      res.status(401).json({ error: 'Passkey challenge expired. Try again.' });
      return;
    }

    const stored = await getPasskeyById(response.id);
    if (!stored || stored.userId !== pending.userId) {
      res.status(401).json({ error: 'Passkey does not match this account.' });
      return;
    }

    const { rpID, expectedOrigins } = resolveWebAuthnRpConfig(req);
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: webAuthnPending.challenge,
      expectedOrigin: expectedOrigins,
      expectedRPID: rpID,
      credential: {
        id: stored.id,
        publicKey: new Uint8Array(Buffer.from(stored.publicKey, 'base64url')),
        counter: stored.counter,
        transports: stored.transports as AuthenticatorTransport[],
      },
    });

    if (!verification.verified) {
      res.status(401).json({ error: 'Passkey verification failed.' });
      return;
    }

    await updatePasskeyCounter(stored.id, verification.authenticationInfo.newCounter);
    consumeTwoFactorChallenge(challengeToken);

    const session = await createSessionForUserId(pending.userId);
    if (!session) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    setSessionCookie(res, session.token);
    if (pending.isNewUser) {
      broadcastToAllAuthenticated({ type: 'COMMUNITY_UPDATED' });
    }
    res.json({
      user: session.record.user,
      theme: session.record.theme,
      chatBg: session.record.chatBg,
      token: session.token,
    });
  } catch (err) {
    next(err);
  }
});

// =========================================================================
// Passkeys (WebAuthn)
// =========================================================================

app.get('/api/auth/passkeys', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const passkeys = await listUserPasskeys(req.auth!.user.id);
    res.json({
      passkeys: passkeys.map((pk) => ({
        id: pk.id,
        label: pk.label,
        deviceType: pk.deviceType,
        backedUp: pk.backedUp,
        createdAt: pk.createdAt,
        lastUsedAt: pk.lastUsedAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/auth/passkey/register/options',
  requireAuth,
  authRateLimit,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.auth!.user;
      const existing = await listUserPasskeys(user.id);
      const { rpID, rpName } = resolveWebAuthnRpConfig(req);

      const options = await generateRegistrationOptions({
        rpName,
        rpID,
        userID: new Uint8Array(Buffer.from(user.id, 'utf8')),
        userName: user.username || user.email || user.name || user.id,
        userDisplayName: user.name || user.username || 'ChezaDM User',
        attestationType: 'none',
        excludeCredentials: existing.map((pk) => ({
          id: pk.id,
          transports: pk.transports as AuthenticatorTransport[],
        })),
        authenticatorSelection: {
          residentKey: 'preferred',
          userVerification: 'preferred',
        },
      });

      const challengeId = createWebAuthnChallenge({
        challenge: options.challenge,
        userId: user.id,
        mode: 'register',
      });

      res.json({ options, challengeId });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/auth/passkey/register/verify',
  requireAuth,
  authRateLimit,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId : '';
      const label = typeof req.body?.label === 'string' ? req.body.label : 'Passkey';
      const response = req.body?.response as RegistrationResponseJSON | undefined;
      if (!response || !challengeId) {
        res.status(400).json({ error: 'Missing passkey registration response.' });
        return;
      }

      const pending = consumeWebAuthnChallenge(challengeId, 'register', req.auth!.user.id);
      if (!pending) {
        res.status(400).json({ error: 'Passkey setup expired. Please try again.' });
        return;
      }

      const { rpID, expectedOrigins } = resolveWebAuthnRpConfig(req);
      const verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: pending.challenge,
        expectedOrigin: expectedOrigins,
        expectedRPID: rpID,
      });

      if (!verification.verified || !verification.registrationInfo) {
        res.status(400).json({ error: 'Passkey verification failed.' });
        return;
      }

      const { credential, credentialDeviceType, credentialBackedUp } =
        verification.registrationInfo;

      const saved = await saveUserPasskey({
        id: credential.id,
        userId: req.auth!.user.id,
        publicKey: Buffer.from(credential.publicKey).toString('base64url'),
        counter: credential.counter,
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp,
        transports: credential.transports || response.response?.transports || [],
        label,
      });

      res.status(201).json({
        ok: true,
        passkey: {
          id: saved.id,
          label: saved.label,
          deviceType: saved.deviceType,
          backedUp: saved.backedUp,
          createdAt: saved.createdAt,
          lastUsedAt: saved.lastUsedAt,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post('/api/auth/passkey/login/options', authRateLimit, async (req, res, next) => {
  try {
    const { rpID } = resolveWebAuthnRpConfig(req);
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'preferred',
    });

    const challengeId = createWebAuthnChallenge({
      challenge: options.challenge,
      mode: 'login',
    });

    res.json({ options, challengeId });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/passkey/login/verify', authRateLimit, async (req, res, next) => {
  try {
    const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId : '';
    const response = req.body?.response as AuthenticationResponseJSON | undefined;
    if (!response?.id || !challengeId) {
      res.status(400).json({ error: 'Missing passkey authentication response.' });
      return;
    }

    const pending = consumeWebAuthnChallenge(challengeId, 'login');
    if (!pending) {
      res.status(401).json({ error: 'Passkey sign-in expired. Please try again.' });
      return;
    }

    const stored = await getPasskeyById(response.id);
    if (!stored) {
      res.status(401).json({ error: 'Passkey not recognized for any ChezaDM account.' });
      return;
    }

    const { rpID, expectedOrigins } = resolveWebAuthnRpConfig(req);
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: pending.challenge,
      expectedOrigin: expectedOrigins,
      expectedRPID: rpID,
      credential: {
        id: stored.id,
        publicKey: new Uint8Array(Buffer.from(stored.publicKey, 'base64url')),
        counter: stored.counter,
        transports: stored.transports as AuthenticatorTransport[],
      },
    });

    if (!verification.verified) {
      res.status(401).json({ error: 'Passkey verification failed.' });
      return;
    }

    await updatePasskeyCounter(stored.id, verification.authenticationInfo.newCounter);
    const session = await createSessionForUserId(stored.userId);
    if (!session) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    setSessionCookie(res, session.token);
    res.json({
      user: session.record.user,
      theme: session.record.theme,
      chatBg: session.record.chatBg,
      token: session.token,
    });
  } catch (err) {
    next(err);
  }
});

app.delete(
  '/api/auth/passkeys/:id',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const passkeyId = String(req.params.id || '');
      const result = await deleteUserPasskey(req.auth!.user.id, passkeyId);
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

function resolvePublicAppUrl(req: express.Request): string {
  const configured =
    process.env.APP_URL?.trim() ||
    process.env.PUBLIC_URL?.trim() ||
    process.env.CLIENT_URL?.trim() ||
    '';
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall through
    }
  }
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (originHeader) {
    try {
      const parsed = new URL(originHeader);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall through
    }
  }
  const hostHeader = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';
  if (hostHeader) {
    const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const proto = protoHeader === 'http' ? 'http' : 'https';
    try {
      const parsed = new URL(`${proto}://${hostHeader}`);
      return parsed.origin;
    } catch {
      // fall through
    }
  }
  return 'https://chezadm.app';
}

app.post('/api/auth/forgot-password', otpRateLimit, async (req, res, next) => {
  try {
    if (!isNativeClientRequest(req)) {
      const turnstileCheck = await verifyTurnstileToken({
        token: extractTurnstileToken(req.body),
        remoteIp: getClientIp(req),
        expectedAction: 'forgot_password',
      });
      if (!turnstileCheck.ok) {
        res.status(turnstileCheck.status).json({
          error: turnstileCheck.error || 'Please complete the verification check.',
          code: turnstileCheck.code,
        });
        return;
      }
    }
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!isEmailDeliveryConfigured()) {
      res.status(503).json({
        error:
          'Password reset email service is not configured yet. Set RESEND_API_KEY or SMTP settings on the server.',
        code: 'EMAIL_NOT_CONFIGURED',
      });
      return;
    }

    const otpResult = await createPasswordResetOtp(email);
    if ('error' in otpResult) {
      if (otpResult.retryAfterSec) {
        res.setHeader('Retry-After', String(otpResult.retryAfterSec));
      }
      res.status(otpResult.code === 'COOLDOWN' ? 429 : 400).json({
        error: otpResult.error,
        retryAfterSec: otpResult.retryAfterSec,
      });
      return;
    }

    if (otpResult.dispatched) {
      try {
        await sendPasswordResetOtpEmail({
          toEmail: otpResult.email,
          recipientName: otpResult.recipientName,
          username: otpResult.username,
          otp: otpResult.otp,
          expiresInMinutes: otpResult.expiresInMinutes,
          appUrl: resolvePublicAppUrl(req),
        });
      } catch (mailErr) {
        await revokePasswordResetOtpById(otpResult.otpId).catch(() => {});
        if (mailErr instanceof EmailNotConfiguredError) {
          res.status(503).json({
            error: mailErr.message,
            code: mailErr.code,
          });
          return;
        }
        console.error('Password reset email delivery failed:', mailErr instanceof Error ? mailErr.message : mailErr);
        res.status(502).json({
          error: 'Could not deliver the verification email right now. Please try again shortly.',
        });
        return;
      }
    }

    res.json({
      ok: true,
      expiresInMinutes: 10,
      cooldownSec: 45,
      message: 'If an account with that email exists, a 6-digit verification code has been sent.',
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/forgot-password/verify', otpRateLimit, async (req, res, next) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
    const result = await verifyPasswordResetOtp(email, otp);
    if ('error' in result) {
      res.status(result.code === 'TOO_MANY_ATTEMPTS' ? 429 : 400).json({
        error: result.error,
        code: result.code,
      });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/reset-password', otpRateLimit, async (req, res, next) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
    const newPassword =
      typeof req.body?.newPassword === 'string'
        ? req.body.newPassword
        : typeof req.body?.password === 'string'
          ? req.body.password
          : '';

    const result = await resetPasswordWithOtp(email, otp, newPassword);
    if ('error' in result) {
      res.status(result.code === 'TOO_MANY_ATTEMPTS' ? 429 : 400).json({
        error: result.error,
        code: result.code,
      });
      return;
    }

    setSessionCookie(res, result.token);
    res.json({
      ok: true,
      user: result.record.user,
      theme: result.record.theme,
      chatBg: result.record.chatBg,
      token: result.token,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/session', authRateLimit, async (req, res, next) => {
  try {
    if (!isNativeClientRequest(req)) {
      const turnstileCheck = await verifyTurnstileToken({
        token: extractTurnstileToken(req.body),
        remoteIp: getClientIp(req),
        expectedAction: 'guest',
      });
      if (!turnstileCheck.ok) {
        res.status(turnstileCheck.status).json({
          error: turnstileCheck.error || 'Please complete the verification check.',
          code: turnstileCheck.code,
        });
        return;
      }
    }
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const avatarUrl = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl : undefined;
    const { record, token } = await createUserSession(name, avatarUrl);
    setSessionCookie(res, token);
    res.status(201).json({
      user: record.user,
      theme: record.theme,
      chatBg: record.chatBg,
      token,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/upgrade', requireAuth, authRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = req.body || {};
    const result = await upgradeGuestAccount(req.auth!.user.id, {
      username: typeof body.username === 'string' ? body.username : '',
      password: typeof body.password === 'string' ? body.password : '',
      name: typeof body.name === 'string' ? body.name : undefined,
      email: typeof body.email === 'string' ? body.email : undefined,
      phone: typeof body.phone === 'string' ? body.phone : undefined,
      location: typeof body.location === 'string' ? body.location : undefined,
      bio: typeof body.bio === 'string' ? body.bio : undefined,
      vibe: typeof body.vibe === 'string' ? body.vibe : undefined,
      avatarUrl: typeof body.avatarUrl === 'string' ? body.avatarUrl : undefined,
    });

    if ('error' in result) {
      const status =
        result.code === 'USERNAME_TAKEN' || result.code === 'EMAIL_TAKEN'
          ? 409
          : result.code === 'NOT_FOUND'
            ? 404
            : 400;
      res.status(status).json({ error: result.error });
      return;
    }

    for (const [ws, session] of socketSessions.entries()) {
      if (session.userId !== result.record.user.id) continue;
      session.userName = result.record.user.name;
      session.userUsername = result.record.user.username || '';
      session.avatarUrl = result.record.user.avatarUrl || '';
      session.vibe = result.record.user.vibe || '';
      if (session.roomId) {
        broadcastToRoom(
          session.roomId,
          {
            type: 'PRESENCE_UPDATE',
            roomId: session.roomId,
            onlineUsers: getRoomOnlineUsers(session.roomId),
          },
          ws
        );
      }
    }

    broadcastToAllAuthenticated({ type: 'COMMUNITY_UPDATED' });
    res.json({
      user: result.record.user,
      theme: result.record.theme,
      chatBg: result.record.chatBg,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/logout', async (req, res, next) => {
  try {
    const bearerToken = extractBearerToken(req);
    const cookieTokens = parseAllCookieTokens(req.headers.cookie);
    if (!bearerToken && cookieTokens.length > 0 && !isSameOriginOrCustomHeader(req)) {
      res.status(403).json({ error: 'CSRF validation failed' });
      return;
    }
    const tokensToDelete = Array.from(new Set([...(bearerToken ? [bearerToken] : []), ...cookieTokens]));
    for (const token of tokensToDelete) {
      await deleteSessionByToken(token);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/auth/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const record = (await getUserWithLinkedProviders(req.auth!.user.id)) || req.auth!;
    res.json({
      user: record.user,
      theme: record.theme,
      chatBg: record.chatBg,
    });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/users/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const record = req.auth!;
    const body = req.body || {};

    if (body.whatsappBot?.webhookUrl && String(body.whatsappBot.webhookUrl).trim()) {
      const checkedHook = await validatePublicHttpUrl(String(body.whatsappBot.webhookUrl).trim());
      if (!checkedHook) {
        res.status(400).json({ error: 'Invalid or disallowed public webhook URL' });
        return;
      }
    }

    if (typeof body.avatarUrl === 'string' && body.avatarUrl.trim()) {
      const candidate = body.avatarUrl.trim();
      const allowedAvatar =
        candidate.startsWith('https://') ||
        candidate.startsWith('/api/avatars/') ||
        /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(candidate);
      if (!allowedAvatar || candidate.length > 500_000) {
        res.status(400).json({ error: 'Unsupported or unsafe avatar URL format' });
        return;
      }
    }

    const updated = await updateUserProfile(record.user.id, {
      name: body.name,
      username: body.username,
      email: body.email,
      phone: body.phone,
      location: body.location,
      bio: body.bio,
      avatarUrl: body.avatarUrl,
      vibe: body.vibe,
      theme: body.theme,
      chatBg: body.chatBg,
      bubbleStyle: body.bubbleStyle,
      seenChangelogId: body.seenChangelogId,
      whatsappBot: body.whatsappBot,
    });

    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if ('paymentRequired' in updated) {
      res.status(402).json({
        error: updated.error,
        code: updated.code || 'THEME_LOCKED',
        themeId: updated.themeId,
        priceKes: updated.priceKes,
      });
      return;
    }
    if ('conflict' in updated) {
      res.status(409).json({ error: updated.error });
      return;
    }

  for (const [ws, session] of socketSessions.entries()) {
    if (session.userId === updated.user.id) {
      session.userName = updated.user.name;
      session.userUsername = updated.user.username || '';
      session.avatarUrl = updated.user.avatarUrl || '';
      session.vibe = updated.user.vibe || '';
      if (session.roomId) {
        broadcastToRoom(session.roomId, {
          type: 'PRESENCE_UPDATE',
          roomId: session.roomId,
          onlineUsers: getRoomOnlineUsers(session.roomId),
        }, ws);
      }
    }
  }

  res.json({
    user: updated.user,
    theme: updated.theme,
    chatBg: updated.chatBg,
  });
  } catch (err) {
    next(err);
  }
});

app.put('/api/users/me/e2ee-key', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const rawPublicKey = typeof req.body?.publicKey === 'string' ? req.body.publicKey : '';
    const claimedFingerprint = typeof req.body?.fingerprint === 'string' ? req.body.fingerprint.trim() : '';
    const checked = verifyP256PublicJwk(rawPublicKey, claimedFingerprint);
    if (!checked.ok && 'error' in checked) {
      res.status(400).json({ error: checked.error });
      return;
    }
    if (!checked.ok) {
      res.status(400).json({ error: 'Invalid public key' });
      return;
    }

    let keyBackup: string | undefined;
    if (typeof req.body?.keyBackup === 'string') {
      const trimmedBackup = req.body.keyBackup.trim();
      if (trimmedBackup.length > 8192) {
        res.status(400).json({ error: 'Key backup payload exceeds size limit.' });
        return;
      }
      if (trimmedBackup) {
        const jsonPart = trimmedBackup.startsWith('chezadm-e2ee-backup:v1:')
          ? trimmedBackup.slice('chezadm-e2ee-backup:v1:'.length)
          : trimmedBackup;
        try {
          const parsedBackup = JSON.parse(jsonPart);
          if (!parsedBackup || typeof parsedBackup !== 'object') {
            res.status(400).json({ error: 'Malformed key backup payload.' });
            return;
          }
        } catch {
          res.status(400).json({ error: 'Malformed key backup payload.' });
          return;
        }
      }
      keyBackup = trimmedBackup;
    }

    const updated = await updateUserE2eeKey(req.auth!.user.id, {
      publicKey: checked.canonicalJson,
      fingerprint: checked.fingerprint,
      keyBackup,
    });
    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    listUserPresencePeerIds(req.auth!.user.id)
      .then((peerIds) => {
        const event = {
          type: 'E2EE_KEY_UPDATED',
          userId: req.auth!.user.id,
          publicKey: checked.canonicalJson,
          fingerprint: checked.fingerprint,
        };
        for (const peerId of peerIds) {
          sendToUser(peerId, event);
        }
      })
      .catch(() => {});

    res.json({
      user: updated.user,
      publicKey: checked.canonicalJson,
      fingerprint: checked.fingerprint,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/users/me/e2ee-backup', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.auth!.user.id;
    const backup = await getUserE2eeBackup(userId);
    if (!backup) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const passkeys = await listUserPasskeys(userId);
    res.json({
      ...backup,
      hasPasskey: passkeys.length > 0,
    });
  } catch (err) {
    next(err);
  }
});

interface ValidatedKeyRecord {
  fingerprint: string;
  publicKeyJwk: { kty: 'EC'; crv: 'P-256'; x: string; y: string };
  privateKeyJwk: Record<string, unknown>;
  createdAt: number;
}

interface ValidatedE2eeBundle {
  active: ValidatedKeyRecord;
  history: Record<string, ValidatedKeyRecord>;
}

function validateE2eeKeyRecord(raw: unknown): { ok: true; record: ValidatedKeyRecord; canonicalPublicJson: string } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Invalid key record.' };
  }
  const item = raw as {
    fingerprint?: unknown;
    publicKeyJwk?: unknown;
    privateKeyJwk?: unknown;
    createdAt?: unknown;
  };
  const pubRaw =
    typeof item.publicKeyJwk === 'string'
      ? item.publicKeyJwk
      : item.publicKeyJwk && typeof item.publicKeyJwk === 'object'
        ? JSON.stringify(item.publicKeyJwk)
        : '';
  const claimedFp = typeof item.fingerprint === 'string' ? item.fingerprint.trim() : '';
  const pubCheck = verifyP256PublicJwk(pubRaw, claimedFp);
  if (!pubCheck.ok) {
    return { ok: false, error: 'error' in pubCheck ? pubCheck.error : 'Invalid public key.' };
  }
  if (!item.privateKeyJwk || typeof item.privateKeyJwk !== 'object') {
    return { ok: false, error: 'Missing private key material.' };
  }
  const priv = item.privateKeyJwk as Record<string, unknown>;
  if (
    priv.kty !== 'EC' ||
    priv.crv !== 'P-256' ||
    typeof priv.d !== 'string' ||
    typeof priv.x !== 'string' ||
    typeof priv.y !== 'string'
  ) {
    return { ok: false, error: 'Invalid private key format.' };
  }
  const canonicalPub = JSON.parse(pubCheck.canonicalJson) as {
    kty: 'EC';
    crv: 'P-256';
    x: string;
    y: string;
  };
  if (priv.x !== canonicalPub.x || priv.y !== canonicalPub.y) {
    return { ok: false, error: 'Private key does not match public key.' };
  }
  return {
    ok: true,
    canonicalPublicJson: pubCheck.canonicalJson,
    record: {
      fingerprint: pubCheck.fingerprint,
      publicKeyJwk: canonicalPub,
      privateKeyJwk: {
        kty: 'EC',
        crv: 'P-256',
        x: priv.x,
        y: priv.y,
        d: priv.d,
        ext: true,
        key_ops: ['deriveBits'],
      },
      createdAt:
        typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)
          ? Math.floor(item.createdAt)
          : Date.now(),
    },
  };
}

function validateE2eeBundlePayload(
  raw: unknown
): { ok: true; bundle: ValidatedE2eeBundle; canonicalPublicJson: string; serialized: string } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Invalid encryption key bundle.' };
  }
  const payload = raw as { active?: unknown; history?: unknown };
  const activeCheck = validateE2eeKeyRecord(payload.active);
  if (!activeCheck.ok) {
    return { ok: false, error: 'error' in activeCheck ? activeCheck.error : 'Invalid active encryption key.' };
  }
  const history: Record<string, ValidatedKeyRecord> = {
    [activeCheck.record.fingerprint]: activeCheck.record,
  };
  if (payload.history && typeof payload.history === 'object') {
    const entries = Object.entries(payload.history as Record<string, unknown>).slice(0, 20);
    for (const [, val] of entries) {
      const check = validateE2eeKeyRecord(val);
      if (check.ok) {
        history[check.record.fingerprint] = check.record;
      }
    }
  }
  const bundle: ValidatedE2eeBundle = { active: activeCheck.record, history };
  const serialized = JSON.stringify(bundle);
  if (serialized.length > 65536) {
    return { ok: false, error: 'Encryption key bundle exceeds size limit.' };
  }
  return {
    ok: true,
    bundle,
    canonicalPublicJson: activeCheck.canonicalPublicJson,
    serialized,
  };
}

app.get('/api/users/me/e2ee-sync', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.auth!.user.id;
    const state = await getUserE2eeSyncState(userId);
    if (!state) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const passkeys = await listUserPasskeys(userId);
    let syncedBundle: ValidatedE2eeBundle | undefined;
    if (state.e2eeSyncMode === 'all_devices' && state.e2eeSyncedBundle) {
      const decrypted = decryptSecret(state.e2eeSyncedBundle);
      if (decrypted) {
        try {
          const parsed = JSON.parse(decrypted);
          const validated = validateE2eeBundlePayload(parsed);
          if (validated.ok) {
            syncedBundle = validated.bundle;
          }
        } catch {
          // ignore malformed stored payload
        }
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      syncMode: state.e2eeSyncMode,
      e2eeKeyFingerprint: state.e2eeKeyFingerprint || '',
      hasSyncedBundle: Boolean(state.e2eeSyncMode === 'all_devices' && syncedBundle),
      hasPasskeyVault: Boolean(state.e2eePasskeyVault),
      hasPasskey: passkeys.length > 0,
      hasBackup: Boolean(state.e2eeKeyBackup),
      bundle: state.e2eeSyncMode === 'all_devices' ? syncedBundle : undefined,
    });
  } catch (err) {
    next(err);
  }
});

app.put('/api/users/me/e2ee-sync-mode', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.auth!.user.id;
    const rawMode = req.body?.syncMode;
    if (rawMode !== 'all_devices' && rawMode !== 'current_device') {
      res.status(400).json({ error: 'Invalid sync mode. Choose all_devices or current_device.' });
      return;
    }
    let encryptedSyncedBundle: string | undefined;
    let publicKey: string | undefined;
    let fingerprint: string | undefined;
    if (rawMode === 'all_devices' && req.body?.bundle) {
      const validated = validateE2eeBundlePayload(req.body.bundle);
      if (!validated.ok) {
        res.status(400).json({ error: 'error' in validated ? validated.error : 'Invalid encryption key bundle.' });
        return;
      }
      encryptedSyncedBundle = encryptSecret(validated.serialized);
      publicKey = validated.canonicalPublicJson;
      fingerprint = validated.bundle.active.fingerprint;
    }

    const updated = await updateUserE2eeSyncMode(userId, rawMode, {
      encryptedSyncedBundle,
      publicKey,
      fingerprint,
    });
    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    sendToUser(userId, {
      type: 'E2EE_SYNC_MODE_UPDATED',
      syncMode: rawMode,
      hasE2eeSyncedKey: Boolean(updated.user.hasE2eeSyncedKey),
    });

    if (publicKey && fingerprint) {
      listUserPresencePeerIds(userId)
        .then((peerIds) => {
          const event = { type: 'E2EE_KEY_UPDATED', userId, publicKey, fingerprint };
          for (const peerId of peerIds) sendToUser(peerId, event);
        })
        .catch(() => {});
    }

    res.json({ user: updated.user, syncMode: rawMode });
  } catch (err) {
    next(err);
  }
});

app.put('/api/users/me/e2ee-synced-bundle', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.auth!.user.id;
    const state = await getUserE2eeSyncState(userId);
    if (!state) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (state.e2eeSyncMode !== 'all_devices') {
      res.status(403).json({
        error: 'Multi-device sync is disabled. Switch to All Devices mode to sync keys automatically.',
      });
      return;
    }
    const validated = validateE2eeBundlePayload(req.body?.bundle);
    if (!validated.ok) {
      res.status(400).json({ error: 'error' in validated ? validated.error : 'Invalid encryption key bundle.' });
      return;
    }
    const encrypted = encryptSecret(validated.serialized);
    const shouldUpdateKeyMeta = Boolean(req.body?.publishAsActive || !state.e2eeKeyFingerprint);
    const updated = await saveUserE2eeSyncedBundle(
      userId,
      encrypted,
      shouldUpdateKeyMeta
        ? {
            publicKey: validated.canonicalPublicJson,
            fingerprint: validated.bundle.active.fingerprint,
          }
        : undefined
    );
    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (shouldUpdateKeyMeta) {
      listUserPresencePeerIds(userId)
        .then((peerIds) => {
          const event = {
            type: 'E2EE_KEY_UPDATED',
            userId,
            publicKey: validated.canonicalPublicJson,
            fingerprint: validated.bundle.active.fingerprint,
          };
          for (const peerId of peerIds) sendToUser(peerId, event);
        })
        .catch(() => {});
    }
    res.json({ user: updated.user, synced: true });
  } catch (err) {
    next(err);
  }
});

app.put('/api/users/me/e2ee-passkey-vault', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.auth!.user.id;
    const passkeys = await listUserPasskeys(userId);
    if (passkeys.length === 0) {
      res.status(400).json({
        error: 'Add a passkey in Sign-in & Security before enabling passkey chat unlock.',
      });
      return;
    }
    const validated = validateE2eeBundlePayload(req.body?.bundle);
    if (!validated.ok) {
      res.status(400).json({ error: 'error' in validated ? validated.error : 'Invalid encryption key bundle.' });
      return;
    }
    const encryptedVault = encryptSecret(validated.serialized);
    const updated = await saveUserE2eePasskeyVault(userId, encryptedVault);
    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: updated.user, hasPasskeyVault: true });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/users/me/e2ee-passkey-vault', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const updated = await saveUserE2eePasskeyVault(req.auth!.user.id, '');
    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: updated.user, hasPasskeyVault: false });
  } catch (err) {
    next(err);
  }
});

app.post('/api/users/me/e2ee-passkey/unlock/options', requireAuth, authRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.auth!.user.id;
    const state = await getUserE2eeSyncState(userId);
    if (!state) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (!state.e2eePasskeyVault && !state.e2eeSyncedBundle) {
      res.status(400).json({
        error: 'No passkey-protected encryption key is saved yet. Save it from the device that currently reads your chats.',
      });
      return;
    }
    const userPasskeys = await listUserPasskeys(userId);
    if (userPasskeys.length === 0) {
      res.status(400).json({ error: 'No passkey is registered on your account.' });
      return;
    }
    const { rpID } = resolveWebAuthnRpConfig(req);
    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials: userPasskeys.map((pk) => ({
        id: pk.id,
        transports: pk.transports as AuthenticatorTransport[],
      })),
      userVerification: 'preferred',
    });
    const challengeId = createWebAuthnChallenge({
      challenge: options.challenge,
      userId,
      mode: 'login',
    });
    res.json({ options, challengeId });
  } catch (err) {
    next(err);
  }
});

app.post('/api/users/me/e2ee-passkey/unlock/verify', requireAuth, authRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.auth!.user.id;
    const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId : '';
    const response = req.body?.response as AuthenticationResponseJSON | undefined;
    if (!challengeId || !response?.id) {
      res.status(400).json({ error: 'Missing passkey verification response.' });
      return;
    }
    const pending = consumeWebAuthnChallenge(challengeId, 'login', userId);
    if (!pending) {
      res.status(401).json({ error: 'Passkey prompt expired. Please try again.' });
      return;
    }
    const stored = await getPasskeyById(response.id);
    if (!stored || stored.userId !== userId) {
      res.status(401).json({ error: 'Passkey does not match your account.' });
      return;
    }
    const { rpID, expectedOrigins } = resolveWebAuthnRpConfig(req);
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: pending.challenge,
      expectedOrigin: expectedOrigins,
      expectedRPID: rpID,
      credential: {
        id: stored.id,
        publicKey: new Uint8Array(Buffer.from(stored.publicKey, 'base64url')),
        counter: stored.counter,
        transports: stored.transports as AuthenticatorTransport[],
      },
    });
    if (!verification.verified) {
      res.status(401).json({ error: 'Passkey verification failed.' });
      return;
    }
    await updatePasskeyCounter(stored.id, verification.authenticationInfo.newCounter);

    const state = await getUserE2eeSyncState(userId);
    if (!state) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const rawEncrypted = state.e2eePasskeyVault || state.e2eeSyncedBundle;
    if (!rawEncrypted) {
      res.status(404).json({ error: 'No saved encryption key found to unlock.' });
      return;
    }
    const decrypted = decryptSecret(rawEncrypted);
    if (!decrypted) {
      res.status(500).json({ error: 'Could not unlock the saved encryption key.' });
      return;
    }
    let validatedBundle: ValidatedE2eeBundle;
    try {
      const parsed = JSON.parse(decrypted);
      const checked = validateE2eeBundlePayload(parsed);
      if (!checked.ok) {
        res.status(500).json({ error: 'Saved encryption key data is invalid.' });
        return;
      }
      validatedBundle = checked.bundle;
    } catch {
      res.status(500).json({ error: 'Saved encryption key data could not be read.' });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      bundle: validatedBundle,
      syncMode: state.e2eeSyncMode,
    });
  } catch (err) {
    next(err);
  }
});

// Mobile claims its decrypted E2EE key bundle using the short-lived, single-use
// ticket issued after passkey verification in the system browser.
app.post('/api/users/me/e2ee-passkey/mobile-claim', requireAuth, authRateLimit, async (req: AuthenticatedRequest, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const userId = req.auth!.user.id;
    const ticket = typeof req.body?.ticket === 'string' ? req.body.ticket.trim() : '';
    const consumed = consumeE2eeUnlockTicket(ticket, userId);
    if (!consumed) {
      res.status(401).json({ error: 'Unlock verification expired. Please tap Verify again.' });
      return;
    }
    const state = await getUserE2eeSyncState(userId);
    if (!state) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const rawEncrypted = state.e2eePasskeyVault || state.e2eeSyncedBundle;
    if (!rawEncrypted) {
      res.status(404).json({ error: 'No saved encryption key found to unlock.' });
      return;
    }
    const decrypted = decryptSecret(rawEncrypted);
    if (!decrypted) {
      res.status(500).json({ error: 'Could not unlock the saved encryption key.' });
      return;
    }
    let validatedBundle: ValidatedE2eeBundle;
    try {
      const parsed = JSON.parse(decrypted);
      const checked = validateE2eeBundlePayload(parsed);
      if (!checked.ok) {
        res.status(500).json({ error: 'Saved encryption key data is invalid.' });
        return;
      }
      validatedBundle = checked.bundle;
    } catch {
      res.status(500).json({ error: 'Saved encryption key data could not be read.' });
      return;
    }

    res.json({
      bundle: validatedBundle,
      syncMode: state.e2eeSyncMode,
      e2eeKeyFingerprint: validatedBundle.active.fingerprint || state.e2eeKeyFingerprint || '',
    });
  } catch (err) {
    next(err);
  }
});

app.get(
  '/api/rooms/:roomId/members/:userId/profile',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const profile = await getUserProfileDetailed(
        req.auth!.user.id,
        String(req.params.userId || ''),
        String(req.params.roomId || '')
      );
      if (!profile) {
        res.status(404).json({ error: 'Profile not found in this room' });
        return;
      }
      const peerOnline = hasOpenUserSocket(profile.id);
      res.json({
        profile: {
          ...profile,
          isOnline: peerOnline,
          lastSeen: peerOnline ? undefined : profile.lastSeen,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

app.get('/api/users/blocked', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const blockedUserIds = await listBlockedUserIds(req.auth!.user.id);
    res.json({ blockedUserIds });
  } catch (err) {
    next(err);
  }
});

app.get('/api/users/:userId/profile', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const profile = await getUserProfileDetailed(
      req.auth!.user.id,
      String(req.params.userId || '')
    );
    if (!profile) {
      res.status(404).json({ error: 'User profile not found' });
      return;
    }
    const peerOnline = hasOpenUserSocket(profile.id);
    res.json({
      profile: {
        ...profile,
        isOnline: peerOnline,
        lastSeen: peerOnline ? undefined : profile.lastSeen,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/users/:userId/block', requireAuth, socialRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    const targetId = String(req.params.userId || '').trim();
    if (!targetId || targetId === req.auth!.user.id) {
      res.status(400).json({ error: 'Invalid user to block.' });
      return;
    }
    const ok = await blockUser(req.auth!.user.id, targetId);
    if (!ok) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const blockedUserIds = await listBlockedUserIds(req.auth!.user.id);
    sendToUser(req.auth!.user.id, { type: 'BLOCK_LIST_UPDATED', blockedUserIds });
    res.json({ ok: true, blockedUserIds });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/users/:userId/block', requireAuth, socialRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    const targetId = String(req.params.userId || '').trim();
    await unblockUser(req.auth!.user.id, targetId);
    const blockedUserIds = await listBlockedUserIds(req.auth!.user.id);
    sendToUser(req.auth!.user.id, { type: 'BLOCK_LIST_UPDATED', blockedUserIds });
    res.json({ ok: true, blockedUserIds });
  } catch (err) {
    next(err);
  }
});

app.post('/api/users/:userId/report', requireAuth, socialRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    const targetId = String(req.params.userId || '').trim();
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    const details = typeof req.body?.details === 'string' ? req.body.details.trim() : '';
    const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId.trim().toUpperCase() : undefined;
    const alsoBlock = Boolean(req.body?.alsoBlock);
    const alsoClearChat = Boolean(req.body?.alsoClearChat);

    if (!reason) {
      res.status(400).json({ error: 'Select a reason for this report.' });
      return;
    }
    const saved = await reportUser({
      reporterId: req.auth!.user.id,
      reportedId: targetId,
      roomId,
      reason,
      details,
    });
    if (!saved) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    let blockedUserIds: string[] | undefined;
    if (alsoBlock) {
      await blockUser(req.auth!.user.id, targetId);
      blockedUserIds = await listBlockedUserIds(req.auth!.user.id);
      sendToUser(req.auth!.user.id, { type: 'BLOCK_LIST_UPDATED', blockedUserIds });
    }
    let clearedAt: number | undefined;
    if (alsoClearChat && roomId) {
      const cleared = await clearRoomHistory(roomId, req.auth!.user.id);
      if (cleared) clearedAt = cleared.clearedAt;
    }
    res.status(201).json({ ok: true, reportId: saved.id, blockedUserIds, clearedAt });
  } catch (err) {
    next(err);
  }
});

app.get('/api/users/directory', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const q = typeof req.query?.q === 'string' ? req.query.q : '';
    const limit = typeof req.query?.limit === 'string' ? Number(req.query.limit) : 60;
    const offset = typeof req.query?.offset === 'string' ? Number(req.query.offset) : 0;
    const result = await listCommunityUsers(req.auth!.user.id, {
      query: q,
      limit,
      offset,
    });
    const enriched = result.users
      .map((u) => {
        const isOnline = hasOpenUserSocket(u.id);
        return {
          ...u,
          isOnline,
          lastSeen: isOnline ? undefined : u.lastSeen,
        };
      })
      .sort((a, b) => {
        const onlineDiff = (b.isOnline ? 1 : 0) - (a.isOnline ? 1 : 0);
        if (onlineDiff !== 0) return onlineDiff;
        return b.createdAt - a.createdAt;
      });
    res.json({
      users: enriched,
      totalCount: result.totalCount,
      hasMore: result.hasMore,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/friends', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to use friends.' });
      return;
    }
    const lists = await listFriends(req.auth!.user.id);
    res.json({
      ...lists,
      friends: lists.friends.map((f) => {
        const peerOnline = hasOpenUserSocket(f.id);
        return {
          ...f,
          isOnline: peerOnline,
          lastSeen: peerOnline ? undefined : f.lastSeen,
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/close-friends', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to manage Close Friends.' });
      return;
    }
    res.json({ friendIds: await listCloseFriends(req.auth!.user.id) });
  } catch (err) {
    next(err);
  }
});

app.put('/api/close-friends', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to manage Close Friends.' });
      return;
    }
    const rawFriendIds = req.body?.friendIds;
    if (
      !Array.isArray(rawFriendIds) ||
      rawFriendIds.length > 100 ||
      rawFriendIds.some((id: unknown) => typeof id !== 'string')
    ) {
      res.status(400).json({ error: 'Choose up to 100 friends.' });
      return;
    }
    const previousIds = await listCloseFriends(req.auth!.user.id);
    const saved = await updateCloseFriends(req.auth!.user.id, rawFriendIds);
    if (!saved) {
      res.status(400).json({ error: 'Close Friends can only include people you are friends with.' });
      return;
    }
    const friendIds = await listCloseFriends(req.auth!.user.id);
    for (const friendId of new Set([...previousIds, ...friendIds])) {
      sendToUser(friendId, { type: 'MOMENTS_UPDATED' });
    }
    sendToUser(req.auth!.user.id, { type: 'MOMENTS_UPDATED' });
    res.json({ friendIds });
  } catch (err) {
    next(err);
  }
});

app.get('/api/moments', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to use Moments.' });
      return;
    }
    const moments = await listMoments(req.auth!.user.id);
    res.json({ moments });
  } catch (err) {
    next(err);
  }
});

app.post('/api/moments', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to post Moments.' });
      return;
    }
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (text.length > 500) {
      res.status(400).json({ error: 'Status text must be 500 characters or less.' });
      return;
    }
    const bgColor = typeof req.body?.bgColor === 'string' ? req.body.bgColor.trim() : undefined;
    const activeOwnedMoments = await countActiveMoments(req.auth!.user.id);
    if (activeOwnedMoments >= MAX_ACTIVE_MOMENTS) {
      res.status(429).json({ error: `You can have up to ${MAX_ACTIVE_MOMENTS} active updates.` });
      return;
    }
    const rawAudience = req.body?.audience;
    if (
      rawAudience !== undefined &&
      rawAudience !== 'FRIENDS' &&
      rawAudience !== 'CLOSE_FRIENDS'
    ) {
      res.status(400).json({ error: 'Choose Friends or Close Friends as the audience.' });
      return;
    }
    const audience: MomentAudience =
      rawAudience === 'CLOSE_FRIENDS' ? 'CLOSE_FRIENDS' : 'FRIENDS';
    if (req.body?.mediaDataUrl !== undefined && typeof req.body.mediaDataUrl !== 'string') {
      res.status(400).json({ error: 'Media data is invalid.' });
      return;
    }
    const rawDataUrl = typeof req.body?.mediaDataUrl === 'string' ? req.body.mediaDataUrl : '';
    let media: { content: Buffer; mimeType: string; name: string; durationSec?: number } | undefined;
    if (rawDataUrl) {
      const match = /^data:(image\/(?:jpeg|png|webp|gif)|video\/(?:mp4|webm|quicktime));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(rawDataUrl);
      if (!match) {
        res.status(400).json({ error: 'Choose a supported photo or short video.' });
        return;
      }
      const mimeType = normalizeAllowedMime(match[1]);
      if (!ALLOWED_MOMENT_MEDIA_MIMES.has(mimeType)) {
        res.status(400).json({ error: 'This media type is not supported.' });
        return;
      }
      const content = Buffer.from(match[2], 'base64');
      if (content.length === 0 || content.length > MAX_UPLOAD_BYTES) {
        res.status(400).json({ error: 'Status media must be 10 MB or smaller.' });
        return;
      }
      const durationSec = typeof req.body?.durationSec === 'number' ? req.body.durationSec : undefined;
      media = {
        content,
        mimeType,
        name: typeof req.body?.mediaName === 'string' ? req.body.mediaName.slice(0, 120) : 'Status media',
        durationSec,
      };
    }
    if (!text && !media) {
      res.status(400).json({ error: 'Add text, a photo, or a short video to post.' });
      return;
    }
    const moment = await createMoment({ userId: req.auth!.user.id, text, bgColor, audience, media });
    if (!moment) {
      if ((await countActiveMoments(req.auth!.user.id)) >= MAX_ACTIVE_MOMENTS) {
        res.status(429).json({ error: `You can have up to ${MAX_ACTIVE_MOMENTS} active updates.` });
        return;
      }
      res.status(400).json({
        error: audience === 'CLOSE_FRIENDS'
          ? 'Add someone to Close Friends before posting to that audience.'
          : 'Could not publish this update.',
      });
      return;
    }
    const friendIds = audience === 'CLOSE_FRIENDS'
      ? await listCloseFriends(req.auth!.user.id)
      : (await listFriends(req.auth!.user.id)).friends.map((friend) => friend.id);
    for (const friendId of friendIds) {
      sendToUser(friendId, { type: 'MOMENTS_UPDATED' });
    }
    sendToUser(req.auth!.user.id, { type: 'MOMENTS_UPDATED' });
    res.status(201).json({ moment });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/moments/upload',
  requireAuth,
  uploadRateLimit,
  express.raw({ type: () => true, limit: '11mb' }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (req.auth!.user.isAnonymous) {
        res.status(403).json({ error: 'Register or sign in to post updates.' });
        return;
      }
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const rawName = String(req.headers['x-file-name'] || 'status-media');
      let fileName = rawName;
      try {
        fileName = decodeURIComponent(rawName);
      } catch {
        fileName = rawName;
      }
      let mimeType = normalizeAllowedMime(String(req.headers['x-file-mime'] || ''));
      if (!ALLOWED_MOMENT_MEDIA_MIMES.has(mimeType) && (!mimeType || mimeType === 'application/octet-stream')) {
        const extMatch = /\.([a-z0-9]+)$/i.exec(fileName);
        const ext = extMatch ? extMatch[1].toLowerCase() : '';
        const inferredMap: Record<string, string> = {
          jpg: 'image/jpeg',
          jpeg: 'image/jpeg',
          png: 'image/png',
          webp: 'image/webp',
          gif: 'image/gif',
          mp4: 'video/mp4',
          m4v: 'video/mp4',
          webm: 'video/webm',
          mov: 'video/quicktime',
        };
        if (ext && inferredMap[ext]) mimeType = inferredMap[ext];
      }
      if (!ALLOWED_MOMENT_MEDIA_MIMES.has(mimeType)) {
        res.status(400).json({ error: 'Choose a JPEG, PNG, WebP, GIF, MP4, WebM, or MOV file.' });
        return;
      }
      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        res.status(400).json({ error: 'Status media must be between 1 byte and 10 MB.' });
        return;
      }

      let meta: { text?: string; audience?: MomentAudience; bgColor?: string; durationSec?: number } = {};
      const rawMeta = String(req.headers['x-moment-meta'] || '');
      if (rawMeta) {
        try {
          const decoded = decodeURIComponent(rawMeta);
          const parsed = JSON.parse(decoded);
          if (parsed && typeof parsed === 'object') {
            meta = parsed;
          }
        } catch {
          res.status(400).json({ error: 'Invalid status metadata.' });
          return;
        }
      }

      const text = typeof meta.text === 'string' ? meta.text.trim() : '';
      if (text.length > 500) {
        res.status(400).json({ error: 'Caption must be 500 characters or less.' });
        return;
      }
      const audience: MomentAudience =
        meta.audience === 'CLOSE_FRIENDS' ? 'CLOSE_FRIENDS' : 'FRIENDS';
      const activeOwnedMoments = await countActiveMoments(req.auth!.user.id);
      if (activeOwnedMoments >= MAX_ACTIVE_MOMENTS) {
        res.status(429).json({ error: `You can have up to ${MAX_ACTIVE_MOMENTS} active updates.` });
        return;
      }

      const moment = await createMoment({
        userId: req.auth!.user.id,
        text,
        bgColor: typeof meta.bgColor === 'string' ? meta.bgColor : undefined,
        audience,
        media: {
          content: buffer,
          mimeType,
          name: fileName.slice(0, 120),
          durationSec: typeof meta.durationSec === 'number' ? meta.durationSec : undefined,
        },
      });
      if (!moment) {
        res.status(400).json({
          error:
            audience === 'CLOSE_FRIENDS'
              ? 'Add someone to Close Friends before posting to that audience.'
              : 'Could not publish this update.',
        });
        return;
      }
      const friendIds =
        audience === 'CLOSE_FRIENDS'
          ? await listCloseFriends(req.auth!.user.id)
          : (await listFriends(req.auth!.user.id)).friends.map((friend) => friend.id);
      for (const friendId of friendIds) {
        sendToUser(friendId, { type: 'MOMENTS_UPDATED' });
      }
      sendToUser(req.auth!.user.id, { type: 'MOMENTS_UPDATED' });
      res.status(201).json({ moment });
    } catch (err) {
      next(err);
    }
  }
);

app.get('/api/moments/:momentId/media', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to view status updates.' });
      return;
    }
    const media = await getMomentMedia(String(req.params.momentId || ''), req.auth!.user.id);
    if (!media) {
      res.status(404).json({ error: 'Status media is unavailable.' });
      return;
    }
    res.setHeader('Content-Type', media.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

    const totalSize = media.content.length;
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
    const rangeMatch = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (rangeMatch && totalSize > 0) {
      const start = rangeMatch[1] ? Number(rangeMatch[1]) : 0;
      const end = rangeMatch[2] ? Math.min(totalSize - 1, Number(rangeMatch[2])) : totalSize - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= totalSize) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }
      const chunk = media.content.subarray(start, end + 1);
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(chunk.length));
      res.send(chunk);
      return;
    }

    res.setHeader('Content-Length', String(totalSize));
    res.send(media.content);
  } catch (err) {
    next(err);
  }
});

app.post('/api/moments/:momentId/view', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to view updates.' });
      return;
    }
    const result = await recordMomentView(String(req.params.momentId || ''), req.auth!.user.id);
    if (result.recorded && result.ownerId) {
      sendToUser(result.ownerId, { type: 'MOMENTS_UPDATED' });
    }
    res.json({ ok: true, recorded: result.recorded });
  } catch (err) {
    next(err);
  }
});

app.get('/api/moments/:momentId/views', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to see viewers.' });
      return;
    }
    const viewers = await listMomentViewers(String(req.params.momentId || ''), req.auth!.user.id);
    if (!viewers) {
      res.status(404).json({ error: 'Viewer list unavailable.' });
      return;
    }
    res.json({ viewers });
  } catch (err) {
    next(err);
  }
});

app.post('/api/moments/:momentId/repost', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to repost updates.' });
      return;
    }
    const rawAudience = req.body?.audience;
    if (
      rawAudience !== undefined &&
      rawAudience !== 'FRIENDS' &&
      rawAudience !== 'CLOSE_FRIENDS'
    ) {
      res.status(400).json({ error: 'Choose Friends or Close Friends as the audience.' });
      return;
    }
    const audience: MomentAudience =
      rawAudience === 'CLOSE_FRIENDS' ? 'CLOSE_FRIENDS' : 'FRIENDS';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : undefined;
    if (note && note.length > 500) {
      res.status(400).json({ error: 'Caption must be 500 characters or less.' });
      return;
    }
    const activeOwnedMoments = await countActiveMoments(req.auth!.user.id);
    if (activeOwnedMoments >= MAX_ACTIVE_MOMENTS) {
      res.status(429).json({ error: `You can have up to ${MAX_ACTIVE_MOMENTS} active updates.` });
      return;
    }

    const moment = await repostMoment({
      momentId: String(req.params.momentId || ''),
      userId: req.auth!.user.id,
      audience,
      note,
    });
    if (!moment) {
      res.status(404).json({
        error:
          audience === 'CLOSE_FRIENDS'
            ? 'Add someone to Close Friends before reposting to that audience.'
            : 'Could not repost this status update.',
      });
      return;
    }
    const friendIds =
      audience === 'CLOSE_FRIENDS'
        ? await listCloseFriends(req.auth!.user.id)
        : (await listFriends(req.auth!.user.id)).friends.map((friend) => friend.id);
    for (const friendId of friendIds) {
      sendToUser(friendId, { type: 'MOMENTS_UPDATED' });
    }
    sendToUser(req.auth!.user.id, { type: 'MOMENTS_UPDATED' });
    res.status(201).json({ moment });
  } catch (err) {
    next(err);
  }
});

app.post('/api/moments/:momentId/reactions', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to react to Moments.' });
      return;
    }
    const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji : '';
    if (!(MOMENT_REACTION_EMOJIS as readonly string[]).includes(emoji)) {
      res.status(400).json({ error: 'Choose a supported reaction.' });
      return;
    }
    const momentId = String(req.params.momentId || '');
    const moment = (await listMoments(req.auth!.user.id)).find((item) => item.id === momentId);
    const reactionResult = moment ? await toggleMomentReaction(momentId, req.auth!.user.id, emoji) : null;
    if (!moment || !reactionResult?.ok) {
      res.status(404).json({ error: 'Moment is unavailable.' });
      return;
    }
    if (moment.userId !== req.auth!.user.id) {
      sendToUser(moment.userId, { type: 'MOMENTS_UPDATED' });
      if (reactionResult.action !== 'removed') {
        const reactorLabel = req.auth!.user.username
          ? `@${req.auth!.user.username}`
          : req.auth!.user.name;
        const snippet = moment.text ? moment.text.trim().slice(0, 80) : '';
        sendToUser(moment.userId, {
          type: 'MOMENT_REACTION',
          momentId: moment.id,
          emoji,
          action: reactionResult.action,
          reactorId: req.auth!.user.id,
          reactorName: req.auth!.user.name,
          reactorUsername: req.auth!.user.username,
          reactorAvatarUrl: req.auth!.user.avatarUrl,
          momentText: snippet,
          momentMediaType: moment.mediaType || null,
          reactedAt: Date.now(),
        });
        if (!hasOpenUserSocket(moment.userId)) {
          const body = snippet
            ? `"${snippet}"`
            : moment.mediaType?.startsWith('video')
              ? 'On your video status'
              : moment.mediaType
                ? 'On your photo status'
                : 'Reacted to your status update';
          const title = `${reactorLabel} reacted ${emoji} to your status`;
          if (getVapidPublicKey()) {
            getPushSubscriptionsForUsers([moment.userId])
              .then((subs) => {
                if (!subs.length) return;
                return sendWebPushBatch(
                  subs,
                  {
                    title,
                    body,
                    roomId: '',
                    messageId: `moment:${moment.id}`,
                    url: '/',
                  },
                  async (expiredEndpoint) => {
                    await deletePushSubscriptionByEndpoint(expiredEndpoint);
                  }
                );
              })
              .catch(() => {});
          }
          getMobilePushTokensForUsers([moment.userId])
            .then(async (tokens) => {
              if (!tokens.length) return;
              const badge = await getTotalUnreadCountForUser(moment.userId).catch(() => 1);
              return sendMobilePushBatch(
                tokens,
                {
                  title,
                  body,
                  roomId: '',
                  messageId: `moment:${moment.id}`,
                  channelId: 'chezadm_social_v2',
                  badgeByUserId: { [moment.userId]: badge },
                },
                async (badToken) => {
                  await deleteMobilePushTokenByValue(badToken);
                }
              );
            })
            .catch(() => {});
        }
      }
    }
    res.json({ ok: true, action: reactionResult.action });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/moments/:momentId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to delete Moments.' });
      return;
    }
    const ownerId = req.auth!.user.id;
    const recipients = (await listFriends(ownerId)).friends.map((friend) => friend.id);
    const deleted = await deleteMoment(String(req.params.momentId || ''), ownerId);
    if (!deleted) {
      res.status(404).json({ error: 'Moment is unavailable.' });
      return;
    }
    for (const friendId of recipients) {
      sendToUser(friendId, { type: 'MOMENTS_UPDATED' });
    }
    sendToUser(ownerId, { type: 'MOMENTS_UPDATED' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/friends/requests', requireAuth, socialRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to add friends.' });
      return;
    }
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const result = await sendFriendRequest(req.auth!.user.id, username);
    if (result.status !== 'CREATED') {
      const responses: Record<string, { status: number; error: string }> = {
        INVALID_USERNAME: { status: 400, error: 'Enter a valid username.' },
        ACCOUNT_REQUIRED: { status: 403, error: 'Register or sign in to add friends.' },
        NOT_FOUND: { status: 404, error: 'No registered user has that username.' },
        SELF: { status: 400, error: 'You cannot add yourself.' },
        ANONYMOUS: { status: 400, error: 'Guests cannot receive friend requests. Ask them to register first.' },
        ALREADY_FRIENDS: { status: 409, error: 'You are already friends.' },
        ALREADY_PENDING: { status: 409, error: 'A friend request is already pending.' },
        INCOMING_REQUEST: { status: 409, error: 'They already sent you a request. Accept it from Incoming requests.' },
        BLOCKED: { status: 403, error: 'Unable to send a friend request because one of you has blocked the other.' },
      };
      const response = responses[result.status];
      res.status(response.status).json({ error: response.error });
      return;
    }

    if (result.targetId) {
      sendToUser(result.targetId, {
        type: 'FRIEND_REQUEST_RECEIVED',
        senderName: req.auth!.user.name,
      });
      sendToUser(req.auth!.user.id, { type: 'FRIENDS_UPDATED' });
    }
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/friends/requests/:friendId/respond',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (req.auth!.user.isAnonymous) {
        res.status(403).json({ error: 'Register or sign in to manage friend requests.' });
        return;
      }
      const action = req.body?.action;
      if (action !== 'accept' && action !== 'decline') {
        res.status(400).json({ error: 'Choose accept or decline.' });
        return;
      }
      const friendId = String(req.params.friendId || '').trim();
      const updated = await respondToFriendRequest(req.auth!.user.id, friendId, action);
      if (!updated) {
        res.status(404).json({ error: 'That incoming friend request is no longer available.' });
        return;
      }
      sendToUser(friendId, { type: 'FRIENDS_UPDATED' });
      sendToUser(req.auth!.user.id, { type: 'FRIENDS_UPDATED' });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

app.delete(
  '/api/friends/requests/:friendId',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (req.auth!.user.isAnonymous) {
        res.status(403).json({ error: 'Register or sign in to manage friend requests.' });
        return;
      }
      const friendId = String(req.params.friendId || '').trim();
      const canceled = await cancelFriendRequest(req.auth!.user.id, friendId);
      if (!canceled) {
        res.status(404).json({ error: 'No matching pending outgoing request found.' });
        return;
      }
      sendToUser(friendId, { type: 'FRIENDS_UPDATED' });
      sendToUser(req.auth!.user.id, { type: 'FRIENDS_UPDATED' });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

app.delete(
  '/api/friends/:friendId',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (req.auth!.user.isAnonymous) {
        res.status(403).json({ error: 'Register or sign in to manage friends.' });
        return;
      }
      const friendId = String(req.params.friendId || '').trim();
      const removed = await removeFriend(req.auth!.user.id, friendId);
      if (!removed) {
        res.status(404).json({ error: 'Friend relationship not found.' });
        return;
      }
      sendToUser(friendId, { type: 'FRIENDS_UPDATED' });
      sendToUser(req.auth!.user.id, { type: 'FRIENDS_UPDATED' });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/friends/:friendId/chat',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (req.auth!.user.isAnonymous) {
        res.status(403).json({ error: 'Register or sign in to start friend chats.' });
        return;
      }
      const friendId = String(req.params.friendId || '').trim();
      const result = await getOrCreateFriendRoom(req.auth!.user.id, friendId);
      if (!result) {
        res.status(403).json({ error: 'You must be friends before starting a direct chat.' });
        return;
      }
      const deliveredReceipt = await markRoomAsDelivered(result.room.id, req.auth!.user.id);
      if (deliveredReceipt) {
        broadcastReadReceipt(result.room.id, deliveredReceipt);
      }
      const [readReceipts, members] = await Promise.all([
        getRoomReadReceipts(result.room.id),
        listRoomMembers(result.room.id, req.auth!.user.id),
      ]);
      broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
      res.json({
        ...result,
        readReceipts,
        members: attachOnlinePresenceToMembers(members || []),
        room: enrichRoomWithPresence(result.room),
      });
    } catch (err) {
      next(err);
    }
  }
);

function resolveSafeAppOrigin(req: express.Request): string | undefined {
  const configured = process.env.APP_URL?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall back to request host
    }
  }
  const host = getRequestHost(req);
  if (!host) return undefined;
  const proto = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  return `${proto}://${host}`;
}

async function notifyAndBroadcastTipSettled(input: {
  senderId: string;
  senderName: string;
  senderUsername?: string;
  recipientId: string;
  recipientName: string;
  recipientUsername?: string;
  roomId?: string;
  amountKes: number;
  note?: string;
  reference: string;
  source: 'PAYSTACK' | 'WALLET';
  senderWallet?: any;
  recipientWallet?: any;
}): Promise<void> {
  if (input.recipientWallet) {
    sendToUser(input.recipientId, {
      type: 'WALLET_UPDATED',
      wallet: input.recipientWallet,
      event: {
        kind: 'TIP_RECEIVED',
        amountKes: input.amountKes,
        senderId: input.senderId,
        senderName: input.senderName,
        senderUsername: input.senderUsername,
        note: input.note || '',
        reference: input.reference,
        source: input.source,
      },
    });
  }
  if (input.senderWallet) {
    sendToUser(input.senderId, {
      type: 'WALLET_UPDATED',
      wallet: input.senderWallet,
    });
  }

  let targetRoomId = input.roomId;
  if (targetRoomId) {
    const memberOk =
      (await isRoomMember(targetRoomId, input.senderId)) &&
      (await isRoomMember(targetRoomId, input.recipientId));
    if (!memberOk) targetRoomId = undefined;
  }
  if (!targetRoomId) {
    targetRoomId = (await findDirectRoomIdBetweenUsers(input.senderId, input.recipientId)) || undefined;
  }
  if (targetRoomId) {
    const noteSuffix = input.note ? ` — "${input.note}"` : '';
    const tipMsg = await createMessage({
      roomId: targetRoomId,
      senderId: input.senderId,
      senderName: input.senderName,
      senderUsername: input.senderUsername,
      content: `${input.senderName} sent a KES ${input.amountKes.toLocaleString()} tip to ${input.recipientName}${noteSuffix}`,
      type: 'SYSTEM',
    });
    if (tipMsg) {
      broadcastToRoom(targetRoomId, { type: 'CHAT_MESSAGE', message: tipMsg });
    }
  }
}

function isPlatformAdminEmail(email?: string | null): boolean {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return false;
  const configured = (process.env.CHEZADM_ADMIN_EMAILS || '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  if (configured.length > 0) {
    return configured.includes(clean);
  }
  return clean === 'kennyleyy0@gmail.com';
}

async function notifyAndBroadcastPurchaseSettled(input: {
  userId: string;
  itemType?: MonetizationItemType;
  itemId?: string;
  amountKes: number;
  reference: string;
  wallet?: any;
  updatedUser?: any;
  updatedRoom?: Room;
  includeAdminRevenue?: boolean;
}): Promise<{ monetization: any; enrichedRoom?: Room }> {
  const monetization = await getMonetizationStatus(input.userId, Boolean(input.includeAdminRevenue));
  if (input.updatedUser) {
    sendToUser(input.userId, {
      type: 'USER_UPDATED',
      user: input.updatedUser,
      monetization,
    });
  }
  if (input.wallet) {
    sendToUser(input.userId, {
      type: 'WALLET_UPDATED',
      wallet: input.wallet,
      event: {
        kind: 'PURCHASE',
        itemType: input.itemType || 'VERIFIED_BADGE',
        itemId: input.itemId || '',
        amountKes: input.amountKes,
        reference: input.reference,
      },
    });
  }
  let enrichedRoom: Room | undefined;
  if (input.updatedRoom) {
    enrichedRoom = enrichRoomWithPresence(input.updatedRoom);
    broadcastToRoom(enrichedRoom.id, { type: 'ROOM_UPDATED', room: enrichedRoom });
    const memberIds = await getRoomMemberIds(enrichedRoom.id);
    for (const memberId of memberIds) {
      sendToUser(memberId, { type: 'ROOM_UPDATED', room: enrichedRoom });
    }
  }
  return { monetization, enrichedRoom };
}

app.get('/api/monetization/status', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.auth!.user;
    if (user.isAnonymous) {
      res.json({
        isVerified: false,
        premiumExpiresAt: 0,
        unlockedThemeIds: ['zen_fountain'],
        unlockedBubbleIds: [DEFAULT_BUBBLE_STYLE_ID],
        verifiedPriceKes: MONETIZATION_PRICING.VERIFIED_BADGE_KES,
        verifiedDurationDays: MONETIZATION_PRICING.VERIFIED_BADGE_DAYS,
        videoThemePriceKes: MONETIZATION_PRICING.VIDEO_THEME_KES,
        roomBoostPriceKes: MONETIZATION_PRICING.ROOM_BOOST_KES,
        roomBoostDurationDays: MONETIZATION_PRICING.ROOM_BOOST_DAYS,
      });
      return;
    }
    const status = await getMonetizationStatus(user.id, isPlatformAdminEmail(user.email));
    res.json(status);
  } catch (err) {
    next(err);
  }
});

app.post('/api/monetization/purchase', requireAuth, tipRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.auth!.user;
    if (user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to unlock ChezaDM Verified or themes.' });
      return;
    }

    const rawItemType = typeof req.body?.itemType === 'string' ? req.body.itemType.trim().toUpperCase() : '';
    if (
      rawItemType !== 'VERIFIED_BADGE' &&
      rawItemType !== 'VIDEO_THEME' &&
      rawItemType !== 'BUBBLE_STYLE' &&
      rawItemType !== 'ROOM_BOOST'
    ) {
      res.status(400).json({ error: 'Invalid item type.' });
      return;
    }
    const itemType = rawItemType as MonetizationItemType;
    const rawItemId = typeof req.body?.itemId === 'string' ? req.body.itemId.trim().slice(0, 120) : '';
    const rawRoomId = typeof req.body?.roomId === 'string' ? req.body.roomId.trim().toUpperCase().slice(0, 24) : '';
    const rawMethod = typeof req.body?.paymentMethod === 'string' ? req.body.paymentMethod.trim().toUpperCase() : 'WALLET';
    const paymentMethod: MonetizationPaymentMethod =
      rawMethod === 'STK_PUSH' || rawMethod === 'CHECKOUT' ? (rawMethod as MonetizationPaymentMethod) : 'WALLET';

    const includeAdmin = isPlatformAdminEmail(user.email);
    const configured = isPaystackConfigured();
    const isVerifiedNow = Number(user.premiumExpiresAt || 0) > Date.now();

    let serverPriceKes = 0;
    let resolvedItemId = rawItemId;
    let resolvedRoomId: string | undefined;
    let description = '';

    if (itemType === 'VERIFIED_BADGE') {
      serverPriceKes = MONETIZATION_PRICING.VERIFIED_BADGE_KES;
      resolvedItemId = 'verified_30d';
      description = `ChezaDM Verified Badge (${MONETIZATION_PRICING.VERIFIED_BADGE_DAYS} days)`;
    } else if (itemType === 'VIDEO_THEME') {
      const theme = findCuratedVideoThemeById(rawItemId) || findCuratedVideoThemeByValue(rawItemId);
      if (!theme) {
        res.status(404).json({ error: 'Video theme not found.' });
        return;
      }
      resolvedItemId = theme.id;
      serverPriceKes = theme.isFree || isVerifiedNow ? 0 : theme.priceKes;
      description = `Video Theme: ${theme.title}`;
    } else if (itemType === 'BUBBLE_STYLE') {
      const bubble = findBubbleStyleById(rawItemId);
      if (!bubble) {
        res.status(404).json({ error: 'Chat bubble style not found.' });
        return;
      }
      resolvedItemId = bubble.id;
      serverPriceKes = bubble.isFree || isVerifiedNow ? 0 : bubble.priceKes;
      description = `Animated Bubble: ${bubble.title}`;
    } else {
      const targetRoomId = rawRoomId || rawItemId.toUpperCase();
      if (!targetRoomId || !(await isRoomMember(targetRoomId, user.id))) {
        res.status(403).json({ error: 'Join this chat before boosting its expiry.' });
        return;
      }
      resolvedRoomId = targetRoomId;
      resolvedItemId = targetRoomId;
      serverPriceKes = isVerifiedNow ? 0 : MONETIZATION_PRICING.ROOM_BOOST_KES;
      description = `7-Day Room Boost (${targetRoomId})`;
    }

    if (serverPriceKes === 0 || paymentMethod === 'WALLET') {
      const instant = await purchaseMonetizationItemFromWalletOrFree({
        userId: user.id,
        itemType,
        itemId: resolvedItemId,
        roomId: resolvedRoomId,
        paystackConfigured: configured,
        includePlatformRevenue: includeAdmin,
      });
      if ('error' in instant) {
        const status = instant.code === 'FORBIDDEN' ? 403 : instant.code === 'INVALID_ITEM' ? 404 : 400;
        res.status(status).json({ error: instant.error });
        return;
      }

      const broadcast = await notifyAndBroadcastPurchaseSettled({
        userId: user.id,
        itemType,
        itemId: resolvedItemId,
        amountKes: instant.amountKes,
        reference: instant.reference,
        wallet: instant.wallet,
        updatedUser: instant.user,
        updatedRoom: instant.room,
        includeAdminRevenue: includeAdmin,
      });

      res.json({
        status: 'COMPLETED',
        paymentMethod: instant.isFreeUnlock ? 'FREE' : 'WALLET',
        reference: instant.reference,
        amountKes: instant.amountKes,
        itemType,
        itemId: resolvedItemId,
        user: instant.user,
        wallet: instant.wallet,
        monetization: broadcast.monetization,
        room: broadcast.enrichedRoom,
      });
      return;
    }

    if (!configured) {
      res.status(400).json({ error: 'Add PAYSTACK_SECRET_KEY on the server or pay from your wallet balance.' });
      return;
    }

    const email =
      user.email && user.email.includes('@')
        ? user.email
        : `${(user.username || user.id).replace(/[^a-zA-Z0-9._-]/g, '')}@chezadm.app`;
    const reference = `CHZ_PUR_${crypto.randomUUID().replace(/-/g, '').slice(0, 14).toUpperCase()}`;

    if (paymentMethod === 'STK_PUSH') {
      let rawPhone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
      if (!rawPhone) {
        const { wallet: payoutRow } = await getWalletPayoutRow(user.id);
        if (payoutRow?.payout_method === 'MPESA' && payoutRow?.payout_account_number) {
          rawPhone = String(payoutRow.payout_account_number);
        } else if (user.phone) {
          rawPhone = user.phone;
        }
      }
      if (!normalizeKenyaPhoneForPaystack(rawPhone)) {
        res.status(400).json({ error: 'Enter a valid Kenyan M-Pesa phone number (e.g. 0712345678).' });
        return;
      }

      const charge = await chargeMpesaStkPush({
        email,
        amountKobo: serverPriceKes * 100,
        reference,
        phone: rawPhone,
        metadata: {
          kind: 'PURCHASE',
          itemType,
          itemId: resolvedItemId,
          senderId: user.id,
          senderName: user.name,
          roomId: resolvedRoomId || '',
          phone: rawPhone,
          description,
        },
      });

      await createPendingPaystackPayment({
        reference: charge.reference,
        kind: 'PURCHASE',
        senderId: user.id,
        recipientId: user.id,
        roomId: resolvedRoomId,
        itemType,
        itemId: resolvedItemId,
        amountKobo: serverPriceKes * 100,
        currency: 'KES',
        note: description,
      });

      if (charge.status === 'success') {
        const settled = await completePaystackPayment({
          reference: charge.reference,
          verifiedAmountKobo: serverPriceKes * 100,
          verifiedCurrency: 'KES',
          channel: 'mobile_money',
          paystackConfigured: true,
        });
        if ('ok' in settled && settled.ok) {
          const broadcast = await notifyAndBroadcastPurchaseSettled({
            userId: user.id,
            itemType,
            itemId: resolvedItemId,
            amountKes: serverPriceKes,
            reference: charge.reference,
            wallet: settled.recipientWallet,
            updatedUser: settled.updatedUser,
            updatedRoom: settled.updatedRoom,
            includeAdminRevenue: includeAdmin,
          });
          res.json({
            status: 'COMPLETED',
            paymentMethod: 'STK_PUSH',
            reference: charge.reference,
            displayText: charge.displayText,
            amountKes: serverPriceKes,
            itemType,
            itemId: resolvedItemId,
            user: settled.updatedUser,
            wallet: settled.recipientWallet,
            monetization: broadcast.monetization,
            room: broadcast.enrichedRoom,
          });
          return;
        }
      }

      res.json({
        status: 'STK_SENT',
        paymentMethod: 'STK_PUSH',
        reference: charge.reference,
        displayText: charge.displayText,
        amountKes: serverPriceKes,
        itemType,
        itemId: resolvedItemId,
      });
      return;
    }

    const appOrigin = resolveSafeAppOrigin(req);
    const callbackUrl = appOrigin
      ? `${appOrigin}/?paystack_ref=${encodeURIComponent(reference)}`
      : undefined;

    const init = await initializePaystackTransaction({
      email,
      amountKobo: serverPriceKes * 100,
      reference,
      callbackUrl,
      metadata: {
        kind: 'PURCHASE',
        itemType,
        itemId: resolvedItemId,
        senderId: user.id,
        senderName: user.name,
        roomId: resolvedRoomId || '',
        description,
      },
    });

    await createPendingPaystackPayment({
      reference: init.reference,
      kind: 'PURCHASE',
      senderId: user.id,
      recipientId: user.id,
      roomId: resolvedRoomId,
      itemType,
      itemId: resolvedItemId,
      amountKobo: serverPriceKes * 100,
      currency: 'KES',
      note: description,
      accessCode: init.accessCode,
      authorizationUrl: init.authorizationUrl,
    });

    res.json({
      status: 'PENDING_CHECKOUT',
      paymentMethod: 'CHECKOUT',
      reference: init.reference,
      authorizationUrl: init.authorizationUrl,
      amountKes: serverPriceKes,
      itemType,
      itemId: resolvedItemId,
    });
  } catch (err: any) {
    if (err?.message?.includes('Paystack') || err?.message?.includes('M-Pesa')) {
      res.status(502).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.get('/api/wallet', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const configured = isPaystackConfigured();
    if (req.auth!.user.isAnonymous) {
      res.json({
        requiresAccount: true,
        paystackConfigured: configured,
        wallet: null,
        transactions: [],
      });
      return;
    }
    const [wallet, transactions] = await Promise.all([
      getUserWallet(req.auth!.user.id, configured),
      listWalletTransactions(req.auth!.user.id, 40),
    ]);
    res.json({
      requiresAccount: false,
      paystackConfigured: configured,
      wallet,
      transactions,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/payments/paystack/banks', requireAuth, async (_req, res, next) => {
  try {
    const banks = await listKenyaPaystackBanks();
    res.json({ banks });
  } catch (err) {
    next(err);
  }
});

app.put('/api/wallet/payout-settings', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to save payout details.' });
      return;
    }

    const rawMethod = typeof req.body?.method === 'string' ? req.body.method.trim().toUpperCase() : '';
    if (rawMethod !== 'MPESA' && rawMethod !== 'BANK') {
      res.status(400).json({ error: 'Select either M-Pesa or Bank account payout.' });
      return;
    }
    const method = rawMethod as WalletPayoutMethod;
    const accountName =
      typeof req.body?.accountName === 'string' ? req.body.accountName.trim().slice(0, 80) : '';
    const rawAccountNumber =
      typeof req.body?.accountNumber === 'string' ? req.body.accountNumber.trim() : '';
    const rawBankCode =
      typeof req.body?.bankCode === 'string' ? req.body.bankCode.trim().slice(0, 24) : '';

    if (accountName.length < 2) {
      res.status(400).json({ error: 'Enter the account holder full name.' });
      return;
    }

    let normalizedAccountNumber = rawAccountNumber;
    let bankCode = rawBankCode;

    if (method === 'MPESA') {
      const phone = normalizeKenyaPhoneForPaystack(rawAccountNumber);
      if (!phone) {
        res.status(400).json({ error: 'Enter a valid Kenyan M-Pesa phone number (e.g. 0712345678).' });
        return;
      }
      normalizedAccountNumber = phone;
      bankCode = 'MPESA';
    } else {
      const cleaned = rawAccountNumber.replace(/\s+/g, '');
      if (!/^[a-zA-Z0-9-]{5,24}$/.test(cleaned)) {
        res.status(400).json({ error: 'Enter a valid bank account number.' });
        return;
      }
      if (!bankCode || bankCode.toUpperCase() === 'MPESA') {
        res.status(400).json({ error: 'Select your bank from the list.' });
        return;
      }
      normalizedAccountNumber = cleaned;
    }

    const configured = isPaystackConfigured();
    let recipientCode = '';
    if (configured) {
      try {
        recipientCode = await createPaystackTransferRecipient({
          method,
          accountName,
          accountNumber: normalizedAccountNumber,
          bankCode,
        });
      } catch (err: any) {
        res.status(400).json({
          error: err?.message || 'Paystack could not verify those payout details.',
        });
        return;
      }
    }

    const wallet = await updateWalletPayoutSettings(
      req.auth!.user.id,
      {
        method,
        accountName,
        accountNumber: normalizedAccountNumber,
        bankCode,
        paystackRecipientCode: recipientCode,
      },
      configured
    );
    sendToUser(req.auth!.user.id, { type: 'WALLET_UPDATED', wallet });
    res.json({ wallet });
  } catch (err) {
    next(err);
  }
});

app.post('/api/wallet/topup/initialize', requireAuth, tipRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to top up your wallet.' });
      return;
    }
    const amountKes = Math.round(Number(req.body?.amountKes));
    if (!Number.isFinite(amountKes) || amountKes < 10 || amountKes > 100000) {
      res.status(400).json({ error: 'Top-up amount must be between KES 10 and KES 100,000.' });
      return;
    }

    const method = req.body?.method === 'CHECKOUT' ? 'CHECKOUT' : 'STK_PUSH';

    if (!isPaystackConfigured()) {
      res.json({
        configured: false,
        mode: method,
        amountKes,
        message: 'Add PAYSTACK_SECRET_KEY on the server to enable live M-Pesa STK Push.',
      });
      return;
    }

    const user = req.auth!.user;
    const email =
      user.email && user.email.includes('@')
        ? user.email
        : `${(user.username || user.id).replace(/[^a-zA-Z0-9._-]/g, '')}@chezadm.app`;
    const reference = `CHZ_TOP_${crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;

    if (method === 'STK_PUSH') {
      let rawPhone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
      if (!rawPhone) {
        const { wallet: payoutRow } = await getWalletPayoutRow(user.id);
        if (payoutRow?.payout_method === 'MPESA' && payoutRow?.payout_account_number) {
          rawPhone = String(payoutRow.payout_account_number);
        } else if (user.phone) {
          rawPhone = user.phone;
        }
      }
      if (!normalizeKenyaPhoneForPaystack(rawPhone)) {
        res.status(400).json({
          error: 'Enter a valid Kenyan M-Pesa phone number (e.g. 0712345678 or +254712345678).',
        });
        return;
      }

      const charge = await chargeMpesaStkPush({
        email,
        amountKobo: amountKes * 100,
        reference,
        phone: rawPhone,
        metadata: {
          kind: 'TOPUP',
          senderId: user.id,
          recipientId: user.id,
          senderName: user.name,
          phone: rawPhone,
        },
      });

      await createPendingPaystackPayment({
        reference: charge.reference,
        kind: 'TOPUP',
        senderId: user.id,
        recipientId: user.id,
        amountKobo: amountKes * 100,
        currency: 'KES',
        note: `M-Pesa STK top-up (${charge.phone})`,
      });

      if (charge.status === 'success') {
        const settled = await completePaystackPayment({
          reference: charge.reference,
          verifiedAmountKobo: amountKes * 100,
          verifiedCurrency: 'KES',
          channel: 'mobile_money',
          paystackConfigured: true,
        });
        if ('ok' in settled && settled.ok) {
          if (!settled.alreadyCredited) {
            sendToUser(user.id, {
              type: 'WALLET_UPDATED',
              wallet: settled.recipientWallet,
              event: {
                kind: 'TOPUP',
                amountKes,
                reference: charge.reference,
              },
            });
          }
          res.json({
            configured: true,
            mode: 'STK_PUSH',
            status: 'SUCCESS',
            reference: charge.reference,
            amountKes,
            phone: charge.phone,
            chargeStatus: charge.status,
            displayText: charge.displayText,
            wallet: settled.recipientWallet,
          });
          return;
        }
      }

      res.json({
        configured: true,
        mode: 'STK_PUSH',
        status: 'PENDING',
        reference: charge.reference,
        amountKes,
        phone: charge.phone,
        chargeStatus: charge.status,
        displayText: charge.displayText,
      });
      return;
    }

    const appOrigin = resolveSafeAppOrigin(req);
    const callbackUrl = appOrigin
      ? `${appOrigin}/?paystack_ref=${encodeURIComponent(reference)}`
      : undefined;

    const init = await initializePaystackTransaction({
      email,
      amountKobo: amountKes * 100,
      reference,
      callbackUrl,
      metadata: {
        kind: 'TOPUP',
        senderId: user.id,
        recipientId: user.id,
        senderName: user.name,
      },
    });

    await createPendingPaystackPayment({
      reference: init.reference,
      kind: 'TOPUP',
      senderId: user.id,
      recipientId: user.id,
      amountKobo: amountKes * 100,
      currency: 'KES',
      note: 'Wallet top-up',
      accessCode: init.accessCode,
      authorizationUrl: init.authorizationUrl,
    });

    res.json({
      configured: true,
      mode: 'CHECKOUT',
      authorizationUrl: init.authorizationUrl,
      accessCode: init.accessCode,
      reference: init.reference,
      amountKes,
    });
  } catch (err: any) {
    res.status(502).json({ error: err?.message || 'Unable to initialize wallet top-up.' });
  }
});

app.post('/api/wallet/withdraw', requireAuth, tipRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to withdraw wallet funds.' });
      return;
    }
    const amountKes = Math.round(Number(req.body?.amountKes));
    if (!Number.isFinite(amountKes) || amountKes < 50 || amountKes > 100000) {
      res.status(400).json({ error: 'Withdrawal amount must be between KES 50 and KES 100,000.' });
      return;
    }

    const configured = isPaystackConfigured();
    if (!configured) {
      res.status(400).json({
        error: 'Add PAYSTACK_SECRET_KEY on the server to enable live M-Pesa & Bank withdrawals.',
      });
      return;
    }

    const userId = req.auth!.user.id;
    const { wallet: rawWallet, recipientCode: savedCode } = await getWalletPayoutRow(userId);
    const method = rawWallet?.payout_method === 'MPESA' || rawWallet?.payout_method === 'BANK'
      ? (rawWallet.payout_method as WalletPayoutMethod)
      : '';
    const accountName = String(rawWallet?.payout_account_name || '');
    const accountNumber = String(rawWallet?.payout_account_number || '');
    const bankCode = String(rawWallet?.payout_bank_code || '');

    if (!method || !accountName || !accountNumber || !bankCode) {
      res.status(400).json({ error: 'Save your M-Pesa or Bank payout details first.' });
      return;
    }

    let recipientCode = savedCode;
    if (!recipientCode) {
      recipientCode = await createPaystackTransferRecipient({
        method,
        accountName,
        accountNumber,
        bankCode,
      });
      await updateWalletPayoutSettings(
        userId,
        {
          method,
          accountName,
          accountNumber,
          bankCode,
          paystackRecipientCode: recipientCode,
        },
        configured
      );
    }

    const reference = `CHZ_WDL_${crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
    const hold = await createWalletWithdrawalHold({
      userId,
      reference,
      amountKobo: amountKes * 100,
      payoutMethod: method,
      accountName,
      accountNumber,
      bankCode,
      paystackRecipientCode: recipientCode,
      paystackConfigured: configured,
    });
    if ('error' in hold) {
      res.status(400).json({ error: hold.error });
      return;
    }

    try {
      const transfer = await initiatePaystackTransfer({
        amountKobo: amountKes * 100,
        recipientCode,
        reference,
        reason: `ChezaDM wallet payout for ${req.auth!.user.username || req.auth!.user.name}`,
      });
      await markWalletWithdrawalProcessing(reference, transfer.transferCode);
      const updatedWallet = await getUserWallet(userId, configured);
      const transactions = await listWalletTransactions(userId, 40);
      sendToUser(userId, { type: 'WALLET_UPDATED', wallet: updatedWallet });
      res.json({
        ok: true,
        reference,
        transferCode: transfer.transferCode,
        status: transfer.status,
        wallet: updatedWallet,
        transactions,
      });
    } catch (transferErr: any) {
      const reason = transferErr?.message || 'Paystack transfer could not be started.';
      const reverted = await finalizeWalletWithdrawal({
        reference,
        success: false,
        reason,
        paystackConfigured: configured,
      });
      if (reverted.wallet) {
        sendToUser(userId, { type: 'WALLET_UPDATED', wallet: reverted.wallet });
      }
      res.status(502).json({ error: reason });
    }
  } catch (err) {
    next(err);
  }
});

app.post('/api/tips/initialize', requireAuth, tipRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to send tips.' });
      return;
    }
    const recipientId = typeof req.body?.recipientId === 'string' ? req.body.recipientId.trim() : '';
    const amountKes = Math.round(Number(req.body?.amountKes));
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 120) : '';
    const rawRoomId =
      typeof req.body?.roomId === 'string' ? req.body.roomId.trim().toUpperCase() : '';
    const method = req.body?.method === 'CHECKOUT' ? 'CHECKOUT' : 'STK_PUSH';

    if (!recipientId || recipientId === req.auth!.user.id) {
      res.status(400).json({ error: 'Choose a valid recipient to tip.' });
      return;
    }
    if (!Number.isFinite(amountKes) || amountKes < 10 || amountKes > 100000) {
      res.status(400).json({ error: 'Tip amount must be between KES 10 and KES 100,000.' });
      return;
    }

    let validRoomId: string | undefined;
    if (rawRoomId) {
      const ok =
        (await isRoomMember(rawRoomId, req.auth!.user.id)) &&
        (await isRoomMember(rawRoomId, recipientId));
      if (ok) validRoomId = rawRoomId;
    }

    const recipient = await getUserSummaryById(recipientId);
    if (!recipient || !recipient.username) {
      res.status(404).json({ error: 'Recipient not found or cannot receive tips.' });
      return;
    }

    if (!isPaystackConfigured()) {
      res.json({
        configured: false,
        mode: method,
        amountKes,
        recipientName: recipient.name,
        message: 'Add PAYSTACK_SECRET_KEY on the server to enable live M-Pesa STK Push.',
      });
      return;
    }

    const senderEmail =
      req.auth!.user.email && req.auth!.user.email.includes('@')
        ? req.auth!.user.email
        : `${(req.auth!.user.username || req.auth!.user.id).replace(/[^a-zA-Z0-9._-]/g, '')}@chezadm.app`;
    const reference = `CHZ_TIP_${crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;

    if (method === 'STK_PUSH') {
      let rawPhone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
      if (!rawPhone) {
        const { wallet: payoutRow } = await getWalletPayoutRow(req.auth!.user.id);
        if (payoutRow?.payout_method === 'MPESA' && payoutRow?.payout_account_number) {
          rawPhone = String(payoutRow.payout_account_number);
        } else if (req.auth!.user.phone) {
          rawPhone = req.auth!.user.phone;
        }
      }
      if (!normalizeKenyaPhoneForPaystack(rawPhone)) {
        res.status(400).json({
          error: 'Enter a valid Kenyan M-Pesa phone number (e.g. 0712345678 or +254712345678).',
        });
        return;
      }

      const charge = await chargeMpesaStkPush({
        email: senderEmail,
        amountKobo: amountKes * 100,
        reference,
        phone: rawPhone,
        metadata: {
          kind: 'TIP',
          senderId: req.auth!.user.id,
          senderName: req.auth!.user.name,
          recipientId: recipient.id,
          recipientName: recipient.name,
          roomId: validRoomId || '',
          note,
          phone: rawPhone,
        },
      });

      await createPendingPaystackPayment({
        reference: charge.reference,
        kind: 'TIP',
        senderId: req.auth!.user.id,
        recipientId: recipient.id,
        roomId: validRoomId,
        amountKobo: amountKes * 100,
        currency: 'KES',
        note,
      });

      if (charge.status === 'success') {
        const settled = await completePaystackPayment({
          reference: charge.reference,
          verifiedAmountKobo: amountKes * 100,
          verifiedCurrency: 'KES',
          channel: 'mobile_money',
          paystackConfigured: true,
        });
        if ('ok' in settled && settled.ok) {
          if (!settled.alreadyCredited) {
            await notifyAndBroadcastTipSettled({
              senderId: settled.transaction.senderId,
              senderName: settled.senderSummary?.name || req.auth!.user.name,
              senderUsername: settled.senderSummary?.username,
              recipientId: settled.transaction.recipientId,
              recipientName: settled.recipientSummary?.name || recipient.name,
              recipientUsername: settled.recipientSummary?.username,
              roomId: settled.transaction.roomId,
              amountKes,
              note,
              reference: charge.reference,
              source: 'PAYSTACK',
              senderWallet: settled.senderWallet,
              recipientWallet: settled.recipientWallet,
            });
          }
          res.json({
            configured: true,
            mode: 'STK_PUSH',
            status: 'SUCCESS',
            reference: charge.reference,
            amountKes,
            recipientName: recipient.name,
            roomId: validRoomId,
            phone: charge.phone,
            chargeStatus: charge.status,
            displayText: charge.displayText,
            wallet: settled.senderWallet,
          });
          return;
        }
      }

      res.json({
        configured: true,
        mode: 'STK_PUSH',
        status: 'PENDING',
        reference: charge.reference,
        amountKes,
        recipientName: recipient.name,
        roomId: validRoomId,
        phone: charge.phone,
        chargeStatus: charge.status,
        displayText: charge.displayText,
      });
      return;
    }

    const appOrigin = resolveSafeAppOrigin(req);
    const callbackUrl = appOrigin
      ? `${appOrigin}/?paystack_ref=${encodeURIComponent(reference)}`
      : undefined;

    const init = await initializePaystackTransaction({
      email: senderEmail,
      amountKobo: amountKes * 100,
      reference,
      callbackUrl,
      metadata: {
        kind: 'TIP',
        senderId: req.auth!.user.id,
        senderName: req.auth!.user.name,
        recipientId: recipient.id,
        recipientName: recipient.name,
        roomId: validRoomId || '',
        note,
      },
    });

    await createPendingPaystackPayment({
      reference: init.reference,
      kind: 'TIP',
      senderId: req.auth!.user.id,
      recipientId: recipient.id,
      roomId: validRoomId,
      amountKobo: amountKes * 100,
      currency: 'KES',
      note,
      accessCode: init.accessCode,
      authorizationUrl: init.authorizationUrl,
    });

    res.json({
      configured: true,
      mode: 'CHECKOUT',
      authorizationUrl: init.authorizationUrl,
      accessCode: init.accessCode,
      reference: init.reference,
      amountKes,
      recipientName: recipient.name,
      roomId: validRoomId,
    });
  } catch (err: any) {
    if (err?.message?.includes('Paystack') || err?.message?.includes('M-Pesa')) {
      res.status(502).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post('/api/tips/send-from-wallet', requireAuth, tipRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to send wallet tips.' });
      return;
    }
    const recipientId = typeof req.body?.recipientId === 'string' ? req.body.recipientId.trim() : '';
    const amountKes = Math.round(Number(req.body?.amountKes));
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 120) : '';
    const rawRoomId =
      typeof req.body?.roomId === 'string' ? req.body.roomId.trim().toUpperCase() : '';

    if (!recipientId || recipientId === req.auth!.user.id) {
      res.status(400).json({ error: 'Choose a valid recipient to tip.' });
      return;
    }
    if (!Number.isFinite(amountKes) || amountKes < 10 || amountKes > 100000) {
      res.status(400).json({ error: 'Tip amount must be between KES 10 and KES 100,000.' });
      return;
    }

    const result = await sendTipFromWallet({
      senderId: req.auth!.user.id,
      recipientId,
      roomId: rawRoomId || undefined,
      amountKobo: amountKes * 100,
      note,
      paystackConfigured: isPaystackConfigured(),
    });

    if ('error' in result) {
      res.status(result.code === 'INSUFFICIENT_BALANCE' ? 400 : 404).json({ error: result.error });
      return;
    }

    await notifyAndBroadcastTipSettled({
      senderId: result.senderSummary.id,
      senderName: result.senderSummary.name,
      senderUsername: result.senderSummary.username,
      recipientId: result.recipientSummary.id,
      recipientName: result.recipientSummary.name,
      recipientUsername: result.recipientSummary.username,
      roomId: rawRoomId || undefined,
      amountKes,
      note,
      reference: result.reference,
      source: 'WALLET',
      senderWallet: result.senderWallet,
      recipientWallet: result.recipientWallet,
    });

    res.json({
      ok: true,
      reference: result.reference,
      amountKes,
      recipientName: result.recipientSummary.name,
      wallet: result.senderWallet,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/payments/paystack/verify', requireAuth, tipRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    const reference =
      typeof req.body?.reference === 'string' ? req.body.reference.trim().slice(0, 120) : '';
    if (!reference) {
      res.status(400).json({ error: 'Payment reference is required.' });
      return;
    }

    const existingTx = await getPaystackPaymentByReference(reference);
    if (!existingTx) {
      res.status(404).json({ error: 'Payment reference not found.' });
      return;
    }

    const callerId = req.auth!.user.id;
    if (existingTx.senderId !== callerId && existingTx.recipientId !== callerId) {
      res.status(403).json({ error: 'You do not have access to this payment.' });
      return;
    }

    const configured = isPaystackConfigured();
    if (existingTx.creditedAt) {
      const isPurchase = existingTx.kind === 'PURCHASE';
      const [wallet, recipientSummary, monetization, boostedRoom] = await Promise.all([
        getUserWallet(callerId, configured),
        getUserSummaryById(existingTx.recipientId),
        isPurchase
          ? getMonetizationStatus(callerId, isPlatformAdminEmail(req.auth!.user.email))
          : Promise.resolve(undefined),
        isPurchase && existingTx.itemType === 'ROOM_BOOST' && existingTx.roomId
          ? getRoomWithMessages(existingTx.roomId, callerId)
          : Promise.resolve(null),
      ]);
      res.json({
        status: 'SUCCESS',
        alreadyCredited: true,
        kind: existingTx.kind,
        itemType: existingTx.itemType,
        itemId: existingTx.itemId,
        reference: existingTx.reference,
        amountKes: existingTx.amountKobo / 100,
        recipientName: recipientSummary?.name || '',
        wallet,
        ...(isPurchase
          ? {
              user: req.auth!.user,
              monetization,
              room: boostedRoom?.room ? enrichRoomWithPresence(boostedRoom.room) : undefined,
            }
          : {}),
      });
      return;
    }

    if (!configured) {
      res.status(400).json({ error: 'PAYSTACK_SECRET_KEY is not configured on the server.' });
      return;
    }

    const verified = await verifyPaystackTransaction(reference);
    if (verified.status === 'failed' || verified.status === 'abandoned' || verified.status === 'reversed') {
      await markPaystackPaymentFailed(reference);
      res.json({
        status: 'FAILED',
        reference,
        message: verified.gatewayResponse || 'Paystack payment was not completed.',
      });
      return;
    }

    if (verified.status !== 'success') {
      res.json({
        status: 'PENDING',
        reference,
        message:
          'Payment is awaiting confirmation. Enter your M-Pesa PIN on your phone (or finish checkout) and verify again.',
      });
      return;
    }

    const settled = await completePaystackPayment({
      reference,
      verifiedAmountKobo: verified.amountKobo,
      verifiedCurrency: verified.currency,
      channel: verified.channel,
      paystackConfigured: configured,
    });
    if ('error' in settled) {
      res.status(400).json({ error: settled.error });
      return;
    }

    let purchaseResult: { monetization: any; enrichedRoom?: Room } | null = null;
    if (!settled.alreadyCredited) {
      if (settled.transaction.kind === 'PURCHASE') {
        purchaseResult = await notifyAndBroadcastPurchaseSettled({
          userId: settled.transaction.senderId,
          itemType: settled.transaction.itemType,
          itemId: settled.transaction.itemId,
          amountKes: settled.transaction.amountKobo / 100,
          reference: settled.transaction.reference,
          wallet: settled.recipientWallet,
          updatedUser: settled.updatedUser,
          updatedRoom: settled.updatedRoom,
          includeAdminRevenue: isPlatformAdminEmail(req.auth!.user.email),
        });
      } else if (settled.transaction.kind === 'TIP') {
        await notifyAndBroadcastTipSettled({
          senderId: settled.transaction.senderId,
          senderName: settled.senderSummary?.name || 'Someone',
          senderUsername: settled.senderSummary?.username,
          recipientId: settled.transaction.recipientId,
          recipientName: settled.recipientSummary?.name || 'Recipient',
          recipientUsername: settled.recipientSummary?.username,
          roomId: settled.transaction.roomId,
          amountKes: settled.transaction.amountKobo / 100,
          note: settled.transaction.note,
          reference: settled.transaction.reference,
          source: 'PAYSTACK',
          senderWallet: settled.senderWallet,
          recipientWallet: settled.recipientWallet,
        });
      } else {
        sendToUser(settled.transaction.recipientId, {
          type: 'WALLET_UPDATED',
          wallet: settled.recipientWallet,
          event: {
            kind: 'TOPUP',
            amountKes: settled.transaction.amountKobo / 100,
            reference: settled.transaction.reference,
          },
        });
      }
    } else if (settled.transaction.kind === 'PURCHASE') {
      const monetization = await getMonetizationStatus(
        settled.transaction.senderId,
        isPlatformAdminEmail(req.auth!.user.email)
      );
      purchaseResult = { monetization };
    }

    const callerWallet =
      callerId === settled.transaction.recipientId
        ? settled.recipientWallet
        : settled.senderWallet || (await getUserWallet(callerId, configured));

    res.json({
      status: 'SUCCESS',
      alreadyCredited: settled.alreadyCredited,
      kind: settled.transaction.kind,
      itemType: settled.transaction.itemType,
      itemId: settled.transaction.itemId,
      reference: settled.transaction.reference,
      amountKes: settled.transaction.amountKobo / 100,
      recipientName: settled.recipientSummary?.name || '',
      wallet: callerWallet,
      user: settled.updatedUser,
      monetization: purchaseResult?.monetization,
      room: purchaseResult?.enrichedRoom,
    });
  } catch (err: any) {
    if (err?.message?.includes('Paystack')) {
      res.status(502).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post(
  '/api/payments/paystack/webhook',
  express.raw({ type: 'application/json', limit: '2mb' }),
  async (req, res) => {
    const signature =
      typeof req.headers['x-paystack-signature'] === 'string'
        ? req.headers['x-paystack-signature']
        : undefined;
    const rawBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');

    if (!verifyPaystackWebhookSignature(rawBuffer, signature)) {
      recordPaystackWebhookEvent({ eventType: 'signature_invalid', status: 'failed', errorMessage: 'Invalid Paystack webhook signature' }).catch(() => {});
      res.status(401).json({ error: 'Invalid Paystack webhook signature' });
      return;
    }

    let event: any;
    try {
      event = JSON.parse(rawBuffer.toString('utf8'));
    } catch {
      recordPaystackWebhookEvent({ eventType: 'malformed_json', status: 'failed', errorMessage: 'Malformed webhook JSON' }).catch(() => {});
      res.status(400).json({ error: 'Malformed webhook JSON' });
      return;
    }

    const eventType = typeof event?.event === 'string' ? event.event : '';
    const data = event?.data || {};
    const configured = isPaystackConfigured();

    try {
      if (eventType === 'charge.success' && typeof data.reference === 'string') {
        const metaType = String(data?.metadata?.item_type || '').toLowerCase();
        if (metaType === 'business_verification' || metaType === 'chama_plus') {
          await handleTrustPaystackMetadataWebhook(data);
          res.json({ received: true });
          return;
        }
        const reference = data.reference.trim();
        const settled = await completePaystackPayment({
          reference,
          verifiedAmountKobo: Number(data.amount || 0),
          verifiedCurrency: String(data.currency || 'KES'),
          channel: typeof data.channel === 'string' ? data.channel : '',
          paystackConfigured: configured,
        });
        if (settled.ok && !settled.alreadyCredited) {
          if (settled.transaction.kind === 'PURCHASE') {
            if (settled.transaction.itemType === ('THEME' as unknown as MonetizationItemType) && settled.transaction.itemId) {
              await grantThemeAfterVerifiedPaystackPurchase({
                userId: settled.transaction.senderId,
                themeIdOrSlug: settled.transaction.itemId,
                reference: settled.transaction.reference,
                verifiedAmountKesSubunits: settled.transaction.amountKobo,
              }).catch(() => {});
            }
            await notifyAndBroadcastPurchaseSettled({
              userId: settled.transaction.senderId,
              itemType: settled.transaction.itemType,
              itemId: settled.transaction.itemId,
              amountKes: settled.transaction.amountKobo / 100,
              reference: settled.transaction.reference,
              wallet: settled.recipientWallet,
              updatedUser: settled.updatedUser,
              updatedRoom: settled.updatedRoom,
            });
          } else if (settled.transaction.kind === 'TIP') {
            await notifyAndBroadcastTipSettled({
              senderId: settled.transaction.senderId,
              senderName: settled.senderSummary?.name || 'Someone',
              senderUsername: settled.senderSummary?.username,
              recipientId: settled.transaction.recipientId,
              recipientName: settled.recipientSummary?.name || 'Recipient',
              recipientUsername: settled.recipientSummary?.username,
              roomId: settled.transaction.roomId,
              amountKes: settled.transaction.amountKobo / 100,
              note: settled.transaction.note,
              reference: settled.transaction.reference,
              source: 'PAYSTACK',
              senderWallet: settled.senderWallet,
              recipientWallet: settled.recipientWallet,
            });
          } else {
            sendToUser(settled.transaction.recipientId, {
              type: 'WALLET_UPDATED',
              wallet: settled.recipientWallet,
              event: {
                kind: 'TOPUP',
                amountKes: settled.transaction.amountKobo / 100,
                reference: settled.transaction.reference,
              },
            });
          }
        }
      } else if (eventType === 'transfer.success' && typeof data.reference === 'string') {
        const finalized = await finalizeWalletWithdrawal({
          reference: data.reference.trim(),
          success: true,
          paystackConfigured: configured,
        });
        if (finalized.changed && finalized.userId && finalized.wallet) {
          sendToUser(finalized.userId, {
            type: 'WALLET_UPDATED',
            wallet: finalized.wallet,
            event: { kind: 'WITHDRAWAL_SUCCESS', reference: data.reference.trim() },
          });
        }
      } else if (
        (eventType === 'transfer.failed' || eventType === 'transfer.reversed') &&
        typeof data.reference === 'string'
      ) {
        const finalized = await finalizeWalletWithdrawal({
          reference: data.reference.trim(),
          success: false,
          reason: typeof data.reason === 'string' ? data.reason : 'Paystack transfer reversed',
          paystackConfigured: configured,
        });
        if (finalized.changed && finalized.userId && finalized.wallet) {
          sendToUser(finalized.userId, {
            type: 'WALLET_UPDATED',
            wallet: finalized.wallet,
            event: { kind: 'WITHDRAWAL_FAILED', reference: data.reference.trim() },
          });
        }
      }
    } catch (err) {
      recordPaystackWebhookEvent({
        eventType,
        reference: typeof data?.reference === 'string' ? data.reference : '',
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : 'Paystack webhook processing error',
        payloadJson: JSON.stringify(event || {}),
      }).catch(() => {});
      console.error('Paystack webhook processing error:', err);
    }

    recordPaystackWebhookEvent({
      eventType,
      reference: typeof data?.reference === 'string' ? data.reference : '',
      status: 'processed',
      payloadJson: JSON.stringify(event || {}),
    }).catch(() => {});
    res.status(200).json({ received: true });
  }
);

// Rooms
app.get('/api/rooms', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const rooms = await listUserRooms(req.auth!.user.id);
    const updatedDeliveries = await markAllUserRoomsDelivered(req.auth!.user.id);
    for (const item of updatedDeliveries) {
      broadcastReadReceipt(item.roomId, item.receipt);
    }
    res.json({ rooms: attachOnlineCounts(rooms) });
  } catch (err) {
    next(err);
  }
});

app.get('/api/rooms/broadcasts', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const rooms = await listBroadcastRooms(req.auth!.user.id);
    res.json({ rooms: attachOnlineCounts(rooms) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/rooms', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const type = req.body?.type === 'GROUP' ? 'GROUP' : 'PRIVATE';
    const name = typeof req.body?.name === 'string' ? req.body.name : undefined;
    const isBroadcast = Boolean(req.body?.isBroadcast);
    const requiresApproval =
      typeof req.body?.requiresApproval === 'boolean' ? req.body.requiresApproval : isBroadcast;
    const allowMemberApproval = Boolean(req.body?.allowMemberApproval);
    const broadcastNote =
      typeof req.body?.broadcastNote === 'string' ? req.body.broadcastNote : '';

    const room = await createRoom(req.auth!.user.id, type, name, {
      isBroadcast,
      requiresApproval,
      allowMemberApproval,
      broadcastNote,
    });
    const members = await listRoomMembers(room.id, req.auth!.user.id);
    const enriched = enrichRoomWithPresence(room);
    if (enriched.isBroadcast) {
      broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
    }
    res.status(201).json({
      room: enriched,
      messages: [],
      members: attachOnlinePresenceToMembers(members || []),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/rooms/:roomId/join', requireAuth, socialRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    if (!roomId) {
      res.status(400).json({ error: 'Room code is required' });
      return;
    }

    const result = await attemptJoinRoom(roomId, req.auth!.user.id);
    if (result.status === 'NOT_FOUND') {
      res.status(404).json({ error: 'Room not found. Check the code and try again.' });
      return;
    }
    if (result.status === 'APPROVAL_REQUIRED') {
      res.status(403).json({
        error: 'Permission from the room creator is required to join this room.',
        requiresPermission: true,
        room: enrichRoomWithPresence(result.room),
        requestStatus: result.requestStatus,
      });
      return;
    }

    const delivered = await markRoomAsDelivered(roomId, req.auth!.user.id);
    if (delivered) {
      broadcastReadReceipt(roomId, delivered);
    }
    const [readReceipts, members] = await Promise.all([
      getRoomReadReceipts(roomId),
      listRoomMembers(roomId, req.auth!.user.id),
    ]);

    res.json({
      room: enrichRoomWithPresence(result.room),
      messages: result.messages,
      resources: result.resources,
      joinRequests: result.joinRequests,
      readReceipts,
      members: attachOnlinePresenceToMembers(members || []),
    });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/rooms/:roomId/broadcast', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const updated = await updateRoomBroadcast(roomId, req.auth!.user.id, {
      isBroadcast: typeof req.body?.isBroadcast === 'boolean' ? req.body.isBroadcast : undefined,
      requiresApproval:
        typeof req.body?.requiresApproval === 'boolean' ? req.body.requiresApproval : undefined,
      allowMemberApproval:
        typeof req.body?.allowMemberApproval === 'boolean'
          ? req.body.allowMemberApproval
          : undefined,
      broadcastNote: typeof req.body?.broadcastNote === 'string' ? req.body.broadcastNote : undefined,
      hasActiveUsers: getRoomOnlineCount(roomId) > 0,
    });
    if (!updated) {
      res.status(403).json({ error: 'Only the room creator or admins can change broadcast settings' });
      return;
    }
    const enriched = enrichRoomWithPresence(updated);
    broadcastToRoom(roomId, { type: 'ROOM_UPDATED', room: enriched });
    broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
    res.json({ room: enriched });
  } catch (err) {
    next(err);
  }
});

app.post('/api/rooms/:roomId/request-join', requireAuth, socialRateLimit, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const message = typeof req.body?.message === 'string' ? req.body.message : '';
    const result = await createJoinRequest(roomId, req.auth!.user, message);

    if (result.status === 'NOT_FOUND') {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    if (result.status === 'ALREADY_MEMBER') {
      res.json({
        alreadyMember: true,
        room: enrichRoomWithPresence(result.room),
      });
      return;
    }

    const notifyTargets = await getJoinRequestApproverIds(result.room);
    for (const targetId of notifyTargets) {
      sendToUser(targetId, {
        type: 'JOIN_REQUEST_RECEIVED',
        roomId,
        roomName: result.room.name,
        request: result.request,
      });
    }

    res.status(201).json({
      status: 'PENDING',
      request: result.request,
      room: enrichRoomWithPresence(result.room),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/rooms/:roomId/requests', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const requests = await listRoomJoinRequests(roomId, req.auth!.user.id);
    if (!requests) {
      res.status(403).json({ error: 'Only room admins can view join requests' });
      return;
    }
    res.json({ requests });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/rooms/:roomId/requests/:requestId/respond',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const roomId = String(req.params.roomId || '').trim().toUpperCase();
      const requestId = String(req.params.requestId || '').trim();
      const action = req.body?.action === 'approve' ? 'approve' : req.body?.action === 'reject' ? 'reject' : null;
      if (!action) {
        res.status(400).json({ error: 'Action must be approve or reject' });
        return;
      }

      const result = await respondToJoinRequest(roomId, requestId, req.auth!.user.id, action);
      if (!result) {
        res.status(403).json({ error: 'Unable to update join request' });
        return;
      }

      const enrichedRoom = enrichRoomWithPresence(result.room);
      sendToUser(result.request.userId, {
        type: 'JOIN_REQUEST_RESOLVED',
        roomId,
        roomName: enrichedRoom.name,
        status: result.request.status,
        room: enrichedRoom,
      });

      const notifyTargets = await getJoinRequestApproverIds(enrichedRoom);
      for (const targetId of notifyTargets) {
        sendToUser(targetId, {
          type: 'JOIN_REQUEST_HANDLED',
          roomId,
          requestId,
          status: result.request.status,
        });
      }

      broadcastToRoom(roomId, { type: 'ROOM_UPDATED', room: enrichedRoom });
      broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
      res.json({ request: result.request, room: enrichedRoom });
    } catch (err) {
      next(err);
    }
  }
);

app.get('/api/rooms/:roomId/members', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const members = await listRoomMembers(roomId, req.auth!.user.id);
    if (!members) {
      res.status(403).json({ error: 'Access denied to room members' });
      return;
    }
    res.json({ members: attachOnlinePresenceToMembers(members) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/rooms/:roomId/members', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const username = typeof req.body?.username === 'string' ? req.body.username : undefined;
    const userId = typeof req.body?.userId === 'string' ? req.body.userId : undefined;

    const result = await addUserToRoomByCreator(roomId, req.auth!.user.id, { username, userId });
    if (!result.ok && 'reason' in result) {
      const errMap: Record<string, { status: number; error: string }> = {
        NOT_FOUND: { status: 404, error: 'Room not found' },
        FORBIDDEN: { status: 403, error: 'Only the room creator can add people to this room.' },
        DIRECT_CHAT: { status: 400, error: 'Cannot add members to a direct friend chat.' },
        INVALID_TARGET: { status: 400, error: 'Enter a valid username to add.' },
        USER_NOT_FOUND: { status: 404, error: 'No registered user found with that username.' },
        ALREADY_MEMBER: { status: 409, error: 'That user is already in this room.' },
        BLOCKED: { status: 403, error: 'Cannot add this user because one of you has blocked the other.' },
      };
      const mapped = errMap[result.reason] || { status: 400, error: 'Unable to add user' };
      res.status(mapped.status).json({ error: mapped.error });
      return;
    }
    if (!result.ok) {
      res.status(400).json({ error: 'Unable to add user' });
      return;
    }

    const enrichedRoom = enrichRoomWithPresence(result.room);
    const members = attachOnlinePresenceToMembers(
      (await listRoomMembers(roomId, req.auth!.user.id)) || []
    );

    const addedLabel = result.addedUser.username
      ? `@${result.addedUser.username}`
      : result.addedUser.name;
    const creatorLabel = req.auth!.user.username
      ? `@${req.auth!.user.username}`
      : req.auth!.user.name;

    const sysMsg = await createMessage({
      roomId,
      senderId: req.auth!.user.id,
      senderName: req.auth!.user.name,
      senderUsername: req.auth!.user.username,
      content: `${creatorLabel} added ${addedLabel} to the room`,
      type: 'SYSTEM',
    });
    if (sysMsg) {
      broadcastToRoom(roomId, { type: 'CHAT_MESSAGE', message: sysMsg });
    }

    sendToUser(result.addedUser.id, {
      type: 'ADDED_TO_ROOM',
      room: enrichedRoom,
      addedByName: creatorLabel,
    });
    broadcastToRoom(roomId, { type: 'ROOM_UPDATED', room: enrichedRoom, members });
    broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
    res.status(201).json({ room: enrichedRoom, addedUser: result.addedUser, members });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/rooms/:roomId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const result = await endRoomSession(roomId, req.auth!.user.id);
    if (!result.ok && 'reason' in result) {
      const errMap: Record<string, { status: number; error: string }> = {
        NOT_FOUND: { status: 404, error: 'Room not found' },
        FORBIDDEN: { status: 403, error: 'Only the room creator can end this session.' },
        DIRECT_CHAT: { status: 400, error: 'Friend chats expire automatically after 48 hours.' },
      };
      const mapped = errMap[result.reason] || { status: 400, error: 'Unable to end session' };
      res.status(mapped.status).json({ error: mapped.error });
      return;
    }
    if (!result.ok) {
      res.status(400).json({ error: 'Unable to end session' });
      return;
    }

    const endedPayload = {
      type: 'ROOM_ENDED',
      roomId,
      roomName: result.room.name,
      endedById: req.auth!.user.id,
      endedByName: req.auth!.user.username ? `@${req.auth!.user.username}` : req.auth!.user.name,
    };

    const sockets = roomSockets.get(roomId);
    if (sockets) {
      for (const client of Array.from(sockets)) {
        const session = socketSessions.get(client);
        if (session) session.roomId = null;
        sendJson(client, endedPayload);
      }
      roomSockets.delete(roomId);
    }
    roomTypingSockets.delete(roomId);

    for (const memberId of result.memberIds) {
      sendToUser(memberId, endedPayload);
    }

    broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
    res.json({ ok: true, roomId });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/rooms/:roomId/messages/:messageId/forward',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const sourceRoomId = String(req.params.roomId || '').trim().toUpperCase();
      const messageId = String(req.params.messageId || '').trim();
      const targetRoomId =
        typeof req.body?.targetRoomId === 'string' ? req.body.targetRoomId.trim().toUpperCase() : '';
      if (!targetRoomId) {
        res.status(400).json({ error: 'Target room is required' });
        return;
      }

      const forwarded = await forwardMessageToRoom(sourceRoomId, messageId, targetRoomId, {
        id: req.auth!.user.id,
        name: req.auth!.user.name,
        username: req.auth!.user.username,
      });
      if (!forwarded) {
        res.status(403).json({ error: 'Unable to forward that message to the chosen chat.' });
        return;
      }

      broadcastToRoom(targetRoomId, { type: 'CHAT_MESSAGE', message: forwarded });
      await markConnectedMembersDelivered(targetRoomId, req.auth!.user.id, forwarded.timestamp);
      const targetRoom = await getRoomById(targetRoomId);
      if (targetRoom) {
        await notifyOffscreenRoomMembers(
          targetRoomId,
          targetRoom.isDirect ? 'Friend chat' : targetRoom.name,
          forwarded,
          req.auth!.user.id
        );
      }
      res.status(201).json({ message: forwarded });
    } catch (err) {
      next(err);
    }
  }
);

app.post('/api/rooms/:roomId/dropout', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const userId = req.auth!.user.id;
    const result = await dropOutOfRoom(roomId, userId);

    if ('reason' in result) {
      res.status(result.reason === 'NOT_FOUND' ? 404 : 400).json({
        error:
          result.reason === 'CREATOR_CANNOT_DROPOUT'
            ? 'Room creators cannot drop out of their own room.'
            : 'Unable to drop out of room.',
      });
      return;
    }

    const userSet = userSockets.get(userId);
    if (userSet) {
      for (const ws of userSet) {
        const session = socketSessions.get(ws);
        if (session?.roomId === roomId) {
          detachSocketFromRoom(ws);
        }
      }
    }

    broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/rooms/:roomId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const [result, readReceipts] = await Promise.all([
      getRoomWithMessages(roomId, req.auth!.user.id),
      getRoomReadReceipts(roomId),
    ]);
    if (!result) {
      res.status(404).json({ error: 'Room not found or access denied' });
      return;
    }
    res.json({ ...result, room: enrichRoomWithPresence(result.room), readReceipts });
  } catch (err) {
    next(err);
  }
});

app.put('/api/rooms/:roomId/bots', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const activeBots = Array.isArray(req.body?.activeBots)
      ? req.body.activeBots.map((b: unknown) => String(b))
      : [];

    const updated = await updateRoomBots(roomId, req.auth!.user.id, activeBots);
    if (!updated) {
      res.status(403).json({ error: 'Only room admins can manage bots' });
      return;
    }

    broadcastToRoom(roomId, { type: 'BOTS_UPDATED', roomId, activeBots: updated.activeBots });
    res.json({ room: updated });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/rooms/:roomId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const updated = await renameRoom(roomId, req.auth!.user.id, name);
    if (!updated) {
      res.status(403).json({ error: 'Only room admins can rename the room' });
      return;
    }
    const enriched = enrichRoomWithPresence(updated);
    broadcastToRoom(roomId, { type: 'ROOM_UPDATED', room: enriched });
    res.json({ room: enriched });
  } catch (err) {
    next(err);
  }
});

app.post('/api/rooms/:roomId/extend', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const updated = await extendRoomExpiry(roomId, req.auth!.user.id);
    if (!updated) {
      res.status(403).json({ error: 'Only room members can extend expiry' });
      return;
    }
    const enriched = enrichRoomWithPresence(updated);
    broadcastToRoom(roomId, { type: 'ROOM_UPDATED', room: enriched });
    const memberIds = await getRoomMemberIds(roomId);
    for (const memberId of memberIds) {
      sendToUser(memberId, { type: 'ROOM_UPDATED', room: enriched });
    }
    res.json({ room: enriched });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/rooms/:roomId/prefs', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const prefs = await updateUserRoomPrefs(req.auth!.user.id, roomId, {
      isPinned: typeof req.body?.isPinned === 'boolean' ? req.body.isPinned : undefined,
      isMuted: typeof req.body?.isMuted === 'boolean' ? req.body.isMuted : undefined,
      theme: typeof req.body?.theme === 'string' ? req.body.theme : undefined,
      accentColor: typeof req.body?.accentColor === 'string' ? req.body.accentColor : undefined,
      wallpaper: typeof req.body?.wallpaper === 'string' ? req.body.wallpaper : undefined,
    });
    if (!prefs) {
      res.status(403).json({ error: 'Join the room before updating preferences' });
      return;
    }
    if ('paymentRequired' in prefs) {
      res.status(402).json({
        error: prefs.error,
        code: 'THEME_LOCKED',
        themeId: prefs.themeId,
        priceKes: prefs.priceKes,
      });
      return;
    }
    res.json({ roomId, prefs });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/rooms/:roomId/shared-theme', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const result = await updateRoomSharedTheme(roomId, req.auth!.user.id, {
      theme: typeof req.body?.theme === 'string' ? req.body.theme : undefined,
      accentColor: typeof req.body?.accentColor === 'string' ? req.body.accentColor : undefined,
      wallpaper: typeof req.body?.wallpaper === 'string' ? req.body.wallpaper : undefined,
      preserveCallerPrefs: Boolean(req.body?.preserveCallerPrefs),
    });

    if (!result.ok && 'error' in result) {
      res.status(402).json({
        error: result.error,
        code: 'THEME_LOCKED',
        themeId: result.themeId,
        priceKes: result.priceKes,
      });
      return;
    }
    if (!result.ok && 'reason' in result) {
      const errMap: Record<string, { status: number; error: string }> = {
        NOT_FOUND: { status: 404, error: 'Room not found' },
        FORBIDDEN: { status: 403, error: 'Join this chat before updating its shared theme.' },
        ADMIN_ONLY: { status: 403, error: 'Only group admins can set a shared group theme.' },
      };
      const mapped = errMap[result.reason] || { status: 403, error: 'Unable to update shared theme' };
      res.status(mapped.status).json({ error: mapped.error });
      return;
    }

    const enrichedRoom = enrichRoomWithPresence(result.room);
    const broadcastRoom = {
      ...enrichedRoom,
      isPinned: undefined,
      isMuted: undefined,
      theme: undefined,
      accentColor: undefined,
      wallpaper: undefined,
    };
    const memberIds = await getRoomMemberIds(roomId);
    const payload = {
      type: 'ROOM_UPDATED',
      room: broadcastRoom,
      clearPersonalTheme: result.clearPersonalTheme,
    };
    broadcastToRoom(roomId, payload);
    for (const memberId of memberIds) {
      sendToUser(memberId, payload);
    }

    res.json({ room: enrichedRoom, clearPersonalTheme: result.clearPersonalTheme });
  } catch (err) {
    next(err);
  }
});

app.patch(
  '/api/rooms/:roomId/members/:targetUserId/admin',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const roomId = String(req.params.roomId || '').trim().toUpperCase();
      const targetUserId = String(req.params.targetUserId || '').trim();
      if (!targetUserId || typeof req.body?.isAdmin !== 'boolean') {
        res.status(400).json({ error: 'Specify target user and isAdmin boolean.' });
        return;
      }

      const result = await updateRoomMemberAdmin(
        roomId,
        req.auth!.user.id,
        targetUserId,
        req.body.isAdmin
      );
      if (!result.ok && 'reason' in result) {
        const errMap: Record<string, { status: number; error: string }> = {
          NOT_FOUND: { status: 404, error: 'Room not found' },
          DIRECT_ROOM: { status: 400, error: 'Direct messages do not have group admins.' },
          FORBIDDEN: { status: 403, error: 'Only room admins can manage admin roles.' },
          NOT_MEMBER: { status: 404, error: 'User is not a member of this room.' },
          CREATOR_PROTECTED: { status: 400, error: 'The room creator cannot be removed as admin.' },
        };
        const mapped = errMap[result.reason] || { status: 400, error: 'Unable to update admin role' };
        res.status(mapped.status).json({ error: mapped.error });
        return;
      }

      const enrichedRoom = enrichRoomWithPresence(result.room);
      const members = attachOnlinePresenceToMembers(
        (await listRoomMembers(roomId, req.auth!.user.id)) || []
      );
      const broadcastRoom = {
        ...enrichedRoom,
        isPinned: undefined,
        isMuted: undefined,
        theme: undefined,
        accentColor: undefined,
        wallpaper: undefined,
      };
      const memberIds = await getRoomMemberIds(roomId);
      const payload = { type: 'ROOM_UPDATED', room: broadcastRoom, members };
      broadcastToRoom(roomId, payload);
      for (const memberId of memberIds) {
        sendToUser(memberId, payload);
      }

      res.json({ room: enrichedRoom, members });
    } catch (err) {
      next(err);
    }
  }
);

app.post('/api/rooms/:roomId/mark-read', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const receipt = await markRoomAsRead(roomId, req.auth!.user.id);
    if (!receipt) {
      res.status(403).json({ error: 'Only room members can mark as read' });
      return;
    }
    broadcastReadReceipt(roomId, receipt);
    res.json({ ok: true, receipt });
  } catch (err) {
    next(err);
  }
});

app.post('/api/rooms/:roomId/mark-unread', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const result = await markRoomAsUnread(roomId, req.auth!.user.id);
    if (!result) {
      res.status(403).json({ error: 'Only room members can mark as unread' });
      return;
    }
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

app.post('/api/rooms/:roomId/clear', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const result = await clearRoomHistory(roomId, req.auth!.user.id);
    if (!result) {
      res.status(403).json({ error: 'Only room members can clear chat history' });
      return;
    }
    res.json({ ok: true, roomId, clearedAt: result.clearedAt });
  } catch (err) {
    next(err);
  }
});

app.get('/api/starred', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = typeof req.query?.roomId === 'string' ? req.query.roomId : undefined;
    const items = await listStarredMessages(req.auth!.user.id, roomId);
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/rooms/:roomId/messages/:messageId/star',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const roomId = String(req.params.roomId || '').trim().toUpperCase();
      const messageId = String(req.params.messageId || '').trim();
      const result = await toggleStarMessage(req.auth!.user.id, roomId, messageId);
      if (!result) {
        res.status(404).json({ error: 'Message not found or unavailable' });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

app.get('/api/rooms/:roomId/scheduled-messages', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const items = await listScheduledMessages(roomId, req.auth!.user.id);
    if (!items) {
      res.status(403).json({ error: 'Access denied to room' });
      return;
    }
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

app.post('/api/rooms/:roomId/scheduled-messages', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    const mode = req.body?.mode === 'WHEN_ONLINE' ? 'WHEN_ONLINE' : req.body?.mode === 'SCHEDULED' ? 'SCHEDULED' : null;
    const sendAt = Number(req.body?.sendAt);
    const now = Date.now();
    if (!mode || !content || content.length > 10_000) {
      res.status(400).json({ error: 'Choose a delivery option and enter a message of up to 10,000 characters.' });
      return;
    }
    if (
      mode === 'SCHEDULED' &&
      (!Number.isFinite(sendAt) || sendAt < now + 60_000 || sendAt > now + 30 * 24 * 60 * 60 * 1000)
    ) {
      res.status(400).json({ error: 'Choose a send time between 1 minute and 30 days from now.' });
      return;
    }
    if (!(await isRoomMember(roomId, req.auth!.user.id))) {
      res.status(403).json({ error: 'You are not a member of this chat.' });
      return;
    }

    const expiresInSec = Number(req.body?.expiresInSec);
    const sendWhenOnlineUserId =
      mode === 'WHEN_ONLINE' && typeof req.body?.sendWhenOnlineUserId === 'string'
        ? req.body.sendWhenOnlineUserId
        : undefined;
    if (mode === 'WHEN_ONLINE' && !sendWhenOnlineUserId) {
      res.status(400).json({ error: 'Send-when-online is only available in a direct chat.' });
      return;
    }
    const item = await createScheduledMessage({
      roomId,
      senderId: req.auth!.user.id,
      senderName: req.auth!.user.name,
      senderUsername: req.auth!.user.username,
      content,
      replyTo: typeof req.body?.replyTo === 'string' ? req.body.replyTo : undefined,
      expiresInSec:
        Number.isInteger(expiresInSec) && expiresInSec >= 10 && expiresInSec <= 86_400
          ? expiresInSec
          : undefined,
      isSpoiler: Boolean(req.body?.isSpoiler),
      sendAt: mode === 'SCHEDULED' ? sendAt : undefined,
      sendWhenOnlineUserId,
    });
    if (!item) {
      res.status(400).json({
        error: 'Could not schedule this message. Check the recipient and make sure the chat will still be active at send time.',
      });
      return;
    }
    res.status(201).json({ item });
  } catch (err) {
    next(err);
  }
});

app.delete(
  '/api/rooms/:roomId/scheduled-messages/:scheduledId',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const roomId = String(req.params.roomId || '').trim().toUpperCase();
      const scheduledId = String(req.params.scheduledId || '').trim();
      const cancelled = await cancelScheduledMessage(roomId, scheduledId, req.auth!.user.id);
      if (!cancelled) {
        res.status(404).json({ error: 'Scheduled message not found or is already being sent.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

app.post('/api/rooms/:roomId/messages', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const messageType = typeof req.body?.messageType === 'string' ? req.body.messageType : 'TEXT';
    const replyTo = typeof req.body?.replyTo === 'string' ? req.body.replyTo : undefined;
    const isSpoiler = Boolean(req.body?.isSpoiler);
    const meta = sanitizeMessageMeta(req.body?.meta);

    if (!content.trim() && !meta?.gif && !meta?.file) {
      res.status(400).json({ error: 'Message content is required' });
      return;
    }

    const blockStatus = await checkDirectRoomBlockStatus(roomId, req.auth!.user.id);
    if (blockStatus.blockedByMe) {
      res.status(403).json({ error: 'You blocked this user. Unblock them to send messages.' });
      return;
    }
    if (blockStatus.blockedByPeer) {
      res.status(403).json({ error: 'You cannot send messages to this user.' });
      return;
    }

    const saved = await createMessage({
      id: typeof req.body?.id === 'string' ? req.body.id : undefined,
      roomId,
      senderId: req.auth!.user.id,
      senderName: req.auth!.user.name,
      senderUsername: req.auth!.user.username,
      content: content.trim() ? content : meta?.gif?.url || meta?.file?.url || '',
      type: messageType,
      replyTo,
      isSpoiler,
      notificationMode:
        req.body?.notificationMode === 'SILENT' || req.body?.notificationMode === 'URGENT'
          ? req.body.notificationMode
          : undefined,
      meta,
    });

    if (!saved) {
      res.status(403).json({ error: 'Unable to send message to this chat' });
      return;
    }

    broadcastToRoom(roomId, { type: 'CHAT_MESSAGE', message: saved });
    await markConnectedMembersDelivered(roomId, req.auth!.user.id, saved.timestamp);
    if (!isEncryptedMessagePayload(saved.content, saved.meta)) {
      resolveAndAttachLinkPreview(roomId, saved).catch(() => {});
    }

    const room = await getRoomById(roomId);
    if (room) {
      await notifyOffscreenRoomMembers(
        roomId,
        room.isDirect ? 'Friend chat' : room.name,
        saved,
        req.auth!.user.id
      );
      dispatchOfflinePushNotifications(room, saved, req.auth!.user.id).catch(() => {});
    }

    res.status(201).json({ message: saved });
  } catch (err) {
    next(err);
  }
});

app.get('/api/rooms/:roomId/resources', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const resources = await listRoomResources(roomId, req.auth!.user.id);
    if (!resources) {
      res.status(403).json({ error: 'Access denied to room' });
      return;
    }
    res.json({ resources });
  } catch (err) {
    next(err);
  }
});

app.post('/api/rooms/:roomId/resources', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const title = typeof req.body?.title === 'string' ? req.body.title : '';
    const url = typeof req.body?.url === 'string' ? req.body.url : '';
    const note = typeof req.body?.note === 'string' ? req.body.note : '';
    const category =
      req.body?.category === 'file' || req.body?.category === 'media' ? req.body.category : 'link';

    const resource = await addRoomResource(roomId, req.auth!.user.id, req.auth!.user.name, {
      title,
      url,
      note,
      category,
    });

    if (!resource) {
      res.status(400).json({ error: 'Valid title and resource URL are required' });
      return;
    }

    broadcastToRoom(roomId, { type: 'RESOURCE_ADDED', roomId, resource });
    res.status(201).json({ resource });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/rooms/:roomId/resources/:resourceId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const resourceId = String(req.params.resourceId || '').trim();
    const deleted = await deleteRoomResource(roomId, resourceId, req.auth!.user.id);
    if (!deleted) {
      res.status(403).json({ error: 'Unable to remove resource' });
      return;
    }
    broadcastToRoom(roomId, { type: 'RESOURCE_DELETED', roomId, resourceId });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Server-side AI endpoints (OpenAI GPT-4o mini primary with Gemini fallback)
app.post('/api/ai/bot-reply', requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
  const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId.trim().toUpperCase() : '';
  const botType = typeof req.body?.botType === 'string' ? req.body.botType : '';
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';

  if (!roomId || !botType || !prompt) {
    res.status(400).json({ error: 'roomId, botType, and prompt are required' });
    return;
  }

  const roomData = await getRoomWithMessages(roomId, req.auth!.user.id);
  if (!roomData) {
    res.status(403).json({ error: 'Access denied to room' });
    return;
  }

  const botMeta = getBotMeta(botType);
  if (!botMeta) {
    res.status(400).json({ error: 'Invalid bot type' });
    return;
  }

  try {
    const replyText = await generateBotResponse(botType, prompt, roomData.messages);
    const botMsg = await createMessage({
      roomId,
      senderId: `BOT_${botType}`,
      senderName: botMeta.name,
      content: replyText,
      type: 'TEXT',
      isBot: true,
      botType,
    });

    if (botMsg) {
      broadcastToRoom(roomId, { type: 'CHAT_MESSAGE', message: botMsg });
    }
    res.json({ message: botMsg });
  } catch (err: any) {
    console.error('AI bot error:', err);
    res.status(502).json({ error: err?.message || 'Failed to generate AI response' });
  }
});

app.post('/api/ai/polish', requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) {
    res.status(400).json({ error: 'Text is required' });
    return;
  }

  try {
    const polishedText = await polishDraft(text);
    res.json({ polishedText });
  } catch (err: any) {
    console.error('AI polish error:', err);
    res.status(502).json({ error: err?.message || 'Failed to polish message' });
  }
});

app.post('/api/ai/moderate', requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) {
    res.status(400).json({ error: 'Text is required' });
    return;
  }

  try {
    const result = await checkModeration(text);
    res.json(result);
  } catch (err: any) {
    console.error('AI moderation error:', err);
    res.status(502).json({ error: err?.message || 'Moderation check failed' });
  }
});

app.post('/api/ai/edit-image', requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
  const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId.trim().toUpperCase() : '';
  const image = typeof req.body?.image === 'string' ? req.body.image : '';
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';

  if (!roomId || !image || !prompt) {
    res.status(400).json({ error: 'roomId, image, and prompt are required' });
    return;
  }

  if (!(await isRoomMember(roomId, req.auth!.user.id))) {
    res.status(403).json({ error: 'Access denied to room' });
    return;
  }

  try {
    const resolvedDataUrl = await resolveImageInputToDataUrl(image);
    if (!resolvedDataUrl) {
      res.status(400).json({ error: 'Unsupported or unreachable image for AI editing' });
      return;
    }
    const editedImage = await editChatImage(resolvedDataUrl, prompt);
    if (!editedImage) {
      res.status(502).json({ error: 'Image editor did not return an image' });
      return;
    }
    res.json({ editedImage });
  } catch (err: any) {
    console.error('Gemini image edit error:', err);
    res.status(502).json({ error: err?.message || 'Failed to edit image' });
  }
});

// DiceBear Cached Avatar Proxy
app.get('/api/avatars/dicebear/:seed', async (req, res, next) => {
  try {
    const rawSeed = String(req.params.seed || 'guest').replace(/\.svg$/i, '');
    const svg = await fetchCachedDicebearAvatar(rawSeed);
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(svg);
  } catch (err) {
    next(err);
  }
});

// Giphy API v1 Backend Proxy
app.get('/api/giphy/trending', requireAuth, async (req, res, next) => {
  try {
    const offset = typeof req.query.offset === 'string' ? req.query.offset : '';
    const limit = Number(req.query.limit) || 20;
    const result = await fetchGiphyGifs({ mode: 'trending', offset, limit });
    if (!result.ok && 'unconfigured' in result && result.unconfigured) {
      res.status(503).json({ error: result.error, unconfigured: true });
      return;
    }
    if (!result.ok && 'error' in result) {
      res.status(502).json({ error: result.error });
      return;
    }
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/giphy/search', requireAuth, async (req, res, next) => {
  try {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const offset = typeof req.query.offset === 'string' ? req.query.offset : '';
    const limit = Number(req.query.limit) || 20;
    const result = await fetchGiphyGifs({
      mode: query.trim() ? 'search' : 'trending',
      query,
      offset,
      limit,
    });
    if (!result.ok && 'unconfigured' in result && result.unconfigured) {
      res.status(503).json({ error: result.error, unconfigured: true });
      return;
    }
    if (!result.ok && 'error' in result) {
      res.status(502).json({ error: result.error });
      return;
    }
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// SSRF-Protected Link Preview Endpoint (cached by URL)
app.post('/api/link-preview', requireAuth, async (req, res, next) => {
  try {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const extracted = extractFirstHttpUrl(rawUrl);
    if (!extracted) {
      res.json({ preview: null });
      return;
    }
    const cached = await getCachedLinkPreview(extracted);
    if (cached) {
      res.json({ preview: cached });
      return;
    }
    const fetched = await fetchSafeLinkPreview(extracted);
    if (fetched) {
      await saveCachedLinkPreview(fetched);
    }
    res.json({ preview: fetched });
  } catch (err) {
    next(err);
  }
});

// Signed Upload Params (Cloudinary signed upload; local authenticated upload fallback)
app.post('/api/uploads/cloudinary-sign', requireAuth, uploadRateLimit, (req, res) => {
  const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : '';
  const fileSize = Number(req.body?.fileSize || 0);
  const kind =
    req.body?.kind === 'image' ||
    req.body?.kind === 'video' ||
    req.body?.kind === 'audio' ||
    req.body?.kind === 'file'
      ? req.body.kind
      : undefined;

  const signed = signCloudinaryUploadParams({ mimeType, fileSize, kind });
  if (!signed.ok && 'error' in signed) {
    res.status(signed.status).json({ error: signed.error });
    return;
  }
  res.json(signed);
});

app.post(
  '/api/view-once-media',
  requireAuth,
  express.raw({ type: () => true, limit: '10mb' }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const mimeType = normalizeAllowedMime(String(req.headers['x-file-mime'] || ''));
      if (
        !ALLOWED_MEDIA_MIME_TYPES.has(mimeType) ||
        (!mimeType.startsWith('image/') && !mimeType.startsWith('video/') && !mimeType.startsWith('audio/'))
      ) {
        res.status(400).json({ error: 'View-once messages support photos, videos, and voice notes only.' });
        return;
      }
      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        res.status(400).json({ error: 'File must be between 1 byte and 10 MB.' });
        return;
      }

      const rawName = String(req.headers['x-file-name'] || 'attachment');
      let fileName = rawName;
      try {
        fileName = decodeURIComponent(rawName);
      } catch {
        fileName = rawName;
      }
      const roomId = String(req.headers['x-room-id'] || '');
      const stored = await storeViewOnceMedia({
        roomId,
        senderId: req.auth!.user.id,
        name: fileName,
        mimeType,
        content: buffer,
      });
      if (!stored) {
        res.status(403).json({ error: 'Could not store view-once media for this chat.' });
        return;
      }
      res.status(201).json({
        file: {
          ...stored,
          url: `/api/view-once-media/${encodeURIComponent(stored.id)}`,
          viewOnceId: stored.id,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

app.get('/api/view-once-media/:id', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const asset = await consumeViewOnceMedia(String(req.params.id || ''), req.auth!.user.id);
    if (!asset) {
      res.status(404).json({ error: 'View-once media is unavailable.' });
      return;
    }
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.send(asset.content);
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/uploads/local',
  requireAuth,
  uploadRateLimit,
  express.raw({ type: () => true, limit: '11mb' }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const encrypted = String(req.headers['x-file-encrypted'] || '') === '1';
      const mimeType = String(req.headers['x-file-mime'] || 'application/octet-stream');
      const rawName = String(req.headers['x-file-name'] || 'upload');
      let fileName = rawName;
      try {
        fileName = decodeURIComponent(rawName);
      } catch {
        fileName = rawName;
      }

      const saved = await saveLocalMediaUpload({
        buffer,
        mimeType,
        fileName,
        encrypted,
      });
      res.status(201).json({ file: saved });
    } catch (err: any) {
      if (err?.status === 400) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  }
);

app.get('/api/uploads/files/:id', async (req, res, next) => {
  try {
    const id = String(req.params.id || '');
    const sig = typeof req.query.s === 'string' ? req.query.s.trim() : '';
    const token = extractBearerToken(req) || parseCookieToken(req.headers.cookie);
    const hasValidSig = Boolean(sig && verifyUploadSignature(id, sig));
    let hasValidUser = false;
    if (!hasValidSig && token) {
      hasValidUser = Boolean(await getUserByToken(token));
    }
    if (!hasValidSig && !hasValidUser) {
      res.status(401).json({ error: 'Authentication required to access file' });
      return;
    }

    const asset = await readLocalMediaUpload(id);
    if (!asset) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    const responseMime = asset.encrypted ? 'application/octet-stream' : asset.mimeType;
    res.setHeader('Content-Type', responseMime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');

    const safeInlineMedia =
      !asset.encrypted &&
      (/^image\/(?:jpeg|png|webp|gif)$/i.test(responseMime) ||
        responseMime.startsWith('audio/') ||
        responseMime.startsWith('video/'));
    if (!safeInlineMedia) {
      const safeDownloadName = (asset.encrypted ? 'encrypted.bin' : asset.name).replace(/["\\\r\n]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    }
    res.sendFile(asset.filePath);
  } catch (err) {
    next(err);
  }
});

interface PendingChunkedThemeUpload {
  id: string;
  userId: string;
  mimeType: string;
  durationSec: number;
  totalBytes: number;
  totalChunks: number;
  chunks: Array<Buffer | null>;
  receivedBytes: number;
  expiresAt: number;
}

const pendingThemeUploads = new Map<string, PendingChunkedThemeUpload>();
const themeChunkSweep = setInterval(() => {
  const now = Date.now();
  for (const [id, item] of pendingThemeUploads.entries()) {
    if (item.expiresAt <= now) {
      pendingThemeUploads.delete(id);
    }
  }
}, 60_000) as unknown as NodeJS.Timeout;
themeChunkSweep.unref();

app.post('/api/chat-theme-videos/upload/init', requireAuth, uploadRateLimit, (req: AuthenticatedRequest, res) => {
  const mimeType = normalizeAllowedMime(String(req.body?.mimeType || ''));
  const totalBytes = Number(req.body?.totalBytes);
  const totalChunks = Number(req.body?.totalChunks);
  const durationSec = Math.round(Number(req.body?.durationSec));

  if (!ALLOWED_CHAT_THEME_VIDEO_MIMES.has(mimeType)) {
    res.status(400).json({ error: 'Choose an MP4, WebM, or MOV video for your chat theme.' });
    return;
  }
  if (!Number.isFinite(totalBytes) || totalBytes < 1 || totalBytes > MAX_UPLOAD_BYTES) {
    res.status(400).json({ error: 'Theme video must be between 1 byte and 10 MB.' });
    return;
  }
  if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > 64) {
    res.status(400).json({ error: 'Invalid upload chunk count.' });
    return;
  }
  if (!Number.isFinite(durationSec) || durationSec < 1 || durationSec > MAX_CHAT_THEME_VIDEO_SECONDS) {
    res.status(400).json({
      error: `Chat theme videos must be between 1 and ${MAX_CHAT_THEME_VIDEO_SECONDS} seconds long.`,
    });
    return;
  }

  // Keep at most 2 pending chunk sessions per user
  const userSessions = Array.from(pendingThemeUploads.values()).filter((u) => u.userId === req.auth!.user.id);
  if (userSessions.length >= 2) {
    userSessions.sort((a, b) => a.expiresAt - b.expiresAt);
    pendingThemeUploads.delete(userSessions[0].id);
  }

  const uploadId = crypto.randomUUID();
  pendingThemeUploads.set(uploadId, {
    id: uploadId,
    userId: req.auth!.user.id,
    mimeType,
    durationSec,
    totalBytes,
    totalChunks,
    chunks: Array.from({ length: totalChunks }, () => null),
    receivedBytes: 0,
    expiresAt: Date.now() + 5 * 60_000,
  });
  res.status(201).json({ uploadId });
});

app.post(
  '/api/chat-theme-videos/upload/chunk',
  requireAuth,
  express.raw({ type: () => true, limit: '2mb' }),
  (req: AuthenticatedRequest, res) => {
    const uploadId = String(req.headers['x-upload-id'] || '').trim();
    const chunkIndex = Number(req.headers['x-chunk-index']);
    const session = pendingThemeUploads.get(uploadId);

    if (!session || session.userId !== req.auth!.user.id) {
      res.status(404).json({ error: 'Upload session expired. Please try again.' });
      return;
    }
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= session.totalChunks) {
      res.status(400).json({ error: 'Invalid chunk index.' });
      return;
    }

    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (buffer.length === 0) {
      res.status(400).json({ error: 'Empty upload chunk.' });
      return;
    }

    const existing = session.chunks[chunkIndex];
    const nextReceived = session.receivedBytes - (existing?.length || 0) + buffer.length;
    if (nextReceived > MAX_UPLOAD_BYTES) {
      pendingThemeUploads.delete(uploadId);
      res.status(400).json({ error: 'Theme video exceeds the 10 MB limit.' });
      return;
    }

    session.chunks[chunkIndex] = buffer;
    session.receivedBytes = nextReceived;
    session.expiresAt = Date.now() + 5 * 60_000;
    res.json({ ok: true, chunkIndex });
  }
);

app.post('/api/chat-theme-videos/upload/complete', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const uploadId = typeof req.body?.uploadId === 'string' ? req.body.uploadId.trim() : '';
    const session = pendingThemeUploads.get(uploadId);
    if (!session || session.userId !== req.auth!.user.id) {
      res.status(404).json({ error: 'Upload session not found or expired. Please try again.' });
      return;
    }
    if (session.chunks.some((chunk) => !chunk)) {
      res.status(400).json({ error: 'Some video chunks are missing. Please try uploading again.' });
      return;
    }

    pendingThemeUploads.delete(uploadId);
    const buffer = Buffer.concat(session.chunks as Buffer[]);
    if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
      res.status(400).json({ error: 'Theme video must be between 1 byte and 10 MB.' });
      return;
    }
    if (!verifyFileMagicBytes(buffer, session.mimeType, false)) {
      res.status(400).json({ error: 'Uploaded file does not match a valid video format.' });
      return;
    }

    const saved = await createChatThemeVideo({
      userId: req.auth!.user.id,
      content: buffer,
      mimeType: session.mimeType,
      durationSec: session.durationSec,
    });
    if (!saved) {
      res.status(400).json({ error: 'Could not save this video chat theme.' });
      return;
    }

    const sig = signUploadFileId(`chat-theme:${saved.id}`);
    const url = `/api/chat-theme-videos/${encodeURIComponent(saved.id)}?s=${sig}`;
    res.status(201).json({
      video: {
        id: saved.id,
        url,
        themeValue: `video:${url}`,
        mimeType: saved.mimeType,
        durationSec: saved.durationSec,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/chat-theme-videos/upload',
  requireAuth,
  uploadRateLimit,
  express.raw({ type: () => true, limit: '15mb' }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const mimeType = normalizeAllowedMime(String(req.headers['x-file-mime'] || ''));
      if (!ALLOWED_CHAT_THEME_VIDEO_MIMES.has(mimeType)) {
        res.status(400).json({ error: 'Choose an MP4, WebM, or MOV video for your chat theme.' });
        return;
      }
      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        res.status(400).json({ error: 'Theme video must be between 1 byte and 10 MB.' });
        return;
      }
      if (!verifyFileMagicBytes(buffer, mimeType, false)) {
        res.status(400).json({ error: 'Uploaded file does not match a valid video format.' });
        return;
      }

      const rawDuration = Number(req.headers['x-video-duration']);
      const durationSec = Number.isFinite(rawDuration) ? Math.round(rawDuration) : 0;
      if (durationSec < 1 || durationSec > MAX_CHAT_THEME_VIDEO_SECONDS) {
        res.status(400).json({
          error: `Chat theme videos must be between 1 and ${MAX_CHAT_THEME_VIDEO_SECONDS} seconds long.`,
        });
        return;
      }

      const saved = await createChatThemeVideo({
        userId: req.auth!.user.id,
        content: buffer,
        mimeType,
        durationSec,
      });
      if (!saved) {
        res.status(400).json({ error: 'Could not save this video chat theme.' });
        return;
      }

      const sig = signUploadFileId(`chat-theme:${saved.id}`);
      const url = `/api/chat-theme-videos/${encodeURIComponent(saved.id)}?s=${sig}`;
      res.status(201).json({
        video: {
          id: saved.id,
          url,
          themeValue: `video:${url}`,
          mimeType: saved.mimeType,
          durationSec: saved.durationSec,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

app.get('/api/chat-theme-videos/:id', async (req, res, next) => {
  try {
    const id = String(req.params.id || '').trim();
    const sig = typeof req.query.s === 'string' ? req.query.s.trim() : '';
    const token = extractBearerToken(req) || parseCookieToken(req.headers.cookie);
    const hasValidSig = Boolean(sig && verifyUploadSignature(`chat-theme:${id}`, sig));
    let hasValidUser = false;
    if (!hasValidSig && token) {
      hasValidUser = Boolean(await getUserByToken(token));
    }
    if (!hasValidSig && !hasValidUser) {
      res.status(401).json({ error: 'Authentication required to stream chat theme video.' });
      return;
    }

    const video = await getChatThemeVideo(id);
    if (!video) {
      res.status(404).json({ error: 'Chat theme video not found.' });
      return;
    }

    res.setHeader('Content-Type', video.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

    const totalSize = video.content.length;
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
    const rangeMatch = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (rangeMatch && totalSize > 0) {
      const start = rangeMatch[1] ? Number(rangeMatch[1]) : 0;
      const end = rangeMatch[2] ? Math.min(totalSize - 1, Number(rangeMatch[2])) : totalSize - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= totalSize) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }
      const chunk = video.content.subarray(start, end + 1);
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(chunk.length));
      res.send(chunk);
      return;
    }

    res.setHeader('Content-Length', String(totalSize));
    res.send(video.content);
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/chat-theme-images/upload',
  requireAuth,
  uploadRateLimit,
  express.raw({ type: () => true, limit: '15mb' }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const rawMime = String(req.headers['x-file-mime'] || req.headers['content-type'] || '').split(';')[0].trim();
      const mimeType = normalizeAllowedMime(rawMime);
      if (!ALLOWED_CHAT_THEME_IMAGE_MIMES.has(mimeType)) {
        res.status(400).json({ error: 'Choose a JPG, PNG, WebP, or GIF picture for your chat theme.' });
        return;
      }
      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        res.status(400).json({ error: 'Theme picture must be between 1 byte and 10 MB.' });
        return;
      }
      if (!verifyFileMagicBytes(buffer, mimeType, false)) {
        res.status(400).json({ error: 'Uploaded file does not match a valid image format.' });
        return;
      }

      const saved = await createChatThemeImage({
        userId: req.auth!.user.id,
        content: buffer,
        mimeType,
      });
      if (!saved) {
        res.status(400).json({ error: 'Could not save this picture chat theme.' });
        return;
      }

      const sig = signUploadFileId(`chat-theme-img:${saved.id}`);
      const url = `/api/chat-theme-images/${encodeURIComponent(saved.id)}?s=${sig}`;
      res.status(201).json({
        image: {
          id: saved.id,
          url,
          themeValue: `image:${url}`,
          mimeType: saved.mimeType,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

app.get('/api/chat-theme-images/:id', async (req, res, next) => {
  try {
    const id = String(req.params.id || '').trim();
    const sig = typeof req.query.s === 'string' ? req.query.s.trim() : '';
    const token = extractBearerToken(req) || parseCookieToken(req.headers.cookie);
    const hasValidSig = Boolean(sig && verifyUploadSignature(`chat-theme-img:${id}`, sig));
    let hasValidUser = false;
    if (!hasValidSig && token) {
      hasValidUser = Boolean(await getUserByToken(token));
    }
    if (!hasValidSig && !hasValidUser) {
      res.status(401).json({ error: 'Authentication required to load chat theme picture.' });
      return;
    }

    const image = await getChatThemeImage(id);
    if (!image) {
      res.status(404).json({ error: 'Chat theme picture not found.' });
      return;
    }

    res.setHeader('Content-Type', image.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Length', String(image.content.length));
    res.send(image.content);
  } catch (err) {
    next(err);
  }
});

// Web Push Notifications (VAPID)
app.get('/api/push/vapid-public-key', requireAuth, (_req, res) => {
  const publicKey = getVapidPublicKey();
  res.json({ enabled: Boolean(publicKey), publicKey });
});

app.post('/api/push/subscribe', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
    const p256dh = typeof req.body?.keys?.p256dh === 'string' ? req.body.keys.p256dh.trim() : '';
    const auth = typeof req.body?.keys?.auth === 'string' ? req.body.keys.auth.trim() : '';
    if (!endpoint || !p256dh || !auth) {
      res.status(400).json({ error: 'Invalid push subscription payload' });
      return;
    }
    try {
      const parsed = new URL(endpoint);
      if (parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'Push endpoint must use HTTPS' });
        return;
      }
    } catch {
      res.status(400).json({ error: 'Invalid push endpoint URL' });
      return;
    }
    const userAgent = String(req.headers['user-agent'] || '');
    await upsertPushSubscription(req.auth!.user.id, { endpoint, p256dh, auth }, userAgent);
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/push/subscribe', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
    if (!endpoint) {
      res.status(400).json({ error: 'Push endpoint is required' });
      return;
    }
    await removePushSubscription(req.auth!.user.id, endpoint);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Mobile Push Notifications (Expo Push / FCM)
app.post('/api/push/mobile/register', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const platform = req.body?.platform === 'ios' ? 'ios' : 'android';
    const provider = req.body?.provider === 'fcm' ? 'fcm' : 'expo';
    const deviceName = typeof req.body?.deviceName === 'string' ? req.body.deviceName.trim() : '';
    if (!token || token.length < 16 || token.length > 512) {
      res.status(400).json({ error: 'Invalid mobile push token' });
      return;
    }
    await upsertMobilePushToken(req.auth!.user.id, { token, platform, provider, deviceName });
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/push/mobile/unregister', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!token) {
      res.status(400).json({ error: 'Push token is required' });
      return;
    }
    await removeMobilePushToken(req.auth!.user.id, token);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Call Logs & Missed Calls
app.get('/api/calls', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const [calls, unseenMissedCount] = await Promise.all([
      listUserCallLogs(req.auth!.user.id),
      countUnseenMissedCalls(req.auth!.user.id),
    ]);
    res.json({ calls, unseenMissedCount });
  } catch (err) {
    next(err);
  }
});

app.post('/api/calls/seen', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    await markUserCallsSeen(req.auth!.user.id);
    res.json({ ok: true, unseenMissedCount: 0 });
  } catch (err) {
    next(err);
  }
});

// LiveKit Voice/Video Call Token
app.post('/api/livekit/token', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId.trim().toUpperCase() : '';
    const callId = typeof req.body?.callId === 'string' ? req.body.callId.trim().slice(0, 64) : '';
    if (!roomId) {
      res.status(400).json({ error: 'roomId is required' });
      return;
    }
    const member = await isRoomMember(roomId, req.auth!.user.id);
    const activeCall = callId ? activeCalls.get(callId) : undefined;
    const invitedToCall = Boolean(
      activeCall &&
        activeCall.roomId === roomId &&
        (activeCall.callerId === req.auth!.user.id || activeCall.invitedUserIds.has(req.auth!.user.id))
    );
    if (!member && !invitedToCall) {
      res.status(403).json({ error: 'You are not a member of this room' });
      return;
    }
    const result = await createLiveKitCallToken({
      roomId,
      userId: req.auth!.user.id,
      displayName: req.auth!.user.username
        ? `@${req.auth!.user.username}`
        : req.auth!.user.name,
    });
    if (!result.ok && 'error' in result) {
      res.status(result.configured ? 500 : 503).json({
        error: result.error,
        unconfigured: !result.configured,
      });
      return;
    }
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Secure one-time mobile call session ticket so /mobile-call never puts Bearer or LiveKit JWTs in URLs
app.post('/api/calls/mobile-session', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId.trim().toUpperCase() : '';
    const callId = typeof req.body?.callId === 'string' ? req.body.callId.trim().slice(0, 64) : '';
    const roomName = typeof req.body?.roomName === 'string' ? req.body.roomName.trim().slice(0, 120) : 'Call';
    const kind: 'audio' | 'video' = req.body?.kind === 'video' ? 'video' : 'audio';
    const peerName = typeof req.body?.peerName === 'string' ? req.body.peerName.trim().slice(0, 120) : roomName;
    const peerAvatar = typeof req.body?.peerAvatar === 'string' ? req.body.peerAvatar.trim().slice(0, 500) : undefined;

    if (!roomId) {
      res.status(400).json({ error: 'roomId is required' });
      return;
    }

    const member = await isRoomMember(roomId, req.auth!.user.id);
    const activeCall = callId ? activeCalls.get(callId) : undefined;
    const invitedToCall = Boolean(
      activeCall &&
        activeCall.roomId === roomId &&
        (activeCall.callerId === req.auth!.user.id || activeCall.invitedUserIds.has(req.auth!.user.id))
    );
    if (!member && !invitedToCall) {
      res.status(403).json({ error: 'You are not a member of this room' });
      return;
    }

    const displayName = req.auth!.user.username
      ? `@${req.auth!.user.username}`
      : req.auth!.user.name;

    const lkResult = await createLiveKitCallToken({
      roomId,
      userId: req.auth!.user.id,
      displayName,
    });
    if (!lkResult.ok && 'error' in lkResult) {
      res.status(lkResult.configured ? 500 : 503).json({
        error: lkResult.error,
        unconfigured: !lkResult.configured,
      });
      return;
    }

    const ticket = createMobileCallSession({
      userId: req.auth!.user.id,
      roomId,
      roomName,
      callId,
      kind,
      livekitUrl: lkResult.url,
      livekitToken: lkResult.token,
      displayName,
      peerName,
      peerAvatar,
    });

    res.json({ ticket });
  } catch (err) {
    next(err);
  }
});

app.post('/api/calls/mobile-session/claim', authRateLimit, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ticket = typeof req.body?.ticket === 'string' ? req.body.ticket.trim() : '';
  const session = consumeMobileCallSession(ticket);
  if (!session) {
    res.status(401).json({ error: 'Call session expired. Please try calling again.' });
    return;
  }
  res.json({
    roomId: session.roomId,
    roomName: session.roomName,
    callId: session.callId,
    kind: session.kind,
    url: session.livekitUrl,
    token: session.livekitToken,
    displayName: session.displayName,
    peerName: session.peerName,
    peerAvatar: session.peerAvatar,
  });
});

// Create HTTP + WebSocket Server
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2 * 1024 * 1024 });

const roomSockets = new Map<string, Set<WebSocket>>();
const roomTypingSockets = new Map<string, Map<string, Set<WebSocket>>>();
const userSockets = new Map<string, Set<WebSocket>>();
const socketSessions = new Map<WebSocket, SocketSession>();
const aliveSockets = new WeakSet<WebSocket>();

interface ActiveCallState {
  callId: string;
  roomId: string;
  roomName: string;
  isDirect: boolean;
  callerId: string;
  callerName: string;
  callerUsername: string;
  kind: 'audio' | 'video';
  invitedUserIds: Set<string>;
  answeredUserIds: Set<string>;
  ringTimer: NodeJS.Timeout | null;
}

const activeCalls = new Map<string, ActiveCallState>();

async function dispatchCallPushNotifications(
  targetUserIds: string[],
  payload: { title: string; body: string; roomId: string; messageId: string; url: string }
) {
  if (targetUserIds.length === 0) return;
  try {
    if (getVapidPublicKey()) {
      const subs = await getPushSubscriptionsForUsers(targetUserIds);
      if (subs.length > 0) {
        await sendWebPushBatch(subs, payload, async (expiredEndpoint) => {
          await deletePushSubscriptionByEndpoint(expiredEndpoint);
        });
      }
    }
    const mobileTokens = await getMobilePushTokensForUsers(targetUserIds);
    if (mobileTokens.length > 0) {
      const badgeByUserId: Record<string, number> = {};
      await Promise.all(
        [...new Set(mobileTokens.map((t) => t.userId))].map(async (uid) => {
          badgeByUserId[uid] = await getTotalUnreadCountForUser(uid).catch(() => 1);
        })
      );
      await sendMobilePushBatch(
        mobileTokens,
        {
          title: payload.title,
          body: payload.body,
          roomId: payload.roomId,
          messageId: payload.messageId,
          channelId: 'chezadm_calls_v2',
          urgent: true,
          badgeByUserId,
        },
        async (badToken) => {
          await deleteMobilePushTokenByValue(badToken);
        }
      );
    }
  } catch {
    // ignore push errors
  }
}

async function emitFinalizedCallUpdates(
  callId: string,
  options: { reason: 'ended' | 'declined' | 'busy' | 'timeout'; actorId?: string }
) {
  const active = activeCalls.get(callId);
  if (active?.ringTimer) {
    clearTimeout(active.ringTimer);
    active.ringTimer = null;
  }
  activeCalls.delete(callId);

  const summary = await finalizeCallLog(callId, options);
  if (!summary) return;

  const callMsg = await createMessage({
    roomId: summary.roomId,
    senderId: summary.callerId,
    senderName: summary.callerName,
    senderUsername: summary.callerUsername,
    type: 'CALL',
    content: JSON.stringify({
      callId: summary.callId,
      kind: summary.kind,
      outcome: summary.outcome,
      callerId: summary.callerId,
      callerName: summary.callerName,
      durationSec: summary.durationSec,
    }),
  });

  if (callMsg) {
    broadcastToRoom(summary.roomId, { type: 'CHAT_MESSAGE', message: callMsg });
    const room = await getRoomById(summary.roomId);
    notifyOffscreenRoomMembers(summary.roomId, room?.name || summary.roomId, callMsg, summary.callerId).catch(
      () => {}
    );
  }

  const callerLabel = summary.callerUsername ? `@${summary.callerUsername}` : summary.callerName;
  const offlineMissedTargets: string[] = [];

  for (const missedId of summary.missedUserIds) {
    sendToUser(missedId, {
      type: 'CALL_MISSED',
      callId: summary.callId,
      roomId: summary.roomId,
      kind: summary.kind,
      callerId: summary.callerId,
      callerName: summary.callerName,
      callerUsername: summary.callerUsername || '',
      timestamp: Date.now(),
    });
    if (!hasOpenUserSocket(missedId)) {
      offlineMissedTargets.push(missedId);
    }
  }

  if (offlineMissedTargets.length > 0) {
    dispatchCallPushNotifications(offlineMissedTargets, {
      title: `Missed ${summary.kind === 'video' ? 'video' : 'voice'} call`,
      body: `${callerLabel} tried to call you.`,
      roomId: summary.roomId,
      messageId: `call:missed:${summary.callId}`,
      url: `/?tab=calls`,
    }).catch(() => {});
  }

  for (const uid of summary.participantIds) {
    sendToUser(uid, { type: 'CALL_LOGS_UPDATED' });
  }
}

function getRoomOnlineUsers(roomId: string) {
  const sockets = roomSockets.get(roomId);
  if (!sockets) return [];
  const seen = new Map<
    string,
    { id: string; name: string; username: string; avatarUrl: string; vibe: string }
  >();
  for (const ws of sockets) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    const session = socketSessions.get(ws);
    if (session && !seen.has(session.userId)) {
      seen.set(session.userId, {
        id: session.userId,
        name: session.userName,
        username: session.userUsername,
        avatarUrl: session.avatarUrl,
        vibe: session.vibe || '',
      });
    }
  }
  return Array.from(seen.values());
}

function getRoomOnlineCount(roomId: string): number {
  return getRoomOnlineUsers(roomId).length;
}

const BROADCAST_EMPTY_TTL_MS = 10 * 60 * 1000;

async function getJoinRequestApproverIds(room: Room): Promise<Set<string>> {
  const targets = new Set<string>([room.createdBy, ...room.adminIds]);
  if (room.allowMemberApproval && !room.isDirect) {
    const memberIds = await getRoomMemberIds(room.id);
    for (const memberId of memberIds) {
      targets.add(memberId);
    }
  }
  return targets;
}

function enrichRoomWithPresence<T extends Room>(room: T): T {
  const onlineCount = getRoomOnlineCount(room.id);
  if (room.isDirect && room.directParticipant) {
    const peerOnline = hasOpenUserSocket(room.directParticipant.id);
    return {
      ...room,
      onlineCount,
      directParticipant: {
        ...room.directParticipant,
        isOnline: peerOnline,
        lastSeen: peerOnline ? undefined : room.directParticipant.lastSeen,
      },
    };
  }
  return { ...room, onlineCount };
}

function attachOnlinePresenceToMembers(members: RoomMemberSummary[]): RoomMemberSummary[] {
  return members.map((member) => {
    const online = hasOpenUserSocket(member.id);
    return {
      ...member,
      isOnline: online,
      lastSeen: online ? undefined : member.lastSeen,
    };
  });
}

async function getOnlinePeerIdsForUser(userId: string): Promise<string[]> {
  try {
    const peerIds = await listUserPresencePeerIds(userId);
    return peerIds.filter((id) => hasOpenUserSocket(id));
  } catch {
    return [];
  }
}

function attachOnlineCounts<T extends Room>(rooms: T[]): T[] {
  return rooms.map((r) => enrichRoomWithPresence(r));
}

async function notifyUserPresenceChange(userId: string, isOnline: boolean, lastSeen: number) {
  try {
    const peerIds = await listUserPresencePeerIds(userId);
    if (peerIds.length === 0) return;
    const payload = { type: 'USER_PRESENCE_CHANGED', userId, isOnline, lastSeen };
    for (const peerId of peerIds) {
      sendToUser(peerId, payload);
    }
  } catch {
    // ignore presence broadcast failures
  }
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function sendToUser(userId: string, payload: unknown) {
  const sockets = userSockets.get(userId);
  if (!sockets) return;
  const serialized = JSON.stringify(payload);
  for (const client of sockets) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

function broadcastToAllAuthenticated(payload: unknown) {
  const serialized = JSON.stringify(payload);
  for (const [ws] of socketSessions.entries()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

function broadcastToRoom(roomId: string, payload: unknown, excludeWs?: WebSocket) {
  const sockets = roomSockets.get(roomId);
  if (!sockets) return;
  const serialized = JSON.stringify(payload);
  for (const client of sockets) {
    if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

function broadcastReadReceipt(
  roomId: string,
  receipt: RoomReadReceipt,
  excludeWs?: WebSocket
) {
  const serialized = JSON.stringify({
    type: 'READ_RECEIPT_UPDATED',
    roomId,
    receipt,
  });
  const deliveredSockets = new Set<WebSocket>();
  const socketsInRoom = roomSockets.get(roomId);
  if (socketsInRoom) {
    for (const client of socketsInRoom) {
      if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
        client.send(serialized);
        deliveredSockets.add(client);
      }
    }
  }

  getRoomMemberIds(roomId)
    .then((memberIds) => {
      for (const memberId of memberIds) {
        const memberSockets = userSockets.get(memberId);
        if (!memberSockets) continue;
        for (const client of memberSockets) {
          if (
            client !== excludeWs &&
            !deliveredSockets.has(client) &&
            client.readyState === WebSocket.OPEN
          ) {
            client.send(serialized);
            deliveredSockets.add(client);
          }
        }
      }
    })
    .catch(() => {});
}

function updateRoomTypingState(
  roomId: string,
  userId: string,
  ws: WebSocket,
  isTyping: boolean,
  excludeWs?: WebSocket
) {
  let roomUsers = roomTypingSockets.get(roomId);
  let userSocketsForTyping = roomUsers?.get(userId);

  if (isTyping) {
    if (!roomUsers) {
      roomUsers = new Map();
      roomTypingSockets.set(roomId, roomUsers);
    }
    if (!userSocketsForTyping) {
      userSocketsForTyping = new Set();
      roomUsers.set(userId, userSocketsForTyping);
    }
    userSocketsForTyping.add(ws);
  } else {
    userSocketsForTyping?.delete(ws);
    if (userSocketsForTyping?.size === 0) roomUsers?.delete(userId);
    if (roomUsers?.size === 0) roomTypingSockets.delete(roomId);
  }

  const typingPayload = {
    type: 'TYPING_INDICATOR',
    roomId,
    userId,
    userName: socketSessions.get(ws)?.userName || '',
    userUsername: socketSessions.get(ws)?.userUsername || '',
    isTyping: Boolean(roomTypingSockets.get(roomId)?.get(userId)?.size),
  };

  broadcastToRoom(roomId, typingPayload, excludeWs);

  getRoomMemberIds(roomId)
    .then((memberIds) => {
      const serialized = JSON.stringify(typingPayload);
      for (const memberId of memberIds) {
        if (memberId === userId) continue;
        const sockets = userSockets.get(memberId);
        if (!sockets) continue;
        for (const client of sockets) {
          if (client === excludeWs || client.readyState !== WebSocket.OPEN) continue;
          const session = socketSessions.get(client);
          if (session && session.roomId !== roomId) {
            client.send(serialized);
          }
        }
      }
    })
    .catch(() => {});
}

async function markConnectedMembersDelivered(roomId: string, senderId: string, timestamp: number) {
  const memberIds = await getRoomMemberIds(roomId);
  for (const memberId of memberIds) {
    if (memberId === senderId) continue;
    const sockets = userSockets.get(memberId);
    if (!sockets || sockets.size === 0) continue;
    let hasOpenSocket = false;
    for (const client of sockets) {
      if (client.readyState === WebSocket.OPEN) {
        hasOpenSocket = true;
        break;
      }
    }
    if (!hasOpenSocket) continue;
    const receipt = await markRoomAsDelivered(roomId, memberId, timestamp);
    if (receipt) {
      broadcastReadReceipt(roomId, receipt);
    }
  }
}

function hasOpenUserSocket(userId: string): boolean {
  const sockets = userSockets.get(userId);
  if (!sockets || sockets.size === 0) return false;
  let open = false;
  for (const client of Array.from(sockets)) {
    if (client.readyState === WebSocket.OPEN) {
      open = true;
    } else if (client.readyState === WebSocket.CLOSING || client.readyState === WebSocket.CLOSED) {
      sockets.delete(client);
    }
  }
  if (sockets.size === 0) {
    userSockets.delete(userId);
  }
  return open;
}

function isSafeMetaUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (trimmed.startsWith('/api/uploads/files/')) return true;
  if (/^\/api\/view-once-media\/[0-9a-f-]{36}$/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isEncryptedMessagePayload(content?: string, meta?: MessageMeta | null): boolean {
  return Boolean(
    (typeof content === 'string' && content.startsWith('e2ee:v1:')) ||
      (meta?.e2ee && typeof meta.e2ee.encMeta === 'string' && meta.e2ee.encMeta.length > 0)
  );
}

function sanitizeMessageMeta(raw: any): MessageMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: MessageMeta = {};

  if (raw.gif && typeof raw.gif === 'object' && isSafeMetaUrl(raw.gif.url)) {
    out.gif = {
      id: typeof raw.gif.id === 'string' ? raw.gif.id.slice(0, 64) : undefined,
      url: raw.gif.url.trim(),
      previewUrl: isSafeMetaUrl(raw.gif.previewUrl) ? raw.gif.previewUrl.trim() : undefined,
      width: Number.isFinite(Number(raw.gif.width)) ? Number(raw.gif.width) : undefined,
      height: Number.isFinite(Number(raw.gif.height)) ? Number(raw.gif.height) : undefined,
      title: typeof raw.gif.title === 'string' ? raw.gif.title.slice(0, 140) : undefined,
    };
  }

  const rawViewOnceId =
    typeof raw.file?.viewOnceId === 'string' &&
    /^[0-9a-f-]{36}$/i.test(raw.file.viewOnceId)
      ? raw.file.viewOnceId.toLowerCase()
      : undefined;
  const rawFileUrl = typeof raw.file?.url === 'string' ? raw.file.url.trim() : '';
  const expectedViewOnceUrl = rawViewOnceId
    ? `/api/view-once-media/${encodeURIComponent(rawViewOnceId)}`
    : '';
  if (
    raw.file &&
    typeof raw.file === 'object' &&
    isSafeMetaUrl(raw.file.url) &&
    (!rawFileUrl.startsWith('/api/view-once-media/') || rawFileUrl === expectedViewOnceUrl)
  ) {
    const waveform = Array.isArray(raw.file.waveform)
      ? raw.file.waveform
          .slice(0, 64)
          .map((n: unknown) => Math.max(0, Math.min(1, Number(n) || 0)))
      : undefined;
    out.file = {
      name: typeof raw.file.name === 'string' ? raw.file.name.slice(0, 140) : 'Attachment',
      size: Math.max(0, Number(raw.file.size) || 0),
      mimeType:
        typeof raw.file.mimeType === 'string'
          ? raw.file.mimeType.slice(0, 120)
          : 'application/octet-stream',
      url: raw.file.url.trim(),
      publicId:
        typeof raw.file.publicId === 'string' ? raw.file.publicId.slice(0, 180) : undefined,
      resourceType:
        typeof raw.file.resourceType === 'string' ? raw.file.resourceType.slice(0, 24) : undefined,
      viewOnceId: rawFileUrl === expectedViewOnceUrl ? rawViewOnceId : undefined,
      durationSec: Number.isFinite(Number(raw.file.durationSec))
        ? Math.max(0, Math.min(180, Number(raw.file.durationSec)))
        : undefined,
      waveform,
    };
  }

  if (typeof raw.caption === 'string') {
    const trimmedCaption = raw.caption.trim().slice(0, 500);
    if (trimmedCaption) {
      out.caption = trimmedCaption;
    }
  }

  if (raw.e2ee && typeof raw.e2ee === 'object' && typeof raw.e2ee.sk === 'string') {
    const sk = raw.e2ee.sk.trim().slice(0, 80);
    if (sk) {
      out.e2ee = {
        v: 1,
        sk,
        rp: typeof raw.e2ee.rp === 'string' && raw.e2ee.rp.trim() ? raw.e2ee.rp.trim().slice(0, 80) : undefined,
        pk: typeof raw.e2ee.pk === 'string' && raw.e2ee.pk.trim() ? raw.e2ee.pk.trim().slice(0, 512) : undefined,
        encMeta:
          typeof raw.e2ee.encMeta === 'string' && raw.e2ee.encMeta.trim()
            ? raw.e2ee.encMeta.trim().slice(0, 16_000)
            : undefined,
      };
    }
  }

  if (raw.momentReply && typeof raw.momentReply === 'object') {
    const momentId =
      typeof raw.momentReply.momentId === 'string' ? raw.momentReply.momentId.trim().slice(0, 80) : '';
    const authorId =
      typeof raw.momentReply.authorId === 'string' ? raw.momentReply.authorId.trim().slice(0, 80) : '';
    const authorName =
      typeof raw.momentReply.authorName === 'string' ? raw.momentReply.authorName.trim().slice(0, 80) : '';
    if (momentId && authorId && authorName) {
      const mediaKind =
        raw.momentReply.mediaKind === 'image' ||
        raw.momentReply.mediaKind === 'video' ||
        raw.momentReply.mediaKind === 'text'
          ? raw.momentReply.mediaKind
          : undefined;
      out.momentReply = {
        momentId,
        authorId,
        authorName,
        authorUsername:
          typeof raw.momentReply.authorUsername === 'string' && raw.momentReply.authorUsername.trim()
            ? raw.momentReply.authorUsername.trim().slice(0, 40)
            : undefined,
        text:
          typeof raw.momentReply.text === 'string' && raw.momentReply.text.trim()
            ? raw.momentReply.text.trim().slice(0, 220)
            : undefined,
        bgColor:
          typeof raw.momentReply.bgColor === 'string' && raw.momentReply.bgColor.trim()
            ? raw.momentReply.bgColor.trim().slice(0, 24)
            : undefined,
        mediaKind,
        mediaUrl: isSafeMetaUrl(raw.momentReply.mediaUrl) ? raw.momentReply.mediaUrl.trim() : undefined,
      };
    }
  }

  return Object.keys(out).length > 0 ? out : null;
}

function extractMentionedUsernames(content: string): Set<string> {
  const mentioned = new Set<string>();
  const regex = /(?:^|\s)@([a-zA-Z0-9._-]{3,24})\b/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    mentioned.add(match[1].toLowerCase());
  }
  return mentioned;
}

async function resolveAndAttachLinkPreview(roomId: string, message: any) {
  if (!message || message.type !== 'TEXT' || message.isSpoiler || !message.content) return;
  const extracted = extractFirstHttpUrl(message.content);
  if (!extracted) return;

  try {
    let preview = await getCachedLinkPreview(extracted);
    if (!preview) {
      preview = await fetchSafeLinkPreview(extracted);
      if (preview) {
        await saveCachedLinkPreview(preview);
      }
    }
    if (!preview) return;
    const updated = await updateMessageMeta(message.id, roomId, { linkPreview: preview });
    if (updated) {
      broadcastToRoom(roomId, { type: 'MESSAGE_UPDATED', message: updated });
    }
  } catch {
    // Fail silently to plain link
  }
}

async function dispatchOfflinePushNotifications(room: Room, message: any, senderId: string) {
  if (!message || message.type === 'SYSTEM' || message.isBot) return;

  let offlineTargets: string[] = [];

  if (room.isDirect || message.notificationMode === 'URGENT') {
    const memberIds = await getRoomMemberIds(room.id);
    offlineTargets = memberIds.filter((id) => id !== senderId && !hasOpenUserSocket(id));
  } else {
    const mentions = extractMentionedUsernames(String(message.content || ''));
    if (mentions.size === 0) return;
    const members = (await listRoomMembers(room.id, senderId)) || [];
    offlineTargets = members
      .filter(
        (m) =>
          m.id !== senderId &&
          Boolean(m.username) &&
          mentions.has(m.username!.toLowerCase()) &&
          !hasOpenUserSocket(m.id)
      )
      .map((m) => m.id);
  }

  if (offlineTargets.length === 0) return;

  const [subs, mobileTokens] = await Promise.all([
    getVapidPublicKey() ? getPushSubscriptionsForUsers(offlineTargets) : Promise.resolve([]),
    getMobilePushTokensForUsers(offlineTargets),
  ]);
  if (subs.length === 0 && mobileTokens.length === 0) return;

  const senderLabel = message.senderUsername ? `@${message.senderUsername}` : message.senderName;
  const encrypted = isEncryptedMessagePayload(message.content, message.meta);
  const previewBody = encrypted
    ? 'New encrypted message'
    : message.isSpoiler
      ? 'Sent a spoiler message'
      : message.meta?.momentReply
        ? `Replied to your status: ${String(message.content || '').slice(0, 115)}`
        : message.type === 'IMAGE'
          ? 'Sent a photo'
          : message.type === 'GIF'
            ? 'Sent a GIF'
            : message.type === 'AUDIO'
              ? 'Sent a voice note'
              : message.type === 'FILE'
                ? `Shared a file: ${message.meta?.file?.name || 'Attachment'}`
                : String(message.content || '').slice(0, 140);

  const title = room.isDirect ? senderLabel : `${senderLabel} mentioned you in ${room.name}`;

  const tasks: Promise<unknown>[] = [];
  if (subs.length > 0) {
    tasks.push(
      sendWebPushBatch(
        subs,
        {
          title,
          body: previewBody,
          roomId: room.id,
          messageId: message.id,
          url: `/?room=${encodeURIComponent(room.id)}`,
          silent: message.notificationMode === 'SILENT',
          urgent: message.notificationMode === 'URGENT',
        },
        async (expiredEndpoint) => {
          await deletePushSubscriptionByEndpoint(expiredEndpoint);
        }
      )
    );
  }
  if (mobileTokens.length > 0) {
    const badgeByUserId: Record<string, number> = {};
    await Promise.all(
      [...new Set(mobileTokens.map((t) => t.userId))].map(async (uid) => {
        badgeByUserId[uid] = await getTotalUnreadCountForUser(uid).catch(() => 1);
      })
    );
    tasks.push(
      sendMobilePushBatch(
        mobileTokens,
        {
          title,
          body: previewBody,
          roomId: room.id,
          messageId: message.id,
          channelId: 'chezadm_messages_v2',
          silent: message.notificationMode === 'SILENT',
          urgent: message.notificationMode === 'URGENT',
          badgeByUserId,
        },
        async (badToken) => {
          await deleteMobilePushTokenByValue(badToken);
        }
      )
    );
  }
  await Promise.allSettled(tasks);
}

async function notifyOffscreenRoomMembers(roomId: string, roomName: string, message: any, senderId: string) {
  const memberIds = await getRoomMemberIds(roomId);
  const serialized = JSON.stringify({
    type: 'ROOM_NOTIFICATION',
    roomId,
    roomName,
    message,
  });
  for (const memberId of memberIds) {
    if (memberId === senderId) continue;
    const sockets = userSockets.get(memberId);
    if (!sockets) continue;
    for (const client of sockets) {
      if (client.readyState !== WebSocket.OPEN) continue;
      const session = socketSessions.get(client);
      if (session && session.roomId !== roomId) {
        client.send(serialized);
      }
    }
  }
}

let scheduledMessageSweepRunning = false;

async function deliverScheduledMessages() {
  if (scheduledMessageSweepRunning) return;
  scheduledMessageSweepRunning = true;
  try {
    const onlineUserIds = Array.from(userSockets.keys()).filter(hasOpenUserSocket);
    const dueMessages = await claimScheduledMessages(Date.now(), onlineUserIds);
    for (const scheduled of dueMessages) {
      try {
        const now = Date.now();
        const saved = await createMessage({
          id: scheduled.messageId,
          roomId: scheduled.roomId,
          senderId: scheduled.senderId,
          senderName: scheduled.senderName,
          senderUsername: scheduled.senderUsername,
          content: scheduled.content,
          type: 'TEXT',
          replyTo: scheduled.replyTo,
          expiresAt: scheduled.expiresInSec ? now + scheduled.expiresInSec * 1000 : undefined,
          isSpoiler: scheduled.isSpoiler,
        });
        if (!saved) {
          await failScheduledMessage(scheduled.id);
          continue;
        }

        broadcastToRoom(scheduled.roomId, { type: 'CHAT_MESSAGE', message: saved });
        await markConnectedMembersDelivered(scheduled.roomId, scheduled.senderId, saved.timestamp);
        resolveAndAttachLinkPreview(scheduled.roomId, saved).catch(() => {});
        const room = await getRoomById(scheduled.roomId);
        if (room) {
          await notifyOffscreenRoomMembers(scheduled.roomId, room.isDirect ? 'Friend chat' : room.name, saved, scheduled.senderId);
          await dispatchOfflinePushNotifications(room, saved, scheduled.senderId);
        }
        await completeScheduledMessage(scheduled.id);
        sendToUser(scheduled.senderId, {
          type: 'SCHEDULED_MESSAGE_SENT',
          roomId: scheduled.roomId,
          scheduledId: scheduled.id,
          message: saved,
        });
      } catch (error) {
        await retryScheduledMessage(scheduled.id);
        console.error(`Scheduled message ${scheduled.id} delivery failed:`, error);
      }
    }
  } finally {
    scheduledMessageSweepRunning = false;
  }
}

function detachSocketFromRoom(ws: WebSocket) {
  const session = socketSessions.get(ws);
  if (!session || !session.roomId) return;
  const roomId = session.roomId;
  updateRoomTypingState(roomId, session.userId, ws, false, ws);
  const set = roomSockets.get(roomId);
  if (set) {
    set.delete(ws);
    if (set.size === 0) {
      roomSockets.delete(roomId);
    }
  }
  session.roomId = null;
  if (getRoomOnlineCount(roomId) === 0) {
    setBroadcastEmptySince(roomId, Date.now(), true).catch(() => {});
  }
  broadcastToRoom(roomId, {
    type: 'PRESENCE_UPDATE',
    roomId,
    onlineUsers: getRoomOnlineUsers(roomId),
  });
  broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
}

wss.on('connection', (ws, req) => {
  const originMatchesHost = isOriginAllowed(req);
  if (!originMatchesHost) {
    ws.close(4003, 'Forbidden origin');
    return;
  }

  aliveSockets.add(ws);
  ws.on('pong', () => {
    aliveSockets.add(ws);
  });

  const cookieToken = parseCookieToken(req.headers.cookie);
  const msgTimestamps: number[] = [];
  const authDeadline = setTimeout(() => {
    if (!socketSessions.has(ws) && ws.readyState === WebSocket.OPEN) {
      ws.close(4001, 'Authentication timeout');
    }
  }, 12_000);
  authDeadline.unref();

  ws.on('message', async (raw) => {
    aliveSockets.add(ws);
    const nowTs = Date.now();
    while (msgTimestamps.length > 0 && nowTs - msgTimestamps[0] > 10_000) {
      msgTimestamps.shift();
    }
    if (msgTimestamps.length >= 60) {
      sendJson(ws, { type: 'ERROR', error: 'Rate limit exceeded. Slow down.' });
      return;
    }
    msgTimestamps.push(nowTs);

    let data: any;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (!data || typeof data.type !== 'string') return;

    try {
      if (data.type === 'AUTH') {
        const bearerToken = typeof data.token === 'string' ? data.token : '';
        const token = bearerToken || (originMatchesHost && cookieToken ? cookieToken : '');
        const record = await getUserByToken(token);
        if (!record) {
          sendJson(ws, { type: 'AUTH_ERROR', error: 'Invalid session' });
          ws.close(4001, 'Unauthorized');
          return;
        }
        clearTimeout(authDeadline);
        hasOpenUserSocket(record.user.id);
        socketSessions.set(ws, {
          userId: record.user.id,
          userName: record.user.name,
          userUsername: record.user.username || '',
          avatarUrl: record.user.avatarUrl || '',
          vibe: record.user.vibe || '',
          roomId: null,
        });
        if (!userSockets.has(record.user.id)) {
          userSockets.set(record.user.id, new Set());
        }
        userSockets.get(record.user.id)!.add(ws);
        const now = Date.now();
        updateUserLastSeen(record.user.id, now).catch(() => {});
        notifyUserPresenceChange(record.user.id, true, now);
        const onlinePeerIds = await getOnlinePeerIdsForUser(record.user.id);
        sendJson(ws, { type: 'AUTH_OK', userId: record.user.id, onlinePeerIds });
        markAllUserRoomsDelivered(record.user.id)
          .then((deliveries) => {
            for (const item of deliveries) {
              broadcastReadReceipt(item.roomId, item.receipt);
            }
          })
          .catch(() => {});
        return;
      }

      const session = socketSessions.get(ws);
      if (!session) {
        sendJson(ws, { type: 'ERROR', error: 'Authenticate first' });
        return;
      }

      switch (data.type) {
        case 'PING': {
          if (data.sync) {
            const onlinePeerIds = await getOnlinePeerIdsForUser(session.userId);
            sendJson(ws, { type: 'PONG', onlinePeerIds });
          } else {
            sendJson(ws, { type: 'PONG' });
          }
          break;
        }

        case 'JOIN_ROOM': {
          const roomId = typeof data.roomId === 'string' ? data.roomId.trim().toUpperCase() : '';
          if (!roomId) return;

          const joined = await attemptJoinRoom(roomId, session.userId);
          if (joined.status === 'NOT_FOUND') {
            sendJson(ws, { type: 'ERROR', error: 'Room not found' });
            return;
          }
          if (joined.status === 'APPROVAL_REQUIRED') {
            sendJson(ws, {
              type: 'APPROVAL_REQUIRED',
              room: enrichRoomWithPresence(joined.room),
              requestStatus: joined.requestStatus,
            });
            return;
          }

          if (session.roomId && session.roomId !== roomId) {
            detachSocketFromRoom(ws);
          }

          session.roomId = roomId;
          if (!roomSockets.has(roomId)) {
            roomSockets.set(roomId, new Set());
          }
          roomSockets.get(roomId)!.add(ws);
          if (joined.room.isBroadcast) {
            setBroadcastEmptySince(roomId, null).catch(() => {});
          }

          const onlineUsers = getRoomOnlineUsers(roomId);
          const readReceipt = await markRoomAsRead(roomId, session.userId);
          const [readReceipts, members] = await Promise.all([
            getRoomReadReceipts(roomId),
            listRoomMembers(roomId, session.userId),
          ]);
          sendJson(ws, {
            type: 'ROOM_STATE',
            room: enrichRoomWithPresence(joined.room),
            messages: joined.messages,
            resources: joined.resources,
            joinRequests: joined.joinRequests,
            onlineUsers,
            readReceipts,
            members: attachOnlinePresenceToMembers(members || []),
          });
          if (readReceipt) {
            broadcastReadReceipt(roomId, readReceipt, ws);
          }
          broadcastToRoom(roomId, { type: 'PRESENCE_UPDATE', roomId, onlineUsers }, ws);
          broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
          break;
        }

        case 'LEAVE_ROOM': {
          detachSocketFromRoom(ws);
          break;
        }

        case 'MARK_ROOM_READ': {
          const roomId = session.roomId;
          if (!roomId) return;
          const receipt = await markRoomAsRead(roomId, session.userId);
          if (receipt) {
            broadcastReadReceipt(roomId, receipt);
          }
          break;
        }

        case 'CHAT_MESSAGE': {
          const roomId = session.roomId;
          if (!roomId) return;
          const content = typeof data.content === 'string' ? data.content : '';
          const messageType = typeof data.messageType === 'string' ? data.messageType : 'TEXT';
          const replyTo = typeof data.replyTo === 'string' ? data.replyTo : undefined;
          const clientMessageId = typeof data.id === 'string' ? data.id : undefined;
          const isSpoiler = Boolean(data.isSpoiler);
          const notificationMode =
            data.notificationMode === 'SILENT' || data.notificationMode === 'URGENT'
              ? data.notificationMode
              : undefined;
          const meta = sanitizeMessageMeta(data.meta);
          const rawExpires = typeof data.expiresInSec === 'number' ? data.expiresInSec : 0;
          const expiresAt =
            Number.isFinite(rawExpires) && rawExpires >= 10 && rawExpires <= 86400
              ? Date.now() + Math.round(rawExpires) * 1000
              : null;

          if (!content.trim() && !meta?.gif && !meta?.file) return;

          if (
            messageType === 'TRIVIA' ||
            messageType === 'SPLIT' ||
            messageType === 'ICEBREAKER' ||
            messageType === 'SOUNDBOARD' ||
            messageType === 'DUEL' ||
            messageType === 'TIMER'
          ) {
            try {
              const parsed = JSON.parse(content);
              if (!parsed || typeof parsed !== 'object') return;
            } catch {
              return;
            }
          }

          const blockStatus = await checkDirectRoomBlockStatus(roomId, session.userId);
          if (blockStatus.blockedByMe || blockStatus.blockedByPeer) {
            sendJson(ws, {
              type: 'ERROR',
              error: blockStatus.blockedByMe
                ? 'You blocked this user. Unblock them to send messages.'
                : 'You cannot send messages to this user.',
            });
            return;
          }

          const saved = await createMessage({
            id: clientMessageId,
            roomId,
            senderId: session.userId,
            senderName: session.userName,
            senderUsername: session.userUsername,
            content: content.trim() ? content : meta?.gif?.url || meta?.file?.url || '',
            type: messageType,
            replyTo,
            expiresAt,
            isSpoiler,
            notificationMode,
            meta,
          });

          if (!saved) return;
          broadcastToRoom(roomId, { type: 'CHAT_MESSAGE', message: saved });
          await markConnectedMembersDelivered(roomId, session.userId, saved.timestamp);

          const isE2ee = isEncryptedMessagePayload(saved.content, saved.meta);

          // Resolve OG link preview in background without blocking delivery (never inspect E2EE messages)
          if (!isE2ee) {
            resolveAndAttachLinkPreview(roomId, saved).catch(() => {});
          }

          // Notify room members who are currently on another screen/room or offline (DMs / @mentions only)
          const room = await getRoomById(roomId);
          if (room) {
            await notifyOffscreenRoomMembers(
              roomId,
              room.isDirect ? 'Friend chat' : room.name,
              saved,
              session.userId
            );
            dispatchOfflinePushNotifications(room, saved, session.userId).catch(() => {});
          }

          // Run active Moderator bot check in background if enabled in room (only on non-encrypted messages)
          if (
            !isE2ee &&
            room &&
            room.activeBots.includes('MODERATOR' as any) &&
            messageType === 'TEXT'
          ) {
            checkModeration(content)
              .then(async (mod) => {
                if (!mod.safe && mod.reason) {
                  const modMsg = await createMessage({
                    roomId,
                    senderId: 'BOT_MODERATOR',
                    senderName: 'Linda (Mod)',
                    content: mod.reason,
                    type: 'TEXT',
                    isBot: true,
                    botType: 'MODERATOR',
                  });
                  if (modMsg) {
                    broadcastToRoom(roomId, { type: 'CHAT_MESSAGE', message: modMsg });
                  }
                }
              })
              .catch(() => {});
          }
          break;
        }

        case 'MESSAGE_EDIT': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const content = typeof data.content === 'string' ? data.content : '';
          const updated = await editMessage(roomId, messageId, session.userId, content);
          if (updated) {
            broadcastToRoom(roomId, { type: 'MESSAGE_EDIT', message: updated });
          }
          break;
        }

        case 'MESSAGE_DELETE': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const updated = await deleteMessage(roomId, messageId, session.userId);
          if (updated) {
            broadcastToRoom(roomId, { type: 'MESSAGE_DELETE', message: updated });
          }
          break;
        }

        case 'MESSAGE_PIN': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const updated = await togglePinMessage(roomId, messageId, session.userId);
          if (updated) {
            broadcastToRoom(roomId, { type: 'MESSAGE_PIN', message: updated });
          }
          break;
        }

        case 'POLL_VOTE': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const optionId = typeof data.optionId === 'string' ? data.optionId : '';
          const updated = await votePoll(roomId, messageId, session.userId, optionId);
          if (updated) {
            broadcastToRoom(roomId, { type: 'POLL_VOTE', message: updated });
          }
          break;
        }

        case 'TRIVIA_ANSWER': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const optionIndex = typeof data.optionIndex === 'number' ? data.optionIndex : -1;
          const updated = await answerTrivia(
            roomId,
            messageId,
            session.userId,
            session.userName,
            optionIndex
          );
          if (updated) {
            broadcastToRoom(roomId, { type: 'MESSAGE_UPDATED', message: updated });
          }
          break;
        }

        case 'SPLIT_TOGGLE': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const updated = await toggleSplitPayment(roomId, messageId, session.userId, session.userName);
          if (updated) {
            broadcastToRoom(roomId, { type: 'MESSAGE_UPDATED', message: updated });
          }
          break;
        }

        case 'ICEBREAKER_VOTE': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const side = data.side === 'A' || data.side === 'B' ? data.side : null;
          if (!side) return;
          const updated = await voteIcebreaker(roomId, messageId, session.userId, side);
          if (updated) {
            broadcastToRoom(roomId, { type: 'MESSAGE_UPDATED', message: updated });
          }
          break;
        }

        case 'DUEL_MOVE': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const cellIndex = typeof data.cellIndex === 'number' ? data.cellIndex : -1;
          const updated = await playDuelMove(
            roomId,
            messageId,
            session.userId,
            session.userUsername ? `@${session.userUsername}` : session.userName,
            cellIndex
          );
          if (updated) {
            broadcastToRoom(roomId, { type: 'MESSAGE_UPDATED', message: updated });
          }
          break;
        }

        case 'TIMER_ACTION': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const action =
            data.action === 'pause' || data.action === 'resume' || data.action === 'reset'
              ? data.action
              : null;
          if (!action) return;
          const updated = await toggleSharedTimer(roomId, messageId, session.userId, action);
          if (updated) {
            broadcastToRoom(roomId, { type: 'MESSAGE_UPDATED', message: updated });
          }
          break;
        }

        case 'REACTION': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const emoji = typeof data.emoji === 'string' ? data.emoji : '';
          const updated = await toggleReaction(roomId, messageId, session.userId, emoji);
          if (updated) {
            broadcastToRoom(roomId, {
              type: 'REACTION',
              messageId: updated.id,
              reactions: updated.reactions,
            });
          }
          break;
        }

        case 'TYPING_INDICATOR': {
          const roomId = session.roomId;
          if (!roomId) return;
          const isTyping = Boolean(data.isTyping);
          updateRoomTypingState(roomId, session.userId, ws, isTyping, ws);
          break;
        }

        case 'CALL_INVITE': {
          const roomId =
            typeof data.roomId === 'string' && data.roomId.trim()
              ? data.roomId.trim().toUpperCase()
              : session.roomId;
          if (!roomId || !(await isRoomMember(roomId, session.userId))) return;
          const kind: 'audio' | 'video' = data.kind === 'video' ? 'video' : 'audio';
          const callId = typeof data.callId === 'string' ? data.callId.trim().slice(0, 64) : '';
          if (!callId) return;
          const room = await getRoomById(roomId);
          if (!room) return;
          if (room.isDirect) {
            const callBlock = await checkDirectRoomBlockStatus(roomId, session.userId);
            if (callBlock.blockedByMe || callBlock.blockedByPeer) {
              sendJson(ws, {
                type: 'CALL_END',
                callId,
                roomId,
                endedBy: 'system',
                endedByName: callBlock.blockedByMe ? 'Blocked user' : 'Unavailable',
              });
              sendJson(ws, {
                type: 'ERROR',
                error: callBlock.blockedByMe
                  ? 'You blocked this user. Unblock them to start a call.'
                  : 'This call could not be placed.',
              });
              return;
            }
          }
          const memberIds = await getRoomMemberIds(roomId);
          const calleeIds = memberIds.filter((id) => id !== session.userId);
          const displayRoomName = room.isDirect ? session.userName : room.name;

          const existing = activeCalls.get(callId);
          if (existing?.ringTimer) clearTimeout(existing.ringTimer);

          const ringTimer = setTimeout(() => {
            const current = activeCalls.get(callId);
            if (!current || current.answeredUserIds.size > 0) return;
            for (const targetId of [current.callerId, ...current.invitedUserIds]) {
              sendToUser(targetId, {
                type: 'CALL_END',
                callId,
                roomId,
                endedBy: 'system',
                endedByName: 'No answer',
                reason: 'timeout',
              });
            }
            emitFinalizedCallUpdates(callId, { reason: 'timeout' }).catch(() => {});
          }, 38_000);
          ringTimer.unref();

          activeCalls.set(callId, {
            callId,
            roomId,
            roomName: displayRoomName,
            isDirect: Boolean(room.isDirect),
            callerId: session.userId,
            callerName: session.userName,
            callerUsername: session.userUsername,
            kind,
            invitedUserIds: new Set(calleeIds),
            answeredUserIds: new Set(),
            ringTimer,
          });

          createCallLog({
            callId,
            roomId,
            callerId: session.userId,
            kind,
            isDirect: Boolean(room.isDirect),
            calleeIds,
          }).catch(() => {});

          const payload = {
            type: 'CALL_INVITE',
            callId,
            roomId,
            roomName: displayRoomName,
            isDirect: Boolean(room.isDirect),
            kind,
            caller: {
              id: session.userId,
              name: session.userName,
              username: session.userUsername,
              avatarUrl: session.avatarUrl,
            },
          };

          const offlineTargets: string[] = [];
          for (const memberId of calleeIds) {
            sendToUser(memberId, payload);
            if (!hasOpenUserSocket(memberId)) {
              offlineTargets.push(memberId);
            }
          }

          if (offlineTargets.length > 0) {
            const callerLabel = session.userUsername ? `@${session.userUsername}` : session.userName;
            dispatchCallPushNotifications(offlineTargets, {
              title: `Incoming ${kind === 'video' ? 'video' : 'voice'} call`,
              body: `${callerLabel} is calling${room.isDirect ? '' : ` in ${room.name}`}`,
              roomId,
              messageId: `call:invite:${callId}`,
              url: `/?room=${encodeURIComponent(roomId)}`,
            }).catch(() => {});
          }
          break;
        }

        case 'CALL_RESPONSE': {
          const roomId =
            typeof data.roomId === 'string' && data.roomId.trim()
              ? data.roomId.trim().toUpperCase()
              : session.roomId;
          const action =
            data.action === 'accept' || data.action === 'decline' || data.action === 'busy'
              ? data.action
              : null;
          const callId = typeof data.callId === 'string' ? data.callId.trim().slice(0, 64) : '';
          if (!roomId || !action || !callId) return;

          const active = activeCalls.get(callId);
          const isAuthorized =
            (await isRoomMember(roomId, session.userId)) ||
            Boolean(active && active.invitedUserIds.has(session.userId));
          if (!isAuthorized) return;

          const targets = new Set<string>(await getRoomMemberIds(roomId));
          if (active) {
            targets.add(active.callerId);
            active.invitedUserIds.forEach((id) => targets.add(id));
          }

          const payload = {
            type: 'CALL_RESPONSE',
            callId,
            roomId,
            action,
            responder: {
              id: session.userId,
              name: session.userName,
              username: session.userUsername,
            },
          };
          for (const targetId of targets) {
            if (targetId !== session.userId) {
              sendToUser(targetId, payload);
            }
          }

          if (action === 'accept') {
            if (active) {
              active.answeredUserIds.add(session.userId);
              if (active.ringTimer) {
                clearTimeout(active.ringTimer);
                active.ringTimer = null;
              }
            }
            markCallAnswered(callId, session.userId).catch(() => {});
          } else {
            if (active?.isDirect || (active && active.invitedUserIds.size <= 1 && active.answeredUserIds.size === 0)) {
              emitFinalizedCallUpdates(callId, {
                reason: action === 'busy' ? 'busy' : 'declined',
                actorId: session.userId,
              }).catch(() => {});
            } else if (action === 'decline') {
              markCalleeDeclined(callId, session.userId).catch(() => {});
            }
          }
          break;
        }

        case 'CALL_UPGRADE_VIDEO': {
          const callId = typeof data.callId === 'string' ? data.callId.trim().slice(0, 64) : '';
          const roomId =
            typeof data.roomId === 'string' && data.roomId.trim()
              ? data.roomId.trim().toUpperCase()
              : session.roomId;
          if (!callId || !roomId) return;
          const active = activeCalls.get(callId);
          const isAuthorized =
            (await isRoomMember(roomId, session.userId)) ||
            Boolean(
              active &&
                (active.callerId === session.userId || active.invitedUserIds.has(session.userId))
            );
          if (!isAuthorized) return;
          if (active) active.kind = 'video';
          updateCallKind(callId, 'video').catch(() => {});
          const targets = new Set<string>(await getRoomMemberIds(roomId));
          if (active) {
            targets.add(active.callerId);
            active.invitedUserIds.forEach((id) => targets.add(id));
          }
          for (const targetId of targets) {
            if (targetId !== session.userId) {
              sendToUser(targetId, {
                type: 'CALL_UPGRADE_VIDEO',
                callId,
                roomId,
                byUserId: session.userId,
                byName: session.userName,
              });
            }
          }
          break;
        }

        case 'CALL_ADD_PARTICIPANT': {
          const callId = typeof data.callId === 'string' ? data.callId.trim().slice(0, 64) : '';
          const roomId =
            typeof data.roomId === 'string' && data.roomId.trim()
              ? data.roomId.trim().toUpperCase()
              : session.roomId;
          const targetUserId = typeof data.targetUserId === 'string' ? data.targetUserId.trim() : '';
          if (!callId || !roomId || !targetUserId || targetUserId === session.userId) return;

          const active = activeCalls.get(callId);
          const callerAuthorized =
            (await isRoomMember(roomId, session.userId)) ||
            Boolean(
              active &&
                (active.callerId === session.userId || active.invitedUserIds.has(session.userId))
            );
          if (!callerAuthorized) return;

          const [targetInRoom, isFriend, targetUser] = await Promise.all([
            isRoomMember(roomId, targetUserId),
            areUsersFriends(session.userId, targetUserId),
            getUserSummaryById(targetUserId),
          ]);
          if (!targetUser || (!targetInRoom && !isFriend)) return;

          if (active) {
            active.invitedUserIds.add(targetUserId);
            active.isDirect = false;
          }
          await addCallLogParticipant(callId, targetUserId);

          const invitePayload = {
            type: 'CALL_INVITE',
            callId,
            roomId,
            roomName: active?.roomName || session.userName,
            isDirect: false,
            isThirdPartyInvite: !targetInRoom,
            kind: active?.kind || 'audio',
            caller: {
              id: session.userId,
              name: session.userName,
              username: session.userUsername,
              avatarUrl: session.avatarUrl,
            },
          };
          sendToUser(targetUserId, invitePayload);
          if (!hasOpenUserSocket(targetUserId)) {
            const callerLabel = session.userUsername ? `@${session.userUsername}` : session.userName;
            dispatchCallPushNotifications([targetUserId], {
              title: `Incoming ${invitePayload.kind === 'video' ? 'video' : 'voice'} call`,
              body: `${callerLabel} invited you to join a call`,
              roomId,
              messageId: `call:invite:${callId}`,
              url: `/?tab=calls`,
            }).catch(() => {});
          }
          sendToUser(session.userId, {
            type: 'CALL_PARTICIPANT_INVITED',
            callId,
            targetUser,
          });
          break;
        }

        case 'CALL_END': {
          const roomId =
            typeof data.roomId === 'string' && data.roomId.trim()
              ? data.roomId.trim().toUpperCase()
              : session.roomId;
          const callId = typeof data.callId === 'string' ? data.callId.trim().slice(0, 64) : '';
          if (!roomId || !callId) return;
          const active = activeCalls.get(callId);
          const isAuthorized =
            (await isRoomMember(roomId, session.userId)) ||
            Boolean(
              active &&
                (active.callerId === session.userId || active.invitedUserIds.has(session.userId))
            );
          if (!isAuthorized) return;

          const targets = new Set<string>(await getRoomMemberIds(roomId));
          if (active) {
            targets.add(active.callerId);
            active.invitedUserIds.forEach((id) => targets.add(id));
          }

          const payload = {
            type: 'CALL_END',
            callId,
            roomId,
            endedBy: session.userId,
            endedByName: session.userName,
          };
          for (const targetId of targets) {
            if (targetId !== session.userId) {
              sendToUser(targetId, payload);
            }
          }

          emitFinalizedCallUpdates(callId, { reason: 'ended', actorId: session.userId }).catch(
            () => {}
          );
          break;
        }
      }
    } catch (err) {
      console.error('WebSocket handler error:', err);
      sendJson(ws, { type: 'ERROR', error: 'Request failed' });
    }
  });

  ws.on('close', () => {
    aliveSockets.delete(ws);
    const session = socketSessions.get(ws);
    if (session) {
      const uSet = userSockets.get(session.userId);
      if (uSet) {
        uSet.delete(ws);
        if (uSet.size === 0) userSockets.delete(session.userId);
      }
      if (!hasOpenUserSocket(session.userId)) {
        const now = Date.now();
        updateUserLastSeen(session.userId, now).catch(() => {});
        notifyUserPresenceChange(session.userId, false, now);
        for (const [cId, active] of activeCalls.entries()) {
          if (active.callerId === session.userId && active.answeredUserIds.size === 0) {
            for (const targetId of active.invitedUserIds) {
              sendToUser(targetId, {
                type: 'CALL_END',
                callId: cId,
                roomId: active.roomId,
                endedBy: session.userId,
                endedByName: session.userName,
              });
            }
            emitFinalizedCallUpdates(cId, { reason: 'ended', actorId: session.userId }).catch(() => {});
          }
        }
      }
    }
    detachSocketFromRoom(ws);
    socketSessions.delete(ws);
  });
});

async function startServer() {
  await initDb();
  await seedInitialSuperAdmin().catch((err) => {
    console.error('Admin seed check failed:', err);
  });
  await seedInitialThemes().catch((err) => {
    console.error('Curated themes seed check failed:', err);
  });
  await purgeExpiredSessions().catch(() => {});
  await purgeExpiredPasswordResetOtps().catch(() => {});

  app.use('/api', (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('API error:', err);
    if (res.headersSent) return;
    res.status(err?.status || 500).json({ error: 'Internal server error' });
  });

  app.use(
    '/assets/aistudio',
    express.static(path.resolve(process.cwd(), 'public', 'assets', 'aistudio'), {
      maxAge: '7d',
      acceptRanges: true,
    })
  );

  if (!IS_PROD) {
    if (!process.env.CHEZADM_DEV_BUILD_ID) {
      process.env.CHEZADM_DEV_BUILD_ID = DEV_BUILD_ID;
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const baseName = path.basename(filePath);
          if (
            filePath.endsWith('.html') ||
            baseName === 'sw.js' ||
            baseName === 'registerSW.js' ||
            filePath.endsWith('.webmanifest') ||
            baseName === 'build-info.json'
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );

    app.use((req, res, next) => {
      if (
        req.path.startsWith('/api/') ||
        req.path.startsWith('/auth/') ||
        req.path.startsWith('/ws')
      ) {
        next();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Not built');
      }
    });
  }

  server.keepAliveTimeout = 120000;
  server.headersTimeout = 120000;

  const wsHeartbeatSweep = setInterval(() => {
    for (const client of wss.clients) {
      if (!aliveSockets.has(client)) {
        try {
          client.terminate();
        } catch {
          // ignore
        }
        continue;
      }
      aliveSockets.delete(client);
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.ping();
        } catch {
          // ignore
        }
      }
    }
  }, 15000);
  wsHeartbeatSweep.unref();

  const expirySweep = setInterval(() => {
    purgeExpiredSessions().catch(() => {});
    purgeExpiredPasswordResetOtps().catch(() => {});
    purgeExpiredMoments().catch((err) => {
      console.error('Moment expiry sweep failed:', err);
    });
    purgeExpiredViewOnceMedia().catch((err) => {
      console.error('View-once media expiry sweep failed:', err);
    });

    purgeExpiredMessages()
      .then((removed) => {
        if (removed.length === 0) return;
        const byRoom = new Map<string, string[]>();
        for (const item of removed) {
          const list = byRoom.get(item.roomId) || [];
          list.push(item.id);
          byRoom.set(item.roomId, list);
        }
        for (const [roomId, messageIds] of byRoom.entries()) {
          broadcastToRoom(roomId, { type: 'MESSAGES_EXPIRED', roomId, messageIds });
        }
      })
      .catch(() => {});

    listActiveBroadcastTracking()
      .then(async (activeBroadcasts) => {
        if (activeBroadcasts.length === 0) return;
        const now = Date.now();
        let anyDropped = false;
        for (const item of activeBroadcasts) {
          if (getRoomOnlineCount(item.id) > 0) {
            if (item.broadcastEmptySince !== null) {
              await setBroadcastEmptySince(item.id, null);
            }
            continue;
          }
          if (item.broadcastEmptySince === null) {
            await setBroadcastEmptySince(item.id, now, true);
            continue;
          }
          if (now - item.broadcastEmptySince >= BROADCAST_EMPTY_TTL_MS) {
            const droppedRoom = await dropEmptyBroadcast(item.id);
            if (droppedRoom) {
              anyDropped = true;
              const enriched = enrichRoomWithPresence(droppedRoom);
              broadcastToRoom(item.id, { type: 'ROOM_UPDATED', room: enriched });
              const memberIds = await getRoomMemberIds(item.id);
              for (const memberId of memberIds) {
                sendToUser(memberId, { type: 'ROOM_UPDATED', room: enriched });
              }
            }
          }
        }
        if (anyDropped) {
          broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
        }
      })
      .catch(() => {});
  }, 15000);
  expirySweep.unref();

  const scheduledMessageSweep = setInterval(() => {
    deliverScheduledMessages().catch((err) => {
      console.error('Scheduled message delivery sweep failed:', err);
    });
    processDueScheduledAnnouncements().catch((err) => {
      console.error('Scheduled announcement sweep failed:', err);
    });
  }, 5000);
  scheduledMessageSweep.unref();
  deliverScheduledMessages().catch((err) => {
    console.error('Initial scheduled message delivery sweep failed:', err);
  });

  const storageLabel = isPostgresMode() ? 'PostgreSQL' : 'SQLite';
  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `ChezaDM Express + WebSocket server running on port ${PORT} [${IS_PROD ? 'production' : 'development'} | ${storageLabel}]`
    );
  });
}

registerPaystackLiveNotifier({
  onPurchaseSettled: notifyAndBroadcastPurchaseSettled,
  onTipSettled: notifyAndBroadcastTipSettled,
  onWalletUpdated: (userId, wallet, event) => {
    sendToUser(userId, { type: 'WALLET_UPDATED', wallet, event });
  },
});

registerOpsRuntimeNotifier({
  sendWarningToUser: (userId, payload) => {
    sendToUser(userId, { type: 'MODERATION_WARNING', ...payload });
  },
  broadcastBannerUpdate: () => {
    broadcastToAllAuthenticated({ type: 'ANNOUNCEMENTS_UPDATED' });
  },
});

registerAdminRuntimeHooks({
  getRoomOnlineCount,
  getOnlineRoomIds: () => Array.from(roomSockets.keys()).filter((id) => getRoomOnlineCount(id) > 0),
  disconnectUserSockets: (userId: string) => {
    const sockets = userSockets.get(userId);
    if (!sockets) return;
    for (const ws of Array.from(sockets)) {
      try {
        ws.close(4001, 'Session ended by administrator');
      } catch {
        // ignore socket close failure
      }
    }
  },
  evictUserFromRoom: (roomId: string, userId: string) => {
    const sockets = userSockets.get(userId);
    if (!sockets) return;
    for (const ws of Array.from(sockets)) {
      const session = socketSessions.get(ws);
      if (session?.roomId === roomId) {
        detachSocketFromRoom(ws);
      }
    }
  },
  closeRoomSockets: (roomId: string) => {
    const sockets = roomSockets.get(roomId);
    if (!sockets) return;
    for (const ws of Array.from(sockets)) {
      detachSocketFromRoom(ws);
    }
  },
});

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
