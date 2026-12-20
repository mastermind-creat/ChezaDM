import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Calendar,
  CheckCircle2,
  Copy,
  FileText,
  Landmark,
  RefreshCw,
  Scale,
  Users,
  Vote,
} from 'lucide-react';

interface ChamaWorkspacePanelProps {
  chamaPlusPriceKes: number;
  freeMemberLimit: number;
  initialRoomId?: string;
  hideDirectory?: boolean;
}

type ChamaSubTab = 'ledger' | 'members' | 'reconcile' | 'meetings' | 'constitution';

const KES = (minor: number) =>
  `KES ${(Number(minor || 0) / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const ChamaWorkspacePanel: React.FC<ChamaWorkspacePanelProps> = ({
  chamaPlusPriceKes,
  freeMemberLimit,
  initialRoomId,
  hideDirectory = false,
}) => {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [chamas, setChamas] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [ledger, setLedger] = useState<any[]>([]);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [lifecycle, setLifecycle] = useState<any>({
    joinRequests: [],
    claims: [],
    swaps: [],
    payoutConfirmations: [],
    reconciliations: [],
    meetings: [],
    votes: [],
    disputes: [],
  });
  const [subTab, setSubTab] = useState<ChamaSubTab>('ledger');
  const [chainStatus, setChainStatus] = useState<any>(null);
  const [chamaPlusUrl, setChamaPlusUrl] = useState<string | null>(null);
  const [plusPanelOpen, setPlusPanelOpen] = useState(false);
  const [plusPhone, setPlusPhone] = useState('');
  const [plusBusy, setPlusBusy] = useState(false);
  const [exitShare, setExitShare] = useState<any>(null);

  // Create form
  const [createForm, setCreateForm] = useState({
    name: '',
    mode: 'rotation' as 'rotation' | 'pool' | 'goal',
    contributionKes: 1000,
    frequency: 'monthly',
    graceDays: 3,
    fineKes: 100,
    goalTargetKes: 0,
    goalDeadline: '',
    startDate: new Date().toISOString().slice(0, 10),
  });

  // Join by invite code
  const [joinCode, setJoinCode] = useState('');
  const [acceptedRules, setAcceptedRules] = useState(false);

  // Action forms
  const [memberUsername, setMemberUsername] = useState('');
  const [claimForm, setClaimForm] = useState({ amountKes: 1000, method: 'mpesa_ref', referenceText: '', note: '' });
  const [contribForm, setContribForm] = useState({ memberId: '', amountKes: 1000, method: 'mpesa_ref', referenceText: '' });
  const [approvalForm, setApprovalForm] = useState({
    kind: 'payout' as 'payout' | 'expense' | 'fine' | 'adjustment',
    memberId: '',
    amountKes: 500,
    reason: '',
  });
  const [disputeTarget, setDisputeTarget] = useState('');
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeReply, setDisputeReply] = useState<Record<string, string>>({});
  const [swapTargetId, setSwapTargetId] = useState('');
  const [swapReason, setSwapReason] = useState('');
  const [reconPeriod, setReconPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [reconBalanceKes, setReconBalanceKes] = useState('0');
  const [reconNote, setReconNote] = useState('');
  const [meetingTitle, setMeetingTitle] = useState('');
  const [meetingDate, setMeetingDate] = useState(new Date().toISOString().slice(0, 10));
  const [minutesDraft, setMinutesDraft] = useState<Record<string, string>>({});
  const [voteForm, setVoteForm] = useState({
    kind: 'rule_change' as 'officer_change' | 'rule_change' | 'spending' | 'election',
    title: '',
    description: '',
    targetUserId: '',
    newRole: 'treasurer',
  });
  const [constitutionDraft, setConstitutionDraft] = useState('');
  const [regChecked, setRegChecked] = useState(false);
  const [regNo, setRegNo] = useState('');
  const [closeReason, setCloseReason] = useState('');

  const api = useCallback(async (url: string, opts?: RequestInit) => {
    const r = await fetch(url, {
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ChezaDM',
        ...(opts?.headers || {}),
      },
      ...opts,
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Request failed');
    return d;
  }, []);

  const loadChamas = useCallback(async () => {
    try {
      const d = await api('/api/chamas');
      setChamas(d.chamas || []);
    } catch (e: any) {
      setError(e?.message);
    }
  }, [api]);

  const openChama = useCallback(
    async (roomId: string) => {
      try {
        setError(null);
        const [det, lData, aData, lc] = await Promise.all([
          api(`/api/chamas/${roomId}`),
          api(`/api/chamas/${roomId}/ledger`),
          api(`/api/chamas/${roomId}/approvals`),
          api(`/api/chamas/${roomId}/lifecycle`),
        ]);
        setSelected(det);
        setLedger(lData.entries || []);
        setApprovals(aData.requests || []);
        setLifecycle(lc);
        setConstitutionDraft(det.constitutionText || '');
        setRegChecked(Boolean(det.isRegistered));
        setRegNo(det.registrationNumber || '');
        setContribForm((f) => ({
          ...f,
          amountKes: Math.round((det.contributionMinor || 100000) / 100),
          memberId: f.memberId || det.members?.[0]?.userId || '',
        }));
        setClaimForm((f) => ({
          ...f,
          amountKes: Math.round((det.contributionMinor || 100000) / 100),
        }));
        setApprovalForm((f) => ({
          ...f,
          kind: det.myRole === 'treasurer' ? 'payout' : f.kind === 'payout' ? 'expense' : f.kind,
          memberId: f.memberId || det.members?.[0]?.userId || '',
        }));
        setVoteForm((f) => ({
          ...f,
          targetUserId: f.targetUserId || det.members?.[0]?.userId || '',
        }));
        setReconBalanceKes(((det.summary?.netBalanceMinor || 0) / 100).toFixed(2));
        setChamaPlusUrl(null);
        setExitShare(null);
      } catch (e: any) {
        setError(e?.message);
      }
    },
    [api]
  );

  useEffect(() => {
    if (initialRoomId) {
      void openChama(initialRoomId);
    }
    if (!hideDirectory) {
      void loadChamas();
    }
  }, [initialRoomId, hideDirectory, loadChamas, openChama]);

  const flash = (msg: string) => {
    setError(null);
    setNotice(msg);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const d = await api('/api/chamas', { method: 'POST', body: JSON.stringify(createForm) });
      flash(`Chama created! Share invite code ${d.chama?.inviteCode || d.roomId}.`);
      await loadChamas();
      if (d.roomId) await openChama(d.roomId);
    } catch (err: any) {
      setError(err?.message);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const d = await api('/api/chamas/join', {
        method: 'POST',
        body: JSON.stringify({ inviteCode: joinCode, acceptedRules }),
      });
      flash(`Join request sent to ${d.roomName}. Wait for an official to approve.`);
      setJoinCode('');
      setAcceptedRules(false);
    } catch (err: any) {
      setError(err?.message);
    }
  };

  const isOfficial = selected && ['chair', 'secretary', 'treasurer'].includes(selected.myRole);
  const isTreasurer = selected?.myRole === 'treasurer';
  const isSecretary = selected?.myRole === 'secretary';
  const isChair = selected?.myRole === 'chair';

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-200 px-3 py-2 text-[11px]">
        <strong>Record-keeping only.</strong> Funds stay in your group&apos;s own bank account or Safaricom M-PESA Chama Account. ChezaDM never holds, pools, or auto-debits money. (Free plan: up to {freeMemberLimit} members.)
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-200">{error}</div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-emerald-200">{notice}</div>
      )}

      {/* Create & Join Forms */}
      {!hideDirectory && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <form onSubmit={handleCreate} className="lg:col-span-2 rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2">
              <p className="font-bold text-slate-200">Create a Chama</p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <input required value={createForm.name} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} placeholder="Group name" className="col-span-2 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                <select value={createForm.mode} onChange={(e) => setCreateForm({ ...createForm, mode: e.target.value as any })} className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5">
                  <option value="rotation">Merry-go-round</option>
                  <option value="pool">Savings pool</option>
                  <option value="goal">Goal / Welfare</option>
                </select>
                <select value={createForm.frequency} onChange={(e) => setCreateForm({ ...createForm, frequency: e.target.value })} className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5">
                  <option value="weekly">Weekly</option>
                  <option value="biweekly">Biweekly</option>
                  <option value="monthly">Monthly</option>
                </select>
                <input type="number" min={1} value={createForm.contributionKes} onChange={(e) => setCreateForm({ ...createForm, contributionKes: Number(e.target.value) })} placeholder="KES / cycle" className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                <input type="number" min={0} value={createForm.graceDays} onChange={(e) => setCreateForm({ ...createForm, graceDays: Number(e.target.value) })} placeholder="Grace days" className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                <input type="number" min={0} value={createForm.fineKes} onChange={(e) => setCreateForm({ ...createForm, fineKes: Number(e.target.value) })} placeholder="Late fine KES" className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                <button type="submit" className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold px-3 py-1.5">
                  Create Chama
                </button>
                {createForm.mode === 'goal' && (
                  <>
                    <input type="number" min={0} value={createForm.goalTargetKes} onChange={(e) => setCreateForm({ ...createForm, goalTargetKes: Number(e.target.value) })} placeholder="Target KES" className="col-span-2 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                    <input type="date" value={createForm.goalDeadline} onChange={(e) => setCreateForm({ ...createForm, goalDeadline: e.target.value })} className="col-span-2 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                  </>
                )}
              </div>
              <p className="text-[10px] text-slate-400">
                Tip: To turn an existing group into a Chama without creating a new room, open Group Info → Activate Chama. Table banking / loans is held back pending legal review.
              </p>
            </form>

            <form onSubmit={handleJoin} className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2">
              <p className="font-bold text-slate-200">Join with Invite Code</p>
              <input required value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="e.g. CH8A2F1C" className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 uppercase" />
              <label className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer">
                <input type="checkbox" checked={acceptedRules} onChange={(e) => setAcceptedRules(e.target.checked)} className="mt-0.5" />
                <span>I accept the Chama&apos;s constitution &amp; rules. Officials must approve my request.</span>
              </label>
              <button type="submit" disabled={!acceptedRules} className="w-full rounded-lg bg-sky-500 disabled:opacity-40 text-slate-950 font-semibold py-1.5">
                Request to Join
              </button>
            </form>
          </div>

          {/* Room Picker */}
          {chamas.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {chamas.map((c) => (
                <button
                  key={c.roomId}
                  type="button"
                  onClick={() => void openChama(c.roomId)}
                  className={`px-3 py-1.5 rounded-lg border font-semibold ${
                    selected?.roomId === c.roomId
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  {c.name} ({c.myRole})
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {/* Selected Chama Workspace */}
      {selected && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Landmark className="w-4 h-4 text-emerald-400" />
                <p className="text-sm font-bold text-slate-100">{selected.name}</p>
                <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] uppercase text-slate-300">{selected.mode}</span>
                {selected.isRegistered ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10px] text-emerald-300">
                    <BadgeCheck className="w-3 h-3" /> Registered Group {selected.registrationNumber ? `(${selected.registrationNumber})` : ''}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 text-[10px] text-amber-300">Unregistered</span>
                )}
                {selected.status !== 'active' && (
                  <span className="px-2 py-0.5 rounded bg-rose-500/20 text-[10px] uppercase text-rose-300">{selected.status}</span>
                )}
              </div>
              <p className="text-slate-400">
                Role: <strong className="text-slate-200">{selected.myRole}</strong> • Recorded Balance:{' '}
                <strong className="text-emerald-300">{KES(selected.summary.netBalanceMinor)}</strong> • Plan: {selected.planTier} • Invite:{' '}
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(selected.inviteCode);
                    flash(`Invite code ${selected.inviteCode} copied.`);
                  }}
                  className="inline-flex items-center gap-1 text-sky-300 hover:underline font-mono"
                >
                  {selected.inviteCode} <Copy className="w-3 h-3" />
                </button>
              </p>
              {selected.mode === 'goal' && selected.goalTargetMinor > 0 && (
                <div className="pt-1 max-w-md">
                  <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                    <span>Goal progress: {KES(selected.summary.totalContributionsMinor)} / {KES(selected.goalTargetMinor)}</span>
                    {selected.goalDeadline && <span>Deadline: {selected.goalDeadline}</span>}
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500"
                      style={{
                        width: `${Math.min(100, Math.round((selected.summary.totalContributionsMinor / selected.goalTargetMinor) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={async () => setChainStatus(await api(`/api/chamas/${selected.roomId}/verify-chain`, { method: 'POST' }))}
                className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 font-semibold"
              >
                Verify Chain
              </button>
              <a href={`/api/chamas/${selected.roomId}/statement?scope=mine&format=html`} target="_blank" rel="noopener noreferrer" className="px-2.5 py-1 rounded-lg bg-sky-500/20 text-sky-300 font-semibold">My HTML</a>
              <a href={`/api/chamas/${selected.roomId}/statement?scope=mine&format=csv`} target="_blank" rel="noopener noreferrer" className="px-2.5 py-1 rounded-lg bg-sky-500/20 text-sky-300 font-semibold">My CSV</a>
              {selected.planTier === 'plus' ? (
                <>
                  <a href={`/api/chamas/${selected.roomId}/statement?scope=group&format=csv`} target="_blank" rel="noopener noreferrer" className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 font-semibold">Group CSV</a>
                  <a href={`/api/chamas/${selected.roomId}/statement?scope=group&format=html`} target="_blank" rel="noopener noreferrer" className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 font-semibold">Group HTML</a>
                </>
              ) : selected.canPayPlus ? (
                <button
                  type="button"
                  onClick={() => setPlusPanelOpen((v) => !v)}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-300 font-semibold"
                >
                  Upgrade Plus (KES {chamaPlusPriceKes})
                </button>
              ) : null}
            </div>
          </div>

          {selected.needsPlusUpgrade && (
            <div className="rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 px-3 py-2 text-[11px]">
              <strong>Large group notice:</strong> This group has {selected.summary.memberCount} members (free plan covers up to {selected.freeMemberLimit || freeMemberLimit}).{' '}
              {selected.canPayPlus
                ? 'As a group admin or treasurer, upgrade to Chama Plus below to add more members and unlock group CSV/HTML exports.'
                : 'Ask a group admin or the Chama treasurer to upgrade to Chama Plus to add more members and unlock group exports.'}
            </div>
          )}

          {plusPanelOpen && selected.canPayPlus && selected.planTier !== 'plus' && (
            <div className="rounded-lg border border-amber-500/30 bg-slate-950/70 p-3 space-y-2.5 text-[11px]">
              <p className="font-semibold text-amber-200">
                Upgrade group to Chama Plus — KES {chamaPlusPriceKes} / 30 days (no tip fee)
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={plusBusy}
                  onClick={async () => {
                    setPlusBusy(true);
                    try {
                      await api(`/api/chamas/${selected.roomId}/plus/wallet`, { method: 'POST', body: '{}' });
                      flash('Chama Plus activated from your ChezaDM wallet!');
                      setPlusPanelOpen(false);
                      await openChama(selected.roomId);
                    } catch (err: any) {
                      setError(err?.message);
                    } finally {
                      setPlusBusy(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold disabled:opacity-50"
                >
                  Pay with Wallet
                </button>
                <div className="flex items-center gap-1.5">
                  <input
                    value={plusPhone}
                    onChange={(e) => setPlusPhone(e.target.value)}
                    placeholder="M-Pesa 0712345678"
                    className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-[11px] w-40"
                  />
                  <button
                    type="button"
                    disabled={plusBusy || !plusPhone.trim()}
                    onClick={async () => {
                      setPlusBusy(true);
                      try {
                        const d = await api(`/api/chamas/${selected.roomId}/plus/mpesa-stk`, {
                          method: 'POST',
                          body: JSON.stringify({ phone: plusPhone.trim() }),
                        });
                        flash(d.displayText || 'M-Pesa prompt sent! Enter your PIN on your phone to unlock Chama Plus.');
                      } catch (err: any) {
                        setError(err?.message);
                      } finally {
                        setPlusBusy(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-semibold disabled:opacity-50"
                  >
                    Send M-Pesa Prompt
                  </button>
                </div>
                {chamaPlusUrl ? (
                  <a
                    href={chamaPlusUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-semibold"
                  >
                    Open Paystack
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={plusBusy}
                    onClick={async () => {
                      setPlusBusy(true);
                      try {
                        const d = await api(`/api/chamas/${selected.roomId}/plus/checkout`, { method: 'POST', body: '{}' });
                        if (d.authorizationUrl) setChamaPlusUrl(d.authorizationUrl);
                      } catch (err: any) {
                        setError(err?.message);
                      } finally {
                        setPlusBusy(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 font-semibold disabled:opacity-50"
                  >
                    Paystack Link
                  </button>
                )}
              </div>
            </div>
          )}

          {selected.registrationNudge && (
            <p className="rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 px-3 py-1.5 text-[11px]">
              {selected.registrationNudge}
            </p>
          )}
          {chainStatus && (
            <p className={chainStatus.valid ? 'text-emerald-300' : 'text-rose-300'}>
              Hash chain: {chainStatus.valid ? `Valid (${chainStatus.checkedCount} entries)` : chainStatus.reason}
            </p>
          )}

          {/* Sub-navigation */}
          <div className="flex flex-wrap gap-1.5 border-y border-slate-800 py-2">
            {[
              { id: 'ledger', label: 'Ledger & Payouts', icon: Landmark },
              { id: 'members', label: 'Members & Swaps', icon: Users },
              { id: 'reconcile', label: 'Reconcile', icon: Scale },
              { id: 'meetings', label: 'Meetings & Votes', icon: Vote },
              { id: 'constitution', label: 'Constitution', icon: FileText },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id as ChamaSubTab)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 ${
                  subTab === t.id ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:bg-slate-800'
                }`}
              >
                <t.icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            ))}
          </div>

          {subTab === 'ledger' && (
            <div className="space-y-3">
              {/* Payout recipient confirmations */}
              {lifecycle.payoutConfirmations?.filter((p: any) => p.status === 'awaiting_recipient').map((p: any) => (
                <div key={p.id} className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Payout of <strong>{KES(p.amountMinor)}</strong> to <strong>{p.recipientName}</strong> awaiting recipient confirmation.
                  </span>
                  <span className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api(`/api/chamas/${selected.roomId}/payouts/${p.id}/confirm`, {
                            method: 'POST',
                            body: JSON.stringify({ received: true }),
                          });
                          flash('Receipt confirmed — payout finalized.');
                          await openChama(selected.roomId);
                        } catch (err: any) {
                          setError(err?.message);
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-emerald-500 text-slate-950 font-semibold"
                    >
                      I Received It
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api(`/api/chamas/${selected.roomId}/payouts/${p.id}/confirm`, {
                            method: 'POST',
                            body: JSON.stringify({ received: false }),
                          });
                          flash('Flagged as not received.');
                          await openChama(selected.roomId);
                        } catch (err: any) {
                          setError(err?.message);
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-rose-500/20 text-rose-300 font-semibold"
                    >
                      Not Received
                    </button>
                  </span>
                </div>
              ))}

              {/* Member submits contribution reference claim */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await api(`/api/chamas/${selected.roomId}/claims`, { method: 'POST', body: JSON.stringify(claimForm) });
                    flash('Payment reference submitted for treasurer confirmation.');
                    setClaimForm({ ...claimForm, referenceText: '', note: '' });
                    await openChama(selected.roomId);
                  } catch (err: any) {
                    setError(err?.message);
                  }
                }}
                className="grid grid-cols-1 md:grid-cols-4 gap-2"
              >
                <input type="number" min={1} value={claimForm.amountKes} onChange={(e) => setClaimForm({ ...claimForm, amountKes: Number(e.target.value) })} placeholder="Amount KES" className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                <input required value={claimForm.referenceText} onChange={(e) => setClaimForm({ ...claimForm, referenceText: e.target.value })} placeholder="M-Pesa ref you paid" className="md:col-span-2 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                <button type="submit" className="rounded-lg bg-sky-500 text-slate-950 font-semibold px-3 py-1.5">
                  Submit My Ref
                </button>
              </form>

              {/* Pending claims queue */}
              {lifecycle.claims?.filter((c: any) => c.status === 'pending').map((c: any) => (
                <div key={c.id} className="rounded-lg bg-slate-950/70 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                  <span>Claim: <strong>{c.memberName || c.memberUsername}</strong> — {KES(c.amountMinor)} ({c.referenceText})</span>
                  {isTreasurer && (
                    <span className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await api(`/api/chamas/${selected.roomId}/claims/${c.id}/review`, { method: 'POST', body: JSON.stringify({ decision: 'confirm' }) });
                          flash('Contribution confirmed on ledger.');
                          await openChama(selected.roomId);
                        }}
                        className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api(`/api/chamas/${selected.roomId}/claims/${c.id}/review`, { method: 'POST', body: JSON.stringify({ decision: 'reject' }) });
                          await openChama(selected.roomId);
                        }}
                        className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-semibold"
                      >
                        Reject
                      </button>
                    </span>
                  )}
                </div>
              ))}

              {/* Treasurer direct confirm */}
              {isTreasurer && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await api(`/api/chamas/${selected.roomId}/ledger/contributions`, { method: 'POST', body: JSON.stringify(contribForm) });
                      flash('Contribution posted to append-only ledger.');
                      await openChama(selected.roomId);
                    } catch (err: any) {
                      setError(err?.message);
                    }
                  }}
                  className="grid grid-cols-1 md:grid-cols-4 gap-2 pt-2 border-t border-slate-800"
                >
                  <select value={contribForm.memberId} onChange={(e) => setContribForm({ ...contribForm, memberId: e.target.value })} className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5">
                    {selected.members.map((m: any) => <option key={m.userId} value={m.userId}>{m.name || m.username || m.userId}</option>)}
                  </select>
                  <input type="number" min={1} value={contribForm.amountKes} onChange={(e) => setContribForm({ ...contribForm, amountKes: Number(e.target.value) })} className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                  <input value={contribForm.referenceText} onChange={(e) => setContribForm({ ...contribForm, referenceText: e.target.value })} placeholder="Statement ref" className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                  <button type="submit" className="rounded-lg bg-emerald-500 text-slate-950 font-semibold px-3 py-1.5">Confirm Direct</button>
                </form>
              )}

              {/* Officials propose payout / expense / fine / adjustment */}
              {isOfficial && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await api(`/api/chamas/${selected.roomId}/approvals`, {
                        method: 'POST',
                        body: JSON.stringify({
                          kind: approvalForm.kind,
                          payload: {
                            memberId: approvalForm.memberId || selected.members?.[0]?.userId,
                            amountKes: Number(approvalForm.amountKes),
                            reason: approvalForm.reason,
                          },
                        }),
                      });
                      flash(approvalForm.kind === 'fine' ? 'Fine proposed (needs 1 more official).' : 'Request proposed (needs 2 other officials).');
                      setApprovalForm({ ...approvalForm, reason: '' });
                      await openChama(selected.roomId);
                    } catch (err: any) {
                      setError(err?.message);
                    }
                  }}
                  className="grid grid-cols-1 md:grid-cols-5 gap-2 pt-2 border-t border-slate-800"
                >
                  <select value={approvalForm.kind} onChange={(e) => setApprovalForm({ ...approvalForm, kind: e.target.value as any })} className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5">
                    {isTreasurer && <option value="payout">Payout (3 officials)</option>}
                    <option value="expense">Expense (3 officials)</option>
                    <option value="fine">Fine (2 officials)</option>
                    <option value="adjustment">Adjustment</option>
                  </select>
                  <select value={approvalForm.memberId || selected.members?.[0]?.userId || ''} onChange={(e) => setApprovalForm({ ...approvalForm, memberId: e.target.value })} className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5">
                    {selected.members.map((m: any) => <option key={m.userId} value={m.userId}>{m.name || m.username || m.userId}</option>)}
                  </select>
                  <input type="number" min={1} value={approvalForm.amountKes} onChange={(e) => setApprovalForm({ ...approvalForm, amountKes: Number(e.target.value) })} placeholder="KES" className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                  <input value={approvalForm.reason} onChange={(e) => setApprovalForm({ ...approvalForm, reason: e.target.value })} placeholder="Reason" className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                  <button type="submit" className="rounded-lg bg-sky-500 text-slate-950 font-semibold px-3 py-1.5">Propose</button>
                </form>
              )}

              {/* Pending Dual-Control Approvals */}
              {approvals.filter((a) => a.status === 'pending').map((req) => (
                <div key={req.id} className="rounded-lg bg-slate-950/70 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>{req.kind}</strong> — {KES(req.payload?.amountMinor || 0)} ({req.votes?.length || 0}/{req.requiredApprovals} approvals)
                  </span>
                  {isOfficial && (
                    <span className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await api(`/api/chamas/${selected.roomId}/approvals/${req.id}/decide`, { method: 'POST', body: JSON.stringify({ decision: 'approve' }) });
                            await openChama(selected.roomId);
                          } catch (err: any) {
                            setError(err?.message);
                          }
                        }}
                        className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await api(`/api/chamas/${selected.roomId}/approvals/${req.id}/decide`, { method: 'POST', body: JSON.stringify({ decision: 'reject' }) });
                            await openChama(selected.roomId);
                          } catch (err: any) {
                            setError(err?.message);
                          }
                        }}
                        className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-semibold"
                      >
                        Reject
                      </button>
                    </span>
                  )}
                </div>
              ))}

              {/* Ledger list */}
              <div className="space-y-1 max-h-48 overflow-y-auto pt-2 border-t border-slate-800">
                {ledger.length === 0 ? (
                  <p className="text-slate-500">No ledger entries yet.</p>
                ) : (
                  ledger.map((e) => (
                    <div key={e.id} className="flex items-center justify-between border-b border-slate-800/70 py-1.5">
                      <div>
                        <span className="font-mono text-slate-400">#{e.seq}</span>{' '}
                        <strong className="text-slate-100">{e.entryType}</strong> — {KES(e.amountMinor)}{' '}
                        <span className="text-slate-400">({e.memberName || e.memberId} • {e.referenceText || e.method})</span>
                      </div>
                      <button type="button" onClick={() => setDisputeTarget(e.id)} className="text-[11px] text-amber-300 hover:underline">
                        Dispute
                      </button>
                    </div>
                  ))
                )}
              </div>

              {disputeTarget && (
                <div className="flex gap-2">
                  <input value={disputeReason} onChange={(e) => setDisputeReason(e.target.value)} placeholder="Explain why you dispute this entry…" className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5" />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await api(`/api/chamas/${selected.roomId}/disputes`, {
                          method: 'POST',
                          body: JSON.stringify({ ledgerEntryId: disputeTarget, reason: disputeReason }),
                        });
                        flash(`Dispute filed — officials must respond within ${selected.disputeResponseHours}h.`);
                        setDisputeTarget('');
                        setDisputeReason('');
                        await openChama(selected.roomId);
                      } catch (err: any) {
                        setError(err?.message);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-semibold"
                  >
                    File Dispute
                  </button>
                </div>
              )}

              {/* Disputes with SLA response & escalation */}
              {lifecycle.disputes?.length > 0 && (
                <div className="pt-2 border-t border-slate-800 space-y-2">
                  <p className="font-bold text-slate-200 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5 text-amber-400" /> Disputes ({lifecycle.disputes.length})</p>
                  {lifecycle.disputes.map((d: any) => (
                    <div key={d.id} className="rounded-lg bg-slate-950/70 p-2.5 space-y-1.5">
                      <p>
                        <strong>{d.status}</strong> — {d.reason}
                        {d.responseDeadlineAt && d.status === 'open' && (
                          <span className="text-amber-300"> • Due {new Date(d.responseDeadlineAt).toLocaleString()}</span>
                        )}
                      </p>
                      {d.officialResponse && <p className="text-emerald-300">Official response: {d.officialResponse}</p>}
                      {d.escalatedTo !== 'none' && <p className="text-sky-300">Escalated to: {d.escalatedTo.replace('_', ' ')}</p>}
                      {isOfficial && d.status !== 'resolved' && (
                        <div className="flex gap-2">
                          <input
                            value={disputeReply[d.id] || ''}
                            onChange={(e) => setDisputeReply({ ...disputeReply, [d.id]: e.target.value })}
                            placeholder="Post official response…"
                            className="flex-1 rounded bg-slate-900 border border-slate-700 px-2 py-1"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              await api(`/api/chamas/${selected.roomId}/disputes/${d.id}/respond`, {
                                method: 'POST',
                                body: JSON.stringify({ response: disputeReply[d.id] || '', resolve: true }),
                              });
                              await openChama(selected.roomId);
                            }}
                            className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 font-semibold"
                          >
                            Resolve
                          </button>
                        </div>
                      )}
                      {d.status !== 'resolved' && (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await api(`/api/chamas/${selected.roomId}/disputes/${d.id}/escalate`, {
                                method: 'POST',
                                body: JSON.stringify({ target: 'room_vote' }),
                              });
                              flash('Dispute escalated to a room vote.');
                              await openChama(selected.roomId);
                            }}
                            className="text-[11px] text-sky-300 hover:underline"
                          >
                            Escalate to Room Vote
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await api(`/api/chamas/${selected.roomId}/disputes/${d.id}/escalate`, {
                                method: 'POST',
                                body: JSON.stringify({ target: 'outside_mediation' }),
                              });
                              flash('Marked for outside mediation (chief / Social Development office). Export HTML/CSV as evidence.');
                              await openChama(selected.roomId);
                            }}
                            className="text-[11px] text-amber-300 hover:underline"
                          >
                            Outside Mediation
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {subTab === 'members' && (
            <div className="space-y-3">
              {isOfficial && (
                <div className="flex gap-2">
                  <input value={memberUsername} onChange={(e) => setMemberUsername(e.target.value)} placeholder="@username to add" className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5" />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const r = await api(`/api/chamas/${selected.roomId}/members`, {
                          method: 'POST',
                          body: JSON.stringify({ username: memberUsername }),
                        });
                        flash(`Added @${r.username || memberUsername}.`);
                        setMemberUsername('');
                        await openChama(selected.roomId);
                      } catch (err: any) {
                        setError(err?.message);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold"
                  >
                    Add Member
                  </button>
                </div>
              )}

              {/* Pending join requests */}
              {lifecycle.joinRequests?.filter((j: any) => j.status === 'pending').map((j: any) => (
                <div key={j.id} className="rounded-lg bg-slate-950/70 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Join request: <strong>{j.name || j.username}</strong> (@{j.username}) • Rules accepted ✓ •{' '}
                    {j.phoneVerified ? 'Phone on file ✓' : 'No verified phone'}
                  </span>
                  {isOfficial && (
                    <span className="flex gap-1.5">
                      <button type="button" onClick={async () => { await api(`/api/chamas/${selected.roomId}/join-requests/${j.id}/decide`, { method: 'POST', body: JSON.stringify({ decision: 'approve' }) }); await openChama(selected.roomId); }} className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold">Approve</button>
                      <button type="button" onClick={async () => { await api(`/api/chamas/${selected.roomId}/join-requests/${j.id}/decide`, { method: 'POST', body: JSON.stringify({ decision: 'reject' }) }); await openChama(selected.roomId); }} className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-semibold">Reject</button>
                    </span>
                  )}
                </div>
              ))}

              {/* Members list with exit share preview */}
              <div className="space-y-1">
                {selected.members.map((m: any) => (
                  <div key={m.userId} className="flex items-center justify-between border-b border-slate-800 py-1.5">
                    <span><strong>{m.name || m.userId}</strong> (@{m.username || 'user'}) — <span className="uppercase text-[10px] text-emerald-300">{m.role}</span></span>
                    <button
                      type="button"
                      onClick={async () => setExitShare(await api(`/api/chamas/${selected.roomId}/exit-share/${m.userId}`))}
                      className="text-[11px] text-sky-300 hover:underline"
                    >
                      Exit Share
                    </button>
                  </div>
                ))}
              </div>
              {exitShare && (
                <div className="rounded-lg bg-slate-950/70 p-2.5 text-[11px]">
                  Exit settlement — Contributed: {KES(exitShare.contributedMinor)} • Paid out: {KES(exitShare.paidOutMinor)} • Fines: {KES(exitShare.finesMinor)} • <strong>Net share: {KES(exitShare.netShareMinor)}</strong>
                </div>
              )}

              {/* Merry-go-round Turn Swaps */}
              {selected.mode === 'rotation' && (
                <div className="pt-2 border-t border-slate-800 space-y-2">
                  <p className="font-bold text-slate-200 flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5 text-sky-400" /> Turn Swaps (Merry-go-round)</p>
                  <div className="flex flex-wrap gap-2">
                    <select value={swapTargetId} onChange={(e) => setSwapTargetId(e.target.value)} className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5">
                      <option value="">Swap with member…</option>
                      {selected.members.map((m: any) => <option key={m.userId} value={m.userId}>{m.name || m.username}</option>)}
                    </select>
                    <input value={swapReason} onChange={(e) => setSwapReason(e.target.value)} placeholder="Reason (optional)" className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api(`/api/chamas/${selected.roomId}/swaps`, {
                            method: 'POST',
                            body: JSON.stringify({ targetId: swapTargetId, reason: swapReason }),
                          });
                          flash('Turn-swap requested. Waiting for the other member to agree.');
                          await openChama(selected.roomId);
                        } catch (err: any) {
                          setError(err?.message);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-semibold"
                    >
                      Request Swap
                    </button>
                  </div>
                  {lifecycle.swaps?.map((s: any) => (
                    <div key={s.id} className="rounded-lg bg-slate-950/70 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                      <span>@{s.requesterUsername} ↔ @{s.targetUsername} • <strong>{s.status}</strong></span>
                      <span className="flex gap-1.5">
                        {s.status === 'pending_peer' && (
                          <button type="button" onClick={async () => { await api(`/api/chamas/${selected.roomId}/swaps/${s.id}/respond`, { method: 'POST', body: JSON.stringify({ decision: 'agree' }) }); await openChama(selected.roomId); }} className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 font-semibold">Agree</button>
                        )}
                        {s.status === 'pending_officials' && isOfficial && (
                          <button type="button" onClick={async () => { await api(`/api/chamas/${selected.roomId}/swaps/${s.id}/approve`, { method: 'POST', body: JSON.stringify({ decision: 'approve' }) }); await openChama(selected.roomId); }} className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold">Approve Swap</button>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {subTab === 'reconcile' && (
            <div className="space-y-3">
              <p className="text-slate-400">Two different officials attest the real bank or M-PESA statement balance each month. Any mismatch flags the room immediately.</p>
              {isOfficial && (
                <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                  <input value={reconPeriod} onChange={(e) => setReconPeriod(e.target.value)} placeholder="YYYY-MM" className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                  <input type="number" step="0.01" value={reconBalanceKes} onChange={(e) => setReconBalanceKes(e.target.value)} placeholder="Real balance KES" className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                  <input value={reconNote} onChange={(e) => setReconNote(e.target.value)} placeholder="Statement note" className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await api(`/api/chamas/${selected.roomId}/reconciliations`, {
                          method: 'POST',
                          body: JSON.stringify({ periodKey: reconPeriod, reportedBalanceKes: Number(reconBalanceKes), note: reconNote }),
                        });
                        flash('Attestation recorded.');
                        await openChama(selected.roomId);
                      } catch (err: any) {
                        setError(err?.message);
                      }
                    }}
                    className="rounded-lg bg-emerald-500 text-slate-950 font-semibold px-3 py-1.5"
                  >
                    Attest Balance
                  </button>
                </div>
              )}
              {lifecycle.reconciliations?.map((r: any) => (
                <div key={r.id} className={`rounded-lg p-2.5 border ${r.status === 'discrepancy_flagged' ? 'border-rose-500/40 bg-rose-500/10 text-rose-200' : r.status === 'matched' ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200' : 'border-slate-800 bg-slate-950/60'}`}>
                  <strong>{r.periodKey}</strong> — {r.status.replace('_', ' ')} • Real: {KES(r.reportedBalanceMinor)} • Ledger: {KES(r.ledgerBalanceMinor)} • Diff: {KES(r.discrepancyMinor)}
                </div>
              ))}
            </div>
          )}

          {subTab === 'meetings' && (
            <div className="space-y-3">
              {isOfficial && (
                <div className="flex flex-wrap gap-2">
                  <input value={meetingTitle} onChange={(e) => setMeetingTitle(e.target.value)} placeholder="Meeting title" className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                  <input type="date" value={meetingDate} onChange={(e) => setMeetingDate(e.target.value)} className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                  <button
                    type="button"
                    onClick={async () => {
                      await api(`/api/chamas/${selected.roomId}/meetings`, { method: 'POST', body: JSON.stringify({ title: meetingTitle, scheduledDate: meetingDate }) });
                      setMeetingTitle('');
                      await openChama(selected.roomId);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-semibold flex items-center gap-1"
                  >
                    <Calendar className="w-3.5 h-3.5" /> Schedule
                  </button>
                </div>
              )}
              {lifecycle.meetings?.map((m: any) => (
                <div key={m.id} className="rounded-lg bg-slate-950/70 p-2.5 space-y-1.5">
                  <p className="font-semibold text-slate-100">{m.title} • {new Date(m.scheduledAt).toLocaleDateString()}</p>
                  {m.minutesText ? <p className="text-slate-300 whitespace-pre-wrap">{m.minutesText}</p> : <p className="text-slate-500">No minutes posted yet.</p>}
                  {isSecretary && (
                    <div className="flex gap-2">
                      <input value={minutesDraft[m.id] || ''} onChange={(e) => setMinutesDraft({ ...minutesDraft, [m.id]: e.target.value })} placeholder="Post meeting minutes…" className="flex-1 rounded bg-slate-900 border border-slate-700 px-2 py-1" />
                      <button type="button" onClick={async () => { await api(`/api/chamas/${selected.roomId}/meetings/${m.id}/minutes`, { method: 'POST', body: JSON.stringify({ minutesText: minutesDraft[m.id] || '' }) }); await openChama(selected.roomId); }} className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 font-semibold">Post</button>
                    </div>
                  )}
                </div>
              ))}

              <div className="pt-2 border-t border-slate-800 space-y-2">
                <p className="font-bold text-slate-200">Votes (2/3 majority for officer or rule changes; {selected.quorumPct}% quorum)</p>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                  <select value={voteForm.kind} onChange={(e) => setVoteForm({ ...voteForm, kind: e.target.value as any })} className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5">
                    <option value="rule_change">Rule change (2/3)</option>
                    <option value="officer_change">Officer change (2/3)</option>
                    <option value="election">Election (2/3)</option>
                    <option value="spending">Spending vote</option>
                  </select>
                  <input value={voteForm.title} onChange={(e) => setVoteForm({ ...voteForm, title: e.target.value })} placeholder="Motion / question" className="md:col-span-2 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await api(`/api/chamas/${selected.roomId}/votes`, {
                          method: 'POST',
                          body: JSON.stringify({
                            kind: voteForm.kind,
                            title: voteForm.title,
                            description: voteForm.description,
                            payload:
                              voteForm.kind === 'officer_change' || voteForm.kind === 'election'
                                ? {
                                    targetUserId: voteForm.targetUserId || selected.members?.[0]?.userId || '',
                                    newRole: voteForm.newRole,
                                  }
                                : {},
                          }),
                        });
                        flash('Vote opened for members.');
                        setVoteForm({ ...voteForm, title: '' });
                        await openChama(selected.roomId);
                      } catch (err: any) {
                        setError(err?.message);
                      }
                    }}
                    className="rounded-lg bg-emerald-500 text-slate-950 font-semibold px-3 py-1.5"
                  >
                    Open Vote
                  </button>
                  {(voteForm.kind === 'officer_change' || voteForm.kind === 'election') && (
                    <>
                      <select
                        value={voteForm.targetUserId || selected.members?.[0]?.userId || ''}
                        onChange={(e) => setVoteForm({ ...voteForm, targetUserId: e.target.value })}
                        className="md:col-span-2 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5"
                      >
                        {selected.members.map((m: any) => (
                          <option key={m.userId} value={m.userId}>
                            Candidate: {m.name || m.username || m.userId} ({m.role})
                          </option>
                        ))}
                      </select>
                      <select
                        value={voteForm.newRole}
                        onChange={(e) => setVoteForm({ ...voteForm, newRole: e.target.value })}
                        className="md:col-span-2 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5"
                      >
                        <option value="chair">New role: Chair</option>
                        <option value="secretary">New role: Secretary</option>
                        <option value="treasurer">New role: Treasurer</option>
                        <option value="member">New role: Member</option>
                      </select>
                    </>
                  )}
                </div>
                {lifecycle.votes?.map((v: any) => (
                  <div key={v.id} className="rounded-lg bg-slate-950/70 p-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>{v.title}</strong> ({v.thresholdPct}% needed) • Yes {v.yes} / No {v.no} ({v.total}/{v.eligibleCount} voted) • <strong>{v.outcome || v.status}</strong>
                    </span>
                    {v.status === 'open' && (
                      <span className="flex gap-1.5">
                        <button type="button" onClick={async () => { try { await api(`/api/chamas/${selected.roomId}/votes/${v.id}/cast`, { method: 'POST', body: JSON.stringify({ choice: 'yes' }) }); await openChama(selected.roomId); } catch (err: any) { setError(err?.message); } }} className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold">Yes</button>
                        <button type="button" onClick={async () => { try { await api(`/api/chamas/${selected.roomId}/votes/${v.id}/cast`, { method: 'POST', body: JSON.stringify({ choice: 'no' }) }); await openChama(selected.roomId); } catch (err: any) { setError(err?.message); } }} className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-semibold">No</button>
                        {isOfficial && (
                          <button type="button" onClick={async () => { await api(`/api/chamas/${selected.roomId}/votes/${v.id}/close`, { method: 'POST' }); await openChama(selected.roomId); }} className="px-2 py-0.5 rounded bg-slate-700 text-slate-100 font-semibold">Close</button>
                        )}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {subTab === 'constitution' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
                <span>Officer term limit: <strong>{selected.termLimitMonths} months</strong>{selected.officerTermEndsAt ? ` (ends ${new Date(selected.officerTermEndsAt).toLocaleDateString()})` : ''}</span>
                <span>Grace days: <strong>{selected.graceDays}</strong> • Late fine: <strong>{KES(selected.fineMinor)}</strong></span>
              </div>
              <textarea
                rows={8}
                readOnly={!isOfficial}
                value={constitutionDraft}
                onChange={(e) => setConstitutionDraft(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 p-3 text-[11px] text-slate-200 leading-relaxed"
              />
              {isOfficial && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-slate-200">
                    <input type="checkbox" checked={regChecked} onChange={(e) => setRegChecked(e.target.checked)} />
                    <span>Registered SHG</span>
                  </label>
                  <input value={regNo} onChange={(e) => setRegNo(e.target.value)} placeholder="SHG Registration No." className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                  <button
                    type="button"
                    onClick={async () => {
                      await api(`/api/chamas/${selected.roomId}/constitution`, {
                        method: 'PATCH',
                        body: JSON.stringify({ constitutionText: constitutionDraft, isRegistered: regChecked, registrationNumber: regNo }),
                      });
                      flash('Constitution & registration details saved.');
                      await openChama(selected.roomId);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Save
                  </button>
                </div>
              )}
              {isChair && selected.status === 'active' && (
                <div className="pt-2 border-t border-slate-800 flex gap-2">
                  <input value={closeReason} onChange={(e) => setCloseReason(e.target.value)} placeholder="Final distribution / closing reason" className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5" />
                  <button
                    type="button"
                    onClick={async () => {
                      await api(`/api/chamas/${selected.roomId}/close`, { method: 'POST', body: JSON.stringify({ reason: closeReason }) });
                      flash('Chama marked closed.');
                      await openChama(selected.roomId);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 font-semibold"
                  >
                    Close Chama
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
