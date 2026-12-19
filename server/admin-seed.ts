import crypto from 'node:crypto';
import {
  generateUniqueUserId,
  getDefaultExecutor,
  hashPassword,
  initDb,
  normalizeUsername,
  withTransaction,
} from './db.ts';
import { recordAuditLog } from './admin.ts';
import { LATEST_CHANGELOG_ID } from '../changelog.ts';

export interface AdminSeedResult {
  status: 'already_exists' | 'skipped' | 'refused_existing' | 'promoted' | 'created';
  username?: string;
}

export async function seedInitialSuperAdmin(): Promise<AdminSeedResult> {
  await initDb();
  const exec = getDefaultExecutor();

  const existingSuper = await exec.get<{ id: string }>(
    "SELECT id FROM users WHERE role = 'super_admin' LIMIT 1"
  );
  if (existingSuper) {
    return { status: 'already_exists' };
  }

  const rawUsername = (
    process.env.ADMIN_SEED_USERNAME === undefined ? 'chezadm' : process.env.ADMIN_SEED_USERNAME
  ).trim();
  const password = process.env.ADMIN_SEED_PASSWORD ?? '';

  if (!rawUsername || !password) {
    console.warn(
      '[admin-seed] Skipped initial super_admin seed: ADMIN_SEED_USERNAME or ADMIN_SEED_PASSWORD is missing.'
    );
    return { status: 'skipped' };
  }

  const normalized = normalizeUsername(rawUsername);
  if (!normalized) {
    console.warn('[admin-seed] Skipped initial super_admin seed: ADMIN_SEED_USERNAME format is invalid.');
    return { status: 'skipped' };
  }

  const promoteExisting = (process.env.ADMIN_SEED_PROMOTE_EXISTING ?? '').trim().toLowerCase() === 'true';

  const result = await withTransaction(async (tx): Promise<AdminSeedResult> => {
    const existingSuperInTx = await tx.get<{ id: string }>(
      "SELECT id FROM users WHERE role = 'super_admin' LIMIT 1"
    );
    if (existingSuperInTx) {
      return { status: 'already_exists' };
    }

    const existingUser = await tx.get<{ id: string; role: string }>(
      'SELECT id, role FROM users WHERE username_lower = ?',
      [normalized.lower]
    );

    const now = Date.now();
    const passwordHash = hashPassword(password);

    if (existingUser) {
      if (existingUser.role === 'super_admin') {
        return { status: 'already_exists', username: normalized.display };
      }
      if (!promoteExisting) {
        console.error(
          `[admin-seed] Refused to promote existing user "${normalized.display}" because ADMIN_SEED_PROMOTE_EXISTING is not true.`
        );
        return { status: 'refused_existing', username: normalized.display };
      }

      await tx.run(
        `UPDATE users
         SET role = 'super_admin',
             status = 'active',
             must_change_password = 1,
             password_hash = ?,
             is_anonymous = 0,
             updated_at = ?
         WHERE id = ?`,
        [passwordHash, now, existingUser.id]
      );
      return { status: 'promoted', username: normalized.display };
    }

    const userId = await generateUniqueUserId(tx);
    const placeholderTokenHash = `seed_${userId}_${crypto.randomBytes(6).toString('hex')}`;
    const avatarUrl = `/api/avatars/dicebear/${encodeURIComponent(normalized.lower)}.svg`;

    await tx.run(
      `INSERT INTO users (
         id, name, username, username_lower, email, phone, location, bio, vibe,
         password_hash, is_anonymous, avatar_url, theme, chat_bg, seen_changelog_id,
         token_hash, role, status, must_change_password, created_at, updated_at
       ) VALUES (?, ?, ?, ?, '', '', '', '', '', ?, 0, ?, 'dark', '', ?, ?, 'super_admin', 'active', 1, ?, ?)`,
      [
        userId,
        'ChezaDM Admin',
        normalized.display,
        normalized.lower,
        passwordHash,
        avatarUrl,
        LATEST_CHANGELOG_ID,
        placeholderTokenHash,
        now,
        now,
      ]
    );

    return { status: 'created', username: normalized.display };
  });

  if (result.status === 'created' || result.status === 'promoted') {
    await recordAuditLog({
      actorId: 'system',
      actorUsername: 'system',
      action: result.status === 'created' ? 'system.seed_super_admin' : 'system.promote_super_admin',
      targetType: 'user',
      targetId: result.username || normalized.display,
      after: { username: result.username || normalized.display, role: 'super_admin', mustChangePassword: true },
    }).catch(() => {});
    console.info(`[admin-seed] Initial super_admin "${result.username}" (${result.status}).`);
  }

  return result;
}
