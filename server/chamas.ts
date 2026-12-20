import crypto from 'node:crypto';
import { getDefaultExecutor, initDb, withTransaction } from './db.ts';
import { chargeMpesaStkPush, initializePaystackTransaction } from './paystack.ts';
import { getTrustSuiteConfig } from './trust-flags.ts';
import {
  GENESIS_PREV_HASH,
  computeLedgerEntryHash,
  verifyChamaLedgerChain,
} from './trust-security.ts';

export type ChamaRole = 'chair' | 'secretary' | 'treasurer' | 'member';
export type ChamaFrequency = 'weekly' | 'biweekly' | 'monthly' | 'custom';
export type ChamaMode = 'rotation' | 'pool' | 'goal';
export type ChamaEntryType = 'contribution' | 'payout' | 'expense' | 'fine' | 'adjustment';

export const CHAMA_REGISTRATION_NUDGE =
  'Tip: Register as a Self-Help Group at your sub-county Social Development office or Huduma Centre (~KES 1,000) with a constitution, minutes, and member list, then open a group bank account or Safaricom M-PESA Chama Account. ChezaDM only keeps records and never holds group funds.';

function buildConstitutionTemplate(input: {
  name: string;
  mode: ChamaMode;
  contributionMinor: number;
  frequency: ChamaFrequency;
  graceDays: number;
  fineMinor: number;
  termLimitMonths: number;
  quorumPct: number;
  disputeResponseHours: number;
}): string {
  const modeLabel =
    input.mode === 'rotation'
      ? 'Merry-go-round (rotating pot with optional turn swaps)'
      : input.mode === 'goal'
        ? 'Goal / Welfare Fund (one-off target & deadline)'
        : 'Savings Pool (shared running balance & spending votes)';
  return [
    `${input.name.toUpperCase()} — GROUP CONSTITUTION (TEMPLATE)`,
    `1. Purpose & Type: ${modeLabel}. ChezaDM is used strictly for record-keeping; all funds stay in the group's own bank or M-PESA Chama Account.`,
    `2. Contributions: ${formatKesMinor(input.contributionMinor)} every ${input.frequency}. Grace period: ${input.graceDays} day(s). Late fine: ${formatKesMinor(input.fineMinor)} (requires two officials to confirm).`,
    `3. Officials & Term Limits: Chair, Secretary, and Treasurer serve a maximum term of ${input.termLimitMonths} months. Changing officers or rules requires a room vote with at least ${input.quorumPct}% quorum and a two-thirds (67%) majority.`,
    `4. Approvals & Transparency: Every member sees the full append-only ledger. Treasurer confirms contributions. Payouts are requested by the Treasurer, approved by two other officials, paid outside ChezaDM, and confirmed by the recipient. Expenses need three officials (proposer + two).`,
    `5. Monthly Reconciliation: Two officials attest the real bank/M-PESA statement balance every month; any discrepancy flags the room immediately.`,
    `6. Disputes: Officials must respond within ${input.disputeResponseHours} hours. Unresolved disputes may go to a room vote or outside mediation (local chief or sub-county Social Development office).`,
    `7. Exit & Dissolution: Leaving members receive a statement of net share (contributions minus payouts and fines, plus adjustments). Closing the group requires a final distribution entry.`,
  ].join('\n\n');
}

function generateInviteCode(): string {
  return `CH${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

const OFFICIAL_ROLES = new Set<ChamaRole>(['chair', 'secretary', 'treasurer']);
const PLUS_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

function computeNextDueAt(startDateStr: string, frequency: ChamaFrequency, now = Date.now()): number {
  const base = Date.parse(startDateStr);
  const startMs = Number.isFinite(base) ? base : now;
  const stepMs =
    frequency === 'weekly'
      ? 7 * 86400_000
      : frequency === 'biweekly'
        ? 14 * 86400_000
        : 30 * 86400_000;
  let due = startMs;
  while (due <= now) due += stepMs;
  return due;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function csvSafeCell(val: unknown): string {
  const s = String(val ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

// Hook for posting system chat messages & push notifications (wired in server.ts/trust-routes.ts)
let systemMessageHook: ((roomId: string, text: string) => Promise<void>) | null = null;
let pushNotifyMembersHook: ((roomId: string, title: string, body: string) => Promise<number>) | null = null;

export function registerChamaHooks(hooks: {
  postSystemMessage?: (roomId: string, text: string) => Promise<void>;
  notifyRoomMembers?: (roomId: string, title: string, body: string) => Promise<number>;
}) {
  if (hooks.postSystemMessage) systemMessageHook = hooks.postSystemMessage;
  if (hooks.notifyRoomMembers) pushNotifyMembersHook = hooks.notifyRoomMembers;
}

async function emitChamaSystemMessage(exec: any, roomId: string, text: string) {
  const msgId = `sys_chama_${crypto.randomUUID()}`;
  const now = Date.now();
  await exec.run(
    `INSERT INTO messages (
       id, room_id, sender_id, sender_name, sender_username, content,
       timestamp, type, status, is_bot, reactions, is_edited, is_deleted, is_pinned, is_spoiler, notification_mode
     ) VALUES (?, ?, 'SYSTEM', 'Chama Ledger', '', ?, ?, 'SYSTEM', 'SENT', 0, '{}', 0, 0, 0, 0, 'NORMAL')`,
    [msgId, roomId, text.slice(0, 600), now]
  );
  if (systemMessageHook) {
    void systemMessageHook(roomId, text).catch(() => {});
  }
}

async function getMemberRole(exec: any, roomId: string, userId: string): Promise<ChamaRole | null> {
  const row = await exec.get(
    'SELECT chama_role FROM room_members WHERE room_id = ? AND user_id = ?',
    [roomId, userId]
  );
  if (!row) return null;
  const role = String(row.chama_role || 'member');
  if (role === 'chair' || role === 'secretary' || role === 'treasurer' || role === 'member') {
    return role;
  }
  return 'member';
}

function parseAdminIdsJson(raw: unknown): string[] {
  try {
    const parsed = JSON.parse(String(raw || '[]'));
    return Array.isArray(parsed) ? parsed.map((id) => String(id)) : [];
  } catch {
    return [];
  }
}

async function isRoomAdminInDb(exec: any, roomId: string, userId: string): Promise<boolean> {
  const room = await exec.get(
    'SELECT created_by, admin_ids FROM rooms WHERE id = ?',
    [roomId]
  );
  if (!room) return false;
  if (String(room.created_by || '') === userId) return true;
  return parseAdminIdsJson(room.admin_ids).includes(userId);
}

export async function canPayChamaPlus(roomId: string, userId: string): Promise<boolean> {
  await initDb();
  const exec = getDefaultExecutor();
  const [isGroupAdmin, role] = await Promise.all([
    isRoomAdminInDb(exec, roomId, userId),
    getMemberRole(exec, roomId, userId),
  ]);
  return isGroupAdmin || role === 'chair' || role === 'treasurer';
}

function formatKesMinor(amountMinor: number): string {
  const sign = amountMinor < 0 ? '-' : '';
  return `${sign}KES ${(Math.abs(amountMinor) / 100).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// =========================================================================
// Append-Only Ledger Writer (NO UPDATE or DELETE code path exists!)
// =========================================================================

async function appendLedgerEntryInTx(
  exec: any,
  input: {
    roomId: string;
    entryType: ChamaEntryType;
    memberId: string;
    amountMinor: number;
    method: 'mpesa_ref' | 'cash' | 'other';
    referenceText?: string;
    reason?: string;
    reversesEntryId?: string | null;
    actorId: string;
    approvalRequestId?: string | null;
  }
) {
  const tail = await exec.get(
    'SELECT seq, entry_hash FROM chama_ledger_entries WHERE room_id = ? ORDER BY seq DESC LIMIT 1',
    [input.roomId]
  );
  const nextSeq = Number(tail?.seq || 0) + 1;
  const prevHash = tail?.entry_hash ? String(tail.entry_hash) : GENESIS_PREV_HASH;
  const createdAt = Date.now();
  const id = `chg_${crypto.randomUUID()}`;
  const referenceText = String(input.referenceText || '').trim().slice(0, 80);
  const reason = String(input.reason || '').trim().slice(0, 300);

  const entryHash = computeLedgerEntryHash({
    roomId: input.roomId,
    seq: nextSeq,
    entryType: input.entryType,
    memberId: input.memberId,
    amountMinor: Math.round(input.amountMinor),
    method: input.method,
    referenceText,
    reason,
    reversesEntryId: input.reversesEntryId || null,
    actorId: input.actorId,
    approvalRequestId: input.approvalRequestId || null,
    prevHash,
    createdAt,
  });

  await exec.run(
    `INSERT INTO chama_ledger_entries (
       id, room_id, seq, entry_type, member_id, amount_minor, method,
       reference_text, reason, reverses_entry_id, actor_id, approval_request_id,
       prev_hash, entry_hash, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.roomId,
      nextSeq,
      input.entryType,
      input.memberId,
      Math.round(input.amountMinor),
      input.method,
      referenceText,
      reason,
      input.reversesEntryId || null,
      input.actorId,
      input.approvalRequestId || null,
      prevHash,
      entryHash,
      createdAt,
    ]
  );

  return { id, seq: nextSeq, entryHash, createdAt };
}

// =========================================================================
// Create Chama, Settings & Member Roles (record-keeping only)
// =========================================================================

export async function createChamaRoom(input: {
  creatorId: string;
  name: string;
  contributionMinor: number;
  frequency: ChamaFrequency;
  startDate: string;
  mode: ChamaMode;
  fineMinor?: number;
  graceDays?: number;
  goalTargetMinor?: number;
  goalDeadline?: string;
  isRegistered?: boolean;
  registrationNumber?: string;
  termLimitMonths?: number;
  quorumPct?: number;
  disputeResponseHours?: number;
  treasurerId?: string;
  secretaryId?: string;
}): Promise<{ ok: true; roomId: string; chama: any } | { ok: false; status: number; error: string }> {
  await initDb();
  const name = String(input.name || '').trim().slice(0, 80);
  if (name.length < 2) return { ok: false, status: 400, error: 'Chama name is required.' };
  const mode: ChamaMode =
    input.mode === 'pool' || input.mode === 'goal' ? input.mode : 'rotation';
  const contributionMinor = Math.round(Number(input.contributionMinor || 0));
  if (!Number.isFinite(contributionMinor) || contributionMinor < 100) {
    return { ok: false, status: 400, error: 'Contribution must be at least KES 1.00.' };
  }
  const fineMinor = Math.max(0, Math.round(Number(input.fineMinor || 0)));
  const graceDays = Math.max(0, Math.min(30, Math.round(Number(input.graceDays || 0))));
  const goalTargetMinor = Math.max(0, Math.round(Number(input.goalTargetMinor || 0)));
  const goalDeadline = /^\d{4}-\d{2}-\d{2}$/.test(String(input.goalDeadline || ''))
    ? String(input.goalDeadline)
    : '';
  const termLimitMonths = Math.max(3, Math.min(60, Math.round(Number(input.termLimitMonths || 12))));
  const quorumPct = Math.max(25, Math.min(100, Math.round(Number(input.quorumPct || 50))));
  const disputeResponseHours = Math.max(12, Math.min(336, Math.round(Number(input.disputeResponseHours || 72))));
  const isRegistered = input.isRegistered ? 1 : 0;
  const registrationNumber = String(input.registrationNumber || '').trim().slice(0, 64);
  const inviteCode = generateInviteCode();
  const roomId = `CHM${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const now = Date.now();
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(input.startDate)
    ? input.startDate
    : new Date(now).toISOString().slice(0, 10);
  const nextDueAt = computeNextDueAt(startDate, input.frequency, now);
  const officerTermEndsAt = now + termLimitMonths * 30 * 86400_000;
  const constitutionText = buildConstitutionTemplate({
    name,
    mode,
    contributionMinor,
    frequency: input.frequency,
    graceDays,
    fineMinor,
    termLimitMonths,
    quorumPct,
    disputeResponseHours,
  });

  await withTransaction(async (exec) => {
    await exec.run(
      `INSERT INTO rooms (
         id, name, type, created_by, created_at, active_bots, admin_ids,
         is_broadcast, requires_approval, allow_member_approval, is_direct
       ) VALUES (?, ?, 'CHAMA', ?, ?, '[]', ?, 0, 1, 0, 0)`,
      [roomId, name, input.creatorId, now, JSON.stringify([input.creatorId])]
    );

    await exec.run(
      `INSERT INTO room_members (room_id, user_id, joined_at, chama_role)
       VALUES (?, ?, ?, 'chair')`,
      [roomId, input.creatorId, now]
    );

    const added = new Set<string>([input.creatorId]);
    if (input.treasurerId && !added.has(input.treasurerId)) {
      const exists = await exec.get('SELECT id FROM users WHERE id = ?', [input.treasurerId]);
      if (exists) {
        await exec.run(
          `INSERT INTO room_members (room_id, user_id, joined_at, chama_role)
           VALUES (?, ?, ?, 'treasurer')`,
          [roomId, input.treasurerId, now]
        );
        added.add(input.treasurerId);
      }
    }
    if (input.secretaryId && !added.has(input.secretaryId)) {
      const exists = await exec.get('SELECT id FROM users WHERE id = ?', [input.secretaryId]);
      if (exists) {
        await exec.run(
          `INSERT INTO room_members (room_id, user_id, joined_at, chama_role)
           VALUES (?, ?, ?, 'secretary')`,
          [roomId, input.secretaryId, now]
        );
        added.add(input.secretaryId);
      }
    }

    await exec.run(
      `INSERT INTO chama_configs (
         room_id, contribution_minor, currency, frequency, start_date, mode,
         rotation_order_json, fine_minor, grace_days, goal_target_minor, goal_deadline,
         is_registered, registration_number, term_limit_months, quorum_pct,
         dispute_response_hours, constitution_text, invite_code, officer_term_ends_at,
         plan_tier, status, next_due_at, created_by, created_at, updated_at
       ) VALUES (?, ?, 'KES', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'free', 'active', ?, ?, ?, ?)`,
      [
        roomId,
        contributionMinor,
        input.frequency,
        startDate,
        mode,
        JSON.stringify(Array.from(added)),
        fineMinor,
        graceDays,
        goalTargetMinor,
        goalDeadline,
        isRegistered,
        registrationNumber,
        termLimitMonths,
        quorumPct,
        disputeResponseHours,
        constitutionText,
        inviteCode,
        officerTermEndsAt,
        nextDueAt,
        input.creatorId,
        now,
        now,
      ]
    );

    await emitChamaSystemMessage(
      exec,
      roomId,
      `Chama "${name}" created (${mode}, record-keeping only). Contribution: ${formatKesMinor(contributionMinor)} (${input.frequency}). Invite code: ${inviteCode}.`
    );
  });

  return {
    ok: true,
    roomId,
    chama: await getChamaDetails(roomId, input.creatorId),
  };
}

export async function addChamaMember(input: {
  roomId: string;
  actorId: string;
  memberId: string;
  role?: ChamaRole;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  await initDb();
  const cfgSuite = await getTrustSuiteConfig();
  return withTransaction(async (exec) => {
    const chama = await exec.get<any>('SELECT * FROM chama_configs WHERE room_id = ?', [input.roomId]);
    if (!chama) return { ok: false as const, status: 404, error: 'Chama not found.' };
    if (String(chama.status) === 'suspended') {
      return { ok: false as const, status: 403, error: 'This Chama is currently suspended.' };
    }
    const actorRole = await getMemberRole(exec, input.roomId, input.actorId);
    if (!actorRole || !OFFICIAL_ROLES.has(actorRole)) {
      return { ok: false as const, status: 403, error: 'Only Chama officials can add members.' };
    }

    const existing = await exec.get('SELECT user_id FROM room_members WHERE room_id = ? AND user_id = ?', [
      input.roomId,
      input.memberId,
    ]);
    if (existing) return { ok: true as const };

    if (String(chama.plan_tier) !== 'plus') {
      const cnt = await exec.get<{ cnt: number | string }>(
        'SELECT COUNT(*) AS cnt FROM room_members WHERE room_id = ?',
        [input.roomId]
      );
      if (Number(cnt?.cnt || 0) >= cfgSuite.chama_free_member_limit) {
        return {
          ok: false as const,
          status: 403,
          error: `Free Chama plan supports up to ${cfgSuite.chama_free_member_limit} members. Upgrade to Chama Plus to add more.`,
        };
      }
    }

    const role: ChamaRole = input.role && OFFICIAL_ROLES.has(input.role) ? 'member' : 'member';
    // Officer assignments after creation MUST go through dual-control approval requests!
    await exec.run(
      'INSERT INTO room_members (room_id, user_id, joined_at, chama_role) VALUES (?, ?, ?, ?)',
      [input.roomId, input.memberId, Date.now(), role]
    );
    const order: string[] = JSON.parse(String(chama.rotation_order_json || '[]'));
    if (!order.includes(input.memberId)) {
      order.push(input.memberId);
      await exec.run(
        'UPDATE chama_configs SET rotation_order_json = ?, updated_at = ? WHERE room_id = ?',
        [JSON.stringify(order), Date.now(), input.roomId]
      );
    }
    return { ok: true as const };
  });
}

export async function getChamaDetails(roomId: string, requesterId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const [chama, room, members, myRole, isGroupAdmin, cfgSuite] = await Promise.all([
    exec.get<any>('SELECT * FROM chama_configs WHERE room_id = ?', [roomId]),
    exec.get<any>('SELECT id, name, type, created_by, created_at FROM rooms WHERE id = ?', [roomId]),
    exec.all<any>(
      `SELECT rm.user_id, rm.chama_role, rm.joined_at, u.name, u.username
       FROM room_members rm
       LEFT JOIN users u ON u.id = rm.user_id
       WHERE rm.room_id = ?
       ORDER BY rm.joined_at ASC`,
      [roomId]
    ),
    getMemberRole(exec, roomId, requesterId),
    isRoomAdminInDb(exec, roomId, requesterId),
    getTrustSuiteConfig(),
  ]);
  if (!chama || !room || !myRole) return null;

  const ledgerAgg = await exec.get<any>(
    `SELECT COALESCE(SUM(amount_minor), 0) AS net_balance,
            COALESCE(SUM(CASE WHEN entry_type = 'contribution' THEN amount_minor ELSE 0 END), 0) AS total_contributions,
            COUNT(*) AS entry_count
     FROM chama_ledger_entries
     WHERE room_id = ?`,
    [roomId]
  );

  const planTier = String(chama.plan_tier || 'free');
  const freeMemberLimit = cfgSuite.chama_free_member_limit;
  const needsPlusUpgrade = members.length > freeMemberLimit && planTier !== 'plus';
  const canPayPlus = isGroupAdmin || myRole === 'chair' || myRole === 'treasurer';

  return {
    roomId: String(room.id),
    name: String(room.name),
    myRole,
    isGroupAdmin,
    canPayPlus,
    freeMemberLimit,
    needsPlusUpgrade,
    contributionMinor: Number(chama.contribution_minor),
    currency: String(chama.currency || 'KES'),
    frequency: String(chama.frequency),
    startDate: String(chama.start_date),
    mode: String(chama.mode),
    rotationOrder: JSON.parse(String(chama.rotation_order_json || '[]')) as string[],
    fineMinor: Number(chama.fine_minor || 0),
    graceDays: Number(chama.grace_days || 0),
    goalTargetMinor: Number(chama.goal_target_minor || 0),
    goalDeadline: String(chama.goal_deadline || ''),
    isRegistered: Boolean(chama.is_registered),
    registrationNumber: String(chama.registration_number || ''),
    registrationNudge: chama.is_registered ? null : CHAMA_REGISTRATION_NUDGE,
    termLimitMonths: Number(chama.term_limit_months || 12),
    officerTermEndsAt: chama.officer_term_ends_at ? Number(chama.officer_term_ends_at) : null,
    quorumPct: Number(chama.quorum_pct || 50),
    disputeResponseHours: Number(chama.dispute_response_hours || 72),
    constitutionText: String(chama.constitution_text || ''),
    inviteCode: String(chama.invite_code || room.id),
    planTier,
    status: String(chama.status || 'active'),
    closedAt: chama.closed_at ? Number(chama.closed_at) : null,
    closedReason: String(chama.closed_reason || ''),
    nextDueAt: chama.next_due_at ? Number(chama.next_due_at) : null,
    summary: {
      netBalanceMinor: Number(ledgerAgg?.net_balance || 0),
      totalContributionsMinor: Number(ledgerAgg?.total_contributions || 0),
      entryCount: Number(ledgerAgg?.entry_count || 0),
      memberCount: members.length,
    },
    members: members.map((m) => ({
      userId: String(m.user_id),
      role: String(m.chama_role || 'member') as ChamaRole,
      name: String(m.name || ''),
      username: String(m.username || ''),
      joinedAt: Number(m.joined_at || 0),
    })),
  };
}

export async function getChamaStatusForRoom(roomId: string, userId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const [room, myRole, isGroupAdmin, chama, cntRow, cfgSuite] = await Promise.all([
    exec.get<any>('SELECT id, name, type, is_direct FROM rooms WHERE id = ?', [roomId]),
    getMemberRole(exec, roomId, userId),
    isRoomAdminInDb(exec, roomId, userId),
    exec.get<any>('SELECT room_id, mode, plan_tier, status, contribution_minor, frequency, is_registered FROM chama_configs WHERE room_id = ?', [roomId]),
    exec.get<{ cnt: number | string }>('SELECT COUNT(*) AS cnt FROM room_members WHERE room_id = ?', [roomId]),
    getTrustSuiteConfig(),
  ]);
  if (!room || !myRole) return null;
  const memberCount = Number(cntRow?.cnt || 0);
  const freeMemberLimit = cfgSuite.chama_free_member_limit;
  const planTier = chama ? String(chama.plan_tier || 'free') : 'free';
  return {
    roomId: String(room.id),
    isDirect: Boolean(room.is_direct),
    activated: Boolean(chama),
    isGroupAdmin,
    myRole,
    canPayPlus: isGroupAdmin || myRole === 'chair' || myRole === 'treasurer',
    memberCount,
    freeMemberLimit,
    chamaPlusPriceKes: cfgSuite.chama_plus_price_kes_subunits / 100,
    needsPlusUpgrade: memberCount > freeMemberLimit && planTier !== 'plus',
    chama: chama
      ? {
          mode: String(chama.mode),
          planTier,
          status: String(chama.status),
          contributionMinor: Number(chama.contribution_minor || 0),
          frequency: String(chama.frequency),
          isRegistered: Boolean(chama.is_registered),
        }
      : null,
  };
}

export async function activateChamaOnRoom(input: {
  roomId: string;
  actorId: string;
  contributionMinor: number;
  frequency: ChamaFrequency;
  startDate?: string;
  mode: ChamaMode;
  fineMinor?: number;
  graceDays?: number;
  goalTargetMinor?: number;
  goalDeadline?: string;
  isRegistered?: boolean;
  registrationNumber?: string;
  termLimitMonths?: number;
  quorumPct?: number;
  disputeResponseHours?: number;
  treasurerId?: string;
  secretaryId?: string;
}): Promise<
  | { ok: true; roomId: string; needsPlusUpgrade: boolean; chama: any }
  | { ok: false; status: number; error: string }
> {
  await initDb();
  const mode: ChamaMode =
    input.mode === 'pool' || input.mode === 'goal' ? input.mode : 'rotation';
  const contributionMinor = Math.round(Number(input.contributionMinor || 0));
  if (!Number.isFinite(contributionMinor) || contributionMinor < 100) {
    return { ok: false, status: 400, error: 'Contribution must be at least KES 1.00.' };
  }
  const fineMinor = Math.max(0, Math.round(Number(input.fineMinor || 0)));
  const graceDays = Math.max(0, Math.min(30, Math.round(Number(input.graceDays || 0))));
  const goalTargetMinor = Math.max(0, Math.round(Number(input.goalTargetMinor || 0)));
  const goalDeadline = /^\d{4}-\d{2}-\d{2}$/.test(String(input.goalDeadline || ''))
    ? String(input.goalDeadline)
    : '';
  const termLimitMonths = Math.max(3, Math.min(60, Math.round(Number(input.termLimitMonths || 12))));
  const quorumPct = Math.max(25, Math.min(100, Math.round(Number(input.quorumPct || 50))));
  const disputeResponseHours = Math.max(12, Math.min(336, Math.round(Number(input.disputeResponseHours || 72))));
  const isRegistered = input.isRegistered ? 1 : 0;
  const registrationNumber = String(input.registrationNumber || '').trim().slice(0, 64);
  const now = Date.now();
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(input.startDate || ''))
    ? String(input.startDate)
    : new Date(now).toISOString().slice(0, 10);
  const nextDueAt = computeNextDueAt(startDate, input.frequency, now);
  const officerTermEndsAt = now + termLimitMonths * 30 * 86400_000;
  const inviteCode = generateInviteCode();
  const cfgSuite = await getTrustSuiteConfig();

  const txResult = await withTransaction(async (exec) => {
    const room = await exec.get<any>(
      'SELECT id, name, is_direct, created_by, admin_ids FROM rooms WHERE id = ?',
      [input.roomId]
    );
    if (!room) return { ok: false as const, status: 404, error: 'Group not found.' };
    if (Boolean(room.is_direct)) {
      return { ok: false as const, status: 400, error: 'Chama can only be activated inside a group chat.' };
    }
    const isAdmin =
      String(room.created_by || '') === input.actorId ||
      parseAdminIdsJson(room.admin_ids).includes(input.actorId);
    if (!isAdmin) {
      return { ok: false as const, status: 403, error: 'Only a group admin can activate Chama for this group.' };
    }

    const existing = await exec.get('SELECT room_id FROM chama_configs WHERE room_id = ?', [input.roomId]);
    if (existing) {
      return { ok: false as const, status: 409, error: 'Chama is already active in this group.' };
    }

    const members = await exec.all<{ user_id: string }>(
      'SELECT user_id FROM room_members WHERE room_id = ? ORDER BY joined_at ASC',
      [input.roomId]
    );
    const memberIds = members.map((m) => String(m.user_id));
    if (!memberIds.includes(input.actorId)) {
      return { ok: false as const, status: 403, error: 'You must be a member of this group to activate Chama.' };
    }

    // Set activating group admin as chair; assign optional existing members as treasurer / secretary
    await exec.run(
      "UPDATE room_members SET chama_role = 'chair' WHERE room_id = ? AND user_id = ?",
      [input.roomId, input.actorId]
    );
    if (
      input.treasurerId &&
      input.treasurerId !== input.actorId &&
      memberIds.includes(input.treasurerId)
    ) {
      await exec.run(
        "UPDATE room_members SET chama_role = 'treasurer' WHERE room_id = ? AND user_id = ?",
        [input.roomId, input.treasurerId]
      );
    }
    if (
      input.secretaryId &&
      input.secretaryId !== input.actorId &&
      input.secretaryId !== input.treasurerId &&
      memberIds.includes(input.secretaryId)
    ) {
      await exec.run(
        "UPDATE room_members SET chama_role = 'secretary' WHERE room_id = ? AND user_id = ?",
        [input.roomId, input.secretaryId]
      );
    }

    const roomName = String(room.name || 'Group');
    const constitutionText = buildConstitutionTemplate({
      name: roomName,
      mode,
      contributionMinor,
      frequency: input.frequency,
      graceDays,
      fineMinor,
      termLimitMonths,
      quorumPct,
      disputeResponseHours,
    });

    await exec.run(
      `INSERT INTO chama_configs (
         room_id, contribution_minor, currency, frequency, start_date, mode,
         rotation_order_json, fine_minor, grace_days, goal_target_minor, goal_deadline,
         is_registered, registration_number, term_limit_months, quorum_pct,
         dispute_response_hours, constitution_text, invite_code, officer_term_ends_at,
         plan_tier, status, next_due_at, created_by, created_at, updated_at
       ) VALUES (?, ?, 'KES', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'free', 'active', ?, ?, ?, ?)`,
      [
        input.roomId,
        contributionMinor,
        input.frequency,
        startDate,
        mode,
        JSON.stringify(memberIds),
        fineMinor,
        graceDays,
        goalTargetMinor,
        goalDeadline,
        isRegistered,
        registrationNumber,
        termLimitMonths,
        quorumPct,
        disputeResponseHours,
        constitutionText,
        inviteCode,
        officerTermEndsAt,
        nextDueAt,
        input.actorId,
        now,
        now,
      ]
    );

    const needsPlusUpgrade = memberIds.length > cfgSuite.chama_free_member_limit;
    const msg = needsPlusUpgrade
      ? `Chama activated for "${roomName}" (${mode}, record-keeping only). This group has ${memberIds.length} members (free limit: ${cfgSuite.chama_free_member_limit}). A group admin or treasurer can upgrade to Chama Plus inside Group Info to add more members and unlock group exports.`
      : `Chama activated for "${roomName}" (${mode}, record-keeping only). Contribution: ${formatKesMinor(contributionMinor)} (${input.frequency}). All funds stay in the group's own bank or M-PESA Chama Account.`;
    await emitChamaSystemMessage(exec, input.roomId, msg);

    return { ok: true as const, needsPlusUpgrade };
  });

  if (txResult.ok === false) return txResult;
  return {
    ok: true,
    roomId: input.roomId,
    needsPlusUpgrade: txResult.needsPlusUpgrade,
    chama: await getChamaDetails(input.roomId, input.actorId),
  };
}

export async function listUserChamas(userId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    `SELECT r.id, r.name, rm.chama_role, c.contribution_minor, c.frequency, c.mode, c.plan_tier, c.status, c.next_due_at,
            (SELECT COUNT(*) FROM room_members m2 WHERE m2.room_id = r.id) AS member_count
     FROM room_members rm
     INNER JOIN rooms r ON r.id = rm.room_id
     INNER JOIN chama_configs c ON c.room_id = r.id
     WHERE rm.user_id = ?
     ORDER BY r.created_at DESC`,
    [userId]
  );
  return rows.map((r) => ({
    roomId: String(r.id),
    name: String(r.name),
    myRole: String(r.chama_role || 'member') as ChamaRole,
    contributionMinor: Number(r.contribution_minor),
    frequency: String(r.frequency),
    mode: String(r.mode),
    planTier: String(r.plan_tier),
    status: String(r.status),
    nextDueAt: r.next_due_at ? Number(r.next_due_at) : null,
    memberCount: Number(r.member_count || 0),
  }));
}

// =========================================================================
// Treasurer Contribution Confirmation + Dual-Control Approval Engine
// =========================================================================

export async function confirmContribution(input: {
  roomId: string;
  actorId: string;
  memberId: string;
  amountMinor: number;
  method: 'mpesa_ref' | 'cash' | 'other';
  referenceText?: string;
  reason?: string;
}): Promise<{ ok: true; entry: any } | { ok: false; status: number; error: string }> {
  await initDb();
  const amountMinor = Math.round(Number(input.amountMinor || 0));
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
    return { ok: false, status: 400, error: 'Contribution amount must be positive.' };
  }

  return withTransaction(async (exec) => {
    const chama = await exec.get<any>('SELECT status FROM chama_configs WHERE room_id = ?', [input.roomId]);
    if (!chama) return { ok: false as const, status: 404, error: 'Chama not found.' };
    if (String(chama.status) === 'suspended') {
      return { ok: false as const, status: 403, error: 'This Chama is suspended.' };
    }
    const actorRole = await getMemberRole(exec, input.roomId, input.actorId);
    if (actorRole !== 'treasurer') {
      return { ok: false as const, status: 403, error: 'Only the Treasurer can confirm contributions.' };
    }
    const targetMember = await getMemberRole(exec, input.roomId, input.memberId);
    if (!targetMember) {
      return { ok: false as const, status: 404, error: 'Selected member is not in this Chama.' };
    }

    const entry = await appendLedgerEntryInTx(exec, {
      roomId: input.roomId,
      entryType: 'contribution',
      memberId: input.memberId,
      amountMinor,
      method: input.method,
      referenceText: input.referenceText,
      reason: input.reason || 'Member contribution confirmed',
      actorId: input.actorId,
    });

    await emitChamaSystemMessage(
      exec,
      input.roomId,
      `Contribution recorded (#${entry.seq}): ${formatKesMinor(amountMinor)} via ${input.method}${input.referenceText ? ` (ref: ${input.referenceText})` : ''}.`
    );
    return { ok: true as const, entry };
  });
}

export async function createChamaApprovalRequest(input: {
  roomId: string;
  actorId: string;
  kind: 'payout' | 'expense' | 'fine' | 'officer_change' | 'adjustment';
  payload: Record<string, unknown>;
  idempotencyKey?: string;
}): Promise<{ ok: true; request: any; duplicate: boolean } | { ok: false; status: number; error: string }> {
  await initDb();
  const idempotencyKey =
    (input.idempotencyKey || '').trim().slice(0, 120) || `req_${crypto.randomUUID()}`;

  return withTransaction(async (exec) => {
    const existing = await exec.get<any>(
      'SELECT * FROM chama_approval_requests WHERE idempotency_key = ?',
      [idempotencyKey]
    );
    if (existing) {
      return { ok: true as const, request: mapApprovalRequestRow(existing), duplicate: true };
    }

    const chama = await exec.get<any>('SELECT status FROM chama_configs WHERE room_id = ?', [input.roomId]);
    if (!chama) return { ok: false as const, status: 404, error: 'Chama not found.' };
    if (String(chama.status) === 'suspended' || String(chama.status) === 'closed') {
      return { ok: false as const, status: 403, error: `This Chama is ${String(chama.status)}.` };
    }

    const actorRole = await getMemberRole(exec, input.roomId, input.actorId);
    if (!actorRole || !OFFICIAL_ROLES.has(actorRole)) {
      return {
        ok: false as const,
        status: 403,
        error: 'Only Chama officials (chair, secretary, treasurer) can propose this action.',
      };
    }

    // Role matrix: treasurer initiates payouts; fines need proposer + 1 other official; expenses/payouts need proposer + 2 others.
    if (input.kind === 'payout' && actorRole !== 'treasurer') {
      return {
        ok: false as const,
        status: 403,
        error: 'Only the Treasurer can initiate payouts.',
      };
    }
    const requiredApprovals = input.kind === 'fine' ? 1 : 2;
    const id = crypto.randomUUID();
    const now = Date.now();
    await exec.run(
      `INSERT INTO chama_approval_requests (
         id, room_id, kind, payload_json, proposed_by, status,
         idempotency_key, required_approvals, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
      [id, input.roomId, input.kind, JSON.stringify(input.payload), input.actorId, idempotencyKey, requiredApprovals, now, now]
    );

    await emitChamaSystemMessage(
      exec,
      input.roomId,
      `Approval requested (${input.kind}): requires confirmation from ${requiredApprovals} other official${requiredApprovals === 1 ? '' : 's'}.`
    );

    const created = await exec.get<any>('SELECT * FROM chama_approval_requests WHERE id = ?', [id]);
    return { ok: true as const, request: mapApprovalRequestRow(created), duplicate: false };
  });
}

function mapApprovalRequestRow(r: any) {
  return {
    id: String(r.id),
    roomId: String(r.room_id),
    kind: String(r.kind),
    payload: JSON.parse(String(r.payload_json || '{}')),
    proposedBy: String(r.proposed_by),
    status: String(r.status),
    requiredApprovals: Number(r.required_approvals || 2),
    executedEntryId: r.executed_entry_id ? String(r.executed_entry_id) : null,
    createdAt: Number(r.created_at || 0),
    updatedAt: Number(r.updated_at || 0),
  };
}

/**
 * Dual control enforced on server AND in database (`UNIQUE(request_id, approver_id)` + `CHECK(approver_id <> proposed_by)`).
 * Executes atomically and idempotently once 2 OTHER officials approve.
 */
export async function decideChamaApprovalRequest(input: {
  roomId: string;
  requestId: string;
  approverId: string;
  decision: 'approve' | 'reject';
  note?: string;
}): Promise<
  | { ok: true; status: string; approvalsCount: number; executedEntryId: string | null }
  | { ok: false; status: number; error: string }
> {
  await initDb();
  return withTransaction(async (exec) => {
    const reqRow = await exec.get<any>(
      'SELECT * FROM chama_approval_requests WHERE id = ? AND room_id = ?',
      [input.requestId, input.roomId]
    );
    if (!reqRow) return { ok: false as const, status: 404, error: 'Approval request not found.' };
    if (String(reqRow.status) !== 'pending') {
      return {
        ok: true as const,
        status: String(reqRow.status),
        approvalsCount: Number(reqRow.required_approvals || 2),
        executedEntryId: reqRow.executed_entry_id ? String(reqRow.executed_entry_id) : null,
      };
    }

    const role = await getMemberRole(exec, input.roomId, input.approverId);
    if (!role || !OFFICIAL_ROLES.has(role)) {
      return { ok: false as const, status: 403, error: 'Only Chama officials can approve or reject.' };
    }
    if (String(reqRow.proposed_by) === input.approverId) {
      return { ok: false as const, status: 403, error: 'Self-approval is not allowed.' };
    }

    const already = await exec.get(
      'SELECT id FROM chama_approvals WHERE request_id = ? AND approver_id = ?',
      [input.requestId, input.approverId]
    );
    if (already) {
      return { ok: false as const, status: 409, error: 'You have already voted on this request.' };
    }

    const now = Date.now();
    await exec.run(
      `INSERT INTO chama_approvals (
         id, request_id, room_id, proposed_by, approver_id, decision, note, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        input.requestId,
        input.roomId,
        String(reqRow.proposed_by),
        input.approverId,
        input.decision,
        String(input.note || '').slice(0, 300),
        now,
      ]
    );

    if (input.decision === 'reject') {
      await exec.run(
        "UPDATE chama_approval_requests SET status = 'rejected', updated_at = ? WHERE id = ?",
        [now, input.requestId]
      );
      await emitChamaSystemMessage(
        exec,
        input.roomId,
        `Approval request (${reqRow.kind}) rejected by an official.`
      );
      return { ok: true as const, status: 'rejected', approvalsCount: 0, executedEntryId: null };
    }

    const countRow = await exec.get<{ cnt: number | string }>(
      "SELECT COUNT(*) AS cnt FROM chama_approvals WHERE request_id = ? AND decision = 'approve'",
      [input.requestId]
    );
    const approvalsCount = Number(countRow?.cnt || 0);
    const needed = Number(reqRow.required_approvals || 2);
    if (approvalsCount < needed) {
      return { ok: true as const, status: 'pending', approvalsCount, executedEntryId: null };
    }

    // Execute atomically & idempotently!
    const payload = JSON.parse(String(reqRow.payload_json || '{}'));
    const kind = String(reqRow.kind);
    let executedEntryId: string | null = null;

    if (kind === 'payout' || kind === 'expense' || kind === 'fine' || kind === 'adjustment') {
      const rawAmt = Math.round(Number(payload.amountMinor || 0));
      const signedAmount =
        kind === 'payout' || kind === 'expense' || kind === 'fine' ? -Math.abs(rawAmt) : rawAmt;
      const recipientId = String(payload.memberId || reqRow.proposed_by);
      const entry = await appendLedgerEntryInTx(exec, {
        roomId: input.roomId,
        entryType: kind as ChamaEntryType,
        memberId: recipientId,
        amountMinor: signedAmount,
        method: (payload.method === 'cash' || payload.method === 'other' ? payload.method : 'mpesa_ref'),
        referenceText: String(payload.referenceText || ''),
        reason: String(payload.reason || `${kind} approved by ${needed} other official(s)`),
        reversesEntryId: payload.reversesEntryId ? String(payload.reversesEntryId) : null,
        actorId: input.approverId,
        approvalRequestId: input.requestId,
      });
      executedEntryId = entry.id;

      if (kind === 'payout') {
        await exec.run(
          `INSERT INTO chama_payout_confirmations (
             id, room_id, approval_request_id, ledger_entry_id, recipient_id, amount_minor, status, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, 'awaiting_recipient', ?)`,
          [crypto.randomUUID(), input.roomId, input.requestId, entry.id, recipientId, Math.abs(rawAmt), now]
        );
        await emitChamaSystemMessage(
          exec,
          input.roomId,
          `PAYOUT recorded (#${entry.seq}): ${formatKesMinor(signedAmount)} — approved by ${needed} officials. Awaiting recipient confirmation.`
        );
      } else {
        await emitChamaSystemMessage(
          exec,
          input.roomId,
          `${kind.toUpperCase()} recorded (#${entry.seq}): ${formatKesMinor(signedAmount)} — approved by ${needed} official${needed === 1 ? '' : 's'}.`
        );
      }
    } else if (kind === 'officer_change') {
      const targetUserId = String(payload.targetUserId || '');
      const newRole = String(payload.newRole || 'member') as ChamaRole;
      if (['chair', 'secretary', 'treasurer', 'member'].includes(newRole)) {
        await exec.run(
          'UPDATE room_members SET chama_role = ? WHERE room_id = ? AND user_id = ?',
          [newRole, input.roomId, targetUserId]
        );
        await emitChamaSystemMessage(
          exec,
          input.roomId,
          `Officer change executed (approved by 2 officials): member role set to ${newRole}.`
        );
      }
    }

    await exec.run(
      `UPDATE chama_approval_requests
       SET status = 'executed', executed_entry_id = ?, updated_at = ?
       WHERE id = ?`,
      [executedEntryId, now, input.requestId]
    );

    return { ok: true as const, status: 'executed', approvalsCount, executedEntryId };
  });
}

// =========================================================================
// Ledger Read, Chain Verification, Disputes & CSV/HTML Statements
// =========================================================================

export async function listChamaLedgerEntries(roomId: string, filterMemberId?: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    filterMemberId
      ? `SELECT l.*, u.name AS member_name, u.username AS member_username
         FROM chama_ledger_entries l
         LEFT JOIN users u ON u.id = l.member_id
         WHERE l.room_id = ? AND l.member_id = ?
         ORDER BY l.seq ASC`
      : `SELECT l.*, u.name AS member_name, u.username AS member_username
         FROM chama_ledger_entries l
         LEFT JOIN users u ON u.id = l.member_id
         WHERE l.room_id = ?
         ORDER BY l.seq ASC`,
    filterMemberId ? [roomId, filterMemberId] : [roomId]
  );

  return rows.map((r) => ({
    id: String(r.id),
    roomId: String(r.room_id),
    seq: Number(r.seq),
    entryType: String(r.entry_type),
    memberId: String(r.member_id),
    memberName: String(r.member_name || r.member_username || ''),
    amountMinor: Number(r.amount_minor),
    method: String(r.method),
    referenceText: String(r.reference_text || ''),
    reason: String(r.reason || ''),
    reversesEntryId: r.reverses_entry_id ? String(r.reverses_entry_id) : null,
    actorId: String(r.actor_id),
    approvalRequestId: r.approval_request_id ? String(r.approval_request_id) : null,
    prevHash: String(r.prev_hash),
    entryHash: String(r.entry_hash),
    createdAt: Number(r.created_at),
  }));
}

export async function verifyChamaChainIntegrity(roomId: string) {
  const entries = await listChamaLedgerEntries(roomId);
  return verifyChamaLedgerChain(entries);
}

export async function listChamaApprovalRequests(roomId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const [reqs, votes] = await Promise.all([
    exec.all<any>(
      'SELECT * FROM chama_approval_requests WHERE room_id = ? ORDER BY created_at DESC LIMIT 50',
      [roomId]
    ),
    exec.all<any>('SELECT * FROM chama_approvals WHERE room_id = ?', [roomId]),
  ]);
  const votesByReq = new Map<string, any[]>();
  for (const v of votes) {
    const key = String(v.request_id);
    const list = votesByReq.get(key) || [];
    list.push({
      approverId: String(v.approver_id),
      decision: String(v.decision),
      note: String(v.note || ''),
      createdAt: Number(v.created_at),
    });
    votesByReq.set(key, list);
  }
  return reqs.map((r) => ({
    ...mapApprovalRequestRow(r),
    votes: votesByReq.get(String(r.id)) || [],
  }));
}

export async function raiseChamaDispute(input: {
  roomId: string;
  ledgerEntryId: string;
  raisedBy: string;
  reason: string;
}): Promise<{ ok: true; disputeId: string } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const role = await getMemberRole(exec, input.roomId, input.raisedBy);
  if (!role) return { ok: false, status: 403, error: 'You are not a member of this Chama.' };
  const entry = await exec.get(
    'SELECT id FROM chama_ledger_entries WHERE id = ? AND room_id = ?',
    [input.ledgerEntryId, input.roomId]
  );
  if (!entry) return { ok: false, status: 404, error: 'Ledger entry not found.' };
  const reason = String(input.reason || '').trim();
  if (reason.length < 5) return { ok: false, status: 400, error: 'Explain why you are disputing this entry.' };

  const chama = await exec.get<any>('SELECT dispute_response_hours FROM chama_configs WHERE room_id = ?', [
    input.roomId,
  ]);
  const slaHours = Number(chama?.dispute_response_hours || 72);
  const now = Date.now();
  const responseDeadlineAt = now + slaHours * 3600_000;

  const id = crypto.randomUUID();
  await exec.run(
    `INSERT INTO chama_disputes (id, room_id, ledger_entry_id, raised_by, reason, status, response_deadline_at, created_at)
     VALUES (?, ?, ?, ?, ?, 'open', ?, ?)`,
    [id, input.roomId, input.ledgerEntryId, input.raisedBy, reason.slice(0, 500), responseDeadlineAt, now]
  );
  await emitChamaSystemMessage(
    exec,
    input.roomId,
    `A member raised a dispute on ledger entry ${input.ledgerEntryId.slice(0, 12)}…. Officials must respond within ${slaHours} hours.`
  );
  return { ok: true, disputeId: id };
}

export async function listChamaDisputes(roomId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    `SELECT d.*, u.username AS raised_by_username
     FROM chama_disputes d
     LEFT JOIN users u ON u.id = d.raised_by
     WHERE d.room_id = ?
     ORDER BY d.created_at DESC`,
    [roomId]
  );
  return rows.map((d) => ({
    id: String(d.id),
    roomId: String(d.room_id),
    ledgerEntryId: String(d.ledger_entry_id),
    raisedBy: String(d.raised_by),
    raisedByUsername: String(d.raised_by_username || ''),
    reason: String(d.reason),
    status: String(d.status),
    responseDeadlineAt: d.response_deadline_at ? Number(d.response_deadline_at) : null,
    officialResponse: String(d.official_response || ''),
    respondedBy: d.responded_by ? String(d.responded_by) : null,
    respondedAt: d.responded_at ? Number(d.responded_at) : null,
    escalatedTo: String(d.escalated_to || 'none'),
    resolutionNote: String(d.resolution_note || ''),
    createdAt: Number(d.created_at),
  }));
}

export function exportChamaStatementCsv(entries: Array<any>): string {
  const header = ['Seq', 'Date', 'Type', 'Member', 'Amount (KES)', 'Method', 'Reference', 'Reason', 'Hash'];
  const lines = [header.map(csvSafeCell).join(',')];
  for (const e of entries) {
    lines.push(
      [
        e.seq,
        new Date(e.createdAt).toISOString(),
        e.entryType,
        e.memberName || e.memberId,
        (Number(e.amountMinor) / 100).toFixed(2),
        e.method,
        e.referenceText,
        e.reason,
        e.entryHash.slice(0, 16),
      ]
        .map(csvSafeCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

export function exportChamaStatementHtml(chamaName: string, entries: Array<any>): string {
  const totalMinor = entries.reduce((sum, e) => sum + Number(e.amountMinor || 0), 0);
  const rowsHtml = entries
    .map(
      (e) =>
        `<tr><td>${Number(e.seq)}</td><td>${escapeHtml(new Date(e.createdAt).toISOString().slice(0, 10))}</td><td>${escapeHtml(e.entryType)}</td><td>${escapeHtml(e.memberName || e.memberId)}</td><td style="text-align:right">${escapeHtml(formatKesMinor(Number(e.amountMinor)))}</td><td>${escapeHtml(e.method)} ${escapeHtml(e.referenceText)}</td><td>${escapeHtml(e.reason)}</td></tr>`
    )
    .join('');

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(chamaName)} Statement</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#0f172a}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #cbd5e1;padding:8px;font-size:12px;text-align:left}th{background:#f1f5f9}.note{margin-top:16px;font-size:11px;color:#475569}</style></head><body><h1>${escapeHtml(chamaName)} — Ledger Statement</h1><p>Record-keeping only. Net recorded balance: <strong>${escapeHtml(formatKesMinor(totalMinor))}</strong></p><table><thead><tr><th>#</th><th>Date</th><th>Type</th><th>Member</th><th>Amount</th><th>Method / Ref</th><th>Reason</th></tr></thead><tbody>${rowsHtml}</tbody></table><p class="note">ChezaDM does not hold, collect, or disburse Chama funds. Every entry is hash-chained for tamper evidence.</p></body></html>`;
}

// =========================================================================
// Chama Plus Plan Entitlement (Paystack) + Cron Reminders
// =========================================================================

export async function initializeChamaPlusCheckout(input: {
  roomId: string;
  userId: string;
  userEmail: string;
  callbackUrl?: string;
}) {
  await initDb();
  const cfg = await getTrustSuiteConfig();
  const amountSubunits = cfg.chama_plus_price_kes_subunits;
  const reference = `chmaplus_${input.roomId.slice(0, 8)}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  try {
    const checkout = await initializePaystackTransaction({
      email: input.userEmail || `${input.userId.toLowerCase()}@chezadm.app`,
      amountKobo: amountSubunits,
      reference,
      callbackUrl: input.callbackUrl,
      metadata: {
        item_type: 'chama_plus',
        room_id: input.roomId,
        user_id: input.userId,
      },
    });
    return { ok: true as const, ...checkout, amountKesSubunits: amountSubunits };
  } catch (err: any) {
    return { ok: false as const, status: 503, error: err?.message || 'Unable to start Chama Plus checkout.' };
  }
}

export async function fulfillChamaPlusPayment(input: {
  roomId: string;
  userId: string;
  reference: string;
  verifiedAmountSubunits: number;
}) {
  await initDb();
  const cfg = await getTrustSuiteConfig();
  if (input.verifiedAmountSubunits < cfg.chama_plus_price_kes_subunits) {
    return { ok: false as const, error: 'Verified payment amount is less than Chama Plus price.' };
  }
  return withTransaction(async (exec) => {
    const existing = await exec.get(
      'SELECT id FROM chama_plan_entitlements WHERE reference = ?',
      [input.reference]
    );
    if (existing) return { ok: true as const, alreadyFulfilled: true };

    const now = Date.now();
    await exec.run(
      `INSERT INTO chama_plan_entitlements (
         id, room_id, purchased_by, plan, source, reference, status, expires_at, created_at, updated_at
       ) VALUES (?, ?, ?, 'plus', 'purchase', ?, 'active', ?, ?, ?)
       ON CONFLICT (reference) DO NOTHING`,
      [crypto.randomUUID(), input.roomId, input.userId, input.reference, now + PLUS_DURATION_MS, now, now]
    );
    await exec.run(
      "UPDATE chama_configs SET plan_tier = 'plus', updated_at = ? WHERE room_id = ?",
      [now, input.roomId]
    );
    await emitChamaSystemMessage(
      exec,
      input.roomId,
      'Chama Plus is now active for 30 days — higher member capacity and full group CSV/HTML exports unlocked.'
    );
    return { ok: true as const, alreadyFulfilled: false };
  });
}

export async function initializeChamaPlusMpesaStk(input: {
  roomId: string;
  userId: string;
  userEmail: string;
  phone: string;
}) {
  await initDb();
  const allowed = await canPayChamaPlus(input.roomId, input.userId);
  if (!allowed) {
    return {
      ok: false as const,
      status: 403,
      error: 'Only a group admin, Chama chair, or treasurer can pay for Chama Plus.',
    };
  }
  const cfg = await getTrustSuiteConfig();
  const amountSubunits = cfg.chama_plus_price_kes_subunits;
  const reference = `chmaplus_stk_${input.roomId.slice(0, 8)}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  try {
    const prompt = await chargeMpesaStkPush({
      email: input.userEmail || `${input.userId.toLowerCase()}@chezadm.app`,
      amountKobo: amountSubunits,
      reference,
      phone: input.phone,
      metadata: {
        item_type: 'chama_plus',
        room_id: input.roomId,
        user_id: input.userId,
      },
    });
    return { ok: true as const, ...prompt, amountKesSubunits: amountSubunits };
  } catch (err: any) {
    return {
      ok: false as const,
      status: 400,
      error: err?.message || 'Unable to send M-Pesa prompt for Chama Plus.',
    };
  }
}

export async function purchaseChamaPlusWithWallet(input: {
  roomId: string;
  userId: string;
}): Promise<
  | { ok: true; reference: string; balanceAfterKobo: number; expiresAt: number }
  | { ok: false; status: number; error: string }
> {
  await initDb();
  const allowed = await canPayChamaPlus(input.roomId, input.userId);
  if (!allowed) {
    return {
      ok: false,
      status: 403,
      error: 'Only a group admin, Chama chair, or treasurer can pay for Chama Plus.',
    };
  }
  const cfg = await getTrustSuiteConfig();
  const priceKobo = cfg.chama_plus_price_kes_subunits;
  const reference = `chmaplus_wal_${input.roomId.slice(0, 8)}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  return withTransaction(async (exec) => {
    const chama = await exec.get<any>('SELECT room_id, status FROM chama_configs WHERE room_id = ?', [
      input.roomId,
    ]);
    if (!chama) return { ok: false as const, status: 404, error: 'Chama not found.' };

    const now = Date.now();
    // Atomic debit: only succeeds if wallet has sufficient balance (0% platform tip fee)
    const debit = await exec.run(
      `UPDATE user_wallets
       SET balance_kobo = balance_kobo - ?, total_sent_kobo = total_sent_kobo + ?, updated_at = ?
       WHERE user_id = ? AND balance_kobo >= ?`,
      [priceKobo, priceKobo, now, input.userId, priceKobo]
    );
    if (debit.changes === 0) {
      return {
        ok: false as const,
        status: 400,
        error: `Insufficient wallet balance. Top up at least ${formatKesMinor(priceKobo)} or pay via M-Pesa.`,
      };
    }

    const walletAfter = await exec.get<{ balance_kobo: number | string; currency: string }>(
      'SELECT balance_kobo, currency FROM user_wallets WHERE user_id = ?',
      [input.userId]
    );
    const balanceAfterKobo = Number(walletAfter?.balance_kobo || 0);
    const expiresAt = now + PLUS_DURATION_MS;

    await exec.run(
      `INSERT INTO wallet_ledger (
         id, user_id, tx_type, direction, source, amount_kobo, balance_after_kobo,
         currency, counterparty_id, counterparty_name, counterparty_username,
         reference, description, status, created_at
       ) VALUES (?, ?, 'PURCHASE', 'DEBIT', 'WALLET', ?, ?, ?, NULL, 'ChezaDM Chama Plus', '', ?, ?, 'COMPLETED', ?)`,
      [
        crypto.randomUUID(),
        input.userId,
        priceKobo,
        balanceAfterKobo,
        String(walletAfter?.currency || 'KES'),
        reference,
        `Chama Plus (30 days) for group ${input.roomId}`,
        now,
      ]
    );

    await exec.run(
      `INSERT INTO chama_plan_entitlements (
         id, room_id, purchased_by, plan, source, reference, status, expires_at, created_at, updated_at
       ) VALUES (?, ?, ?, 'plus', 'wallet', ?, 'active', ?, ?, ?)
       ON CONFLICT (reference) DO NOTHING`,
      [crypto.randomUUID(), input.roomId, input.userId, reference, expiresAt, now, now]
    );

    await exec.run(
      "UPDATE chama_configs SET plan_tier = 'plus', updated_at = ? WHERE room_id = ?",
      [now, input.roomId]
    );

    await emitChamaSystemMessage(
      exec,
      input.roomId,
      `Chama Plus activated for 30 days via wallet payment (${formatKesMinor(priceKobo)}). Higher member limit and group CSV/HTML exports are unlocked.`
    );

    return { ok: true as const, reference, balanceAfterKobo, expiresAt };
  });
}

export async function runChamaRemindersCron(): Promise<{
  dueSoonSent: number;
  overdueSent: number;
  monthlySummarySent: number;
}> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const cycleKey = new Date(now).toISOString().slice(0, 7); // YYYY-MM
  const dayKey = new Date(now).toISOString().slice(0, 10);
  const dueSoonWindowMs = 3 * 24 * 60 * 60 * 1000;

  const chamas = await exec.all<any>(
    "SELECT room_id, contribution_minor, next_due_at, frequency FROM chama_configs WHERE status = 'active'"
  );

  let dueSoonSent = 0;
  let overdueSent = 0;
  let monthlySummarySent = 0;

  for (const c of chamas) {
    const roomId = String(c.room_id);
    const nextDueAt = Number(c.next_due_at || 0);
    if (nextDueAt > now && nextDueAt <= now + dueSoonWindowMs) {
      const already = await exec.get(
        "SELECT id FROM chama_reminder_runs WHERE room_id = ? AND cycle_key = ? AND reminder_type = 'due_soon'",
        [roomId, dayKey]
      );
      if (!already) {
        const msg = `Reminder: next Chama contribution (${formatKesMinor(Number(c.contribution_minor))}) is due soon.`;
        await emitChamaSystemMessage(exec, roomId, msg);
        const sent = pushNotifyMembersHook ? await pushNotifyMembersHook(roomId, 'Chama Reminder', msg).catch(() => 0) : 0;
        await exec.run(
          "INSERT INTO chama_reminder_runs (id, room_id, cycle_key, reminder_type, sent_count, sent_at) VALUES (?, ?, ?, 'due_soon', ?, ?) ON CONFLICT (room_id, cycle_key, reminder_type) DO NOTHING",
          [crypto.randomUUID(), roomId, dayKey, sent, now]
        );
        dueSoonSent += 1;
      }
    } else if (nextDueAt > 0 && nextDueAt <= now) {
      const already = await exec.get(
        "SELECT id FROM chama_reminder_runs WHERE room_id = ? AND cycle_key = ? AND reminder_type = 'overdue'",
        [roomId, dayKey]
      );
      if (!already) {
        const msg = `Overdue notice: Chama contribution cycle (${formatKesMinor(Number(c.contribution_minor))}) is past its scheduled date.`;
        await emitChamaSystemMessage(exec, roomId, msg);
        const sent = pushNotifyMembersHook ? await pushNotifyMembersHook(roomId, 'Chama Overdue Notice', msg).catch(() => 0) : 0;
        await exec.run(
          "INSERT INTO chama_reminder_runs (id, room_id, cycle_key, reminder_type, sent_count, sent_at) VALUES (?, ?, ?, 'overdue', ?, ?) ON CONFLICT (room_id, cycle_key, reminder_type) DO NOTHING",
          [crypto.randomUUID(), roomId, dayKey, sent, now]
        );
        overdueSent += 1;
      }
    }

    // Monthly summary on day 1 of the month (idempotent per YYYY-MM)
    if (new Date(now).getUTCDate() === 1) {
      const alreadySum = await exec.get(
        "SELECT id FROM chama_reminder_runs WHERE room_id = ? AND cycle_key = ? AND reminder_type = 'monthly_summary'",
        [roomId, cycleKey]
      );
      if (!alreadySum) {
        const agg = await exec.get<{ net: number | string; cnt: number | string }>(
          'SELECT COALESCE(SUM(amount_minor), 0) AS net, COUNT(*) AS cnt FROM chama_ledger_entries WHERE room_id = ?',
          [roomId]
        );
        const summary = `Monthly summary (${cycleKey}): ${Number(agg?.cnt || 0)} recorded entries, net balance ${formatKesMinor(Number(agg?.net || 0))}.`;
        await emitChamaSystemMessage(exec, roomId, summary);
        await exec.run(
          "INSERT INTO chama_reminder_runs (id, room_id, cycle_key, reminder_type, sent_count, sent_at) VALUES (?, ?, ?, 'monthly_summary', 1, ?) ON CONFLICT (room_id, cycle_key, reminder_type) DO NOTHING",
          [crypto.randomUUID(), roomId, cycleKey, now]
        );
        monthlySummarySent += 1;
      }
    }
  }

  return { dueSoonSent, overdueSent, monthlySummarySent };
}

// =========================================================================
// Admin Metadata Overview, Suspend & Strictly Gated Ledger Inspection
// =========================================================================

export async function getAdminChamasOverview() {
  await initDb();
  const exec = getDefaultExecutor();
  const [rooms, disputes] = await Promise.all([
    exec.all<any>(
      `SELECT c.room_id, c.frequency, c.mode, c.plan_tier, c.status, c.suspended_reason, c.created_at,
              r.name,
              (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = c.room_id) AS member_count,
              (SELECT COUNT(*) FROM chama_disputes d WHERE d.room_id = c.room_id AND d.status = 'open') AS open_disputes
       FROM chama_configs c
       LEFT JOIN rooms r ON r.id = c.room_id
       ORDER BY c.created_at DESC
       LIMIT 100`
    ),
    exec.all<any>(
      `SELECT d.id, d.room_id, d.ledger_entry_id, d.reason, d.status, d.created_at, r.name AS room_name
       FROM chama_disputes d
       LEFT JOIN rooms r ON r.id = d.room_id
       ORDER BY CASE WHEN d.status = 'open' THEN 0 ELSE 1 END, d.created_at DESC
       LIMIT 100`
    ),
  ]);

  // Notice: NO ledger amounts or entries are ever returned by default!
  return {
    counts: {
      total: rooms.length,
      plus: rooms.filter((r) => String(r.plan_tier) === 'plus').length,
      suspended: rooms.filter((r) => String(r.status) === 'suspended').length,
      openDisputes: disputes.filter((d) => String(d.status) === 'open').length,
    },
    chamas: rooms.map((r) => ({
      roomId: String(r.room_id),
      name: String(r.name || ''),
      frequency: String(r.frequency),
      mode: String(r.mode),
      planTier: String(r.plan_tier),
      status: String(r.status),
      suspendedReason: String(r.suspended_reason || ''),
      memberCount: Number(r.member_count || 0),
      openDisputes: Number(r.open_disputes || 0),
      createdAt: Number(r.created_at || 0),
    })),
    disputes: disputes.map((d) => ({
      id: String(d.id),
      roomId: String(d.room_id),
      roomName: String(d.room_name || ''),
      ledgerEntryId: String(d.ledger_entry_id),
      reason: String(d.reason),
      status: String(d.status),
      createdAt: Number(d.created_at || 0),
    })),
  };
}

export async function setChamaSuspensionStatus(input: {
  roomId: string;
  suspended: boolean;
  reason: string;
  actorId: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const exists = await exec.get('SELECT room_id FROM chama_configs WHERE room_id = ?', [input.roomId]);
  if (!exists) return { ok: false, status: 404, error: 'Chama not found.' };
  const now = Date.now();
  await exec.run(
    `UPDATE chama_configs
     SET status = ?, suspended_reason = ?, suspended_by = ?, suspended_at = ?, updated_at = ?
     WHERE room_id = ?`,
    [
      input.suspended ? 'suspended' : 'active',
      input.suspended ? String(input.reason || '').slice(0, 300) : '',
      input.suspended ? input.actorId : null,
      input.suspended ? now : null,
      now,
      input.roomId,
    ]
  );
  return { ok: true };
}

/**
 * Strictly gated inspection: requires a valid reason, recent password re-entry (middleware),
 * AND an attached open/existing dispute or room report. Logs every inspection.
 */
export async function inspectChamaLedgerForDispute(input: {
  adminId: string;
  roomId: string;
  disputeOrReportId: string;
  reason: string;
}): Promise<{ ok: true; entries: any[]; chain: any } | { ok: false; status: number; error: string }> {
  await initDb();
  const reason = String(input.reason || '').trim();
  if (reason.length < 10) {
    return { ok: false, status: 400, error: 'Provide at least 10 characters explaining why inspection is needed.' };
  }
  const refId = String(input.disputeOrReportId || '').trim();
  if (!refId) {
    return { ok: false, status: 400, error: 'A linked dispute ID or room report ID is required.' };
  }

  const exec = getDefaultExecutor();
  const [dispute, report] = await Promise.all([
    exec.get('SELECT id FROM chama_disputes WHERE id = ? AND room_id = ?', [refId, input.roomId]),
    exec.get('SELECT id FROM user_reports WHERE id = ? AND room_id = ?', [refId, input.roomId]),
  ]);
  if (!dispute && !report) {
    return {
      ok: false,
      status: 403,
      error: 'Ledger inspection is allowed only when a dispute or report is attached to this Chama.',
    };
  }

  await exec.run(
    `INSERT INTO chama_admin_inspections (id, admin_id, room_id, dispute_or_report_id, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), input.adminId, input.roomId, refId, reason.slice(0, 400), Date.now()]
  );

  const entries = await listChamaLedgerEntries(input.roomId);
  const chain = verifyChamaLedgerChain(entries);
  return { ok: true, entries, chain };
}

// =========================================================================
// Full Chama Lifecycle Extensions (strictly record-keeping only)
// =========================================================================

export async function addChamaMemberByUsername(input: {
  roomId: string;
  actorId: string;
  username: string;
}): Promise<{ ok: true; memberId: string; username: string } | { ok: false; status: number; error: string }> {
  await initDb();
  const handle = String(input.username || '').trim().replace(/^@/, '').toLowerCase();
  if (!handle) return { ok: false, status: 400, error: 'Enter a valid @username.' };
  const exec = getDefaultExecutor();
  const user = await exec.get<{ id: string; username: string }>(
    'SELECT id, username FROM users WHERE LOWER(username) = ? LIMIT 1',
    [handle]
  );
  if (!user) return { ok: false, status: 404, error: `No ChezaDM user found with @${handle}.` };
  const res = await addChamaMember({
    roomId: input.roomId,
    actorId: input.actorId,
    memberId: String(user.id),
    role: 'member',
  });
  if (res.ok === false) return { ok: false, status: res.status, error: res.error };
  await emitChamaSystemMessage(exec, input.roomId, `@${user.username} was added to the Chama.`);
  return { ok: true, memberId: String(user.id), username: String(user.username) };
}

export async function updateChamaConstitutionAndMeta(input: {
  roomId: string;
  actorId: string;
  constitutionText?: string;
  isRegistered?: boolean;
  registrationNumber?: string;
  graceDays?: number;
  fineMinor?: number;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const role = await getMemberRole(exec, input.roomId, input.actorId);
  if (!role || !OFFICIAL_ROLES.has(role)) {
    return { ok: false, status: 403, error: 'Only Chama officials can update constitution or registration info.' };
  }
  const existing = await exec.get<any>('SELECT * FROM chama_configs WHERE room_id = ?', [input.roomId]);
  if (!existing) return { ok: false, status: 404, error: 'Chama not found.' };

  const constitutionText =
    input.constitutionText !== undefined
      ? String(input.constitutionText).slice(0, 6000)
      : String(existing.constitution_text || '');
  const isRegistered =
    input.isRegistered !== undefined ? (input.isRegistered ? 1 : 0) : Number(existing.is_registered || 0);
  const registrationNumber =
    input.registrationNumber !== undefined
      ? String(input.registrationNumber).trim().slice(0, 64)
      : String(existing.registration_number || '');
  const graceDays =
    input.graceDays !== undefined
      ? Math.max(0, Math.min(30, Math.round(Number(input.graceDays))))
      : Number(existing.grace_days || 0);
  const fineMinor =
    input.fineMinor !== undefined
      ? Math.max(0, Math.round(Number(input.fineMinor)))
      : Number(existing.fine_minor || 0);

  await exec.run(
    `UPDATE chama_configs
     SET constitution_text = ?, is_registered = ?, registration_number = ?,
         grace_days = ?, fine_minor = ?, updated_at = ?
     WHERE room_id = ?`,
    [constitutionText, isRegistered, registrationNumber, graceDays, fineMinor, Date.now(), input.roomId]
  );
  return { ok: true };
}

// ---------- Join via Invite Link/Code + Rules Acceptance ----------

export async function requestJoinChamaByInvite(input: {
  inviteCode: string;
  userId: string;
  acceptedRules: boolean;
  note?: string;
}): Promise<{ ok: true; requestId: string; roomId: string; roomName: string } | { ok: false; status: number; error: string }> {
  await initDb();
  if (!input.acceptedRules) {
    return { ok: false, status: 400, error: 'You must accept the Chama rules to request joining.' };
  }
  const code = String(input.inviteCode || '').trim().toUpperCase();
  if (!code) return { ok: false, status: 400, error: 'Enter a valid Chama invite code.' };

  const exec = getDefaultExecutor();
  const chama = await exec.get<any>(
    `SELECT c.room_id, c.status, r.name
     FROM chama_configs c
     INNER JOIN rooms r ON r.id = c.room_id
     WHERE UPPER(c.invite_code) = ? OR UPPER(c.room_id) = ?
     LIMIT 1`,
    [code, code]
  );
  if (!chama) return { ok: false, status: 404, error: 'No Chama found for that invite code.' };
  if (String(chama.status) !== 'active') {
    return { ok: false, status: 403, error: `This Chama is ${String(chama.status)} and not accepting members.` };
  }

  const alreadyMember = await exec.get(
    'SELECT user_id FROM room_members WHERE room_id = ? AND user_id = ?',
    [String(chama.room_id), input.userId]
  );
  if (alreadyMember) {
    return { ok: false, status: 409, error: 'You are already a member of this Chama.' };
  }

  const userRow = await exec.get<{ phone: string }>(
    'SELECT phone FROM users WHERE id = ?',
    [input.userId]
  );
  const phoneVerified = Boolean(String(userRow?.phone || '').trim()) ? 1 : 0;
  const now = Date.now();
  const id = crypto.randomUUID();
  await exec.run(
    `INSERT INTO chama_join_requests (id, room_id, user_id, rules_accepted_at, phone_verified, note, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
     ON CONFLICT (room_id, user_id) DO UPDATE SET
       rules_accepted_at = excluded.rules_accepted_at,
       phone_verified = excluded.phone_verified,
       note = excluded.note,
       status = 'pending',
       reviewed_by = NULL,
       reviewed_at = NULL`,
    [id, String(chama.room_id), input.userId, now, phoneVerified, String(input.note || '').slice(0, 200), now]
  );
  await emitChamaSystemMessage(
    exec,
    String(chama.room_id),
    `New join request submitted (rules accepted${phoneVerified ? ', phone on file' : ', phone not yet verified'}). Officials can review in Members & Swaps.`
  );
  return { ok: true, requestId: id, roomId: String(chama.room_id), roomName: String(chama.name) };
}

export async function listChamaJoinRequests(roomId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    `SELECT jr.*, u.name, u.username
     FROM chama_join_requests jr
     LEFT JOIN users u ON u.id = jr.user_id
     WHERE jr.room_id = ?
     ORDER BY jr.created_at DESC`,
    [roomId]
  );
  return rows.map((r) => ({
    id: String(r.id),
    roomId: String(r.room_id),
    userId: String(r.user_id),
    name: String(r.name || ''),
    username: String(r.username || ''),
    phoneVerified: Boolean(r.phone_verified),
    rulesAcceptedAt: Number(r.rules_accepted_at || 0),
    note: String(r.note || ''),
    status: String(r.status),
    createdAt: Number(r.created_at || 0),
  }));
}

export async function decideChamaJoinRequest(input: {
  roomId: string;
  requestId: string;
  actorId: string;
  decision: 'approve' | 'reject';
}): Promise<{ ok: true; status: string } | { ok: false; status: number; error: string }> {
  await initDb();
  const cfgSuite = await getTrustSuiteConfig();
  return withTransaction(async (exec) => {
    const role = await getMemberRole(exec, input.roomId, input.actorId);
    if (!role || !OFFICIAL_ROLES.has(role)) {
      return { ok: false as const, status: 403, error: 'Only Chama officials can approve or reject join requests.' };
    }
    const jr = await exec.get<any>(
      'SELECT * FROM chama_join_requests WHERE id = ? AND room_id = ?',
      [input.requestId, input.roomId]
    );
    if (!jr) return { ok: false as const, status: 404, error: 'Join request not found.' };
    if (String(jr.status) !== 'pending') {
      return { ok: true as const, status: String(jr.status) };
    }
    const now = Date.now();
    if (input.decision === 'reject') {
      await exec.run(
        "UPDATE chama_join_requests SET status = 'rejected', reviewed_by = ?, reviewed_at = ? WHERE id = ?",
        [input.actorId, now, input.requestId]
      );
      return { ok: true as const, status: 'rejected' };
    }

    const chama = await exec.get<any>('SELECT plan_tier, rotation_order_json FROM chama_configs WHERE room_id = ?', [
      input.roomId,
    ]);
    if (String(chama?.plan_tier) !== 'plus') {
      const cnt = await exec.get<{ cnt: number | string }>(
        'SELECT COUNT(*) AS cnt FROM room_members WHERE room_id = ?',
        [input.roomId]
      );
      if (Number(cnt?.cnt || 0) >= cfgSuite.chama_free_member_limit) {
        return {
          ok: false as const,
          status: 403,
          error: `Free Chama plan supports up to ${cfgSuite.chama_free_member_limit} members. Upgrade to Chama Plus.`,
        };
      }
    }

    await exec.run(
      `INSERT INTO room_members (room_id, user_id, joined_at, chama_role)
       VALUES (?, ?, ?, 'member')
       ON CONFLICT (room_id, user_id) DO NOTHING`,
      [input.roomId, String(jr.user_id), now]
    );
    const order: string[] = JSON.parse(String(chama?.rotation_order_json || '[]'));
    if (!order.includes(String(jr.user_id))) {
      order.push(String(jr.user_id));
      await exec.run('UPDATE chama_configs SET rotation_order_json = ?, updated_at = ? WHERE room_id = ?', [
        JSON.stringify(order),
        now,
        input.roomId,
      ]);
    }
    await exec.run(
      "UPDATE chama_join_requests SET status = 'approved', reviewed_by = ?, reviewed_at = ? WHERE id = ?",
      [input.actorId, now, input.requestId]
    );
    await emitChamaSystemMessage(exec, input.roomId, 'Join request approved — new member accepted the group rules.');
    return { ok: true as const, status: 'approved' };
  });
}

// ---------- Contribution Claims (Member submits ref -> Treasurer confirms) ----------

export async function submitContributionClaim(input: {
  roomId: string;
  memberId: string;
  amountMinor: number;
  method: 'mpesa_ref' | 'cash' | 'other';
  referenceText: string;
  note?: string;
}): Promise<{ ok: true; claimId: string } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const role = await getMemberRole(exec, input.roomId, input.memberId);
  if (!role) return { ok: false, status: 403, error: 'You are not a member of this Chama.' };
  const amountMinor = Math.round(Number(input.amountMinor || 0));
  if (!Number.isFinite(amountMinor) || amountMinor < 100) {
    return { ok: false, status: 400, error: 'Amount must be at least KES 1.00.' };
  }
  const ref = String(input.referenceText || '').trim().slice(0, 80);
  if (!ref) return { ok: false, status: 400, error: 'Enter the payment reference (e.g. M-Pesa code).' };
  const id = crypto.randomUUID();
  await exec.run(
    `INSERT INTO chama_contribution_claims (id, room_id, member_id, amount_minor, method, reference_text, note, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [id, input.roomId, input.memberId, amountMinor, input.method, ref, String(input.note || '').slice(0, 200), Date.now()]
  );
  await emitChamaSystemMessage(
    exec,
    input.roomId,
    `Payment reference submitted for ${formatKesMinor(amountMinor)} (${ref}). Awaiting treasurer confirmation.`
  );
  return { ok: true, claimId: id };
}

export async function listContributionClaims(roomId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    `SELECT c.*, u.name, u.username
     FROM chama_contribution_claims c
     LEFT JOIN users u ON u.id = c.member_id
     WHERE c.room_id = ?
     ORDER BY c.created_at DESC`,
    [roomId]
  );
  return rows.map((r) => ({
    id: String(r.id),
    roomId: String(r.room_id),
    memberId: String(r.member_id),
    memberName: String(r.name || ''),
    memberUsername: String(r.username || ''),
    amountMinor: Number(r.amount_minor || 0),
    method: String(r.method || 'mpesa_ref'),
    referenceText: String(r.reference_text || ''),
    note: String(r.note || ''),
    status: String(r.status),
    ledgerEntryId: r.ledger_entry_id ? String(r.ledger_entry_id) : null,
    createdAt: Number(r.created_at || 0),
  }));
}

export async function reviewContributionClaim(input: {
  roomId: string;
  claimId: string;
  actorId: string;
  decision: 'confirm' | 'reject';
}): Promise<{ ok: true; status: string; entryId: string | null } | { ok: false; status: number; error: string }> {
  await initDb();
  return withTransaction(async (exec) => {
    const role = await getMemberRole(exec, input.roomId, input.actorId);
    if (role !== 'treasurer') {
      return { ok: false as const, status: 403, error: 'Only the treasurer can confirm or reject contribution claims.' };
    }
    const claim = await exec.get<any>(
      'SELECT * FROM chama_contribution_claims WHERE id = ? AND room_id = ?',
      [input.claimId, input.roomId]
    );
    if (!claim) return { ok: false as const, status: 404, error: 'Claim not found.' };
    if (String(claim.status) !== 'pending') {
      return { ok: true as const, status: String(claim.status), entryId: claim.ledger_entry_id ? String(claim.ledger_entry_id) : null };
    }
    const now = Date.now();
    if (input.decision === 'reject') {
      await exec.run(
        "UPDATE chama_contribution_claims SET status = 'rejected', reviewed_by = ?, reviewed_at = ? WHERE id = ?",
        [input.actorId, now, input.claimId]
      );
      return { ok: true as const, status: 'rejected', entryId: null };
    }
    const entry = await appendLedgerEntryInTx(exec, {
      roomId: input.roomId,
      entryType: 'contribution',
      memberId: String(claim.member_id),
      amountMinor: Number(claim.amount_minor),
      method: (claim.method === 'cash' || claim.method === 'other' ? claim.method : 'mpesa_ref'),
      referenceText: String(claim.reference_text || ''),
      reason: String(claim.note || 'Confirmed against statement'),
      actorId: input.actorId,
    });
    await exec.run(
      "UPDATE chama_contribution_claims SET status = 'confirmed', ledger_entry_id = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?",
      [entry.id, input.actorId, now, input.claimId]
    );
    await emitChamaSystemMessage(
      exec,
      input.roomId,
      `Contribution confirmed (#${entry.seq}): ${formatKesMinor(Number(claim.amount_minor))} (${String(claim.reference_text)}).`
    );
    return { ok: true as const, status: 'confirmed', entryId: entry.id };
  });
}

// ---------- Merry-Go-Round Turn Swaps ----------

export async function requestTurnSwap(input: {
  roomId: string;
  requesterId: string;
  targetId: string;
  reason?: string;
}): Promise<{ ok: true; swapId: string } | { ok: false; status: number; error: string }> {
  await initDb();
  if (input.requesterId === input.targetId) {
    return { ok: false, status: 400, error: 'You cannot swap turns with yourself.' };
  }
  const exec = getDefaultExecutor();
  const [reqRole, tgtRole, chama] = await Promise.all([
    getMemberRole(exec, input.roomId, input.requesterId),
    getMemberRole(exec, input.roomId, input.targetId),
    exec.get<any>('SELECT mode FROM chama_configs WHERE room_id = ?', [input.roomId]),
  ]);
  if (!reqRole || !tgtRole) {
    return { ok: false, status: 403, error: 'Both members must belong to this Chama.' };
  }
  if (!chama || String(chama.mode) !== 'rotation') {
    return { ok: false, status: 400, error: 'Turn swaps are only available for Merry-go-round Chamas.' };
  }
  const id = crypto.randomUUID();
  await exec.run(
    `INSERT INTO chama_turn_swaps (id, room_id, requester_id, target_id, reason, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'pending_peer', ?)`,
    [id, input.roomId, input.requesterId, input.targetId, String(input.reason || '').slice(0, 200), Date.now()]
  );
  await emitChamaSystemMessage(exec, input.roomId, 'A turn-swap request was submitted. Waiting for the other member to agree.');
  return { ok: true, swapId: id };
}

export async function respondTurnSwap(input: {
  roomId: string;
  swapId: string;
  actorId: string;
  decision: 'agree' | 'decline';
}): Promise<{ ok: true; status: string } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const swap = await exec.get<any>('SELECT * FROM chama_turn_swaps WHERE id = ? AND room_id = ?', [
    input.swapId,
    input.roomId,
  ]);
  if (!swap) return { ok: false, status: 404, error: 'Turn swap not found.' };
  if (String(swap.target_id) !== input.actorId) {
    return { ok: false, status: 403, error: 'Only the requested swap partner can respond.' };
  }
  if (String(swap.status) !== 'pending_peer') {
    return { ok: true, status: String(swap.status) };
  }
  const now = Date.now();
  if (input.decision === 'decline') {
    await exec.run("UPDATE chama_turn_swaps SET status = 'rejected', resolved_at = ? WHERE id = ?", [now, input.swapId]);
    return { ok: true, status: 'rejected' };
  }
  await exec.run("UPDATE chama_turn_swaps SET status = 'pending_officials', peer_agreed_at = ? WHERE id = ?", [
    now,
    input.swapId,
  ]);
  await emitChamaSystemMessage(exec, input.roomId, 'Both members agreed to a turn swap. Waiting for official approval.');
  return { ok: true, status: 'pending_officials' };
}

export async function approveTurnSwap(input: {
  roomId: string;
  swapId: string;
  actorId: string;
  decision: 'approve' | 'reject';
}): Promise<{ ok: true; status: string; rotationOrder?: string[] } | { ok: false; status: number; error: string }> {
  await initDb();
  return withTransaction(async (exec) => {
    const role = await getMemberRole(exec, input.roomId, input.actorId);
    if (!role || !OFFICIAL_ROLES.has(role)) {
      return { ok: false as const, status: 403, error: 'Only Chama officials can approve turn swaps.' };
    }
    const swap = await exec.get<any>('SELECT * FROM chama_turn_swaps WHERE id = ? AND room_id = ?', [
      input.swapId,
      input.roomId,
    ]);
    if (!swap) return { ok: false as const, status: 404, error: 'Turn swap not found.' };
    if (String(swap.status) !== 'pending_officials') {
      return { ok: false as const, status: 400, error: 'Swap must first be agreed to by both members.' };
    }
    const now = Date.now();
    if (input.decision === 'reject') {
      await exec.run(
        "UPDATE chama_turn_swaps SET status = 'rejected', approved_by = ?, resolved_at = ? WHERE id = ?",
        [input.actorId, now, input.swapId]
      );
      return { ok: true as const, status: 'rejected' };
    }

    const chama = await exec.get<any>('SELECT rotation_order_json FROM chama_configs WHERE room_id = ?', [input.roomId]);
    const order: string[] = JSON.parse(String(chama?.rotation_order_json || '[]'));
    const idxA = order.indexOf(String(swap.requester_id));
    const idxB = order.indexOf(String(swap.target_id));
    if (idxA === -1) order.push(String(swap.requester_id));
    if (idxB === -1) order.push(String(swap.target_id));
    const i1 = order.indexOf(String(swap.requester_id));
    const i2 = order.indexOf(String(swap.target_id));
    [order[i1], order[i2]] = [order[i2], order[i1]];

    await exec.run('UPDATE chama_configs SET rotation_order_json = ?, updated_at = ? WHERE room_id = ?', [
      JSON.stringify(order),
      now,
      input.roomId,
    ]);
    await exec.run(
      "UPDATE chama_turn_swaps SET status = 'approved', approved_by = ?, resolved_at = ? WHERE id = ?",
      [input.actorId, now, input.swapId]
    );
    await emitChamaSystemMessage(exec, input.roomId, 'Turn swap approved by an official and rotation order updated.');
    return { ok: true as const, status: 'approved', rotationOrder: order };
  });
}

export async function listChamaTurnSwaps(roomId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    `SELECT s.*, u1.username AS req_username, u2.username AS tgt_username
     FROM chama_turn_swaps s
     LEFT JOIN users u1 ON u1.id = s.requester_id
     LEFT JOIN users u2 ON u2.id = s.target_id
     WHERE s.room_id = ?
     ORDER BY s.created_at DESC`,
    [roomId]
  );
  return rows.map((s) => ({
    id: String(s.id),
    requesterId: String(s.requester_id),
    requesterUsername: String(s.req_username || s.requester_id),
    targetId: String(s.target_id),
    targetUsername: String(s.tgt_username || s.target_id),
    reason: String(s.reason || ''),
    status: String(s.status),
    createdAt: Number(s.created_at || 0),
  }));
}

// ---------- Recipient Payout Confirmations ----------

export async function listPayoutConfirmations(roomId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    `SELECT p.*, u.name, u.username
     FROM chama_payout_confirmations p
     LEFT JOIN users u ON u.id = p.recipient_id
     WHERE p.room_id = ?
     ORDER BY p.created_at DESC`,
    [roomId]
  );
  return rows.map((p) => ({
    id: String(p.id),
    ledgerEntryId: String(p.ledger_entry_id),
    recipientId: String(p.recipient_id),
    recipientName: String(p.name || p.recipient_id),
    recipientUsername: String(p.username || ''),
    amountMinor: Number(p.amount_minor || 0),
    status: String(p.status),
    note: String(p.note || ''),
    confirmedAt: p.confirmed_at ? Number(p.confirmed_at) : null,
    createdAt: Number(p.created_at || 0),
  }));
}

export async function confirmPayoutReceipt(input: {
  roomId: string;
  confirmationId: string;
  recipientId: string;
  received: boolean;
  note?: string;
}): Promise<{ ok: true; status: string } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const conf = await exec.get<any>(
    'SELECT * FROM chama_payout_confirmations WHERE id = ? AND room_id = ?',
    [input.confirmationId, input.roomId]
  );
  if (!conf) return { ok: false, status: 404, error: 'Payout confirmation not found.' };
  if (String(conf.recipient_id) !== input.recipientId) {
    return { ok: false, status: 403, error: 'Only the payout recipient can confirm receipt.' };
  }
  const newStatus = input.received ? 'confirmed' : 'disputed';
  await exec.run(
    'UPDATE chama_payout_confirmations SET status = ?, note = ?, confirmed_at = ? WHERE id = ?',
    [newStatus, String(input.note || '').slice(0, 300), Date.now(), input.confirmationId]
  );
  await emitChamaSystemMessage(
    exec,
    input.roomId,
    input.received
      ? `Recipient confirmed receipt of payout ${formatKesMinor(Number(conf.amount_minor))}. Payout is now final.`
      : `ALERT: Recipient reported NOT receiving payout ${formatKesMinor(Number(conf.amount_minor))}. Please review immediately.`
  );
  return { ok: true, status: newStatus };
}

// ---------- Monthly Two-Official Reconciliation ----------

export async function submitChamaReconciliation(input: {
  roomId: string;
  actorId: string;
  periodKey: string;
  reportedBalanceMinor: number;
  note?: string;
}): Promise<{ ok: true; reconciliation: any } | { ok: false; status: number; error: string }> {
  await initDb();
  const periodKey = /^\d{4}-\d{2}$/.test(input.periodKey)
    ? input.periodKey
    : new Date().toISOString().slice(0, 7);
  const reported = Math.round(Number(input.reportedBalanceMinor || 0));

  return withTransaction(async (exec) => {
    const role = await getMemberRole(exec, input.roomId, input.actorId);
    if (!role || !OFFICIAL_ROLES.has(role)) {
      return { ok: false as const, status: 403, error: 'Only Chama officials can attest monthly balances.' };
    }
    const balRow = await exec.get<{ bal: number | string }>(
      'SELECT COALESCE(SUM(amount_minor), 0) AS bal FROM chama_ledger_entries WHERE room_id = ?',
      [input.roomId]
    );
    const ledgerBal = Number(balRow?.bal || 0);
    const existing = await exec.get<any>(
      'SELECT * FROM chama_reconciliations WHERE room_id = ? AND period_key = ?',
      [input.roomId, periodKey]
    );
    const now = Date.now();

    if (!existing) {
      const id = crypto.randomUUID();
      await exec.run(
        `INSERT INTO chama_reconciliations (
           id, room_id, period_key, ledger_balance_minor, reported_balance_minor,
           discrepancy_minor, status, attested_by_a, note, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'pending_second', ?, ?, ?)`,
        [id, input.roomId, periodKey, ledgerBal, reported, reported - ledgerBal, input.actorId, String(input.note || '').slice(0, 300), now]
      );
      await emitChamaSystemMessage(
        exec,
        input.roomId,
        `Reconciliation (${periodKey}) started: real balance reported as ${formatKesMinor(reported)}. Awaiting second official attestation.`
      );
      const row = await exec.get<any>('SELECT * FROM chama_reconciliations WHERE id = ?', [id]);
      return { ok: true as const, reconciliation: mapReconRow(row) };
    }

    if (String(existing.attested_by_a) === input.actorId) {
      return { ok: false as const, status: 403, error: 'A second, different official must complete reconciliation.' };
    }
    if (String(existing.status) !== 'pending_second') {
      return { ok: true as const, reconciliation: mapReconRow(existing) };
    }
    if (Number(existing.reported_balance_minor) !== reported) {
      return {
        ok: false as const,
        status: 409,
        error: `Second official balance (${formatKesMinor(reported)}) does not match first official (${formatKesMinor(Number(existing.reported_balance_minor))}). Verify the statement first.`,
      };
    }

    const diff = reported - ledgerBal;
    const status = diff === 0 ? 'matched' : 'discrepancy_flagged';
    await exec.run(
      `UPDATE chama_reconciliations
       SET ledger_balance_minor = ?, discrepancy_minor = ?, status = ?, attested_by_b = ?, finalized_at = ?
       WHERE id = ?`,
      [ledgerBal, diff, status, input.actorId, now, String(existing.id)]
    );
    await emitChamaSystemMessage(
      exec,
      input.roomId,
      diff === 0
        ? `Reconciliation (${periodKey}) MATCHED: bank/M-Pesa balance and ledger both show ${formatKesMinor(ledgerBal)}.`
        : `DISCREPANCY FLAGGED (${periodKey}): real balance ${formatKesMinor(reported)} vs ledger ${formatKesMinor(ledgerBal)} (difference ${formatKesMinor(diff)}).`
    );
    const updated = await exec.get<any>('SELECT * FROM chama_reconciliations WHERE id = ?', [String(existing.id)]);
    return { ok: true as const, reconciliation: mapReconRow(updated) };
  });
}

function mapReconRow(r: any) {
  return {
    id: String(r.id),
    periodKey: String(r.period_key),
    ledgerBalanceMinor: Number(r.ledger_balance_minor || 0),
    reportedBalanceMinor: Number(r.reported_balance_minor || 0),
    discrepancyMinor: Number(r.discrepancy_minor || 0),
    status: String(r.status),
    attestedByA: String(r.attested_by_a),
    attestedByB: r.attested_by_b ? String(r.attested_by_b) : null,
    note: String(r.note || ''),
    createdAt: Number(r.created_at || 0),
    finalizedAt: r.finalized_at ? Number(r.finalized_at) : null,
  };
}

export async function listChamaReconciliations(roomId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    'SELECT * FROM chama_reconciliations WHERE room_id = ? ORDER BY period_key DESC',
    [roomId]
  );
  return rows.map(mapReconRow);
}

// ---------- Meetings & Secretary Minutes ----------

export async function createChamaMeeting(input: {
  roomId: string;
  actorId: string;
  title: string;
  scheduledAt: number;
  roomLink?: string;
}): Promise<{ ok: true; meetingId: string } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const role = await getMemberRole(exec, input.roomId, input.actorId);
  if (!role || !OFFICIAL_ROLES.has(role)) {
    return { ok: false, status: 403, error: 'Only Chama officials can schedule meetings.' };
  }
  const title = String(input.title || '').trim().slice(0, 120);
  if (title.length < 3) return { ok: false, status: 400, error: 'Meeting title is required.' };
  const rawLink = String(input.roomLink || '').trim().slice(0, 240);
  const safeLink = !rawLink || /^https?:\/\//i.test(rawLink) || rawLink.startsWith('/') ? rawLink : '';
  const id = crypto.randomUUID();
  const now = Date.now();
  await exec.run(
    `INSERT INTO chama_meetings (id, room_id, title, scheduled_at, room_link, minutes_text, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, '', ?, ?, ?)`,
    [id, input.roomId, title, Number(input.scheduledAt || now), safeLink, input.actorId, now, now]
  );
  await emitChamaSystemMessage(
    exec,
    input.roomId,
    `Meeting scheduled: "${title}" on ${new Date(Number(input.scheduledAt || now)).toISOString().slice(0, 10)}.`
  );
  return { ok: true, meetingId: id };
}

export async function postChamaMinutes(input: {
  roomId: string;
  meetingId: string;
  actorId: string;
  minutesText: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const role = await getMemberRole(exec, input.roomId, input.actorId);
  if (role !== 'secretary') {
    return { ok: false, status: 403, error: 'Only the secretary can post meeting minutes.' };
  }
  const text = String(input.minutesText || '').trim().slice(0, 5000);
  if (text.length < 5) return { ok: false, status: 400, error: 'Enter meeting minutes before posting.' };
  const res = await exec.run(
    'UPDATE chama_meetings SET minutes_text = ?, minutes_by = ?, updated_at = ? WHERE id = ? AND room_id = ?',
    [text, input.actorId, Date.now(), input.meetingId, input.roomId]
  );
  if (res.changes === 0) return { ok: false, status: 404, error: 'Meeting not found.' };
  await emitChamaSystemMessage(exec, input.roomId, 'Secretary posted meeting minutes.');
  return { ok: true };
}

export async function listChamaMeetings(roomId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    'SELECT * FROM chama_meetings WHERE room_id = ? ORDER BY scheduled_at DESC',
    [roomId]
  );
  return rows.map((m) => ({
    id: String(m.id),
    title: String(m.title),
    scheduledAt: Number(m.scheduled_at || 0),
    roomLink: String(m.room_link || ''),
    minutesText: String(m.minutes_text || ''),
    createdBy: String(m.created_by),
    minutesBy: m.minutes_by ? String(m.minutes_by) : null,
    updatedAt: Number(m.updated_at || 0),
  }));
}

// ---------- Room Votes (Quorum + Two-Thirds for Officers/Rules) ----------

export async function createChamaVote(input: {
  roomId: string;
  actorId: string;
  kind: 'officer_change' | 'rule_change' | 'spending' | 'dispute_escalation' | 'election';
  title: string;
  description?: string;
  payload?: Record<string, unknown>;
  durationHours?: number;
}): Promise<{ ok: true; voteId: string } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const role = await getMemberRole(exec, input.roomId, input.actorId);
  if (!role) return { ok: false, status: 403, error: 'Only Chama members can start a vote.' };
  const title = String(input.title || '').trim().slice(0, 120);
  if (title.length < 4) return { ok: false, status: 400, error: 'Vote title is required.' };

  const [chama, cntRow] = await Promise.all([
    exec.get<any>('SELECT quorum_pct FROM chama_configs WHERE room_id = ?', [input.roomId]),
    exec.get<{ cnt: number | string }>('SELECT COUNT(*) AS cnt FROM room_members WHERE room_id = ?', [input.roomId]),
  ]);
  const quorumPct = Number(chama?.quorum_pct || 50);
  const supermajority = input.kind === 'officer_change' || input.kind === 'rule_change' || input.kind === 'election';
  const thresholdPct = supermajority ? 67 : 50;
  const eligibleCount = Math.max(1, Number(cntRow?.cnt || 1));
  const now = Date.now();
  const closesAt = now + Math.max(1, Math.min(336, Number(input.durationHours || 72))) * 3600_000;
  const id = crypto.randomUUID();

  await exec.run(
    `INSERT INTO chama_votes (
       id, room_id, kind, title, description, payload_json, quorum_pct, threshold_pct,
       eligible_count, status, created_by, closes_at, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
    [
      id,
      input.roomId,
      input.kind,
      title,
      String(input.description || '').slice(0, 500),
      JSON.stringify(input.payload || {}),
      quorumPct,
      thresholdPct,
      eligibleCount,
      input.actorId,
      closesAt,
      now,
    ]
  );
  await emitChamaSystemMessage(
    exec,
    input.roomId,
    `Vote opened: "${title}" (${supermajority ? 'requires two-thirds majority' : 'simple majority'}, ${quorumPct}% quorum).`
  );
  return { ok: true, voteId: id };
}

export async function castChamaVote(input: {
  roomId: string;
  voteId: string;
  voterId: string;
  choice: 'yes' | 'no' | 'abstain';
}): Promise<{ ok: true; yes: number; no: number; total: number } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const role = await getMemberRole(exec, input.roomId, input.voterId);
  if (!role) return { ok: false, status: 403, error: 'Only Chama members can vote.' };
  const vote = await exec.get<any>('SELECT * FROM chama_votes WHERE id = ? AND room_id = ?', [
    input.voteId,
    input.roomId,
  ]);
  if (!vote) return { ok: false, status: 404, error: 'Vote not found.' };
  if (String(vote.status) !== 'open') return { ok: false, status: 400, error: 'This vote is closed.' };

  try {
    await exec.run(
      `INSERT INTO chama_vote_ballots (id, vote_id, room_id, voter_id, choice, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), input.voteId, input.roomId, input.voterId, input.choice, Date.now()]
    );
  } catch {
    return { ok: false, status: 409, error: 'You have already cast your ballot.' };
  }

  const ballots = await exec.all<any>('SELECT choice FROM chama_vote_ballots WHERE vote_id = ?', [input.voteId]);
  const yes = ballots.filter((b) => String(b.choice) === 'yes').length;
  const no = ballots.filter((b) => String(b.choice) === 'no').length;
  return { ok: true, yes, no, total: ballots.length };
}

export async function closeChamaVote(input: {
  roomId: string;
  voteId: string;
  actorId: string;
}): Promise<{ ok: true; outcome: string; yes: number; no: number; total: number; quorumMet: boolean } | { ok: false; status: number; error: string }> {
  await initDb();
  return withTransaction(async (exec) => {
    const role = await getMemberRole(exec, input.roomId, input.actorId);
    if (!role || !OFFICIAL_ROLES.has(role)) {
      return { ok: false as const, status: 403, error: 'Only Chama officials can close a vote.' };
    }
    const vote = await exec.get<any>('SELECT * FROM chama_votes WHERE id = ? AND room_id = ?', [
      input.voteId,
      input.roomId,
    ]);
    if (!vote) return { ok: false as const, status: 404, error: 'Vote not found.' };
    const ballots = await exec.all<any>('SELECT choice FROM chama_vote_ballots WHERE vote_id = ?', [input.voteId]);
    const yes = ballots.filter((b) => String(b.choice) === 'yes').length;
    const no = ballots.filter((b) => String(b.choice) === 'no').length;
    const total = ballots.length;
    if (String(vote.status) !== 'open') {
      return { ok: true as const, outcome: String(vote.outcome || 'closed'), yes, no, total, quorumMet: true };
    }

    const eligible = Math.max(1, Number(vote.eligible_count || 1));
    const quorumNeeded = Math.ceil((eligible * Number(vote.quorum_pct || 50)) / 100);
    const quorumMet = total >= quorumNeeded;
    const votedYesNo = yes + no;
    const threshold = Number(vote.threshold_pct || 50);
    const passed = quorumMet && votedYesNo > 0 && (yes / votedYesNo) * 100 >= threshold;
    const outcome = !quorumMet ? 'no_quorum' : passed ? 'passed' : 'failed';
    const now = Date.now();

    if (outcome === 'passed') {
      const payload = JSON.parse(String(vote.payload_json || '{}'));
      if (
        (vote.kind === 'officer_change' || vote.kind === 'election') &&
        payload.targetUserId &&
        ['chair', 'secretary', 'treasurer', 'member'].includes(String(payload.newRole))
      ) {
        const chamaCfg = await exec.get<any>('SELECT term_limit_months FROM chama_configs WHERE room_id = ?', [input.roomId]);
        const termEnds = now + Number(chamaCfg?.term_limit_months || 12) * 30 * 86400_000;
        await exec.run('UPDATE room_members SET chama_role = ? WHERE room_id = ? AND user_id = ?', [
          String(payload.newRole),
          input.roomId,
          String(payload.targetUserId),
        ]);
        await exec.run('UPDATE chama_configs SET officer_term_ends_at = ?, updated_at = ? WHERE room_id = ?', [
          termEnds,
          now,
          input.roomId,
        ]);
      }
    }

    await exec.run(
      "UPDATE chama_votes SET status = 'closed', outcome = ?, closed_at = ? WHERE id = ?",
      [outcome, now, input.voteId]
    );
    await emitChamaSystemMessage(
      exec,
      input.roomId,
      `Vote closed ("${String(vote.title)}"): ${outcome.toUpperCase()} (${yes} yes / ${no} no, ${total}/${eligible} participated).`
    );
    return { ok: true as const, outcome, yes, no, total, quorumMet };
  });
}

export async function listChamaVotes(roomId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const [votes, ballots] = await Promise.all([
    exec.all<any>('SELECT * FROM chama_votes WHERE room_id = ? ORDER BY created_at DESC', [roomId]),
    exec.all<any>('SELECT vote_id, voter_id, choice FROM chama_vote_ballots WHERE room_id = ?', [roomId]),
  ]);
  const map = new Map<string, Array<{ voterId: string; choice: string }>>();
  for (const b of ballots) {
    const k = String(b.vote_id);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push({ voterId: String(b.voter_id), choice: String(b.choice) });
  }
  return votes.map((v) => {
    const bs = map.get(String(v.id)) || [];
    return {
      id: String(v.id),
      kind: String(v.kind),
      title: String(v.title),
      description: String(v.description || ''),
      quorumPct: Number(v.quorum_pct || 50),
      thresholdPct: Number(v.threshold_pct || 50),
      eligibleCount: Number(v.eligible_count || 1),
      status: String(v.status),
      outcome: v.outcome ? String(v.outcome) : null,
      yes: bs.filter((b) => b.choice === 'yes').length,
      no: bs.filter((b) => b.choice === 'no').length,
      total: bs.length,
      closesAt: Number(v.closes_at || 0),
    };
  });
}

// ---------- Dispute SLA Response & Escalation ----------

export async function respondToChamaDispute(input: {
  roomId: string;
  disputeId: string;
  actorId: string;
  response: string;
  resolve?: boolean;
}): Promise<{ ok: true; status: string } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const role = await getMemberRole(exec, input.roomId, input.actorId);
  if (!role || !OFFICIAL_ROLES.has(role)) {
    return { ok: false, status: 403, error: 'Only Chama officials can respond to disputes.' };
  }
  const text = String(input.response || '').trim().slice(0, 600);
  if (text.length < 5) return { ok: false, status: 400, error: 'Provide a clear official response.' };
  const newStatus = input.resolve ? 'resolved' : 'responded';
  const now = Date.now();
  const res = await exec.run(
    `UPDATE chama_disputes
     SET official_response = ?, responded_by = ?, responded_at = ?, status = ?,
         resolution_note = CASE WHEN ? = 'resolved' THEN ? ELSE resolution_note END,
         resolved_by = CASE WHEN ? = 'resolved' THEN ? ELSE resolved_by END,
         resolved_at = CASE WHEN ? = 'resolved' THEN ? ELSE resolved_at END
     WHERE id = ? AND room_id = ?`,
    [text, input.actorId, now, newStatus, newStatus, text, newStatus, input.actorId, newStatus, now, input.disputeId, input.roomId]
  );
  if (res.changes === 0) return { ok: false, status: 404, error: 'Dispute not found.' };
  await emitChamaSystemMessage(exec, input.roomId, `Official response posted to dispute (${newStatus}).`);
  return { ok: true, status: newStatus };
}

export async function escalateChamaDispute(input: {
  roomId: string;
  disputeId: string;
  actorId: string;
  target: 'room_vote' | 'outside_mediation';
}): Promise<{ ok: true; escalatedTo: string; voteId?: string } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const role = await getMemberRole(exec, input.roomId, input.actorId);
  if (!role) return { ok: false, status: 403, error: 'Only Chama members can escalate disputes.' };
  const dispute = await exec.get<any>('SELECT * FROM chama_disputes WHERE id = ? AND room_id = ?', [
    input.disputeId,
    input.roomId,
  ]);
  if (!dispute) return { ok: false, status: 404, error: 'Dispute not found.' };
  await exec.run("UPDATE chama_disputes SET status = 'escalated', escalated_to = ? WHERE id = ?", [
    input.target,
    input.disputeId,
  ]);
  let voteId: string | undefined;
  if (input.target === 'room_vote') {
    const v = await createChamaVote({
      roomId: input.roomId,
      actorId: input.actorId,
      kind: 'dispute_escalation',
      title: `Resolve dispute on entry ${String(dispute.ledger_entry_id).slice(0, 10)}`,
      description: String(dispute.reason),
      payload: { disputeId: input.disputeId },
    });
    if (v.ok) voteId = v.voteId;
  }
  await emitChamaSystemMessage(
    exec,
    input.roomId,
    input.target === 'outside_mediation'
      ? 'Dispute escalated to outside mediation (local chief or Social Development office). Export the HTML/CSV ledger statement as evidence — ChezaDM takes no sides.'
      : 'Dispute escalated to a room vote for members to decide.'
  );
  return { ok: true, escalatedTo: input.target, voteId };
}

// ---------- Exit Share & Closing the Chama ----------

export async function calculateMemberExitShare(roomId: string, memberId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    'SELECT entry_type, amount_minor FROM chama_ledger_entries WHERE room_id = ? AND member_id = ?',
    [roomId, memberId]
  );
  let contributedMinor = 0;
  let paidOutMinor = 0;
  let finesMinor = 0;
  let adjustmentsMinor = 0;
  for (const r of rows) {
    const amt = Number(r.amount_minor || 0);
    if (r.entry_type === 'contribution') contributedMinor += amt;
    else if (r.entry_type === 'payout') paidOutMinor += Math.abs(amt);
    else if (r.entry_type === 'fine') finesMinor += Math.abs(amt);
    else if (r.entry_type === 'adjustment') adjustmentsMinor += amt;
  }
  const netShareMinor = contributedMinor - paidOutMinor - finesMinor + adjustmentsMinor;
  return { memberId, contributedMinor, paidOutMinor, finesMinor, adjustmentsMinor, netShareMinor };
}

export async function closeChama(input: {
  roomId: string;
  actorId: string;
  reason: string;
}): Promise<{ ok: true; finalBalanceMinor: number } | { ok: false; status: number; error: string }> {
  await initDb();
  return withTransaction(async (exec) => {
    const role = await getMemberRole(exec, input.roomId, input.actorId);
    if (role !== 'chair') {
      return { ok: false as const, status: 403, error: 'Only the chair can close the Chama after final distribution.' };
    }
    const balRow = await exec.get<{ bal: number | string }>(
      'SELECT COALESCE(SUM(amount_minor), 0) AS bal FROM chama_ledger_entries WHERE room_id = ?',
      [input.roomId]
    );
    const bal = Number(balRow?.bal || 0);
    const reason = String(input.reason || '').trim().slice(0, 300) || 'Group dissolved by members';
    const now = Date.now();
    await exec.run(
      "UPDATE chama_configs SET status = 'closed', closed_at = ?, closed_reason = ?, updated_at = ? WHERE room_id = ?",
      [now, reason, now, input.roomId]
    );
    await emitChamaSystemMessage(
      exec,
      input.roomId,
      `Chama closed. Final recorded balance: ${formatKesMinor(bal)}. Reason: ${reason}`
    );
    return { ok: true as const, finalBalanceMinor: bal };
  });
}
