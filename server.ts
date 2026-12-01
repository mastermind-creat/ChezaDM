import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import {
  addRoomResource,
  answerTrivia,
  attemptJoinRoom,
  authenticateUser,
  createJoinRequest,
  createMessage,
  createRoom,
  createUserSession,
  deleteMessage,
  deleteRoomResource,
  deleteSessionByToken,
  dropOutOfRoom,
  editMessage,
  getRoomMemberProfile,
  getOrCreateFriendRoom,
  getRoomById,
  getRoomMemberIds,
  getRoomReadReceipts,
  getRoomWithMessages,
  getUserByToken,
  initDb,
  isPostgresMode,
  isRoomMember,
  listBroadcastRooms,
  listRoomJoinRequests,
  listRoomResources,
  listFriends,
  listUserRooms,
  markRoomAsRead,
  purgeExpiredMessages,
  registerUserAccount,
  renameRoom,
  respondToJoinRequest,
  respondToFriendRequest,
  sendFriendRequest,
  togglePinMessage,
  toggleReaction,
  toggleSplitPayment,
  updateRoomBots,
  updateRoomBroadcast,
  updateUserProfile,
  upgradeGuestAccount,
  voteIcebreaker,
  votePoll,
} from './server/db.ts';
import type { UserRecord } from './server/db.ts';
import {
  checkModeration,
  editChatImage,
  generateBotResponse,
  getBotMeta,
  polishDraft,
} from './server/gemini.ts';

const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  process.env.RENDER === 'true' ||
  process.env.npm_lifecycle_event === 'start';
const PORT =
  process.env.NGINX_PORT && process.env.PORT === process.env.NGINX_PORT
    ? Number(process.env.DEFAULT_APP_PORT) || 3000
    : Number(process.env.PORT) || 3000;

const SESSION_COOKIE_NAME = 'chezadm_session';

interface AuthenticatedRequest extends express.Request {
  auth?: UserRecord;
  authToken?: string;
}

interface SocketSession {
  userId: string;
  userName: string;
  userUsername: string;
  avatarUrl: string;
  vibe: string;
  roomId: string | null;
}

function isSafeExternalWebhookUrl(rawUrl: string): boolean {
  if (!rawUrl) return true;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function extractBearerToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

function parseCookieToken(cookieHeader?: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === SESSION_COOKIE_NAME) {
      const val = part.slice(eqIdx + 1).trim();
      if (!val) return null;
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}

function setSessionCookie(res: express.Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function clearSessionCookie(res: express.Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function isSameOriginOrCustomHeader(req: http.IncomingMessage | express.Request): boolean {
  const customHeader = req.headers['x-requested-with'];
  if (typeof customHeader === 'string' && customHeader.trim().length > 0) {
    return true;
  }
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const forwardedHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim().toLowerCase()
      : '';
  const host = forwardedHost || (typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : '');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const bearerToken = extractBearerToken(req);
  const cookieToken = parseCookieToken(req.headers.cookie);
  const token = bearerToken || cookieToken;
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const isMutating =
    req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE';
  if (!bearerToken && cookieToken && isMutating && !isSameOriginOrCustomHeader(req)) {
    res.status(403).json({ error: 'CSRF validation failed' });
    return;
  }

  try {
    const record = await getUserByToken(token);
    if (!record) {
      res.status(401).json({ error: 'Invalid or expired session' });
      return;
    }
    req.auth = record;
    req.authToken = token;
    next();
  } catch (err) {
    next(err);
  }
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '15mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, timestamp: Date.now() });
});

// Auth & User Profile
app.post('/api/auth/register', async (req, res, next) => {
  try {
    const body = req.body || {};
    const result = await registerUserAccount({
      username: typeof body.username === 'string' ? body.username : '',
      password: typeof body.password === 'string' ? body.password : '',
      name: typeof body.name === 'string' ? body.name : '',
      email: typeof body.email === 'string' ? body.email : '',
      phone: typeof body.phone === 'string' ? body.phone : '',
      location: typeof body.location === 'string' ? body.location : '',
      bio: typeof body.bio === 'string' ? body.bio : '',
      vibe: typeof body.vibe === 'string' ? body.vibe : '',
      avatarUrl: typeof body.avatarUrl === 'string' ? body.avatarUrl : undefined,
    });

    if ('error' in result) {
      res.status(result.code === 'USERNAME_TAKEN' ? 409 : 400).json({ error: result.error });
      return;
    }

    setSessionCookie(res, result.token);
    res.status(201).json({
      user: result.record.user,
      theme: result.record.theme,
      chatBg: result.record.chatBg,
      token: result.token,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = await authenticateUser(username, password);
    if (!result) {
      res.status(401).json({ error: 'Invalid username or password' });
      return;
    }

    setSessionCookie(res, result.token);
    res.json({
      user: result.record.user,
      theme: result.record.theme,
      chatBg: result.record.chatBg,
      token: result.token,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/session', async (req, res, next) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const avatarUrl = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl : undefined;
    const { record, token } = await createUserSession(name, avatarUrl);
    setSessionCookie(res, token);
    res.status(201).json({
      user: record.user,
      theme: record.theme,
      chatBg: record.chatBg,
      token,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/upgrade', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = req.body || {};
    const result = await upgradeGuestAccount(req.auth!.user.id, {
      username: typeof body.username === 'string' ? body.username : '',
      password: typeof body.password === 'string' ? body.password : '',
      name: typeof body.name === 'string' ? body.name : undefined,
      email: typeof body.email === 'string' ? body.email : undefined,
      phone: typeof body.phone === 'string' ? body.phone : undefined,
      location: typeof body.location === 'string' ? body.location : undefined,
      bio: typeof body.bio === 'string' ? body.bio : undefined,
      vibe: typeof body.vibe === 'string' ? body.vibe : undefined,
      avatarUrl: typeof body.avatarUrl === 'string' ? body.avatarUrl : undefined,
    });

    if ('error' in result) {
      const status = result.code === 'USERNAME_TAKEN' ? 409 : result.code === 'NOT_FOUND' ? 404 : 400;
      res.status(status).json({ error: result.error });
      return;
    }

    for (const [ws, session] of socketSessions.entries()) {
      if (session.userId !== result.record.user.id) continue;
      session.userName = result.record.user.name;
      session.userUsername = result.record.user.username || '';
      session.avatarUrl = result.record.user.avatarUrl || '';
      session.vibe = result.record.user.vibe || '';
      if (session.roomId) {
        broadcastToRoom(
          session.roomId,
          {
            type: 'PRESENCE_UPDATE',
            roomId: session.roomId,
            onlineUsers: getRoomOnlineUsers(session.roomId),
          },
          ws
        );
      }
    }

    res.json({
      user: result.record.user,
      theme: result.record.theme,
      chatBg: result.record.chatBg,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/logout', async (req, res, next) => {
  try {
    const bearerToken = extractBearerToken(req);
    const cookieToken = parseCookieToken(req.headers.cookie);
    if (!bearerToken && cookieToken && !isSameOriginOrCustomHeader(req)) {
      res.status(403).json({ error: 'CSRF validation failed' });
      return;
    }
    const token = bearerToken || cookieToken;
    if (token) {
      await deleteSessionByToken(token);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const record = req.auth!;
  res.json({
    user: record.user,
    theme: record.theme,
    chatBg: record.chatBg,
  });
});

app.patch('/api/users/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const record = req.auth!;
    const body = req.body || {};

    if (body.whatsappBot?.webhookUrl && !isSafeExternalWebhookUrl(String(body.whatsappBot.webhookUrl))) {
      res.status(400).json({ error: 'Invalid or disallowed webhook URL' });
      return;
    }

    const updated = await updateUserProfile(record.user.id, {
      name: body.name,
      username: body.username,
      email: body.email,
      phone: body.phone,
      location: body.location,
      bio: body.bio,
      avatarUrl: body.avatarUrl,
      vibe: body.vibe,
      theme: body.theme,
      chatBg: body.chatBg,
      whatsappBot: body.whatsappBot,
    });

    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if ('conflict' in updated) {
      res.status(409).json({ error: updated.error });
      return;
    }

  for (const [ws, session] of socketSessions.entries()) {
    if (session.userId === updated.user.id) {
      session.userName = updated.user.name;
      session.userUsername = updated.user.username || '';
      session.avatarUrl = updated.user.avatarUrl || '';
      session.vibe = updated.user.vibe || '';
      if (session.roomId) {
        broadcastToRoom(session.roomId, {
          type: 'PRESENCE_UPDATE',
          roomId: session.roomId,
          onlineUsers: getRoomOnlineUsers(session.roomId),
        }, ws);
      }
    }
  }

  res.json({
    user: updated.user,
    theme: updated.theme,
    chatBg: updated.chatBg,
  });
  } catch (err) {
    next(err);
  }
});

app.get(
  '/api/rooms/:roomId/members/:userId/profile',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const profile = await getRoomMemberProfile(
        String(req.params.roomId || ''),
        String(req.params.userId || ''),
        req.auth!.user.id
      );
      if (!profile) {
        res.status(404).json({ error: 'Profile not found in this room' });
        return;
      }
      res.json({ profile });
    } catch (err) {
      next(err);
    }
  }
);

app.get('/api/friends', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to use friends.' });
      return;
    }
    res.json(await listFriends(req.auth!.user.id));
  } catch (err) {
    next(err);
  }
});

app.post('/api/friends/requests', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.auth!.user.isAnonymous) {
      res.status(403).json({ error: 'Register or sign in to add friends.' });
      return;
    }
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const result = await sendFriendRequest(req.auth!.user.id, username);
    if (result.status !== 'CREATED') {
      const responses: Record<string, { status: number; error: string }> = {
        INVALID_USERNAME: { status: 400, error: 'Enter a valid username.' },
        ACCOUNT_REQUIRED: { status: 403, error: 'Register or sign in to add friends.' },
        NOT_FOUND: { status: 404, error: 'No registered user has that username.' },
        SELF: { status: 400, error: 'You cannot add yourself.' },
        ANONYMOUS: { status: 400, error: 'Guests cannot receive friend requests. Ask them to register first.' },
        ALREADY_FRIENDS: { status: 409, error: 'You are already friends.' },
        ALREADY_PENDING: { status: 409, error: 'A friend request is already pending.' },
        INCOMING_REQUEST: { status: 409, error: 'They already sent you a request. Accept it from Incoming requests.' },
      };
      const response = responses[result.status];
      res.status(response.status).json({ error: response.error });
      return;
    }

    if (result.targetId) {
      sendToUser(result.targetId, {
        type: 'FRIEND_REQUEST_RECEIVED',
        senderName: req.auth!.user.name,
      });
      sendToUser(req.auth!.user.id, { type: 'FRIENDS_UPDATED' });
    }
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/friends/requests/:friendId/respond',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (req.auth!.user.isAnonymous) {
        res.status(403).json({ error: 'Register or sign in to manage friend requests.' });
        return;
      }
      const action = req.body?.action;
      if (action !== 'accept' && action !== 'decline') {
        res.status(400).json({ error: 'Choose accept or decline.' });
        return;
      }
      const friendId = String(req.params.friendId || '').trim();
      const updated = await respondToFriendRequest(req.auth!.user.id, friendId, action);
      if (!updated) {
        res.status(404).json({ error: 'That incoming friend request is no longer available.' });
        return;
      }
      sendToUser(friendId, { type: 'FRIENDS_UPDATED' });
      sendToUser(req.auth!.user.id, { type: 'FRIENDS_UPDATED' });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/friends/:friendId/chat',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (req.auth!.user.isAnonymous) {
        res.status(403).json({ error: 'Register or sign in to start friend chats.' });
        return;
      }
      const friendId = String(req.params.friendId || '').trim();
      const result = await getOrCreateFriendRoom(req.auth!.user.id, friendId);
      if (!result) {
        res.status(403).json({ error: 'You must be friends before starting a direct chat.' });
        return;
      }
      broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
      res.json({
        ...result,
        room: { ...result.room, onlineCount: getRoomOnlineCount(result.room.id) },
      });
    } catch (err) {
      next(err);
    }
  }
);

// Rooms
app.get('/api/rooms', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const rooms = await listUserRooms(req.auth!.user.id);
    res.json({ rooms: attachOnlineCounts(rooms) });
  } catch (err) {
    next(err);
  }
});

app.get('/api/rooms/broadcasts', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const rooms = await listBroadcastRooms(req.auth!.user.id);
    res.json({ rooms: attachOnlineCounts(rooms) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/rooms', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const type = req.body?.type === 'GROUP' ? 'GROUP' : 'PRIVATE';
    const name = typeof req.body?.name === 'string' ? req.body.name : undefined;
    const isBroadcast = Boolean(req.body?.isBroadcast);
    const requiresApproval =
      typeof req.body?.requiresApproval === 'boolean' ? req.body.requiresApproval : isBroadcast;
    const broadcastNote =
      typeof req.body?.broadcastNote === 'string' ? req.body.broadcastNote : '';

    const room = await createRoom(req.auth!.user.id, type, name, {
      isBroadcast,
      requiresApproval,
      broadcastNote,
    });
    const enriched = { ...room, onlineCount: getRoomOnlineCount(room.id) };
    if (enriched.isBroadcast) {
      broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
    }
    res.status(201).json({ room: enriched, messages: [] });
  } catch (err) {
    next(err);
  }
});

app.post('/api/rooms/:roomId/join', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    if (!roomId) {
      res.status(400).json({ error: 'Room code is required' });
      return;
    }

    const result = await attemptJoinRoom(roomId, req.auth!.user.id);
    if (result.status === 'NOT_FOUND') {
      res.status(404).json({ error: 'Room not found. Check the code and try again.' });
      return;
    }
    if (result.status === 'APPROVAL_REQUIRED') {
      res.status(403).json({
        error: 'Permission from the room creator is required to join this room.',
        requiresPermission: true,
        room: { ...result.room, onlineCount: getRoomOnlineCount(roomId) },
        requestStatus: result.requestStatus,
      });
      return;
    }

    res.json({
      room: { ...result.room, onlineCount: getRoomOnlineCount(roomId) },
      messages: result.messages,
      resources: result.resources,
      joinRequests: result.joinRequests,
    });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/rooms/:roomId/broadcast', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const updated = await updateRoomBroadcast(roomId, req.auth!.user.id, {
      isBroadcast: typeof req.body?.isBroadcast === 'boolean' ? req.body.isBroadcast : undefined,
      requiresApproval:
        typeof req.body?.requiresApproval === 'boolean' ? req.body.requiresApproval : undefined,
      broadcastNote: typeof req.body?.broadcastNote === 'string' ? req.body.broadcastNote : undefined,
    });
    if (!updated) {
      res.status(403).json({ error: 'Only the room creator or admins can change broadcast settings' });
      return;
    }
    const enriched = { ...updated, onlineCount: getRoomOnlineCount(roomId) };
    broadcastToRoom(roomId, { type: 'ROOM_UPDATED', room: enriched });
    broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
    res.json({ room: enriched });
  } catch (err) {
    next(err);
  }
});

app.post('/api/rooms/:roomId/request-join', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const message = typeof req.body?.message === 'string' ? req.body.message : '';
    const result = await createJoinRequest(roomId, req.auth!.user, message);

    if (result.status === 'NOT_FOUND') {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    if (result.status === 'ALREADY_MEMBER') {
      res.json({
        alreadyMember: true,
        room: { ...result.room, onlineCount: getRoomOnlineCount(roomId) },
      });
      return;
    }

    const notifyTargets = new Set<string>([result.room.createdBy, ...result.room.adminIds]);
    for (const targetId of notifyTargets) {
      sendToUser(targetId, {
        type: 'JOIN_REQUEST_RECEIVED',
        roomId,
        roomName: result.room.name,
        request: result.request,
      });
    }

    res.status(201).json({
      status: 'PENDING',
      request: result.request,
      room: { ...result.room, onlineCount: getRoomOnlineCount(roomId) },
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/rooms/:roomId/requests', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const requests = await listRoomJoinRequests(roomId, req.auth!.user.id);
    if (!requests) {
      res.status(403).json({ error: 'Only room admins can view join requests' });
      return;
    }
    res.json({ requests });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/rooms/:roomId/requests/:requestId/respond',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const roomId = String(req.params.roomId || '').trim().toUpperCase();
      const requestId = String(req.params.requestId || '').trim();
      const action = req.body?.action === 'approve' ? 'approve' : req.body?.action === 'reject' ? 'reject' : null;
      if (!action) {
        res.status(400).json({ error: 'Action must be approve or reject' });
        return;
      }

      const result = await respondToJoinRequest(roomId, requestId, req.auth!.user.id, action);
      if (!result) {
        res.status(403).json({ error: 'Unable to update join request' });
        return;
      }

      const enrichedRoom = { ...result.room, onlineCount: getRoomOnlineCount(roomId) };
      sendToUser(result.request.userId, {
        type: 'JOIN_REQUEST_RESOLVED',
        roomId,
        roomName: enrichedRoom.name,
        status: result.request.status,
        room: enrichedRoom,
      });

      const notifyTargets = new Set<string>([enrichedRoom.createdBy, ...enrichedRoom.adminIds]);
      for (const targetId of notifyTargets) {
        sendToUser(targetId, {
          type: 'JOIN_REQUEST_HANDLED',
          roomId,
          requestId,
          status: result.request.status,
        });
      }

      broadcastToRoom(roomId, { type: 'ROOM_UPDATED', room: enrichedRoom });
      broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
      res.json({ request: result.request, room: enrichedRoom });
    } catch (err) {
      next(err);
    }
  }
);

app.post('/api/rooms/:roomId/dropout', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const userId = req.auth!.user.id;
    const result = await dropOutOfRoom(roomId, userId);

    if ('reason' in result) {
      res.status(result.reason === 'NOT_FOUND' ? 404 : 400).json({
        error:
          result.reason === 'CREATOR_CANNOT_DROPOUT'
            ? 'Room creators cannot drop out of their own room.'
            : 'Unable to drop out of room.',
      });
      return;
    }

    const userSet = userSockets.get(userId);
    if (userSet) {
      for (const ws of userSet) {
        const session = socketSessions.get(ws);
        if (session?.roomId === roomId) {
          detachSocketFromRoom(ws);
        }
      }
    }

    broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/rooms/:roomId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const result = await getRoomWithMessages(roomId, req.auth!.user.id);
    if (!result) {
      res.status(404).json({ error: 'Room not found or access denied' });
      return;
    }
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.put('/api/rooms/:roomId/bots', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const activeBots = Array.isArray(req.body?.activeBots)
      ? req.body.activeBots.map((b: unknown) => String(b))
      : [];

    const updated = await updateRoomBots(roomId, req.auth!.user.id, activeBots);
    if (!updated) {
      res.status(403).json({ error: 'Only room admins can manage bots' });
      return;
    }

    broadcastToRoom(roomId, { type: 'BOTS_UPDATED', roomId, activeBots: updated.activeBots });
    res.json({ room: updated });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/rooms/:roomId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const updated = await renameRoom(roomId, req.auth!.user.id, name);
    if (!updated) {
      res.status(403).json({ error: 'Only room admins can rename the room' });
      return;
    }
    broadcastToRoom(roomId, { type: 'ROOM_UPDATED', room: updated });
    res.json({ room: updated });
  } catch (err) {
    next(err);
  }
});

app.get('/api/rooms/:roomId/resources', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const resources = await listRoomResources(roomId, req.auth!.user.id);
    if (!resources) {
      res.status(403).json({ error: 'Access denied to room' });
      return;
    }
    res.json({ resources });
  } catch (err) {
    next(err);
  }
});

app.post('/api/rooms/:roomId/resources', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const title = typeof req.body?.title === 'string' ? req.body.title : '';
    const url = typeof req.body?.url === 'string' ? req.body.url : '';
    const note = typeof req.body?.note === 'string' ? req.body.note : '';

    const resource = await addRoomResource(roomId, req.auth!.user.id, req.auth!.user.name, {
      title,
      url,
      note,
    });

    if (!resource) {
      res.status(400).json({ error: 'Valid title and http(s) URL are required' });
      return;
    }

    broadcastToRoom(roomId, { type: 'RESOURCE_ADDED', roomId, resource });
    res.status(201).json({ resource });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/rooms/:roomId/resources/:resourceId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = String(req.params.roomId || '').trim().toUpperCase();
    const resourceId = String(req.params.resourceId || '').trim();
    const deleted = await deleteRoomResource(roomId, resourceId, req.auth!.user.id);
    if (!deleted) {
      res.status(403).json({ error: 'Unable to remove resource' });
      return;
    }
    broadcastToRoom(roomId, { type: 'RESOURCE_DELETED', roomId, resourceId });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Server-side Gemini AI endpoints
app.post('/api/ai/bot-reply', requireAuth, async (req: AuthenticatedRequest, res) => {
  const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId.trim().toUpperCase() : '';
  const botType = typeof req.body?.botType === 'string' ? req.body.botType : '';
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';

  if (!roomId || !botType || !prompt) {
    res.status(400).json({ error: 'roomId, botType, and prompt are required' });
    return;
  }

  const roomData = await getRoomWithMessages(roomId, req.auth!.user.id);
  if (!roomData) {
    res.status(403).json({ error: 'Access denied to room' });
    return;
  }

  const botMeta = getBotMeta(botType);
  if (!botMeta) {
    res.status(400).json({ error: 'Invalid bot type' });
    return;
  }

  try {
    const replyText = await generateBotResponse(botType, prompt, roomData.messages);
    const botMsg = await createMessage({
      roomId,
      senderId: `BOT_${botType}`,
      senderName: botMeta.name,
      content: replyText,
      type: 'TEXT',
      isBot: true,
      botType,
    });

    if (botMsg) {
      broadcastToRoom(roomId, { type: 'CHAT_MESSAGE', message: botMsg });
    }
    res.json({ message: botMsg });
  } catch (err: any) {
    console.error('Gemini bot error:', err);
    res.status(502).json({ error: err?.message || 'Failed to generate AI response' });
  }
});

app.post('/api/ai/polish', requireAuth, async (req: AuthenticatedRequest, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) {
    res.status(400).json({ error: 'Text is required' });
    return;
  }

  try {
    const polishedText = await polishDraft(text);
    res.json({ polishedText });
  } catch (err: any) {
    console.error('Gemini polish error:', err);
    res.status(502).json({ error: err?.message || 'Failed to polish message' });
  }
});

app.post('/api/ai/moderate', requireAuth, async (req: AuthenticatedRequest, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) {
    res.status(400).json({ error: 'Text is required' });
    return;
  }

  try {
    const result = await checkModeration(text);
    res.json(result);
  } catch (err: any) {
    console.error('Gemini moderation error:', err);
    res.status(502).json({ error: err?.message || 'Moderation check failed' });
  }
});

app.post('/api/ai/edit-image', requireAuth, async (req: AuthenticatedRequest, res) => {
  const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId.trim().toUpperCase() : '';
  const image = typeof req.body?.image === 'string' ? req.body.image : '';
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';

  if (!roomId || !image || !prompt) {
    res.status(400).json({ error: 'roomId, image, and prompt are required' });
    return;
  }

  if (!(await isRoomMember(roomId, req.auth!.user.id))) {
    res.status(403).json({ error: 'Access denied to room' });
    return;
  }

  try {
    const editedImage = await editChatImage(image, prompt);
    if (!editedImage) {
      res.status(502).json({ error: 'Image editor did not return an image' });
      return;
    }
    res.json({ editedImage });
  } catch (err: any) {
    console.error('Gemini image edit error:', err);
    res.status(502).json({ error: err?.message || 'Failed to edit image' });
  }
});

// Create HTTP + WebSocket Server
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

const roomSockets = new Map<string, Set<WebSocket>>();
const roomTypingSockets = new Map<string, Map<string, Set<WebSocket>>>();
const userSockets = new Map<string, Set<WebSocket>>();
const socketSessions = new Map<WebSocket, SocketSession>();

function getRoomOnlineUsers(roomId: string) {
  const sockets = roomSockets.get(roomId);
  if (!sockets) return [];
  const seen = new Map<
    string,
    { id: string; name: string; username: string; avatarUrl: string; vibe: string }
  >();
  for (const ws of sockets) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    const session = socketSessions.get(ws);
    if (session && !seen.has(session.userId)) {
      seen.set(session.userId, {
        id: session.userId,
        name: session.userName,
        username: session.userUsername,
        avatarUrl: session.avatarUrl,
        vibe: session.vibe || '',
      });
    }
  }
  return Array.from(seen.values());
}

function getRoomOnlineCount(roomId: string): number {
  return getRoomOnlineUsers(roomId).length;
}

function attachOnlineCounts<T extends { id: string }>(rooms: T[]): Array<T & { onlineCount: number }> {
  return rooms.map((r) => ({ ...r, onlineCount: getRoomOnlineCount(r.id) }));
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function sendToUser(userId: string, payload: unknown) {
  const sockets = userSockets.get(userId);
  if (!sockets) return;
  const serialized = JSON.stringify(payload);
  for (const client of sockets) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

function broadcastToAllAuthenticated(payload: unknown) {
  const serialized = JSON.stringify(payload);
  for (const [ws] of socketSessions.entries()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

function broadcastToRoom(roomId: string, payload: unknown, excludeWs?: WebSocket) {
  const sockets = roomSockets.get(roomId);
  if (!sockets) return;
  const serialized = JSON.stringify(payload);
  for (const client of sockets) {
    if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

function updateRoomTypingState(
  roomId: string,
  userId: string,
  ws: WebSocket,
  isTyping: boolean,
  excludeWs?: WebSocket
) {
  let roomUsers = roomTypingSockets.get(roomId);
  let userSocketsForTyping = roomUsers?.get(userId);

  if (isTyping) {
    if (!roomUsers) {
      roomUsers = new Map();
      roomTypingSockets.set(roomId, roomUsers);
    }
    if (!userSocketsForTyping) {
      userSocketsForTyping = new Set();
      roomUsers.set(userId, userSocketsForTyping);
    }
    userSocketsForTyping.add(ws);
  } else {
    userSocketsForTyping?.delete(ws);
    if (userSocketsForTyping?.size === 0) roomUsers?.delete(userId);
    if (roomUsers?.size === 0) roomTypingSockets.delete(roomId);
  }

  broadcastToRoom(
    roomId,
    {
      type: 'TYPING_INDICATOR',
      roomId,
      userId,
      userName: socketSessions.get(ws)?.userName || '',
      userUsername: socketSessions.get(ws)?.userUsername || '',
      isTyping: Boolean(roomTypingSockets.get(roomId)?.get(userId)?.size),
    },
    excludeWs
  );
}

async function notifyOffscreenRoomMembers(roomId: string, roomName: string, message: any, senderId: string) {
  const memberIds = await getRoomMemberIds(roomId);
  const serialized = JSON.stringify({
    type: 'ROOM_NOTIFICATION',
    roomId,
    roomName,
    message,
  });
  for (const memberId of memberIds) {
    if (memberId === senderId) continue;
    const sockets = userSockets.get(memberId);
    if (!sockets) continue;
    for (const client of sockets) {
      if (client.readyState !== WebSocket.OPEN) continue;
      const session = socketSessions.get(client);
      if (session && session.roomId !== roomId) {
        client.send(serialized);
      }
    }
  }
}

function detachSocketFromRoom(ws: WebSocket) {
  const session = socketSessions.get(ws);
  if (!session || !session.roomId) return;
  const roomId = session.roomId;
  updateRoomTypingState(roomId, session.userId, ws, false, ws);
  const set = roomSockets.get(roomId);
  if (set) {
    set.delete(ws);
    if (set.size === 0) {
      roomSockets.delete(roomId);
    }
  }
  session.roomId = null;
  broadcastToRoom(roomId, {
    type: 'PRESENCE_UPDATE',
    roomId,
    onlineUsers: getRoomOnlineUsers(roomId),
  });
  broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
}

wss.on('connection', (ws, req) => {
  const cookieToken = parseCookieToken(req.headers.cookie);
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const forwardedHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim().toLowerCase()
      : '';
  const reqHost =
    forwardedHost || (typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : '');
  const originMatchesHost = (() => {
    if (!originHeader) return true;
    if (!reqHost) return false;
    try {
      return new URL(originHeader).host.toLowerCase() === reqHost;
    } catch {
      return false;
    }
  })();

  ws.on('message', async (raw) => {
    let data: any;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (!data || typeof data.type !== 'string') return;

    try {
      if (data.type === 'AUTH') {
        const bearerToken = typeof data.token === 'string' ? data.token : '';
        const token = bearerToken || (originMatchesHost && cookieToken ? cookieToken : '');
        const record = await getUserByToken(token);
        if (!record) {
          sendJson(ws, { type: 'AUTH_ERROR', error: 'Invalid session' });
          ws.close(4001, 'Unauthorized');
          return;
        }
        socketSessions.set(ws, {
          userId: record.user.id,
          userName: record.user.name,
          userUsername: record.user.username || '',
          avatarUrl: record.user.avatarUrl || '',
          vibe: record.user.vibe || '',
          roomId: null,
        });
        if (!userSockets.has(record.user.id)) {
          userSockets.set(record.user.id, new Set());
        }
        userSockets.get(record.user.id)!.add(ws);
        sendJson(ws, { type: 'AUTH_OK', userId: record.user.id });
        return;
      }

      const session = socketSessions.get(ws);
      if (!session) {
        sendJson(ws, { type: 'ERROR', error: 'Authenticate first' });
        return;
      }

      switch (data.type) {
        case 'JOIN_ROOM': {
          const roomId = typeof data.roomId === 'string' ? data.roomId.trim().toUpperCase() : '';
          if (!roomId) return;

          const joined = await attemptJoinRoom(roomId, session.userId);
          if (joined.status === 'NOT_FOUND') {
            sendJson(ws, { type: 'ERROR', error: 'Room not found' });
            return;
          }
          if (joined.status === 'APPROVAL_REQUIRED') {
            sendJson(ws, {
              type: 'APPROVAL_REQUIRED',
              room: { ...joined.room, onlineCount: getRoomOnlineCount(roomId) },
              requestStatus: joined.requestStatus,
            });
            return;
          }

          if (session.roomId && session.roomId !== roomId) {
            detachSocketFromRoom(ws);
          }

          session.roomId = roomId;
          if (!roomSockets.has(roomId)) {
            roomSockets.set(roomId, new Set());
          }
          roomSockets.get(roomId)!.add(ws);

          const onlineUsers = getRoomOnlineUsers(roomId);
          const readReceipt = await markRoomAsRead(roomId, session.userId);
          const readReceipts = await getRoomReadReceipts(roomId);
          sendJson(ws, {
            type: 'ROOM_STATE',
            room: { ...joined.room, onlineCount: onlineUsers.length },
            messages: joined.messages,
            resources: joined.resources,
            joinRequests: joined.joinRequests,
            onlineUsers,
            readReceipts,
          });
          if (readReceipt) {
            broadcastToRoom(
              roomId,
              { type: 'READ_RECEIPT_UPDATED', roomId, receipt: readReceipt },
              ws
            );
          }
          broadcastToRoom(roomId, { type: 'PRESENCE_UPDATE', roomId, onlineUsers }, ws);
          broadcastToAllAuthenticated({ type: 'DISCOVER_ROOMS_UPDATED' });
          break;
        }

        case 'LEAVE_ROOM': {
          detachSocketFromRoom(ws);
          break;
        }

        case 'MARK_ROOM_READ': {
          const roomId = session.roomId;
          if (!roomId) return;
          const receipt = await markRoomAsRead(roomId, session.userId);
          if (receipt) {
            broadcastToRoom(roomId, { type: 'READ_RECEIPT_UPDATED', roomId, receipt });
          }
          break;
        }

        case 'CHAT_MESSAGE': {
          const roomId = session.roomId;
          if (!roomId) return;
          const content = typeof data.content === 'string' ? data.content : '';
          const messageType = typeof data.messageType === 'string' ? data.messageType : 'TEXT';
          const replyTo = typeof data.replyTo === 'string' ? data.replyTo : undefined;
          const clientMessageId = typeof data.id === 'string' ? data.id : undefined;
          const rawExpires = typeof data.expiresInSec === 'number' ? data.expiresInSec : 0;
          const expiresAt =
            Number.isFinite(rawExpires) && rawExpires >= 10 && rawExpires <= 86400
              ? Date.now() + Math.round(rawExpires) * 1000
              : null;

          if (!content.trim()) return;

          if (
            messageType === 'TRIVIA' ||
            messageType === 'SPLIT' ||
            messageType === 'ICEBREAKER' ||
            messageType === 'SOUNDBOARD'
          ) {
            try {
              const parsed = JSON.parse(content);
              if (!parsed || typeof parsed !== 'object') return;
            } catch {
              return;
            }
          }

          const saved = await createMessage({
            id: clientMessageId,
            roomId,
            senderId: session.userId,
            senderName: session.userName,
            senderUsername: session.userUsername,
            content,
            type: messageType,
            replyTo,
            expiresAt,
          });

          if (!saved) return;
          broadcastToRoom(roomId, { type: 'CHAT_MESSAGE', message: saved });

          // Notify room members who are currently on another screen/room
          const room = await getRoomById(roomId);
          if (room) {
            await notifyOffscreenRoomMembers(
              roomId,
              room.isDirect ? 'Friend chat' : room.name,
              saved,
              session.userId
            );
          }

          // Run active Moderator bot check in background if enabled in room
          if (room && room.activeBots.includes('MODERATOR' as any) && messageType === 'TEXT') {
            checkModeration(content)
              .then(async (mod) => {
                if (!mod.safe && mod.reason) {
                  const modMsg = await createMessage({
                    roomId,
                    senderId: 'BOT_MODERATOR',
                    senderName: 'Linda (Mod)',
                    content: mod.reason,
                    type: 'TEXT',
                    isBot: true,
                    botType: 'MODERATOR',
                  });
                  if (modMsg) {
                    broadcastToRoom(roomId, { type: 'CHAT_MESSAGE', message: modMsg });
                  }
                }
              })
              .catch(() => {});
          }
          break;
        }

        case 'MESSAGE_EDIT': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const content = typeof data.content === 'string' ? data.content : '';
          const updated = await editMessage(roomId, messageId, session.userId, content);
          if (updated) {
            broadcastToRoom(roomId, { type: 'MESSAGE_EDIT', message: updated });
          }
          break;
        }

        case 'MESSAGE_DELETE': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const updated = await deleteMessage(roomId, messageId, session.userId);
          if (updated) {
            broadcastToRoom(roomId, { type: 'MESSAGE_DELETE', message: updated });
          }
          break;
        }

        case 'MESSAGE_PIN': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const updated = await togglePinMessage(roomId, messageId, session.userId);
          if (updated) {
            broadcastToRoom(roomId, { type: 'MESSAGE_PIN', message: updated });
          }
          break;
        }

        case 'POLL_VOTE': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const optionId = typeof data.optionId === 'string' ? data.optionId : '';
          const updated = await votePoll(roomId, messageId, session.userId, optionId);
          if (updated) {
            broadcastToRoom(roomId, { type: 'POLL_VOTE', message: updated });
          }
          break;
        }

        case 'TRIVIA_ANSWER': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const optionIndex = typeof data.optionIndex === 'number' ? data.optionIndex : -1;
          const updated = await answerTrivia(
            roomId,
            messageId,
            session.userId,
            session.userName,
            optionIndex
          );
          if (updated) {
            broadcastToRoom(roomId, { type: 'MESSAGE_UPDATED', message: updated });
          }
          break;
        }

        case 'SPLIT_TOGGLE': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const updated = await toggleSplitPayment(roomId, messageId, session.userId, session.userName);
          if (updated) {
            broadcastToRoom(roomId, { type: 'MESSAGE_UPDATED', message: updated });
          }
          break;
        }

        case 'ICEBREAKER_VOTE': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const side = data.side === 'A' || data.side === 'B' ? data.side : null;
          if (!side) return;
          const updated = await voteIcebreaker(roomId, messageId, session.userId, side);
          if (updated) {
            broadcastToRoom(roomId, { type: 'MESSAGE_UPDATED', message: updated });
          }
          break;
        }

        case 'REACTION': {
          const roomId = session.roomId;
          if (!roomId) return;
          const messageId = typeof data.messageId === 'string' ? data.messageId : '';
          const emoji = typeof data.emoji === 'string' ? data.emoji : '';
          const updated = await toggleReaction(roomId, messageId, session.userId, emoji);
          if (updated) {
            broadcastToRoom(roomId, {
              type: 'REACTION',
              messageId: updated.id,
              reactions: updated.reactions,
            });
          }
          break;
        }

        case 'TYPING_INDICATOR': {
          const roomId = session.roomId;
          if (!roomId) return;
          const isTyping = Boolean(data.isTyping);
          updateRoomTypingState(roomId, session.userId, ws, isTyping, ws);
          break;
        }
      }
    } catch (err) {
      console.error('WebSocket handler error:', err);
      sendJson(ws, { type: 'ERROR', error: 'Request failed' });
    }
  });

  ws.on('close', () => {
    const session = socketSessions.get(ws);
    if (session) {
      const uSet = userSockets.get(session.userId);
      if (uSet) {
        uSet.delete(ws);
        if (uSet.size === 0) userSockets.delete(session.userId);
      }
    }
    detachSocketFromRoom(ws);
    socketSessions.delete(ws);
  });
});

async function startServer() {
  await initDb();

  app.use('/api', (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('API error:', err);
    if (res.headersSent) return;
    res.status(err?.status || 500).json({ error: 'Internal server error' });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));

    app.use((req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Not built');
      }
    });
  }

  server.keepAliveTimeout = 120000;
  server.headersTimeout = 120000;

  const expirySweep = setInterval(() => {
    purgeExpiredMessages()
      .then((removed) => {
        if (removed.length === 0) return;
        const byRoom = new Map<string, string[]>();
        for (const item of removed) {
          const list = byRoom.get(item.roomId) || [];
          list.push(item.id);
          byRoom.set(item.roomId, list);
        }
        for (const [roomId, messageIds] of byRoom.entries()) {
          broadcastToRoom(roomId, { type: 'MESSAGES_EXPIRED', roomId, messageIds });
        }
      })
      .catch(() => {});
  }, 15000);
  expirySweep.unref();

  const storageLabel = isPostgresMode() ? 'PostgreSQL' : 'SQLite';
  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `ChezaDM Express + WebSocket server running on port ${PORT} [${IS_PROD ? 'production' : 'development'} | ${storageLabel}]`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
