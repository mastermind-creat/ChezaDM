import fs from 'node:fs';
import path from 'node:path';
import { getDefaultExecutor, initDb, isPostgresMode } from './db.ts';

export const FREE_TIER_DB_LIMIT_MB = 500;
export const FREE_TIER_DB_LIMIT_BYTES = FREE_TIER_DB_LIMIT_MB * 1024 * 1024;
export const DB_WARNING_THRESHOLD_PCT = 80;
export const DB_CRITICAL_THRESHOLD_PCT = 95;

export interface SystemTableCount {
  table: string;
  count: number;
}

export interface SystemBackupStatus {
  configured: boolean;
  status: 'ok' | 'warning' | 'error' | 'skipped';
  workflow: string;
  repo: string | null;
  lastRunId: number | null;
  lastRunStatus: string | null;
  conclusion: string | null;
  lastRunAt: number | null;
  htmlUrl: string | null;
  message: string;
}

export interface AdminSystemStatus {
  connectivity: {
    ok: boolean;
    engine: 'postgres' | 'sqlite';
    latencyMs: number;
    error: string | null;
  };
  databaseSize: {
    usedBytes: number | null;
    usedMb: number | null;
    limitMb: number;
    percentUsed: number | null;
    warningThresholdPct: number;
    criticalThresholdPct: number;
    status: 'ok' | 'warning' | 'critical' | 'unknown';
    source: string;
  };
  tableCounts: SystemTableCount[];
  backup: SystemBackupStatus;
  build: {
    buildId: string;
    shortCommit: string;
    version: string;
    nodeVersion: string;
    environment: string;
    uptimeSec: number;
    checkedAt: number;
  };
}

const CORE_TABLES: readonly string[] = [
  'users',
  'user_sessions',
  'rooms',
  'room_members',
  'messages',
  'push_subscriptions',
  'mobile_push_tokens',
  'tip_transactions',
  'paystack_webhook_events',
  'payment_refunds',
  'user_wallets',
  'wallet_ledger',
  'wallet_payouts',
  'themes',
  'theme_versions',
  'user_themes',
  'user_reports',
  'call_logs',
  'admin_announcements',
  'admin_settings',
  'admin_audit_log',
  'bot_configs',
  'bot_prompt_versions',
  'bot_usage_events',
  'scam_rules',
  'scam_trusted_domains',
  'scam_check_events',
  'scam_reports',
  'scam_alerts',
  'business_verifications',
  'chama_configs',
  'chama_ledger_entries',
  'chama_disputes',
];

let cachedPackageVersion: string | null = null;
function readPackageVersion(): string {
  if (cachedPackageVersion) return cachedPackageVersion;
  try {
    const pkgPath = path.resolve(process.cwd(), 'package.json');
    const raw = fs.readFileSync(pkgPath, 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    cachedPackageVersion =
      typeof parsed.version === 'string' && parsed.version.trim()
        ? parsed.version.trim()
        : '0.0.0';
  } catch {
    cachedPackageVersion = '0.0.0';
  }
  return cachedPackageVersion;
}

function resolveBuildCommitSha(): string {
  const fromEnv =
    process.env.RENDER_GIT_COMMIT ||
    process.env.GITHUB_SHA ||
    process.env.APP_BUILD_ID ||
    '';
  if (fromEnv.trim()) return fromEnv.trim();

  try {
    const headPath = path.resolve(process.cwd(), '.git', 'HEAD');
    const head = fs.readFileSync(headPath, 'utf8').trim();
    if (head.startsWith('ref:')) {
      const refRel = head.slice(4).trim();
      const safeRefPath = path.resolve(process.cwd(), '.git', refRel);
      const gitDir = path.resolve(process.cwd(), '.git');
      if (safeRefPath.startsWith(gitDir) && fs.existsSync(safeRefPath)) {
        return fs.readFileSync(safeRefPath, 'utf8').trim();
      }
    } else if (/^[a-f0-9]{7,64}$/i.test(head)) {
      return head;
    }
  } catch {
    // Ignore when .git directory is absent in packaged containers
  }
  return 'local-dev';
}

function classifyDbSize(usedBytes: number | null, source: string): AdminSystemStatus['databaseSize'] {
  if (usedBytes === null || !Number.isFinite(usedBytes) || usedBytes < 0) {
    return {
      usedBytes: null,
      usedMb: null,
      limitMb: FREE_TIER_DB_LIMIT_MB,
      percentUsed: null,
      warningThresholdPct: DB_WARNING_THRESHOLD_PCT,
      criticalThresholdPct: DB_CRITICAL_THRESHOLD_PCT,
      status: 'unknown',
      source,
    };
  }
  const usedMb = Math.round((usedBytes / (1024 * 1024)) * 100) / 100;
  const percentUsed = Math.round((usedBytes / FREE_TIER_DB_LIMIT_BYTES) * 10000) / 100;
  let status: 'ok' | 'warning' | 'critical' = 'ok';
  if (percentUsed >= DB_CRITICAL_THRESHOLD_PCT) {
    status = 'critical';
  } else if (percentUsed >= DB_WARNING_THRESHOLD_PCT) {
    status = 'warning';
  }
  return {
    usedBytes,
    usedMb,
    limitMb: FREE_TIER_DB_LIMIT_MB,
    percentUsed,
    warningThresholdPct: DB_WARNING_THRESHOLD_PCT,
    criticalThresholdPct: DB_CRITICAL_THRESHOLD_PCT,
    status,
    source,
  };
}

async function fetchNightlyBackupStatus(options?: {
  fetchOverride?: typeof fetch;
  githubTokenOverride?: string;
  githubRepoOverride?: string;
}): Promise<SystemBackupStatus> {
  const workflow = 'db-backup.yml';
  const token = (options?.githubTokenOverride ?? process.env.GITHUB_TOKEN ?? '').trim();
  const rawRepo = (
    options?.githubRepoOverride ??
    process.env.GITHUB_BACKUP_REPO ??
    process.env.GITHUB_REPO ??
    ''
  ).trim();
  const repo = rawRepo || (token ? 'mastermind-creat/ChezaDM' : '');

  if (!repo || (!token && !options?.fetchOverride && !process.env.GITHUB_BACKUP_REPO && !process.env.GITHUB_REPO)) {
    return {
      configured: false,
      status: 'skipped',
      workflow,
      repo: null,
      lastRunId: null,
      lastRunStatus: null,
      conclusion: null,
      lastRunAt: null,
      htmlUrl: null,
      message: 'Skipped: configure GITHUB_TOKEN and GITHUB_REPO (owner/repo) to inspect nightly backups.',
    };
  }

  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    return {
      configured: false,
      status: 'error',
      workflow,
      repo: null,
      lastRunId: null,
      lastRunStatus: null,
      conclusion: null,
      lastRunAt: null,
      htmlUrl: null,
      message: 'GITHUB_REPO must use owner/repo format.',
    };
  }

  const doFetch = options?.fetchOverride || fetch;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'ChezaDM-Admin-System-Check',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const res = await doFetch(
      `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/runs?per_page=1`,
      {
        headers,
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) {
      return {
        configured: true,
        status: 'error',
        workflow,
        repo,
        lastRunId: null,
        lastRunStatus: null,
        conclusion: null,
        lastRunAt: null,
        htmlUrl: null,
        message: `GitHub API returned HTTP ${res.status}.`,
      };
    }

    const payload = (await res.json()) as {
      workflow_runs?: Array<{
        id?: number;
        status?: string;
        conclusion?: string | null;
        created_at?: string;
        html_url?: string;
      }>;
    };
    const latest = Array.isArray(payload.workflow_runs) ? payload.workflow_runs[0] : undefined;
    if (!latest) {
      return {
        configured: true,
        status: 'warning',
        workflow,
        repo,
        lastRunId: null,
        lastRunStatus: null,
        conclusion: null,
        lastRunAt: null,
        htmlUrl: null,
        message: 'No runs recorded yet for db-backup.yml.',
      };
    }

    const conclusion = latest.conclusion ? String(latest.conclusion) : null;
    const runStatus = latest.status ? String(latest.status) : null;
    const createdMs = latest.created_at ? Date.parse(latest.created_at) : NaN;
    const status: SystemBackupStatus['status'] =
      conclusion === 'success'
        ? 'ok'
        : conclusion === 'failure' || conclusion === 'timed_out'
          ? 'error'
          : 'warning';

    return {
      configured: true,
      status,
      workflow,
      repo,
      lastRunId: typeof latest.id === 'number' ? latest.id : null,
      lastRunStatus: runStatus,
      conclusion,
      lastRunAt: Number.isFinite(createdMs) ? createdMs : null,
      htmlUrl: typeof latest.html_url === 'string' ? latest.html_url : null,
      message: conclusion
        ? `Latest run concluded with "${conclusion}".`
        : `Latest run is currently "${runStatus || 'queued'}".`,
    };
  } catch (err: any) {
    return {
      configured: true,
      status: 'error',
      workflow,
      repo,
      lastRunId: null,
      lastRunStatus: null,
      conclusion: null,
      lastRunAt: null,
      htmlUrl: null,
      message: err?.message || 'Unable to query GitHub Actions API.',
    };
  }
}

export async function getAdminSystemStatus(options?: {
  fetchOverride?: typeof fetch;
  githubTokenOverride?: string;
  githubRepoOverride?: string;
}): Promise<AdminSystemStatus> {
  await initDb();
  const exec = getDefaultExecutor();
  const engine: 'postgres' | 'sqlite' = isPostgresMode() ? 'postgres' : 'sqlite';

  let connectivityOk = true;
  let connectivityError: string | null = null;
  const t0 = Date.now();
  try {
    await exec.get('SELECT 1 AS ok');
  } catch (err: any) {
    connectivityOk = false;
    connectivityError = err?.message || 'Database health probe failed.';
  }
  const latencyMs = Math.max(0, Date.now() - t0);

  let usedBytes: number | null = null;
  let sizeSource = engine === 'postgres' ? 'pg_database_size' : 'sqlite_file';
  if (connectivityOk) {
    try {
      if (engine === 'postgres') {
        const sizeRow = await exec.get<{ size_bytes: number | string }>(
          'SELECT pg_database_size(current_database()) AS size_bytes'
        );
        usedBytes = sizeRow ? Number(sizeRow.size_bytes) : null;
      } else {
        const dbList = await exec.all<{ name: string; file: string }>('PRAGMA database_list');
        const mainDb = dbList.find((d) => d.name === 'main');
        const filePath = mainDb?.file ? String(mainDb.file) : '';
        if (!filePath) {
          sizeSource = 'sqlite_memory';
          usedBytes = 0;
        } else if (fs.existsSync(filePath)) {
          let total = fs.statSync(filePath).size;
          const walPath = `${filePath}-wal`;
          if (fs.existsSync(walPath)) {
            total += fs.statSync(walPath).size;
          }
          usedBytes = total;
        }
      }
    } catch {
      usedBytes = null;
    }
  }

  const tableCounts: SystemTableCount[] = [];
  if (connectivityOk) {
    for (const table of CORE_TABLES) {
      try {
        const row = await exec.get<{ cnt: number | string }>(`SELECT COUNT(*) AS cnt FROM ${table}`);
        tableCounts.push({ table, count: Number(row?.cnt || 0) });
      } catch {
        // Skip tables unavailable in minimal/partial schemas
      }
    }
  }

  const backup = await fetchNightlyBackupStatus(options);
  const fullSha = resolveBuildCommitSha();
  const shortCommit = fullSha === 'local-dev' ? fullSha : fullSha.slice(0, 12);

  return {
    connectivity: {
      ok: connectivityOk,
      engine,
      latencyMs,
      error: connectivityError,
    },
    databaseSize: classifyDbSize(usedBytes, sizeSource),
    tableCounts,
    backup,
    build: {
      buildId: fullSha,
      shortCommit,
      version: readPackageVersion(),
      nodeVersion: process.version,
      environment: process.env.NODE_ENV || 'development',
      uptimeSec: Math.round(process.uptime()),
      checkedAt: Date.now(),
    },
  };
}
