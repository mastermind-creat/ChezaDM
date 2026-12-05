import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const repoRoot = fileURLToPath(new URL('../', import.meta.url));

// ---------------------------------------------------------------------------
// Validate NEON_POOLED_URL from env — never read a file, never touch Render.
// ---------------------------------------------------------------------------
const rawPooledUrl = process.env.NEON_POOLED_URL;
if (!rawPooledUrl) {
  console.error('NEON_POOLED_URL is not set. Export it in your shell before running this script.');
  process.exit(1);
}

function validatePooledNeon(url) {
  try {
    const { hostname } = new URL(url);
    const h = hostname.toLowerCase();
    return h.endsWith('.neon.tech') && h.split('.')[0].endsWith('-pooler');
  } catch {
    return false;
  }
}

if (!validatePooledNeon(rawPooledUrl)) {
  console.error(
    'NEON_POOLED_URL must point to a Neon pooled endpoint ' +
    '(hostname must contain "-pooler" and end in ".neon.tech"). Refusing to proceed.',
  );
  process.exit(1);
}

// Normalize: sslmode=verify-full, strip channel_binding.
function normalizeNeonUrl(raw) {
  const u = new URL(raw);
  u.searchParams.set('sslmode', 'verify-full');
  u.searchParams.delete('channel_binding');
  return u.toString();
}

const pooledUrl = normalizeNeonUrl(rawPooledUrl);

function safeMessage(error, connectionString) {
  let message = String(error?.message ?? 'Unknown error');
  try {
    const url = new URL(connectionString);
    for (const secret of [
      connectionString,
      url.hostname,
      decodeURIComponent(url.username),
      decodeURIComponent(url.password),
      decodeURIComponent(url.pathname.slice(1)),
    ].filter(Boolean)) {
      message = message.replaceAll(secret, '[redacted]');
    }
  } catch {
    return 'Connection details suppressed.';
  }
  return message;
}

// ---------------------------------------------------------------------------
// Direct pool probe — confirms connectivity before starting the app server.
// ---------------------------------------------------------------------------
const probePool = new Pool({
  connectionString: pooledUrl,
  ssl: { rejectUnauthorized: true },
  max: 1,
  connectionTimeoutMillis: 30000,
});
let warmClient;
try {
  warmClient = await probePool.connect();
  await warmClient.query('SELECT 1');
  console.log('Pooled Neon connectivity: PASS.');
} catch (error) {
  console.error(`Pooled Neon connectivity failed: ${safeMessage(error, pooledUrl)}`);
  await probePool.end();
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function availablePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      if (!address || typeof address === 'string') {
        probe.close();
        reject(new Error('Could not allocate a local test port.'));
        return;
      }
      probe.close((err) => (err ? reject(err) : resolve(address.port)));
    });
  });
}

const port = await availablePort();

// Start the app as a child process, injecting the normalized pooled URL as DATABASE_URL.
// NEON_POOLED_URL is NOT forwarded — only DATABASE_URL reaches the app.
const server = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
  cwd: repoRoot,
  env: {
    ...process.env,
    DATABASE_URL: pooledUrl,
    NEON_POOLED_URL: undefined, // explicitly excluded from child env
    NODE_ENV: 'production',
    PORT: String(port),
  },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverOutput = '';
server.stdout.setEncoding('utf8').on('data', (chunk) => { serverOutput += chunk; });
server.stderr.setEncoding('utf8').on('data', (chunk) => { serverOutput += chunk; });

let token = '';
let userId = '';
let roomId = '';
let pushEndpoint = '';
let mainError = null;
const baseUrl = `http://127.0.0.1:${port}`;

async function request(method, route, { body, authToken } = {}) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let data;
  try { data = await response.json(); } catch { data = null; }
  return { status: response.status, data };
}

function expectStatus(result, status, label) {
  if (result.status !== status) {
    throw new Error(`${label} failed with HTTP ${result.status}.`);
  }
}

try {
  // Wait for the app to become ready (up to 90 s).
  const readyUntil = Date.now() + 90000;
  let ready = false;
  while (Date.now() < readyUntil && server.exitCode === null) {
    try {
      const response = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(2000) });
      if (response.ok) { ready = true; break; }
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  if (!ready) {
    throw new Error(
      `Local app did not become ready within 90 s. ` +
      `Server output (redacted): ${safeMessage(new Error(serverOutput), pooledUrl)}`,
    );
  }
  console.log('health: PASS.');

  // DB health
  const databaseHealth = await request('GET', '/api/health/db');
  expectStatus(databaseHealth, 200, 'health/db');
  if (databaseHealth.data?.ok !== true) {
    throw new Error('Database health response did not confirm a healthy database.');
  }
  console.log('health/db: PASS.');

  // Register + login
  const username = `migrtest_${randomBytes(5).toString('hex')}`;
  const password = randomBytes(32).toString('base64url');
  const register = await request('POST', '/api/auth/register', {
    body: { username, password, name: 'Migration dry-run test' },
  });
  expectStatus(register, 201, 'register');
  token = register.data?.token || '';
  userId = register.data?.user?.id || '';
  if (!token || !userId) throw new Error('Registration returned an incomplete result.');

  const login = await request('POST', '/api/auth/login', { body: { username, password } });
  expectStatus(login, 200, 'login');
  token = login.data?.token || '';
  if (!token || login.data?.user?.id !== userId) {
    throw new Error('Login did not return the registered account.');
  }
  console.log('login: PASS.');

  // Room history
  const roomList = await request('GET', '/api/rooms', { authToken: token });
  expectStatus(roomList, 200, 'load room history');
  if (!Array.isArray(roomList.data?.rooms)) {
    throw new Error('Room history response did not contain a rooms array.');
  }
  console.log('history: PASS.');

  // Create room + send message
  const createRoom = await request('POST', '/api/rooms', {
    authToken: token,
    body: { type: 'GROUP', name: `Migration dry run ${randomBytes(3).toString('hex')}` },
  });
  expectStatus(createRoom, 201, 'create room');
  roomId = createRoom.data?.room?.id || '';
  if (!roomId) throw new Error('Room creation returned no room ID.');

  const messageBody = `Migration dry-run message ${randomUUID()}`;
  const sendMessage = await request(
    'POST',
    `/api/rooms/${encodeURIComponent(roomId)}/messages`,
    { authToken: token, body: { content: messageBody, messageType: 'TEXT' } },
  );
  expectStatus(sendMessage, 201, 'send message');

  const history = await request('GET', `/api/rooms/${encodeURIComponent(roomId)}`, { authToken: token });
  expectStatus(history, 200, 'load room message history');
  if (!history.data?.messages?.some((m) => m.content === messageBody)) {
    throw new Error('Sent message was not present in the loaded room history.');
  }
  console.log('send message: PASS.');

  // Push subscription
  pushEndpoint = `https://push.example.invalid/migration-${randomUUID()}`;
  const subscribe = await request('POST', '/api/push/subscribe', {
    authToken: token,
    body: {
      endpoint: pushEndpoint,
      keys: { p256dh: randomBytes(32).toString('base64url'), auth: randomBytes(16).toString('base64url') },
    },
  });
  expectStatus(subscribe, 201, 'push subscription');
  console.log('push subscription: PASS.');

  // Call log
  const calls = await request('GET', '/api/calls', { authToken: token });
  expectStatus(calls, 200, 'call log');
  if (!Array.isArray(calls.data?.calls)) {
    throw new Error('Call log response did not contain a calls array.');
  }
  console.log('call log: PASS.');
} catch (error) {
  mainError = error;
} finally {
  // Cleanup: remove all temporary records regardless of test outcome.
  if (pushEndpoint && token) {
    try {
      const r = await request('DELETE', '/api/push/subscribe', { authToken: token, body: { endpoint: pushEndpoint } });
      expectStatus(r, 200, 'remove push subscription');
    } catch (e) {
      console.error(`Push-subscription cleanup failed: ${e.message}`);
      mainError ||= e;
    }
  }
  if (roomId && token) {
    try {
      const r = await request('DELETE', `/api/rooms/${encodeURIComponent(roomId)}`, { authToken: token });
      expectStatus(r, 200, 'remove temporary room');
    } catch (e) {
      console.error(`Room cleanup failed: ${e.message}`);
      mainError ||= e;
    }
  }
  if (token) {
    try {
      const r = await request('POST', '/api/auth/logout', { authToken: token });
      expectStatus(r, 200, 'logout');
    } catch (e) {
      console.error(`Session cleanup failed: ${e.message}`);
      mainError ||= e;
    }
  }
  if (userId) {
    const cleanupPool = new Pool({
      connectionString: pooledUrl,
      ssl: { rejectUnauthorized: true },
      max: 1,
      connectionTimeoutMillis: 10000,
    });
    try {
      const result = await cleanupPool.query('DELETE FROM public.users WHERE id = $1', [userId]);
      if (result.rowCount !== 1) throw new Error('Temporary account cleanup did not remove exactly one row.');
      console.log('Temporary records cleaned up: PASS.');
    } catch (e) {
      console.error(`Account cleanup failed: ${safeMessage(e, pooledUrl)}`);
      mainError ||= e;
    } finally {
      await cleanupPool.end();
    }
  }
  if (server.exitCode === null) server.kill();
  if (warmClient) warmClient.release();
  await probePool.end();
}

if (mainError) {
  console.error(`Smoke test FAILED: ${mainError.message}`);
  process.exit(1);
}

console.log('All smoke checks PASSED.');
