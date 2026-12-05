import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const pooledUrl = process.env.NEON_POOLED_URL;

function isPooledNeon(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.endsWith('.neon.tech') && host.split('.')[0].endsWith('-pooler');
  } catch {
    return false;
  }
}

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

if (!pooledUrl || !isPooledNeon(pooledUrl)) {
  console.error('NEON_POOLED_URL must be set to the pooled Neon endpoint.');
  process.exit(1);
}

const ignored = spawnSync('git', ['check-ignore', '-q', '.env.local'], {
  cwd: repoRoot,
  windowsHide: true,
});
const envFile = path.join(repoRoot, '.env.local');
if (ignored.status !== 0) {
  console.error('Refusing to write the pooled database URL because .env.local is not gitignored.');
  process.exit(1);
}
if (existsSync(envFile)) {
  const contents = readFileSync(envFile, 'utf8');
  const storedUrl = contents.match(/^DATABASE_URL=(.*)$/m)?.[1];
  if (storedUrl !== pooledUrl) {
    console.error('Refusing to overwrite an existing .env.local with a different database URL.');
    process.exit(1);
  }
} else {
  writeFileSync(envFile, `DATABASE_URL=${pooledUrl}\n`, {
    encoding: 'utf8',
    flag: 'wx',
    mode: 0o600,
  });
}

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
  process.exitCode = 1;
  await probePool.end();
}
if (process.exitCode) {
  process.exit(process.exitCode);
}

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
      probe.close((error) => error ? reject(error) : resolve(address.port));
    });
  });
}

const port = await availablePort();
const server = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
  cwd: repoRoot,
  env: {
    ...process.env,
    DATABASE_URL: pooledUrl,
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
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { status: response.status, data };
}

function expectStatus(result, status, label) {
  if (result.status !== status) {
    throw new Error(`${label} failed with HTTP ${result.status}.`);
  }
}

try {
  const readyUntil = Date.now() + 90000;
  let ready = false;
  while (Date.now() < readyUntil && server.exitCode === null) {
    try {
      const response = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(2000) });
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  if (!ready) {
    throw new Error(`Local app did not become ready. ${safeMessage(new Error(serverOutput), pooledUrl)}`);
  }
  console.log('Local app connected to Neon: PASS.');

  const databaseHealth = await request('GET', '/api/health/db');
  expectStatus(databaseHealth, 200, 'Database health');
  if (databaseHealth.data?.ok !== true) {
    throw new Error('Database health response did not confirm a healthy database.');
  }
  console.log('Database health: PASS.');

  const username = `migrtest_${randomBytes(5).toString('hex')}`;
  const password = randomBytes(32).toString('base64url');
  const register = await request('POST', '/api/auth/register', {
    body: { username, password, name: 'Migration dry-run test' },
  });
  expectStatus(register, 201, 'Temporary account registration');
  token = register.data?.token || '';
  userId = register.data?.user?.id || '';
  if (!token || !userId) {
    throw new Error('Temporary account registration returned an incomplete result.');
  }

  const login = await request('POST', '/api/auth/login', { body: { username, password } });
  expectStatus(login, 200, 'Login');
  token = login.data?.token || '';
  if (!token || login.data?.user?.id !== userId) {
    throw new Error('Login did not return the registered account.');
  }
  console.log('Account registration and login: PASS.');

  const roomList = await request('GET', '/api/rooms', { authToken: token });
  expectStatus(roomList, 200, 'Load room history');
  if (!Array.isArray(roomList.data?.rooms)) {
    throw new Error('Room history response did not contain a rooms array.');
  }

  const createRoom = await request('POST', '/api/rooms', {
    authToken: token,
    body: { type: 'GROUP', name: `Migration dry run ${randomBytes(3).toString('hex')}` },
  });
  expectStatus(createRoom, 201, 'Create temporary room');
  roomId = createRoom.data?.room?.id || '';
  if (!roomId) {
    throw new Error('Temporary room creation returned no room ID.');
  }

  const messageBody = `Migration dry-run message ${randomUUID()}`;
  const sendMessage = await request('POST', `/api/rooms/${encodeURIComponent(roomId)}/messages`, {
    authToken: token,
    body: { content: messageBody, messageType: 'TEXT' },
  });
  expectStatus(sendMessage, 201, 'Send message');
  const history = await request('GET', `/api/rooms/${encodeURIComponent(roomId)}`, { authToken: token });
  expectStatus(history, 200, 'Load room message history');
  if (!history.data?.messages?.some((message) => message.content === messageBody)) {
    throw new Error('Sent message was not present in the loaded room history.');
  }
  console.log('Load history and send message: PASS.');

  const resource = await request('POST', `/api/rooms/${encodeURIComponent(roomId)}/resources`, {
    authToken: token,
    body: {
      title: 'Migration test metadata',
      url: `https://example.com/migration-${randomUUID()}`,
      note: 'Temporary migration smoke test',
      category: 'link',
    },
  });
  expectStatus(resource, 201, 'Upload resource metadata');
  console.log('Upload resource metadata: PASS.');

  pushEndpoint = `https://push.example.invalid/migration-${randomUUID()}`;
  const subscribe = await request('POST', '/api/push/subscribe', {
    authToken: token,
    body: {
      endpoint: pushEndpoint,
      keys: { p256dh: randomBytes(32).toString('base64url'), auth: randomBytes(16).toString('base64url') },
    },
  });
  expectStatus(subscribe, 201, 'Push subscription');

  const calls = await request('GET', '/api/calls', { authToken: token });
  expectStatus(calls, 200, 'Load call log');
  if (!Array.isArray(calls.data?.calls)) {
    throw new Error('Call log response did not contain a calls array.');
  }
  console.log('Push subscription and call log: PASS.');
} catch (error) {
  mainError = error;
} finally {
  if (pushEndpoint && token) {
    try {
      const unsubscribe = await request('DELETE', '/api/push/subscribe', {
        authToken: token,
        body: { endpoint: pushEndpoint },
      });
      expectStatus(unsubscribe, 200, 'Remove temporary push subscription');
    } catch (error) {
      console.error(`Temporary push-subscription cleanup failed: ${error.message}`);
      mainError ||= error;
    }
  }
  if (roomId && token) {
    try {
      const deleteRoom = await request('DELETE', `/api/rooms/${encodeURIComponent(roomId)}`, {
        authToken: token,
      });
      expectStatus(deleteRoom, 200, 'Remove temporary room');
    } catch (error) {
      console.error(`Temporary room cleanup failed: ${error.message}`);
      mainError ||= error;
    }
  }
  if (token) {
    try {
      const logout = await request('POST', '/api/auth/logout', { authToken: token });
      expectStatus(logout, 200, 'Logout');
    } catch (error) {
      console.error(`Temporary session cleanup failed: ${error.message}`);
      mainError ||= error;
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
      if (result.rowCount !== 1) {
        throw new Error('Temporary account cleanup did not remove exactly one account.');
      }
      console.log('Temporary app test records cleaned up: PASS.');
    } catch (error) {
      console.error(`Temporary account cleanup failed: ${safeMessage(error, pooledUrl)}`);
      mainError ||= error;
    } finally {
      await cleanupPool.end();
    }
  }
  if (server.exitCode === null) {
    server.kill();
  }
  if (warmClient) {
    warmClient.release();
  }
  await probePool.end();
}

if (mainError) {
  console.error(`App smoke test failed: ${mainError.message}`);
  process.exit(1);
}
