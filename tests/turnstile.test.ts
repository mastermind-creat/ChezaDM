import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractTurnstileToken,
  getTurnstilePublicConfig,
  isTurnstileEnabled,
  verifyTurnstileToken,
} from '../server/turnstile.ts';

function withEnv(
  vars: Record<string, string | undefined>,
  fn: () => Promise<void> | void
): Promise<void> {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    prev[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = vars[key];
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const key of Object.keys(vars)) {
        if (prev[key] === undefined) delete process.env[key];
        else process.env[key] = prev[key];
      }
    });
}

test('Turnstile stays disabled when env vars are unset and never leaks secret key', async () => {
  await withEnv(
    {
      TURNSTILE_SITE_KEY: undefined,
      TURNSTILE_SECRET_KEY: undefined,
      TURNSTILE_ENABLED: undefined,
    },
    async () => {
      assert.equal(isTurnstileEnabled(), false);
      assert.deepEqual(getTurnstilePublicConfig(), { enabled: false, siteKey: null });
      const res = await verifyTurnstileToken({ token: '', expectedAction: 'login' });
      assert.equal(res.ok, true);
      assert.equal(res.skipped, true);
    }
  );
});

test('Turnstile respects TURNSTILE_ENABLED=false kill-switch', async () => {
  await withEnv(
    {
      TURNSTILE_SITE_KEY: 'site-123',
      TURNSTILE_SECRET_KEY: 'secret-456',
      TURNSTILE_ENABLED: 'false',
    },
    async () => {
      assert.equal(isTurnstileEnabled(), false);
      assert.deepEqual(getTurnstilePublicConfig(), { enabled: false, siteKey: null });
    }
  );
});

test('getTurnstilePublicConfig exposes only siteKey when enabled', async () => {
  await withEnv(
    {
      TURNSTILE_SITE_KEY: 'pub-site-key',
      TURNSTILE_SECRET_KEY: 'top-secret-never-expose',
      TURNSTILE_ENABLED: 'true',
    },
    async () => {
      const cfg = getTurnstilePublicConfig();
      assert.deepEqual(cfg, { enabled: true, siteKey: 'pub-site-key' });
      assert.equal(JSON.stringify(cfg).includes('top-secret'), false);
    }
  );
});

test('verifyTurnstileToken rejects missing and oversized tokens when enabled', async () => {
  await withEnv(
    {
      TURNSTILE_SITE_KEY: 'site-123',
      TURNSTILE_SECRET_KEY: 'secret-456',
      TURNSTILE_ENABLED: 'true',
    },
    async () => {
      const missing = await verifyTurnstileToken({ token: '   ', expectedAction: 'login' });
      assert.equal(missing.ok, false);
      assert.equal(missing.status, 400);
      assert.equal(missing.code, 'TURNSTILE_MISSING');

      const oversized = await verifyTurnstileToken({
        token: 'a'.repeat(2049),
        expectedAction: 'register',
      });
      assert.equal(oversized.ok, false);
      assert.equal(oversized.status, 400);
      assert.equal(oversized.code, 'TURNSTILE_MISSING');
    }
  );
});

test('verifyTurnstileToken validates success, rejects action mismatch, and fails closed on network error', async () => {
  await withEnv(
    {
      TURNSTILE_SITE_KEY: 'site-123',
      TURNSTILE_SECRET_KEY: 'secret-456',
      TURNSTILE_ENABLED: 'true',
    },
    async () => {
      // Valid token with matching action
      const okRes = await verifyTurnstileToken({
        token: 'valid-token',
        remoteIp: '203.0.113.10',
        expectedAction: 'login',
        fetchImpl: async (_url, init) => {
          const body = String(init?.body || '');
          assert.ok(body.includes('secret=secret-456'));
          assert.ok(body.includes('response=valid-token'));
          assert.ok(body.includes('remoteip=203.0.113.10'));
          return new Response(JSON.stringify({ success: true, action: 'login' }), { status: 200 });
        },
      });
      assert.equal(okRes.ok, true);

      // Action mismatch must fail closed
      const mismatch = await verifyTurnstileToken({
        token: 'valid-for-guest',
        expectedAction: 'login',
        fetchImpl: async () =>
          new Response(JSON.stringify({ success: true, action: 'guest' }), { status: 200 }),
      });
      assert.equal(mismatch.ok, false);
      assert.equal(mismatch.status, 403);
      assert.equal(mismatch.code, 'TURNSTILE_ACTION_MISMATCH');

      // Cloudflare returns success: false
      const invalid = await verifyTurnstileToken({
        token: 'bad-token',
        expectedAction: 'login',
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }),
            { status: 200 }
          ),
      });
      assert.equal(invalid.ok, false);
      assert.equal(invalid.status, 403);
      assert.equal(invalid.code, 'TURNSTILE_INVALID');

      // Upstream network error must fail closed (never allow bypass)
      const down = await verifyTurnstileToken({
        token: 'any-token',
        expectedAction: 'register',
        fetchImpl: async () => {
          throw new Error('network down');
        },
      });
      assert.equal(down.ok, false);
      assert.equal(down.status, 503);
      assert.equal(down.code, 'TURNSTILE_UNAVAILABLE');
    }
  );
});

test('extractTurnstileToken supports both turnstileToken and cf-turnstile-response', () => {
  assert.equal(extractTurnstileToken({ turnstileToken: '  tok-a ' }), 'tok-a');
  assert.equal(extractTurnstileToken({ 'cf-turnstile-response': 'tok-b' }), 'tok-b');
  assert.equal(extractTurnstileToken({ turnstileToken: 123 }), '');
  assert.equal(extractTurnstileToken(null), '');
});
