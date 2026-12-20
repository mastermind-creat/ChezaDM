import React, { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, Loader2 } from 'lucide-react';
import { adminFetch } from './adminApi';

export const AdminVerificationsPage: React.FC<{
  permissions: string[];
  onToast: (t: { kind: 'success' | 'error' | 'info'; title: string; body?: string }) => void;
}> = ({ permissions, onToast }) => {
  const canRevoke = permissions.includes('verification:revoke');
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<any[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch<{ items: any[] }>('/api/admin/trust/verifications');
      setItems(res.items || []);
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Failed to load business verifications', body: err?.message });
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (id: string, action: 'approve' | 'reject' | 'request_changes' | 'revoke') => {
    try {
      await adminFetch(`/api/admin/trust/verifications/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ reason: reasons[id] || '' }),
      });
      onToast({ kind: 'success', title: `Application ${action.replace('_', ' ')}` });
      void load();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Action failed', body: err?.message });
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-slate-400 text-sm p-6">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading business verification queue…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
          <BadgeCheck className="w-5 h-5 text-emerald-400" /> Verified Businesses
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Review registration details and verified phone applications. No ID documents are collected. All decisions are audit-logged.
        </p>
      </div>

      {items.length === 0 && <p className="text-xs text-slate-500">No business applications yet.</p>}

      <div className="space-y-3">
        {items.map((item) => (
          <div key={item.id} className="rounded-xl border border-slate-800 bg-[#11192B] p-4 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-slate-100">{item.businessName}</p>
                <p className="text-slate-400">
                  {item.category} • {item.county} • Reg: <span className="font-mono text-slate-200">{item.registrationNumber}</span> • Phone: {item.verifiedPhone}
                </p>
              </div>
              <span className="font-semibold uppercase tracking-wide text-sky-300">{item.status}</span>
            </div>
            {item.expiresAt && (
              <p className="text-slate-500">Expires: {new Date(item.expiresAt).toISOString().slice(0, 10)}</p>
            )}
            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800">
              <input
                value={reasons[item.id] || ''}
                onChange={(e) => setReasons({ ...reasons, [item.id]: e.target.value })}
                placeholder="Reason (required for reject / changes / revoke)"
                className="flex-1 min-w-[200px] rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
              />
              <button
                type="button"
                onClick={() => act(item.id, 'approve')}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-semibold"
              >
                Approve (1 yr)
              </button>
              <button
                type="button"
                onClick={() => act(item.id, 'request_changes')}
                className="px-3 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 font-semibold"
              >
                Request Changes
              </button>
              <button
                type="button"
                onClick={() => act(item.id, 'reject')}
                className="px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 font-semibold"
              >
                Reject
              </button>
              {canRevoke && item.status === 'approved' && (
                <button
                  type="button"
                  onClick={() => act(item.id, 'revoke')}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
                >
                  Revoke Badge
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
