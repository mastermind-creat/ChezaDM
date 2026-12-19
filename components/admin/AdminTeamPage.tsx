import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Plus, Shield, ShieldAlert, UserCog } from 'lucide-react';
import { adminFetch, type StaffMember } from './adminApi';
import { ConfirmDialog, DataTable, Modal, type DataTableColumn } from './ui';
import type { UserRole, UserStatus } from '../../types';

const STAFF_ROLES: Array<{ value: Exclude<UserRole, 'user'>; label: string }> = [
  { value: 'super_admin', label: 'Super Admin' },
  { value: 'admin', label: 'Admin' },
  { value: 'moderator', label: 'Moderator' },
  { value: 'support', label: 'Support' },
  { value: 'finance', label: 'Finance' },
];

function roleBadgeClass(role: string): string {
  switch (role) {
    case 'super_admin':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    case 'admin':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
    case 'moderator':
      return 'bg-purple-500/15 text-purple-300 border-purple-500/30';
    case 'finance':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    default:
      return 'bg-slate-700/40 text-slate-300 border-slate-600/40';
  }
}

function statusBadgeClass(status: UserStatus): string {
  if (status === 'active') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  if (status === 'suspended') return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
}

export const AdminTeamPage: React.FC<{
  currentUserId: string;
  withReauth: <T>(fn: () => Promise<T>) => Promise<T | null>;
  onToast: (t: { kind: 'success' | 'error' | 'info'; title: string; body?: string }) => void;
}> = ({ currentUserId, withReauth, onToast }) => {
  const [items, setItems] = useState<StaffMember[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create Staff Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<Exclude<UserRole, 'user'>>('moderator');
  const [newTempPassword, setNewTempPassword] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // One-time temporary password display after creation
  const [issuedTempCreds, setIssuedTempCreds] = useState<{
    username: string;
    tempPassword: string;
  } | null>(null);
  const [copiedTemp, setCopiedTemp] = useState(false);

  // Role edit modal
  const [roleTarget, setRoleTarget] = useState<StaffMember | null>(null);
  const [editRole, setEditRole] = useState<UserRole>('moderator');
  const [roleBusy, setRoleBusy] = useState(false);

  // Disable / Enable confirm dialog
  const [statusTarget, setStatusTarget] = useState<{
    member: StaffMember;
    nextStatus: UserStatus;
  } | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);

  const loadTeam = useCallback(async () => {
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
      if (roleFilter) qs.set('role', roleFilter);
      if (statusFilter) qs.set('status', statusFilter);

      const data = await adminFetch<{ items: StaffMember[]; total: number }>(`/api/admin/team?${qs.toString()}`);
      setItems(data.items);
      setTotal(data.total);
    } catch (err: any) {
      setError(err?.message || 'Failed to load staff team.');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, sortBy, sortDir, search, roleFilter, statusFilter]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  const handleSort = (key: string) => {
    if (sortBy === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreateBusy(true);
    try {
      const res = await withReauth(() =>
        adminFetch<{ item: StaffMember; tempPassword: string }>('/api/admin/team', {
          method: 'POST',
          body: JSON.stringify({
            username: newUsername.trim(),
            name: newName.trim(),
            email: newEmail.trim(),
            role: newRole,
            ...(newTempPassword.trim() ? { tempPassword: newTempPassword } : {}),
          }),
        })
      );
      if (!res) {
        setCreateBusy(false);
        return;
      }
      setCreateOpen(false);
      setNewUsername('');
      setNewName('');
      setNewEmail('');
      setNewTempPassword('');
      setIssuedTempCreds({ username: res.item.username, tempPassword: res.tempPassword });
      setCopiedTemp(false);
      onToast({ kind: 'success', title: 'Staff account created', body: `@${res.item.username} (${res.item.role})` });
      await loadTeam();
    } catch (err: any) {
      setCreateError(err?.message || 'Could not create staff account.');
    } finally {
      setCreateBusy(false);
    }
  };

  const handleRoleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleTarget) return;
    setRoleBusy(true);
    try {
      const ok = await withReauth(() =>
        adminFetch(`/api/admin/team/${encodeURIComponent(roleTarget.id)}/role`, {
          method: 'PATCH',
          body: JSON.stringify({ role: editRole }),
        })
      );
      if (!ok) {
        setRoleBusy(false);
        return;
      }
      onToast({ kind: 'success', title: 'Role updated', body: `@${roleTarget.username} -> ${editRole}` });
      setRoleTarget(null);
      await loadTeam();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Failed to update role', body: err?.message });
    } finally {
      setRoleBusy(false);
    }
  };

  const handleStatusConfirm = async () => {
    if (!statusTarget) return;
    setStatusBusy(true);
    try {
      const ok = await withReauth(() =>
        adminFetch(`/api/admin/team/${encodeURIComponent(statusTarget.member.id)}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: statusTarget.nextStatus }),
        })
      );
      if (!ok) {
        setStatusBusy(false);
        return;
      }
      onToast({
        kind: 'success',
        title: 'Account status updated',
        body: `@${statusTarget.member.username} is now ${statusTarget.nextStatus}`,
      });
      setStatusTarget(null);
      await loadTeam();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Status update failed', body: err?.message });
    } finally {
      setStatusBusy(false);
    }
  };

  const columns: DataTableColumn<StaffMember>[] = [
    {
      key: 'username',
      label: 'Staff Member',
      sortable: true,
      render: (m) => (
        <div>
          <div className="font-semibold text-slate-100">
            {m.name} {m.id === currentUserId && <span className="text-[10px] text-sky-400">(You)</span>}
          </div>
          <div className="text-[11px] text-slate-400">
            @{m.username || m.id}
            {m.email ? ` · ${m.email}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      label: 'Role',
      sortable: true,
      render: (m) => (
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${roleBadgeClass(m.role)}`}>
          {m.role}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      render: (m) => (
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${statusBadgeClass(m.status)}`}>
          {m.status}
        </span>
      ),
    },
    {
      key: 'security',
      label: 'Security',
      render: (m) => (
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          <span className={`px-2 py-0.5 rounded-md ${m.totpEnabled ? 'bg-emerald-500/10 text-emerald-300' : 'bg-amber-500/10 text-amber-300'}`}>
            {m.totpEnabled ? '2FA On' : '2FA Pending'}
          </span>
          {m.mustChangePassword && (
            <span className="px-2 py-0.5 rounded-md bg-sky-500/10 text-sky-300">
              PW Reset Req
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'createdAt',
      label: 'Created',
      sortable: true,
      render: (m) => (
        <span className="text-slate-400">{m.createdAt ? new Date(m.createdAt).toLocaleDateString() : '—'}</span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (m) => {
        const isSelf = m.id === currentUserId;
        return (
          <div className="inline-flex items-center gap-1.5 justify-end">
            <button
              type="button"
              disabled={isSelf}
              onClick={() => {
                setRoleTarget(m);
                setEditRole(m.role);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-700 hover:bg-white/5 text-[11px] font-semibold text-slate-200 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              Change Role
            </button>
            {m.status === 'active' ? (
              <button
                type="button"
                disabled={isSelf}
                onClick={() => setStatusTarget({ member: m, nextStatus: 'suspended' })}
                className="px-2.5 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-[11px] font-semibold text-rose-300 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                Disable
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStatusTarget({ member: m, nextStatus: 'active' })}
                className="px-2.5 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-[11px] font-semibold text-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                Re-enable
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100 tracking-tight">Admin Team</h1>
          <p className="text-xs text-slate-400 mt-1">
            Create staff accounts, assign roles, and suspend access. Super Admin only.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setCreateError(null);
            setCreateOpen(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <Plus className="w-4 h-4" />
          <span>Add Staff Account</span>
        </button>
      </div>

      <DataTable
        columns={columns}
        rows={items}
        rowKey={(m) => m.id}
        total={total}
        page={page}
        pageSize={pageSize}
        loading={loading}
        error={error}
        searchValue={search}
        searchPlaceholder="Search staff by name, username, email…"
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        sortBy={sortBy}
        sortDir={sortDir}
        onSortChange={handleSort}
        onPageChange={setPage}
        onRetry={loadTeam}
        filters={[
          {
            key: 'role',
            label: 'Filter by role',
            value: roleFilter,
            onChange: (val) => {
              setRoleFilter(val);
              setPage(1);
            },
            options: [
              { label: 'All roles', value: '' },
              ...STAFF_ROLES.map((r) => ({ label: r.label, value: r.value })),
            ],
          },
          {
            key: 'status',
            label: 'Filter by status',
            value: statusFilter,
            onChange: (val) => {
              setStatusFilter(val);
              setPage(1);
            },
            options: [
              { label: 'All statuses', value: '' },
              { label: 'Active', value: 'active' },
              { label: 'Suspended', value: 'suspended' },
              { label: 'Banned', value: 'banned' },
            ],
          },
        ]}
      />

      {/* Create Staff Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Staff Account"
        subtitle="New staff must change their temporary password and enroll TOTP 2FA on first sign-in."
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Username</label>
              <input
                type="text"
                required
                placeholder="e.g. wambia_mod"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Display Name</label>
              <input
                type="text"
                placeholder="e.g. Wambia Kennedy"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Role</label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as Exclude<UserRole, 'user'>)}
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {STAFF_ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Email (optional)</label>
              <input
                type="email"
                placeholder="staff@chezadm.app"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Temporary Password (optional — leave blank to auto-generate)
            </label>
            <input
              type="text"
              minLength={12}
              placeholder="12+ characters, or leave empty"
              value={newTempPassword}
              onChange={(e) => setNewTempPassword(e.target.value)}
              className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3.5 py-2 text-sm font-mono text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          {createError && (
            <p role="alert" className="text-xs text-rose-400">
              {createError}
            </p>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createBusy}
              className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-semibold text-white"
            >
              {createBusy ? 'Creating…' : 'Create Staff Account'}
            </button>
          </div>
        </form>
      </Modal>

      {/* One-Time Temporary Password Modal */}
      <Modal
        open={issuedTempCreds !== null}
        onClose={() => setIssuedTempCreds(null)}
        title="One-Time Temporary Credentials"
        subtitle="Share this temporary password securely. It will not be shown again."
        maxWidthClass="max-w-md"
      >
        {issuedTempCreds && (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-3 text-xs text-amber-200 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                On first web sign-in, <strong>@{issuedTempCreds.username}</strong> will be forced to choose a new 12+ character password and enroll 2FA.
              </span>
            </div>
            <div className="rounded-xl bg-[#0B111E] border border-slate-700 p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] text-slate-400">Temporary Password</p>
                <p className="text-sm font-mono font-bold text-slate-100 select-all break-all mt-0.5">
                  {issuedTempCreds.tempPassword}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(issuedTempCreds.tempPassword).catch(() => {});
                  setCopiedTemp(true);
                }}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200"
              >
                {copiedTemp ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedTemp ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setIssuedTempCreds(null)}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Change Role Modal */}
      <Modal
        open={roleTarget !== null}
        onClose={() => setRoleTarget(null)}
        title="Change Staff Role"
        subtitle={roleTarget ? `Update permissions for @${roleTarget.username}` : undefined}
        maxWidthClass="max-w-md"
      >
        {roleTarget && (
          <form onSubmit={handleRoleUpdate} className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <UserCog className="w-4 h-4 text-sky-400" />
              <span>
                Current role: <strong className="text-slate-200">{roleTarget.role}</strong>
              </span>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">New Role</label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as UserRole)}
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {STAFF_ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
                <option value="user">user (revoke staff access)</option>
              </select>
            </div>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setRoleTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={roleBusy || editRole === roleTarget.role}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-semibold text-white"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>{roleBusy ? 'Saving…' : 'Save Role'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Disable / Enable Confirm Dialog */}
      <ConfirmDialog
        open={statusTarget !== null}
        onClose={() => setStatusTarget(null)}
        onConfirm={handleStatusConfirm}
        busy={statusBusy}
        destructive={statusTarget?.nextStatus !== 'active'}
        title={statusTarget?.nextStatus === 'active' ? 'Re-enable Staff Account' : 'Disable Staff Account'}
        description={
          statusTarget
            ? statusTarget.nextStatus === 'active'
              ? `Restore active access for @${statusTarget.member.username}?`
              : `Suspend @${statusTarget.member.username} and immediately revoke all active sessions?`
            : ''
        }
        confirmPhrase={
          statusTarget && statusTarget.nextStatus !== 'active'
            ? statusTarget.member.username || statusTarget.member.id
            : undefined
        }
        confirmLabel={statusTarget?.nextStatus === 'active' ? 'Re-enable' : 'Disable Account'}
      />
    </div>
  );
};
