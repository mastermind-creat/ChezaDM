import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP_DB = path.join(os.tmpdir(), `chezadm-trust-p45-${process.pid}-${Date.now()}.sqlite`);
process.env.DATABASE_URL = '';
process.env.DATABASE_PATH = TMP_DB;
delete process.env.RENDER;

import { getDefaultExecutor, initDb } from '../server/db.ts';
import {
  createBusinessVerificationApplication,
  fulfillBusinessVerificationPayment,
  getActiveVerifiedBusinessBadge,
  reviewAdminBusinessVerification,
  runVerificationExpiryCron,
  sendBusinessPhoneOtp,
  verifyBusinessPhoneOtp,
} from '../server/business-verification.ts';
import {
  addChamaMember,
  confirmContribution,
  createChamaApprovalRequest,
  createChamaRoom,
  decideChamaApprovalRequest,
  exportChamaStatementCsv,
  exportChamaStatementHtml,
  getAdminChamasOverview,
  inspectChamaLedgerForDispute,
  listChamaLedgerEntries,
  raiseChamaDispute,
  runChamaRemindersCron,
  verifyChamaChainIntegrity,
} from '../server/chamas.ts';

async function seedUser(id: string) {
  const exec = getDefaultExecutor();
  const now = Date.now();
  await exec.run(
    `INSERT OR IGNORE INTO users (id, name, username, is_anonymous, avatar_url, created_at, updated_at)
     VALUES (?, ?, ?, 0, 'https://example.com/a.png', ?, ?)`,
    [id, `User ${id}`, id.toLowerCase(), now, now]
  );
}

before(async () => {
  await initDb();
  for (const id of ['BIZ_U1', 'CH_CHAIR', 'CH_TREAS', 'CH_SEC', 'CH_MEM1', 'CH_MEM2', 'ADM_CH']) {
    await seedUser(id);
  }
});

after(() => {
  try {
    if (fs.existsSync(TMP_DB)) fs.unlinkSync(TMP_DB);
  } catch {
    // ignore cleanup error
  }
});

describe('Trust Suite Phase 4: Verified Businesses', () => {
  it('requires phone OTP, fulfills payment idempotently, issues distinct badge, and handles revoke/expiry', async () => {
    const phone = '0711223344';
    const noOtp = await createBusinessVerificationApplication({
      userId: 'BIZ_U1',
      businessName: 'Savannah Supplies',
      category: 'Retail & Shops',
      county: 'Nairobi',
      registrationNumber: 'BN-12345',
      phone,
    });
    assert.equal(noOtp.ok, false);

    const sent = await sendBusinessPhoneOtp({ userId: 'BIZ_U1', phone });
    assert.equal(sent.ok, true);
    if (!sent.ok || !sent.previewCode) return;

    const badVerify = await verifyBusinessPhoneOtp({ userId: 'BIZ_U1', phone, code: '000000' });
    assert.equal(badVerify.ok, false);

    const goodVerify = await verifyBusinessPhoneOtp({ userId: 'BIZ_U1', phone, code: sent.previewCode });
    assert.equal(goodVerify.ok, true);

    const created = await createBusinessVerificationApplication({
      userId: 'BIZ_U1',
      businessName: 'Savannah Supplies',
      category: 'Retail & Shops',
      county: 'Nairobi',
      registrationNumber: 'BN-12345',
      phone,
      links: ['https://savannah.co.ke'],
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const pay1 = await fulfillBusinessVerificationPayment({
      applicationId: created.application.id,
      userId: 'BIZ_U1',
      reference: 'PAY_REF_BIZ_1',
      verifiedAmountSubunits: 250000,
    });
    assert.equal(pay1.ok, true);

    // Idempotent duplicate webhook
    const payDup = await fulfillBusinessVerificationPayment({
      applicationId: created.application.id,
      userId: 'BIZ_U1',
      reference: 'PAY_REF_BIZ_1',
      verifiedAmountSubunits: 250000,
    });
    assert.equal(payDup.ok, true);
    if (payDup.ok) assert.equal(payDup.alreadyFulfilled, true);

    const approved = await reviewAdminBusinessVerification({
      id: created.application.id,
      action: 'approve',
      reason: 'Verified registration number',
      actorId: 'ADM_CH',
    });
    assert.equal(approved.ok, true);

    const badge = await getActiveVerifiedBusinessBadge('BIZ_U1');
    assert.ok(badge);
    assert.equal(badge?.businessName, 'Savannah Supplies');

    // Expire in past and run expiry cron
    const exec = getDefaultExecutor();
    await exec.run('UPDATE business_verifications SET expires_at = ? WHERE id = ?', [
      Date.now() - 1000,
      created.application.id,
    ]);
    const cron = await runVerificationExpiryCron();
    assert.ok(cron.expiredCount >= 1);

    const badgeAfter = await getActiveVerifiedBusinessBadge('BIZ_U1');
    assert.equal(badgeAfter, null);
  });
});

describe('Trust Suite Phase 5: Chamas (Record-Keeping Only)', () => {
  it('enforces treasurer-only confirmation, dual-control approvals, append-only hash chain, exports, cron idempotency, and gated admin inspect', async () => {
    const created = await createChamaRoom({
      creatorId: 'CH_CHAIR',
      treasurerId: 'CH_TREAS',
      secretaryId: 'CH_SEC',
      name: 'Umoja Savings',
      contributionMinor: 100000,
      frequency: 'monthly',
      startDate: '2026-01-01',
      mode: 'rotation',
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const roomId = created.roomId;

    const addMem = await addChamaMember({
      roomId,
      actorId: 'CH_CHAIR',
      memberId: 'CH_MEM1',
      role: 'member',
    });
    assert.equal(addMem.ok, true);

    // Non-treasurer cannot confirm contributions
    const nonTreas = await confirmContribution({
      roomId,
      actorId: 'CH_MEM1',
      memberId: 'CH_MEM1',
      amountMinor: 100000,
      method: 'mpesa_ref',
    });
    assert.equal(nonTreas.ok, false);
    if (!nonTreas.ok) assert.equal(nonTreas.status, 403);

    // Treasurer confirms contribution
    const okContrib = await confirmContribution({
      roomId,
      actorId: 'CH_TREAS',
      memberId: 'CH_MEM1',
      amountMinor: 100000,
      method: 'mpesa_ref',
      referenceText: '=SUM(A1)',
    });
    assert.equal(okContrib.ok, true);

    // Non-treasurer cannot initiate payouts
    const nonTreasPayout = await createChamaApprovalRequest({
      roomId,
      actorId: 'CH_CHAIR',
      kind: 'payout',
      payload: {
        memberId: 'CH_MEM1',
        amountMinor: 50000,
        reason: 'Unauthorized payout proposal',
      },
    });
    assert.equal(nonTreasPayout.ok, false);
    if (!nonTreasPayout.ok) assert.equal(nonTreasPayout.status, 403);

    // Dual control: treasurer initiates payout
    const prop = await createChamaApprovalRequest({
      roomId,
      actorId: 'CH_TREAS',
      kind: 'payout',
      payload: {
        memberId: 'CH_MEM1',
        amountMinor: 50000,
        reason: '<script>alert(1)</script> Round 1',
      },
    });
    assert.equal(prop.ok, true);
    if (!prop.ok) return;

    // Self-approval blocked
    const selfVote = await decideChamaApprovalRequest({
      roomId,
      requestId: prop.request.id,
      approverId: 'CH_TREAS',
      decision: 'approve',
    });
    assert.equal(selfVote.ok, false);

    // First other official approves -> still pending
    const vote1 = await decideChamaApprovalRequest({
      roomId,
      requestId: prop.request.id,
      approverId: 'CH_CHAIR',
      decision: 'approve',
    });
    assert.equal(vote1.ok, true);
    if (vote1.ok) assert.equal(vote1.status, 'pending');

    // Duplicate vote blocked
    const dupVote = await decideChamaApprovalRequest({
      roomId,
      requestId: prop.request.id,
      approverId: 'CH_CHAIR',
      decision: 'approve',
    });
    assert.equal(dupVote.ok, false);

    // Second other official approves -> executed
    const vote2 = await decideChamaApprovalRequest({
      roomId,
      requestId: prop.request.id,
      approverId: 'CH_SEC',
      decision: 'approve',
    });
    assert.equal(vote2.ok, true);
    if (vote2.ok) assert.equal(vote2.status, 'executed');

    // Verify hash chain integrity
    const chain = await verifyChamaChainIntegrity(roomId);
    assert.equal(chain.valid, true);
    assert.equal(chain.checkedCount, 2);

    // CSV formula neutralization & HTML escaping
    const entries = await listChamaLedgerEntries(roomId);
    const csv = exportChamaStatementCsv(entries);
    assert.ok(csv.includes("'=SUM(A1)"), 'Formula prefix must be neutralized in CSV');
    const html = exportChamaStatementHtml('<b>Umoja</b>', entries);
    assert.ok(!html.includes('<b>Umoja</b>'));
    assert.ok(html.includes('&lt;b&gt;Umoja&lt;/b&gt;'));
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

    // Cron idempotency
    const cron1 = await runChamaRemindersCron();
    const cron2 = await runChamaRemindersCron();
    assert.equal(cron2.dueSoonSent, 0);
    assert.equal(cron2.overdueSent, 0);
    assert.ok(cron1.dueSoonSent + cron1.overdueSent + cron1.monthlySummarySent >= 0);

    // Admin overview is metadata-only (no ledger entries exposed)
    const overview = await getAdminChamasOverview();
    const row = overview.chamas.find((c: any) => c.roomId === roomId);
    assert.ok(row);
    assert.equal('entries' in row, false);

    // Admin inspection blocked without valid dispute/report ID
    const blockedInspect = await inspectChamaLedgerForDispute({
      adminId: 'ADM_CH',
      roomId,
      disputeOrReportId: 'NON_EXISTENT',
      reason: 'Attempting routine browsing without dispute',
    });
    assert.equal(blockedInspect.ok, false);
    if (!blockedInspect.ok) assert.equal(blockedInspect.status, 403);

    // Raise real dispute -> inspection succeeds & writes audit row
    const dispute = await raiseChamaDispute({
      roomId,
      ledgerEntryId: entries[0].id,
      raisedBy: 'CH_MEM1',
      reason: 'Reference number looks wrong',
    });
    assert.equal(dispute.ok, true);
    if (!dispute.ok) return;

    const allowedInspect = await inspectChamaLedgerForDispute({
      adminId: 'ADM_CH',
      roomId,
      disputeOrReportId: dispute.disputeId,
      reason: 'Reviewing member dispute over contribution ref',
    });
    assert.equal(allowedInspect.ok, true);
    const exec = getDefaultExecutor();
    const audit = await exec.get<any>(
      'SELECT * FROM chama_admin_inspections WHERE room_id = ? AND dispute_or_report_id = ?',
      [roomId, dispute.disputeId]
    );
    assert.ok(audit);
  });
});
