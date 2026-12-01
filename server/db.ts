import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import type { PoolClient } from 'pg';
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

export interface UserRecord {
  user: User;
  theme: ThemeType;
  chatBg: string;
}

interface SqlExecutor {
  get<T = any>(sql: string, params?: unknown[]): Promise<T | undefined>;
  all<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number }>;
}

let pgPool: Pool | null = null;
let sqliteDb: any = null;
let initPromise: Promise<void> | null = null;

function convertPlaceholders(sql: string): string {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

function getPostgresSslConfig(connectionString: string): false | { rejectUnauthorized: boolean } {
  if (
    connectionString.includes('sslmode=disable') ||
    connectionString.includes('ssl=false')
  ) {
    return false;
  }
  if (
    connectionString.includes('sslmode=require') ||
    connectionString.includes('ssl=true')
  ) {
    return { rejectUnauthorized: false };
  }
  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      return false;
    }
    // Render external Postgres URLs (*.render.com) require TLS;
    // internal Render hostnames (e.g. dpg-xxxx-a) have no dots and communicate over private network without TLS.
    if (host.includes('.')) {
      return { rejectUnauthorized: false };
    }
    return false;
  } catch {
    return { rejectUnauthorized: false };
  }
}

export function isPostgresMode(): boolean {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim());
}

export async function initDb(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (databaseUrl) {
      pgPool = new Pool({
        connectionString: databaseUrl,
        ssl: getPostgresSslConfig(databaseUrl),
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 15000,
      });
      pgPool.on('error', (err) => {
        console.error('Unexpected PostgreSQL pool error:', err.message);
      });

      await pgPool.query(`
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
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS rooms (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          type TEXT NOT NULL,
          created_by TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          active_bots TEXT NOT NULL DEFAULT '[]',
          admin_ids TEXT NOT NULL DEFAULT '[]',
          FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS room_members (
          room_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          joined_at BIGINT NOT NULL,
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
          timestamp BIGINT NOT NULL,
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
          created_at BIGINT NOT NULL,
          FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_messages_room_time ON messages(room_id, timestamp);
        CREATE INDEX IF NOT EXISTS idx_room_members_user ON room_members(user_id);
        CREATE INDEX IF NOT EXISTS idx_room_resources_room ON room_resources(room_id, created_at);

        ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_pinned INTEGER NOT NULL DEFAULT 0;
      `);
      return;
    }

    const { default: Database } = await import('better-sqlite3');
    const dbPath = process.env.DATABASE_PATH
      ? path.resolve(process.env.DATABASE_PATH)
      : path.resolve(process.cwd(), 'data', 'chezadm.db');

    const dbDir = path.dirname(dbPath);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }

    sqliteDb = new Database(dbPath);
    sqliteDb.pragma('journal_mode = WAL');
    sqliteDb.pragma('foreign_keys = ON');

    sqliteDb.exec(`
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
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        active_bots TEXT NOT NULL DEFAULT '[]',
        admin_ids TEXT NOT NULL DEFAULT '[]',
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS room_members (
        room_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        joined_at BIGINT NOT NULL,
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
        timestamp BIGINT NOT NULL,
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
        created_at BIGINT NOT NULL,
        FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_room_time ON messages(room_id, timestamp);
      CREATE INDEX IF NOT EXISTS idx_room_members_user ON room_members(user_id);
      CREATE INDEX IF NOT EXISTS idx_room_resources_room ON room_resources(room_id, created_at);
    `);

    const messageCols = sqliteDb.prepare("PRAGMA table_info('messages')").all() as Array<{ name: string }>;
    if (!messageCols.some((c) => c.name === 'is_pinned')) {
      sqliteDb.exec('ALTER TABLE messages ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0');
    }
  })();
  return initPromise;
}

function createPgClientExecutor(client: PoolClient): SqlExecutor {
  return {
    async get<T = any>(sql: string, params: unknown[] = []): Promise<T | undefined> {
      const res = await client.query(convertPlaceholders(sql), params);
      return res.rows[0] as T | undefined;
    },
    async all<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await client.query(convertPlaceholders(sql), params);
      return res.rows as T[];
    },
    async run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
      const res = await client.query(convertPlaceholders(sql), params);
      return { changes: res.rowCount ?? 0 };
    },
  };
}

function getDefaultExecutor(): SqlExecutor {
  if (pgPool) {
    const pool = pgPool;
    return {
      async get<T = any>(sql: string, params: unknown[] = []): Promise<T | undefined> {
        const res = await pool.query(convertPlaceholders(sql), params);
        return res.rows[0] as T | undefined;
      },
      async all<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
        const res = await pool.query(convertPlaceholders(sql), params);
        return res.rows as T[];
      },
      async run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
        const res = await pool.query(convertPlaceholders(sql), params);
        return { changes: res.rowCount ?? 0 };
      },
    };
  }
  if (sqliteDb) {
    const db = sqliteDb;
    return {
      async get<T = any>(sql: string, params: unknown[] = []): Promise<T | undefined> {
        return db.prepare(sql).get(...params) as T | undefined;
      },
      async all<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
        return db.prepare(sql).all(...params) as T[];
      },
      async run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
        const info = db.prepare(sql).run(...params);
        return { changes: info.changes };
      },
    };
  }
  throw new Error('Database not initialized. Call initDb() first.');
}

async function withTransaction<T>(fn: (exec: SqlExecutor) => Promise<T>): Promise<T> {
  await initDb();
  if (pgPool) {
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(createPgClientExecutor(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
  if (sqliteDb) {
    const exec = getDefaultExecutor();
    sqliteDb.exec('BEGIN IMMEDIATE');
    try {
      const result = await fn(exec);
      sqliteDb.exec('COMMIT');
      return result;
    } catch (err) {
      sqliteDb.exec('ROLLBACK');
      throw err;
    }
  }
  throw new Error('Database not initialized.');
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

async function generateUniqueUserId(exec: SqlExecutor): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const candidate = generateShortId(6);
    const exists = await exec.get('SELECT 1 FROM users WHERE id = ?', [candidate]);
    if (!exists) return candidate;
  }
  return generateShortId(8);
}

async function generateUniqueRoomId(exec: SqlExecutor): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const candidate = generateShortId(6);
    const exists = await exec.get('SELECT 1 FROM rooms WHERE id = ?', [candidate]);
    if (!exists) return candidate;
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
    createdAt: Number(row.created_at),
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
    timestamp: Number(row.timestamp),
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
    createdAt: Number(row.created_at),
  };
}

export async function createUserSession(
  name: string,
  avatarUrl?: string
): Promise<{ record: UserRecord; token: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanName = name.trim().slice(0, 40) || 'Guest';
  const isAnonymous = !name.trim();
  const safeAvatar =
    avatarUrl && (avatarUrl.startsWith('https://') || avatarUrl.startsWith('data:image/'))
      ? avatarUrl
      : `https://api.dicebear.com/9.x/avataaars/svg?seed=${encodeURIComponent(cleanName)}`;

  const id = await generateUniqueUserId(exec);
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = Date.now();

  await exec.run(
    `INSERT INTO users (id, name, is_anonymous, avatar_url, theme, chat_bg, token_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'light', '', ?, ?, ?)`,
    [id, cleanName, isAnonymous ? 1 : 0, safeAvatar, tokenHash, now, now]
  );

  const row = await exec.get('SELECT * FROM users WHERE id = ?', [id]);
  return { record: mapUserRow(row), token };
}

export async function getUserByToken(token: string): Promise<UserRecord | null> {
  if (!token) return null;
  await initDb();
  const exec = getDefaultExecutor();
  const tokenHash = hashToken(token);
  const row = await exec.get('SELECT * FROM users WHERE token_hash = ?', [tokenHash]);
  return row ? mapUserRow(row) : null;
}

export async function updateUserProfile(
  userId: string,
  updates: {
    name?: string;
    avatarUrl?: string;
    theme?: string;
    chatBg?: string;
    whatsappBot?: { enabled?: boolean; webhookUrl?: string; apiKey?: string };
  }
): Promise<UserRecord | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const existing = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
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

  await exec.run(
    `UPDATE users
     SET name = ?, avatar_url = ?, theme = ?, chat_bg = ?,
         wa_bot_enabled = ?, wa_bot_webhook = ?, wa_bot_api_key = ?, updated_at = ?
     WHERE id = ?`,
    [
      nextName,
      nextAvatar,
      nextTheme,
      nextChatBg,
      nextWaEnabled,
      nextWaWebhook,
      nextWaApiKey,
      Date.now(),
      userId,
    ]
  );

  const updated = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
  return updated ? mapUserRow(updated) : null;
}

export async function createRoom(
  userId: string,
  type: 'PRIVATE' | 'GROUP',
  customName?: string
): Promise<Room> {
  return withTransaction(async (exec) => {
    const id = await generateUniqueRoomId(exec);
    const safeType = type === 'GROUP' ? 'GROUP' : 'PRIVATE';
    const name =
      customName && customName.trim()
        ? customName.trim().slice(0, 50)
        : safeType === 'PRIVATE'
          ? 'Private Session'
          : 'Group Space';
    const now = Date.now();
    const adminIds = JSON.stringify([userId]);

    await exec.run(
      `INSERT INTO rooms (id, name, type, created_by, created_at, active_bots, admin_ids)
       VALUES (?, ?, ?, ?, ?, '[]', ?)`,
      [id, name, safeType, userId, now, adminIds]
    );

    await exec.run(
      `INSERT INTO room_members (room_id, user_id, joined_at)
       VALUES (?, ?, ?)
       ON CONFLICT (room_id, user_id) DO NOTHING`,
      [id, userId, now]
    );

    const row = await exec.get('SELECT * FROM rooms WHERE id = ?', [id]);
    return mapRoomRow(row);
  });
}

export async function joinRoom(
  roomId: string,
  userId: string
): Promise<{ room: Room; messages: Message[]; resources: RoomResource[] } | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  const roomRow = await exec.get('SELECT * FROM rooms WHERE id = ?', [cleanId]);
  if (!roomRow) return null;

  await exec.run(
    `INSERT INTO room_members (room_id, user_id, joined_at)
     VALUES (?, ?, ?)
     ON CONFLICT (room_id, user_id) DO NOTHING`,
    [cleanId, userId, Date.now()]
  );

  const messageRows = await exec.all(
    'SELECT * FROM messages WHERE room_id = ? ORDER BY timestamp ASC LIMIT 250',
    [cleanId]
  );

  const resourceRows = await exec.all(
    'SELECT * FROM room_resources WHERE room_id = ? ORDER BY created_at DESC LIMIT 100',
    [cleanId]
  );

  return {
    room: mapRoomRow(roomRow),
    messages: messageRows.map(mapMessageRow),
    resources: resourceRows.map(mapResourceRow),
  };
}

export async function isRoomMember(roomId: string, userId: string): Promise<boolean> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  const row = await exec.get('SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?', [
    cleanId,
    userId,
  ]);
  return Boolean(row);
}

export async function getRoomMemberIds(roomId: string): Promise<string[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  const rows = await exec.all<{ user_id: string }>(
    'SELECT user_id FROM room_members WHERE room_id = ?',
    [cleanId]
  );
  return rows.map((r) => r.user_id);
}

export async function getRoomWithMessages(
  roomId: string,
  userId: string
): Promise<{ room: Room; messages: Message[]; resources: RoomResource[] } | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanId, userId))) return null;
  const roomRow = await exec.get('SELECT * FROM rooms WHERE id = ?', [cleanId]);
  if (!roomRow) return null;
  const messageRows = await exec.all(
    'SELECT * FROM messages WHERE room_id = ? ORDER BY timestamp ASC LIMIT 250',
    [cleanId]
  );
  const resourceRows = await exec.all(
    'SELECT * FROM room_resources WHERE room_id = ? ORDER BY created_at DESC LIMIT 100',
    [cleanId]
  );
  return {
    room: mapRoomRow(roomRow),
    messages: messageRows.map(mapMessageRow),
    resources: resourceRows.map(mapResourceRow),
  };
}

export async function getRoomById(roomId: string): Promise<Room | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get('SELECT * FROM rooms WHERE id = ?', [roomId.trim().toUpperCase()]);
  return row ? mapRoomRow(row) : null;
}

export async function listUserRooms(userId: string): Promise<Room[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all(
    `SELECT r.* FROM rooms r
     INNER JOIN room_members rm ON rm.room_id = r.id
     WHERE rm.user_id = ?
     ORDER BY r.created_at DESC
     LIMIT 25`,
    [userId]
  );
  return rows.map(mapRoomRow);
}

export async function renameRoom(roomId: string, userId: string, newName: string): Promise<Room | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  const roomRow = await exec.get('SELECT * FROM rooms WHERE id = ?', [cleanId]);
  if (!roomRow) return null;

  const room = mapRoomRow(roomRow);
  if (!room.adminIds.includes(userId)) {
    return null;
  }

  const trimmed = newName.trim().slice(0, 50);
  if (!trimmed) return null;

  await exec.run('UPDATE rooms SET name = ? WHERE id = ?', [trimmed, cleanId]);
  const updated = await exec.get('SELECT * FROM rooms WHERE id = ?', [cleanId]);
  return updated ? mapRoomRow(updated) : null;
}

export async function updateRoomBots(
  roomId: string,
  userId: string,
  activeBots: string[]
): Promise<Room | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  const roomRow = await exec.get('SELECT * FROM rooms WHERE id = ?', [cleanId]);
  if (!roomRow) return null;

  const room = mapRoomRow(roomRow);
  if (!room.adminIds.includes(userId)) {
    return null;
  }

  const sanitizedBots = [...new Set(activeBots.filter((b) => VALID_BOTS.has(b)))];
  await exec.run('UPDATE rooms SET active_bots = ? WHERE id = ?', [
    JSON.stringify(sanitizedBots),
    cleanId,
  ]);

  const updated = await exec.get('SELECT * FROM rooms WHERE id = ?', [cleanId]);
  return updated ? mapRoomRow(updated) : null;
}

export async function createMessage(params: {
  id?: string;
  roomId: string;
  senderId: string;
  senderName: string;
  content: string;
  type?: string;
  replyTo?: string;
  isBot?: boolean;
  botType?: string;
}): Promise<Message | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanRoomId = params.roomId.trim().toUpperCase();
  if (!params.isBot && !(await isRoomMember(cleanRoomId, params.senderId))) {
    return null;
  }

  const msgId = params.id && typeof params.id === 'string' ? params.id : crypto.randomUUID();
  const existing = await exec.get('SELECT * FROM messages WHERE id = ?', [msgId]);
  if (existing) {
    return mapMessageRow(existing);
  }

  const safeType = params.type && VALID_MSG_TYPES.has(params.type) ? params.type : 'TEXT';
  const now = Date.now();

  await exec.run(
    `INSERT INTO messages (
       id, room_id, sender_id, sender_name, content, timestamp, type, status, is_bot, bot_type, reactions, reply_to, is_edited, is_deleted, is_pinned
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SENT', ?, ?, '{}', ?, 0, 0, 0)`,
    [
      msgId,
      cleanRoomId,
      params.senderId,
      params.senderName,
      params.content,
      now,
      safeType,
      params.isBot ? 1 : 0,
      params.botType || null,
      params.replyTo || null,
    ]
  );

  const row = await exec.get('SELECT * FROM messages WHERE id = ?', [msgId]);
  return mapMessageRow(row);
}

export async function editMessage(
  roomId: string,
  messageId: string,
  userId: string,
  newContent: string
): Promise<Message | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanRoomId, userId))) return null;

  const row = await exec.get('SELECT * FROM messages WHERE id = ? AND room_id = ?', [
    messageId,
    cleanRoomId,
  ]);
  if (!row || row.sender_id !== userId || row.is_deleted || row.type === 'POLL') return null;

  const trimmed = newContent.trim();
  if (!trimmed) return null;

  await exec.run('UPDATE messages SET content = ?, is_edited = 1 WHERE id = ? AND room_id = ?', [
    trimmed,
    messageId,
    cleanRoomId,
  ]);

  const updated = await exec.get('SELECT * FROM messages WHERE id = ?', [messageId]);
  return updated ? mapMessageRow(updated) : null;
}

export async function deleteMessage(
  roomId: string,
  messageId: string,
  userId: string
): Promise<Message | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanRoomId, userId))) return null;

  const row = await exec.get('SELECT * FROM messages WHERE id = ? AND room_id = ?', [
    messageId,
    cleanRoomId,
  ]);
  if (!row || row.sender_id !== userId) return null;

  await exec.run(
    "UPDATE messages SET content = 'This message was deleted', is_deleted = 1, is_pinned = 0 WHERE id = ? AND room_id = ?",
    [messageId, cleanRoomId]
  );

  const updated = await exec.get('SELECT * FROM messages WHERE id = ?', [messageId]);
  return updated ? mapMessageRow(updated) : null;
}

export async function togglePinMessage(
  roomId: string,
  messageId: string,
  userId: string
): Promise<Message | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanRoomId, userId))) return null;

  const row = await exec.get('SELECT * FROM messages WHERE id = ? AND room_id = ?', [
    messageId,
    cleanRoomId,
  ]);
  if (!row || row.is_deleted) return null;

  const nextPinned = row.is_pinned ? 0 : 1;
  await exec.run('UPDATE messages SET is_pinned = ? WHERE id = ? AND room_id = ?', [
    nextPinned,
    messageId,
    cleanRoomId,
  ]);

  const updated = await exec.get('SELECT * FROM messages WHERE id = ?', [messageId]);
  return updated ? mapMessageRow(updated) : null;
}

export async function votePoll(
  roomId: string,
  messageId: string,
  userId: string,
  optionId: string
): Promise<Message | null> {
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanRoomId, userId))) return null;

  return withTransaction(async (exec) => {
    const selectSql = pgPool
      ? 'SELECT * FROM messages WHERE id = ? AND room_id = ? FOR UPDATE'
      : 'SELECT * FROM messages WHERE id = ? AND room_id = ?';
    const row = await exec.get(selectSql, [messageId, cleanRoomId]);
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
    await exec.run('UPDATE messages SET content = ? WHERE id = ? AND room_id = ?', [
      nextContent,
      messageId,
      cleanRoomId,
    ]);
    const updated = await exec.get('SELECT * FROM messages WHERE id = ?', [messageId]);
    return updated ? mapMessageRow(updated) : null;
  });
}

export async function toggleReaction(
  roomId: string,
  messageId: string,
  userId: string,
  emoji: string
): Promise<Message | null> {
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanRoomId, userId))) return null;
  if (!emoji || emoji.length > 16) return null;

  return withTransaction(async (exec) => {
    const selectSql = pgPool
      ? 'SELECT * FROM messages WHERE id = ? AND room_id = ? FOR UPDATE'
      : 'SELECT * FROM messages WHERE id = ? AND room_id = ?';
    const row = await exec.get(selectSql, [messageId, cleanRoomId]);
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

    await exec.run('UPDATE messages SET reactions = ? WHERE id = ? AND room_id = ?', [
      JSON.stringify(reactions),
      messageId,
      cleanRoomId,
    ]);

    const updated = await exec.get('SELECT * FROM messages WHERE id = ?', [messageId]);
    return updated ? mapMessageRow(updated) : null;
  });
}

export async function listRoomResources(roomId: string, userId: string): Promise<RoomResource[] | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanId, userId))) return null;
  const rows = await exec.all(
    'SELECT * FROM room_resources WHERE room_id = ? ORDER BY created_at DESC LIMIT 100',
    [cleanId]
  );
  return rows.map(mapResourceRow);
}

export async function addRoomResource(
  roomId: string,
  userId: string,
  userName: string,
  input: { title: string; url: string; note?: string }
): Promise<RoomResource | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanId, userId))) return null;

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

  await exec.run(
    `INSERT INTO room_resources (id, room_id, title, url, note, category, added_by, added_by_name, created_at)
     VALUES (?, ?, ?, ?, ?, 'link', ?, ?, ?)`,
    [id, cleanId, title, url, note, userId, userName, now]
  );

  const row = await exec.get('SELECT * FROM room_resources WHERE id = ?', [id]);
  return row ? mapResourceRow(row) : null;
}

export async function deleteRoomResource(
  roomId: string,
  resourceId: string,
  userId: string
): Promise<boolean> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanId, userId))) return false;

  const resourceRow = await exec.get(
    'SELECT * FROM room_resources WHERE id = ? AND room_id = ?',
    [resourceId, cleanId]
  );
  if (!resourceRow) return false;

  const room = await getRoomById(cleanId);
  const isAdmin = room ? room.adminIds.includes(userId) : false;
  if (resourceRow.added_by !== userId && !isAdmin) return false;

  const res = await exec.run('DELETE FROM room_resources WHERE id = ? AND room_id = ?', [
    resourceId,
    cleanId,
  ]);
  return res.changes > 0;
}
