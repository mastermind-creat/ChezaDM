import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chezadm-admin-p4-test-'));
const tempDbPath = path.join(tempDir, 'test.db');

process.env.DATABASE_PATH = tempDbPath;
process.env.DATABASE_URL = '';
process.env.PAYSTACK_TRANSFERS_ENABLED = 'true';

const {
  closeDbForTesting,
  createPendingPaystackPayment,
  createWalletWithdrawalHold,
  getDefaultExecutor,
  getUserWallet,
  initDb,
  registerUserAccount,
} = await import('../server/db.ts');
const { recordPaystackWebhookEvent } = await import('../server/admin-phase2.ts');
const {
  approveAdminPayout,
  exportAdminRevenueCsv,
  getAdminRevenueReport,
  getAdminTransactionDetail,
  getPaymentSettings,
  listAdminPayoutQueue,
  listAdminTransactions,
  markPayoutForApprovalQueue,
  refundAdminTransaction,
  rejectAdminPayout,
  reprocessStoredWebhookEvent,
  runPaystackReconciliation,
  updatePaymentSettings,
} = await import('../server/admin-payments.ts');

describe('Phase 4 Admin Payments, Reconciliation, Refunds, Fees & Payouts', () => {
  let aliceId = '';
  let bobId = '';
  let finance1Id = '';
  let finance2Id = '';

  before(async () => {
    await initDb();
    const exec = getDefaultExecutor();

    const r1 = await registerUserAccount({
      username: 'pay_alice',
      password: 'AlicePassword123!',
      name: 'Alice Pay',
      email: 'pay_alice@example.com',
    });
    assert.equal(r1.ok, true);
    if (r1.ok) aliceId = r1.record.user.id;

    const r2 = await registerUserAccount({
      username: 'pay_bob',
      password: 'BobPassword123!',
      name: 'Bob Pay',
      email: 'pay_bob@example.com',
    });
    assert.equal(r2.ok, true);
    if (r2.ok) bobId = r2.record.user.id;

    const rf1 = await registerUserAccount({
      username: 'fin_one',
      password: 'FinancePass123!',
      name: 'Finance One',
      email: 'fin1@example.com',
    });
    assert.equal(rf1.ok, true);
    if (rf1.ok) finance1Id = rf1.record.user.id;

    const rf2 = await registerUserAccount({
      username: 'fin_two',
      password: 'FinancePass123!',
      name: 'Finance Two',
      email: 'fin2@example.com',
    });
    assert.equal(rf2.ok, true);
    if (rf2.ok) finance2Id = rf2.record.user.id;

    await exec.run("UPDATE users SET role = 'finance' WHERE id IN (?, ?)", [finance1Id, finance2Id]);
  });

  after(async () => {
    await closeDbForTesting();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('lists transactions, replays stored webhooks idempotently, and builds detail timeline', async () => {
    const tx = await createPendingPaystackPayment({
      reference: 'PSK_TIP_REPLAY_1',
      kind: 'TIP',
      senderId: aliceId,
      recipientId: bobId,
      amountKobo: 25000,
      note: 'Great stream',
    });

    const whId = await recordPaystackWebhookEvent({
      eventType: 'charge.success',
      reference: tx.reference,
      status: 'failed',
      errorMessage: 'Transient DB timeout',
      payloadJson: JSON.stringify({
        event: 'charge.success',
        data: {
          reference: tx.reference,
          amount: 25000,
          currency: 'KES',
          channel: 'mobile_money',
        },
      }),
    });

    const replayed = await reprocessStoredWebhookEvent(whId, finance1Id);
    assert.equal(replayed.ok, true);
    if (replayed.ok) assert.equal(replayed.outcome, 'credited');

    // Second replay is safe & idempotent (never double credits)
    const replayed2 = await reprocessStoredWebhookEvent(whId, finance1Id);
    assert.equal(replayed2.ok, true);
    if (replayed2.ok) assert.equal(replayed2.outcome, 'already_credited');

    const bobWallet = await getUserWallet(bobId, true);
    assert.equal(bobWallet.balanceKobo, 25000);

    const list = await listAdminTransactions({ kind: 'TIP', q: 'REPLAY_1' });
    assert.equal(list.total, 1);
    assert.equal(list.items[0].status, 'SUCCESS');

    const detail = await getAdminTransactionDetail(tx.id);
    assert.ok(detail);
    assert.ok(detail.timeline.some((t) => t.stage === 'Credited / Settled'));
  });

  it('flags Paystack reconciliation mismatches across local and remote states', async () => {
    await createPendingPaystackPayment({
      reference: 'PSK_UNCREDITED_1',
      kind: 'TOPUP',
      senderId: aliceId,
      recipientId: aliceId,
      amountKobo: 10000,
    });

    const exec = getDefaultExecutor();
    const now = Date.now();
    await exec.run(
      `INSERT INTO tip_transactions (
         id, reference, kind, provider, sender_id, recipient_id, amount_kobo, currency,
         status, credited_at, created_at, updated_at
       ) VALUES ('tx-ghost', 'PSK_GHOST_CREDIT', 'TOPUP', 'PAYSTACK', ?, ?, 30000, 'KES', 'SUCCESS', ?, ?, ?)`,
      [aliceId, aliceId, now, now, now]
    );

    const rec = await runPaystackReconciliation({
      limit: 20,
      verifyFn: async (ref) => {
        if (ref === 'PSK_UNCREDITED_1') {
          return {
            status: 'success',
            amountKobo: 10000,
            currency: 'KES',
            channel: 'card',
            gatewayResponse: 'Approved',
          };
        }
        if (ref === 'PSK_GHOST_CREDIT') {
          return {
            status: 'failed',
            amountKobo: 30000,
            currency: 'KES',
            channel: 'card',
            gatewayResponse: 'Declined',
          };
        }
        return {
          status: 'success',
          amountKobo: 25000,
          currency: 'KES',
          channel: 'mobile_money',
          gatewayResponse: 'Approved',
        };
      },
      listFn: async () => [
        {
          reference: 'PSK_ORPHAN_REMOTE',
          status: 'success',
          amountKobo: 15000,
          currency: 'KES',
          channel: 'mpesa',
        },
      ],
    });

    assert.equal(rec.ok, true);
    if (!rec.ok) return;
    const types = new Set(rec.mismatches.map((m) => `${m.reference}:${m.mismatchType}`));
    assert.equal(types.has('PSK_UNCREDITED_1:PAID_NOT_CREDITED'), true);
    assert.equal(types.has('PSK_GHOST_CREDIT:CREDITED_NOT_PAID'), true);
    assert.equal(types.has('PSK_ORPHAN_REMOTE:MISSING_LOCAL_RECORD'), true);
  });

  it('validates refunds with reason + exact confirm amount + idempotency key + partial/full totals', async () => {
    const list = await listAdminTransactions({ q: 'PSK_TIP_REPLAY_1' });
    const txId = list.items[0].id;

    // Mismatched confirm amount blocked
    const mismatch = await refundAdminTransaction({
      txId,
      amountKes: 100,
      confirmAmountKes: 200,
      reason: 'Customer complaint',
      actorId: finance1Id,
      refundFn: async () => {
        throw new Error('Should not call Paystack');
      },
    });
    assert.equal(mismatch.ok, false);

    // Partial refund 100 KES (10,000 kobo)
    let apiCalls = 0;
    const partial = await refundAdminTransaction({
      txId,
      amountKes: 100,
      confirmAmountKes: 100,
      reason: 'Partial adjustment',
      idempotencyKey: 'idem_rf_100',
      actorId: finance1Id,
      refundFn: async ({ amountKobo }) => {
        apiCalls += 1;
        return { refundId: 'ps_rf_1', status: 'processed', amountKobo, raw: {} };
      },
    });
    assert.equal(partial.ok, true);
    if (partial.ok) assert.equal(partial.idempotentReplay, false);
    assert.equal(apiCalls, 1);

    // Idempotent replay does NOT call Paystack again
    const replay = await refundAdminTransaction({
      txId,
      amountKes: 100,
      confirmAmountKes: 100,
      reason: 'Partial adjustment',
      idempotencyKey: 'idem_rf_100',
      actorId: finance1Id,
      refundFn: async () => {
        apiCalls += 1;
        return { refundId: 'ps_rf_2', status: 'processed', amountKobo: 10000, raw: {} };
      },
    });
    assert.equal(replay.ok, true);
    if (replay.ok) assert.equal(replay.idempotentReplay, true);
    assert.equal(apiCalls, 1);

    // Exceeding remaining 150 KES fails
    const over = await refundAdminTransaction({
      txId,
      amountKes: 200,
      confirmAmountKes: 200,
      reason: 'Over-refund attempt',
      actorId: finance1Id,
    });
    assert.equal(over.ok, false);

    // Refund remaining 150 KES succeeds and marks REFUNDED
    const rest = await refundAdminTransaction({
      txId,
      amountKes: 150,
      confirmAmountKes: 150,
      reason: 'Remaining balance refunded',
      idempotencyKey: 'idem_rf_150',
      actorId: finance1Id,
      refundFn: async ({ amountKobo }) => ({
        refundId: 'ps_rf_2',
        status: 'processed',
        amountKobo,
        raw: {},
      }),
    });
    assert.equal(rest.ok, true);

    const detail = await getAdminTransactionDetail(txId);
    assert.equal(detail?.transaction.refundedKobo, 25000);
    assert.equal(detail?.transaction.refundStatus, 'REFUNDED');
  });

  it('enforces platform fee settings, two-admin payout approvals for large withdrawals, and revenue CSV', async () => {
    const updatedCfg = await updatePaymentSettings(
      { platformFeePercent: 7.5, largePayoutThresholdKes: 150 },
      finance1Id
    );
    assert.equal(updatedCfg.ok, true);
    const loadedCfg = await getPaymentSettings();
    assert.equal(loadedCfg.platformFeePercent, 7.5);
    assert.equal(loadedCfg.largePayoutThresholdKes, 150);

    // Large payout hold: Bob has 250 KES -> hold 200 KES (>= 150 threshold)
    const holdLarge = await createWalletWithdrawalHold({
      userId: bobId,
      reference: 'CHZ_WDL_LARGE_1',
      amountKobo: 20000,
      payoutMethod: 'MPESA',
      accountName: 'Bob Pay',
      accountNumber: '0712345678',
      bankCode: 'MPESA',
      paystackRecipientCode: 'RCP_1',
      paystackConfigured: true,
    });
    assert.equal(holdLarge.ok, true);
    const markLarge = await markPayoutForApprovalQueue({
      reference: 'CHZ_WDL_LARGE_1',
      amountKobo: 20000,
    });
    assert.equal(markLarge.requiresSecondApproval, true);

    // First admin records first approval
    const firstApp = await approveAdminPayout({
      payoutId: 'CHZ_WDL_LARGE_1',
      actorId: finance1Id,
    });
    assert.equal(firstApp.ok, true);
    if (firstApp.ok) assert.equal(firstApp.stage, 'FIRST_APPROVAL_RECORDED');

    // Same admin cannot provide second approval
    const sameAdmin = await approveAdminPayout({
      payoutId: 'CHZ_WDL_LARGE_1',
      actorId: finance1Id,
    });
    assert.equal(sameAdmin.ok, false);

    // Different second admin dispatches transfer
    const secondApp = await approveAdminPayout({
      payoutId: 'CHZ_WDL_LARGE_1',
      actorId: finance2Id,
      transferFn: async () => ({ transferCode: 'TRF_999', status: 'pending' }),
    });
    assert.equal(secondApp.ok, true);
    if (secondApp.ok) {
      assert.equal(secondApp.stage, 'DISPATCHED');
      assert.equal(secondApp.transferCode, 'TRF_999');
    }

    // Small payout hold (50 KES) can be rejected and balance restored
    const holdSmall = await createWalletWithdrawalHold({
      userId: bobId,
      reference: 'CHZ_WDL_SMALL_1',
      amountKobo: 5000,
      payoutMethod: 'MPESA',
      accountName: 'Bob Pay',
      accountNumber: '0712345678',
      bankCode: 'MPESA',
      paystackRecipientCode: 'RCP_1',
      paystackConfigured: true,
    });
    assert.equal(holdSmall.ok, true);
    await markPayoutForApprovalQueue({ reference: 'CHZ_WDL_SMALL_1', amountKobo: 5000 });

    const rejected = await rejectAdminPayout({
      payoutId: 'CHZ_WDL_SMALL_1',
      actorId: finance1Id,
      reason: 'Account mismatch flagged',
    });
    assert.equal(rejected.ok, true);

    const bobWalletAfterReject = await getUserWallet(bobId, true);
    assert.equal(bobWalletAfterReject.balanceKobo, 5000);

    const queue = await listAdminPayoutQueue({});
    assert.equal(queue.total, 2);

    const rev = await getAdminRevenueReport({});
    assert.ok(rev.totals.grossTipsKobo >= 25000);
    assert.equal(rev.totals.refundedTotalKobo, 25000);

    const csv = await exportAdminRevenueCsv({});
    assert.ok(csv.includes('PSK_TIP_REPLAY_1'));
  });
});
