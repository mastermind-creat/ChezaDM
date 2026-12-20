import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Landmark, Loader2, Lock } from 'lucide-react';
import { adminFetch } from './adminApi';

export const AdminChamasPage: React.FC<{
  permissions: string[];
  withReauth: <T>(fn: () => Promise<T>) => Promise<T | null>;
  onToast: (t: { kind: 'success' | 'error' | 'info'; title: string; body?: string }) => void;
}> = ({ permissions, withReauth, onToast }) => {
  const perms = new Set(permissions);
  const canSuspend = perms.has('chamas:suspend');
  const canInspect = perms.has('chamas:inspect');

  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<any>(null);
  const [inspectForm, setInspectForm] = useState({ roomId: '', disputeOrReportId: '', reason: '' });
  const [inspectedData, setInspectedData] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setOverview(await adminFetch('/api/admin/trust/chamas'));
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Failed to load Chamas overview', body: err?.message });
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSuspendToggle = async (roomId: string, currentlySuspended: boolean) => {
    try {
      await adminFetch(`/api/admin/trust/chamas/${roomId}/${currentlySuspended ? 'unsuspend' : 'suspend'}`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Moderation action' }),
      });
      onToast({ kind: 'success', title: currentlySuspended ? 'Chama restored' : 'Chama suspended' });
      void load();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Action failed', body: err?.message });
    }
  };

  const handleInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await withReauth(() =>
        adminFetch(`/api/admin/trust/chamas/${inspectForm.roomId.trim().toUpperCase()}/inspect`, {
          method: 'POST',
          body: JSON.stringify({
            disputeOrReportId: inspectForm.disputeOrReportId.trim(),
            reason: inspectForm.reason.trim(),
          }),
        })
      );
      if (res) {
        setInspectedData(res);
        onToast({ kind: 'info', title: 'Ledger inspection recorded in audit log' });
      }
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Inspection denied', body: err?.message });
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-slate-400 text-sm p-6">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading Chamas overview…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
          <Landmark className="w-5 h-5 text-emerald-400" /> Chamas (Metadata Only)
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Admins see NO ledger amounts or entries by default. Inspecting a ledger requires a linked dispute/report, a written reason, password re-entry, and an audit log entry.
        </p>
      </div>

      {overview?.counts && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            ['Total Chamas', overview.counts.total],
            ['Chama Plus', overview.counts.plus],
            ['Suspended', overview.counts.suspended],
            ['Open Disputes', overview.counts.openDisputes],
          ].map(([label, val]) => (
            <div key={String(label)} className="rounded-xl border border-slate-800 bg-[#11192B] p-4">
              <p className="text-[11px] text-slate-400">{label}</p>
              <p className="text-2xl font-bold text-slate-100 mt-1">{val}</p>
            </div>
          ))}
        </div>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-200">Active & Suspended Chamas</h2>
        {(overview?.chamas || []).map((c: any) => (
          <div key={c.roomId} className="rounded-xl border border-slate-800 bg-[#11192B] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <p className="font-bold text-slate-100">
                {c.name} <span className="font-mono text-slate-400">({c.roomId})</span>
              </p>
              <p className="text-slate-400">
                {c.memberCount} members • {c.frequency} • {c.mode} • Plan: {c.planTier} • Disputes: {c.openDisputes} • Status: {c.status}
              </p>
            </div>
            {canSuspend && (
              <button
                type="button"
                onClick={() => handleSuspendToggle(c.roomId, c.status === 'suspended')}
                className={`px-3 py-1.5 rounded-lg font-semibold ${
                  c.status === 'suspended' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                {c.status === 'suspended' ? 'Unsuspend' : 'Suspend'}
              </button>
            )}
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-200">Disputes Queue</h2>
        {(overview?.disputes || []).map((d: any) => (
          <div key={d.id} className="rounded-xl border border-slate-800 bg-[#11192B] p-3 text-xs space-y-1">
            <p className="font-semibold text-slate-100">
              {d.roomName} ({d.roomId}) — Dispute ID: <span className="font-mono text-sky-300">{d.id}</span> [{d.status}]
            </p>
            <p className="text-slate-400">{d.reason}</p>
          </div>
        ))}
      </section>

      {canInspect && (
        <form onSubmit={handleInspect} className="rounded-2xl border border-amber-500/30 bg-[#11192B] p-4 space-y-3">
          <p className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" /> Gated Ledger Inspection (Requires Password Re-entry)
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input
              required
              value={inspectForm.roomId}
              onChange={(e) => setInspectForm({ ...inspectForm, roomId: e.target.value })}
              placeholder="Room ID (e.g. CHM...)"
              className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
            />
            <input
              required
              value={inspectForm.disputeOrReportId}
              onChange={(e) => setInspectForm({ ...inspectForm, disputeOrReportId: e.target.value })}
              placeholder="Linked Dispute or Report ID"
              className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
            />
            <input
              required
              value={inspectForm.reason}
              onChange={(e) => setInspectForm({ ...inspectForm, reason: e.target.value })}
              placeholder="Reason for inspection (min 10 chars)"
              className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5" /> Inspect Ledger (Audit Logged)
          </button>
          {inspectedData && (
            <div className="border-t border-slate-800 pt-3 text-xs space-y-1">
              <p className="text-slate-300">
                Chain Valid: <strong>{inspectedData.chain?.valid ? 'YES' : 'NO'}</strong> ({inspectedData.entries?.length || 0} entries)
              </p>
              {(inspectedData.entries || []).map((e: any) => (
                <div key={e.id} className="font-mono text-[11px] text-slate-400">
                  #{e.seq} {e.entryType} {e.amountMinor / 100} KES ({e.method}) — {e.reason}
                </div>
              ))}
            </div>
          )}
        </form>
      )}
    </div>
  );
};
