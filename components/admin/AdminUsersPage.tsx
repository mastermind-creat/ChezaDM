import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Eye,
  Flag,
  KeyRound,
  LogOut,
  MessageSquareText,
  Palette,
  PauseCircle,
  PlayCircle,
  Shield,
  Trash2,
} from 'lucide-react';
import {
  adminFetch,
  type AdminUserDetail,
  type AdminUserListItem,
  type AdminUserThemesSummary,
  type ReportMessagePreview,
  type RevealedUserPii,
} from './adminApi';
import {
  ConfirmDialog,
  DataTable,
  ErrorState,
  Modal,
  type DataTableColumn,
  type DataTableFilter,
} from './ui';
import type { UserRole, UserStatus } from '../../types';

const ROLE_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'All roles', value: '' },
  { label: 'Normal User', value: 'user' },
  { label: 'Super Admin', value: 'super_admin' },
  { label: 'Admin', value: 'admin' },
  { label: 'Moderator', value: 'moderator' },
  { label: 'Support', value: 'support' },
  { label: 'Finance', value: 'finance' },
];

const STATUS_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'All statuses', value: '' },
  { label: 'Active', value: 'active' },
  { label: 'Suspended', value: 'suspended' },
  { label: 'Banned', value: 'banned' },
];

function StatusPill({ status }: { status: UserStatus }) {
  const cls =
    status === 'active'
      ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
      : status === 'suspended'
        ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
        : 'bg-rose-500/10 text-rose-300 border-rose-500/25';
  return (
    <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${cls}`}>
      {status}
    </span>
  );
}

export const AdminUsersPage: React.FC<{
  currentUserId: string;
  permissions: string[];
  withReauth: <T>(fn: () => Promise<T>) => Promise<T | null>;
  onToast: (t: { kind: 'success' | 'error' | 'info'; title: string; body?: string }) => void;
}> = ({ currentUserId, permissions, withReauth, onToast }) => {
  const perms = new Set(permissions);
  const canSuspend = perms.has('users:suspend');
  const canReset = perms.has('users:reset');
  const canDelete = perms.has('users:delete');
  const canManageAdmins = perms.has('admins:manage');
  const canReviewReports = perms.has('reports:review');
  const canReadThemes = perms.has('themes:read');
  const canGrantThemes = perms.has('themes:grant');

  const [items, setItems] = useState<AdminUserListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Revealed PII cache keyed by userId (ephemeral in UI memory only)
  const [revealedPii, setRevealedPii] = useState<Record<string, RevealedUserPii>>({});
  const [revealingId, setRevealingId] = useState<string | null>(null);

  // Detail modal
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Status confirm / Anonymize / Role change / Report message modals
  const [statusAction, setStatusAction] = useState<{ userId: string; label: string; nextStatus: UserStatus } | null>(null);
  const [anonymizeOpen, setAnonymizeOpen] = useState(false);
  const [anonymizePhrase, setAnonymizePhrase] = useState('');
  const [anonymizeReason, setAnonymizeReason] = useState('');
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [nextRole, setNextRole] = useState<UserRole>('user');
  const [reportMsgPreview, setReportMsgPreview] = useState<ReportMessagePreview | null>(null);
  const [userThemes, setUserThemes] = useState<AdminUserThemesSummary | null>(null);
  const [grantThemeId, setGrantThemeId] = useState('');
  const [grantThemeReason, setGrantThemeReason] = useState('');

  const loadUsers = useCallback(async () => {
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
      if (statusFilter) qs.set('status', statusFilter);
      if (roleFilter) qs.set('role', roleFilter);
      if (createdFrom) qs.set('createdFrom', createdFrom);
      if (createdTo) qs.set('createdTo', createdTo);
      const res = await adminFetch<{ items: AdminUserListItem[]; total: number }>(
        `/api/admin/users?${qs.toString()}`
      );
      setItems(res.items);
      setTotal(res.total);
    } catch (err: any) {
      setError(err?.message || 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, sortBy, sortDir, search, statusFilter, roleFilter, createdFrom, createdTo]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const loadDetail = useCallback(async (userId: string) => {
    setSelectedUserId(userId);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const res = await adminFetch<AdminUserDetail>(`/api/admin/users/${encodeURIComponent(userId)}`);
      setDetail(res);
      setNextRole(res.profile.role);
      if (canReadThemes) {
        const tData = await adminFetch<AdminUserThemesSummary>(
          `/api/admin/users/${encodeURIComponent(userId)}/themes`
        ).catch(() => null);
        setUserThemes(tData);
        if (tData && tData.catalogThemes.length > 0 && !grantThemeId) {
          setGrantThemeId(tData.catalogThemes[0].id);
        }
      }
    } catch (err: any) {
      setDetailError(err?.message || 'Failed to load user details.');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const handleRevealPii = async (userId: string) => {
    setRevealingId(userId);
    try {
      const data = await adminFetch<RevealedUserPii>(
        `/api/admin/users/${encodeURIComponent(userId)}/reveal-pii`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: 'Admin console inspection' }),
        }
      );
      setRevealedPii((prev) => ({ ...prev, [userId]: data }));
      onToast({ kind: 'info', title: 'PII revealed (audit-logged)' });
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not reveal PII', body: err?.message });
    } finally {
      setRevealingId(null);
    }
  };

  const handleConfirmStatus = async () => {
    if (!statusAction) return;
    setActionBusy(true);
    try {
      await adminFetch(`/api/admin/users/${encodeURIComponent(statusAction.userId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: statusAction.nextStatus }),
      });
      onToast({ kind: 'success', title: `User marked ${statusAction.nextStatus}` });
      setStatusAction(null);
      await loadUsers();
      if (selectedUserId) await loadDetail(selectedUserId);
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Status update failed', body: err?.message });
    } finally {
      setActionBusy(false);
    }
  };

  const handleForceLogout = async (userId: string) => {
    setActionBusy(true);
    try {
      await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/force-logout`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onToast({ kind: 'success', title: 'Active sessions revoked' });
      if (selectedUserId === userId) await loadDetail(userId);
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Force logout failed', body: err?.message });
    } finally {
      setActionBusy(false);
    }
  };

  const handleSendPasswordReset = async (userId: string) => {
    setActionBusy(true);
    try {
      const res = await adminFetch<{ sentToMasked: string; expiresInMinutes: number }>(
        `/api/admin/users/${encodeURIComponent(userId)}/password-reset`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
      onToast({
        kind: 'success',
        title: 'Password reset code sent',
        body: `Delivered to ${res.sentToMasked} (expires in ${res.expiresInMinutes}m)`,
      });
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not send reset code', body: err?.message });
    } finally {
      setActionBusy(false);
    }
  };

  const handleRoleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setActionBusy(true);
    try {
      const result = await withReauth(() =>
        adminFetch(`/api/admin/team/${encodeURIComponent(detail.profile.id)}/role`, {
          method: 'PATCH',
          body: JSON.stringify({ role: nextRole }),
        })
      );
      if (result) {
        onToast({ kind: 'success', title: 'Role updated', body: `Assigned role: ${nextRole}` });
        setRoleModalOpen(false);
        await loadUsers();
        await loadDetail(detail.profile.id);
      }
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Role update failed', body: err?.message });
    } finally {
      setActionBusy(false);
    }
  };

  const handleAnonymize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setActionBusy(true);
    try {
      const result = await withReauth(() =>
        adminFetch(`/api/admin/users/${encodeURIComponent(detail.profile.id)}/anonymize`, {
          method: 'POST',
          body: JSON.stringify({
            confirmPhrase: anonymizePhrase,
            reason: anonymizeReason,
          }),
        })
      );
      if (result) {
        onToast({
          kind: 'success',
          title: 'Account anonymized (Kenya DPA)',
          body: 'Personal identifiers and credentials have been permanently removed.',
        });
        setAnonymizeOpen(false);
        setAnonymizePhrase('');
        setAnonymizeReason('');
        await loadUsers();
        await loadDetail(detail.profile.id);
      }
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Anonymization failed', body: err?.message });
    } finally {
      setActionBusy(false);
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
      onToast({ kind: 'error', title: 'Could not load reported message', body: err?.message });
    }
  };

  const filters: DataTableFilter[] = [
    {
      key: 'status',
      label: 'Filter by status',
      value: statusFilter,
      options: STATUS_OPTIONS,
      onChange: (val) => {
        setStatusFilter(val);
        setPage(1);
      },
    },
    {
      key: 'role',
      label: 'Filter by role',
      value: roleFilter,
      options: ROLE_OPTIONS,
      onChange: (val) => {
        setRoleFilter(val);
        setPage(1);
      },
    },
  ];

  const columns: DataTableColumn<AdminUserListItem>[] = [
    {
      key: 'username',
      label: 'User',
      sortable: true,
      render: (u) => (
        <button
          type="button"
          onClick={() => void loadDetail(u.id)}
          className="text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded"
        >
          <p className="font-semibold text-slate-100 group-hover:text-sky-300">
            {u.name || 'Unnamed'}{' '}
            {u.isAnonymous && (
              <span className="text-[10px] font-normal text-slate-500">(anon)</span>
            )}
          </p>
          <p className="text-[11px] text-slate-400">
            {u.username ? `@${u.username}` : 'No handle'} · <span className="font-mono">{u.id}</span>
          </p>
        </button>
      ),
    },
    {
      key: 'pii',
      label: 'Contact (Masked)',
      render: (u) => {
        const revealed = revealedPii[u.id];
        if (!u.hasEmail && !u.hasPhone) {
          return <span className="text-slate-500 text-[11px]">None</span>;
        }
        return (
          <div className="flex items-center gap-2">
            <div className="text-[11px] font-mono text-slate-300 space-y-0.5">
              {u.hasEmail && <p>{revealed ? revealed.email || '—' : u.maskedEmail}</p>}
              {u.hasPhone && <p className="text-slate-400">{revealed ? revealed.phone || '—' : u.maskedPhone}</p>}
            </div>
            {!revealed && (
              <button
                type="button"
                disabled={revealingId === u.id}
                onClick={() => void handleRevealPii(u.id)}
                title="Reveal contact PII (audit-logged)"
                className="px-2 py-1 rounded-lg border border-slate-700 text-[10px] font-semibold text-sky-300 hover:bg-sky-500/10"
              >
                {revealingId === u.id ? '…' : 'Reveal'}
              </button>
            )}
          </div>
        );
      },
    },
    {
      key: 'role',
      label: 'Role',
      sortable: true,
      render: (u) => (
        <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-[11px] font-medium text-slate-200">
          {u.role}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      render: (u) => <StatusPill status={u.status} />,
    },
    {
      key: 'createdAt',
      label: 'Created',
      sortable: true,
      render: (u) => (
        <span className="text-slate-400 text-[11px] whitespace-nowrap">
          {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Inspect',
      align: 'right',
      render: (u) => (
        <button
          type="button"
          onClick={() => void loadDetail(u.id)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 text-[11px] font-semibold text-slate-200 hover:bg-white/5"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Details</span>
        </button>
      ),
    },
  ];

  const expectedDeletePhrase = detail?.profile
    ? detail.profile.username
      ? `DELETE @${detail.profile.username}`
      : `DELETE ${detail.profile.id}`
    : '';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-100 tracking-tight">Users</h1>
        <p className="text-xs text-slate-400 mt-1">
          Search users, review sessions and reports, and apply moderation actions. Emails and phones are masked unless explicitly revealed.
        </p>
      </div>

      <DataTable
        columns={columns}
        rows={items}
        rowKey={(u) => u.id}
        total={total}
        page={page}
        pageSize={pageSize}
        loading={loading}
        error={error}
        searchValue={search}
        searchPlaceholder="Search username, email, name, or ID…"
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
        onRetry={loadUsers}
        filters={filters}
        toolbarExtra={
          <div className="flex items-center gap-2 text-xs">
            <input
              type="date"
              aria-label="Created from date"
              value={createdFrom}
              onChange={(e) => {
                setCreatedFrom(e.target.value);
                setPage(1);
              }}
              className="rounded-xl bg-[#11192B] border border-slate-800 px-2.5 py-1.5 text-xs text-slate-200"
            />
            <span className="text-slate-500">to</span>
            <input
              type="date"
              aria-label="Created to date"
              value={createdTo}
              onChange={(e) => {
                setCreatedTo(e.target.value);
                setPage(1);
              }}
              className="rounded-xl bg-[#11192B] border border-slate-800 px-2.5 py-1.5 text-xs text-slate-200"
            />
          </div>
        }
      />

      {/* User Detail Modal */}
      <Modal
        open={Boolean(selectedUserId)}
        onClose={() => {
          setSelectedUserId(null);
          setDetail(null);
        }}
        title={detail ? `${detail.profile.name} (${detail.profile.username ? `@${detail.profile.username}` : detail.profile.id})` : 'User Details'}
        subtitle={detail ? `ID: ${detail.profile.id} · Role: ${detail.profile.role}` : undefined}
        maxWidthClass="max-w-3xl"
      >
        {detailLoading ? (
          <div className="py-12 text-center text-xs text-slate-400">Loading user record…</div>
        ) : detailError ? (
          <ErrorState message={detailError} onRetry={() => selectedUserId && void loadDetail(selectedUserId)} />
        ) : detail ? (
          <div className="space-y-5">
            {/* Profile & Masked Contact */}
            <div className="rounded-xl border border-slate-800 bg-[#0B111E] p-4 flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center gap-2">
                  <StatusPill status={detail.profile.status} />
                  {detail.profile.totpEnabled && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/10 text-sky-300 border border-sky-500/25">
                      2FA On
                    </span>
                  )}
                  {detail.profile.isVerified && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/10 text-indigo-300 border border-indigo-500/25">
                      Verified
                    </span>
                  )}
                </div>
                <p className="text-slate-300">
                  Email:{' '}
                  <span className="font-mono text-slate-100">
                    {detail.profile.hasEmail
                      ? revealedPii[detail.profile.id]?.email || detail.profile.maskedEmail
                      : 'None'}
                  </span>
                  {' · '}
                  Phone:{' '}
                  <span className="font-mono text-slate-100">
                    {detail.profile.hasPhone
                      ? revealedPii[detail.profile.id]?.phone || detail.profile.maskedPhone
                      : 'None'}
                  </span>
                </p>
                <p className="text-slate-400">
                  Created: {new Date(detail.profile.createdAt).toLocaleString()} · Last seen:{' '}
                  {detail.profile.lastSeen ? new Date(detail.profile.lastSeen).toLocaleString() : 'Never'}
                </p>
              </div>

              {(detail.profile.hasEmail || detail.profile.hasPhone) && !revealedPii[detail.profile.id] && (
                <button
                  type="button"
                  disabled={revealingId === detail.profile.id}
                  onClick={() => void handleRevealPii(detail.profile.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-sky-500/30 bg-sky-500/10 text-xs font-semibold text-sky-300 hover:bg-sky-500/20"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Reveal PII (Audit-Logged)</span>
                </button>
              )}
            </div>

            {/* Action Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
              {canSuspend && detail.profile.id !== currentUserId && (
                <>
                  {detail.profile.status !== 'active' ? (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() =>
                        setStatusAction({
                          userId: detail.profile.id,
                          label: 'Reactivate account',
                          nextStatus: 'active',
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/30 text-xs font-semibold text-emerald-300 hover:bg-emerald-600/30"
                    >
                      <PlayCircle className="w-3.5 h-3.5" />
                      <span>Unsuspend / Activate</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() =>
                        setStatusAction({
                          userId: detail.profile.id,
                          label: 'Suspend user',
                          nextStatus: 'suspended',
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600/20 border border-amber-500/30 text-xs font-semibold text-amber-300 hover:bg-amber-600/30"
                    >
                      <PauseCircle className="w-3.5 h-3.5" />
                      <span>Suspend</span>
                    </button>
                  )}

                  {detail.profile.status !== 'banned' && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() =>
                        setStatusAction({
                          userId: detail.profile.id,
                          label: 'Ban user',
                          nextStatus: 'banned',
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600/20 border border-rose-500/30 text-xs font-semibold text-rose-300 hover:bg-rose-600/30"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Ban</span>
                    </button>
                  )}
                </>
              )}

              {canReset && (
                <>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleForceLogout(detail.profile.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-700 text-xs font-semibold text-slate-200 hover:bg-white/5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Force Logout</span>
                  </button>
                  {detail.profile.role === 'user' && detail.profile.hasEmail && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleSendPasswordReset(detail.profile.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-700 text-xs font-semibold text-slate-200 hover:bg-white/5"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Send Reset OTP</span>
                    </button>
                  )}
                </>
              )}

              {canManageAdmins && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => setRoleModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-700 text-xs font-semibold text-slate-200 hover:bg-white/5"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>Change Role</span>
                </button>
              )}

              {canDelete && detail.profile.role === 'user' && detail.profile.id !== currentUserId && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => setAnonymizeOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600/20 border border-rose-500/40 text-xs font-semibold text-rose-300 hover:bg-rose-600/30"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Anonymize / Delete (DPA)</span>
                </button>
              )}
            </div>

            {/* Counts */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
              {[
                ['Friends', detail.counts.friends],
                ['Rooms', detail.counts.rooms],
                ['Messages', detail.counts.messages],
                ['Sessions', detail.counts.activeSessions],
                ['Passkeys', detail.counts.passkeys],
                ['Push Subs', detail.counts.pushSubscriptions],
              ].map(([label, val]) => (
                <div key={String(label)} className="rounded-xl border border-slate-800 bg-[#0B111E] p-2.5 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">{label}</p>
                  <p className="text-sm font-bold text-slate-100 mt-0.5">{Number(val).toLocaleString()}</p>
                </div>
              ))}
            </div>

            {/* Devices / Sessions */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Recent Sessions ({detail.sessions.length})
              </h3>
              {detail.sessions.length === 0 ? (
                <p className="text-xs text-slate-500">No active or recorded sessions.</p>
              ) : (
                <div className="rounded-xl border border-slate-800 bg-[#0B111E] divide-y divide-slate-800/80 text-xs">
                  {detail.sessions.map((s, idx) => (
                    <div key={`${s.sessionIdPrefix}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-slate-400">{s.sessionIdPrefix}…</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] uppercase text-slate-300">
                          {s.clientType}
                        </span>
                        <span className={`text-[10px] font-semibold ${s.isActive ? 'text-emerald-400' : 'text-slate-500'}`}>
                          {s.isActive ? 'Active' : 'Expired'}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400">
                        Last active: {new Date(s.lastActiveAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Purchases */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Purchases & Tips ({detail.purchases.length})
              </h3>
              {detail.purchases.length === 0 ? (
                <p className="text-xs text-slate-500">No transactions recorded for this account.</p>
              ) : (
                <div className="rounded-xl border border-slate-800 bg-[#0B111E] divide-y divide-slate-800/80 text-xs">
                  {detail.purchases.map((p) => (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div>
                        <span className="font-semibold text-slate-200">{p.kind}</span>{' '}
                        {p.itemType && <span className="text-slate-400">({p.itemType})</span>}{' '}
                        <span className="font-mono text-[10px] text-slate-500">{p.reference}</span>
                      </div>
                      <div className="text-right">
                        <span className="font-semibold text-slate-100">
                          {p.currency} {(p.amountKobo / 100).toLocaleString()}
                        </span>{' '}
                        <span className="text-[10px] text-slate-400">· {p.status}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Reports Against User */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Reports Against User ({detail.reportsAgainst.length})
              </h3>
              {detail.reportsAgainst.length === 0 ? (
                <p className="text-xs text-slate-500">No reports filed against this user.</p>
              ) : (
                <div className="rounded-xl border border-slate-800 bg-[#0B111E] divide-y divide-slate-800/80 text-xs">
                  {detail.reportsAgainst.map((r) => (
                    <div key={r.id} className="p-3 flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Flag className="w-3.5 h-3.5 text-amber-400" />
                          <span className="font-semibold text-slate-100">{r.reason}</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">
                            {r.status}
                          </span>
                          {r.roomId && (
                            <span className="font-mono text-[10px] text-slate-400">Room: {r.roomId}</span>
                          )}
                        </div>
                        {r.details && <p className="text-slate-300">{r.details}</p>}
                        <p className="text-[11px] text-slate-500">
                          By @{r.reporterUsername || r.reporterId} · {new Date(r.createdAt).toLocaleString()}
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

            {/* Theme Entitlements (Phase 3) */}
            {canReadThemes && userThemes && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-sky-400" />
                  Chat Bubble Themes ({userThemes.entitlements.length})
                </h3>

                {canGrantThemes && userThemes.catalogThemes.length > 0 && (
                  <div className="rounded-xl border border-slate-800 bg-[#0B111E] p-3 flex flex-wrap items-end gap-2 text-xs">
                    <div className="flex-1 min-w-[140px]">
                      <label className="block text-[10px] text-slate-400 mb-1">Theme</label>
                      <select
                        aria-label="Select theme to grant"
                        value={grantThemeId}
                        onChange={(e) => setGrantThemeId(e.target.value)}
                        className="w-full rounded-lg bg-[#11192B] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                      >
                        {userThemes.catalogThemes.map((ct) => (
                          <option key={ct.id} value={ct.id}>
                            {ct.name} ({ct.isFree ? 'Free' : `KES ${ct.priceKesSubunits / 100}`})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex-1 min-w-[160px]">
                      <label className="block text-[10px] text-slate-400 mb-1">
                        Reason (Required)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g., VIP promo grant"
                        value={grantThemeReason}
                        onChange={(e) => setGrantThemeReason(e.target.value)}
                        className="w-full rounded-lg bg-[#11192B] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={actionBusy || !grantThemeId || !grantThemeReason.trim()}
                      onClick={async () => {
                        if (!detail) return;
                        setActionBusy(true);
                        try {
                          await adminFetch(
                            `/api/admin/themes/${encodeURIComponent(grantThemeId)}/grant`,
                            {
                              method: 'POST',
                              body: JSON.stringify({
                                userId: detail.profile.id,
                                source: 'grant',
                                reason: grantThemeReason.trim(),
                              }),
                            }
                          );
                          onToast({ kind: 'success', title: 'Theme granted to user' });
                          setGrantThemeReason('');
                          await loadDetail(detail.profile.id);
                        } catch (err: any) {
                          onToast({ kind: 'error', title: 'Grant failed', body: err?.message });
                        } finally {
                          setActionBusy(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-xs font-semibold text-white"
                    >
                      Grant Theme
                    </button>
                  </div>
                )}

                {userThemes.entitlements.length === 0 ? (
                  <p className="text-xs text-slate-500">No granted or purchased themes yet.</p>
                ) : (
                  <div className="rounded-xl border border-slate-800 bg-[#0B111E] divide-y divide-slate-800/80 text-xs">
                    {userThemes.entitlements.map((ut) => (
                      <div key={ut.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <div>
                          <span className="font-semibold text-slate-100">{ut.name}</span>{' '}
                          <span className="text-[11px] text-slate-400">
                            ({ut.source} · {ut.reason || '—'})
                          </span>
                          {userThemes.selectedThemeId === ut.themeId && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-semibold">
                              Active
                            </span>
                          )}
                        </div>
                        {canGrantThemes && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={async () => {
                              if (!detail) return;
                              const reason = window.prompt(`Reason for revoking "${ut.name}":`)?.trim();
                              if (!reason) return;
                              setActionBusy(true);
                              try {
                                await adminFetch(
                                  `/api/admin/themes/${encodeURIComponent(ut.themeId)}/revoke`,
                                  {
                                    method: 'POST',
                                    body: JSON.stringify({ userId: detail.profile.id, reason }),
                                  }
                                );
                                onToast({ kind: 'success', title: `Revoked ${ut.name}` });
                                await loadDetail(detail.profile.id);
                              } catch (err: any) {
                                onToast({ kind: 'error', title: 'Revoke failed', body: err?.message });
                              } finally {
                                setActionBusy(false);
                              }
                            }}
                            className="px-2 py-1 rounded border border-rose-500/30 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/10"
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(statusAction)}
        onClose={() => setStatusAction(null)}
        onConfirm={handleConfirmStatus}
        title={statusAction?.label || 'Update Status'}
        description={`Change status to "${statusAction?.nextStatus}"? Active sessions will be immediately terminated when suspended or banned.`}
        confirmLabel={statusAction?.nextStatus === 'active' ? 'Activate' : statusAction?.nextStatus === 'suspended' ? 'Suspend' : 'Ban Account'}
        confirmPhrase={statusAction?.nextStatus === 'banned' ? 'BAN USER' : undefined}
        destructive={statusAction?.nextStatus !== 'active'}
        busy={actionBusy}
      />

      {/* Change Role Modal (super_admin only) */}
      <Modal
        open={roleModalOpen}
        onClose={() => setRoleModalOpen(false)}
        title="Change Account Role"
        subtitle="Super admin permission + recent password confirmation required."
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleRoleUpdate} className="space-y-4">
          <select
            aria-label="New role"
            value={nextRole}
            onChange={(e) => setNextRole(e.target.value as UserRole)}
            className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3.5 py-2.5 text-sm text-slate-100"
          >
            {ROLE_OPTIONS.filter((o) => o.value).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRoleModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={actionBusy}
              className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
            >
              {actionBusy ? 'Saving…' : 'Save Role'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Kenya DPA Anonymize Modal */}
      <Modal
        open={anonymizeOpen}
        onClose={() => setAnonymizeOpen(false)}
        title="Anonymize & Delete Personal Data"
        subtitle="Follows Kenya Data Protection Act erasure principles: permanently strips PII, credentials, media, and links."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleAnonymize} className="space-y-4">
          <p className="text-xs text-rose-300 bg-rose-950/30 border border-rose-500/30 rounded-xl p-3">
            This permanently erases name, username, email, phone, bio, E2EE keys, moments, OAuth links, passkeys, and sessions. Cannot be undone.
          </p>
          <div className="space-y-1">
            <label className="block text-xs text-slate-400">Reason (logged)</label>
            <input
              type="text"
              value={anonymizeReason}
              onChange={(e) => setAnonymizeReason(e.target.value)}
              placeholder="e.g., User erasure request under Kenya DPA"
              className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-xs text-slate-100"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs text-slate-400">
              Type <span className="font-mono font-bold text-slate-100">{expectedDeletePhrase}</span> to confirm
            </label>
            <input
              type="text"
              required
              value={anonymizePhrase}
              onChange={(e) => setAnonymizePhrase(e.target.value)}
              placeholder={expectedDeletePhrase}
              className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAnonymizeOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={actionBusy || anonymizePhrase.trim() !== expectedDeletePhrase}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-xs font-semibold text-white"
            >
              {actionBusy ? 'Erasing…' : 'Erase PII Permanently'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Report-scoped message viewer */}
      <Modal
        open={Boolean(reportMsgPreview)}
        onClose={() => setReportMsgPreview(null)}
        title="Reported Message Evidence"
        subtitle="Audit-logged single-message inspection attached to user report"
        maxWidthClass="max-w-md"
      >
        {reportMsgPreview && (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl border border-slate-800 bg-[#0B111E] p-3.5 space-y-1.5">
              <p className="text-slate-400">
                Sender: <strong className="text-slate-200">{reportMsgPreview.senderName || reportMsgPreview.senderUsername || 'Unknown'}</strong>
                {reportMsgPreview.roomId && ` · Room ${reportMsgPreview.roomId}`}
              </p>
              <p className="text-sm text-slate-100 whitespace-pre-wrap break-words bg-slate-900/70 rounded-lg p-2.5 border border-slate-800">
                {reportMsgPreview.content}
              </p>
              <p className="text-[11px] text-slate-500">
                Sent {new Date(reportMsgPreview.timestamp).toLocaleString()} · Report {reportMsgPreview.reportId}
              </p>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
