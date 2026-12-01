import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  BotType,
  Message,
  MessageStatus,
  MessageType,
  PollData,
  Room,
  RoomResource,
  RoomType,
  ThemeType,
  User,
} from '../types.ts';

const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.resolve(process.cwd(), 'data', 'chezadm.db');

const DB_DIR = path.dirname(DB_PATH);
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    is_anonymous INTEGER NOT NULL DEFAULT 0,
    avatar_url TEXT NOT NULL,
    theme TEXT NOT NULL DEFAULT 'light',
    chat_bg TEXT NOT NULL DEFAULT '',
    wa_bot_enabled INTEGER NOT NULL DEFAULT 0,
    wa_bot_webhook TEXT NOT NULL DEFAULT '',
    wa_bot_api_key TEXT NOT NULL DEFAULT '',
    token_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    active_bots TEXT NOT NULL DEFAULT '[]',
    admin_ids TEXT NOT NULL DEFAULT '[]',
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS room_members (
    room_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (room_id, user_id),
    FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    content TEXT NOT NULL,
    timestamp INTEGER NOT NULL,
    type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'SENT',
    is_bot INTEGER NOT NULL DEFAULT 0,
    bot_type TEXT,
    reactions TEXT NOT NULL DEFAULT '{}',
    reply_to TEXT,
    is_edited INTEGER NOT NULL DEFAULT 0,
    is_deleted INTEGER NOT NULL DEFAULT 0,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS room_resources (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'link',
    added_by TEXT NOT NULL,
    added_by_name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_messages_room_time ON messages(room_id, timestamp);
  CREATE INDEX IF NOT EXISTS idx_room_members_user ON room_members(user_id);
  CREATE INDEX IF NOT EXISTS idx_room_resources_room ON room_resources(room_id, created_at);
`);

// Safe column migration for existing databases
const messageCols = db.prepare("PRAGMA table_info('messages')").all() as Array<{ name: string }>;
if (!messageCols.some((c) => c.name === 'is_pinned')) {
  db.exec('ALTER TABLE messages ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0');
}

export interface UserRecord {
  user: User;
  theme: ThemeType;
  chatBg: string;
}

const VALID_THEMES: ReadonlySet<string> = new Set(['light', 'dark', 'kenya', 'midnight', 'sunset', 'matrix']);
const VALID_BOTS: ReadonlySet<string> = new Set(['MODERATOR', 'MEME', 'TRANSLATOR', 'SUMMARY', 'HELPER']);
const VALID_MSG_TYPES: ReadonlySet<string> = new Set([
  'TEXT',
  'IMAGE',
  'VIDEO',
  'AUDIO',
  'FILE',
  'POLL',
  'SYSTEM',
  'STICKER',
]);

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function generateShortId(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  const bytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    result += chars[bytes[i] % chars.length];
  }
  return result;
}

function generateUniqueUserId(): string {
  const check = db.prepare('SELECT 1 FROM users WHERE id = ?');
  for (let i = 0; i < 10; i++) {
    const candidate = generateShortId(6);
    if (!check.get(candidate)) return candidate;
  }
  return generateShortId(8);
}

function generateUniqueRoomId(): string {
  const check = db.prepare('SELECT 1 FROM rooms WHERE id = ?');
  for (let i = 0; i < 10; i++) {
    const candidate = generateShortId(6);
    if (!check.get(candidate)) return candidate;
  }
  return generateShortId(8);
}

function mapUserRow(row: any): UserRecord {
  return {
    user: {
      id: row.id,
      name: row.name,
      isAnonymous: Boolean(row.is_anonymous),
      avatarUrl: row.avatar_url,
      whatsappBot: {
        enabled: Boolean(row.wa_bot_enabled),
        webhookUrl: row.wa_bot_webhook || '',
        apiKey: row.wa_bot_api_key || '',
      },
    },
    theme: VALID_THEMES.has(row.theme) ? (row.theme as ThemeType) : 'light',
    chatBg: row.chat_bg || '',
  };
}

function mapRoomRow(row: any): Room {
  let activeBots: BotType[] = [];
  let adminIds: string[] = [];
  try {
    activeBots = JSON.parse(row.active_bots || '[]').filter((b: string) => VALID_BOTS.has(b));
  } catch {
    activeBots = [];
  }
  try {
    adminIds = JSON.parse(row.admin_ids || '[]');
  } catch {
    adminIds = [];
  }
  return {
    id: row.id,
    name: row.name,
    type: row.type as RoomType,
    createdBy: row.created_by,
    createdAt: row.created_at,
    activeBots,
    adminIds,
  };
}

function mapMessageRow(row: any): Message {
  let reactions: Record<string, string[]> = {};
  try {
    reactions = JSON.parse(row.reactions || '{}');
  } catch {
    reactions = {};
  }
  return {
    id: row.id,
    roomId: row.room_id,
    senderId: row.sender_id,
    senderName: row.sender_name,
    content: row.content,
    timestamp: row.timestamp,
    type: (VALID_MSG_TYPES.has(row.type) ? row.type : 'TEXT') as MessageType,
    status: (row.status || 'SENT') as MessageStatus,
    isBot: Boolean(row.is_bot),
    botType: row.bot_type ? (row.bot_type as BotType) : undefined,
    reactions,
    replyTo: row.reply_to || undefined,
    isEdited: Boolean(row.is_edited),
    isDeleted: Boolean(row.is_deleted),
    isPinned: Boolean(row.is_pinned),
  };
}

function mapResourceRow(row: any): RoomResource {
  return {
    id: row.id,
    roomId: row.room_id,
    title: row.title,
    url: row.url,
    note: row.note || undefined,
    category: row.category === 'file' || row.category === 'media' ? row.category : 'link',
    addedBy: row.added_by,
    addedByName: row.added_by_name,
    createdAt: row.created_at,
  };
}

export function createUserSession(name: string, avatarUrl?: string): { record: UserRecord; token: string } {
  const cleanName = name.trim().slice(0, 40) || 'Guest';
  const isAnonymous = !name.trim();
  const safeAvatar =
    avatarUrl && (avatarUrl.startsWith('https://') || avatarUrl.startsWith('data:image/'))
      ? avatarUrl
      : `https://api.dicebear.com/9.x/avataaars/svg?seed=${encodeURIComponent(cleanName)}`;

  const id = generateUniqueUserId();
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = Date.now();

  db.prepare(`
    INSERT INTO users (id, name, is_anonymous, avatar_url, theme, chat_bg, token_hash, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'light', '', ?, ?, ?)
  `).run(id, cleanName, isAnonymous ? 1 : 0, safeAvatar, tokenHash, now, now);

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return { record: mapUserRow(row), token };
}

export function getUserByToken(token: string): UserRecord | null {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db.prepare('SELECT * FROM users WHERE token_hash = ?').get(tokenHash);
  return row ? mapUserRow(row) : null;
}

export function updateUserProfile(
  userId: string,
  updates: {
    name?: string;
    avatarUrl?: string;
    theme?: string;
    chatBg?: string;
    whatsappBot?: { enabled?: boolean; webhookUrl?: string; apiKey?: string };
  }
): UserRecord | null {
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as any;
  if (!existing) return null;

  const nextName =
    typeof updates.name === 'string' && updates.name.trim()
      ? updates.name.trim().slice(0, 40)
      : existing.name;

  const nextAvatar =
    typeof updates.avatarUrl === 'string' &&
    (updates.avatarUrl.startsWith('https://') || updates.avatarUrl.startsWith('data:image/'))
      ? updates.avatarUrl
      : existing.avatar_url;

  const nextTheme =
    typeof updates.theme === 'string' && VALID_THEMES.has(updates.theme)
      ? updates.theme
      : existing.theme;

  const nextChatBg =
    typeof updates.chatBg === 'string' &&
    (updates.chatBg === '' || updates.chatBg.startsWith('https://') || updates.chatBg.startsWith('pattern:'))
      ? updates.chatBg
      : existing.chat_bg;

  const nextWaEnabled =
    typeof updates.whatsappBot?.enabled === 'boolean'
      ? updates.whatsappBot.enabled
        ? 1
        : 0
      : existing.wa_bot_enabled;

  const nextWaWebhook =
    typeof updates.whatsappBot?.webhookUrl === 'string'
      ? updates.whatsappBot.webhookUrl.trim().slice(0, 500)
      : existing.wa_bot_webhook;

  const nextWaApiKey =
    typeof updates.whatsappBot?.apiKey === 'string'
      ? updates.whatsappBot.apiKey.trim().slice(0, 500)
      : existing.wa_bot_api_key;

  db.prepare(`
    UPDATE users
    SET name = ?, avatar_url = ?, theme = ?, chat_bg = ?,
        wa_bot_enabled = ?, wa_bot_webhook = ?, wa_bot_api_key = ?, updated_at = ?
    WHERE id = ?
  `).run(
    nextName,
    nextAvatar,
    nextTheme,
    nextChatBg,
    nextWaEnabled,
    nextWaWebhook,
    nextWaApiKey,
    Date.now(),
    userId
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  return updated ? mapUserRow(updated) : null;
}

export function createRoom(userId: string, type: 'PRIVATE' | 'GROUP', customName?: string): Room {
  const id = generateUniqueRoomId();
  const safeType = type === 'GROUP' ? 'GROUP' : 'PRIVATE';
  const name =
    customName && customName.trim()
      ? customName.trim().slice(0, 50)
      : safeType === 'PRIVATE'
        ? 'Private Session'
        : 'Group Space';
  const now = Date.now();
  const adminIds = JSON.stringify([userId]);

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO rooms (id, name, type, created_by, created_at, active_bots, admin_ids)
      VALUES (?, ?, ?, ?, ?, '[]', ?)
    `).run(id, name, safeType, userId, now, adminIds);

    db.prepare(`
      INSERT OR IGNORE INTO room_members (room_id, user_id, joined_at)
      VALUES (?, ?, ?)
    `).run(id, userId, now);
  });

  tx();
  const row = db.prepare('SELECT * FROM rooms WHERE id = ?').get(id);
  return mapRoomRow(row);
}

export function joinRoom(
  roomId: string,
  userId: string
): { room: Room; messages: Message[]; resources: RoomResource[] } | null {
  const cleanId = roomId.trim().toUpperCase();
  const roomRow = db.prepare('SELECT * FROM rooms WHERE id = ?').get(cleanId) as any;
  if (!roomRow) return null;

  db.prepare(`
    INSERT OR IGNORE INTO room_members (room_id, user_id, joined_at)
    VALUES (?, ?, ?)
  `).run(cleanId, userId, Date.now());

  const messageRows = db
    .prepare('SELECT * FROM messages WHERE room_id = ? ORDER BY timestamp ASC LIMIT 250')
    .all(cleanId);

  const resourceRows = db
    .prepare('SELECT * FROM room_resources WHERE room_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(cleanId);

  return {
    room: mapRoomRow(roomRow),
    messages: messageRows.map(mapMessageRow),
    resources: resourceRows.map(mapResourceRow),
  };
}

export function isRoomMember(roomId: string, userId: string): boolean {
  const cleanId = roomId.trim().toUpperCase();
  const row = db
    .prepare('SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?')
    .get(cleanId, userId);
  return Boolean(row);
}

export function getRoomMemberIds(roomId: string): string[] {
  const cleanId = roomId.trim().toUpperCase();
  const rows = db
    .prepare('SELECT user_id FROM room_members WHERE room_id = ?')
    .all(cleanId) as Array<{ user_id: string }>;
  return rows.map((r) => r.user_id);
}

export function getRoomWithMessages(
  roomId: string,
  userId: string
): { room: Room; messages: Message[]; resources: RoomResource[] } | null {
  const cleanId = roomId.trim().toUpperCase();
  if (!isRoomMember(cleanId, userId)) return null;
  const roomRow = db.prepare('SELECT * FROM rooms WHERE id = ?').get(cleanId);
  if (!roomRow) return null;
  const messageRows = db
    .prepare('SELECT * FROM messages WHERE room_id = ? ORDER BY timestamp ASC LIMIT 250')
    .all(cleanId);
  const resourceRows = db
    .prepare('SELECT * FROM room_resources WHERE room_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(cleanId);
  return {
    room: mapRoomRow(roomRow),
    messages: messageRows.map(mapMessageRow),
    resources: resourceRows.map(mapResourceRow),
  };
}

export function getRoomById(roomId: string): Room | null {
  const row = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId.trim().toUpperCase());
  return row ? mapRoomRow(row) : null;
}

export function listUserRooms(userId: string): Room[] {
  const rows = db
    .prepare(`
      SELECT r.* FROM rooms r
      INNER JOIN room_members rm ON rm.room_id = r.id
      WHERE rm.user_id = ?
      ORDER BY r.created_at DESC
      LIMIT 25
    `)
    .all(userId);
  return rows.map(mapRoomRow);
}

export function renameRoom(roomId: string, userId: string, newName: string): Room | null {
  const cleanId = roomId.trim().toUpperCase();
  const roomRow = db.prepare('SELECT * FROM rooms WHERE id = ?').get(cleanId) as any;
  if (!roomRow) return null;

  const room = mapRoomRow(roomRow);
  if (!room.adminIds.includes(userId)) {
    return null;
  }

  const trimmed = newName.trim().slice(0, 50);
  if (!trimmed) return null;

  db.prepare('UPDATE rooms SET name = ? WHERE id = ?').run(trimmed, cleanId);
  const updated = db.prepare('SELECT * FROM rooms WHERE id = ?').get(cleanId);
  return updated ? mapRoomRow(updated) : null;
}

export function updateRoomBots(roomId: string, userId: string, activeBots: string[]): Room | null {
  const cleanId = roomId.trim().toUpperCase();
  const roomRow = db.prepare('SELECT * FROM rooms WHERE id = ?').get(cleanId) as any;
  if (!roomRow) return null;

  const room = mapRoomRow(roomRow);
  if (!room.adminIds.includes(userId)) {
    return null;
  }

  const sanitizedBots = [...new Set(activeBots.filter((b) => VALID_BOTS.has(b)))];
  db.prepare('UPDATE rooms SET active_bots = ? WHERE id = ?').run(JSON.stringify(sanitizedBots), cleanId);

  const updated = db.prepare('SELECT * FROM rooms WHERE id = ?').get(cleanId);
  return updated ? mapRoomRow(updated) : null;
}

export function createMessage(params: {
  id?: string;
  roomId: string;
  senderId: string;
  senderName: string;
  content: string;
  type?: string;
  replyTo?: string;
  isBot?: boolean;
  botType?: string;
}): Message | null {
  const cleanRoomId = params.roomId.trim().toUpperCase();
  if (!params.isBot && !isRoomMember(cleanRoomId, params.senderId)) {
    return null;
  }

  const msgId = params.id && typeof params.id === 'string' ? params.id : crypto.randomUUID();
  const existing = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId);
  if (existing) {
    return mapMessageRow(existing);
  }

  const safeType = params.type && VALID_MSG_TYPES.has(params.type) ? params.type : 'TEXT';
  const now = Date.now();

  db.prepare(`
    INSERT INTO messages (
      id, room_id, sender_id, sender_name, content, timestamp, type, status, is_bot, bot_type, reactions, reply_to, is_edited, is_deleted, is_pinned
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SENT', ?, ?, '{}', ?, 0, 0, 0)
  `).run(
    msgId,
    cleanRoomId,
    params.senderId,
    params.senderName,
    params.content,
    now,
    safeType,
    params.isBot ? 1 : 0,
    params.botType || null,
    params.replyTo || null
  );

  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId);
  return mapMessageRow(row);
}

export function editMessage(roomId: string, messageId: string, userId: string, newContent: string): Message | null {
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!isRoomMember(cleanRoomId, userId)) return null;

  const row = db
    .prepare('SELECT * FROM messages WHERE id = ? AND room_id = ?')
    .get(messageId, cleanRoomId) as any;
  if (!row || row.sender_id !== userId || row.is_deleted || row.type === 'POLL') return null;

  const trimmed = newContent.trim();
  if (!trimmed) return null;

  db.prepare('UPDATE messages SET content = ?, is_edited = 1 WHERE id = ? AND room_id = ?').run(
    trimmed,
    messageId,
    cleanRoomId
  );

  const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
  return updated ? mapMessageRow(updated) : null;
}

export function deleteMessage(roomId: string, messageId: string, userId: string): Message | null {
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!isRoomMember(cleanRoomId, userId)) return null;

  const row = db
    .prepare('SELECT * FROM messages WHERE id = ? AND room_id = ?')
    .get(messageId, cleanRoomId) as any;
  if (!row || row.sender_id !== userId) return null;

  db.prepare(
    "UPDATE messages SET content = 'This message was deleted', is_deleted = 1, is_pinned = 0 WHERE id = ? AND room_id = ?"
  ).run(messageId, cleanRoomId);

  const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
  return updated ? mapMessageRow(updated) : null;
}

export function togglePinMessage(roomId: string, messageId: string, userId: string): Message | null {
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!isRoomMember(cleanRoomId, userId)) return null;

  const row = db
    .prepare('SELECT * FROM messages WHERE id = ? AND room_id = ?')
    .get(messageId, cleanRoomId) as any;
  if (!row || row.is_deleted) return null;

  const nextPinned = row.is_pinned ? 0 : 1;
  db.prepare('UPDATE messages SET is_pinned = ? WHERE id = ? AND room_id = ?').run(
    nextPinned,
    messageId,
    cleanRoomId
  );

  const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
  return updated ? mapMessageRow(updated) : null;
}

export function votePoll(roomId: string, messageId: string, userId: string, optionId: string): Message | null {
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!isRoomMember(cleanRoomId, userId)) return null;

  const tx = db.transaction(() => {
    const row = db
      .prepare('SELECT * FROM messages WHERE id = ? AND room_id = ?')
      .get(messageId, cleanRoomId) as any;
    if (!row || row.is_deleted || row.type !== 'POLL') return null;

    let poll: PollData;
    try {
      poll = JSON.parse(row.content);
    } catch {
      return null;
    }

    if (!Array.isArray(poll.options) || !poll.options.some((o) => o.id === optionId)) {
      return null;
    }

    const alreadyVotedThisOption = poll.options
      .find((o) => o.id === optionId)
      ?.votes.includes(userId);

    const updatedOptions = poll.options.map((opt) => {
      const cleanedVotes = opt.votes.filter((uid) => uid !== userId);
      if (opt.id === optionId && !alreadyVotedThisOption) {
        return { ...opt, votes: [...cleanedVotes, userId] };
      }
      return { ...opt, votes: cleanedVotes };
    });

    const nextContent = JSON.stringify({ ...poll, options: updatedOptions });
    db.prepare('UPDATE messages SET content = ? WHERE id = ? AND room_id = ?').run(
      nextContent,
      messageId,
      cleanRoomId
    );
    const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
    return updated ? mapMessageRow(updated) : null;
  });

  return tx();
}

export function toggleReaction(roomId: string, messageId: string, userId: string, emoji: string): Message | null {
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!isRoomMember(cleanRoomId, userId)) return null;
  if (!emoji || emoji.length > 16) return null;

  const row = db
    .prepare('SELECT * FROM messages WHERE id = ? AND room_id = ?')
    .get(messageId, cleanRoomId) as any;
  if (!row || row.is_deleted) return null;

  let reactions: Record<string, string[]> = {};
  try {
    reactions = JSON.parse(row.reactions || '{}');
  } catch {
    reactions = {};
  }

  const users = Array.isArray(reactions[emoji]) ? reactions[emoji] : [];
  if (users.includes(userId)) {
    const filtered = users.filter((id) => id !== userId);
    if (filtered.length === 0) {
      delete reactions[emoji];
    } else {
      reactions[emoji] = filtered;
    }
  } else {
    reactions[emoji] = [...users, userId];
  }

  db.prepare('UPDATE messages SET reactions = ? WHERE id = ? AND room_id = ?').run(
    JSON.stringify(reactions),
    messageId,
    cleanRoomId
  );

  const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
  return updated ? mapMessageRow(updated) : null;
}

export function listRoomResources(roomId: string, userId: string): RoomResource[] | null {
  const cleanId = roomId.trim().toUpperCase();
  if (!isRoomMember(cleanId, userId)) return null;
  const rows = db
    .prepare('SELECT * FROM room_resources WHERE room_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(cleanId);
  return rows.map(mapResourceRow);
}

export function addRoomResource(
  roomId: string,
  userId: string,
  userName: string,
  input: { title: string; url: string; note?: string }
): RoomResource | null {
  const cleanId = roomId.trim().toUpperCase();
  if (!isRoomMember(cleanId, userId)) return null;

  const title = input.title.trim().slice(0, 120);
  const url = input.url.trim().slice(0, 1000);
  const note = (input.note || '').trim().slice(0, 300);

  if (!title || !url) return null;

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
  } catch {
    return null;
  }

  const id = crypto.randomUUID();
  const now = Date.now();

  db.prepare(`
    INSERT INTO room_resources (id, room_id, title, url, note, category, added_by, added_by_name, created_at)
    VALUES (?, ?, ?, ?, ?, 'link', ?, ?, ?)
  `).run(id, cleanId, title, url, note, userId, userName, now);

  const row = db.prepare('SELECT * FROM room_resources WHERE id = ?').get(id);
  return row ? mapResourceRow(row) : null;
}

export function deleteRoomResource(roomId: string, resourceId: string, userId: string): boolean {
  const cleanId = roomId.trim().toUpperCase();
  if (!isRoomMember(cleanId, userId)) return false;

  const resourceRow = db
    .prepare('SELECT * FROM room_resources WHERE id = ? AND room_id = ?')
    .get(resourceId, cleanId) as any;
  if (!resourceRow) return false;

  const room = getRoomById(cleanId);
  const isAdmin = room ? room.adminIds.includes(userId) : false;
  if (resourceRow.added_by !== userId && !isAdmin) return false;

  const res = db
    .prepare('DELETE FROM room_resources WHERE id = ? AND room_id = ?')
    .run(resourceId, cleanId);
  return res.changes > 0;
}
