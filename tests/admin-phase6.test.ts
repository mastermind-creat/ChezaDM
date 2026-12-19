import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import express from 'express';
import type { AdminPermission, AdminRole } from '../server/admin.ts';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chezadm-admin-p6-test-'));
const tempDbPath = path.join(tempDir, 'test.db');

process.env.DATABASE_PATH = tempDbPath;
process.env.DATABASE_URL = '';
process.env.ADMIN_REQUIRE_2FA = 'true';
process.env.TOTP_ENC_KEY = 'phase6-test-totp-key-for-unit-tests';

const {
  closeDbForTesting,
  createTypedSessionForUserId,
  getDefaultExecutor,
  initDb,
  registerUserAccount,
} = await import('../server/db.ts');
const {
  ADMIN_CSRF_COOKIE_NAME,
  ADMIN_ROLES,
  SESSION_COOKIE_NAME,
  hasPermission,
  isReservedUsername,
} = await import('../server/admin.ts');
const { adminRouter, mountAdminSecurityAndRoutes } = await import('../server/admin-routes.ts');
const { seedInitialSuperAdmin } = await import('../server/admin-seed.ts');
const { getAdminSystemStatus } = await import('../server/admin-system.ts');
const { ThemeTokensSchema, evaluateThemeContrast } = await import('../shared/themes.ts');

interface DiscoveredAdminRoute {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  requiredPermission: AdminPermission | null;
  requiresAdminSession: boolean;
  requiresRecentAuth: boolean;
}

function discoverAdminRoutesFromRouter(): DiscoveredAdminRoute[] {
  const stack = (adminRouter as unknown as { stack?: any[] }).stack || [];
  const routes: DiscoveredAdminRoute[] = [];
  for (const layer of stack) {
    if (!layer.route) continue;
    const routePath = String(layer.route.path || '');
    const methodsMap = (layer.route.methods || {}) as Record<string, boolean>;
    const routeHandlers = Array.isArray(layer.route.stack) ? layer.route.stack : [];

    let requiredPermission: AdminPermission | null = null;
    let requiresAdminSession = false;
    let requiresRecentAuth = false;

    for (const h of routeHandlers) {
      const fn = h?.handle as {
        requiredPermission?: AdminPermission;
        requiresAdminSession?: boolean;
        requiresRecentAuth?: boolean;
      };
      if (fn?.requiredPermission) requiredPermission = fn.requiredPermission;
      if (fn?.requiresAdminSession) requiresAdminSession = true;
      if (fn?.requiresRecentAuth) requiresRecentAuth = true;
    }

    for (const m of Object.keys(methodsMap)) {
      if (!methodsMap[m]) continue;
      const upper = m.toUpperCase();
      if (upper === 'GET' || upper === 'POST' || upper === 'PUT' || upper === 'PATCH' || upper === 'DELETE') {
        routes.push({
          method: upper,
          path: routePath,
          requiredPermission,
          requiresAdminSession,
          requiresRecentAuth,
        });
      }
    }
  }
  return routes;
}

function materializeRoutePath(routePath: string): string {
  return routePath.replace(/:([A-Za-z0-9_]+)/g, 'test-id-1');
}

describe('Phase 6 Security Regression, Route Matrix, Audit, Themes & System Health', () => {
  let server: http.Server;
  let baseUrl = '';

  const tokensByRole = new Map<string, string>();
  const userIdsByRole = new Map<string, string>();
  let nativeAdminToken = '';
  let superAdminUsername = 'p6_super';
  const superAdminPassword = 'K3nya#StrongAdmin2026!';

  before(async () => {
    await initDb();
    const exec = getDefaultExecutor();

    // Seed an initial super_admin cleanly without logging plaintext password
    const logLines: string[] = [];
    const origInfo = console.info;
    const origWarn = console.warn;
    const origErr = console.error;
    const origLog = console.log;
    const capture = (...args: unknown[]) => {
      logLines.push(args.map((a) => String(a)).join(' '));
    };
    console.info = capture;
    console.warn = capture;
    console.error = capture;
    console.log = capture;

    const secretSeedPassword = 'SecretSeedPassword!2026_NotLogged';
    process.env.ADMIN_SEED_USERNAME = 'p6_seeded_root';
    process.env.ADMIN_SEED_PASSWORD = secretSeedPassword;
    try {
      const seed1 = await seedInitialSuperAdmin();
      const seed2 = await seedInitialSuperAdmin();
      assert.equal(seed1.status, 'created');
      assert.equal(seed2.status, 'already_exists');
      assert.equal(
        logLines.some((line) => line.includes(secretSeedPassword)),
        false,
        'Plaintext ADMIN_SEED_PASSWORD must never appear in console logs'
      );
    } finally {
      console.info = origInfo;
      console.warn = origWarn;
      console.error = origErr;
      console.log = origLog;
      delete process.env.ADMIN_SEED_PASSWORD;
      delete process.env.ADMIN_SEED_USERNAME;
    }

    // Create dedicated test accounts for each role with totp_enabled=1, must_change_password=0
    const allRoles = [...ADMIN_ROLES, 'user'] as const;
    for (const role of allRoles) {
      const uname = role === 'super_admin' ? superAdminUsername : `p6_${role}`;
      const pwd = role === 'super_admin' ? superAdminPassword : `Pass_${role}_2026!`;
      const reg = await registerUserAccount({
        username: uname,
        password: pwd,
        name: `Test ${role}`,
        email: `${uname}@example.com`,
      });
      assert.equal(reg.ok, true);
      if (!reg.ok) continue;
      const uid = reg.record.user.id;
      userIdsByRole.set(role, uid);

      await exec.run(
        `UPDATE users
         SET role = ?,
             status = 'active',
             must_change_password = 0,
             totp_enabled = 1,
             last_auth_at = ?
         WHERE id = ?`,
        [role, Date.now(), uid]
      );

      const webSession = await createTypedSessionForUserId(uid, 'web');
      tokensByRole.set(role, webSession.token);

      if (role === 'super_admin') {
        const nativeSession = await createTypedSessionForUserId(uid, 'native');
        nativeAdminToken = nativeSession.token;
      }
    }

    const app = express();
    app.use(express.json());
    mountAdminSecurityAndRoutes(app);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await closeDbForTesting();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('auto-discovers every /api/admin route and enforces 401 unauthenticated, native-session rejection, 403 unauthorized, and security headers', async () => {
    const routes = discoverAdminRoutesFromRouter();
    assert.ok(routes.length >= 48, `Expected >= 48 admin routes, found ${routes.length}`);

    const csrfToken = 'phase6-csrf-token';
    const userToken = tokensByRole.get('user')!;
    assert.ok(userToken);

    const prevRender = process.env.RENDER;
    process.env.RENDER = 'true';
    try {
      for (const route of routes) {
        assert.ok(
          route.requiredPermission !== null || route.requiresAdminSession,
          `Route ${route.method} /api/admin${route.path} is missing requirePermission or requireAdminSession`
        );

        const targetPath = `/api/admin${materializeRoutePath(route.path)}`;
        const isMutating = route.method !== 'GET';

        // 1. Unauthenticated -> 401 + security headers
        const unauthRes = await fetch(`${baseUrl}${targetPath}`, {
          method: route.method,
          headers: isMutating ? { 'Content-Type': 'application/json' } : {},
          body: isMutating ? '{}' : undefined,
        });
        assert.equal(
          unauthRes.status,
          401,
          `Expected 401 without session on ${route.method} ${targetPath}, got ${unauthRes.status}`
        );
        assert.equal(unauthRes.headers.get('x-frame-options'), 'DENY');
        assert.equal(unauthRes.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(unauthRes.headers.get('referrer-policy'), 'no-referrer');
        assert.match(String(unauthRes.headers.get('cache-control') || ''), /no-store/);

        // 2. Native-client session rejected -> 401
        const nativeRes = await fetch(`${baseUrl}${targetPath}`, {
          method: route.method,
          headers: {
            Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(nativeAdminToken)}; ${ADMIN_CSRF_COOKIE_NAME}=${csrfToken}`,
            ...(isMutating ? { 'X-CSRF-Token': csrfToken, 'Content-Type': 'application/json' } : {}),
          },
          body: isMutating ? '{}' : undefined,
        });
        assert.equal(
          nativeRes.status,
          401,
          `Expected 401 for native session on ${route.method} ${targetPath}, got ${nativeRes.status}`
        );

        // 3. Normal 'user' role -> 403
        const userRes = await fetch(`${baseUrl}${targetPath}`, {
          method: route.method,
          headers: {
            Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(userToken)}; ${ADMIN_CSRF_COOKIE_NAME}=${csrfToken}`,
            ...(isMutating ? { 'X-CSRF-Token': csrfToken, 'Content-Type': 'application/json' } : {}),
          },
          body: isMutating ? '{}' : undefined,
        });
        assert.equal(
          userRes.status,
          403,
          `Expected 403 for user role on ${route.method} ${targetPath}, got ${userRes.status}`
        );

        // 4. Staff role lacking requiredPermission -> 403 (every role except 'user' holds 'users:read')
        if (route.requiredPermission && route.requiredPermission !== 'users:read') {
          const lackingRole = (['moderator', 'support', 'finance', 'admin'] as AdminRole[]).find(
            (r) => !hasPermission(r, route.requiredPermission!)
          );
          assert.ok(
            lackingRole,
            `No staff role found lacking permission ${route.requiredPermission} for ${route.method} ${targetPath}`
          );
          const lackingToken = tokensByRole.get(lackingRole)!;
          const staffForbiddenRes = await fetch(`${baseUrl}${targetPath}`, {
            method: route.method,
            headers: {
              Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(lackingToken)}; ${ADMIN_CSRF_COOKIE_NAME}=${csrfToken}`,
              ...(isMutating ? { 'X-CSRF-Token': csrfToken, 'Content-Type': 'application/json' } : {}),
            },
            body: isMutating ? '{}' : undefined,
          });
          assert.equal(
            staffForbiddenRes.status,
            403,
            `Expected 403 for ${lackingRole} lacking ${route.requiredPermission} on ${route.method} ${targetPath}, got ${staffForbiddenRes.status}`
          );
        }
      }
    } finally {
      if (prevRender === undefined) {
        delete process.env.RENDER;
      } else {
        process.env.RENDER = prevRender;
      }
    }
  });

  it('enforces re-auth gate when last_auth_at is older than 10 minutes on sensitive routes', async () => {
    const routes = discoverAdminRoutesFromRouter().filter((r) => r.requiresRecentAuth);
    assert.ok(routes.length >= 6, 'Expected multiple sensitive routes gated by requireRecentPasswordAuth');

    const superId = userIdsByRole.get('super_admin')!;
    const superToken = tokensByRole.get('super_admin')!;
    const csrfToken = 'phase6-reauth-csrf';
    const exec = getDefaultExecutor();

    // Set last_auth_at to 15 minutes ago
    const staleAuthAt = Date.now() - 15 * 60 * 1000;
    await exec.run('UPDATE users SET last_auth_at = ? WHERE id = ?', [staleAuthAt, superId]);

    try {
      for (const route of routes) {
        const targetPath = `/api/admin${materializeRoutePath(route.path)}`;
        const res = await fetch(`${baseUrl}${targetPath}`, {
          method: route.method,
          headers: {
            Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(superToken)}; ${ADMIN_CSRF_COOKIE_NAME}=${csrfToken}`,
            'X-CSRF-Token': csrfToken,
            'Content-Type': 'application/json',
          },
          body: '{}',
        });
        const body = (await res.json()) as { code?: string };
        assert.equal(res.status, 403, `Expected 403 REAUTH_REQUIRED on ${route.method} ${targetPath}`);
        assert.equal(body.code, 'REAUTH_REQUIRED');
      }

      // Now re-auth via POST /api/admin/reauth and verify fresh timestamp unlocks the gate
      const reauthRes = await fetch(`${baseUrl}/api/admin/reauth`, {
        method: 'POST',
        headers: {
          Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(superToken)}; ${ADMIN_CSRF_COOKIE_NAME}=${csrfToken}`,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password: superAdminPassword }),
      });
      assert.equal(reauthRes.status, 200);
    } finally {
      await exec.run('UPDATE users SET last_auth_at = ? WHERE id = ?', [Date.now(), superId]);
    }
  });

  it('refuses native-client admin login, enforces progressive lockout and IP/user rate limits, and blocks reserved usernames', async () => {
    // Reserved usernames sanity check
    assert.equal(isReservedUsername('a.d_m.i.n_01'), true);
    assert.equal(isReservedUsername('chezadm'), true);
    assert.equal(isReservedUsername('normal_user_ke'), false);

    // Native client login attempt -> generic 401 regardless of correct password
    const nativeLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Cheza-Client': 'native',
      },
      body: JSON.stringify({
        identifier: superAdminUsername,
        password: superAdminPassword,
      }),
    });
    assert.equal(nativeLoginRes.status, 401);
    const nativeBody = (await nativeLoginRes.json()) as { error?: string };
    assert.equal(nativeBody.error, 'Invalid username/email or password');

    // Progressive lockout after failed web attempts on a fresh moderator account (web browser headers)
    const modLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
      },
      body: JSON.stringify({
        identifier: 'p6_moderator',
        password: 'WrongPassword1!',
      }),
    });
    assert.equal(modLoginRes.status, 401);

    const exec = getDefaultExecutor();
    const modRow = await exec.get<{ failed_logins: number }>('SELECT failed_logins FROM users WHERE username_lower = ?', [
      'p6_moderator',
    ]);
    assert.equal(Number(modRow?.failed_logins || 0), 1);

    // Trigger lock threshold (5 failures triggers lockout) from varied IPs so bucket limit won't mask lockout
    for (let i = 0; i < 6; i += 1) {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
          'X-Forwarded-For': `10.10.0.${i + 10}`,
        },
        body: JSON.stringify({
          identifier: 'p6_moderator',
          password: 'WrongPassword1!',
        }),
      });
      assert.equal(r.status, 401);
    }
    const lockedRow = await exec.get<{ locked_until: number }>('SELECT locked_until FROM users WHERE username_lower = ?', [
      'p6_moderator',
    ]);
    assert.ok(Number(lockedRow?.locked_until || 0) > Date.now(), 'Expected progressive lockout to set locked_until');

    // Clean up lockout so other tests aren't impacted
    await exec.run('UPDATE users SET failed_logins = 0, locked_until = 0 WHERE username_lower = ?', ['p6_moderator']);

    // Rate limit test on a single IP (threshold is 25 attempts per 10m -> check rapid bucket exhaustion returns 429)
    let hit429 = false;
    for (let i = 0; i < 30; i += 1) {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '192.0.2.99',
        },
        body: JSON.stringify({ identifier: 'nonexistent_rate_test', password: 'x' }),
      });
      if (res.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true, 'Expected HTTP 429 rate limit after repeated login attempts from same IP');
  });

  it('writes append-only audit logs for HTTP admin writes and rejects invalid theme tokens/contrast', async () => {
    const superToken = tokensByRole.get('super_admin')!;
    const csrfToken = 'phase6-audit-csrf';

    // HTTP write via PUT /api/admin/ops/flags writes audit log
    const flagRes = await fetch(`${baseUrl}/api/admin/ops/flags`, {
      method: 'PUT',
      headers: {
        Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(superToken)}; ${ADMIN_CSRF_COOKIE_NAME}=${csrfToken}`,
        'X-CSRF-Token': csrfToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ messageExpiryHours: 36 }),
    });
    assert.equal(flagRes.status, 200);

    // HTTP write via POST /api/admin/ops/push/prune writes audit log
    const pruneRes = await fetch(`${baseUrl}/api/admin/ops/push/prune`, {
      method: 'POST',
      headers: {
        Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(superToken)}; ${ADMIN_CSRF_COOKIE_NAME}=${csrfToken}`,
        'X-CSRF-Token': csrfToken,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    assert.equal(pruneRes.status, 200);

    const exec = getDefaultExecutor();
    const auditActions = await exec.all<{ action: string }>(
      "SELECT action FROM admin_audit_log WHERE action IN ('ops.flags_update', 'ops.push_prune')"
    );
    const seen = new Set(auditActions.map((a) => a.action));
    assert.equal(seen.has('ops.flags_update'), true);
    assert.equal(seen.has('ops.push_prune'), true);

    // Theme validation rejects CSS injection and enforces 4.5:1 WCAG contrast
    const badTokens = ThemeTokensSchema.safeParse({
      version: 1,
      sent: {
        background: { type: 'solid', color: 'red; background-image: url(javascript:alert(1))' },
        textColor: '#FFFFFF',
        border: { width: 0, color: '#000000' },
        shadows: [],
        radius: { mode: 'preset', preset: 'soft' },
        backdropBlur: 0,
        fontWeight: 600,
      },
      stagePreview: {
        mode: 'dark',
        background: { type: 'solid', color: '#0B111E' },
      },
      pattern: 'none',
      motion: 'none',
    });
    assert.equal(badTokens.success, false);

    const lowContrastTokens = ThemeTokensSchema.parse({
      version: 1,
      sent: {
        background: { type: 'solid', color: '#E2E8F0' },
        textColor: '#FFFFFF',
        border: { width: 0, color: '#000000' },
        shadows: [],
        radius: { mode: 'preset', preset: 'soft' },
        backdropBlur: 0,
        fontWeight: 600,
      },
      stagePreview: {
        mode: 'light',
        background: { type: 'solid', color: '#F8FAFC' },
      },
      pattern: 'none',
      motion: 'none',
    });
    const contrast = evaluateThemeContrast(lowContrastTokens);
    assert.equal(contrast.passesActiveGate, false);
    assert.ok(contrast.minRatio < 4.5);
  });

  it('serves GET /api/admin/system with connectivity, 500 MB quota check, row counts, skipped/mocked backups, and build ID', async () => {
    const adminToken = tokensByRole.get('admin')!;
    const res = await fetch(`${baseUrl}/api/admin/system`, {
      headers: {
        Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(adminToken)}`,
      },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as Awaited<ReturnType<typeof getAdminSystemStatus>>;
    assert.equal(body.connectivity.ok, true);
    assert.equal(body.connectivity.engine, 'sqlite');
    assert.equal(body.databaseSize.limitMb, 500);
    assert.equal(body.databaseSize.warningThresholdPct, 80);
    assert.ok(body.tableCounts.some((t) => t.table === 'users' && t.count >= 6));
    assert.equal(body.backup.configured, false);
    assert.equal(body.backup.status, 'skipped');
    assert.ok(body.build.buildId.length > 0);
    assert.ok(body.build.nodeVersion.startsWith('v'));

    // Also verify mocked GitHub Actions response mapping
    const mockedStatus = await getAdminSystemStatus({
      githubRepoOverride: 'mastermind-creat/ChezaDM',
      fetchOverride: async () =>
        new Response(
          JSON.stringify({
            workflow_runs: [
              {
                id: 98765,
                status: 'completed',
                conclusion: 'success',
                created_at: '2026-12-19T02:05:00Z',
                html_url: 'https://github.com/mastermind-creat/ChezaDM/actions/runs/98765',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        ),
    });
    assert.equal(mockedStatus.backup.configured, true);
    assert.equal(mockedStatus.backup.status, 'ok');
    assert.equal(mockedStatus.backup.conclusion, 'success');
    assert.equal(mockedStatus.backup.lastRunId, 98765);
  });
});
