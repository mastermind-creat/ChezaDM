import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Flag,
  MessageSquareText,
  PauseCircle,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  adminFetch,
  type AdminReportQueueItem,
  type ReportMessagePreview,
} from './adminApi';
import {
  ConfirmDialog,
  DataTable,
  Modal,
  type DataTableColumn,
  type DataTableFilter,
} from './ui';

export const AdminReportsPage: React.FC<{
  currentUserId: string;
  onToast: (t: { kind: 'success' | 'error' | 'info'; title: string; body?: string }) => void;
}> = ({ currentUserId, onToast }) => {
  const [items, setItems] = useState<AdminReportQueueItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [selectedReport, setSelectedReport] = useState<AdminReportQueueItem | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [pendingOutcome, setPendingOutcome] = useState<{
    report: AdminReportQueueItem;
    outcome: 'warn' | 'suspend' | 'ban' | 'dismiss';
  } | null>(null);
  const [msgPreview, setMsgPreview] = useState<ReportMessagePreview | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (search.trim()) qs.set('q', search.trim());
      if (statusFilter) qs.set('status', statusFilter);
      if (typeFilter) qs.set('targetType', typeFilter);
      const res = await adminFetch<{ items: AdminReportQueueItem[]; total: number }>(
        `/api/admin/reports?${qs.toString()}`
      );
      setItems(res.items);
      setTotal(res.total);
    } catch (err: any) {
      setError(err?.message || 'Failed to load moderation queue.');
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, typeFilter]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const handleAssignToMe = async (report: AdminReportQueueItem) => {
    setBusy(true);
    try {
      await adminFetch(`/api/admin/reports/${encodeURIComponent(report.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ assigneeId: currentUserId, status: 'in_review' }),
      });
      onToast({ kind: 'info', title: 'Assigned report to you' });
      await loadReports();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Assignment failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleOutcome = async () => {
    if (!pendingOutcome) return;
    setBusy(true);
    try {
      await adminFetch(`/api/admin/reports/${encodeURIComponent(pendingOutcome.report.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          outcome: pendingOutcome.outcome,
          resolutionNote: resolutionNote.trim(),
        }),
      });
      onToast({ kind: 'success', title: `Report outcome applied: ${pendingOutcome.outcome}` });
      setPendingOutcome(null);
      setSelectedReport(null);
      setResolutionNote('');
      await loadReports();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not apply outcome', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleInspectMessage = async (reportId: string) => {
    try {
      const msg = await adminFetch<ReportMessagePreview>(
        `/api/admin/reports/${encodeURIComponent(reportId)}/message`
      );
      setMsgPreview(msg);
      onToast({ kind: 'info', title: 'Attached message opened (audit-logged)' });
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not view message', body: err?.message });
    }
  };

  const filters: DataTableFilter[] = [
    {
      key: 'status',
      label: 'Status filter',
      value: statusFilter,
      options: [
        { label: 'All statuses', value: '' },
        { label: 'Open', value: 'open' },
        { label: 'In Review', value: 'in_review' },
        { label: 'Resolved', value: 'resolved' },
        { label: 'Dismissed', value: 'dismissed' },
      ],
      onChange: (val) => {
        setStatusFilter(val);
        setPage(1);
      },
    },
    {
      key: 'targetType',
      label: 'Target type filter',
      value: typeFilter,
      options: [
        { label: 'All targets', value: '' },
        { label: 'Messages', value: 'message' },
        { label: 'Users', value: 'user' },
        { label: 'Rooms', value: 'room' },
      ],
      onChange: (val) => {
        setTypeFilter(val);
        setPage(1);
      },
    },
  ];

  const columns: DataTableColumn<AdminReportQueueItem>[] = [
    {
      key: 'reason',
      label: 'Report',
      render: (r) => (
        <div>
          <div className="flex items-center gap-1.5">
            <Flag className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="font-semibold text-slate-100">{r.reason}</span>
            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] uppercase text-slate-300">
              {r.targetType}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            By @{r.reporterUsername || r.reporterId} → Target @{r.reportedUsername || r.reportedId}
            {r.roomId && ` · Room ${r.roomId}`}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <div>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
              r.status === 'open'
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                : r.status === 'in_review'
                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                  : r.status === 'resolved'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-slate-700/40 text-slate-400 border-slate-600'
            }`}
          >
            {r.status}
          </span>
          {r.outcome && (
            <p className="text-[10px] text-slate-400 mt-0.5">Outcome: {r.outcome}</p>
          )}
        </div>
      ),
    },
    {
      key: 'assignee',
      label: 'Assignee',
      render: (r) => (
        <span className="text-xs text-slate-300">
          {r.assigneeUsername ? `@${r.assigneeUsername}` : 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'createdAt',
      label: 'Filed',
      render: (r) => (
        <span className="text-[11px] text-slate-400 whitespace-nowrap">
          {new Date(r.createdAt).toLocaleString()}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Review',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center gap-1.5">
          {!r.assigneeId && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleAssignToMe(r)}
              className="px-2.5 py-1 rounded-lg border border-slate-700 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/10"
            >
              Claim
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSelectedReport(r);
              setResolutionNote(r.resolutionNote || '');
            }}
            className="px-2.5 py-1 rounded-lg border border-slate-700 text-[11px] font-semibold text-slate-200 hover:bg-white/5"
          >
            Review
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-100 tracking-tight">Moderation Reports</h1>
        <p className="text-xs text-slate-400 mt-1">
          Review reported messages, users, and rooms with audit-logged evidence inspection and enforcement outcomes.
        </p>
      </div>

      <DataTable
        columns={columns}
        rows={items}
        rowKey={(r) => r.id}
        total={total}
        page={page}
        pageSize={20}
        loading={loading}
        error={error}
        searchValue={search}
        searchPlaceholder="Search reason, reporter, target, or room ID…"
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        filters={filters}
        onPageChange={setPage}
        onRetry={loadReports}
      />

      <Modal
        open={Boolean(selectedReport)}
        onClose={() => setSelectedReport(null)}
        title={selectedReport ? `Report: ${selectedReport.reason}` : 'Review Report'}
        subtitle={
          selectedReport
            ? `${selectedReport.targetType.toUpperCase()} · Target @${
                selectedReport.reportedUsername || selectedReport.reportedId
              } (${selectedReport.reportedUserStatus})`
            : undefined
        }
        maxWidthClass="max-w-xl"
      >
        {selectedReport && (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-slate-800 bg-[#0B111E] p-3.5 space-y-2">
              <p className="text-slate-300">
                <strong>Reporter:</strong> @{selectedReport.reporterUsername || selectedReport.reporterId} ·{' '}
                <strong>Target:</strong> @{selectedReport.reportedUsername || selectedReport.reportedId}
              </p>
              {selectedReport.roomId && (
                <p className="text-slate-400">
                  Room: <span className="font-mono text-slate-200">{selectedReport.roomId}</span>{' '}
                  {selectedReport.roomName ? `(${selectedReport.roomName})` : ''}
                </p>
              )}
              {selectedReport.details && (
                <p className="text-slate-200 bg-slate-900/70 rounded-lg p-2.5 border border-slate-800">
                  {selectedReport.details}
                </p>
              )}

              {selectedReport.hasAttachedMessage && (
                <button
                  type="button"
                  onClick={() => void handleInspectMessage(selectedReport.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300 font-semibold hover:bg-amber-500/20"
                >
                  <MessageSquareText className="w-3.5 h-3.5" />
                  <span>Inspect Reported Message (Audit-Logged)</span>
                </button>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Moderator Notes / Warning Message
              </label>
              <textarea
                rows={3}
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                placeholder="Document context or warning text shown to the user…"
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 p-2.5 text-xs text-slate-100"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAssignToMe(selectedReport)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-700 text-slate-200 hover:bg-white/5"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>Claim / In Review</span>
              </button>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingOutcome({ report: selectedReport, outcome: 'warn' })}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-300 font-semibold"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Warn</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingOutcome({ report: selectedReport, outcome: 'suspend' })}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-orange-500/35 bg-orange-500/10 text-orange-300 font-semibold"
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  <span>Suspend</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingOutcome({ report: selectedReport, outcome: 'ban' })}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-rose-500/40 bg-rose-600/20 text-rose-300 font-semibold"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Ban</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingOutcome({ report: selectedReport, outcome: 'dismiss' })}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-700 text-slate-300 font-semibold"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Dismiss</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingOutcome)}
        onClose={() => setPendingOutcome(null)}
        onConfirm={handleOutcome}
        title={`Apply Outcome: ${pendingOutcome?.outcome.toUpperCase() || ''}`}
        description={`Confirm applying "${pendingOutcome?.outcome}" to this report? This action is recorded in the admin audit log.`}
        confirmPhrase={pendingOutcome?.outcome === 'ban' ? 'BAN USER' : undefined}
        destructive={pendingOutcome?.outcome === 'ban' || pendingOutcome?.outcome === 'suspend'}
        busy={busy}
      />

      <Modal
        open={Boolean(msgPreview)}
        onClose={() => setMsgPreview(null)}
        title="Reported Message Evidence"
        subtitle="Audit-logged single-message inspection"
        maxWidthClass="max-w-md"
      >
        {msgPreview && (
          <div className="space-y-2 text-xs">
            <p className="text-slate-400">
              Sender:{' '}
              <strong className="text-slate-200">
                {msgPreview.senderName || msgPreview.senderUsername || 'Unknown'}
              </strong>
            </p>
            <p className="text-sm text-slate-100 whitespace-pre-wrap break-words bg-[#0B111E] rounded-xl p-3 border border-slate-800">
              {msgPreview.content}
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
};
