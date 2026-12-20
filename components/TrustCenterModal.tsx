import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Landmark,
  Loader2,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ChamaWorkspacePanel } from './ChamaWorkspacePanel';

interface TrustFlagsBootstrap {
  flags: {
    scam_shield_enabled: boolean;
    scam_alerts_enabled: boolean;
    verification_enabled: boolean;
    chamas_enabled: boolean;
    chama_reminders_enabled: boolean;
  };
  pricing: {
    businessVerificationFeeKes: number;
    chamaPlusPriceKes: number;
    chamaFreeMemberLimit: number;
  };
  counties: string[];
  scamCategories: string[];
  businessCategories: string[];
  disclaimerEn: string;
  disclaimerSw: string;
}

const VERDICT_STYLES: Record<string, { label: string; labelSw: string; cls: string }> = {
  likely_scam: {
    label: 'Likely scam',
    labelSw: 'Uwezekano mkubwa wa ulaghai',
    cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  },
  suspicious: {
    label: 'Suspicious',
    labelSw: 'Inatia shaka',
    cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  },
  no_red_flags: {
    label: 'No red flags found',
    labelSw: 'Hakuna dalili za ulaghai zilizopatikana',
    cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  },
  cant_tell: {
    label: "Can't tell",
    labelSw: 'Haijulikani',
    cls: 'bg-slate-700/40 text-slate-300 border-slate-600/50',
  },
};

export const TrustCenterModal: React.FC<{
  open: boolean;
  initialTab?: 'shield' | 'alerts' | 'verify' | 'chamas';
  onClose: () => void;
}> = ({ open, initialTab = 'shield', onClose }) => {
  const [boot, setBoot] = useState<TrustFlagsBootstrap | null>(null);
  const [tab, setTab] = useState<'shield' | 'alerts' | 'verify' | 'chamas'>(initialTab);
  const [lang, setLang] = useState<'en' | 'sw'>('en');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Scam Shield
  const [checkText, setCheckText] = useState('');
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<any>(null);

  // Alerts & Report
  const [countyFilter, setCountyFilter] = useState('All');
  const [alerts, setAlerts] = useState<any[]>([]);
  const [lookupQ, setLookupQ] = useState('');
  const [lookupRes, setLookupRes] = useState<any>(null);
  const [reportForm, setReportForm] = useState({
    category: 'impersonation',
    indicatorType: 'phone',
    indicatorValue: '',
    county: 'Nairobi',
    description: '',
  });
  const [myRep, setMyRep] = useState<any>(null);

  // Business Verification
  const [bizData, setBizData] = useState<any>(null);
  const [otpPhone, setOtpPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpPreview, setOtpPreview] = useState<string | null>(null);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [bizForm, setBizForm] = useState({
    businessName: '',
    category: 'Retail & Shops',
    county: 'Nairobi',
    registrationNumber: '',
    link: '',
  });

  const [appealAlertId, setAppealAlertId] = useState<string | null>(null);
  const [appealReason, setAppealReason] = useState('');
  const [checkoutUrls, setCheckoutUrls] = useState<Record<string, string>>({});

  const loadBootstrap = useCallback(async () => {
    try {
      const r = await fetch('/api/trust/flags', { credentials: 'include' });
      const data = await r.json();
      setBoot(data);
    } catch {
      setError('Unable to load Safety & Trust settings.');
    }
  }, []);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setError(null);
      setNotice(null);
      void loadBootstrap();
    }
  }, [open, initialTab, loadBootstrap]);

  const loadAlerts = useCallback(async (c: string) => {
    const r = await fetch(`/api/scam-alerts?county=${encodeURIComponent(c)}`, { credentials: 'include' });
    if (r.ok) {
      const d = await r.json();
      setAlerts(d.alerts || []);
    }
    const mr = await fetch('/api/scam-reports/me', { credentials: 'include' });
    if (mr.ok) setMyRep(await mr.json());
  }, []);

  const loadVerifications = useCallback(async () => {
    const r = await fetch('/api/verifications/me', { credentials: 'include' });
    if (r.ok) setBizData(await r.json());
  }, []);

  useEffect(() => {
    if (!open || !boot) return;
    if (tab === 'alerts' && boot.flags.scam_alerts_enabled) void loadAlerts(countyFilter);
    if (tab === 'verify' && boot.flags.verification_enabled) void loadVerifications();
  }, [open, boot, tab, countyFilter, loadAlerts, loadVerifications]);

  if (!open) return null;

  const handleScamCheck = async () => {
    setError(null);
    setChecking(true);
    try {
      const r = await fetch('/api/scam-shield/check', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
        body: JSON.stringify({ text: checkText }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Check failed');
      setCheckResult(d);
    } catch (err: any) {
      setError(err?.message);
    } finally {
      setChecking(false);
    }
  };

  const handleLookup = async () => {
    setError(null);
    const r = await fetch(`/api/scam-alerts/lookup?q=${encodeURIComponent(lookupQ)}`, {
      credentials: 'include',
    });
    const d = await r.json();
    if (r.ok) setLookupRes(d);
    else setError(d.error || 'Lookup failed');
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const r = await fetch('/api/scam-reports', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
      body: JSON.stringify(reportForm),
    });
    const d = await r.json();
    if (!r.ok) return setError(d.error || 'Report failed');
    setNotice(d.duplicate ? 'Already reported today — thank you.' : 'Report submitted for moderation review.');
    setReportForm({ ...reportForm, indicatorValue: '', description: '' });
    void loadAlerts(countyFilter);
  };

  const handleSendOtp = async () => {
    setError(null);
    setNotice(null);
    const r = await fetch('/api/verifications/phone/send-otp', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
      body: JSON.stringify({ phone: otpPhone }),
    });
    const d = await r.json();
    if (!r.ok) return setError(d.error || 'Failed to send code');
    setOtpPreview(d.previewCode || null);
    setNotice('Verification code sent.');
  };

  const handleVerifyOtp = async () => {
    setError(null);
    const r = await fetch('/api/verifications/phone/verify-otp', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
      body: JSON.stringify({ phone: otpPhone, code: otpCode }),
    });
    const d = await r.json();
    if (!r.ok) return setError(d.error || 'Invalid code');
    setPhoneVerified(true);
    setNotice('Business phone verified.');
  };

  const handleCreateBizApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const r = await fetch('/api/verifications/applications', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
      body: JSON.stringify({
        ...bizForm,
        phone: otpPhone,
        links: bizForm.link ? [bizForm.link] : [],
      }),
    });
    const d = await r.json();
    if (!r.ok) return setError(d.error || 'Could not submit application');
    setNotice('Application saved. Complete payment to enter review.');
    void loadVerifications();
  };

  const handleSubmitAppeal = async () => {
    if (!appealAlertId || !appealReason.trim()) return;
    setError(null);
    const r = await fetch(`/api/scam-alerts/${encodeURIComponent(appealAlertId)}/appeal`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
      body: JSON.stringify({ reason: appealReason.trim() }),
    });
    const d = await r.json();
    if (!r.ok) return setError(d.error || 'Could not submit appeal');
    setNotice('Appeal submitted for admin review.');
    setAppealAlertId(null);
    setAppealReason('');
  };

  const handleBizCheckout = async (appId: string) => {
    setError(null);
    const r = await fetch(`/api/verifications/applications/${encodeURIComponent(appId)}/checkout`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
      body: JSON.stringify({}),
    });
    const d = await r.json();
    if (!r.ok) return setError(d.error || 'Could not start payment checkout');
    if (d.authorizationUrl) {
      setCheckoutUrls((prev) => ({ ...prev, [appId]: d.authorizationUrl }));
      setNotice('Payment link ready — click "Open Paystack" below to complete payment.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[90vh] overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0B1220] text-slate-100 flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-bold">Safety, Verification & Chamas</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'sw' : 'en')}
              className="px-2.5 py-1 rounded-lg bg-slate-800 text-[11px] font-semibold text-slate-200"
            >
              {lang === 'en' ? 'EN / SW' : 'SW / EN'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 px-5 py-3 border-b border-slate-800 bg-[#080D18]">
          {[
            { id: 'shield', label: 'Scam Shield', icon: ShieldAlert, on: boot?.flags.scam_shield_enabled },
            { id: 'alerts', label: 'Alerts & Report', icon: AlertTriangle, on: boot?.flags.scam_alerts_enabled },
            { id: 'verify', label: 'Verify Business', icon: BadgeCheck, on: boot?.flags.verification_enabled },
            { id: 'chamas', label: 'Chamas', icon: Landmark, on: boot?.flags.chamas_enabled },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                tab === item.id
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:bg-slate-800'
              }`}
            >
              <item.icon className="w-3.5 h-3.5" /> {item.label}
              {!item.on && <span className="text-[10px] opacity-60">(Off)</span>}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
              {notice}
            </div>
          )}

          {!boot ? (
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading…
            </div>
          ) : tab === 'shield' ? (
            !boot.flags.scam_shield_enabled ? (
              <p className="text-xs text-slate-400">Scam Shield is currently turned off by an administrator.</p>
            ) : (
              <div className="space-y-4">
                <p className="text-[11px] rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 px-3 py-2">
                  {lang === 'en' ? boot.disclaimerEn : boot.disclaimerSw}
                </p>
                <textarea
                  value={checkText}
                  onChange={(e) => setCheckText(e.target.value)}
                  rows={4}
                  placeholder={lang === 'en' ? 'Paste a suspicious SMS, message, or link…' : 'Bandika ujumbe au kiungo kinachotia shaka…'}
                  className="w-full rounded-xl bg-slate-900 border border-slate-700 p-3 text-xs text-slate-100"
                />
                <button
                  type="button"
                  disabled={checking}
                  onClick={handleScamCheck}
                  className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center gap-2"
                >
                  {checking && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {lang === 'en' ? 'Check Message' : 'Kagua Ujumbe'}
                </button>
                {checkResult && (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`px-3 py-1 rounded-lg border font-bold ${
                          VERDICT_STYLES[checkResult.verdict]?.cls || VERDICT_STYLES.cant_tell.cls
                        }`}
                      >
                        {lang === 'en'
                          ? VERDICT_STYLES[checkResult.verdict]?.label
                          : VERDICT_STYLES[checkResult.verdict]?.labelSw}
                      </span>
                      <span className="text-slate-400">
                        {checkResult.quota?.remaining} / {checkResult.quota?.limit} checks left today
                      </span>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-200 mb-1">{lang === 'en' ? 'Reasons' : 'Sababu'}</p>
                      <ul className="list-disc pl-5 text-slate-300 space-y-1">
                        {(lang === 'en' ? checkResult.reasonsEn : checkResult.reasonsSw)?.map((r: string, i: number) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-200 mb-1">{lang === 'en' ? 'Next steps' : 'Hatua zinazofuata'}</p>
                      <ul className="list-disc pl-5 text-emerald-300 space-y-1">
                        {(lang === 'en' ? checkResult.nextStepsEn : checkResult.nextStepsSw)?.map((s: string, i: number) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            )
          ) : tab === 'alerts' ? (
            !boot.flags.scam_alerts_enabled ? (
              <p className="text-xs text-slate-400">Community Scam Alerts are currently turned off by an administrator.</p>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap gap-2">
                  <input
                    value={lookupQ}
                    onChange={(e) => setLookupQ(e.target.value)}
                    placeholder="Check a phone, paybill, or link…"
                    className="flex-1 min-w-[200px] rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleLookup}
                    className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5"
                  >
                    <Search className="w-3.5 h-3.5" /> Lookup
                  </button>
                </div>
                {lookupRes && (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
                    {lookupRes.found ? (
                      <p className="text-amber-300 font-semibold">
                        {lookupRes.label || `reported by ${lookupRes.reportCount} users`} ({lookupRes.alerts?.length || 0} published alert(s))
                      </p>
                    ) : (
                      <p className="text-slate-400">No published alerts or reports found for that indicator.</p>
                    )}
                  </div>
                )}

                <form onSubmit={handleReportSubmit} className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-2.5 text-xs">
                  <p className="font-bold text-slate-200">Report a Scam (personal info is automatically redacted)</p>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                    <select
                      value={reportForm.category}
                      onChange={(e) => setReportForm({ ...reportForm, category: e.target.value })}
                      className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2"
                    >
                      {boot.scamCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <select
                      value={reportForm.indicatorType}
                      onChange={(e) => setReportForm({ ...reportForm, indicatorType: e.target.value })}
                      className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2"
                    >
                      <option value="phone">Scammer Phone</option>
                      <option value="paybill">Paybill / Till</option>
                      <option value="url">Link / Website</option>
                      <option value="none">No indicator</option>
                    </select>
                    <input
                      value={reportForm.indicatorValue}
                      onChange={(e) => setReportForm({ ...reportForm, indicatorValue: e.target.value })}
                      placeholder="Indicator value"
                      className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2"
                    />
                    <select
                      value={reportForm.county}
                      onChange={(e) => setReportForm({ ...reportForm, county: e.target.value })}
                      className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2"
                    >
                      {boot.counties.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <textarea
                    required
                    value={reportForm.description}
                    onChange={(e) => setReportForm({ ...reportForm, description: e.target.value })}
                    rows={2}
                    placeholder="Briefly describe what happened (do not include names of individuals)."
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 p-2.5"
                  />
                  <button type="submit" className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold">
                    Submit Report
                  </button>
                </form>

                {myRep?.reputation && (
                  <p className="text-[11px] text-slate-400">
                    Your reporter badge: <strong className="text-emerald-300 uppercase">{myRep.reputation.badgeLevel}</strong> • Score {myRep.reputation.score} ({myRep.reputation.confirmedCount} confirmed)
                  </p>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-200">Published Community Alerts</h3>
                    <select
                      value={countyFilter}
                      onChange={(e) => setCountyFilter(e.target.value)}
                      className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1 text-xs"
                    >
                      <option value="All">All Counties</option>
                      {boot.counties.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  {alerts.length === 0 ? (
                    <p className="text-xs text-slate-500">No published alerts for this county yet.</p>
                  ) : (
                    alerts.map((a) => (
                      <div key={a.id} className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-bold text-amber-300">
                            {a.indicatorValue} • {a.county} • {a.label}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setAppealAlertId(appealAlertId === a.id ? null : a.id);
                              setAppealReason('');
                            }}
                            className="text-[11px] text-sky-300 hover:underline"
                          >
                            Appeal
                          </button>
                        </div>
                        <p className="text-slate-200">{lang === 'en' ? a.summaryEn : a.summarySw}</p>
                        {appealAlertId === a.id && (
                          <div className="flex gap-2 pt-1">
                            <input
                              value={appealReason}
                              onChange={(e) => setAppealReason(e.target.value)}
                              placeholder="Explain why this alert should be reviewed…"
                              className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5"
                            />
                            <button
                              type="button"
                              onClick={handleSubmitAppeal}
                              className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-semibold"
                            >
                              Send Appeal
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )
          ) : tab === 'verify' ? (
            !boot.flags.verification_enabled ? (
              <p className="text-xs text-slate-400">Business Verification is currently turned off by an administrator.</p>
            ) : (
              <div className="space-y-4 text-xs">
                <p className="text-slate-300">
                  Apply for a public <strong>Verified Business</strong> badge (KES {boot.pricing.businessVerificationFeeKes}/year). No ID documents are collected.
                </p>
                {bizData?.activeBadge && (
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 flex items-center gap-2 text-emerald-200">
                    <CheckCircle2 className="w-4 h-4" /> Active badge: <strong>{bizData.activeBadge.businessName}</strong>
                  </div>
                )}
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-2">
                  <p className="font-semibold text-slate-200">1. Verify Business Phone (OTP)</p>
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={otpPhone}
                      onChange={(e) => setOtpPhone(e.target.value)}
                      placeholder="0712345678"
                      className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                    />
                    <button type="button" onClick={handleSendOtp} className="px-3 py-2 rounded-lg bg-sky-500 text-slate-950 font-semibold">
                      Send OTP
                    </button>
                    <input
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="6-digit code"
                      className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 w-28"
                    />
                    <button type="button" onClick={handleVerifyOtp} className="px-3 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold">
                      Verify
                    </button>
                  </div>
                  {otpPreview && <p className="text-[11px] text-amber-300">Preview OTP code: {otpPreview}</p>}
                  {phoneVerified && <p className="text-emerald-300">Phone verified!</p>}
                </div>

                <form onSubmit={handleCreateBizApp} className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-2">
                  <p className="font-semibold text-slate-200">2. Business Details</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <input required value={bizForm.businessName} onChange={(e) => setBizForm({ ...bizForm, businessName: e.target.value })} placeholder="Business name" className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2" />
                    <input required value={bizForm.registrationNumber} onChange={(e) => setBizForm({ ...bizForm, registrationNumber: e.target.value })} placeholder="Registration number (text)" className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2" />
                    <select value={bizForm.category} onChange={(e) => setBizForm({ ...bizForm, category: e.target.value })} className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2">
                      {boot.businessCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <select value={bizForm.county} onChange={(e) => setBizForm({ ...bizForm, county: e.target.value })} className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2">
                      {boot.counties.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <input value={bizForm.link} onChange={(e) => setBizForm({ ...bizForm, link: e.target.value })} placeholder="Official website / social link (optional)" className="md:col-span-2 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2" />
                  </div>
                  <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold">
                    Submit Application
                  </button>
                </form>

                {(bizData?.applications || []).map((a: any) => (
                  <div key={a.id} className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-100">{a.businessName}</p>
                      <p className="text-slate-400">
                        {a.status} • Reg {a.registrationNumber}
                        {a.reviewNote ? ` • Note: ${a.reviewNote}` : ''}
                      </p>
                    </div>
                    {a.status === 'pending_payment' && (
                      <div className="flex items-center gap-2">
                        {checkoutUrls[a.id] ? (
                          <a
                            href={checkoutUrls[a.id]}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold"
                          >
                            Open Paystack
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleBizCheckout(a.id)}
                            className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-semibold"
                          >
                            Pay KES {boot.pricing.businessVerificationFeeKes}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )
          ) : !boot.flags.chamas_enabled ? (
            <p className="text-xs text-slate-400">Chama rooms are currently turned off by an administrator.</p>
          ) : (
            <ChamaWorkspacePanel
              chamaPlusPriceKes={boot.pricing.chamaPlusPriceKes}
              freeMemberLimit={boot.pricing.chamaFreeMemberLimit}
            />
          )}
        </div>
      </div>
    </div>
  );
};

