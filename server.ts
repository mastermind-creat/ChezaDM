import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import {
  addRoomResource,
  createMessage,
  createRoom,
  createUserSession,
  deleteMessage,
  deleteRoomResource,
  editMessage,
  getRoomById,
  getRoomMemberIds,
  getRoomWithMessages,
  getUserByToken,
  initDb,
  isPostgresMode,
  isRoomMember,
  joinRoom,
  listRoomResources,
  listUserRooms,
  renameRoom,
  togglePinMessage,
  toggleReaction,
  updateRoomBots,
  updateUserProfile,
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

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  process.env.RENDER === 'true' ||
  process.env.npm_lifecycle_event === 'start';

interface AuthenticatedRequest extends express.Request {
  auth?: UserRecord;
}

interface SocketSession {
  userId: string;
  userName: string;
  avatarUrl: string;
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

async function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  try {
    const record = await getUserByToken(token);
    if (!record) {
      res.status(401).json({ error: 'Invalid or expired session' });
      return;
    }
    req.auth = record;
    next();
  } catch (err) {
    next(err);
  }
}

const app = express();
app.use(express.json({ limit: '15mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, timestamp: Date.now() });
});

// Auth & User Profile
app.post('/api/auth/session', async (req, res, next) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const avatarUrl = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl : undefined;
    const { record, token } = await createUserSession(name, avatarUrl);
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
      avatarUrl: body.avatarUrl,
      theme: body.theme,
      chatBg: body.chatBg,
      whatsappBot: body.whatsappBot,
    });

    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

  for (const [ws, session] of socketSessions.entries()) {
    if (session.userId === updated.user.id) {
      session.userName = updated.user.name;
      session.avatarUrl = updated.user.avatarUrl || '';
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

// Rooms
app.get('/api/rooms', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const rooms = await listUserRooms(req.auth!.user.id);
    res.json({ rooms });
  } catch (err) {
    next(err);
  }
});

app.post('/api/rooms', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const type = req.body?.type === 'GROUP' ? 'GROUP' : 'PRIVATE';
    const name = typeof req.body?.name === 'string' ? req.body.name : undefined;
    const room = await createRoom(req.auth!.user.id, type, name);
    res.status(201).json({ room, messages: [] });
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

    const result = await joinRoom(roomId, req.auth!.user.id);
    if (!result) {
      res.status(404).json({ error: 'Room not found. Check the code and try again.' });
      return;
    }

    res.json(result);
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
const userSockets = new Map<string, Set<WebSocket>>();
const socketSessions = new Map<WebSocket, SocketSession>();

function getRoomOnlineUsers(roomId: string) {
  const sockets = roomSockets.get(roomId);
  if (!sockets) return [];
  const seen = new Map<string, { id: string; name: string; avatarUrl: string }>();
  for (const ws of sockets) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    const session = socketSessions.get(ws);
    if (session && !seen.has(session.userId)) {
      seen.set(session.userId, {
        id: session.userId,
        name: session.userName,
        avatarUrl: session.avatarUrl,
      });
    }
  }
  return Array.from(seen.values());
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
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
}

wss.on('connection', (ws) => {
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
        const token = typeof data.token === 'string' ? data.token : '';
        const record = await getUserByToken(token);
        if (!record) {
          sendJson(ws, { type: 'AUTH_ERROR', error: 'Invalid session' });
          ws.close(4001, 'Unauthorized');
          return;
        }
        socketSessions.set(ws, {
          userId: record.user.id,
          userName: record.user.name,
          avatarUrl: record.user.avatarUrl || '',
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

          const joined = await joinRoom(roomId, session.userId);
          if (!joined) {
            sendJson(ws, { type: 'ERROR', error: 'Room not found' });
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
          sendJson(ws, {
            type: 'ROOM_STATE',
            room: joined.room,
            messages: joined.messages,
            resources: joined.resources,
            onlineUsers,
          });
          broadcastToRoom(roomId, { type: 'PRESENCE_UPDATE', roomId, onlineUsers }, ws);
          break;
        }

        case 'LEAVE_ROOM': {
          detachSocketFromRoom(ws);
          break;
        }

        case 'CHAT_MESSAGE': {
          const roomId = session.roomId;
          if (!roomId) return;
          const content = typeof data.content === 'string' ? data.content : '';
          const messageType = typeof data.messageType === 'string' ? data.messageType : 'TEXT';
          const replyTo = typeof data.replyTo === 'string' ? data.replyTo : undefined;
          const clientMessageId = typeof data.id === 'string' ? data.id : undefined;

          if (!content.trim()) return;

          const saved = await createMessage({
            id: clientMessageId,
            roomId,
            senderId: session.userId,
            senderName: session.userName,
            content,
            type: messageType,
            replyTo,
          });

          if (!saved) return;
          broadcastToRoom(roomId, { type: 'CHAT_MESSAGE', message: saved });

          // Notify room members who are currently on another screen/room
          const room = await getRoomById(roomId);
          if (room) {
            await notifyOffscreenRoomMembers(roomId, room.name, saved, session.userId);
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
          broadcastToRoom(
            roomId,
            {
              type: 'TYPING_INDICATOR',
              userId: session.userId,
              userName: session.userName,
              isTyping,
            },
            ws
          );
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

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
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
