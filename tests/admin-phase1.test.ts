import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chezadm-admin-test-'));
const tempDbPath = path.join(tempDir, 'test.db');

process.env.DATABASE_PATH = tempDbPath;
process.env.DATABASE_URL = '';

const {
  closeDbForTesting,
  getDefaultExecutor,
  initDb,
  registerUserAccount,
  updateUserProfile,
} = await import('../server/db.ts');
const {
  ROLE_PERMISSIONS,
  computeProgressiveLockoutMs,
  decryptAdminTotpSecret,
  encryptAdminTotpSecret,
  hasPermission,
  isAdminRole,
  isReservedUsername,
  recordAuditLog,
  redactAuditPayload,
  validateAdminPasswordPolicy,
} = await import('../server/admin.ts');
const { seedInitialSuperAdmin } = await import('../server/admin-seed.ts');

describe('Phase 1 Admin Security', () => {
  before(async () => {
    await initDb();
  });

  after(async () => {
    await closeDbForTesting();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('blocks all reserved usernames and NFKC/separator/digit/leetspeak lookalikes', async () => {
    const blocked = [
      'chezadm',
      'ChezaDM',
      'cheza',
      'chezadmin',
      'admin',
      'administrator',
      'root',
      'support',
      'staff',
      'moderator',
      'system',
      'security',
      'billing',
      'api',
      'null',
      'undefined',
      'a.d.m.i.n',
      'admin_01',
      'root-99',
      'adm1n',
      'r00t',
      'supp0rt',
      'st4ff',
      'ｃｈｅｚａｄｍ',
      'ａｄｍｉｎ',
      'c_h_e_z_a_9',
    ];

    for (const candidate of blocked) {
      assert.equal(isReservedUsername(candidate), true, `Expected "${candidate}" to be reserved`);
    }

    const allowed = ['wambia_ke', 'kenya.chats', 'admirer', 'rosemary99', 'supporter_01'];
    for (const candidate of allowed) {
      assert.equal(isReservedUsername(candidate), false, `Expected "${candidate}" to be allowed`);
    }

    const res1 = await registerUserAccount({
      username: 'a.d_m.i.n99',
      password: 'UserPass123!',
      email: 'fake@example.com',
    });
    assert.equal(res1.ok, false);
    if (!res1.ok) {
      assert.equal(res1.code, 'INVALID_USERNAME');
    }

    const res2 = await registerUserAccount({
      username: 'wambia_ke',
      password: 'UserPass123!',
      email: 'wambia@example.com',
    });
    assert.equal(res2.ok, true);
    if (res2.ok) {
      const rename = await updateUserProfile(res2.record.user.id, { username: 'sup.p0rt_1' });
      assert.ok(rename && 'conflict' in rename);
    }
  });

  it('enforces admin password policy (12+ chars, no common passwords, no username)', () => {
    assert.equal(validateAdminPasswordPolicy('Short123!', 'superops').valid, false);
    assert.equal(validateAdminPasswordPolicy('password12345', 'superops').valid, false);
    assert.equal(validateAdminPasswordPolicy('MySuperOpsPass2026!', 'superops').valid, false);
    assert.equal(validateAdminPasswordPolicy('aaaaaaaaaaaaa', 'superops').valid, false);
    assert.equal(validateAdminPasswordPolicy('K3nya!M0untain#2026', 'superops').valid, true);
  });

  it('restricts admins:manage and settings:write exclusively to super_admin', () => {
    assert.equal(hasPermission('super_admin', 'admins:manage'), true);
    assert.equal(hasPermission('super_admin', 'settings:write'), true);

    for (const role of ['admin', 'moderator', 'support', 'finance', 'user'] as const) {
      assert.equal(hasPermission(role, 'admins:manage'), false, `${role} must not manage admins`);
      assert.equal(hasPermission(role, 'settings:write'), false, `${role} must not write settings`);
    }

    assert.equal(ROLE_PERMISSIONS.finance.includes('payments:refund'), true);
    assert.equal(ROLE_PERMISSIONS.moderator.includes('payments:refund'), false);
    assert.equal(isAdminRole('super_admin'), true);
    assert.equal(isAdminRole('user'), false);
  });

  it('computes progressive lockout durations for repeated failed logins', () => {
    assert.equal(computeProgressiveLockoutMs(1), 0);
    assert.equal(computeProgressiveLockoutMs(4), 0);
    assert.ok(computeProgressiveLockoutMs(5) >= 60_000);
    assert.ok(computeProgressiveLockoutMs(8) >= 300_000);
    assert.ok(computeProgressiveLockoutMs(12) >= 1_800_000);
  });

  it('redacts secrets and masks PII in append-only audit logs', async () => {
    const sample = redactAuditPayload({
      username: 'mod_user',
      email: 'alice@example.com',
      phone: '+254712345678',
      password: 'SecretValue1234',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      tempPassword: 'TempValue1234!',
    }) as Record<string, unknown>;

    assert.equal(sample.email, 'a***@example.com');
    assert.equal(sample.phone, '***5678');
    assert.equal(sample.password, '[redacted]');
    assert.equal(sample.totpSecret, '[redacted]');
    assert.equal(sample.tempPassword, '[redacted]');

    const auditId = await recordAuditLog({
      actorId: 'ADMIN1',
      actorUsername: 'chezadm',
      action: 'test.redaction',
      targetType: 'user',
      targetId: 'USER1',
      after: { email: 'alice@example.com', password: 'do-not-store-password' },
    });

    const exec = getDefaultExecutor();
    const row = await exec.get<{ after_json: string }>(
      'SELECT after_json FROM admin_audit_log WHERE id = ?',
      [auditId]
    );
    assert.ok(row);
    assert.equal(row.after_json.includes('do-not-store-password'), false);
    assert.equal(row.after_json.includes('[redacted]'), true);
    assert.equal(row.after_json.includes('a***@example.com'), true);
  });

  it('encrypts and decrypts admin TOTP secrets using TOTP_ENC_KEY', () => {
    process.env.TOTP_ENC_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const raw = 'JBSWY3DPEHPK3PXP';
    const encrypted = encryptAdminTotpSecret(raw);
    assert.equal(encrypted.startsWith('totp1:'), true);
    assert.equal(encrypted.includes(raw), false);
    assert.equal(decryptAdminTotpSecret(encrypted), raw);
  });

  it('seeds initial super_admin idempotently without promoting normal users unless configured', async () => {
    const exec = getDefaultExecutor();
    await exec.run("DELETE FROM users WHERE role = 'super_admin'");

    // Missing password -> skip
    delete process.env.ADMIN_SEED_USERNAME;
    delete process.env.ADMIN_SEED_PASSWORD;
    const skipped = await seedInitialSuperAdmin();
    assert.equal(skipped.status, 'skipped');

    // Create a normal user matching ADMIN_SEED_USERNAME without promote flag -> refuse
    const normalRes = await registerUserAccount({
      username: 'ops_leader',
      password: 'NormalUser123!',
      email: 'ops@example.com',
    });
    assert.equal(normalRes.ok, true);

    process.env.ADMIN_SEED_USERNAME = 'ops_leader';
    process.env.ADMIN_SEED_PASSWORD = 'SeedPassword!2026';
    delete process.env.ADMIN_SEED_PROMOTE_EXISTING;

    const refused = await seedInitialSuperAdmin();
    assert.equal(refused.status, 'refused_existing');

    // Seed default chezadm -> creates super_admin with must_change_password = 1 and scrypt hash
    process.env.ADMIN_SEED_USERNAME = 'chezadm';
    process.env.ADMIN_SEED_PASSWORD = 'SeedPassword!2026';
    const created = await seedInitialSuperAdmin();
    assert.equal(created.status, 'created');

    const seededRow = await exec.get<{
      role: string;
      status: string;
      must_change_password: number;
      password_hash: string;
    }>('SELECT role, status, must_change_password, password_hash FROM users WHERE username_lower = ?', [
      'chezadm',
    ]);
    assert.ok(seededRow);
    assert.equal(seededRow.role, 'super_admin');
    assert.equal(seededRow.status, 'active');
    assert.equal(seededRow.must_change_password, 1);
    assert.equal(seededRow.password_hash.startsWith('scrypt:'), true);
    assert.equal(seededRow.password_hash.includes('SeedPassword!2026'), false);

    // Second run is idempotent
    const second = await seedInitialSuperAdmin();
    assert.equal(second.status, 'already_exists');
  });
});
