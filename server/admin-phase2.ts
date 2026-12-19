import crypto from 'node:crypto';
import {
  generateShortId,
  getDefaultExecutor,
  initDb,
  isPostgresMode,
  revokeAllSessionsForUser,
  withTransaction,
} from './db.ts';
import {
  isAdminRole,
  maskEmailForAudit,
  maskPhoneForAudit,
} from './admin.ts';
import type { UserRole, UserStatus } from '../types.ts';

// =========================================================================
// Runtime Hooks (WebSockets / Presence wired from server.ts)
// =========================================================================

export interface AdminRuntimeHooks {
  getRoomOnlineCount?: (roomId: string) => number;
  getOnlineRoomIds?: () => string[];
  disconnectUserSockets?: (userId: string) => void;
  evictUserFromRoom?: (roomId: string, userId: string) => void;
  closeRoomSockets?: (roomId: string) => void;
}

const runtimeHooks: AdminRuntimeHooks = {};

export function registerAdminRuntimeHooks(hooks: AdminRuntimeHooks): void {
  Object.assign(runtimeHooks, hooks);
}

export function getRoomOnlineCountSafe(roomId: string): number {
  return runtimeHooks.getRoomOnlineCount ? runtimeHooks.getRoomOnlineCount(roomId) : 0;
}

// =========================================================================
// Webhook Event Recording (used by Paystack webhook + Dashboard KPIs)
// =========================================================================

export async function recordPaystackWebhookEvent(input: {
  eventType: string;
  reference?: string;
  status: 'processed' | 'failed';
  errorMessage?: string;
  payloadJson?: string;
}): Promise<string> {
  await initDb();
  const exec = getDefaultExecutor();
  const id = crypto.randomUUID();
  const now = Date.now();
  await exec.run(
    `INSERT INTO paystack_webhook_events (
       id, event_type, reference, status, error_message, payload_json, received_at, processed_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      String(input.eventType || '').slice(0, 80),
      String(input.reference || '').slice(0, 120),
      input.status,
      String(input.errorMessage || '').slice(0, 500),
      String(input.payloadJson || '{}').slice(0, 32_000),
      now,
      now,
    ]
  );
  return id;
}

// =========================================================================
// Dashboard Aggregates (60-second in-memory cache)
// =========================================================================

export const ADMIN_DASHBOARD_CACHE_TTL_MS = 60_000;

export interface DashboardDailyPoint {
  date: string;
  signups: number;
  messages: number;
  calls: number;
  tipsKobo: number;
  platformRevenueKobo: number;
}

export interface AdminDashboardMetrics {
  range: {
    days: number;
    from: number;
    to: number;
    fromDate: string;
    toDate: string;
  };
  kpis: {
    totalUsers: number;
    anonymousUsers: number;
    suspendedUsers: number;
    bannedUsers: number;
    newSignups7d: number;
    newSignups30d: number;
    dau: number;
    wau: number;
    mau: number;
    activeSessions: number;
    totalRooms: number;
    activeRooms: number;
    expiredRooms: number;
    archivedRooms: number;
    liveBroadcastRooms: number;
    onlineRoomsNow: number;
    pushSubscriptions: number;
    failedWebhooks: number;
    totalWebhooks: number;
    openReports: number;
    messagesInRange: number;
    callsInRange: number;
    messagesAllTime: number;
    callsAllTime: number;
    totalThemes: number;
  };
  revenue: {
    tipsKobo: number;
    topupsKobo: number;
    platformFeeKobo: number;
    themeSalesKobo: number;
    totalKobo: number;
    rangeTipsKobo: number;
    rangePlatformFeeKobo: number;
    rangeThemeSalesKobo: number;
    walletsCount: number;
    walletBalanceKobo: number;
  } | null;
  recentUsers: Array<{
    id: string;
    name: string;
    username: string;
    role: UserRole;
    isAnonymous: boolean;
    createdAt: number;
  }>;
  recentRooms: Array<{
    id: string;
    name: string;
    type: 'PRIVATE' | 'GROUP';
    isDirect: boolean;
    isArchived: boolean;
    memberCount: number;
    createdAt: number;
  }>;
  recentAudit: Array<{
    id: string;
    at: number;
    actorUsername: string;
    action: string;
    targetType: string;
    targetId: string;
  }> | null;
  series: DashboardDailyPoint[];
  cachedAt: number;
  cacheTtlSec: number;
}

const dashboardCache = new Map<string, { expiresAt: number; data: AdminDashboardMetrics }>();

export function clearDashboardCache(): void {
  dashboardCache.clear();
}

function utcDateIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function dayBucketExpr(columnName: string): string {
  if (isPostgresMode()) {
    return `TO_CHAR(TO_TIMESTAMP(${columnName} / 1000.0) AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
  }
  return `strftime('%Y-%m-%d', ${columnName} / 1000, 'unixepoch')`;
}

function resolveDashboardRange(input: { days?: number; from?: string; to?: string }) {
  const now = Date.now();
  const msPerDay = 24 * 60 * 60 * 1000;

  let toMs = now;
  if (input.to) {
    const parsedTo = Date.parse(`${input.to}T23:59:59.999Z`);
    if (Number.isFinite(parsedTo)) toMs = parsedTo;
  }

  let days = Math.min(90, Math.max(1, Math.round(input.days || 14)));
  let fromMs = Date.UTC(
    new Date(toMs).getUTCFullYear(),
    new Date(toMs).getUTCMonth(),
    new Date(toMs).getUTCDate()
  ) - (days - 1) * msPerDay;

  if (input.from) {
    const parsedFrom = Date.parse(`${input.from}T00:00:00.000Z`);
    if (Number.isFinite(parsedFrom) && parsedFrom <= toMs) {
      const spanDays = Math.min(90, Math.max(1, Math.ceil((toMs - parsedFrom + 1) / msPerDay)));
      days = spanDays;
      fromMs = parsedFrom;
      const maxSpanStart = toMs - (days - 1) * msPerDay;
      if (fromMs < maxSpanStart) {
        fromMs = Date.UTC(
          new Date(maxSpanStart).getUTCFullYear(),
          new Date(maxSpanStart).getUTCMonth(),
          new Date(maxSpanStart).getUTCDate()
        );
      }
    }
  }

  const fromDate = utcDateIso(fromMs);
  const toDate = utcDateIso(toMs);
  return { days, fromMs, toMs, fromDate, toDate };
}

export async function getAdminDashboardMetrics(input: {
  days?: number;
  from?: string;
  to?: string;
  includeRevenue: boolean;
  includeAudit?: boolean;
  forceRefresh?: boolean;
}): Promise<AdminDashboardMetrics> {
  await initDb();
  const range = resolveDashboardRange(input);
  const includeAudit = Boolean(input.includeAudit);
  const cacheKey = `${range.fromDate}:${range.toDate}:${input.includeRevenue ? '1' : '0'}:${includeAudit ? '1' : '0'}`;
  const now = Date.now();
  if (!input.forceRefresh) {
    const cached = dashboardCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }
  }

  const exec = getDefaultExecutor();
  const dayMs = 24 * 60 * 60 * 1000;
  const cut1d = now - dayMs;
  const cut7d = now - 7 * dayMs;
  const cut30d = now - 30 * dayMs;

  const [
    userAgg,
    roomAgg,
    pushAgg,
    reportAgg,
    webhookAgg,
    allTimeAgg,
    signupSeries,
    messageSeries,
    callSeries,
    recentUserRows,
    recentRoomRows,
    recentAuditRows,
  ] = await Promise.all([
    exec.get<any>(
      `SELECT
         SUM(CASE WHEN is_anonymous = 0 THEN 1 ELSE 0 END) AS total_users,
         SUM(CASE WHEN is_anonymous != 0 THEN 1 ELSE 0 END) AS anon_users,
         SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) AS suspended_users,
         SUM(CASE WHEN status = 'banned' THEN 1 ELSE 0 END) AS banned_users,
         SUM(CASE WHEN is_anonymous = 0 AND created_at >= ? THEN 1 ELSE 0 END) AS signups_7d,
         SUM(CASE WHEN is_anonymous = 0 AND created_at >= ? THEN 1 ELSE 0 END) AS signups_30d,
         SUM(CASE WHEN last_seen >= ? THEN 1 ELSE 0 END) AS dau,
         SUM(CASE WHEN last_seen >= ? THEN 1 ELSE 0 END) AS wau,
         SUM(CASE WHEN last_seen >= ? THEN 1 ELSE 0 END) AS mau
       FROM users`,
      [cut7d, cut30d, cut1d, cut7d, cut30d]
    ),
    exec.get<any>(
      `SELECT
         COUNT(*) AS total_rooms,
         SUM(CASE WHEN COALESCE(is_archived, 0) = 0 AND (expires_at IS NULL OR expires_at > ?) THEN 1 ELSE 0 END) AS active_rooms,
         SUM(CASE WHEN COALESCE(is_archived, 0) = 0 AND expires_at IS NOT NULL AND expires_at <= ? THEN 1 ELSE 0 END) AS expired_rooms,
         SUM(CASE WHEN COALESCE(is_archived, 0) = 1 THEN 1 ELSE 0 END) AS archived_rooms,
         SUM(CASE WHEN COALESCE(is_archived, 0) = 0 AND is_broadcast = 1 THEN 1 ELSE 0 END) AS live_broadcasts
       FROM rooms`,
      [now, now]
    ),
    exec.get<{ cnt: number | string }>('SELECT COUNT(*) AS cnt FROM push_subscriptions'),
    exec.get<{ cnt: number | string }>(
      "SELECT COUNT(*) AS cnt FROM user_reports WHERE COALESCE(status, 'open') = 'open'"
    ),
    exec.get<any>(
      `SELECT
         COUNT(*) AS total_webhooks,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_webhooks
       FROM paystack_webhook_events`
    ),
    exec.get<any>(
      `SELECT
         (SELECT COUNT(*) FROM messages WHERE is_deleted = 0) AS messages_all,
         (SELECT COUNT(*) FROM call_logs) AS calls_all,
         (SELECT COUNT(*) FROM user_sessions WHERE revoked_at IS NULL AND expires_at > ?) AS active_sessions,
         (SELECT COUNT(*) FROM themes) AS total_themes`,
      [now]
    ),
    exec.all<{ day: string; cnt: number | string }>(
      `SELECT ${dayBucketExpr('created_at')} AS day, COUNT(*) AS cnt
       FROM users
       WHERE is_anonymous = 0 AND created_at >= ? AND created_at <= ?
       GROUP BY day`,
      [range.fromMs, range.toMs]
    ),
    exec.all<{ day: string; cnt: number | string }>(
      `SELECT ${dayBucketExpr('timestamp')} AS day, COUNT(*) AS cnt
       FROM messages
       WHERE is_deleted = 0 AND timestamp >= ? AND timestamp <= ?
       GROUP BY day`,
      [range.fromMs, range.toMs]
    ),
    exec.all<{ day: string; cnt: number | string }>(
      `SELECT ${dayBucketExpr('started_at')} AS day, COUNT(*) AS cnt
       FROM call_logs
       WHERE started_at >= ? AND started_at <= ?
       GROUP BY day`,
      [range.fromMs, range.toMs]
    ),
    exec.all<any>(
      `SELECT id, name, username, role, is_anonymous, created_at
       FROM users
       ORDER BY created_at DESC
       LIMIT 6`
    ),
    exec.all<any>(
      `SELECT r.id, r.name, r.type, r.is_direct, COALESCE(r.is_archived, 0) AS is_archived, r.created_at,
              (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = r.id) AS member_count
       FROM rooms r
       ORDER BY r.created_at DESC
       LIMIT 6`
    ),
    includeAudit
      ? exec.all<any>(
          `SELECT id, at, actor_username, action, target_type, target_id
           FROM admin_audit_log
           ORDER BY at DESC
           LIMIT 6`
        )
      : Promise.resolve(null),
  ]);

  let revenueData: AdminDashboardMetrics['revenue'] = null;
  const tipsByDay = new Map<string, number>();
  const platformRevByDay = new Map<string, number>();

  if (input.includeRevenue) {
    const [tipTotals, topupTotals, walletTotals, revTotals, tipRange, revRange, tipSeries, revSeries] = await Promise.all([
      exec.get<{ total: number | string }>(
        "SELECT COALESCE(SUM(amount_kobo), 0) AS total FROM tip_transactions WHERE kind = 'TIP' AND status = 'SUCCESS'"
      ),
      exec.get<{ total: number | string }>(
        "SELECT COALESCE(SUM(amount_kobo), 0) AS total FROM tip_transactions WHERE kind = 'TOPUP' AND status = 'SUCCESS'"
      ),
      exec.get<{ cnt: number | string; balance: number | string }>(
        'SELECT COUNT(*) AS cnt, COALESCE(SUM(balance_kobo), 0) AS balance FROM user_wallets'
      ),
      exec.get<{ fee_total: number | string; theme_total: number | string }>(
        `SELECT
           COALESCE(SUM(CASE WHEN item_type NOT IN ('VIDEO_THEME', 'BUBBLE_STYLE', 'THEME') THEN amount_kobo ELSE 0 END), 0) AS fee_total,
           COALESCE(SUM(CASE WHEN item_type IN ('VIDEO_THEME', 'BUBBLE_STYLE', 'THEME') THEN amount_kobo ELSE 0 END), 0) AS theme_total
         FROM platform_revenue`
      ),
      exec.get<{ total: number | string }>(
        "SELECT COALESCE(SUM(amount_kobo), 0) AS total FROM tip_transactions WHERE kind = 'TIP' AND status = 'SUCCESS' AND created_at >= ? AND created_at <= ?",
        [range.fromMs, range.toMs]
      ),
      exec.get<{ fee_total: number | string; theme_total: number | string }>(
        `SELECT
           COALESCE(SUM(CASE WHEN item_type NOT IN ('VIDEO_THEME', 'BUBBLE_STYLE', 'THEME') THEN amount_kobo ELSE 0 END), 0) AS fee_total,
           COALESCE(SUM(CASE WHEN item_type IN ('VIDEO_THEME', 'BUBBLE_STYLE', 'THEME') THEN amount_kobo ELSE 0 END), 0) AS theme_total
         FROM platform_revenue
         WHERE created_at >= ? AND created_at <= ?`,
        [range.fromMs, range.toMs]
      ),
      exec.all<{ day: string; total: number | string }>(
        `SELECT ${dayBucketExpr('created_at')} AS day, COALESCE(SUM(amount_kobo), 0) AS total
         FROM tip_transactions
         WHERE kind = 'TIP' AND status = 'SUCCESS' AND created_at >= ? AND created_at <= ?
         GROUP BY day`,
        [range.fromMs, range.toMs]
      ),
      exec.all<{ day: string; total: number | string }>(
        `SELECT ${dayBucketExpr('created_at')} AS day, COALESCE(SUM(amount_kobo), 0) AS total
         FROM platform_revenue
         WHERE created_at >= ? AND created_at <= ?
         GROUP BY day`,
        [range.fromMs, range.toMs]
      ),
    ]);

    const tipsKobo = Number(tipTotals?.total || 0);
    const topupsKobo = Number(topupTotals?.total || 0);
    const platformFeeKobo = Number(revTotals?.fee_total || 0);
    const themeSalesKobo = Number(revTotals?.theme_total || 0);
    revenueData = {
      tipsKobo,
      topupsKobo,
      platformFeeKobo,
      themeSalesKobo,
      totalKobo: tipsKobo + platformFeeKobo + themeSalesKobo,
      rangeTipsKobo: Number(tipRange?.total || 0),
      rangePlatformFeeKobo: Number(revRange?.fee_total || 0),
      rangeThemeSalesKobo: Number(revRange?.theme_total || 0),
      walletsCount: Number(walletTotals?.cnt || 0),
      walletBalanceKobo: Number(walletTotals?.balance || 0),
    };

    for (const row of tipSeries) {
      tipsByDay.set(String(row.day), Number(row.total || 0));
    }
    for (const row of revSeries) {
      platformRevByDay.set(String(row.day), Number(row.total || 0));
    }
  }

  const signupsByDay = new Map<string, number>();
  for (const row of signupSeries) signupsByDay.set(String(row.day), Number(row.cnt || 0));

  const messagesByDay = new Map<string, number>();
  let messagesInRange = 0;
  for (const row of messageSeries) {
    const c = Number(row.cnt || 0);
    messagesByDay.set(String(row.day), c);
    messagesInRange += c;
  }

  const callsByDay = new Map<string, number>();
  let callsInRange = 0;
  for (const row of callSeries) {
    const c = Number(row.cnt || 0);
    callsByDay.set(String(row.day), c);
    callsInRange += c;
  }

  const series: DashboardDailyPoint[] = [];
  const startUtcDay = Date.UTC(
    new Date(range.fromMs).getUTCFullYear(),
    new Date(range.fromMs).getUTCMonth(),
    new Date(range.fromMs).getUTCDate()
  );
  const endUtcDay = Date.UTC(
    new Date(range.toMs).getUTCFullYear(),
    new Date(range.toMs).getUTCMonth(),
    new Date(range.toMs).getUTCDate()
  );
  for (let d = startUtcDay; d <= endUtcDay; d += dayMs) {
    const iso = utcDateIso(d);
    series.push({
      date: iso,
      signups: signupsByDay.get(iso) || 0,
      messages: messagesByDay.get(iso) || 0,
      calls: callsByDay.get(iso) || 0,
      tipsKobo: tipsByDay.get(iso) || 0,
      platformRevenueKobo: platformRevByDay.get(iso) || 0,
    });
  }

  const onlineRoomsNow = runtimeHooks.getOnlineRoomIds ? runtimeHooks.getOnlineRoomIds().length : 0;

  const result: AdminDashboardMetrics = {
    range: {
      days: range.days,
      from: range.fromMs,
      to: range.toMs,
      fromDate: range.fromDate,
      toDate: range.toDate,
    },
    kpis: {
      totalUsers: Number(userAgg?.total_users || 0),
      anonymousUsers: Number(userAgg?.anon_users || 0),
      suspendedUsers: Number(userAgg?.suspended_users || 0),
      bannedUsers: Number(userAgg?.banned_users || 0),
      newSignups7d: Number(userAgg?.signups_7d || 0),
      newSignups30d: Number(userAgg?.signups_30d || 0),
      dau: Number(userAgg?.dau || 0),
      wau: Number(userAgg?.wau || 0),
      mau: Number(userAgg?.mau || 0),
      activeSessions: Number(allTimeAgg?.active_sessions || 0),
      totalRooms: Number(roomAgg?.total_rooms || 0),
      activeRooms: Number(roomAgg?.active_rooms || 0),
      expiredRooms: Number(roomAgg?.expired_rooms || 0),
      archivedRooms: Number(roomAgg?.archived_rooms || 0),
      liveBroadcastRooms: Number(roomAgg?.live_broadcasts || 0),
      onlineRoomsNow,
      pushSubscriptions: Number(pushAgg?.cnt || 0),
      failedWebhooks: Number(webhookAgg?.failed_webhooks || 0),
      totalWebhooks: Number(webhookAgg?.total_webhooks || 0),
      openReports: Number(reportAgg?.cnt || 0),
      messagesInRange,
      callsInRange,
      messagesAllTime: Number(allTimeAgg?.messages_all || 0),
      callsAllTime: Number(allTimeAgg?.calls_all || 0),
      totalThemes: Number(allTimeAgg?.total_themes || 0),
    },
    revenue: revenueData,
    recentUsers: (recentUserRows || []).map((row) => ({
      id: String(row.id),
      name: String(row.name || ''),
      username: row.username ? String(row.username) : '',
      role: String(row.role || 'user') as UserRole,
      isAnonymous: Boolean(row.is_anonymous),
      createdAt: Number(row.created_at || 0),
    })),
    recentRooms: (recentRoomRows || []).map((row) => ({
      id: String(row.id),
      name: String(row.name || ''),
      type: (String(row.type || 'PRIVATE').toUpperCase() === 'GROUP' ? 'GROUP' : 'PRIVATE') as 'PRIVATE' | 'GROUP',
      isDirect: Boolean(row.is_direct),
      isArchived: Boolean(row.is_archived),
      memberCount: Number(row.member_count || 0),
      createdAt: Number(row.created_at || 0),
    })),
    recentAudit: recentAuditRows
      ? recentAuditRows.map((row) => ({
          id: String(row.id),
          at: Number(row.at || 0),
          actorUsername: String(row.actor_username || ''),
          action: String(row.action || ''),
          targetType: String(row.target_type || ''),
          targetId: String(row.target_id || ''),
        }))
      : null,
    series,
    cachedAt: now,
    cacheTtlSec: Math.round(ADMIN_DASHBOARD_CACHE_TTL_MS / 1000),
  };

  dashboardCache.set(cacheKey, { expiresAt: now + ADMIN_DASHBOARD_CACHE_TTL_MS, data: result });
  if (dashboardCache.size > 40) {
    const firstKey = dashboardCache.keys().next().value;
    if (firstKey) dashboardCache.delete(firstKey);
  }
  return result;
}

// =========================================================================
// Users Management (Masked PII, Reveal, Moderation, Kenya DPA Anonymization)
// =========================================================================

const SORTABLE_USER_COLUMNS: Record<string, string> = {
  createdAt: 'created_at',
  lastSeen: 'last_seen',
  username: 'username_lower',
  name: 'name',
  role: 'role',
  status: 'status',
};

const VALID_USER_ROLES = new Set<string>([
  'user',
  'super_admin',
  'admin',
  'moderator',
  'support',
  'finance',
]);
const VALID_USER_STATUSES = new Set<string>(['active', 'suspended', 'banned']);

export interface AdminUserListItem {
  id: string;
  name: string;
  username: string;
  maskedEmail: string;
  maskedPhone: string;
  hasEmail: boolean;
  hasPhone: boolean;
  role: UserRole;
  status: UserStatus;
  isAnonymous: boolean;
  isVerified: boolean;
  totpEnabled: boolean;
  lastSeen: number;
  createdAt: number;
}

export async function listAdminUsers(input: {
  q?: string;
  status?: string;
  role?: string;
  createdFrom?: string;
  createdTo?: string;
  sortBy?: string;
  sortDir?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ items: AdminUserListItem[]; total: number; page: number; pageSize: number }> {
  await initDb();
  const exec = getDefaultExecutor();

  const whereParts: string[] = ['1 = 1'];
  const params: unknown[] = [];

  const q = (input.q || '').trim().toLowerCase();
  if (q) {
    whereParts.push(
      "(LOWER(id) LIKE ? OR LOWER(name) LIKE ? OR LOWER(COALESCE(username, '')) LIKE ? OR LOWER(email) LIKE ?)"
    );
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }

  if (input.status && VALID_USER_STATUSES.has(input.status)) {
    whereParts.push('status = ?');
    params.push(input.status);
  }
  if (input.role && VALID_USER_ROLES.has(input.role)) {
    whereParts.push('role = ?');
    params.push(input.role);
  }
  if (input.createdFrom) {
    const ms = Date.parse(`${input.createdFrom}T00:00:00.000Z`);
    if (Number.isFinite(ms)) {
      whereParts.push('created_at >= ?');
      params.push(ms);
    }
  }
  if (input.createdTo) {
    const ms = Date.parse(`${input.createdTo}T23:59:59.999Z`);
    if (Number.isFinite(ms)) {
      whereParts.push('created_at <= ?');
      params.push(ms);
    }
  }

  const sortCol = SORTABLE_USER_COLUMNS[input.sortBy || 'createdAt'] || 'created_at';
  const sortDir = String(input.sortDir || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const page = Math.max(1, Math.round(input.page || 1));
  const pageSize = Math.min(100, Math.max(5, Math.round(input.pageSize || 20)));
  const offset = (page - 1) * pageSize;

  const whereSql = whereParts.join(' AND ');
  const countRow = await exec.get<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM users WHERE ${whereSql}`,
    params
  );
  const total = Number(countRow?.cnt || 0);

  const rows = await exec.all<any>(
    `SELECT id, name, username, email, phone, role, status, is_anonymous,
            premium_expires_at, totp_enabled, last_seen, created_at
     FROM users
     WHERE ${whereSql}
     ORDER BY ${sortCol} ${sortDir}, id ASC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const now = Date.now();
  const items: AdminUserListItem[] = rows.map((row) => {
    const rawEmail = String(row.email || '');
    const rawPhone = String(row.phone || '');
    return {
      id: String(row.id),
      name: String(row.name || ''),
      username: row.username ? String(row.username) : '',
      maskedEmail: rawEmail ? maskEmailForAudit(rawEmail) : '',
      maskedPhone: rawPhone ? maskPhoneForAudit(rawPhone) : '',
      hasEmail: Boolean(rawEmail.trim()),
      hasPhone: Boolean(rawPhone.trim()),
      role: (row.role || 'user') as UserRole,
      status: (row.status || 'active') as UserStatus,
      isAnonymous: Boolean(row.is_anonymous),
      isVerified: Number(row.premium_expires_at || 0) > now,
      totpEnabled: Boolean(row.totp_enabled),
      lastSeen: Number(row.last_seen || 0),
      createdAt: Number(row.created_at || 0),
    };
  });

  return { items, total, page, pageSize };
}

export async function getAdminUserDetail(userId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<any>(
    `SELECT id, name, username, email, phone, location, bio, vibe, avatar_url,
            is_anonymous, role, status, must_change_password, totp_enabled,
            premium_expires_at, failed_logins, locked_until,
            last_seen, last_auth_at, created_at, updated_at
     FROM users
     WHERE id = ?`,
    [userId]
  );
  if (!row) return null;

  const now = Date.now();
  const [
    sessionsRows,
    friendCountRow,
    roomCountRow,
    messageCountRow,
    pushCountRow,
    passkeyCountRow,
    oauthRows,
    walletRow,
    purchaseRows,
    reportRows,
  ] = await Promise.all([
    exec.all<any>(
      `SELECT token_hash, client_type, created_at, expires_at, last_active_at, revoked_at
       FROM user_sessions
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 20`,
      [userId]
    ),
    exec.get<{ cnt: number | string }>(
      "SELECT COUNT(*) AS cnt FROM friendships WHERE (user_a_id = ? OR user_b_id = ?) AND status = 'ACCEPTED'",
      [userId, userId]
    ),
    exec.get<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM room_members WHERE user_id = ?',
      [userId]
    ),
    exec.get<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM messages WHERE sender_id = ? AND is_deleted = 0',
      [userId]
    ),
    exec.get<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE user_id = ?',
      [userId]
    ),
    exec.get<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM user_passkeys WHERE user_id = ?',
      [userId]
    ),
    exec.all<{ provider: string; created_at: number | string }>(
      'SELECT provider, created_at FROM user_oauth_accounts WHERE user_id = ?',
      [userId]
    ),
    exec.get<any>(
      'SELECT currency, balance_kobo, total_received_kobo, total_sent_kobo, total_withdrawn_kobo, payout_method, payout_account_number FROM user_wallets WHERE user_id = ?',
      [userId]
    ),
    exec.all<any>(
      `SELECT id, reference, kind, provider, item_type, item_id, amount_kobo, currency, status, channel, created_at
       FROM tip_transactions
       WHERE sender_id = ?
       ORDER BY created_at DESC
       LIMIT 25`,
      [userId]
    ),
    exec.all<any>(
      `SELECT ur.id, ur.reporter_id, u.username AS reporter_username, u.name AS reporter_name,
              ur.room_id, ur.reason, ur.details, COALESCE(ur.status, 'open') AS status,
              ur.message_id, ur.message_excerpt, ur.created_at
       FROM user_reports ur
       LEFT JOIN users u ON u.id = ur.reporter_id
       WHERE ur.reported_id = ?
       ORDER BY ur.created_at DESC
       LIMIT 25`,
      [userId]
    ),
  ]);

  const rawEmail = String(row.email || '');
  const rawPhone = String(row.phone || '');

  const sessions = sessionsRows.map((s) => {
    const expiresAt = Number(s.expires_at || 0);
    const revokedAt = s.revoked_at ? Number(s.revoked_at) : null;
    return {
      sessionIdPrefix: String(s.token_hash || '').slice(0, 8),
      clientType: String(s.client_type || 'web'),
      createdAt: Number(s.created_at || 0),
      lastActiveAt: Number(s.last_active_at || s.created_at || 0),
      expiresAt,
      revokedAt,
      isActive: !revokedAt && expiresAt > now,
    };
  });

  return {
    profile: {
      id: String(row.id),
      name: String(row.name || ''),
      username: row.username ? String(row.username) : '',
      maskedEmail: rawEmail ? maskEmailForAudit(rawEmail) : '',
      maskedPhone: rawPhone ? maskPhoneForAudit(rawPhone) : '',
      hasEmail: Boolean(rawEmail.trim()),
      hasPhone: Boolean(rawPhone.trim()),
      location: String(row.location || ''),
      bio: String(row.bio || ''),
      vibe: String(row.vibe || ''),
      avatarUrl: String(row.avatar_url || ''),
      isAnonymous: Boolean(row.is_anonymous),
      role: (row.role || 'user') as UserRole,
      status: (row.status || 'active') as UserStatus,
      mustChangePassword: Boolean(row.must_change_password),
      totpEnabled: Boolean(row.totp_enabled),
      isVerified: Number(row.premium_expires_at || 0) > now,
      premiumExpiresAt: Number(row.premium_expires_at || 0),
      failedLogins: Number(row.failed_logins || 0),
      lockedUntil: Number(row.locked_until || 0),
      lastSeen: Number(row.last_seen || 0),
      lastAuthAt: Number(row.last_auth_at || 0),
      createdAt: Number(row.created_at || 0),
      updatedAt: Number(row.updated_at || 0),
    },
    counts: {
      friends: Number(friendCountRow?.cnt || 0),
      rooms: Number(roomCountRow?.cnt || 0),
      messages: Number(messageCountRow?.cnt || 0),
      pushSubscriptions: Number(pushCountRow?.cnt || 0),
      passkeys: Number(passkeyCountRow?.cnt || 0),
      activeSessions: sessions.filter((s) => s.isActive).length,
    },
    linkedProviders: oauthRows.map((o) => ({
      provider: String(o.provider),
      createdAt: Number(o.created_at || 0),
    })),
    sessions,
    wallet: walletRow
      ? {
          currency: String(walletRow.currency || 'KES'),
          balanceKobo: Number(walletRow.balance_kobo || 0),
          totalReceivedKobo: Number(walletRow.total_received_kobo || 0),
          totalSentKobo: Number(walletRow.total_sent_kobo || 0),
          totalWithdrawnKobo: Number(walletRow.total_withdrawn_kobo || 0),
          payoutMethod: String(walletRow.payout_method || ''),
          maskedPayoutAccount: walletRow.payout_account_number
            ? maskPhoneForAudit(String(walletRow.payout_account_number))
            : '',
        }
      : null,
    purchases: purchaseRows.map((p) => ({
      id: String(p.id),
      reference: String(p.reference),
      kind: String(p.kind),
      provider: String(p.provider),
      itemType: String(p.item_type || ''),
      itemId: String(p.item_id || ''),
      amountKobo: Number(p.amount_kobo || 0),
      currency: String(p.currency || 'KES'),
      status: String(p.status),
      channel: String(p.channel || ''),
      createdAt: Number(p.created_at || 0),
    })),
    reportsAgainst: reportRows.map((r) => ({
      id: String(r.id),
      reporterId: String(r.reporter_id),
      reporterUsername: String(r.reporter_username || r.reporter_name || ''),
      roomId: r.room_id ? String(r.room_id) : null,
      reason: String(r.reason),
      details: String(r.details || ''),
      status: String(r.status || 'open'),
      hasAttachedMessage: Boolean(r.message_id || r.message_excerpt),
      createdAt: Number(r.created_at || 0),
    })),
  };
}

export async function revealAdminUserPii(userId: string): Promise<{
  id: string;
  email: string;
  phone: string;
} | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<{ id: string; email: string | null; phone: string | null }>(
    'SELECT id, email, phone FROM users WHERE id = ?',
    [userId]
  );
  if (!row) return null;
  return {
    id: String(row.id),
    email: String(row.email || ''),
    phone: String(row.phone || ''),
  };
}

export async function updateAdminUserStatus(input: {
  targetUserId: string;
  nextStatus: UserStatus;
  actorId: string;
  actorRole: UserRole;
}): Promise<
  | { ok: true; previousStatus: UserStatus; nextStatus: UserStatus }
  | { ok: false; status: number; error: string }
> {
  await initDb();
  if (input.targetUserId === input.actorId && input.nextStatus !== 'active') {
    return { ok: false, status: 400, error: 'You cannot suspend or ban your own account.' };
  }

  const exec = getDefaultExecutor();
  const target = await exec.get<{ id: string; role: string; status: string }>(
    'SELECT id, role, status FROM users WHERE id = ?',
    [input.targetUserId]
  );
  if (!target) {
    return { ok: false, status: 404, error: 'User not found.' };
  }

  if (isAdminRole(target.role) && input.actorRole !== 'super_admin') {
    return {
      ok: false,
      status: 403,
      error: 'Only a super_admin can change the status of staff accounts.',
    };
  }
  if (target.role === 'super_admin' && input.nextStatus !== 'active') {
    const superCount = await exec.get<{ cnt: number | string }>(
      "SELECT COUNT(*) AS cnt FROM users WHERE role = 'super_admin' AND status = 'active'"
    );
    if (Number(superCount?.cnt || 0) <= 1) {
      return { ok: false, status: 400, error: 'Cannot suspend or ban the last active super_admin.' };
    }
  }

  const previousStatus = (target.status || 'active') as UserStatus;
  await exec.run('UPDATE users SET status = ?, updated_at = ? WHERE id = ?', [
    input.nextStatus,
    Date.now(),
    input.targetUserId,
  ]);

  if (input.nextStatus !== 'active') {
    await revokeAllSessionsForUser(input.targetUserId);
    runtimeHooks.disconnectUserSockets?.(input.targetUserId);
  }
  clearDashboardCache();

  return { ok: true, previousStatus, nextStatus: input.nextStatus };
}

export async function forceLogoutAdminUser(targetUserId: string): Promise<boolean> {
  await initDb();
  const exec = getDefaultExecutor();
  const target = await exec.get<{ id: string }>('SELECT id FROM users WHERE id = ?', [targetUserId]);
  if (!target) return false;
  await revokeAllSessionsForUser(targetUserId);
  runtimeHooks.disconnectUserSockets?.(targetUserId);
  return true;
}

export async function anonymizeAdminUser(input: {
  targetUserId: string;
  actorId: string;
  confirmPhrase: string;
}): Promise<
  | { ok: true; userId: string }
  | { ok: false; status: number; error: string }
> {
  if (input.targetUserId === input.actorId) {
    return { ok: false, status: 400, error: 'You cannot delete/anonymize your own account.' };
  }

  const result = await withTransaction(async (exec) => {
    const target = await exec.get<{
      id: string;
      username: string | null;
      role: string;
    }>('SELECT id, username, role FROM users WHERE id = ?', [input.targetUserId]);
    if (!target) {
      return { ok: false as const, status: 404, error: 'User not found.' };
    }
    if (isAdminRole(target.role)) {
      return {
        ok: false as const,
        status: 400,
        error: 'Demote this staff account to a normal user before anonymizing.',
      };
    }

    const expectedLabel = target.username ? `DELETE @${target.username}` : `DELETE ${target.id}`;
    if (
      input.confirmPhrase.trim() !== expectedLabel &&
      input.confirmPhrase.trim() !== `DELETE ${target.id}`
    ) {
      return {
        ok: false as const,
        status: 400,
        error: `Type "${expectedLabel}" to confirm permanent PII removal.`,
      };
    }

    const now = Date.now();
    // Kenya DPA 2019 compliant anonymization: strip direct & indirect PII across all tables
    await exec.run(
      `UPDATE users
       SET name = 'Deleted User',
           username = NULL,
           username_lower = NULL,
           email = '',
           phone = '',
           location = '',
           bio = '',
           vibe = '',
           password_hash = '',
           avatar_url = '',
           wa_bot_enabled = 0,
           wa_bot_webhook = '',
           wa_bot_api_key = '',
           e2ee_public_key = '',
           e2ee_key_fingerprint = '',
           e2ee_key_backup = '',
           totp_enabled = 0,
           totp_secret = '',
           totp_pending_secret = '',
           totp_backup_codes = '[]',
           token_hash = NULL,
           is_anonymous = 1,
           role = 'user',
           status = 'banned',
           updated_at = ?
       WHERE id = ?`,
      [now, input.targetUserId]
    );

    await exec.run('DELETE FROM user_sessions WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM user_oauth_accounts WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM user_passkeys WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM password_reset_otps WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM push_subscriptions WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM moment_views WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM moment_reactions WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM moments WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM chat_theme_videos WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM chat_theme_images WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM friendships WHERE user_a_id = ? OR user_b_id = ?', [
      input.targetUserId,
      input.targetUserId,
    ]);
    await exec.run('DELETE FROM close_friends WHERE user_id = ? OR friend_id = ?', [
      input.targetUserId,
      input.targetUserId,
    ]);
    await exec.run('DELETE FROM blocked_users WHERE blocker_id = ? OR blocked_id = ?', [
      input.targetUserId,
      input.targetUserId,
    ]);
    await exec.run('DELETE FROM room_members WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM user_room_prefs WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM room_read_receipts WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM room_join_requests WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM scheduled_messages WHERE sender_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM starred_messages WHERE user_id = ?', [input.targetUserId]);
    await exec.run('DELETE FROM view_once_media_recipients WHERE user_id = ?', [input.targetUserId]);

    await exec.run(
      `UPDATE messages
       SET sender_name = 'Deleted User',
           sender_username = ''
       WHERE sender_id = ?`,
      [input.targetUserId]
    );
    await exec.run(
      `UPDATE user_wallets
       SET payout_method = '',
           payout_account_name = '',
           payout_account_number = '',
           payout_bank_code = '',
           paystack_recipient_code = '',
           updated_at = ?
       WHERE user_id = ?`,
      [now, input.targetUserId]
    );
    await exec.run(
      `UPDATE wallet_payouts
       SET account_name = 'Deleted User',
           account_number = '',
           paystack_recipient_code = '',
           updated_at = ?
       WHERE user_id = ?`,
      [now, input.targetUserId]
    );
    await exec.run(
      `UPDATE wallet_ledger
       SET counterparty_name = 'Deleted User',
           counterparty_username = ''
       WHERE counterparty_id = ?`,
      [input.targetUserId]
    );

    return { ok: true as const, userId: input.targetUserId };
  });

  if (result.ok) {
    runtimeHooks.disconnectUserSockets?.(input.targetUserId);
    clearDashboardCache();
  }
  return result;
}

// =========================================================================
// Report-Scoped Message Inspection (Audit-logged, never browsable otherwise)
// =========================================================================

export async function getAdminReportAttachedMessage(reportId: string): Promise<
  | { ok: false; status: number; error: string }
  | {
      ok: true;
      reportId: string;
      reportedId: string;
      roomId: string | null;
      messageId: string | null;
      content: string;
      senderName: string;
      senderUsername: string;
      timestamp: number;
      type: string;
    }
> {
  await initDb();
  const exec = getDefaultExecutor();
  const report = await exec.get<{
    id: string;
    reported_id: string;
    room_id: string | null;
    message_id: string | null;
    message_excerpt: string | null;
    created_at: number | string;
  }>(
    'SELECT id, reported_id, room_id, message_id, message_excerpt, created_at FROM user_reports WHERE id = ?',
    [reportId]
  );
  if (!report) {
    return { ok: false, status: 404, error: 'Report not found.' };
  }

  if (report.message_id) {
    const msg = await exec.get<{
      id: string;
      room_id: string;
      content: string;
      sender_name: string;
      sender_username: string;
      timestamp: number | string;
      type: string;
    }>(
      'SELECT id, room_id, content, sender_name, sender_username, timestamp, type FROM messages WHERE id = ?',
      [report.message_id]
    );
    if (msg) {
      return {
        ok: true,
        reportId: String(report.id),
        reportedId: String(report.reported_id),
        roomId: String(msg.room_id),
        messageId: String(msg.id),
        content: String(msg.content || ''),
        senderName: String(msg.sender_name || ''),
        senderUsername: String(msg.sender_username || ''),
        timestamp: Number(msg.timestamp || 0),
        type: String(msg.type || 'TEXT'),
      };
    }
  }

  if (report.message_excerpt && report.message_excerpt.trim()) {
    return {
      ok: true,
      reportId: String(report.id),
      reportedId: String(report.reported_id),
      roomId: report.room_id ? String(report.room_id) : null,
      messageId: report.message_id ? String(report.message_id) : null,
      content: String(report.message_excerpt),
      senderName: '',
      senderUsername: '',
      timestamp: Number(report.created_at || 0),
      type: 'TEXT',
    };
  }

  return {
    ok: false,
    status: 404,
    error: 'This report has no attached message.',
  };
}

// =========================================================================
// Rooms Moderation (Metadata & Members only — NEVER browsable messages)
// =========================================================================

const SORTABLE_ROOM_COLUMNS: Record<string, string> = {
  createdAt: 'r.created_at',
  name: 'r.name',
  memberCount: 'member_count',
  expiresAt: 'r.expires_at',
};

export interface AdminRoomListItem {
  id: string;
  joinCode: string;
  name: string;
  type: 'PRIVATE' | 'GROUP';
  isDirect: boolean;
  isBroadcast: boolean;
  requiresApproval: boolean;
  isArchived: boolean;
  archivedAt: number | null;
  ownerId: string;
  ownerName: string;
  ownerUsername: string;
  memberCount: number;
  onlineCount: number;
  openReportCount: number;
  createdAt: number;
  expiresAt: number;
}

export async function listAdminRooms(input: {
  q?: string;
  type?: string;
  status?: string;
  sortBy?: string;
  sortDir?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ items: AdminRoomListItem[]; total: number; page: number; pageSize: number }> {
  await initDb();
  const exec = getDefaultExecutor();

  const whereParts: string[] = ['1 = 1'];
  const params: unknown[] = [];

  const q = (input.q || '').trim().toLowerCase();
  if (q) {
    whereParts.push(
      "(LOWER(r.id) LIKE ? OR LOWER(COALESCE(r.join_code, '')) LIKE ? OR LOWER(r.name) LIKE ? OR LOWER(COALESCE(u.username, '')) LIKE ? OR LOWER(COALESCE(u.name, '')) LIKE ?)"
    );
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }

  if (input.type === 'DIRECT') {
    whereParts.push('r.is_direct = 1');
  } else if (input.type === 'GROUP') {
    whereParts.push("r.type = 'GROUP' AND COALESCE(r.is_direct, 0) = 0");
  } else if (input.type === 'PRIVATE') {
    whereParts.push("r.type = 'PRIVATE' AND COALESCE(r.is_direct, 0) = 0");
  }

  if (input.status === 'archived') {
    whereParts.push('COALESCE(r.is_archived, 0) = 1');
  } else if (input.status === 'active') {
    whereParts.push('COALESCE(r.is_archived, 0) = 0');
  }

  const sortCol = SORTABLE_ROOM_COLUMNS[input.sortBy || 'createdAt'] || 'r.created_at';
  const sortDir = String(input.sortDir || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const page = Math.max(1, Math.round(input.page || 1));
  const pageSize = Math.min(100, Math.max(5, Math.round(input.pageSize || 20)));
  const offset = (page - 1) * pageSize;

  const whereSql = whereParts.join(' AND ');
  const countRow = await exec.get<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt
     FROM rooms r
     LEFT JOIN users u ON u.id = r.created_by
     WHERE ${whereSql}`,
    params
  );
  const total = Number(countRow?.cnt || 0);

  const rows = await exec.all<any>(
    `SELECT r.id, r.join_code, r.name, r.type, r.is_direct, r.is_broadcast,
            r.requires_approval, COALESCE(r.is_archived, 0) AS is_archived,
            r.archived_at, r.created_by, r.created_at, r.expires_at,
            u.name AS owner_name, u.username AS owner_username,
            (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = r.id) AS member_count,
            (SELECT COUNT(*) FROM user_reports ur WHERE ur.room_id = r.id AND COALESCE(ur.status, 'open') = 'open') AS open_report_count
     FROM rooms r
     LEFT JOIN users u ON u.id = r.created_by
     WHERE ${whereSql}
     ORDER BY ${sortCol} ${sortDir}, r.id ASC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const items: AdminRoomListItem[] = rows.map((row) => {
    const createdAt = Number(row.created_at || 0);
    const expiresAt = Number(row.expires_at || createdAt + 48 * 60 * 60 * 1000);
    return {
      id: String(row.id),
      joinCode: String(row.join_code || row.id),
      name: String(row.name || ''),
      type: row.type === 'GROUP' ? 'GROUP' : 'PRIVATE',
      isDirect: Boolean(row.is_direct),
      isBroadcast: Boolean(row.is_broadcast),
      requiresApproval: Boolean(row.requires_approval),
      isArchived: Boolean(row.is_archived),
      archivedAt: row.archived_at ? Number(row.archived_at) : null,
      ownerId: String(row.created_by || ''),
      ownerName: String(row.owner_name || ''),
      ownerUsername: String(row.owner_username || ''),
      memberCount: Number(row.member_count || 0),
      onlineCount: getRoomOnlineCountSafe(String(row.id)),
      openReportCount: Number(row.open_report_count || 0),
      createdAt,
      expiresAt,
    };
  });

  return { items, total, page, pageSize };
}

export async function getAdminRoomDetail(roomId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  const row = await exec.get<any>(
    `SELECT r.*, u.name AS owner_name, u.username AS owner_username
     FROM rooms r
     LEFT JOIN users u ON u.id = r.created_by
     WHERE r.id = ?`,
    [cleanId]
  );
  if (!row) return null;

  let adminIds: string[] = [];
  try {
    const parsed = JSON.parse(row.admin_ids || '[]');
    if (Array.isArray(parsed)) adminIds = parsed.map(String);
  } catch {
    adminIds = [];
  }

  const [memberRows, reportRows] = await Promise.all([
    exec.all<any>(
      `SELECT rm.user_id, rm.joined_at, u.name, u.username, u.avatar_url, u.role, u.status
       FROM room_members rm
       INNER JOIN users u ON u.id = rm.user_id
       WHERE rm.room_id = ?
       ORDER BY rm.joined_at ASC`,
      [cleanId]
    ),
    exec.all<any>(
      `SELECT ur.id, ur.reporter_id, rep.username AS reporter_username,
              ur.reported_id, tgt.username AS reported_username,
              ur.reason, ur.details, COALESCE(ur.status, 'open') AS status,
              ur.message_id, ur.message_excerpt, ur.created_at
       FROM user_reports ur
       LEFT JOIN users rep ON rep.id = ur.reporter_id
       LEFT JOIN users tgt ON tgt.id = ur.reported_id
       WHERE ur.room_id = ?
       ORDER BY ur.created_at DESC
       LIMIT 25`,
      [cleanId]
    ),
  ]);

  const createdAt = Number(row.created_at || 0);
  return {
    room: {
      id: String(row.id),
      joinCode: String(row.join_code || row.id),
      name: String(row.name || ''),
      type: row.type === 'GROUP' ? 'GROUP' : 'PRIVATE',
      isDirect: Boolean(row.is_direct),
      isBroadcast: Boolean(row.is_broadcast),
      requiresApproval: Boolean(row.requires_approval),
      allowMemberApproval: Boolean(row.allow_member_approval),
      isArchived: Boolean(row.is_archived),
      archivedAt: row.archived_at ? Number(row.archived_at) : null,
      ownerId: String(row.created_by || ''),
      ownerName: String(row.owner_name || ''),
      ownerUsername: String(row.owner_username || ''),
      onlineCount: getRoomOnlineCountSafe(cleanId),
      createdAt,
      expiresAt: Number(row.expires_at || createdAt + 48 * 60 * 60 * 1000),
    },
    members: memberRows.map((m) => ({
      userId: String(m.user_id),
      name: String(m.name || ''),
      username: String(m.username || ''),
      avatarUrl: String(m.avatar_url || ''),
      role: (m.role || 'user') as UserRole,
      status: (m.status || 'active') as UserStatus,
      isOwner: String(m.user_id) === String(row.created_by),
      isRoomAdmin: adminIds.includes(String(m.user_id)),
      joinedAt: Number(m.joined_at || 0),
    })),
    reports: reportRows.map((r) => ({
      id: String(r.id),
      reporterId: String(r.reporter_id),
      reporterUsername: String(r.reporter_username || ''),
      reportedId: String(r.reported_id),
      reportedUsername: String(r.reported_username || ''),
      reason: String(r.reason),
      details: String(r.details || ''),
      status: String(r.status || 'open'),
      hasAttachedMessage: Boolean(r.message_id || r.message_excerpt),
      createdAt: Number(r.created_at || 0),
    })),
  };
}

export async function archiveAdminRoom(roomId: string): Promise<
  | { ok: true; roomId: string; wasArchived: boolean; archivedAt: number }
  | { ok: false; status: number; error: string }
> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  const room = await exec.get<{ id: string; is_archived: number }>(
    'SELECT id, COALESCE(is_archived, 0) AS is_archived FROM rooms WHERE id = ?',
    [cleanId]
  );
  if (!room) {
    return { ok: false, status: 404, error: 'Room not found.' };
  }
  const now = Date.now();
  await exec.run(
    `UPDATE rooms
     SET is_archived = 1,
         archived_at = ?,
         is_broadcast = 0,
         broadcast_empty_since = NULL
     WHERE id = ?`,
    [now, cleanId]
  );
  runtimeHooks.closeRoomSockets?.(cleanId);
  clearDashboardCache();
  return {
    ok: true,
    roomId: cleanId,
    wasArchived: Boolean(room.is_archived),
    archivedAt: now,
  };
}

export async function rotateAdminRoomJoinCode(roomId: string): Promise<
  | { ok: true; roomId: string; previousJoinCode: string; joinCode: string }
  | { ok: false; status: number; error: string }
> {
  const cleanId = roomId.trim().toUpperCase();
  return withTransaction(async (exec) => {
    const room = await exec.get<{
      id: string;
      join_code: string | null;
      is_direct: number;
      is_archived: number;
    }>(
      'SELECT id, join_code, is_direct, COALESCE(is_archived, 0) AS is_archived FROM rooms WHERE id = ?',
      [cleanId]
    );
    if (!room) {
      return { ok: false as const, status: 404, error: 'Room not found.' };
    }
    if (room.is_direct) {
      return { ok: false as const, status: 400, error: 'Direct 1:1 chats do not have join codes.' };
    }
    if (room.is_archived) {
      return { ok: false as const, status: 400, error: 'Cannot rotate join code for an archived room.' };
    }

    const previousJoinCode = String(room.join_code || room.id);
    let nextCode = '';
    for (let i = 0; i < 16; i += 1) {
      const candidate = generateShortId(6);
      if (candidate === previousJoinCode || candidate === room.id) continue;
      const collision = await exec.get(
        'SELECT 1 FROM rooms WHERE id = ? OR join_code = ?',
        [candidate, candidate]
      );
      if (!collision) {
        nextCode = candidate;
        break;
      }
    }
    if (!nextCode) {
      nextCode = generateShortId(8);
    }

    await exec.run('UPDATE rooms SET join_code = ? WHERE id = ?', [nextCode, cleanId]);
    return {
      ok: true as const,
      roomId: cleanId,
      previousJoinCode,
      joinCode: nextCode,
    };
  });
}

export async function removeAdminRoomMember(
  roomId: string,
  targetUserId: string
): Promise<
  | { ok: true; roomId: string; userId: string }
  | { ok: false; status: number; error: string }
> {
  const cleanId = roomId.trim().toUpperCase();
  const result = await withTransaction(async (exec) => {
    const room = await exec.get<{ id: string; created_by: string; admin_ids: string; is_direct: number }>(
      'SELECT id, created_by, admin_ids, is_direct FROM rooms WHERE id = ?',
      [cleanId]
    );
    if (!room) {
      return { ok: false as const, status: 404, error: 'Room not found.' };
    }
    if (room.is_direct) {
      return { ok: false as const, status: 400, error: 'Cannot remove participants from a direct 1:1 chat.' };
    }
    if (room.created_by === targetUserId) {
      return { ok: false as const, status: 400, error: 'Cannot remove the room owner. Archive the room instead.' };
    }

    const del = await exec.run('DELETE FROM room_members WHERE room_id = ? AND user_id = ?', [
      cleanId,
      targetUserId,
    ]);
    if (del.changes === 0) {
      return { ok: false as const, status: 404, error: 'User is not a member of this room.' };
    }

    await exec.run('DELETE FROM room_join_requests WHERE room_id = ? AND user_id = ?', [
      cleanId,
      targetUserId,
    ]);

    try {
      const parsed = JSON.parse(room.admin_ids || '[]');
      if (Array.isArray(parsed) && parsed.includes(targetUserId)) {
        const nextAdmins = parsed.filter((id) => id !== targetUserId);
        await exec.run('UPDATE rooms SET admin_ids = ? WHERE id = ?', [
          JSON.stringify(nextAdmins),
          cleanId,
        ]);
      }
    } catch {
      // ignore malformed admin_ids
    }

    return { ok: true as const, roomId: cleanId, userId: targetUserId };
  });

  if (result.ok) {
    runtimeHooks.evictUserFromRoom?.(cleanId, targetUserId);
  }
  return result;
}

// =========================================================================
// Join-Code & Archived-Room Pre-Route Resolver Helper
// =========================================================================

export async function resolveJoinTargetByCode(codeInput: string): Promise<
  | { status: 'OK'; roomId: string }
  | { status: 'ARCHIVED' }
  | { status: 'ROTATED_AWAY' }
  | { status: 'PASS_THROUGH' }
> {
  const code = codeInput.trim().toUpperCase();
  if (!code) return { status: 'PASS_THROUGH' };
  await initDb();
  const exec = getDefaultExecutor();

  const byJoinCode = await exec.get<{ id: string; is_archived: number }>(
    'SELECT id, COALESCE(is_archived, 0) AS is_archived FROM rooms WHERE join_code = ?',
    [code]
  );
  if (byJoinCode) {
    if (byJoinCode.is_archived) return { status: 'ARCHIVED' };
    return { status: 'OK', roomId: String(byJoinCode.id) };
  }

  const byId = await exec.get<{ id: string; join_code: string | null; is_archived: number }>(
    'SELECT id, join_code, COALESCE(is_archived, 0) AS is_archived FROM rooms WHERE id = ?',
    [code]
  );
  if (!byId) return { status: 'PASS_THROUGH' };
  if (byId.is_archived) return { status: 'ARCHIVED' };
  if (byId.join_code && byId.join_code.trim() !== '' && byId.join_code.trim().toUpperCase() !== code) {
    return { status: 'ROTATED_AWAY' };
  }
  return { status: 'PASS_THROUGH' };
}

export async function isRoomArchived(roomId: string): Promise<boolean> {
  const clean = roomId.trim().toUpperCase();
  if (!clean) return false;
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<{ is_archived: number }>(
    'SELECT COALESCE(is_archived, 0) AS is_archived FROM rooms WHERE id = ?',
    [clean]
  );
  return Boolean(row?.is_archived);
}

// =========================================================================
// Audit Log Filtering + Safe CSV Export
// =========================================================================

export interface AuditQueryFilters {
  actor?: string;
  action?: string;
  target?: string;
  q?: string;
  dateFrom?: string;
  dateTo?: string;
}

export function buildAuditWhereClause(filters: AuditQueryFilters): {
  whereSql: string;
  params: unknown[];
} {
  const whereParts: string[] = ['1 = 1'];
  const params: unknown[] = [];

  const actor = (filters.actor || '').trim().toLowerCase();
  const action = (filters.action || '').trim().toLowerCase();
  const target = (filters.target || '').trim().toLowerCase();
  const q = (filters.q || '').trim().toLowerCase();

  if (actor) {
    whereParts.push('(LOWER(actor_username) LIKE ? OR LOWER(actor_id) = ?)');
    params.push(`%${actor}%`, actor);
  }
  if (action) {
    whereParts.push('LOWER(action) LIKE ?');
    params.push(`%${action}%`);
  }
  if (target) {
    whereParts.push('(LOWER(target_id) LIKE ? OR LOWER(target_type) LIKE ?)');
    params.push(`%${target}%`, `%${target}%`);
  }
  if (q) {
    whereParts.push(
      '(LOWER(actor_username) LIKE ? OR LOWER(action) LIKE ? OR LOWER(target_id) LIKE ? OR LOWER(target_type) LIKE ?)'
    );
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }
  if (filters.dateFrom) {
    const ms = Date.parse(`${filters.dateFrom}T00:00:00.000Z`);
    if (Number.isFinite(ms)) {
      whereParts.push('at >= ?');
      params.push(ms);
    }
  }
  if (filters.dateTo) {
    const ms = Date.parse(`${filters.dateTo}T23:59:59.999Z`);
    if (Number.isFinite(ms)) {
      whereParts.push('at <= ?');
      params.push(ms);
    }
  }

  return { whereSql: whereParts.join(' AND '), params };
}

function escapeCsvCell(raw: unknown): string {
  let str = raw === null || raw === undefined ? '' : String(raw);
  // Neutralize spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function exportAdminAuditCsv(filters: AuditQueryFilters): Promise<string> {
  await initDb();
  const exec = getDefaultExecutor();
  const { whereSql, params } = buildAuditWhereClause(filters);
  const rows = await exec.all<any>(
    `SELECT id, at, actor_id, actor_username, action, target_type, target_id,
            before_json, after_json, ip, user_agent, request_id
     FROM admin_audit_log
     WHERE ${whereSql}
     ORDER BY at DESC
     LIMIT 10000`,
    params
  );

  const header = [
    'id',
    'timestamp_iso',
    'timestamp_ms',
    'actor_id',
    'actor_username',
    'action',
    'target_type',
    'target_id',
    'before_json',
    'after_json',
    'ip',
    'request_id',
  ].join(',');

  const lines = rows.map((row) =>
    [
      row.id,
      new Date(Number(row.at || 0)).toISOString(),
      row.at,
      row.actor_id,
      row.actor_username,
      row.action,
      row.target_type,
      row.target_id,
      row.before_json || '',
      row.after_json || '',
      row.ip || '',
      row.request_id || '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [header, ...lines].join('\r\n');
}
