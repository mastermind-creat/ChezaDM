import crypto from 'node:crypto';
import { getDefaultExecutor, initDb, withTransaction } from './db.ts';
import { initializePaystackTransaction } from './paystack.ts';
import { getTrustSuiteConfig } from './trust-flags.ts';
import {
  GENESIS_PREV_HASH,
  computeLedgerEntryHash,
  verifyChamaLedgerChain,
} from './trust-security.ts';

export type ChamaRole = 'chair' | 'secretary' | 'treasurer' | 'member';
export type ChamaFrequency = 'weekly' | 'biweekly' | 'monthly' | 'custom';
export type ChamaMode = 'rotation' | 'pool';
export type ChamaEntryType = 'contribution' | 'payout' | 'expense' | 'fine' | 'adjustment';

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
  treasurerId?: string;
  secretaryId?: string;
}): Promise<{ ok: true; roomId: string; chama: any } | { ok: false; status: number; error: string }> {
  await initDb();
  const name = String(input.name || '').trim().slice(0, 80);
  if (name.length < 2) return { ok: false, status: 400, error: 'Chama name is required.' };
  const contributionMinor = Math.round(Number(input.contributionMinor || 0));
  if (!Number.isFinite(contributionMinor) || contributionMinor < 100) {
    return { ok: false, status: 400, error: 'Contribution must be at least KES 1.00.' };
  }
  const fineMinor = Math.max(0, Math.round(Number(input.fineMinor || 0)));
  const roomId = `CHM${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const now = Date.now();
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(input.startDate)
    ? input.startDate
    : new Date(now).toISOString().slice(0, 10);
  const nextDueAt = computeNextDueAt(startDate, input.frequency, now);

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
         rotation_order_json, fine_minor, plan_tier, status, next_due_at,
         created_by, created_at, updated_at
       ) VALUES (?, ?, 'KES', ?, ?, ?, ?, ?, 'free', 'active', ?, ?, ?, ?)`,
      [
        roomId,
        contributionMinor,
        input.frequency,
        startDate,
        input.mode,
        JSON.stringify(Array.from(added)),
        fineMinor,
        nextDueAt,
        input.creatorId,
        now,
        now,
      ]
    );

    await emitChamaSystemMessage(
      exec,
      roomId,
      `Chama "${name}" created (record-keeping only). Contribution: ${formatKesMinor(contributionMinor)} (${input.frequency}).`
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
    return { ok: true as const };
  });
}

export async function getChamaDetails(roomId: string, requesterId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const [chama, room, members, myRole] = await Promise.all([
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

  return {
    roomId: String(room.id),
    name: String(room.name),
    myRole,
    contributionMinor: Number(chama.contribution_minor),
    currency: String(chama.currency || 'KES'),
    frequency: String(chama.frequency),
    startDate: String(chama.start_date),
    mode: String(chama.mode),
    rotationOrder: JSON.parse(String(chama.rotation_order_json || '[]')) as string[],
    fineMinor: Number(chama.fine_minor || 0),
    planTier: String(chama.plan_tier || 'free'),
    status: String(chama.status || 'active'),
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
  kind: 'payout' | 'expense' | 'officer_change' | 'adjustment';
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
    if (String(chama.status) === 'suspended') {
      return { ok: false as const, status: 403, error: 'This Chama is suspended.' };
    }

    const actorRole = await getMemberRole(exec, input.roomId, input.actorId);
    if (!actorRole || !OFFICIAL_ROLES.has(actorRole)) {
      return {
        ok: false as const,
        status: 403,
        error: 'Only Chama officials (chair, secretary, treasurer) can propose this action.',
      };
    }

    const id = crypto.randomUUID();
    const now = Date.now();
    await exec.run(
      `INSERT INTO chama_approval_requests (
         id, room_id, kind, payload_json, proposed_by, status,
         idempotency_key, required_approvals, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, 'pending', ?, 2, ?, ?)`,
      [id, input.roomId, input.kind, JSON.stringify(input.payload), input.actorId, idempotencyKey, now, now]
    );

    await emitChamaSystemMessage(
      exec,
      input.roomId,
      `Approval requested (${input.kind}): requires confirmation from 2 other officials.`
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

    if (kind === 'payout' || kind === 'expense' || kind === 'adjustment') {
      const rawAmt = Math.round(Number(payload.amountMinor || 0));
      const signedAmount =
        kind === 'payout' || kind === 'expense' ? -Math.abs(rawAmt) : rawAmt;
      const entry = await appendLedgerEntryInTx(exec, {
        roomId: input.roomId,
        entryType: kind as ChamaEntryType,
        memberId: String(payload.memberId || reqRow.proposed_by),
        amountMinor: signedAmount,
        method: (payload.method === 'cash' || payload.method === 'other' ? payload.method : 'mpesa_ref'),
        referenceText: String(payload.referenceText || ''),
        reason: String(payload.reason || `${kind} approved by 2 officials`),
        reversesEntryId: payload.reversesEntryId ? String(payload.reversesEntryId) : null,
        actorId: input.approverId,
        approvalRequestId: input.requestId,
      });
      executedEntryId = entry.id;
      await emitChamaSystemMessage(
        exec,
        input.roomId,
        `${kind.toUpperCase()} recorded (#${entry.seq}): ${formatKesMinor(signedAmount)} — approved by 2 officials.`
      );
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

  const id = crypto.randomUUID();
  await exec.run(
    `INSERT INTO chama_disputes (id, room_id, ledger_entry_id, raised_by, reason, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'open', ?)`,
    [id, input.roomId, input.ledgerEntryId, input.raisedBy, reason.slice(0, 500), Date.now()]
  );
  await emitChamaSystemMessage(
    exec,
    input.roomId,
    `A member raised a dispute on ledger entry ${input.ledgerEntryId.slice(0, 12)}…. Officials have been notified.`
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
    return { ok: true as const, alreadyFulfilled: false };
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
