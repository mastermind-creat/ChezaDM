import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Copy,
  Eye,
  Flag,
  Lock,
  MessageSquareText,
  RefreshCw,
  UserMinus,
} from 'lucide-react';
import {
  adminFetch,
  type AdminRoomDetail,
  type AdminRoomListItem,
  type ReportMessagePreview,
} from './adminApi';
import {
  ConfirmDialog,
  DataTable,
  ErrorState,
  Modal,
  type DataTableColumn,
  type DataTableFilter,
} from './ui';

export const AdminRoomsPage: React.FC<{
  permissions: string[];
  onToast: (t: { kind: 'success' | 'error' | 'info'; title: string; body?: string }) => void;
}> = ({ permissions, onToast }) => {
  const canReviewReports = new Set(permissions).has('reports:review');

  const [items, setItems] = useState<AdminRoomListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminRoomDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [archiveTarget, setArchiveTarget] = useState<AdminRoomDetail['room'] | null>(null);
  const [removeMemberTarget, setRemoveMemberTarget] = useState<{
    roomId: string;
    userId: string;
    label: string;
  } | null>(null);
  const [reportMsgPreview, setReportMsgPreview] = useState<ReportMessagePreview | null>(null);

  const loadRooms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        sortBy,
        sortDir,
      });
      if (search.trim()) qs.set('q', search.trim());
      if (typeFilter) qs.set('type', typeFilter);
      if (statusFilter) qs.set('status', statusFilter);
      const res = await adminFetch<{ items: AdminRoomListItem[]; total: number }>(
        `/api/admin/rooms?${qs.toString()}`
      );
      setItems(res.items);
      setTotal(res.total);
    } catch (err: any) {
      setError(err?.message || 'Failed to load rooms.');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, sortBy, sortDir, search, typeFilter, statusFilter]);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  const loadDetail = useCallback(async (roomId: string) => {
    setSelectedRoomId(roomId);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const res = await adminFetch<AdminRoomDetail>(`/api/admin/rooms/${encodeURIComponent(roomId)}`);
      setDetail(res);
    } catch (err: any) {
      setDetailError(err?.message || 'Failed to load room details.');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const handleRotateCode = async (roomId: string) => {
    setBusy(true);
    try {
      const res = await adminFetch<{ joinCode: string }>(
        `/api/admin/rooms/${encodeURIComponent(roomId)}/rotate-code`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      onToast({ kind: 'success', title: 'Join code rotated', body: `New code: ${res.joinCode}` });
      await loadRooms();
      await loadDetail(roomId);
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not rotate join code', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget) return;
    setBusy(true);
    try {
      await adminFetch(`/api/admin/rooms/${encodeURIComponent(archiveTarget.id)}/archive`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Closed via Admin Console' }),
      });
      onToast({ kind: 'success', title: `Room ${archiveTarget.id} archived & closed` });
      setArchiveTarget(null);
      await loadRooms();
      if (selectedRoomId) await loadDetail(selectedRoomId);
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Archive failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRemoveMember = async () => {
    if (!removeMemberTarget) return;
    setBusy(true);
    try {
      await adminFetch(
        `/api/admin/rooms/${encodeURIComponent(removeMemberTarget.roomId)}/members/${encodeURIComponent(
          removeMemberTarget.userId
        )}`,
        { method: 'DELETE' }
      );
      onToast({ kind: 'success', title: `Removed ${removeMemberTarget.label}` });
      setRemoveMemberTarget(null);
      await loadRooms();
      if (selectedRoomId) await loadDetail(selectedRoomId);
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not remove member', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleViewReportMessage = async (reportId: string) => {
    try {
      const msg = await adminFetch<ReportMessagePreview>(
        `/api/admin/reports/${encodeURIComponent(reportId)}/message`
      );
      setReportMsgPreview(msg);
      onToast({ kind: 'info', title: 'Reported message viewed (audit-logged)' });
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not view message', body: err?.message });
    }
  };

  const filters: DataTableFilter[] = [
    {
      key: 'type',
      label: 'Filter by type',
      value: typeFilter,
      options: [
        { label: 'All types', value: '' },
        { label: 'Group', value: 'GROUP' },
        { label: 'Private', value: 'PRIVATE' },
        { label: 'Direct (1:1)', value: 'DIRECT' },
      ],
      onChange: (val) => {
        setTypeFilter(val);
        setPage(1);
      },
    },
    {
      key: 'status',
      label: 'Filter by status',
      value: statusFilter,
      options: [
        { label: 'All statuses', value: '' },
        { label: 'Active', value: 'active' },
        { label: 'Archived', value: 'archived' },
      ],
      onChange: (val) => {
        setStatusFilter(val);
        setPage(1);
      },
    },
  ];

  const columns: DataTableColumn<AdminRoomListItem>[] = [
    {
      key: 'name',
      label: 'Room',
      sortable: true,
      render: (r) => (
        <button
          type="button"
          onClick={() => void loadDetail(r.id)}
          className="text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded"
        >
          <p className="font-semibold text-slate-100 group-hover:text-sky-300">
            {r.name}
          </p>
          <p className="text-[11px] text-slate-400">
            <span className="font-mono">{r.id}</span> ·{' '}
            {r.isDirect ? 'Direct' : r.type}
            {r.isBroadcast && ' · Broadcast'}
          </p>
        </button>
      ),
    },
    {
      key: 'joinCode',
      label: 'Join Code',
      render: (r) =>
        r.isDirect ? (
          <span className="text-[11px] text-slate-500">—</span>
        ) : (
          <div className="inline-flex items-center gap-1.5">
            <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[11px] text-sky-300">
              {r.joinCode}
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(r.joinCode);
                onToast({ kind: 'info', title: `Copied join code ${r.joinCode}` });
              }}
              aria-label={`Copy join code ${r.joinCode}`}
              className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-slate-200"
            >
              <Copy className="w-3 h-3" />
            </button>
          </div>
        ),
    },
    {
      key: 'owner',
      label: 'Owner',
      render: (r) => (
        <span className="text-xs text-slate-300">
          {r.ownerUsername ? `@${r.ownerUsername}` : r.ownerName || r.ownerId}
        </span>
      ),
    },
    {
      key: 'memberCount',
      label: 'Members',
      sortable: true,
      render: (r) => (
        <span className="text-xs text-slate-200">
          {r.memberCount} total{' '}
          {r.onlineCount > 0 && (
            <span className="text-emerald-400">({r.onlineCount} online)</span>
          )}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
              r.isArchived
                ? 'bg-rose-500/10 text-rose-300 border-rose-500/25'
                : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
            }`}
          >
            {r.isArchived ? 'Archived' : 'Active'}
          </span>
          {r.openReportCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
              {r.openReportCount} report{r.openReportCount === 1 ? '' : 's'}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'createdAt',
      label: 'Created',
      sortable: true,
      render: (r) => (
        <span className="text-[11px] text-slate-400 whitespace-nowrap">
          {new Date(r.createdAt).toLocaleDateString()}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Manage',
      align: 'right',
      render: (r) => (
        <button
          type="button"
          onClick={() => void loadDetail(r.id)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 text-[11px] font-semibold text-slate-200 hover:bg-white/5"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Manage</span>
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-100 tracking-tight">Rooms</h1>
        <p className="text-xs text-slate-400 mt-1">
          Inspect room metadata, manage members, rotate join codes, or archive rooms. Message histories are never browsable.
        </p>
      </div>

      <DataTable
        columns={columns}
        rows={items}
        rowKey={(r) => r.id}
        total={total}
        page={page}
        pageSize={pageSize}
        loading={loading}
        error={error}
        searchValue={search}
        searchPlaceholder="Search by room ID, join code, name, or owner…"
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        sortBy={sortBy}
        sortDir={sortDir}
        onSortChange={(key) => {
          if (sortBy === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
          else {
            setSortBy(key);
            setSortDir('desc');
          }
          setPage(1);
        }}
        onPageChange={setPage}
        onRetry={loadRooms}
        filters={filters}
      />

      <Modal
        open={Boolean(selectedRoomId)}
        onClose={() => {
          setSelectedRoomId(null);
          setDetail(null);
        }}
        title={detail ? detail.room.name : 'Room Details'}
        subtitle={detail ? `Room ID: ${detail.room.id} · Join Code: ${detail.room.joinCode}` : undefined}
        maxWidthClass="max-w-3xl"
      >
        {detailLoading ? (
          <div className="py-12 text-center text-xs text-slate-400">Loading room metadata…</div>
        ) : detailError ? (
          <ErrorState message={detailError} onRetry={() => selectedRoomId && void loadDetail(selectedRoomId)} />
        ) : detail ? (
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-800 bg-[#0B111E] p-3.5 flex items-center gap-2.5 text-xs text-slate-400">
              <Lock className="w-4 h-4 text-sky-400 shrink-0" />
              <span>
                Message content is encrypted/private and never browsable. Individual messages appear only when attached to a user report.
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-300 space-y-1">
                <p>
                  Owner:{' '}
                  <strong className="text-slate-100">
                    {detail.room.ownerUsername ? `@${detail.room.ownerUsername}` : detail.room.ownerName}
                  </strong>{' '}
                  · Created {new Date(detail.room.createdAt).toLocaleString()}
                </p>
                <p className="text-slate-400">
                  Status:{' '}
                  <strong className={detail.room.isArchived ? 'text-rose-300' : 'text-emerald-300'}>
                    {detail.room.isArchived ? 'Archived / Closed' : 'Active'}
                  </strong>
                  {detail.room.archivedAt &&
                    ` (${new Date(detail.room.archivedAt).toLocaleString()})`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!detail.room.isDirect && !detail.room.isArchived && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRotateCode(detail.room.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-700 text-xs font-semibold text-slate-200 hover:bg-white/5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Rotate Join Code</span>
                  </button>
                )}
                {!detail.room.isArchived && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setArchiveTarget(detail.room)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600/20 border border-rose-500/35 text-xs font-semibold text-rose-300 hover:bg-rose-600/30"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>Archive / Close Room</span>
                  </button>
                )}
              </div>
            </div>

            {/* Members */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Members ({detail.members.length})
              </h3>
              <div className="rounded-xl border border-slate-800 bg-[#0B111E] divide-y divide-slate-800/80 text-xs">
                {detail.members.map((m) => (
                  <div key={m.userId} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div>
                      <span className="font-semibold text-slate-100">{m.name}</span>{' '}
                      <span className="text-slate-400">
                        {m.username ? `@${m.username}` : m.userId}
                      </span>
                      {m.isOwner && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-semibold">
                          Owner
                        </span>
                      )}
                      {!m.isOwner && m.isRoomAdmin && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 text-[10px] font-semibold">
                          Room Admin
                        </span>
                      )}
                    </div>

                    {!m.isOwner && !detail.room.isDirect && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setRemoveMemberTarget({
                            roomId: detail.room.id,
                            userId: m.userId,
                            label: m.username ? `@${m.username}` : m.name,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-500/30 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/10"
                      >
                        <UserMinus className="w-3 h-3" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Room Reports */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Reports in Room ({detail.reports.length})
              </h3>
              {detail.reports.length === 0 ? (
                <p className="text-xs text-slate-500">No reports filed for this room.</p>
              ) : (
                <div className="rounded-xl border border-slate-800 bg-[#0B111E] divide-y divide-slate-800/80 text-xs">
                  {detail.reports.map((r) => (
                    <div key={r.id} className="p-3 flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Flag className="w-3.5 h-3.5 text-amber-400" />
                          <span className="font-semibold text-slate-100">{r.reason}</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">
                            {r.status}
                          </span>
                        </div>
                        {r.details && <p className="text-slate-300">{r.details}</p>}
                        <p className="text-[11px] text-slate-500">
                          Reporter: @{r.reporterUsername || r.reporterId} → Target: @
                          {r.reportedUsername || r.reportedId} ·{' '}
                          {new Date(r.createdAt).toLocaleString()}
                        </p>
                      </div>
                      {r.hasAttachedMessage && canReviewReports && (
                        <button
                          type="button"
                          onClick={() => void handleViewReportMessage(r.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
                        >
                          <MessageSquareText className="w-3.5 h-3.5" />
                          <span>View Attached Message</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={handleConfirmArchive}
        title="Archive / Close Room"
        description={`Closing room "${archiveTarget?.name}" disconnects active participants and prevents new joins or messages.`}
        confirmLabel="Archive Room"
        confirmPhrase={archiveTarget ? `ARCHIVE ${archiveTarget.id}` : undefined}
        destructive
        busy={busy}
      />

      <ConfirmDialog
        open={Boolean(removeMemberTarget)}
        onClose={() => setRemoveMemberTarget(null)}
        onConfirm={handleConfirmRemoveMember}
        title="Remove Room Member"
        description={`Remove ${removeMemberTarget?.label} from room ${removeMemberTarget?.roomId}?`}
        confirmLabel="Remove Member"
        destructive
        busy={busy}
      />

      <Modal
        open={Boolean(reportMsgPreview)}
        onClose={() => setReportMsgPreview(null)}
        title="Reported Message Evidence"
        subtitle="Audit-logged single-message inspection attached to room report"
        maxWidthClass="max-w-md"
      >
        {reportMsgPreview && (
          <div className="space-y-2 text-xs">
            <p className="text-slate-400">
              Sender:{' '}
              <strong className="text-slate-200">
                {reportMsgPreview.senderName || reportMsgPreview.senderUsername || 'Unknown'}
              </strong>
            </p>
            <p className="text-sm text-slate-100 whitespace-pre-wrap break-words bg-[#0B111E] rounded-xl p-3 border border-slate-800">
              {reportMsgPreview.content}
            </p>
            <p className="text-[11px] text-slate-500">
              {new Date(reportMsgPreview.timestamp).toLocaleString()} · Report {reportMsgPreview.reportId}
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
};
