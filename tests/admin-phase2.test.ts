import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chezadm-admin-p2-test-'));
const tempDbPath = path.join(tempDir, 'test.db');

process.env.DATABASE_PATH = tempDbPath;
process.env.DATABASE_URL = '';

const {
  closeDbForTesting,
  createAdminTriggeredPasswordResetOtp,
  createRoom,
  getDefaultExecutor,
  initDb,
  joinRoom,
  registerUserAccount,
  reportUser,
} = await import('../server/db.ts');
const { recordAuditLog } = await import('../server/admin.ts');
const {
  anonymizeAdminUser,
  archiveAdminRoom,
  clearDashboardCache,
  exportAdminAuditCsv,
  forceLogoutAdminUser,
  getAdminDashboardMetrics,
  getAdminReportAttachedMessage,
  getAdminRoomDetail,
  getAdminUserDetail,
  listAdminRooms,
  listAdminUsers,
  recordPaystackWebhookEvent,
  removeAdminRoomMember,
  resolveJoinTargetByCode,
  revealAdminUserPii,
  rotateAdminRoomJoinCode,
  updateAdminUserStatus,
} = await import('../server/admin-phase2.ts');

describe('Phase 2 Admin Dashboard, Users, Rooms, and Audit CSV', () => {
  let aliceId = '';
  let bobId = '';
  let superId = '';
  let roomId = '';
  let reportId = '';

  before(async () => {
    await initDb();
    const exec = getDefaultExecutor();

    const r1 = await registerUserAccount({
      username: 'alice_ke',
      password: 'AlicePassword123!',
      name: 'Alice Wanjiku',
      email: 'alice.wanjiku@example.com',
    });
    assert.equal(r1.ok, true);
    if (r1.ok) aliceId = r1.record.user.id;

    const r2 = await registerUserAccount({
      username: 'bob_ke',
      password: 'BobPassword123!',
      name: 'Bob Otieno',
      email: 'bob.otieno@example.com',
    });
    assert.equal(r2.ok, true);
    if (r2.ok) bobId = r2.record.user.id;

    const rSuper = await registerUserAccount({
      username: 'kenya_lead',
      password: 'LeadPassword1234!',
      name: 'Super Lead',
      email: 'lead@example.com',
    });
    assert.equal(rSuper.ok, true);
    if (rSuper.ok) superId = rSuper.record.user.id;

    const now = Date.now();
    await exec.run(
      "UPDATE users SET phone = '+254711223344', last_seen = ? WHERE id = ?",
      [now, aliceId]
    );
    await exec.run(
      "UPDATE users SET role = 'super_admin', last_seen = ? WHERE id = ?",
      [now, superId]
    );

    const room = await createRoom(aliceId, 'GROUP', 'Nairobi Builders');
    roomId = room.id;
    await joinRoom(roomId, bobId);

    // Seed message, push sub, call log, tip, revenue, webhook failure, and report with attached message
    await exec.run(
      `INSERT INTO messages (id, room_id, sender_id, sender_name, sender_username, content, timestamp, type)
       VALUES (?, ?, ?, 'Bob Otieno', 'bob_ke', 'Flagged sample content', ?, 'TEXT')`,
      ['msg-flagged-1', roomId, bobId, now]
    );
    await exec.run(
      `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at, updated_at)
       VALUES ('push-1', ?, 'https://push.example/1', 'k', 'a', 'Chrome', ?, ?)`,
      [aliceId, now, now]
    );
    await exec.run(
      `INSERT INTO call_logs (id, room_id, caller_id, kind, status, is_direct, started_at, duration_sec)
       VALUES ('call-1', ?, ?, 'audio', 'ENDED', 0, ?, 42)`,
      [roomId, aliceId, now]
    );
    await exec.run(
      `INSERT INTO tip_transactions (id, reference, kind, provider, sender_id, recipient_id, room_id, amount_kobo, currency, status, created_at, updated_at)
       VALUES ('tx-1', 'REF-TIP-1', 'TIP', 'PAYSTACK', ?, ?, ?, 5000, 'KES', 'SUCCESS', ?, ?)`,
      [aliceId, bobId, roomId, now, now]
    );
    await exec.run(
      `INSERT INTO platform_revenue (id, reference, user_id, item_type, item_id, amount_kobo, currency, source, created_at)
       VALUES ('rev-1', 'REF-THEME-1', ?, 'VIDEO_THEME', 'savannah', 6000, 'KES', 'PAYSTACK', ?)`,
      [aliceId, now]
    );
    await recordPaystackWebhookEvent({
      eventType: 'charge.success',
      reference: 'REF-FAIL-1',
      status: 'failed',
      errorMessage: 'Simulated signature error',
    });

    const rep = await reportUser({
      reporterId: aliceId,
      reportedId: bobId,
      roomId,
      reason: 'Harassment',
      details: 'Offensive message',
    });
    assert.ok(rep);
    reportId = rep.id;
    await exec.run('UPDATE user_reports SET message_id = ? WHERE id = ?', ['msg-flagged-1', reportId]);
  });

  after(async () => {
    await closeDbForTesting();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('computes dashboard KPIs, revenue, daily series, permission hiding, and 60s caching', async () => {
    clearDashboardCache();
    const withRev = await getAdminDashboardMetrics({ days: 7, includeRevenue: true });
    assert.equal(withRev.kpis.totalUsers, 3);
    assert.equal(withRev.kpis.newSignups7d, 3);
    assert.equal(withRev.kpis.dau, 2);
    assert.equal(withRev.kpis.activeRooms, 1);
    assert.equal(withRev.kpis.pushSubscriptions, 1);
    assert.equal(withRev.kpis.failedWebhooks, 1);
    assert.equal(withRev.kpis.openReports, 1);
    assert.equal(withRev.kpis.messagesInRange, 1);
    assert.equal(withRev.kpis.callsInRange, 1);
    assert.ok(withRev.revenue);
    assert.equal(withRev.revenue.tipsKobo, 5000);
    assert.equal(withRev.revenue.themeSalesKobo, 6000);
    assert.equal(withRev.series.length, 7);

    // 60s cache returns identical snapshot
    const cachedAgain = await getAdminDashboardMetrics({ days: 7, includeRevenue: true });
    assert.equal(cachedAgain.cachedAt, withRev.cachedAt);

    const noRev = await getAdminDashboardMetrics({ days: 7, includeRevenue: false });
    assert.equal(noRev.revenue, null);
  });

  it('masks PII in user list/detail, supports audit-logged reveal, password reset OTP, status, and DPA anonymization', async () => {
    const list = await listAdminUsers({ q: 'alice_ke' });
    assert.equal(list.total, 1);
    const aliceSummary = list.items[0];
    assert.equal(aliceSummary.maskedEmail, 'a***@example.com');
    assert.equal(aliceSummary.maskedPhone, '***3344');
    assert.equal('passwordHash' in aliceSummary, false);

    const detail = await getAdminUserDetail(aliceId);
    assert.ok(detail);
    assert.equal(detail.profile.maskedEmail, 'a***@example.com');
    assert.equal(detail.profile.maskedPhone, '***3344');
    assert.equal(detail.counts.rooms, 1);
    assert.equal(detail.counts.pushSubscriptions, 1);
    assert.equal(detail.sessions.length, 1);

    const revealed = await revealAdminUserPii(aliceId);
    assert.deepEqual(revealed, {
      id: aliceId,
      email: 'alice.wanjiku@example.com',
      phone: '+254711223344',
    });

    // Moderator cannot suspend super_admin
    const forbiddenStatus = await updateAdminUserStatus({
      targetUserId: superId,
      nextStatus: 'suspended',
      actorId: aliceId,
      actorRole: 'moderator',
    });
    assert.equal(forbiddenStatus.ok, false);

    // Force logout clears sessions
    const loggedOut = await forceLogoutAdminUser(bobId);
    assert.equal(loggedOut, true);
    const bobAfterLogout = await getAdminUserDetail(bobId);
    assert.equal(bobAfterLogout?.counts.activeSessions, 0);

    // Admin password reset OTP refuses staff, creates OTP for normal user
    const staffOtp = await createAdminTriggeredPasswordResetOtp(superId);
    assert.equal(staffOtp.ok, false);
    const aliceOtp = await createAdminTriggeredPasswordResetOtp(aliceId);
    assert.equal(aliceOtp.ok, true);

    // Wrong confirm phrase rejected; valid phrase removes all PII under Kenya DPA
    const badAnon = await anonymizeAdminUser({
      targetUserId: bobId,
      actorId: superId,
      confirmPhrase: 'DELETE wrong',
    });
    assert.equal(badAnon.ok, false);

    const goodAnon = await anonymizeAdminUser({
      targetUserId: bobId,
      actorId: superId,
      confirmPhrase: 'DELETE @bob_ke',
    });
    assert.equal(goodAnon.ok, true);

    const bobAfterAnon = await getAdminUserDetail(bobId);
    assert.ok(bobAfterAnon);
    assert.equal(bobAfterAnon.profile.name, 'Deleted User');
    assert.equal(bobAfterAnon.profile.username, '');
    assert.equal(bobAfterAnon.profile.hasEmail, false);
    assert.equal(bobAfterAnon.profile.hasPhone, false);
    assert.equal(bobAfterAnon.profile.status, 'banned');
  });

  it('manages rooms without exposing message browsing, rotates join code, archives, and reveals report-only message', async () => {
    const rooms = await listAdminRooms({ q: 'Nairobi' });
    assert.equal(rooms.total, 1);
    assert.equal(rooms.items[0].id, roomId);
    assert.equal(rooms.items[0].joinCode, roomId);

    const detail = await getAdminRoomDetail(roomId);
    assert.ok(detail);
    assert.equal(detail.members.length, 1); // bob was anonymized so removed from room_members
    assert.equal('messages' in detail, false);

    // Report-scoped message view returns ONLY the attached message
    const repMsg = await getAdminReportAttachedMessage(reportId);
    assert.equal(repMsg.ok, true);
    if (repMsg.ok) {
      assert.equal(repMsg.content, 'Flagged sample content');
    }

    // Rotate join code: old code rejected, new code resolves
    const rotated = await rotateAdminRoomJoinCode(roomId);
    assert.equal(rotated.ok, true);
    if (rotated.ok) {
      assert.notEqual(rotated.joinCode, roomId);
      const oldCheck = await resolveJoinTargetByCode(roomId);
      assert.equal(oldCheck.status, 'ROTATED_AWAY');
      const newCheck = await resolveJoinTargetByCode(rotated.joinCode);
      assert.deepEqual(newCheck, { status: 'OK', roomId });
    }

    // Add member again & remove via admin
    await joinRoom(roomId, superId);
    const removed = await removeAdminRoomMember(roomId, superId);
    assert.equal(removed.ok, true);

    // Owner cannot be removed
    const ownerRemove = await removeAdminRoomMember(roomId, aliceId);
    assert.equal(ownerRemove.ok, false);

    // Archive closes room
    const archived = await archiveAdminRoom(roomId);
    assert.equal(archived.ok, true);
    const archivedCheck = await resolveJoinTargetByCode(roomId);
    assert.equal(archivedCheck.status, 'ARCHIVED');
  });

  it('filters audit log and neutralizes CSV formula injection on export', async () => {
    await recordAuditLog({
      actorId: superId,
      actorUsername: 'kenya_lead',
      action: 'room.archive',
      targetType: 'room',
      targetId: '=CMD()!A1',
      after: { reason: '+malicious_formula' },
    });

    const csv = await exportAdminAuditCsv({ actor: 'kenya_lead', action: 'room.archive' });
    const lines = csv.split('\r\n');
    assert.equal(lines.length, 2);
    assert.ok(lines[1].includes("'=CMD()!A1"));
    assert.equal(lines[1].includes(',=CMD()'), false);
  });
});
