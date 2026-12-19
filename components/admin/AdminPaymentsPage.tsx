import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  CreditCard,
  Download,
  Eye,
  RefreshCw,
  RotateCcw,
  Scale,
  Settings,
  ShieldAlert,
  Webhook,
  XCircle,
} from 'lucide-react';
import {
  adminDownloadCsv,
  adminFetch,
  type AdminPaymentSettingsData,
  type AdminPaymentTransactionDetail,
  type AdminPaymentTransactionItem,
  type AdminPayoutQueueItem,
  type AdminRevenueReportData,
  type AdminWebhookEventItem,
  type ReconciliationMismatchItem,
} from './adminApi';
import { DataTable, ErrorState, Modal, type DataTableColumn, type DataTableFilter } from './ui';

type PaymentsTab = 'transactions' | 'webhooks' | 'reconcile' | 'payouts' | 'revenue';

function formatKes(kobo: number): string {
  return `KES ${(Number(kobo || 0) / 100).toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export const AdminPaymentsPage: React.FC<{
  permissions: string[];
  withReauth: <T>(fn: () => Promise<T>) => Promise<T | null>;
  onToast: (t: { kind: 'success' | 'error' | 'info'; title: string; body?: string }) => void;
}> = ({ permissions, withReauth, onToast }) => {
  const perms = new Set(permissions);
  const canRefund = perms.has('payments:refund');
  const canWriteSettings = perms.has('settings:write');

  const [tab, setTab] = useState<PaymentsTab>('transactions');
  const [busy, setBusy] = useState(false);

  // Transactions state
  const [txItems, setTxItems] = useState<AdminPaymentTransactionItem[]>([]);
  const [txTotal, setTxTotal] = useState(0);
  const [txPage, setTxPage] = useState(1);
  const [txSearch, setTxSearch] = useState('');
  const [txKind, setTxKind] = useState('');
  const [txStatus, setTxStatus] = useState('');
  const [txProvider, setTxProvider] = useState('');
  const [txLoading, setTxLoading] = useState(true);
  const [txError, setTxError] = useState<string | null>(null);

  // Transaction Detail + Refund Modal
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);
  const [txDetail, setTxDetail] = useState<AdminPaymentTransactionDetail | null>(null);
  const [txDetailLoading, setTxDetailLoading] = useState(false);
  const [refundAmountKes, setRefundAmountKes] = useState('');
  const [refundConfirmKes, setRefundConfirmKes] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundIdemKey, setRefundIdemKey] = useState('');

  // Webhooks state
  const [whItems, setWhItems] = useState<AdminWebhookEventItem[]>([]);
  const [whTotal, setWhTotal] = useState(0);
  const [whPage, setWhPage] = useState(1);
  const [whSearch, setWhSearch] = useState('');
  const [whStatus, setWhStatus] = useState('');
  const [whLoading, setWhLoading] = useState(false);
  const [whError, setWhError] = useState<string | null>(null);
  const [selectedWebhook, setSelectedWebhook] = useState<AdminWebhookEventItem | null>(null);

  // Reconciliation state
  const [reconcileRef, setReconcileRef] = useState('');
  const [reconcileRes, setReconcileRes] = useState<{
    checkedCount: number;
    matchedCount: number;
    mismatches: ReconciliationMismatchItem[];
    checkedAt: number;
  } | null>(null);
  const [reconcileError, setReconcileError] = useState<string | null>(null);

  // Payouts queue state
  const [payouts, setPayouts] = useState<AdminPayoutQueueItem[]>([]);
  const [payoutTotal, setPayoutTotal] = useState(0);
  const [payoutPage, setPayoutPage] = useState(1);
  const [payoutFilter, setPayoutFilter] = useState('');
  const [transfersEnabled, setTransfersEnabled] = useState(false);
  const [payoutLoading, setPayoutLoading] = useState(false);
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<AdminPayoutQueueItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Revenue & Platform Fee Settings
  const [revFrom, setRevFrom] = useState('');
  const [revTo, setRevTo] = useState('');
  const [revenueReport, setRevenueReport] = useState<AdminRevenueReportData | null>(null);
  const [settings, setSettings] = useState<AdminPaymentSettingsData | null>(null);
  const [feeInput, setFeeInput] = useState('5');
  const [thresholdInput, setThresholdInput] = useState('10000');

  const loadTransactions = useCallback(async () => {
    setTxLoading(true);
    setTxError(null);
    try {
      const qs = new URLSearchParams({ page: String(txPage), pageSize: '20' });
      if (txSearch.trim()) qs.set('q', txSearch.trim());
      if (txKind) qs.set('kind', txKind);
      if (txStatus) qs.set('status', txStatus);
      if (txProvider) qs.set('provider', txProvider);
      const data = await adminFetch<{ items: AdminPaymentTransactionItem[]; total: number }>(
        `/api/admin/payments/transactions?${qs.toString()}`
      );
      setTxItems(data.items);
      setTxTotal(data.total);
    } catch (err: any) {
      setTxError(err?.message || 'Failed to load transactions.');
    } finally {
      setTxLoading(false);
    }
  }, [txPage, txSearch, txKind, txStatus, txProvider]);

  const loadWebhooks = useCallback(async () => {
    setWhLoading(true);
    setWhError(null);
    try {
      const qs = new URLSearchParams({ page: String(whPage), pageSize: '20' });
      if (whSearch.trim()) qs.set('q', whSearch.trim());
      if (whStatus) qs.set('status', whStatus);
      const data = await adminFetch<{ items: AdminWebhookEventItem[]; total: number }>(
        `/api/admin/payments/webhooks?${qs.toString()}`
      );
      setWhItems(data.items);
      setWhTotal(data.total);
    } catch (err: any) {
      setWhError(err?.message || 'Failed to load webhook events.');
    } finally {
      setWhLoading(false);
    }
  }, [whPage, whSearch, whStatus]);

  const loadPayouts = useCallback(async () => {
    setPayoutLoading(true);
    setPayoutError(null);
    try {
      const qs = new URLSearchParams({ page: String(payoutPage), pageSize: '20' });
      if (payoutFilter) qs.set('approvalStatus', payoutFilter);
      const data = await adminFetch<{
        items: AdminPayoutQueueItem[];
        total: number;
        transfersEnabled: boolean;
      }>(`/api/admin/payments/payouts?${qs.toString()}`);
      setPayouts(data.items);
      setPayoutTotal(data.total);
      setTransfersEnabled(Boolean(data.transfersEnabled));
    } catch (err: any) {
      setPayoutError(err?.message || 'Failed to load payout queue.');
    } finally {
      setPayoutLoading(false);
    }
  }, [payoutPage, payoutFilter]);

  const loadRevenueAndSettings = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (revFrom) qs.set('dateFrom', revFrom);
      if (revTo) qs.set('dateTo', revTo);
      const [rep, cfg] = await Promise.all([
        adminFetch<AdminRevenueReportData>(`/api/admin/payments/revenue?${qs.toString()}`),
        adminFetch<AdminPaymentSettingsData>('/api/admin/payments/settings'),
      ]);
      setRevenueReport(rep);
      setSettings(cfg);
      setFeeInput(String(cfg.platformFeePercent));
      setThresholdInput(String(cfg.largePayoutThresholdKes));
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Failed to load revenue data', body: err?.message });
    }
  }, [revFrom, revTo, onToast]);

  useEffect(() => {
    if (tab === 'transactions') void loadTransactions();
    else if (tab === 'webhooks') void loadWebhooks();
    else if (tab === 'payouts') void loadPayouts();
    else if (tab === 'revenue') void loadRevenueAndSettings();
  }, [tab, loadTransactions, loadWebhooks, loadPayouts, loadRevenueAndSettings]);

  const openTxDetail = async (txId: string) => {
    setSelectedTxId(txId);
    setTxDetailLoading(true);
    try {
      const detail = await adminFetch<AdminPaymentTransactionDetail>(
        `/api/admin/payments/transactions/${encodeURIComponent(txId)}`
      );
      setTxDetail(detail);
      const remaining = Math.max(
        0,
        (detail.transaction.amountKobo - detail.transaction.refundedKobo) / 100
      );
      setRefundAmountKes(remaining > 0 ? String(remaining) : '');
      setRefundConfirmKes('');
      setRefundReason('');
      setRefundIdemKey(`rf_${detail.transaction.id}_${Date.now()}`);
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not load transaction', body: err?.message });
      setSelectedTxId(null);
    } finally {
      setTxDetailLoading(false);
    }
  };

  const handleIssueRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txDetail) return;
    setBusy(true);
    try {
      const res = await withReauth(() =>
        adminFetch<{ idempotentReplay: boolean; refund: { amountKobo: number; paystackRefundId: string } }>(
          `/api/admin/payments/transactions/${encodeURIComponent(txDetail.transaction.id)}/refund`,
          {
            method: 'POST',
            body: JSON.stringify({
              amountKes: Number(refundAmountKes),
              confirmAmountKes: Number(refundConfirmKes),
              reason: refundReason.trim(),
              idempotencyKey: refundIdemKey,
            }),
          }
        )
      );
      if (res) {
        onToast({
          kind: 'success',
          title: res.idempotentReplay ? 'Refund already processed' : 'Paystack refund issued',
          body: `${formatKes(res.refund.amountKobo)} · Ref ID ${res.refund.paystackRefundId || 'pending'}`,
        });
        await openTxDetail(txDetail.transaction.id);
        await loadTransactions();
      }
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Refund failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleReprocessWebhook = async (ev: AdminWebhookEventItem) => {
    setBusy(true);
    try {
      const res = await adminFetch<{ outcome: string; reference: string }>(
        `/api/admin/payments/webhooks/${encodeURIComponent(ev.id)}/reprocess`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      onToast({
        kind: 'success',
        title: `Webhook re-processed (${res.outcome})`,
        body: res.reference ? `Ref: ${res.reference}` : undefined,
      });
      await loadWebhooks();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Re-process failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleRunReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setReconcileError(null);
    try {
      const data = await adminFetch<{
        checkedCount: number;
        matchedCount: number;
        mismatches: ReconciliationMismatchItem[];
        checkedAt: number;
      }>('/api/admin/payments/reconcile', {
        method: 'POST',
        body: JSON.stringify({
          limit: 25,
          reference: reconcileRef.trim() || undefined,
        }),
      });
      setReconcileRes(data);
      onToast({
        kind: data.mismatches.length === 0 ? 'success' : 'info',
        title: `Checked ${data.checkedCount} Paystack transactions`,
        body: `${data.mismatches.length} mismatch(es) flagged`,
      });
    } catch (err: any) {
      setReconcileError(err?.message || 'Reconciliation check failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleApprovePayout = async (p: AdminPayoutQueueItem) => {
    setBusy(true);
    try {
      const res = await withReauth(() =>
        adminFetch<{ stage: string; approvalStatus: string; transferCode?: string }>(
          `/api/admin/payments/payouts/${encodeURIComponent(p.id)}/approve`,
          { method: 'POST', body: JSON.stringify({}) }
        )
      );
      if (res) {
        onToast({
          kind: 'success',
          title:
            res.stage === 'FIRST_APPROVAL_RECORDED'
              ? 'First approval recorded (needs 2nd admin)'
              : 'Payout approved & transfer initiated',
          body: res.transferCode ? `Transfer code: ${res.transferCode}` : undefined,
        });
        await loadPayouts();
      }
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Approval failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRejectPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusy(true);
    try {
      const res = await withReauth(() =>
        adminFetch(
          `/api/admin/payments/payouts/${encodeURIComponent(rejectTarget.id)}/reject`,
          { method: 'POST', body: JSON.stringify({ reason: rejectReason.trim() }) }
        )
      );
      if (res) {
        onToast({ kind: 'success', title: 'Payout rejected & wallet funds released' });
        setRejectTarget(null);
        setRejectReason('');
        await loadPayouts();
      }
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Rejection failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await withReauth(() =>
        adminFetch<AdminPaymentSettingsData>('/api/admin/payments/settings', {
          method: 'PUT',
          body: JSON.stringify({
            platformFeePercent: Number(feeInput),
            largePayoutThresholdKes: Number(thresholdInput),
          }),
        })
      );
      if (res) {
        setSettings(res);
        onToast({ kind: 'success', title: 'Payment settings updated' });
      }
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not save settings', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const txFilters: DataTableFilter[] = [
    {
      key: 'kind',
      label: 'Filter by type',
      value: txKind,
      options: [
        { label: 'All types', value: '' },
        { label: 'Tip', value: 'TIP' },
        { label: 'Purchase', value: 'PURCHASE' },
        { label: 'Top-up', value: 'TOPUP' },
      ],
      onChange: (val) => {
        setTxKind(val);
        setTxPage(1);
      },
    },
    {
      key: 'status',
      label: 'Filter by status',
      value: txStatus,
      options: [
        { label: 'All statuses', value: '' },
        { label: 'Success', value: 'SUCCESS' },
        { label: 'Pending', value: 'PENDING' },
        { label: 'Failed', value: 'FAILED' },
      ],
      onChange: (val) => {
        setTxStatus(val);
        setTxPage(1);
      },
    },
    {
      key: 'provider',
      label: 'Filter by provider',
      value: txProvider,
      options: [
        { label: 'All providers', value: '' },
        { label: 'Paystack', value: 'PAYSTACK' },
        { label: 'Wallet', value: 'WALLET' },
      ],
      onChange: (val) => {
        setTxProvider(val);
        setTxPage(1);
      },
    },
  ];

  const txColumns: DataTableColumn<AdminPaymentTransactionItem>[] = [
    {
      key: 'reference',
      label: 'Reference',
      render: (t) => (
        <div>
          <p className="font-mono text-xs font-semibold text-sky-300">{t.reference}</p>
          <p className="text-[11px] text-slate-400">
            {t.kind} {t.itemType ? `· ${t.itemType}` : ''} ({t.provider})
          </p>
        </div>
      ),
    },
    {
      key: 'parties',
      label: 'Sender → Recipient',
      render: (t) => (
        <span className="text-xs text-slate-200">
          @{t.senderUsername || t.senderId} → @{t.recipientUsername || t.recipientId}
        </span>
      ),
    },
    {
      key: 'amount',
      label: 'Amount',
      render: (t) => (
        <div>
          <p className="font-semibold text-slate-100">{formatKes(t.amountKobo)}</p>
          {t.refundedKobo > 0 && (
            <p className="text-[10px] text-amber-300">Refunded {formatKes(t.refundedKobo)}</p>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (t) => (
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
            t.status === 'SUCCESS'
              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
              : t.status === 'PENDING'
                ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                : 'bg-rose-500/10 text-rose-300 border-rose-500/25'
          }`}
        >
          {t.status}
        </span>
      ),
    },
    {
      key: 'createdAt',
      label: 'Date',
      render: (t) => (
        <span className="text-[11px] text-slate-400 whitespace-nowrap">
          {new Date(t.createdAt).toLocaleString()}
        </span>
      ),
    },
    {
      key: 'inspect',
      label: 'Details',
      align: 'right',
      render: (t) => (
        <button
          type="button"
          onClick={() => void openTxDetail(t.id)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 text-[11px] font-semibold text-slate-200 hover:bg-white/5"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Timeline</span>
        </button>
      ),
    },
  ];

  const whColumns: DataTableColumn<AdminWebhookEventItem>[] = [
    {
      key: 'eventType',
      label: 'Event',
      render: (w) => (
        <div>
          <p className="font-mono text-xs font-semibold text-slate-100">{w.eventType || 'unknown'}</p>
          <p className="font-mono text-[11px] text-sky-300">{w.reference || '—'}</p>
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (w) => (
        <div>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
              w.status === 'processed'
                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                : 'bg-rose-500/10 text-rose-300 border-rose-500/25'
            }`}
          >
            {w.status}
          </span>
          {w.errorMessage && <p className="text-[10px] text-rose-300 mt-0.5 max-w-xs truncate">{w.errorMessage}</p>}
        </div>
      ),
    },
    {
      key: 'receivedAt',
      label: 'Received',
      render: (w) => (
        <span className="text-[11px] text-slate-400">
          {new Date(w.receivedAt).toLocaleString()}
          {w.reprocessedCount > 0 && ` (replayed ×${w.reprocessedCount})`}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (w) => (
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedWebhook(w)}
            className="px-2.5 py-1 rounded-lg border border-slate-700 text-[11px] font-semibold text-slate-200 hover:bg-white/5"
          >
            Payload
          </button>
          {canRefund && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleReprocessWebhook(w)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-500/30 bg-sky-500/10 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Re-process</span>
            </button>
          )}
        </div>
      ),
    },
  ];

  const payoutColumns: DataTableColumn<AdminPayoutQueueItem>[] = [
    {
      key: 'user',
      label: 'Recipient',
      render: (p) => (
        <div>
          <p className="font-semibold text-slate-100">
            @{p.userUsername || p.userId} ({p.payoutMethod})
          </p>
          <p className="text-[11px] text-slate-400 font-mono">
            {p.reference} · {p.maskedAccountNumber}
          </p>
        </div>
      ),
    },
    {
      key: 'amount',
      label: 'Amount',
      render: (p) => (
        <div>
          <p className="font-semibold text-slate-100">{formatKes(p.amountKobo)}</p>
          {p.requiresSecondApproval && (
            <p className="text-[10px] text-amber-300">Requires 2nd admin approval</p>
          )}
        </div>
      ),
    },
    {
      key: 'approvalStatus',
      label: 'Queue Status',
      render: (p) => (
        <div className="space-y-0.5">
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 border border-slate-700 text-slate-200">
            {p.approvalStatus}
          </span>
          {p.firstApprovedByUsername && (
            <p className="text-[10px] text-slate-400">1st: @{p.firstApprovedByUsername}</p>
          )}
          {p.secondApprovedByUsername && (
            <p className="text-[10px] text-emerald-300">2nd: @{p.secondApprovedByUsername}</p>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (p) =>
        canRefund &&
        p.status === 'PENDING' &&
        (p.approvalStatus === 'PENDING_APPROVAL' || p.approvalStatus === 'AWAITING_SECOND_APPROVAL') ? (
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy || !transfersEnabled}
              onClick={() => void handleApprovePayout(p)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600/20 border border-emerald-500/35 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-600/30 disabled:opacity-40"
            >
              <CheckCircle2 className="w-3 h-3" />
              <span>
                {p.approvalStatus === 'AWAITING_SECOND_APPROVAL' ? '2nd Approve & Send' : 'Approve'}
              </span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setRejectTarget(p);
                setRejectReason('');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600/20 border border-rose-500/35 text-[11px] font-semibold text-rose-300 hover:bg-rose-600/30"
            >
              <XCircle className="w-3 h-3" />
              <span>Reject</span>
            </button>
          </div>
        ) : (
          <span className="text-[11px] text-slate-500">{p.status}</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-100 tracking-tight">Payments & Finance</h1>
        <p className="text-xs text-slate-400 mt-1">
          Inspect Paystack & wallet transactions, replay stored webhooks, reconcile ledger discrepancies, issue refunds, and manage platform fees.
        </p>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {(
          [
            ['transactions', 'Transactions', <CreditCard key="t" className="w-3.5 h-3.5" />],
            ['webhooks', 'Webhook Log', <Webhook key="w" className="w-3.5 h-3.5" />],
            ['reconcile', 'Reconciliation', <Scale key="r" className="w-3.5 h-3.5" />],
            ['payouts', 'Payout Approvals', <ArrowUpRight key="p" className="w-3.5 h-3.5" />],
            ['revenue', 'Revenue & Fee Settings', <Settings key="s" className="w-3.5 h-3.5" />],
          ] as Array<[PaymentsTab, string, React.ReactNode]>
        ).map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
              tab === id
                ? 'bg-sky-600/20 text-sky-300 border border-sky-500/40'
                : 'text-slate-400 hover:text-slate-200 border border-slate-800 bg-[#11192B]'
            }`}
          >
            {icon}
            <span>{label}</span>
          </button>
        ))}
      </div>

      {tab === 'transactions' && (
        <DataTable
          columns={txColumns}
          rows={txItems}
          rowKey={(t) => t.id}
          total={txTotal}
          page={txPage}
          pageSize={20}
          loading={txLoading}
          error={txError}
          searchValue={txSearch}
          searchPlaceholder="Search Paystack reference, username, or item…"
          onSearchChange={(val) => {
            setTxSearch(val);
            setTxPage(1);
          }}
          filters={txFilters}
          onPageChange={setTxPage}
          onRetry={loadTransactions}
        />
      )}

      {tab === 'webhooks' && (
        <DataTable
          columns={whColumns}
          rows={whItems}
          rowKey={(w) => w.id}
          total={whTotal}
          page={whPage}
          pageSize={20}
          loading={whLoading}
          error={whError}
          searchValue={whSearch}
          searchPlaceholder="Search webhook reference or event…"
          onSearchChange={(val) => {
            setWhSearch(val);
            setWhPage(1);
          }}
          filters={[
            {
              key: 'whStatus',
              label: 'Webhook status',
              value: whStatus,
              options: [
                { label: 'All statuses', value: '' },
                { label: 'Processed', value: 'processed' },
                { label: 'Failed', value: 'failed' },
              ],
              onChange: (val) => {
                setWhStatus(val);
                setWhPage(1);
              },
            },
          ]}
          onPageChange={setWhPage}
          onRetry={loadWebhooks}
        />
      )}

      {tab === 'reconcile' && (
        <div className="space-y-4">
          <form
            onSubmit={handleRunReconcile}
            className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 flex flex-wrap items-end gap-3"
          >
            <div className="flex-1 min-w-[220px]">
              <label className="block text-[11px] text-slate-400 mb-1">
                Optional Reference (leave blank to verify recent 25 Paystack transactions)
              </label>
              <input
                type="text"
                value={reconcileRef}
                onChange={(e) => setReconcileRef(e.target.value)}
                placeholder="e.g., CHZ_TIP_..."
                className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span>Run Paystack Verify Reconciliation</span>
            </button>
          </form>

          {reconcileError && <ErrorState message={reconcileError} />}

          {reconcileRes && (
            <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>
                  Verified <strong className="text-slate-100">{reconcileRes.checkedCount}</strong> local
                  records · <strong className="text-emerald-300">{reconcileRes.matchedCount}</strong>{' '}
                  matched ·{' '}
                  <strong
                    className={
                      reconcileRes.mismatches.length > 0 ? 'text-rose-300' : 'text-emerald-300'
                    }
                  >
                    {reconcileRes.mismatches.length}
                  </strong>{' '}
                  mismatches
                </span>
                <span className="text-slate-500">
                  Checked {new Date(reconcileRes.checkedAt).toLocaleString()}
                </span>
              </div>

              {reconcileRes.mismatches.length > 0 && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-950/15 divide-y divide-rose-500/20 text-xs">
                  {reconcileRes.mismatches.map((m, i) => (
                    <div key={`${m.reference}-${i}`} className="p-3 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-bold text-rose-200">{m.reference}</span>
                        <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-200 text-[10px] font-bold">
                          {m.mismatchType}
                        </span>
                      </div>
                      <p className="text-slate-300">{m.detail}</p>
                      <p className="text-[11px] text-slate-400">
                        Local: {m.localStatus} ({formatKes(m.localAmountKobo)}) · Paystack:{' '}
                        {m.paystackStatus} ({formatKes(m.paystackAmountKobo)})
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'payouts' && (
        <div className="space-y-4">
          {!transfersEnabled && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-950/20 p-3.5 flex items-center gap-2.5 text-xs text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                <strong>PAYSTACK_TRANSFERS_ENABLED</strong> is currently off. Payout approvals and automated dispatches are disabled until enabled on the server.
              </span>
            </div>
          )}
          <DataTable
            columns={payoutColumns}
            rows={payouts}
            rowKey={(p) => p.id}
            total={payoutTotal}
            page={payoutPage}
            pageSize={20}
            loading={payoutLoading}
            error={payoutError}
            filters={[
              {
                key: 'approvalStatus',
                label: 'Approval filter',
                value: payoutFilter,
                options: [
                  { label: 'All statuses', value: '' },
                  { label: 'Pending Approval', value: 'PENDING_APPROVAL' },
                  { label: 'Awaiting 2nd Admin', value: 'AWAITING_SECOND_APPROVAL' },
                  { label: 'Approved', value: 'APPROVED' },
                  { label: 'Rejected', value: 'REJECTED' },
                ],
                onChange: (val) => {
                  setPayoutFilter(val);
                  setPayoutPage(1);
                },
              },
            ]}
            onPageChange={setPayoutPage}
            onRetry={loadPayouts}
          />
        </div>
      )}

      {tab === 'revenue' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-[#11192B] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-100">Revenue Report</h2>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="date"
                  aria-label="Revenue from date"
                  value={revFrom}
                  onChange={(e) => setRevFrom(e.target.value)}
                  className="rounded-xl bg-[#0B111E] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                />
                <input
                  type="date"
                  aria-label="Revenue to date"
                  value={revTo}
                  onChange={(e) => setRevTo(e.target.value)}
                  className="rounded-xl bg-[#0B111E] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    const qs = new URLSearchParams();
                    if (revFrom) qs.set('dateFrom', revFrom);
                    if (revTo) qs.set('dateTo', revTo);
                    void adminDownloadCsv(
                      `/api/admin/payments/revenue/export?${qs.toString()}`,
                      'chezadm-revenue-report.csv'
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-700 bg-[#0B111E] hover:bg-white/5 text-xs font-semibold text-slate-100"
                >
                  <Download className="w-3.5 h-3.5 text-sky-400" />
                  <span>Export CSV</span>
                </button>
              </div>
            </div>

            {revenueReport && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  ['Tips Volume', formatKes(revenueReport.totals.grossTipsKobo)],
                  ['Store / Theme Revenue', formatKes(revenueReport.totals.platformStoreKobo)],
                  ['Wallet Top-Ups', formatKes(revenueReport.totals.grossTopupsKobo)],
                  ['Refunded Total', formatKes(revenueReport.totals.refundedTotalKobo)],
                  ['Net Volume', formatKes(revenueReport.totals.netVolumeKobo)],
                ].map(([label, val]) => (
                  <div key={String(label)} className="rounded-xl border border-slate-800 bg-[#0B111E] p-3">
                    <p className="text-[11px] text-slate-400">{label}</p>
                    <p className="text-sm font-bold text-slate-100 mt-1">{val}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-[#11192B] p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-100">Platform Fee & Payout Threshold</h2>
            <form onSubmit={handleSaveSettings} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Platform Fee (%) (0–30%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={30}
                  disabled={!canWriteSettings}
                  value={feeInput}
                  onChange={(e) => setFeeInput(e.target.value)}
                  className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-xs text-slate-100 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  2nd-Admin Approval Payout Threshold (KES)
                </label>
                <input
                  type="number"
                  min={50}
                  max={1000000}
                  disabled={!canWriteSettings}
                  value={thresholdInput}
                  onChange={(e) => setThresholdInput(e.target.value)}
                  className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-xs text-slate-100 disabled:opacity-60"
                />
              </div>
              {settings && (
                <p className="text-[11px] text-slate-500">
                  Paystack configured: {settings.paystackConfigured ? 'Yes' : 'No'} · Transfers flag:{' '}
                  {settings.paystackTransfersEnabled ? 'Enabled' : 'Disabled'}
                </p>
              )}
              {canWriteSettings ? (
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
                >
                  Save Settings (Re-auth required)
                </button>
              ) : (
                <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Requires super_admin (settings:write) to update.</span>
                </p>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Transaction Detail & Refund Modal */}
      <Modal
        open={Boolean(selectedTxId)}
        onClose={() => {
          setSelectedTxId(null);
          setTxDetail(null);
        }}
        title={txDetail ? `Transaction ${txDetail.transaction.reference}` : 'Transaction Details'}
        subtitle={
          txDetail
            ? `${txDetail.transaction.kind} · ${txDetail.transaction.provider} · ${formatKes(
                txDetail.transaction.amountKobo
              )}`
            : undefined
        }
        maxWidthClass="max-w-3xl"
      >
        {txDetailLoading || !txDetail ? (
          <p className="py-10 text-center text-xs text-slate-400">Loading transaction timeline…</p>
        ) : (
          <div className="space-y-5 text-xs">
            <div className="rounded-xl border border-slate-800 bg-[#0B111E] p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <p className="text-[10px] text-slate-400 uppercase">Status</p>
                <p className="font-bold text-slate-100">{txDetail.transaction.status}</p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400 uppercase">Channel</p>
                <p className="font-semibold text-slate-200">{txDetail.transaction.channel || '—'}</p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400 uppercase">Refunded</p>
                <p className="font-semibold text-amber-300">
                  {formatKes(txDetail.transaction.refundedKobo)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400 uppercase">Parties</p>
                <p className="text-slate-200">
                  @{txDetail.transaction.senderUsername || txDetail.transaction.senderId} → @
                  {txDetail.transaction.recipientUsername || txDetail.transaction.recipientId}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Status Timeline
              </h3>
              <div className="rounded-xl border border-slate-800 bg-[#0B111E] divide-y divide-slate-800/80">
                {txDetail.timeline.map((ev, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div>
                      <p className="font-semibold text-slate-100">{ev.stage}</p>
                      <p className="text-[11px] text-slate-400">{ev.detail}</p>
                    </div>
                    <span className="text-[11px] text-slate-500 whitespace-nowrap">
                      {new Date(ev.at).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {canRefund &&
              txDetail.transaction.provider === 'PAYSTACK' &&
              txDetail.transaction.status === 'SUCCESS' &&
              txDetail.transaction.refundedKobo < txDetail.transaction.amountKobo && (
                <form
                  onSubmit={handleIssueRefund}
                  className="rounded-xl border border-rose-500/35 bg-rose-950/15 p-4 space-y-3"
                >
                  <h3 className="text-xs font-bold text-rose-200">
                    Issue Paystack Refund (Password confirmation + Audit-logged)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">Amount (KES)</label>
                      <input
                        type="number"
                        step="0.01"
                        required
                        value={refundAmountKes}
                        onChange={(e) => setRefundAmountKes(e.target.value)}
                        className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">
                        Confirm Amount (KES)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        required
                        value={refundConfirmKes}
                        onChange={(e) => setRefundConfirmKes(e.target.value)}
                        placeholder="Re-enter exact KES amount"
                        className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">
                      Reason (Required)
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      placeholder="e.g., Duplicate charge verified with customer"
                      className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={
                        busy ||
                        !refundAmountKes ||
                        Number(refundAmountKes) !== Number(refundConfirmKes)
                      }
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-45 text-xs font-semibold text-white"
                    >
                      {busy ? 'Refunding…' : 'Confirm & Refund via Paystack'}
                    </button>
                  </div>
                </form>
              )}
          </div>
        )}
      </Modal>

      {/* Webhook Payload Modal */}
      <Modal
        open={Boolean(selectedWebhook)}
        onClose={() => setSelectedWebhook(null)}
        title="Stored Paystack Webhook Payload"
        subtitle={selectedWebhook ? `${selectedWebhook.eventType} · ${selectedWebhook.reference}` : undefined}
        maxWidthClass="max-w-xl"
      >
        {selectedWebhook && (
          <pre className="rounded-xl bg-[#0B111E] border border-slate-800 p-3.5 text-[11px] font-mono text-slate-200 overflow-x-auto max-h-96">
            {(() => {
              try {
                return JSON.stringify(JSON.parse(selectedWebhook.payloadJson), null, 2);
              } catch {
                return selectedWebhook.payloadJson;
              }
            })()}
          </pre>
        )}
      </Modal>

      {/* Reject Payout Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Payout Request"
        subtitle={rejectTarget ? `Ref ${rejectTarget.reference} · ${formatKes(rejectTarget.amountKobo)}` : undefined}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleConfirmRejectPayout} className="space-y-4">
          <p className="text-xs text-slate-300">
            Rejecting returns the held pending balance back to the user&apos;s available wallet balance.
          </p>
          <input
            type="text"
            required
            minLength={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Reason for rejection (required)"
            className="w-full rounded-xl bg-[#0B111E] border border-slate-700 px-3 py-2 text-xs text-slate-100"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              className="px-4 py-2 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || rejectReason.trim().length < 3}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
            >
              Reject & Release Funds
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
