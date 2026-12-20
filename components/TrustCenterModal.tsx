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

  // Chamas
  const [chamas, setChamas] = useState<any[]>([]);
  const [selectedChama, setSelectedChama] = useState<any>(null);
  const [ledger, setLedger] = useState<any[]>([]);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [chamaForm, setChamaForm] = useState({
    name: '',
    contributionKes: 1000,
    frequency: 'monthly',
    mode: 'rotation',
    startDate: new Date().toISOString().slice(0, 10),
  });
  const [contribForm, setContribForm] = useState({ memberId: '', amountKes: 1000, method: 'mpesa_ref', referenceText: '' });
  const [disputeTarget, setDisputeTarget] = useState('');
  const [disputeReason, setDisputeReason] = useState('');
  const [chainStatus, setChainStatus] = useState<any>(null);
  const [appealAlertId, setAppealAlertId] = useState<string | null>(null);
  const [appealReason, setAppealReason] = useState('');
  const [checkoutUrls, setCheckoutUrls] = useState<Record<string, string>>({});
  const [chamaPlusUrl, setChamaPlusUrl] = useState<string | null>(null);
  const [approvalForm, setApprovalForm] = useState({
    kind: 'payout' as 'payout' | 'expense' | 'adjustment',
    memberId: '',
    amountKes: 500,
    note: '',
  });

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

  const loadChamas = useCallback(async () => {
    const r = await fetch('/api/chamas', { credentials: 'include' });
    if (r.ok) {
      const d = await r.json();
      setChamas(d.chamas || []);
    }
  }, []);

  const openChama = useCallback(async (roomId: string) => {
    const [dR, lR, aR] = await Promise.all([
      fetch(`/api/chamas/${roomId}`, { credentials: 'include' }),
      fetch(`/api/chamas/${roomId}/ledger`, { credentials: 'include' }),
      fetch(`/api/chamas/${roomId}/approvals`, { credentials: 'include' }),
    ]);
    if (dR.ok) {
      const det = await dR.json();
      setSelectedChama(det);
      if (det.members?.[0]?.userId) {
        setContribForm((f) => ({ ...f, memberId: f.memberId || det.members[0].userId }));
      }
    }
    if (lR.ok) setLedger((await lR.json()).entries || []);
    if (aR.ok) setApprovals((await aR.json()).requests || []);
  }, []);

  useEffect(() => {
    if (!open || !boot) return;
    if (tab === 'alerts' && boot.flags.scam_alerts_enabled) void loadAlerts(countyFilter);
    if (tab === 'verify' && boot.flags.verification_enabled) void loadVerifications();
    if (tab === 'chamas' && boot.flags.chamas_enabled) void loadChamas();
  }, [open, boot, tab, countyFilter, loadAlerts, loadVerifications, loadChamas]);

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

  const handleCreateChama = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const r = await fetch('/api/chamas', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
      body: JSON.stringify(chamaForm),
    });
    const d = await r.json();
    if (!r.ok) return setError(d.error || 'Could not create Chama');
    setNotice('Chama room created (record-keeping only).');
    void loadChamas();
    if (d.roomId) void openChama(d.roomId);
  };

  const handleRecordContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChama) return;
    setError(null);
    const r = await fetch(`/api/chamas/${selectedChama.roomId}/ledger/contributions`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
      body: JSON.stringify(contribForm),
    });
    const d = await r.json();
    if (!r.ok) return setError(d.error || 'Could not record contribution');
    setNotice('Contribution recorded in append-only ledger.');
    void openChama(selectedChama.roomId);
  };

  const handleRaiseDispute = async () => {
    if (!selectedChama || !disputeTarget) return;
    setError(null);
    const r = await fetch(`/api/chamas/${selectedChama.roomId}/disputes`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
      body: JSON.stringify({ ledgerEntryId: disputeTarget, reason: disputeReason }),
    });
    const d = await r.json();
    if (!r.ok) return setError(d.error || 'Could not raise dispute');
    setNotice('Dispute submitted and officials notified.');
    setDisputeTarget('');
    setDisputeReason('');
  };

  const handleVerifyChain = async () => {
    if (!selectedChama) return;
    const r = await fetch(`/api/chamas/${selectedChama.roomId}/verify-chain`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'ChezaDM' },
    });
    if (r.ok) setChainStatus(await r.json());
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

  const handleChamaPlusCheckout = async () => {
    if (!selectedChama) return;
    setError(null);
    const r = await fetch(`/api/chamas/${selectedChama.roomId}/plus/checkout`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
      body: JSON.stringify({}),
    });
    const d = await r.json();
    if (!r.ok) return setError(d.error || 'Could not start Chama Plus checkout');
    if (d.authorizationUrl) {
      setChamaPlusUrl(d.authorizationUrl);
      setNotice('Chama Plus payment link ready — click "Open Paystack" below.');
    }
  };

  const handleCreateApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChama) return;
    setError(null);
    const r = await fetch(`/api/chamas/${selectedChama.roomId}/approvals`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
      body: JSON.stringify({
        kind: approvalForm.kind,
        payload: {
          memberId: approvalForm.memberId || selectedChama.members?.[0]?.userId,
          amountKes: Number(approvalForm.amountKes),
          reason: approvalForm.note,
        },
      }),
    });
    const d = await r.json();
    if (!r.ok) return setError(d.error || 'Could not propose request');
    setNotice('Approval request created. Requires 2 other officials to approve.');
    setApprovalForm((f) => ({ ...f, note: '' }));
    void openChama(selectedChama.roomId);
  };

  const handleDecideApproval = async (requestId: string, decision: 'approve' | 'reject') => {
    if (!selectedChama) return;
    setError(null);
    const r = await fetch(
      `/api/chamas/${selectedChama.roomId}/approvals/${encodeURIComponent(requestId)}/decide`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ChezaDM' },
        body: JSON.stringify({ decision }),
      }
    );
    const d = await r.json();
    if (!r.ok) return setError(d.error || 'Could not record decision');
    setNotice(`Request ${d.status || decision}.`);
    void openChama(selectedChama.roomId);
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
            <div className="space-y-4 text-xs">
              <p className="rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-200 px-3 py-2 text-[11px]">
                Record-keeping only — ChezaDM does not hold, collect, or disburse Chama funds. Every entry is append-only and hash-chained.
              </p>
              <form onSubmit={handleCreateChama} className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 grid grid-cols-1 md:grid-cols-4 gap-2">
                <input required value={chamaForm.name} onChange={(e) => setChamaForm({ ...chamaForm, name: e.target.value })} placeholder="Chama name" className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2" />
                <input type="number" min={1} value={chamaForm.contributionKes} onChange={(e) => setChamaForm({ ...chamaForm, contributionKes: Number(e.target.value) })} placeholder="KES" className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2" />
                <select value={chamaForm.frequency} onChange={(e) => setChamaForm({ ...chamaForm, frequency: e.target.value })} className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2">
                  <option value="weekly">Weekly</option>
                  <option value="biweekly">Biweekly</option>
                  <option value="monthly">Monthly</option>
                </select>
                <button type="submit" className="rounded-lg bg-emerald-500 text-slate-950 font-semibold px-3 py-2">
                  Create Chama
                </button>
              </form>

              <div className="flex flex-wrap gap-2">
                {chamas.map((c) => (
                  <button
                    key={c.roomId}
                    type="button"
                    onClick={() => void openChama(c.roomId)}
                    className={`px-3 py-2 rounded-lg border font-semibold ${
                      selectedChama?.roomId === c.roomId
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                        : 'bg-slate-900 border-slate-700 text-slate-300'
                    }`}
                  >
                    {c.name} ({c.myRole})
                  </button>
                ))}
              </div>

              {selectedChama && (
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-100">{selectedChama.name}</p>
                      <p className="text-slate-400">
                        Role: {selectedChama.myRole} • Recorded Net Balance: <strong>KES {(selectedChama.summary.netBalanceMinor / 100).toFixed(2)}</strong> • Plan: {selectedChama.planTier}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={handleVerifyChain} className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 font-semibold">
                        Verify Chain
                      </button>
                      <a
                        href={`/api/chamas/${selectedChama.roomId}/statement?scope=mine&format=html`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-sky-500/20 text-sky-300 font-semibold"
                      >
                        My HTML
                      </a>
                      <a
                        href={`/api/chamas/${selectedChama.roomId}/statement?scope=mine&format=csv`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-sky-500/20 text-sky-300 font-semibold"
                      >
                        My CSV
                      </a>
                      {selectedChama.planTier === 'plus' ? (
                        <>
                          <a
                            href={`/api/chamas/${selectedChama.roomId}/statement?scope=group&format=csv`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 font-semibold"
                          >
                            Group CSV
                          </a>
                          <a
                            href={`/api/chamas/${selectedChama.roomId}/statement?scope=group&format=html`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 font-semibold"
                          >
                            Group HTML
                          </a>
                        </>
                      ) : chamaPlusUrl ? (
                        <a
                          href={chamaPlusUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold"
                        >
                          Open Paystack
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleChamaPlusCheckout()}
                          className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-300 font-semibold"
                        >
                          Upgrade Plus (KES {boot.pricing.chamaPlusPriceKes})
                        </button>
                      )}
                    </div>
                  </div>
                  {chainStatus && (
                    <p className={chainStatus.valid ? 'text-emerald-300' : 'text-rose-300'}>
                      Chain integrity: {chainStatus.valid ? `Valid (${chainStatus.checkedCount} entries)` : chainStatus.reason}
                    </p>
                  )}

                  {selectedChama.myRole === 'treasurer' && (
                    <form onSubmit={handleRecordContribution} className="grid grid-cols-1 md:grid-cols-4 gap-2 pt-2 border-t border-slate-800">
                      <select value={contribForm.memberId} onChange={(e) => setContribForm({ ...contribForm, memberId: e.target.value })} className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5">
                        {selectedChama.members.map((m: any) => <option key={m.userId} value={m.userId}>{m.name || m.userId}</option>)}
                      </select>
                      <input type="number" min={1} value={contribForm.amountKes} onChange={(e) => setContribForm({ ...contribForm, amountKes: Number(e.target.value) })} className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                      <input value={contribForm.referenceText} onChange={(e) => setContribForm({ ...contribForm, referenceText: e.target.value })} placeholder="M-Pesa ref / note" className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                      <button type="submit" className="rounded-lg bg-emerald-500 text-slate-950 font-semibold px-3 py-1.5">
                        Confirm Contribution
                      </button>
                    </form>
                  )}

                  <div className="space-y-1 max-h-48 overflow-y-auto">
                    {ledger.length === 0 ? (
                      <p className="text-slate-500">No ledger entries recorded yet.</p>
                    ) : (
                      ledger.map((e) => (
                        <div key={e.id} className="flex items-center justify-between border-b border-slate-800/70 py-1.5">
                          <div>
                            <span className="font-mono text-slate-400">#{e.seq}</span>{' '}
                            <strong className="text-slate-100">{e.entryType}</strong> — KES {(e.amountMinor / 100).toFixed(2)}{' '}
                            <span className="text-slate-400">({e.method} {e.referenceText})</span>
                          </div>
                          <button type="button" onClick={() => setDisputeTarget(e.id)} className="text-[11px] text-amber-300 hover:underline">
                            Dispute
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  {disputeTarget && (
                    <div className="flex gap-2 pt-2 border-t border-slate-800">
                      <input value={disputeReason} onChange={(e) => setDisputeReason(e.target.value)} placeholder="Explain why you dispute this entry…" className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5" />
                      <button type="button" onClick={handleRaiseDispute} className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-semibold">
                        Send Dispute
                      </button>
                    </div>
                  )}

                  {['chair', 'secretary', 'treasurer'].includes(selectedChama.myRole) && (
                    <form onSubmit={handleCreateApproval} className="grid grid-cols-1 md:grid-cols-5 gap-2 pt-2 border-t border-slate-800">
                      <select
                        value={approvalForm.kind}
                        onChange={(e) => setApprovalForm({ ...approvalForm, kind: e.target.value as any })}
                        className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5"
                      >
                        <option value="payout">Payout</option>
                        <option value="expense">Expense</option>
                        <option value="adjustment">Adjustment</option>
                      </select>
                      <select
                        value={approvalForm.memberId || selectedChama.members?.[0]?.userId || ''}
                        onChange={(e) => setApprovalForm({ ...approvalForm, memberId: e.target.value })}
                        className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5"
                      >
                        {selectedChama.members.map((m: any) => (
                          <option key={m.userId} value={m.userId}>{m.name || m.userId}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={1}
                        value={approvalForm.amountKes}
                        onChange={(e) => setApprovalForm({ ...approvalForm, amountKes: Number(e.target.value) })}
                        placeholder="KES"
                        className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5"
                      />
                      <input
                        value={approvalForm.note}
                        onChange={(e) => setApprovalForm({ ...approvalForm, note: e.target.value })}
                        placeholder="Reason / note"
                        className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5"
                      />
                      <button type="submit" className="rounded-lg bg-sky-500 text-slate-950 font-semibold px-3 py-1.5">
                        Propose
                      </button>
                    </form>
                  )}

                  {approvals.length > 0 && (
                    <div className="pt-2 border-t border-slate-800 space-y-1.5">
                      <p className="font-semibold text-slate-200">Dual-Control Approvals ({approvals.length})</p>
                      {approvals.map((req) => (
                        <div key={req.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300 rounded-lg bg-slate-950/60 px-2.5 py-1.5">
                          <span>
                            <strong>{req.kind}</strong> — status: <strong>{req.status}</strong> ({req.votes?.length || 0}/{req.requiredApprovals} votes)
                          </span>
                          {req.status === 'pending' && ['chair', 'secretary', 'treasurer'].includes(selectedChama.myRole) && (
                            <span className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleDecideApproval(req.id, 'approve')}
                                className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDecideApproval(req.id, 'reject')}
                                className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-semibold"
                              >
                                Reject
                              </button>
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
