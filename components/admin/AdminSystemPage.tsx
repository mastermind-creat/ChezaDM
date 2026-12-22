import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FileDown,
  GitBranch,
  HardDrive,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import {
  adminDownloadFile,
  adminFetch,
  uploadDbRestoreArchive,
  type AdminDbOpsOverview,
  type AdminSystemStatusData,
  type DbBackupMode,
  type DbBackupVerifyResult,
  type DbMaintenanceAction,
  type DbMaintenanceResult,
  type DbRestoreMode,
  type DbRestoreResult,
  type StoredDbBackupMeta,
} from './adminApi';
import { ErrorState, TableSkeleton } from './ui';

type SystemTab = 'health' | 'database';

interface AdminSystemPageProps {
  permissions: string[];
  withReauth: <T>(fn: () => Promise<T>) => Promise<T>;
  onToast: (t: { kind: 'success' | 'error' | 'info'; title: string; body?: string }) => void;
}

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return 'Unavailable';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUptime(sec: number): string {
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m ${sec % 60}s`;
}

export const AdminSystemPage: React.FC<AdminSystemPageProps> = ({
  permissions,
  withReauth,
  onToast,
}) => {
  const canManageDb = useMemo(() => permissions.includes('settings:write'), [permissions]);

  const [tab, setTab] = useState<SystemTab>('health');
  const [data, setData] = useState<AdminSystemStatusData | null>(null);
  const [dbOps, setDbOps] = useState<AdminDbOpsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [dbLoading, setDbLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Backup creator state
  const [backupMode, setBackupMode] = useState<DbBackupMode>('lightweight');
  const [backupNote, setBackupNote] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [exportingDirect, setExportingDirect] = useState(false);

  // Per-item action state
  const [busyBackupId, setBusyBackupId] = useState<string | null>(null);
  const [verifyMap, setVerifyMap] = useState<Record<string, DbBackupVerifyResult>>({});
  const [deleteTarget, setDeleteTarget] = useState<StoredDbBackupMeta | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Restore modal state (stored snapshot OR uploaded file)
  const [restoreTarget, setRestoreTarget] = useState<
    { kind: 'stored'; meta: StoredDbBackupMeta } | { kind: 'upload'; file: File } | null
  >(null);
  const [restoreMode, setRestoreMode] = useState<DbRestoreMode>('merge');
  const [restoreConfirm, setRestoreConfirm] = useState('');
  const [restoring, setRestoring] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  // Maintenance state
  const [runningMaint, setRunningMaint] = useState<DbMaintenanceAction | null>(null);
  const [lastMaintResult, setLastMaintResult] = useState<DbMaintenanceResult | null>(null);

  // Table explorer state
  const [tableFilter, setTableFilter] = useState('');
  const [exportingTable, setExportingTable] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch<AdminSystemStatusData>('/api/admin/system');
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load system status.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDbOps = useCallback(async () => {
    setDbLoading(true);
    try {
      const res = await adminFetch<AdminDbOpsOverview>('/api/admin/system/db');
      setDbOps(res);
    } catch (err: any) {
      onToast({
        kind: 'error',
        title: 'Database tools unavailable',
        body: err?.message || 'Could not load database operations.',
      });
    } finally {
      setDbLoading(false);
    }
  }, [onToast]);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadStatus(), loadDbOps()]);
  }, [loadStatus, loadDbOps]);

  useEffect(() => {
    void loadStatus();
    void loadDbOps();
  }, [loadStatus, loadDbOps]);

  const handleCreateBackup = async () => {
    if (!canManageDb || creatingBackup) return;
    setCreatingBackup(true);
    try {
      const res = await withReauth(() =>
        adminFetch<{ backup: StoredDbBackupMeta }>('/api/admin/system/db/backups', {
          method: 'POST',
          body: JSON.stringify({ mode: backupMode, note: backupNote.trim() }),
        })
      );
      setBackupNote('');
      onToast({
        kind: 'success',
        title: 'Snapshot created',
        body: `${res.backup.totalRows.toLocaleString()} rows · ${formatBytes(res.backup.sizeBytes)}`,
      });
      await loadDbOps();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Backup failed', body: err?.message || 'Try again.' });
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleDirectExport = async () => {
    if (!canManageDb || exportingDirect) return;
    setExportingDirect(true);
    try {
      await withReauth(() =>
        adminDownloadFile(
          `/api/admin/system/db/export?format=json.gz&mode=${encodeURIComponent(backupMode)}`,
          `chezadm-db-${backupMode}.json.gz`
        )
      );
      onToast({ kind: 'success', title: 'Export downloaded', body: 'Compressed snapshot saved.' });
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Export failed', body: err?.message || 'Try again.' });
    } finally {
      setExportingDirect(false);
    }
  };

  const handleVerifyBackup = async (meta: StoredDbBackupMeta) => {
    if (!canManageDb || busyBackupId) return;
    setBusyBackupId(meta.id);
    try {
      const result = await adminFetch<DbBackupVerifyResult>(
        `/api/admin/system/db/backups/${encodeURIComponent(meta.id)}/verify`,
        { method: 'POST' }
      );
      setVerifyMap((prev) => ({ ...prev, [meta.id]: result }));
      onToast({
        kind: result.ok ? 'success' : 'error',
        title: result.ok ? 'Integrity verified' : 'Verification failed',
        body: result.ok
          ? `${result.tableCount} tables · ${result.totalRows.toLocaleString()} rows match SHA-256.`
          : result.error || 'Archive failed verification.',
      });
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Verify failed', body: err?.message || 'Try again.' });
    } finally {
      setBusyBackupId(null);
    }
  };

  const handleDownloadBackup = async (meta: StoredDbBackupMeta) => {
    if (!canManageDb || busyBackupId) return;
    setBusyBackupId(meta.id);
    try {
      await withReauth(() =>
        adminDownloadFile(
          `/api/admin/system/db/backups/${encodeURIComponent(meta.id)}/download`,
          meta.filename
        )
      );
      onToast({ kind: 'success', title: 'Downloaded', body: meta.filename });
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Download failed', body: err?.message || 'Try again.' });
    } finally {
      setBusyBackupId(null);
    }
  };

  const handleDeleteBackup = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await withReauth(() =>
        adminFetch(`/api/admin/system/db/backups/${encodeURIComponent(deleteTarget.id)}`, {
          method: 'DELETE',
        })
      );
      onToast({ kind: 'success', title: 'Snapshot deleted', body: deleteTarget.filename });
      setDeleteTarget(null);
      await loadDbOps();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Delete failed', body: err?.message || 'Try again.' });
    } finally {
      setDeleting(false);
    }
  };

  const handleRunMaintenance = async (action: DbMaintenanceAction) => {
    if (!canManageDb || runningMaint) return;
    setRunningMaint(action);
    try {
      const result = await withReauth(() =>
        adminFetch<DbMaintenanceResult>('/api/admin/system/db/maintenance', {
          method: 'POST',
          body: JSON.stringify({ action }),
        })
      );
      setLastMaintResult(result);
      onToast({
        kind: result.ok ? 'success' : 'error',
        title: result.ok ? 'Maintenance completed' : 'Issues detected',
        body: result.summary,
      });
      await refreshAll();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Operation failed', body: err?.message || 'Try again.' });
    } finally {
      setRunningMaint(null);
    }
  };

  const handleExecuteRestore = async () => {
    if (!restoreTarget || restoring || restoreConfirm.trim() !== 'RESTORE') return;
    setRestoring(true);
    try {
      let result: DbRestoreResult;
      if (restoreTarget.kind === 'stored') {
        result = await withReauth(() =>
          adminFetch<DbRestoreResult>('/api/admin/system/db/restore', {
            method: 'POST',
            body: JSON.stringify({
              backupId: restoreTarget.meta.id,
              mode: restoreMode,
              confirmPhrase: restoreConfirm.trim(),
            }),
          })
        );
      } else {
        result = await withReauth(() =>
          uploadDbRestoreArchive(restoreTarget.file, restoreMode, restoreConfirm.trim())
        );
      }
      onToast({
        kind: 'success',
        title: 'Database restored',
        body: `${result.rowsInserted.toLocaleString()} inserted · ${result.rowsSkipped.toLocaleString()} skipped (${result.durationMs} ms)`,
      });
      setRestoreTarget(null);
      setRestoreConfirm('');
      await refreshAll();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Restore failed', body: err?.message || 'Transaction rolled back.' });
    } finally {
      setRestoring(false);
    }
  };

  const handleExportTableCsv = async (table: string) => {
    if (!canManageDb || exportingTable) return;
    setExportingTable(table);
    try {
      await withReauth(() =>
        adminDownloadFile(
          `/api/admin/system/db/export?format=csv&table=${encodeURIComponent(table)}`,
          `chezadm-${table}.csv`
        )
      );
      onToast({ kind: 'success', title: 'CSV exported', body: table });
    } catch (err: any) {
      onToast({ kind: 'error', title: 'CSV export failed', body: err?.message || 'Try again.' });
    } finally {
      setExportingTable(null);
    }
  };

  const filteredTables = useMemo(() => {
    const q = tableFilter.trim().toLowerCase();
    const list = dbOps?.tables || [];
    if (!q) return list;
    return list.filter((t) => t.table.toLowerCase().includes(q));
  }, [dbOps?.tables, tableFilter]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-52 rounded-lg bg-slate-800/80 animate-pulse" />
        <TableSkeleton rows={6} cols={3} />
      </div>
    );
  }

  if (error && !data) {
    return <ErrorState title="System health unavailable" message={error} onRetry={() => void loadStatus()} />;
  }

  if (!data) return null;

  const pct = data.databaseSize.percentUsed ?? 0;
  const clampedPct = Math.min(100, Math.max(0, pct));
  const barTone =
    data.databaseSize.status === 'critical'
      ? 'bg-rose-500'
      : data.databaseSize.status === 'warning'
        ? 'bg-amber-400'
        : 'bg-emerald-500';

  const maintenanceItems: Array<{
    action: DbMaintenanceAction;
    label: string;
    detail: string;
    count?: number;
    tone: string;
  }> = [
    {
      action: 'prune_expired_sessions',
      label: 'Prune expired sessions',
      detail: 'Clears signed-out or timed-out session tokens.',
      count: dbOps?.cleanupCandidates.expiredSessions ?? 0,
      tone: 'text-sky-400',
    },
    {
      action: 'prune_expired_moments',
      label: 'Prune expired moments',
      detail: 'Removes 24h moments past expiry time.',
      count: dbOps?.cleanupCandidates.expiredMoments ?? 0,
      tone: 'text-violet-400',
    },
    {
      action: 'prune_used_otps',
      label: 'Clean old OTP codes',
      detail: 'Removes used or expired password reset codes.',
      count: dbOps?.cleanupCandidates.usedOrExpiredOtps ?? 0,
      tone: 'text-amber-400',
    },
    {
      action: 'vacuum_analyze',
      label: data.connectivity.engine === 'postgres' ? 'VACUUM (ANALYZE)' : 'VACUUM & Optimize',
      detail: 'Reclaims dead space and refreshes query planner stats.',
      tone: 'text-emerald-400',
    },
    {
      action: 'integrity_check',
      label: 'Run integrity check',
      detail:
        data.connectivity.engine === 'postgres'
          ? 'Verifies every public table is readable.'
          : 'Runs SQLite PRAGMA integrity_check.',
      tone: 'text-cyan-400',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header + Sub-tabs */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">System Health & Database</h1>
          <p className="text-sm text-slate-400">
            Diagnostics, on-demand backups, verified restores, maintenance, and CSV exports.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => setTab('health')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === 'health' ? 'bg-sky-500 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setTab('database')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === 'database' ? 'bg-sky-500 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              Database Ops
            </button>
          </div>
          <button
            type="button"
            onClick={() => void refreshAll()}
            disabled={loading || dbLoading}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || dbLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* ============================ OVERVIEW TAB ============================ */}
      {tab === 'health' && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {/* DB Connectivity */}
            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Database className="w-4 h-4 text-sky-400" />
                  Database Connectivity
                </span>
                {data.connectivity.ok ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                    <CheckCircle2 className="w-3 h-3" /> Connected
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
                    <AlertTriangle className="w-3 h-3" /> Error
                  </span>
                )}
              </div>
              <div className="text-lg font-bold text-white uppercase">{data.connectivity.engine}</div>
              <div className="text-xs text-slate-400">
                {data.connectivity.ok
                  ? `SELECT 1 latency: ${data.connectivity.latencyMs} ms`
                  : data.connectivity.error || 'Connection probe failed'}
              </div>
            </div>

            {/* DB Storage */}
            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <HardDrive className="w-4 h-4 text-amber-400" />
                  Storage vs 500 MB Tier
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    data.databaseSize.status === 'critical'
                      ? 'bg-rose-500/15 text-rose-300'
                      : data.databaseSize.status === 'warning'
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-300'
                  }`}
                >
                  {data.databaseSize.percentUsed !== null ? `${data.databaseSize.percentUsed}%` : 'Unknown'}
                </span>
              </div>
              <div className="text-lg font-bold text-white">
                {formatBytes(data.databaseSize.usedBytes)}{' '}
                <span className="text-xs font-normal text-slate-400">/ {data.databaseSize.limitMb} MB</span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                <div className={`h-full transition-all ${barTone}`} style={{ width: `${clampedPct}%` }} />
              </div>
              <div className="text-[11px] text-slate-400">
                Warning at {data.databaseSize.warningThresholdPct}% (400 MB) · Critical at{' '}
                {data.databaseSize.criticalThresholdPct}%
              </div>
            </div>

            {/* Nightly Backup */}
            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Nightly Backup
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    data.backup.status === 'ok'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : data.backup.status === 'error'
                        ? 'bg-rose-500/15 text-rose-300'
                        : data.backup.status === 'warning'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {data.backup.configured
                    ? data.backup.conclusion || data.backup.lastRunStatus || data.backup.status
                    : 'Skipped'}
                </span>
              </div>
              <div className="text-sm font-semibold text-white truncate">{data.backup.workflow}</div>
              <div className="text-xs text-slate-400 leading-relaxed">
                {data.backup.message}
                {data.backup.lastRunAt && (
                  <div className="mt-1 text-[11px] text-slate-500">
                    Last run: {new Date(data.backup.lastRunAt).toLocaleString()}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setTab('database')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-sky-400 hover:text-sky-300"
                >
                  Open Database Ops →
                </button>
                {data.backup.htmlUrl && (
                  <a
                    href={data.backup.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400 hover:text-slate-200"
                  >
                    Workflow <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>

            {/* Build Metadata */}
            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <GitBranch className="w-4 h-4 text-violet-400" />
                  Build & Runtime
                </span>
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-300">
                  v{data.build.version}
                </span>
              </div>
              <div className="text-lg font-bold font-mono text-white truncate" title={data.build.buildId}>
                {data.build.shortCommit}
              </div>
              <div className="text-xs text-slate-400 space-y-0.5">
                <div>
                  Env: {data.build.environment} · {data.build.nodeVersion}
                </div>
                <div className="inline-flex items-center gap-1">
                  <Activity className="w-3 h-3 text-slate-500" />
                  Uptime: {formatUptime(data.build.uptimeSec)}
                </div>
              </div>
            </div>
          </div>

          {(data.databaseSize.status === 'warning' || data.databaseSize.status === 'critical') && (
            <div
              role="alert"
              className={`rounded-2xl border p-4 flex items-start gap-3 ${
                data.databaseSize.status === 'critical'
                  ? 'border-rose-500/40 bg-rose-950/30 text-rose-200'
                  : 'border-amber-500/40 bg-amber-950/30 text-amber-200'
              }`}
            >
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="text-sm">
                <p className="font-semibold">
                  Database storage is at {data.databaseSize.percentUsed}% of the {data.databaseSize.limitMb} MB free-tier quota
                </p>
                <p className="text-xs opacity-85 mt-1">
                  Open Database Ops to prune expired sessions, moments, and OTPs or run VACUUM.
                </p>
              </div>
            </div>
          )}

          {/* Table Row Counts */}
          <div className="rounded-2xl border border-slate-800 bg-[#11192B] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Server className="w-4 h-4 text-sky-400" />
                Table Row Counts
              </div>
              <span className="text-xs text-slate-400">{data.tableCounts.length} tracked tables</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:gap-px bg-slate-800/70">
              {data.tableCounts.map((item) => (
                <div
                  key={item.table}
                  className="flex items-center justify-between px-4 py-3 bg-[#11192B] text-sm"
                >
                  <span className="font-mono text-xs text-slate-300">{item.table}</span>
                  <span className="font-semibold tabular-nums text-white">
                    {item.count.toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* ============================ DATABASE OPS TAB ============================ */}
      {tab === 'database' && (
        <div className="space-y-6">
          {!canManageDb && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-950/30 p-4 flex items-center gap-3 text-sm text-amber-200">
              <Lock className="w-5 h-5 shrink-0" />
              <div>
                <p className="font-semibold">Read-only view</p>
                <p className="text-xs opacity-85">
                  Creating backups, exporting tables, running maintenance, and restoring require Super Admin permissions.
                </p>
              </div>
            </div>
          )}

          {dbOps?.ephemeralStorageWarning && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-950/25 p-4 flex items-start gap-3 text-sm text-amber-200">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed">
                <span className="font-semibold">Ephemeral disk notice:</span> Snapshots saved on this host may clear after redeploy unless{' '}
                <code className="font-mono bg-amber-500/20 px-1 rounded">DB_BACKUPS_DIR</code> points to a persistent disk. Use{' '}
                <strong>Download</strong> to keep an off-server copy.
              </div>
            </div>
          )}

          {/* Create Backup + Restore from File */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-[#11192B] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Archive className="w-4 h-4 text-sky-400" />
                  <h2 className="text-sm font-bold text-white">Create Backup Snapshot</h2>
                </div>
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-slate-300">
                  {dbOps?.engine || data.connectivity.engine}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setBackupMode('lightweight')}
                  className={`rounded-xl border p-3 text-left transition-colors ${
                    backupMode === 'lightweight'
                      ? 'border-sky-500 bg-sky-500/10'
                      : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-bold text-white">Lightweight (Recommended)</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    All rows & settings; skips heavy binary media blobs for fast snapshots.
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setBackupMode('full')}
                  className={`rounded-xl border p-3 text-left transition-colors ${
                    backupMode === 'full'
                      ? 'border-sky-500 bg-sky-500/10'
                      : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-bold text-white">Full Archive</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Includes binary media columns (moments, uploads) encoded in base64.
                  </div>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={backupNote}
                  onChange={(e) => setBackupNote(e.target.value.slice(0, 240))}
                  placeholder="Optional label (e.g. Before v2.6 migration)…"
                  disabled={!canManageDb || creatingBackup}
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-sky-500 disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={!canManageDb || creatingBackup}
                  onClick={() => void handleCreateBackup()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 hover:bg-sky-400 px-4 py-2 text-xs font-bold text-white disabled:opacity-50 shrink-0"
                >
                  {creatingBackup ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Archive className="w-3.5 h-3.5" />
                  )}
                  Save Snapshot
                </button>
                <button
                  type="button"
                  disabled={!canManageDb || exportingDirect}
                  onClick={() => void handleDirectExport()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 disabled:opacity-50 shrink-0"
                >
                  {exportingDirect ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  Download Direct
                </button>
              </div>
            </div>

            {/* Upload Archive to Restore */}
            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-5 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <Upload className="w-4 h-4 text-emerald-400" />
                  <h2 className="text-sm font-bold text-white">Restore from File</h2>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Upload a <code className="font-mono text-slate-300">.json.gz</code> or{' '}
                  <code className="font-mono text-slate-300">.json</code> archive (max{' '}
                  {dbOps?.maxRestoreUploadMb ?? 50} MB). Replace mode saves a safety snapshot first.
                </p>
              </div>

              <input
                ref={uploadInputRef}
                type="file"
                accept=".gz,.json,application/gzip,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setRestoreMode('merge');
                  setRestoreConfirm('');
                  setRestoreTarget({ kind: 'upload', file });
                }}
              />
              <button
                type="button"
                disabled={!canManageDb}
                onClick={() => uploadInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-dashed border-emerald-500/50 bg-emerald-500/10 hover:bg-emerald-500/15 px-4 py-3 text-xs font-bold text-emerald-300 disabled:opacity-45"
              >
                <Upload className="w-4 h-4" />
                Select Backup Archive
              </button>
            </div>
          </div>

          {/* Stored Snapshots Table */}
          <div className="rounded-2xl border border-slate-800 bg-[#11192B] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Stored Snapshots
              </div>
              <span className="text-xs text-slate-400">
                {dbOps?.backups.length ?? 0} saved in {dbOps?.backupsDirLabel || 'data/backups'}
              </span>
            </div>

            {!dbOps || dbOps.backups.length === 0 ? (
              <div className="px-6 py-10 text-center space-y-1.5">
                <Archive className="w-6 h-6 text-slate-600 mx-auto" />
                <p className="text-sm font-medium text-slate-300">No snapshots yet</p>
                <p className="text-xs text-slate-500">
                  Create your first snapshot above to enable verification, download, and point-in-time restore.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900/70 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Snapshot</th>
                      <th className="px-4 py-2.5 font-semibold">Type</th>
                      <th className="px-4 py-2.5 font-semibold">Data</th>
                      <th className="px-4 py-2.5 font-semibold">Size</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {dbOps.backups.map((b) => {
                      const v = verifyMap[b.id];
                      const isBusy = busyBackupId === b.id;
                      return (
                        <tr key={b.id} className="hover:bg-slate-900/40">
                          <td className="px-4 py-3">
                            <div className="font-mono text-white font-semibold truncate max-w-[240px]" title={b.filename}>
                              {new Date(b.createdAt).toLocaleString()}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate max-w-[260px]">
                              by {b.createdBy}
                              {b.note ? ` · ${b.note}` : ''}
                            </div>
                            {v && (
                              <div
                                className={`mt-1 inline-flex items-center gap-1 text-[10px] font-semibold ${
                                  v.ok ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {v.ok ? (
                                  <CheckCircle2 className="w-3 h-3" />
                                ) : (
                                  <AlertTriangle className="w-3 h-3" />
                                )}
                                {v.ok
                                  ? `SHA-256 verified (${b.checksumSha256.slice(0, 8)}…)`
                                  : v.error || 'Verification failed'}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                  b.mode === 'full'
                                    ? 'bg-violet-500/20 text-violet-300'
                                    : 'bg-sky-500/20 text-sky-300'
                                }`}
                              >
                                {b.mode === 'full' ? 'Full' : 'Light'}
                              </span>
                              {b.kind === 'pre_restore' && (
                                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                                  Safety
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5 uppercase">
                              {b.engine} · v{b.appVersion}
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap tabular-nums text-slate-300">
                            <div>{b.totalRows.toLocaleString()} rows</div>
                            <div className="text-[11px] text-slate-500">{b.tableCount} tables</div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap tabular-nums text-slate-300">
                            <div>{formatBytes(b.sizeBytes)}</div>
                            <div className="text-[10px] text-slate-500">
                              raw {formatBytes(b.uncompressedBytes)}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={!canManageDb || isBusy}
                                onClick={() => void handleVerifyBackup(b)}
                                title="Verify checksum"
                                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-45"
                              >
                                {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Verify'}
                              </button>
                              <button
                                type="button"
                                disabled={!canManageDb || isBusy}
                                onClick={() => void handleDownloadBackup(b)}
                                title="Download .json.gz"
                                className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-200 hover:bg-slate-800 disabled:opacity-45"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={!canManageDb || isBusy}
                                onClick={() => {
                                  setRestoreMode('merge');
                                  setRestoreConfirm('');
                                  setRestoreTarget({ kind: 'stored', meta: b });
                                }}
                                title="Restore from snapshot"
                                className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-1.5 text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-45"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={!canManageDb || isBusy}
                                onClick={() => setDeleteTarget(b)}
                                title="Delete snapshot"
                                className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 disabled:opacity-45"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Maintenance Actions */}
          <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wrench className="w-4 h-4 text-amber-400" />
                <h2 className="text-sm font-bold text-white">Maintenance Operations</h2>
              </div>
              {lastMaintResult && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    lastMaintResult.ok
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-rose-500/15 text-rose-300'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  {lastMaintResult.summary} ({lastMaintResult.durationMs} ms)
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {maintenanceItems.map((item) => {
                const isRunning = runningMaint === item.action;
                return (
                  <div
                    key={item.action}
                    className="rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs font-bold ${item.tone}`}>{item.label}</span>
                        {typeof item.count === 'number' && (
                          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-bold tabular-nums text-slate-300">
                            {item.count.toLocaleString()}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">{item.detail}</p>
                    </div>
                    <button
                      type="button"
                      disabled={!canManageDb || runningMaint !== null}
                      onClick={() => void handleRunMaintenance(item.action)}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 py-1.5 text-xs font-semibold text-white disabled:opacity-45"
                    >
                      {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                      {isRunning ? 'Running…' : 'Run'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Table Explorer & Safe CSV Export */}
          <div className="rounded-2xl border border-slate-800 bg-[#11192B] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Server className="w-4 h-4 text-sky-400" />
                Tables & CSV Export
                <span className="text-xs font-normal text-slate-500">
                  (sensitive hash columns omitted)
                </span>
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={tableFilter}
                  onChange={(e) => setTableFilter(e.target.value)}
                  placeholder="Filter tables…"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/70 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-sky-500"
                />
              </div>
            </div>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-800/70">
              {filteredTables.map((t) => (
                <div
                  key={t.table}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-slate-900/40"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="font-mono text-slate-200 truncate">{t.table}</span>
                    {t.hasBinaryColumns && (
                      <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300 shrink-0">
                        BLOB
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    {t.deadTuples !== null && t.deadTuples > 0 && (
                      <span className="text-[11px] text-amber-400 tabular-nums">
                        {t.deadTuples.toLocaleString()} dead
                      </span>
                    )}
                    <span className="font-semibold tabular-nums text-white w-16 text-right">
                      {t.rowCount.toLocaleString()}
                    </span>
                    <button
                      type="button"
                      disabled={!canManageDb || exportingTable !== null}
                      onClick={() => void handleExportTableCsv(t.table)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 disabled:opacity-45"
                    >
                      {exportingTable === t.table ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <FileDown className="w-3 h-3" />
                      )}
                      CSV
                    </button>
                  </div>
                </div>
              ))}
              {filteredTables.length === 0 && (
                <div className="px-4 py-8 text-center text-xs text-slate-500">
                  No matching tables.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Restore Confirmation Modal */}
      {restoreTarget && (
        <div
          className="fixed inset-0 z-[300] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !restoring && setRestoreTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Restore database"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#11192B] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-emerald-400" />
                  Restore Database
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 truncate max-w-[300px]">
                  {restoreTarget.kind === 'stored'
                    ? restoreTarget.meta.filename
                    : restoreTarget.file.name}
                </p>
              </div>
              <button
                type="button"
                disabled={restoring}
                onClick={() => setRestoreTarget(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Restore Mode
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRestoreMode('merge')}
                  className={`rounded-xl border p-2.5 text-left ${
                    restoreMode === 'merge'
                      ? 'border-emerald-500 bg-emerald-500/10'
                      : 'border-slate-800 bg-slate-900/60'
                  }`}
                >
                  <div className="text-xs font-bold text-white">Merge (Safe)</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    Adds missing rows; skips conflicts.
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setRestoreMode('replace')}
                  className={`rounded-xl border p-2.5 text-left ${
                    restoreMode === 'replace'
                      ? 'border-rose-500 bg-rose-500/10'
                      : 'border-slate-800 bg-slate-900/60'
                  }`}
                >
                  <div className="text-xs font-bold text-white">Replace</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    Saves safety backup, clears, reloads.
                  </div>
                </button>
              </div>
            </div>

            {restoreMode === 'replace' && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-[11px] text-rose-200 leading-relaxed">
                Existing rows in restored tables will be replaced inside an atomic transaction. An automatic safety snapshot is saved first.
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs text-slate-300">
                Type <strong className="font-mono text-white">RESTORE</strong> to confirm
              </label>
              <input
                type="text"
                value={restoreConfirm}
                onChange={(e) => setRestoreConfirm(e.target.value)}
                placeholder="RESTORE"
                autoComplete="off"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={restoring}
                onClick={() => setRestoreTarget(null)}
                className="rounded-xl border border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={restoring || restoreConfirm.trim() !== 'RESTORE'}
                onClick={() => void handleExecuteRestore()}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-45 ${
                  restoreMode === 'replace'
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                {restoring && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {restoring ? 'Restoring…' : 'Confirm Restore'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Snapshot Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[300] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !deleting && setDeleteTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Delete snapshot"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#11192B] p-5 space-y-4 shadow-2xl"
          >
            <div className="space-y-1">
              <h3 className="text-base font-bold text-white">Delete snapshot?</h3>
              <p className="text-xs text-slate-400 break-all">{deleteTarget.filename}</p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDeleteBackup()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-45"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
