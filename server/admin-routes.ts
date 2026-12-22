import crypto from 'node:crypto';
import express from 'express';
import { createTrustAdminRouter } from './trust-routes.ts';
import { extractTurnstileToken, verifyTurnstileToken } from './turnstile.ts';
import {
  ADMIN_ROLES,
  ROLE_PERMISSIONS,
  applyAdminSecurityHeaders,
  checkLoginBucketLimit,
  clearAdminCookies,
  computeProgressiveLockoutMs,
  consumeAdminOnboardingChallenge,
  createAdminOnboardingChallenge,
  decryptAdminTotpSecret,
  encryptAdminTotpSecret,
  ensureCsrfCookie,
  getAdminOnboardingChallenge,
  getClientIp,
  getRequestId,
  hasPermission,
  isAdmin2faRequired,
  isAdminRole,
  isNativeClientRequest,
  isReservedUsername,
  maskEmailForAudit,
  parseAllCookieValuesByName,
  parseCookieValueByName,
  recordAuditLog,
  requireAdminSession,
  requirePermission,
  requireRecentPasswordAuth,
  setAdminSessionCookies,
  updateAdminOnboardingStep,
  validateAdminPasswordPolicy,
  SESSION_COOKIE_NAME,
  type AdminAuthenticatedRequest,
  type AdminRole,
} from './admin.ts';
import {
  anonymizeAdminUser,
  archiveAdminRoom,
  buildAuditWhereClause,
  exportAdminAuditCsv,
  forceLogoutAdminUser,
  getAdminDashboardMetrics,
  getAdminReportAttachedMessage,
  getAdminRoomDetail,
  getAdminUserDetail,
  isRoomArchived,
  listAdminRooms,
  listAdminUsers,
  removeAdminRoomMember,
  resolveJoinTargetByCode,
  revealAdminUserPii,
  rotateAdminRoomJoinCode,
  updateAdminUserStatus,
} from './admin-phase2.ts';
import {
  clearFailedLoginsAndStampAuth,
  completeAdminPasswordChange,
  createAdminTriggeredPasswordResetOtp,
  createTypedSessionForUserId,
  createWalletWithdrawalHold,
  enableUserTotp,
  generateUniqueUserId,
  getDefaultExecutor,
  getPasskeyById,
  getUserByToken,
  getUserSecurityRow,
  getUserWallet,
  getUserWithLinkedProviders,
  getWalletPayoutRow,
  hashPassword,
  listUserPasskeys,
  listWalletTransactions,
  mapUserRow,
  markSessionClientType,
  normalizeUsername,
  recordFailedLoginForUser,
  replaceUserTotpBackupCodes,
  resolveLoginUserRow,
  revokeAllSessionsForUser,
  setPendingTotpSecret,
  updateUserLastAuthAt,
  updateUserTotpLastStep,
  updateWalletPayoutSettings,
  verifyPassword,
  withTransaction,
} from './db.ts';
import {
  approveAdminPayout,
  exportAdminRevenueCsv,
  getAdminRevenueReport,
  getAdminTransactionDetail,
  getPaymentSettings,
  isPaystackTransfersEnabled,
  listAdminPayoutQueue,
  listAdminTransactions,
  listAdminWebhookEvents,
  markPayoutForApprovalQueue,
  refundAdminTransaction,
  rejectAdminPayout,
  reprocessStoredWebhookEvent,
  runPaystackReconciliation,
  updatePaymentSettings,
} from './admin-payments.ts';
import { createPaystackTransferRecipient, isPaystackConfigured } from './paystack.ts';
import {
  archiveAdminAnnouncement,
  checkAndRecordBotUsage,
  createOrScheduleAnnouncement,
  createUnifiedReport,
  endActiveLiveKitRoom,
  getAdminPushStats,
  getEffectiveAppVersion,
  getPlatformFlags,
  listActiveLiveKitRooms,
  listActivePublicAnnouncements,
  listAdminAnnouncements,
  listAdminBotsWithStats,
  listAdminRecentCallLogs,
  listAdminReports,
  listBotPromptVersions,
  previewAnnouncementAudience,
  pruneInvalidPushSubscriptions,
  rollbackAdminBotPrompt,
  saveUploadedAppRelease,
  updateAdminBotConfig,
  updateAdminReportReview,
  updateAppVersionConfig,
  updatePlatformFlags,
  MAX_APK_UPLOAD_BYTES,
  type AnnouncementSegment,
  type AnnouncementSeverity,
  type ReportOutcomeAction,
  type ReportQueueStatus,
  type ReportTargetType,
} from './admin-ops.ts';
import { getAdminSystemStatus } from './admin-system.ts';
import {
  MAX_RESTORE_UPLOAD_BYTES,
  createDatabaseBackup,
  deleteStoredBackup,
  exportDatabaseSnapshotStream,
  exportTableAsCsv,
  getDatabaseOpsOverview,
  getStoredBackupFile,
  restoreDatabaseFromBuffer,
  runDatabaseMaintenance,
  verifyStoredBackup,
  type BackupMode,
  type MaintenanceAction,
  type RestoreMode,
} from './admin-db-ops.ts';
import type { WalletPayoutMethod } from '../types.ts';
import { isEmailDeliveryConfigured, sendPasswordResetOtpEmail } from './email.ts';
import {
  createAdminTheme,
  duplicateAdminTheme,
  getAdminThemeDetail,
  getClientThemesState,
  grantThemeToUser,
  listAdminThemes,
  listPublicActiveThemes,
  listThemeEntitlements,
  listUserThemeEntitlements,
  reorderAdminThemes,
  revokeThemeFromUser,
  rollbackAdminThemeVersion,
  selectClientTheme,
  updateAdminTheme,
  updateAdminThemeStatus,
} from './admin-themes.ts';
import {
  buildOtpAuthUri,
  consumeBackupCode,
  consumeOAuthHandoffTicket,
  consumeTwoFactorChallenge,
  createTwoFactorChallenge,
  generateBackupCodes,
  generateQrDataUrl,
  generateTotpSecret,
  peekTwoFactorChallenge,
  verifyTotpCode,
} from './securityAuth.ts';
import { LATEST_CHANGELOG_ID } from '../changelog.ts';
import type { UserStatus } from '../types.ts';

const VALID_TEAM_ROLES: ReadonlySet<string> = new Set([...ADMIN_ROLES, 'user']);
const VALID_STATUSES: ReadonlySet<string> = new Set(['active', 'suspended', 'banned']);

const SORTABLE_TEAM_COLUMNS: Record<string, string> = {
  createdAt: 'created_at',
  username: 'username_lower',
  name: 'name',
  role: 'role',
  status: 'status',
  lastSeen: 'last_seen',
};

function generateTemporaryPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const bytes = crypto.randomBytes(16);
  let out = '';
  for (let i = 0; i < 16; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function setStandardSessionCookie(res: express.Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

// =========================================================================
// /api/admin/* Router
// =========================================================================

const router = express.Router();

router.use((req, res, next) => {
  applyAdminSecurityHeaders(res, req);
  next();
});

router.get('/me', requireAdminSession(), (req: AdminAuthenticatedRequest, res) => {
  const ctx = req.adminAuth!;
  const csrfToken = ensureCsrfCookie(req, res);
  res.json({
    user: ctx.record.user,
    role: ctx.role,
    status: ctx.status,
    permissions: ROLE_PERMISSIONS[ctx.role] || [],
    lastAuthAt: ctx.lastAuthAt,
    csrfToken,
  });
});

router.post('/reauth', requireAdminSession(), async (req: AdminAuthenticatedRequest, res, next) => {
  try {
    const ctx = req.adminAuth!;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({ error: 'Password is required.' });
      return;
    }

    const exec = getDefaultExecutor();
    const row = await exec.get<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = ?',
      [ctx.record.user.id]
    );
    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Incorrect password.' });
      return;
    }

    const now = Date.now();
    await updateUserLastAuthAt(ctx.record.user.id, now);
    await recordAuditLog({
      actorId: ctx.record.user.id,
      actorUsername: ctx.record.user.username || ctx.record.user.id,
      action: 'admin.reauth',
      targetType: 'user',
      targetId: ctx.record.user.id,
      ip: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      requestId: getRequestId(req),
    });

    res.json({ ok: true, lastAuthAt: now });
  } catch (err) {
    next(err);
  }
});

router.get('/team', requirePermission('admins:manage'), async (req: AdminAuthenticatedRequest, res, next) => {
  try {
    const exec = getDefaultExecutor();
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const roleFilter = typeof req.query.role === 'string' ? req.query.role.trim() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const sortByKey = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'createdAt';
    const sortCol = SORTABLE_TEAM_COLUMNS[sortByKey] || 'created_at';
    const sortDir = String(req.query.sortDir || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(5, Number.parseInt(String(req.query.pageSize || '20'), 10) || 20));
    const offset = (page - 1) * pageSize;

    const whereParts: string[] = ["role != 'user'"];
    const params: unknown[] = [];

    if (roleFilter && ADMIN_ROLES.includes(roleFilter as AdminRole)) {
      whereParts.push('role = ?');
      params.push(roleFilter);
    }
    if (statusFilter && VALID_STATUSES.has(statusFilter)) {
      whereParts.push('status = ?');
      params.push(statusFilter);
    }
    if (q) {
      whereParts.push('(LOWER(name) LIKE ? OR LOWER(COALESCE(username, \'\')) LIKE ? OR LOWER(email) LIKE ? OR LOWER(id) LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }

    const whereSql = whereParts.join(' AND ');
    const countRow = await exec.get<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM users WHERE ${whereSql}`,
      params
    );
    const total = Number(countRow?.cnt || 0);

    const rows = await exec.all<any>(
      `SELECT id, name, username, email, role, status, must_change_password,
              totp_enabled, last_seen, last_auth_at, created_at, updated_at
       FROM users
       WHERE ${whereSql}
       ORDER BY ${sortCol} ${sortDir}, id ASC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    const items = rows.map((row) => ({
      id: String(row.id),
      name: String(row.name || ''),
      username: row.username ? String(row.username) : '',
      email: row.email ? String(row.email) : '',
      role: String(row.role || 'user') as AdminRole,
      status: String(row.status || 'active') as UserStatus,
      mustChangePassword: Boolean(row.must_change_password),
      totpEnabled: Boolean(row.totp_enabled),
      lastSeen: Number(row.last_seen || 0),
      lastAuthAt: Number(row.last_auth_at || 0),
      createdAt: Number(row.created_at || 0),
      updatedAt: Number(row.updated_at || 0),
    }));

    res.json({ items, total, page, pageSize });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/team',
  requirePermission('admins:manage'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const rawUsername = typeof req.body?.username === 'string' ? req.body.username : '';
      const rawName = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 40) : '';
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 120) : '';
      const role = typeof req.body?.role === 'string' ? req.body.role.trim() : '';
      const customPassword = typeof req.body?.tempPassword === 'string' ? req.body.tempPassword : '';

      if (!ADMIN_ROLES.includes(role as AdminRole)) {
        res.status(400).json({ error: 'Select a valid staff role.' });
        return;
      }

      const normalized = normalizeUsername(rawUsername);
      if (!normalized) {
        res.status(400).json({ error: 'Username must be 3–24 characters using letters, numbers, ., _, or -.' });
        return;
      }
      if (isReservedUsername(normalized.display)) {
        res.status(400).json({ error: 'That username is reserved and cannot be assigned.' });
        return;
      }
      if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        res.status(400).json({ error: 'Enter a valid email address.' });
        return;
      }

      const tempPassword = customPassword || generateTemporaryPassword();
      const pwCheck = validateAdminPasswordPolicy(tempPassword, normalized.display);
      if ('error' in pwCheck) {
        res.status(400).json({ error: pwCheck.error });
        return;
      }

      const created = await withTransaction(async (tx) => {
        const exists = await tx.get('SELECT id FROM users WHERE username_lower = ?', [normalized.lower]);
        if (exists) {
          return { conflict: 'Username is already taken.' as const };
        }
        if (rawEmail) {
          const emailExists = await tx.get(
            'SELECT id FROM users WHERE LOWER(TRIM(email)) = ? AND is_anonymous = 0',
            [rawEmail.toLowerCase()]
          );
          if (emailExists) {
            return { conflict: 'Email is already linked to an account.' as const };
          }
        }

        const id = await generateUniqueUserId(tx);
        const now = Date.now();
        const passwordHash = hashPassword(tempPassword);
        const placeholderTokenHash = `staff_${id}_${crypto.randomBytes(6).toString('hex')}`;
        const avatarUrl = `/api/avatars/dicebear/${encodeURIComponent(normalized.lower)}.svg`;
        const displayName = rawName || normalized.display;

        await tx.run(
          `INSERT INTO users (
             id, name, username, username_lower, email, phone, location, bio, vibe,
             password_hash, is_anonymous, avatar_url, theme, chat_bg, seen_changelog_id,
             token_hash, role, status, must_change_password, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, '', '', '', '', ?, 0, ?, 'dark', '', ?, ?, ?, 'active', 1, ?, ?)`,
          [
            id,
            displayName,
            normalized.display,
            normalized.lower,
            rawEmail,
            passwordHash,
            avatarUrl,
            LATEST_CHANGELOG_ID,
            placeholderTokenHash,
            role,
            now,
            now,
          ]
        );

        const row = await tx.get(
          'SELECT id, name, username, email, role, status, must_change_password, totp_enabled, last_seen, last_auth_at, created_at, updated_at FROM users WHERE id = ?',
          [id]
        );
        return { row };
      });

      if ('conflict' in created) {
        res.status(409).json({ error: created.conflict });
        return;
      }

      const item = {
        id: String(created.row.id),
        name: String(created.row.name || ''),
        username: String(created.row.username || ''),
        email: String(created.row.email || ''),
        role: String(created.row.role) as AdminRole,
        status: String(created.row.status) as UserStatus,
        mustChangePassword: Boolean(created.row.must_change_password),
        totpEnabled: Boolean(created.row.totp_enabled),
        lastSeen: Number(created.row.last_seen || 0),
        lastAuthAt: Number(created.row.last_auth_at || 0),
        createdAt: Number(created.row.created_at || 0),
        updatedAt: Number(created.row.updated_at || 0),
      };

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'team.create',
        targetType: 'user',
        targetId: item.id,
        after: { id: item.id, username: item.username, role: item.role, status: item.status, mustChangePassword: true },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.status(201).json({ item, tempPassword });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/team/:userId/role',
  requirePermission('admins:manage'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const targetId = String(req.params.userId || '').trim();
      const nextRole = typeof req.body?.role === 'string' ? req.body.role.trim() : '';

      if (!VALID_TEAM_ROLES.has(nextRole)) {
        res.status(400).json({ error: 'Invalid role.' });
        return;
      }

      const exec = getDefaultExecutor();
      const target = await exec.get<{ id: string; username: string | null; role: string }>(
        'SELECT id, username, role FROM users WHERE id = ?',
        [targetId]
      );
      if (!target) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      if (target.role === 'super_admin' && nextRole !== 'super_admin') {
        const superCount = await exec.get<{ cnt: number | string }>(
          "SELECT COUNT(*) AS cnt FROM users WHERE role = 'super_admin' AND status = 'active'"
        );
        if (Number(superCount?.cnt || 0) <= 1) {
          res.status(400).json({ error: 'Cannot remove the last active super_admin.' });
          return;
        }
        if (target.id === ctx.record.user.id) {
          res.status(400).json({ error: 'You cannot demote your own super_admin account.' });
          return;
        }
      }

      await exec.run('UPDATE users SET role = ?, updated_at = ? WHERE id = ?', [
        nextRole,
        Date.now(),
        targetId,
      ]);

      if (nextRole === 'user') {
        await revokeAllSessionsForUser(targetId);
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'team.role_update',
        targetType: 'user',
        targetId,
        before: { role: target.role },
        after: { role: nextRole },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ ok: true, id: targetId, role: nextRole });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/team/:userId/status',
  requirePermission('admins:manage'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const targetId = String(req.params.userId || '').trim();
      const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : '';

      if (!VALID_STATUSES.has(nextStatus)) {
        res.status(400).json({ error: 'Invalid status.' });
        return;
      }
      if (targetId === ctx.record.user.id && nextStatus !== 'active') {
        res.status(400).json({ error: 'You cannot disable your own active account.' });
        return;
      }

      const exec = getDefaultExecutor();
      const target = await exec.get<{ id: string; username: string | null; role: string; status: string }>(
        'SELECT id, username, role, status FROM users WHERE id = ?',
        [targetId]
      );
      if (!target) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      if (target.role === 'super_admin' && nextStatus !== 'active') {
        const superCount = await exec.get<{ cnt: number | string }>(
          "SELECT COUNT(*) AS cnt FROM users WHERE role = 'super_admin' AND status = 'active'"
        );
        if (Number(superCount?.cnt || 0) <= 1) {
          res.status(400).json({ error: 'Cannot disable the last active super_admin.' });
          return;
        }
      }

      await exec.run('UPDATE users SET status = ?, updated_at = ? WHERE id = ?', [
        nextStatus,
        Date.now(),
        targetId,
      ]);

      if (nextStatus !== 'active') {
        await revokeAllSessionsForUser(targetId);
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'team.status_update',
        targetType: 'user',
        targetId,
        before: { status: target.status },
        after: { status: nextStatus },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ ok: true, id: targetId, status: nextStatus });
    } catch (err) {
      next(err);
    }
  }
);

// =========================================================================
// Phase 2: Dashboard, Users, Rooms, Report Message View, Audit Export
// =========================================================================

router.get('/dashboard', requirePermission('users:read'), async (req: AdminAuthenticatedRequest, res, next) => {
  try {
    const ctx = req.adminAuth!;
    const daysRaw = Number.parseInt(String(req.query.days || '14'), 10);
    const days = Number.isFinite(daysRaw) ? daysRaw : 14;
    const from = typeof req.query.from === 'string' ? req.query.from.trim() : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : undefined;
    const includeRevenue = hasPermission(ctx.role, 'payments:read');
    const includeAudit = hasPermission(ctx.role, 'audit:read');
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

    const metrics = await getAdminDashboardMetrics({
      days,
      from,
      to,
      includeRevenue,
      includeAudit,
      forceRefresh,
    });
    res.json(metrics);
  } catch (err) {
    next(err);
  }
});

router.get('/users', requirePermission('users:read'), async (req: AdminAuthenticatedRequest, res, next) => {
  try {
    const result = await listAdminUsers({
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      role: typeof req.query.role === 'string' ? req.query.role : undefined,
      createdFrom: typeof req.query.createdFrom === 'string' ? req.query.createdFrom : undefined,
      createdTo: typeof req.query.createdTo === 'string' ? req.query.createdTo : undefined,
      sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined,
      sortDir: typeof req.query.sortDir === 'string' ? req.query.sortDir : undefined,
      page: Number.parseInt(String(req.query.page || '1'), 10) || 1,
      pageSize: Number.parseInt(String(req.query.pageSize || '20'), 10) || 20,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/users/:userId', requirePermission('users:read'), async (req: AdminAuthenticatedRequest, res, next) => {
  try {
    const userId = String(req.params.userId || '').trim();
    const detail = await getAdminUserDetail(userId);
    if (!detail) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/users/:userId/reveal-pii',
  requirePermission('users:read'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const targetId = String(req.params.userId || '').trim();
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : '';
      const pii = await revealAdminUserPii(targetId);
      if (!pii) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'user.pii_reveal',
        targetType: 'user',
        targetId,
        after: { fields: ['email', 'phone'], reason: reason || 'Support verification' },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json(pii);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/users/:userId/status',
  requirePermission('users:suspend'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const targetId = String(req.params.userId || '').trim();
      const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';

      if (!VALID_STATUSES.has(nextStatus)) {
        res.status(400).json({ error: 'Invalid user status.' });
        return;
      }

      const result = await updateAdminUserStatus({
        targetUserId: targetId,
        nextStatus: nextStatus as UserStatus,
        actorId: ctx.record.user.id,
        actorRole: ctx.role,
      });
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'user.status_update',
        targetType: 'user',
        targetId,
        before: { status: result.previousStatus },
        after: { status: result.nextStatus, ...(reason ? { reason } : {}) },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ ok: true, id: targetId, status: result.nextStatus });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/users/:userId/force-logout',
  requirePermission('users:reset'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const targetId = String(req.params.userId || '').trim();
      const ok = await forceLogoutAdminUser(targetId);
      if (!ok) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'user.force_logout',
        targetType: 'user',
        targetId,
        after: { sessionsRevoked: true },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/users/:userId/password-reset',
  requirePermission('users:reset'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const targetId = String(req.params.userId || '').trim();
      if (!isEmailDeliveryConfigured()) {
        res.status(503).json({
          error: 'Email delivery is not configured yet (set RESEND_API_KEY or SMTP settings).',
          code: 'EMAIL_NOT_CONFIGURED',
        });
        return;
      }

      const otpResult = await createAdminTriggeredPasswordResetOtp(targetId);
      if ('error' in otpResult) {
        const status =
          otpResult.code === 'NOT_FOUND' ? 404 : otpResult.code === 'STAFF_FORBIDDEN' ? 403 : 400;
        res.status(status).json({ error: otpResult.error });
        return;
      }

      const configuredOrigin = (process.env.APP_URL || process.env.PUBLIC_URL || '').trim();
      const host = req.get('host');
      const fallbackOrigin = host ? `${req.protocol}://${host}` : 'https://chezadm.app';
      await sendPasswordResetOtpEmail({
        toEmail: otpResult.email,
        recipientName: otpResult.recipientName,
        username: otpResult.username,
        otp: otpResult.otp,
        expiresInMinutes: otpResult.expiresInMinutes,
        appUrl: configuredOrigin || fallbackOrigin,
      });

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'user.password_reset_sent',
        targetType: 'user',
        targetId,
        after: { email: maskEmailForAudit(otpResult.email) },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({
        ok: true,
        sentToMasked: maskEmailForAudit(otpResult.email),
        expiresInMinutes: otpResult.expiresInMinutes,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/users/:userId/anonymize',
  requirePermission('users:delete'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const targetId = String(req.params.userId || '').trim();
      const confirmPhrase =
        typeof req.body?.confirmPhrase === 'string' ? req.body.confirmPhrase : '';
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';

      const result = await anonymizeAdminUser({
        targetUserId: targetId,
        actorId: ctx.record.user.id,
        confirmPhrase,
      });
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'user.anonymize',
        targetType: 'user',
        targetId,
        after: { piiErased: true, ...(reason ? { reason } : {}) },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ ok: true, id: targetId });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/reports/:reportId/message',
  requirePermission('reports:review'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const reportId = String(req.params.reportId || '').trim();
      const result = await getAdminReportAttachedMessage(reportId);
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'report.message_view',
        targetType: 'report',
        targetId: reportId,
        after: {
          reportedId: result.reportedId,
          roomId: result.roomId,
          messageId: result.messageId,
        },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/rooms', requirePermission('rooms:manage'), async (req: AdminAuthenticatedRequest, res, next) => {
  try {
    const result = await listAdminRooms({
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      type: typeof req.query.type === 'string' ? req.query.type : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined,
      sortDir: typeof req.query.sortDir === 'string' ? req.query.sortDir : undefined,
      page: Number.parseInt(String(req.query.page || '1'), 10) || 1,
      pageSize: Number.parseInt(String(req.query.pageSize || '20'), 10) || 20,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/rooms/:roomId', requirePermission('rooms:manage'), async (req: AdminAuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const detail = await getAdminRoomDetail(roomId);
    if (!detail) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/rooms/:roomId/archive',
  requirePermission('rooms:manage'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const roomId = String(req.params.roomId || '').trim().toUpperCase();
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
      const result = await archiveAdminRoom(roomId);
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'room.archive',
        targetType: 'room',
        targetId: result.roomId,
        before: { isArchived: result.wasArchived },
        after: { isArchived: true, archivedAt: result.archivedAt, ...(reason ? { reason } : {}) },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ ok: true, id: result.roomId, isArchived: true, archivedAt: result.archivedAt });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/rooms/:roomId/rotate-code',
  requirePermission('rooms:manage'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const roomId = String(req.params.roomId || '').trim().toUpperCase();
      const result = await rotateAdminRoomJoinCode(roomId);
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'room.rotate_code',
        targetType: 'room',
        targetId: result.roomId,
        before: { joinCode: result.previousJoinCode },
        after: { joinCode: result.joinCode },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ ok: true, id: result.roomId, joinCode: result.joinCode });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/rooms/:roomId/members/:userId',
  requirePermission('rooms:manage'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const roomId = String(req.params.roomId || '').trim().toUpperCase();
      const targetUserId = String(req.params.userId || '').trim();
      const result = await removeAdminRoomMember(roomId, targetUserId);
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'room.remove_member',
        targetType: 'room',
        targetId: result.roomId,
        after: { removedUserId: targetUserId },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ ok: true, roomId: result.roomId, userId: targetUserId });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/audit/export', requirePermission('audit:read'), async (req: AdminAuthenticatedRequest, res, next) => {
  try {
    const ctx = req.adminAuth!;
    const filters = {
      actor: typeof req.query.actor === 'string' ? req.query.actor : undefined,
      action: typeof req.query.action === 'string' ? req.query.action : undefined,
      target: typeof req.query.target === 'string' ? req.query.target : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
      dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
    };

    const csv = await exportAdminAuditCsv(filters);

    await recordAuditLog({
      actorId: ctx.record.user.id,
      actorUsername: ctx.record.user.username || ctx.record.user.id,
      action: 'audit.export',
      targetType: 'audit',
      targetId: 'csv',
      after: { filters },
      ip: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      requestId: getRequestId(req),
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="chezadm-audit-log.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

router.get('/audit', requirePermission('audit:read'), async (req: AdminAuthenticatedRequest, res, next) => {
  try {
    const exec = getDefaultExecutor();
    const { whereSql, params } = buildAuditWhereClause({
      actor: typeof req.query.actor === 'string' ? req.query.actor : undefined,
      action: typeof req.query.action === 'string' ? req.query.action : undefined,
      target: typeof req.query.target === 'string' ? req.query.target : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
      dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
    });
    const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(5, Number.parseInt(String(req.query.pageSize || '25'), 10) || 25));
    const offset = (page - 1) * pageSize;

    const countRow = await exec.get<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM admin_audit_log WHERE ${whereSql}`,
      params
    );
    const total = Number(countRow?.cnt || 0);

    const rows = await exec.all<any>(
      `SELECT id, at, actor_id, actor_username, action, target_type, target_id,
              before_json, after_json, ip, user_agent, request_id
       FROM admin_audit_log
       WHERE ${whereSql}
       ORDER BY at DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    const items = rows.map((row) => ({
      id: String(row.id),
      at: Number(row.at || 0),
      actorId: String(row.actor_id || ''),
      actorUsername: String(row.actor_username || ''),
      action: String(row.action || ''),
      targetType: String(row.target_type || ''),
      targetId: String(row.target_id || ''),
      beforeJson: row.before_json ? String(row.before_json) : null,
      afterJson: row.after_json ? String(row.after_json) : null,
      ip: String(row.ip || ''),
      userAgent: String(row.user_agent || ''),
      requestId: String(row.request_id || ''),
    }));

    res.json({ items, total, page, pageSize });
  } catch (err) {
    next(err);
  }
});

// =========================================================================
// Phase 3: Themes (Premium Chat Bubbles & Entitlements)
// =========================================================================

router.get('/themes', requirePermission('themes:read'), async (req: AdminAuthenticatedRequest, res, next) => {
  try {
    const items = await listAdminThemes({
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      tier: typeof req.query.tier === 'string' ? req.query.tier : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/users/:userId/themes',
  requirePermission('themes:read'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const userId = String(req.params.userId || '').trim();
      const result = await listUserThemeEntitlements(userId);
      if (!result) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post('/themes', requirePermission('themes:write'), async (req: AdminAuthenticatedRequest, res, next) => {
  try {
    const ctx = req.adminAuth!;
    const result = await createAdminTheme(req.body, ctx.record.user.id);
    if ('error' in result) {
      res.status(result.status).json({ error: result.error, details: result.details });
      return;
    }

    await recordAuditLog({
      actorId: ctx.record.user.id,
      actorUsername: ctx.record.user.username || ctx.record.user.id,
      action: 'theme.create',
      targetType: 'theme',
      targetId: result.theme.id,
      after: {
        slug: result.theme.slug,
        status: result.theme.status,
        priceKesSubunits: result.theme.priceKesSubunits,
        isFree: result.theme.isFree,
      },
      ip: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      requestId: getRequestId(req),
    });

    res.status(201).json({ theme: result.theme });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/themes/reorder',
  requirePermission('themes:write'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const orderedIds = Array.isArray(req.body?.orderedIds)
        ? req.body.orderedIds.map((id: unknown) => String(id))
        : [];
      if (orderedIds.length === 0) {
        res.status(400).json({ error: 'orderedIds array is required.' });
        return;
      }
      await reorderAdminThemes(orderedIds);

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'theme.reorder',
        targetType: 'theme',
        targetId: 'catalog',
        after: { orderedIds },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/themes/:themeId',
  requirePermission('themes:read'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const themeId = String(req.params.themeId || '').trim();
      const detail = await getAdminThemeDetail(themeId);
      if (!detail) {
        res.status(404).json({ error: 'Theme not found.' });
        return;
      }
      res.json(detail);
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/themes/:themeId',
  requirePermission('themes:write'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const themeId = String(req.params.themeId || '').trim();
      const changeNote =
        typeof req.body?.changeNote === 'string' && req.body.changeNote.trim()
          ? req.body.changeNote.trim()
          : 'Updated theme configuration';
      const result = await updateAdminTheme(themeId, req.body, ctx.record.user.id, changeNote);
      if ('error' in result) {
        res.status(result.status).json({ error: result.error, details: result.details });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'theme.update',
        targetType: 'theme',
        targetId: result.theme.id,
        before: {
          slug: result.before.slug,
          status: result.before.status,
          priceKesSubunits: result.before.priceKesSubunits,
        },
        after: {
          slug: result.theme.slug,
          status: result.theme.status,
          priceKesSubunits: result.theme.priceKesSubunits,
          changeNote,
        },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ theme: result.theme });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/themes/:themeId/status',
  requirePermission('themes:write'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const themeId = String(req.params.themeId || '').trim();
      const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
      if (nextStatus !== 'draft' && nextStatus !== 'active' && nextStatus !== 'archived') {
        res.status(400).json({ error: 'Invalid theme status.' });
        return;
      }

      const result = await updateAdminThemeStatus(themeId, nextStatus, ctx.record.user.id);
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'theme.status_update',
        targetType: 'theme',
        targetId: result.theme.id,
        before: { status: result.previousStatus },
        after: { status: result.theme.status },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ theme: result.theme });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/themes/:themeId/duplicate',
  requirePermission('themes:write'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const themeId = String(req.params.themeId || '').trim();
      const result = await duplicateAdminTheme(themeId, ctx.record.user.id);
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'theme.duplicate',
        targetType: 'theme',
        targetId: result.theme.id,
        after: { sourceThemeId: themeId, slug: result.theme.slug },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.status(201).json({ theme: result.theme });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/themes/:themeId/rollback/:versionId',
  requirePermission('themes:write'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const themeId = String(req.params.themeId || '').trim();
      const versionId = String(req.params.versionId || '').trim();
      const result = await rollbackAdminThemeVersion(themeId, versionId, ctx.record.user.id);
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'theme.rollback',
        targetType: 'theme',
        targetId: result.theme.id,
        after: { restoredVersionNumber: result.restoredVersionNumber, status: result.theme.status },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ theme: result.theme, restoredVersionNumber: result.restoredVersionNumber });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/themes/:themeId/entitlements',
  requirePermission('themes:read'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const themeId = String(req.params.themeId || '').trim();
      const data = await listThemeEntitlements(themeId);
      if (!data) {
        res.status(404).json({ error: 'Theme not found.' });
        return;
      }
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/themes/:themeId/grant',
  requirePermission('themes:grant'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const themeId = String(req.params.themeId || '').trim();
      const userIdentifier =
        typeof req.body?.userId === 'string' && req.body.userId.trim()
          ? req.body.userId
          : typeof req.body?.username === 'string'
            ? req.body.username
            : '';
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      const source = req.body?.source === 'promo' ? 'promo' : 'grant';

      if (!userIdentifier.trim()) {
        res.status(400).json({ error: 'User ID or username is required.' });
        return;
      }

      const result = await grantThemeToUser({
        themeId,
        userIdentifier,
        source,
        grantedBy: ctx.record.user.id,
        reason,
      });
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'theme.grant',
        targetType: 'theme',
        targetId: result.themeId,
        after: {
          themeSlug: result.themeSlug,
          userId: result.userId,
          userUsername: result.userUsername,
          source,
          reason,
        },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.status(201).json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/themes/:themeId/revoke',
  requirePermission('themes:grant'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const themeId = String(req.params.themeId || '').trim();
      const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      if (!userId) {
        res.status(400).json({ error: 'userId is required.' });
        return;
      }

      const result = await revokeThemeFromUser({ themeId, userId, reason });
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'theme.revoke',
        targetType: 'theme',
        targetId: result.themeId,
        after: { userId: result.userId, reason },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

// =========================================================================
// Phase 4: Payments, Webhooks, Reconciliation, Refunds, Fees & Payouts
// =========================================================================

router.get(
  '/payments/transactions',
  requirePermission('payments:read'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const data = await listAdminTransactions({
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        kind: typeof req.query.kind === 'string' ? req.query.kind : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        provider: typeof req.query.provider === 'string' ? req.query.provider : undefined,
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
        page: Number.parseInt(String(req.query.page || '1'), 10) || 1,
        pageSize: Number.parseInt(String(req.query.pageSize || '20'), 10) || 20,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/payments/transactions/:txId',
  requirePermission('payments:read'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const txId = String(req.params.txId || '').trim();
      const detail = await getAdminTransactionDetail(txId);
      if (!detail) {
        res.status(404).json({ error: 'Transaction not found.' });
        return;
      }
      res.json(detail);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/transactions/:txId/refund',
  requirePermission('payments:refund'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const txId = String(req.params.txId || '').trim();
      const amountKes = Number(req.body?.amountKes);
      const confirmAmountKes = Number(req.body?.confirmAmountKes);
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      const idempotencyKey =
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined;

      const result = await refundAdminTransaction({
        txId,
        amountKes,
        confirmAmountKes,
        reason,
        idempotencyKey,
        actorId: ctx.record.user.id,
      });
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      if (!result.idempotentReplay) {
        await recordAuditLog({
          actorId: ctx.record.user.id,
          actorUsername: ctx.record.user.username || ctx.record.user.id,
          action: 'payment.refund',
          targetType: 'transaction',
          targetId: result.refund.reference,
          after: {
            refundId: result.refund.id,
            amountKobo: result.refund.amountKobo,
            paystackRefundId: result.refund.paystackRefundId,
            reason: result.refund.reason,
          },
          ip: getClientIp(req),
          userAgent: String(req.headers['user-agent'] || ''),
          requestId: getRequestId(req),
        });
      }

      res.status(result.idempotentReplay ? 200 : 201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/payments/webhooks',
  requirePermission('payments:read'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const data = await listAdminWebhookEvents({
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        page: Number.parseInt(String(req.query.page || '1'), 10) || 1,
        pageSize: Number.parseInt(String(req.query.pageSize || '20'), 10) || 20,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/webhooks/:eventId/reprocess',
  requirePermission('payments:refund'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const eventId = String(req.params.eventId || '').trim();
      const result = await reprocessStoredWebhookEvent(eventId, ctx.record.user.id);
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'payment.webhook_reprocess',
        targetType: 'webhook',
        targetId: eventId,
        after: { reference: result.reference, outcome: result.outcome },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/reconcile',
  requirePermission('payments:read'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const limit = Number.parseInt(String(req.body?.limit || '20'), 10) || 20;
      const reference =
        typeof req.body?.reference === 'string' && req.body.reference.trim()
          ? req.body.reference.trim()
          : undefined;

      const result = await runPaystackReconciliation({ limit, reference });
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'payment.reconcile',
        targetType: 'payments',
        targetId: reference || 'recent',
        after: {
          checkedCount: result.checkedCount,
          matchedCount: result.matchedCount,
          mismatchCount: result.mismatches.length,
        },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/payments/settings',
  requirePermission('payments:read'),
  async (_req: AdminAuthenticatedRequest, res, next) => {
    try {
      const settings = await getPaymentSettings();
      res.json(settings);
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/payments/settings',
  requirePermission('settings:write'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const platformFeePercent =
        req.body?.platformFeePercent !== undefined ? Number(req.body.platformFeePercent) : undefined;
      const largePayoutThresholdKes =
        req.body?.largePayoutThresholdKes !== undefined
          ? Number(req.body.largePayoutThresholdKes)
          : undefined;

      const result = await updatePaymentSettings(
        { platformFeePercent, largePayoutThresholdKes },
        ctx.record.user.id
      );
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'payment.settings_update',
        targetType: 'settings',
        targetId: 'payments',
        before: {
          platformFeePercent: result.before.platformFeePercent,
          largePayoutThresholdKes: result.before.largePayoutThresholdKes,
        },
        after: {
          platformFeePercent: result.settings.platformFeePercent,
          largePayoutThresholdKes: result.settings.largePayoutThresholdKes,
        },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json(result.settings);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/payments/revenue/export',
  requirePermission('payments:read'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const filters = {
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
      };
      const csv = await exportAdminRevenueCsv(filters);

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'payment.revenue_export',
        targetType: 'revenue',
        targetId: 'csv',
        after: { filters },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="chezadm-revenue-report.csv"');
      res.send(csv);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/payments/revenue',
  requirePermission('payments:read'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const report = await getAdminRevenueReport({
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
      });
      res.json(report);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/payments/payouts',
  requirePermission('payments:read'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const data = await listAdminPayoutQueue({
        approvalStatus:
          typeof req.query.approvalStatus === 'string' ? req.query.approvalStatus : undefined,
        page: Number.parseInt(String(req.query.page || '1'), 10) || 1,
        pageSize: Number.parseInt(String(req.query.pageSize || '20'), 10) || 20,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/payouts/:payoutId/approve',
  requirePermission('payments:refund'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const payoutId = String(req.params.payoutId || '').trim();
      const result = await approveAdminPayout({ payoutId, actorId: ctx.record.user.id });
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'payment.payout_approve',
        targetType: 'payout',
        targetId: payoutId,
        after: {
          stage: result.stage,
          approvalStatus: result.approvalStatus,
          transferCode: result.transferCode || null,
        },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/payouts/:payoutId/reject',
  requirePermission('payments:refund'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const payoutId = String(req.params.payoutId || '').trim();
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      const result = await rejectAdminPayout({ payoutId, actorId: ctx.record.user.id, reason });
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'payment.payout_reject',
        targetType: 'payout',
        targetId: payoutId,
        after: { reference: result.reference, reason },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

// =========================================================================
// Phase 5: Moderation & Operations (Reports, Announcements, Flags, Version, Bots, LiveKit, Push)
// =========================================================================

router.get('/reports', requirePermission('reports:review'), async (req: AdminAuthenticatedRequest, res, next) => {
  try {
    const data = await listAdminReports({
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      targetType: typeof req.query.targetType === 'string' ? req.query.targetType : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      page: Number.parseInt(String(req.query.page || '1'), 10) || 1,
      pageSize: Number.parseInt(String(req.query.pageSize || '20'), 10) || 20,
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/reports/:reportId',
  requirePermission('reports:review'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const reportId = String(req.params.reportId || '').trim();
      const status = typeof req.body?.status === 'string' ? req.body.status.trim() : undefined;
      const outcome = typeof req.body?.outcome === 'string' ? req.body.outcome.trim() : undefined;
      const assigneeId =
        req.body?.assigneeId === null
          ? null
          : typeof req.body?.assigneeId === 'string'
            ? req.body.assigneeId
            : undefined;
      const resolutionNote =
        typeof req.body?.resolutionNote === 'string' ? req.body.resolutionNote : undefined;

      if (outcome && !['warn', 'suspend', 'ban', 'dismiss'].includes(outcome)) {
        res.status(400).json({ error: 'Invalid report outcome action.' });
        return;
      }
      if (status && !['open', 'in_review', 'resolved', 'dismissed'].includes(status)) {
        res.status(400).json({ error: 'Invalid report status.' });
        return;
      }

      const result = await updateAdminReportReview({
        reportId,
        actorId: ctx.record.user.id,
        actorRole: ctx.role,
        assigneeId,
        status: status as ReportQueueStatus | undefined,
        outcome: outcome as ReportOutcomeAction | '' | undefined,
        resolutionNote,
      });
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: outcome ? `report.outcome_${outcome}` : 'report.update',
        targetType: 'report',
        targetId: reportId,
        before: { status: result.previousStatus },
        after: {
          status: result.nextStatus,
          outcome: result.outcome || null,
          reportedId: result.reportedId,
          resolutionNote: resolutionNote || '',
        },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/announcements', requirePermission('announcements:send'), async (_req, res, next) => {
  try {
    const items = await listAdminAnnouncements();
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

router.post('/announcements/preview', requirePermission('announcements:send'), async (req, res, next) => {
  try {
    const rawSeg = typeof req.body?.segment === 'string' ? req.body.segment : 'all';
    const segment: AnnouncementSegment =
      rawSeg === 'verified' || rawSeg === 'staff' || rawSeg === 'active_7d' ? rawSeg : 'all';
    const preview = await previewAnnouncementAudience(segment);
    res.json(preview);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/announcements',
  requirePermission('announcements:send'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      if (!req.body?.confirmed) {
        res.status(400).json({ error: 'Explicit confirmation is required before sending announcements.' });
        return;
      }
      const result = await createOrScheduleAnnouncement({
        title: typeof req.body?.title === 'string' ? req.body.title : '',
        body: typeof req.body?.body === 'string' ? req.body.body : '',
        severity: typeof req.body?.severity === 'string' ? (req.body.severity as AnnouncementSeverity) : 'info',
        linkUrl: typeof req.body?.linkUrl === 'string' ? req.body.linkUrl : '',
        segment: typeof req.body?.segment === 'string' ? (req.body.segment as AnnouncementSegment) : 'all',
        sendPush: Boolean(req.body?.sendPush),
        scheduledFor: typeof req.body?.scheduledFor === 'number' ? req.body.scheduledFor : null,
        expiresAt: typeof req.body?.expiresAt === 'number' ? req.body.expiresAt : null,
        actorId: ctx.record.user.id,
      });
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: result.announcement.status === 'scheduled' ? 'announcement.schedule' : 'announcement.send',
        targetType: 'announcement',
        targetId: result.announcement.id,
        after: {
          title: result.announcement.title,
          segment: result.announcement.segment,
          sendPush: result.announcement.sendPush,
          pushSentCount: result.announcement.pushSentCount,
          status: result.announcement.status,
        },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.status(201).json({ announcement: result.announcement });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/announcements/:id/archive',
  requirePermission('announcements:send'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const id = String(req.params.id || '').trim();
      const ok = await archiveAdminAnnouncement(id);
      if (!ok) {
        res.status(404).json({ error: 'Announcement not found.' });
        return;
      }
      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'announcement.archive',
        targetType: 'announcement',
        targetId: id,
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/ops/flags', requirePermission('flags:write'), async (_req, res, next) => {
  try {
    const flags = await getPlatformFlags();
    res.json(flags);
  } catch (err) {
    next(err);
  }
});

router.put(
  '/ops/flags',
  requirePermission('flags:write'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const result = await updatePlatformFlags(req.body || {}, ctx.record.user.id);
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'ops.flags_update',
        targetType: 'settings',
        targetId: 'platform_feature_flags',
        before: result.before,
        after: result.flags,
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json(result.flags);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/ops/app-version', requirePermission('flags:write'), async (_req, res, next) => {
  try {
    const config = await getEffectiveAppVersion();
    res.json(config);
  } catch (err) {
    next(err);
  }
});

router.put(
  '/ops/app-version',
  requirePermission('flags:write'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const result = await updateAppVersionConfig(
        {
          latest: typeof req.body?.latest === 'string' ? req.body.latest : '',
          minSupported: typeof req.body?.minSupported === 'string' ? req.body.minSupported : '',
          apkUrl: typeof req.body?.apkUrl === 'string' ? req.body.apkUrl : '',
          notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
          versionCode: req.body?.versionCode ?? null,
        },
        ctx.record.user.id
      );
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'ops.app_version_update',
        targetType: 'settings',
        targetId: 'mobile_app_version',
        before: result.before,
        after: result.config,
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json(result.config);
    } catch (err) {
      next(err);
    }
  }
);

function decodeHeaderValue(value: unknown): string {
  const raw = typeof value === 'string' ? value : Array.isArray(value) ? String(value[0] || '') : '';
  if (!raw) return '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

router.post(
  '/ops/app-version/upload',
  requirePermission('flags:write'),
  requireRecentPasswordAuth(),
  express.raw({
    type: () => true,
    limit: MAX_APK_UPLOAD_BYTES + 1024 * 1024,
  }),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const bodyBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const latest = decodeHeaderValue(req.headers['x-release-version'] ?? req.query?.version);
      const minSupported = decodeHeaderValue(
        req.headers['x-release-min-version'] ?? req.query?.minSupported
      );
      const versionCodeRaw = decodeHeaderValue(
        req.headers['x-release-version-code'] ?? req.query?.versionCode
      );
      const notes = decodeHeaderValue(req.headers['x-release-notes'] ?? req.query?.notes);
      const originalFileName = decodeHeaderValue(
        req.headers['x-release-filename'] ?? req.query?.filename
      );

      const result = await saveUploadedAppRelease(
        {
          buffer: bodyBuffer,
          originalFileName: originalFileName || `ChezaDM-v${latest || 'release'}.apk`,
          latest,
          minSupported: minSupported || undefined,
          versionCode: versionCodeRaw || null,
          notes: notes || undefined,
        },
        ctx.record.user.id
      );

      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'ops.app_version_upload',
        targetType: 'settings',
        targetId: 'mobile_app_version',
        before: {
          latest: result.before.latest,
          minSupported: result.before.minSupported,
          versionCode: result.before.versionCode,
          uploadedReleaseId: result.before.uploadedReleaseId,
          sha256: result.before.sha256,
        },
        after: {
          latest: result.config.latest,
          minSupported: result.config.minSupported,
          versionCode: result.config.versionCode,
          fileSize: result.config.fileSize,
          fileName: result.config.fileName,
          uploadedReleaseId: result.config.uploadedReleaseId,
          sha256: result.config.sha256,
        },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.status(201).json(result.config);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/ops/bots', requirePermission('flags:write'), async (_req, res, next) => {
  try {
    const bots = await listAdminBotsWithStats();
    res.json({ bots });
  } catch (err) {
    next(err);
  }
});

router.get('/ops/bots/:botType/versions', requirePermission('flags:write'), async (req, res, next) => {
  try {
    const botType = String(req.params.botType || '').trim().toUpperCase();
    const versions = await listBotPromptVersions(botType);
    res.json({ versions });
  } catch (err) {
    next(err);
  }
});

router.put(
  '/ops/bots/:botType',
  requirePermission('flags:write'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const botType = String(req.params.botType || '').trim().toUpperCase();
      const result = await updateAdminBotConfig({
        botType,
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
        systemPrompt: typeof req.body?.systemPrompt === 'string' ? req.body.systemPrompt : undefined,
        dailyQuotaPerUser:
          req.body?.dailyQuotaPerUser !== undefined ? Number(req.body.dailyQuotaPerUser) : undefined,
        changeNote: typeof req.body?.changeNote === 'string' ? req.body.changeNote : undefined,
        actorId: ctx.record.user.id,
      });
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'ops.bot_update',
        targetType: 'bot',
        targetId: botType,
        before: { systemPrompt: result.beforePrompt.slice(0, 120) },
        after: {
          enabled: result.bot.enabled,
          dailyQuotaPerUser: result.bot.dailyQuotaPerUser,
        },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ bot: result.bot });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/ops/bots/:botType/rollback/:versionId',
  requirePermission('flags:write'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const botType = String(req.params.botType || '').trim().toUpperCase();
      const versionId = String(req.params.versionId || '').trim();
      const result = await rollbackAdminBotPrompt({
        botType,
        versionId,
        actorId: ctx.record.user.id,
      });
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'ops.bot_rollback',
        targetType: 'bot',
        targetId: botType,
        after: { versionId },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ bot: result.bot });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/ops/calls', requirePermission('rooms:manage'), async (req, res, next) => {
  try {
    const data = await listAdminRecentCallLogs({
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      kind: typeof req.query.kind === 'string' ? req.query.kind : undefined,
      page: Number.parseInt(String(req.query.page || '1'), 10) || 1,
      pageSize: Number.parseInt(String(req.query.pageSize || '20'), 10) || 20,
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/ops/livekit', requirePermission('rooms:manage'), async (_req, res, next) => {
  try {
    const live = await listActiveLiveKitRooms();
    res.json(live);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/ops/livekit/:roomName/end',
  requirePermission('rooms:manage'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const roomName = String(req.params.roomName || '').trim();
      const result = await endActiveLiveKitRoom(roomName);
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'ops.livekit_room_end',
        targetType: 'livekit_room',
        targetId: roomName,
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/ops/push', requirePermission('announcements:send'), async (_req, res, next) => {
  try {
    const stats = await getAdminPushStats();
    res.json(stats);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/ops/push/prune',
  requirePermission('announcements:send'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const result = await pruneInvalidPushSubscriptions();
      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'ops.push_prune',
        targetType: 'push',
        targetId: 'subscriptions',
        after: result,
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/system', requirePermission('flags:write'), async (_req, res, next) => {
  try {
    const status = await getAdminSystemStatus();
    res.json(status);
  } catch (err) {
    next(err);
  }
});

// =========================================================================
// Database Operations (Backups, Exports, Maintenance, Verified Restore)
// =========================================================================

const ALLOWED_MAINTENANCE_ACTIONS = new Set<MaintenanceAction>([
  'prune_expired_sessions',
  'prune_expired_moments',
  'prune_used_otps',
  'vacuum_analyze',
  'integrity_check',
]);

router.get('/system/db', requirePermission('flags:write'), async (_req, res, next) => {
  try {
    const overview = await getDatabaseOpsOverview();
    res.json(overview);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/system/db/backups',
  requirePermission('settings:write'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const mode: BackupMode = req.body?.mode === 'full' ? 'full' : 'lightweight';
      const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 240) : '';
      const selectedTables = Array.isArray(req.body?.tables)
        ? req.body.tables.filter((t: unknown): t is string => typeof t === 'string')
        : undefined;

      const meta = await createDatabaseBackup({
        mode,
        createdBy: ctx.record.user.username || ctx.record.user.name || ctx.record.user.id,
        createdById: ctx.record.user.id,
        note,
        selectedTables,
      });

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'db.backup_create',
        targetType: 'database',
        targetId: meta.id,
        after: {
          mode: meta.mode,
          tableCount: meta.tableCount,
          totalRows: meta.totalRows,
          sizeBytes: meta.sizeBytes,
          checksumSha256: meta.checksumSha256.slice(0, 16),
        },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.status(201).json({ backup: meta });
    } catch (err: any) {
      if (err instanceof Error && err.message.includes('No valid database tables')) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  }
);

router.get(
  '/system/db/backups/:backupId/download',
  requirePermission('settings:write'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const backupId = String(req.params.backupId || '').trim();
      const found = getStoredBackupFile(backupId);
      if (!found) {
        res.status(404).json({ error: 'Backup not found.' });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'db.backup_download',
        targetType: 'database',
        targetId: found.meta.id,
        after: { filename: found.meta.filename, sizeBytes: found.meta.sizeBytes },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      const safeDownloadName = found.meta.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(found.filePath);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/system/db/backups/:backupId/verify',
  requirePermission('settings:write'),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const backupId = String(req.params.backupId || '').trim();
      const result = await verifyStoredBackup(backupId);
      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'db.backup_verify',
        targetType: 'database',
        targetId: backupId,
        after: { ok: result.ok, checksumMatch: result.checksumMatch, totalRows: result.totalRows },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });
      res.status(result.error === 'Backup file not found.' ? 404 : 200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/system/db/backups/:backupId',
  requirePermission('settings:write'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const backupId = String(req.params.backupId || '').trim();
      const deleted = deleteStoredBackup(backupId);
      if (!deleted.ok) {
        res.status(404).json({ error: 'Backup not found.' });
        return;
      }

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'db.backup_delete',
        targetType: 'database',
        targetId: backupId,
        before: deleted.meta
          ? { filename: deleted.meta.filename, sizeBytes: deleted.meta.sizeBytes, totalRows: deleted.meta.totalRows }
          : undefined,
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({ ok: true, id: backupId });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/system/db/export',
  requirePermission('settings:write'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const format = String(req.query.format || 'json.gz').toLowerCase();
      const table = typeof req.query.table === 'string' ? req.query.table.trim() : '';

      if (format === 'csv') {
        if (!table) {
          res.status(400).json({ error: 'Specify a table name for CSV export.' });
          return;
        }
        const exported = await exportTableAsCsv(table);
        await recordAuditLog({
          actorId: ctx.record.user.id,
          actorUsername: ctx.record.user.username || ctx.record.user.id,
          action: 'db.export_csv',
          targetType: 'database',
          targetId: table,
          after: { rowCount: exported.rowCount },
          ip: getClientIp(req),
          userAgent: String(req.headers['user-agent'] || ''),
          requestId: getRequestId(req),
        });
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.send(exported.csv);
        return;
      }

      const mode: BackupMode = req.query.mode === 'full' ? 'full' : 'lightweight';
      const selectedTables = table ? table.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
      const exported = await exportDatabaseSnapshotStream({
        mode,
        createdBy: ctx.record.user.username || ctx.record.user.name || ctx.record.user.id,
        selectedTables,
      });

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'db.export_snapshot',
        targetType: 'database',
        targetId: mode,
        after: { tableCount: exported.tableCount, totalRows: exported.totalRows, sizeBytes: exported.buffer.byteLength },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.setHeader('Content-Type', exported.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(exported.buffer);
    } catch (err: any) {
      if (err instanceof Error && (err.message.includes('not allowed') || err.message.includes('No valid database') || err.message.includes('No exportable'))) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  }
);

router.post(
  '/system/db/maintenance',
  requirePermission('settings:write'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const action = String(req.body?.action || '').trim() as MaintenanceAction;
      if (!ALLOWED_MAINTENANCE_ACTIONS.has(action)) {
        res.status(400).json({ error: 'Unsupported database maintenance action.' });
        return;
      }

      const result = await runDatabaseMaintenance(action);
      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: `db.maintenance_${action}`,
        targetType: 'database',
        targetId: action,
        after: { ok: result.ok, affectedRows: result.affectedRows, durationMs: result.durationMs },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/system/db/restore',
  requirePermission('settings:write'),
  requireRecentPasswordAuth(),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const backupId = typeof req.body?.backupId === 'string' ? req.body.backupId.trim() : '';
      const mode: RestoreMode = req.body?.mode === 'replace' ? 'replace' : 'merge';
      const confirmPhrase = String(req.body?.confirmPhrase || '').trim();
      const selectedTables = Array.isArray(req.body?.tables)
        ? req.body.tables.filter((t: unknown): t is string => typeof t === 'string')
        : undefined;

      if (confirmPhrase !== 'RESTORE') {
        res.status(400).json({ error: 'Type RESTORE to confirm database restoration.' });
        return;
      }
      const found = getStoredBackupFile(backupId);
      if (!found) {
        res.status(404).json({ error: 'Stored backup not found.' });
        return;
      }

      const buffer = await import('node:fs').then((fsMod) => fsMod.readFileSync(found.filePath));
      const result = await restoreDatabaseFromBuffer({
        buffer,
        mode,
        actorName: ctx.record.user.username || ctx.record.user.name || ctx.record.user.id,
        actorId: ctx.record.user.id,
        selectedTables,
        createSafetyBackup: true,
      });

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'db.restore_stored',
        targetType: 'database',
        targetId: backupId,
        after: {
          mode: result.mode,
          tablesRestored: result.tablesRestored,
          rowsInserted: result.rowsInserted,
          rowsSkipped: result.rowsSkipped,
          tablesCleared: result.tablesCleared,
          preRestoreBackupId: result.preRestoreBackupId,
        },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json(result);
    } catch (err: any) {
      if (err instanceof Error && (err.message.includes('Invalid backup') || err.message.includes('no matching tables'))) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  }
);

router.post(
  '/system/db/restore/upload',
  requirePermission('settings:write'),
  requireRecentPasswordAuth(),
  express.raw({
    type: ['application/gzip', 'application/x-gzip', 'application/json', 'application/octet-stream'],
    limit: MAX_RESTORE_UPLOAD_BYTES,
  }),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const ctx = req.adminAuth!;
      const mode: RestoreMode = String(req.headers['x-restore-mode'] || '').trim() === 'replace' ? 'replace' : 'merge';
      const confirmPhrase = String(req.headers['x-restore-confirm'] || '').trim();
      if (confirmPhrase !== 'RESTORE') {
        res.status(400).json({ error: 'Type RESTORE to confirm database restoration.' });
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.byteLength === 0) {
        res.status(400).json({ error: 'Upload a valid .json or .json.gz backup archive.' });
        return;
      }

      const result = await restoreDatabaseFromBuffer({
        buffer: req.body,
        mode,
        actorName: ctx.record.user.username || ctx.record.user.name || ctx.record.user.id,
        actorId: ctx.record.user.id,
        createSafetyBackup: true,
      });

      await recordAuditLog({
        actorId: ctx.record.user.id,
        actorUsername: ctx.record.user.username || ctx.record.user.id,
        action: 'db.restore_upload',
        targetType: 'database',
        targetId: 'upload',
        after: {
          mode: result.mode,
          uploadBytes: req.body.byteLength,
          tablesRestored: result.tablesRestored,
          rowsInserted: result.rowsInserted,
          rowsSkipped: result.rowsSkipped,
          tablesCleared: result.tablesCleared,
          preRestoreBackupId: result.preRestoreBackupId,
        },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json(result);
    } catch (err: any) {
      if (err instanceof Error && (err.message.includes('Invalid backup') || err.message.includes('no matching tables') || err.message.includes('JSON'))) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  }
);

router.use('/trust', createTrustAdminRouter());

router.use((_req, res) => {
  res.status(404).json({ error: 'Admin endpoint not found' });
});

export const adminRouter = router;

// =========================================================================
// Express Security + Hardened Auth Integration
// =========================================================================

async function beginAdminTwoFactorEnrollment(userRow: any) {
  const secret = generateTotpSecret();
  const accountName = userRow.email || userRow.username || userRow.name || userRow.id;
  const otpauthUri = buildOtpAuthUri({ secret, accountName, issuer: 'ChezaDM Admin' });
  const qrDataUrl = await generateQrDataUrl(otpauthUri);
  await setPendingTotpSecret(userRow.id, encryptAdminTotpSecret(secret));
  return { secret, otpauthUri, qrDataUrl };
}

export function mountAdminSecurityAndRoutes(app: express.Express): void {
  // Security headers on /admin and /api/admin*
  app.use((req, res, next) => {
    if (
      req.path === '/admin' ||
      req.path.startsWith('/admin/') ||
      req.path === '/api/admin' ||
      req.path.startsWith('/api/admin/')
    ) {
      applyAdminSecurityHeaders(res, req);
    }
    next();
  });

  app.use('/api/admin', adminRouter);

  // Public mobile app-version check (DB overrides APP_* env vars; never cached)
  app.get('/api/app-version', async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      const cfg = await getEffectiveAppVersion();
      let apkUrl = cfg.apkUrl;
      if (typeof apkUrl === 'string' && apkUrl.trim().startsWith('/')) {
        const configuredBase = (
          process.env.PUBLIC_APP_URL ||
          process.env.APP_PUBLIC_URL ||
          process.env.RENDER_EXTERNAL_URL ||
          ''
        )
          .trim()
          .replace(/\/+$/, '');
        if (configuredBase && /^https?:\/\//i.test(configuredBase)) {
          apkUrl = `${configuredBase}${apkUrl.trim()}`;
        } else {
          const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
          const proto = forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : req.protocol || 'https';
          const host = req.get('host') || '';
          apkUrl = host ? `${proto}://${host}${apkUrl.trim()}` : apkUrl.trim();
        }
      }
      res.json({
        latest: cfg.latest,
        minSupported: cfg.minSupported,
        versionCode: cfg.versionCode,
        apkUrl,
        notes: cfg.notes,
        sha256: cfg.sha256,
        fileSize: cfg.fileSize,
        fileName: cfg.fileName,
        publishedAt: cfg.publishedAt,
        source: cfg.source,
        uploadedFilePresent: cfg.uploadedFilePresent,
      });
    } catch (err) {
      next(err);
    }
  });

  // Public / client active banners + maintenance status
  app.get('/api/announcements/active', async (req, res, next) => {
    try {
      const bearer = req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim()
        : '';
      const cookieToken = parseCookieValueByName(req.headers.cookie, SESSION_COOKIE_NAME);
      const token = bearer || cookieToken;
      const userRecord = token ? await getUserByToken(token).catch(() => null) : null;
      const [announcements, flags] = await Promise.all([
        listActivePublicAnnouncements(userRecord?.user.id || null),
        getPlatformFlags(),
      ]);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        announcements,
        maintenance: {
          active: flags.maintenanceMode,
          readOnly: flags.maintenanceReadOnly,
          message: flags.maintenanceMessage,
        },
        flags: {
          tipsEnabled: flags.tipsEnabled,
          minTipKes: flags.minTipKes,
          maxTipKes: flags.maxTipKes,
          themeStoreEnabled: flags.themeStoreEnabled,
          newSignupsEnabled: flags.newSignupsEnabled,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Unified user-facing reporting endpoint (user, message, or room)
  app.post('/api/reports', async (req, res, next) => {
    try {
      const bearer = req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim()
        : '';
      const cookieToken = parseCookieValueByName(req.headers.cookie, SESSION_COOKIE_NAME);
      const token = bearer || cookieToken;
      if (!token) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      const existing = await getUserByToken(token);
      if (!existing || (existing.user.status && existing.user.status !== 'active')) {
        res.status(401).json({ error: 'Invalid or expired session' });
        return;
      }

      const rawType = typeof req.body?.targetType === 'string' ? req.body.targetType.trim() : 'user';
      const targetType: ReportTargetType =
        rawType === 'message' || rawType === 'room' ? rawType : 'user';
      const result = await createUnifiedReport({
        reporterId: existing.user.id,
        targetType,
        reportedUserId:
          typeof req.body?.reportedUserId === 'string' ? req.body.reportedUserId : undefined,
        roomId: typeof req.body?.roomId === 'string' ? req.body.roomId : undefined,
        messageId: typeof req.body?.messageId === 'string' ? req.body.messageId : undefined,
        reason: typeof req.body?.reason === 'string' ? req.body.reason : '',
        details: typeof req.body?.details === 'string' ? req.body.details : '',
      });
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(201).json({ ok: true, reportId: result.reportId, targetType: result.targetType });
    } catch (err) {
      next(err);
    }
  });

  // Enforce DB feature flags across user-facing endpoints
  const dynamicOtpHits = new Map<string, number[]>();
  app.use('/api', async (req, res, next) => {
    try {
      if (
        req.path.startsWith('/admin') ||
        req.path.startsWith('/health') ||
        req.path === '/app-version' ||
        req.path === '/android-release' ||
        req.path.startsWith('/android-release/download/') ||
        req.path === '/announcements/active' ||
        req.path === '/auth/login' ||
        req.path === '/auth/logout' ||
        req.path === '/auth/me' ||
        req.path === '/payments/paystack/webhook' ||
        req.path === '/trust/flags' ||
        req.path.startsWith('/cron/')
      ) {
        next();
        return;
      }

      const flags = await getPlatformFlags();

      if (flags.maintenanceMode) {
        const isMutating =
          req.method === 'POST' ||
          req.method === 'PUT' ||
          req.method === 'PATCH' ||
          req.method === 'DELETE';
        if (!flags.maintenanceReadOnly || isMutating) {
          res.status(503).json({
            error: flags.maintenanceMessage,
            code: 'MAINTENANCE_MODE',
            readOnly: flags.maintenanceReadOnly,
          });
          return;
        }
      }

      if (req.method === 'POST' && req.path === '/auth/register' && !flags.newSignupsEnabled) {
        res.status(403).json({
          error: 'New signups are temporarily paused by an administrator.',
          code: 'SIGNUPS_DISABLED',
        });
        return;
      }

      if (
        req.method === 'POST' &&
        (req.path === '/tips/initialize' || req.path === '/tips/wallet')
      ) {
        if (!flags.tipsEnabled) {
          res.status(403).json({ error: 'Tipping is currently disabled.', code: 'TIPS_DISABLED' });
          return;
        }
        const amt = Number(req.body?.amountKes);
        if (Number.isFinite(amt) && (amt < flags.minTipKes || amt > flags.maxTipKes)) {
          res.status(400).json({
            error: `Tip amount must be between KES ${flags.minTipKes} and KES ${flags.maxTipKes}.`,
          });
          return;
        }
      }

      if (
        !flags.themeStoreEnabled &&
        ((req.method === 'POST' &&
          req.path === '/monetization/initialize' &&
          ['VIDEO_THEME', 'BUBBLE_STYLE', 'THEME'].includes(String(req.body?.itemType || ''))) ||
          (req.method === 'PUT' && req.path === '/me/themes/select'))
      ) {
        res.status(403).json({
          error: 'Theme store is temporarily paused by an administrator.',
          code: 'THEME_STORE_DISABLED',
        });
        return;
      }

      if (req.method === 'POST' && req.path === '/auth/forgot-password') {
        const ip = getClientIp(req);
        const now = Date.now();
        const win = 10 * 60 * 1000;
        const hits = (dynamicOtpHits.get(ip) || []).filter((ts) => ts > now - win);
        if (hits.length >= flags.otpMaxPer10Min) {
          res.status(429).json({ error: 'Too many OTP requests. Please try again later.' });
          return;
        }
        hits.push(now);
        dynamicOtpHits.set(ip, hits);
      }

      next();
    } catch (err) {
      next(err);
    }
  });

  // Enforce DB bot enable/disable + daily per-user quota before /api/ai/bot-reply
  app.post('/api/ai/bot-reply', async (req, res, next) => {
    try {
      const bearer = req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim()
        : '';
      const cookieToken = parseCookieValueByName(req.headers.cookie, SESSION_COOKIE_NAME);
      const token = bearer || cookieToken;
      if (!token) {
        next();
        return;
      }
      const existing = await getUserByToken(token);
      if (!existing) {
        next();
        return;
      }
      const botType = typeof req.body?.botType === 'string' ? req.body.botType.trim() : '';
      const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId.trim().toUpperCase() : '';
      if (!botType) {
        next();
        return;
      }
      const gate = await checkAndRecordBotUsage({
        botType,
        userId: existing.user.id,
        roomId: roomId || undefined,
      });
      if ('error' in gate) {
        res.status(gate.status).json({ error: gate.error });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  });

  // Route wallet withdrawals into admin approval queue when PAYSTACK_TRANSFERS_ENABLED=true
  app.post('/api/wallet/withdraw', async (req, res, next) => {
    if (!isPaystackTransfersEnabled()) {
      next();
      return;
    }
    try {
      const bearer = req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim()
        : '';
      const cookieToken = parseCookieValueByName(req.headers.cookie, SESSION_COOKIE_NAME);
      const token = bearer || cookieToken;
      if (!token) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      const existing = await getUserByToken(token);
      if (!existing || (existing.user.status && existing.user.status !== 'active')) {
        res.status(401).json({ error: 'Invalid or expired session' });
        return;
      }
      if (existing.user.isAnonymous) {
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

      const userId = existing.user.id;
      const { wallet: rawWallet, recipientCode: savedCode } = await getWalletPayoutRow(userId);
      const method =
        rawWallet?.payout_method === 'MPESA' || rawWallet?.payout_method === 'BANK'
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
          { method, accountName, accountNumber, bankCode, paystackRecipientCode: recipientCode },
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

      const queueMeta = await markPayoutForApprovalQueue({
        reference,
        amountKobo: amountKes * 100,
      });
      const updatedWallet = await getUserWallet(userId, configured);
      const transactions = await listWalletTransactions(userId, 40);
      res.status(202).json({
        ok: true,
        queued: true,
        status: 'PENDING_APPROVAL',
        requiresSecondApproval: queueMeta.requiresSecondApproval,
        reference,
        wallet: updatedWallet,
        transactions,
      });
    } catch (err) {
      next(err);
    }
  });

  // Public & authenticated client read-only + selection endpoints for Phase 3 themes
  app.get('/api/themes', async (_req, res, next) => {
    try {
      const themes = await listPublicActiveThemes();
      res.setHeader('Cache-Control', 'public, max-age=30');
      res.json({ themes });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/me/themes', async (req, res, next) => {
    try {
      const bearer = req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim()
        : '';
      const cookieToken = parseCookieValueByName(req.headers.cookie, SESSION_COOKIE_NAME);
      const token = bearer || cookieToken;
      if (!token) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      const existing = await getUserByToken(token);
      if (!existing || (existing.user.status && existing.user.status !== 'active')) {
        res.status(401).json({ error: 'Invalid or expired session' });
        return;
      }
      const state = await getClientThemesState(existing.user.id);
      res.json(state);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/me/themes/select', async (req, res, next) => {
    try {
      const bearer = req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim()
        : '';
      const cookieToken = parseCookieValueByName(req.headers.cookie, SESSION_COOKIE_NAME);
      const token = bearer || cookieToken;
      if (!token) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      const existing = await getUserByToken(token);
      if (!existing || (existing.user.status && existing.user.status !== 'active')) {
        res.status(401).json({ error: 'Invalid or expired session' });
        return;
      }
      const themeId =
        req.body?.themeId === null || req.body?.themeId === ''
          ? null
          : typeof req.body?.themeId === 'string'
            ? req.body.themeId
            : '';
      const result = await selectClientTheme(existing.user.id, themeId);
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Enforce archived-room close and rotated join_code resolution on room join endpoints
  app.post(['/api/rooms/:roomId/join', '/api/rooms/:roomId/request-join'], async (req, res, next) => {
    try {
      const code = String(req.params.roomId || '').trim().toUpperCase();
      const resolved = await resolveJoinTargetByCode(code);
      if (resolved.status === 'ARCHIVED') {
        res.status(410).json({ error: 'This room has been closed by an administrator.' });
        return;
      }
      if (resolved.status === 'ROTATED_AWAY') {
        res.status(404).json({ error: 'Room not found. Check the code and try again.' });
        return;
      }
      if (resolved.status === 'OK' && resolved.roomId !== code) {
        const suffix = req.path.endsWith('/request-join') ? '/request-join' : '/join';
        const qsIndex = req.url.indexOf('?');
        const qs = qsIndex >= 0 ? req.url.slice(qsIndex) : '';
        req.url = `/api/rooms/${encodeURIComponent(resolved.roomId)}${suffix}${qs}`;
      }
      next();
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/rooms/:roomId/messages', async (req, res, next) => {
    try {
      const roomId = String(req.params.roomId || '').trim().toUpperCase();
      if (await isRoomArchived(roomId)) {
        res.status(410).json({ error: 'This room has been archived and is read-only.' });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  });

  // Guard /api/auth/login: native admin refusal, lockouts, status check, forced pw + 2FA onboarding
  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const ip = getClientIp(req);
      const identifier =
        typeof req.body?.identifier === 'string'
          ? req.body.identifier.trim()
          : typeof req.body?.username === 'string'
            ? req.body.username.trim()
            : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const isNative = isNativeClientRequest(req);

      if (!checkLoginBucketLimit(ip, identifier.toLowerCase())) {
        res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
        return;
      }

      if (!isNative) {
        const turnstileCheck = await verifyTurnstileToken({
          token: extractTurnstileToken(req.body),
          remoteIp: ip,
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

      if (!identifier || !password) {
        res.status(401).json({ error: 'Invalid username/email or password' });
        return;
      }

      const userRow = await resolveLoginUserRow(identifier);
      if (!userRow) {
        res.status(401).json({ error: 'Invalid username/email or password' });
        return;
      }

      const role = String(userRow.role || 'user');
      const isAdmin = isAdminRole(role);

      // Native clients must never be able to sign in to admin accounts (identical generic response)
      if (isAdmin && isNative) {
        res.status(401).json({ error: 'Invalid username/email or password' });
        return;
      }

      const now = Date.now();
      const lockedUntil = Number(userRow.locked_until || 0);
      if (lockedUntil > now) {
        res.status(401).json({ error: 'Invalid username/email or password' });
        return;
      }

      if (!userRow.password_hash || !verifyPassword(password, userRow.password_hash)) {
        const nextFailed = Number(userRow.failed_logins || 0) + 1;
        const lockDuration = computeProgressiveLockoutMs(nextFailed);
        const nextLockUntil = lockDuration > 0 ? now + lockDuration : 0;
        await recordFailedLoginForUser(userRow.id, nextFailed, nextLockUntil);
        if (isAdmin) {
          await recordAuditLog({
            actorId: userRow.id,
            actorUsername: userRow.username || identifier,
            action: 'auth.admin_login_failed',
            targetType: 'user',
            targetId: userRow.id,
            after: { failedLogins: nextFailed, locked: nextLockUntil > now },
            ip,
            userAgent: String(req.headers['user-agent'] || ''),
            requestId: getRequestId(req),
          }).catch(() => {});
        }
        res.status(401).json({ error: 'Invalid username/email or password' });
        return;
      }

      const status = String(userRow.status || 'active');
      if (status !== 'active') {
        if (isAdmin) {
          res.status(401).json({ error: 'Invalid username/email or password' });
        } else {
          res.status(403).json({ error: 'This account has been suspended.' });
        }
        return;
      }

      await clearFailedLoginsAndStampAuth(userRow.id, now);
      const record = mapUserRow({ ...userRow, last_auth_at: now });

      if (isAdmin) {
        const adminRole = role as AdminRole;
        const mustChange = Boolean(userRow.must_change_password);
        const totpEnabled = Boolean(userRow.totp_enabled);
        const require2fa = isAdmin2faRequired();

        if (mustChange) {
          const challengeToken = createAdminOnboardingChallenge({
            userId: userRow.id,
            username: userRow.username || identifier,
            role: adminRole,
            step: 'CHANGE_PASSWORD',
            clientType: 'web',
          });
          res.json({
            requiresAdminOnboarding: true,
            step: 'CHANGE_PASSWORD',
            challengeToken,
            role: adminRole,
            requires2fa: require2fa,
            userPreview: {
              name: record.user.name,
              username: record.user.username,
              avatarUrl: record.user.avatarUrl,
            },
          });
          return;
        }

        if (require2fa && !totpEnabled) {
          const enroll = await beginAdminTwoFactorEnrollment(userRow);
          const challengeToken = createAdminOnboardingChallenge({
            userId: userRow.id,
            username: userRow.username || identifier,
            role: adminRole,
            step: 'SETUP_2FA',
            clientType: 'web',
          });
          res.json({
            requiresAdminOnboarding: true,
            step: 'SETUP_2FA',
            challengeToken,
            role: adminRole,
            secret: enroll.secret,
            otpauthUri: enroll.otpauthUri,
            qrDataUrl: enroll.qrDataUrl,
            userPreview: {
              name: record.user.name,
              username: record.user.username,
              avatarUrl: record.user.avatarUrl,
            },
          });
          return;
        }

        if (require2fa || totpEnabled) {
          const methods = { totp: true, passkey: false };
          const challengeToken = createTwoFactorChallenge({
            userId: userRow.id,
            methods,
          });
          res.json({
            requiresTwoFactor: true,
            challengeToken,
            methods,
            role: adminRole,
            userPreview: {
              name: record.user.name,
              username: record.user.username,
              avatarUrl: record.user.avatarUrl,
            },
          });
          return;
        }

        const session = await createTypedSessionForUserId(userRow.id, 'web');
        if (!session) {
          res.status(401).json({ error: 'Invalid username/email or password' });
          return;
        }
        const csrfToken = setAdminSessionCookies(req, res, session.token);
        await recordAuditLog({
          actorId: userRow.id,
          actorUsername: userRow.username || userRow.id,
          action: 'auth.admin_login',
          targetType: 'session',
          targetId: userRow.id,
          ip,
          userAgent: String(req.headers['user-agent'] || ''),
          requestId: getRequestId(req),
        });
        res.json({
          user: session.record.user,
          theme: session.record.theme,
          chatBg: session.record.chatBg,
          csrfToken,
        });
        return;
      }

      // Standard non-admin user
      const userPasskeys = await listUserPasskeys(userRow.id);
      const hasPasskey = userPasskeys.length > 0;
      const userTotpEnabled = Boolean(userRow.totp_enabled);
      if (userTotpEnabled || hasPasskey) {
        const methods = { totp: userTotpEnabled, passkey: hasPasskey };
        const challengeToken = createTwoFactorChallenge({
          userId: userRow.id,
          methods,
        });
        res.json({
          requiresTwoFactor: true,
          challengeToken,
          methods,
          userPreview: {
            name: record.user.name,
            username: record.user.username,
            avatarUrl: record.user.avatarUrl,
          },
        });
        return;
      }

      const clientType = isNative ? 'native' : 'web';
      const session = await createTypedSessionForUserId(userRow.id, clientType);
      if (!session) {
        res.status(401).json({ error: 'Invalid username/email or password' });
        return;
      }
      setStandardSessionCookie(res, session.token);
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

  // Admin onboarding step 1: forced password change
  app.post('/api/auth/admin-onboarding/change-password', async (req, res, next) => {
    try {
      if (isNativeClientRequest(req)) {
        res.status(401).json({ error: 'Invalid or expired challenge.' });
        return;
      }
      const challengeToken = typeof req.body?.challengeToken === 'string' ? req.body.challengeToken : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

      const challenge = getAdminOnboardingChallenge(challengeToken);
      if (!challenge || challenge.step !== 'CHANGE_PASSWORD') {
        res.status(401).json({ error: 'Password setup session expired. Please sign in again.' });
        return;
      }
      if (newPassword !== confirmPassword) {
        res.status(400).json({ error: 'Passwords do not match.' });
        return;
      }
      const pwCheck = validateAdminPasswordPolicy(newPassword, challenge.username);
      if ('error' in pwCheck) {
        res.status(400).json({ error: pwCheck.error });
        return;
      }

      const exec = getDefaultExecutor();
      const userRow = await exec.get<any>('SELECT * FROM users WHERE id = ?', [challenge.userId]);
      if (!userRow || !isAdminRole(userRow.role) || String(userRow.status || 'active') !== 'active') {
        consumeAdminOnboardingChallenge(challengeToken);
        res.status(401).json({ error: 'Account unavailable.' });
        return;
      }

      await completeAdminPasswordChange(userRow.id, newPassword);
      await recordAuditLog({
        actorId: userRow.id,
        actorUsername: userRow.username || userRow.id,
        action: 'admin.password_changed',
        targetType: 'user',
        targetId: userRow.id,
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      const require2fa = isAdmin2faRequired();
      const totpEnabled = Boolean(userRow.totp_enabled);

      if (require2fa && !totpEnabled) {
        const enroll = await beginAdminTwoFactorEnrollment(userRow);
        updateAdminOnboardingStep(challengeToken, 'SETUP_2FA');
        res.json({
          step: 'SETUP_2FA',
          challengeToken,
          secret: enroll.secret,
          otpauthUri: enroll.otpauthUri,
          qrDataUrl: enroll.qrDataUrl,
        });
        return;
      }

      consumeAdminOnboardingChallenge(challengeToken);

      if (require2fa || totpEnabled) {
        const methods = { totp: true, passkey: false };
        const tfaToken = createTwoFactorChallenge({ userId: userRow.id, methods });
        res.json({
          step: 'VERIFY_2FA',
          requiresTwoFactor: true,
          challengeToken: tfaToken,
          methods,
        });
        return;
      }

      const session = await createTypedSessionForUserId(userRow.id, 'web');
      if (!session) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      const csrfToken = setAdminSessionCookies(req, res, session.token);
      await recordAuditLog({
        actorId: userRow.id,
        actorUsername: userRow.username || userRow.id,
        action: 'auth.admin_login',
        targetType: 'session',
        targetId: userRow.id,
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });
      res.json({
        step: 'COMPLETE',
        user: session.record.user,
        theme: session.record.theme,
        chatBg: session.record.chatBg,
        csrfToken,
      });
    } catch (err) {
      next(err);
    }
  });

  // Admin onboarding step 2: mandatory TOTP 2FA enrollment (10 recovery codes)
  app.post('/api/auth/admin-onboarding/verify-2fa', async (req, res, next) => {
    try {
      if (isNativeClientRequest(req)) {
        res.status(401).json({ error: 'Invalid or expired challenge.' });
        return;
      }
      const challengeToken = typeof req.body?.challengeToken === 'string' ? req.body.challengeToken : '';
      const code = typeof req.body?.code === 'string' ? req.body.code : '';

      const challenge = getAdminOnboardingChallenge(challengeToken);
      if (!challenge || challenge.step !== 'SETUP_2FA') {
        res.status(401).json({ error: 'Two-factor setup session expired. Please sign in again.' });
        return;
      }

      const security = await getUserSecurityRow(challenge.userId);
      if (!security || !security.totpPendingSecret) {
        res.status(400).json({ error: 'Pending 2FA setup not found. Please sign in again.' });
        return;
      }

      const secret = decryptAdminTotpSecret(security.totpPendingSecret);
      if (!secret) {
        res.status(400).json({ error: 'Pending 2FA setup expired. Please sign in again.' });
        return;
      }

      const check = verifyTotpCode(secret, code);
      if (!check.valid) {
        res.status(400).json({ error: 'Invalid 6-digit authenticator code. Try again.' });
        return;
      }

      const { plainCodes, hashedJson } = generateBackupCodes(10);
      await enableUserTotp({
        userId: security.id,
        encryptedSecret: encryptAdminTotpSecret(secret),
        hashedBackupCodesJson: hashedJson,
        lastStep: check.step,
      });
      await updateUserLastAuthAt(security.id, Date.now());
      consumeAdminOnboardingChallenge(challengeToken);

      const session = await createTypedSessionForUserId(security.id, 'web');
      if (!session) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      const csrfToken = setAdminSessionCookies(req, res, session.token);

      await recordAuditLog({
        actorId: security.id,
        actorUsername: security.username || security.id,
        action: 'admin.2fa_enrolled',
        targetType: 'user',
        targetId: security.id,
        after: { totpEnabled: true, recoveryCodesCount: plainCodes.length },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({
        step: 'RECOVERY_CODES',
        backupCodes: plainCodes,
        user: session.record.user,
        theme: session.record.theme,
        chatBg: session.record.chatBg,
        csrfToken,
      });
    } catch (err) {
      next(err);
    }
  });

  // Intercept 2FA verify-login to enforce TOTP_ENC_KEY decryption + admin web cookie + native block
  app.post('/api/auth/2fa/verify-login', async (req, res, next) => {
    try {
      const challengeToken = typeof req.body?.challengeToken === 'string' ? req.body.challengeToken : '';
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      const pending = peekTwoFactorChallenge(challengeToken);
      if (!pending) {
        res.status(401).json({ error: 'Verification session expired. Please sign in again.' });
        return;
      }

      const exec = getDefaultExecutor();
      const userRow = await exec.get<any>('SELECT * FROM users WHERE id = ?', [pending.userId]);
      if (!userRow) {
        consumeTwoFactorChallenge(challengeToken);
        res.status(401).json({ error: 'Verification session expired. Please sign in again.' });
        return;
      }

      const isAdmin = isAdminRole(userRow.role);
      const isNative = isNativeClientRequest(req);
      if (isAdmin && isNative) {
        consumeTwoFactorChallenge(challengeToken);
        res.status(401).json({ error: 'Invalid username/email or password' });
        return;
      }
      if (String(userRow.status || 'active') !== 'active') {
        consumeTwoFactorChallenge(challengeToken);
        res.status(401).json({ error: 'Account unavailable.' });
        return;
      }

      if (!isAdmin) {
        const clientType = isNative ? 'native' : 'web';
        const origJson = res.json.bind(res);
        res.json = ((body: any) => {
          if (res.statusCode < 400 && body && typeof body.token === 'string' && body.token) {
            markSessionClientType(body.token, clientType).catch(() => {});
          }
          return origJson(body);
        }) as typeof res.json;
        next();
        return;
      }

      if (!Boolean(userRow.totp_enabled)) {
        consumeTwoFactorChallenge(challengeToken);
        res.status(401).json({ error: 'Two-factor configuration not found.' });
        return;
      }

      let verified = false;
      let usedBackupCode = false;
      const secret = decryptAdminTotpSecret(userRow.totp_secret || '');
      if (secret) {
        const check = verifyTotpCode(secret, code, Number(userRow.totp_last_step || 0));
        if (check.valid) {
          verified = true;
          await updateUserTotpLastStep(userRow.id, check.step);
        }
      }
      if (!verified) {
        const backupCheck = consumeBackupCode(userRow.totp_backup_codes || '[]', code);
        if (backupCheck.matched) {
          verified = true;
          usedBackupCode = true;
          await replaceUserTotpBackupCodes(userRow.id, backupCheck.remainingJson);
        }
      }
      if (!verified) {
        res.status(401).json({ error: 'Invalid authenticator or backup code. Please try again.' });
        return;
      }

      consumeTwoFactorChallenge(challengeToken);
      await clearFailedLoginsAndStampAuth(userRow.id, Date.now());
      const session = await createTypedSessionForUserId(userRow.id, 'web');
      if (!session) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const csrfToken = setAdminSessionCookies(req, res, session.token);
      await recordAuditLog({
        actorId: userRow.id,
        actorUsername: userRow.username || userRow.id,
        action: 'auth.admin_login',
        targetType: 'session',
        targetId: userRow.id,
        after: { usedBackupCode },
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: getRequestId(req),
      });

      res.json({
        user: session.record.user,
        theme: session.record.theme,
        chatBg: session.record.chatBg,
        usedBackupCode,
        csrfToken,
      });
    } catch (err) {
      next(err);
    }
  });

  // Prevent admins from disabling mandatory 2FA or signing in via passkey/OAuth without TOTP/web session
  app.post('/api/auth/2fa/disable', async (req, res, next) => {
    try {
      const bearer = req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim()
        : '';
      const cookieTokens = parseAllCookieValuesByName(req.headers.cookie, SESSION_COOKIE_NAME);
      const candidates = bearer ? [bearer] : cookieTokens;
      for (const token of candidates) {
        const record = await getUserByToken(token);
        if (record && isAdminRole(record.user.role) && isAdmin2faRequired()) {
          res.status(403).json({ error: 'Two-factor authentication is mandatory for admin accounts.' });
          return;
        }
      }
      next();
    } catch (err) {
      next(err);
    }
  });

  // Block passkey/OAuth from bypassing admin onboarding, 2FA, or native refusal
  app.post('/api/auth/passkey/login/verify', async (req, res, next) => {
    try {
      const credId = typeof req.body?.response?.id === 'string' ? req.body.response.id : '';
      if (credId) {
        const stored = await getPasskeyById(credId);
        if (stored) {
          const exec = getDefaultExecutor();
          const userRow = await exec.get<{ role: string }>(
            'SELECT role FROM users WHERE id = ?',
            [stored.userId]
          );
          if (userRow && isAdminRole(userRow.role)) {
            res.status(401).json({
              error: isNativeClientRequest(req)
                ? 'Invalid username/email or password'
                : 'Admin accounts must sign in with password and authenticator code.',
            });
            return;
          }
        }
      }
      const clientType = isNativeClientRequest(req) ? 'native' : 'web';
      const origJson = res.json.bind(res);
      res.json = ((body: any) => {
        if (res.statusCode < 400 && body && typeof body.token === 'string' && body.token) {
          markSessionClientType(body.token, clientType).catch(() => {});
        }
        return origJson(body);
      }) as typeof res.json;
      next();
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/oauth/exchange', async (req, res, next) => {
    try {
      const ticket = typeof req.body?.ticket === 'string' ? req.body.ticket : '';
      if (!ticket) {
        next();
        return;
      }
      const entry = consumeOAuthHandoffTicket(ticket);
      if (!entry) {
        res.status(401).json({ error: 'Sign-in link expired. Please try again.' });
        return;
      }
      const exec = getDefaultExecutor();
      const userRow = await exec.get<any>('SELECT * FROM users WHERE id = ?', [entry.userId]);
      if (!userRow || String(userRow.status || 'active') !== 'active') {
        res.status(401).json({ error: 'Invalid username/email or password' });
        return;
      }
      if (isAdminRole(userRow.role)) {
        res.status(401).json({
          error: isNativeClientRequest(req)
            ? 'Invalid username/email or password'
            : 'Admin accounts must sign in with password and authenticator code.',
        });
        return;
      }
      const clientType = isNativeClientRequest(req) ? 'native' : 'web';
      const session = await createTypedSessionForUserId(entry.userId, clientType);
      if (!session) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      setStandardSessionCookie(res, session.token);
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

  // Ensure session logout clears CSRF cookie too
  app.post('/api/auth/logout', (_req, res, next) => {
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      clearAdminCookies(_req, res);
      return origJson(body);
    }) as typeof res.json;
    next();
  });

  // Ensure /api/auth/me includes csrfToken for admin web sessions and rejects suspended users
  app.get('/api/auth/me', async (req, res, next) => {
    try {
      const bearer = req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim()
        : '';
      const cookieTokens = parseAllCookieValuesByName(req.headers.cookie, SESSION_COOKIE_NAME);
      const candidates = bearer ? [bearer] : cookieTokens;
      if (candidates.length === 0) {
        next();
        return;
      }
      let existing = null;
      for (const token of candidates) {
        const candidateRecord = await getUserByToken(token);
        if (candidateRecord) {
          existing = candidateRecord;
          break;
        }
      }
      if (!existing) {
        next();
        return;
      }
      const record = (await getUserWithLinkedProviders(existing.user.id)) || existing;
      if (record.user.status && record.user.status !== 'active') {
        res.status(401).json({ error: 'Invalid or expired session' });
        return;
      }
      if (isAdminRole(record.user.role)) {
        if (bearer || isNativeClientRequest(req)) {
          res.status(401).json({ error: 'Invalid or expired session' });
          return;
        }
        const csrfToken = ensureCsrfCookie(req, res);
        res.json({
          user: record.user,
          theme: record.theme,
          chatBg: record.chatBg,
          csrfToken,
        });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  });

  // Prevent admin accounts from bypassing 2FA/password policy via password-reset OTP
  app.post('/api/auth/reset-password', async (req, res, next) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (email) {
        const exec = getDefaultExecutor();
        const rows = await exec.all<{ role: string }>(
          'SELECT role FROM users WHERE LOWER(TRIM(email)) = ? AND is_anonymous = 0',
          [email]
        );
        if (rows.some((r) => isAdminRole(r.role))) {
          res.status(403).json({
            error: 'Staff accounts must reset credentials through an administrator.',
          });
          return;
        }
      }
      next();
    } catch (err) {
      next(err);
    }
  });

  // Tag normal registration/guest sessions with accurate client_type after response completes
  app.use(['/api/auth/register', '/api/auth/session'], (req, res, next) => {
    const clientType = isNativeClientRequest(req) ? 'native' : 'web';
    const origJson = res.json.bind(res);
    res.json = ((body: any) => {
      if (res.statusCode < 400 && body && typeof body.token === 'string' && body.token) {
        markSessionClientType(body.token, clientType).catch(() => {});
      }
      return origJson(body);
    }) as typeof res.json;
    next();
  });
}
