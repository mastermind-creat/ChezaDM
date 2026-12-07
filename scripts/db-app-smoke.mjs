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
let otherToken = '';
let otherUserId = '';
let strangerToken = '';
let strangerUserId = '';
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

async function rawRequest(method, route, { body, headers = {} } = {}) {
  const response = await fetch(`${baseUrl}${route}`, { method, headers, body });
  return { status: response.status, data: await response.arrayBuffer() };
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

  const otherUsername = `migrtest_${randomBytes(5).toString('hex')}`;
  const otherRegister = await request('POST', '/api/auth/register', {
    body: { username: otherUsername, password, name: 'View-once recipient test' },
  });
  expectStatus(otherRegister, 201, 'register view-once recipient');
  otherToken = otherRegister.data?.token || '';
  otherUserId = otherRegister.data?.user?.id || '';
  if (!otherToken || !otherUserId) throw new Error('Recipient registration returned incomplete data.');
  const joinRoom = await request('POST', `/api/rooms/${encodeURIComponent(roomId)}/join`, {
    authToken: otherToken,
  });
  expectStatus(joinRoom, 200, 'join view-once test room');

  const strangerUsername = `migrtest_${randomBytes(5).toString('hex')}`;
  const strangerRegister = await request('POST', '/api/auth/register', {
    body: { username: strangerUsername, password, name: 'Moments privacy test' },
  });
  expectStatus(strangerRegister, 201, 'register Moments privacy test');
  strangerToken = strangerRegister.data?.token || '';
  strangerUserId = strangerRegister.data?.user?.id || '';
  if (!strangerToken || !strangerUserId) throw new Error('Privacy test registration returned incomplete data.');

  const friendRequest = await request('POST', '/api/friends/requests', {
    authToken: token,
    body: { username: otherUsername },
  });
  expectStatus(friendRequest, 201, 'send Moments friend request');
  const incomingFriends = await request('GET', '/api/friends', { authToken: otherToken });
  const incomingMomentFriend = incomingFriends.data?.incomingRequests?.find((item) => item.id === userId);
  if (!incomingMomentFriend) throw new Error('Moments friend request was not visible to its recipient.');
  const acceptFriend = await request(
    'POST',
    `/api/friends/requests/${encodeURIComponent(userId)}/respond`,
    { authToken: otherToken, body: { action: 'accept' } },
  );
  expectStatus(acceptFriend, 200, 'accept Moments friend request');
  const secondFriendRequest = await request('POST', '/api/friends/requests', {
    authToken: token,
    body: { username: strangerUsername },
  });
  expectStatus(secondFriendRequest, 201, 'send secondary Moments friend request');
  const secondIncomingFriends = await request('GET', '/api/friends', { authToken: strangerToken });
  if (!secondIncomingFriends.data?.incomingRequests?.some((item) => item.id === userId)) {
    throw new Error('Second Moments friend request was not visible to its recipient.');
  }
  const acceptSecondFriend = await request(
    'POST',
    `/api/friends/requests/${encodeURIComponent(userId)}/respond`,
    { authToken: strangerToken, body: { action: 'accept' } },
  );
  expectStatus(acceptSecondFriend, 200, 'accept secondary Moments friend request');
  const setCloseFriends = await request('PUT', '/api/close-friends', {
    authToken: token,
    body: { friendIds: [otherUserId] },
  });
  expectStatus(setCloseFriends, 200, 'set Close Friends audience');

  const momentBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 5, 6, 7]);
  const createMoment = await request('POST', '/api/moments', {
    authToken: token,
    body: {
      text: 'Moments smoke test',
      audience: 'CLOSE_FRIENDS',
      mediaDataUrl: `data:image/png;base64,${momentBytes.toString('base64')}`,
      mediaName: 'moment-smoke.png',
    },
  });
  expectStatus(createMoment, 201, 'create Close Friends Moment');
  const moment = createMoment.data?.moment;
  if (!moment?.id || !moment?.mediaUrl || moment.expiresAt - moment.createdAt !== 24 * 60 * 60 * 1000) {
    throw new Error('Moment response or 24-hour expiry was invalid.');
  }
  const closeFriendMoments = await request('GET', '/api/moments', { authToken: otherToken });
  expectStatus(closeFriendMoments, 200, 'list Close Friends Moments');
  if (!closeFriendMoments.data?.moments?.some((item) => item.id === moment.id)) {
    throw new Error('Close Friend could not see the Moment.');
  }
  const strangerMoments = await request('GET', '/api/moments', { authToken: strangerToken });
  expectStatus(strangerMoments, 200, 'check Moment audience privacy');
  if (strangerMoments.data?.moments?.some((item) => item.id === moment.id)) {
    throw new Error('A non-Close Friend could see the private Moment.');
  }
  const strangerMedia = await rawRequest('GET', moment.mediaUrl, {
    headers: { authorization: `Bearer ${strangerToken}` },
  });
  expectStatus(strangerMedia, 404, 'deny private Moment media to stranger');
  const closeFriendMedia = await rawRequest('GET', moment.mediaUrl, {
    headers: { authorization: `Bearer ${otherToken}` },
  });
  expectStatus(closeFriendMedia, 200, 'serve private Moment media');
  if (Buffer.compare(Buffer.from(closeFriendMedia.data), momentBytes) !== 0) {
    throw new Error('Moment media bytes did not match the upload.');
  }
  const momentReaction = await request(
    'POST',
    `/api/moments/${encodeURIComponent(moment.id)}/reactions`,
    { authToken: otherToken, body: { emoji: '❤️' } },
  );
  expectStatus(momentReaction, 200, 'react to Moment');
  const ownerMoments = await request('GET', '/api/moments', { authToken: token });
  const reactedMoment = ownerMoments.data?.moments?.find((item) => item.id === moment.id);
  if (reactedMoment?.reactions?.['❤️'] !== 1) throw new Error('Moment reaction was not persisted.');

  const directChat = await request(
    'POST',
    `/api/friends/${encodeURIComponent(userId)}/chat`,
    { authToken: otherToken, body: {} },
  );
  expectStatus(directChat, 200, 'open direct chat for Moment reply');
  const momentReply = await request(
    'POST',
    `/api/rooms/${encodeURIComponent(directChat.data?.room?.id || '')}/messages`,
    {
      authToken: otherToken,
      body: { content: 'Reply to your Moment: Looks great!', messageType: 'TEXT' },
    },
  );
  expectStatus(momentReply, 201, 'send private Moment reply');
  console.log('Moments privacy, reactions, and reply: PASS.');

  const viewOnceBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
  const uploadViewOnce = await rawRequest(
    'POST',
    '/api/view-once-media',
    {
      body: viewOnceBytes,
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/octet-stream',
        'x-requested-with': 'ChezaDM',
        'x-file-mime': 'image/png',
        'x-file-name': 'smoke.png',
        'x-room-id': roomId,
      },
    },
  );
  expectStatus(uploadViewOnce, 201, 'upload view-once media');
  const uploadedViewOnce = JSON.parse(Buffer.from(uploadViewOnce.data).toString('utf8')).file;
  if (!uploadedViewOnce?.viewOnceId || !uploadedViewOnce?.url) {
    throw new Error('View-once upload returned incomplete metadata.');
  }
  const sendViewOnce = await request(
    'POST',
    `/api/rooms/${encodeURIComponent(roomId)}/messages`,
    {
      authToken: token,
      body: {
        content: uploadedViewOnce.url,
        messageType: 'IMAGE',
        meta: { file: uploadedViewOnce },
      },
    },
  );
  expectStatus(sendViewOnce, 201, 'send view-once message');
  if (sendViewOnce.data?.message?.meta?.file?.viewOnceId !== uploadedViewOnce.viewOnceId) {
    throw new Error('View-once message metadata was not persisted.');
  }
  const senderOpen = await rawRequest(
    'GET',
    uploadedViewOnce.url,
    { headers: { authorization: `Bearer ${token}` } },
  );
  expectStatus(senderOpen, 404, 'deny view-once access to sender');
  const firstOpen = await rawRequest(
    'GET',
    uploadedViewOnce.url,
    { headers: { authorization: `Bearer ${otherToken}` } },
  );
  expectStatus(firstOpen, 200, 'open view-once media');
  if (Buffer.compare(Buffer.from(firstOpen.data), viewOnceBytes) !== 0) {
    throw new Error('View-once response did not match the uploaded bytes.');
  }
  const replayOpen = await rawRequest(
    'GET',
    uploadedViewOnce.url,
    { headers: { authorization: `Bearer ${otherToken}` } },
  );
  expectStatus(replayOpen, 404, 'deny repeated view-once access');
  console.log('view-once media: PASS.');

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

  for (const notificationMode of ['SILENT', 'URGENT']) {
    const alertBody = `${notificationMode} smoke test ${randomUUID()}`;
    const alertMessage = await request(
      'POST',
      `/api/rooms/${encodeURIComponent(roomId)}/messages`,
      {
        authToken: token,
        body: { content: alertBody, messageType: 'TEXT', notificationMode },
      },
    );
    expectStatus(alertMessage, 201, `${notificationMode.toLowerCase()} send`);
    if (alertMessage.data?.message?.notificationMode !== notificationMode) {
      throw new Error(`${notificationMode} delivery mode was not persisted.`);
    }
  }
  console.log('message alert modes: PASS.');

  const scheduledBody = `Scheduled smoke test ${randomUUID()}`;
  const scheduled = await request(
    'POST',
    `/api/rooms/${encodeURIComponent(roomId)}/scheduled-messages`,
    {
      authToken: token,
      body: { content: scheduledBody, mode: 'SCHEDULED', sendAt: Date.now() + 5 * 60_000 },
    },
  );
  expectStatus(scheduled, 201, 'schedule message');
  const scheduledId = scheduled.data?.item?.id;
  if (!scheduledId || scheduled.data?.item?.content !== scheduledBody) {
    throw new Error('Scheduled message response was incomplete.');
  }
  const scheduledList = await request(
    'GET',
    `/api/rooms/${encodeURIComponent(roomId)}/scheduled-messages`,
    { authToken: token },
  );
  expectStatus(scheduledList, 200, 'list scheduled messages');
  if (!scheduledList.data?.items?.some((item) => item.id === scheduledId)) {
    throw new Error('Scheduled message was not present in the pending list.');
  }
  const cancelScheduled = await request(
    'DELETE',
    `/api/rooms/${encodeURIComponent(roomId)}/scheduled-messages/${encodeURIComponent(scheduledId)}`,
    { authToken: token },
  );
  expectStatus(cancelScheduled, 200, 'cancel scheduled message');
  console.log('scheduled message: PASS.');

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
  if (otherToken) {
    try {
      const r = await request('POST', '/api/auth/logout', { authToken: otherToken });
      expectStatus(r, 200, 'recipient logout');
    } catch (e) {
      console.error(`Recipient-session cleanup failed: ${e.message}`);
      mainError ||= e;
    }
  }
  if (strangerToken) {
    try {
      const r = await request('POST', '/api/auth/logout', { authToken: strangerToken });
      expectStatus(r, 200, 'privacy test logout');
    } catch (e) {
      console.error(`Privacy-test session cleanup failed: ${e.message}`);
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
      const userIds = [userId, otherUserId, strangerUserId].filter(Boolean);
      const result = await cleanupPool.query('DELETE FROM public.users WHERE id = ANY($1)', [userIds]);
      if (result.rowCount !== userIds.length) throw new Error('Temporary account cleanup did not remove all test accounts.');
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
