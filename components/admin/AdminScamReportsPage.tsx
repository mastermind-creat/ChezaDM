import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Loader2, Megaphone, X } from 'lucide-react';
import { adminFetch } from './adminApi';

export const AdminScamReportsPage: React.FC<{
  permissions: string[];
  onToast: (t: { kind: 'success' | 'error' | 'info'; title: string; body?: string }) => void;
}> = ({ permissions, onToast }) => {
  const perms = new Set(permissions);
  const canPublish = perms.has('alerts:publish');
  const [loading, setLoading] = useState(true);
  const [reports, setReports] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [appeals, setAppeals] = useState<any[]>([]);
  const [summaryEn, setSummaryEn] = useState<Record<string, string>>({});
  const [summarySw, setSummarySw] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminFetch<any>('/api/admin/trust/scam/reports');
      setReports(data.reports || []);
      setAlerts(data.alerts || []);
      setAppeals(data.appeals || []);
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Failed to load scam reports', body: err?.message });
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleReview = async (id: string, action: 'approve' | 'reject') => {
    try {
      await adminFetch(`/api/admin/trust/scam/reports/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      onToast({ kind: 'success', title: `Report ${action}d` });
      void load();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Review failed', body: err?.message });
    }
  };

  const handlePublishAlert = async (report: any) => {
    try {
      await adminFetch(`/api/admin/trust/scam/reports/${report.id}/publish-alert`, {
        method: 'POST',
        body: JSON.stringify({
          county: report.county,
          summaryEn: summaryEn[report.id] || `Multiple users flagged this ${report.indicatorType} for ${report.category}.`,
          summarySw: summarySw[report.id] || `Watumiaji kadhaa wameripoti ${report.indicatorType} hii kuhusiana na ${report.category}.`,
        }),
      });
      onToast({ kind: 'success', title: 'Public alert published' });
      void load();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Cannot publish alert', body: err?.message });
    }
  };

  const handleTakedown = async (alertId: string) => {
    try {
      await adminFetch(`/api/admin/trust/scam/alerts/${alertId}/takedown`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Admin takedown' }),
      });
      onToast({ kind: 'success', title: 'Alert taken down' });
      void load();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Takedown failed', body: err?.message });
    }
  };

  const handleAppeal = async (appealId: string, decision: 'upheld' | 'overturned') => {
    try {
      await adminFetch(`/api/admin/trust/scam/appeals/${appealId}`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, reviewNote: `Reviewed: ${decision}` }),
      });
      onToast({ kind: 'success', title: `Appeal ${decision}` });
      void load();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Appeal review failed', body: err?.message });
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-slate-400 text-sm p-6">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading scam moderation queue…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-amber-400" /> Community Scam Reports & Alerts
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Indicators are published publicly only after at least 3 independent reports AND admin approval. Never publish individual names.
        </p>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-200">Reports Queue ({reports.length})</h2>
        {reports.length === 0 && <p className="text-xs text-slate-500">No community reports yet.</p>}
        {reports.map((r) => (
          <div key={r.id} className="rounded-xl border border-slate-800 bg-[#11192B] p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="space-x-2">
                <strong className="text-slate-100">{r.category}</strong>
                <span className="text-slate-400">{r.county}</span>
                <span className="text-amber-300 font-semibold">{r.status}</span>
                {r.indicatorNormalized && (
                  <span className="font-mono text-sky-300">
                    {r.indicatorType}: {r.indicatorNormalized} ({r.independentCount} independent)
                  </span>
                )}
              </div>
              <div className="flex gap-1.5">
                {r.status === 'open' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleReview(r.id, 'approve')}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-[11px] font-semibold flex items-center gap-1"
                    >
                      <Check className="w-3 h-3" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReview(r.id, 'reject')}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 text-[11px] font-semibold flex items-center gap-1"
                    >
                      <X className="w-3 h-3" /> Reject
                    </button>
                  </>
                )}
              </div>
            </div>
            <p className="text-xs text-slate-300">{r.descriptionRedacted}</p>
            {canPublish && r.status === 'approved' && r.indicatorNormalized && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-2 border-t border-slate-800">
                <input
                  value={summaryEn[r.id] || ''}
                  onChange={(e) => setSummaryEn({ ...summaryEn, [r.id]: e.target.value })}
                  placeholder="Public alert summary (EN)"
                  className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                />
                <input
                  value={summarySw[r.id] || ''}
                  onChange={(e) => setSummarySw({ ...summarySw, [r.id]: e.target.value })}
                  placeholder="Public alert summary (SW)"
                  className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => handlePublishAlert(r)}
                  className="rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold px-3 py-1.5 flex items-center justify-center gap-1"
                >
                  <Megaphone className="w-3.5 h-3.5" /> Publish Alert
                </button>
              </div>
            )}
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-200">Published Alerts ({alerts.length})</h2>
        {alerts.map((a) => (
          <div key={a.id} className="rounded-xl border border-slate-800 bg-[#11192B] p-3 flex items-center justify-between gap-3 text-xs">
            <div>
              <p className="font-semibold text-slate-100">
                {a.indicatorValue} ({a.county}) — reported by {a.reportCount} users
              </p>
              <p className="text-slate-400">{a.summaryEn}</p>
            </div>
            {canPublish && a.status === 'published' ? (
              <button
                type="button"
                onClick={() => handleTakedown(a.id)}
                className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 font-semibold"
              >
                Takedown
              </button>
            ) : (
              <span className="text-slate-500">{a.status}</span>
            )}
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-200">Appeals Queue ({appeals.length})</h2>
        {appeals.map((ap) => (
          <div key={ap.id} className="rounded-xl border border-slate-800 bg-[#11192B] p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <p className="font-semibold text-slate-100">Appeal for {ap.indicatorValue} ({ap.status})</p>
              <p className="text-slate-400">{ap.reason}</p>
            </div>
            {canPublish && ap.status === 'open' && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleAppeal(ap.id, 'upheld')}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200"
                >
                  Uphold
                </button>
                <button
                  type="button"
                  onClick={() => handleAppeal(ap.id, 'overturned')}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300"
                >
                  Overturn & Takedown
                </button>
              </div>
            )}
          </div>
        ))}
      </section>
    </div>
  );
};
