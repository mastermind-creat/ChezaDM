import React, { useCallback, useEffect, useState } from 'react';
import { Globe, Loader2, Plus, ShieldAlert, Trash2, Play, BarChart3, Sliders } from 'lucide-react';
import { adminFetch } from './adminApi';

interface ScamRule {
  id: string;
  category: string;
  patternType: 'keyword' | 'regex';
  pattern: string;
  weight: number;
  locale: 'en' | 'sw' | 'both';
  descriptionEn: string;
  descriptionSw: string;
  enabled: boolean;
}

interface TrustedDomain {
  id: string;
  domain: string;
  brandName: string;
  category: string;
  enabled: boolean;
}

interface TrustConfig {
  scam_shield_enabled: boolean;
  scam_alerts_enabled: boolean;
  verification_enabled: boolean;
  chamas_enabled: boolean;
  chama_reminders_enabled: boolean;
  scam_rewards_enabled: boolean;
  scam_daily_free_limit: number;
  scam_daily_premium_limit: number;
  chama_plus_price_kes_subunits: number;
  business_verification_fee_kes_subunits: number;
  chama_free_member_limit: number;
}

export const AdminScamShieldPage: React.FC<{
  permissions: string[];
  onToast: (t: { kind: 'success' | 'error' | 'info'; title: string; body?: string }) => void;
}> = ({ permissions, onToast }) => {
  const perms = new Set(permissions);
  const canWriteRules = perms.has('scam:rules:write');
  const canWritePlans = perms.has('plans:write');

  const [tab, setTab] = useState<'rules' | 'test' | 'domains' | 'stats' | 'flags'>('rules');
  const [loading, setLoading] = useState(true);
  const [rules, setRules] = useState<ScamRule[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [domains, setDomains] = useState<TrustedDomain[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [config, setConfig] = useState<TrustConfig | null>(null);

  // Rule form
  const [newRule, setNewRule] = useState({
    category: 'impersonation',
    patternType: 'keyword' as 'keyword' | 'regex',
    pattern: '',
    weight: 40,
    locale: 'both' as 'en' | 'sw' | 'both',
    descriptionEn: '',
    descriptionSw: '',
    enabled: true,
  });

  // Domain form
  const [newDomain, setNewDomain] = useState({ domain: '', brandName: '', category: 'official' });

  // Test console
  const [testText, setTestText] = useState('');
  const [testResult, setTestResult] = useState<any>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [rulesRes, domainsRes, statsRes, cfgRes] = await Promise.all([
        adminFetch<{ rules: ScamRule[]; categories: string[] }>('/api/admin/trust/scam/rules'),
        adminFetch<{ domains: TrustedDomain[] }>('/api/admin/trust/scam/domains'),
        adminFetch('/api/admin/trust/scam/stats?days=14'),
        adminFetch<TrustConfig>('/api/admin/trust/config'),
      ]);
      setRules(rulesRes.rules);
      setCategories(rulesRes.categories);
      setDomains(domainsRes.domains);
      setStats(statsRes);
      setConfig(cfgRes);
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Failed to load Scam Shield', body: err?.message });
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/trust/scam/rules', {
        method: 'POST',
        body: JSON.stringify(newRule),
      });
      setNewRule({ ...newRule, pattern: '', descriptionEn: '', descriptionSw: '' });
      onToast({ kind: 'success', title: 'Rule saved' });
      void loadAll();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not save rule', body: err?.message });
    }
  };

  const handleToggleRule = async (r: ScamRule) => {
    try {
      await adminFetch('/api/admin/trust/scam/rules', {
        method: 'POST',
        body: JSON.stringify({ ...r, enabled: !r.enabled }),
      });
      onToast({ kind: 'success', title: r.enabled ? 'Rule disabled' : 'Rule enabled' });
      void loadAll();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Failed to update rule', body: err?.message });
    }
  };

  const handleDeleteRule = async (id: string) => {
    try {
      await adminFetch(`/api/admin/trust/scam/rules/${id}`, { method: 'DELETE' });
      onToast({ kind: 'success', title: 'Rule deleted' });
      void loadAll();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not delete rule', body: err?.message });
    }
  };

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/trust/scam/domains', {
        method: 'POST',
        body: JSON.stringify(newDomain),
      });
      setNewDomain({ domain: '', brandName: '', category: 'official' });
      onToast({ kind: 'success', title: 'Trusted domain added' });
      void loadAll();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not add domain', body: err?.message });
    }
  };

  const handleDeleteDomain = async (id: string) => {
    try {
      await adminFetch(`/api/admin/trust/scam/domains/${id}`, { method: 'DELETE' });
      onToast({ kind: 'success', title: 'Domain removed' });
      void loadAll();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not remove domain', body: err?.message });
    }
  };

  const handleRunTest = async () => {
    try {
      const res = await adminFetch('/api/admin/trust/scam/test', {
        method: 'POST',
        body: JSON.stringify({ text: testText }),
      });
      setTestResult(res);
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Test failed', body: err?.message });
    }
  };

  const handleSaveConfig = async () => {
    if (!config) return;
    try {
      const updated = await adminFetch<TrustConfig>('/api/admin/trust/config', {
        method: 'PATCH',
        body: JSON.stringify(config),
      });
      setConfig(updated);
      onToast({ kind: 'success', title: 'Trust Suite flags & settings updated' });
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not save settings', body: err?.message });
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-slate-400 text-sm p-6">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading Scam Shield…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-amber-400" /> Scam Shield Console
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Deterministic rules, trusted domain allowlist, test console, quotas & feature flags. Never stores raw user messages.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'rules', label: 'Rules', icon: ShieldAlert },
            { id: 'test', label: 'Test Console', icon: Play },
            { id: 'domains', label: 'Trusted Domains', icon: Globe },
            { id: 'stats', label: 'Stats', icon: BarChart3 },
            { id: 'flags', label: 'Flags & Quotas', icon: Sliders },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                tab === item.id
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'bg-slate-800/70 text-slate-300 hover:bg-slate-800 border border-slate-700/70'
              }`}
            >
              <item.icon className="w-3.5 h-3.5" /> {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'rules' && (
        <div className="space-y-4">
          {canWriteRules && (
            <form
              onSubmit={handleSaveRule}
              className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 grid grid-cols-1 md:grid-cols-3 gap-3"
            >
              <select
                value={newRule.category}
                onChange={(e) => setNewRule({ ...newRule, category: e.target.value })}
                className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select
                value={newRule.patternType}
                onChange={(e) => setNewRule({ ...newRule, patternType: e.target.value as any })}
                className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
              >
                <option value="keyword">Keywords (pipe | separated)</option>
                <option value="regex">Regex</option>
              </select>
              <input
                type="number"
                min={0}
                max={100}
                value={newRule.weight}
                onChange={(e) => setNewRule({ ...newRule, weight: Number(e.target.value) })}
                placeholder="Weight (0-100)"
                className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
              />
              <input
                value={newRule.pattern}
                onChange={(e) => setNewRule({ ...newRule, pattern: e.target.value })}
                placeholder="Pattern (e.g. send fee|registration fee)"
                required
                className="md:col-span-3 rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
              />
              <input
                value={newRule.descriptionEn}
                onChange={(e) => setNewRule({ ...newRule, descriptionEn: e.target.value })}
                placeholder="Plain English reason"
                required
                className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
              />
              <input
                value={newRule.descriptionSw}
                onChange={(e) => setNewRule({ ...newRule, descriptionSw: e.target.value })}
                placeholder="Plain Swahili reason"
                required
                className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
              />
              <button
                type="submit"
                className="rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs px-4 py-2 flex items-center justify-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add Rule
              </button>
            </form>
          )}

          <div className="space-y-2">
            {rules.map((r) => (
              <div
                key={r.id}
                className="rounded-xl border border-slate-800 bg-[#11192B] p-3.5 flex flex-wrap items-start justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-100">{r.category}</span>
                    <span className="text-slate-400">({r.patternType}, w={r.weight}, {r.locale})</span>
                    <span className={r.enabled ? 'text-emerald-400' : 'text-slate-500'}>
                      {r.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </div>
                  <p className="text-xs font-mono text-sky-300 break-all">{r.pattern}</p>
                  <p className="text-[11px] text-slate-400">EN: {r.descriptionEn}</p>
                  <p className="text-[11px] text-slate-500">SW: {r.descriptionSw}</p>
                </div>
                {canWriteRules && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleRule(r)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-800 text-slate-200 hover:bg-slate-700"
                    >
                      {r.enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRule(r.id)}
                      aria-label="Delete rule"
                      className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'test' && (
        <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 space-y-4">
          <textarea
            value={testText}
            onChange={(e) => setTestText(e.target.value)}
            rows={4}
            placeholder="Paste sample SMS or suspicious link to test deterministic rules and redaction…"
            className="w-full rounded-xl bg-slate-900 border border-slate-700 p-3 text-xs text-slate-100"
          />
          <button
            type="button"
            onClick={handleRunTest}
            className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs"
          >
            Run Rule Engine Test
          </button>
          {testResult && (
            <div className="space-y-2 text-xs text-slate-200 border-t border-slate-800 pt-3">
              <p>
                <strong>Verdict:</strong> {testResult.verdict} (score {testResult.score}/100)
              </p>
              <p className="text-slate-400">
                <strong>Redacted preview:</strong> {testResult.redactedPreview}
              </p>
              <p>
                <strong>Rule hits:</strong> {testResult.ruleHits?.length || 0} | <strong>Links flagged:</strong>{' '}
                {testResult.linkFindings?.length || 0}
              </p>
              <ul className="list-disc pl-5 text-slate-300 space-y-1">
                {testResult.reasonsEn?.map((r: string, i: number) => <li key={i}>{r}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}

      {tab === 'domains' && (
        <div className="space-y-4">
          {canWriteRules && (
            <form
              onSubmit={handleAddDomain}
              className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 grid grid-cols-1 md:grid-cols-4 gap-3"
            >
              <input
                value={newDomain.domain}
                onChange={(e) => setNewDomain({ ...newDomain, domain: e.target.value })}
                placeholder="safaricom.co.ke"
                required
                className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
              />
              <input
                value={newDomain.brandName}
                onChange={(e) => setNewDomain({ ...newDomain, brandName: e.target.value })}
                placeholder="Brand name"
                required
                className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
              />
              <input
                value={newDomain.category}
                onChange={(e) => setNewDomain({ ...newDomain, category: e.target.value })}
                placeholder="telco / bank / gov"
                className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
              />
              <button
                type="submit"
                className="rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs px-4 py-2"
              >
                Add Trusted Domain
              </button>
            </form>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {domains.map((d) => (
              <div key={d.id} className="rounded-xl border border-slate-800 bg-[#11192B] p-3 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-slate-100">{d.domain}</p>
                  <p className="text-[11px] text-slate-400">{d.brandName} • {d.category}</p>
                </div>
                {canWriteRules && (
                  <button
                    type="button"
                    onClick={() => handleDeleteDomain(d.id)}
                    className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'stats' && stats && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4">
            <p className="text-xs text-slate-400">Gemini Budget Today</p>
            <p className="text-2xl font-bold text-sky-400 mt-1">
              {stats.geminiBudget?.usedToday ?? 0} / {stats.geminiBudget?.dailyLimit ?? 0}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4">
            <p className="text-xs text-slate-400 mb-2">Verdict Mix (14d)</p>
            {stats.verdictMix?.length ? (
              stats.verdictMix.map((v: any) => (
                <div key={v.verdict} className="flex justify-between text-xs text-slate-200 py-0.5">
                  <span>{v.verdict}</span>
                  <strong>{v.count}</strong>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-500">No checks yet.</p>
            )}
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4">
            <p className="text-xs text-slate-400 mb-2">Top Categories (14d)</p>
            {stats.topCategories?.length ? (
              stats.topCategories.map((c: any) => (
                <div key={c.category} className="flex justify-between text-xs text-slate-200 py-0.5">
                  <span>{c.category}</span>
                  <strong>{c.count}</strong>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-500">No categories yet.</p>
            )}
          </div>
        </div>
      )}

      {tab === 'flags' && config && (
        <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(
              [
                ['scam_shield_enabled', 'Scam Shield'],
                ['scam_alerts_enabled', 'Community Scam Alerts & Reporting'],
                ['verification_enabled', 'Verified Businesses'],
                ['chamas_enabled', 'Chama Rooms (record-keeping only)'],
                ['chama_reminders_enabled', 'Chama Cron Reminders'],
                ['scam_rewards_enabled', 'Scam Rewards (future flag)'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center justify-between rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2.5 text-xs text-slate-200">
                <span>{label}</span>
                <input
                  type="checkbox"
                  disabled={!canWritePlans}
                  checked={Boolean(config[key])}
                  onChange={(e) => setConfig({ ...config, [key]: e.target.checked })}
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="text-xs text-slate-400 space-y-1 block">
              Free daily scam checks
              <input
                type="number"
                disabled={!canWritePlans}
                value={config.scam_daily_free_limit}
                onChange={(e) => setConfig({ ...config, scam_daily_free_limit: Number(e.target.value) })}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </label>
            <label className="text-xs text-slate-400 space-y-1 block">
              Premium daily scam checks
              <input
                type="number"
                disabled={!canWritePlans}
                value={config.scam_daily_premium_limit}
                onChange={(e) => setConfig({ ...config, scam_daily_premium_limit: Number(e.target.value) })}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </label>
            <label className="text-xs text-slate-400 space-y-1 block">
              Free Chama member limit
              <input
                type="number"
                disabled={!canWritePlans}
                value={config.chama_free_member_limit}
                onChange={(e) => setConfig({ ...config, chama_free_member_limit: Number(e.target.value) })}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </label>
            <label className="text-xs text-slate-400 space-y-1 block">
              Chama Plus price (KES subunits)
              <input
                type="number"
                disabled={!canWritePlans}
                value={config.chama_plus_price_kes_subunits}
                onChange={(e) =>
                  setConfig({ ...config, chama_plus_price_kes_subunits: Number(e.target.value) })
                }
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </label>
            <label className="text-xs text-slate-400 space-y-1 block">
              Verification yearly fee (KES subunits)
              <input
                type="number"
                disabled={!canWritePlans}
                value={config.business_verification_fee_kes_subunits}
                onChange={(e) =>
                  setConfig({ ...config, business_verification_fee_kes_subunits: Number(e.target.value) })
                }
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </label>
          </div>

          {canWritePlans ? (
            <button
              type="button"
              onClick={handleSaveConfig}
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold"
            >
              Save Flags & Pricing Settings
            </button>
          ) : (
            <p className="text-xs text-slate-500">Requires plans:write permission to change flags or prices.</p>
          )}
        </div>
      )}
    </div>
  );
};
