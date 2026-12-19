import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  GitBranch,
  HardDrive,
  RefreshCw,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { adminFetch, type AdminSystemStatusData } from './adminApi';
import { ErrorState, TableSkeleton } from './ui';

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return 'Unavailable';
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

export const AdminSystemPage: React.FC = () => {
  const [data, setData] = useState<AdminSystemStatusData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">System Health & Diagnostics</h1>
          <p className="text-sm text-slate-400">
            Database connectivity, free-tier storage headroom (500 MB cap), row counts, nightly backups, and build info.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Status
        </button>
      </div>

      {/* Top KPI Cards */}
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
              {data.backup.configured ? data.backup.conclusion || data.backup.lastRunStatus || data.backup.status : 'Skipped'}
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
          {data.backup.htmlUrl && (
            <a
              href={data.backup.htmlUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-sky-400 hover:text-sky-300"
            >
              View workflow run <ExternalLink className="w-3 h-3" />
            </a>
          )}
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
            <div>Env: {data.build.environment} · {data.build.nodeVersion}</div>
            <div className="inline-flex items-center gap-1">
              <Activity className="w-3 h-3 text-slate-500" />
              Uptime: {formatUptime(data.build.uptimeSec)}
            </div>
          </div>
        </div>
      </div>

      {/* Warning banner when >= 80% of 500MB limit */}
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
              Consider tightening message expiry hours under Operations, pruning old expired sessions, or upgrading the Postgres plan.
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
    </div>
  );
};
