import crypto from 'node:crypto';
import {
  completePaystackPayment,
  finalizeWalletWithdrawal,
  getDefaultExecutor,
  initDb,
  markWalletWithdrawalProcessing,
  withTransaction,
} from './db.ts';
import { maskPhoneForAudit } from './admin.ts';
import { grantThemeAfterVerifiedPaystackPurchase } from './admin-themes.ts';
import {
  createPaystackRefund,
  initiatePaystackTransfer,
  isPaystackConfigured,
  listRecentPaystackTransactions,
  verifyPaystackTransaction,
} from './paystack.ts';
import type { MonetizationItemType, Room, User, WalletSummary } from '../types.ts';

// =========================================================================
// Paystack Webhook Settlement Hook (Shared by Live Webhook & Admin Re-process)
// =========================================================================

export interface PaystackLiveNotifier {
  onPurchaseSettled?: (payload: {
    userId: string;
    itemType?: MonetizationItemType;
    itemId?: string;
    amountKes: number;
    reference: string;
    wallet: WalletSummary;
    updatedUser?: User;
    updatedRoom?: Room;
  }) => Promise<unknown> | unknown;
  onTipSettled?: (payload: {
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
    source: 'PAYSTACK';
    senderWallet?: WalletSummary;
    recipientWallet: WalletSummary;
  }) => Promise<unknown> | unknown;
  onWalletUpdated?: (userId: string, wallet: WalletSummary, event: unknown) => void;
}

const liveNotifier: PaystackLiveNotifier = {};

export function registerPaystackLiveNotifier(hooks: PaystackLiveNotifier): void {
  Object.assign(liveNotifier, hooks);
}

export async function processPaystackEventPayload(
  event: Record<string, any>,
  paystackConfigured = isPaystackConfigured()
): Promise<{
  handled: boolean;
  eventType: string;
  reference: string;
  outcome: string;
}> {
  const eventType = typeof event?.event === 'string' ? event.event : '';
  const data = (event?.data && typeof event.data === 'object' ? event.data : {}) as Record<string, any>;
  const reference = typeof data.reference === 'string' ? data.reference.trim() : '';

  if (eventType === 'charge.success' && reference) {
    const settled = await completePaystackPayment({
      reference,
      verifiedAmountKobo: Number(data.amount || 0),
      verifiedCurrency: String(data.currency || 'KES'),
      channel: typeof data.channel === 'string' ? data.channel : '',
      paystackConfigured,
    });
    if ('error' in settled) {
      throw new Error(settled.error);
    }
    if (!settled.alreadyCredited) {
      if (settled.transaction.kind === 'PURCHASE') {
        if (settled.transaction.itemType === ('THEME' as unknown as string) && settled.transaction.itemId) {
          await grantThemeAfterVerifiedPaystackPurchase({
            userId: settled.transaction.senderId,
            themeIdOrSlug: settled.transaction.itemId,
            reference: settled.transaction.reference,
            verifiedAmountKesSubunits: settled.transaction.amountKobo,
          }).catch(() => {});
        }
        await liveNotifier.onPurchaseSettled?.({
          userId: settled.transaction.senderId,
          itemType: settled.transaction.itemType,
          itemId: settled.transaction.itemId || '',
          amountKes: settled.transaction.amountKobo / 100,
          reference: settled.transaction.reference,
          wallet: settled.recipientWallet,
          updatedUser: settled.updatedUser,
          updatedRoom: settled.updatedRoom,
        });
      } else if (settled.transaction.kind === 'TIP') {
        await liveNotifier.onTipSettled?.({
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
        liveNotifier.onWalletUpdated?.(settled.transaction.recipientId, settled.recipientWallet, {
          kind: 'TOPUP',
          amountKes: settled.transaction.amountKobo / 100,
          reference: settled.transaction.reference,
        });
      }
      return { handled: true, eventType, reference, outcome: 'credited' };
    }
    return { handled: true, eventType, reference, outcome: 'already_credited' };
  }

  if (eventType === 'transfer.success' && reference) {
    const finalized = await finalizeWalletWithdrawal({
      reference,
      success: true,
      paystackConfigured,
    });
    if (finalized.changed && finalized.userId && finalized.wallet) {
      liveNotifier.onWalletUpdated?.(finalized.userId, finalized.wallet, {
        kind: 'WITHDRAWAL_SUCCESS',
        reference,
      });
    }
    return {
      handled: true,
      eventType,
      reference,
      outcome: finalized.changed ? 'withdrawal_completed' : 'already_finalized',
    };
  }

  if ((eventType === 'transfer.failed' || eventType === 'transfer.reversed') && reference) {
    const finalized = await finalizeWalletWithdrawal({
      reference,
      success: false,
      reason: typeof data.reason === 'string' ? data.reason : 'Paystack transfer reversed',
      paystackConfigured,
    });
    if (finalized.changed && finalized.userId && finalized.wallet) {
      liveNotifier.onWalletUpdated?.(finalized.userId, finalized.wallet, {
        kind: 'WITHDRAWAL_FAILED',
        reference,
      });
    }
    return {
      handled: true,
      eventType,
      reference,
      outcome: finalized.changed ? 'withdrawal_reversed' : 'already_finalized',
    };
  }

  return { handled: false, eventType, reference, outcome: 'ignored' };
}

// =========================================================================
// Payment Settings (Platform Fee % & Payout Large-Amount Threshold)
// =========================================================================

export interface AdminPaymentSettings {
  platformFeePercent: number;
  largePayoutThresholdKes: number;
  paystackTransfersEnabled: boolean;
  paystackConfigured: boolean;
  updatedAt: number;
  updatedBy: string;
}

const DEFAULT_FEE_PERCENT = 5;
const DEFAULT_LARGE_PAYOUT_KES = 10_000;

export function isPaystackTransfersEnabled(): boolean {
  const raw = (process.env.PAYSTACK_TRANSFERS_ENABLED ?? '').trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

export async function getPaymentSettings(): Promise<AdminPaymentSettings> {
  await initDb();
  const exec = getDefaultExecutor();
  const [feeRow, thresholdRow] = await Promise.all([
    exec.get<{ value_json: string; updated_at: number | string; updated_by: string }>(
      "SELECT value_json, updated_at, updated_by FROM admin_settings WHERE key = 'platform_fee_percent'"
    ),
    exec.get<{ value_json: string; updated_at: number | string; updated_by: string }>(
      "SELECT value_json, updated_at, updated_by FROM admin_settings WHERE key = 'large_payout_threshold_kes'"
    ),
  ]);

  let platformFeePercent = DEFAULT_FEE_PERCENT;
  if (feeRow) {
    try {
      const parsed = Number(JSON.parse(feeRow.value_json));
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 30) {
        platformFeePercent = parsed;
      }
    } catch {
      // default
    }
  }

  let largePayoutThresholdKes = DEFAULT_LARGE_PAYOUT_KES;
  if (thresholdRow) {
    try {
      const parsed = Number(JSON.parse(thresholdRow.value_json));
      if (Number.isFinite(parsed) && parsed >= 50 && parsed <= 1_000_000) {
        largePayoutThresholdKes = parsed;
      }
    } catch {
      // default
    }
  }

  return {
    platformFeePercent,
    largePayoutThresholdKes,
    paystackTransfersEnabled: isPaystackTransfersEnabled(),
    paystackConfigured: isPaystackConfigured(),
    updatedAt: Math.max(Number(feeRow?.updated_at || 0), Number(thresholdRow?.updated_at || 0)),
    updatedBy: String(feeRow?.updated_by || thresholdRow?.updated_by || 'system'),
  };
}

export async function updatePaymentSettings(
  input: { platformFeePercent?: number; largePayoutThresholdKes?: number },
  actorId: string
): Promise<
  | { ok: true; settings: AdminPaymentSettings; before: AdminPaymentSettings }
  | { ok: false; status: number; error: string }
> {
  const before = await getPaymentSettings();
  const nextFee =
    typeof input.platformFeePercent === 'number'
      ? Math.round(input.platformFeePercent * 100) / 100
      : before.platformFeePercent;
  const nextThreshold =
    typeof input.largePayoutThresholdKes === 'number'
      ? Math.round(input.largePayoutThresholdKes)
      : before.largePayoutThresholdKes;

  if (!Number.isFinite(nextFee) || nextFee < 0 || nextFee > 30) {
    return { ok: false, status: 400, error: 'Platform fee must be between 0% and 30%.' };
  }
  if (!Number.isFinite(nextThreshold) || nextThreshold < 50 || nextThreshold > 1_000_000) {
    return {
      ok: false,
      status: 400,
      error: 'Second-approval payout threshold must be between KES 50 and KES 1,000,000.',
    };
  }

  const now = Date.now();
  await withTransaction(async (exec) => {
    await exec.run(
      `INSERT INTO admin_settings (key, value_json, updated_by, updated_at)
       VALUES ('platform_fee_percent', ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      [JSON.stringify(nextFee), actorId, now]
    );
    await exec.run(
      `INSERT INTO admin_settings (key, value_json, updated_by, updated_at)
       VALUES ('large_payout_threshold_kes', ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      [JSON.stringify(nextThreshold), actorId, now]
    );
  });

  const settings = await getPaymentSettings();
  return { ok: true, settings, before };
}

// =========================================================================
// Transactions List & Detail Timeline
// =========================================================================

export interface AdminTransactionListItem {
  id: string;
  reference: string;
  kind: string;
  provider: string;
  itemType: string;
  itemId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  recipientId: string;
  recipientName: string;
  recipientUsername: string;
  roomId: string | null;
  amountKobo: number;
  refundedKobo: number;
  refundStatus: string;
  currency: string;
  status: string;
  channel: string;
  note: string;
  creditedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export async function listAdminTransactions(filters: {
  q?: string;
  kind?: string;
  status?: string;
  provider?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ items: AdminTransactionListItem[]; total: number; page: number; pageSize: number }> {
  await initDb();
  const exec = getDefaultExecutor();
  const whereParts: string[] = ['1 = 1'];
  const params: unknown[] = [];

  const q = (filters.q || '').trim().toLowerCase();
  if (q) {
    whereParts.push(
      "(LOWER(t.reference) LIKE ? OR LOWER(t.id) LIKE ? OR LOWER(COALESCE(s.username, '')) LIKE ? OR LOWER(COALESCE(r.username, '')) LIKE ? OR LOWER(t.item_id) LIKE ?)"
    );
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }
  if (filters.kind && ['TIP', 'PURCHASE', 'TOPUP'].includes(filters.kind.toUpperCase())) {
    whereParts.push('UPPER(t.kind) = ?');
    params.push(filters.kind.toUpperCase());
  }
  if (filters.status && ['PENDING', 'SUCCESS', 'FAILED'].includes(filters.status.toUpperCase())) {
    whereParts.push('UPPER(t.status) = ?');
    params.push(filters.status.toUpperCase());
  }
  if (filters.provider && ['PAYSTACK', 'WALLET'].includes(filters.provider.toUpperCase())) {
    whereParts.push('UPPER(t.provider) = ?');
    params.push(filters.provider.toUpperCase());
  }
  if (filters.dateFrom) {
    const ms = Date.parse(`${filters.dateFrom}T00:00:00.000Z`);
    if (Number.isFinite(ms)) {
      whereParts.push('t.created_at >= ?');
      params.push(ms);
    }
  }
  if (filters.dateTo) {
    const ms = Date.parse(`${filters.dateTo}T23:59:59.999Z`);
    if (Number.isFinite(ms)) {
      whereParts.push('t.created_at <= ?');
      params.push(ms);
    }
  }

  const page = Math.max(1, Math.round(filters.page || 1));
  const pageSize = Math.min(100, Math.max(5, Math.round(filters.pageSize || 20)));
  const offset = (page - 1) * pageSize;

  const whereSql = whereParts.join(' AND ');
  const countRow = await exec.get<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt
     FROM tip_transactions t
     LEFT JOIN users s ON s.id = t.sender_id
     LEFT JOIN users r ON r.id = t.recipient_id
     WHERE ${whereSql}`,
    params
  );
  const total = Number(countRow?.cnt || 0);

  const rows = await exec.all<any>(
    `SELECT t.*,
            s.name AS sender_name, s.username AS sender_username,
            r.name AS recipient_name, r.username AS recipient_username
     FROM tip_transactions t
     LEFT JOIN users s ON s.id = t.sender_id
     LEFT JOIN users r ON r.id = t.recipient_id
     WHERE ${whereSql}
     ORDER BY t.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const items: AdminTransactionListItem[] = rows.map((row) => ({
    id: String(row.id),
    reference: String(row.reference),
    kind: String(row.kind || 'TIP'),
    provider: String(row.provider || 'PAYSTACK'),
    itemType: String(row.item_type || ''),
    itemId: String(row.item_id || ''),
    senderId: String(row.sender_id),
    senderName: String(row.sender_name || ''),
    senderUsername: String(row.sender_username || ''),
    recipientId: String(row.recipient_id),
    recipientName: String(row.recipient_name || ''),
    recipientUsername: String(row.recipient_username || ''),
    roomId: row.room_id ? String(row.room_id) : null,
    amountKobo: Number(row.amount_kobo || 0),
    refundedKobo: Number(row.refunded_kobo || 0),
    refundStatus: String(row.refund_status || ''),
    currency: String(row.currency || 'KES'),
    status: String(row.status || 'PENDING'),
    channel: String(row.channel || ''),
    note: String(row.note || ''),
    creditedAt: row.credited_at ? Number(row.credited_at) : null,
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  }));

  return { items, total, page, pageSize };
}

export async function getAdminTransactionDetail(txIdOrRef: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<any>(
    `SELECT t.*,
            s.name AS sender_name, s.username AS sender_username,
            r.name AS recipient_name, r.username AS recipient_username
     FROM tip_transactions t
     LEFT JOIN users s ON s.id = t.sender_id
     LEFT JOIN users r ON r.id = t.recipient_id
     WHERE t.id = ? OR t.reference = ?`,
    [txIdOrRef, txIdOrRef]
  );
  if (!row) return null;

  const ref = String(row.reference);
  const [refundRows, webhookRows, ledgerRows] = await Promise.all([
    exec.all<any>(
      `SELECT pr.*, u.username AS requested_by_username
       FROM payment_refunds pr
       LEFT JOIN users u ON u.id = pr.requested_by
       WHERE pr.transaction_id = ?
       ORDER BY pr.created_at DESC`,
      [row.id]
    ),
    exec.all<any>(
      `SELECT id, event_type, status, error_message, received_at, processed_at, reprocessed_count
       FROM paystack_webhook_events
       WHERE reference = ?
       ORDER BY received_at ASC`,
      [ref]
    ),
    exec.all<any>(
      `SELECT id, user_id, tx_type, direction, source, amount_kobo, status, created_at
       FROM wallet_ledger
       WHERE reference = ?
       ORDER BY created_at ASC`,
      [ref]
    ),
  ]);

  const timeline: Array<{ at: number; stage: string; detail: string; status: string }> = [
    {
      at: Number(row.created_at || 0),
      stage: 'Initialized',
      detail: `${row.kind} via ${row.provider} (${ref})`,
      status: 'info',
    },
  ];
  for (const wh of webhookRows) {
    timeline.push({
      at: Number(wh.received_at || 0),
      stage: `Webhook: ${wh.event_type}`,
      detail: wh.error_message ? String(wh.error_message) : 'Processed',
      status: wh.status === 'failed' ? 'error' : 'success',
    });
  }
  if (row.credited_at) {
    timeline.push({
      at: Number(row.credited_at),
      stage: 'Credited / Settled',
      detail: `Channel: ${row.channel || row.provider}`,
      status: 'success',
    });
  }
  for (const rf of refundRows) {
    timeline.push({
      at: Number(rf.created_at || 0),
      stage: `Refund (${rf.status})`,
      detail: `KES ${(Number(rf.amount_kobo || 0) / 100).toLocaleString()} — ${rf.reason}`,
      status: rf.status === 'FAILED' ? 'error' : 'info',
    });
  }
  timeline.sort((a, b) => a.at - b.at);

  return {
    transaction: {
      id: String(row.id),
      reference: ref,
      kind: String(row.kind || 'TIP'),
      provider: String(row.provider || 'PAYSTACK'),
      itemType: String(row.item_type || ''),
      itemId: String(row.item_id || ''),
      senderId: String(row.sender_id),
      senderName: String(row.sender_name || ''),
      senderUsername: String(row.sender_username || ''),
      recipientId: String(row.recipient_id),
      recipientName: String(row.recipient_name || ''),
      recipientUsername: String(row.recipient_username || ''),
      roomId: row.room_id ? String(row.room_id) : null,
      amountKobo: Number(row.amount_kobo || 0),
      refundedKobo: Number(row.refunded_kobo || 0),
      refundStatus: String(row.refund_status || ''),
      currency: String(row.currency || 'KES'),
      status: String(row.status || 'PENDING'),
      channel: String(row.channel || ''),
      note: String(row.note || ''),
      creditedAt: row.credited_at ? Number(row.credited_at) : null,
      createdAt: Number(row.created_at || 0),
      updatedAt: Number(row.updated_at || 0),
    },
    timeline,
    refunds: refundRows.map((rf) => ({
      id: String(rf.id),
      reference: String(rf.reference),
      idempotencyKey: String(rf.idempotency_key),
      amountKobo: Number(rf.amount_kobo || 0),
      currency: String(rf.currency || 'KES'),
      reason: String(rf.reason || ''),
      status: String(rf.status || 'PENDING'),
      paystackRefundId: String(rf.paystack_refund_id || ''),
      requestedBy: String(rf.requested_by || ''),
      requestedByUsername: String(rf.requested_by_username || ''),
      createdAt: Number(rf.created_at || 0),
    })),
    webhooks: webhookRows.map((w) => ({
      id: String(w.id),
      eventType: String(w.event_type),
      status: String(w.status),
      errorMessage: String(w.error_message || ''),
      receivedAt: Number(w.received_at || 0),
      reprocessedCount: Number(w.reprocessed_count || 0),
    })),
    ledgerEntries: ledgerRows.map((l) => ({
      id: String(l.id),
      userId: String(l.user_id),
      txType: String(l.tx_type),
      direction: String(l.direction),
      amountKobo: Number(l.amount_kobo || 0),
      status: String(l.status),
      createdAt: Number(l.created_at || 0),
    })),
  };
}

// =========================================================================
// Webhook Event Log & Safe Re-processing
// =========================================================================

export async function listAdminWebhookEvents(filters: {
  status?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}) {
  await initDb();
  const exec = getDefaultExecutor();
  const whereParts: string[] = ['1 = 1'];
  const params: unknown[] = [];

  if (filters.status && ['processed', 'failed'].includes(filters.status)) {
    whereParts.push('status = ?');
    params.push(filters.status);
  }
  const q = (filters.q || '').trim().toLowerCase();
  if (q) {
    whereParts.push('(LOWER(reference) LIKE ? OR LOWER(event_type) LIKE ? OR LOWER(error_message) LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like);
  }

  const page = Math.max(1, Math.round(filters.page || 1));
  const pageSize = Math.min(100, Math.max(5, Math.round(filters.pageSize || 20)));
  const offset = (page - 1) * pageSize;
  const whereSql = whereParts.join(' AND ');

  const countRow = await exec.get<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM paystack_webhook_events WHERE ${whereSql}`,
    params
  );
  const total = Number(countRow?.cnt || 0);

  const rows = await exec.all<any>(
    `SELECT * FROM paystack_webhook_events WHERE ${whereSql} ORDER BY received_at DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  return {
    items: rows.map((w) => ({
      id: String(w.id),
      eventType: String(w.event_type || ''),
      reference: String(w.reference || ''),
      status: String(w.status || 'processed'),
      errorMessage: String(w.error_message || ''),
      payloadJson: String(w.payload_json || '{}'),
      receivedAt: Number(w.received_at || 0),
      processedAt: w.processed_at ? Number(w.processed_at) : null,
      reprocessedCount: Number(w.reprocessed_count || 0),
      lastReprocessedAt: w.last_reprocessed_at ? Number(w.last_reprocessed_at) : null,
      lastReprocessedBy: w.last_reprocessed_by ? String(w.last_reprocessed_by) : null,
    })),
    total,
    page,
    pageSize,
  };
}

export async function reprocessStoredWebhookEvent(
  eventId: string,
  actorId: string
): Promise<
  | { ok: true; eventId: string; reference: string; outcome: string }
  | { ok: false; status: number; error: string }
> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<any>('SELECT * FROM paystack_webhook_events WHERE id = ?', [eventId]);
  if (!row) {
    return { ok: false, status: 404, error: 'Webhook event not found.' };
  }

  let parsed: Record<string, any>;
  try {
    parsed = JSON.parse(String(row.payload_json || '{}'));
  } catch {
    return { ok: false, status: 400, error: 'Stored webhook payload is not valid JSON.' };
  }

  const now = Date.now();
  try {
    const result = await processPaystackEventPayload(parsed);
    await exec.run(
      `UPDATE paystack_webhook_events
       SET status = 'processed',
           error_message = '',
           processed_at = ?,
           reprocessed_count = COALESCE(reprocessed_count, 0) + 1,
           last_reprocessed_at = ?,
           last_reprocessed_by = ?
       WHERE id = ?`,
      [now, now, actorId, eventId]
    );
    return { ok: true, eventId, reference: result.reference, outcome: result.outcome };
  } catch (err: any) {
    const msg = err?.message || 'Reprocess failed';
    await exec.run(
      `UPDATE paystack_webhook_events
       SET status = 'failed',
           error_message = ?,
           reprocessed_count = COALESCE(reprocessed_count, 0) + 1,
           last_reprocessed_at = ?,
           last_reprocessed_by = ?
       WHERE id = ?`,
      [String(msg).slice(0, 500), now, actorId, eventId]
    );
    return { ok: false, status: 422, error: msg };
  }
}

// =========================================================================
// Paystack Server-Side Reconciliation
// =========================================================================

export interface ReconciliationMismatch {
  reference: string;
  transactionId: string | null;
  mismatchType:
    | 'PAID_NOT_CREDITED'
    | 'CREDITED_NOT_PAID'
    | 'AMOUNT_MISMATCH'
    | 'MISSING_LOCAL_RECORD'
    | 'VERIFY_ERROR';
  localStatus: string;
  localAmountKobo: number;
  paystackStatus: string;
  paystackAmountKobo: number;
  detail: string;
}

export async function runPaystackReconciliation(options?: {
  limit?: number;
  reference?: string;
  verifyFn?: typeof verifyPaystackTransaction;
  listFn?: typeof listRecentPaystackTransactions;
}): Promise<
  | {
      ok: true;
      checkedCount: number;
      matchedCount: number;
      mismatches: ReconciliationMismatch[];
      checkedAt: number;
    }
  | { ok: false; status: number; error: string }
> {
  await initDb();
  const verifyFn = options?.verifyFn || verifyPaystackTransaction;
  const listFn = options?.listFn || (isPaystackConfigured() ? listRecentPaystackTransactions : undefined);

  if (!options?.verifyFn && !isPaystackConfigured()) {
    return {
      ok: false,
      status: 400,
      error: 'PAYSTACK_SECRET_KEY is not configured on the server for live reconciliation.',
    };
  }

  const exec = getDefaultExecutor();
  const limit = Math.min(50, Math.max(1, Math.round(options?.limit || 20)));
  const rows = options?.reference
    ? await exec.all<any>(
        "SELECT * FROM tip_transactions WHERE provider = 'PAYSTACK' AND reference = ?",
        [options.reference.trim()]
      )
    : await exec.all<any>(
        "SELECT * FROM tip_transactions WHERE provider = 'PAYSTACK' ORDER BY created_at DESC LIMIT ?",
        [limit]
      );

  const mismatches: ReconciliationMismatch[] = [];
  let matchedCount = 0;
  const seenRefs = new Set<string>();

  for (const row of rows) {
    const ref = String(row.reference);
    seenRefs.add(ref);
    const localAmount = Number(row.amount_kobo || 0);
    const localCredited = Boolean(row.credited_at) || String(row.status).toUpperCase() === 'SUCCESS';
    const localStatus = localCredited ? 'CREDITED' : String(row.status || 'PENDING').toUpperCase();

    try {
      const remote = await verifyFn(ref);
      const remoteSuccess = remote.status === 'success';

      if (remoteSuccess && !localCredited) {
        mismatches.push({
          reference: ref,
          transactionId: String(row.id),
          mismatchType: 'PAID_NOT_CREDITED',
          localStatus,
          localAmountKobo: localAmount,
          paystackStatus: remote.status,
          paystackAmountKobo: remote.amountKobo,
          detail: 'Paystack reports charge success, but local transaction has not been credited.',
        });
      } else if (!remoteSuccess && localCredited) {
        mismatches.push({
          reference: ref,
          transactionId: String(row.id),
          mismatchType: 'CREDITED_NOT_PAID',
          localStatus,
          localAmountKobo: localAmount,
          paystackStatus: remote.status,
          paystackAmountKobo: remote.amountKobo,
          detail: `Local record is credited, but Paystack reports "${remote.status}".`,
        });
      } else if (remoteSuccess && remote.amountKobo < localAmount) {
        mismatches.push({
          reference: ref,
          transactionId: String(row.id),
          mismatchType: 'AMOUNT_MISMATCH',
          localStatus,
          localAmountKobo: localAmount,
          paystackStatus: remote.status,
          paystackAmountKobo: remote.amountKobo,
          detail: `Paystack amount (${remote.amountKobo}) is less than recorded amount (${localAmount}).`,
        });
      } else {
        matchedCount += 1;
      }
    } catch (err: any) {
      if (localCredited) {
        mismatches.push({
          reference: ref,
          transactionId: String(row.id),
          mismatchType: 'VERIFY_ERROR',
          localStatus,
          localAmountKobo: localAmount,
          paystackStatus: 'unknown',
          paystackAmountKobo: 0,
          detail: err?.message || 'Verification call failed for credited transaction.',
        });
      } else {
        matchedCount += 1;
      }
    }
  }

  // Also flag recent Paystack charges missing from local DB if checking general ledger
  if (!options?.reference && listFn) {
    try {
      const remoteList = await listFn(limit);
      for (const rtx of remoteList) {
        if (!rtx.reference || seenRefs.has(rtx.reference)) continue;
        if (rtx.status !== 'success') continue;
        const localHit = await exec.get<{ id: string }>(
          'SELECT id FROM tip_transactions WHERE reference = ?',
          [rtx.reference]
        );
        if (!localHit) {
          mismatches.push({
            reference: rtx.reference,
            transactionId: null,
            mismatchType: 'MISSING_LOCAL_RECORD',
            localStatus: 'MISSING',
            localAmountKobo: 0,
            paystackStatus: rtx.status,
            paystackAmountKobo: rtx.amountKobo,
            detail: 'Successful Paystack transaction has no corresponding local transaction row.',
          });
        }
      }
    } catch {
      // Ignore remote list permission issues if verify-by-ref succeeded
    }
  }

  return {
    ok: true,
    checkedCount: rows.length,
    matchedCount,
    mismatches,
    checkedAt: Date.now(),
  };
}

// =========================================================================
// Paystack Refunds (Idempotent, Exact Amount Confirm, Reason Required)
// =========================================================================

export async function refundAdminTransaction(input: {
  txId: string;
  amountKes: number;
  confirmAmountKes: number;
  reason: string;
  idempotencyKey?: string;
  actorId: string;
  refundFn?: typeof createPaystackRefund;
}): Promise<
  | {
      ok: true;
      idempotentReplay: boolean;
      refund: {
        id: string;
        reference: string;
        amountKobo: number;
        status: string;
        paystackRefundId: string;
        reason: string;
      };
    }
  | { ok: false; status: number; error: string }
> {
  const cleanReason = input.reason.trim().slice(0, 300);
  if (cleanReason.length < 3) {
    return { ok: false, status: 400, error: 'A refund reason (at least 3 characters) is required.' };
  }
  const amountKobo = Math.round(Number(input.amountKes) * 100);
  const confirmKobo = Math.round(Number(input.confirmAmountKes) * 100);
  if (!Number.isFinite(amountKobo) || amountKobo <= 0) {
    return { ok: false, status: 400, error: 'Refund amount must be greater than zero.' };
  }
  if (amountKobo !== confirmKobo) {
    return { ok: false, status: 400, error: 'Confirmation amount does not match refund amount.' };
  }

  await initDb();
  const exec = getDefaultExecutor();
  const idemKey = (input.idempotencyKey || '').trim() || `rf_${input.txId}_${amountKobo}_${Date.now()}`;

  const existingRefund = await exec.get<any>(
    'SELECT * FROM payment_refunds WHERE idempotency_key = ?',
    [idemKey]
  );
  if (existingRefund && existingRefund.status !== 'FAILED') {
    return {
      ok: true,
      idempotentReplay: true,
      refund: {
        id: String(existingRefund.id),
        reference: String(existingRefund.reference),
        amountKobo: Number(existingRefund.amount_kobo),
        status: String(existingRefund.status),
        paystackRefundId: String(existingRefund.paystack_refund_id || ''),
        reason: String(existingRefund.reason),
      },
    };
  }

  const tx = await exec.get<any>(
    'SELECT * FROM tip_transactions WHERE id = ? OR reference = ?',
    [input.txId, input.txId]
  );
  if (!tx) {
    return { ok: false, status: 404, error: 'Transaction not found.' };
  }
  if (String(tx.provider || '').toUpperCase() !== 'PAYSTACK') {
    return { ok: false, status: 400, error: 'Only Paystack-processed transactions can be refunded via Paystack API.' };
  }
  if (String(tx.status || '').toUpperCase() !== 'SUCCESS') {
    return { ok: false, status: 400, error: 'Only settled SUCCESS transactions can be refunded.' };
  }

  const totalKobo = Number(tx.amount_kobo || 0);
  const alreadyRefunded = Number(tx.refunded_kobo || 0);
  const remainingKobo = Math.max(0, totalKobo - alreadyRefunded);
  if (amountKobo > remainingKobo) {
    return {
      ok: false,
      status: 400,
      error: `Requested refund exceeds remaining refundable balance (KES ${(remainingKobo / 100).toLocaleString()}).`,
    };
  }

  const refundExecutor = input.refundFn || createPaystackRefund;
  const now = Date.now();
  const refundId = crypto.randomUUID();
  const reference = String(tx.reference);
  const currency = String(tx.currency || 'KES');

  await exec.run(
    `INSERT INTO payment_refunds (
       id, transaction_id, reference, idempotency_key, amount_kobo, currency,
       reason, status, paystack_refund_id, paystack_response_json,
       requested_by, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', '', '{}', ?, ?, ?)`,
    [refundId, tx.id, reference, idemKey, amountKobo, currency, cleanReason, input.actorId, now, now]
  );

  try {
    const psResp = await refundExecutor({
      reference,
      amountKobo,
      currency,
      merchantNote: cleanReason,
    });
    const finishNow = Date.now();
    await withTransaction(async (txExec) => {
      await txExec.run(
        `UPDATE payment_refunds
         SET status = 'SUCCESS',
             paystack_refund_id = ?,
             paystack_response_json = ?,
             updated_at = ?
         WHERE id = ?`,
        [psResp.refundId, JSON.stringify(psResp.raw || {}).slice(0, 16_000), finishNow, refundId]
      );
      const nextRefunded = alreadyRefunded + amountKobo;
      const nextRefundStatus = nextRefunded >= totalKobo ? 'REFUNDED' : 'PARTIAL';
      await txExec.run(
        `UPDATE tip_transactions
         SET refunded_kobo = ?, refund_status = ?, updated_at = ?
         WHERE id = ?`,
        [nextRefunded, nextRefundStatus, finishNow, tx.id]
      );
    });

    return {
      ok: true,
      idempotentReplay: false,
      refund: {
        id: refundId,
        reference,
        amountKobo,
        status: 'SUCCESS',
        paystackRefundId: psResp.refundId,
        reason: cleanReason,
      },
    };
  } catch (err: any) {
    await exec.run(
      `UPDATE payment_refunds
       SET status = 'FAILED', paystack_response_json = ?, updated_at = ?
       WHERE id = ?`,
      [JSON.stringify({ error: err?.message || 'Paystack refund failed' }), Date.now(), refundId]
    );
    return { ok: false, status: 502, error: err?.message || 'Paystack refund API failed.' };
  }
}

// =========================================================================
// Revenue Reports & CSV Export
// =========================================================================

export async function getAdminRevenueReport(filters: { dateFrom?: string; dateTo?: string }) {
  await initDb();
  const exec = getDefaultExecutor();
  const whereTip: string[] = ["status = 'SUCCESS'"];
  const whereRev: string[] = ['1 = 1'];
  const params: unknown[] = [];

  if (filters.dateFrom) {
    const ms = Date.parse(`${filters.dateFrom}T00:00:00.000Z`);
    if (Number.isFinite(ms)) {
      whereTip.push('created_at >= ?');
      whereRev.push('created_at >= ?');
      params.push(ms);
    }
  }
  if (filters.dateTo) {
    const ms = Date.parse(`${filters.dateTo}T23:59:59.999Z`);
    if (Number.isFinite(ms)) {
      whereTip.push('created_at <= ?');
      whereRev.push('created_at <= ?');
      params.push(ms);
    }
  }

  const [txRows, revRows] = await Promise.all([
    exec.all<any>(
      `SELECT kind, provider, COUNT(*) AS cnt,
              COALESCE(SUM(amount_kobo), 0) AS gross_kobo,
              COALESCE(SUM(refunded_kobo), 0) AS refunded_kobo
       FROM tip_transactions
       WHERE ${whereTip.join(' AND ')}
       GROUP BY kind, provider`,
      params
    ),
    exec.all<any>(
      `SELECT item_type, source, COUNT(*) AS cnt,
              COALESCE(SUM(amount_kobo), 0) AS gross_kobo
       FROM platform_revenue
       WHERE ${whereRev.join(' AND ')}
       GROUP BY item_type, source`,
      params
    ),
  ]);

  let grossTipsKobo = 0;
  let grossTopupsKobo = 0;
  let grossPurchasesKobo = 0;
  let refundedTotalKobo = 0;

  for (const r of txRows) {
    const g = Number(r.gross_kobo || 0);
    const rf = Number(r.refunded_kobo || 0);
    refundedTotalKobo += rf;
    if (r.kind === 'TIP') grossTipsKobo += g;
    else if (r.kind === 'TOPUP') grossTopupsKobo += g;
    else if (r.kind === 'PURCHASE') grossPurchasesKobo += g;
  }

  let platformStoreKobo = 0;
  for (const r of revRows) {
    platformStoreKobo += Number(r.gross_kobo || 0);
  }

  return {
    totals: {
      grossTipsKobo,
      grossTopupsKobo,
      grossPurchasesKobo,
      platformStoreKobo,
      refundedTotalKobo,
      netVolumeKobo: grossTipsKobo + grossPurchasesKobo + platformStoreKobo - refundedTotalKobo,
    },
    byTransactionKind: txRows.map((r) => ({
      kind: String(r.kind),
      provider: String(r.provider),
      count: Number(r.cnt || 0),
      grossKobo: Number(r.gross_kobo || 0),
      refundedKobo: Number(r.refunded_kobo || 0),
    })),
    byRevenueItem: revRows.map((r) => ({
      itemType: String(r.item_type),
      source: String(r.source),
      count: Number(r.cnt || 0),
      grossKobo: Number(r.gross_kobo || 0),
    })),
  };
}

function escapeCsvCell(raw: unknown): string {
  let str = raw === null || raw === undefined ? '' : String(raw);
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

export async function exportAdminRevenueCsv(filters: { dateFrom?: string; dateTo?: string }) {
  await initDb();
  const exec = getDefaultExecutor();
  const whereParts: string[] = ['1 = 1'];
  const params: unknown[] = [];

  if (filters.dateFrom) {
    const ms = Date.parse(`${filters.dateFrom}T00:00:00.000Z`);
    if (Number.isFinite(ms)) {
      whereParts.push('t.created_at >= ?');
      params.push(ms);
    }
  }
  if (filters.dateTo) {
    const ms = Date.parse(`${filters.dateTo}T23:59:59.999Z`);
    if (Number.isFinite(ms)) {
      whereParts.push('t.created_at <= ?');
      params.push(ms);
    }
  }

  const rows = await exec.all<any>(
    `SELECT t.id, t.reference, t.kind, t.provider, t.item_type, t.item_id,
            s.username AS sender_username, r.username AS recipient_username,
            t.amount_kobo, t.refunded_kobo, t.refund_status, t.currency, t.status, t.channel, t.created_at
     FROM tip_transactions t
     LEFT JOIN users s ON s.id = t.sender_id
     LEFT JOIN users r ON r.id = t.recipient_id
     WHERE ${whereParts.join(' AND ')}
     ORDER BY t.created_at DESC
     LIMIT 10000`,
    params
  );

  const header = [
    'id',
    'created_iso',
    'reference',
    'kind',
    'provider',
    'item_type',
    'item_id',
    'sender_username',
    'recipient_username',
    'amount_kes',
    'refunded_kes',
    'refund_status',
    'currency',
    'status',
    'channel',
  ].join(',');

  const lines = rows.map((r) =>
    [
      r.id,
      new Date(Number(r.created_at || 0)).toISOString(),
      r.reference,
      r.kind,
      r.provider,
      r.item_type || '',
      r.item_id || '',
      r.sender_username || '',
      r.recipient_username || '',
      (Number(r.amount_kobo || 0) / 100).toFixed(2),
      (Number(r.refunded_kobo || 0) / 100).toFixed(2),
      r.refund_status || '',
      r.currency || 'KES',
      r.status,
      r.channel || '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [header, ...lines].join('\r\n');
}

// =========================================================================
// Wallet Withdrawals Approval Queue (Gated by PAYSTACK_TRANSFERS_ENABLED)
// =========================================================================

export async function markPayoutForApprovalQueue(input: {
  reference: string;
  amountKobo: number;
}): Promise<{ requiresSecondApproval: boolean }> {
  const settings = await getPaymentSettings();
  const largeThresholdKobo = Math.round(settings.largePayoutThresholdKes * 100);
  const requiresSecondApproval = input.amountKobo >= largeThresholdKobo;
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run(
    `UPDATE wallet_payouts
     SET approval_status = 'PENDING_APPROVAL',
         requires_second_approval = ?,
         updated_at = ?
     WHERE reference = ?`,
    [requiresSecondApproval ? 1 : 0, Date.now(), input.reference]
  );
  return { requiresSecondApproval };
}

export async function listAdminPayoutQueue(filters: {
  approvalStatus?: string;
  page?: number;
  pageSize?: number;
}) {
  await initDb();
  const exec = getDefaultExecutor();
  const whereParts: string[] = ['1 = 1'];
  const params: unknown[] = [];

  if (
    filters.approvalStatus &&
    ['PENDING_APPROVAL', 'AWAITING_SECOND_APPROVAL', 'APPROVED', 'REJECTED', 'AUTO'].includes(
      filters.approvalStatus
    )
  ) {
    whereParts.push('COALESCE(p.approval_status, \'AUTO\') = ?');
    params.push(filters.approvalStatus);
  }

  const page = Math.max(1, Math.round(filters.page || 1));
  const pageSize = Math.min(100, Math.max(5, Math.round(filters.pageSize || 20)));
  const offset = (page - 1) * pageSize;
  const whereSql = whereParts.join(' AND ');

  const countRow = await exec.get<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM wallet_payouts p WHERE ${whereSql}`,
    params
  );
  const total = Number(countRow?.cnt || 0);

  const rows = await exec.all<any>(
    `SELECT p.*,
            u.name AS user_name, u.username AS user_username,
            a1.username AS first_approver_username,
            a2.username AS second_approver_username,
            rj.username AS rejected_by_username
     FROM wallet_payouts p
     LEFT JOIN users u ON u.id = p.user_id
     LEFT JOIN users a1 ON a1.id = p.first_approved_by
     LEFT JOIN users a2 ON a2.id = p.second_approved_by
     LEFT JOIN users rj ON rj.id = p.rejected_by
     WHERE ${whereSql}
     ORDER BY p.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  return {
    transfersEnabled: isPaystackTransfersEnabled(),
    items: rows.map((p) => ({
      id: String(p.id),
      userId: String(p.user_id),
      userName: String(p.user_name || ''),
      userUsername: String(p.user_username || ''),
      reference: String(p.reference),
      amountKobo: Number(p.amount_kobo || 0),
      currency: String(p.currency || 'KES'),
      payoutMethod: String(p.payout_method || ''),
      accountName: String(p.account_name || ''),
      maskedAccountNumber: maskPhoneForAudit(String(p.account_number || '')),
      status: String(p.status || 'PENDING'),
      approvalStatus: String(p.approval_status || 'AUTO'),
      requiresSecondApproval: Boolean(p.requires_second_approval),
      firstApprovedBy: p.first_approved_by ? String(p.first_approved_by) : null,
      firstApprovedByUsername: p.first_approver_username ? String(p.first_approver_username) : null,
      firstApprovedAt: p.first_approved_at ? Number(p.first_approved_at) : null,
      secondApprovedBy: p.second_approved_by ? String(p.second_approved_by) : null,
      secondApprovedByUsername: p.second_approver_username ? String(p.second_approver_username) : null,
      secondApprovedAt: p.second_approved_at ? Number(p.second_approved_at) : null,
      rejectedBy: p.rejected_by ? String(p.rejected_by) : null,
      rejectedByUsername: p.rejected_by_username ? String(p.rejected_by_username) : null,
      rejectionReason: String(p.rejection_reason || ''),
      createdAt: Number(p.created_at || 0),
    })),
    total,
    page,
    pageSize,
  };
}

export async function approveAdminPayout(input: {
  payoutId: string;
  actorId: string;
  transferFn?: typeof initiatePaystackTransfer;
}): Promise<
  | {
      ok: true;
      stage: 'FIRST_APPROVAL_RECORDED' | 'DISPATCHED';
      approvalStatus: string;
      transferCode?: string;
    }
  | { ok: false; status: number; error: string }
> {
  if (!isPaystackTransfersEnabled()) {
    return {
      ok: false,
      status: 403,
      error: 'PAYSTACK_TRANSFERS_ENABLED must be true on the server to approve and dispatch payouts.',
    };
  }

  await initDb();
  const exec = getDefaultExecutor();
  const payout = await exec.get<any>(
    'SELECT * FROM wallet_payouts WHERE id = ? OR reference = ?',
    [input.payoutId, input.payoutId]
  );
  if (!payout) {
    return { ok: false, status: 404, error: 'Payout request not found.' };
  }
  if (payout.status !== 'PENDING') {
    return { ok: false, status: 400, error: 'Payout is no longer pending dispatch.' };
  }

  const approvalStatus = String(payout.approval_status || 'PENDING_APPROVAL');
  if (approvalStatus === 'APPROVED' || approvalStatus === 'REJECTED') {
    return { ok: false, status: 400, error: `Payout is already ${approvalStatus.toLowerCase()}.` };
  }

  const settings = await getPaymentSettings();
  const largeThresholdKobo = Math.round(settings.largePayoutThresholdKes * 100);
  const needsSecond =
    Boolean(payout.requires_second_approval) || Number(payout.amount_kobo || 0) >= largeThresholdKobo;
  const now = Date.now();

  if (needsSecond && !payout.first_approved_by) {
    await exec.run(
      `UPDATE wallet_payouts
       SET approval_status = 'AWAITING_SECOND_APPROVAL',
           requires_second_approval = 1,
           first_approved_by = ?,
           first_approved_at = ?,
           updated_at = ?
       WHERE id = ?`,
      [input.actorId, now, now, payout.id]
    );
    return {
      ok: true,
      stage: 'FIRST_APPROVAL_RECORDED',
      approvalStatus: 'AWAITING_SECOND_APPROVAL',
    };
  }

  if (needsSecond && payout.first_approved_by === input.actorId) {
    return {
      ok: false,
      status: 403,
      error: 'Large payouts require a second, different administrator to approve.',
    };
  }

  const transferFn = input.transferFn || initiatePaystackTransfer;
  try {
    const transfer = await transferFn({
      amountKobo: Number(payout.amount_kobo || 0),
      recipientCode: String(payout.paystack_recipient_code || ''),
      reference: String(payout.reference),
      reason: 'ChezaDM approved wallet payout',
    });

    await markWalletWithdrawalProcessing(String(payout.reference), transfer.transferCode);
    await exec.run(
      `UPDATE wallet_payouts
       SET approval_status = 'APPROVED',
           first_approved_by = COALESCE(first_approved_by, ?),
           first_approved_at = COALESCE(first_approved_at, ?),
           second_approved_by = ?,
           second_approved_at = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        input.actorId,
        now,
        needsSecond ? input.actorId : null,
        needsSecond ? now : null,
        Date.now(),
        payout.id,
      ]
    );

    return {
      ok: true,
      stage: 'DISPATCHED',
      approvalStatus: 'APPROVED',
      transferCode: transfer.transferCode,
    };
  } catch (err: any) {
    return { ok: false, status: 502, error: err?.message || 'Paystack transfer initiation failed.' };
  }
}

export async function rejectAdminPayout(input: {
  payoutId: string;
  actorId: string;
  reason: string;
}): Promise<
  | { ok: true; payoutId: string; reference: string }
  | { ok: false; status: number; error: string }
> {
  const cleanReason = input.reason.trim().slice(0, 300);
  if (cleanReason.length < 3) {
    return { ok: false, status: 400, error: 'Rejection reason is required.' };
  }

  await initDb();
  const exec = getDefaultExecutor();
  const payout = await exec.get<any>(
    'SELECT * FROM wallet_payouts WHERE id = ? OR reference = ?',
    [input.payoutId, input.payoutId]
  );
  if (!payout) {
    return { ok: false, status: 404, error: 'Payout request not found.' };
  }
  if (payout.status !== 'PENDING') {
    return { ok: false, status: 400, error: 'Only pending payouts can be rejected.' };
  }

  const finalized = await finalizeWalletWithdrawal({
    reference: String(payout.reference),
    success: false,
    reason: cleanReason,
    paystackConfigured: isPaystackConfigured(),
  });
  if (!finalized.changed) {
    return { ok: false, status: 400, error: 'Payout could not be rejected or was already finalized.' };
  }

  const now = Date.now();
  await exec.run(
    `UPDATE wallet_payouts
     SET approval_status = 'REJECTED',
         rejected_by = ?,
         rejected_at = ?,
         rejection_reason = ?,
         updated_at = ?
     WHERE id = ?`,
    [input.actorId, now, cleanReason, now, payout.id]
  );

  return { ok: true, payoutId: String(payout.id), reference: String(payout.reference) };
}
