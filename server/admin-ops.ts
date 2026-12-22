import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RoomServiceClient } from 'livekit-server-sdk';
import {
  deletePushSubscriptionByEndpoint,
  getDefaultExecutor,
  initDb,
  withTransaction,
} from './db.ts';
import { updateAdminUserStatus } from './admin-phase2.ts';
import { listDefaultBotDefinitions, registerBotPromptResolver } from './gemini.ts';
import { getVapidPublicKey, sendWebPushBatch } from './mediaAndPush.ts';
import { parseApkManifestMeta } from './apk-meta.ts';
import type { UserRole } from '../types.ts';

// =========================================================================
// Live Runtime Hook for Warnings / Banners over WebSockets
// =========================================================================

export interface OpsRuntimeNotifier {
  sendWarningToUser?: (userId: string, payload: { reportId: string; message: string }) => void;
  broadcastBannerUpdate?: () => void;
}

const opsRuntime: OpsRuntimeNotifier = {};

export function registerOpsRuntimeNotifier(hooks: OpsRuntimeNotifier): void {
  Object.assign(opsRuntime, hooks);
}

// =========================================================================
// 1. Unified User-Facing Reports + Admin Moderation Queue
// =========================================================================

export type ReportTargetType = 'user' | 'message' | 'room';
export type ReportQueueStatus = 'open' | 'in_review' | 'resolved' | 'dismissed';
export type ReportOutcomeAction = 'warn' | 'suspend' | 'ban' | 'dismiss';

export async function createUnifiedReport(input: {
  reporterId: string;
  targetType: ReportTargetType;
  reportedUserId?: string;
  roomId?: string;
  messageId?: string;
  reason: string;
  details?: string;
}): Promise<
  | { ok: true; reportId: string; targetType: ReportTargetType }
  | { ok: false; status: number; error: string }
> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanReason = input.reason.trim().slice(0, 64);
  if (!cleanReason) {
    return { ok: false, status: 400, error: 'Select a reason for this report.' };
  }
  const cleanDetails = (input.details || '').trim().slice(0, 500);
  const cleanRoomId = input.roomId ? input.roomId.trim().toUpperCase() : null;
  const cleanMessageId = input.messageId ? input.messageId.trim() : null;

  let resolvedReportedUserId = (input.reportedUserId || '').trim();
  let messageExcerpt = '';

  if (input.targetType === 'message') {
    if (!cleanMessageId) {
      return { ok: false, status: 400, error: 'messageId is required when reporting a message.' };
    }
    const msg = await exec.get<{
      id: string;
      room_id: string;
      sender_id: string;
      content: string;
    }>('SELECT id, room_id, sender_id, content FROM messages WHERE id = ?', [cleanMessageId]);
    if (!msg) {
      return { ok: false, status: 404, error: 'Reported message not found.' };
    }
    const isMember = await exec.get(
      'SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?',
      [msg.room_id, input.reporterId]
    );
    if (!isMember) {
      return { ok: false, status: 403, error: 'You cannot report messages in rooms you are not part of.' };
    }
    if (!resolvedReportedUserId) {
      resolvedReportedUserId = String(msg.sender_id);
    }
    messageExcerpt = String(msg.content || '').slice(0, 500);
  } else if (input.targetType === 'room') {
    if (!cleanRoomId) {
      return { ok: false, status: 400, error: 'roomId is required when reporting a room.' };
    }
    const room = await exec.get<{ id: string; created_by: string }>(
      'SELECT id, created_by FROM rooms WHERE id = ?',
      [cleanRoomId]
    );
    if (!room) {
      return { ok: false, status: 404, error: 'Room not found.' };
    }
    resolvedReportedUserId = String(room.created_by);
  }

  if (!resolvedReportedUserId) {
    return { ok: false, status: 400, error: 'Target user could not be resolved.' };
  }
  const targetUser = await exec.get<{ id: string }>('SELECT id FROM users WHERE id = ?', [
    resolvedReportedUserId,
  ]);
  if (!targetUser) {
    return { ok: false, status: 404, error: 'Reported user not found.' };
  }
  if (input.targetType === 'user' && resolvedReportedUserId === input.reporterId) {
    return { ok: false, status: 400, error: 'You cannot report yourself.' };
  }

  const reportId = crypto.randomUUID();
  await exec.run(
    `INSERT INTO user_reports (
       id, reporter_id, reported_id, room_id, message_id, message_excerpt,
       target_type, reason, details, status, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
    [
      reportId,
      input.reporterId,
      resolvedReportedUserId,
      cleanRoomId,
      cleanMessageId,
      messageExcerpt,
      input.targetType,
      cleanReason,
      cleanDetails,
      Date.now(),
    ]
  );

  return { ok: true, reportId, targetType: input.targetType };
}

export async function listAdminReports(filters: {
  status?: string;
  targetType?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}) {
  await initDb();
  const exec = getDefaultExecutor();
  const whereParts: string[] = ['1 = 1'];
  const params: unknown[] = [];

  if (
    filters.status &&
    ['open', 'in_review', 'resolved', 'dismissed'].includes(filters.status)
  ) {
    whereParts.push("COALESCE(ur.status, 'open') = ?");
    params.push(filters.status);
  }
  if (filters.targetType && ['user', 'message', 'room'].includes(filters.targetType)) {
    whereParts.push("COALESCE(ur.target_type, 'user') = ?");
    params.push(filters.targetType);
  }
  const q = (filters.q || '').trim().toLowerCase();
  if (q) {
    whereParts.push(
      "(LOWER(ur.id) LIKE ? OR LOWER(ur.reason) LIKE ? OR LOWER(COALESCE(rep.username, '')) LIKE ? OR LOWER(COALESCE(tgt.username, '')) LIKE ? OR LOWER(COALESCE(ur.room_id, '')) LIKE ?)"
    );
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }

  const page = Math.max(1, Math.round(filters.page || 1));
  const pageSize = Math.min(100, Math.max(5, Math.round(filters.pageSize || 20)));
  const offset = (page - 1) * pageSize;
  const whereSql = whereParts.join(' AND ');

  const countRow = await exec.get<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt
     FROM user_reports ur
     LEFT JOIN users rep ON rep.id = ur.reporter_id
     LEFT JOIN users tgt ON tgt.id = ur.reported_id
     WHERE ${whereSql}`,
    params
  );
  const total = Number(countRow?.cnt || 0);

  const rows = await exec.all<any>(
    `SELECT ur.*,
            rep.username AS reporter_username, rep.name AS reporter_name,
            tgt.username AS reported_username, tgt.name AS reported_name, tgt.status AS reported_status,
            asg.username AS assignee_username,
            rev.username AS reviewed_by_username,
            rm.name AS room_name
     FROM user_reports ur
     LEFT JOIN users rep ON rep.id = ur.reporter_id
     LEFT JOIN users tgt ON tgt.id = ur.reported_id
     LEFT JOIN users asg ON asg.id = ur.assignee_id
     LEFT JOIN users rev ON rev.id = ur.reviewed_by
     LEFT JOIN rooms rm ON rm.id = ur.room_id
     WHERE ${whereSql}
     ORDER BY CASE WHEN COALESCE(ur.status, 'open') = 'open' THEN 0 ELSE 1 END, ur.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  return {
    items: rows.map((r) => ({
      id: String(r.id),
      targetType: String(r.target_type || (r.message_id ? 'message' : 'user')) as ReportTargetType,
      reporterId: String(r.reporter_id),
      reporterUsername: String(r.reporter_username || r.reporter_name || ''),
      reportedId: String(r.reported_id),
      reportedUsername: String(r.reported_username || r.reported_name || ''),
      reportedUserStatus: String(r.reported_status || 'active'),
      roomId: r.room_id ? String(r.room_id) : null,
      roomName: r.room_name ? String(r.room_name) : null,
      messageId: r.message_id ? String(r.message_id) : null,
      hasAttachedMessage: Boolean(r.message_id || r.message_excerpt),
      reason: String(r.reason),
      details: String(r.details || ''),
      status: String(r.status || 'open') as ReportQueueStatus,
      assigneeId: r.assignee_id ? String(r.assignee_id) : null,
      assigneeUsername: r.assignee_username ? String(r.assignee_username) : null,
      outcome: String(r.outcome || ''),
      resolutionNote: String(r.resolution_note || ''),
      reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
      reviewedByUsername: r.reviewed_by_username ? String(r.reviewed_by_username) : null,
      reviewedAt: r.reviewed_at ? Number(r.reviewed_at) : null,
      createdAt: Number(r.created_at || 0),
    })),
    total,
    page,
    pageSize,
  };
}

export async function updateAdminReportReview(input: {
  reportId: string;
  actorId: string;
  actorRole: UserRole;
  assigneeId?: string | null;
  status?: ReportQueueStatus;
  outcome?: ReportOutcomeAction | '';
  resolutionNote?: string;
}): Promise<
  | {
      ok: true;
      reportId: string;
      previousStatus: string;
      nextStatus: string;
      outcome: string;
      reportedId: string;
    }
  | { ok: false; status: number; error: string }
> {
  await initDb();
  const exec = getDefaultExecutor();
  const report = await exec.get<any>('SELECT * FROM user_reports WHERE id = ?', [input.reportId]);
  if (!report) {
    return { ok: false, status: 404, error: 'Report not found.' };
  }

  const reportedId = String(report.reported_id);
  let nextStatus: ReportQueueStatus =
    input.status || (String(report.status || 'open') as ReportQueueStatus);
  const outcome = input.outcome || '';
  const note =
    typeof input.resolutionNote === 'string'
      ? input.resolutionNote.trim().slice(0, 500)
      : String(report.resolution_note || '');

  if (outcome === 'suspend' || outcome === 'ban') {
    const modRes = await updateAdminUserStatus({
      targetUserId: reportedId,
      nextStatus: outcome === 'ban' ? 'banned' : 'suspended',
      actorId: input.actorId,
      actorRole: input.actorRole,
    });
    if (!modRes.ok && 'error' in modRes) {
      return { ok: false, status: modRes.status, error: modRes.error };
    }
    nextStatus = 'resolved';
  } else if (outcome === 'warn') {
    nextStatus = 'resolved';
    opsRuntime.sendWarningToUser?.(reportedId, {
      reportId: String(report.id),
      message:
        note ||
        `Your account received a moderation warning regarding: ${String(report.reason)}.`,
    });
  } else if (outcome === 'dismiss') {
    nextStatus = 'dismissed';
  }

  let nextAssignee = report.assignee_id ? String(report.assignee_id) : null;
  if (input.assigneeId !== undefined) {
    nextAssignee = input.assigneeId ? input.assigneeId.trim() : null;
  }

  const now = Date.now();
  await exec.run(
    `UPDATE user_reports
     SET status = ?,
         assignee_id = ?,
         outcome = ?,
         resolution_note = ?,
         reviewed_by = ?,
         reviewed_at = ?
     WHERE id = ?`,
    [
      nextStatus,
      nextAssignee,
      outcome || String(report.outcome || ''),
      note,
      input.actorId,
      now,
      input.reportId,
    ]
  );

  return {
    ok: true,
    reportId: String(report.id),
    previousStatus: String(report.status || 'open'),
    nextStatus,
    outcome: outcome || String(report.outcome || ''),
    reportedId,
  };
}

// =========================================================================
// 2. Announcements (In-App Banner + Optional Web-Push & FCM + Scheduling)
// =========================================================================

export type AnnouncementSegment = 'all' | 'verified' | 'staff' | 'active_7d';
export type AnnouncementSeverity = 'info' | 'warning' | 'critical';

const announcementSendTimestamps: number[] = [];

export function checkAnnouncementRateLimit(): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxPerWindow = 5;
  while (announcementSendTimestamps.length > 0 && announcementSendTimestamps[0] <= now - windowMs) {
    announcementSendTimestamps.shift();
  }
  if (announcementSendTimestamps.length >= maxPerWindow) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((announcementSendTimestamps[0] + windowMs - now) / 1000)
    );
    return { ok: false, retryAfterSec };
  }
  return { ok: true };
}

function recordAnnouncementRateHit(): void {
  announcementSendTimestamps.push(Date.now());
}

async function resolveSegmentUserIds(segment: AnnouncementSegment): Promise<string[]> {
  const exec = getDefaultExecutor();
  const now = Date.now();
  if (segment === 'verified') {
    const rows = await exec.all<{ id: string }>(
      "SELECT id FROM users WHERE status = 'active' AND is_anonymous = 0 AND premium_expires_at > ?",
      [now]
    );
    return rows.map((r) => String(r.id));
  }
  if (segment === 'staff') {
    const rows = await exec.all<{ id: string }>(
      "SELECT id FROM users WHERE status = 'active' AND role != 'user'"
    );
    return rows.map((r) => String(r.id));
  }
  if (segment === 'active_7d') {
    const cutoff = now - 7 * 24 * 60 * 60 * 1000;
    const rows = await exec.all<{ id: string }>(
      "SELECT id FROM users WHERE status = 'active' AND last_seen >= ?",
      [cutoff]
    );
    return rows.map((r) => String(r.id));
  }
  const rows = await exec.all<{ id: string }>(
    "SELECT id FROM users WHERE status = 'active' AND is_anonymous = 0"
  );
  return rows.map((r) => String(r.id));
}

export async function previewAnnouncementAudience(segment: AnnouncementSegment) {
  await initDb();
  const userIds = await resolveSegmentUserIds(segment);
  const exec = getDefaultExecutor();
  let pushSubscriptionCount = 0;
  if (userIds.length > 0) {
    const placeholders = userIds.map(() => '?').join(', ');
    const row = await exec.get<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE user_id IN (${placeholders})`,
      userIds.slice(0, 1000)
    );
    pushSubscriptionCount = Number(row?.cnt || 0);
  }
  return {
    segment,
    estimatedUsers: userIds.length,
    pushSubscriptionCount,
    webPushConfigured: Boolean(getVapidPublicKey()),
    fcmConfigured: Boolean((process.env.FCM_SERVER_KEY || '').trim()),
  };
}

async function dispatchAnnouncementPush(input: {
  id: string;
  title: string;
  body: string;
  linkUrl: string;
  segment: AnnouncementSegment;
  severity: AnnouncementSeverity;
}): Promise<number> {
  const exec = getDefaultExecutor();
  const userIds = await resolveSegmentUserIds(input.segment);
  if (userIds.length === 0) return 0;

  let sent = 0;
  if (getVapidPublicKey()) {
    // Query subscriptions in chunks to stay well under SQLite variable limit
    const subs: Array<{ endpoint: string; p256dh: string; auth: string }> = [];
    for (let i = 0; i < userIds.length; i += 400) {
      const slice = userIds.slice(i, i + 400);
      const ph = slice.map(() => '?').join(', ');
      const batch = await exec.all<{ endpoint: string; p256dh: string; auth: string }>(
        `SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id IN (${ph})`,
        slice
      );
      subs.push(...batch);
    }

    if (subs.length > 0) {
      await sendWebPushBatch(
        subs,
        {
          title: input.title,
          body: input.body,
          roomId: 'announcement',
          messageId: `ann:${input.id}`,
          url: input.linkUrl || '/',
          urgent: input.severity === 'critical',
        },
        async (expired) => {
          await deletePushSubscriptionByEndpoint(expired);
        }
      );
      sent += subs.length;
    }
  }

  // Optional FCM topic / legacy server key dispatch when FCM_SERVER_KEY is present
  const fcmKey = (process.env.FCM_SERVER_KEY || '').trim();
  if (fcmKey) {
    try {
      const topic = `/topics/chezadm_${input.segment}`;
      await fetch('https://fcm.googleapis.com/fcm/send', {
        method: 'POST',
        headers: {
          Authorization: `key=${fcmKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: topic,
          notification: { title: input.title, body: input.body },
          data: { announcementId: input.id, url: input.linkUrl || '/' },
        }),
        signal: AbortSignal.timeout(8000),
      });
      sent += 1;
    } catch {
      // Do not fail announcement publishing if FCM topic is unreachable
    }
  }

  return sent;
}

export async function createOrScheduleAnnouncement(input: {
  title: string;
  body: string;
  severity?: AnnouncementSeverity;
  linkUrl?: string;
  segment?: AnnouncementSegment;
  sendPush?: boolean;
  scheduledFor?: number | null;
  expiresAt?: number | null;
  actorId: string;
  bypassRateLimit?: boolean;
}): Promise<
  | { ok: true; announcement: any }
  | { ok: false; status: number; error: string }
> {
  if (!input.bypassRateLimit) {
    const rl = checkAnnouncementRateLimit();
    if (!rl.ok && 'retryAfterSec' in rl) {
      return {
        ok: false,
        status: 429,
        error: `Announcement rate limit reached. Try again in ${rl.retryAfterSec}s.`,
      };
    }
  }

  const title = input.title.trim().slice(0, 120);
  const body = input.body.trim().slice(0, 500);
  if (title.length < 3 || body.length < 3) {
    return { ok: false, status: 400, error: 'Announcement title and body are required.' };
  }

  const severity: AnnouncementSeverity =
    input.severity === 'warning' || input.severity === 'critical' ? input.severity : 'info';
  const segment: AnnouncementSegment =
    input.segment === 'verified' || input.segment === 'staff' || input.segment === 'active_7d'
      ? input.segment
      : 'all';
  const linkUrl = (input.linkUrl || '').trim().slice(0, 300);
  if (linkUrl && !linkUrl.startsWith('/') && !/^https?:\/\//i.test(linkUrl)) {
    return { ok: false, status: 400, error: 'Link URL must start with / or https://.' };
  }

  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const isFuture = typeof input.scheduledFor === 'number' && input.scheduledFor > now + 5_000;
  const status = isFuture ? 'scheduled' : 'active';
  const id = crypto.randomUUID();
  const publishedAt = isFuture ? null : now;

  await exec.run(
    `INSERT INTO admin_announcements (
       id, title, body, severity, link_url, segment, send_push, push_sent_count,
       status, scheduled_for, published_at, expires_at, created_by, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      title,
      body,
      severity,
      linkUrl,
      segment,
      input.sendPush ? 1 : 0,
      status,
      input.scheduledFor ?? null,
      publishedAt,
      input.expiresAt ?? null,
      input.actorId,
      now,
      now,
    ]
  );

  if (!input.bypassRateLimit) {
    recordAnnouncementRateHit();
  }

  let pushSentCount = 0;
  if (!isFuture && input.sendPush) {
    pushSentCount = await dispatchAnnouncementPush({
      id,
      title,
      body,
      linkUrl,
      segment,
      severity,
    });
    await exec.run('UPDATE admin_announcements SET push_sent_count = ?, updated_at = ? WHERE id = ?', [
      pushSentCount,
      Date.now(),
      id,
    ]);
  }
  if (!isFuture) {
    opsRuntime.broadcastBannerUpdate?.();
  }

  const row = await exec.get<any>('SELECT * FROM admin_announcements WHERE id = ?', [id]);
  return { ok: true, announcement: mapAnnouncementRow(row) };
}

function mapAnnouncementRow(row: any) {
  return {
    id: String(row.id),
    title: String(row.title),
    body: String(row.body),
    severity: String(row.severity || 'info') as AnnouncementSeverity,
    linkUrl: String(row.link_url || ''),
    segment: String(row.segment || 'all') as AnnouncementSegment,
    sendPush: Boolean(row.send_push),
    pushSentCount: Number(row.push_sent_count || 0),
    status: String(row.status || 'active'),
    scheduledFor: row.scheduled_for ? Number(row.scheduled_for) : null,
    publishedAt: row.published_at ? Number(row.published_at) : null,
    expiresAt: row.expires_at ? Number(row.expires_at) : null,
    createdBy: String(row.created_by || ''),
    createdAt: Number(row.created_at || 0),
  };
}

export async function listAdminAnnouncements() {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    'SELECT * FROM admin_announcements ORDER BY created_at DESC LIMIT 50'
  );
  return rows.map(mapAnnouncementRow);
}

export async function archiveAdminAnnouncement(id: string): Promise<boolean> {
  await initDb();
  const exec = getDefaultExecutor();
  const res = await exec.run(
    "UPDATE admin_announcements SET status = 'archived', updated_at = ? WHERE id = ?",
    [Date.now(), id]
  );
  if (res.changes > 0) opsRuntime.broadcastBannerUpdate?.();
  return res.changes > 0;
}

export async function processDueScheduledAnnouncements(): Promise<number> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const due = await exec.all<any>(
    "SELECT * FROM admin_announcements WHERE status = 'scheduled' AND scheduled_for <= ?",
    [now]
  );
  if (due.length === 0) return 0;

  let published = 0;
  for (const row of due) {
    let pushCount = 0;
    if (Boolean(row.send_push)) {
      pushCount = await dispatchAnnouncementPush({
        id: String(row.id),
        title: String(row.title),
        body: String(row.body),
        linkUrl: String(row.link_url || ''),
        segment: String(row.segment || 'all') as AnnouncementSegment,
        severity: String(row.severity || 'info') as AnnouncementSeverity,
      });
    }
    await exec.run(
      `UPDATE admin_announcements
       SET status = 'active', published_at = ?, push_sent_count = ?, updated_at = ?
       WHERE id = ? AND status = 'scheduled'`,
      [now, pushCount, now, row.id]
    );
    published += 1;
  }
  if (published > 0) opsRuntime.broadcastBannerUpdate?.();
  return published;
}

export async function listActivePublicAnnouncements(userId?: string | null) {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const rows = await exec.all<any>(
    `SELECT * FROM admin_announcements
     WHERE status = 'active'
       AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY published_at DESC, created_at DESC
     LIMIT 10`,
    [now]
  );

  if (rows.length === 0) return [];
  let userMeta: { role: string; isVerified: boolean; lastSeen: number } | null = null;
  if (userId) {
    const u = await exec.get<{ role: string; premium_expires_at: number; last_seen: number }>(
      'SELECT role, premium_expires_at, last_seen FROM users WHERE id = ?',
      [userId]
    );
    if (u) {
      userMeta = {
        role: String(u.role || 'user'),
        isVerified: Number(u.premium_expires_at || 0) > now,
        lastSeen: Number(u.last_seen || 0),
      };
    }
  }

  return rows
    .filter((r) => {
      const seg = String(r.segment || 'all');
      if (seg === 'all') return true;
      if (!userMeta) return false;
      if (seg === 'staff') return userMeta.role !== 'user';
      if (seg === 'verified') return userMeta.isVerified;
      if (seg === 'active_7d') return userMeta.lastSeen >= now - 7 * 24 * 60 * 60 * 1000;
      return true;
    })
    .map(mapAnnouncementRow);
}

// =========================================================================
// 3. Database Feature Flags & Platform Settings (Cached for Hot-Path Reads)
// =========================================================================

export interface PlatformFeatureFlags {
  maintenanceMode: boolean;
  maintenanceReadOnly: boolean;
  maintenanceMessage: string;
  tipsEnabled: boolean;
  minTipKes: number;
  maxTipKes: number;
  platformFeePercent: number;
  themeStoreEnabled: boolean;
  messageExpiryHours: number;
  otpMaxPer10Min: number;
  newSignupsEnabled: boolean;
  updatedAt: number;
  updatedBy: string;
}

const DEFAULT_PLATFORM_FLAGS: PlatformFeatureFlags = {
  maintenanceMode: false,
  maintenanceReadOnly: true,
  maintenanceMessage: 'ChezaDM is undergoing scheduled maintenance. Some actions are temporarily paused.',
  tipsEnabled: true,
  minTipKes: 10,
  maxTipKes: 50000,
  platformFeePercent: 5,
  themeStoreEnabled: true,
  messageExpiryHours: 48,
  otpMaxPer10Min: 10,
  newSignupsEnabled: true,
  updatedAt: 0,
  updatedBy: 'system',
};

let flagsCache: { data: PlatformFeatureFlags; expiresAt: number } | null = null;

export function invalidatePlatformFlagsCache(): void {
  flagsCache = null;
}

export async function getPlatformFlags(): Promise<PlatformFeatureFlags> {
  const now = Date.now();
  if (flagsCache && flagsCache.expiresAt > now) {
    return flagsCache.data;
  }
  await initDb();
  const exec = getDefaultExecutor();
  const [flagsRow, feeRow] = await Promise.all([
    exec.get<{ value_json: string; updated_at: number | string; updated_by: string }>(
      "SELECT value_json, updated_at, updated_by FROM admin_settings WHERE key = 'platform_feature_flags'"
    ),
    exec.get<{ value_json: string }>(
      "SELECT value_json FROM admin_settings WHERE key = 'platform_fee_percent'"
    ),
  ]);

  const merged: PlatformFeatureFlags = { ...DEFAULT_PLATFORM_FLAGS };
  if (flagsRow) {
    try {
      const parsed = JSON.parse(flagsRow.value_json);
      if (parsed && typeof parsed === 'object') {
        Object.assign(merged, parsed);
      }
      merged.updatedAt = Number(flagsRow.updated_at || 0);
      merged.updatedBy = String(flagsRow.updated_by || 'system');
    } catch {
      // use defaults
    }
  }
  if (feeRow) {
    try {
      const feeNum = Number(JSON.parse(feeRow.value_json));
      if (Number.isFinite(feeNum) && feeNum >= 0 && feeNum <= 30) {
        merged.platformFeePercent = feeNum;
      }
    } catch {
      // keep merged fee
    }
  }

  flagsCache = { data: merged, expiresAt: now + 10_000 };
  return merged;
}

export async function updatePlatformFlags(
  patch: Partial<PlatformFeatureFlags>,
  actorId: string
): Promise<
  | { ok: true; flags: PlatformFeatureFlags; before: PlatformFeatureFlags }
  | { ok: false; status: number; error: string }
> {
  const before = await getPlatformFlags();
  const next: PlatformFeatureFlags = {
    maintenanceMode:
      typeof patch.maintenanceMode === 'boolean' ? patch.maintenanceMode : before.maintenanceMode,
    maintenanceReadOnly:
      typeof patch.maintenanceReadOnly === 'boolean'
        ? patch.maintenanceReadOnly
        : before.maintenanceReadOnly,
    maintenanceMessage:
      typeof patch.maintenanceMessage === 'string'
        ? patch.maintenanceMessage.trim().slice(0, 280) || DEFAULT_PLATFORM_FLAGS.maintenanceMessage
        : before.maintenanceMessage,
    tipsEnabled: typeof patch.tipsEnabled === 'boolean' ? patch.tipsEnabled : before.tipsEnabled,
    minTipKes:
      typeof patch.minTipKes === 'number' ? Math.round(patch.minTipKes) : before.minTipKes,
    maxTipKes:
      typeof patch.maxTipKes === 'number' ? Math.round(patch.maxTipKes) : before.maxTipKes,
    platformFeePercent:
      typeof patch.platformFeePercent === 'number'
        ? Math.round(patch.platformFeePercent * 100) / 100
        : before.platformFeePercent,
    themeStoreEnabled:
      typeof patch.themeStoreEnabled === 'boolean'
        ? patch.themeStoreEnabled
        : before.themeStoreEnabled,
    messageExpiryHours:
      typeof patch.messageExpiryHours === 'number'
        ? Math.round(patch.messageExpiryHours)
        : before.messageExpiryHours,
    otpMaxPer10Min:
      typeof patch.otpMaxPer10Min === 'number'
        ? Math.round(patch.otpMaxPer10Min)
        : before.otpMaxPer10Min,
    newSignupsEnabled:
      typeof patch.newSignupsEnabled === 'boolean'
        ? patch.newSignupsEnabled
        : before.newSignupsEnabled,
    updatedAt: Date.now(),
    updatedBy: actorId,
  };

  if (next.minTipKes < 1 || next.minTipKes > next.maxTipKes || next.maxTipKes > 500_000) {
    return {
      ok: false,
      status: 400,
      error: 'Tip bounds must satisfy 1 <= minTipKes <= maxTipKes <= 500,000.',
    };
  }
  if (next.platformFeePercent < 0 || next.platformFeePercent > 30) {
    return { ok: false, status: 400, error: 'Platform fee must be between 0% and 30%.' };
  }
  if (next.messageExpiryHours < 1 || next.messageExpiryHours > 720) {
    return { ok: false, status: 400, error: 'Message expiry hours must be between 1 and 720.' };
  }
  if (next.otpMaxPer10Min < 1 || next.otpMaxPer10Min > 100) {
    return { ok: false, status: 400, error: 'OTP limit per 10 min must be between 1 and 100.' };
  }

  const now = next.updatedAt;
  await withTransaction(async (exec) => {
    await exec.run(
      `INSERT INTO admin_settings (key, value_json, updated_by, updated_at)
       VALUES ('platform_feature_flags', ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      [JSON.stringify(next), actorId, now]
    );
    await exec.run(
      `INSERT INTO admin_settings (key, value_json, updated_by, updated_at)
       VALUES ('platform_fee_percent', ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      [JSON.stringify(next.platformFeePercent), actorId, now]
    );
  });

  invalidatePlatformFlagsCache();
  opsRuntime.broadcastBannerUpdate?.();
  return { ok: true, flags: next, before };
}

// =========================================================================
// 4. Mobile App Version Control (DB overrides APP_* env vars + APK uploads)
// =========================================================================

export interface MobileAppVersionConfig {
  latest: string;
  minSupported: string;
  apkUrl: string;
  notes: string;
  versionCode: number | null;
  sha256: string | null;
  fileSize: number | null;
  fileName: string | null;
  uploadedReleaseId: string | null;
  publishedAt: number | null;
  source: 'database' | 'env_default';
  updatedAt: number;
  updatedBy: string;
  ephemeralStorageWarning: boolean;
  uploadedFilePresent: boolean;
  manifestVersionName?: string | null;
  manifestVersionCode?: number | null;
  manifestMismatchWarning?: string | null;
}

const DEFAULT_APK_URL = 'https://github.com/mastermind-creat/ChezaDM/releases/latest/download/ChezaDM.apk';
export const MAX_APK_UPLOAD_BYTES = 150 * 1024 * 1024; // 150 MB
const SEMVER_RE = /^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?$/;
const RELEASE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL_DOWNLOAD_URL_RE = /^\/api\/android-release\/download\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const APK_ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

let appReleaseUpdatedHook: (() => void) | null = null;

export function registerAppReleaseUpdatedHook(fn: () => void): void {
  appReleaseUpdatedHook = fn;
}

export function getReleasesDir(): string {
  return path.resolve(process.env.RELEASES_DIR || path.join(process.cwd(), 'data', 'releases'));
}

export function isEphemeralReleaseStorage(): boolean {
  return Boolean(process.env.RENDER) && !String(process.env.RELEASES_DIR || '').trim();
}

export function isSafeApkUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (LOCAL_DOWNLOAD_URL_RE.test(trimmed)) return true;
  return /^https?:\/\/\S+$/i.test(trimmed);
}

export function sanitizeDownloadFilename(name: string, version?: string): string {
  const fallback = version ? `ChezaDM-v${version.replace(/[^a-zA-Z0-9._-]/g, '')}.apk` : 'ChezaDM.apk';
  const base = path.basename(String(name || '')).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!base || !base.toLowerCase().endsWith('.apk')) return fallback;
  return base.slice(0, 120);
}

function resolveReleaseFilePath(releaseId: string): string | null {
  if (!RELEASE_ID_RE.test(releaseId)) return null;
  const dir = getReleasesDir();
  const resolved = path.resolve(dir, `${releaseId.toLowerCase()}.apk`);
  const prefix = dir.endsWith(path.sep) ? dir : `${dir}${path.sep}`;
  if (!resolved.startsWith(prefix)) return null;
  return resolved;
}

function removeReleaseFileQuietly(releaseId: string | null | undefined): void {
  if (!releaseId) return;
  const filePath = resolveReleaseFilePath(releaseId);
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore cleanup failure
  }
}

export async function getUploadedReleaseFile(
  releaseId: string
): Promise<{ filePath: string; size: number; downloadName: string; sha256: string | null } | null> {
  const filePath = resolveReleaseFilePath(releaseId);
  if (!filePath) return null;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
    const cfg = await getEffectiveAppVersion();
    const matchesCurrent =
      cfg.uploadedReleaseId &&
      cfg.uploadedReleaseId.toLowerCase() === releaseId.toLowerCase();
    const downloadName = matchesCurrent
      ? sanitizeDownloadFilename(cfg.fileName || '', cfg.latest)
      : 'ChezaDM.apk';
    return {
      filePath,
      size: stat.size,
      downloadName,
      sha256: matchesCurrent ? cfg.sha256 : null,
    };
  } catch {
    return null;
  }
}

export async function getEffectiveAppVersion(): Promise<MobileAppVersionConfig> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<{ value_json: string; updated_at: number | string; updated_by: string }>(
    "SELECT value_json, updated_at, updated_by FROM admin_settings WHERE key = 'mobile_app_version'"
  );

  const envLatest = (process.env.APP_LATEST_VERSION || '').trim() || '1.0.1';
  const envMin = (process.env.APP_MIN_VERSION || '').trim() || '1.0.0';
  const envUrl = (process.env.APP_APK_URL || '').trim() || DEFAULT_APK_URL;
  const envNotes = (process.env.APP_UPDATE_NOTES || '').trim() || 'Bug fixes and performance improvements.';
  const envVersionCode = Number.parseInt(process.env.MOBILE_ANDROID_VERSION_CODE || '', 10) || null;

  if (row) {
    try {
      const parsed = JSON.parse(row.value_json) as Record<string, unknown>;
      const latest = typeof parsed.latest === 'string' && parsed.latest.trim() ? parsed.latest.trim() : envLatest;
      const minSupported =
        typeof parsed.minSupported === 'string' && parsed.minSupported.trim()
          ? parsed.minSupported.trim()
          : envMin;
      const apkUrl = typeof parsed.apkUrl === 'string' && parsed.apkUrl.trim() ? parsed.apkUrl.trim() : envUrl;
      const notes = typeof parsed.notes === 'string' ? parsed.notes : envNotes;
      const versionCode =
        typeof parsed.versionCode === 'number' && Number.isInteger(parsed.versionCode) && parsed.versionCode > 0
          ? parsed.versionCode
          : null;
      const sha256 =
        typeof parsed.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(parsed.sha256)
          ? parsed.sha256.toLowerCase()
          : null;
      const fileSize =
        typeof parsed.fileSize === 'number' && Number.isFinite(parsed.fileSize) && parsed.fileSize > 0
          ? Math.floor(parsed.fileSize)
          : null;
      const fileName =
        typeof parsed.fileName === 'string' && parsed.fileName.trim() ? parsed.fileName.trim() : null;
      const uploadedReleaseId =
        typeof parsed.uploadedReleaseId === 'string' && RELEASE_ID_RE.test(parsed.uploadedReleaseId)
          ? parsed.uploadedReleaseId.toLowerCase()
          : null;
      const publishedAt =
        typeof parsed.publishedAt === 'number' && Number.isFinite(parsed.publishedAt) && parsed.publishedAt > 0
          ? parsed.publishedAt
          : Number(row.updated_at || 0) || null;
      const uploadedFilePath = uploadedReleaseId ? resolveReleaseFilePath(uploadedReleaseId) : null;
      const uploadedFilePresent = Boolean(
        uploadedFilePath && fs.existsSync(uploadedFilePath)
      );
      const manifestVersionName =
        typeof parsed.manifestVersionName === 'string' && parsed.manifestVersionName.trim()
          ? parsed.manifestVersionName.trim()
          : null;
      const manifestVersionCode =
        typeof parsed.manifestVersionCode === 'number' &&
        Number.isInteger(parsed.manifestVersionCode) &&
        parsed.manifestVersionCode > 0
          ? parsed.manifestVersionCode
          : null;
      const manifestMismatchWarning =
        typeof parsed.manifestMismatchWarning === 'string' && parsed.manifestMismatchWarning.trim()
          ? parsed.manifestMismatchWarning.trim()
          : null;
      return {
        latest,
        minSupported,
        apkUrl,
        notes,
        versionCode,
        sha256,
        fileSize,
        fileName,
        uploadedReleaseId,
        publishedAt,
        source: 'database',
        updatedAt: Number(row.updated_at || 0),
        updatedBy: String(row.updated_by || 'admin'),
        ephemeralStorageWarning: Boolean(uploadedReleaseId) && isEphemeralReleaseStorage(),
        uploadedFilePresent,
        manifestVersionName,
        manifestVersionCode,
        manifestMismatchWarning,
      };
    } catch {
      // fall through
    }
  }

  return {
    latest: envLatest,
    minSupported: envMin,
    apkUrl: envUrl,
    notes: envNotes,
    versionCode: envVersionCode,
    sha256: null,
    fileSize: null,
    fileName: null,
    uploadedReleaseId: null,
    publishedAt: null,
    source: 'env_default',
    updatedAt: 0,
    updatedBy: 'env',
    ephemeralStorageWarning: isEphemeralReleaseStorage(),
    uploadedFilePresent: false,
  };
}

function parseOptionalVersionCode(raw: unknown): number | null | 'invalid' {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw).trim(), 10);
  if (!Number.isInteger(n) || n <= 0 || n > 2_000_000_000) return 'invalid';
  return n;
}

export async function updateAppVersionConfig(
  input: {
    latest: string;
    minSupported: string;
    apkUrl: string;
    notes: string;
    versionCode?: number | string | null;
  },
  actorId: string
): Promise<
  | { ok: true; config: MobileAppVersionConfig; before: MobileAppVersionConfig }
  | { ok: false; status: number; error: string }
> {
  const latest = input.latest.trim().replace(/^v/i, '');
  const minSupported = input.minSupported.trim().replace(/^v/i, '');
  const apkUrl = input.apkUrl.trim();
  const notes = input.notes.trim().slice(0, 1000);
  const parsedCode = parseOptionalVersionCode(input.versionCode);

  if (!SEMVER_RE.test(latest) || !SEMVER_RE.test(minSupported)) {
    return { ok: false, status: 400, error: 'Versions must use semver format (e.g. 2.5.3).' };
  }
  if (!isSafeApkUrl(apkUrl)) {
    return {
      ok: false,
      status: 400,
      error: 'APK URL must be a valid http(s) URL or uploaded release path.',
    };
  }
  if (parsedCode === 'invalid') {
    return { ok: false, status: 400, error: 'Version code must be a positive integer.' };
  }

  const before = await getEffectiveAppVersion();
  const localMatch = apkUrl.match(LOCAL_DOWNLOAD_URL_RE);
  const keepsUploaded = Boolean(
    localMatch &&
      before.uploadedReleaseId &&
      localMatch[1].toLowerCase() === before.uploadedReleaseId.toLowerCase()
  );

  const now = Date.now();
  const payload = {
    latest,
    minSupported,
    apkUrl,
    notes,
    versionCode: parsedCode,
    sha256: keepsUploaded ? before.sha256 : null,
    fileSize: keepsUploaded ? before.fileSize : null,
    fileName: keepsUploaded ? before.fileName : null,
    uploadedReleaseId: keepsUploaded ? before.uploadedReleaseId : null,
    publishedAt: now,
  };

  const exec = getDefaultExecutor();
  await exec.run(
    `INSERT INTO admin_settings (key, value_json, updated_by, updated_at)
     VALUES ('mobile_app_version', ?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    [JSON.stringify(payload), actorId, now]
  );

  appReleaseUpdatedHook?.();
  const config = await getEffectiveAppVersion();
  return { ok: true, config, before };
}

export async function saveUploadedAppRelease(
  input: {
    buffer: Buffer;
    originalFileName: string;
    latest: string;
    minSupported?: string;
    versionCode?: number | string | null;
    notes?: string;
  },
  actorId: string
): Promise<
  | { ok: true; config: MobileAppVersionConfig; before: MobileAppVersionConfig }
  | { ok: false; status: number; error: string }
> {
  const latest = input.latest.trim().replace(/^v/i, '');
  const before = await getEffectiveAppVersion();
  const minSupported = (input.minSupported || before.minSupported || latest).trim().replace(/^v/i, '');
  const notes = (input.notes ?? before.notes ?? '').trim().slice(0, 1000);
  const parsedCode = parseOptionalVersionCode(input.versionCode);

  if (!SEMVER_RE.test(latest) || !SEMVER_RE.test(minSupported)) {
    return { ok: false, status: 400, error: 'Versions must use semver format (e.g. 2.5.3).' };
  }
  if (parsedCode === 'invalid') {
    return { ok: false, status: 400, error: 'Version code must be a positive integer.' };
  }

  const rawName = path.basename(String(input.originalFileName || '').trim());
  if (!rawName.toLowerCase().endsWith('.apk')) {
    return { ok: false, status: 400, error: 'Only .apk Android package files are allowed.' };
  }

  if (!Buffer.isBuffer(input.buffer) || input.buffer.length < 64) {
    return { ok: false, status: 400, error: 'Uploaded APK file is empty or invalid.' };
  }
  if (input.buffer.length > MAX_APK_UPLOAD_BYTES) {
    return {
      ok: false,
      status: 413,
      error: `APK exceeds the ${Math.round(MAX_APK_UPLOAD_BYTES / (1024 * 1024))} MB upload limit.`,
    };
  }
  if (!input.buffer.subarray(0, 4).equals(APK_ZIP_MAGIC)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid APK file signature (expected Android ZIP/APK archive).',
    };
  }

  // Inspect the real AndroidManifest.xml baked inside the uploaded APK so we never
  // publish a label higher than the binary's actual versionName/versionCode (which
  // causes phones to stay stuck showing "App update available" after updating).
  const manifestMeta = parseApkManifestMeta(input.buffer);
  let effectiveLatest = latest;
  let effectiveVersionCode = parsedCode;
  let manifestMismatchWarning: string | null = null;

  if (manifestMeta.versionName && SEMVER_RE.test(manifestMeta.versionName)) {
    const labelDiffers = manifestMeta.versionName !== latest;
    const codeDiffers =
      typeof manifestMeta.versionCode === 'number' &&
      parsedCode !== null &&
      manifestMeta.versionCode !== parsedCode;
    if (labelDiffers || codeDiffers) {
      manifestMismatchWarning =
        `APK binary contains v${manifestMeta.versionName}` +
        (manifestMeta.versionCode ? ` (build ${manifestMeta.versionCode})` : '') +
        `, not v${latest}` +
        (parsedCode ? ` (build ${parsedCode})` : '') +
        `. Published as v${manifestMeta.versionName} so users stop seeing repeat update prompts. Run "node mobile/bump-version.mjs ${latest}" before running "npx expo prebuild --clean" next time.`;
      effectiveLatest = manifestMeta.versionName;
    }
  }
  if (typeof manifestMeta.versionCode === 'number' && manifestMeta.versionCode > 0) {
    effectiveVersionCode = manifestMeta.versionCode;
  }

  const releaseId = crypto.randomUUID().toLowerCase();
  const targetPath = resolveReleaseFilePath(releaseId);
  if (!targetPath) {
    return { ok: false, status: 500, error: 'Could not compute safe release storage path.' };
  }

  const sha256 = crypto.createHash('sha256').update(input.buffer).digest('hex');
  const fileName = sanitizeDownloadFilename(`ChezaDM-v${effectiveLatest}.apk`, effectiveLatest);
  const fileSize = input.buffer.length;
  const apkUrl = `/api/android-release/download/${releaseId}`;

  const dir = getReleasesDir();
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = `${targetPath}.tmp`;
  try {
    fs.writeFileSync(tempPath, input.buffer, { mode: 0o644 });
    fs.renameSync(tempPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // ignore
    }
    throw err;
  }

  const now = Date.now();
  const payload = {
    latest: effectiveLatest,
    minSupported,
    apkUrl,
    notes,
    versionCode: effectiveVersionCode,
    sha256,
    fileSize,
    fileName,
    uploadedReleaseId: releaseId,
    publishedAt: now,
    manifestVersionName: manifestMeta.versionName,
    manifestVersionCode: manifestMeta.versionCode,
    manifestMismatchWarning,
  };

  try {
    const exec = getDefaultExecutor();
    await exec.run(
      `INSERT INTO admin_settings (key, value_json, updated_by, updated_at)
       VALUES ('mobile_app_version', ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      [JSON.stringify(payload), actorId, now]
    );
  } catch (err) {
    removeReleaseFileQuietly(releaseId);
    throw err;
  }

  if (before.uploadedReleaseId && before.uploadedReleaseId !== releaseId) {
    removeReleaseFileQuietly(before.uploadedReleaseId);
  }

  appReleaseUpdatedHook?.();
  const config = await getEffectiveAppVersion();
  return { ok: true, config, before };
}

// =========================================================================
// 5. AI Bots Management (Enable/Disable, Versioned Prompts, Daily Quota, Stats)
// =========================================================================

async function ensureBotsSeeded(): Promise<void> {
  await initDb();
  const defaults = listDefaultBotDefinitions();
  const now = Date.now();
  await withTransaction(async (exec) => {
    for (const def of defaults) {
      const exists = await exec.get('SELECT bot_type FROM bot_configs WHERE bot_type = ?', [
        def.botType,
      ]);
      if (exists) continue;
      await exec.run(
        `INSERT INTO bot_configs (
           bot_type, enabled, display_name, system_prompt, daily_quota_per_user, updated_by, updated_at
         ) VALUES (?, 1, ?, ?, 50, 'system', ?)`,
        [def.botType, def.displayName, def.systemPrompt, now]
      );
      await exec.run(
        `INSERT INTO bot_prompt_versions (
           id, bot_type, version_number, system_prompt, enabled, daily_quota_per_user, change_note, created_by, created_at
         ) VALUES (?, ?, 1, ?, 1, 50, 'Initial default prompt', 'system', ?)`,
        [crypto.randomUUID(), def.botType, def.systemPrompt, now]
      );
    }
  });
}

// Connect runtime prompt lookup cleanly to gemini.ts
registerBotPromptResolver(async (botType: string) => {
  await ensureBotsSeeded();
  const exec = getDefaultExecutor();
  const row = await exec.get<{ system_prompt: string }>(
    'SELECT system_prompt FROM bot_configs WHERE bot_type = ?',
    [botType]
  );
  return row?.system_prompt || null;
});

function utcDayKey(ms = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export async function listAdminBotsWithStats() {
  await ensureBotsSeeded();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const today = utcDayKey(now);
  const cut7d = now - 7 * 24 * 60 * 60 * 1000;

  const [configs, usageRows] = await Promise.all([
    exec.all<any>('SELECT * FROM bot_configs ORDER BY bot_type ASC'),
    exec.all<any>(
      `SELECT bot_type,
              COUNT(*) AS total_calls,
              SUM(CASE WHEN day_key = ? AND status = 'success' THEN 1 ELSE 0 END) AS calls_today,
              SUM(CASE WHEN created_at >= ? AND status = 'success' THEN 1 ELSE 0 END) AS calls_7d,
              SUM(CASE WHEN status = 'quota_blocked' THEN 1 ELSE 0 END) AS quota_blocked
       FROM bot_usage_events
       GROUP BY bot_type`,
      [today, cut7d]
    ),
  ]);

  const statsMap = new Map<string, any>();
  for (const row of usageRows) statsMap.set(String(row.bot_type), row);

  return configs.map((c) => {
    const st = statsMap.get(String(c.bot_type));
    return {
      botType: String(c.bot_type),
      displayName: String(c.display_name),
      enabled: Boolean(c.enabled),
      systemPrompt: String(c.system_prompt),
      dailyQuotaPerUser: Number(c.daily_quota_per_user || 50),
      updatedBy: String(c.updated_by || 'system'),
      updatedAt: Number(c.updated_at || 0),
      stats: {
        totalCalls: Number(st?.total_calls || 0),
        callsToday: Number(st?.calls_today || 0),
        calls7d: Number(st?.calls_7d || 0),
        quotaBlocked: Number(st?.quota_blocked || 0),
      },
    };
  });
}

export async function listBotPromptVersions(botType: string) {
  await ensureBotsSeeded();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    `SELECT * FROM bot_prompt_versions
     WHERE bot_type = ?
     ORDER BY version_number DESC`,
    [botType.toUpperCase()]
  );
  return rows.map((r) => ({
    id: String(r.id),
    botType: String(r.bot_type),
    versionNumber: Number(r.version_number),
    systemPrompt: String(r.system_prompt),
    enabled: Boolean(r.enabled),
    dailyQuotaPerUser: Number(r.daily_quota_per_user || 50),
    changeNote: String(r.change_note || ''),
    createdBy: String(r.created_by || ''),
    createdAt: Number(r.created_at || 0),
  }));
}

export async function updateAdminBotConfig(input: {
  botType: string;
  enabled?: boolean;
  systemPrompt?: string;
  dailyQuotaPerUser?: number;
  changeNote?: string;
  actorId: string;
}): Promise<
  | { ok: true; bot: any; beforePrompt: string }
  | { ok: false; status: number; error: string }
> {
  await ensureBotsSeeded();
  const botKey = input.botType.trim().toUpperCase();

  return withTransaction(async (exec) => {
    const existing = await exec.get<any>('SELECT * FROM bot_configs WHERE bot_type = ?', [botKey]);
    if (!existing) {
      return { ok: false as const, status: 404, error: 'Bot not found.' };
    }

    const enabled =
      typeof input.enabled === 'boolean' ? input.enabled : Boolean(existing.enabled);
    const systemPrompt =
      typeof input.systemPrompt === 'string' && input.systemPrompt.trim()
        ? input.systemPrompt.trim().slice(0, 4000)
        : String(existing.system_prompt);
    const quota =
      typeof input.dailyQuotaPerUser === 'number'
        ? Math.round(input.dailyQuotaPerUser)
        : Number(existing.daily_quota_per_user || 50);

    if (!Number.isFinite(quota) || quota < 0 || quota > 10_000) {
      return { ok: false as const, status: 400, error: 'Daily quota per user must be 0–10,000.' };
    }

    const maxVer = await exec.get<{ m: number | string | null }>(
      'SELECT COALESCE(MAX(version_number), 0) AS m FROM bot_prompt_versions WHERE bot_type = ?',
      [botKey]
    );
    const nextVer = Number(maxVer?.m || 0) + 1;
    const now = Date.now();

    await exec.run(
      `UPDATE bot_configs
       SET enabled = ?, system_prompt = ?, daily_quota_per_user = ?, updated_by = ?, updated_at = ?
       WHERE bot_type = ?`,
      [enabled ? 1 : 0, systemPrompt, quota, input.actorId, now, botKey]
    );

    await exec.run(
      `INSERT INTO bot_prompt_versions (
         id, bot_type, version_number, system_prompt, enabled, daily_quota_per_user, change_note, created_by, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        botKey,
        nextVer,
        systemPrompt,
        enabled ? 1 : 0,
        quota,
        (input.changeNote || 'Updated bot configuration').slice(0, 200),
        input.actorId,
        now,
      ]
    );

    const refreshed = await exec.get<any>('SELECT * FROM bot_configs WHERE bot_type = ?', [botKey]);
    return {
      ok: true as const,
      beforePrompt: String(existing.system_prompt),
      bot: {
        botType: String(refreshed.bot_type),
        displayName: String(refreshed.display_name),
        enabled: Boolean(refreshed.enabled),
        systemPrompt: String(refreshed.system_prompt),
        dailyQuotaPerUser: Number(refreshed.daily_quota_per_user || 50),
        updatedBy: String(refreshed.updated_by || ''),
        updatedAt: Number(refreshed.updated_at || 0),
      },
    };
  });
}

export async function rollbackAdminBotPrompt(input: {
  botType: string;
  versionId: string;
  actorId: string;
}) {
  await ensureBotsSeeded();
  const botKey = input.botType.trim().toUpperCase();
  const exec = getDefaultExecutor();
  const ver = await exec.get<any>(
    'SELECT * FROM bot_prompt_versions WHERE id = ? AND bot_type = ?',
    [input.versionId, botKey]
  );
  if (!ver) {
    return { ok: false as const, status: 404, error: 'Prompt version not found.' };
  }
  return updateAdminBotConfig({
    botType: botKey,
    enabled: Boolean(ver.enabled),
    systemPrompt: String(ver.system_prompt),
    dailyQuotaPerUser: Number(ver.daily_quota_per_user || 50),
    changeNote: `Rolled back to v${ver.version_number}`,
    actorId: input.actorId,
  });
}

export async function checkAndRecordBotUsage(input: {
  botType: string;
  userId: string;
  roomId?: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  await ensureBotsSeeded();
  const exec = getDefaultExecutor();
  const botKey = input.botType.trim().toUpperCase();
  const cfg = await exec.get<any>('SELECT * FROM bot_configs WHERE bot_type = ?', [botKey]);
  if (!cfg) {
    return { ok: false, status: 400, error: 'Unsupported bot type.' };
  }
  if (!Boolean(cfg.enabled)) {
    return {
      ok: false,
      status: 403,
      error: `${cfg.display_name || botKey} is currently disabled by an administrator.`,
    };
  }

  const dayKey = utcDayKey();
  const quota = Number(cfg.daily_quota_per_user ?? 50);
  if (quota === 0) {
    return {
      ok: false,
      status: 429,
      error: 'Daily quota for this assistant is set to 0.',
    };
  }

  const usedRow = await exec.get<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt
     FROM bot_usage_events
     WHERE bot_type = ? AND user_id = ? AND day_key = ? AND status = 'success'`,
    [botKey, input.userId, dayKey]
  );
  const usedToday = Number(usedRow?.cnt || 0);
  const now = Date.now();

  if (usedToday >= quota) {
    await exec.run(
      `INSERT INTO bot_usage_events (id, bot_type, user_id, room_id, day_key, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'quota_blocked', ?)`,
      [crypto.randomUUID(), botKey, input.userId, input.roomId || null, dayKey, now]
    );
    return {
      ok: false,
      status: 429,
      error: `Daily quota (${quota}) reached for ${cfg.display_name || botKey}. Try again tomorrow.`,
    };
  }

  await exec.run(
    `INSERT INTO bot_usage_events (id, bot_type, user_id, room_id, day_key, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'success', ?)`,
    [crypto.randomUUID(), botKey, input.userId, input.roomId || null, dayKey, now]
  );
  return { ok: true };
}

// =========================================================================
// 6. Calls Logs & LiveKit Active Rooms (SDK)
// =========================================================================

export async function listAdminRecentCallLogs(filters: {
  status?: string;
  kind?: string;
  page?: number;
  pageSize?: number;
}) {
  await initDb();
  const exec = getDefaultExecutor();
  const whereParts: string[] = ['1 = 1'];
  const params: unknown[] = [];

  if (filters.status) {
    whereParts.push('UPPER(c.status) = ?');
    params.push(filters.status.toUpperCase());
  }
  if (filters.kind && ['audio', 'video'].includes(filters.kind.toLowerCase())) {
    whereParts.push('LOWER(c.kind) = ?');
    params.push(filters.kind.toLowerCase());
  }

  const page = Math.max(1, Math.round(filters.page || 1));
  const pageSize = Math.min(100, Math.max(5, Math.round(filters.pageSize || 20)));
  const offset = (page - 1) * pageSize;
  const whereSql = whereParts.join(' AND ');

  const countRow = await exec.get<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM call_logs c WHERE ${whereSql}`,
    params
  );
  const total = Number(countRow?.cnt || 0);

  const rows = await exec.all<any>(
    `SELECT c.*, u.username AS caller_username, u.name AS caller_name, rm.name AS room_name,
            (SELECT COUNT(*) FROM call_log_participants cp WHERE cp.call_id = c.id) AS participant_count
     FROM call_logs c
     LEFT JOIN users u ON u.id = c.caller_id
     LEFT JOIN rooms rm ON rm.id = c.room_id
     WHERE ${whereSql}
     ORDER BY c.started_at DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  return {
    items: rows.map((c) => ({
      id: String(c.id),
      roomId: String(c.room_id),
      roomName: String(c.room_name || c.room_id),
      callerId: String(c.caller_id),
      callerUsername: String(c.caller_username || c.caller_name || ''),
      kind: String(c.kind),
      status: String(c.status),
      isDirect: Boolean(c.is_direct),
      participantCount: Number(c.participant_count || 0),
      durationSec: Number(c.duration_sec || 0),
      startedAt: Number(c.started_at || 0),
      answeredAt: c.answered_at ? Number(c.answered_at) : null,
      endedAt: c.ended_at ? Number(c.ended_at) : null,
    })),
    total,
    page,
    pageSize,
  };
}

function getLiveKitRoomServiceClient(): RoomServiceClient | null {
  const rawUrl = (process.env.LIVEKIT_URL || '').trim();
  const apiKey = (process.env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = (process.env.LIVEKIT_API_SECRET || '').trim();
  if (!rawUrl || !apiKey || !apiSecret) return null;
  const httpUrl = rawUrl.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://');
  return new RoomServiceClient(httpUrl, apiKey, apiSecret);
}

export async function listActiveLiveKitRooms(clientOverride?: Pick<RoomServiceClient, 'listRooms'>) {
  const client = clientOverride || getLiveKitRoomServiceClient();
  if (!client) {
    return { configured: false, rooms: [], error: null };
  }
  try {
    const rooms = await client.listRooms();
    return {
      configured: true,
      error: null,
      rooms: rooms.map((r) => ({
        sid: String(r.sid || ''),
        name: String(r.name || ''),
        numParticipants: Number(r.numParticipants || 0),
        numPublishers: Number(r.numPublishers || 0),
        creationTime: Number(r.creationTime || 0) * 1000,
        activeRecording: Boolean(r.activeRecording),
      })),
    };
  } catch (err: any) {
    return {
      configured: true,
      rooms: [],
      error: err?.message || 'Unable to query LiveKit server SDK.',
    };
  }
}

export async function endActiveLiveKitRoom(
  roomName: string,
  clientOverride?: Pick<RoomServiceClient, 'deleteRoom'>
): Promise<{ ok: true; roomName: string } | { ok: false; status: number; error: string }> {
  const cleanName = roomName.trim();
  if (!cleanName) {
    return { ok: false, status: 400, error: 'LiveKit room name is required.' };
  }
  const client = clientOverride || getLiveKitRoomServiceClient();
  if (!client) {
    return { ok: false, status: 503, error: 'LiveKit server credentials are not configured.' };
  }
  try {
    await client.deleteRoom(cleanName);
    return { ok: true, roomName: cleanName };
  } catch (err: any) {
    return { ok: false, status: 502, error: err?.message || 'Failed to terminate LiveKit room.' };
  }
}

// =========================================================================
// 7. Push Subscriptions Count & Prune Invalid
// =========================================================================

function isValidPushSubscriptionRow(row: { endpoint: string; p256dh: string; auth: string }): boolean {
  const ep = (row.endpoint || '').trim();
  if (!ep || !/^https:\/\/\S+$/i.test(ep)) return false;
  if (!(row.p256dh || '').trim() || !(row.auth || '').trim()) return false;
  return true;
}

export async function getAdminPushStats() {
  await initDb();
  const exec = getDefaultExecutor();
  const [rows, totalUsersRow] = await Promise.all([
    exec.all<{
      id: string;
      user_id: string;
      endpoint: string;
      p256dh: string;
      auth: string;
      user_agent: string;
      updated_at: number | string;
    }>(
      'SELECT id, user_id, endpoint, p256dh, auth, user_agent, updated_at FROM push_subscriptions ORDER BY updated_at DESC'
    ),
    exec.get<{ cnt: number | string }>(
      'SELECT COUNT(DISTINCT user_id) AS cnt FROM push_subscriptions'
    ),
  ]);

  let invalidSyntaxCount = 0;
  for (const r of rows) {
    if (!isValidPushSubscriptionRow(r)) invalidSyntaxCount += 1;
  }

  return {
    totalSubscriptions: rows.length,
    uniqueUsers: Number(totalUsersRow?.cnt || 0),
    invalidSyntaxCount,
    vapidConfigured: Boolean(getVapidPublicKey()),
    fcmConfigured: Boolean((process.env.FCM_SERVER_KEY || '').trim()),
    recent: rows.slice(0, 20).map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      endpointHost: (() => {
        try {
          return new URL(r.endpoint).hostname;
        } catch {
          return 'invalid-url';
        }
      })(),
      userAgent: String(r.user_agent || 'Unknown').slice(0, 80),
      validFormat: isValidPushSubscriptionRow(r),
      updatedAt: Number(r.updated_at || 0),
    })),
  };
}

export async function pruneInvalidPushSubscriptions(): Promise<{
  checkedCount: number;
  removedCount: number;
}> {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<{
    id: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }>('SELECT id, endpoint, p256dh, auth FROM push_subscriptions');

  let removedCount = 0;
  for (const row of rows) {
    if (!isValidPushSubscriptionRow(row)) {
      await exec.run('DELETE FROM push_subscriptions WHERE id = ?', [row.id]);
      removedCount += 1;
    }
  }

  return {
    checkedCount: rows.length,
    removedCount,
  };
}
