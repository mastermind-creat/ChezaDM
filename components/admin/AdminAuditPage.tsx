import React, { useCallback, useEffect, useState } from 'react';
import { adminFetch, type AuditEntry } from './adminApi';
import { DataTable, type DataTableColumn } from './ui';

export const AdminAuditPage: React.FC = () => {
  const [items, setItems] = useState<AuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (search.trim()) qs.set('q', search.trim());
      const data = await adminFetch<{ items: AuditEntry[]; total: number }>(`/api/admin/audit?${qs.toString()}`);
      setItems(data.items);
      setTotal(data.total);
    } catch (err: any) {
      setError(err?.message || 'Failed to load audit log.');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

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
      <div>
        <h1 className="text-xl font-bold text-slate-100 tracking-tight">Audit Log</h1>
        <p className="text-xs text-slate-400 mt-1">
          Append-only record of admin actions with secrets and PII automatically redacted.
        </p>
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
        searchPlaceholder="Filter by actor, action, or target…"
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
