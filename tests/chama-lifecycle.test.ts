import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP_DB = path.join(os.tmpdir(), `chezadm-chama-lc-${process.pid}-${Date.now()}.sqlite`);
process.env.DATABASE_URL = '';
process.env.DATABASE_PATH = TMP_DB;
delete process.env.RENDER;

import { getDefaultExecutor, initDb } from '../server/db.ts';
import {
  activateChamaOnRoom,
  addChamaMemberByUsername,
  approveTurnSwap,
  calculateMemberExitShare,
  canPayChamaPlus,
  castChamaVote,
  closeChama,
  closeChamaVote,
  confirmPayoutReceipt,
  createChamaApprovalRequest,
  createChamaMeeting,
  createChamaRoom,
  createChamaVote,
  decideChamaApprovalRequest,
  decideChamaJoinRequest,
  escalateChamaDispute,
  getChamaDetails,
  getChamaStatusForRoom,
  listChamaJoinRequests,
  listChamaLedgerEntries,
  listChamaMeetings,
  listPayoutConfirmations,
  postChamaMinutes,
  purchaseChamaPlusWithWallet,
  raiseChamaDispute,
  requestJoinChamaByInvite,
  requestTurnSwap,
  respondToChamaDispute,
  respondTurnSwap,
  reviewContributionClaim,
  submitChamaReconciliation,
  submitContributionClaim,
  updateChamaConstitutionAndMeta,
} from '../server/chamas.ts';

async function seedUser(id: string, username: string, phone?: string) {
  const exec = getDefaultExecutor();
  const now = Date.now();
  await exec.run(
    `INSERT OR IGNORE INTO users (id, name, username, phone, is_anonymous, avatar_url, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, 'https://example.com/a.png', ?, ?)`,
    [id, `User ${id}`, username, phone || '', now, now]
  );
}

before(async () => {
  await initDb();
  await seedUser('LC_CHAIR', 'chair_lc', '0700000001');
  await seedUser('LC_TREAS', 'treas_lc', '0700000002');
  await seedUser('LC_SEC', 'sec_lc', '0700000003');
  await seedUser('LC_MEM1', 'mem1_lc', '0700000004');
  await seedUser('LC_MEM2', 'mem2_lc', '');
  await seedUser('LC_MEM3', 'mem3_lc', '0700000006');
});

after(() => {
  try {
    if (fs.existsSync(TMP_DB)) fs.unlinkSync(TMP_DB);
  } catch {
    // ignore cleanup error
  }
});

describe('Chama Full Lifecycle (Record-Keeping Only)', () => {
  it('supports goal mode, invite code, constitution template, and SHG registration nudge', async () => {
    const created = await createChamaRoom({
      creatorId: 'LC_CHAIR',
      treasurerId: 'LC_TREAS',
      secretaryId: 'LC_SEC',
      name: 'Welfare Medical Fund',
      contributionMinor: 50000,
      frequency: 'monthly',
      startDate: '2026-01-01',
      mode: 'goal',
      graceDays: 5,
      fineMinor: 10000,
      goalTargetMinor: 500000,
      goalDeadline: '2026-12-31',
      termLimitMonths: 12,
      quorumPct: 50,
      disputeResponseHours: 48,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    assert.equal(created.chama?.mode, 'goal');
    assert.equal(created.chama?.goalTargetMinor, 500000);
    assert.equal(created.chama?.goalDeadline, '2026-12-31');
    assert.equal(created.chama?.graceDays, 5);
    assert.equal(created.chama?.fineMinor, 10000);
    assert.ok(created.chama?.inviteCode?.startsWith('CH'));
    assert.ok(created.chama?.constitutionText?.includes('GROUP CONSTITUTION'));
    assert.ok(created.chama?.registrationNudge?.includes('Huduma Centre'));

    const updated = await updateChamaConstitutionAndMeta({
      roomId: created.roomId,
      actorId: 'LC_CHAIR',
      isRegistered: true,
      registrationNumber: 'SHG/NBI/2026/001',
    });
    assert.equal(updated.ok, true);
    const afterReg = await getChamaDetails(created.roomId, 'LC_CHAIR');
    assert.equal(afterReg?.isRegistered, true);
    assert.equal(afterReg?.registrationNumber, 'SHG/NBI/2026/001');
    assert.equal(afterReg?.registrationNudge, null);
  });

  it('runs the full merry-go-round lifecycle: join, claims, turn swap, fine, payout confirm, reconcile, meetings, 2/3 votes, disputes, exit & close', async () => {
    const created = await createChamaRoom({
      creatorId: 'LC_CHAIR',
      treasurerId: 'LC_TREAS',
      secretaryId: 'LC_SEC',
      name: 'Biashara Merry-Go-Round',
      contributionMinor: 100000,
      frequency: 'monthly',
      startDate: '2026-01-01',
      mode: 'rotation',
      fineMinor: 10000,
      quorumPct: 50,
      disputeResponseHours: 24,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const roomId = created.roomId;
    const inviteCode = created.chama!.inviteCode;

    // Join request blocked without accepting rules
    const noRules = await requestJoinChamaByInvite({
      inviteCode,
      userId: 'LC_MEM1',
      acceptedRules: false,
    });
    assert.equal(noRules.ok, false);
    if (!noRules.ok) assert.equal(noRules.status, 400);

    // Join request succeeds with rules accepted
    const jr = await requestJoinChamaByInvite({
      inviteCode,
      userId: 'LC_MEM1',
      acceptedRules: true,
    });
    assert.equal(jr.ok, true);
    const jrList = await listChamaJoinRequests(roomId);
    assert.equal(jrList.length, 1);
    assert.equal(jrList[0].phoneVerified, true);

    // Official approves join request
    const approvedJr = await decideChamaJoinRequest({
      roomId,
      requestId: jrList[0].id,
      actorId: 'LC_CHAIR',
      decision: 'approve',
    });
    assert.equal(approvedJr.ok, true);

    // Add member by @username
    const addedByUser = await addChamaMemberByUsername({
      roomId,
      actorId: 'LC_SEC',
      username: '@mem2_lc',
    });
    assert.equal(addedByUser.ok, true);

    // Contribution claim -> non-treasurer rejected -> treasurer confirms
    const claim = await submitContributionClaim({
      roomId,
      memberId: 'LC_MEM1',
      amountMinor: 100000,
      method: 'mpesa_ref',
      referenceText: 'UCJ99XYZ01',
    });
    assert.equal(claim.ok, true);
    if (!claim.ok) return;

    const badConfirm = await reviewContributionClaim({
      roomId,
      claimId: claim.claimId,
      actorId: 'LC_CHAIR',
      decision: 'confirm',
    });
    assert.equal(badConfirm.ok, false);
    if (!badConfirm.ok) assert.equal(badConfirm.status, 403);

    const goodConfirm = await reviewContributionClaim({
      roomId,
      claimId: claim.claimId,
      actorId: 'LC_TREAS',
      decision: 'confirm',
    });
    assert.equal(goodConfirm.ok, true);
    if (goodConfirm.ok) assert.ok(goodConfirm.entryId);

    // Turn swap: member asks -> peer agrees -> official approves
    const swap = await requestTurnSwap({
      roomId,
      requesterId: 'LC_MEM1',
      targetId: 'LC_MEM2',
      reason: 'School fees emergency',
    });
    assert.equal(swap.ok, true);
    if (!swap.ok) return;

    const earlyApprove = await approveTurnSwap({
      roomId,
      swapId: swap.swapId,
      actorId: 'LC_CHAIR',
      decision: 'approve',
    });
    assert.equal(earlyApprove.ok, false);

    const wrongPeer = await respondTurnSwap({
      roomId,
      swapId: swap.swapId,
      actorId: 'LC_CHAIR',
      decision: 'agree',
    });
    assert.equal(wrongPeer.ok, false);

    const peerAgree = await respondTurnSwap({
      roomId,
      swapId: swap.swapId,
      actorId: 'LC_MEM2',
      decision: 'agree',
    });
    assert.equal(peerAgree.ok, true);

    const beforeSwap = (await getChamaDetails(roomId, 'LC_CHAIR'))!.rotationOrder;
    const swapApproved = await approveTurnSwap({
      roomId,
      swapId: swap.swapId,
      actorId: 'LC_CHAIR',
      decision: 'approve',
    });
    assert.equal(swapApproved.ok, true);
    if (swapApproved.ok && swapApproved.rotationOrder) {
      assert.equal(
        swapApproved.rotationOrder.indexOf('LC_MEM1'),
        beforeSwap.indexOf('LC_MEM2')
      );
      assert.equal(
        swapApproved.rotationOrder.indexOf('LC_MEM2'),
        beforeSwap.indexOf('LC_MEM1')
      );
    }

    // Fine requires proposer + 1 other official
    const fineReq = await createChamaApprovalRequest({
      roomId,
      actorId: 'LC_SEC',
      kind: 'fine',
      payload: { memberId: 'LC_MEM1', amountMinor: 10000, reason: 'Late payment' },
    });
    assert.equal(fineReq.ok, true);
    if (!fineReq.ok) return;
    assert.equal(fineReq.request.requiredApprovals, 1);

    const fineApproved = await decideChamaApprovalRequest({
      roomId,
      requestId: fineReq.request.id,
      approverId: 'LC_CHAIR',
      decision: 'approve',
    });
    assert.equal(fineApproved.ok, true);
    if (fineApproved.ok) assert.equal(fineApproved.status, 'executed');

    // Payout initiated by treasurer -> 2 other officials approve -> recipient confirms
    const payoutReq = await createChamaApprovalRequest({
      roomId,
      actorId: 'LC_TREAS',
      kind: 'payout',
      payload: { memberId: 'LC_MEM1', amountMinor: 40000, reason: 'Partial round payout' },
    });
    assert.equal(payoutReq.ok, true);
    if (!payoutReq.ok) return;

    await decideChamaApprovalRequest({
      roomId,
      requestId: payoutReq.request.id,
      approverId: 'LC_CHAIR',
      decision: 'approve',
    });
    const payoutExec = await decideChamaApprovalRequest({
      roomId,
      requestId: payoutReq.request.id,
      approverId: 'LC_SEC',
      decision: 'approve',
    });
    assert.equal(payoutExec.ok, true);
    if (payoutExec.ok) assert.equal(payoutExec.status, 'executed');

    const confs = await listPayoutConfirmations(roomId);
    assert.equal(confs.length, 1);
    assert.equal(confs[0].status, 'awaiting_recipient');

    const nonRecipient = await confirmPayoutReceipt({
      roomId,
      confirmationId: confs[0].id,
      recipientId: 'LC_CHAIR',
      received: true,
    });
    assert.equal(nonRecipient.ok, false);
    if (!nonRecipient.ok) assert.equal(nonRecipient.status, 403);

    const confirmedReceipt = await confirmPayoutReceipt({
      roomId,
      confirmationId: confs[0].id,
      recipientId: 'LC_MEM1',
      received: true,
    });
    assert.equal(confirmedReceipt.ok, true);
    if (confirmedReceipt.ok) assert.equal(confirmedReceipt.status, 'confirmed');

    // Monthly reconciliation: ledger balance is 100000 - 10000 - 40000 = 50000
    const r1 = await submitChamaReconciliation({
      roomId,
      actorId: 'LC_TREAS',
      periodKey: '2026-01',
      reportedBalanceMinor: 50000,
    });
    assert.equal(r1.ok, true);
    if (r1.ok) assert.equal(r1.reconciliation.status, 'pending_second');

    // Same official cannot complete second attestation
    const sameOff = await submitChamaReconciliation({
      roomId,
      actorId: 'LC_TREAS',
      periodKey: '2026-01',
      reportedBalanceMinor: 50000,
    });
    assert.equal(sameOff.ok, false);

    const r2 = await submitChamaReconciliation({
      roomId,
      actorId: 'LC_CHAIR',
      periodKey: '2026-01',
      reportedBalanceMinor: 50000,
    });
    assert.equal(r2.ok, true);
    if (r2.ok) assert.equal(r2.reconciliation.status, 'matched');

    // Discrepancy flagged when bank/M-Pesa differs from ledger
    await submitChamaReconciliation({
      roomId,
      actorId: 'LC_TREAS',
      periodKey: '2026-02',
      reportedBalanceMinor: 45000,
    });
    const rDisc = await submitChamaReconciliation({
      roomId,
      actorId: 'LC_SEC',
      periodKey: '2026-02',
      reportedBalanceMinor: 45000,
    });
    assert.equal(rDisc.ok, true);
    if (rDisc.ok) assert.equal(rDisc.reconciliation.status, 'discrepancy_flagged');

    // Meetings & secretary-only minutes (plus unsafe URL stripped)
    const mtg = await createChamaMeeting({
      roomId,
      actorId: 'LC_CHAIR',
      title: 'January Chama Meeting',
      scheduledAt: Date.now() + 86400_000,
      roomLink: 'javascript:alert(1)',
    });
    assert.equal(mtg.ok, true);
    if (!mtg.ok) return;

    const mtgList = await listChamaMeetings(roomId);
    assert.equal(mtgList[0].roomLink, '');

    const nonSecMin = await postChamaMinutes({
      roomId,
      meetingId: mtg.meetingId,
      actorId: 'LC_CHAIR',
      minutesText: 'Unauthorized minutes',
    });
    assert.equal(nonSecMin.ok, false);
    if (!nonSecMin.ok) assert.equal(nonSecMin.status, 403);

    const okMin = await postChamaMinutes({
      roomId,
      meetingId: mtg.meetingId,
      actorId: 'LC_SEC',
      minutesText: 'Agreed to keep grace period at 5 days.',
    });
    assert.equal(okMin.ok, true);

    // 2/3 officer_change vote with quorum + double-vote prevention + role update
    const vote = await createChamaVote({
      roomId,
      actorId: 'LC_MEM1',
      kind: 'officer_change',
      title: 'Appoint mem1_lc as Treasurer',
      payload: { targetUserId: 'LC_MEM1', newRole: 'treasurer' },
    });
    assert.equal(vote.ok, true);
    if (!vote.ok) return;

    assert.equal((await castChamaVote({ roomId, voteId: vote.voteId, voterId: 'LC_CHAIR', choice: 'yes' })).ok, true);
    assert.equal((await castChamaVote({ roomId, voteId: vote.voteId, voterId: 'LC_CHAIR', choice: 'no' })).ok, false);
    assert.equal((await castChamaVote({ roomId, voteId: vote.voteId, voterId: 'LC_SEC', choice: 'yes' })).ok, true);
    assert.equal((await castChamaVote({ roomId, voteId: vote.voteId, voterId: 'LC_MEM2', choice: 'yes' })).ok, true);
    assert.equal((await castChamaVote({ roomId, voteId: vote.voteId, voterId: 'LC_TREAS', choice: 'no' })).ok, true);

    const closedVote = await closeChamaVote({ roomId, voteId: vote.voteId, actorId: 'LC_CHAIR' });
    assert.equal(closedVote.ok, true);
    if (closedVote.ok) {
      assert.equal(closedVote.quorumMet, true);
      assert.equal(closedVote.outcome, 'passed');
    }
    const updatedDetails = await getChamaDetails(roomId, 'LC_MEM1');
    assert.equal(updatedDetails?.myRole, 'treasurer');

    // Dispute SLA response + escalation to room_vote and outside_mediation
    const entries = await listChamaLedgerEntries(roomId);
    const dispute = await raiseChamaDispute({
      roomId,
      ledgerEntryId: entries[0].id,
      raisedBy: 'LC_MEM1',
      reason: 'Confirming M-Pesa statement timestamp',
    });
    assert.equal(dispute.ok, true);
    if (!dispute.ok) return;

    const resp = await respondToChamaDispute({
      roomId,
      disputeId: dispute.disputeId,
      actorId: 'LC_CHAIR',
      response: 'Statement matches reference code UCJ99XYZ01.',
      resolve: false,
    });
    assert.equal(resp.ok, true);

    const escVote = await escalateChamaDispute({
      roomId,
      disputeId: dispute.disputeId,
      actorId: 'LC_MEM1',
      target: 'room_vote',
    });
    assert.equal(escVote.ok, true);
    if (escVote.ok) assert.ok(escVote.voteId);

    const escMed = await escalateChamaDispute({
      roomId,
      disputeId: dispute.disputeId,
      actorId: 'LC_MEM1',
      target: 'outside_mediation',
    });
    assert.equal(escMed.ok, true);

    // Exit share calculation: contributed 100000 - paidOut 40000 - fine 10000 = 50000
    const exit = await calculateMemberExitShare(roomId, 'LC_MEM1');
    assert.equal(exit.contributedMinor, 100000);
    assert.equal(exit.paidOutMinor, 40000);
    assert.equal(exit.finesMinor, 10000);
    assert.equal(exit.netShareMinor, 50000);

    // Close chama (non-chair rejected, chair allowed)
    const badClose = await closeChama({ roomId, actorId: 'LC_SEC', reason: 'Try close' });
    assert.equal(badClose.ok, false);
    const goodClose = await closeChama({ roomId, actorId: 'LC_CHAIR', reason: 'Final distribution complete' });
    assert.equal(goodClose.ok, true);
    if (goodClose.ok) assert.equal(goodClose.finalBalanceMinor, 50000);
  });
});

describe('Path A: In-Group Chama Activation & Admin/Treasurer Chama Plus Payment', () => {
  it('activates Chama only for group admins on existing non-direct groups, flags large groups, and allows admin/treasurer wallet upgrades with 0% fee', async () => {
    const exec = getDefaultExecutor();
    const now = Date.now();

    // Seed a direct room (should be rejected)
    await exec.run(
      `INSERT INTO rooms (id, name, type, created_by, created_at, active_bots, admin_ids, is_broadcast, requires_approval, allow_member_approval, is_direct)
       VALUES ('DMROOM1', 'DM', 'PRIVATE', 'LC_CHAIR', ?, '[]', '["LC_CHAIR"]', 0, 0, 0, 1)`,
      [now]
    );
    await exec.run(
      "INSERT INTO room_members (room_id, user_id, joined_at, chama_role) VALUES ('DMROOM1', 'LC_CHAIR', ?, 'member')",
      [now]
    );

    const dmAttempt = await activateChamaOnRoom({
      roomId: 'DMROOM1',
      actorId: 'LC_CHAIR',
      contributionMinor: 50000,
      frequency: 'monthly',
      mode: 'pool',
    });
    assert.equal(dmAttempt.ok, false);
    if (!dmAttempt.ok) assert.equal(dmAttempt.status, 400);

    // Seed an existing group room with 16 members (> default free limit 15)
    const grpId = 'GRPCHAMA1';
    await exec.run(
      `INSERT INTO rooms (id, name, type, created_by, created_at, active_bots, admin_ids, is_broadcast, requires_approval, allow_member_approval, is_direct)
       VALUES (?, 'Estate Welfare Group', 'GROUP', 'LC_CHAIR', ?, '[]', '["LC_CHAIR"]', 0, 0, 0, 0)`,
      [grpId, now]
    );
    const baseMembers = ['LC_CHAIR', 'LC_TREAS', 'LC_SEC', 'LC_MEM1', 'LC_MEM2', 'LC_MEM3'];
    for (const uid of baseMembers) {
      await exec.run(
        "INSERT INTO room_members (room_id, user_id, joined_at, chama_role) VALUES (?, ?, ?, 'member')",
        [grpId, uid, now]
      );
    }
    for (let i = 1; i <= 10; i++) {
      const uid = `LC_EXTRA_${i}`;
      await seedUser(uid, `extra_${i}`);
      await exec.run(
        "INSERT INTO room_members (room_id, user_id, joined_at, chama_role) VALUES (?, ?, ?, 'member')",
        [grpId, uid, now]
      );
    }

    // Status before activation
    const preStatus = await getChamaStatusForRoom(grpId, 'LC_CHAIR');
    assert.ok(preStatus);
    assert.equal(preStatus?.activated, false);
    assert.equal(preStatus?.isGroupAdmin, true);
    assert.equal(preStatus?.needsPlusUpgrade, true);

    // Non-admin member cannot activate Chama
    const nonAdmin = await activateChamaOnRoom({
      roomId: grpId,
      actorId: 'LC_MEM1',
      contributionMinor: 100000,
      frequency: 'monthly',
      mode: 'rotation',
    });
    assert.equal(nonAdmin.ok, false);
    if (!nonAdmin.ok) assert.equal(nonAdmin.status, 403);

    // Group admin activates Chama directly on existing group
    const activated = await activateChamaOnRoom({
      roomId: grpId,
      actorId: 'LC_CHAIR',
      contributionMinor: 100000,
      frequency: 'monthly',
      mode: 'rotation',
      treasurerId: 'LC_TREAS',
      secretaryId: 'LC_SEC',
    });
    assert.equal(activated.ok, true);
    if (!activated.ok) return;
    assert.equal(activated.needsPlusUpgrade, true);
    assert.equal(activated.chama?.summary.memberCount, 16);
    assert.equal(activated.chama?.rotationOrder.length, 16);
    assert.equal(activated.chama?.myRole, 'chair');

    // Duplicate activation blocked
    const dupAct = await activateChamaOnRoom({
      roomId: grpId,
      actorId: 'LC_CHAIR',
      contributionMinor: 100000,
      frequency: 'monthly',
      mode: 'rotation',
    });
    assert.equal(dupAct.ok, false);
    if (!dupAct.ok) assert.equal(dupAct.status, 409);

    // Role check for Chama Plus payment
    assert.equal(await canPayChamaPlus(grpId, 'LC_CHAIR'), true);
    assert.equal(await canPayChamaPlus(grpId, 'LC_TREAS'), true);
    assert.equal(await canPayChamaPlus(grpId, 'LC_MEM1'), false);

    // Regular member blocked from paying Chama Plus
    const memPay = await purchaseChamaPlusWithWallet({ roomId: grpId, userId: 'LC_MEM1' });
    assert.equal(memPay.ok, false);
    if (!memPay.ok) assert.equal(memPay.status, 403);

    // Treasurer with insufficient balance blocked
    await exec.run(
      `INSERT OR REPLACE INTO user_wallets (user_id, currency, balance_kobo, pending_kobo, total_received_kobo, total_sent_kobo, total_withdrawn_kobo, created_at, updated_at)
       VALUES ('LC_TREAS', 'KES', 10000, 0, 10000, 0, 0, ?, ?)`,
      [now, now]
    );
    const lowBal = await purchaseChamaPlusWithWallet({ roomId: grpId, userId: 'LC_TREAS' });
    assert.equal(lowBal.ok, false);
    if (!lowBal.ok) assert.equal(lowBal.status, 400);

    // Top up treasurer wallet to KES 1,000 (100000 subunits); Chama Plus default is KES 499 (49900 subunits)
    await exec.run("UPDATE user_wallets SET balance_kobo = 100000 WHERE user_id = 'LC_TREAS'");
    const paid = await purchaseChamaPlusWithWallet({ roomId: grpId, userId: 'LC_TREAS' });
    assert.equal(paid.ok, true);
    if (!paid.ok) return;
    assert.equal(paid.balanceAfterKobo, 50100); // exact KES 499 deducted (0% tip fee!)

    // Verify entitlement, plan_tier, wallet_ledger debit, and cleared needsPlusUpgrade
    const afterStatus = await getChamaStatusForRoom(grpId, 'LC_CHAIR');
    assert.equal(afterStatus?.chama?.planTier, 'plus');
    assert.equal(afterStatus?.needsPlusUpgrade, false);

    const ledgerRow = await exec.get<any>(
      "SELECT * FROM wallet_ledger WHERE reference = ?",
      [paid.reference]
    );
    assert.ok(ledgerRow);
    assert.equal(Number(ledgerRow.amount_kobo), 49900);
    assert.equal(String(ledgerRow.direction), 'DEBIT');
  });
});

