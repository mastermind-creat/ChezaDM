import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { getDefaultExecutor, initDb, isPostgresMode, withTransaction } from './db.ts';

export const BACKUP_FORMAT_VERSION = 1;
export const MAX_RESTORE_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_STORED_BACKUPS = 50;

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{8,80}$/;
const SAFE_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const BINARY_MARKER = '__chezadm_bytes_b64';

const LARGE_MEDIA_COLUMNS = new Set([
  'media_content',
  'file_content',
  'blob_content',
  'content_bytes',
  'apk_bytes',
]);

// Tables that should never be exported as CSV with sensitive credential hashes
const SENSITIVE_COLUMNS_REDACT_CSV = new Set([
  'password_hash',
  'token_hash',
  'totp_secret',
  'totp_pending_secret',
  'totp_backup_codes',
  'wa_bot_api_key',
  'otp_hash',
  'e2ee_synced_bundle',
  'e2ee_passkey_vault',
  'e2ee_key_backup',
]);

export type BackupMode = 'full' | 'lightweight';
export type RestoreMode = 'merge' | 'replace';
export type MaintenanceAction =
  | 'prune_expired_sessions'
  | 'prune_expired_moments'
  | 'prune_used_otps'
  | 'vacuum_analyze'
  | 'integrity_check';

export interface StoredBackupMeta {
  id: string;
  filename: string;
  createdAt: number;
  createdBy: string;
  createdById: string;
  engine: 'postgres' | 'sqlite';
  mode: BackupMode;
  appVersion: string;
  note: string;
  tableCount: number;
  totalRows: number;
  sizeBytes: number;
  uncompressedBytes: number;
  checksumSha256: string;
  tables: string[];
  kind: 'manual' | 'pre_restore';
}

export interface TableHealthInfo {
  table: string;
  rowCount: number;
  hasBinaryColumns: boolean;
  deadTuples: number | null;
}

export interface DatabaseOpsOverview {
  engine: 'postgres' | 'sqlite';
  ephemeralStorageWarning: boolean;
  backupsDirLabel: string;
  maxRestoreUploadMb: number;
  backups: StoredBackupMeta[];
  tables: TableHealthInfo[];
  cleanupCandidates: {
    expiredSessions: number;
    expiredMoments: number;
    usedOrExpiredOtps: number;
  };
}

export interface BackupVerificationResult {
  ok: boolean;
  id: string;
  checksumMatch: boolean;
  expectedSha256: string;
  actualSha256: string;
  engine: string;
  formatVersion: number;
  tableCount: number;
  totalRows: number;
  unknownTables: string[];
  error: string | null;
}

export interface MaintenanceResult {
  action: MaintenanceAction;
  ok: boolean;
  affectedRows: number;
  durationMs: number;
  summary: string;
  details?: Record<string, unknown>;
}

export interface RestoreResult {
  ok: boolean;
  mode: RestoreMode;
  durationMs: number;
  tablesRestored: number;
  rowsInserted: number;
  rowsSkipped: number;
  tablesCleared: number;
  preRestoreBackupId: string | null;
  skippedUnknownTables: string[];
}

interface BackupPayload {
  formatVersion: number;
  appVersion: string;
  engine: 'postgres' | 'sqlite';
  mode: BackupMode;
  createdAt: number;
  createdBy: string;
  note: string;
  tableCounts: Record<string, number>;
  tables: Record<string, Array<Record<string, unknown>>>;
}

interface TableColumnMeta {
  name: string;
  isBinary: boolean;
}

export function getBackupsDir(): string {
  const configured = String(process.env.DB_BACKUPS_DIR || '').trim();
  return path.resolve(configured || path.join(process.cwd(), 'data', 'backups'));
}

export function isEphemeralBackupStorage(): boolean {
  return Boolean(process.env.RENDER) && !String(process.env.DB_BACKUPS_DIR || '').trim();
}

function ensureBackupsDir(): string {
  const dir = getBackupsDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function resolveConfinedPath(filename: string): string | null {
  const dir = ensureBackupsDir();
  const base = path.basename(filename);
  if (!base || base !== filename) return null;
  const resolved = path.resolve(dir, base);
  if (!resolved.startsWith(dir + path.sep)) return null;
  return resolved;
}

function getBackupPaths(id: string): { dataPath: string; metaPath: string } | null {
  if (!SAFE_ID_RE.test(id)) return null;
  const dataPath = resolveConfinedPath(`${id}.json.gz`);
  const metaPath = resolveConfinedPath(`${id}.meta.json`);
  if (!dataPath || !metaPath) return null;
  return { dataPath, metaPath };
}

function readPackageVersion(): string {
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version.trim()
      ? parsed.version.trim()
      : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function quoteIdent(ident: string): string {
  if (!SAFE_IDENT_RE.test(ident)) {
    throw new Error(`Invalid SQL identifier rejected: ${ident}`);
  }
  return `"${ident}"`;
}

function serializeValue(val: unknown): unknown {
  if (val === null || val === undefined) return null;
  if (Buffer.isBuffer(val)) {
    return { [BINARY_MARKER]: val.toString('base64') };
  }
  if (val instanceof Uint8Array) {
    return { [BINARY_MARKER]: Buffer.from(val).toString('base64') };
  }
  if (typeof val === 'bigint') {
    if (val >= BigInt(Number.MIN_SAFE_INTEGER) && val <= BigInt(Number.MAX_SAFE_INTEGER)) {
      return Number(val);
    }
    return val.toString();
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  return val;
}

function deserializeValue(val: unknown): unknown {
  if (val === null || val === undefined) return null;
  if (
    typeof val === 'object' &&
    !Array.isArray(val) &&
    Object.prototype.hasOwnProperty.call(val, BINARY_MARKER) &&
    Object.keys(val as Record<string, unknown>).length === 1
  ) {
    const b64 = (val as Record<string, unknown>)[BINARY_MARKER];
    if (typeof b64 === 'string') {
      return Buffer.from(b64, 'base64');
    }
  }
  if (typeof val === 'boolean') {
    return isPostgresMode() ? val : val ? 1 : 0;
  }
  if (typeof val === 'object') {
    return JSON.stringify(val);
  }
  return val;
}

function csvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  let text: string;
  if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
    text = `[binary:${val.byteLength}B]`;
  } else if (typeof val === 'object') {
    text = JSON.stringify(val);
  } else {
    text = String(val);
  }
  // Neutralize spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

async function discoverTables(): Promise<string[]> {
  const exec = getDefaultExecutor();
  if (isPostgresMode()) {
    const rows = await exec.all<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       ORDER BY table_name ASC`
    );
    return rows.map((r) => String(r.table_name)).filter((name) => SAFE_IDENT_RE.test(name));
  }
  const rows = await exec.all<{ name: string }>(
    `SELECT name FROM sqlite_master
     WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
     ORDER BY name ASC`
  );
  return rows.map((r) => String(r.name)).filter((name) => SAFE_IDENT_RE.test(name));
}

async function discoverTableColumns(table: string): Promise<TableColumnMeta[]> {
  if (!SAFE_IDENT_RE.test(table)) return [];
  const exec = getDefaultExecutor();
  if (isPostgresMode()) {
    const rows = await exec.all<{ column_name: string; data_type: string }>(
      `SELECT column_name, data_type
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = ?
       ORDER BY ordinal_position ASC`,
      [table]
    );
    return rows
      .filter((r) => SAFE_IDENT_RE.test(String(r.column_name)))
      .map((r) => ({
        name: String(r.column_name),
        isBinary: String(r.data_type).toLowerCase() === 'bytea',
      }));
  }
  const rows = await exec.all<{ name: string; type: string }>(`PRAGMA table_info(${quoteIdent(table)})`);
  return rows
    .filter((r) => SAFE_IDENT_RE.test(String(r.name)))
    .map((r) => ({
      name: String(r.name),
      isBinary: String(r.type || '').toUpperCase().includes('BLOB'),
    }));
}

async function discoverForeignKeyOrder(tables: string[]): Promise<string[]> {
  const tableSet = new Set(tables);
  const deps = new Map<string, Set<string>>();
  for (const t of tables) deps.set(t, new Set());

  const exec = getDefaultExecutor();
  try {
    if (isPostgresMode()) {
      const rows = await exec.all<{ child_table: string; parent_table: string }>(
        `SELECT tc.table_name AS child_table, ccu.table_name AS parent_table
         FROM information_schema.table_constraints tc
         JOIN information_schema.constraint_column_usage ccu
           ON ccu.constraint_name = tc.constraint_name
           AND ccu.table_schema = tc.table_schema
         WHERE tc.constraint_type = 'FOREIGN KEY'
           AND tc.table_schema = 'public'`
      );
      for (const r of rows) {
        if (tableSet.has(r.child_table) && tableSet.has(r.parent_table) && r.child_table !== r.parent_table) {
          deps.get(r.child_table)!.add(r.parent_table);
        }
      }
    } else {
      for (const t of tables) {
        const rows = await exec.all<{ table: string }>(`PRAGMA foreign_key_list(${quoteIdent(t)})`);
        for (const r of rows) {
          const parent = String(r.table || '');
          if (tableSet.has(parent) && parent !== t) {
            deps.get(t)!.add(parent);
          }
        }
      }
    }
  } catch {
    return [...tables];
  }

  // Kahn's topological sort (parents first)
  const ordered: string[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();

  const visit = (t: string) => {
    if (visited.has(t) || visiting.has(t)) return;
    visiting.add(t);
    for (const parent of deps.get(t) || []) {
      visit(parent);
    }
    visiting.delete(t);
    visited.add(t);
    ordered.push(t);
  };

  for (const t of tables) visit(t);
  return ordered;
}

function readStoredBackupMetas(): StoredBackupMeta[] {
  const dir = ensureBackupsDir();
  const entries = fs.readdirSync(dir);
  const metas: StoredBackupMeta[] = [];

  for (const entry of entries) {
    if (!entry.endsWith('.meta.json')) continue;
    const metaPath = resolveConfinedPath(entry);
    if (!metaPath) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as StoredBackupMeta;
      if (!parsed || typeof parsed.id !== 'string' || !SAFE_ID_RE.test(parsed.id)) continue;
      const paths = getBackupPaths(parsed.id);
      if (!paths || !fs.existsSync(paths.dataPath)) continue;
      metas.push(parsed);
    } catch {
      // Skip malformed metadata entries
    }
  }

  metas.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return metas;
}

function pruneOldStoredBackups(): void {
  const metas = readStoredBackupMetas();
  if (metas.length <= MAX_STORED_BACKUPS) return;
  for (const stale of metas.slice(MAX_STORED_BACKUPS)) {
    const paths = getBackupPaths(stale.id);
    if (!paths) continue;
    try {
      if (fs.existsSync(paths.dataPath)) fs.unlinkSync(paths.dataPath);
      if (fs.existsSync(paths.metaPath)) fs.unlinkSync(paths.metaPath);
    } catch {
      // Ignore cleanup errors
    }
  }
}

async function buildBackupPayload(options: {
  mode: BackupMode;
  createdBy: string;
  note: string;
  selectedTables?: string[];
}): Promise<{ payload: BackupPayload; totalRows: number; selected: string[] }> {
  await initDb();
  const exec = getDefaultExecutor();
  const allTables = await discoverTables();
  const allSet = new Set(allTables);

  let selected = allTables;
  if (options.selectedTables && options.selectedTables.length > 0) {
    selected = Array.from(new Set(options.selectedTables.filter((t) => allSet.has(t))));
    if (selected.length === 0) {
      throw new Error('No valid database tables selected.');
    }
  }

  const orderedTables = await discoverForeignKeyOrder(selected);
  const tablesData: Record<string, Array<Record<string, unknown>>> = {};
  const tableCounts: Record<string, number> = {};
  let totalRows = 0;

  for (const table of orderedTables) {
    const cols = await discoverTableColumns(table);
    const selectCols =
      options.mode === 'lightweight'
        ? cols.filter((c) => !c.isBinary && !LARGE_MEDIA_COLUMNS.has(c.name))
        : cols;

    if (selectCols.length === 0) {
      tablesData[table] = [];
      tableCounts[table] = 0;
      continue;
    }

    const colSql = selectCols.map((c) => quoteIdent(c.name)).join(', ');
    const rows = await exec.all<Record<string, unknown>>(
      `SELECT ${colSql} FROM ${quoteIdent(table)}`
    );

    const serializedRows = rows.map((row) => {
      const out: Record<string, unknown> = {};
      for (const col of selectCols) {
        out[col.name] = serializeValue(row[col.name]);
      }
      return out;
    });

    tablesData[table] = serializedRows;
    tableCounts[table] = serializedRows.length;
    totalRows += serializedRows.length;
  }

  return {
    payload: {
      formatVersion: BACKUP_FORMAT_VERSION,
      appVersion: readPackageVersion(),
      engine: isPostgresMode() ? 'postgres' : 'sqlite',
      mode: options.mode,
      createdAt: Date.now(),
      createdBy: options.createdBy,
      note: options.note.trim().slice(0, 240),
      tableCounts,
      tables: tablesData,
    },
    totalRows,
    selected: orderedTables,
  };
}

export async function getDatabaseOpsOverview(): Promise<DatabaseOpsOverview> {
  await initDb();
  const exec = getDefaultExecutor();
  const engine: 'postgres' | 'sqlite' = isPostgresMode() ? 'postgres' : 'sqlite';
  const tableNames = await discoverTables();

  const deadTupleMap = new Map<string, number>();
  if (engine === 'postgres') {
    try {
      const statRows = await exec.all<{ relname: string; n_dead_tup: string | number }>(
        `SELECT relname, n_dead_tup FROM pg_stat_user_tables`
      );
      for (const r of statRows) {
        deadTupleMap.set(String(r.relname), Number(r.n_dead_tup || 0));
      }
    } catch {
      // Optional metric
    }
  }

  const tables: TableHealthInfo[] = [];
  for (const table of tableNames) {
    try {
      const [countRow, cols] = await Promise.all([
        exec.get<{ cnt: string | number }>(`SELECT COUNT(*) AS cnt FROM ${quoteIdent(table)}`),
        discoverTableColumns(table),
      ]);
      tables.push({
        table,
        rowCount: Number(countRow?.cnt || 0),
        hasBinaryColumns: cols.some((c) => c.isBinary || LARGE_MEDIA_COLUMNS.has(c.name)),
        deadTuples: engine === 'postgres' ? deadTupleMap.get(table) ?? 0 : null,
      });
    } catch {
      // Skip inaccessible table
    }
  }

  const now = Date.now();
  let expiredSessions = 0;
  let expiredMoments = 0;
  let usedOrExpiredOtps = 0;
  try {
    const row = await exec.get<{ cnt: string | number }>(
      'SELECT COUNT(*) AS cnt FROM user_sessions WHERE expires_at < ?',
      [now]
    );
    expiredSessions = Number(row?.cnt || 0);
  } catch {
    // ignore
  }
  try {
    const row = await exec.get<{ cnt: string | number }>(
      'SELECT COUNT(*) AS cnt FROM moments WHERE expires_at < ?',
      [now]
    );
    expiredMoments = Number(row?.cnt || 0);
  } catch {
    // ignore
  }
  try {
    const row = await exec.get<{ cnt: string | number }>(
      'SELECT COUNT(*) AS cnt FROM password_reset_otps WHERE expires_at < ? OR used_at IS NOT NULL',
      [now]
    );
    usedOrExpiredOtps = Number(row?.cnt || 0);
  } catch {
    // ignore
  }

  return {
    engine,
    ephemeralStorageWarning: isEphemeralBackupStorage(),
    backupsDirLabel: process.env.DB_BACKUPS_DIR ? 'Custom DB_BACKUPS_DIR' : 'data/backups',
    maxRestoreUploadMb: Math.round(MAX_RESTORE_UPLOAD_BYTES / (1024 * 1024)),
    backups: readStoredBackupMetas(),
    tables,
    cleanupCandidates: {
      expiredSessions,
      expiredMoments,
      usedOrExpiredOtps,
    },
  };
}

export async function createDatabaseBackup(options: {
  mode: BackupMode;
  createdBy: string;
  createdById: string;
  note?: string;
  selectedTables?: string[];
  kind?: 'manual' | 'pre_restore';
}): Promise<StoredBackupMeta> {
  const safeMode: BackupMode = options.mode === 'full' ? 'full' : 'lightweight';
  const note = String(options.note || '').trim().slice(0, 240);
  const { payload, totalRows, selected } = await buildBackupPayload({
    mode: safeMode,
    createdBy: options.createdBy,
    note,
    selectedTables: options.selectedTables,
  });

  const jsonBuffer = Buffer.from(JSON.stringify(payload), 'utf8');
  const gzBuffer = zlib.gzipSync(jsonBuffer, { level: 6 });
  const checksumSha256 = crypto.createHash('sha256').update(jsonBuffer).digest('hex');

  const stamp = new Date(payload.createdAt).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const shortRand = crypto.randomBytes(4).toString('hex');
  const prefix = options.kind === 'pre_restore' ? 'prerestore' : 'backup';
  const id = `${prefix}_${stamp}_${shortRand}`;
  const paths = getBackupPaths(id);
  if (!paths) {
    throw new Error('Failed to generate safe backup path.');
  }

  const meta: StoredBackupMeta = {
    id,
    filename: `chezadm-${id}.json.gz`,
    createdAt: payload.createdAt,
    createdBy: options.createdBy,
    createdById: options.createdById,
    engine: payload.engine,
    mode: safeMode,
    appVersion: payload.appVersion,
    note,
    tableCount: selected.length,
    totalRows,
    sizeBytes: gzBuffer.byteLength,
    uncompressedBytes: jsonBuffer.byteLength,
    checksumSha256,
    tables: selected,
    kind: options.kind || 'manual',
  };

  fs.writeFileSync(paths.dataPath, gzBuffer);
  fs.writeFileSync(paths.metaPath, JSON.stringify(meta, null, 2), 'utf8');
  pruneOldStoredBackups();

  return meta;
}

export function getStoredBackupFile(id: string): { meta: StoredBackupMeta; filePath: string } | null {
  const paths = getBackupPaths(id);
  if (!paths || !fs.existsSync(paths.dataPath) || !fs.existsSync(paths.metaPath)) {
    return null;
  }
  try {
    const meta = JSON.parse(fs.readFileSync(paths.metaPath, 'utf8')) as StoredBackupMeta;
    return { meta, filePath: paths.dataPath };
  } catch {
    return null;
  }
}

export function deleteStoredBackup(id: string): { ok: boolean; meta: StoredBackupMeta | null } {
  const paths = getBackupPaths(id);
  if (!paths) return { ok: false, meta: null };
  let meta: StoredBackupMeta | null = null;
  if (fs.existsSync(paths.metaPath)) {
    try {
      meta = JSON.parse(fs.readFileSync(paths.metaPath, 'utf8')) as StoredBackupMeta;
    } catch {
      meta = null;
    }
  }
  const existed = fs.existsSync(paths.dataPath) || fs.existsSync(paths.metaPath);
  if (!existed) return { ok: false, meta: null };
  if (fs.existsSync(paths.dataPath)) fs.unlinkSync(paths.dataPath);
  if (fs.existsSync(paths.metaPath)) fs.unlinkSync(paths.metaPath);
  return { ok: true, meta };
}

export async function verifyStoredBackup(id: string): Promise<BackupVerificationResult> {
  const found = getStoredBackupFile(id);
  if (!found) {
    return {
      ok: false,
      id,
      checksumMatch: false,
      expectedSha256: '',
      actualSha256: '',
      engine: 'unknown',
      formatVersion: 0,
      tableCount: 0,
      totalRows: 0,
      unknownTables: [],
      error: 'Backup file not found.',
    };
  }

  try {
    const gz = fs.readFileSync(found.filePath);
    const jsonBuf = zlib.gunzipSync(gz, { maxOutputLength: 250 * 1024 * 1024 });
    const actualSha256 = crypto.createHash('sha256').update(jsonBuf).digest('hex');
    const checksumMatch = actualSha256 === found.meta.checksumSha256;
    const payload = JSON.parse(jsonBuf.toString('utf8')) as Partial<BackupPayload>;
    if (!payload.tables || typeof payload.tables !== 'object') {
      throw new Error('Archive is missing table payload.');
    }

    const liveTables = new Set(await discoverTables());
    const archiveTables = Object.keys(payload.tables);
    const unknownTables = archiveTables.filter((t) => !liveTables.has(t));
    let totalRows = 0;
    for (const t of archiveTables) {
      const rows = payload.tables[t];
      if (Array.isArray(rows)) totalRows += rows.length;
    }

    return {
      ok: checksumMatch && payload.formatVersion === BACKUP_FORMAT_VERSION,
      id,
      checksumMatch,
      expectedSha256: found.meta.checksumSha256,
      actualSha256,
      engine: String(payload.engine || found.meta.engine),
      formatVersion: Number(payload.formatVersion || 0),
      tableCount: archiveTables.length,
      totalRows,
      unknownTables,
      error: checksumMatch ? null : 'Checksum mismatch — backup file may be corrupted or modified.',
    };
  } catch (err: any) {
    return {
      ok: false,
      id,
      checksumMatch: false,
      expectedSha256: found.meta.checksumSha256,
      actualSha256: '',
      engine: found.meta.engine,
      formatVersion: 0,
      tableCount: 0,
      totalRows: 0,
      unknownTables: [],
      error: err?.message || 'Failed to read backup archive.',
    };
  }
}

export async function exportDatabaseSnapshotStream(options: {
  mode: BackupMode;
  createdBy: string;
  selectedTables?: string[];
}): Promise<{ filename: string; contentType: string; buffer: Buffer; tableCount: number; totalRows: number }> {
  const { payload, totalRows, selected } = await buildBackupPayload({
    mode: options.mode,
    createdBy: options.createdBy,
    note: 'Direct browser export',
    selectedTables: options.selectedTables,
  });
  const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const gzBuf = zlib.gzipSync(jsonBuf, { level: 6 });
  const stamp = new Date(payload.createdAt).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return {
    filename: `chezadm-db-${options.mode}-${stamp}.json.gz`,
    contentType: 'application/gzip',
    buffer: gzBuf,
    tableCount: selected.length,
    totalRows,
  };
}

export async function exportTableAsCsv(table: string): Promise<{ filename: string; csv: string; rowCount: number }> {
  await initDb();
  const validTables = new Set(await discoverTables());
  if (!validTables.has(table)) {
    throw new Error('Table not found or not allowed.');
  }
  const cols = await discoverTableColumns(table);
  const safeCols = cols.filter((c) => !SENSITIVE_COLUMNS_REDACT_CSV.has(c.name));
  if (safeCols.length === 0) {
    throw new Error('No exportable columns found for this table.');
  }

  const exec = getDefaultExecutor();
  const colSql = safeCols.map((c) => quoteIdent(c.name)).join(', ');
  const rows = await exec.all<Record<string, unknown>>(`SELECT ${colSql} FROM ${quoteIdent(table)}`);

  const lines: string[] = [safeCols.map((c) => csvCell(c.name)).join(',')];
  for (const row of rows) {
    lines.push(safeCols.map((c) => csvCell(row[c.name])).join(','));
  }

  const stamp = new Date().toISOString().slice(0, 10);
  return {
    filename: `chezadm-${table}-${stamp}.csv`,
    csv: lines.join('\r\n'),
    rowCount: rows.length,
  };
}

export async function runDatabaseMaintenance(action: MaintenanceAction): Promise<MaintenanceResult> {
  await initDb();
  const exec = getDefaultExecutor();
  const engine = isPostgresMode() ? 'postgres' : 'sqlite';
  const startedAt = Date.now();
  const now = Date.now();

  if (action === 'prune_expired_sessions') {
    const res = await exec.run('DELETE FROM user_sessions WHERE expires_at < ?', [now]);
    return {
      action,
      ok: true,
      affectedRows: res.changes,
      durationMs: Math.max(0, Date.now() - startedAt),
      summary: `Removed ${res.changes.toLocaleString()} expired session${res.changes === 1 ? '' : 's'}.`,
    };
  }

  if (action === 'prune_expired_moments') {
    const res = await exec.run('DELETE FROM moments WHERE expires_at < ?', [now]);
    return {
      action,
      ok: true,
      affectedRows: res.changes,
      durationMs: Math.max(0, Date.now() - startedAt),
      summary: `Removed ${res.changes.toLocaleString()} expired moment${res.changes === 1 ? '' : 's'}.`,
    };
  }

  if (action === 'prune_used_otps') {
    const res = await exec.run(
      'DELETE FROM password_reset_otps WHERE expires_at < ? OR used_at IS NOT NULL',
      [now]
    );
    return {
      action,
      ok: true,
      affectedRows: res.changes,
      durationMs: Math.max(0, Date.now() - startedAt),
      summary: `Removed ${res.changes.toLocaleString()} expired/used OTP record${res.changes === 1 ? '' : 's'}.`,
    };
  }

  if (action === 'vacuum_analyze') {
    if (engine === 'postgres') {
      await exec.run('VACUUM (ANALYZE)');
      return {
        action,
        ok: true,
        affectedRows: 0,
        durationMs: Math.max(0, Date.now() - startedAt),
        summary: 'PostgreSQL VACUUM (ANALYZE) completed and planner statistics refreshed.',
      };
    }
    await exec.run('PRAGMA optimize');
    await exec.run('VACUUM');
    return {
      action,
      ok: true,
      affectedRows: 0,
      durationMs: Math.max(0, Date.now() - startedAt),
      summary: 'SQLite PRAGMA optimize and VACUUM completed.',
    };
  }

  if (action === 'integrity_check') {
    if (engine === 'sqlite') {
      const rows = await exec.all<{ integrity_check: string }>('PRAGMA integrity_check');
      const messages = rows.map((r) => String(r.integrity_check));
      const ok = messages.length === 1 && messages[0].toLowerCase() === 'ok';
      return {
        action,
        ok,
        affectedRows: 0,
        durationMs: Math.max(0, Date.now() - startedAt),
        summary: ok ? 'SQLite integrity check passed (ok).' : `Integrity issues found: ${messages.join('; ')}`,
        details: { messages },
      };
    }
    const tables = await discoverTables();
    let readable = 0;
    const errors: string[] = [];
    for (const table of tables) {
      try {
        await exec.get(`SELECT 1 FROM ${quoteIdent(table)} LIMIT 1`);
        readable += 1;
      } catch (err: any) {
        errors.push(`${table}: ${err?.message || 'unreadable'}`);
      }
    }
    const ok = errors.length === 0;
    return {
      action,
      ok,
      affectedRows: 0,
      durationMs: Math.max(0, Date.now() - startedAt),
      summary: ok
        ? `PostgreSQL check passed — all ${readable} tables are readable.`
        : `${readable}/${tables.length} tables readable. Issues: ${errors.join('; ')}`,
      details: { readableTables: readable, totalTables: tables.length, errors },
    };
  }

  throw new Error('Unsupported maintenance action.');
}

function parseBackupArchiveBuffer(rawBuffer: Buffer): BackupPayload {
  let jsonBuf = rawBuffer;
  // Detect gzip magic bytes (0x1f 0x8b)
  if (rawBuffer.length >= 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b) {
    jsonBuf = zlib.gunzipSync(rawBuffer, { maxOutputLength: 250 * 1024 * 1024 });
  }
  const parsed = JSON.parse(jsonBuf.toString('utf8')) as Partial<BackupPayload>;
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    parsed.formatVersion !== BACKUP_FORMAT_VERSION ||
    !parsed.tables ||
    typeof parsed.tables !== 'object' ||
    Array.isArray(parsed.tables)
  ) {
    throw new Error('Invalid backup archive format or unsupported version.');
  }
  return parsed as BackupPayload;
}

export async function restoreDatabaseFromBuffer(options: {
  buffer: Buffer;
  mode: RestoreMode;
  actorName: string;
  actorId: string;
  selectedTables?: string[];
  createSafetyBackup?: boolean;
}): Promise<RestoreResult> {
  await initDb();
  const startedAt = Date.now();
  const payload = parseBackupArchiveBuffer(options.buffer);

  const liveTables = await discoverTables();
  const liveTableSet = new Set(liveTables);
  const archiveTableNames = Object.keys(payload.tables).filter((t) => SAFE_IDENT_RE.test(t));
  const skippedUnknownTables = archiveTableNames.filter((t) => !liveTableSet.has(t));

  let candidateTables = archiveTableNames.filter((t) => liveTableSet.has(t));
  if (options.selectedTables && options.selectedTables.length > 0) {
    const pick = new Set(options.selectedTables);
    candidateTables = candidateTables.filter((t) => pick.has(t));
  }
  if (candidateTables.length === 0) {
    throw new Error('Backup contains no matching tables for this database.');
  }

  let preRestoreBackupId: string | null = null;
  if (options.mode === 'replace' && options.createSafetyBackup !== false) {
    const safety = await createDatabaseBackup({
      mode: 'lightweight',
      createdBy: options.actorName,
      createdById: options.actorId,
      note: 'Automatic safety snapshot before replace restore',
      kind: 'pre_restore',
    });
    preRestoreBackupId = safety.id;
  }

  const orderedInsertTables = await discoverForeignKeyOrder(candidateTables);
  const orderedDeleteTables = [...orderedInsertTables].reverse();
  const engine = isPostgresMode() ? 'postgres' : 'sqlite';

  // Discover live column schemas before starting the transaction
  const schemaMap = new Map<string, Set<string>>();
  for (const t of orderedInsertTables) {
    const cols = await discoverTableColumns(t);
    schemaMap.set(t, new Set(cols.map((c) => c.name)));
  }

  let rowsInserted = 0;
  let rowsSkipped = 0;
  let tablesCleared = 0;
  let tablesRestored = 0;

  await withTransaction(async (exec) => {
    if (options.mode === 'replace') {
      for (const table of orderedDeleteTables) {
        await exec.run(`DELETE FROM ${quoteIdent(table)}`);
        tablesCleared += 1;
      }
    }

    for (const table of orderedInsertTables) {
      const rawRows = payload.tables[table];
      if (!Array.isArray(rawRows) || rawRows.length === 0) continue;
      const validCols = schemaMap.get(table);
      if (!validCols || validCols.size === 0) continue;

      let insertedInTable = 0;
      for (const rawRow of rawRows) {
        if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
          rowsSkipped += 1;
          continue;
        }
        const entries = Object.entries(rawRow).filter(([k]) => validCols.has(k));
        if (entries.length === 0) {
          rowsSkipped += 1;
          continue;
        }

        const colSql = entries.map(([k]) => quoteIdent(k)).join(', ');
        const placeholders = entries.map(() => '?').join(', ');
        const values = entries.map(([, v]) => deserializeValue(v));
        const sql =
          options.mode === 'merge'
            ? engine === 'postgres'
              ? `INSERT INTO ${quoteIdent(table)} (${colSql}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`
              : `INSERT OR IGNORE INTO ${quoteIdent(table)} (${colSql}) VALUES (${placeholders})`
            : `INSERT INTO ${quoteIdent(table)} (${colSql}) VALUES (${placeholders})`;

        const result = await exec.run(sql, values);
        if (result.changes > 0) {
          rowsInserted += result.changes;
          insertedInTable += result.changes;
        } else {
          rowsSkipped += 1;
        }
      }
      if (insertedInTable > 0 || options.mode === 'replace') {
        tablesRestored += 1;
      }
    }
  });

  return {
    ok: true,
    mode: options.mode,
    durationMs: Math.max(0, Date.now() - startedAt),
    tablesRestored,
    rowsInserted,
    rowsSkipped,
    tablesCleared,
    preRestoreBackupId,
    skippedUnknownTables,
  };
}
