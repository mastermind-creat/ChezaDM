import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { validatePublicHttpUrl } from './mediaAndPush.ts';
import { isReservedUsername } from './admin.ts';
import { ensureTrustSchemaPg, ensureTrustSchemaSqlite } from './trust-schema.ts';
import { LATEST_CHANGELOG_ID } from '../changelog.ts';
import {
  CURATED_VIDEO_THEMES,
  MONETIZATION_PRICING,
  findCuratedVideoThemeById,
  findCuratedVideoThemeByValue,
  isCuratedVideoAssetUrl,
} from '../shared/constants/videoThemes.ts';
import {
  BUBBLE_STYLES,
  DEFAULT_BUBBLE_STYLE_ID,
  findBubbleStyleById,
} from '../shared/constants/bubbleStyles.ts';
import type {
  BotType,
  CallDirection,
  CallLogEntry,
  ChatUserProfile,
  CommunityUser,
  DuelData,
  EligibleAddGroupSummary,
  FriendRelationshipStatus,
  IcebreakerData,
  LinkPreviewData,
  Message,
  MessageMeta,
  MessageStatus,
  MessageType,
  Moment,
  MomentAudience,
  MomentViewer,
  MonetizationItemType,
  MonetizationStatus,
  MutualGroupSummary,
  FriendRequestSummary,
  FriendSummary,
  PlatformRevenueEntry,
  PlatformRevenueSummary,
  PollData,
  Room,
  RoomJoinRequest,
  RoomLastMessageSummary,
  RoomMemberSummary,
  RoomReadReceipt,
  RoomResource,
  ScheduledMessage,
  RoomType,
  SplitData,
  StarredMessageItem,
  ThemeType,
  TimerData,
  TriviaData,
  User,
  WalletLedgerType,
  WalletPayoutMethod,
  WalletSummary,
  WalletTransactionItem,
} from '../types.ts';

export interface UserRecord {
  user: User;
  theme: ThemeType;
  chatBg: string;
}

export interface FriendLists {
  friends: FriendSummary[];
  incomingRequests: FriendRequestSummary[];
  outgoingRequests: FriendRequestSummary[];
}

export type FriendRequestCreationStatus =
  | 'CREATED'
  | 'INVALID_USERNAME'
  | 'ACCOUNT_REQUIRED'
  | 'NOT_FOUND'
  | 'SELF'
  | 'ANONYMOUS'
  | 'ALREADY_FRIENDS'
  | 'ALREADY_PENDING'
  | 'INCOMING_REQUEST'
  | 'BLOCKED';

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

function getDatabaseHost(connectionString: string): string {
  try {
    return new URL(connectionString).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function safePostgresErrorMessage(error: unknown, connectionString: string): string {
  let message = error instanceof Error ? error.message : String(error);
  try {
    const url = new URL(connectionString);
    for (const secret of [
      connectionString,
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

function isRenderInternalDatabaseUrl(connectionString: string): boolean {
  const host = getDatabaseHost(connectionString);
  return Boolean(host && !host.includes('.') && host !== 'localhost');
}

export function isPostgresMode(): boolean {
  return Boolean(pgPool);
}

export async function checkDbConnection(): Promise<void> {
  await initDb();
  if (pgPool) {
    await pgPool.query('SELECT 1');
    return;
  }
  if (sqliteDb) {
    sqliteDb.prepare('SELECT 1').get();
    return;
  }
  throw new Error('Database not initialized.');
}

export async function initDb(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    const isHostedOnRender = process.env.RENDER === 'true';

    if (databaseUrl && isRenderInternalDatabaseUrl(databaseUrl) && !isHostedOnRender) {
      console.warn(
        `Render internal DATABASE_URL host "${getDatabaseHost(databaseUrl)}" is only reachable inside Render. Falling back to local SQLite for preview.`
      );
    } else if (databaseUrl) {
      const candidatePool = new Pool({
        connectionString: databaseUrl,
        ssl: getPostgresSslConfig(databaseUrl),
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 15000,
      });
      candidatePool.on('error', (err) => {
        console.error('Unexpected PostgreSQL pool error:', safePostgresErrorMessage(err, databaseUrl));
      });

      const retryDelaysMs = [1000, 2000, 4000];
      for (let attempt = 0; ; attempt += 1) {
        let client: PoolClient | undefined;
        const attemptStartedAt = Date.now();
        try {
          client = await candidatePool.connect();
          console.info(
            `PostgreSQL connection established in ${Date.now() - attemptStartedAt}ms (attempt ${attempt + 1}).`
          );
          const schemaStartedAt = Date.now();
          await client.query(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          username TEXT,
          username_lower TEXT,
          email TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          location TEXT NOT NULL DEFAULT '',
          bio TEXT NOT NULL DEFAULT '',
          password_hash TEXT NOT NULL DEFAULT '',
          is_anonymous INTEGER NOT NULL DEFAULT 0,
          avatar_url TEXT NOT NULL,
          vibe TEXT NOT NULL DEFAULT '',
          theme TEXT NOT NULL DEFAULT 'light',
          chat_bg TEXT NOT NULL DEFAULT '',
          wa_bot_enabled INTEGER NOT NULL DEFAULT 0,
          wa_bot_webhook TEXT NOT NULL DEFAULT '',
          wa_bot_api_key TEXT NOT NULL DEFAULT '',
          e2ee_public_key TEXT NOT NULL DEFAULT '',
          e2ee_key_fingerprint TEXT NOT NULL DEFAULT '',
          e2ee_key_backup TEXT NOT NULL DEFAULT '',
          e2ee_key_updated_at BIGINT NOT NULL DEFAULT 0,
          e2ee_sync_mode TEXT NOT NULL DEFAULT 'all_devices',
          e2ee_synced_bundle TEXT NOT NULL DEFAULT '',
          e2ee_passkey_vault TEXT NOT NULL DEFAULT '',
          seen_changelog_id TEXT NOT NULL DEFAULT '',
          totp_enabled INTEGER NOT NULL DEFAULT 0,
          totp_secret TEXT NOT NULL DEFAULT '',
          totp_pending_secret TEXT NOT NULL DEFAULT '',
          totp_backup_codes TEXT NOT NULL DEFAULT '[]',
          totp_last_step BIGINT NOT NULL DEFAULT 0,
          token_hash TEXT UNIQUE,
          last_seen BIGINT NOT NULL DEFAULT 0,
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_oauth_accounts (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          provider TEXT NOT NULL,
          provider_account_id TEXT NOT NULL,
          email TEXT NOT NULL DEFAULT '',
          created_at BIGINT NOT NULL,
          UNIQUE (provider, provider_account_id),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS user_passkeys (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          public_key TEXT NOT NULL,
          counter BIGINT NOT NULL DEFAULT 0,
          device_type TEXT NOT NULL DEFAULT '',
          backed_up INTEGER NOT NULL DEFAULT 0,
          transports TEXT NOT NULL DEFAULT '[]',
          label TEXT NOT NULL DEFAULT 'Passkey',
          created_at BIGINT NOT NULL,
          last_used_at BIGINT NOT NULL DEFAULT 0,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS user_sessions (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          expires_at BIGINT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS password_reset_otps (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          email_lower TEXT NOT NULL,
          otp_hash TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 5,
          expires_at BIGINT NOT NULL,
          used_at BIGINT,
          created_at BIGINT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS friendships (
          user_a_id TEXT NOT NULL,
          user_b_id TEXT NOT NULL,
          requested_by TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL,
          PRIMARY KEY (user_a_id, user_b_id),
          FOREIGN KEY (user_a_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (user_b_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS close_friends (
          user_id TEXT NOT NULL,
          friend_id TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          PRIMARY KEY (user_id, friend_id),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (friend_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS moments (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          text TEXT NOT NULL DEFAULT '',
          bg_color TEXT,
          media_content BYTEA,
          media_mime TEXT,
          media_name TEXT,
          duration_sec INTEGER,
          audience TEXT NOT NULL DEFAULT 'FRIENDS',
          reposted_from_user_id TEXT,
          reposted_from_name TEXT,
          reposted_from_username TEXT,
          created_at BIGINT NOT NULL,
          expires_at BIGINT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS moment_reactions (
          moment_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          emoji TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          PRIMARY KEY (moment_id, user_id),
          FOREIGN KEY (moment_id) REFERENCES moments(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS moment_views (
          moment_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          viewed_at BIGINT NOT NULL,
          PRIMARY KEY (moment_id, user_id),
          FOREIGN KEY (moment_id) REFERENCES moments(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS chat_theme_videos (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          media_content BYTEA NOT NULL,
          media_mime TEXT NOT NULL,
          duration_sec INTEGER NOT NULL,
          created_at BIGINT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS chat_theme_images (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          media_content BYTEA NOT NULL,
          media_mime TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS rooms (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          type TEXT NOT NULL,
          created_by TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          active_bots TEXT NOT NULL DEFAULT '[]',
          admin_ids TEXT NOT NULL DEFAULT '[]',
          is_broadcast INTEGER NOT NULL DEFAULT 0,
          requires_approval INTEGER NOT NULL DEFAULT 0,
          allow_member_approval INTEGER NOT NULL DEFAULT 0,
          broadcast_note TEXT NOT NULL DEFAULT '',
          broadcast_empty_since BIGINT,
          is_direct INTEGER NOT NULL DEFAULT 0,
          direct_user_a TEXT,
          direct_user_b TEXT,
          expires_at BIGINT,
          shared_theme TEXT NOT NULL DEFAULT '',
          shared_accent_color TEXT NOT NULL DEFAULT '',
          shared_wallpaper TEXT NOT NULL DEFAULT '',
          shared_theme_by TEXT NOT NULL DEFAULT '',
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

        CREATE TABLE IF NOT EXISTS user_room_prefs (
          user_id TEXT NOT NULL,
          room_id TEXT NOT NULL,
          is_pinned INTEGER NOT NULL DEFAULT 0,
          is_muted INTEGER NOT NULL DEFAULT 0,
          theme TEXT NOT NULL DEFAULT '',
          accent_color TEXT NOT NULL DEFAULT '',
          wallpaper TEXT NOT NULL DEFAULT '',
          updated_at BIGINT NOT NULL,
          PRIMARY KEY (user_id, room_id),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS room_read_receipts (
          room_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          last_read_at BIGINT NOT NULL DEFAULT 0,
          last_delivered_at BIGINT NOT NULL DEFAULT 0,
          PRIMARY KEY (room_id, user_id),
          FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS room_join_requests (
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          user_name TEXT NOT NULL,
          user_avatar TEXT NOT NULL DEFAULT '',
          message TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'PENDING',
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL,
          UNIQUE(room_id, user_id),
          FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS messages (
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL,
          sender_id TEXT NOT NULL,
          sender_name TEXT NOT NULL,
          sender_username TEXT NOT NULL DEFAULT '',
          content TEXT NOT NULL,
          timestamp BIGINT NOT NULL,
          expires_at BIGINT,
          type TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'SENT',
          is_bot INTEGER NOT NULL DEFAULT 0,
          bot_type TEXT,
          reactions TEXT NOT NULL DEFAULT '{}',
          reply_to TEXT,
          is_edited INTEGER NOT NULL DEFAULT 0,
          is_deleted INTEGER NOT NULL DEFAULT 0,
          is_pinned INTEGER NOT NULL DEFAULT 0,
          is_spoiler INTEGER NOT NULL DEFAULT 0,
          notification_mode TEXT NOT NULL DEFAULT 'NORMAL',
          meta TEXT,
          FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS view_once_media (
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL,
          sender_id TEXT NOT NULL,
          name TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          size INTEGER NOT NULL,
          content BYTEA NOT NULL,
          created_at BIGINT NOT NULL,
          expires_at BIGINT NOT NULL,
          FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
          FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS view_once_media_recipients (
          media_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          viewed_at BIGINT,
          PRIMARY KEY (media_id, user_id),
          FOREIGN KEY (media_id) REFERENCES view_once_media(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS scheduled_messages (
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL,
          sender_id TEXT NOT NULL,
          sender_name TEXT NOT NULL,
          sender_username TEXT NOT NULL DEFAULT '',
          message_id TEXT NOT NULL UNIQUE,
          content TEXT NOT NULL,
          reply_to TEXT,
          expires_in_sec INTEGER,
          is_spoiler INTEGER NOT NULL DEFAULT 0,
          send_at BIGINT,
          send_when_online_user_id TEXT,
          status TEXT NOT NULL DEFAULT 'PENDING',
          claim_at BIGINT,
          created_at BIGINT NOT NULL,
          FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
          FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS push_subscriptions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          endpoint TEXT NOT NULL UNIQUE,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          user_agent TEXT NOT NULL DEFAULT '',
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS mobile_push_tokens (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          token TEXT NOT NULL UNIQUE,
          platform TEXT NOT NULL DEFAULT 'android',
          provider TEXT NOT NULL DEFAULT 'expo',
          device_name TEXT NOT NULL DEFAULT '',
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS link_previews (
          url TEXT PRIMARY KEY,
          domain TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          image TEXT NOT NULL DEFAULT '',
          cached_at BIGINT NOT NULL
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

        CREATE TABLE IF NOT EXISTS call_logs (
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL,
          caller_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'RINGING',
          is_direct INTEGER NOT NULL DEFAULT 0,
          started_at BIGINT NOT NULL,
          answered_at BIGINT,
          ended_at BIGINT,
          duration_sec INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
          FOREIGN KEY (caller_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS call_log_participants (
          call_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          role TEXT NOT NULL,
          outcome TEXT NOT NULL DEFAULT 'RINGING',
          seen INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (call_id, user_id),
          FOREIGN KEY (call_id) REFERENCES call_logs(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS starred_messages (
          user_id TEXT NOT NULL,
          room_id TEXT NOT NULL,
          message_id TEXT NOT NULL,
          starred_at BIGINT NOT NULL,
          PRIMARY KEY (user_id, message_id),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
          FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS blocked_users (
          blocker_id TEXT NOT NULL,
          blocked_id TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          PRIMARY KEY (blocker_id, blocked_id),
          FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS user_reports (
          id TEXT PRIMARY KEY,
          reporter_id TEXT NOT NULL,
          reported_id TEXT NOT NULL,
          room_id TEXT,
          reason TEXT NOT NULL,
          details TEXT NOT NULL DEFAULT '',
          created_at BIGINT NOT NULL,
          FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (reported_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS user_wallets (
          user_id TEXT PRIMARY KEY,
          currency TEXT NOT NULL DEFAULT 'KES',
          balance_kobo BIGINT NOT NULL DEFAULT 0,
          pending_kobo BIGINT NOT NULL DEFAULT 0,
          total_received_kobo BIGINT NOT NULL DEFAULT 0,
          total_sent_kobo BIGINT NOT NULL DEFAULT 0,
          total_withdrawn_kobo BIGINT NOT NULL DEFAULT 0,
          payout_method TEXT NOT NULL DEFAULT '',
          payout_account_name TEXT NOT NULL DEFAULT '',
          payout_account_number TEXT NOT NULL DEFAULT '',
          payout_bank_code TEXT NOT NULL DEFAULT '',
          paystack_recipient_code TEXT NOT NULL DEFAULT '',
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS tip_transactions (
          id TEXT PRIMARY KEY,
          reference TEXT NOT NULL UNIQUE,
          kind TEXT NOT NULL DEFAULT 'TIP',
          provider TEXT NOT NULL DEFAULT 'PAYSTACK',
          sender_id TEXT NOT NULL,
          recipient_id TEXT NOT NULL,
          room_id TEXT,
          amount_kobo BIGINT NOT NULL,
          currency TEXT NOT NULL DEFAULT 'KES',
          note TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'PENDING',
          channel TEXT NOT NULL DEFAULT '',
          paystack_access_code TEXT NOT NULL DEFAULT '',
          paystack_authorization_url TEXT NOT NULL DEFAULT '',
          credited_at BIGINT,
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL,
          FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS wallet_ledger (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          tx_type TEXT NOT NULL,
          direction TEXT NOT NULL,
          source TEXT NOT NULL DEFAULT 'WALLET',
          amount_kobo BIGINT NOT NULL,
          balance_after_kobo BIGINT NOT NULL,
          currency TEXT NOT NULL DEFAULT 'KES',
          counterparty_id TEXT,
          counterparty_name TEXT NOT NULL DEFAULT '',
          counterparty_username TEXT NOT NULL DEFAULT '',
          reference TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'COMPLETED',
          created_at BIGINT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS wallet_payouts (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          reference TEXT NOT NULL UNIQUE,
          amount_kobo BIGINT NOT NULL,
          currency TEXT NOT NULL DEFAULT 'KES',
          payout_method TEXT NOT NULL,
          account_name TEXT NOT NULL,
          account_number TEXT NOT NULL,
          bank_code TEXT NOT NULL DEFAULT '',
          paystack_recipient_code TEXT NOT NULL DEFAULT '',
          paystack_transfer_code TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'PENDING',
          failure_reason TEXT NOT NULL DEFAULT '',
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS user_unlocked_themes (
          user_id TEXT NOT NULL,
          theme_id TEXT NOT NULL,
          unlocked_via TEXT NOT NULL DEFAULT 'PURCHASE',
          reference TEXT NOT NULL DEFAULT '',
          unlocked_at BIGINT NOT NULL,
          PRIMARY KEY (user_id, theme_id),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS user_unlocked_bubbles (
          user_id TEXT NOT NULL,
          bubble_id TEXT NOT NULL,
          unlocked_via TEXT NOT NULL DEFAULT 'PURCHASE',
          reference TEXT NOT NULL DEFAULT '',
          unlocked_at BIGINT NOT NULL,
          PRIMARY KEY (user_id, bubble_id),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS platform_revenue (
          id TEXT PRIMARY KEY,
          reference TEXT NOT NULL UNIQUE,
          user_id TEXT NOT NULL,
          item_type TEXT NOT NULL,
          item_id TEXT NOT NULL,
          amount_kobo BIGINT NOT NULL,
          currency TEXT NOT NULL DEFAULT 'KES',
          source TEXT NOT NULL DEFAULT 'PAYSTACK',
          channel TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          created_at BIGINT NOT NULL
        );

        ALTER TABLE users ADD COLUMN IF NOT EXISTS vibe TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS username_lower TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS location TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen BIGINT NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS e2ee_public_key TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS e2ee_key_fingerprint TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS e2ee_key_backup TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS e2ee_key_updated_at BIGINT NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS e2ee_sync_mode TEXT NOT NULL DEFAULT 'all_devices';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS e2ee_synced_bundle TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS e2ee_passkey_vault TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS seen_changelog_id TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS premium_expires_at BIGINT NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS bubble_style TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_pending_secret TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_backup_codes TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last_step BIGINT NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS last_auth_at BIGINT NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_logins INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until BIGINT NOT NULL DEFAULT 0;
        ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS client_type TEXT NOT NULL DEFAULT 'web';
        ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS last_active_at BIGINT NOT NULL DEFAULT 0;
        ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS revoked_at BIGINT;
        CREATE TABLE IF NOT EXISTS admin_audit_log (
          id TEXT PRIMARY KEY,
          at BIGINT NOT NULL,
          actor_id TEXT NOT NULL,
          actor_username TEXT NOT NULL DEFAULT '',
          action TEXT NOT NULL,
          target_type TEXT NOT NULL,
          target_id TEXT NOT NULL DEFAULT '',
          before_json TEXT,
          after_json TEXT,
          ip TEXT NOT NULL DEFAULT '',
          user_agent TEXT NOT NULL DEFAULT '',
          request_id TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_admin_audit_at ON admin_audit_log(at DESC);
        CREATE INDEX IF NOT EXISTS idx_admin_audit_actor ON admin_audit_log(actor_id, at DESC);
        CREATE INDEX IF NOT EXISTS idx_admin_audit_action ON admin_audit_log(action, at DESC);
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS is_archived INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS archived_at BIGINT;
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS join_code TEXT NOT NULL DEFAULT '';
        CREATE INDEX IF NOT EXISTS idx_rooms_join_code ON rooms(join_code);
        ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';
        ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS message_id TEXT;
        ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS message_excerpt TEXT NOT NULL DEFAULT '';
        ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS reviewed_by TEXT;
        ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS reviewed_at BIGINT;
        ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS resolution_note TEXT NOT NULL DEFAULT '';
        CREATE INDEX IF NOT EXISTS idx_user_reports_status ON user_reports(status, created_at DESC);
        CREATE TABLE IF NOT EXISTS paystack_webhook_events (
          id TEXT PRIMARY KEY,
          event_type TEXT NOT NULL DEFAULT '',
          reference TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'processed',
          error_message TEXT NOT NULL DEFAULT '',
          payload_json TEXT NOT NULL DEFAULT '{}',
          received_at BIGINT NOT NULL,
          processed_at BIGINT
        );
        CREATE INDEX IF NOT EXISTS idx_paystack_webhooks_status ON paystack_webhook_events(status, received_at DESC);
        CREATE INDEX IF NOT EXISTS idx_paystack_webhooks_ref ON paystack_webhook_events(reference);
        ALTER TABLE users ADD COLUMN IF NOT EXISTS selected_theme_id TEXT NOT NULL DEFAULT '';
        CREATE TABLE IF NOT EXISTS themes (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'draft',
          tier TEXT NOT NULL DEFAULT 'standard',
          price_kes_subunits INTEGER NOT NULL DEFAULT 0,
          is_free INTEGER NOT NULL DEFAULT 0,
          is_founder_edition INTEGER NOT NULL DEFAULT 0,
          tokens_json TEXT NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          featured INTEGER NOT NULL DEFAULT 0,
          starts_at BIGINT,
          ends_at BIGINT,
          max_supply INTEGER,
          sold_count INTEGER NOT NULL DEFAULT 0,
          created_by TEXT NOT NULL DEFAULT 'system',
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_themes_status_sort ON themes(status, sort_order ASC, created_at ASC);
        CREATE TABLE IF NOT EXISTS theme_versions (
          id TEXT PRIMARY KEY,
          theme_id TEXT NOT NULL,
          version_number INTEGER NOT NULL,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL,
          tier TEXT NOT NULL,
          price_kes_subunits INTEGER NOT NULL,
          is_free INTEGER NOT NULL DEFAULT 0,
          is_founder_edition INTEGER NOT NULL DEFAULT 0,
          tokens_json TEXT NOT NULL,
          change_note TEXT NOT NULL DEFAULT '',
          created_by TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          FOREIGN KEY (theme_id) REFERENCES themes(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_theme_versions_theme ON theme_versions(theme_id, version_number DESC);
        CREATE TABLE IF NOT EXISTS user_themes (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          theme_id TEXT NOT NULL,
          source TEXT NOT NULL DEFAULT 'grant',
          granted_by TEXT,
          reason TEXT NOT NULL DEFAULT '',
          reference TEXT UNIQUE,
          created_at BIGINT NOT NULL,
          UNIQUE(user_id, theme_id),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (theme_id) REFERENCES themes(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_user_themes_user ON user_themes(user_id);
        CREATE INDEX IF NOT EXISTS idx_user_themes_theme ON user_themes(theme_id);
        ALTER TABLE tip_transactions ADD COLUMN IF NOT EXISTS item_type TEXT NOT NULL DEFAULT '';
        ALTER TABLE tip_transactions ADD COLUMN IF NOT EXISTS item_id TEXT NOT NULL DEFAULT '';
        ALTER TABLE tip_transactions ADD COLUMN IF NOT EXISTS refunded_kobo BIGINT NOT NULL DEFAULT 0;
        ALTER TABLE tip_transactions ADD COLUMN IF NOT EXISTS refund_status TEXT NOT NULL DEFAULT '';
        ALTER TABLE paystack_webhook_events ADD COLUMN IF NOT EXISTS reprocessed_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE paystack_webhook_events ADD COLUMN IF NOT EXISTS last_reprocessed_at BIGINT;
        ALTER TABLE paystack_webhook_events ADD COLUMN IF NOT EXISTS last_reprocessed_by TEXT;
        ALTER TABLE wallet_payouts ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'AUTO';
        ALTER TABLE wallet_payouts ADD COLUMN IF NOT EXISTS first_approved_by TEXT;
        ALTER TABLE wallet_payouts ADD COLUMN IF NOT EXISTS first_approved_at BIGINT;
        ALTER TABLE wallet_payouts ADD COLUMN IF NOT EXISTS second_approved_by TEXT;
        ALTER TABLE wallet_payouts ADD COLUMN IF NOT EXISTS second_approved_at BIGINT;
        ALTER TABLE wallet_payouts ADD COLUMN IF NOT EXISTS rejected_by TEXT;
        ALTER TABLE wallet_payouts ADD COLUMN IF NOT EXISTS rejected_at BIGINT;
        ALTER TABLE wallet_payouts ADD COLUMN IF NOT EXISTS rejection_reason TEXT NOT NULL DEFAULT '';
        ALTER TABLE wallet_payouts ADD COLUMN IF NOT EXISTS requires_second_approval INTEGER NOT NULL DEFAULT 0;
        CREATE TABLE IF NOT EXISTS payment_refunds (
          id TEXT PRIMARY KEY,
          transaction_id TEXT NOT NULL,
          reference TEXT NOT NULL,
          idempotency_key TEXT NOT NULL UNIQUE,
          amount_kobo BIGINT NOT NULL,
          currency TEXT NOT NULL DEFAULT 'KES',
          reason TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          paystack_refund_id TEXT NOT NULL DEFAULT '',
          paystack_response_json TEXT NOT NULL DEFAULT '{}',
          requested_by TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_payment_refunds_tx ON payment_refunds(transaction_id, created_at DESC);
        CREATE TABLE IF NOT EXISTS admin_settings (
          key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          updated_by TEXT NOT NULL DEFAULT 'system',
          updated_at BIGINT NOT NULL
        );
        ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS target_type TEXT NOT NULL DEFAULT 'user';
        ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS assignee_id TEXT;
        ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS outcome TEXT NOT NULL DEFAULT '';
        CREATE INDEX IF NOT EXISTS idx_user_reports_assignee ON user_reports(assignee_id, status);
        CREATE TABLE IF NOT EXISTS admin_announcements (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          severity TEXT NOT NULL DEFAULT 'info',
          link_url TEXT NOT NULL DEFAULT '',
          segment TEXT NOT NULL DEFAULT 'all',
          send_push INTEGER NOT NULL DEFAULT 0,
          push_sent_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'active',
          scheduled_for BIGINT,
          published_at BIGINT,
          expires_at BIGINT,
          created_by TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_admin_announcements_status ON admin_announcements(status, published_at DESC);
        CREATE TABLE IF NOT EXISTS bot_configs (
          bot_type TEXT PRIMARY KEY,
          enabled INTEGER NOT NULL DEFAULT 1,
          display_name TEXT NOT NULL,
          system_prompt TEXT NOT NULL,
          daily_quota_per_user INTEGER NOT NULL DEFAULT 50,
          updated_by TEXT NOT NULL DEFAULT 'system',
          updated_at BIGINT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS bot_prompt_versions (
          id TEXT PRIMARY KEY,
          bot_type TEXT NOT NULL,
          version_number INTEGER NOT NULL,
          system_prompt TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          daily_quota_per_user INTEGER NOT NULL DEFAULT 50,
          change_note TEXT NOT NULL DEFAULT '',
          created_by TEXT NOT NULL,
          created_at BIGINT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_bot_prompt_versions_bot ON bot_prompt_versions(bot_type, version_number DESC);
        CREATE TABLE IF NOT EXISTS bot_usage_events (
          id TEXT PRIMARY KEY,
          bot_type TEXT NOT NULL,
          user_id TEXT NOT NULL,
          room_id TEXT,
          day_key TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'success',
          created_at BIGINT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_bot_usage_day ON bot_usage_events(bot_type, day_key);
        CREATE INDEX IF NOT EXISTS idx_bot_usage_user_day ON bot_usage_events(user_id, bot_type, day_key);
        ALTER TABLE users ALTER COLUMN token_hash DROP NOT NULL;
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS is_broadcast INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS requires_approval INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS allow_member_approval INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS broadcast_note TEXT NOT NULL DEFAULT '';
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS broadcast_empty_since BIGINT;
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS is_direct INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS direct_user_a TEXT;
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS direct_user_b TEXT;
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS expires_at BIGINT;
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS shared_theme TEXT NOT NULL DEFAULT '';
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS shared_accent_color TEXT NOT NULL DEFAULT '';
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS shared_wallpaper TEXT NOT NULL DEFAULT '';
        ALTER TABLE rooms ADD COLUMN IF NOT EXISTS shared_theme_by TEXT NOT NULL DEFAULT '';
        ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_pinned INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_spoiler INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE messages ADD COLUMN IF NOT EXISTS meta TEXT;
        ALTER TABLE messages ADD COLUMN IF NOT EXISTS expires_at BIGINT;
        ALTER TABLE messages ADD COLUMN IF NOT EXISTS sender_username TEXT NOT NULL DEFAULT '';
        ALTER TABLE messages ADD COLUMN IF NOT EXISTS sender_bubble_style TEXT NOT NULL DEFAULT '';
        ALTER TABLE messages ADD COLUMN IF NOT EXISTS notification_mode TEXT NOT NULL DEFAULT 'NORMAL';
        ALTER TABLE room_read_receipts ADD COLUMN IF NOT EXISTS last_delivered_at BIGINT NOT NULL DEFAULT 0;
        ALTER TABLE moments ADD COLUMN IF NOT EXISTS bg_color TEXT;
        ALTER TABLE moments ADD COLUMN IF NOT EXISTS duration_sec INTEGER;
        ALTER TABLE moments ADD COLUMN IF NOT EXISTS reposted_from_user_id TEXT;
        ALTER TABLE moments ADD COLUMN IF NOT EXISTS reposted_from_name TEXT;
        ALTER TABLE moments ADD COLUMN IF NOT EXISTS reposted_from_username TEXT;
        ALTER TABLE user_room_prefs ADD COLUMN IF NOT EXISTS cleared_at BIGINT NOT NULL DEFAULT 0;
        ALTER TABLE user_room_prefs ADD COLUMN IF NOT EXISTS theme TEXT NOT NULL DEFAULT '';

        CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users(username_lower);
        CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users(LOWER(email));
        CREATE INDEX IF NOT EXISTS idx_friendships_user_a ON friendships(user_a_id, status);
        CREATE INDEX IF NOT EXISTS idx_friendships_user_b ON friendships(user_b_id, status);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_direct_pair
          ON rooms(direct_user_a, direct_user_b) WHERE is_direct = 1;
        CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id);
        CREATE INDEX IF NOT EXISTS idx_user_oauth_accounts_user ON user_oauth_accounts(user_id);
        CREATE INDEX IF NOT EXISTS idx_user_passkeys_user ON user_passkeys(user_id);
        CREATE INDEX IF NOT EXISTS idx_password_reset_otps_email ON password_reset_otps(email_lower, created_at);
        CREATE INDEX IF NOT EXISTS idx_password_reset_otps_user ON password_reset_otps(user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_messages_room_time ON messages(room_id, timestamp);
        CREATE INDEX IF NOT EXISTS idx_moments_expiry ON moments(expires_at);
        CREATE INDEX IF NOT EXISTS idx_moments_owner_expiry ON moments(user_id, expires_at);
        CREATE INDEX IF NOT EXISTS idx_moment_reactions_moment ON moment_reactions(moment_id);
        CREATE INDEX IF NOT EXISTS idx_moment_views_moment ON moment_views(moment_id, viewed_at);
        CREATE INDEX IF NOT EXISTS idx_moment_views_user ON moment_views(user_id);
        CREATE INDEX IF NOT EXISTS idx_view_once_media_expiry ON view_once_media(expires_at);
        CREATE INDEX IF NOT EXISTS idx_view_once_recipients_user ON view_once_media_recipients(user_id, viewed_at);
        CREATE INDEX IF NOT EXISTS idx_scheduled_messages_due ON scheduled_messages(status, send_at);
        CREATE INDEX IF NOT EXISTS idx_scheduled_messages_online ON scheduled_messages(status, send_when_online_user_id);
        CREATE INDEX IF NOT EXISTS idx_messages_expires ON messages(expires_at);
        CREATE INDEX IF NOT EXISTS idx_room_members_user ON room_members(user_id);
        CREATE INDEX IF NOT EXISTS idx_user_room_prefs_user ON user_room_prefs(user_id);
        CREATE INDEX IF NOT EXISTS idx_room_read_receipts_room ON room_read_receipts(room_id);
        CREATE INDEX IF NOT EXISTS idx_room_resources_room ON room_resources(room_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_join_requests_room_status ON room_join_requests(room_id, status);
        CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id);
        CREATE INDEX IF NOT EXISTS idx_mobile_push_tokens_user ON mobile_push_tokens(user_id);
        CREATE INDEX IF NOT EXISTS idx_call_logs_room_time ON call_logs(room_id, started_at);
        CREATE INDEX IF NOT EXISTS idx_call_log_participants_user ON call_log_participants(user_id, seen);
        CREATE INDEX IF NOT EXISTS idx_starred_messages_user ON starred_messages(user_id, starred_at);
        CREATE INDEX IF NOT EXISTS idx_chat_theme_videos_user ON chat_theme_videos(user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_chat_theme_images_user ON chat_theme_images(user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_platform_revenue_time ON platform_revenue(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_blocked_users_blocked ON blocked_users(blocked_id);
        CREATE INDEX IF NOT EXISTS idx_user_reports_reported ON user_reports(reported_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_tip_transactions_sender ON tip_transactions(sender_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_tip_transactions_recipient ON tip_transactions(recipient_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user_time ON wallet_ledger(user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_wallet_payouts_user_time ON wallet_payouts(user_id, created_at);
      `);
          await enablePostgresRls(client, ['admin_audit_log']);
          await enablePostgresRls(client, ['paystack_webhook_events']);
          await enablePostgresRls(client, ['themes', 'theme_versions', 'user_themes']);
          await enablePostgresRls(client, ['payment_refunds', 'admin_settings']);
          await enablePostgresRls(client, ['admin_announcements', 'bot_configs', 'bot_prompt_versions', 'bot_usage_events']);
          await ensureTrustSchemaPg(client, enablePostgresRls);
          console.info(
            `PostgreSQL startup schema initialized in ${Date.now() - schemaStartedAt}ms (attempt ${attempt + 1}).`
          );
          client.release();
          pgPool = candidatePool;
          return;
        } catch (err: any) {
          client?.release(err);
          const errorCode = err?.code || 'unknown error';
          const errorMessage = safePostgresErrorMessage(err, databaseUrl);
          if (attempt >= retryDelaysMs.length) {
            await candidatePool.end().catch(() => {});
            pgPool = null;
            if (isHostedOnRender || process.env.NODE_ENV === 'production') {
              console.error(
                `PostgreSQL startup failed after ${Date.now() - attemptStartedAt}ms on final attempt (${errorCode}): ${errorMessage}`
              );
              throw err;
            }
            console.warn(
              `PostgreSQL unavailable in preview after ${attempt + 1} attempts (${errorCode}): ${errorMessage}. Falling back to local SQLite.`
            );
            break;
          }
          const delayMs = retryDelaysMs[attempt];
          console.warn(
            `PostgreSQL startup attempt ${attempt + 1} failed after ${Date.now() - attemptStartedAt}ms (${errorCode}): ${errorMessage}. Retrying in ${delayMs}ms.`
          );
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    }

    // better-sqlite3 is an optional dependency: hosted deploys run on PostgreSQL, so a host whose
    // Node ABI has no prebuilt binary still installs and boots. Local/preview SQLite mode needs it.
    const sqliteModule = await import('better-sqlite3').catch(() => null);
    if (!sqliteModule) {
      throw new Error(
        'SQLite mode requires the optional better-sqlite3 package, which is unavailable on this runtime. Set DATABASE_URL to use PostgreSQL or install better-sqlite3 locally.'
      );
    }
    const Database = sqliteModule.default;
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
        username TEXT,
        username_lower TEXT,
        email TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        location TEXT NOT NULL DEFAULT '',
        bio TEXT NOT NULL DEFAULT '',
        password_hash TEXT NOT NULL DEFAULT '',
        is_anonymous INTEGER NOT NULL DEFAULT 0,
        avatar_url TEXT NOT NULL,
        vibe TEXT NOT NULL DEFAULT '',
        theme TEXT NOT NULL DEFAULT 'light',
        chat_bg TEXT NOT NULL DEFAULT '',
        wa_bot_enabled INTEGER NOT NULL DEFAULT 0,
        wa_bot_webhook TEXT NOT NULL DEFAULT '',
        wa_bot_api_key TEXT NOT NULL DEFAULT '',
        e2ee_public_key TEXT NOT NULL DEFAULT '',
        e2ee_key_fingerprint TEXT NOT NULL DEFAULT '',
        e2ee_key_backup TEXT NOT NULL DEFAULT '',
        e2ee_key_updated_at BIGINT NOT NULL DEFAULT 0,
        e2ee_sync_mode TEXT NOT NULL DEFAULT 'all_devices',
        e2ee_synced_bundle TEXT NOT NULL DEFAULT '',
        e2ee_passkey_vault TEXT NOT NULL DEFAULT '',
        seen_changelog_id TEXT NOT NULL DEFAULT '',
        totp_enabled INTEGER NOT NULL DEFAULT 0,
        totp_secret TEXT NOT NULL DEFAULT '',
        totp_pending_secret TEXT NOT NULL DEFAULT '',
        totp_backup_codes TEXT NOT NULL DEFAULT '[]',
        totp_last_step BIGINT NOT NULL DEFAULT 0,
        token_hash TEXT UNIQUE,
        last_seen BIGINT NOT NULL DEFAULT 0,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_oauth_accounts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        provider_account_id TEXT NOT NULL,
        email TEXT NOT NULL DEFAULT '',
        created_at BIGINT NOT NULL,
        UNIQUE (provider, provider_account_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS user_passkeys (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        public_key TEXT NOT NULL,
        counter BIGINT NOT NULL DEFAULT 0,
        device_type TEXT NOT NULL DEFAULT '',
        backed_up INTEGER NOT NULL DEFAULT 0,
        transports TEXT NOT NULL DEFAULT '[]',
        label TEXT NOT NULL DEFAULT 'Passkey',
        created_at BIGINT NOT NULL,
        last_used_at BIGINT NOT NULL DEFAULT 0,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS user_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        expires_at BIGINT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS password_reset_otps (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        email_lower TEXT NOT NULL,
        otp_hash TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 5,
        expires_at BIGINT NOT NULL,
        used_at BIGINT,
        created_at BIGINT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS friendships (
        user_a_id TEXT NOT NULL,
        user_b_id TEXT NOT NULL,
        requested_by TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        PRIMARY KEY (user_a_id, user_b_id),
        FOREIGN KEY (user_a_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (user_b_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS close_friends (
        user_id TEXT NOT NULL,
        friend_id TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        PRIMARY KEY (user_id, friend_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (friend_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS moments (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        text TEXT NOT NULL DEFAULT '',
        bg_color TEXT,
        media_content BLOB,
        media_mime TEXT,
        media_name TEXT,
        duration_sec INTEGER,
        audience TEXT NOT NULL DEFAULT 'FRIENDS',
        reposted_from_user_id TEXT,
        reposted_from_name TEXT,
        reposted_from_username TEXT,
        created_at BIGINT NOT NULL,
        expires_at BIGINT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS moment_reactions (
        moment_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        emoji TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        PRIMARY KEY (moment_id, user_id),
        FOREIGN KEY (moment_id) REFERENCES moments(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS moment_views (
        moment_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        viewed_at BIGINT NOT NULL,
        PRIMARY KEY (moment_id, user_id),
        FOREIGN KEY (moment_id) REFERENCES moments(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS chat_theme_videos (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        media_content BLOB NOT NULL,
        media_mime TEXT NOT NULL,
        duration_sec INTEGER NOT NULL,
        created_at BIGINT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS chat_theme_images (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        media_content BLOB NOT NULL,
        media_mime TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        active_bots TEXT NOT NULL DEFAULT '[]',
        admin_ids TEXT NOT NULL DEFAULT '[]',
        is_broadcast INTEGER NOT NULL DEFAULT 0,
        requires_approval INTEGER NOT NULL DEFAULT 0,
        allow_member_approval INTEGER NOT NULL DEFAULT 0,
        broadcast_note TEXT NOT NULL DEFAULT '',
        broadcast_empty_since BIGINT,
        is_direct INTEGER NOT NULL DEFAULT 0,
        direct_user_a TEXT,
        direct_user_b TEXT,
        expires_at BIGINT,
        shared_theme TEXT NOT NULL DEFAULT '',
        shared_accent_color TEXT NOT NULL DEFAULT '',
        shared_wallpaper TEXT NOT NULL DEFAULT '',
        shared_theme_by TEXT NOT NULL DEFAULT '',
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

      CREATE TABLE IF NOT EXISTS user_room_prefs (
        user_id TEXT NOT NULL,
        room_id TEXT NOT NULL,
        is_pinned INTEGER NOT NULL DEFAULT 0,
        is_muted INTEGER NOT NULL DEFAULT 0,
        theme TEXT NOT NULL DEFAULT '',
        accent_color TEXT NOT NULL DEFAULT '',
        wallpaper TEXT NOT NULL DEFAULT '',
        cleared_at BIGINT NOT NULL DEFAULT 0,
        updated_at BIGINT NOT NULL,
        PRIMARY KEY (user_id, room_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS room_read_receipts (
        room_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        last_read_at BIGINT NOT NULL DEFAULT 0,
        last_delivered_at BIGINT NOT NULL DEFAULT 0,
        PRIMARY KEY (room_id, user_id),
        FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS room_join_requests (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_avatar TEXT NOT NULL DEFAULT '',
        message TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        UNIQUE(room_id, user_id),
        FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        sender_name TEXT NOT NULL,
        sender_username TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        timestamp BIGINT NOT NULL,
        expires_at BIGINT,
        type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'SENT',
        is_bot INTEGER NOT NULL DEFAULT 0,
        bot_type TEXT,
        reactions TEXT NOT NULL DEFAULT '{}',
        reply_to TEXT,
        is_edited INTEGER NOT NULL DEFAULT 0,
        is_deleted INTEGER NOT NULL DEFAULT 0,
        is_pinned INTEGER NOT NULL DEFAULT 0,
        is_spoiler INTEGER NOT NULL DEFAULT 0,
        notification_mode TEXT NOT NULL DEFAULT 'NORMAL',
        meta TEXT,
        FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS view_once_media (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size INTEGER NOT NULL,
        content BLOB NOT NULL,
        created_at BIGINT NOT NULL,
        expires_at BIGINT NOT NULL,
        FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
        FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS view_once_media_recipients (
        media_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        viewed_at BIGINT,
        PRIMARY KEY (media_id, user_id),
        FOREIGN KEY (media_id) REFERENCES view_once_media(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS scheduled_messages (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        sender_name TEXT NOT NULL,
        sender_username TEXT NOT NULL DEFAULT '',
        message_id TEXT NOT NULL UNIQUE,
        content TEXT NOT NULL,
        reply_to TEXT,
        expires_in_sec INTEGER,
        is_spoiler INTEGER NOT NULL DEFAULT 0,
        send_at BIGINT,
        send_when_online_user_id TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        claim_at BIGINT,
        created_at BIGINT NOT NULL,
        FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
        FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        user_agent TEXT NOT NULL DEFAULT '',
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS mobile_push_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        token TEXT NOT NULL UNIQUE,
        platform TEXT NOT NULL DEFAULT 'android',
        provider TEXT NOT NULL DEFAULT 'expo',
        device_name TEXT NOT NULL DEFAULT '',
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS link_previews (
        url TEXT PRIMARY KEY,
        domain TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        image TEXT NOT NULL DEFAULT '',
        cached_at BIGINT NOT NULL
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

      CREATE TABLE IF NOT EXISTS call_logs (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL,
        caller_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'RINGING',
        is_direct INTEGER NOT NULL DEFAULT 0,
        started_at BIGINT NOT NULL,
        answered_at BIGINT,
        ended_at BIGINT,
        duration_sec INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
        FOREIGN KEY (caller_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS call_log_participants (
        call_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL,
        outcome TEXT NOT NULL DEFAULT 'RINGING',
        seen INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (call_id, user_id),
        FOREIGN KEY (call_id) REFERENCES call_logs(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS starred_messages (
        user_id TEXT NOT NULL,
        room_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        starred_at BIGINT NOT NULL,
        PRIMARY KEY (user_id, message_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
        FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS blocked_users (
        blocker_id TEXT NOT NULL,
        blocked_id TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        PRIMARY KEY (blocker_id, blocked_id),
        FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS user_reports (
        id TEXT PRIMARY KEY,
        reporter_id TEXT NOT NULL,
        reported_id TEXT NOT NULL,
        room_id TEXT,
        reason TEXT NOT NULL,
        details TEXT NOT NULL DEFAULT '',
        created_at BIGINT NOT NULL,
        FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (reported_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS user_wallets (
        user_id TEXT PRIMARY KEY,
        currency TEXT NOT NULL DEFAULT 'KES',
        balance_kobo BIGINT NOT NULL DEFAULT 0,
        pending_kobo BIGINT NOT NULL DEFAULT 0,
        total_received_kobo BIGINT NOT NULL DEFAULT 0,
        total_sent_kobo BIGINT NOT NULL DEFAULT 0,
        total_withdrawn_kobo BIGINT NOT NULL DEFAULT 0,
        payout_method TEXT NOT NULL DEFAULT '',
        payout_account_name TEXT NOT NULL DEFAULT '',
        payout_account_number TEXT NOT NULL DEFAULT '',
        payout_bank_code TEXT NOT NULL DEFAULT '',
        paystack_recipient_code TEXT NOT NULL DEFAULT '',
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS tip_transactions (
        id TEXT PRIMARY KEY,
        reference TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL DEFAULT 'TIP',
        provider TEXT NOT NULL DEFAULT 'PAYSTACK',
        sender_id TEXT NOT NULL,
        recipient_id TEXT NOT NULL,
        room_id TEXT,
        amount_kobo BIGINT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'KES',
        note TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'PENDING',
        channel TEXT NOT NULL DEFAULT '',
        paystack_access_code TEXT NOT NULL DEFAULT '',
        paystack_authorization_url TEXT NOT NULL DEFAULT '',
        credited_at BIGINT,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS wallet_ledger (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        tx_type TEXT NOT NULL,
        direction TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'WALLET',
        amount_kobo BIGINT NOT NULL,
        balance_after_kobo BIGINT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'KES',
        counterparty_id TEXT,
        counterparty_name TEXT NOT NULL DEFAULT '',
        counterparty_username TEXT NOT NULL DEFAULT '',
        reference TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'COMPLETED',
        created_at BIGINT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS wallet_payouts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        reference TEXT NOT NULL UNIQUE,
        amount_kobo BIGINT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'KES',
        payout_method TEXT NOT NULL,
        account_name TEXT NOT NULL,
        account_number TEXT NOT NULL,
        bank_code TEXT NOT NULL DEFAULT '',
        paystack_recipient_code TEXT NOT NULL DEFAULT '',
        paystack_transfer_code TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'PENDING',
        failure_reason TEXT NOT NULL DEFAULT '',
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_password_reset_otps_email ON password_reset_otps(email_lower, created_at);
      CREATE INDEX IF NOT EXISTS idx_password_reset_otps_user ON password_reset_otps(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_friendships_user_a ON friendships(user_a_id, status);
      CREATE INDEX IF NOT EXISTS idx_friendships_user_b ON friendships(user_b_id, status);
      CREATE INDEX IF NOT EXISTS idx_messages_room_time ON messages(room_id, timestamp);
      CREATE INDEX IF NOT EXISTS idx_moments_expiry ON moments(expires_at);
      CREATE INDEX IF NOT EXISTS idx_moments_owner_expiry ON moments(user_id, expires_at);
      CREATE INDEX IF NOT EXISTS idx_moment_reactions_moment ON moment_reactions(moment_id);
      CREATE INDEX IF NOT EXISTS idx_moment_views_moment ON moment_views(moment_id, viewed_at);
      CREATE INDEX IF NOT EXISTS idx_moment_views_user ON moment_views(user_id);
      CREATE INDEX IF NOT EXISTS idx_view_once_media_expiry ON view_once_media(expires_at);
      CREATE INDEX IF NOT EXISTS idx_view_once_recipients_user ON view_once_media_recipients(user_id, viewed_at);
      CREATE INDEX IF NOT EXISTS idx_scheduled_messages_due ON scheduled_messages(status, send_at);
      CREATE INDEX IF NOT EXISTS idx_scheduled_messages_online ON scheduled_messages(status, send_when_online_user_id);
      CREATE INDEX IF NOT EXISTS idx_room_members_user ON room_members(user_id);
      CREATE INDEX IF NOT EXISTS idx_user_room_prefs_user ON user_room_prefs(user_id);
      CREATE INDEX IF NOT EXISTS idx_room_read_receipts_room ON room_read_receipts(room_id);
      CREATE INDEX IF NOT EXISTS idx_room_resources_room ON room_resources(room_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_join_requests_room_status ON room_join_requests(room_id, status);
      CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id);
      CREATE INDEX IF NOT EXISTS idx_mobile_push_tokens_user ON mobile_push_tokens(user_id);
      CREATE INDEX IF NOT EXISTS idx_call_logs_room_time ON call_logs(room_id, started_at);
      CREATE INDEX IF NOT EXISTS idx_call_log_participants_user ON call_log_participants(user_id, seen);
      CREATE INDEX IF NOT EXISTS idx_starred_messages_user ON starred_messages(user_id, starred_at);
      CREATE INDEX IF NOT EXISTS idx_chat_theme_videos_user ON chat_theme_videos(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_chat_theme_images_user ON chat_theme_images(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_blocked_users_blocked ON blocked_users(blocked_id);
      CREATE INDEX IF NOT EXISTS idx_user_reports_reported ON user_reports(reported_id, created_at);
      CREATE TABLE IF NOT EXISTS user_unlocked_themes (
        user_id TEXT NOT NULL,
        theme_id TEXT NOT NULL,
        unlocked_via TEXT NOT NULL DEFAULT 'PURCHASE',
        reference TEXT NOT NULL DEFAULT '',
        unlocked_at BIGINT NOT NULL,
        PRIMARY KEY (user_id, theme_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS user_unlocked_bubbles (
        user_id TEXT NOT NULL,
        bubble_id TEXT NOT NULL,
        unlocked_via TEXT NOT NULL DEFAULT 'PURCHASE',
        reference TEXT NOT NULL DEFAULT '',
        unlocked_at BIGINT NOT NULL,
        PRIMARY KEY (user_id, bubble_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS platform_revenue (
        id TEXT PRIMARY KEY,
        reference TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL,
        item_type TEXT NOT NULL,
        item_id TEXT NOT NULL,
        amount_kobo BIGINT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'KES',
        source TEXT NOT NULL DEFAULT 'PAYSTACK',
        channel TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        created_at BIGINT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_tip_transactions_sender ON tip_transactions(sender_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_tip_transactions_recipient ON tip_transactions(recipient_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user_time ON wallet_ledger(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_wallet_payouts_user_time ON wallet_payouts(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_platform_revenue_time ON platform_revenue(created_at DESC);
    `);

    const userCols = sqliteDb.prepare("PRAGMA table_info('users')").all() as Array<{ name: string }>;
    if (!userCols.some((c) => c.name === 'vibe')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN vibe TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'username')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN username TEXT');
    }
    if (!userCols.some((c) => c.name === 'username_lower')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN username_lower TEXT');
    }
    if (!userCols.some((c) => c.name === 'email')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'phone')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'location')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN location TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'bio')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'password_hash')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'last_seen')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN last_seen BIGINT NOT NULL DEFAULT 0');
    }
    if (!userCols.some((c) => c.name === 'e2ee_public_key')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN e2ee_public_key TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'e2ee_key_fingerprint')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN e2ee_key_fingerprint TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'e2ee_key_backup')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN e2ee_key_backup TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'e2ee_key_updated_at')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN e2ee_key_updated_at BIGINT NOT NULL DEFAULT 0');
    }
    if (!userCols.some((c) => c.name === 'e2ee_sync_mode')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN e2ee_sync_mode TEXT NOT NULL DEFAULT 'all_devices'");
    }
    if (!userCols.some((c) => c.name === 'e2ee_synced_bundle')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN e2ee_synced_bundle TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'e2ee_passkey_vault')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN e2ee_passkey_vault TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'seen_changelog_id')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN seen_changelog_id TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'premium_expires_at')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN premium_expires_at BIGINT NOT NULL DEFAULT 0');
    }
    if (!userCols.some((c) => c.name === 'bubble_style')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN bubble_style TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'totp_enabled')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0');
    }
    if (!userCols.some((c) => c.name === 'totp_secret')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN totp_secret TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'totp_pending_secret')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN totp_pending_secret TEXT NOT NULL DEFAULT ''");
    }
    if (!userCols.some((c) => c.name === 'totp_backup_codes')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN totp_backup_codes TEXT NOT NULL DEFAULT '[]'");
    }
    if (!userCols.some((c) => c.name === 'totp_last_step')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN totp_last_step BIGINT NOT NULL DEFAULT 0');
    }
    if (!userCols.some((c) => c.name === 'role')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
    }
    if (!userCols.some((c) => c.name === 'status')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
    }
    if (!userCols.some((c) => c.name === 'must_change_password')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0');
    }
    if (!userCols.some((c) => c.name === 'last_auth_at')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN last_auth_at BIGINT NOT NULL DEFAULT 0');
    }
    if (!userCols.some((c) => c.name === 'failed_logins')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN failed_logins INTEGER NOT NULL DEFAULT 0');
    }
    if (!userCols.some((c) => c.name === 'locked_until')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN locked_until BIGINT NOT NULL DEFAULT 0');
    }
    const sessionCols = sqliteDb.prepare("PRAGMA table_info('user_sessions')").all() as Array<{ name: string }>;
    if (!sessionCols.some((c) => c.name === 'client_type')) {
      sqliteDb.exec("ALTER TABLE user_sessions ADD COLUMN client_type TEXT NOT NULL DEFAULT 'web'");
    }
    if (!sessionCols.some((c) => c.name === 'last_active_at')) {
      sqliteDb.exec('ALTER TABLE user_sessions ADD COLUMN last_active_at BIGINT NOT NULL DEFAULT 0');
    }
    if (!sessionCols.some((c) => c.name === 'revoked_at')) {
      sqliteDb.exec('ALTER TABLE user_sessions ADD COLUMN revoked_at BIGINT');
    }
    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS admin_audit_log (
        id TEXT PRIMARY KEY,
        at BIGINT NOT NULL,
        actor_id TEXT NOT NULL,
        actor_username TEXT NOT NULL DEFAULT '',
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL DEFAULT '',
        before_json TEXT,
        after_json TEXT,
        ip TEXT NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT '',
        request_id TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS idx_admin_audit_at ON admin_audit_log(at DESC);
      CREATE INDEX IF NOT EXISTS idx_admin_audit_actor ON admin_audit_log(actor_id, at DESC);
      CREATE INDEX IF NOT EXISTS idx_admin_audit_action ON admin_audit_log(action, at DESC);
    `);
    const p2RoomCols = sqliteDb.prepare("PRAGMA table_info('rooms')").all() as Array<{ name: string }>;
    if (!p2RoomCols.some((c) => c.name === 'is_archived')) {
      sqliteDb.exec('ALTER TABLE rooms ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0');
    }
    if (!p2RoomCols.some((c) => c.name === 'archived_at')) {
      sqliteDb.exec('ALTER TABLE rooms ADD COLUMN archived_at BIGINT');
    }
    if (!p2RoomCols.some((c) => c.name === 'join_code')) {
      sqliteDb.exec("ALTER TABLE rooms ADD COLUMN join_code TEXT NOT NULL DEFAULT ''");
    }
    sqliteDb.exec('CREATE INDEX IF NOT EXISTS idx_rooms_join_code ON rooms(join_code)');

    const p2ReportCols = sqliteDb.prepare("PRAGMA table_info('user_reports')").all() as Array<{ name: string }>;
    if (!p2ReportCols.some((c) => c.name === 'status')) {
      sqliteDb.exec("ALTER TABLE user_reports ADD COLUMN status TEXT NOT NULL DEFAULT 'open'");
    }
    if (!p2ReportCols.some((c) => c.name === 'message_id')) {
      sqliteDb.exec('ALTER TABLE user_reports ADD COLUMN message_id TEXT');
    }
    if (!p2ReportCols.some((c) => c.name === 'message_excerpt')) {
      sqliteDb.exec("ALTER TABLE user_reports ADD COLUMN message_excerpt TEXT NOT NULL DEFAULT ''");
    }
    if (!p2ReportCols.some((c) => c.name === 'reviewed_by')) {
      sqliteDb.exec('ALTER TABLE user_reports ADD COLUMN reviewed_by TEXT');
    }
    if (!p2ReportCols.some((c) => c.name === 'reviewed_at')) {
      sqliteDb.exec('ALTER TABLE user_reports ADD COLUMN reviewed_at BIGINT');
    }
    if (!p2ReportCols.some((c) => c.name === 'resolution_note')) {
      sqliteDb.exec("ALTER TABLE user_reports ADD COLUMN resolution_note TEXT NOT NULL DEFAULT ''");
    }
    sqliteDb.exec(`
      CREATE INDEX IF NOT EXISTS idx_user_reports_status ON user_reports(status, created_at DESC);
      CREATE TABLE IF NOT EXISTS paystack_webhook_events (
        id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL DEFAULT '',
        reference TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'processed',
        error_message TEXT NOT NULL DEFAULT '',
        payload_json TEXT NOT NULL DEFAULT '{}',
        received_at BIGINT NOT NULL,
        processed_at BIGINT
      );
      CREATE INDEX IF NOT EXISTS idx_paystack_webhooks_status ON paystack_webhook_events(status, received_at DESC);
      CREATE INDEX IF NOT EXISTS idx_paystack_webhooks_ref ON paystack_webhook_events(reference);
    `);
    const p3UserCols = sqliteDb.prepare("PRAGMA table_info('users')").all() as Array<{ name: string }>;
    if (!p3UserCols.some((c) => c.name === 'selected_theme_id')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN selected_theme_id TEXT NOT NULL DEFAULT ''");
    }
    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS themes (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'draft',
        tier TEXT NOT NULL DEFAULT 'standard',
        price_kes_subunits INTEGER NOT NULL DEFAULT 0,
        is_free INTEGER NOT NULL DEFAULT 0,
        is_founder_edition INTEGER NOT NULL DEFAULT 0,
        tokens_json TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        featured INTEGER NOT NULL DEFAULT 0,
        starts_at BIGINT,
        ends_at BIGINT,
        max_supply INTEGER,
        sold_count INTEGER NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL DEFAULT 'system',
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_themes_status_sort ON themes(status, sort_order ASC, created_at ASC);
      CREATE TABLE IF NOT EXISTS theme_versions (
        id TEXT PRIMARY KEY,
        theme_id TEXT NOT NULL,
        version_number INTEGER NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL,
        tier TEXT NOT NULL,
        price_kes_subunits INTEGER NOT NULL,
        is_free INTEGER NOT NULL DEFAULT 0,
        is_founder_edition INTEGER NOT NULL DEFAULT 0,
        tokens_json TEXT NOT NULL,
        change_note TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        FOREIGN KEY (theme_id) REFERENCES themes(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_theme_versions_theme ON theme_versions(theme_id, version_number DESC);
      CREATE TABLE IF NOT EXISTS user_themes (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        theme_id TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'grant',
        granted_by TEXT,
        reason TEXT NOT NULL DEFAULT '',
        reference TEXT UNIQUE,
        created_at BIGINT NOT NULL,
        UNIQUE(user_id, theme_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (theme_id) REFERENCES themes(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_user_themes_user ON user_themes(user_id);
      CREATE INDEX IF NOT EXISTS idx_user_themes_theme ON user_themes(theme_id);
    `);
    const p4TipCols = sqliteDb.prepare("PRAGMA table_info('tip_transactions')").all() as Array<{ name: string }>;
    if (!p4TipCols.some((c) => c.name === 'refunded_kobo')) {
      sqliteDb.exec('ALTER TABLE tip_transactions ADD COLUMN refunded_kobo BIGINT NOT NULL DEFAULT 0');
    }
    if (!p4TipCols.some((c) => c.name === 'refund_status')) {
      sqliteDb.exec("ALTER TABLE tip_transactions ADD COLUMN refund_status TEXT NOT NULL DEFAULT ''");
    }
    const p4WebhookCols = sqliteDb.prepare("PRAGMA table_info('paystack_webhook_events')").all() as Array<{ name: string }>;
    if (!p4WebhookCols.some((c) => c.name === 'reprocessed_count')) {
      sqliteDb.exec('ALTER TABLE paystack_webhook_events ADD COLUMN reprocessed_count INTEGER NOT NULL DEFAULT 0');
    }
    if (!p4WebhookCols.some((c) => c.name === 'last_reprocessed_at')) {
      sqliteDb.exec('ALTER TABLE paystack_webhook_events ADD COLUMN last_reprocessed_at BIGINT');
    }
    if (!p4WebhookCols.some((c) => c.name === 'last_reprocessed_by')) {
      sqliteDb.exec('ALTER TABLE paystack_webhook_events ADD COLUMN last_reprocessed_by TEXT');
    }
    const p4PayoutCols = sqliteDb.prepare("PRAGMA table_info('wallet_payouts')").all() as Array<{ name: string }>;
    if (!p4PayoutCols.some((c) => c.name === 'approval_status')) {
      sqliteDb.exec("ALTER TABLE wallet_payouts ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'AUTO'");
    }
    if (!p4PayoutCols.some((c) => c.name === 'first_approved_by')) {
      sqliteDb.exec('ALTER TABLE wallet_payouts ADD COLUMN first_approved_by TEXT');
    }
    if (!p4PayoutCols.some((c) => c.name === 'first_approved_at')) {
      sqliteDb.exec('ALTER TABLE wallet_payouts ADD COLUMN first_approved_at BIGINT');
    }
    if (!p4PayoutCols.some((c) => c.name === 'second_approved_by')) {
      sqliteDb.exec('ALTER TABLE wallet_payouts ADD COLUMN second_approved_by TEXT');
    }
    if (!p4PayoutCols.some((c) => c.name === 'second_approved_at')) {
      sqliteDb.exec('ALTER TABLE wallet_payouts ADD COLUMN second_approved_at BIGINT');
    }
    if (!p4PayoutCols.some((c) => c.name === 'rejected_by')) {
      sqliteDb.exec('ALTER TABLE wallet_payouts ADD COLUMN rejected_by TEXT');
    }
    if (!p4PayoutCols.some((c) => c.name === 'rejected_at')) {
      sqliteDb.exec('ALTER TABLE wallet_payouts ADD COLUMN rejected_at BIGINT');
    }
    if (!p4PayoutCols.some((c) => c.name === 'rejection_reason')) {
      sqliteDb.exec("ALTER TABLE wallet_payouts ADD COLUMN rejection_reason TEXT NOT NULL DEFAULT ''");
    }
    if (!p4PayoutCols.some((c) => c.name === 'requires_second_approval')) {
      sqliteDb.exec('ALTER TABLE wallet_payouts ADD COLUMN requires_second_approval INTEGER NOT NULL DEFAULT 0');
    }
    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS payment_refunds (
        id TEXT PRIMARY KEY,
        transaction_id TEXT NOT NULL,
        reference TEXT NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        amount_kobo BIGINT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'KES',
        reason TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        paystack_refund_id TEXT NOT NULL DEFAULT '',
        paystack_response_json TEXT NOT NULL DEFAULT '{}',
        requested_by TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_payment_refunds_tx ON payment_refunds(transaction_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS admin_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_by TEXT NOT NULL DEFAULT 'system',
        updated_at BIGINT NOT NULL
      );
    `);
    const p5ReportCols = sqliteDb.prepare("PRAGMA table_info('user_reports')").all() as Array<{ name: string }>;
    if (!p5ReportCols.some((c) => c.name === 'target_type')) {
      sqliteDb.exec("ALTER TABLE user_reports ADD COLUMN target_type TEXT NOT NULL DEFAULT 'user'");
    }
    if (!p5ReportCols.some((c) => c.name === 'assignee_id')) {
      sqliteDb.exec('ALTER TABLE user_reports ADD COLUMN assignee_id TEXT');
    }
    if (!p5ReportCols.some((c) => c.name === 'outcome')) {
      sqliteDb.exec("ALTER TABLE user_reports ADD COLUMN outcome TEXT NOT NULL DEFAULT ''");
    }
    sqliteDb.exec(`
      CREATE INDEX IF NOT EXISTS idx_user_reports_assignee ON user_reports(assignee_id, status);
      CREATE TABLE IF NOT EXISTS admin_announcements (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'info',
        link_url TEXT NOT NULL DEFAULT '',
        segment TEXT NOT NULL DEFAULT 'all',
        send_push INTEGER NOT NULL DEFAULT 0,
        push_sent_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'active',
        scheduled_for BIGINT,
        published_at BIGINT,
        expires_at BIGINT,
        created_by TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_admin_announcements_status ON admin_announcements(status, published_at DESC);
      CREATE TABLE IF NOT EXISTS bot_configs (
        bot_type TEXT PRIMARY KEY,
        enabled INTEGER NOT NULL DEFAULT 1,
        display_name TEXT NOT NULL,
        system_prompt TEXT NOT NULL,
        daily_quota_per_user INTEGER NOT NULL DEFAULT 50,
        updated_by TEXT NOT NULL DEFAULT 'system',
        updated_at BIGINT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bot_prompt_versions (
        id TEXT PRIMARY KEY,
        bot_type TEXT NOT NULL,
        version_number INTEGER NOT NULL,
        system_prompt TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        daily_quota_per_user INTEGER NOT NULL DEFAULT 50,
        change_note TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL,
        created_at BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_bot_prompt_versions_bot ON bot_prompt_versions(bot_type, version_number DESC);
      CREATE TABLE IF NOT EXISTS bot_usage_events (
        id TEXT PRIMARY KEY,
        bot_type TEXT NOT NULL,
        user_id TEXT NOT NULL,
        room_id TEXT,
        day_key TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'success',
        created_at BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_bot_usage_day ON bot_usage_events(bot_type, day_key);
      CREATE INDEX IF NOT EXISTS idx_bot_usage_user_day ON bot_usage_events(user_id, bot_type, day_key);
    `);
    ensureTrustSchemaSqlite(sqliteDb);
    sqliteDb.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users(username_lower)');
    sqliteDb.exec('CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users(LOWER(email))');
    sqliteDb.exec('CREATE INDEX IF NOT EXISTS idx_user_oauth_accounts_user ON user_oauth_accounts(user_id)');
    sqliteDb.exec('CREATE INDEX IF NOT EXISTS idx_user_passkeys_user ON user_passkeys(user_id)');

    const tipTxCols = sqliteDb.prepare("PRAGMA table_info('tip_transactions')").all() as Array<{ name: string }>;
    if (!tipTxCols.some((c) => c.name === 'item_type')) {
      sqliteDb.exec("ALTER TABLE tip_transactions ADD COLUMN item_type TEXT NOT NULL DEFAULT ''");
    }
    if (!tipTxCols.some((c) => c.name === 'item_id')) {
      sqliteDb.exec("ALTER TABLE tip_transactions ADD COLUMN item_id TEXT NOT NULL DEFAULT ''");
    }

    const roomCols = sqliteDb.prepare("PRAGMA table_info('rooms')").all() as Array<{ name: string }>;
    if (!roomCols.some((c) => c.name === 'is_broadcast')) {
      sqliteDb.exec('ALTER TABLE rooms ADD COLUMN is_broadcast INTEGER NOT NULL DEFAULT 0');
    }
    if (!roomCols.some((c) => c.name === 'requires_approval')) {
      sqliteDb.exec('ALTER TABLE rooms ADD COLUMN requires_approval INTEGER NOT NULL DEFAULT 0');
    }
    if (!roomCols.some((c) => c.name === 'allow_member_approval')) {
      sqliteDb.exec('ALTER TABLE rooms ADD COLUMN allow_member_approval INTEGER NOT NULL DEFAULT 0');
    }
    if (!roomCols.some((c) => c.name === 'broadcast_note')) {
      sqliteDb.exec("ALTER TABLE rooms ADD COLUMN broadcast_note TEXT NOT NULL DEFAULT ''");
    }
    if (!roomCols.some((c) => c.name === 'broadcast_empty_since')) {
      sqliteDb.exec('ALTER TABLE rooms ADD COLUMN broadcast_empty_since BIGINT');
    }
    if (!roomCols.some((c) => c.name === 'is_direct')) {
      sqliteDb.exec('ALTER TABLE rooms ADD COLUMN is_direct INTEGER NOT NULL DEFAULT 0');
    }
    if (!roomCols.some((c) => c.name === 'direct_user_a')) {
      sqliteDb.exec('ALTER TABLE rooms ADD COLUMN direct_user_a TEXT');
    }
    if (!roomCols.some((c) => c.name === 'direct_user_b')) {
      sqliteDb.exec('ALTER TABLE rooms ADD COLUMN direct_user_b TEXT');
    }
    if (!roomCols.some((c) => c.name === 'expires_at')) {
      sqliteDb.exec('ALTER TABLE rooms ADD COLUMN expires_at BIGINT');
    }
    if (!roomCols.some((c) => c.name === 'shared_theme')) {
      sqliteDb.exec("ALTER TABLE rooms ADD COLUMN shared_theme TEXT NOT NULL DEFAULT ''");
    }
    if (!roomCols.some((c) => c.name === 'shared_accent_color')) {
      sqliteDb.exec("ALTER TABLE rooms ADD COLUMN shared_accent_color TEXT NOT NULL DEFAULT ''");
    }
    if (!roomCols.some((c) => c.name === 'shared_wallpaper')) {
      sqliteDb.exec("ALTER TABLE rooms ADD COLUMN shared_wallpaper TEXT NOT NULL DEFAULT ''");
    }
    if (!roomCols.some((c) => c.name === 'shared_theme_by')) {
      sqliteDb.exec("ALTER TABLE rooms ADD COLUMN shared_theme_by TEXT NOT NULL DEFAULT ''");
    }
    sqliteDb.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_direct_pair
      ON rooms(direct_user_a, direct_user_b) WHERE is_direct = 1
    `);

    const receiptCols = sqliteDb.prepare("PRAGMA table_info('room_read_receipts')").all() as Array<{ name: string }>;
    if (!receiptCols.some((c) => c.name === 'last_delivered_at')) {
      sqliteDb.exec('ALTER TABLE room_read_receipts ADD COLUMN last_delivered_at BIGINT NOT NULL DEFAULT 0');
    }

    const messageCols = sqliteDb.prepare("PRAGMA table_info('messages')").all() as Array<{ name: string }>;
    if (!messageCols.some((c) => c.name === 'is_pinned')) {
      sqliteDb.exec('ALTER TABLE messages ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0');
    }
    if (!messageCols.some((c) => c.name === 'is_spoiler')) {
      sqliteDb.exec('ALTER TABLE messages ADD COLUMN is_spoiler INTEGER NOT NULL DEFAULT 0');
    }
    if (!messageCols.some((c) => c.name === 'expires_at')) {
      sqliteDb.exec('ALTER TABLE messages ADD COLUMN expires_at BIGINT');
    }
    if (!messageCols.some((c) => c.name === 'sender_username')) {
      sqliteDb.exec("ALTER TABLE messages ADD COLUMN sender_username TEXT NOT NULL DEFAULT ''");
    }
    if (!messageCols.some((c) => c.name === 'sender_bubble_style')) {
      sqliteDb.exec("ALTER TABLE messages ADD COLUMN sender_bubble_style TEXT NOT NULL DEFAULT ''");
    }
    if (!messageCols.some((c) => c.name === 'meta')) {
      sqliteDb.exec('ALTER TABLE messages ADD COLUMN meta TEXT');
    }
    if (!messageCols.some((c) => c.name === 'notification_mode')) {
      sqliteDb.exec("ALTER TABLE messages ADD COLUMN notification_mode TEXT NOT NULL DEFAULT 'NORMAL'");
    }
    sqliteDb.exec('CREATE INDEX IF NOT EXISTS idx_messages_expires ON messages(expires_at)');

    const momentCols = sqliteDb.prepare("PRAGMA table_info('moments')").all() as Array<{ name: string }>;
    if (!momentCols.some((c) => c.name === 'bg_color')) {
      sqliteDb.exec('ALTER TABLE moments ADD COLUMN bg_color TEXT');
    }
    if (!momentCols.some((c) => c.name === 'duration_sec')) {
      sqliteDb.exec('ALTER TABLE moments ADD COLUMN duration_sec INTEGER');
    }
    if (!momentCols.some((c) => c.name === 'reposted_from_user_id')) {
      sqliteDb.exec('ALTER TABLE moments ADD COLUMN reposted_from_user_id TEXT');
    }
    if (!momentCols.some((c) => c.name === 'reposted_from_name')) {
      sqliteDb.exec('ALTER TABLE moments ADD COLUMN reposted_from_name TEXT');
    }
    if (!momentCols.some((c) => c.name === 'reposted_from_username')) {
      sqliteDb.exec('ALTER TABLE moments ADD COLUMN reposted_from_username TEXT');
    }

    const prefCols = sqliteDb.prepare("PRAGMA table_info('user_room_prefs')").all() as Array<{ name: string }>;
    if (!prefCols.some((c) => c.name === 'cleared_at')) {
      sqliteDb.exec('ALTER TABLE user_room_prefs ADD COLUMN cleared_at BIGINT NOT NULL DEFAULT 0');
    }
    if (!prefCols.some((c) => c.name === 'theme')) {
      sqliteDb.exec("ALTER TABLE user_room_prefs ADD COLUMN theme TEXT NOT NULL DEFAULT ''");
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

const VALID_THEMES: ReadonlySet<string> = new Set(['light', 'dark', 'amoled', 'kenya', 'midnight', 'sunset', 'matrix']);
const VALID_BOTS: ReadonlySet<string> = new Set(['MODERATOR', 'MEME', 'TRANSLATOR', 'SUMMARY', 'HELPER']);
const VALID_MSG_TYPES: ReadonlySet<string> = new Set([
  'TEXT',
  'IMAGE',
  'VIDEO',
  'AUDIO',
  'FILE',
  'GIF',
  'POLL',
  'TRIVIA',
  'SPLIT',
  'ICEBREAKER',
  'SOUNDBOARD',
  'DUEL',
  'TIMER',
  'SYSTEM',
  'STICKER',
  'CALL',
]);

function isAllowedAvatarUrl(url?: string): url is string {
  if (!url || typeof url !== 'string' || url.length > 500_000) return false;
  if (url.startsWith('https://') || url.startsWith('/api/avatars/')) return true;
  return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(url);
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  if (!stored || !stored.startsWith('scrypt:')) return false;
  const parts = stored.split(':');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function normalizeUsername(raw: string): { display: string; lower: string } | null {
  const trimmed = raw.trim().replace(/^@+/, '');
  if (!/^[a-zA-Z0-9._-]{3,24}$/.test(trimmed)) return null;
  return { display: trimmed, lower: trimmed.toLowerCase() };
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
  const premiumExpiresAt = Number(row.premium_expires_at || 0);
  const isVerified = premiumExpiresAt > Date.now();
  return {
    user: {
      id: row.id,
      name: row.name,
      username: row.username || undefined,
      email: row.email || '',
      phone: row.phone || '',
      location: row.location || '',
      bio: row.bio || '',
      isAnonymous: Boolean(row.is_anonymous),
      avatarUrl: row.avatar_url,
      vibe: row.vibe || '',
      e2eePublicKey: row.e2ee_public_key || undefined,
      e2eeKeyFingerprint: row.e2ee_key_fingerprint || undefined,
      e2eeKeyUpdatedAt: row.e2ee_key_updated_at ? Number(row.e2ee_key_updated_at) : undefined,
      e2eeSyncMode: row.e2ee_sync_mode === 'current_device' ? 'current_device' : 'all_devices',
      hasE2eeSyncedKey: Boolean(row.e2ee_synced_bundle),
      hasE2eePasskeyVault: Boolean(row.e2ee_passkey_vault),
      hasE2eeBackup: Boolean(row.e2ee_key_backup),
      seenChangelogId: row.seen_changelog_id || undefined,
      isVerified,
      premiumExpiresAt: premiumExpiresAt > 0 ? premiumExpiresAt : undefined,
      bubbleStyle: row.bubble_style || undefined,
      selectedThemeId: row.selected_theme_id || undefined,
      totpEnabled: Boolean(row.totp_enabled),
      hasPassword: Boolean(row.password_hash),
      role: (row.role || 'user') as User['role'],
      status: (row.status || 'active') as User['status'],
      mustChangePassword: Boolean(row.must_change_password),
      lastAuthAt: Number(row.last_auth_at || 0) || undefined,
      whatsappBot: {
        enabled: Boolean(row.wa_bot_enabled),
        webhookUrl: row.wa_bot_webhook || '',
        apiKey: '',
        hasApiKey: Boolean(row.wa_bot_api_key),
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
  const createdAt = Number(row.created_at);
  const rawExpires = row.expires_at ? Number(row.expires_at) : 0;
  const directPremiumExpiresAt = Number(row.direct_premium_expires_at || 0);
  return {
    id: row.id,
    name: row.direct_name || row.name,
    type: row.type as RoomType,
    createdBy: row.created_by,
    createdAt,
    expiresAt: rawExpires > 0 ? rawExpires : createdAt + 48 * 60 * 60 * 1000,
    activeBots,
    adminIds,
    isBroadcast: Boolean(row.is_broadcast),
    requiresApproval: Boolean(row.requires_approval),
    allowMemberApproval: Boolean(row.allow_member_approval),
    broadcastNote: row.broadcast_note || '',
    isDirect: Boolean(row.is_direct),
    directParticipant: row.direct_user_id
      ? {
          id: row.direct_user_id,
          name: row.direct_name || '',
          username: row.direct_username || '',
          avatarUrl: row.direct_avatar_url || undefined,
          vibe: row.direct_vibe || '',
          lastSeen: row.direct_last_seen ? Number(row.direct_last_seen) : undefined,
          e2eePublicKey: row.direct_e2ee_public_key || undefined,
          e2eeKeyFingerprint: row.direct_e2ee_key_fingerprint || undefined,
          isVerified: directPremiumExpiresAt > Date.now(),
          premiumExpiresAt: directPremiumExpiresAt > 0 ? directPremiumExpiresAt : undefined,
        }
      : undefined,
    creatorName: row.creator_name || undefined,
    memberCount: typeof row.member_count !== 'undefined' ? Number(row.member_count) : undefined,
    isPinned: Boolean(row.pref_is_pinned),
    isMuted: Boolean(row.pref_is_muted),
    theme:
      typeof row.pref_theme === 'string' && VALID_THEMES.has(row.pref_theme)
        ? (row.pref_theme as ThemeType)
        : undefined,
    accentColor: row.pref_accent_color || undefined,
    wallpaper: row.pref_wallpaper || undefined,
    sharedTheme:
      typeof row.shared_theme === 'string' && VALID_THEMES.has(row.shared_theme)
        ? (row.shared_theme as ThemeType)
        : undefined,
    sharedAccentColor: row.shared_accent_color || undefined,
    sharedWallpaper: row.shared_wallpaper || undefined,
    sharedThemeBy: row.shared_theme_by || undefined,
  };
}

function mapJoinRequestRow(row: any): RoomJoinRequest {
  const status =
    row.status === 'APPROVED' || row.status === 'REJECTED' ? row.status : 'PENDING';
  return {
    id: row.id,
    roomId: row.room_id,
    userId: row.user_id,
    userName: row.user_name,
    userAvatar: row.user_avatar || '',
    message: row.message || '',
    status,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function mapMessageRow(row: any): Message {
  let reactions: Record<string, string[]> = {};
  try {
    reactions = JSON.parse(row.reactions || '{}');
  } catch {
    reactions = {};
  }
  let meta: MessageMeta | null = null;
  if (row.meta && typeof row.meta === 'string') {
    try {
      const parsed = JSON.parse(row.meta);
      if (parsed && typeof parsed === 'object') meta = parsed as MessageMeta;
    } catch {
      meta = null;
    }
  }
  return {
    id: row.id,
    roomId: row.room_id,
    senderId: row.sender_id,
    senderName: row.sender_name,
    senderUsername: row.resolved_sender_username || row.sender_username || undefined,
    senderBubbleStyle: row.resolved_sender_bubble_style || row.sender_bubble_style || undefined,
    content: row.content,
    timestamp: Number(row.timestamp),
    expiresAt: row.expires_at ? Number(row.expires_at) : undefined,
    type: (VALID_MSG_TYPES.has(row.type) ? row.type : 'TEXT') as MessageType,
    status: (row.status || 'SENT') as MessageStatus,
    isBot: Boolean(row.is_bot),
    botType: row.bot_type ? (row.bot_type as BotType) : undefined,
    reactions,
    replyTo: row.reply_to || undefined,
    isEdited: Boolean(row.is_edited),
    isDeleted: Boolean(row.is_deleted),
    isPinned: Boolean(row.is_pinned),
    isSpoiler: Boolean(row.is_spoiler),
    notificationMode:
      row.notification_mode === 'SILENT' || row.notification_mode === 'URGENT'
        ? row.notification_mode
        : undefined,
    meta,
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

async function issueSessionToken(exec: SqlExecutor, userId: string): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = Date.now();
  await exec.run(
    `INSERT INTO user_sessions (token_hash, user_id, created_at, expires_at)
     VALUES (?, ?, ?, ?)`,
    [tokenHash, userId, now, now + SESSION_TTL_MS]
  );
  return token;
}

export async function createUserSession(
  name: string,
  avatarUrl?: string
): Promise<{ record: UserRecord; token: string }> {
  await initDb();
  return withTransaction(async (exec) => {
    const id = await generateUniqueUserId(exec);
    const cleanName = name.trim().slice(0, 40) || 'Guest';
    const isAnonymous = 1;
    const safeAvatar = isAllowedAvatarUrl(avatarUrl)
      ? avatarUrl
      : `/api/avatars/dicebear/${encodeURIComponent(id)}.svg`;

    const now = Date.now();
    const placeholderTokenHash = `session_only_${id}_${crypto.randomBytes(6).toString('hex')}`;

    await exec.run(
      `INSERT INTO users (id, name, is_anonymous, avatar_url, theme, chat_bg, seen_changelog_id, token_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'light', '', ?, ?, ?, ?)`,
      [id, cleanName, isAnonymous, safeAvatar, LATEST_CHANGELOG_ID, placeholderTokenHash, now, now]
    );

    const token = await issueSessionToken(exec, id);
    const row = await exec.get('SELECT * FROM users WHERE id = ?', [id]);
    return { record: mapUserRow(row), token };
  });
}

export interface RegisterProfileInput {
  username: string;
  password: string;
  name?: string;
  email?: string;
  phone?: string;
  location?: string;
  bio?: string;
  vibe?: string;
  avatarUrl?: string;
}

export async function registerUserAccount(
  input: RegisterProfileInput
): Promise<
  | { ok: true; record: UserRecord; token: string }
  | {
      ok: false;
      code: 'INVALID_USERNAME' | 'WEAK_PASSWORD' | 'USERNAME_TAKEN' | 'EMAIL_TAKEN' | 'INVALID_EMAIL';
      error: string;
    }
> {
  const normalized = normalizeUsername(input.username || '');
  if (!normalized) {
    return {
      ok: false,
      code: 'INVALID_USERNAME',
      error: 'Username must be 3â€“24 characters using letters, numbers, dots, underscores, or hyphens.',
    };
  }
  if (isReservedUsername(normalized.display)) {
    return {
      ok: false,
      code: 'INVALID_USERNAME',
      error: 'That username is reserved and cannot be registered.',
    };
  }
  const password = typeof input.password === 'string' ? input.password : '';
  if (password.length < 6 || password.length > 128) {
    return {
      ok: false,
      code: 'WEAK_PASSWORD',
      error: 'Password must be between 6 and 128 characters.',
    };
  }
  const cleanEmail = typeof input.email === 'string' ? input.email.trim().slice(0, 120) : '';
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      ok: false,
      code: 'INVALID_EMAIL',
      error: 'Please enter a valid email address.',
    };
  }

  return withTransaction(async (exec) => {
    const existing = await exec.get('SELECT id FROM users WHERE username_lower = ?', [normalized.lower]);
    if (existing) {
      return {
        ok: false,
        code: 'USERNAME_TAKEN',
        error: 'That username is already registered. Sign in or pick another username.',
      };
    }

    if (cleanEmail) {
      const emailTaken = await exec.get(
        'SELECT id FROM users WHERE LOWER(TRIM(email)) = ? AND is_anonymous = 0',
        [cleanEmail.toLowerCase()]
      );
      if (emailTaken) {
        return {
          ok: false,
          code: 'EMAIL_TAKEN',
          error: 'An account with that email already exists. Sign in or reset your password.',
        };
      }
    }

    const id = await generateUniqueUserId(exec);
    const displayName = (input.name || '').trim().slice(0, 40) || normalized.display;
    const cleanPhone = typeof input.phone === 'string' ? input.phone.trim().slice(0, 30) : '';
    const cleanLocation = typeof input.location === 'string' ? input.location.trim().slice(0, 60) : '';
    const cleanBio = typeof input.bio === 'string' ? input.bio.trim().slice(0, 160) : '';
    const cleanVibe = typeof input.vibe === 'string' ? input.vibe.trim().slice(0, 40) : '';
    const safeAvatar = isAllowedAvatarUrl(input.avatarUrl)
      ? input.avatarUrl
      : `/api/avatars/dicebear/${encodeURIComponent(normalized.lower || id)}.svg`;

    const passwordHash = hashPassword(password);
    const now = Date.now();
    const placeholderTokenHash = `session_only_${id}_${crypto.randomBytes(6).toString('hex')}`;

    await exec.run(
      `INSERT INTO users (
         id, name, username, username_lower, email, phone, location, bio, vibe,
         password_hash, is_anonymous, avatar_url, theme, chat_bg, seen_changelog_id, token_hash, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'light', '', ?, ?, ?, ?)`,
      [
        id,
        displayName,
        normalized.display,
        normalized.lower,
        cleanEmail,
        cleanPhone,
        cleanLocation,
        cleanBio,
        cleanVibe,
        passwordHash,
        safeAvatar,
        LATEST_CHANGELOG_ID,
        placeholderTokenHash,
        now,
        now,
      ]
    );

    const token = await issueSessionToken(exec, id);
    const row = await exec.get('SELECT * FROM users WHERE id = ?', [id]);
    return { ok: true, record: mapUserRow(row), token };
  });
}

export async function authenticateUser(
  identifier: string,
  password: string
): Promise<{ record: UserRecord; token: string } | null> {
  if (typeof identifier !== 'string' || typeof password !== 'string' || !password) return null;
  const trimmed = identifier.trim();
  if (!trimmed) return null;

  const isEmailLogin = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
  const normalized = !isEmailLogin ? normalizeUsername(trimmed) : null;
  if (!isEmailLogin && !normalized) return null;

  return withTransaction(async (exec) => {
    let matchedRow: any = null;
    if (isEmailLogin) {
      const candidates = await exec.all(
        'SELECT * FROM users WHERE LOWER(TRIM(email)) = ? AND is_anonymous = 0 ORDER BY updated_at DESC LIMIT 5',
        [trimmed.toLowerCase()]
      );
      matchedRow = candidates.find((row) => row?.password_hash && verifyPassword(password, row.password_hash)) || null;
    } else if (normalized) {
      const row = await exec.get('SELECT * FROM users WHERE username_lower = ?', [normalized.lower]);
      if (row && row.password_hash && verifyPassword(password, row.password_hash)) {
        matchedRow = row;
      }
    }

    if (!matchedRow) return null;
    const token = await issueSessionToken(exec, matchedRow.id);
    return { record: mapUserRow(matchedRow), token };
  });
}

export async function upgradeGuestAccount(
  userId: string,
  input: RegisterProfileInput
): Promise<
  | { ok: true; record: UserRecord }
  | {
      ok: false;
      code: 'NOT_FOUND' | 'INVALID_USERNAME' | 'WEAK_PASSWORD' | 'USERNAME_TAKEN' | 'EMAIL_TAKEN' | 'INVALID_EMAIL';
      error: string;
    }
> {
  const normalized = normalizeUsername(input.username || '');
  if (!normalized) {
    return {
      ok: false,
      code: 'INVALID_USERNAME',
      error: 'Username must be 3â€“24 characters using letters, numbers, dots, underscores, or hyphens.',
    };
  }
  if (isReservedUsername(normalized.display)) {
    return {
      ok: false,
      code: 'INVALID_USERNAME',
      error: 'That username is reserved and cannot be registered.',
    };
  }
  const password = typeof input.password === 'string' ? input.password : '';
  if (password.length < 6 || password.length > 128) {
    return {
      ok: false,
      code: 'WEAK_PASSWORD',
      error: 'Password must be between 6 and 128 characters.',
    };
  }
  const cleanEmail = typeof input.email === 'string' ? input.email.trim().slice(0, 120) : '';
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      ok: false,
      code: 'INVALID_EMAIL',
      error: 'Please enter a valid email address.',
    };
  }

  return withTransaction(async (exec) => {
    const current = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
    if (!current) {
      return { ok: false, code: 'NOT_FOUND', error: 'User not found' };
    }

    const conflict = await exec.get(
      'SELECT id FROM users WHERE username_lower = ? AND id != ?',
      [normalized.lower, userId]
    );
    if (conflict) {
      return {
        ok: false,
        code: 'USERNAME_TAKEN',
        error: 'That username is already registered. Pick another username.',
      };
    }

    if (cleanEmail) {
      const emailConflict = await exec.get(
        'SELECT id FROM users WHERE LOWER(TRIM(email)) = ? AND is_anonymous = 0 AND id != ?',
        [cleanEmail.toLowerCase(), userId]
      );
      if (emailConflict) {
        return {
          ok: false,
          code: 'EMAIL_TAKEN',
          error: 'An account with that email already exists.',
        };
      }
    }

    const nextName = (input.name || '').trim().slice(0, 40) || current.name || normalized.display;
    const nextPhone = typeof input.phone === 'string' ? input.phone.trim().slice(0, 30) : current.phone || '';
    const nextLocation =
      typeof input.location === 'string' ? input.location.trim().slice(0, 60) : current.location || '';
    const nextBio = typeof input.bio === 'string' ? input.bio.trim().slice(0, 160) : current.bio || '';
    const nextVibe = typeof input.vibe === 'string' ? input.vibe.trim().slice(0, 40) : current.vibe || '';
    const nextAvatar = isAllowedAvatarUrl(input.avatarUrl)
      ? input.avatarUrl
      : current.avatar_url;

    const passwordHash = hashPassword(password);

    await exec.run(
      `UPDATE users
       SET name = ?, username = ?, username_lower = ?, email = ?, phone = ?, location = ?,
           bio = ?, vibe = ?, avatar_url = ?, password_hash = ?, is_anonymous = 0, updated_at = ?
       WHERE id = ?`,
      [
        nextName,
        normalized.display,
        normalized.lower,
        cleanEmail || current.email || '',
        nextPhone,
        nextLocation,
        nextBio,
        nextVibe,
        nextAvatar,
        passwordHash,
        Date.now(),
        userId,
      ]
    );

    const updated = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
    return { ok: true, record: mapUserRow(updated) };
  });
}

export async function getUserByToken(token: string): Promise<UserRecord | null> {
  if (!token) return null;
  await initDb();
  const exec = getDefaultExecutor();
  const tokenHash = hashToken(token);
  const now = Date.now();
  const sessionRow = await exec.get(
    `SELECT u.*
     FROM user_sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
    [tokenHash, now]
  );
  if (sessionRow) return mapUserRow(sessionRow);

  const legacyRow = await exec.get('SELECT * FROM users WHERE token_hash = ?', [tokenHash]);
  return legacyRow ? mapUserRow(legacyRow) : null;
}

export async function deleteSessionByToken(token: string): Promise<void> {
  if (!token) return;
  await initDb();
  const exec = getDefaultExecutor();
  const tokenHash = hashToken(token);
  await exec.run('DELETE FROM user_sessions WHERE token_hash = ?', [tokenHash]);
  await exec.run('UPDATE users SET token_hash = NULL WHERE token_hash = ?', [tokenHash]);
}

export async function purgeExpiredSessions(): Promise<number> {
  await initDb();
  const exec = getDefaultExecutor();
  const res = await exec.run('DELETE FROM user_sessions WHERE expires_at <= ?', [Date.now()]);
  return res.changes || 0;
}

export async function updateUserE2eeKey(
  userId: string,
  input: { publicKey: string; fingerprint: string; keyBackup?: string }
): Promise<UserRecord | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const backupClause = typeof input.keyBackup === 'string' ? ', e2ee_key_backup = ?' : '';
  const params: unknown[] = [input.publicKey, input.fingerprint, now, now];
  if (typeof input.keyBackup === 'string') {
    params.push(input.keyBackup.slice(0, 8192));
  }
  params.push(userId);
  await exec.run(
    `UPDATE users
     SET e2ee_public_key = ?, e2ee_key_fingerprint = ?, e2ee_key_updated_at = ?, updated_at = ?${backupClause}
     WHERE id = ?`,
    params
  );
  const updated = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
  return updated ? mapUserRow(updated) : null;
}

export async function getUserE2eeBackup(userId: string): Promise<{
  e2eePublicKey: string;
  e2eeKeyFingerprint: string;
  e2eeKeyBackup: string;
  e2eeKeyUpdatedAt: number;
  e2eeSyncMode: 'all_devices' | 'current_device';
  hasSyncedBundle: boolean;
  hasPasskeyVault: boolean;
} | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<{
    e2ee_public_key: string;
    e2ee_key_fingerprint: string;
    e2ee_key_backup: string;
    e2ee_key_updated_at: number | string;
    e2ee_sync_mode: string;
    e2ee_synced_bundle: string;
    e2ee_passkey_vault: string;
  }>(
    `SELECT e2ee_public_key, e2ee_key_fingerprint, e2ee_key_backup, e2ee_key_updated_at,
            e2ee_sync_mode, e2ee_synced_bundle, e2ee_passkey_vault
     FROM users WHERE id = ?`,
    [userId]
  );
  if (!row) return null;
  return {
    e2eePublicKey: row.e2ee_public_key || '',
    e2eeKeyFingerprint: row.e2ee_key_fingerprint || '',
    e2eeKeyBackup: row.e2ee_key_backup || '',
    e2eeKeyUpdatedAt: Number(row.e2ee_key_updated_at || 0),
    e2eeSyncMode: row.e2ee_sync_mode === 'current_device' ? 'current_device' : 'all_devices',
    hasSyncedBundle: Boolean(row.e2ee_synced_bundle),
    hasPasskeyVault: Boolean(row.e2ee_passkey_vault),
  };
}

export async function getUserE2eeSyncState(userId: string): Promise<{
  e2eePublicKey: string;
  e2eeKeyFingerprint: string;
  e2eeKeyBackup: string;
  e2eeKeyUpdatedAt: number;
  e2eeSyncMode: 'all_devices' | 'current_device';
  e2eeSyncedBundle: string;
  e2eePasskeyVault: string;
} | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<{
    e2ee_public_key: string;
    e2ee_key_fingerprint: string;
    e2ee_key_backup: string;
    e2ee_key_updated_at: number | string;
    e2ee_sync_mode: string;
    e2ee_synced_bundle: string;
    e2ee_passkey_vault: string;
  }>(
    `SELECT e2ee_public_key, e2ee_key_fingerprint, e2ee_key_backup, e2ee_key_updated_at,
            e2ee_sync_mode, e2ee_synced_bundle, e2ee_passkey_vault
     FROM users WHERE id = ?`,
    [userId]
  );
  if (!row) return null;
  return {
    e2eePublicKey: row.e2ee_public_key || '',
    e2eeKeyFingerprint: row.e2ee_key_fingerprint || '',
    e2eeKeyBackup: row.e2ee_key_backup || '',
    e2eeKeyUpdatedAt: Number(row.e2ee_key_updated_at || 0),
    e2eeSyncMode: row.e2ee_sync_mode === 'current_device' ? 'current_device' : 'all_devices',
    e2eeSyncedBundle: row.e2ee_synced_bundle || '',
    e2eePasskeyVault: row.e2ee_passkey_vault || '',
  };
}

export async function updateUserE2eeSyncMode(
  userId: string,
  syncMode: 'all_devices' | 'current_device',
  options?: {
    encryptedSyncedBundle?: string;
    publicKey?: string;
    fingerprint?: string;
  }
): Promise<UserRecord | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const sets = ['e2ee_sync_mode = ?', 'updated_at = ?'];
  const params: unknown[] = [syncMode, now];

  if (syncMode === 'current_device') {
    sets.push("e2ee_synced_bundle = ''");
  } else if (typeof options?.encryptedSyncedBundle === 'string') {
    sets.push('e2ee_synced_bundle = ?');
    params.push(options.encryptedSyncedBundle);
  }
  if (typeof options?.publicKey === 'string' && typeof options?.fingerprint === 'string') {
    sets.push('e2ee_public_key = ?', 'e2ee_key_fingerprint = ?', 'e2ee_key_updated_at = ?');
    params.push(options.publicKey, options.fingerprint, now);
  }
  params.push(userId);
  await exec.run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
  const updated = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
  return updated ? mapUserRow(updated) : null;
}

export async function saveUserE2eeSyncedBundle(
  userId: string,
  encryptedBundle: string,
  keyMeta?: { publicKey: string; fingerprint: string }
): Promise<UserRecord | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const sets = ['e2ee_synced_bundle = ?', 'updated_at = ?'];
  const params: unknown[] = [encryptedBundle, now];
  if (keyMeta) {
    sets.push('e2ee_public_key = ?', 'e2ee_key_fingerprint = ?', 'e2ee_key_updated_at = ?');
    params.push(keyMeta.publicKey, keyMeta.fingerprint, now);
  }
  params.push(userId);
  await exec.run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
  const updated = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
  return updated ? mapUserRow(updated) : null;
}

export async function saveUserE2eePasskeyVault(
  userId: string,
  encryptedVault: string
): Promise<UserRecord | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  await exec.run(
    'UPDATE users SET e2ee_passkey_vault = ?, updated_at = ? WHERE id = ?',
    [encryptedVault, now, userId]
  );
  const updated = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
  return updated ? mapUserRow(updated) : null;
}

export async function updateUserProfile(
  userId: string,
  updates: {
    name?: string;
    username?: string;
    email?: string;
    phone?: string;
    location?: string;
    bio?: string;
    avatarUrl?: string;
    vibe?: string;
    theme?: string;
    chatBg?: string;
    bubbleStyle?: string;
    seenChangelogId?: string;
    whatsappBot?: { enabled?: boolean; webhookUrl?: string; apiKey?: string };
  }
): Promise<
  | UserRecord
  | { conflict: true; error: string }
  | { paymentRequired: true; code?: string; themeId: string; priceKes: number; error: string }
  | null
> {
  await initDb();
  const exec = getDefaultExecutor();
  const existing = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
  if (!existing) return null;

  let nextUsername = existing.username || null;
  let nextUsernameLower = existing.username_lower || null;
  if (typeof updates.username === 'string' && updates.username.trim()) {
    const normalized = normalizeUsername(updates.username);
    if (!normalized) {
      return {
        conflict: true,
        error: 'Username must be 3–24 characters using letters, numbers, dots, underscores, or hyphens.',
      };
    }
    if (isReservedUsername(normalized.display)) {
      return {
        conflict: true,
        error: 'That username is reserved and cannot be used.',
      };
    }
    const taken = await exec.get(
      'SELECT id FROM users WHERE username_lower = ? AND id != ?',
      [normalized.lower, userId]
    );
    if (taken) {
      return { conflict: true, error: 'That username is already taken.' };
    }
    nextUsername = normalized.display;
    nextUsernameLower = normalized.lower;
  }

  let nextEmail = existing.email || '';
  if (typeof updates.email === 'string') {
    const cleanEmail = updates.email.trim().slice(0, 120);
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { conflict: true, error: 'Please enter a valid email address.' };
    }
    if (cleanEmail && !existing.is_anonymous) {
      const emailTaken = await exec.get(
        'SELECT id FROM users WHERE LOWER(TRIM(email)) = ? AND is_anonymous = 0 AND id != ?',
        [cleanEmail.toLowerCase(), userId]
      );
      if (emailTaken) {
        return {
          conflict: true,
          error: 'That email address is already linked to another account.',
        };
      }
    }
    nextEmail = cleanEmail;
  }

  const nextPhone =
    typeof updates.phone === 'string' ? updates.phone.trim().slice(0, 30) : existing.phone || '';
  const nextLocation =
    typeof updates.location === 'string'
      ? updates.location.trim().slice(0, 60)
      : existing.location || '';
  const nextBio =
    typeof updates.bio === 'string' ? updates.bio.trim().slice(0, 160) : existing.bio || '';

  const nextName =
    typeof updates.name === 'string' && updates.name.trim()
      ? updates.name.trim().slice(0, 40)
      : existing.name;

  const nextAvatar = isAllowedAvatarUrl(updates.avatarUrl)
    ? updates.avatarUrl
    : existing.avatar_url;

  const nextVibe =
    typeof updates.vibe === 'string' ? updates.vibe.trim().slice(0, 40) : existing.vibe || '';

  const nextTheme =
    typeof updates.theme === 'string' && VALID_THEMES.has(updates.theme)
      ? updates.theme
      : existing.theme;

  const sanitizedChatBg = sanitizePrefWallpaper(updates.chatBg);
  if (typeof sanitizedChatBg === 'string' && sanitizedChatBg && sanitizedChatBg !== 'none') {
    const entitlement = await assertUserCanUseWallpaperInExec(exec, userId, sanitizedChatBg);
    if ('themeId' in entitlement) {
      return {
        paymentRequired: true,
        themeId: entitlement.themeId,
        priceKes: entitlement.priceKes,
        error: `Unlock "${entitlement.themeTitle}" for KES ${entitlement.priceKes} or get ChezaDM Verified.`,
      };
    }
  }
  const nextChatBg =
    typeof sanitizedChatBg === 'string'
      ? sanitizedChatBg === 'none'
        ? ''
        : sanitizedChatBg
      : existing.chat_bg;

  let nextBubbleStyle = existing.bubble_style || '';
  if (typeof updates.bubbleStyle === 'string') {
    const requestedBubble = updates.bubbleStyle.trim();
    if (!requestedBubble || requestedBubble === DEFAULT_BUBBLE_STYLE_ID) {
      nextBubbleStyle = requestedBubble === DEFAULT_BUBBLE_STYLE_ID ? DEFAULT_BUBBLE_STYLE_ID : '';
    } else {
      const bubbleEntitlement = await assertUserCanUseBubbleStyleInExec(exec, userId, requestedBubble);
      if ('bubbleId' in bubbleEntitlement) {
        return {
          paymentRequired: true,
          code: 'BUBBLE_LOCKED',
          themeId: bubbleEntitlement.bubbleId,
          priceKes: bubbleEntitlement.priceKes,
          error: `Unlock "${bubbleEntitlement.bubbleTitle}" for KES ${bubbleEntitlement.priceKes} or get ChezaDM Verified.`,
        };
      }
      if ('invalid' in bubbleEntitlement) {
        return { conflict: true, error: 'Selected bubble style does not exist.' };
      }
      nextBubbleStyle = requestedBubble;
    }
  }

  const nextWaEnabled =
    typeof updates.whatsappBot?.enabled === 'boolean'
      ? updates.whatsappBot.enabled
        ? 1
        : 0
      : existing.wa_bot_enabled;

  let nextWaWebhook = existing.wa_bot_webhook || '';
  if (typeof updates.whatsappBot?.webhookUrl === 'string') {
    const trimmedHook = updates.whatsappBot.webhookUrl.trim().slice(0, 500);
    if (trimmedHook) {
      const checked = await validatePublicHttpUrl(trimmedHook);
      if (!checked) {
        return { conflict: true, error: 'Webhook URL must be a valid public HTTP(S) address.' };
      }
      nextWaWebhook = checked.toString();
    } else {
      nextWaWebhook = '';
    }
  }

  let nextWaApiKey = existing.wa_bot_api_key || '';
  if (typeof updates.whatsappBot?.apiKey === 'string') {
    const rawKey = updates.whatsappBot.apiKey.trim();
    if (rawKey === '__CLEAR__') {
      nextWaApiKey = '';
    } else if (rawKey && rawKey !== '••••••••') {
      nextWaApiKey = rawKey.slice(0, 500);
    }
  }

  const rawSeenChangelog =
    typeof updates.seenChangelogId === 'string' ? updates.seenChangelogId.trim().slice(0, 80) : '';
  const nextSeenChangelogId =
    rawSeenChangelog && /^[a-zA-Z0-9._-]{1,80}$/.test(rawSeenChangelog)
      ? rawSeenChangelog
      : existing.seen_changelog_id || '';

  await exec.run(
    `UPDATE users
     SET name = ?, username = ?, username_lower = ?, email = ?, phone = ?, location = ?, bio = ?,
         avatar_url = ?, vibe = ?, theme = ?, chat_bg = ?, bubble_style = ?, seen_changelog_id = ?,
         wa_bot_enabled = ?, wa_bot_webhook = ?, wa_bot_api_key = ?, updated_at = ?
     WHERE id = ?`,
    [
      nextName,
      nextUsername,
      nextUsernameLower,
      nextEmail,
      nextPhone,
      nextLocation,
      nextBio,
      nextAvatar,
      nextVibe,
      nextTheme,
      nextChatBg,
      nextBubbleStyle,
      nextSeenChangelogId,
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

function mapFriendSummaryRow(row: any): FriendSummary {
  const premiumExpiresAt = Number(row.premium_expires_at || 0);
  return {
    id: row.id,
    name: row.name,
    username: row.username || '',
    avatarUrl: row.avatar_url || undefined,
    vibe: row.vibe || '',
    lastSeen: row.last_seen ? Number(row.last_seen) : undefined,
    e2eePublicKey: row.e2ee_public_key || undefined,
    e2eeKeyFingerprint: row.e2ee_key_fingerprint || undefined,
    isVerified: premiumExpiresAt > Date.now(),
    premiumExpiresAt: premiumExpiresAt > 0 ? premiumExpiresAt : undefined,
  };
}

function mapFriendRequestSummaryRow(row: any): FriendRequestSummary {
  return {
    ...mapFriendSummaryRow(row),
    createdAt: Number(row.created_at),
  };
}

export async function listFriends(userId: string): Promise<FriendLists> {
  await initDb();
  const exec = getDefaultExecutor();
  const friendRows = await exec.all(
    `SELECT CASE WHEN f.user_a_id = ? THEN ub.id ELSE ua.id END AS id,
            CASE WHEN f.user_a_id = ? THEN ub.name ELSE ua.name END AS name,
            CASE WHEN f.user_a_id = ? THEN ub.username ELSE ua.username END AS username,
            CASE WHEN f.user_a_id = ? THEN ub.avatar_url ELSE ua.avatar_url END AS avatar_url,
            CASE WHEN f.user_a_id = ? THEN ub.vibe ELSE ua.vibe END AS vibe,
            CASE WHEN f.user_a_id = ? THEN ub.last_seen ELSE ua.last_seen END AS last_seen,
            CASE WHEN f.user_a_id = ? THEN ub.e2ee_public_key ELSE ua.e2ee_public_key END AS e2ee_public_key,
            CASE WHEN f.user_a_id = ? THEN ub.e2ee_key_fingerprint ELSE ua.e2ee_key_fingerprint END AS e2ee_key_fingerprint,
            CASE WHEN f.user_a_id = ? THEN ub.premium_expires_at ELSE ua.premium_expires_at END AS premium_expires_at
     FROM friendships f
     INNER JOIN users ua ON ua.id = f.user_a_id
     INNER JOIN users ub ON ub.id = f.user_b_id
     WHERE (f.user_a_id = ? OR f.user_b_id = ?) AND f.status = 'ACCEPTED'
     ORDER BY LOWER(CASE WHEN f.user_a_id = ? THEN ub.name ELSE ua.name END)`,
    [userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId]
  );
  const incomingRows = await exec.all(
    `SELECT CASE WHEN f.requested_by = f.user_a_id THEN ua.id ELSE ub.id END AS id,
            CASE WHEN f.requested_by = f.user_a_id THEN ua.name ELSE ub.name END AS name,
            CASE WHEN f.requested_by = f.user_a_id THEN ua.username ELSE ub.username END AS username,
            CASE WHEN f.requested_by = f.user_a_id THEN ua.avatar_url ELSE ub.avatar_url END AS avatar_url,
            CASE WHEN f.requested_by = f.user_a_id THEN ua.vibe ELSE ub.vibe END AS vibe,
            f.created_at
     FROM friendships f
     INNER JOIN users ua ON ua.id = f.user_a_id
     INNER JOIN users ub ON ub.id = f.user_b_id
     WHERE (f.user_a_id = ? OR f.user_b_id = ?)
       AND f.status = 'PENDING' AND f.requested_by != ?
     ORDER BY f.created_at DESC`,
    [userId, userId, userId]
  );
  const outgoingRows = await exec.all(
    `SELECT CASE WHEN f.requested_by = f.user_a_id THEN ub.id ELSE ua.id END AS id,
            CASE WHEN f.requested_by = f.user_a_id THEN ub.name ELSE ua.name END AS name,
            CASE WHEN f.requested_by = f.user_a_id THEN ub.username ELSE ua.username END AS username,
            CASE WHEN f.requested_by = f.user_a_id THEN ub.avatar_url ELSE ua.avatar_url END AS avatar_url,
            CASE WHEN f.requested_by = f.user_a_id THEN ub.vibe ELSE ua.vibe END AS vibe,
            f.created_at
     FROM friendships f
     INNER JOIN users ua ON ua.id = f.user_a_id
     INNER JOIN users ub ON ub.id = f.user_b_id
     WHERE (f.user_a_id = ? OR f.user_b_id = ?)
       AND f.status = 'PENDING' AND f.requested_by = ?
     ORDER BY f.created_at DESC`,
    [userId, userId, userId]
  );

  return {
    friends: friendRows.map(mapFriendSummaryRow),
    incomingRequests: incomingRows.map(mapFriendRequestSummaryRow),
    outgoingRequests: outgoingRows.map(mapFriendRequestSummaryRow),
  };
}

const MOMENT_AUDIENCES = new Set<MomentAudience>(['FRIENDS', 'CLOSE_FRIENDS']);
export const MOMENT_REACTION_EMOJIS = ['â¤ï¸', 'ðŸ˜‚', 'ðŸ˜®', 'ðŸ™Œ', 'ðŸ”¥'] as const;
export const MAX_ACTIVE_MOMENTS = 10;

export async function listCloseFriends(userId: string): Promise<string[]> {
  await initDb();
  const rows = await getDefaultExecutor().all<{ friend_id: string }>(
    `SELECT cf.friend_id FROM close_friends cf
     INNER JOIN friendships f
       ON f.status = 'ACCEPTED'
       AND ((f.user_a_id = cf.user_id AND f.user_b_id = cf.friend_id)
         OR (f.user_a_id = cf.friend_id AND f.user_b_id = cf.user_id))
     WHERE cf.user_id = ? ORDER BY cf.created_at ASC`,
    [userId]
  );
  return rows.map((row) => row.friend_id);
}

export async function updateCloseFriends(userId: string, friendIds: string[]): Promise<boolean> {
  const uniqueIds = [...new Set(friendIds.filter((id) => typeof id === 'string' && id !== userId))];
  if (uniqueIds.length > 100) return false;

  return withTransaction(async (exec) => {
    for (const friendId of uniqueIds) {
      const friendship = await exec.get(
        `SELECT 1 FROM friendships
         WHERE status = 'ACCEPTED'
           AND ((user_a_id = ? AND user_b_id = ?) OR (user_a_id = ? AND user_b_id = ?))`,
        [userId, friendId, friendId, userId]
      );
      if (!friendship) return false;
    }

    await exec.run('DELETE FROM close_friends WHERE user_id = ?', [userId]);
    const now = Date.now();
    for (const friendId of uniqueIds) {
      await exec.run(
        'INSERT INTO close_friends (user_id, friend_id, created_at) VALUES (?, ?, ?)',
        [userId, friendId, now]
      );
    }
    return true;
  });
}

export const ALLOWED_MOMENT_MEDIA_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

function normalizeBgColor(raw?: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().toLowerCase();
  return /^[a-z0-9_-]{1,24}$/.test(trimmed) ? trimmed : undefined;
}

export async function createMoment(params: {
  userId: string;
  text: string;
  bgColor?: string;
  audience: MomentAudience;
  media?: { content: Buffer; mimeType: string; name: string; durationSec?: number };
}): Promise<Moment | null> {
  const text = params.text.trim();
  const bgColor = normalizeBgColor(params.bgColor);
  const safeDuration =
    typeof params.media?.durationSec === 'number' &&
    Number.isFinite(params.media.durationSec) &&
    params.media.durationSec > 0
      ? Math.min(35, Math.max(1, Math.round(params.media.durationSec)))
      : undefined;

  if (
    text.length > 500 ||
    (!text && !params.media) ||
    !MOMENT_AUDIENCES.has(params.audience) ||
    (params.media &&
      (params.media.content.length === 0 ||
        params.media.content.length > 10 * 1024 * 1024 ||
        !ALLOWED_MOMENT_MEDIA_MIMES.has(params.media.mimeType)))
  ) {
    return null;
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  const expiresAt = now + 24 * 60 * 60 * 1000;
  return withTransaction(async (exec) => {
    const userSql = pgPool
      ? 'SELECT is_anonymous FROM users WHERE id = ? FOR UPDATE'
      : 'SELECT is_anonymous FROM users WHERE id = ?';
    const user = await exec.get<{ is_anonymous: number }>(
      userSql,
      [params.userId]
    );
    if (!user || user.is_anonymous) return null;
    const activeCount = await exec.get<{ count: number | string }>(
      'SELECT COUNT(*) AS count FROM moments WHERE user_id = ? AND expires_at > ?',
      [params.userId, now]
    );
    if (Number(activeCount?.count || 0) >= MAX_ACTIVE_MOMENTS) return null;
    if (params.audience === 'CLOSE_FRIENDS') {
      const closeFriend = await exec.get(
        `SELECT 1 FROM close_friends cf
         INNER JOIN friendships f
           ON f.status = 'ACCEPTED'
           AND ((f.user_a_id = cf.user_id AND f.user_b_id = cf.friend_id)
             OR (f.user_a_id = cf.friend_id AND f.user_b_id = cf.user_id))
         WHERE cf.user_id = ? LIMIT 1`,
        [params.userId]
      );
      if (!closeFriend) return null;
    }
    await exec.run(
      `INSERT INTO moments
       (id, user_id, text, bg_color, media_content, media_mime, media_name, duration_sec, audience, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        params.userId,
        text,
        bgColor || null,
        params.media?.content || null,
        params.media?.mimeType || null,
        params.media?.name || null,
        safeDuration ?? null,
        params.audience,
        now,
        expiresAt,
      ]
    );
    const userRow = await exec.get(
      'SELECT name, username, avatar_url FROM users WHERE id = ?',
      [params.userId]
    );
    return {
      id,
      userId: params.userId,
      userName: userRow?.name || '',
      username: userRow?.username || undefined,
      avatarUrl: userRow?.avatar_url || undefined,
      text,
      bgColor,
      mediaUrl: params.media ? `/api/moments/${encodeURIComponent(id)}/media` : undefined,
      mediaType: params.media?.mimeType || undefined,
      mediaName: params.media?.name || undefined,
      durationSec: safeDuration,
      audience: params.audience,
      createdAt: now,
      expiresAt,
      reactions: {},
      viewedByMe: true,
      viewCount: 0,
    };
  });
}

export async function listMoments(userId: string, now = Date.now()): Promise<Moment[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    `SELECT m.id, m.user_id, u.name AS user_name, u.username, u.avatar_url,
            m.text, m.bg_color, m.media_mime, m.media_name, m.duration_sec,
            m.audience, m.reposted_from_user_id, m.reposted_from_name, m.reposted_from_username,
            m.created_at, m.expires_at,
            (SELECT emoji FROM moment_reactions mr
             WHERE mr.moment_id = m.id AND mr.user_id = ? LIMIT 1) AS my_reaction,
            (SELECT 1 FROM moment_views mv
             WHERE mv.moment_id = m.id AND mv.user_id = ? LIMIT 1) AS viewed_by_me
     FROM moments m
     INNER JOIN users u ON u.id = m.user_id
     WHERE m.expires_at > ?
       AND (
         m.user_id = ?
         OR EXISTS (
           SELECT 1 FROM friendships f
           WHERE f.status = 'ACCEPTED'
             AND ((f.user_a_id = m.user_id AND f.user_b_id = ?)
               OR (f.user_a_id = ? AND f.user_b_id = m.user_id))
             AND (
               m.audience = 'FRIENDS'
               OR EXISTS (
                 SELECT 1 FROM close_friends cf
                 WHERE cf.user_id = m.user_id AND cf.friend_id = ?
               )
             )
         )
       )
     ORDER BY m.created_at DESC
     LIMIT 200`,
    [userId, userId, now, userId, userId, userId, userId]
  );
  if (rows.length === 0) return [];

  const momentIds = rows.map((row) => row.id);
  const placeholders = momentIds.map(() => '?').join(', ');
  const reactionRows = await exec.all<{ moment_id: string; emoji: string }>(
    `SELECT moment_id, emoji FROM moment_reactions WHERE moment_id IN (${placeholders})`,
    momentIds
  );
  const reactions = new Map<string, Record<string, number>>();
  for (const row of reactionRows) {
    const current = reactions.get(row.moment_id) || {};
    current[row.emoji] = (current[row.emoji] || 0) + 1;
    reactions.set(row.moment_id, current);
  }

  const ownedMomentIds = rows.filter((row) => row.user_id === userId).map((row) => row.id);
  const viewCounts = new Map<string, number>();
  if (ownedMomentIds.length > 0) {
    const ownedPlaceholders = ownedMomentIds.map(() => '?').join(', ');
    const countRows = await exec.all<{ moment_id: string; cnt: number | string }>(
      `SELECT moment_id, COUNT(*) AS cnt
       FROM moment_views
       WHERE moment_id IN (${ownedPlaceholders}) AND user_id != ?
       GROUP BY moment_id`,
      [...ownedMomentIds, userId]
    );
    for (const row of countRows) {
      viewCounts.set(row.moment_id, Number(row.cnt || 0));
    }
  }

  return rows.map((row) => {
    const isOwner = row.user_id === userId;
    return {
      id: row.id,
      userId: row.user_id,
      userName: row.user_name || '',
      username: row.username || undefined,
      avatarUrl: row.avatar_url || undefined,
      text: row.text || '',
      bgColor: row.bg_color || undefined,
      mediaUrl: row.media_mime ? `/api/moments/${encodeURIComponent(row.id)}/media` : undefined,
      mediaType: row.media_mime || undefined,
      mediaName: row.media_name || undefined,
      durationSec: row.duration_sec !== null && row.duration_sec !== undefined ? Number(row.duration_sec) : undefined,
      audience: row.audience === 'CLOSE_FRIENDS' ? 'CLOSE_FRIENDS' : 'FRIENDS',
      createdAt: Number(row.created_at),
      expiresAt: Number(row.expires_at),
      reactions: reactions.get(row.id) || {},
      myReaction: row.my_reaction || undefined,
      viewedByMe: isOwner ? true : Boolean(row.viewed_by_me),
      viewCount: isOwner ? viewCounts.get(row.id) || 0 : undefined,
      repostedFromUserId: row.reposted_from_user_id || undefined,
      repostedFromName: row.reposted_from_name || undefined,
      repostedFromUsername: row.reposted_from_username || undefined,
    };
  });
}

export async function countActiveMoments(userId: string, now = Date.now()): Promise<number> {
  await initDb();
  const result = await getDefaultExecutor().get<{ count: number | string }>(
    'SELECT COUNT(*) AS count FROM moments WHERE user_id = ? AND expires_at > ?',
    [userId, now]
  );
  return Number(result?.count || 0);
}

async function canViewMoment(exec: SqlExecutor, momentId: string, userId: string, now: number): Promise<boolean> {
  const row = await exec.get(
    `SELECT 1 FROM moments m
     WHERE m.id = ? AND m.expires_at > ?
       AND (
         m.user_id = ?
         OR EXISTS (
           SELECT 1 FROM friendships f
           WHERE f.status = 'ACCEPTED'
             AND ((f.user_a_id = m.user_id AND f.user_b_id = ?)
               OR (f.user_a_id = ? AND f.user_b_id = m.user_id))
             AND (
               m.audience = 'FRIENDS'
               OR EXISTS (
                 SELECT 1 FROM close_friends cf
                 WHERE cf.user_id = m.user_id AND cf.friend_id = ?
               )
             )
         )
       )`,
    [momentId, now, userId, userId, userId, userId]
  );
  return Boolean(row);
}

export async function getMomentMedia(
  momentId: string,
  userId: string,
  now = Date.now()
): Promise<{ content: Buffer; mimeType: string; name: string } | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<{ media_content: Buffer; media_mime: string; media_name: string }>(
    `SELECT m.media_content, m.media_mime, m.media_name FROM moments m
     WHERE m.id = ? AND m.expires_at > ? AND m.media_content IS NOT NULL
       AND (
         m.user_id = ?
         OR EXISTS (
           SELECT 1 FROM friendships f
           WHERE f.status = 'ACCEPTED'
             AND ((f.user_a_id = m.user_id AND f.user_b_id = ?)
               OR (f.user_a_id = ? AND f.user_b_id = m.user_id))
             AND (
               m.audience = 'FRIENDS'
               OR EXISTS (
                 SELECT 1 FROM close_friends cf
                 WHERE cf.user_id = m.user_id AND cf.friend_id = ?
               )
             )
         )
       )`,
    [momentId, now, userId, userId, userId, userId]
  );
  if (!row) return null;
  return {
    content: Buffer.isBuffer(row.media_content)
      ? row.media_content
      : Buffer.from(row.media_content),
    mimeType: row.media_mime,
    name: row.media_name,
  };
}

export const ALLOWED_CHAT_THEME_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

export const MAX_CHAT_THEME_VIDEO_SECONDS = 30;

export async function createChatThemeVideo(params: {
  userId: string;
  content: Buffer;
  mimeType: string;
  durationSec: number;
}): Promise<{ id: string; mimeType: string; durationSec: number; createdAt: number } | null> {
  await initDb();
  const safeDuration = Math.round(Number(params.durationSec));
  if (
    !params.userId ||
    !Buffer.isBuffer(params.content) ||
    params.content.length === 0 ||
    params.content.length > 10 * 1024 * 1024 ||
    !ALLOWED_CHAT_THEME_VIDEO_MIMES.has(params.mimeType) ||
    !Number.isFinite(safeDuration) ||
    safeDuration < 1 ||
    safeDuration > MAX_CHAT_THEME_VIDEO_SECONDS
  ) {
    return null;
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  return withTransaction(async (exec) => {
    const user = await exec.get<{ id: string }>('SELECT id FROM users WHERE id = ?', [params.userId]);
    if (!user) return null;

    await exec.run(
      `INSERT INTO chat_theme_videos (id, user_id, media_content, media_mime, duration_sec, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, params.userId, params.content, params.mimeType, safeDuration, now]
    );

    // Keep storage tidy: retain the 4 newest theme videos per user plus any still actively referenced
    const rows = await exec.all<{ id: string }>(
      `SELECT id FROM chat_theme_videos
       WHERE user_id = ?
       ORDER BY created_at DESC`,
      [params.userId]
    );
    if (rows.length > 4) {
      const staleCandidates = rows.slice(4);
      const userBgRow = await exec.get<{ chat_bg: string }>(
        'SELECT chat_bg FROM users WHERE id = ?',
        [params.userId]
      );
      const prefRows = await exec.all<{ wallpaper: string }>(
        `SELECT wallpaper FROM user_room_prefs WHERE user_id = ? AND wallpaper LIKE 'video:%'`,
        [params.userId]
      );
      const sharedRoomRows = await exec.all<{ shared_wallpaper: string }>(
        `SELECT shared_wallpaper FROM rooms WHERE shared_wallpaper LIKE 'video:%'`
      );
      const activeRefs = [
        String(userBgRow?.chat_bg || ''),
        ...prefRows.map((p) => String(p.wallpaper || '')),
        ...sharedRoomRows.map((r) => String(r.shared_wallpaper || '')),
      ];
      for (const candidate of staleCandidates) {
        const isReferenced = activeRefs.some((ref) => ref.includes(candidate.id));
        if (!isReferenced) {
          await exec.run('DELETE FROM chat_theme_videos WHERE id = ?', [candidate.id]);
        }
      }
    }

    return {
      id,
      mimeType: params.mimeType,
      durationSec: safeDuration,
      createdAt: now,
    };
  });
}

export async function getChatThemeVideo(
  id: string
): Promise<{ content: Buffer; mimeType: string; durationSec: number } | null> {
  await initDb();
  const cleanId = String(id || '').trim();
  if (!/^[a-f0-9-]{8,64}$/i.test(cleanId)) return null;
  const exec = getDefaultExecutor();
  const row = await exec.get<{
    media_content: Buffer;
    media_mime: string;
    duration_sec: number;
  }>(
    'SELECT media_content, media_mime, duration_sec FROM chat_theme_videos WHERE id = ?',
    [cleanId]
  );
  if (!row) return null;
  return {
    content: Buffer.isBuffer(row.media_content)
      ? row.media_content
      : Buffer.from(row.media_content),
    mimeType: row.media_mime,
    durationSec: Number(row.duration_sec || 0),
  };
}

export const ALLOWED_CHAT_THEME_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export async function createChatThemeImage(params: {
  userId: string;
  content: Buffer;
  mimeType: string;
}): Promise<{ id: string; mimeType: string; createdAt: number } | null> {
  await initDb();
  if (
    !params.userId ||
    !Buffer.isBuffer(params.content) ||
    params.content.length === 0 ||
    params.content.length > 10 * 1024 * 1024 ||
    !ALLOWED_CHAT_THEME_IMAGE_MIMES.has(params.mimeType)
  ) {
    return null;
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  return withTransaction(async (exec) => {
    const user = await exec.get<{ id: string }>('SELECT id FROM users WHERE id = ?', [params.userId]);
    if (!user) return null;

    await exec.run(
      `INSERT INTO chat_theme_images (id, user_id, media_content, media_mime, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [id, params.userId, params.content, params.mimeType, now]
    );

    const rows = await exec.all<{ id: string }>(
      `SELECT id FROM chat_theme_images
       WHERE user_id = ?
       ORDER BY created_at DESC`,
      [params.userId]
    );
    if (rows.length > 6) {
      const staleCandidates = rows.slice(6);
      const userBgRow = await exec.get<{ chat_bg: string }>(
        'SELECT chat_bg FROM users WHERE id = ?',
        [params.userId]
      );
      const prefRows = await exec.all<{ wallpaper: string }>(
        `SELECT wallpaper FROM user_room_prefs WHERE user_id = ? AND wallpaper LIKE 'image:%'`,
        [params.userId]
      );
      const sharedRoomRows = await exec.all<{ shared_wallpaper: string }>(
        `SELECT shared_wallpaper FROM rooms WHERE shared_wallpaper LIKE 'image:%'`
      );
      const activeRefs = [
        String(userBgRow?.chat_bg || ''),
        ...prefRows.map((p) => String(p.wallpaper || '')),
        ...sharedRoomRows.map((r) => String(r.shared_wallpaper || '')),
      ];
      for (const candidate of staleCandidates) {
        const isReferenced = activeRefs.some((ref) => ref.includes(candidate.id));
        if (!isReferenced) {
          await exec.run('DELETE FROM chat_theme_images WHERE id = ?', [candidate.id]);
        }
      }
    }

    return {
      id,
      mimeType: params.mimeType,
      createdAt: now,
    };
  });
}

export async function getChatThemeImage(
  id: string
): Promise<{ content: Buffer; mimeType: string } | null> {
  await initDb();
  const cleanId = String(id || '').trim();
  if (!/^[a-f0-9-]{8,64}$/i.test(cleanId)) return null;
  const exec = getDefaultExecutor();
  const row = await exec.get<{
    media_content: Buffer;
    media_mime: string;
  }>(
    'SELECT media_content, media_mime FROM chat_theme_images WHERE id = ?',
    [cleanId]
  );
  if (!row) return null;
  return {
    content: Buffer.isBuffer(row.media_content)
      ? row.media_content
      : Buffer.from(row.media_content),
    mimeType: row.media_mime,
  };
}

export async function toggleMomentReaction(
  momentId: string,
  userId: string,
  emoji: string
): Promise<{ ok: boolean; action: 'added' | 'updated' | 'removed' }> {
  if (!(MOMENT_REACTION_EMOJIS as readonly string[]).includes(emoji)) {
    return { ok: false, action: 'removed' };
  }
  return withTransaction(async (exec) => {
    const selectSql = pgPool
      ? `SELECT id FROM moments WHERE id = ? FOR UPDATE`
      : 'SELECT id FROM moments WHERE id = ?';
    const moment = await exec.get(selectSql, [momentId]);
    if (!moment || !(await canViewMoment(exec, momentId, userId, Date.now()))) {
      return { ok: false, action: 'removed' as const };
    }
    const existing = await exec.get<{ emoji: string }>(
      'SELECT emoji FROM moment_reactions WHERE moment_id = ? AND user_id = ?',
      [momentId, userId]
    );
    if (existing?.emoji === emoji) {
      await exec.run('DELETE FROM moment_reactions WHERE moment_id = ? AND user_id = ?', [
        momentId,
        userId,
      ]);
      return { ok: true, action: 'removed' as const };
    }
    await exec.run(
      `INSERT INTO moment_reactions (moment_id, user_id, emoji, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (moment_id, user_id)
       DO UPDATE SET emoji = excluded.emoji, created_at = excluded.created_at`,
      [momentId, userId, emoji, Date.now()]
    );
    return { ok: true, action: existing ? ('updated' as const) : ('added' as const) };
  });
}

export async function recordMomentView(
  momentId: string,
  viewerUserId: string
): Promise<{ recorded: boolean; ownerId?: string }> {
  await initDb();
  const now = Date.now();
  return withTransaction(async (exec) => {
    const moment = await exec.get<{ id: string; user_id: string }>(
      'SELECT id, user_id FROM moments WHERE id = ? AND expires_at > ?',
      [momentId, now]
    );
    if (!moment || !(await canViewMoment(exec, momentId, viewerUserId, now))) {
      return { recorded: false };
    }
    if (moment.user_id === viewerUserId) {
      return { recorded: false, ownerId: moment.user_id };
    }
    const res = await exec.run(
      `INSERT INTO moment_views (moment_id, user_id, viewed_at)
       VALUES (?, ?, ?)
       ON CONFLICT (moment_id, user_id) DO NOTHING`,
      [momentId, viewerUserId, now]
    );
    return { recorded: res.changes > 0, ownerId: moment.user_id };
  });
}

export async function listMomentViewers(
  momentId: string,
  ownerUserId: string
): Promise<MomentViewer[] | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const moment = await exec.get<{ id: string; user_id: string }>(
    'SELECT id, user_id FROM moments WHERE id = ? AND expires_at > ?',
    [momentId, now]
  );
  if (!moment || moment.user_id !== ownerUserId) {
    return null;
  }
  const rows = await exec.all<{
    user_id: string;
    name: string;
    username: string | null;
    avatar_url: string | null;
    viewed_at: number;
    reaction: string | null;
  }>(
    `SELECT mv.user_id, u.name, u.username, u.avatar_url, mv.viewed_at,
            mr.emoji AS reaction
     FROM moment_views mv
     INNER JOIN users u ON u.id = mv.user_id
     LEFT JOIN moment_reactions mr
       ON mr.moment_id = mv.moment_id AND mr.user_id = mv.user_id
     WHERE mv.moment_id = ? AND mv.user_id != ?
     ORDER BY mv.viewed_at DESC`,
    [momentId, ownerUserId]
  );
  return rows.map((row) => ({
    userId: row.user_id,
    userName: row.name || '',
    username: row.username || undefined,
    avatarUrl: row.avatar_url || undefined,
    viewedAt: Number(row.viewed_at),
    reaction: row.reaction || undefined,
  }));
}

export async function repostMoment(params: {
  momentId: string;
  userId: string;
  audience: MomentAudience;
  note?: string;
}): Promise<Moment | null> {
  if (!MOMENT_AUDIENCES.has(params.audience)) return null;
  const now = Date.now();
  const expiresAt = now + 24 * 60 * 60 * 1000;
  const newId = crypto.randomUUID();
  return withTransaction(async (exec) => {
    const userSql = pgPool
      ? 'SELECT is_anonymous, name, username, avatar_url FROM users WHERE id = ? FOR UPDATE'
      : 'SELECT is_anonymous, name, username, avatar_url FROM users WHERE id = ?';
    const actor = await exec.get<{
      is_anonymous: number;
      name: string;
      username: string | null;
      avatar_url: string | null;
    }>(userSql, [params.userId]);
    if (!actor || actor.is_anonymous) return null;

    const activeCount = await exec.get<{ count: number | string }>(
      'SELECT COUNT(*) AS count FROM moments WHERE user_id = ? AND expires_at > ?',
      [params.userId, now]
    );
    if (Number(activeCount?.count || 0) >= MAX_ACTIVE_MOMENTS) return null;

    if (params.audience === 'CLOSE_FRIENDS') {
      const closeFriend = await exec.get(
        `SELECT 1 FROM close_friends cf
         INNER JOIN friendships f
           ON f.status = 'ACCEPTED'
           AND ((f.user_a_id = cf.user_id AND f.user_b_id = cf.friend_id)
             OR (f.user_a_id = cf.friend_id AND f.user_b_id = cf.user_id))
         WHERE cf.user_id = ? LIMIT 1`,
        [params.userId]
      );
      if (!closeFriend) return null;
    }

    if (!(await canViewMoment(exec, params.momentId, params.userId, now))) {
      return null;
    }

    const orig = await exec.get<any>(
      `SELECT m.id, m.user_id, m.text, m.bg_color, m.media_content, m.media_mime, m.media_name, m.duration_sec,
              m.reposted_from_user_id, m.reposted_from_name, m.reposted_from_username,
              u.name AS owner_name, u.username AS owner_username
       FROM moments m
       INNER JOIN users u ON u.id = m.user_id
       WHERE m.id = ? AND m.expires_at > ?`,
      [params.momentId, now]
    );
    if (!orig) return null;

    const noteText = typeof params.note === 'string' ? params.note.trim().slice(0, 500) : '';
    const finalText = (noteText || orig.text || '').slice(0, 500);
    const fromUserId = orig.reposted_from_user_id || orig.user_id;
    const fromName = orig.reposted_from_name || orig.owner_name || '';
    const fromUsername = orig.reposted_from_username || orig.owner_username || undefined;
    const mediaBuffer = orig.media_content
      ? Buffer.isBuffer(orig.media_content)
        ? orig.media_content
        : Buffer.from(orig.media_content)
      : null;

    await exec.run(
      `INSERT INTO moments
       (id, user_id, text, bg_color, media_content, media_mime, media_name, duration_sec, audience,
        reposted_from_user_id, reposted_from_name, reposted_from_username, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId,
        params.userId,
        finalText,
        orig.bg_color || null,
        mediaBuffer,
        orig.media_mime || null,
        orig.media_name || null,
        orig.duration_sec ?? null,
        params.audience,
        fromUserId,
        fromName,
        fromUsername || null,
        now,
        expiresAt,
      ]
    );

    return {
      id: newId,
      userId: params.userId,
      userName: actor.name || '',
      username: actor.username || undefined,
      avatarUrl: actor.avatar_url || undefined,
      text: finalText,
      bgColor: orig.bg_color || undefined,
      mediaUrl: orig.media_mime ? `/api/moments/${encodeURIComponent(newId)}/media` : undefined,
      mediaType: orig.media_mime || undefined,
      mediaName: orig.media_name || undefined,
      durationSec: orig.duration_sec !== null && orig.duration_sec !== undefined ? Number(orig.duration_sec) : undefined,
      audience: params.audience,
      createdAt: now,
      expiresAt,
      reactions: {},
      viewedByMe: true,
      viewCount: 0,
      repostedFromUserId: fromUserId,
      repostedFromName: fromName || undefined,
      repostedFromUsername: fromUsername || undefined,
    };
  });
}

export async function deleteMoment(momentId: string, userId: string): Promise<boolean> {
  await initDb();
  const result = await getDefaultExecutor().run(
    'DELETE FROM moments WHERE id = ? AND user_id = ?',
    [momentId, userId]
  );
  return result.changes === 1;
}

export async function purgeExpiredMoments(now = Date.now()): Promise<number> {
  await initDb();
  const result = await getDefaultExecutor().run('DELETE FROM moments WHERE expires_at <= ?', [now]);
  return result.changes;
}

export async function sendFriendRequest(
  userId: string,
  rawUsername: string
): Promise<{ status: FriendRequestCreationStatus; targetId?: string }> {
  const normalized = normalizeUsername(rawUsername);
  if (!normalized) return { status: 'INVALID_USERNAME' };

  return withTransaction(async (exec) => {
    const sender = await exec.get<{ is_anonymous: number }>(
      'SELECT is_anonymous FROM users WHERE id = ?',
      [userId]
    );
    if (!sender || Boolean(sender.is_anonymous)) return { status: 'ACCOUNT_REQUIRED' };

    const target = await exec.get<{ id: string; is_anonymous: number }>(
      'SELECT id, is_anonymous FROM users WHERE username_lower = ?',
      [normalized.lower]
    );
    if (!target) return { status: 'NOT_FOUND' };
    if (target.id === userId) return { status: 'SELF' };
    if (Boolean(target.is_anonymous)) return { status: 'ANONYMOUS' };

    const blockRow = await exec.get<{ blocker_id: string }>(
      `SELECT blocker_id FROM blocked_users
       WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
       LIMIT 1`,
      [userId, target.id, target.id, userId]
    );
    if (blockRow) return { status: 'BLOCKED', targetId: target.id };

    const [userA, userB] = [userId, target.id].sort();
    const existing = await exec.get<{ requested_by: string; status: string }>(
      'SELECT requested_by, status FROM friendships WHERE user_a_id = ? AND user_b_id = ?',
      [userA, userB]
    );
    if (existing?.status === 'ACCEPTED') return { status: 'ALREADY_FRIENDS', targetId: target.id };
    if (existing?.status === 'PENDING') {
      return {
        status: existing.requested_by === userId ? 'ALREADY_PENDING' : 'INCOMING_REQUEST',
        targetId: target.id,
      };
    }

    const now = Date.now();
    await exec.run(
      `INSERT INTO friendships (user_a_id, user_b_id, requested_by, status, created_at, updated_at)
       VALUES (?, ?, ?, 'PENDING', ?, ?)
       ON CONFLICT (user_a_id, user_b_id) DO NOTHING`,
      [userA, userB, userId, now, now]
    );
    const saved = await exec.get<{ requested_by: string; status: string }>(
      'SELECT requested_by, status FROM friendships WHERE user_a_id = ? AND user_b_id = ?',
      [userA, userB]
    );
    if (saved?.status === 'ACCEPTED') return { status: 'ALREADY_FRIENDS', targetId: target.id };
    return {
      status: saved?.requested_by === userId ? 'CREATED' : 'INCOMING_REQUEST',
      targetId: target.id,
    };
  });
}

export async function respondToFriendRequest(
  userId: string,
  friendId: string,
  action: 'accept' | 'decline'
): Promise<boolean> {
  if (userId === friendId) return false;
  const [userA, userB] = [userId, friendId].sort();
  return withTransaction(async (exec) => {
    const request = await exec.get<{ requested_by: string; status: string }>(
      'SELECT requested_by, status FROM friendships WHERE user_a_id = ? AND user_b_id = ?',
      [userA, userB]
    );
    if (!request || request.status !== 'PENDING' || request.requested_by === userId) return false;

    if (action === 'accept') {
      const result = await exec.run(
        `UPDATE friendships SET status = 'ACCEPTED', updated_at = ?
         WHERE user_a_id = ? AND user_b_id = ? AND status = 'PENDING'`,
        [Date.now(), userA, userB]
      );
      return result.changes > 0;
    }

    const result = await exec.run(
      `DELETE FROM friendships
       WHERE user_a_id = ? AND user_b_id = ? AND status = 'PENDING'`,
      [userA, userB]
    );
    return result.changes > 0;
  });
}

export async function getOrCreateFriendRoom(
  userId: string,
  friendId: string
): Promise<{ room: Room; messages: Message[]; resources: RoomResource[] } | null> {
  if (userId === friendId) return null;
  const [userA, userB] = [userId, friendId].sort();

  return withTransaction(async (exec) => {
    const friendship = await exec.get<{ status: string }>(
      'SELECT status FROM friendships WHERE user_a_id = ? AND user_b_id = ?',
      [userA, userB]
    );
    if (friendship?.status !== 'ACCEPTED') return null;

    const candidateId = await generateUniqueRoomId(exec);
    const now = Date.now();
    await exec.run(
      `INSERT INTO rooms (
         id, name, type, created_by, created_at, active_bots, admin_ids, is_direct, direct_user_a, direct_user_b
       ) VALUES (?, 'Friend chat', 'PRIVATE', ?, ?, '[]', ?, 1, ?, ?)
       ON CONFLICT (direct_user_a, direct_user_b) WHERE is_direct = 1 DO NOTHING`,
      [candidateId, userId, now, JSON.stringify([userA, userB]), userA, userB]
    );

    const directRoom = await exec.get<{ id: string }>(
      'SELECT id FROM rooms WHERE is_direct = 1 AND direct_user_a = ? AND direct_user_b = ?',
      [userA, userB]
    );
    if (!directRoom) throw new Error('Could not create or load the friend chat.');

    for (const memberId of [userA, userB]) {
      await exec.run(
        `INSERT INTO room_members (room_id, user_id, joined_at)
         VALUES (?, ?, ?)
         ON CONFLICT (room_id, user_id) DO NOTHING`,
        [directRoom.id, memberId, now]
      );
    }

    const roomRow = await exec.get(
      `SELECT r.*, u.name AS creator_name,
              (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = r.id) AS member_count,
              up.is_pinned AS pref_is_pinned,
              up.is_muted AS pref_is_muted,
              up.theme AS pref_theme,
              up.accent_color AS pref_accent_color,
              up.wallpaper AS pref_wallpaper,
              CASE WHEN r.direct_user_a = ? THEN direct_b.id ELSE direct_a.id END AS direct_user_id,
              CASE WHEN r.direct_user_a = ? THEN direct_b.name ELSE direct_a.name END AS direct_name,
              CASE WHEN r.direct_user_a = ? THEN direct_b.username ELSE direct_a.username END AS direct_username,
              CASE WHEN r.direct_user_a = ? THEN direct_b.avatar_url ELSE direct_a.avatar_url END AS direct_avatar_url,
              CASE WHEN r.direct_user_a = ? THEN direct_b.vibe ELSE direct_a.vibe END AS direct_vibe,
              CASE WHEN r.direct_user_a = ? THEN direct_b.last_seen ELSE direct_a.last_seen END AS direct_last_seen,
              CASE WHEN r.direct_user_a = ? THEN direct_b.e2ee_public_key ELSE direct_a.e2ee_public_key END AS direct_e2ee_public_key,
              CASE WHEN r.direct_user_a = ? THEN direct_b.e2ee_key_fingerprint ELSE direct_a.e2ee_key_fingerprint END AS direct_e2ee_key_fingerprint,
              CASE WHEN r.direct_user_a = ? THEN direct_b.premium_expires_at ELSE direct_a.premium_expires_at END AS direct_premium_expires_at
       FROM rooms r
       LEFT JOIN users u ON u.id = r.created_by
       LEFT JOIN users direct_a ON direct_a.id = r.direct_user_a
       LEFT JOIN users direct_b ON direct_b.id = r.direct_user_b
       LEFT JOIN user_room_prefs up ON up.room_id = r.id AND up.user_id = ?
       WHERE r.id = ?`,
      [userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, directRoom.id]
    );
    if (!roomRow) throw new Error('Could not load the friend chat.');

    const clearedRow = await exec.get<{ cleared_at: number | string }>(
      'SELECT cleared_at FROM user_room_prefs WHERE user_id = ? AND room_id = ?',
      [userId, directRoom.id]
    );
    const clearedAt = Number(clearedRow?.cleared_at || 0);

    const messageRows = await exec.all(
      `SELECT m.*,
              COALESCE(NULLIF(m.sender_username, ''), u.username, '') AS resolved_sender_username,
              COALESCE(u.bubble_style, NULLIF(m.sender_bubble_style, ''), '') AS resolved_sender_bubble_style
       FROM messages m
       LEFT JOIN users u ON u.id = m.sender_id
       WHERE m.room_id = ? AND m.timestamp > ? AND (m.expires_at IS NULL OR m.expires_at > ?)
       ORDER BY m.timestamp ASC LIMIT 250`,
      [directRoom.id, clearedAt, now]
    );
    const resourceRows = await exec.all(
      'SELECT * FROM room_resources WHERE room_id = ? ORDER BY created_at DESC LIMIT 100',
      [directRoom.id]
    );

    return {
      room: { ...mapRoomRow(roomRow), isMember: true },
      messages: messageRows.map(mapMessageRow),
      resources: resourceRows.map(mapResourceRow),
    };
  });
}

export async function createRoom(
  userId: string,
  type: 'PRIVATE' | 'GROUP',
  customName?: string,
  options?: {
    isBroadcast?: boolean;
    requiresApproval?: boolean;
    allowMemberApproval?: boolean;
    broadcastNote?: string;
  }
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
    const expiresAt = now + 48 * 60 * 60 * 1000;
    const adminIds = JSON.stringify([userId]);
    const isBroadcast = options?.isBroadcast ? 1 : 0;
    const requiresApproval =
      typeof options?.requiresApproval === 'boolean'
        ? options.requiresApproval
          ? 1
          : 0
        : isBroadcast;
    const allowMemberApproval =
      safeType === 'GROUP' && options?.allowMemberApproval ? 1 : 0;
    const broadcastNote =
      typeof options?.broadcastNote === 'string'
        ? options.broadcastNote.trim().slice(0, 120)
        : '';
    const broadcastEmptySince = isBroadcast ? now : null;

    await exec.run(
      `INSERT INTO rooms (id, name, type, created_by, created_at, expires_at, active_bots, admin_ids, is_broadcast, requires_approval, allow_member_approval, broadcast_note, broadcast_empty_since)
       VALUES (?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?)`,
      [
        id,
        name,
        safeType,
        userId,
        now,
        expiresAt,
        adminIds,
        isBroadcast,
        requiresApproval,
        allowMemberApproval,
        broadcastNote,
        broadcastEmptySince,
      ]
    );

    await exec.run(
      `INSERT INTO room_members (room_id, user_id, joined_at)
       VALUES (?, ?, ?)
       ON CONFLICT (room_id, user_id) DO NOTHING`,
      [id, userId, now]
    );

    const row = await exec.get(
      `SELECT r.*, u.name AS creator_name,
              (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = r.id) AS member_count
       FROM rooms r
       LEFT JOIN users u ON u.id = r.created_by
       WHERE r.id = ?`,
      [id]
    );
    return { ...mapRoomRow(row), isMember: true };
  });
}

export async function attemptJoinRoom(
  roomId: string,
  userId: string
): Promise<
  | { status: 'NOT_FOUND' }
  | {
      status: 'APPROVAL_REQUIRED';
      room: Room;
      requestStatus: 'NONE' | 'PENDING' | 'REJECTED';
    }
  | {
      status: 'JOINED';
      room: Room;
      messages: Message[];
      resources: RoomResource[];
      joinRequests: RoomJoinRequest[];
    }
> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  const [roomRow, alreadyMember] = await Promise.all([
    exec.get(
      `SELECT r.*, u.name AS creator_name,
              (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = r.id) AS member_count,
              up.is_pinned AS pref_is_pinned,
              up.is_muted AS pref_is_muted,
              up.theme AS pref_theme,
              up.accent_color AS pref_accent_color,
              up.wallpaper AS pref_wallpaper,
              CASE WHEN r.direct_user_a = ? THEN direct_b.id ELSE direct_a.id END AS direct_user_id,
              CASE WHEN r.direct_user_a = ? THEN direct_b.name ELSE direct_a.name END AS direct_name,
              CASE WHEN r.direct_user_a = ? THEN direct_b.username ELSE direct_a.username END AS direct_username,
              CASE WHEN r.direct_user_a = ? THEN direct_b.avatar_url ELSE direct_a.avatar_url END AS direct_avatar_url,
              CASE WHEN r.direct_user_a = ? THEN direct_b.vibe ELSE direct_a.vibe END AS direct_vibe,
              CASE WHEN r.direct_user_a = ? THEN direct_b.last_seen ELSE direct_a.last_seen END AS direct_last_seen,
              CASE WHEN r.direct_user_a = ? THEN direct_b.e2ee_public_key ELSE direct_a.e2ee_public_key END AS direct_e2ee_public_key,
              CASE WHEN r.direct_user_a = ? THEN direct_b.e2ee_key_fingerprint ELSE direct_a.e2ee_key_fingerprint END AS direct_e2ee_key_fingerprint,
              CASE WHEN r.direct_user_a = ? THEN direct_b.premium_expires_at ELSE direct_a.premium_expires_at END AS direct_premium_expires_at
       FROM rooms r
       LEFT JOIN users u ON u.id = r.created_by
       LEFT JOIN users direct_a ON direct_a.id = r.direct_user_a
       LEFT JOIN users direct_b ON direct_b.id = r.direct_user_b
       LEFT JOIN user_room_prefs up ON up.room_id = r.id AND up.user_id = ?
       WHERE r.id = ?`,
      [userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, cleanId]
    ),
    isRoomMember(cleanId, userId),
  ]);
  if (!roomRow) return { status: 'NOT_FOUND' };

  const room = mapRoomRow(roomRow);

  if (room.isDirect && !alreadyMember) return { status: 'NOT_FOUND' };

  if (!alreadyMember && room.createdBy !== userId && room.requiresApproval) {
    const reqRow = await exec.get<{ status: string }>(
      'SELECT status FROM room_join_requests WHERE room_id = ? AND user_id = ?',
      [cleanId, userId]
    );
    if (!reqRow || reqRow.status !== 'APPROVED') {
      const reqStatus =
        reqRow?.status === 'PENDING' || reqRow?.status === 'REJECTED' ? reqRow.status : 'NONE';
      return {
        status: 'APPROVAL_REQUIRED',
        room: { ...room, isMember: false, requestStatus: reqStatus },
        requestStatus: reqStatus,
      };
    }
  }

  if (!alreadyMember) {
    await exec.run(
      `INSERT INTO room_members (room_id, user_id, joined_at)
       VALUES (?, ?, ?)
       ON CONFLICT (room_id, user_id) DO NOTHING`,
      [cleanId, userId, Date.now()]
    );
  }

  const now = Date.now();
  const canModerateRequests =
    room.createdBy === userId ||
    room.adminIds.includes(userId) ||
    (Boolean(room.allowMemberApproval) && !room.isDirect);
  const [messageRows, resourceRows, joinRequestRows] = await Promise.all([
    exec.all(
      `SELECT m.*,
              COALESCE(NULLIF(m.sender_username, ''), u.username, '') AS resolved_sender_username,
              COALESCE(u.bubble_style, NULLIF(m.sender_bubble_style, ''), '') AS resolved_sender_bubble_style
       FROM messages m
       LEFT JOIN users u ON u.id = m.sender_id
       WHERE m.room_id = ? AND (m.expires_at IS NULL OR m.expires_at > ?)
       ORDER BY m.timestamp ASC LIMIT 250`,
      [cleanId, now]
    ),
    exec.all(
      'SELECT * FROM room_resources WHERE room_id = ? ORDER BY created_at DESC LIMIT 100',
      [cleanId]
    ),
    canModerateRequests
      ? exec.all(
          "SELECT * FROM room_join_requests WHERE room_id = ? AND status = 'PENDING' ORDER BY created_at ASC",
          [cleanId]
        )
      : Promise.resolve([]),
  ]);

  return {
    status: 'JOINED',
    room: { ...room, isMember: true },
    messages: messageRows.map(mapMessageRow),
    resources: resourceRows.map(mapResourceRow),
    joinRequests: joinRequestRows.map(mapJoinRequestRow),
  };
}

export async function joinRoom(
  roomId: string,
  userId: string
): Promise<{ room: Room; messages: Message[]; resources: RoomResource[]; joinRequests: RoomJoinRequest[] } | null> {
  const result = await attemptJoinRoom(roomId, userId);
  if (result.status !== 'JOINED') return null;
  return {
    room: result.room,
    messages: result.messages,
    resources: result.resources,
    joinRequests: result.joinRequests,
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

export async function getRoomMemberProfile(
  roomId: string,
  userId: string,
  viewerId: string
): Promise<ChatUserProfile | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  const cleanUserId = userId.trim();
  const isOwnProfile = viewerId === cleanUserId;
  const row = await exec.get(
    `SELECT u.id, u.name, u.username, u.avatar_url, u.bio, u.location, u.vibe, u.is_anonymous, u.last_seen, u.created_at,
            u.email, u.phone, u.e2ee_public_key, u.e2ee_key_fingerprint, u.e2ee_key_updated_at, u.e2ee_key_backup, u.premium_expires_at
     FROM room_members viewer_member
     INNER JOIN room_members target_member
       ON target_member.room_id = viewer_member.room_id AND target_member.user_id = ?
     INNER JOIN users u ON u.id = target_member.user_id
     WHERE viewer_member.room_id = ? AND viewer_member.user_id = ?`,
    [cleanUserId, cleanId, viewerId]
  );
  if (!row) return null;
  const premiumExpiresAt = Number(row.premium_expires_at || 0);
  return {
    id: row.id,
    name: row.name,
    username: row.username || undefined,
    avatarUrl: row.avatar_url || undefined,
    bio: row.bio || undefined,
    location: row.location || undefined,
    vibe: row.vibe || undefined,
    isAnonymous: Boolean(row.is_anonymous),
    isOwnProfile,
    lastSeen: row.last_seen ? Number(row.last_seen) : undefined,
    createdAt: row.created_at ? Number(row.created_at) : undefined,
    isVerified: premiumExpiresAt > Date.now(),
    premiumExpiresAt: premiumExpiresAt > 0 ? premiumExpiresAt : undefined,
    ...(isOwnProfile
      ? {
          email: row.email || undefined,
          phone: row.phone || undefined,
          e2eePublicKey: row.e2ee_public_key || undefined,
          e2eeKeyFingerprint: row.e2ee_key_fingerprint || undefined,
          e2eeKeyUpdatedAt: row.e2ee_key_updated_at ? Number(row.e2ee_key_updated_at) : undefined,
          hasE2eeBackup: Boolean(row.e2ee_key_backup),
        }
      : {}),
  };
}

export async function getRoomReadReceipts(roomId: string): Promise<RoomReadReceipt[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  const rows = await exec.all<{
    user_id: string;
    user_name: string | null;
    user_username: string | null;
    last_read_at: number;
    last_delivered_at: number;
  }>(
    `SELECT receipt.user_id,
            u.name AS user_name,
            u.username AS user_username,
            receipt.last_read_at,
            receipt.last_delivered_at
     FROM room_read_receipts receipt
     INNER JOIN room_members member
       ON member.room_id = receipt.room_id AND member.user_id = receipt.user_id
     LEFT JOIN users u ON u.id = receipt.user_id
     WHERE receipt.room_id = ?`,
    [cleanId]
  );
  return rows.map((row) => ({
    userId: row.user_id,
    userName: row.user_name || undefined,
    userUsername: row.user_username || undefined,
    lastDeliveredAt: Math.max(Number(row.last_delivered_at || 0), Number(row.last_read_at || 0)),
    lastReadAt: Number(row.last_read_at || 0),
  }));
}

export async function markRoomAsDelivered(
  roomId: string,
  userId: string,
  deliveredAt?: number
): Promise<RoomReadReceipt | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanId, userId))) return null;
  const ts = typeof deliveredAt === 'number' && Number.isFinite(deliveredAt) ? deliveredAt : Date.now();

  await exec.run(
    `INSERT INTO room_read_receipts (room_id, user_id, last_read_at, last_delivered_at)
     VALUES (?, ?, 0, ?)
     ON CONFLICT (room_id, user_id) DO UPDATE SET last_delivered_at =
       CASE
         WHEN room_read_receipts.last_delivered_at < excluded.last_delivered_at THEN excluded.last_delivered_at
         ELSE room_read_receipts.last_delivered_at
       END`,
    [cleanId, userId, ts]
  );

  const row = await exec.get<{
    last_read_at: number;
    last_delivered_at: number;
    user_name: string | null;
    user_username: string | null;
  }>(
    `SELECT receipt.last_read_at, receipt.last_delivered_at, u.name AS user_name, u.username AS user_username
     FROM room_read_receipts receipt
     LEFT JOIN users u ON u.id = receipt.user_id
     WHERE receipt.room_id = ? AND receipt.user_id = ?`,
    [cleanId, userId]
  );
  return row
    ? {
        userId,
        userName: row.user_name || undefined,
        userUsername: row.user_username || undefined,
        lastDeliveredAt: Math.max(Number(row.last_delivered_at || 0), Number(row.last_read_at || 0)),
        lastReadAt: Number(row.last_read_at || 0),
      }
    : null;
}

export async function markAllUserRoomsDelivered(
  userId: string,
  deliveredAt?: number
): Promise<Array<{ roomId: string; receipt: RoomReadReceipt }>> {
  await initDb();
  const exec = getDefaultExecutor();
  const memberRooms = await exec.all<{ room_id: string }>(
    'SELECT room_id FROM room_members WHERE user_id = ?',
    [userId]
  );
  const results: Array<{ roomId: string; receipt: RoomReadReceipt }> = [];
  for (const item of memberRooms) {
    const receipt = await markRoomAsDelivered(item.room_id, userId, deliveredAt);
    if (receipt) results.push({ roomId: item.room_id, receipt });
  }
  return results;
}

export async function markRoomAsRead(
  roomId: string,
  userId: string
): Promise<RoomReadReceipt | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanId, userId))) return null;
  const now = Date.now();

  await exec.run(
    `INSERT INTO room_read_receipts (room_id, user_id, last_read_at, last_delivered_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (room_id, user_id) DO UPDATE SET
       last_read_at = CASE
         WHEN room_read_receipts.last_read_at < excluded.last_read_at THEN excluded.last_read_at
         ELSE room_read_receipts.last_read_at
       END,
       last_delivered_at = CASE
         WHEN room_read_receipts.last_delivered_at < excluded.last_delivered_at THEN excluded.last_delivered_at
         ELSE room_read_receipts.last_delivered_at
       END`,
    [cleanId, userId, now, now]
  );
  const row = await exec.get<{
    last_read_at: number;
    last_delivered_at: number;
    user_name: string | null;
    user_username: string | null;
  }>(
    `SELECT receipt.last_read_at, receipt.last_delivered_at, u.name AS user_name, u.username AS user_username
     FROM room_read_receipts receipt
     LEFT JOIN users u ON u.id = receipt.user_id
     WHERE receipt.room_id = ? AND receipt.user_id = ?`,
    [cleanId, userId]
  );
  return row
    ? {
        userId,
        userName: row.user_name || undefined,
        userUsername: row.user_username || undefined,
        lastDeliveredAt: Math.max(Number(row.last_delivered_at || 0), Number(row.last_read_at || 0)),
        lastReadAt: Number(row.last_read_at || 0),
      }
    : null;
}

export async function listRoomMembers(
  roomId: string,
  viewerId: string
): Promise<RoomMemberSummary[] | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanId, viewerId))) return null;
  const room = await getRoomById(cleanId);
  if (!room) return null;

  const rows = await exec.all<{
    id: string;
    name: string;
    username: string | null;
    avatar_url: string | null;
    vibe: string | null;
    last_seen: number | null;
    e2ee_public_key: string | null;
    e2ee_key_fingerprint: string | null;
    premium_expires_at: number | string | null;
    bubble_style: string | null;
  }>(
    `SELECT u.id, u.name, u.username, u.avatar_url, u.vibe, u.last_seen, u.e2ee_public_key, u.e2ee_key_fingerprint, u.premium_expires_at, u.bubble_style
     FROM room_members rm
     INNER JOIN users u ON u.id = rm.user_id
     WHERE rm.room_id = ?
     ORDER BY rm.joined_at ASC`,
    [cleanId]
  );
  const now = Date.now();
  return rows.map((row) => {
    const premiumExpiresAt = Number(row.premium_expires_at || 0);
    return {
      id: row.id,
      name: row.name,
      username: row.username || undefined,
      avatarUrl: row.avatar_url || undefined,
      vibe: row.vibe || undefined,
      isCreator: room.createdBy === row.id,
      isAdmin: room.createdBy === row.id || room.adminIds.includes(row.id),
      lastSeen: row.last_seen ? Number(row.last_seen) : undefined,
      e2eePublicKey: row.e2ee_public_key || undefined,
      e2eeKeyFingerprint: row.e2ee_key_fingerprint || undefined,
      isVerified: premiumExpiresAt > now,
      premiumExpiresAt: premiumExpiresAt > 0 ? premiumExpiresAt : undefined,
      bubbleStyle: row.bubble_style || undefined,
    };
  });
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
  const [member, roomRow] = await Promise.all([
    isRoomMember(cleanId, userId),
    exec.get(
      `SELECT r.*, u.name AS creator_name,
              (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = r.id) AS member_count,
              up.is_pinned AS pref_is_pinned,
              up.is_muted AS pref_is_muted,
              up.theme AS pref_theme,
              up.accent_color AS pref_accent_color,
              up.wallpaper AS pref_wallpaper,
              COALESCE(up.cleared_at, 0) AS pref_cleared_at,
              CASE WHEN r.direct_user_a = ? THEN direct_b.id ELSE direct_a.id END AS direct_user_id,
              CASE WHEN r.direct_user_a = ? THEN direct_b.name ELSE direct_a.name END AS direct_name,
              CASE WHEN r.direct_user_a = ? THEN direct_b.username ELSE direct_a.username END AS direct_username,
              CASE WHEN r.direct_user_a = ? THEN direct_b.avatar_url ELSE direct_a.avatar_url END AS direct_avatar_url,
              CASE WHEN r.direct_user_a = ? THEN direct_b.vibe ELSE direct_a.vibe END AS direct_vibe,
              CASE WHEN r.direct_user_a = ? THEN direct_b.last_seen ELSE direct_a.last_seen END AS direct_last_seen,
              CASE WHEN r.direct_user_a = ? THEN direct_b.e2ee_public_key ELSE direct_a.e2ee_public_key END AS direct_e2ee_public_key,
              CASE WHEN r.direct_user_a = ? THEN direct_b.e2ee_key_fingerprint ELSE direct_a.e2ee_key_fingerprint END AS direct_e2ee_key_fingerprint,
              CASE WHEN r.direct_user_a = ? THEN direct_b.premium_expires_at ELSE direct_a.premium_expires_at END AS direct_premium_expires_at
       FROM rooms r
       LEFT JOIN users u ON u.id = r.created_by
       LEFT JOIN users direct_a ON direct_a.id = r.direct_user_a
       LEFT JOIN users direct_b ON direct_b.id = r.direct_user_b
       LEFT JOIN user_room_prefs up ON up.room_id = r.id AND up.user_id = ?
       WHERE r.id = ?`,
      [userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, cleanId]
    ),
  ]);
  if (!member || !roomRow) return null;
  const now = Date.now();
  const clearedAt = Number(roomRow?.pref_cleared_at || 0);
  const [messageRows, resourceRows] = await Promise.all([
    exec.all(
      `SELECT m.*,
              COALESCE(NULLIF(m.sender_username, ''), u.username, '') AS resolved_sender_username,
              COALESCE(u.bubble_style, NULLIF(m.sender_bubble_style, ''), '') AS resolved_sender_bubble_style
       FROM messages m
       LEFT JOIN users u ON u.id = m.sender_id
       WHERE m.room_id = ? AND m.timestamp > ? AND (m.expires_at IS NULL OR m.expires_at > ?)
       ORDER BY m.timestamp ASC LIMIT 250`,
      [cleanId, clearedAt, now]
    ),
    exec.all(
      'SELECT * FROM room_resources WHERE room_id = ? ORDER BY created_at DESC LIMIT 100',
      [cleanId]
    ),
  ]);
  return {
    room: { ...mapRoomRow(roomRow), isMember: true },
    messages: messageRows.map(mapMessageRow),
    resources: resourceRows.map(mapResourceRow),
  };
}

export async function getRoomById(roomId: string): Promise<Room | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get(
    `SELECT r.*, u.name AS creator_name,
            (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = r.id) AS member_count
     FROM rooms r
     LEFT JOIN users u ON u.id = r.created_by
     WHERE r.id = ?`,
    [roomId.trim().toUpperCase()]
  );
  return row ? mapRoomRow(row) : null;
}

export async function listUserRooms(userId: string): Promise<Room[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const rows = await exec.all(
    `SELECT r.*, u.name AS creator_name,
            (SELECT COUNT(*) FROM room_members rm2 WHERE rm2.room_id = r.id) AS member_count
            , up.is_pinned AS pref_is_pinned
            , up.is_muted AS pref_is_muted
            , up.theme AS pref_theme
            , up.accent_color AS pref_accent_color
            , up.wallpaper AS pref_wallpaper
            , CASE WHEN r.direct_user_a = ? THEN direct_b.id ELSE direct_a.id END AS direct_user_id
            , CASE WHEN r.direct_user_a = ? THEN direct_b.name ELSE direct_a.name END AS direct_name
            , CASE WHEN r.direct_user_a = ? THEN direct_b.username ELSE direct_a.username END AS direct_username
            , CASE WHEN r.direct_user_a = ? THEN direct_b.avatar_url ELSE direct_a.avatar_url END AS direct_avatar_url
            , CASE WHEN r.direct_user_a = ? THEN direct_b.vibe ELSE direct_a.vibe END AS direct_vibe
            , CASE WHEN r.direct_user_a = ? THEN direct_b.last_seen ELSE direct_a.last_seen END AS direct_last_seen
            , CASE WHEN r.direct_user_a = ? THEN direct_b.e2ee_public_key ELSE direct_a.e2ee_public_key END AS direct_e2ee_public_key
            , CASE WHEN r.direct_user_a = ? THEN direct_b.e2ee_key_fingerprint ELSE direct_a.e2ee_key_fingerprint END AS direct_e2ee_key_fingerprint
            , CASE WHEN r.direct_user_a = ? THEN direct_b.premium_expires_at ELSE direct_a.premium_expires_at END AS direct_premium_expires_at
            , COALESCE((
                SELECT MAX(m_act.timestamp)
                FROM messages m_act
                WHERE m_act.room_id = r.id
                  AND m_act.is_deleted = 0
                  AND m_act.timestamp > COALESCE(up.cleared_at, 0)
                  AND (m_act.expires_at IS NULL OR m_act.expires_at > ?)
              ), r.created_at) AS last_activity_at
     FROM rooms r
     INNER JOIN room_members rm ON rm.room_id = r.id
     LEFT JOIN users u ON u.id = r.created_by
     LEFT JOIN users direct_a ON direct_a.id = r.direct_user_a
     LEFT JOIN users direct_b ON direct_b.id = r.direct_user_b
     LEFT JOIN user_room_prefs up ON up.room_id = r.id AND up.user_id = ?
     WHERE rm.user_id = ?
     ORDER BY last_activity_at DESC, r.created_at DESC
     LIMIT 30`,
    [userId, userId, userId, userId, userId, userId, userId, userId, userId, now, userId, userId]
  );

  if (rows.length === 0) return [];

  const roomIds = rows.map((row) => String(row.id));
  const placeholders = roomIds.map(() => '?').join(', ');

  const [lastMsgRows, unreadRows, peerReceiptRows] = await Promise.all([
    exec.all(
      `SELECT t.id, t.room_id, t.sender_id, t.sender_name, t.resolved_sender_username,
              t.content, t.type, t.status, t.timestamp, t.expires_at, t.is_spoiler, t.is_bot, t.meta
       FROM (
         SELECT m.id, m.room_id, m.sender_id, m.sender_name,
                COALESCE(NULLIF(m.sender_username, ''), u.username, '') AS resolved_sender_username,
                m.content, m.type, m.status, m.timestamp, m.expires_at, m.is_spoiler, m.is_bot, m.meta,
                ROW_NUMBER() OVER (PARTITION BY m.room_id ORDER BY m.timestamp DESC) AS rn
         FROM messages m
         LEFT JOIN users u ON u.id = m.sender_id
         LEFT JOIN user_room_prefs up ON up.room_id = m.room_id AND up.user_id = ?
         WHERE m.room_id IN (${placeholders})
           AND m.is_deleted = 0
           AND m.timestamp > COALESCE(up.cleared_at, 0)
           AND (m.expires_at IS NULL OR m.expires_at > ?)
       ) t
       WHERE t.rn = 1`,
      [userId, ...roomIds, now]
    ),
    exec.all<{ room_id: string; unread_count: number | string }>(
      `SELECT m.room_id, COUNT(*) AS unread_count
       FROM messages m
       INNER JOIN room_members rm ON rm.room_id = m.room_id AND rm.user_id = ?
       LEFT JOIN room_read_receipts rr ON rr.room_id = m.room_id AND rr.user_id = ?
       LEFT JOIN user_room_prefs up ON up.room_id = m.room_id AND up.user_id = ?
       WHERE m.room_id IN (${placeholders})
         AND m.is_deleted = 0
         AND (m.expires_at IS NULL OR m.expires_at > ?)
         AND m.sender_id <> ?
         AND m.type <> 'SYSTEM'
         AND m.timestamp > (
           CASE
             WHEN COALESCE(rr.last_read_at, 0) >= COALESCE(rm.joined_at, 0)
              AND COALESCE(rr.last_read_at, 0) >= COALESCE(up.cleared_at, 0)
               THEN COALESCE(rr.last_read_at, 0)
             WHEN COALESCE(up.cleared_at, 0) >= COALESCE(rm.joined_at, 0)
               THEN COALESCE(up.cleared_at, 0)
             ELSE COALESCE(rm.joined_at, 0)
           END
         )
       GROUP BY m.room_id`,
      [userId, userId, userId, ...roomIds, now, userId]
    ),
    exec.all<{
      room_id: string;
      max_delivered_at: number | string;
      max_read_at: number | string;
    }>(
      `SELECT rr.room_id,
              MAX(
                CASE
                  WHEN COALESCE(rr.last_delivered_at, 0) >= COALESCE(rr.last_read_at, 0) THEN COALESCE(rr.last_delivered_at, 0)
                  ELSE COALESCE(rr.last_read_at, 0)
                END
              ) AS max_delivered_at,
              MAX(COALESCE(rr.last_read_at, 0)) AS max_read_at
       FROM room_read_receipts rr
       INNER JOIN room_members rm ON rm.room_id = rr.room_id AND rm.user_id = rr.user_id
       WHERE rr.room_id IN (${placeholders})
         AND rr.user_id <> ?
       GROUP BY rr.room_id`,
      [...roomIds, userId]
    ),
  ]);

  const lastMsgMap = new Map<string, RoomLastMessageSummary>();
  const lastMsgExpiresMap = new Map<string, number>();
  for (const row of lastMsgRows) {
    let meta: MessageMeta | null = null;
    if (row.meta && typeof row.meta === 'string') {
      try {
        const parsed = JSON.parse(row.meta);
        if (parsed && typeof parsed === 'object') meta = parsed as MessageMeta;
      } catch {
        meta = null;
      }
    }
    const rid = String(row.room_id);
    if (row.expires_at) {
      lastMsgExpiresMap.set(rid, Number(row.expires_at));
    }
    lastMsgMap.set(rid, {
      id: String(row.id),
      senderId: String(row.sender_id),
      senderName: String(row.sender_name || ''),
      senderUsername: row.resolved_sender_username ? String(row.resolved_sender_username) : undefined,
      content: String(row.content || ''),
      type: (VALID_MSG_TYPES.has(row.type) ? row.type : 'TEXT') as MessageType,
      status: (row.status || 'SENT') as MessageStatus,
      timestamp: Number(row.timestamp),
      isSpoiler: Boolean(row.is_spoiler),
      isBot: Boolean(row.is_bot),
      meta,
    });
  }

  const unreadMap = new Map<string, number>();
  for (const row of unreadRows) {
    unreadMap.set(String(row.room_id), Number(row.unread_count || 0));
  }

  const peerReceiptMap = new Map<string, { deliveredAt: number; readAt: number }>();
  for (const row of peerReceiptRows) {
    peerReceiptMap.set(String(row.room_id), {
      deliveredAt: Number(row.max_delivered_at || 0),
      readAt: Number(row.max_read_at || 0),
    });
  }

  const windowMs = 48 * 60 * 60 * 1000;
  return rows
    .map((row) => {
      const room = mapRoomRow(row);
      const lastMsg = lastMsgMap.get(room.id) || null;
      const peerReceipts = peerReceiptMap.get(room.id);
      const computedExpires = Math.max(
        Number(row.expires_at || 0),
        lastMsgExpiresMap.get(room.id) || 0,
        (lastMsg?.timestamp || room.createdAt) + windowMs
      );
      return {
        ...room,
        expiresAt: computedExpires,
        isMember: true,
        lastMessage: lastMsg,
        unreadCount: unreadMap.get(room.id) || 0,
        peerLastDeliveredAt: peerReceipts?.deliveredAt || 0,
        peerLastReadAt: peerReceipts?.readAt || 0,
      };
    })
    .sort((a, b) => {
      const aTime = Math.max(a.lastMessage?.timestamp || 0, a.createdAt);
      const bTime = Math.max(b.lastMessage?.timestamp || 0, b.createdAt);
      return bTime - aTime;
    });
}

const VALID_ACCENT_IDS: ReadonlySet<string> = new Set(['blue', 'emerald', 'orange', 'rose']);

function sanitizePrefAccentColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (VALID_ACCENT_IDS.has(trimmed)) return trimmed;
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  return undefined;
}

function sanitizePrefTheme(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (VALID_THEMES.has(trimmed)) return trimmed;
  return undefined;
}

function sanitizePrefWallpaper(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed === 'none') return 'none';
  if (trimmed.startsWith('pattern:') && trimmed.length <= 48) return trimmed;
  if (trimmed.startsWith('https://') && trimmed.length <= 1024) return trimmed;
  if (trimmed.startsWith('video:')) {
    const inner = trimmed.slice('video:'.length).trim();
    if (isCuratedVideoAssetUrl(inner)) {
      return `video:${inner}`;
    }
    if (/^\/api\/chat-theme-videos\/[a-f0-9-]+(?:\?s=[a-f0-9]{32})?$/i.test(inner)) {
      return `video:${inner}`;
    }
    if (inner.startsWith('https://') && inner.length <= 1000) {
      return `video:${inner}`;
    }
  }
  if (trimmed.startsWith('image:')) {
    const inner = trimmed.slice('image:'.length).trim();
    if (/^\/api\/chat-theme-images\/[a-f0-9-]+(?:\?s=[a-f0-9]{32})?$/i.test(inner)) {
      return `image:${inner}`;
    }
    if (inner.startsWith('https://') && inner.length <= 1000) {
      return `image:${inner}`;
    }
  }
  return undefined;
}

async function assertUserCanUseWallpaperInExec(
  exec: SqlExecutor,
  userId: string,
  wallpaper: string
): Promise<
  | { allowed: true }
  | { allowed: false; themeId: string; themeTitle: string; priceKes: number }
> {
  const curated = findCuratedVideoThemeByValue(wallpaper);
  if (!curated || curated.isFree) {
    return { allowed: true };
  }
  const userRow = await exec.get<{ premium_expires_at: number | string | null }>(
    'SELECT premium_expires_at FROM users WHERE id = ?',
    [userId]
  );
  if (Number(userRow?.premium_expires_at || 0) > Date.now()) {
    return { allowed: true };
  }
  const unlockedRow = await exec.get(
    'SELECT 1 FROM user_unlocked_themes WHERE user_id = ? AND theme_id = ?',
    [userId, curated.id]
  );
  if (unlockedRow) {
    return { allowed: true };
  }
  return {
    allowed: false,
    themeId: curated.id,
    themeTitle: curated.title,
    priceKes: curated.priceKes,
  };
}

async function assertUserCanUseBubbleStyleInExec(
  exec: SqlExecutor,
  userId: string,
  bubbleStyleId: string
): Promise<
  | { allowed: true }
  | { allowed: false; invalid: true }
  | { allowed: false; bubbleId: string; bubbleTitle: string; priceKes: number }
> {
  const style = findBubbleStyleById(bubbleStyleId);
  if (!style) {
    return { allowed: false, invalid: true };
  }
  if (style.isFree) {
    return { allowed: true };
  }
  const userRow = await exec.get<{ premium_expires_at: number | string | null }>(
    'SELECT premium_expires_at FROM users WHERE id = ?',
    [userId]
  );
  if (Number(userRow?.premium_expires_at || 0) > Date.now()) {
    return { allowed: true };
  }
  const unlockedRow = await exec.get(
    'SELECT 1 FROM user_unlocked_bubbles WHERE user_id = ? AND bubble_id = ?',
    [userId, style.id]
  );
  if (unlockedRow) {
    return { allowed: true };
  }
  return {
    allowed: false,
    bubbleId: style.id,
    bubbleTitle: style.title,
    priceKes: style.priceKes,
  };
}

export async function updateUserRoomPrefs(
  userId: string,
  roomId: string,
  input: {
    isPinned?: boolean;
    isMuted?: boolean;
    theme?: string;
    accentColor?: string;
    wallpaper?: string;
  }
): Promise<
  | {
      isPinned: boolean;
      isMuted: boolean;
      theme: ThemeType | '';
      accentColor: string;
      wallpaper: string;
    }
  | { paymentRequired: true; themeId: string; priceKes: number; error: string }
  | null
> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanId, userId))) return null;

  const existing = await exec.get<{
    is_pinned: number;
    is_muted: number;
    theme: string;
    accent_color: string;
    wallpaper: string;
  }>(
    'SELECT is_pinned, is_muted, theme, accent_color, wallpaper FROM user_room_prefs WHERE user_id = ? AND room_id = ?',
    [userId, cleanId]
  );

  const nextPinned =
    typeof input.isPinned === 'boolean'
      ? input.isPinned
        ? 1
        : 0
      : Number(existing?.is_pinned || 0);
  const nextMuted =
    typeof input.isMuted === 'boolean'
      ? input.isMuted
        ? 1
        : 0
      : Number(existing?.is_muted || 0);
  const parsedTheme = sanitizePrefTheme(input.theme);
  const nextTheme =
    typeof parsedTheme === 'string' ? parsedTheme : existing?.theme || '';
  const parsedAccent = sanitizePrefAccentColor(input.accentColor);
  const nextAccent =
    typeof parsedAccent === 'string' ? parsedAccent : existing?.accent_color || '';
  const parsedWallpaper = sanitizePrefWallpaper(input.wallpaper);
  if (typeof parsedWallpaper === 'string' && parsedWallpaper && parsedWallpaper !== 'none') {
    const entitlement = await assertUserCanUseWallpaperInExec(exec, userId, parsedWallpaper);
    if ('themeId' in entitlement) {
      return {
        paymentRequired: true,
        themeId: entitlement.themeId,
        priceKes: entitlement.priceKes,
        error: `Unlock "${entitlement.themeTitle}" for KES ${entitlement.priceKes} or get ChezaDM Verified.`,
      };
    }
  }
  const nextWallpaper =
    typeof parsedWallpaper === 'string' ? parsedWallpaper : existing?.wallpaper || '';
  const now = Date.now();

  await exec.run(
    `INSERT INTO user_room_prefs (user_id, room_id, is_pinned, is_muted, theme, accent_color, wallpaper, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, room_id) DO UPDATE SET
       is_pinned = excluded.is_pinned,
       is_muted = excluded.is_muted,
       theme = excluded.theme,
       accent_color = excluded.accent_color,
       wallpaper = excluded.wallpaper,
       updated_at = excluded.updated_at`,
    [userId, cleanId, nextPinned, nextMuted, nextTheme, nextAccent, nextWallpaper, now]
  );

  return {
    isPinned: Boolean(nextPinned),
    isMuted: Boolean(nextMuted),
    theme: VALID_THEMES.has(nextTheme) ? (nextTheme as ThemeType) : '',
    accentColor: nextAccent,
    wallpaper: nextWallpaper,
  };
}

export async function extendRoomExpiry(roomId: string, userId: string): Promise<Room | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanId, userId))) return null;

  const now = Date.now();
  const nextExpiresAt = now + 48 * 60 * 60 * 1000;
  await exec.run('UPDATE rooms SET expires_at = ? WHERE id = ?', [nextExpiresAt, cleanId]);
  await exec.run(
    `UPDATE messages
     SET expires_at = ?
     WHERE room_id = ? AND expires_at IS NOT NULL AND expires_at > ? AND expires_at < ?`,
    [nextExpiresAt, cleanId, now, nextExpiresAt]
  );

  const updated = await exec.get(
    `SELECT r.*, u.name AS creator_name,
            (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = r.id) AS member_count,
            up.is_pinned AS pref_is_pinned,
            up.is_muted AS pref_is_muted,
            up.theme AS pref_theme,
            up.accent_color AS pref_accent_color,
            up.wallpaper AS pref_wallpaper,
            CASE WHEN r.direct_user_a = ? THEN direct_b.id ELSE direct_a.id END AS direct_user_id,
            CASE WHEN r.direct_user_a = ? THEN direct_b.name ELSE direct_a.name END AS direct_name,
            CASE WHEN r.direct_user_a = ? THEN direct_b.username ELSE direct_a.username END AS direct_username,
            CASE WHEN r.direct_user_a = ? THEN direct_b.avatar_url ELSE direct_a.avatar_url END AS direct_avatar_url,
            CASE WHEN r.direct_user_a = ? THEN direct_b.vibe ELSE direct_a.vibe END AS direct_vibe,
            CASE WHEN r.direct_user_a = ? THEN direct_b.last_seen ELSE direct_a.last_seen END AS direct_last_seen,
            CASE WHEN r.direct_user_a = ? THEN direct_b.e2ee_public_key ELSE direct_a.e2ee_public_key END AS direct_e2ee_public_key,
            CASE WHEN r.direct_user_a = ? THEN direct_b.e2ee_key_fingerprint ELSE direct_a.e2ee_key_fingerprint END AS direct_e2ee_key_fingerprint,
            CASE WHEN r.direct_user_a = ? THEN direct_b.premium_expires_at ELSE direct_a.premium_expires_at END AS direct_premium_expires_at
     FROM rooms r
     LEFT JOIN users u ON u.id = r.created_by
     LEFT JOIN users direct_a ON direct_a.id = r.direct_user_a
     LEFT JOIN users direct_b ON direct_b.id = r.direct_user_b
     LEFT JOIN user_room_prefs up ON up.room_id = r.id AND up.user_id = ?
     WHERE r.id = ?`,
    [userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, cleanId]
  );
  return updated ? { ...mapRoomRow(updated), expiresAt: nextExpiresAt, isMember: true } : null;
}

export async function markRoomAsUnread(
  roomId: string,
  userId: string
): Promise<{ unreadCount: number } | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanId, userId))) return null;

  const now = Date.now();
  const latestPeerMsg = await exec.get<{ timestamp: number }>(
    `SELECT m.timestamp
     FROM messages m
     WHERE m.room_id = ?
       AND m.is_deleted = 0
       AND (m.expires_at IS NULL OR m.expires_at > ?)
       AND m.sender_id <> ?
       AND m.type <> 'SYSTEM'
     ORDER BY m.timestamp DESC
     LIMIT 1`,
    [cleanId, now, userId]
  );

  if (!latestPeerMsg) {
    return { unreadCount: 0 };
  }

  const targetReadAt = Math.max(0, Number(latestPeerMsg.timestamp) - 1);
  await exec.run(
    `INSERT INTO room_read_receipts (room_id, user_id, last_read_at, last_delivered_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (room_id, user_id) DO UPDATE SET
       last_read_at = excluded.last_read_at`,
    [cleanId, userId, targetReadAt, now]
  );

  return { unreadCount: 1 };
}

export async function listBroadcastRooms(userId: string): Promise<Room[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all(
    `SELECT r.*, u.name AS creator_name,
            (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = r.id) AS member_count,
            EXISTS(SELECT 1 FROM room_members rm_me WHERE rm_me.room_id = r.id AND rm_me.user_id = ?) AS is_me_member,
            (SELECT req.status FROM room_join_requests req WHERE req.room_id = r.id AND req.user_id = ?) AS my_request_status
     FROM rooms r
     LEFT JOIN users u ON u.id = r.created_by
     WHERE r.is_broadcast = 1
     ORDER BY r.created_at DESC
     LIMIT 40`,
    [userId, userId]
  );

  return rows.map((row) => {
    const reqStatus =
      row.my_request_status === 'PENDING' ||
      row.my_request_status === 'APPROVED' ||
      row.my_request_status === 'REJECTED'
        ? row.my_request_status
        : 'NONE';
    return {
      ...mapRoomRow(row),
      isMember: Boolean(row.is_me_member),
      requestStatus: reqStatus,
    };
  });
}

export async function listActiveBroadcastTracking(): Promise<
  Array<{ id: string; broadcastEmptySince: number | null }>
> {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<{ id: string; broadcast_empty_since: number | string | null }>(
    'SELECT id, broadcast_empty_since FROM rooms WHERE is_broadcast = 1'
  );
  return rows.map((row) => ({
    id: row.id,
    broadcastEmptySince:
      row.broadcast_empty_since !== null && row.broadcast_empty_since !== undefined
        ? Number(row.broadcast_empty_since)
        : null,
  }));
}

export async function setBroadcastEmptySince(
  roomId: string,
  emptySince: number | null,
  onlyIfNull = false
): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  if (onlyIfNull && emptySince !== null) {
    await exec.run(
      'UPDATE rooms SET broadcast_empty_since = ? WHERE id = ? AND is_broadcast = 1 AND broadcast_empty_since IS NULL',
      [emptySince, cleanId]
    );
    return;
  }
  await exec.run(
    'UPDATE rooms SET broadcast_empty_since = ? WHERE id = ? AND is_broadcast = 1',
    [emptySince, cleanId]
  );
}

export async function dropEmptyBroadcast(roomId: string): Promise<Room | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  await exec.run(
    'UPDATE rooms SET is_broadcast = 0, broadcast_empty_since = NULL WHERE id = ? AND is_broadcast = 1',
    [cleanId]
  );
  return getRoomById(cleanId);
}

export async function updateRoomBroadcast(
  roomId: string,
  userId: string,
  input: {
    isBroadcast?: boolean;
    requiresApproval?: boolean;
    allowMemberApproval?: boolean;
    broadcastNote?: string;
    hasActiveUsers?: boolean;
  }
): Promise<Room | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  const roomRow = await exec.get('SELECT * FROM rooms WHERE id = ?', [cleanId]);
  if (!roomRow) return null;

  const room = mapRoomRow(roomRow);
  if (room.isDirect || (room.createdBy !== userId && !room.adminIds.includes(userId))) {
    return null;
  }

  const nextBroadcast =
    typeof input.isBroadcast === 'boolean'
      ? input.isBroadcast
        ? 1
        : 0
      : roomRow.is_broadcast;
  const nextApproval =
    typeof input.requiresApproval === 'boolean'
      ? input.requiresApproval
        ? 1
        : 0
      : roomRow.requires_approval;
  const nextMemberApproval =
    room.type === 'GROUP'
      ? typeof input.allowMemberApproval === 'boolean'
        ? input.allowMemberApproval
          ? 1
          : 0
        : roomRow.allow_member_approval
      : 0;
  const nextNote =
    typeof input.broadcastNote === 'string'
      ? input.broadcastNote.trim().slice(0, 120)
      : roomRow.broadcast_note || '';
  let nextEmptySince: number | null =
    roomRow.broadcast_empty_since !== null && roomRow.broadcast_empty_since !== undefined
      ? Number(roomRow.broadcast_empty_since)
      : null;
  if (!nextBroadcast) {
    nextEmptySince = null;
  } else if (!roomRow.is_broadcast) {
    nextEmptySince = input.hasActiveUsers ? null : Date.now();
  }

  await exec.run(
    'UPDATE rooms SET is_broadcast = ?, requires_approval = ?, allow_member_approval = ?, broadcast_note = ?, broadcast_empty_since = ? WHERE id = ?',
    [nextBroadcast, nextApproval, nextMemberApproval, nextNote, nextEmptySince, cleanId]
  );

  return getRoomById(cleanId);
}

export async function updateRoomSharedTheme(
  roomId: string,
  userId: string,
  input: {
    theme?: string;
    accentColor?: string;
    wallpaper?: string;
    preserveCallerPrefs?: boolean;
  }
): Promise<
  | { ok: true; room: Room; clearPersonalTheme: boolean }
  | { ok: false; reason: 'NOT_FOUND' | 'FORBIDDEN' | 'ADMIN_ONLY' }
  | { ok: false; reason: 'PAYMENT_REQUIRED'; themeId: string; priceKes: number; error: string }
> {
  await initDb();
  const cleanId = roomId.trim().toUpperCase();
  return withTransaction(async (exec) => {
    const roomRow = await exec.get('SELECT * FROM rooms WHERE id = ?', [cleanId]);
    if (!roomRow) return { ok: false as const, reason: 'NOT_FOUND' as const };

    const room = mapRoomRow(roomRow);
    const memberRow = await exec.get(
      'SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?',
      [cleanId, userId]
    );
    if (!memberRow) return { ok: false as const, reason: 'FORBIDDEN' as const };

    const isAdmin = room.createdBy === userId || room.adminIds.includes(userId);
    if (!room.isDirect && !isAdmin) {
      return { ok: false as const, reason: 'ADMIN_ONLY' as const };
    }

    const parsedTheme = sanitizePrefTheme(input.theme);
    const nextTheme =
      typeof parsedTheme === 'string' ? parsedTheme : String(roomRow.shared_theme || '');
    const parsedAccent = sanitizePrefAccentColor(input.accentColor);
    const nextAccent =
      typeof parsedAccent === 'string' ? parsedAccent : String(roomRow.shared_accent_color || '');
    const parsedWallpaper = sanitizePrefWallpaper(input.wallpaper);
    if (typeof parsedWallpaper === 'string' && parsedWallpaper && parsedWallpaper !== 'none') {
      const entitlement = await assertUserCanUseWallpaperInExec(exec, userId, parsedWallpaper);
      if ('themeId' in entitlement) {
        return {
          ok: false as const,
          reason: 'PAYMENT_REQUIRED' as const,
          themeId: entitlement.themeId,
          priceKes: entitlement.priceKes,
          error: `Unlock "${entitlement.themeTitle}" for KES ${entitlement.priceKes} or get ChezaDM Verified.`,
        };
      }
    }
    const nextWallpaper =
      typeof parsedWallpaper === 'string'
        ? parsedWallpaper === 'none'
          ? ''
          : parsedWallpaper
        : String(roomRow.shared_wallpaper || '');

    const hasAnyShared = Boolean(nextTheme || nextAccent || nextWallpaper);
    const nextSharedBy = hasAnyShared ? userId : '';

    if (!hasAnyShared && input.preserveCallerPrefs) {
      const prevTheme = VALID_THEMES.has(String(roomRow.shared_theme || ''))
        ? String(roomRow.shared_theme)
        : '';
      const prevAccent = String(roomRow.shared_accent_color || '');
      const prevWallpaper = String(roomRow.shared_wallpaper || '');
      if (prevTheme || prevAccent || prevWallpaper) {
        const existingPref = await exec.get<{
          is_pinned: number;
          is_muted: number;
          theme: string;
          accent_color: string;
          wallpaper: string;
        }>(
          'SELECT is_pinned, is_muted, theme, accent_color, wallpaper FROM user_room_prefs WHERE user_id = ? AND room_id = ?',
          [userId, cleanId]
        );
        await exec.run(
          `INSERT INTO user_room_prefs (user_id, room_id, is_pinned, is_muted, theme, accent_color, wallpaper, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (user_id, room_id) DO UPDATE SET
             theme = excluded.theme,
             accent_color = excluded.accent_color,
             wallpaper = excluded.wallpaper,
             updated_at = excluded.updated_at`,
          [
            userId,
            cleanId,
            Number(existingPref?.is_pinned || 0),
            Number(existingPref?.is_muted || 0),
            existingPref?.theme || prevTheme,
            existingPref?.accent_color || prevAccent,
            existingPref?.wallpaper || prevWallpaper,
            Date.now(),
          ]
        );
      }
    }

    await exec.run(
      `UPDATE rooms
       SET shared_theme = ?, shared_accent_color = ?, shared_wallpaper = ?, shared_theme_by = ?
       WHERE id = ?`,
      [nextTheme, nextAccent, nextWallpaper, nextSharedBy, cleanId]
    );

    const clearPersonalTheme = hasAnyShared;
    if (clearPersonalTheme) {
      await exec.run(
        `UPDATE user_room_prefs
         SET theme = '', accent_color = '', wallpaper = '', updated_at = ?
         WHERE room_id = ?`,
        [Date.now(), cleanId]
      );
    }

    const updatedRow = await exec.get(
      `SELECT r.*, u.name AS creator_name,
              (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = r.id) AS member_count,
              up.is_pinned AS pref_is_pinned,
              up.is_muted AS pref_is_muted,
              up.theme AS pref_theme,
              up.accent_color AS pref_accent_color,
              up.wallpaper AS pref_wallpaper
       FROM rooms r
       LEFT JOIN users u ON u.id = r.created_by
       LEFT JOIN user_room_prefs up ON up.room_id = r.id AND up.user_id = ?
       WHERE r.id = ?`,
      [userId, cleanId]
    );

    return {
      ok: true as const,
      room: mapRoomRow(updatedRow || roomRow),
      clearPersonalTheme,
    };
  });
}

export async function updateRoomMemberAdmin(
  roomId: string,
  actorId: string,
  targetUserId: string,
  makeAdmin: boolean
): Promise<
  | { ok: true; room: Room }
  | { ok: false; reason: 'NOT_FOUND' | 'FORBIDDEN' | 'NOT_MEMBER' | 'CREATOR_PROTECTED' | 'DIRECT_ROOM' }
> {
  await initDb();
  const cleanId = roomId.trim().toUpperCase();
  return withTransaction(async (exec) => {
    const roomRow = await exec.get('SELECT * FROM rooms WHERE id = ?', [cleanId]);
    if (!roomRow) return { ok: false as const, reason: 'NOT_FOUND' as const };

    const room = mapRoomRow(roomRow);
    if (room.isDirect) return { ok: false as const, reason: 'DIRECT_ROOM' as const };

    const actorIsAdmin = room.createdBy === actorId || room.adminIds.includes(actorId);
    if (!actorIsAdmin) return { ok: false as const, reason: 'FORBIDDEN' as const };

    if (!makeAdmin && targetUserId === room.createdBy) {
      return { ok: false as const, reason: 'CREATOR_PROTECTED' as const };
    }

    const targetMember = await exec.get(
      'SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?',
      [cleanId, targetUserId]
    );
    if (!targetMember) return { ok: false as const, reason: 'NOT_MEMBER' as const };

    const nextAdminSet = new Set<string>(room.adminIds);
    nextAdminSet.add(room.createdBy);
    if (makeAdmin) {
      nextAdminSet.add(targetUserId);
    } else {
      nextAdminSet.delete(targetUserId);
    }

    await exec.run('UPDATE rooms SET admin_ids = ? WHERE id = ?', [
      JSON.stringify(Array.from(nextAdminSet)),
      cleanId,
    ]);

    const updatedRow = await exec.get(
      `SELECT r.*, u.name AS creator_name,
              (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = r.id) AS member_count
       FROM rooms r
       LEFT JOIN users u ON u.id = r.created_by
       WHERE r.id = ?`,
      [cleanId]
    );

    return {
      ok: true as const,
      room: mapRoomRow(updatedRow || roomRow),
    };
  });
}

export async function createJoinRequest(
  roomId: string,
  user: { id: string; name: string; avatarUrl?: string },
  message?: string
): Promise<
  | { status: 'NOT_FOUND' }
  | { status: 'ALREADY_MEMBER'; room: Room }
  | { status: 'PENDING'; request: RoomJoinRequest; room: Room }
> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  const room = await getRoomById(cleanId);
  if (!room) return { status: 'NOT_FOUND' };

  if (await isRoomMember(cleanId, user.id)) {
    return { status: 'ALREADY_MEMBER', room: { ...room, isMember: true } };
  }

  const now = Date.now();
  const id = crypto.randomUUID();
  const cleanMsg = typeof message === 'string' ? message.trim().slice(0, 120) : '';
  const avatar = user.avatarUrl || '';

  await exec.run(
    `INSERT INTO room_join_requests (id, room_id, user_id, user_name, user_avatar, message, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)
     ON CONFLICT (room_id, user_id) DO UPDATE SET
       user_name = excluded.user_name,
       user_avatar = excluded.user_avatar,
       message = excluded.message,
       status = 'PENDING',
       updated_at = excluded.updated_at`,
    [id, cleanId, user.id, user.name, avatar, cleanMsg, now, now]
  );

  const row = await exec.get(
    'SELECT * FROM room_join_requests WHERE room_id = ? AND user_id = ?',
    [cleanId, user.id]
  );
  return {
    status: 'PENDING',
    request: mapJoinRequestRow(row),
    room,
  };
}

async function canModerateJoinRequests(
  exec: SqlExecutor,
  room: Room,
  userId: string
): Promise<boolean> {
  if (room.createdBy === userId || room.adminIds.includes(userId)) {
    return true;
  }
  if (room.allowMemberApproval && !room.isDirect) {
    const memberRow = await exec.get(
      'SELECT 1 AS ok FROM room_members WHERE room_id = ? AND user_id = ?',
      [room.id, userId]
    );
    return Boolean(memberRow);
  }
  return false;
}

export async function listRoomJoinRequests(
  roomId: string,
  userId: string
): Promise<RoomJoinRequest[] | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  const room = await getRoomById(cleanId);
  if (!room) return null;
  if (!(await canModerateJoinRequests(exec, room, userId))) {
    return null;
  }
  const rows = await exec.all(
    "SELECT * FROM room_join_requests WHERE room_id = ? AND status = 'PENDING' ORDER BY created_at ASC",
    [cleanId]
  );
  return rows.map(mapJoinRequestRow);
}

export async function respondToJoinRequest(
  roomId: string,
  requestId: string,
  responderId: string,
  action: 'approve' | 'reject'
): Promise<{ request: RoomJoinRequest; room: Room } | null> {
  const cleanId = roomId.trim().toUpperCase();
  if (action !== 'approve' && action !== 'reject') return null;

  return withTransaction(async (exec) => {
    const roomRow = await exec.get('SELECT * FROM rooms WHERE id = ?', [cleanId]);
    if (!roomRow) return null;
    const room = mapRoomRow(roomRow);
    if (!(await canModerateJoinRequests(exec, room, responderId))) {
      return null;
    }

    const reqRow = await exec.get(
      'SELECT * FROM room_join_requests WHERE id = ? AND room_id = ?',
      [requestId, cleanId]
    );
    if (!reqRow) return null;

    const nextStatus = action === 'approve' ? 'APPROVED' : 'REJECTED';
    const now = Date.now();

    await exec.run(
      'UPDATE room_join_requests SET status = ?, updated_at = ? WHERE id = ? AND room_id = ?',
      [nextStatus, now, requestId, cleanId]
    );

    if (action === 'approve') {
      await exec.run(
        `INSERT INTO room_members (room_id, user_id, joined_at)
         VALUES (?, ?, ?)
         ON CONFLICT (room_id, user_id) DO NOTHING`,
        [cleanId, reqRow.user_id, now]
      );
    }

    const updatedReq = await exec.get('SELECT * FROM room_join_requests WHERE id = ?', [requestId]);
    const refreshedRoom = await exec.get(
      `SELECT r.*, u.name AS creator_name,
              (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = r.id) AS member_count
       FROM rooms r
       LEFT JOIN users u ON u.id = r.created_by
       WHERE r.id = ?`,
      [cleanId]
    );
    return {
      request: mapJoinRequestRow(updatedReq),
      room: mapRoomRow(refreshedRoom),
    };
  });
}

export async function addUserToRoomByCreator(
  roomId: string,
  creatorId: string,
  target: { username?: string; userId?: string }
): Promise<
  | { ok: true; room: Room; addedUser: FriendSummary }
  | {
      ok: false;
      reason:
        | 'NOT_FOUND'
        | 'FORBIDDEN'
        | 'DIRECT_CHAT'
        | 'INVALID_TARGET'
        | 'USER_NOT_FOUND'
        | 'ALREADY_MEMBER'
        | 'BLOCKED';
    }
> {
  const cleanId = roomId.trim().toUpperCase();
  return withTransaction(async (exec) => {
    const roomRow = await exec.get('SELECT * FROM rooms WHERE id = ?', [cleanId]);
    if (!roomRow) return { ok: false, reason: 'NOT_FOUND' };
    const room = mapRoomRow(roomRow);
    if (room.isDirect) return { ok: false, reason: 'DIRECT_CHAT' };
    if (room.createdBy !== creatorId) return { ok: false, reason: 'FORBIDDEN' };

    let targetRow: any;
    if (target.userId && target.userId.trim()) {
      targetRow = await exec.get('SELECT * FROM users WHERE id = ?', [target.userId.trim()]);
    } else if (target.username && target.username.trim()) {
      const normalized = normalizeUsername(target.username);
      if (!normalized) return { ok: false, reason: 'INVALID_TARGET' };
      targetRow = await exec.get('SELECT * FROM users WHERE username_lower = ?', [normalized.lower]);
    } else {
      return { ok: false, reason: 'INVALID_TARGET' };
    }

    if (!targetRow) return { ok: false, reason: 'USER_NOT_FOUND' };
    if (targetRow.id === creatorId) return { ok: false, reason: 'ALREADY_MEMBER' };

    const blockRow = await exec.get<{ blocker_id: string }>(
      `SELECT blocker_id FROM blocked_users
       WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
       LIMIT 1`,
      [creatorId, targetRow.id, targetRow.id, creatorId]
    );
    if (blockRow) return { ok: false, reason: 'BLOCKED' };

    const existingMember = await exec.get(
      'SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?',
      [cleanId, targetRow.id]
    );
    if (existingMember) return { ok: false, reason: 'ALREADY_MEMBER' };

    const now = Date.now();
    await exec.run(
      `INSERT INTO room_members (room_id, user_id, joined_at)
       VALUES (?, ?, ?)
       ON CONFLICT (room_id, user_id) DO NOTHING`,
      [cleanId, targetRow.id, now]
    );
    await exec.run(
      `UPDATE room_join_requests
       SET status = 'APPROVED', updated_at = ?
       WHERE room_id = ? AND user_id = ?`,
      [now, cleanId, targetRow.id]
    );

    const refreshedRoom = await exec.get(
      `SELECT r.*, u.name AS creator_name,
              (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = r.id) AS member_count
       FROM rooms r
       LEFT JOIN users u ON u.id = r.created_by
       WHERE r.id = ?`,
      [cleanId]
    );

    return {
      ok: true,
      room: mapRoomRow(refreshedRoom),
      addedUser: {
        id: targetRow.id,
        name: targetRow.name,
        username: targetRow.username || '',
        avatarUrl: targetRow.avatar_url || undefined,
        vibe: targetRow.vibe || '',
      },
    };
  });
}

export async function endRoomSession(
  roomId: string,
  userId: string
): Promise<
  | { ok: true; room: Room; memberIds: string[] }
  | { ok: false; reason: 'NOT_FOUND' | 'FORBIDDEN' | 'DIRECT_CHAT' }
> {
  const cleanId = roomId.trim().toUpperCase();
  return withTransaction(async (exec) => {
    const roomRow = await exec.get('SELECT * FROM rooms WHERE id = ?', [cleanId]);
    if (!roomRow) return { ok: false, reason: 'NOT_FOUND' };
    const room = mapRoomRow(roomRow);
    if (room.isDirect) return { ok: false, reason: 'DIRECT_CHAT' };
    if (room.createdBy !== userId) return { ok: false, reason: 'FORBIDDEN' };

    const memberRows = await exec.all<{ user_id: string }>(
      'SELECT user_id FROM room_members WHERE room_id = ?',
      [cleanId]
    );
    const memberIds = memberRows.map((m) => m.user_id);

    await exec.run('DELETE FROM rooms WHERE id = ?', [cleanId]);
    return { ok: true, room, memberIds };
  });
}

export async function dropOutOfRoom(
  roomId: string,
  userId: string
): Promise<{ ok: true; room: Room } | { ok: false; reason: 'NOT_FOUND' | 'NOT_MEMBER' | 'CREATOR_CANNOT_DROPOUT' }> {
  const cleanId = roomId.trim().toUpperCase();
  return withTransaction(async (exec) => {
    const roomRow = await exec.get('SELECT * FROM rooms WHERE id = ?', [cleanId]);
    if (!roomRow) return { ok: false, reason: 'NOT_FOUND' };
    const room = mapRoomRow(roomRow);
    if (room.createdBy === userId) {
      return { ok: false, reason: 'CREATOR_CANNOT_DROPOUT' };
    }

    const memberRow = await exec.get(
      'SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?',
      [cleanId, userId]
    );
    if (!memberRow) return { ok: false, reason: 'NOT_MEMBER' };

    await exec.run('DELETE FROM room_members WHERE room_id = ? AND user_id = ?', [cleanId, userId]);
    await exec.run('DELETE FROM room_join_requests WHERE room_id = ? AND user_id = ?', [
      cleanId,
      userId,
    ]);
    if (room.adminIds.includes(userId)) {
      const nextAdmins = room.adminIds.filter((id) => id !== userId);
      await exec.run('UPDATE rooms SET admin_ids = ? WHERE id = ?', [
        JSON.stringify(nextAdmins),
        cleanId,
      ]);
    }
    return { ok: true, room };
  });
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
  senderUsername?: string;
  content: string;
  type?: string;
  replyTo?: string;
  expiresAt?: number | null;
  isBot?: boolean;
  botType?: string;
  isSpoiler?: boolean;
  notificationMode?: 'SILENT' | 'URGENT';
  meta?: MessageMeta | null;
}): Promise<Message | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanRoomId = params.roomId.trim().toUpperCase();
  if (!params.isBot && !(await isRoomMember(cleanRoomId, params.senderId))) {
    return null;
  }

  const rawId = params.id && typeof params.id === 'string' ? params.id.trim() : '';
  const msgId = /^[a-zA-Z0-9_-]{8,64}$/.test(rawId) ? rawId : crypto.randomUUID();
  const existing = await exec.get('SELECT * FROM messages WHERE id = ?', [msgId]);
  if (existing) {
    return mapMessageRow(existing);
  }

  const boundedContent = typeof params.content === 'string' ? params.content.slice(0, 64_000) : '';
  if (!boundedContent) return null;

  const room = await exec.get<{
    is_direct: number;
    direct_user_a: string | null;
    direct_user_b: string | null;
  }>(
    'SELECT is_direct, direct_user_a, direct_user_b FROM rooms WHERE id = ?',
    [cleanRoomId]
  );
  if (!room) return null;

  if (room.is_direct && !params.isBot && room.direct_user_a && room.direct_user_b) {
    const blockedRow = await exec.get<{ blocker_id: string }>(
      `SELECT blocker_id FROM blocked_users
       WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
       LIMIT 1`,
      [room.direct_user_a, room.direct_user_b, room.direct_user_b, room.direct_user_a]
    );
    if (blockedRow) return null;
  }

  const safeType = params.type && VALID_MSG_TYPES.has(params.type) ? params.type : 'TEXT';
  const viewOnceId = params.meta?.file?.viewOnceId;
  if (viewOnceId) {
    if (
      !['IMAGE', 'VIDEO', 'AUDIO'].includes(safeType) ||
      params.meta?.file?.url !== `/api/view-once-media/${encodeURIComponent(viewOnceId)}`
    ) {
      return null;
    }
    const storedMedia = await exec.get(
      `SELECT 1 FROM view_once_media
       WHERE id = ? AND room_id = ? AND sender_id = ? AND expires_at > ?`,
      [viewOnceId, cleanRoomId, params.senderId, Date.now()]
    );
    if (!storedMedia) return null;
  }
  const now = Date.now();
  const requestedExpiresAt =
    typeof params.expiresAt === 'number' && Number.isFinite(params.expiresAt) && params.expiresAt > now
      ? Math.round(params.expiresAt)
      : null;
  const safeExpiresAt = Boolean(room.is_direct)
    ? Math.min(requestedExpiresAt || now + 48 * 60 * 60 * 1000, now + 48 * 60 * 60 * 1000)
    : requestedExpiresAt;
  const safeSpoiler =
    Boolean(params.isSpoiler) && (safeType === 'TEXT' || safeType === 'IMAGE') ? 1 : 0;
  const serializedMeta = params.meta ? JSON.stringify(params.meta) : null;

  let senderBubbleStyle = '';
  if (!params.isBot && params.senderId) {
    const senderRow = await exec.get<{ bubble_style: string | null }>(
      'SELECT bubble_style FROM users WHERE id = ?',
      [params.senderId]
    );
    senderBubbleStyle = String(senderRow?.bubble_style || '');
  }

  await exec.run(
    `INSERT INTO messages (
       id, room_id, sender_id, sender_name, sender_username, sender_bubble_style, content, timestamp, expires_at, type,
       status, is_bot, bot_type, reactions, reply_to, is_edited, is_deleted, is_pinned,
       is_spoiler, meta, notification_mode
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SENT', ?, ?, '{}', ?, 0, 0, 0, ?, ?, ?)`,
    [
      msgId,
      cleanRoomId,
      params.senderId,
      params.senderName,
      params.senderUsername || '',
      senderBubbleStyle,
      boundedContent,
      now,
      safeExpiresAt,
      safeType,
      params.isBot ? 1 : 0,
      params.botType || null,
      params.replyTo || null,
      safeSpoiler,
      serializedMeta,
      params.notificationMode === 'SILENT' || params.notificationMode === 'URGENT'
        ? params.notificationMode
        : 'NORMAL',
    ]
  );

  const row = await exec.get('SELECT * FROM messages WHERE id = ?', [msgId]);
  return mapMessageRow(row);
}

export async function storeViewOnceMedia(params: {
  roomId: string;
  senderId: string;
  name: string;
  mimeType: string;
  content: Buffer;
}): Promise<{ id: string; name: string; mimeType: string; size: number } | null> {
  const cleanRoomId = params.roomId.trim().toUpperCase();
  const mimeType = params.mimeType.split(';')[0].trim().toLowerCase();
  if (
    params.content.length === 0 ||
    params.content.length > 10 * 1024 * 1024 ||
    !/^(image|video|audio)\//.test(mimeType) ||
    mimeType === 'image/svg+xml'
  ) {
    return null;
  }

  return withTransaction(async (exec) => {
    const member = await exec.get(
      'SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?',
      [cleanRoomId, params.senderId]
    );
    if (!member) return null;
    const room = await exec.get<{ expires_at: number | string | null }>(
      'SELECT expires_at FROM rooms WHERE id = ?',
      [cleanRoomId]
    );
    if (!room) return null;

    const recipients = await exec.all<{ user_id: string }>(
      'SELECT user_id FROM room_members WHERE room_id = ? AND user_id <> ?',
      [cleanRoomId, params.senderId]
    );
    if (recipients.length === 0) return null;

    const now = Date.now();
    const roomExpiresAt = Number(room.expires_at || 0);
    if (roomExpiresAt > 0 && roomExpiresAt <= now) return null;
    const expiresAt = Math.min(
      now + 48 * 60 * 60 * 1000,
      roomExpiresAt > now ? roomExpiresAt : now + 48 * 60 * 60 * 1000
    );
    const id = crypto.randomUUID();
    const name = params.name.replace(/["\\\r\n]/g, '_').slice(0, 120) || 'View-once media';
    await exec.run(
      `INSERT INTO view_once_media
       (id, room_id, sender_id, name, mime_type, size, content, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        cleanRoomId,
        params.senderId,
        name,
        mimeType,
        params.content.length,
        params.content,
        now,
        expiresAt,
      ]
    );
    for (const recipient of recipients) {
      await exec.run(
        'INSERT INTO view_once_media_recipients (media_id, user_id, viewed_at) VALUES (?, ?, NULL)',
        [id, recipient.user_id]
      );
    }
    return { id, name, mimeType, size: params.content.length };
  });
}

export async function consumeViewOnceMedia(
  mediaId: string,
  userId: string,
  now = Date.now()
): Promise<{ content: Buffer; name: string; mimeType: string } | null> {
  return withTransaction(async (exec) => {
    const row = await exec.get<{
      id: string;
      room_id: string;
      content: Buffer;
      name: string;
      mime_type: string;
    }>(
      `SELECT media.id, media.room_id, media.content, media.name, media.mime_type
       FROM view_once_media media
       INNER JOIN view_once_media_recipients recipient
         ON recipient.media_id = media.id AND recipient.user_id = ?
       INNER JOIN room_members member
         ON member.room_id = media.room_id AND member.user_id = recipient.user_id
       WHERE media.id = ? AND media.expires_at > ? AND recipient.viewed_at IS NULL`,
      [userId, mediaId, now]
    );
    if (!row) return null;

    const viewed = await exec.run(
      `UPDATE view_once_media_recipients SET viewed_at = ?
       WHERE media_id = ? AND user_id = ? AND viewed_at IS NULL`,
      [now, mediaId, userId]
    );
    if (viewed.changes !== 1) return null;

    const pending = await exec.get<{ remaining: number | string }>(
      'SELECT COUNT(*) AS remaining FROM view_once_media_recipients WHERE media_id = ? AND viewed_at IS NULL',
      [mediaId]
    );
    if (Number(pending?.remaining || 0) === 0) {
      await exec.run('DELETE FROM view_once_media WHERE id = ?', [mediaId]);
    }

    return {
      content: Buffer.isBuffer(row.content) ? row.content : Buffer.from(row.content),
      name: row.name,
      mimeType: row.mime_type,
    };
  });
}

export async function purgeExpiredViewOnceMedia(now = Date.now()): Promise<number> {
  await initDb();
  const result = await getDefaultExecutor().run(
    'DELETE FROM view_once_media WHERE expires_at <= ?',
    [now]
  );
  return result.changes;
}

function mapScheduledMessageRow(row: any): ScheduledMessage {
  const sendAt = row.send_at === null || row.send_at === undefined ? undefined : Number(row.send_at);
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    messageId: String(row.message_id),
    content: String(row.content),
    createdAt: Number(row.created_at),
    sendAt,
    sendWhenOnlineUserId: row.send_when_online_user_id || undefined,
    status: row.status === 'SENDING' ? 'SENDING' : 'PENDING',
  };
}

export async function createScheduledMessage(params: {
  roomId: string;
  senderId: string;
  senderName: string;
  senderUsername?: string;
  content: string;
  replyTo?: string;
  expiresInSec?: number;
  isSpoiler?: boolean;
  sendAt?: number;
  sendWhenOnlineUserId?: string;
}): Promise<ScheduledMessage | null> {
  const cleanRoomId = params.roomId.trim().toUpperCase();
  return withTransaction(async (exec) => {
    const member = await exec.get(
      'SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?',
      [cleanRoomId, params.senderId]
    );
    if (!member) return null;

    const room = await exec.get<{
      is_direct: number;
      direct_user_a: string | null;
      direct_user_b: string | null;
      expires_at: number | string | null;
    }>('SELECT is_direct, direct_user_a, direct_user_b, expires_at FROM rooms WHERE id = ?', [
      cleanRoomId,
    ]);
    if (!room) return null;

    let targetUserId: string | null = null;
    if (params.sendWhenOnlineUserId) {
      if (!room.is_direct) return null;
      targetUserId =
        room.direct_user_a === params.senderId ? room.direct_user_b : room.direct_user_a;
      if (!targetUserId || targetUserId !== params.sendWhenOnlineUserId) return null;
    }

    if (
      params.sendAt &&
      room.expires_at !== null &&
      room.expires_at !== undefined &&
      Number(room.expires_at) > 0 &&
      params.sendAt >= Number(room.expires_at)
    ) {
      return null;
    }

    const now = Date.now();
    const id = crypto.randomUUID();
    const messageId = crypto.randomUUID();
    await exec.run(
      `INSERT INTO scheduled_messages (
        id, room_id, sender_id, sender_name, sender_username, message_id, content,
        reply_to, expires_in_sec, is_spoiler, send_at, send_when_online_user_id,
        status, claim_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', NULL, ?)`,
      [
        id,
        cleanRoomId,
        params.senderId,
        params.senderName,
        params.senderUsername || '',
        messageId,
        params.content,
        params.replyTo || null,
        params.expiresInSec || null,
        params.isSpoiler ? 1 : 0,
        params.sendAt || null,
        targetUserId,
        now,
      ]
    );
    const row = await exec.get('SELECT * FROM scheduled_messages WHERE id = ?', [id]);
    return row ? mapScheduledMessageRow(row) : null;
  });
}

export async function listScheduledMessages(
  roomId: string,
  senderId: string
): Promise<ScheduledMessage[] | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanRoomId = roomId.trim().toUpperCase();
  const member = await exec.get(
    'SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?',
    [cleanRoomId, senderId]
  );
  if (!member) return null;
  const rows = await exec.all(
    `SELECT * FROM scheduled_messages
     WHERE room_id = ? AND sender_id = ? AND status IN ('PENDING', 'SENDING')
     ORDER BY COALESCE(send_at, created_at), created_at`,
    [cleanRoomId, senderId]
  );
  return rows.map(mapScheduledMessageRow);
}

export async function cancelScheduledMessage(
  roomId: string,
  scheduledId: string,
  senderId: string
): Promise<boolean> {
  await initDb();
  const exec = getDefaultExecutor();
  const result = await exec.run(
    `UPDATE scheduled_messages SET status = 'CANCELLED', claim_at = NULL
     WHERE id = ? AND room_id = ? AND sender_id = ? AND status = 'PENDING'`,
    [scheduledId, roomId.trim().toUpperCase(), senderId]
  );
  return result.changes > 0;
}

export async function claimScheduledMessages(
  now: number,
  onlineUserIds: string[]
): Promise<Array<ScheduledMessage & {
  senderId: string;
  senderName: string;
  senderUsername: string;
  replyTo?: string;
  expiresInSec?: number;
  isSpoiler: boolean;
}>> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run(
    `UPDATE scheduled_messages SET status = 'PENDING', claim_at = NULL
     WHERE status = 'SENDING' AND claim_at < ?`,
    [now - 120_000]
  );

  const onlineClause = onlineUserIds.length
    ? ` OR send_when_online_user_id IN (${onlineUserIds.map(() => '?').join(', ')})`
    : '';
  const criteria = `(send_at IS NOT NULL AND send_at <= ?${onlineClause})`;
  const params: unknown[] = [now, ...onlineUserIds];
  const candidates = await exec.all(
    `SELECT * FROM scheduled_messages
     WHERE status = 'PENDING' AND ${criteria}
     ORDER BY COALESCE(send_at, created_at), created_at LIMIT 50`,
    params
  );
  const claimed = [];
  for (const row of candidates) {
    const result = await exec.run(
      `UPDATE scheduled_messages SET status = 'SENDING', claim_at = ?
       WHERE id = ? AND status = 'PENDING' AND ${criteria}`,
      [now, row.id, ...params]
    );
    if (result.changes > 0) {
      claimed.push({
        ...mapScheduledMessageRow({ ...row, status: 'SENDING' }),
        senderId: String(row.sender_id),
        senderName: String(row.sender_name),
        senderUsername: String(row.sender_username || ''),
        replyTo: row.reply_to || undefined,
        expiresInSec: row.expires_in_sec ? Number(row.expires_in_sec) : undefined,
        isSpoiler: Boolean(row.is_spoiler),
      });
    }
  }
  return claimed;
}

export async function completeScheduledMessage(scheduledId: string): Promise<void> {
  await initDb();
  await getDefaultExecutor().run(
    `UPDATE scheduled_messages SET status = 'SENT', claim_at = NULL
     WHERE id = ? AND status = 'SENDING'`,
    [scheduledId]
  );
}

export async function retryScheduledMessage(scheduledId: string): Promise<void> {
  await initDb();
  await getDefaultExecutor().run(
    `UPDATE scheduled_messages SET status = 'PENDING', claim_at = NULL
     WHERE id = ? AND status = 'SENDING'`,
    [scheduledId]
  );
}

export async function failScheduledMessage(scheduledId: string): Promise<void> {
  await initDb();
  await getDefaultExecutor().run(
    `UPDATE scheduled_messages SET status = 'FAILED', claim_at = NULL
     WHERE id = ? AND status = 'SENDING'`,
    [scheduledId]
  );
}

export async function updateMessageMeta(
  messageId: string,
  roomId: string,
  metaPatch: Partial<MessageMeta>
): Promise<Message | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanRoomId = roomId.trim().toUpperCase();
  const row = await exec.get('SELECT * FROM messages WHERE id = ? AND room_id = ? AND is_deleted = 0', [
    messageId,
    cleanRoomId,
  ]);
  if (!row) return null;

  let currentMeta: MessageMeta = {};
  if (row.meta && typeof row.meta === 'string') {
    try {
      const parsed = JSON.parse(row.meta);
      if (parsed && typeof parsed === 'object') currentMeta = parsed;
    } catch {
      currentMeta = {};
    }
  }
  const merged = { ...currentMeta, ...metaPatch };
  await exec.run('UPDATE messages SET meta = ? WHERE id = ? AND room_id = ?', [
    JSON.stringify(merged),
    messageId,
    cleanRoomId,
  ]);
  const updated = await exec.get('SELECT * FROM messages WHERE id = ?', [messageId]);
  return updated ? mapMessageRow(updated) : null;
}

export async function forwardMessageToRoom(
  sourceRoomId: string,
  messageId: string,
  targetRoomId: string,
  sender: { id: string; name: string; username?: string }
): Promise<Message | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanSource = sourceRoomId.trim().toUpperCase();
  const cleanTarget = targetRoomId.trim().toUpperCase();

  if (!(await isRoomMember(cleanSource, sender.id))) return null;
  if (!(await isRoomMember(cleanTarget, sender.id))) return null;

  const original = await exec.get(
    'SELECT * FROM messages WHERE id = ? AND room_id = ? AND is_deleted = 0',
    [messageId, cleanSource]
  );
  if (!original) return null;

  const allowedForwardTypes = new Set(['TEXT', 'IMAGE', 'VIDEO', 'AUDIO', 'FILE', 'GIF', 'STICKER']);
  if (!allowedForwardTypes.has(original.type)) return null;

  let originalMeta: MessageMeta | null = null;
  if (original.meta && typeof original.meta === 'string') {
    try {
      originalMeta = JSON.parse(original.meta);
    } catch {
      originalMeta = null;
    }
  }
  if (originalMeta?.file?.viewOnceId) return null;

  // Server cannot re-encrypt E2EE envelopes for another room; client must decrypt and send freshly.
  if (
    (typeof original.content === 'string' && original.content.startsWith('e2ee:v1:')) ||
    Boolean(originalMeta?.e2ee?.encMeta)
  ) {
    return null;
  }

  return createMessage({
    roomId: cleanTarget,
    senderId: sender.id,
    senderName: sender.name,
    senderUsername: sender.username,
    content: original.content,
    type: original.type,
    isSpoiler: Boolean(original.is_spoiler),
    meta: originalMeta,
  });
}

export async function purgeExpiredMessages(): Promise<Array<{ id: string; roomId: string }>> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const expired = await exec.all<{ id: string; room_id: string }>(
    'SELECT id, room_id FROM messages WHERE expires_at IS NOT NULL AND expires_at <= ?',
    [now]
  );
  if (expired.length === 0) return [];
  await exec.run('DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at <= ?', [now]);
  return expired.map((r) => ({ id: r.id, roomId: r.room_id }));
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
  if (!row || row.sender_id !== userId || row.is_deleted || row.type !== 'TEXT') return null;

  const trimmed = newContent.trim().slice(0, 64_000);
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

export async function answerTrivia(
  roomId: string,
  messageId: string,
  userId: string,
  userName: string,
  optionIndex: number
): Promise<Message | null> {
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanRoomId, userId))) return null;
  if (!Number.isInteger(optionIndex) || optionIndex < 0) return null;

  return withTransaction(async (exec) => {
    const selectSql = pgPool
      ? 'SELECT * FROM messages WHERE id = ? AND room_id = ? FOR UPDATE'
      : 'SELECT * FROM messages WHERE id = ? AND room_id = ?';
    const row = await exec.get(selectSql, [messageId, cleanRoomId]);
    if (!row || row.is_deleted || row.type !== 'TRIVIA') return null;

    let trivia: TriviaData;
    try {
      trivia = JSON.parse(row.content);
    } catch {
      return null;
    }

    if (!Array.isArray(trivia.options) || optionIndex >= trivia.options.length) {
      return null;
    }

    const answers = trivia.answers && typeof trivia.answers === 'object' ? { ...trivia.answers } : {};
    if (answers[userId]) {
      return mapMessageRow(row);
    }

    answers[userId] = {
      optionIndex,
      userName,
      isCorrect: optionIndex === trivia.correctIndex,
    };

    const nextContent = JSON.stringify({ ...trivia, answers });
    await exec.run('UPDATE messages SET content = ? WHERE id = ? AND room_id = ?', [
      nextContent,
      messageId,
      cleanRoomId,
    ]);
    const updated = await exec.get('SELECT * FROM messages WHERE id = ?', [messageId]);
    return updated ? mapMessageRow(updated) : null;
  });
}

export async function toggleSplitPayment(
  roomId: string,
  messageId: string,
  userId: string,
  userName: string
): Promise<Message | null> {
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanRoomId, userId))) return null;

  return withTransaction(async (exec) => {
    const selectSql = pgPool
      ? 'SELECT * FROM messages WHERE id = ? AND room_id = ? FOR UPDATE'
      : 'SELECT * FROM messages WHERE id = ? AND room_id = ?';
    const row = await exec.get(selectSql, [messageId, cleanRoomId]);
    if (!row || row.is_deleted || row.type !== 'SPLIT') return null;

    let split: SplitData;
    try {
      split = JSON.parse(row.content);
    } catch {
      return null;
    }

    const list = Array.isArray(split.participants) ? [...split.participants] : [];
    const existingIdx = list.findIndex((p) => p.userId === userId);
    const now = Date.now();
    if (existingIdx !== -1) {
      list[existingIdx] = {
        ...list[existingIdx],
        userName,
        paid: !list[existingIdx].paid,
        updatedAt: now,
      };
    } else {
      list.push({
        userId,
        userName,
        paid: true,
        updatedAt: now,
      });
    }

    const nextContent = JSON.stringify({ ...split, participants: list });
    await exec.run('UPDATE messages SET content = ? WHERE id = ? AND room_id = ?', [
      nextContent,
      messageId,
      cleanRoomId,
    ]);
    const updated = await exec.get('SELECT * FROM messages WHERE id = ?', [messageId]);
    return updated ? mapMessageRow(updated) : null;
  });
}

export async function voteIcebreaker(
  roomId: string,
  messageId: string,
  userId: string,
  side: 'A' | 'B'
): Promise<Message | null> {
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanRoomId, userId))) return null;
  if (side !== 'A' && side !== 'B') return null;

  return withTransaction(async (exec) => {
    const selectSql = pgPool
      ? 'SELECT * FROM messages WHERE id = ? AND room_id = ? FOR UPDATE'
      : 'SELECT * FROM messages WHERE id = ? AND room_id = ?';
    const row = await exec.get(selectSql, [messageId, cleanRoomId]);
    if (!row || row.is_deleted || row.type !== 'ICEBREAKER') return null;

    let data: IcebreakerData;
    try {
      data = JSON.parse(row.content);
    } catch {
      return null;
    }

    const curA = Array.isArray(data.votesA) ? data.votesA : [];
    const curB = Array.isArray(data.votesB) ? data.votesB : [];
    const wasA = curA.includes(userId);
    const wasB = curB.includes(userId);

    let nextA = curA.filter((id) => id !== userId);
    let nextB = curB.filter((id) => id !== userId);
    if (side === 'A' && !wasA) nextA.push(userId);
    if (side === 'B' && !wasB) nextB.push(userId);

    const nextContent = JSON.stringify({ ...data, votesA: nextA, votesB: nextB });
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
  input: { title: string; url: string; note?: string; category?: 'link' | 'file' | 'media' }
): Promise<RoomResource | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanId, userId))) return null;

  const title = input.title.trim().slice(0, 120);
  const url = input.url.trim().slice(0, 1000);
  const note = (input.note || '').trim().slice(0, 300);
  const category: 'link' | 'file' | 'media' =
    input.category === 'file' || input.category === 'media' ? input.category : 'link';

  if (!title || !url) return null;

  const isLocalUpload = /^\/api\/uploads\/files\/[a-zA-Z0-9._-]+(?:\?s=[a-f0-9]+)?$/.test(url);
  let safeUrl = url;
  if (!isLocalUpload) {
    const checked = await validatePublicHttpUrl(url);
    if (!checked) return null;
    safeUrl = checked.toString();
  }

  const id = crypto.randomUUID();
  const now = Date.now();

  await exec.run(
    `INSERT INTO room_resources (id, room_id, title, url, note, category, added_by, added_by_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, cleanId, title, safeUrl, note, category, userId, userName, now]
  );

  const row = await exec.get('SELECT * FROM room_resources WHERE id = ?', [id]);
  return row ? mapResourceRow(row) : null;
}

const DUEL_WIN_LINES: number[][] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export async function playDuelMove(
  roomId: string,
  messageId: string,
  userId: string,
  userName: string,
  cellIndex: number
): Promise<Message | null> {
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanRoomId, userId))) return null;
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex > 8) return null;

  return withTransaction(async (exec) => {
    const selectSql = pgPool
      ? 'SELECT * FROM messages WHERE id = ? AND room_id = ? FOR UPDATE'
      : 'SELECT * FROM messages WHERE id = ? AND room_id = ?';
    const row = await exec.get(selectSql, [messageId, cleanRoomId]);
    if (!row || row.is_deleted || row.type !== 'DUEL') return null;

    let duel: DuelData;
    try {
      duel = JSON.parse(row.content);
    } catch {
      return null;
    }

    if (duel.winner || !Array.isArray(duel.board) || duel.board.length !== 9) {
      return mapMessageRow(row);
    }
    if (duel.board[cellIndex] !== null) return mapMessageRow(row);

    let nextOpponentId = duel.opponentId;
    let nextOpponentName = duel.opponentName;

    if (duel.turn === 'X') {
      if (duel.challengerId !== userId) return null;
    } else {
      if (!nextOpponentId) {
        if (duel.challengerId === userId) return null;
        nextOpponentId = userId;
        nextOpponentName = userName;
      } else if (nextOpponentId !== userId) {
        return null;
      }
    }

    const nextBoard = [...duel.board];
    nextBoard[cellIndex] = duel.turn;

    let winner: DuelData['winner'] = null;
    let winLine: number[] | undefined;
    for (const line of DUEL_WIN_LINES) {
      const [a, b, c] = line;
      if (nextBoard[a] && nextBoard[a] === nextBoard[b] && nextBoard[a] === nextBoard[c]) {
        winner = nextBoard[a];
        winLine = line;
        break;
      }
    }
    if (!winner && nextBoard.every((cell) => cell !== null)) {
      winner = 'DRAW';
    }

    const nextDuel: DuelData = {
      ...duel,
      opponentId: nextOpponentId,
      opponentName: nextOpponentName,
      board: nextBoard,
      turn: winner ? duel.turn : duel.turn === 'X' ? 'O' : 'X',
      winner,
      winLine,
    };

    await exec.run('UPDATE messages SET content = ? WHERE id = ? AND room_id = ?', [
      JSON.stringify(nextDuel),
      messageId,
      cleanRoomId,
    ]);
    const updated = await exec.get('SELECT * FROM messages WHERE id = ?', [messageId]);
    return updated ? mapMessageRow(updated) : null;
  });
}

export async function toggleSharedTimer(
  roomId: string,
  messageId: string,
  userId: string,
  action: 'pause' | 'resume' | 'reset'
): Promise<Message | null> {
  const cleanRoomId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanRoomId, userId))) return null;
  if (action !== 'pause' && action !== 'resume' && action !== 'reset') return null;

  return withTransaction(async (exec) => {
    const selectSql = pgPool
      ? 'SELECT * FROM messages WHERE id = ? AND room_id = ? FOR UPDATE'
      : 'SELECT * FROM messages WHERE id = ? AND room_id = ?';
    const row = await exec.get(selectSql, [messageId, cleanRoomId]);
    if (!row || row.is_deleted || row.type !== 'TIMER') return null;

    let timer: TimerData;
    try {
      timer = JSON.parse(row.content);
    } catch {
      return null;
    }

    const room = await getRoomById(cleanRoomId);
    const isCreatorOrAdmin =
      timer.createdBy === userId || (room ? room.adminIds.includes(userId) : false);
    if (!isCreatorOrAdmin) return null;

    const now = Date.now();
    const durationSec = Math.max(10, Math.min(7200, Math.round(Number(timer.durationSec) || 60)));
    let nextTimer: TimerData = { ...timer, durationSec };

    if (action === 'pause') {
      if (typeof timer.pausedRemainingSec === 'number') return mapMessageRow(row);
      const remainingSec = Math.max(0, Math.ceil((timer.endAt - now) / 1000));
      nextTimer = {
        ...timer,
        pausedRemainingSec: remainingSec,
      };
    } else if (action === 'resume') {
      const remSec =
        typeof timer.pausedRemainingSec === 'number' && timer.pausedRemainingSec > 0
          ? timer.pausedRemainingSec
          : durationSec;
      nextTimer = {
        ...timer,
        startedAt: now,
        endAt: now + remSec * 1000,
        pausedRemainingSec: null,
      };
    } else if (action === 'reset') {
      nextTimer = {
        ...timer,
        startedAt: now,
        endAt: now + durationSec * 1000,
        pausedRemainingSec: null,
      };
    }

    await exec.run('UPDATE messages SET content = ? WHERE id = ? AND room_id = ?', [
      JSON.stringify(nextTimer),
      messageId,
      cleanRoomId,
    ]);
    const updated = await exec.get('SELECT * FROM messages WHERE id = ?', [messageId]);
    return updated ? mapMessageRow(updated) : null;
  });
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

export async function getCachedLinkPreview(url: string): Promise<LinkPreviewData | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<{
    url: string;
    domain: string;
    title: string;
    description: string;
    image: string;
    cached_at: number;
  }>('SELECT * FROM link_previews WHERE url = ?', [url]);
  if (!row) return null;
  // 24h TTL
  if (Date.now() - Number(row.cached_at) > 24 * 60 * 60 * 1000) return null;
  return {
    url: row.url,
    domain: row.domain,
    title: row.title || undefined,
    description: row.description || undefined,
    image: row.image || undefined,
  };
}

export async function saveCachedLinkPreview(preview: LinkPreviewData): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  await exec.run(
    `INSERT INTO link_previews (url, domain, title, description, image, cached_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (url) DO UPDATE SET
       domain = excluded.domain,
       title = excluded.title,
       description = excluded.description,
       image = excluded.image,
       cached_at = excluded.cached_at`,
    [
      preview.url,
      preview.domain,
      preview.title || '',
      preview.description || '',
      preview.image || '',
      now,
    ]
  );
}

export async function upsertPushSubscription(
  userId: string,
  sub: { endpoint: string; p256dh: string; auth: string },
  userAgent: string
): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const id = crypto.randomUUID();
  await exec.run(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE SET
       user_id = excluded.user_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       user_agent = excluded.user_agent,
       updated_at = excluded.updated_at`,
    [id, userId, sub.endpoint, sub.p256dh, sub.auth, userAgent.slice(0, 240), now, now]
  );
}

export async function removePushSubscription(userId: string, endpoint: string): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?', [
    userId,
    endpoint,
  ]);
}

export async function deletePushSubscriptionByEndpoint(endpoint: string): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run('DELETE FROM push_subscriptions WHERE endpoint = ?', [endpoint]);
}

export async function getPushSubscriptionsForUsers(
  userIds: string[]
): Promise<Array<{ userId: string; endpoint: string; p256dh: string; auth: string }>> {
  if (userIds.length === 0) return [];
  await initDb();
  const exec = getDefaultExecutor();
  const unique = [...new Set(userIds.filter(Boolean))];
  const placeholders = unique.map(() => '?').join(',');
  const rows = await exec.all<{
    user_id: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }>(
    `SELECT user_id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id IN (${placeholders})`,
    unique
  );
  return rows.map((r) => ({
    userId: r.user_id,
    endpoint: r.endpoint,
    p256dh: r.p256dh,
    auth: r.auth,
  }));
}

export async function upsertMobilePushToken(
  userId: string,
  input: {
    token: string;
    platform?: 'android' | 'ios';
    provider?: 'expo' | 'fcm';
    deviceName?: string;
  }
): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const id = crypto.randomUUID();
  const platform = input.platform === 'ios' ? 'ios' : 'android';
  const provider =
    input.provider === 'fcm' || !input.token.startsWith('ExponentPushToken[') ? 'fcm' : 'expo';
  await exec.run(
    `INSERT INTO mobile_push_tokens (id, user_id, token, platform, provider, device_name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (token) DO UPDATE SET
       user_id = excluded.user_id,
       platform = excluded.platform,
       provider = excluded.provider,
       device_name = excluded.device_name,
       updated_at = excluded.updated_at`,
    [id, userId, input.token.trim(), platform, provider, String(input.deviceName || '').slice(0, 120), now, now]
  );
}

export async function removeMobilePushToken(userId: string, token: string): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run('DELETE FROM mobile_push_tokens WHERE user_id = ? AND token = ?', [
    userId,
    token.trim(),
  ]);
}

export async function deleteMobilePushTokenByValue(token: string): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run('DELETE FROM mobile_push_tokens WHERE token = ?', [token.trim()]);
}

export async function getMobilePushTokensForUsers(
  userIds: string[]
): Promise<Array<{ userId: string; token: string; platform: string; provider: string }>> {
  if (userIds.length === 0) return [];
  await initDb();
  const exec = getDefaultExecutor();
  const unique = [...new Set(userIds.filter(Boolean))];
  const placeholders = unique.map(() => '?').join(',');
  const rows = await exec.all<{
    user_id: string;
    token: string;
    platform: string;
    provider: string;
  }>(
    `SELECT user_id, token, platform, provider FROM mobile_push_tokens WHERE user_id IN (${placeholders})`,
    unique
  );
  return rows.map((r) => ({
    userId: r.user_id,
    token: r.token,
    platform: r.platform,
    provider: r.provider,
  }));
}

export async function getTotalUnreadCountForUser(userId: string): Promise<number> {
  if (!userId) return 0;
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const row = await exec.get<{ total_unread: number | string }>(
    `SELECT COUNT(*) AS total_unread
     FROM messages m
     INNER JOIN room_members rm ON rm.room_id = m.room_id AND rm.user_id = ?
     LEFT JOIN room_read_receipts rr ON rr.room_id = m.room_id AND rr.user_id = ?
     LEFT JOIN user_room_prefs up ON up.room_id = m.room_id AND up.user_id = ?
     WHERE m.is_deleted = 0
       AND (m.expires_at IS NULL OR m.expires_at > ?)
       AND m.sender_id <> ?
       AND m.type <> 'SYSTEM'
       AND m.timestamp > (
         CASE
           WHEN COALESCE(rr.last_read_at, 0) >= COALESCE(rm.joined_at, 0)
            AND COALESCE(rr.last_read_at, 0) >= COALESCE(up.cleared_at, 0)
             THEN COALESCE(rr.last_read_at, 0)
           WHEN COALESCE(up.cleared_at, 0) >= COALESCE(rm.joined_at, 0)
             THEN COALESCE(up.cleared_at, 0)
           ELSE COALESCE(rm.joined_at, 0)
         END
       )`,
    [userId, userId, userId, now, userId]
  );
  return Math.max(0, Number(row?.total_unread || 0));
}

export async function updateUserLastSeen(userId: string, timestamp = Date.now()): Promise<number> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run('UPDATE users SET last_seen = ? WHERE id = ?', [timestamp, userId]);
  return timestamp;
}

export async function listUserPresencePeerIds(userId: string): Promise<string[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const [friendRows, directRows, roomMemberRows] = await Promise.all([
    exec.all<{ peer_id: string }>(
      `SELECT CASE WHEN user_a_id = ? THEN user_b_id ELSE user_a_id END AS peer_id
       FROM friendships
       WHERE (user_a_id = ? OR user_b_id = ?) AND status = 'ACCEPTED'`,
      [userId, userId, userId]
    ),
    exec.all<{ peer_id: string }>(
      `SELECT CASE WHEN direct_user_a = ? THEN direct_user_b ELSE direct_user_a END AS peer_id
       FROM rooms
       WHERE is_direct = 1 AND (direct_user_a = ? OR direct_user_b = ?)`,
      [userId, userId, userId]
    ),
    exec.all<{ peer_id: string }>(
      `SELECT DISTINCT rm2.user_id AS peer_id
       FROM room_members rm1
       INNER JOIN room_members rm2 ON rm2.room_id = rm1.room_id
       WHERE rm1.user_id = ? AND rm2.user_id <> ?`,
      [userId, userId]
    ),
  ]);
  const ids = new Set<string>();
  for (const r of friendRows) {
    if (r.peer_id && r.peer_id !== userId) ids.add(r.peer_id);
  }
  for (const r of directRows) {
    if (r.peer_id && r.peer_id !== userId) ids.add(r.peer_id);
  }
  for (const r of roomMemberRows) {
    if (r.peer_id && r.peer_id !== userId) ids.add(r.peer_id);
  }
  return Array.from(ids);
}

export async function areUsersFriends(userAId: string, userBId: string): Promise<boolean> {
  if (!userAId || !userBId || userAId === userBId) return false;
  await initDb();
  const exec = getDefaultExecutor();
  const [userA, userB] = [userAId, userBId].sort();
  const row = await exec.get<{ status: string }>(
    'SELECT status FROM friendships WHERE user_a_id = ? AND user_b_id = ?',
    [userA, userB]
  );
  return row?.status === 'ACCEPTED';
}

export async function getUserSummaryById(
  userId: string
): Promise<{
  id: string;
  name: string;
  username?: string;
  avatarUrl?: string;
  isVerified?: boolean;
  premiumExpiresAt?: number;
} | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<{
    id: string;
    name: string;
    username: string | null;
    avatar_url: string | null;
    premium_expires_at: number | string | null;
  }>(
    'SELECT id, name, username, avatar_url, premium_expires_at FROM users WHERE id = ?',
    [userId]
  );
  if (!row) return null;
  const premiumExpiresAt = Number(row.premium_expires_at || 0);
  return {
    id: row.id,
    name: row.name,
    username: row.username || undefined,
    avatarUrl: row.avatar_url || undefined,
    isVerified: premiumExpiresAt > Date.now(),
    premiumExpiresAt: premiumExpiresAt > 0 ? premiumExpiresAt : undefined,
  };
}

export async function createCallLog(params: {
  callId: string;
  roomId: string;
  callerId: string;
  kind: 'audio' | 'video';
  isDirect: boolean;
  calleeIds: string[];
}): Promise<void> {
  await initDb();
  const now = Date.now();
  await withTransaction(async (exec) => {
    await exec.run(
      `INSERT INTO call_logs (id, room_id, caller_id, kind, status, is_direct, started_at, duration_sec)
       VALUES (?, ?, ?, ?, 'RINGING', ?, ?, 0)
       ON CONFLICT (id) DO NOTHING`,
      [params.callId, params.roomId, params.callerId, params.kind, params.isDirect ? 1 : 0, now]
    );
    await exec.run(
      `INSERT INTO call_log_participants (call_id, user_id, role, outcome, seen)
       VALUES (?, ?, 'CALLER', 'OUTGOING', 1)
       ON CONFLICT (call_id, user_id) DO NOTHING`,
      [params.callId, params.callerId]
    );
    for (const calleeId of params.calleeIds) {
      if (!calleeId || calleeId === params.callerId) continue;
      await exec.run(
        `INSERT INTO call_log_participants (call_id, user_id, role, outcome, seen)
         VALUES (?, ?, 'CALLEE', 'RINGING', 0)
         ON CONFLICT (call_id, user_id) DO NOTHING`,
        [params.callId, calleeId]
      );
    }
  });
}

export async function addCallLogParticipant(callId: string, userId: string): Promise<void> {
  if (!callId || !userId) return;
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run(
    `INSERT INTO call_log_participants (call_id, user_id, role, outcome, seen)
     VALUES (?, ?, 'CALLEE', 'RINGING', 0)
     ON CONFLICT (call_id, user_id) DO NOTHING`,
    [callId, userId]
  );
}

export async function markCallAnswered(callId: string, userId: string): Promise<void> {
  await initDb();
  const now = Date.now();
  await withTransaction(async (exec) => {
    await exec.run(
      `UPDATE call_logs
       SET status = 'ANSWERED',
           answered_at = COALESCE(answered_at, ?)
       WHERE id = ? AND status IN ('RINGING', 'ANSWERED')`,
      [now, callId]
    );
    await exec.run(
      `UPDATE call_log_participants
       SET outcome = CASE WHEN role = 'CALLER' THEN 'OUTGOING' ELSE 'ANSWERED' END,
           seen = 1
       WHERE call_id = ? AND (user_id = ? OR role = 'CALLER')`,
      [callId, userId]
    );
  });
}

export async function updateCallKind(callId: string, kind: 'audio' | 'video'): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run('UPDATE call_logs SET kind = ? WHERE id = ?', [kind, callId]);
}

export interface FinalizedCallSummary {
  callId: string;
  roomId: string;
  callerId: string;
  callerName: string;
  callerUsername?: string;
  kind: 'audio' | 'video';
  isDirect: boolean;
  outcome: 'missed' | 'declined' | 'ended' | 'busy';
  durationSec: number;
  missedUserIds: string[];
  participantIds: string[];
}

export async function finalizeCallLog(
  callId: string,
  options: { reason: 'ended' | 'declined' | 'busy' | 'timeout'; actorId?: string }
): Promise<FinalizedCallSummary | null> {
  await initDb();
  const now = Date.now();
  return withTransaction(async (exec) => {
    const call = await exec.get<{
      id: string;
      room_id: string;
      caller_id: string;
      kind: string;
      status: string;
      is_direct: number;
      started_at: number;
      answered_at: number | null;
      ended_at: number | null;
      duration_sec: number;
      caller_name: string | null;
      caller_username: string | null;
    }>(
      `SELECT c.*, u.name AS caller_name, u.username AS caller_username
       FROM call_logs c
       LEFT JOIN users u ON u.id = c.caller_id
       WHERE c.id = ?`,
      [callId]
    );
    if (!call) return null;

    if (call.status === 'ENDED' || call.status === 'MISSED' || call.status === 'DECLINED') {
      return null;
    }

    const wasAnswered = call.status === 'ANSWERED' && Boolean(call.answered_at);
    const durationSec = wasAnswered
      ? Math.max(0, Math.round((now - Number(call.answered_at)) / 1000))
      : 0;

    let finalStatus: 'ENDED' | 'MISSED' | 'DECLINED' = 'ENDED';
    let summaryOutcome: 'missed' | 'declined' | 'ended' | 'busy' = 'ended';

    if (!wasAnswered) {
      if (options.reason === 'declined') {
        finalStatus = 'DECLINED';
        summaryOutcome = 'declined';
      } else {
        finalStatus = 'MISSED';
        summaryOutcome = options.reason === 'busy' ? 'busy' : 'missed';
      }
    }

    await exec.run(
      `UPDATE call_logs
       SET status = ?, ended_at = ?, duration_sec = ?
       WHERE id = ?`,
      [finalStatus, now, durationSec, callId]
    );

    const participants = await exec.all<{ user_id: string; role: string; outcome: string }>(
      'SELECT user_id, role, outcome FROM call_log_participants WHERE call_id = ?',
      [callId]
    );

    const missedUserIds: string[] = [];
    for (const p of participants) {
      if (p.role === 'CALLER') {
        await exec.run(
          "UPDATE call_log_participants SET outcome = 'OUTGOING', seen = 1 WHERE call_id = ? AND user_id = ?",
          [callId, p.user_id]
        );
        continue;
      }
      if (p.outcome === 'RINGING') {
        if (options.reason === 'declined' && options.actorId === p.user_id) {
          await exec.run(
            "UPDATE call_log_participants SET outcome = 'DECLINED', seen = 1 WHERE call_id = ? AND user_id = ?",
            [callId, p.user_id]
          );
        } else {
          await exec.run(
            "UPDATE call_log_participants SET outcome = 'MISSED', seen = 0 WHERE call_id = ? AND user_id = ?",
            [callId, p.user_id]
          );
          missedUserIds.push(p.user_id);
        }
      }
    }

    return {
      callId: call.id,
      roomId: call.room_id,
      callerId: call.caller_id,
      callerName: call.caller_name || 'Someone',
      callerUsername: call.caller_username || undefined,
      kind: call.kind === 'video' ? 'video' : 'audio',
      isDirect: Boolean(call.is_direct),
      outcome: summaryOutcome,
      durationSec,
      missedUserIds,
      participantIds: participants.map((p) => p.user_id),
    };
  });
}

export async function markCalleeDeclined(callId: string, userId: string): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run(
    "UPDATE call_log_participants SET outcome = 'DECLINED', seen = 1 WHERE call_id = ? AND user_id = ? AND outcome = 'RINGING'",
    [callId, userId]
  );
}

export async function listUserCallLogs(userId: string, limit = 60): Promise<CallLogEntry[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<{
    id: string;
    room_id: string;
    caller_id: string;
    kind: string;
    status: string;
    is_direct: number;
    started_at: number;
    answered_at: number | null;
    ended_at: number | null;
    duration_sec: number;
    my_role: string;
    my_outcome: string;
    my_seen: number;
    room_name: string | null;
    direct_user_id: string | null;
    direct_name: string | null;
    direct_username: string | null;
    direct_avatar_url: string | null;
    caller_name: string | null;
    caller_username: string | null;
    caller_avatar_url: string | null;
  }>(
    `SELECT c.id, c.room_id, c.caller_id, c.kind, c.status, c.is_direct,
            c.started_at, c.answered_at, c.ended_at, c.duration_sec,
            p.role AS my_role, p.outcome AS my_outcome, p.seen AS my_seen,
            r.name AS room_name,
            CASE WHEN r.direct_user_a = ? THEN db.id ELSE da.id END AS direct_user_id,
            CASE WHEN r.direct_user_a = ? THEN db.name ELSE da.name END AS direct_name,
            CASE WHEN r.direct_user_a = ? THEN db.username ELSE da.username END AS direct_username,
            CASE WHEN r.direct_user_a = ? THEN db.avatar_url ELSE da.avatar_url END AS direct_avatar_url,
            cu.name AS caller_name, cu.username AS caller_username, cu.avatar_url AS caller_avatar_url
     FROM call_log_participants p
     INNER JOIN call_logs c ON c.id = p.call_id
     LEFT JOIN rooms r ON r.id = c.room_id
     LEFT JOIN users da ON da.id = r.direct_user_a
     LEFT JOIN users db ON db.id = r.direct_user_b
     LEFT JOIN users cu ON cu.id = c.caller_id
     WHERE p.user_id = ?
     ORDER BY c.started_at DESC
     LIMIT ?`,
    [userId, userId, userId, userId, userId, limit]
  );

  return rows.map((row) => {
    let direction: CallDirection = 'incoming';
    if (row.my_role === 'CALLER') {
      direction = 'outgoing';
    } else if (row.my_outcome === 'MISSED') {
      direction = 'missed';
    } else if (row.my_outcome === 'DECLINED') {
      direction = 'declined';
    } else {
      direction = 'incoming';
    }

    const isDirect = Boolean(row.is_direct);
    const peer =
      isDirect && row.direct_user_id
        ? {
            id: row.direct_user_id,
            name: row.direct_name || row.room_name || 'Friend',
            username: row.direct_username || undefined,
            avatarUrl: row.direct_avatar_url || undefined,
          }
        : row.caller_id !== userId
          ? {
              id: row.caller_id,
              name: row.caller_name || row.room_name || 'Caller',
              username: row.caller_username || undefined,
              avatarUrl: row.caller_avatar_url || undefined,
            }
          : {
              id: row.room_id,
              name: row.room_name || 'Group Call',
              username: undefined,
              avatarUrl: undefined,
            };

    return {
      id: row.id,
      roomId: row.room_id,
      roomName: isDirect && peer.username ? `@${peer.username}` : row.room_name || peer.name,
      isDirect,
      kind: row.kind === 'video' ? 'video' : 'audio',
      direction,
      status: (row.status || 'ENDED') as CallLogEntry['status'],
      durationSec: Number(row.duration_sec || 0),
      startedAt: Number(row.started_at),
      answeredAt: row.answered_at ? Number(row.answered_at) : undefined,
      endedAt: row.ended_at ? Number(row.ended_at) : undefined,
      seen: Boolean(row.my_seen),
      peer,
    };
  });
}

export async function markUserCallsSeen(userId: string): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run('UPDATE call_log_participants SET seen = 1 WHERE user_id = ? AND seen = 0', [userId]);
}

export async function countUnseenMissedCalls(userId: string): Promise<number> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM call_log_participants WHERE user_id = ? AND outcome = 'MISSED' AND seen = 0",
    [userId]
  );
  return Number(row?.cnt || 0);
}

export async function cancelFriendRequest(userId: string, targetId: string): Promise<boolean> {
  await initDb();
  const cleanTarget = targetId.trim();
  if (!cleanTarget || userId === cleanTarget) return false;
  const [userA, userB] = [userId, cleanTarget].sort();
  const exec = getDefaultExecutor();
  const result = await exec.run(
    `DELETE FROM friendships
     WHERE user_a_id = ? AND user_b_id = ? AND status = 'PENDING' AND requested_by = ?`,
    [userA, userB, userId]
  );
  return result.changes > 0;
}

export async function removeFriend(userId: string, friendId: string): Promise<boolean> {
  await initDb();
  const cleanFriend = friendId.trim();
  if (!cleanFriend || userId === cleanFriend) return false;
  const [userA, userB] = [userId, cleanFriend].sort();
  const exec = getDefaultExecutor();
  const result = await exec.run(
    `DELETE FROM friendships
     WHERE user_a_id = ? AND user_b_id = ? AND status = 'ACCEPTED'`,
    [userA, userB]
  );
  return result.changes > 0;
}

export async function listCommunityUsers(
  viewerId: string,
  opts?: { query?: string; limit?: number; offset?: number }
): Promise<{ users: CommunityUser[]; totalCount: number; hasMore: boolean }> {
  await initDb();
  const exec = getDefaultExecutor();
  const rawQuery = (opts?.query || '').trim().replace(/^@+/, '').slice(0, 60);
  const limit = Math.min(100, Math.max(1, Math.floor(Number(opts?.limit) || 60)));
  const offset = Math.max(0, Math.floor(Number(opts?.offset) || 0));

  const filterClauses = [
    'u.is_anonymous = 0',
    'u.username IS NOT NULL',
    "u.username <> ''",
    'u.id <> ?',
  ];
  const filterParams: unknown[] = [viewerId];

  if (rawQuery) {
    const escaped = rawQuery
      .toLowerCase()
      .replace(/!/g, '!!')
      .replace(/%/g, '!%')
      .replace(/_/g, '!_');
    const pattern = `%${escaped}%`;
    filterClauses.push("(LOWER(u.username) LIKE ? ESCAPE '!' OR LOWER(u.name) LIKE ? ESCAPE '!')");
    filterParams.push(pattern, pattern);
  }

  const whereSql = filterClauses.join(' AND ');

  const [countRow, userRows, relRows] = await Promise.all([
    exec.get<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM users u WHERE ${whereSql}`,
      filterParams
    ),
    exec.all<{
      id: string;
      name: string;
      username: string;
      avatar_url: string;
      vibe: string;
      bio: string;
      location: string;
      created_at: number | string;
      last_seen: number | string;
      premium_expires_at: number | string | null;
    }>(
      `SELECT u.id, u.name, u.username, u.avatar_url, u.vibe, u.bio, u.location, u.created_at, u.last_seen, u.premium_expires_at
       FROM users u
       WHERE ${whereSql}
       ORDER BY u.created_at DESC, LOWER(u.name) ASC
       LIMIT ? OFFSET ?`,
      [...filterParams, limit, offset]
    ),
    exec.all<{
      user_a_id: string;
      user_b_id: string;
      requested_by: string;
      status: string;
    }>(
      'SELECT user_a_id, user_b_id, requested_by, status FROM friendships WHERE user_a_id = ? OR user_b_id = ?',
      [viewerId, viewerId]
    ),
  ]);

  const relMap = new Map<string, FriendRelationshipStatus>();
  for (const row of relRows) {
    const peerId = row.user_a_id === viewerId ? row.user_b_id : row.user_a_id;
    if (row.status === 'ACCEPTED') {
      relMap.set(peerId, 'FRIEND');
    } else if (row.status === 'PENDING') {
      relMap.set(
        peerId,
        row.requested_by === viewerId ? 'OUTGOING_REQUEST' : 'INCOMING_REQUEST'
      );
    }
  }

  const now = Date.now();
  const totalCount = Number(countRow?.cnt || 0);
  const users: CommunityUser[] = userRows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    username: String(row.username),
    avatarUrl: row.avatar_url || undefined,
    vibe: row.vibe || undefined,
    bio: row.bio || undefined,
    location: row.location || undefined,
    createdAt: Number(row.created_at || 0),
    lastSeen: row.last_seen ? Number(row.last_seen) : undefined,
    isVerified: Number(row.premium_expires_at || 0) > now,
    relationship: relMap.get(String(row.id)) || 'NONE',
  }));

  return {
    users,
    totalCount,
    hasMore: offset + users.length < totalCount,
  };
}

export async function toggleStarMessage(
  userId: string,
  roomId: string,
  messageId: string
): Promise<{ starred: boolean; item?: StarredMessageItem } | null> {
  await initDb();
  const cleanRoomId = roomId.trim().toUpperCase();
  const cleanMsgId = messageId.trim();
  if (!cleanRoomId || !cleanMsgId) return null;
  if (!(await isRoomMember(cleanRoomId, userId))) return null;

  const exec = getDefaultExecutor();
  const msg = await exec.get<{
    id: string;
    room_id: string;
    sender_id: string;
    sender_name: string;
    sender_username: string;
    content: string;
    type: string;
    timestamp: number | string;
    is_deleted: number;
    expires_at: number | string | null;
    meta: string | null;
  }>(
    `SELECT id, room_id, sender_id, sender_name, sender_username, content, type, timestamp, is_deleted, expires_at, meta
     FROM messages WHERE id = ? AND room_id = ?`,
    [cleanMsgId, cleanRoomId]
  );
  if (!msg || Boolean(msg.is_deleted)) return null;

  const existing = await exec.get<{ message_id: string }>(
    'SELECT message_id FROM starred_messages WHERE user_id = ? AND message_id = ?',
    [userId, cleanMsgId]
  );

  if (existing) {
    await exec.run('DELETE FROM starred_messages WHERE user_id = ? AND message_id = ?', [
      userId,
      cleanMsgId,
    ]);
    return { starred: false };
  }

  const now = Date.now();
  await exec.run(
    `INSERT INTO starred_messages (user_id, room_id, message_id, starred_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, message_id) DO NOTHING`,
    [userId, cleanRoomId, cleanMsgId, now]
  );

  const items = await listStarredMessages(userId, cleanRoomId);
  const item = items.find((entry) => entry.messageId === cleanMsgId);
  return { starred: true, item };
}

export async function listStarredMessages(
  userId: string,
  roomId?: string
): Promise<StarredMessageItem[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const cleanRoomId = roomId ? roomId.trim().toUpperCase() : '';
  const whereRoom = cleanRoomId ? 'AND sm.room_id = ?' : '';
  const params: unknown[] = [userId, userId, now];
  if (cleanRoomId) params.push(cleanRoomId);

  const rows = await exec.all<{
    message_id: string;
    room_id: string;
    room_name: string;
    is_direct: number;
    direct_name: string | null;
    sender_id: string;
    sender_name: string;
    resolved_sender_username: string | null;
    content: string;
    type: string;
    timestamp: number | string;
    starred_at: number | string;
    meta: string | null;
  }>(
    `SELECT sm.message_id, sm.room_id, r.name AS room_name, r.is_direct,
            CASE WHEN r.is_direct = 1 THEN
              CASE WHEN r.direct_user_a = ? THEN ub.name ELSE ua.name END
            ELSE NULL END AS direct_name,
            m.sender_id, m.sender_name,
            COALESCE(NULLIF(m.sender_username, ''), su.username, '') AS resolved_sender_username,
            m.content, m.type, m.timestamp, sm.starred_at, m.meta
     FROM starred_messages sm
     INNER JOIN room_members rm ON rm.room_id = sm.room_id AND rm.user_id = sm.user_id
     INNER JOIN rooms r ON r.id = sm.room_id
     INNER JOIN messages m ON m.id = sm.message_id
     LEFT JOIN users ua ON ua.id = r.direct_user_a
     LEFT JOIN users ub ON ub.id = r.direct_user_b
     LEFT JOIN users su ON su.id = m.sender_id
     WHERE sm.user_id = ?
       AND m.is_deleted = 0
       AND (m.expires_at IS NULL OR m.expires_at > ?)
       ${whereRoom}
     ORDER BY sm.starred_at DESC
     LIMIT 100`,
    params
  );

  return rows.map((row) => {
    let meta: MessageMeta | null = null;
    if (row.meta && typeof row.meta === 'string') {
      try {
        const parsed = JSON.parse(row.meta);
        if (parsed && typeof parsed === 'object') meta = parsed as MessageMeta;
      } catch {
        meta = null;
      }
    }
    return {
      messageId: String(row.message_id),
      roomId: String(row.room_id),
      roomName: row.direct_name ? String(row.direct_name) : String(row.room_name || 'Chat'),
      isDirect: Boolean(row.is_direct),
      senderId: String(row.sender_id),
      senderName: String(row.sender_name || ''),
      senderUsername: row.resolved_sender_username
        ? String(row.resolved_sender_username)
        : undefined,
      content: String(row.content || ''),
      type: (VALID_MSG_TYPES.has(row.type) ? row.type : 'TEXT') as MessageType,
      timestamp: Number(row.timestamp),
      starredAt: Number(row.starred_at),
      meta,
    };
  });
}

export async function blockUser(blockerId: string, targetUserId: string): Promise<boolean> {
  await initDb();
  const cleanTarget = targetUserId.trim();
  if (!cleanTarget || blockerId === cleanTarget) return false;
  const exec = getDefaultExecutor();
  const target = await exec.get<{ id: string }>('SELECT id FROM users WHERE id = ?', [cleanTarget]);
  if (!target) return false;
  const now = Date.now();
  await exec.run(
    `INSERT INTO blocked_users (blocker_id, blocked_id, created_at)
     VALUES (?, ?, ?)
     ON CONFLICT (blocker_id, blocked_id) DO NOTHING`,
    [blockerId, cleanTarget, now]
  );
  return true;
}

export async function unblockUser(blockerId: string, targetUserId: string): Promise<boolean> {
  await initDb();
  const cleanTarget = targetUserId.trim();
  if (!cleanTarget || blockerId === cleanTarget) return false;
  const exec = getDefaultExecutor();
  const result = await exec.run(
    'DELETE FROM blocked_users WHERE blocker_id = ? AND blocked_id = ?',
    [blockerId, cleanTarget]
  );
  return result.changes > 0;
}

export async function listBlockedUserIds(blockerId: string): Promise<string[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<{ blocked_id: string }>(
    'SELECT blocked_id FROM blocked_users WHERE blocker_id = ? ORDER BY created_at DESC',
    [blockerId]
  );
  return rows.map((r) => String(r.blocked_id));
}

export async function getBlockStatusBetween(
  userAId: string,
  userBId: string
): Promise<{ aBlockedB: boolean; bBlockedA: boolean }> {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<{ blocker_id: string; blocked_id: string }>(
    `SELECT blocker_id, blocked_id FROM blocked_users
     WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`,
    [userAId, userBId, userBId, userAId]
  );
  return {
    aBlockedB: rows.some((r) => r.blocker_id === userAId && r.blocked_id === userBId),
    bBlockedA: rows.some((r) => r.blocker_id === userBId && r.blocked_id === userAId),
  };
}

export async function checkDirectRoomBlockStatus(
  roomId: string,
  senderId: string
): Promise<{ blockedByMe: boolean; blockedByPeer: boolean; peerId?: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  const room = await exec.get<{
    is_direct: number;
    direct_user_a: string | null;
    direct_user_b: string | null;
  }>('SELECT is_direct, direct_user_a, direct_user_b FROM rooms WHERE id = ?', [cleanId]);
  if (!room || !room.is_direct || !room.direct_user_a || !room.direct_user_b) {
    return { blockedByMe: false, blockedByPeer: false };
  }
  const peerId = room.direct_user_a === senderId ? room.direct_user_b : room.direct_user_a;
  const status = await getBlockStatusBetween(senderId, peerId);
  return {
    blockedByMe: status.aBlockedB,
    blockedByPeer: status.bBlockedA,
    peerId,
  };
}

export async function clearRoomHistory(
  roomId: string,
  userId: string
): Promise<{ clearedAt: number } | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = roomId.trim().toUpperCase();
  if (!(await isRoomMember(cleanId, userId))) return null;
  const now = Date.now();
  await exec.run(
    `INSERT INTO user_room_prefs (user_id, room_id, is_pinned, is_muted, accent_color, wallpaper, cleared_at, updated_at)
     VALUES (?, ?, 0, 0, '', '', ?, ?)
     ON CONFLICT (user_id, room_id) DO UPDATE SET
       cleared_at = excluded.cleared_at,
       updated_at = excluded.updated_at`,
    [userId, cleanId, now, now]
  );
  await exec.run(
    `INSERT INTO room_read_receipts (room_id, user_id, last_read_at, last_delivered_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (room_id, user_id) DO UPDATE SET
       last_read_at = CASE WHEN excluded.last_read_at > room_read_receipts.last_read_at THEN excluded.last_read_at ELSE room_read_receipts.last_read_at END,
       last_delivered_at = CASE WHEN excluded.last_delivered_at > room_read_receipts.last_delivered_at THEN excluded.last_delivered_at ELSE room_read_receipts.last_delivered_at END`,
    [cleanId, userId, now, now]
  );
  return { clearedAt: now };
}

export async function reportUser(params: {
  reporterId: string;
  reportedId: string;
  roomId?: string;
  reason: string;
  details?: string;
}): Promise<{ id: string } | null> {
  await initDb();
  const cleanTarget = params.reportedId.trim();
  if (!cleanTarget || params.reporterId === cleanTarget) return null;
  const exec = getDefaultExecutor();
  const target = await exec.get<{ id: string }>('SELECT id FROM users WHERE id = ?', [cleanTarget]);
  if (!target) return null;
  const id = crypto.randomUUID();
  const reason = params.reason.trim().slice(0, 64) || 'Other';
  const details = (params.details || '').trim().slice(0, 500);
  const cleanRoomId = params.roomId ? params.roomId.trim().toUpperCase() : null;
  await exec.run(
    `INSERT INTO user_reports (id, reporter_id, reported_id, room_id, reason, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, params.reporterId, cleanTarget, cleanRoomId, reason, details, Date.now()]
  );
  return { id };
}

export async function getUserProfileDetailed(
  viewerId: string,
  targetUserId: string,
  roomId?: string
): Promise<ChatUserProfile | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanTargetId = targetUserId.trim();
  if (!cleanTargetId) return null;

  if (roomId) {
    const cleanRoomId = roomId.trim().toUpperCase();
    const memberCheck = await exec.get(
      `SELECT 1
       FROM room_members viewer_member
       INNER JOIN room_members target_member
         ON target_member.room_id = viewer_member.room_id AND target_member.user_id = ?
       WHERE viewer_member.room_id = ? AND viewer_member.user_id = ?`,
      [cleanTargetId, cleanRoomId, viewerId]
    );
    if (!memberCheck) return null;
  }

  const isOwnProfile = viewerId === cleanTargetId;

  const userRow = await exec.get<{
    id: string;
    name: string;
    username: string | null;
    avatar_url: string | null;
    bio: string | null;
    location: string | null;
    vibe: string | null;
    is_anonymous: number;
    last_seen: number | string | null;
    created_at: number | string | null;
    premium_expires_at: number | string | null;
    email: string | null;
    phone: string | null;
    e2ee_public_key: string | null;
    e2ee_key_fingerprint: string | null;
    e2ee_key_updated_at: number | string | null;
    e2ee_key_backup: string | null;
  }>(
    `SELECT id, name, username, avatar_url, bio, location, vibe, is_anonymous,
            last_seen, created_at, premium_expires_at, email, phone,
            e2ee_public_key, e2ee_key_fingerprint, e2ee_key_updated_at, e2ee_key_backup
     FROM users
     WHERE id = ?`,
    [cleanTargetId]
  );
  if (!userRow) return null;

  const [userA, userB] = [viewerId, cleanTargetId].sort();
  const [
    blockStatus,
    closeFriendRow,
    directRoomRow,
    mutualGroupRows,
    viewerOwnedGroups,
  ] = await Promise.all([
    isOwnProfile
      ? Promise.resolve({ aBlockedB: false, bBlockedA: false })
      : getBlockStatusBetween(viewerId, cleanTargetId),
    isOwnProfile
      ? Promise.resolve(null)
      : exec.get(
          'SELECT 1 FROM close_friends WHERE user_id = ? AND friend_id = ?',
          [viewerId, cleanTargetId]
        ),
    isOwnProfile
      ? Promise.resolve(null)
      : exec.get<{
          id: string;
          is_muted: number | null;
          is_pinned: number | null;
          theme: string | null;
          accent_color: string | null;
          wallpaper: string | null;
          shared_theme: string | null;
          shared_accent_color: string | null;
          shared_wallpaper: string | null;
          shared_theme_by: string | null;
        }>(
          `SELECT r.id, up.is_muted, up.is_pinned, up.theme, up.accent_color, up.wallpaper,
                  r.shared_theme, r.shared_accent_color, r.shared_wallpaper, r.shared_theme_by
           FROM rooms r
           LEFT JOIN user_room_prefs up ON up.room_id = r.id AND up.user_id = ?
           WHERE r.is_direct = 1 AND r.direct_user_a = ? AND r.direct_user_b = ?`,
          [viewerId, userA, userB]
        ),
    isOwnProfile
      ? Promise.resolve([])
      : exec.all<{
          id: string;
          name: string;
          is_broadcast: number;
          expires_at: number | string | null;
          member_count: number | string;
        }>(
          `SELECT r.id, r.name, r.is_broadcast, r.expires_at,
                  (SELECT COUNT(*) FROM room_members rm_cnt WHERE rm_cnt.room_id = r.id) AS member_count
           FROM rooms r
           INNER JOIN room_members rm_v ON rm_v.room_id = r.id AND rm_v.user_id = ?
           INNER JOIN room_members rm_t ON rm_t.room_id = r.id AND rm_t.user_id = ?
           WHERE r.is_direct = 0
           ORDER BY r.created_at DESC
           LIMIT 30`,
          [viewerId, cleanTargetId]
        ),
    isOwnProfile
      ? Promise.resolve([])
      : exec.all<{
          id: string;
          name: string;
          member_count: number | string;
          already_member: number | string;
        }>(
          `SELECT r.id, r.name,
                  (SELECT COUNT(*) FROM room_members rm_cnt WHERE rm_cnt.room_id = r.id) AS member_count,
                  EXISTS(
                    SELECT 1 FROM room_members rm_t WHERE rm_t.room_id = r.id AND rm_t.user_id = ?
                  ) AS already_member
           FROM rooms r
           WHERE r.created_by = ? AND r.is_direct = 0
           ORDER BY r.created_at DESC
           LIMIT 30`,
          [cleanTargetId, viewerId]
        ),
  ]);

  const mutualGroups: MutualGroupSummary[] = mutualGroupRows.map((row) => ({
    id: String(row.id),
    name: String(row.name || 'Chat room'),
    memberCount: Number(row.member_count || 0),
    isBroadcast: Boolean(row.is_broadcast),
    expiresAt: row.expires_at ? Number(row.expires_at) : undefined,
  }));

  const eligibleAddGroups: EligibleAddGroupSummary[] = viewerOwnedGroups.map((row) => ({
    id: String(row.id),
    name: String(row.name || 'Group'),
    memberCount: Number(row.member_count || 0),
    alreadyMember: Boolean(Number(row.already_member)),
  }));

  const premiumExpiresAt = Number(userRow.premium_expires_at || 0);
  return {
    id: String(userRow.id),
    name: String(userRow.name),
    username: userRow.username || undefined,
    avatarUrl: userRow.avatar_url || undefined,
    bio: userRow.bio || undefined,
    location: userRow.location || undefined,
    vibe: userRow.vibe || undefined,
    isAnonymous: Boolean(userRow.is_anonymous),
    isOwnProfile,
    lastSeen: userRow.last_seen ? Number(userRow.last_seen) : undefined,
    createdAt: userRow.created_at ? Number(userRow.created_at) : undefined,
    isVerified: premiumExpiresAt > Date.now(),
    premiumExpiresAt: premiumExpiresAt > 0 ? premiumExpiresAt : undefined,
    ...(isOwnProfile
      ? {
          email: userRow.email || undefined,
          phone: userRow.phone || undefined,
          e2eePublicKey: userRow.e2ee_public_key || undefined,
          e2eeKeyFingerprint: userRow.e2ee_key_fingerprint || undefined,
          e2eeKeyUpdatedAt: userRow.e2ee_key_updated_at
            ? Number(userRow.e2ee_key_updated_at)
            : undefined,
          hasE2eeBackup: Boolean(userRow.e2ee_key_backup),
        }
      : {}),
    isBlockedByMe: blockStatus.aBlockedB,
    hasBlockedMe: blockStatus.bBlockedA,
    isCloseFriend: Boolean(closeFriendRow),
    directRoomId: directRoomRow?.id ? String(directRoomRow.id) : undefined,
    directRoomMuted: Boolean(directRoomRow?.is_muted),
    directRoomPinned: Boolean(directRoomRow?.is_pinned),
    directRoomTheme:
      directRoomRow?.theme && VALID_THEMES.has(directRoomRow.theme)
        ? (directRoomRow.theme as ThemeType)
        : undefined,
    directRoomAccentColor: directRoomRow?.accent_color || undefined,
    directRoomWallpaper: directRoomRow?.wallpaper || undefined,
    directRoomSharedTheme:
      directRoomRow?.shared_theme && VALID_THEMES.has(directRoomRow.shared_theme)
        ? (directRoomRow.shared_theme as ThemeType)
        : undefined,
    directRoomSharedAccentColor: directRoomRow?.shared_accent_color || undefined,
    directRoomSharedWallpaper: directRoomRow?.shared_wallpaper || undefined,
    directRoomSharedBy: directRoomRow?.shared_theme_by || undefined,
    mutualGroups,
    eligibleAddGroups,
  };
}



export const PASSWORD_RESET_OTP_TTL_MS = 10 * 60 * 1000;
export const PASSWORD_RESET_OTP_COOLDOWN_MS = 45 * 1000;
const PASSWORD_RESET_OTP_MAX_ATTEMPTS = 5;

function normalizeEmailInput(raw: string): { display: string; lower: string } | null {
  const clean = typeof raw === 'string' ? raw.trim().slice(0, 120) : '';
  if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return null;
  return { display: clean, lower: clean.toLowerCase() };
}

function hashPasswordResetOtp(emailLower: string, otp: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto.createHmac('sha256', salt).update(`${emailLower}:${otp}`).digest('hex');
  return `${salt}:${digest}`;
}

function verifyPasswordResetOtpHash(emailLower: string, otp: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const computedHex = crypto.createHmac('sha256', salt).update(`${emailLower}:${otp}`).digest('hex');
    const a = Buffer.from(computedHex, 'hex');
    const b = Buffer.from(expectedHex, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export async function createPasswordResetOtp(email: string): Promise<
  | { ok: false; code: 'INVALID_EMAIL' | 'COOLDOWN'; error: string; retryAfterSec?: number }
  | { ok: true; dispatched: false }
  | {
      ok: true;
      dispatched: true;
      otpId: string;
      otp: string;
      userId: string;
      recipientName: string;
      username: string;
      email: string;
      expiresInMinutes: number;
    }
> {
  const normalized = normalizeEmailInput(email);
  if (!normalized) {
    return { ok: false, code: 'INVALID_EMAIL', error: 'Please enter a valid email address.' };
  }

  return withTransaction(async (exec) => {
    const userRow = await exec.get<{
      id: string;
      name: string;
      username: string;
      email: string;
      password_hash: string;
    }>(
      `SELECT id, name, username, email, password_hash
       FROM users
       WHERE LOWER(TRIM(email)) = ? AND is_anonymous = 0
       ORDER BY updated_at DESC
       LIMIT 1`,
      [normalized.lower]
    );

    if (!userRow || !userRow.password_hash) {
      return { ok: true, dispatched: false };
    }

    const now = Date.now();
    const recentRow = await exec.get<{ created_at: number | string }>(
      `SELECT created_at
       FROM password_reset_otps
       WHERE user_id = ? AND used_at IS NULL AND expires_at > ?
       ORDER BY created_at DESC
       LIMIT 1`,
      [userRow.id, now]
    );

    if (recentRow) {
      const elapsedMs = now - Number(recentRow.created_at || 0);
      if (elapsedMs >= 0 && elapsedMs < PASSWORD_RESET_OTP_COOLDOWN_MS) {
        const retryAfterSec = Math.max(
          1,
          Math.ceil((PASSWORD_RESET_OTP_COOLDOWN_MS - elapsedMs) / 1000)
        );
        return {
          ok: false,
          code: 'COOLDOWN',
          retryAfterSec,
          error: `Please wait ${retryAfterSec}s before requesting another verification code.`,
        };
      }
    }

    // Invalidate any prior unused reset OTPs for this account
    await exec.run(
      'UPDATE password_reset_otps SET used_at = ? WHERE user_id = ? AND used_at IS NULL',
      [now, userRow.id]
    );

    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpId = crypto.randomUUID();
    const otpHash = hashPasswordResetOtp(normalized.lower, otp);
    const expiresAt = now + PASSWORD_RESET_OTP_TTL_MS;

    await exec.run(
      `INSERT INTO password_reset_otps (
         id, user_id, email_lower, otp_hash, attempts, max_attempts, expires_at, used_at, created_at
       ) VALUES (?, ?, ?, ?, 0, ?, ?, NULL, ?)`,
      [
        otpId,
        userRow.id,
        normalized.lower,
        otpHash,
        PASSWORD_RESET_OTP_MAX_ATTEMPTS,
        expiresAt,
        now,
      ]
    );

    const cleanUsername = String(userRow.username || '').trim();
    const cleanName = String(userRow.name || cleanUsername || 'there').trim();

    return {
      ok: true,
      dispatched: true,
      otpId,
      otp,
      userId: String(userRow.id),
      recipientName: cleanName || 'there',
      username: cleanUsername || cleanName || 'there',
      email: String(userRow.email || normalized.display),
      expiresInMinutes: Math.round(PASSWORD_RESET_OTP_TTL_MS / 60000),
    };
  });
}

export async function revokePasswordResetOtpById(otpId: string): Promise<void> {
  if (!otpId) return;
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run('DELETE FROM password_reset_otps WHERE id = ?', [otpId]);
}

export async function verifyPasswordResetOtp(
  email: string,
  otpInput: string
): Promise<
  | { ok: true }
  | {
      ok: false;
      code: 'INVALID_EMAIL' | 'INVALID_OTP' | 'EXPIRED' | 'TOO_MANY_ATTEMPTS';
      error: string;
    }
> {
  const normalized = normalizeEmailInput(email);
  if (!normalized) {
    return { ok: false, code: 'INVALID_EMAIL', error: 'Please enter a valid email address.' };
  }
  const otp = typeof otpInput === 'string' ? otpInput.replace(/\s+/g, '') : '';
  if (!/^\d{6}$/.test(otp)) {
    return { ok: false, code: 'INVALID_OTP', error: 'Enter the 6-digit verification code from your email.' };
  }

  return withTransaction(async (exec) => {
    const row = await exec.get<{
      id: string;
      otp_hash: string;
      attempts: number | string;
      max_attempts: number | string;
      expires_at: number | string;
    }>(
      `SELECT id, otp_hash, attempts, max_attempts, expires_at
       FROM password_reset_otps
       WHERE email_lower = ? AND used_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`,
      [normalized.lower]
    );

    if (!row) {
      return {
        ok: false,
        code: 'INVALID_OTP',
        error: 'Verification code is invalid or has expired. Request a new code.',
      };
    }

    const now = Date.now();
    if (Number(row.expires_at) <= now) {
      await exec.run('UPDATE password_reset_otps SET used_at = ? WHERE id = ?', [now, row.id]);
      return {
        ok: false,
        code: 'EXPIRED',
        error: 'This verification code has expired. Request a new one.',
      };
    }

    const attempts = Number(row.attempts || 0);
    const maxAttempts = Number(row.max_attempts || PASSWORD_RESET_OTP_MAX_ATTEMPTS);
    if (attempts >= maxAttempts) {
      await exec.run('UPDATE password_reset_otps SET used_at = ? WHERE id = ?', [now, row.id]);
      return {
        ok: false,
        code: 'TOO_MANY_ATTEMPTS',
        error: 'Too many failed attempts. Please request a new verification code.',
      };
    }

    if (!verifyPasswordResetOtpHash(normalized.lower, otp, String(row.otp_hash))) {
      const nextAttempts = attempts + 1;
      await exec.run(
        `UPDATE password_reset_otps
         SET attempts = ?, used_at = CASE WHEN ? >= ? THEN ? ELSE used_at END
         WHERE id = ?`,
        [nextAttempts, nextAttempts, maxAttempts, now, row.id]
      );
      const remaining = Math.max(0, maxAttempts - nextAttempts);
      if (remaining === 0) {
        return {
          ok: false,
          code: 'TOO_MANY_ATTEMPTS',
          error: 'Too many failed attempts. Please request a new verification code.',
        };
      }
      return {
        ok: false,
        code: 'INVALID_OTP',
        error: `Incorrect verification code (${remaining} attempt${remaining === 1 ? '' : 's'} left).`,
      };
    }

    return { ok: true };
  });
}

export async function resetPasswordWithOtp(
  email: string,
  otpInput: string,
  newPassword: string
): Promise<
  | { ok: true; record: UserRecord; token: string }
  | {
      ok: false;
      code: 'INVALID_EMAIL' | 'WEAK_PASSWORD' | 'INVALID_OTP' | 'EXPIRED' | 'TOO_MANY_ATTEMPTS' | 'NOT_FOUND';
      error: string;
    }
> {
  const normalized = normalizeEmailInput(email);
  if (!normalized) {
    return { ok: false, code: 'INVALID_EMAIL', error: 'Please enter a valid email address.' };
  }
  const otp = typeof otpInput === 'string' ? otpInput.replace(/\s+/g, '') : '';
  if (!/^\d{6}$/.test(otp)) {
    return { ok: false, code: 'INVALID_OTP', error: 'Enter the 6-digit verification code from your email.' };
  }
  const password = typeof newPassword === 'string' ? newPassword : '';
  if (password.length < 6 || password.length > 128) {
    return {
      ok: false,
      code: 'WEAK_PASSWORD',
      error: 'New password must be between 6 and 128 characters.',
    };
  }

  return withTransaction(async (exec) => {
    const row = await exec.get<{
      id: string;
      user_id: string;
      otp_hash: string;
      attempts: number | string;
      max_attempts: number | string;
      expires_at: number | string;
    }>(
      `SELECT id, user_id, otp_hash, attempts, max_attempts, expires_at
       FROM password_reset_otps
       WHERE email_lower = ? AND used_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`,
      [normalized.lower]
    );

    if (!row) {
      return {
        ok: false,
        code: 'INVALID_OTP',
        error: 'Verification code is invalid or has expired. Request a new code.',
      };
    }

    const now = Date.now();
    if (Number(row.expires_at) <= now) {
      await exec.run('UPDATE password_reset_otps SET used_at = ? WHERE id = ?', [now, row.id]);
      return {
        ok: false,
        code: 'EXPIRED',
        error: 'This verification code has expired. Request a new one.',
      };
    }

    const attempts = Number(row.attempts || 0);
    const maxAttempts = Number(row.max_attempts || PASSWORD_RESET_OTP_MAX_ATTEMPTS);
    if (attempts >= maxAttempts) {
      await exec.run('UPDATE password_reset_otps SET used_at = ? WHERE id = ?', [now, row.id]);
      return {
        ok: false,
        code: 'TOO_MANY_ATTEMPTS',
        error: 'Too many failed attempts. Please request a new verification code.',
      };
    }

    if (!verifyPasswordResetOtpHash(normalized.lower, otp, String(row.otp_hash))) {
      const nextAttempts = attempts + 1;
      await exec.run(
        `UPDATE password_reset_otps
         SET attempts = ?, used_at = CASE WHEN ? >= ? THEN ? ELSE used_at END
         WHERE id = ?`,
        [nextAttempts, nextAttempts, maxAttempts, now, row.id]
      );
      const remaining = Math.max(0, maxAttempts - nextAttempts);
      if (remaining === 0) {
        return {
          ok: false,
          code: 'TOO_MANY_ATTEMPTS',
          error: 'Too many failed attempts. Please request a new verification code.',
        };
      }
      return {
        ok: false,
        code: 'INVALID_OTP',
        error: `Incorrect verification code (${remaining} attempt${remaining === 1 ? '' : 's'} left).`,
      };
    }

    const userRow = await exec.get('SELECT * FROM users WHERE id = ? AND is_anonymous = 0', [row.user_id]);
    if (!userRow) {
      await exec.run('UPDATE password_reset_otps SET used_at = ? WHERE id = ?', [now, row.id]);
      return { ok: false, code: 'NOT_FOUND', error: 'Account not found.' };
    }

    const nextHash = hashPassword(password);
    await exec.run(
      'UPDATE users SET password_hash = ?, token_hash = NULL, updated_at = ? WHERE id = ?',
      [nextHash, now, row.user_id]
    );
    await exec.run(
      'UPDATE password_reset_otps SET used_at = ? WHERE user_id = ? AND used_at IS NULL',
      [now, row.user_id]
    );
    // Revoke existing sessions on password reset and issue a fresh session
    await exec.run('DELETE FROM user_sessions WHERE user_id = ?', [row.user_id]);
    const token = await issueSessionToken(exec, row.user_id);
    const updatedUser = await exec.get('SELECT * FROM users WHERE id = ?', [row.user_id]);
    return { ok: true, record: mapUserRow(updatedUser), token };
  });
}

export async function purgeExpiredPasswordResetOtps(): Promise<number> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const res = await exec.run(
    'DELETE FROM password_reset_otps WHERE expires_at <= ? OR (used_at IS NOT NULL AND used_at <= ?)',
    [now, now - 24 * 60 * 60 * 1000]
  );
  return res.changes || 0;
}

// ==========================================
// User Wallets & Paystack Tipping Ledger
// ==========================================

export interface StoredPaystackTransaction {
  id: string;
  reference: string;
  kind: 'TIP' | 'TOPUP' | 'PURCHASE';
  provider: 'PAYSTACK' | 'WALLET';
  senderId: string;
  recipientId: string;
  roomId?: string;
  itemType?: MonetizationItemType;
  itemId?: string;
  amountKobo: number;
  currency: string;
  note: string;
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  channel: string;
  creditedAt?: number;
  createdAt: number;
  updatedAt: number;
}

function mapWalletRow(row: any, paystackConfigured: boolean): WalletSummary {
  const balanceKobo = Number(row?.balance_kobo || 0);
  const pendingKobo = Number(row?.pending_kobo || 0);
  const totalReceivedKobo = Number(row?.total_received_kobo || 0);
  const totalSentKobo = Number(row?.total_sent_kobo || 0);
  const totalWithdrawnKobo = Number(row?.total_withdrawn_kobo || 0);
  const method =
    row?.payout_method === 'MPESA' || row?.payout_method === 'BANK'
      ? (row.payout_method as WalletPayoutMethod)
      : '';

  return {
    userId: String(row.user_id),
    currency: String(row.currency || 'KES'),
    balanceKobo,
    balanceKes: Math.round(balanceKobo) / 100,
    pendingKobo,
    pendingKes: Math.round(pendingKobo) / 100,
    totalReceivedKobo,
    totalReceivedKes: Math.round(totalReceivedKobo) / 100,
    totalSentKobo,
    totalSentKes: Math.round(totalSentKobo) / 100,
    totalWithdrawnKobo,
    totalWithdrawnKes: Math.round(totalWithdrawnKobo) / 100,
    payoutSettings: {
      method,
      accountName: String(row?.payout_account_name || ''),
      accountNumber: String(row?.payout_account_number || ''),
      bankCode: String(row?.payout_bank_code || ''),
    },
    paystackConfigured,
    updatedAt: Number(row?.updated_at || Date.now()),
  };
}

function mapWalletLedgerRow(row: any): WalletTransactionItem {
  const amountKobo = Number(row.amount_kobo || 0);
  const balanceAfterKobo = Number(row.balance_after_kobo || 0);
  return {
    id: String(row.id),
    txType: String(row.tx_type) as WalletLedgerType,
    direction: row.direction === 'CREDIT' ? 'CREDIT' : 'DEBIT',
    source: row.source === 'PAYSTACK' ? 'PAYSTACK' : 'WALLET',
    amountKobo,
    amountKes: Math.round(amountKobo) / 100,
    balanceAfterKobo,
    balanceAfterKes: Math.round(balanceAfterKobo) / 100,
    currency: String(row.currency || 'KES'),
    counterpartyId: row.counterparty_id ? String(row.counterparty_id) : undefined,
    counterpartyName: row.counterparty_name ? String(row.counterparty_name) : undefined,
    counterpartyUsername: row.counterparty_username ? String(row.counterparty_username) : undefined,
    reference: String(row.reference),
    description: String(row.description || ''),
    status:
      row.status === 'PENDING'
        ? 'PENDING'
        : row.status === 'FAILED'
          ? 'FAILED'
          : 'COMPLETED',
    createdAt: Number(row.created_at || 0),
  };
}

function mapTipTransactionRow(row: any): StoredPaystackTransaction {
  const kind =
    row.kind === 'TOPUP' ? 'TOPUP' : row.kind === 'PURCHASE' ? 'PURCHASE' : 'TIP';
  const rawItemType = String(row.item_type || '');
  const itemType =
    rawItemType === 'VERIFIED_BADGE' ||
    rawItemType === 'VIDEO_THEME' ||
    rawItemType === 'BUBBLE_STYLE' ||
    rawItemType === 'ROOM_BOOST'
      ? (rawItemType as MonetizationItemType)
      : undefined;
  return {
    id: String(row.id),
    reference: String(row.reference),
    kind,
    provider: row.provider === 'WALLET' ? 'WALLET' : 'PAYSTACK',
    senderId: String(row.sender_id),
    recipientId: String(row.recipient_id),
    roomId: row.room_id ? String(row.room_id) : undefined,
    itemType,
    itemId: row.item_id ? String(row.item_id) : undefined,
    amountKobo: Number(row.amount_kobo || 0),
    currency: String(row.currency || 'KES'),
    note: String(row.note || ''),
    status:
      row.status === 'SUCCESS'
        ? 'SUCCESS'
        : row.status === 'FAILED'
          ? 'FAILED'
          : 'PENDING',
    channel: String(row.channel || ''),
    creditedAt: row.credited_at ? Number(row.credited_at) : undefined,
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

async function ensureWalletInExec(exec: SqlExecutor, userId: string, now = Date.now()): Promise<any> {
  await exec.run(
    `INSERT INTO user_wallets (
       user_id, currency, balance_kobo, pending_kobo,
       total_received_kobo, total_sent_kobo, total_withdrawn_kobo,
       created_at, updated_at
     ) VALUES (?, 'KES', 0, 0, 0, 0, 0, ?, ?)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId, now, now]
  );
  return exec.get('SELECT * FROM user_wallets WHERE user_id = ?', [userId]);
}

export async function getUserWallet(
  userId: string,
  paystackConfigured: boolean
): Promise<WalletSummary> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await ensureWalletInExec(exec, userId);
  return mapWalletRow(row, paystackConfigured);
}

export async function listWalletTransactions(
  userId: string,
  limit = 40
): Promise<WalletTransactionItem[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const safeLimit = Math.max(1, Math.min(100, Math.round(limit)));
  const rows = await exec.all(
    `SELECT * FROM wallet_ledger
     WHERE user_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [userId, safeLimit]
  );
  return rows.map(mapWalletLedgerRow);
}

export async function updateWalletPayoutSettings(
  userId: string,
  input: {
    method: WalletPayoutMethod;
    accountName: string;
    accountNumber: string;
    bankCode: string;
    paystackRecipientCode?: string;
  },
  paystackConfigured: boolean
): Promise<WalletSummary> {
  return withTransaction(async (exec) => {
    const now = Date.now();
    await ensureWalletInExec(exec, userId, now);
    await exec.run(
      `UPDATE user_wallets
       SET payout_method = ?,
           payout_account_name = ?,
           payout_account_number = ?,
           payout_bank_code = ?,
           paystack_recipient_code = ?,
           updated_at = ?
       WHERE user_id = ?`,
      [
        input.method,
        input.accountName,
        input.accountNumber,
        input.bankCode,
        input.paystackRecipientCode ?? '',
        now,
        userId,
      ]
    );
    const updated = await exec.get('SELECT * FROM user_wallets WHERE user_id = ?', [userId]);
    return mapWalletRow(updated, paystackConfigured);
  });
}

export async function getWalletPayoutRow(userId: string): Promise<{
  wallet: any;
  recipientCode: string;
}> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await ensureWalletInExec(exec, userId);
  return {
    wallet: row,
    recipientCode: String(row?.paystack_recipient_code || ''),
  };
}

export async function createPendingPaystackPayment(input: {
  reference: string;
  kind: 'TIP' | 'TOPUP' | 'PURCHASE';
  senderId: string;
  recipientId: string;
  roomId?: string;
  itemType?: MonetizationItemType;
  itemId?: string;
  amountKobo: number;
  currency?: string;
  note?: string;
  accessCode?: string;
  authorizationUrl?: string;
}): Promise<StoredPaystackTransaction> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const id = crypto.randomUUID();
  const currency = (input.currency || 'KES').toUpperCase();

  await ensureWalletInExec(exec, input.recipientId, now);
  if (input.senderId !== input.recipientId) {
    await ensureWalletInExec(exec, input.senderId, now);
  }

  await exec.run(
    `INSERT INTO tip_transactions (
       id, reference, kind, provider, sender_id, recipient_id, room_id,
       item_type, item_id,
       amount_kobo, currency, note, status, channel,
       paystack_access_code, paystack_authorization_url,
       credited_at, created_at, updated_at
     ) VALUES (?, ?, ?, 'PAYSTACK', ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', '', ?, ?, NULL, ?, ?)`,
    [
      id,
      input.reference,
      input.kind,
      input.senderId,
      input.recipientId,
      input.roomId || null,
      input.itemType || '',
      input.itemId || '',
      Math.round(input.amountKobo),
      currency,
      input.note || '',
      input.accessCode || '',
      input.authorizationUrl || '',
      now,
      now,
    ]
  );

  const row = await exec.get('SELECT * FROM tip_transactions WHERE id = ?', [id]);
  return mapTipTransactionRow(row);
}

export async function getPaystackPaymentByReference(
  reference: string
): Promise<StoredPaystackTransaction | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get('SELECT * FROM tip_transactions WHERE reference = ?', [reference]);
  return row ? mapTipTransactionRow(row) : null;
}

export async function markPaystackPaymentFailed(reference: string): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run(
    `UPDATE tip_transactions
     SET status = 'FAILED', updated_at = ?
     WHERE reference = ? AND credited_at IS NULL AND status = 'PENDING'`,
    [Date.now(), reference]
  );
}

async function grantMonetizationEntitlementInExec(
  exec: SqlExecutor,
  input: {
    userId: string;
    itemType: MonetizationItemType;
    itemId: string;
    amountKobo: number;
    reference: string;
    source: 'PAYSTACK' | 'WALLET';
    channel?: string;
    roomId?: string;
    now: number;
    description: string;
  }
): Promise<{ updatedUser?: User; updatedRoom?: Room }> {
  const { userId, itemType, itemId, amountKobo, reference, source, channel, roomId, now, description } = input;

  if (amountKobo > 0) {
    await exec.run(
      `INSERT INTO platform_revenue (
         id, reference, user_id, item_type, item_id, amount_kobo, currency,
         source, channel, description, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'KES', ?, ?, ?, ?)
       ON CONFLICT (reference) DO NOTHING`,
      [
        crypto.randomUUID(),
        reference,
        userId,
        itemType,
        itemId,
        Math.round(amountKobo),
        source,
        channel || '',
        description,
        now,
      ]
    );
  }

  let updatedUser: User | undefined;
  let updatedRoom: Room | undefined;

  if (itemType === 'VERIFIED_BADGE') {
    const uRow = await exec.get<{ premium_expires_at: number | string | null }>(
      'SELECT premium_expires_at FROM users WHERE id = ?',
      [userId]
    );
    const currentExpiry = Number(uRow?.premium_expires_at || 0);
    const baseTime = Math.max(now, currentExpiry);
    const nextExpiry = baseTime + MONETIZATION_PRICING.VERIFIED_BADGE_DAYS * 24 * 60 * 60 * 1000;
    await exec.run(
      'UPDATE users SET premium_expires_at = ?, updated_at = ? WHERE id = ?',
      [nextExpiry, now, userId]
    );
    const refreshedUser = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
    if (refreshedUser) {
      updatedUser = mapUserRow(refreshedUser).user;
    }
  } else if (itemType === 'VIDEO_THEME') {
    await exec.run(
      `INSERT INTO user_unlocked_themes (user_id, theme_id, unlocked_via, reference, unlocked_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, theme_id) DO NOTHING`,
      [userId, itemId, source, reference, now]
    );
    const refreshedUser = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
    if (refreshedUser) {
      updatedUser = mapUserRow(refreshedUser).user;
    }
  } else if (itemType === 'BUBBLE_STYLE') {
    await exec.run(
      `INSERT INTO user_unlocked_bubbles (user_id, bubble_id, unlocked_via, reference, unlocked_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, bubble_id) DO NOTHING`,
      [userId, itemId, source, reference, now]
    );
    await exec.run(
      'UPDATE users SET bubble_style = ?, updated_at = ? WHERE id = ?',
      [itemId, now, userId]
    );
    const refreshedUser = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
    if (refreshedUser) {
      updatedUser = mapUserRow(refreshedUser).user;
    }
  } else if (itemType === 'ROOM_BOOST' && roomId) {
    const cleanRoomId = roomId.trim().toUpperCase();
    const roomRow = await exec.get<{ expires_at: number | string | null; created_at: number | string | null }>(
      'SELECT expires_at, created_at FROM rooms WHERE id = ?',
      [cleanRoomId]
    );
    if (roomRow) {
      const currentRoomExpiry = Number(
        roomRow.expires_at || Number(roomRow.created_at || now) + 48 * 60 * 60 * 1000
      );
      const baseTime = Math.max(now, currentRoomExpiry);
      const nextRoomExpiry = baseTime + MONETIZATION_PRICING.ROOM_BOOST_DAYS * 24 * 60 * 60 * 1000;
      await exec.run('UPDATE rooms SET expires_at = ? WHERE id = ?', [nextRoomExpiry, cleanRoomId]);
      await exec.run(
        `UPDATE messages
         SET expires_at = ?
         WHERE room_id = ? AND expires_at IS NOT NULL AND expires_at > ? AND expires_at < ?`,
        [nextRoomExpiry, cleanRoomId, now, nextRoomExpiry]
      );
      const updatedRoomRow = await exec.get(
        `SELECT r.*, u.name AS creator_name,
                (SELECT COUNT(*) FROM room_members rm WHERE rm.room_id = r.id) AS member_count,
                up.is_pinned AS pref_is_pinned,
                up.is_muted AS pref_is_muted,
                up.theme AS pref_theme,
                up.accent_color AS pref_accent_color,
                up.wallpaper AS pref_wallpaper
         FROM rooms r
         LEFT JOIN users u ON u.id = r.created_by
         LEFT JOIN user_room_prefs up ON up.room_id = r.id AND up.user_id = ?
         WHERE r.id = ?`,
        [userId, cleanRoomId]
      );
      if (updatedRoomRow) {
        updatedRoom = { ...mapRoomRow(updatedRoomRow), expiresAt: nextRoomExpiry };
      }
    }
  }

  return { updatedUser, updatedRoom };
}

export async function completePaystackPayment(input: {
  reference: string;
  verifiedAmountKobo: number;
  verifiedCurrency: string;
  channel?: string;
  paystackConfigured: boolean;
}): Promise<
  | {
      ok: true;
      alreadyCredited: boolean;
      transaction: StoredPaystackTransaction;
      recipientWallet: WalletSummary;
      senderWallet?: WalletSummary;
      senderSummary?: { id: string; name: string; username?: string };
      recipientSummary?: { id: string; name: string; username?: string };
      updatedUser?: User;
      updatedRoom?: Room;
    }
  | { ok: false; code: 'NOT_FOUND' | 'AMOUNT_MISMATCH' | 'CURRENCY_MISMATCH'; error: string }
> {
  return withTransaction(async (exec) => {
    const existingRow = await exec.get('SELECT * FROM tip_transactions WHERE reference = ?', [
      input.reference,
    ]);
    if (!existingRow) {
      return { ok: false, code: 'NOT_FOUND', error: 'Payment reference not found.' };
    }
    const tx = mapTipTransactionRow(existingRow);

    if (tx.creditedAt) {
      const recipientWalletRow = await ensureWalletInExec(exec, tx.recipientId);
      const senderWalletRow =
        tx.senderId !== tx.recipientId ? await ensureWalletInExec(exec, tx.senderId) : undefined;
      return {
        ok: true,
        alreadyCredited: true,
        transaction: tx,
        recipientWallet: mapWalletRow(recipientWalletRow, input.paystackConfigured),
        senderWallet: senderWalletRow
          ? mapWalletRow(senderWalletRow, input.paystackConfigured)
          : undefined,
      };
    }

    if (input.verifiedCurrency.toUpperCase() !== tx.currency.toUpperCase()) {
      return {
        ok: false,
        code: 'CURRENCY_MISMATCH',
        error: `Currency mismatch (expected ${tx.currency}, got ${input.verifiedCurrency}).`,
      };
    }
    if (Math.round(input.verifiedAmountKobo) < tx.amountKobo) {
      return {
        ok: false,
        code: 'AMOUNT_MISMATCH',
        error: 'Verified Paystack amount is less than the initialized amount.',
      };
    }

    const now = Date.now();
    // Atomic idempotency guard: only credit if credited_at is still NULL
    const claim = await exec.run(
      `UPDATE tip_transactions
       SET status = 'SUCCESS',
           channel = ?,
           credited_at = ?,
           updated_at = ?
       WHERE id = ? AND credited_at IS NULL`,
      [input.channel || '', now, now, tx.id]
    );
    if (claim.changes === 0) {
      const refreshedRow = await exec.get('SELECT * FROM tip_transactions WHERE id = ?', [tx.id]);
      const recipientWalletRow = await ensureWalletInExec(exec, tx.recipientId, now);
      return {
        ok: true,
        alreadyCredited: true,
        transaction: mapTipTransactionRow(refreshedRow),
        recipientWallet: mapWalletRow(recipientWalletRow, input.paystackConfigured),
      };
    }

    await ensureWalletInExec(exec, tx.recipientId, now);
    if (tx.kind === 'PURCHASE') {
      const itemType: MonetizationItemType = tx.itemType || 'VERIFIED_BADGE';
      const itemId = tx.itemId || (itemType === 'VERIFIED_BADGE' ? 'verified_30d' : '');
      const desc = tx.note || `ChezaDM ${itemType}`;
      const granted = await grantMonetizationEntitlementInExec(exec, {
        userId: tx.senderId,
        itemType,
        itemId,
        amountKobo: tx.amountKobo,
        reference: tx.reference,
        source: 'PAYSTACK',
        channel: input.channel || '',
        roomId: tx.roomId,
        now,
        description: desc,
      });

      const walletRow = await ensureWalletInExec(exec, tx.senderId, now);
      await exec.run(
        `INSERT INTO wallet_ledger (
           id, user_id, tx_type, direction, source, amount_kobo, balance_after_kobo,
           currency, counterparty_id, counterparty_name, counterparty_username,
           reference, description, status, created_at
         ) VALUES (?, ?, 'PURCHASE', 'DEBIT', 'PAYSTACK', ?, ?, ?, NULL, 'ChezaDM Store', '', ?, ?, 'COMPLETED', ?)`,
        [
          crypto.randomUUID(),
          tx.senderId,
          tx.amountKobo,
          Number(walletRow.balance_kobo || 0),
          tx.currency,
          tx.reference,
          desc,
          now,
        ]
      );

      const updatedTxRow = await exec.get('SELECT * FROM tip_transactions WHERE id = ?', [tx.id]);
      const mappedWallet = mapWalletRow(walletRow, input.paystackConfigured);
      return {
        ok: true,
        alreadyCredited: false,
        transaction: mapTipTransactionRow(updatedTxRow),
        recipientWallet: mappedWallet,
        senderWallet: mappedWallet,
        updatedUser: granted.updatedUser,
        updatedRoom: granted.updatedRoom,
      };
    }

    if (tx.kind === 'TOPUP') {
      await exec.run(
        `UPDATE user_wallets
         SET balance_kobo = balance_kobo + ?,
             updated_at = ?
         WHERE user_id = ?`,
        [tx.amountKobo, now, tx.recipientId]
      );
      const updatedWalletRow = await exec.get('SELECT * FROM user_wallets WHERE user_id = ?', [
        tx.recipientId,
      ]);
      const newBalanceKobo = Number(updatedWalletRow.balance_kobo || 0);
      await exec.run(
        `INSERT INTO wallet_ledger (
           id, user_id, tx_type, direction, source, amount_kobo, balance_after_kobo,
           currency, counterparty_id, counterparty_name, counterparty_username,
           reference, description, status, created_at
         ) VALUES (?, ?, 'TOPUP', 'CREDIT', 'PAYSTACK', ?, ?, ?, NULL, 'Paystack Checkout', '', ?, ?, 'COMPLETED', ?)`,
        [
          crypto.randomUUID(),
          tx.recipientId,
          tx.amountKobo,
          newBalanceKobo,
          tx.currency,
          tx.reference,
          input.channel ? `Wallet top-up via Paystack (${input.channel})` : 'Wallet top-up via Paystack',
          now,
        ]
      );
      const updatedTxRow = await exec.get('SELECT * FROM tip_transactions WHERE id = ?', [tx.id]);
      return {
        ok: true,
        alreadyCredited: false,
        transaction: mapTipTransactionRow(updatedTxRow),
        recipientWallet: mapWalletRow(updatedWalletRow, input.paystackConfigured),
      };
    }

    // TIP flow: credit recipient wallet and log both sides
    await ensureWalletInExec(exec, tx.senderId, now);
    const senderUser = await exec.get('SELECT id, name, username FROM users WHERE id = ?', [tx.senderId]);
    const recipientUser = await exec.get('SELECT id, name, username FROM users WHERE id = ?', [
      tx.recipientId,
    ]);

    await exec.run(
      `UPDATE user_wallets
       SET balance_kobo = balance_kobo + ?,
           total_received_kobo = total_received_kobo + ?,
           updated_at = ?
       WHERE user_id = ?`,
      [tx.amountKobo, tx.amountKobo, now, tx.recipientId]
    );
    await exec.run(
      `UPDATE user_wallets
       SET total_sent_kobo = total_sent_kobo + ?,
           updated_at = ?
       WHERE user_id = ?`,
      [tx.amountKobo, now, tx.senderId]
    );

    const recipientWalletRow = await exec.get('SELECT * FROM user_wallets WHERE user_id = ?', [
      tx.recipientId,
    ]);
    const senderWalletRow = await exec.get('SELECT * FROM user_wallets WHERE user_id = ?', [
      tx.senderId,
    ]);

    const recipientNewBalance = Number(recipientWalletRow.balance_kobo || 0);
    const senderCurrentBalance = Number(senderWalletRow.balance_kobo || 0);

    await exec.run(
      `INSERT INTO wallet_ledger (
         id, user_id, tx_type, direction, source, amount_kobo, balance_after_kobo,
         currency, counterparty_id, counterparty_name, counterparty_username,
         reference, description, status, created_at
       ) VALUES (?, ?, 'TIP_RECEIVED', 'CREDIT', 'PAYSTACK', ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?)`,
      [
        crypto.randomUUID(),
        tx.recipientId,
        tx.amountKobo,
        recipientNewBalance,
        tx.currency,
        tx.senderId,
        String(senderUser?.name || 'ChezaDM User'),
        String(senderUser?.username || ''),
        tx.reference,
        tx.note ? `Paystack tip: ${tx.note}` : 'Paystack tip received',
        now,
      ]
    );

    await exec.run(
      `INSERT INTO wallet_ledger (
         id, user_id, tx_type, direction, source, amount_kobo, balance_after_kobo,
         currency, counterparty_id, counterparty_name, counterparty_username,
         reference, description, status, created_at
       ) VALUES (?, ?, 'TIP_SENT', 'DEBIT', 'PAYSTACK', ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?)`,
      [
        crypto.randomUUID(),
        tx.senderId,
        tx.amountKobo,
        senderCurrentBalance,
        tx.currency,
        tx.recipientId,
        String(recipientUser?.name || 'ChezaDM User'),
        String(recipientUser?.username || ''),
        tx.reference,
        tx.note ? `Paystack tip: ${tx.note}` : 'Paystack tip sent',
        now,
      ]
    );

    const updatedTxRow = await exec.get('SELECT * FROM tip_transactions WHERE id = ?', [tx.id]);
    return {
      ok: true,
      alreadyCredited: false,
      transaction: mapTipTransactionRow(updatedTxRow),
      recipientWallet: mapWalletRow(recipientWalletRow, input.paystackConfigured),
      senderWallet: mapWalletRow(senderWalletRow, input.paystackConfigured),
      senderSummary: senderUser
        ? {
            id: String(senderUser.id),
            name: String(senderUser.name),
            username: senderUser.username ? String(senderUser.username) : undefined,
          }
        : undefined,
      recipientSummary: recipientUser
        ? {
            id: String(recipientUser.id),
            name: String(recipientUser.name),
            username: recipientUser.username ? String(recipientUser.username) : undefined,
          }
        : undefined,
    };
  });
}

export async function sendTipFromWallet(input: {
  senderId: string;
  recipientId: string;
  roomId?: string;
  amountKobo: number;
  note?: string;
  paystackConfigured: boolean;
}): Promise<
  | {
      ok: true;
      reference: string;
      senderWallet: WalletSummary;
      recipientWallet: WalletSummary;
      senderSummary: { id: string; name: string; username?: string };
      recipientSummary: { id: string; name: string; username?: string };
    }
  | { ok: false; code: 'INSUFFICIENT_BALANCE' | 'INVALID_USERS'; error: string }
> {
  return withTransaction(async (exec) => {
    const now = Date.now();
    const amountKobo = Math.round(input.amountKobo);
    const senderUser = await exec.get('SELECT id, name, username FROM users WHERE id = ?', [
      input.senderId,
    ]);
    const recipientUser = await exec.get(
      'SELECT id, name, username FROM users WHERE id = ? AND is_anonymous = 0',
      [input.recipientId]
    );
    if (!senderUser || !recipientUser || input.senderId === input.recipientId) {
      return { ok: false, code: 'INVALID_USERS', error: 'Recipient not found or cannot receive tips.' };
    }

    await ensureWalletInExec(exec, input.senderId, now);
    await ensureWalletInExec(exec, input.recipientId, now);

    // Atomic conditional balance debit prevents race-condition overdraft
    const debit = await exec.run(
      `UPDATE user_wallets
       SET balance_kobo = balance_kobo - ?,
           total_sent_kobo = total_sent_kobo + ?,
           updated_at = ?
       WHERE user_id = ? AND balance_kobo >= ?`,
      [amountKobo, amountKobo, now, input.senderId, amountKobo]
    );
    if (debit.changes === 0) {
      return {
        ok: false,
        code: 'INSUFFICIENT_BALANCE',
        error: 'Insufficient wallet balance for this tip.',
      };
    }

    await exec.run(
      `UPDATE user_wallets
       SET balance_kobo = balance_kobo + ?,
           total_received_kobo = total_received_kobo + ?,
           updated_at = ?
       WHERE user_id = ?`,
      [amountKobo, amountKobo, now, input.recipientId]
    );

    const reference = `CHZ_WLT_${crypto.randomUUID().replace(/-/g, '').slice(0, 14).toUpperCase()}`;
    await exec.run(
      `INSERT INTO tip_transactions (
         id, reference, kind, provider, sender_id, recipient_id, room_id,
         amount_kobo, currency, note, status, channel,
         paystack_access_code, paystack_authorization_url,
         credited_at, created_at, updated_at
       ) VALUES (?, ?, 'TIP', 'WALLET', ?, ?, ?, ?, 'KES', ?, 'SUCCESS', 'wallet', '', '', ?, ?, ?)`,
      [
        crypto.randomUUID(),
        reference,
        input.senderId,
        input.recipientId,
        input.roomId || null,
        amountKobo,
        input.note || '',
        now,
        now,
        now,
      ]
    );

    const senderWalletRow = await exec.get('SELECT * FROM user_wallets WHERE user_id = ?', [
      input.senderId,
    ]);
    const recipientWalletRow = await exec.get('SELECT * FROM user_wallets WHERE user_id = ?', [
      input.recipientId,
    ]);

    await exec.run(
      `INSERT INTO wallet_ledger (
         id, user_id, tx_type, direction, source, amount_kobo, balance_after_kobo,
         currency, counterparty_id, counterparty_name, counterparty_username,
         reference, description, status, created_at
       ) VALUES (?, ?, 'TIP_SENT', 'DEBIT', 'WALLET', ?, ?, 'KES', ?, ?, ?, ?, ?, 'COMPLETED', ?)`,
      [
        crypto.randomUUID(),
        input.senderId,
        amountKobo,
        Number(senderWalletRow.balance_kobo || 0),
        input.recipientId,
        String(recipientUser.name),
        String(recipientUser.username || ''),
        reference,
        input.note ? `Wallet tip: ${input.note}` : 'Wallet tip sent',
        now,
      ]
    );

    await exec.run(
      `INSERT INTO wallet_ledger (
         id, user_id, tx_type, direction, source, amount_kobo, balance_after_kobo,
         currency, counterparty_id, counterparty_name, counterparty_username,
         reference, description, status, created_at
       ) VALUES (?, ?, 'TIP_RECEIVED', 'CREDIT', 'WALLET', ?, ?, 'KES', ?, ?, ?, ?, ?, 'COMPLETED', ?)`,
      [
        crypto.randomUUID(),
        input.recipientId,
        amountKobo,
        Number(recipientWalletRow.balance_kobo || 0),
        input.senderId,
        String(senderUser.name),
        String(senderUser.username || ''),
        reference,
        input.note ? `Wallet tip: ${input.note}` : 'Wallet tip received',
        now,
      ]
    );

    return {
      ok: true,
      reference,
      senderWallet: mapWalletRow(senderWalletRow, input.paystackConfigured),
      recipientWallet: mapWalletRow(recipientWalletRow, input.paystackConfigured),
      senderSummary: {
        id: String(senderUser.id),
        name: String(senderUser.name),
        username: senderUser.username ? String(senderUser.username) : undefined,
      },
      recipientSummary: {
        id: String(recipientUser.id),
        name: String(recipientUser.name),
        username: recipientUser.username ? String(recipientUser.username) : undefined,
      },
    };
  });
}

export async function createWalletWithdrawalHold(input: {
  userId: string;
  reference: string;
  amountKobo: number;
  payoutMethod: WalletPayoutMethod;
  accountName: string;
  accountNumber: string;
  bankCode: string;
  paystackRecipientCode: string;
  paystackConfigured: boolean;
}): Promise<
  | { ok: true; wallet: WalletSummary; payoutId: string }
  | { ok: false; code: 'INSUFFICIENT_BALANCE'; error: string }
> {
  return withTransaction(async (exec) => {
    const now = Date.now();
    const amountKobo = Math.round(input.amountKobo);
    await ensureWalletInExec(exec, input.userId, now);

    const debit = await exec.run(
      `UPDATE user_wallets
       SET balance_kobo = balance_kobo - ?,
           pending_kobo = pending_kobo + ?,
           updated_at = ?
       WHERE user_id = ? AND balance_kobo >= ?`,
      [amountKobo, amountKobo, now, input.userId, amountKobo]
    );
    if (debit.changes === 0) {
      return {
        ok: false,
        code: 'INSUFFICIENT_BALANCE',
        error: 'Insufficient available wallet balance for this withdrawal.',
      };
    }

    const payoutId = crypto.randomUUID();
    await exec.run(
      `INSERT INTO wallet_payouts (
         id, user_id, reference, amount_kobo, currency, payout_method,
         account_name, account_number, bank_code, paystack_recipient_code,
         paystack_transfer_code, status, failure_reason, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 'KES', ?, ?, ?, ?, ?, '', 'PENDING', '', ?, ?)`,
      [
        payoutId,
        input.userId,
        input.reference,
        amountKobo,
        input.payoutMethod,
        input.accountName,
        input.accountNumber,
        input.bankCode,
        input.paystackRecipientCode,
        now,
        now,
      ]
    );

    const walletRow = await exec.get('SELECT * FROM user_wallets WHERE user_id = ?', [input.userId]);
    await exec.run(
      `INSERT INTO wallet_ledger (
         id, user_id, tx_type, direction, source, amount_kobo, balance_after_kobo,
         currency, counterparty_id, counterparty_name, counterparty_username,
         reference, description, status, created_at
       ) VALUES (?, ?, 'WITHDRAWAL', 'DEBIT', 'WALLET', ?, ?, 'KES', NULL, ?, '', ?, ?, 'PENDING', ?)`,
      [
        crypto.randomUUID(),
        input.userId,
        amountKobo,
        Number(walletRow.balance_kobo || 0),
        `${input.payoutMethod === 'MPESA' ? 'M-Pesa' : 'Bank'} (${input.accountNumber})`,
        input.reference,
        `Withdrawal to ${input.accountName} (${input.accountNumber})`,
        now,
      ]
    );

    return {
      ok: true,
      payoutId,
      wallet: mapWalletRow(walletRow, input.paystackConfigured),
    };
  });
}

export async function markWalletWithdrawalProcessing(
  reference: string,
  transferCode: string
): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run(
    `UPDATE wallet_payouts
     SET status = 'PROCESSING', paystack_transfer_code = ?, updated_at = ?
     WHERE reference = ? AND status = 'PENDING'`,
    [transferCode, Date.now(), reference]
  );
}

export async function finalizeWalletWithdrawal(input: {
  reference: string;
  success: boolean;
  reason?: string;
  paystackConfigured: boolean;
}): Promise<{
  found: boolean;
  changed: boolean;
  userId?: string;
  wallet?: WalletSummary;
}> {
  return withTransaction(async (exec) => {
    const payout = await exec.get('SELECT * FROM wallet_payouts WHERE reference = ?', [
      input.reference,
    ]);
    if (!payout) {
      return { found: false, changed: false };
    }
    const userId = String(payout.user_id);
    if (payout.status !== 'PENDING' && payout.status !== 'PROCESSING') {
      const walletRow = await ensureWalletInExec(exec, userId);
      return {
        found: true,
        changed: false,
        userId,
        wallet: mapWalletRow(walletRow, input.paystackConfigured),
      };
    }

    const now = Date.now();
    const amountKobo = Number(payout.amount_kobo || 0);
    const nextStatus = input.success ? 'SUCCESS' : 'FAILED';
    const claim = await exec.run(
      `UPDATE wallet_payouts
       SET status = ?, failure_reason = ?, updated_at = ?
       WHERE id = ? AND status IN ('PENDING', 'PROCESSING')`,
      [nextStatus, input.reason || '', now, payout.id]
    );
    if (claim.changes === 0) {
      const walletRow = await ensureWalletInExec(exec, userId, now);
      return {
        found: true,
        changed: false,
        userId,
        wallet: mapWalletRow(walletRow, input.paystackConfigured),
      };
    }

    await ensureWalletInExec(exec, userId, now);
    if (input.success) {
      await exec.run(
        `UPDATE user_wallets
         SET pending_kobo = CASE WHEN pending_kobo >= ? THEN pending_kobo - ? ELSE 0 END,
             total_withdrawn_kobo = total_withdrawn_kobo + ?,
             updated_at = ?
         WHERE user_id = ?`,
        [amountKobo, amountKobo, amountKobo, now, userId]
      );
      await exec.run(
        `UPDATE wallet_ledger
         SET status = 'COMPLETED'
         WHERE user_id = ? AND reference = ? AND tx_type = 'WITHDRAWAL'`,
        [userId, input.reference]
      );
    } else {
      await exec.run(
        `UPDATE user_wallets
         SET pending_kobo = CASE WHEN pending_kobo >= ? THEN pending_kobo - ? ELSE 0 END,
             balance_kobo = balance_kobo + ?,
             updated_at = ?
         WHERE user_id = ?`,
        [amountKobo, amountKobo, amountKobo, now, userId]
      );
      await exec.run(
        `UPDATE wallet_ledger
         SET status = 'FAILED'
         WHERE user_id = ? AND reference = ? AND tx_type = 'WITHDRAWAL'`,
        [userId, input.reference]
      );
      const restoredWallet = await exec.get('SELECT * FROM user_wallets WHERE user_id = ?', [userId]);
      await exec.run(
        `INSERT INTO wallet_ledger (
           id, user_id, tx_type, direction, source, amount_kobo, balance_after_kobo,
           currency, counterparty_id, counterparty_name, counterparty_username,
           reference, description, status, created_at
         ) VALUES (?, ?, 'WITHDRAWAL_REFUND', 'CREDIT', 'WALLET', ?, ?, 'KES', NULL, 'Wallet Refund', '', ?, ?, 'COMPLETED', ?)`,
        [
          crypto.randomUUID(),
          userId,
          amountKobo,
          Number(restoredWallet.balance_kobo || 0),
          `${input.reference}_REFUND`,
          input.reason ? `Withdrawal reversed: ${input.reason}` : 'Withdrawal reversed to wallet',
          now,
        ]
      );
    }

    const updatedWallet = await exec.get('SELECT * FROM user_wallets WHERE user_id = ?', [userId]);
    return {
      found: true,
      changed: true,
      userId,
      wallet: mapWalletRow(updatedWallet, input.paystackConfigured),
    };
  });
}

export async function findDirectRoomIdBetweenUsers(
  userIdA: string,
  userIdB: string
): Promise<string | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const [a, b] = userIdA < userIdB ? [userIdA, userIdB] : [userIdB, userIdA];
  const row = await exec.get<{ id: string }>(
    'SELECT id FROM rooms WHERE is_direct = 1 AND direct_user_a = ? AND direct_user_b = ?',
    [a, b]
  );
  return row ? String(row.id) : null;
}

export async function getMonetizationStatus(
  userId: string,
  includePlatformRevenue = false
): Promise<MonetizationStatus> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const [userRow, unlockedRows, unlockedBubbleRows] = await Promise.all([
    exec.get<{ premium_expires_at: number | string | null }>(
      'SELECT premium_expires_at FROM users WHERE id = ?',
      [userId]
    ),
    exec.all<{ theme_id: string }>(
      'SELECT theme_id FROM user_unlocked_themes WHERE user_id = ?',
      [userId]
    ),
    exec.all<{ bubble_id: string }>(
      'SELECT bubble_id FROM user_unlocked_bubbles WHERE user_id = ?',
      [userId]
    ),
  ]);

  const premiumExpiresAt = Number(userRow?.premium_expires_at || 0);
  const isVerified = premiumExpiresAt > now;
  const freeThemeIds = CURATED_VIDEO_THEMES.filter((t) => t.isFree).map((t) => t.id);
  const unlockedSet = new Set<string>([
    ...freeThemeIds,
    ...unlockedRows.map((r) => String(r.theme_id)),
  ]);
  if (isVerified) {
    for (const t of CURATED_VIDEO_THEMES) {
      unlockedSet.add(t.id);
    }
  }

  const freeBubbleIds = BUBBLE_STYLES.filter((b) => b.isFree).map((b) => b.id);
  const unlockedBubbleSet = new Set<string>([
    ...freeBubbleIds,
    ...unlockedBubbleRows.map((r) => String(r.bubble_id)),
  ]);
  if (isVerified) {
    for (const b of BUBBLE_STYLES) {
      unlockedBubbleSet.add(b.id);
    }
  }

  let platformRevenue: PlatformRevenueSummary | undefined;
  if (includePlatformRevenue) {
    const [groupedRows, recentRows] = await Promise.all([
      exec.all<{ item_type: string; total_kobo: number | string; cnt: number | string }>(
        `SELECT item_type, COALESCE(SUM(amount_kobo), 0) AS total_kobo, COUNT(*) AS cnt
         FROM platform_revenue
         GROUP BY item_type`
      ),
      exec.all<{
        id: string;
        reference: string;
        item_type: string;
        item_id: string;
        amount_kobo: number | string;
        source: string;
        channel: string | null;
        description: string | null;
        created_at: number | string;
      }>(
        `SELECT id, reference, item_type, item_id, amount_kobo, source, channel, description, created_at
         FROM platform_revenue
         ORDER BY created_at DESC
         LIMIT 25`
      ),
    ]);

    let totalKobo = 0;
    let totalCount = 0;
    let verifiedKobo = 0;
    let themesKobo = 0;
    let bubblesKobo = 0;
    let boostsKobo = 0;
    for (const row of groupedRows) {
      const kobo = Number(row.total_kobo || 0);
      const cnt = Number(row.cnt || 0);
      totalKobo += kobo;
      totalCount += cnt;
      if (row.item_type === 'VERIFIED_BADGE') verifiedKobo += kobo;
      else if (row.item_type === 'VIDEO_THEME') themesKobo += kobo;
      else if (row.item_type === 'BUBBLE_STYLE') bubblesKobo += kobo;
      else if (row.item_type === 'ROOM_BOOST') boostsKobo += kobo;
    }

    const recentEntries: PlatformRevenueEntry[] = recentRows.map((row) => ({
      id: String(row.id),
      reference: String(row.reference),
      itemType:
        row.item_type === 'VIDEO_THEME' ||
        row.item_type === 'BUBBLE_STYLE' ||
        row.item_type === 'ROOM_BOOST'
          ? (row.item_type as MonetizationItemType)
          : 'VERIFIED_BADGE',
      itemId: String(row.item_id || ''),
      amountKes: Math.round(Number(row.amount_kobo || 0)) / 100,
      source: row.source === 'WALLET' ? 'WALLET' : 'PAYSTACK',
      channel: row.channel || undefined,
      description: String(row.description || ''),
      createdAt: Number(row.created_at || 0),
    }));

    platformRevenue = {
      totalKes: Math.round(totalKobo) / 100,
      totalCount,
      verifiedKes: Math.round(verifiedKobo) / 100,
      themesKes: Math.round(themesKobo) / 100,
      bubblesKes: Math.round(bubblesKobo) / 100,
      boostsKes: Math.round(boostsKobo) / 100,
      recentEntries,
    };
  }

  return {
    isVerified,
    premiumExpiresAt: premiumExpiresAt > 0 ? premiumExpiresAt : 0,
    unlockedThemeIds: Array.from(unlockedSet),
    unlockedBubbleIds: Array.from(unlockedBubbleSet),
    verifiedPriceKes: MONETIZATION_PRICING.VERIFIED_BADGE_KES,
    verifiedDurationDays: MONETIZATION_PRICING.VERIFIED_BADGE_DAYS,
    videoThemePriceKes: MONETIZATION_PRICING.VIDEO_THEME_KES,
    roomBoostPriceKes: MONETIZATION_PRICING.ROOM_BOOST_KES,
    roomBoostDurationDays: MONETIZATION_PRICING.ROOM_BOOST_DAYS,
    ...(platformRevenue ? { platformRevenue } : {}),
  };
}

export async function purchaseMonetizationItemFromWalletOrFree(input: {
  userId: string;
  itemType: MonetizationItemType;
  itemId: string;
  roomId?: string;
  paystackConfigured: boolean;
  includePlatformRevenue?: boolean;
}): Promise<
  | {
      ok: true;
      reference: string;
      amountKes: number;
      isFreeUnlock: boolean;
      user?: User;
      wallet: WalletSummary;
      monetization: MonetizationStatus;
      room?: Room;
    }
  | { ok: false; code: 'INVALID_ITEM' | 'ALREADY_OWNED' | 'FORBIDDEN' | 'INSUFFICIENT_BALANCE'; error: string }
> {
  const result = await withTransaction(async (exec) => {
    const now = Date.now();
    const userRow = await exec.get<{
      id: string;
      is_anonymous: number;
      premium_expires_at: number | string | null;
    }>('SELECT id, is_anonymous, premium_expires_at FROM users WHERE id = ?', [input.userId]);
    if (!userRow || Number(userRow.is_anonymous)) {
      return {
        ok: false as const,
        code: 'FORBIDDEN' as const,
        error: 'Register or sign in before unlocking items.',
      };
    }

    const isVerified = Number(userRow.premium_expires_at || 0) > now;
    let priceKes = 0;
    let resolvedItemId = input.itemId;
    let description = '';
    let resolvedRoomId: string | undefined;

    if (input.itemType === 'VERIFIED_BADGE') {
      priceKes = MONETIZATION_PRICING.VERIFIED_BADGE_KES;
      resolvedItemId = 'verified_30d';
      description = `ChezaDM Verified Badge (${MONETIZATION_PRICING.VERIFIED_BADGE_DAYS} days)`;
    } else if (input.itemType === 'VIDEO_THEME') {
      const theme = findCuratedVideoThemeById(input.itemId) || findCuratedVideoThemeByValue(input.itemId);
      if (!theme) {
        return { ok: false as const, code: 'INVALID_ITEM' as const, error: 'Video theme not found.' };
      }
      resolvedItemId = theme.id;
      const existingUnlock = await exec.get(
        'SELECT 1 FROM user_unlocked_themes WHERE user_id = ? AND theme_id = ?',
        [input.userId, theme.id]
      );
      if (existingUnlock) {
        const walletRow = await ensureWalletInExec(exec, input.userId, now);
        return {
          ok: true as const,
          reference: `CHZ_OWNED_${theme.id}`,
          amountKes: 0,
          isFreeUnlock: true,
          user: undefined,
          wallet: mapWalletRow(walletRow, input.paystackConfigured),
          room: undefined,
        };
      }
      priceKes = theme.isFree || isVerified ? 0 : theme.priceKes;
      description = `Video Theme: ${theme.title}`;
    } else if (input.itemType === 'BUBBLE_STYLE') {
      const bubble = findBubbleStyleById(input.itemId);
      if (!bubble) {
        return { ok: false as const, code: 'INVALID_ITEM' as const, error: 'Chat bubble style not found.' };
      }
      resolvedItemId = bubble.id;
      const existingUnlock = await exec.get(
        'SELECT 1 FROM user_unlocked_bubbles WHERE user_id = ? AND bubble_id = ?',
        [input.userId, bubble.id]
      );
      if (existingUnlock) {
        await exec.run(
          'UPDATE users SET bubble_style = ?, updated_at = ? WHERE id = ?',
          [bubble.id, now, input.userId]
        );
        const [walletRow, refreshedUser] = await Promise.all([
          ensureWalletInExec(exec, input.userId, now),
          exec.get('SELECT * FROM users WHERE id = ?', [input.userId]),
        ]);
        return {
          ok: true as const,
          reference: `CHZ_OWNED_${bubble.id}`,
          amountKes: 0,
          isFreeUnlock: true,
          user: refreshedUser ? mapUserRow(refreshedUser).user : undefined,
          wallet: mapWalletRow(walletRow, input.paystackConfigured),
          room: undefined,
        };
      }
      priceKes = bubble.isFree || isVerified ? 0 : bubble.priceKes;
      description = `Animated Bubble: ${bubble.title}`;
    } else if (input.itemType === 'ROOM_BOOST') {
      const cleanRoomId = (input.roomId || input.itemId || '').trim().toUpperCase();
      if (!cleanRoomId) {
        return { ok: false as const, code: 'INVALID_ITEM' as const, error: 'Room ID is required.' };
      }
      const member = await exec.get(
        'SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?',
        [cleanRoomId, input.userId]
      );
      if (!member) {
        return { ok: false as const, code: 'FORBIDDEN' as const, error: 'Join this chat before boosting expiry.' };
      }
      resolvedRoomId = cleanRoomId;
      resolvedItemId = cleanRoomId;
      priceKes = isVerified ? 0 : MONETIZATION_PRICING.ROOM_BOOST_KES;
      description = `7-Day Room Boost (${cleanRoomId})`;
    } else {
      return { ok: false as const, code: 'INVALID_ITEM' as const, error: 'Unsupported item type.' };
    }

    const amountKobo = Math.round(priceKes * 100);
    await ensureWalletInExec(exec, input.userId, now);

    if (amountKobo > 0) {
      const debit = await exec.run(
        `UPDATE user_wallets
         SET balance_kobo = balance_kobo - ?,
             updated_at = ?
         WHERE user_id = ? AND balance_kobo >= ?`,
        [amountKobo, now, input.userId, amountKobo]
      );
      if (debit.changes === 0) {
        return {
          ok: false as const,
          code: 'INSUFFICIENT_BALANCE' as const,
          error: `Insufficient wallet balance. Need KES ${priceKes}.`,
        };
      }
    }

    const reference =
      amountKobo === 0
        ? `CHZ_FREE_${crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`
        : `CHZ_PUR_${crypto.randomUUID().replace(/-/g, '').slice(0, 14).toUpperCase()}`;

    if (amountKobo > 0) {
      await exec.run(
        `INSERT INTO tip_transactions (
           id, reference, kind, provider, sender_id, recipient_id, room_id,
           item_type, item_id,
           amount_kobo, currency, note, status, channel,
           paystack_access_code, paystack_authorization_url,
           credited_at, created_at, updated_at
         ) VALUES (?, ?, 'PURCHASE', 'WALLET', ?, ?, ?, ?, ?, ?, 'KES', ?, 'SUCCESS', 'wallet', '', '', ?, ?, ?)`,
        [
          crypto.randomUUID(),
          reference,
          input.userId,
          input.userId,
          resolvedRoomId || null,
          input.itemType,
          resolvedItemId,
          amountKobo,
          description,
          now,
          now,
          now,
        ]
      );
    }

    const granted = await grantMonetizationEntitlementInExec(exec, {
      userId: input.userId,
      itemType: input.itemType,
      itemId: resolvedItemId,
      amountKobo,
      reference,
      source: 'WALLET',
      channel: amountKobo === 0 ? 'perk' : 'wallet',
      roomId: resolvedRoomId,
      now,
      description,
    });

    const walletRow = await exec.get('SELECT * FROM user_wallets WHERE user_id = ?', [input.userId]);
    if (amountKobo > 0) {
      await exec.run(
        `INSERT INTO wallet_ledger (
           id, user_id, tx_type, direction, source, amount_kobo, balance_after_kobo,
           currency, counterparty_id, counterparty_name, counterparty_username,
           reference, description, status, created_at
         ) VALUES (?, ?, 'PURCHASE', 'DEBIT', 'WALLET', ?, ?, 'KES', NULL, 'ChezaDM Store', '', ?, ?, 'COMPLETED', ?)`,
        [
          crypto.randomUUID(),
          input.userId,
          amountKobo,
          Number(walletRow.balance_kobo || 0),
          reference,
          description,
          now,
        ]
      );
    }

    return {
      ok: true as const,
      reference,
      amountKes: priceKes,
      isFreeUnlock: amountKobo === 0,
      user: granted.updatedUser,
      wallet: mapWalletRow(walletRow, input.paystackConfigured),
      room: granted.updatedRoom,
    };
  });

  if ('error' in result) {
    return {
      ok: false as const,
      code: result.code,
      error: result.error,
    };
  }
  const monetization = await getMonetizationStatus(input.userId, Boolean(input.includePlatformRevenue));
  return {
    ok: true as const,
    reference: result.reference,
    amountKes: result.amountKes,
    isFreeUnlock: result.isFreeUnlock,
    user: result.user,
    wallet: result.wallet,
    room: result.room,
    monetization,
  };
}

// =========================================================================
// OAuth Accounts, Passkeys (WebAuthn), and TOTP 2FA Helpers
// =========================================================================

export interface UserSecurityRow {
  id: string;
  name: string;
  username?: string;
  email: string;
  hasPassword: boolean;
  totpEnabled: boolean;
  totpSecret: string;
  totpPendingSecret: string;
  totpBackupCodes: string;
  totpLastStep: number;
}

export interface LinkedOAuthAccount {
  provider: 'google' | 'github';
  email: string;
  createdAt: number;
}

export interface StoredPasskey {
  id: string;
  userId: string;
  publicKey: string;
  counter: number;
  deviceType: string;
  backedUp: boolean;
  transports: string[];
  label: string;
  createdAt: number;
  lastUsedAt: number;
}

export async function verifyUserCredentials(
  identifier: string,
  password: string
): Promise<{ record: UserRecord; totpEnabled: boolean } | null> {
  if (typeof identifier !== 'string' || typeof password !== 'string' || !password) return null;
  const trimmed = identifier.trim();
  if (!trimmed) return null;

  const isEmailLogin = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
  const normalized = !isEmailLogin ? normalizeUsername(trimmed) : null;
  if (!isEmailLogin && !normalized) return null;

  await initDb();
  const exec = getDefaultExecutor();
  let matchedRow: any = null;
  if (isEmailLogin) {
    const candidates = await exec.all(
      'SELECT * FROM users WHERE LOWER(TRIM(email)) = ? AND is_anonymous = 0 ORDER BY updated_at DESC LIMIT 5',
      [trimmed.toLowerCase()]
    );
    matchedRow =
      candidates.find((row) => row?.password_hash && verifyPassword(password, row.password_hash)) ||
      null;
  } else if (normalized) {
    const row = await exec.get('SELECT * FROM users WHERE username_lower = ?', [normalized.lower]);
    if (row && row.password_hash && verifyPassword(password, row.password_hash)) {
      matchedRow = row;
    }
  }

  if (!matchedRow) return null;
  return {
    record: mapUserRow(matchedRow),
    totpEnabled: Boolean(matchedRow.totp_enabled),
  };
}

export async function createSessionForUserId(
  userId: string
): Promise<{ record: UserRecord; token: string } | null> {
  return withTransaction(async (exec) => {
    const row = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
    if (!row) return null;
    const token = await issueSessionToken(exec, userId);
    const linked = await exec.all(
      'SELECT provider FROM user_oauth_accounts WHERE user_id = ?',
      [userId]
    );
    const record = mapUserRow(row);
    record.user.linkedProviders = linked
      .map((item) => item.provider)
      .filter((p): p is 'google' | 'github' => p === 'google' || p === 'github');
    return { record, token };
  });
}

export async function getUserSecurityRow(userId: string): Promise<UserSecurityRow | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get(
    `SELECT id, name, username, email, password_hash,
            totp_enabled, totp_secret, totp_pending_secret, totp_backup_codes, totp_last_step
     FROM users WHERE id = ?`,
    [userId]
  );
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    username: row.username || undefined,
    email: row.email || '',
    hasPassword: Boolean(row.password_hash),
    totpEnabled: Boolean(row.totp_enabled),
    totpSecret: row.totp_secret || '',
    totpPendingSecret: row.totp_pending_secret || '',
    totpBackupCodes: row.totp_backup_codes || '[]',
    totpLastStep: Number(row.totp_last_step || 0),
  };
}

export async function getUserWithLinkedProviders(userId: string): Promise<UserRecord | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
  if (!row) return null;
  const linked = await exec.all(
    'SELECT provider FROM user_oauth_accounts WHERE user_id = ?',
    [userId]
  );
  const record = mapUserRow(row);
  record.user.linkedProviders = linked
    .map((item) => item.provider)
    .filter((p): p is 'google' | 'github' => p === 'google' || p === 'github');
  return record;
}

export async function listUserOAuthAccounts(userId: string): Promise<LinkedOAuthAccount[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all(
    'SELECT provider, email, created_at FROM user_oauth_accounts WHERE user_id = ? ORDER BY created_at ASC',
    [userId]
  );
  return rows
    .filter((r) => r.provider === 'google' || r.provider === 'github')
    .map((r) => ({
      provider: r.provider as 'google' | 'github',
      email: r.email || '',
      createdAt: Number(r.created_at || 0),
    }));
}

async function generateUniqueOAuthUsername(
  exec: SqlExecutor,
  preferredSeed: string
): Promise<{ display: string; lower: string }> {
  const baseRaw = preferredSeed
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 18);
  const base = baseRaw.length >= 3 ? baseRaw : `user${crypto.randomBytes(2).toString('hex')}`;
  for (let i = 0; i < 20; i += 1) {
    const suffix = i === 0 ? '' : String(Math.floor(100 + Math.random() * 899));
    const candidate = `${base}${suffix}`.slice(0, 24);
    const exists = await exec.get('SELECT id FROM users WHERE username_lower = ?', [candidate]);
    if (!exists) {
      return { display: candidate, lower: candidate };
    }
  }
  const fallback = `${base.slice(0, 14)}${crypto.randomBytes(3).toString('hex')}`;
  return { display: fallback, lower: fallback };
}

export async function findOrCreateOAuthUser(input: {
  provider: 'google' | 'github';
  providerAccountId: string;
  email: string;
  emailVerified: boolean;
  name: string;
  avatarUrl?: string;
}): Promise<{ userId: string; isNewUser: boolean; totpEnabled: boolean }> {
  const cleanEmail = (input.email || '').trim().toLowerCase().slice(0, 120);
  const now = Date.now();

  return withTransaction(async (exec) => {
    const existingLink = await exec.get(
      `SELECT u.id, u.totp_enabled
       FROM user_oauth_accounts oa
       JOIN users u ON u.id = oa.user_id
       WHERE oa.provider = ? AND oa.provider_account_id = ?`,
      [input.provider, input.providerAccountId]
    );
    if (existingLink) {
      if (cleanEmail) {
        await exec.run(
          'UPDATE user_oauth_accounts SET email = ? WHERE provider = ? AND provider_account_id = ?',
          [cleanEmail, input.provider, input.providerAccountId]
        );
      }
      return {
        userId: existingLink.id,
        isNewUser: false,
        totpEnabled: Boolean(existingLink.totp_enabled),
      };
    }

    // Only auto-link by email when provider confirms the email is verified
    if (cleanEmail && input.emailVerified) {
      const existingByEmail = await exec.get(
        'SELECT id, totp_enabled FROM users WHERE LOWER(TRIM(email)) = ? AND is_anonymous = 0 ORDER BY updated_at DESC LIMIT 1',
        [cleanEmail]
      );
      if (existingByEmail) {
        await exec.run(
          `INSERT INTO user_oauth_accounts (id, user_id, provider, provider_account_id, email, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            existingByEmail.id,
            input.provider,
            input.providerAccountId,
            cleanEmail,
            now,
          ]
        );
        return {
          userId: existingByEmail.id,
          isNewUser: false,
          totpEnabled: Boolean(existingByEmail.totp_enabled),
        };
      }
    }

    const id = await generateUniqueUserId(exec);
    const seed = cleanEmail ? cleanEmail.split('@')[0] : input.name || input.provider;
    const uname = await generateUniqueOAuthUsername(exec, seed);
    const displayName = (input.name || uname.display).trim().slice(0, 40) || uname.display;
    const safeAvatar =
      input.avatarUrl && /^https:\/\/[^\s]+$/i.test(input.avatarUrl)
        ? input.avatarUrl.slice(0, 500)
        : `/api/avatars/dicebear/${encodeURIComponent(uname.lower || id)}.svg`;
    const placeholderTokenHash = `session_only_${id}_${crypto.randomBytes(6).toString('hex')}`;

    await exec.run(
      `INSERT INTO users (
         id, name, username, username_lower, email, phone, location, bio, vibe,
         password_hash, is_anonymous, avatar_url, theme, chat_bg, seen_changelog_id,
         token_hash, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, '', '', '', '', '', 0, ?, 'light', '', ?, ?, ?, ?)`,
      [
        id,
        displayName,
        uname.display,
        uname.lower,
        cleanEmail,
        safeAvatar,
        LATEST_CHANGELOG_ID,
        placeholderTokenHash,
        now,
        now,
      ]
    );

    await exec.run(
      `INSERT INTO user_oauth_accounts (id, user_id, provider, provider_account_id, email, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), id, input.provider, input.providerAccountId, cleanEmail, now]
    );

    return { userId: id, isNewUser: true, totpEnabled: false };
  });
}

export async function linkOAuthAccount(input: {
  userId: string;
  provider: 'google' | 'github';
  providerAccountId: string;
  email: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const now = Date.now();
  const cleanEmail = (input.email || '').trim().toLowerCase().slice(0, 120);

  return withTransaction(async (exec) => {
    const existing = await exec.get(
      'SELECT user_id FROM user_oauth_accounts WHERE provider = ? AND provider_account_id = ?',
      [input.provider, input.providerAccountId]
    );
    if (existing && existing.user_id !== input.userId) {
      return {
        ok: false,
        error: `This ${input.provider === 'google' ? 'Google' : 'GitHub'} account is already linked to another ChezaDM account.`,
      };
    }
    if (existing && existing.user_id === input.userId) {
      await exec.run(
        'UPDATE user_oauth_accounts SET email = ? WHERE provider = ? AND provider_account_id = ?',
        [cleanEmail, input.provider, input.providerAccountId]
      );
      return { ok: true };
    }
    await exec.run(
      'DELETE FROM user_oauth_accounts WHERE user_id = ? AND provider = ?',
      [input.userId, input.provider]
    );
    await exec.run(
      `INSERT INTO user_oauth_accounts (id, user_id, provider, provider_account_id, email, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), input.userId, input.provider, input.providerAccountId, cleanEmail, now]
    );
    return { ok: true };
  });
}

export async function unlinkOAuthProvider(
  userId: string,
  provider: 'google' | 'github'
): Promise<{ ok: true } | { ok: false; error: string }> {
  return withTransaction(async (exec) => {
    const user = await exec.get('SELECT password_hash FROM users WHERE id = ?', [userId]);
    if (!user) return { ok: false, error: 'Account not found.' };

    const oauthRows = await exec.all(
      'SELECT provider FROM user_oauth_accounts WHERE user_id = ?',
      [userId]
    );
    const hasProvider = oauthRows.some((r) => r.provider === provider);
    if (!hasProvider) {
      return { ok: false, error: 'That provider is not linked to your account.' };
    }

    const passkeyRow = await exec.get(
      'SELECT COUNT(*) as cnt FROM user_passkeys WHERE user_id = ?',
      [userId]
    );
    const hasPassword = Boolean(user.password_hash);
    const passkeyCount = Number(passkeyRow?.cnt || 0);
    const remainingOAuth = oauthRows.filter((r) => r.provider !== provider).length;

    if (!hasPassword && passkeyCount === 0 && remainingOAuth === 0) {
      return {
        ok: false,
        error: 'You cannot unlink your only sign-in method. Set a password or add a passkey first.',
      };
    }

    await exec.run('DELETE FROM user_oauth_accounts WHERE user_id = ? AND provider = ?', [
      userId,
      provider,
    ]);
    return { ok: true };
  });
}

export async function setPendingTotpSecret(userId: string, encryptedSecret: string): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run('UPDATE users SET totp_pending_secret = ?, updated_at = ? WHERE id = ?', [
    encryptedSecret,
    Date.now(),
    userId,
  ]);
}

export async function enableUserTotp(input: {
  userId: string;
  encryptedSecret: string;
  hashedBackupCodesJson: string;
  lastStep: number;
}): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run(
    `UPDATE users
     SET totp_enabled = 1,
         totp_secret = ?,
         totp_pending_secret = '',
         totp_backup_codes = ?,
         totp_last_step = ?,
         updated_at = ?
     WHERE id = ?`,
    [
      input.encryptedSecret,
      input.hashedBackupCodesJson,
      input.lastStep,
      Date.now(),
      input.userId,
    ]
  );
}

export async function disableUserTotp(userId: string): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run(
    `UPDATE users
     SET totp_enabled = 0,
         totp_secret = '',
         totp_pending_secret = '',
         totp_backup_codes = '[]',
         totp_last_step = 0,
         updated_at = ?
     WHERE id = ?`,
    [Date.now(), userId]
  );
}

export async function updateUserTotpLastStep(userId: string, step: number): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run('UPDATE users SET totp_last_step = ?, updated_at = ? WHERE id = ?', [
    step,
    Date.now(),
    userId,
  ]);
}

export async function replaceUserTotpBackupCodes(
  userId: string,
  hashedBackupCodesJson: string
): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run('UPDATE users SET totp_backup_codes = ?, updated_at = ? WHERE id = ?', [
    hashedBackupCodesJson,
    Date.now(),
    userId,
  ]);
}

function mapPasskeyRow(row: any): StoredPasskey {
  let transports: string[] = [];
  try {
    const parsed = JSON.parse(row.transports || '[]');
    if (Array.isArray(parsed)) {
      transports = parsed.filter((t): t is string => typeof t === 'string');
    }
  } catch {
    transports = [];
  }
  return {
    id: row.id,
    userId: row.user_id,
    publicKey: row.public_key,
    counter: Number(row.counter || 0),
    deviceType: row.device_type || '',
    backedUp: Boolean(row.backed_up),
    transports,
    label: row.label || 'Passkey',
    createdAt: Number(row.created_at || 0),
    lastUsedAt: Number(row.last_used_at || 0),
  };
}

export async function listUserPasskeys(userId: string): Promise<StoredPasskey[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all(
    'SELECT * FROM user_passkeys WHERE user_id = ? ORDER BY created_at DESC',
    [userId]
  );
  return rows.map(mapPasskeyRow);
}

export async function getPasskeyById(id: string): Promise<StoredPasskey | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get('SELECT * FROM user_passkeys WHERE id = ?', [id]);
  return row ? mapPasskeyRow(row) : null;
}

export async function saveUserPasskey(input: {
  id: string;
  userId: string;
  publicKey: string;
  counter: number;
  deviceType: string;
  backedUp: boolean;
  transports: string[];
  label: string;
}): Promise<StoredPasskey> {
  await initDb();
  const now = Date.now();
  const cleanLabel = (input.label || 'Passkey').trim().slice(0, 60) || 'Passkey';
  const exec = getDefaultExecutor();
  await exec.run(
    `INSERT INTO user_passkeys (
       id, user_id, public_key, counter, device_type, backed_up, transports, label, created_at, last_used_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.id,
      input.userId,
      input.publicKey,
      input.counter,
      input.deviceType,
      input.backedUp ? 1 : 0,
      JSON.stringify(input.transports || []),
      cleanLabel,
      now,
      now,
    ]
  );
  return {
    id: input.id,
    userId: input.userId,
    publicKey: input.publicKey,
    counter: input.counter,
    deviceType: input.deviceType,
    backedUp: input.backedUp,
    transports: input.transports || [],
    label: cleanLabel,
    createdAt: now,
    lastUsedAt: now,
  };
}

export async function updatePasskeyCounter(id: string, counter: number): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run('UPDATE user_passkeys SET counter = ?, last_used_at = ? WHERE id = ?', [
    counter,
    Date.now(),
    id,
  ]);
}

export async function deleteUserPasskey(
  userId: string,
  passkeyId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  return withTransaction(async (exec) => {
    const existing = await exec.get(
      'SELECT id FROM user_passkeys WHERE id = ? AND user_id = ?',
      [passkeyId, userId]
    );
    if (!existing) {
      return { ok: false, error: 'Passkey not found.' };
    }
    const user = await exec.get('SELECT password_hash FROM users WHERE id = ?', [userId]);
    const oauthCountRow = await exec.get(
      'SELECT COUNT(*) as cnt FROM user_oauth_accounts WHERE user_id = ?',
      [userId]
    );
    const passkeyCountRow = await exec.get(
      'SELECT COUNT(*) as cnt FROM user_passkeys WHERE user_id = ?',
      [userId]
    );
    const hasPassword = Boolean(user?.password_hash);
    const oauthCount = Number(oauthCountRow?.cnt || 0);
    const passkeyCount = Number(passkeyCountRow?.cnt || 0);

    if (!hasPassword && oauthCount === 0 && passkeyCount <= 1) {
      return {
        ok: false,
        error: 'You cannot remove your only sign-in method. Set a password or link Google/GitHub first.',
      };
    }

    await exec.run('DELETE FROM user_passkeys WHERE id = ? AND user_id = ?', [passkeyId, userId]);
    return { ok: true };
  });
}

// =========================================================================
// Phase 1 Admin Security Helpers (Additive)
// =========================================================================

export async function enablePostgresRls(client: PoolClient, tableNames: string[]): Promise<void> {
  for (const table of tableNames) {
    if (!/^[a-z0-9_]+$/i.test(table)) {
      throw new Error(`Invalid table name for RLS: ${table}`);
    }
    await client.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
  }
}

export { getDefaultExecutor, withTransaction, hashPassword, verifyPassword, hashToken, mapUserRow, generateUniqueUserId };

export async function closeDbForTesting(): Promise<void> {
  if (sqliteDb) {
    try {
      sqliteDb.close();
    } catch {
      // ignore
    }
    sqliteDb = null;
  }
  if (pgPool) {
    await pgPool.end().catch(() => {});
    pgPool = null;
  }
  initPromise = null;
}

export async function resolveLoginUserRow(identifier: string): Promise<any | null> {
  if (typeof identifier !== 'string') return null;
  const trimmed = identifier.trim();
  if (!trimmed) return null;
  await initDb();
  const exec = getDefaultExecutor();
  const isEmailLogin = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
  if (isEmailLogin) {
    const rows = await exec.all(
      'SELECT * FROM users WHERE LOWER(TRIM(email)) = ? AND is_anonymous = 0 ORDER BY updated_at DESC LIMIT 5',
      [trimmed.toLowerCase()]
    );
    return rows[0] || null;
  }
  const normalized = normalizeUsername(trimmed);
  if (!normalized) return null;
  return (await exec.get('SELECT * FROM users WHERE username_lower = ?', [normalized.lower])) || null;
}

export async function recordFailedLoginForUser(userId: string, failedLogins: number, lockedUntil: number): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run(
    'UPDATE users SET failed_logins = ?, locked_until = ?, updated_at = ? WHERE id = ?',
    [failedLogins, lockedUntil, Date.now(), userId]
  );
}

export async function clearFailedLoginsAndStampAuth(userId: string, at = Date.now()): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run(
    'UPDATE users SET failed_logins = 0, locked_until = 0, last_auth_at = ?, updated_at = ? WHERE id = ?',
    [at, at, userId]
  );
}

export async function updateUserLastAuthAt(userId: string, at = Date.now()): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run('UPDATE users SET last_auth_at = ?, updated_at = ? WHERE id = ?', [at, at, userId]);
}

export async function completeAdminPasswordChange(userId: string, newPassword: string): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  await exec.run(
    'UPDATE users SET password_hash = ?, must_change_password = 0, last_auth_at = ?, updated_at = ? WHERE id = ?',
    [hashPassword(newPassword), now, now, userId]
  );
}

export async function revokeAllSessionsForUser(userId: string): Promise<void> {
  await initDb();
  const exec = getDefaultExecutor();
  await exec.run('DELETE FROM user_sessions WHERE user_id = ?', [userId]);
  await exec.run('UPDATE users SET token_hash = NULL WHERE id = ?', [userId]);
}

export async function createTypedSessionForUserId(
  userId: string,
  clientType: 'web' | 'native',
  ttlMs = SESSION_TTL_MS
): Promise<{ record: UserRecord; token: string } | null> {
  await initDb();
  return withTransaction(async (exec) => {
    const row = await exec.get('SELECT * FROM users WHERE id = ?', [userId]);
    if (!row) return null;
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(token);
    const now = Date.now();
    await exec.run(
      `INSERT INTO user_sessions (token_hash, user_id, created_at, expires_at, client_type, last_active_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [tokenHash, userId, now, now + ttlMs, clientType, now]
    );
    const linked = await exec.all(
      'SELECT provider FROM user_oauth_accounts WHERE user_id = ?',
      [userId]
    );
    const record = mapUserRow(row);
    record.user.linkedProviders = linked
      .map((item) => item.provider)
      .filter((p): p is 'google' | 'github' => p === 'google' || p === 'github');
    return { record, token };
  });
}

export async function markSessionClientType(
  token: string,
  clientType: 'web' | 'native',
  ttlMs?: number
): Promise<void> {
  if (!token) return;
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const tokenHash = hashToken(token);
  if (typeof ttlMs === 'number' && ttlMs > 0) {
    await exec.run(
      'UPDATE user_sessions SET client_type = ?, last_active_at = ?, expires_at = ? WHERE token_hash = ?',
      [clientType, now, now + ttlMs, tokenHash]
    );
  } else {
    await exec.run(
      'UPDATE user_sessions SET client_type = ?, last_active_at = ? WHERE token_hash = ?',
      [clientType, now, tokenHash]
    );
  }
}

export { generateShortId };

export async function createAdminTriggeredPasswordResetOtp(userId: string): Promise<
  | { ok: false; code: 'NOT_FOUND' | 'NO_EMAIL' | 'STAFF_FORBIDDEN'; error: string }
  | {
      ok: true;
      otpId: string;
      otp: string;
      recipientName: string;
      username: string;
      email: string;
      expiresInMinutes: number;
    }
> {
  return withTransaction(async (exec) => {
    const userRow = await exec.get<{
      id: string;
      name: string;
      username: string | null;
      email: string | null;
      role: string | null;
      is_anonymous: number;
    }>(
      'SELECT id, name, username, email, role, is_anonymous FROM users WHERE id = ?',
      [userId]
    );
    if (!userRow) {
      return { ok: false, code: 'NOT_FOUND', error: 'User not found.' };
    }
    if (userRow.role && userRow.role !== 'user') {
      return {
        ok: false,
        code: 'STAFF_FORBIDDEN',
        error: 'Staff accounts cannot use password reset OTP links; manage staff credentials in Admin Team.',
      };
    }
    const normalized = normalizeEmailInput(String(userRow.email || ''));
    if (!normalized || userRow.is_anonymous) {
      return {
        ok: false,
        code: 'NO_EMAIL',
        error: 'This user has no verified email address on file.',
      };
    }

    const now = Date.now();
    await exec.run(
      'UPDATE password_reset_otps SET used_at = ? WHERE user_id = ? AND used_at IS NULL',
      [now, userRow.id]
    );

    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpId = crypto.randomUUID();
    const otpHash = hashPasswordResetOtp(normalized.lower, otp);
    const expiresAt = now + PASSWORD_RESET_OTP_TTL_MS;

    await exec.run(
      `INSERT INTO password_reset_otps (
         id, user_id, email_lower, otp_hash, attempts, max_attempts, expires_at, used_at, created_at
       ) VALUES (?, ?, ?, ?, 0, ?, ?, NULL, ?)`,
      [
        otpId,
        userRow.id,
        normalized.lower,
        otpHash,
        PASSWORD_RESET_OTP_MAX_ATTEMPTS,
        expiresAt,
        now,
      ]
    );

    const cleanUsername = String(userRow.username || '').trim();
    const cleanName = String(userRow.name || cleanUsername || 'there').trim();

    return {
      ok: true,
      otpId,
      otp,
      recipientName: cleanName || 'there',
      username: cleanUsername || cleanName || 'there',
      email: normalized.display,
      expiresInMinutes: Math.round(PASSWORD_RESET_OTP_TTL_MS / 60000),
    };
  });
}








