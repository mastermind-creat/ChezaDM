import React, { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { adminDownloadCsv, adminFetch, type AuditEntry } from './adminApi';
import { DataTable, type DataTableColumn } from './ui';

export const AdminAuditPage: React.FC<{
  onToast?: (t: { kind: 'success' | 'error' | 'info'; title: string; body?: string }) => void;
}> = ({ onToast }) => {
  const [items, setItems] = useState<AuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [search, setSearch] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [targetFilter, setTargetFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buildQueryParams = useCallback(
    (includePaging: boolean) => {
      const qs = new URLSearchParams();
      if (includePaging) {
        qs.set('page', String(page));
        qs.set('pageSize', String(pageSize));
      }
      if (search.trim()) qs.set('q', search.trim());
      if (actorFilter.trim()) qs.set('actor', actorFilter.trim());
      if (actionFilter.trim()) qs.set('action', actionFilter.trim());
      if (targetFilter.trim()) qs.set('target', targetFilter.trim());
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);
      return qs;
    },
    [page, pageSize, search, actorFilter, actionFilter, targetFilter, dateFrom, dateTo]
  );

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildQueryParams(true);
      const data = await adminFetch<{ items: AuditEntry[]; total: number }>(
        `/api/admin/audit?${qs.toString()}`
      );
      setItems(data.items);
      setTotal(data.total);
    } catch (err: any) {
      setError(err?.message || 'Failed to load audit log.');
    } finally {
      setLoading(false);
    }
  }, [buildQueryParams]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const qs = buildQueryParams(false);
      await adminDownloadCsv(`/api/admin/audit/export?${qs.toString()}`, 'chezadm-audit-log.csv');
      onToast?.({ kind: 'success', title: 'Audit log exported to CSV' });
    } catch (err: any) {
      onToast?.({ kind: 'error', title: 'CSV export failed', body: err?.message });
    } finally {
      setExporting(false);
    }
  };

  const columns: DataTableColumn<AuditEntry>[] = [
    {
      key: 'at',
      label: 'Time',
      render: (e) => <span className="text-slate-400 whitespace-nowrap">{new Date(e.at).toLocaleString()}</span>,
    },
    {
      key: 'actor',
      label: 'Actor',
      render: (e) => (
        <span className="font-semibold text-slate-100">@{e.actorUsername || e.actorId}</span>
      ),
    },
    {
      key: 'action',
      label: 'Action',
      render: (e) => (
        <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 font-mono text-[11px] text-sky-300">
          {e.action}
        </span>
      ),
    },
    {
      key: 'target',
      label: 'Target',
      render: (e) => (
        <span className="text-slate-300 font-mono text-[11px]">
          {e.targetType}:{e.targetId || '—'}
        </span>
      ),
    },
    {
      key: 'changes',
      label: 'Details (Redacted)',
      render: (e) => (
        <span className="text-[11px] text-slate-400 font-mono line-clamp-2 max-w-xs">
          {e.afterJson || e.beforeJson || '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100 tracking-tight">Audit Log</h1>
          <p className="text-xs text-slate-400 mt-1">
            Append-only record of admin writes, PII reveals, and report message views with secrets redacted.
          </p>
        </div>

        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExportCsv()}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-700 bg-[#11192B] hover:bg-white/5 text-xs font-semibold text-slate-100 disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5 text-sky-400" />
          <span>{exporting ? 'Exporting…' : 'Export CSV'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        <input
          type="text"
          aria-label="Filter by actor"
          placeholder="Actor username or ID…"
          value={actorFilter}
          onChange={(e) => {
            setActorFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl bg-[#11192B] border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
        />
        <input
          type="text"
          aria-label="Filter by action"
          placeholder="Action (e.g. user.pii_reveal)…"
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl bg-[#11192B] border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
        />
        <input
          type="text"
          aria-label="Filter by target"
          placeholder="Target type or ID…"
          value={targetFilter}
          onChange={(e) => {
            setTargetFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl bg-[#11192B] border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
        />
        <input
          type="date"
          aria-label="Audit from date"
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value);
            setPage(1);
          }}
          className="rounded-xl bg-[#11192B] border border-slate-800 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
        />
        <input
          type="date"
          aria-label="Audit to date"
          value={dateTo}
          onChange={(e) => {
            setDateTo(e.target.value);
            setPage(1);
          }}
          className="rounded-xl bg-[#11192B] border border-slate-800 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
        />
      </div>

      <DataTable
        columns={columns}
        rows={items}
        rowKey={(e) => e.id}
        total={total}
        page={page}
        pageSize={pageSize}
        loading={loading}
        error={error}
        searchValue={search}
        searchPlaceholder="Quick search across actor, action, or target…"
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        onPageChange={setPage}
        onRetry={loadAudit}
      />
    </div>
  );
};
