import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chezadm-admin-p5-test-'));
const tempDbPath = path.join(tempDir, 'test.db');

process.env.DATABASE_PATH = tempDbPath;
process.env.DATABASE_URL = '';

const {
  closeDbForTesting,
  createMessage,
  createRoom,
  getDefaultExecutor,
  initDb,
  joinRoom,
  registerUserAccount,
  upsertPushSubscription,
} = await import('../server/db.ts');
const {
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
  listAdminBotsWithStats,
  listAdminReports,
  listBotPromptVersions,
  previewAnnouncementAudience,
  processDueScheduledAnnouncements,
  pruneInvalidPushSubscriptions,
  registerOpsRuntimeNotifier,
  rollbackAdminBotPrompt,
  updateAdminBotConfig,
  updateAdminReportReview,
  updateAppVersionConfig,
  updatePlatformFlags,
} = await import('../server/admin-ops.ts');

describe('Phase 5 Moderation, Reports, Announcements, Flags, Bots, LiveKit & Push', () => {
  let aliceId = '';
  let bobId = '';
  let modId = '';
  let superAdminId = '';
  let testRoomId = 'OPS101';
  let testMsgId = 'msg-ops-1';
  const warningEvents: Array<{ userId: string; reportId: string; message: string }> = [];

  before(async () => {
    await initDb();
    const exec = getDefaultExecutor();

    const r1 = await registerUserAccount({
      username: 'ops_alice',
      password: 'AlicePassword123!',
      name: 'Alice Ops',
      email: 'ops_alice@example.com',
    });
    assert.equal(r1.ok, true);
    if (r1.ok) aliceId = r1.record.user.id;

    const r2 = await registerUserAccount({
      username: 'ops_bob',
      password: 'BobPassword123!',
      name: 'Bob Ops',
      email: 'ops_bob@example.com',
    });
    assert.equal(r2.ok, true);
    if (r2.ok) bobId = r2.record.user.id;

    const rm = await registerUserAccount({
      username: 'ops_mod',
      password: 'ModPassword123!',
      name: 'Mod Ops',
      email: 'ops_mod@example.com',
    });
    assert.equal(rm.ok, true);
    if (rm.ok) modId = rm.record.user.id;

    const rsa = await registerUserAccount({
      username: 'ops_super',
      password: 'SuperPassword123!',
      name: 'Super Ops',
      email: 'ops_super@example.com',
    });
    assert.equal(rsa.ok, true);
    if (rsa.ok) superAdminId = rsa.record.user.id;

    await exec.run("UPDATE users SET role = 'moderator' WHERE id = ?", [modId]);
    await exec.run("UPDATE users SET role = 'super_admin' WHERE id = ?", [superAdminId]);

    const createdRoom = await createRoom(bobId, 'GROUP', 'Ops Test Room');
    testRoomId = createdRoom.id;
    await joinRoom(testRoomId, aliceId);

    const createdMsg = await createMessage({
      id: testMsgId,
      roomId: testRoomId,
      senderId: bobId,
      senderName: 'Bob Ops',
      type: 'TEXT',
      content: 'Offending test message excerpt',
    });
    assert.ok(createdMsg);
    testMsgId = createdMsg.id;

    registerOpsRuntimeNotifier({
      sendWarningToUser: (userId, payload) => {
        warningEvents.push({ userId, ...payload });
      },
    });
  });

  after(async () => {
    await closeDbForTesting();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('creates unified reports (user, message, room) and resolves with warn/suspend/dismiss outcomes', async () => {
    // 1. Report a message
    const msgReport = await createUnifiedReport({
      reporterId: aliceId,
      targetType: 'message',
      messageId: testMsgId,
      reason: 'harassment',
      details: 'Repeated harassment in chat',
    });
    assert.equal(msgReport.ok, true);
    if (!msgReport.ok) return;
    assert.equal(msgReport.targetType, 'message');

    // 2. Report a room
    const roomReport = await createUnifiedReport({
      reporterId: aliceId,
      targetType: 'room',
      roomId: testRoomId,
      reason: 'spam',
    });
    assert.equal(roomReport.ok, true);
    if (!roomReport.ok) return;
    assert.equal(roomReport.targetType, 'room');

    // 3. Report a user directly
    const userReport = await createUnifiedReport({
      reporterId: aliceId,
      targetType: 'user',
      reportedUserId: bobId,
      reason: 'impersonation',
    });
    assert.equal(userReport.ok, true);
    if (!userReport.ok) return;

    // 4. Non-member cannot report a message from an unrelated room
    const outsiderReport = await createUnifiedReport({
      reporterId: modId,
      targetType: 'message',
      messageId: testMsgId,
      reason: 'spam',
    });
    assert.equal(outsiderReport.ok, false);
    if ('error' in outsiderReport) {
      assert.equal(outsiderReport.status, 403);
    }

    // 5. Queue lists all 3 reports
    const queue = await listAdminReports({ page: 1, pageSize: 20 });
    assert.equal(queue.total >= 3, true);

    // 6. Warn outcome resolves report and triggers warning callback
    const warnRes = await updateAdminReportReview({
      reportId: msgReport.reportId,
      actorId: modId,
      actorRole: 'moderator',
      assigneeId: modId,
      outcome: 'warn',
      resolutionNote: 'First official warning issued.',
    });
    assert.equal(warnRes.ok, true);
    if (warnRes.ok) {
      assert.equal(warnRes.nextStatus, 'resolved');
      assert.equal(warnRes.outcome, 'warn');
    }
    assert.equal(warningEvents.some((w) => w.userId === bobId && w.reportId === msgReport.reportId), true);

    // 7. Suspend outcome suspends reported user
    const suspendRes = await updateAdminReportReview({
      reportId: userReport.reportId,
      actorId: modId,
      actorRole: 'moderator',
      outcome: 'suspend',
      resolutionNote: 'Suspended after review.',
    });
    assert.equal(suspendRes.ok, true);
    const exec = getDefaultExecutor();
    const bobRow = await exec.get<{ status: string }>('SELECT status FROM users WHERE id = ?', [bobId]);
    assert.equal(bobRow?.status, 'suspended');

    // Restore bob status for later tests & dismiss room report
    await exec.run("UPDATE users SET status = 'active' WHERE id = ?", [bobId]);
    const dismissRes = await updateAdminReportReview({
      reportId: roomReport.reportId,
      actorId: modId,
      actorRole: 'moderator',
      outcome: 'dismiss',
      resolutionNote: 'No violation found.',
    });
    assert.equal(dismissRes.ok, true);
    if (dismissRes.ok) {
      assert.equal(dismissRes.nextStatus, 'dismissed');
    }
  });

  it('previews announcement segments, publishes scheduled announcements, and enforces rate limits', async () => {
    const preview = await previewAnnouncementAudience('staff');
    assert.equal(preview.segment, 'staff');
    assert.equal(preview.estimatedUsers >= 2, true);

    // Schedule announcement in the past (force as scheduled in DB to exercise processor)
    const futureTs = Date.now() + 60_000;
    const schedRes = await createOrScheduleAnnouncement({
      title: 'Scheduled Maintenance',
      body: 'Rolling maintenance starts soon.',
      severity: 'warning',
      segment: 'all',
      sendPush: false,
      scheduledFor: futureTs,
      actorId: superAdminId,
      bypassRateLimit: true,
    });
    assert.equal(schedRes.ok, true);
    if (!schedRes.ok) return;
    assert.equal(schedRes.announcement.status, 'scheduled');

    // Move scheduled_for to past and trigger processor
    const exec = getDefaultExecutor();
    await exec.run('UPDATE admin_announcements SET scheduled_for = ? WHERE id = ?', [
      Date.now() - 1000,
      schedRes.announcement.id,
    ]);
    const publishedCount = await processDueScheduledAnnouncements();
    assert.equal(publishedCount, 1);

    const activeBanners = await listActivePublicAnnouncements(aliceId);
    assert.equal(activeBanners.some((b) => b.id === schedRes.announcement.id), true);

    const archived = await archiveAdminAnnouncement(schedRes.announcement.id);
    assert.equal(archived, true);

    // Rate limit enforcement: 5 announcements in window succeed, 6th returns 429
    for (let i = 0; i < 5; i += 1) {
      const okSend = await createOrScheduleAnnouncement({
        title: `Rate Alert ${i + 1}`,
        body: 'Testing announcement rate limit window.',
        severity: 'info',
        segment: 'all',
        sendPush: false,
        actorId: superAdminId,
      });
      assert.equal(okSend.ok, true);
      if (okSend.ok) {
        await archiveAdminAnnouncement(okSend.announcement.id);
      }
    }
    const rateBlocked = await createOrScheduleAnnouncement({
      title: 'Rate Alert Overflow',
      body: 'Should be blocked by rate limit.',
      severity: 'info',
      segment: 'all',
      sendPush: false,
      actorId: superAdminId,
    });
    assert.equal(rateBlocked.ok, false);
    if ('error' in rateBlocked) {
      assert.equal(rateBlocked.status, 429);
    }
  });

  it('persists DB feature flags and app version config overrides with strict validation', async () => {
    const badFlags = await updatePlatformFlags({ minTipKes: 500, maxTipKes: 100 }, superAdminId);
    assert.equal(badFlags.ok, false);
    if ('error' in badFlags) {
      assert.equal(badFlags.status, 400);
    }

    const updatedFlags = await updatePlatformFlags(
      {
        maintenanceMode: true,
        maintenanceReadOnly: true,
        maintenanceMessage: 'Database upgrade in progress.',
        tipsEnabled: false,
        minTipKes: 20,
        maxTipKes: 25000,
        platformFeePercent: 7.5,
        themeStoreEnabled: false,
        messageExpiryHours: 48,
        otpMaxPer10Min: 4,
        newSignupsEnabled: false,
      },
      superAdminId
    );
    assert.equal(updatedFlags.ok, true);

    const fetchedFlags = await getPlatformFlags();
    assert.equal(fetchedFlags.maintenanceMode, true);
    assert.equal(fetchedFlags.maintenanceReadOnly, true);
    assert.equal(fetchedFlags.tipsEnabled, false);
    assert.equal(fetchedFlags.platformFeePercent, 7.5);
    assert.equal(fetchedFlags.themeStoreEnabled, false);
    assert.equal(fetchedFlags.messageExpiryHours, 48);
    assert.equal(fetchedFlags.otpMaxPer10Min, 4);
    assert.equal(fetchedFlags.newSignupsEnabled, false);

    // Reset maintenance flags to clean defaults for subsequent tests
    await updatePlatformFlags(
      {
        maintenanceMode: false,
        maintenanceReadOnly: false,
        tipsEnabled: true,
        themeStoreEnabled: true,
        newSignupsEnabled: true,
      },
      superAdminId
    );

    const badVer = await updateAppVersionConfig(
      {
        latest: 'not-semver',
        minSupported: '1.0.0',
        apkUrl: 'https://example.com/ChezaDM.apk',
        notes: 'Bad version',
      },
      superAdminId
    );
    assert.equal(badVer.ok, false);

    const goodVer = await updateAppVersionConfig(
      {
        latest: 'v1.4.0',
        minSupported: '1.2.0',
        apkUrl: 'https://github.com/mastermind-creat/ChezaDM/releases/download/v1.4.0/ChezaDM.apk',
        notes: 'Added voice improvements.',
      },
      superAdminId
    );
    assert.equal(goodVer.ok, true);

    const effective = await getEffectiveAppVersion();
    assert.equal(effective.source, 'database');
    assert.equal(effective.latest, '1.4.0');
    assert.equal(effective.minSupported, '1.2.0');
    assert.equal(effective.notes, 'Added voice improvements.');
  });

  it('manages AI bots: enable/disable, versioned prompts, rollback, and daily quota enforcement', async () => {
    const bots = await listAdminBotsWithStats();
    assert.equal(bots.length >= 5, true);

    const helperBefore = bots.find((b) => b.botType === 'HELPER');
    assert.ok(helperBefore);

    // Update prompt + lower daily quota to 2
    const upRes = await updateAdminBotConfig({
      botType: 'HELPER',
      enabled: true,
      systemPrompt: 'Custom strict helper prompt v2',
      dailyQuotaPerUser: 2,
      changeNote: 'Tightened tone',
      actorId: superAdminId,
    });
    assert.equal(upRes.ok, true);

    const versions = await listBotPromptVersions('HELPER');
    assert.equal(versions.length >= 2, true);
    const v1 = versions[versions.length - 1];

    // Quota allows 2 requests then blocks 3rd
    const q1 = await checkAndRecordBotUsage({ botType: 'HELPER', userId: aliceId, roomId: testRoomId });
    const q2 = await checkAndRecordBotUsage({ botType: 'HELPER', userId: aliceId, roomId: testRoomId });
    const q3 = await checkAndRecordBotUsage({ botType: 'HELPER', userId: aliceId, roomId: testRoomId });
    assert.equal(q1.ok, true);
    assert.equal(q2.ok, true);
    assert.equal(q3.ok, false);
    if ('error' in q3) {
      assert.equal(q3.status, 429);
    }

    // Rollback to v1 prompt
    const rbRes = await rollbackAdminBotPrompt({
      botType: 'HELPER',
      versionId: v1.id,
      actorId: superAdminId,
    });
    assert.equal(rbRes.ok, true);
    if (rbRes.ok) {
      assert.equal(rbRes.bot.systemPrompt, v1.systemPrompt);
    }

    // Disable bot and confirm usage check returns 403
    await updateAdminBotConfig({
      botType: 'TRANSLATOR',
      enabled: false,
      actorId: superAdminId,
    });
    const disabledCheck = await checkAndRecordBotUsage({
      botType: 'TRANSLATOR',
      userId: aliceId,
      roomId: testRoomId,
    });
    assert.equal(disabledCheck.ok, false);
    if ('error' in disabledCheck) {
      assert.equal(disabledCheck.status, 403);
    }
  });

  it('lists and ends active LiveKit rooms via SDK client and prunes invalid push subscriptions', async () => {
    const endedRooms: string[] = [];
    const mockClient = {
      listRooms: async () => [
        {
          sid: 'RM_123',
          name: 'room_live_1',
          numParticipants: 3,
          numPublishers: 2,
          creationTime: BigInt(1700000000),
          activeRecording: false,
        } as any,
      ],
      deleteRoom: async (name: string) => {
        endedRooms.push(name);
      },
    };

    const lkList = await listActiveLiveKitRooms(mockClient);
    assert.equal(lkList.configured, true);
    assert.equal(lkList.rooms.length, 1);
    assert.equal(lkList.rooms[0].name, 'room_live_1');
    assert.equal(lkList.rooms[0].numParticipants, 3);

    const endRes = await endActiveLiveKitRoom('room_live_1', mockClient);
    assert.equal(endRes.ok, true);
    assert.deepEqual(endedRooms, ['room_live_1']);

    // Save 1 valid https subscription and 1 invalid http subscription
    await upsertPushSubscription(
      aliceId,
      {
        endpoint: 'https://fcm.googleapis.com/fcm/send/valid-endpoint-1',
        p256dh: 'valid-key-p256dh',
        auth: 'valid-auth-secret',
      },
      'Chrome/Test'
    );
    await upsertPushSubscription(
      bobId,
      {
        endpoint: 'http://insecure.invalid/sub',
        p256dh: 'key',
        auth: 'auth',
      },
      'OldBrowser'
    );

    const statsBefore = await getAdminPushStats();
    assert.equal(statsBefore.totalSubscriptions, 2);
    assert.equal(statsBefore.invalidSyntaxCount, 1);

    const pruneRes = await pruneInvalidPushSubscriptions();
    assert.equal(pruneRes.checkedCount, 2);
    assert.equal(pruneRes.removedCount, 1);

    const statsAfter = await getAdminPushStats();
    assert.equal(statsAfter.totalSubscriptions, 1);
    assert.equal(statsAfter.invalidSyntaxCount, 0);
  });
});
