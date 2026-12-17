import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Coins,
  Crown,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';
import { MONETIZATION_PRICING } from '../shared';
import { PaystackBankOption, WalletPayoutMethod, WalletTransactionItem } from '../types';
import { triggerHaptic } from '../utils/haptics';
import { isPaystackCheckoutUrl } from '../utils/safeUrl';
import { useBackHandler } from '../utils/backNavigation';
import { VerifiedBadge } from './VerifiedBadge';
import { MonetizationModal } from './MonetizationModal';

interface WalletModalProps {
  onClose: () => void;
}

type WalletTab = 'overview' | 'topup' | 'withdraw';

const TOPUP_PRESETS = [50, 100, 250, 500, 1000];

function formatTxTimestamp(ts: number): string {
  try {
    return new Date(ts).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getTxTitle(tx: WalletTransactionItem): string {
  switch (tx.txType) {
    case 'TIP_RECEIVED':
      return tx.counterpartyUsername
        ? `Tip from @${tx.counterpartyUsername}`
        : tx.counterpartyName
          ? `Tip from ${tx.counterpartyName}`
          : 'Tip received';
    case 'TIP_SENT':
      return tx.counterpartyUsername
        ? `Tip to @${tx.counterpartyUsername}`
        : tx.counterpartyName
          ? `Tip to ${tx.counterpartyName}`
          : 'Tip sent';
    case 'TOPUP':
      return 'Wallet top-up';
    case 'WITHDRAWAL':
      return 'Wallet withdrawal';
    case 'WITHDRAWAL_REFUND':
      return 'Withdrawal refund';
    case 'PURCHASE':
      return tx.description || 'ChezaDM Store purchase';
    default:
      return tx.description || 'Wallet transaction';
  }
}

export const WalletModal: React.FC<WalletModalProps> = ({ onClose }) => {
  const {
    currentUser,
    theme,
    wallet,
    walletTransactions,
    walletLoading,
    monetization,
    refreshWallet,
    initializeWalletTopup,
    verifyPaystackPayment,
    listPaystackBanks,
    saveWalletPayoutSettings,
    withdrawWalletFunds,
  } = useApp();

  const t = THEMES[theme] || THEMES.dark;
  useBackHandler(true, onClose);

  const [activeTab, setActiveTab] = useState<WalletTab>('overview');
  const [refreshing, setRefreshing] = useState(false);
  const [showMonetization, setShowMonetization] = useState(false);

  // Top-up state
  const [topupAmount, setTopupAmount] = useState('250');
  const [topupPhone, setTopupPhone] = useState(
    wallet?.payoutSettings.method === 'MPESA'
      ? wallet.payoutSettings.accountNumber
      : currentUser?.phone || ''
  );
  const [topupBusy, setTopupBusy] = useState(false);
  const [topupError, setTopupError] = useState('');
  const [topupSession, setTopupSession] = useState<{
    configured: boolean;
    mode?: 'STK_PUSH' | 'CHECKOUT';
    authorizationUrl?: string;
    reference?: string;
    amountKes: number;
    phone?: string;
    displayText?: string;
    message?: string;
  } | null>(null);
  const [topupOpenedLink, setTopupOpenedLink] = useState(false);
  const [topupVerifying, setTopupVerifying] = useState(false);
  const [topupVerifiedMessage, setTopupVerifiedMessage] = useState('');

  // Payout settings state
  const [payoutMethod, setPayoutMethod] = useState<WalletPayoutMethod>(
    wallet?.payoutSettings.method === 'BANK' ? 'BANK' : 'MPESA'
  );
  const [payoutAccountName, setPayoutAccountName] = useState(
    wallet?.payoutSettings.accountName || currentUser?.name || ''
  );
  const [payoutAccountNumber, setPayoutAccountNumber] = useState(
    wallet?.payoutSettings.accountNumber || currentUser?.phone || ''
  );
  const [payoutBankCode, setPayoutBankCode] = useState(
    wallet?.payoutSettings.bankCode && wallet.payoutSettings.bankCode !== 'MPESA'
      ? wallet.payoutSettings.bankCode
      : ''
  );
  const [banks, setBanks] = useState<PaystackBankOption[]>([]);
  const [banksLoading, setBanksLoading] = useState(false);
  const [savingPayout, setSavingPayout] = useState(false);
  const [payoutFeedback, setPayoutFeedback] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Withdrawal state
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawFeedback, setWithdrawFeedback] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);

  const verifyingRef = useRef(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!currentUser || currentUser.isAnonymous) return;
    refreshWallet().catch(() => {});
  }, [currentUser?.id, currentUser?.isAnonymous, refreshWallet]);

  useEffect(() => {
    if (!wallet) return;
    if (wallet.payoutSettings.method) {
      setPayoutMethod(wallet.payoutSettings.method);
    }
    if (wallet.payoutSettings.accountName) {
      setPayoutAccountName(wallet.payoutSettings.accountName);
    }
    if (wallet.payoutSettings.accountNumber) {
      setPayoutAccountNumber(wallet.payoutSettings.accountNumber);
      if (wallet.payoutSettings.method === 'MPESA') {
        setTopupPhone((prev) => prev || wallet.payoutSettings.accountNumber);
      }
    }
    if (wallet.payoutSettings.bankCode && wallet.payoutSettings.bankCode !== 'MPESA') {
      setPayoutBankCode(wallet.payoutSettings.bankCode);
    }
  }, [
    wallet?.payoutSettings.method,
    wallet?.payoutSettings.accountName,
    wallet?.payoutSettings.accountNumber,
    wallet?.payoutSettings.bankCode,
  ]);

  useEffect(() => {
    if (activeTab !== 'withdraw' || payoutMethod !== 'BANK' || banks.length > 0) return;
    let cancelled = false;
    setBanksLoading(true);
    listPaystackBanks()
      .then((list) => {
        if (!cancelled) {
          const bankOptions = list.filter((b) => b.type === 'BANK');
          setBanks(bankOptions);
          if (!payoutBankCode && bankOptions.length > 0) {
            setPayoutBankCode(bankOptions[0].code);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setBanksLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, payoutMethod, banks.length, listPaystackBanks, payoutBankCode]);

  const bankOptions = useMemo(() => banks.filter((b) => b.type === 'BANK'), [banks]);

  const handleManualRefresh = async () => {
    if (refreshing) return;
    triggerHaptic('light');
    setRefreshing(true);
    try {
      await refreshWallet();
    } finally {
      setRefreshing(false);
    }
  };

  const handleVerifyTopup = useCallback(
    async (silentIfPending = false) => {
      const ref = topupSession?.reference;
      if (!ref || verifyingRef.current) return;
      verifyingRef.current = true;
      setTopupVerifying(true);
      setTopupError('');
      try {
        const res = await verifyPaystackPayment(ref);
        if (res.status === 'SUCCESS') {
          triggerHaptic('success');
          setTopupVerifiedMessage(
            `KES ${(res.amountKes ?? topupSession.amountKes).toLocaleString()} added to your wallet.`
          );
          setTopupSession(null);
          setTopupOpenedLink(false);
          await refreshWallet().catch(() => {});
        } else if (res.status === 'FAILED') {
          triggerHaptic('warning');
          setTopupError(res.message || 'Paystack reported that this top-up failed.');
          setTopupSession(null);
          setTopupOpenedLink(false);
        } else if (!silentIfPending) {
          setTopupError(
            res.message || 'Payment not confirmed yet. Finish checkout on Paystack, then tap Verify again.'
          );
        }
      } catch (err: any) {
        if (!silentIfPending) {
          setTopupError(err?.message || 'Unable to verify Paystack top-up.');
        }
      } finally {
        verifyingRef.current = false;
        setTopupVerifying(false);
      }
    },
    [topupSession, verifyPaystackPayment, refreshWallet]
  );

  useEffect(() => {
    if (!topupOpenedLink || !topupSession?.reference || topupVerifiedMessage) return;
    const checkOnReturn = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      void handleVerifyTopup(true);
    };
    window.addEventListener('focus', checkOnReturn);
    document.addEventListener('visibilitychange', checkOnReturn);
    return () => {
      window.removeEventListener('focus', checkOnReturn);
      document.removeEventListener('visibilitychange', checkOnReturn);
    };
  }, [topupOpenedLink, topupSession?.reference, topupVerifiedMessage, handleVerifyTopup]);

  // Auto-poll Paystack verify while waiting for M-Pesa STK Push PIN confirmation
  useEffect(() => {
    if (topupSession?.mode !== 'STK_PUSH' || !topupSession?.reference || topupVerifiedMessage) {
      return;
    }
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      if (attempts > 30) {
        window.clearInterval(timer);
        return;
      }
      void handleVerifyTopup(true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [topupSession?.mode, topupSession?.reference, topupVerifiedMessage, handleVerifyTopup]);

  const startTopup = async (mode: 'STK_PUSH' | 'CHECKOUT') => {
    const numeric = Math.round(Number(topupAmount));
    if (!Number.isFinite(numeric) || numeric < 10) {
      setTopupError('Enter a top-up amount of at least KES 10.');
      return;
    }
    const cleanPhone = topupPhone.trim();
    if (mode === 'STK_PUSH' && !cleanPhone) {
      setTopupError('Enter your M-Pesa phone number (e.g. 0712345678) to receive the STK prompt.');
      return;
    }
    setTopupBusy(true);
    setTopupError('');
    setTopupVerifiedMessage('');
    try {
      const data = await initializeWalletTopup(numeric, {
        phone: mode === 'STK_PUSH' ? cleanPhone : undefined,
        method: mode,
      });
      triggerHaptic('success');
      if (data.status === 'SUCCESS') {
        setTopupVerifiedMessage(
          `KES ${(data.amountKes ?? numeric).toLocaleString()} added to your wallet via M-Pesa.`
        );
        setTopupSession(null);
        setTopupOpenedLink(false);
        await refreshWallet().catch(() => {});
      } else {
        setTopupSession(data);
        setTopupOpenedLink(false);
      }
    } catch (err: any) {
      triggerHaptic('warning');
      setTopupError(err?.message || 'Could not start Paystack top-up.');
    } finally {
      setTopupBusy(false);
    }
  };

  const handleStartTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    await startTopup('STK_PUSH');
  };

  const handleSavePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayoutFeedback(null);
    if (!payoutAccountName.trim()) {
      setPayoutFeedback({ kind: 'err', text: 'Enter the account holder or M-Pesa registered name.' });
      return;
    }
    if (!payoutAccountNumber.trim()) {
      setPayoutFeedback({
        kind: 'err',
        text: payoutMethod === 'MPESA' ? 'Enter your M-Pesa phone number.' : 'Enter your bank account number.',
      });
      return;
    }
    if (payoutMethod === 'BANK' && !payoutBankCode.trim()) {
      setPayoutFeedback({ kind: 'err', text: 'Select your bank.' });
      return;
    }

    setSavingPayout(true);
    try {
      await saveWalletPayoutSettings({
        method: payoutMethod,
        accountName: payoutAccountName.trim(),
        accountNumber: payoutAccountNumber.trim(),
        bankCode: payoutMethod === 'MPESA' ? 'MPESA' : payoutBankCode.trim(),
      });
      triggerHaptic('success');
      setPayoutFeedback({ kind: 'ok', text: 'Payout destination saved.' });
    } catch (err: any) {
      triggerHaptic('warning');
      setPayoutFeedback({ kind: 'err', text: err?.message || 'Could not save payout settings.' });
    } finally {
      setSavingPayout(false);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawFeedback(null);
    const numeric = Math.round(Number(withdrawAmount));
    if (!Number.isFinite(numeric) || numeric < 50) {
      setWithdrawFeedback({ kind: 'err', text: 'Minimum withdrawal is KES 50.' });
      return;
    }
    if (wallet && numeric > wallet.balanceKes) {
      setWithdrawFeedback({ kind: 'err', text: 'Amount exceeds your available wallet balance.' });
      return;
    }
    setWithdrawing(true);
    try {
      const res = await withdrawWalletFunds(numeric);
      triggerHaptic('success');
      setWithdrawAmount('');
      setWithdrawFeedback({
        kind: 'ok',
        text: `Withdrawal of KES ${numeric.toLocaleString()} initiated (${res.status.toLowerCase()} · ${res.reference}).`,
      });
    } catch (err: any) {
      triggerHaptic('warning');
      setWithdrawFeedback({ kind: 'err', text: err?.message || 'Withdrawal failed.' });
    } finally {
      setWithdrawing(false);
    }
  };

  const balanceKes = wallet?.balanceKes ?? 0;
  const pendingKes = wallet?.pendingKes ?? 0;
  const payoutConfigured = Boolean(
    wallet?.payoutSettings?.method && wallet?.payoutSettings?.accountNumber
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-[230] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ChezaDM Wallet"
    >
      <motion.div
        initial={{ y: 40, opacity: 0, scale: 0.97 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 40, opacity: 0, scale: 0.97 }}
        transition={{ type: 'spring', stiffness: 360, damping: 28 }}
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-lg max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden ${t.card} ${t.border} ${t.text}`}
      >
        {/* Header */}
        <div className={`px-5 py-4 border-b ${t.border} flex items-center justify-between gap-3 shrink-0`}>
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold leading-tight truncate">ChezaDM Wallet</h2>
              <p className={`text-xs truncate ${t.muted}`}>
                Receive tips, tip friends &amp; withdraw via Paystack (KES)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {!currentUser?.isAnonymous && (
              <button
                type="button"
                onClick={handleManualRefresh}
                disabled={refreshing || walletLoading}
                aria-label="Refresh wallet"
                className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center ${t.muted} hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50`}
              >
                <RefreshCw className={`w-4 h-4 ${refreshing || walletLoading ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close wallet"
              className={`min-w-[44px] min-h-[44px] -mr-2 rounded-xl flex items-center justify-center ${t.muted} hover:bg-black/5 dark:hover:bg-white/5`}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        {currentUser?.isAnonymous ? (
          <div className="p-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center mx-auto">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold">Save your account to activate your wallet</h3>
            <p className={`text-xs leading-relaxed max-w-xs mx-auto ${t.muted}`}>
              Guest sessions cannot receive or hold KES tip funds. Open Settings and save a username and password to unlock your wallet.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] rounded-xl text-white text-xs font-semibold"
              style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
            >
              Got it
            </button>
          </div>
        ) : (
          <>
            {/* Balance Hero */}
            <div className={`px-5 py-4 border-b ${t.border} ${t.surface} shrink-0 space-y-3`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className={`text-[11px] font-semibold uppercase tracking-wider ${t.muted}`}>
                    Available balance
                  </p>
                  <p className="mt-0.5 text-2xl sm:text-3xl font-extrabold tracking-tight tabular-nums">
                    KES {balanceKes.toLocaleString()}
                  </p>
                  {pendingKes > 0 && (
                    <p className="mt-0.5 text-xs font-medium text-amber-500 tabular-nums">
                      KES {pendingKes.toLocaleString()} withdrawal processing
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                      wallet?.paystackConfigured ? 'text-emerald-500' : 'text-amber-500'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{wallet?.paystackConfigured ? 'Paystack live' : 'Paystack setup pending'}</span>
                  </span>
                </div>
              </div>

              {/* Unboxed summary row */}
              <p className={`text-[11px] ${t.muted} tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5`}>
                <span>Received KES {(wallet?.totalReceivedKes ?? 0).toLocaleString()}</span>
                <span aria-hidden="true">·</span>
                <span>Sent KES {(wallet?.totalSentKes ?? 0).toLocaleString()}</span>
                <span aria-hidden="true">·</span>
                <span>Withdrawn KES {(wallet?.totalWithdrawnKes ?? 0).toLocaleString()}</span>
              </p>

              {/* Mode Tabs */}
              <div className={`grid grid-cols-3 gap-1 p-1 rounded-xl border ${t.border} ${t.card}`}>
                {(
                  [
                    { id: 'overview', label: 'Activity' },
                    { id: 'topup', label: 'Top Up' },
                    { id: 'withdraw', label: 'Withdraw' },
                  ] as const
                ).map((tab) => {
                  const selected = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setActiveTab(tab.id);
                      }}
                      className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
                        selected ? 'text-white shadow-sm' : `${t.muted} hover:opacity-85`
                      }`}
                      style={selected ? { backgroundColor: 'var(--cheza-accent, #007BFF)' } : undefined}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Panel */}
            <div className="flex-1 overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4">
              {activeTab === 'overview' && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setActiveTab('topup');
                      }}
                      className="min-h-[44px] px-3 rounded-xl text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                      style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                    >
                      <ArrowDownLeft className="w-4 h-4" />
                      <span>Top Up via Paystack</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setActiveTab('withdraw');
                      }}
                      className={`min-h-[44px] px-3 rounded-xl border ${t.border} ${t.surface} text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/5`}
                    >
                      <ArrowUpRight className="w-4 h-4 text-emerald-500" />
                      <span>Withdraw Funds</span>
                    </button>
                  </div>

                  {/* ChezaDM Verified Pass & Admin Profit Account shortcut */}
                  <div className={`p-3.5 rounded-2xl border ${t.border} ${t.surface} flex items-center justify-between gap-3 flex-wrap`}>
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                        {monetization?.isVerified ? (
                          <VerifiedBadge size="md" />
                        ) : (
                          <Crown className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">
                          {monetization?.isVerified ? 'ChezaDM Verified Active' : 'ChezaDM Verified Pass'}
                        </p>
                        <p className={`text-[11px] truncate ${t.muted}`}>
                          {monetization?.isVerified
                            ? 'All 8 video themes & 7-day room boosts included'
                            : `KES ${MONETIZATION_PRICING.VERIFIED_BADGE_KES} / ${MONETIZATION_PRICING.VERIFIED_BADGE_DAYS}d · Unlock themes & boosts`}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setShowMonetization(true);
                      }}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold shrink-0 ${
                        monetization?.isVerified
                          ? `border ${t.border} ${t.card} ${t.text}`
                          : 'bg-amber-500 text-slate-950 font-bold'
                      }`}
                    >
                      {monetization?.platformRevenue
                        ? 'Pass & Profit'
                        : monetization?.isVerified
                          ? 'Manage'
                          : `Get Verified`}
                    </button>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className={`text-xs font-bold uppercase tracking-wider ${t.muted}`}>
                        Recent Transactions
                      </h3>
                      <span className={`text-[11px] tabular-nums ${t.muted}`}>
                        {walletTransactions.length} {walletTransactions.length === 1 ? 'entry' : 'entries'}
                      </span>
                    </div>

                    {walletLoading && walletTransactions.length === 0 ? (
                      <div className="py-10 flex justify-center">
                        <Loader2 className={`w-5 h-5 animate-spin ${t.muted}`} />
                      </div>
                    ) : walletTransactions.length === 0 ? (
                      <div className={`p-6 rounded-2xl border ${t.border} ${t.surface} text-center space-y-1.5`}>
                        <Coins className={`w-7 h-7 mx-auto opacity-50 ${t.muted}`} />
                        <p className="text-xs font-semibold">No wallet activity yet</p>
                        <p className={`text-[11px] ${t.muted}`}>
                          Tips you receive from friends or top-ups via Paystack appear here automatically.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {walletTransactions.map((tx) => {
                          const isCredit = tx.direction === 'CREDIT';
                          return (
                            <div
                              key={tx.id}
                              className={`p-3 rounded-2xl border ${t.border} ${t.surface} flex items-center justify-between gap-3`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div
                                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                    isCredit
                                      ? 'bg-emerald-500/15 text-emerald-500'
                                      : 'bg-slate-500/15 text-slate-400'
                                  }`}
                                >
                                  {isCredit ? (
                                    <ArrowDownLeft className="w-4 h-4" />
                                  ) : (
                                    <ArrowUpRight className="w-4 h-4" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold truncate">{getTxTitle(tx)}</p>
                                  <p className={`text-[11px] truncate ${t.muted} tabular-nums`}>
                                    {tx.source === 'PAYSTACK' ? 'Paystack' : 'Wallet'} ·{' '}
                                    {formatTxTimestamp(tx.createdAt)}
                                    {tx.status !== 'COMPLETED' ? ` · ${tx.status.toLowerCase()}` : ''}
                                  </p>
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <p
                                  className={`text-xs font-bold tabular-nums ${
                                    isCredit ? 'text-emerald-500' : t.text
                                  }`}
                                >
                                  {isCredit ? '+' : '-'}KES {tx.amountKes.toLocaleString()}
                                </p>
                                <p className={`text-[10px] tabular-nums ${t.muted}`}>
                                  Bal KES {tx.balanceAfterKes.toLocaleString()}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}

              {activeTab === 'topup' && (
                <div className="space-y-4">
                  {topupVerifiedMessage && (
                    <div className="p-3.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-emerald-500">Top-up credited</p>
                        <p className="text-xs mt-0.5">{topupVerifiedMessage}</p>
                      </div>
                    </div>
                  )}

                  {topupSession ? (
                    <div className="space-y-3">
                      {topupSession.configured && topupSession.mode === 'STK_PUSH' ? (
                        <>
                          <div className={`p-4 rounded-2xl border ${t.border} ${t.surface} space-y-2`}>
                            <div className="flex items-center gap-2 text-emerald-500 text-xs font-bold">
                              <Smartphone className="w-4 h-4" />
                              <span>M-Pesa STK Push sent</span>
                            </div>
                            <p className={`text-xs leading-relaxed ${t.text}`}>
                              {topupSession.displayText ||
                                `Check ${topupSession.phone || 'your phone'} and enter your M-Pesa PIN to top up KES ${topupSession.amountKes.toLocaleString()}.`}
                            </p>
                            <p className={`text-[11px] leading-relaxed ${t.muted}`}>
                              Note: The M-Pesa prompt on your phone shows <strong className={t.text}>Paystack</strong> as our payment processor for <strong className={t.text}>ChezaDM</strong>.
                            </p>
                            <div className="flex items-center justify-between gap-2 pt-1">
                              {topupSession.phone && (
                                <span className={`text-[11px] font-semibold ${t.muted}`}>
                                  Phone: {topupSession.phone}
                                </span>
                              )}
                              {topupSession.reference && (
                                <span className={`text-[11px] font-mono ${t.muted}`}>
                                  Ref: {topupSession.reference}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-emerald-500 pt-1">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Listening automatically for M-Pesa PIN confirmation…</span>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={topupVerifying}
                            onClick={() => void handleVerifyTopup(false)}
                            className="w-full min-h-[46px] rounded-xl text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
                            style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                          >
                            {topupVerifying ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-4 h-4" />
                            )}
                            <span>{topupVerifying ? 'Checking M-Pesa…' : "I've Entered PIN · Verify Now"}</span>
                          </button>
                        </>
                      ) : topupSession.configured &&
                        topupSession.authorizationUrl &&
                        isPaystackCheckoutUrl(topupSession.authorizationUrl) ? (
                        <>
                          <div className={`p-3.5 rounded-2xl border ${t.border} ${t.surface} space-y-1`}>
                            <div className="flex items-center gap-2 text-emerald-500 text-xs font-bold">
                              <ShieldCheck className="w-4 h-4" />
                              <span>Paystack checkout ready</span>
                            </div>
                            <p className={`text-xs ${t.muted}`}>
                              Top up KES {topupSession.amountKes.toLocaleString()} with M-Pesa or Card.
                            </p>
                            {topupSession.reference && (
                              <p className={`text-[11px] font-mono ${t.muted}`}>
                                Ref: {topupSession.reference}
                              </p>
                            )}
                          </div>

                          <a
                            href={topupSession.authorizationUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => {
                              triggerHaptic('success');
                              setTopupOpenedLink(true);
                            }}
                            className="w-full min-h-[48px] rounded-xl text-white font-semibold text-xs flex items-center justify-center gap-2"
                            style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                          >
                            <span>Pay KES {topupSession.amountKes.toLocaleString()} on Paystack</span>
                            <ExternalLink className="w-4 h-4" />
                          </a>

                          <button
                            type="button"
                            disabled={topupVerifying}
                            onClick={() => void handleVerifyTopup(false)}
                            className={`w-full min-h-[44px] rounded-xl border ${t.border} ${t.surface} text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60`}
                          >
                            {topupVerifying ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                            )}
                            <span>{topupVerifying ? 'Verifying payment...' : "I've Completed Payment · Verify"}</span>
                          </button>
                        </>
                      ) : (
                        <div className={`p-3.5 rounded-2xl border ${t.border} ${t.surface} space-y-1`}>
                          <p className="text-xs font-bold">Paystack not configured yet</p>
                          <p className={`text-xs ${t.muted}`}>
                            {topupSession.message ||
                              'Add PAYSTACK_SECRET_KEY in your server environment to enable live M-Pesa STK Push.'}
                          </p>
                        </div>
                      )}

                      {topupError && <p className="text-xs text-rose-500">{topupError}</p>}

                      <button
                        type="button"
                        onClick={() => {
                          setTopupSession(null);
                          setTopupOpenedLink(false);
                          setTopupError('');
                        }}
                        className={`w-full min-h-[40px] rounded-xl text-xs font-semibold ${t.muted}`}
                      >
                        Change number or amount
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleStartTopup} className="space-y-4">
                      <div>
                        <p className={`text-xs font-medium mb-2 ${t.muted}`}>Quick top-up amounts (KES)</p>
                        <div className="grid grid-cols-5 gap-1.5">
                          {TOPUP_PRESETS.map((preset) => {
                            const selected = Number(topupAmount) === preset;
                            return (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => {
                                  triggerHaptic('light');
                                  setTopupAmount(String(preset));
                                }}
                                className={`min-h-[44px] rounded-xl text-xs font-bold border tabular-nums transition-colors ${
                                  selected ? 'text-white border-transparent' : `${t.surface} ${t.border} ${t.text}`
                                }`}
                                style={selected ? { backgroundColor: 'var(--cheza-accent, #007BFF)' } : undefined}
                              >
                                {preset}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <label htmlFor="wallet-topup-amount" className={`block text-xs font-medium mb-1 ${t.muted}`}>
                          Amount (KES)
                        </label>
                        <input
                          id="wallet-topup-amount"
                          type="number"
                          min={10}
                          max={100000}
                          value={topupAmount}
                          onChange={(e) => setTopupAmount(e.target.value)}
                          className={`w-full min-h-[44px] px-3.5 rounded-xl border text-sm font-semibold tabular-nums outline-none ${t.surface} ${t.border} ${t.text}`}
                        />
                      </div>

                      <div>
                        <label htmlFor="wallet-topup-phone" className={`block text-xs font-medium mb-1 ${t.muted}`}>
                          M-Pesa Phone Number (STK Push)
                        </label>
                        <input
                          id="wallet-topup-phone"
                          type="tel"
                          inputMode="tel"
                          value={topupPhone}
                          onChange={(e) => setTopupPhone(e.target.value)}
                          placeholder="0712 345 678 or +2547..."
                          className={`w-full min-h-[44px] px-3.5 rounded-xl border text-sm font-semibold outline-none ${t.surface} ${t.border} ${t.text}`}
                        />
                        <p className={`mt-1 text-[11px] ${t.muted}`}>
                          Your M-Pesa PIN prompt may display <strong className={t.text}>Paystack</strong> for this ChezaDM top-up.
                        </p>
                      </div>

                      {topupError && <p className="text-xs text-rose-500">{topupError}</p>}

                      <button
                        type="submit"
                        disabled={topupBusy}
                        className="w-full min-h-[48px] rounded-xl text-white font-semibold text-xs flex items-center justify-center gap-2 disabled:opacity-60"
                        style={{ backgroundColor: '#10B981' }}
                      >
                        {topupBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Smartphone className="w-4 h-4" />
                        )}
                        <span>
                          Send M-Pesa STK Push (KES{' '}
                          {Number(topupAmount) > 0 ? Math.round(Number(topupAmount)).toLocaleString() : '0'})
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={topupBusy}
                        onClick={() => void startTopup('CHECKOUT')}
                        className={`w-full min-h-[38px] rounded-xl text-[11px] font-semibold border ${t.border} ${t.muted} hover:opacity-80 disabled:opacity-50`}
                      >
                        Or pay with Card / Paystack Checkout link
                      </button>
                    </form>
                  )}
                </div>
              )}

              {activeTab === 'withdraw' && (
                <div className="space-y-5">
                  {/* Withdraw Amount Form */}
                  <form
                    onSubmit={handleWithdraw}
                    className={`p-4 rounded-2xl border ${t.border} ${t.surface} space-y-3`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider">Withdraw to Payout Account</h3>
                      <span className={`text-[11px] tabular-nums ${t.muted}`}>Min KES 50</span>
                    </div>

                    {payoutConfigured ? (
                      <p className={`text-xs ${t.muted}`}>
                        Destination:{' '}
                        <span className={`font-semibold ${t.text}`}>
                          {wallet?.payoutSettings.method === 'MPESA' ? 'M-Pesa' : 'Bank'} ·{' '}
                          {wallet?.payoutSettings.accountNumber} ({wallet?.payoutSettings.accountName})
                        </span>
                      </p>
                    ) : (
                      <p className="text-xs text-amber-500 font-medium">
                        Save your M-Pesa number or bank account below before withdrawing.
                      </p>
                    )}

                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={50}
                        max={Math.max(50, balanceKes)}
                        placeholder="Amount in KES"
                        value={withdrawAmount}
                        onChange={(e) => setWithdrawAmount(e.target.value)}
                        className={`flex-1 min-h-[44px] px-3.5 rounded-xl border text-sm font-semibold tabular-nums outline-none ${t.card} ${t.border} ${t.text}`}
                      />
                      <button
                        type="button"
                        disabled={balanceKes < 50}
                        onClick={() => setWithdrawAmount(String(balanceKes))}
                        className={`min-h-[44px] px-3.5 rounded-xl border ${t.border} ${t.card} text-xs font-semibold disabled:opacity-40`}
                      >
                        Max
                      </button>
                    </div>

                    {withdrawFeedback && (
                      <p
                        className={`text-xs font-medium ${
                          withdrawFeedback.kind === 'ok' ? 'text-emerald-500' : 'text-rose-500'
                        }`}
                      >
                        {withdrawFeedback.text}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={withdrawing || !payoutConfigured || balanceKes < 50}
                      className="w-full min-h-[44px] rounded-xl text-white font-semibold text-xs flex items-center justify-center gap-2 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                    >
                      {withdrawing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                      <span>{withdrawing ? 'Sending transfer...' : 'Withdraw Funds'}</span>
                    </button>
                  </form>

                  {/* Payout Destination Form */}
                  <form
                    onSubmit={handleSavePayout}
                    className={`p-4 rounded-2xl border ${t.border} ${t.surface} space-y-3`}
                  >
                    <h3 className="text-xs font-bold uppercase tracking-wider">Payout Destination</h3>

                    <div className={`grid grid-cols-2 gap-1 p-1 rounded-xl border ${t.border} ${t.card}`}>
                      <button
                        type="button"
                        onClick={() => setPayoutMethod('MPESA')}
                        className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
                          payoutMethod === 'MPESA' ? 'text-white shadow-sm' : t.muted
                        }`}
                        style={
                          payoutMethod === 'MPESA'
                            ? { backgroundColor: 'var(--cheza-accent, #007BFF)' }
                            : undefined
                        }
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        <span>M-Pesa</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPayoutMethod('BANK')}
                        className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
                          payoutMethod === 'BANK' ? 'text-white shadow-sm' : t.muted
                        }`}
                        style={
                          payoutMethod === 'BANK'
                            ? { backgroundColor: 'var(--cheza-accent, #007BFF)' }
                            : undefined
                        }
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        <span>Kenyan Bank</span>
                      </button>
                    </div>

                    {payoutMethod === 'BANK' && (
                      <div>
                        <label htmlFor="payout-bank" className={`block text-[11px] font-medium mb-1 ${t.muted}`}>
                          Bank
                        </label>
                        {banksLoading ? (
                          <div className={`min-h-[44px] px-3 rounded-xl border ${t.border} ${t.card} flex items-center gap-2 text-xs ${t.muted}`}>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Loading Kenyan banks...</span>
                          </div>
                        ) : (
                          <select
                            id="payout-bank"
                            value={payoutBankCode}
                            onChange={(e) => setPayoutBankCode(e.target.value)}
                            className={`w-full min-h-[44px] px-3 rounded-xl border text-xs font-medium outline-none ${t.card} ${t.border} ${t.text}`}
                          >
                            {bankOptions.map((bank) => (
                              <option key={bank.code} value={bank.code}>
                                {bank.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}

                    <div>
                      <label htmlFor="payout-account-number" className={`block text-[11px] font-medium mb-1 ${t.muted}`}>
                        {payoutMethod === 'MPESA' ? 'M-Pesa Phone Number' : 'Bank Account Number'}
                      </label>
                      <input
                        id="payout-account-number"
                        type="text"
                        placeholder={payoutMethod === 'MPESA' ? '0712345678 or 254712345678' : 'Account number'}
                        value={payoutAccountNumber}
                        onChange={(e) => setPayoutAccountNumber(e.target.value)}
                        className={`w-full min-h-[44px] px-3.5 rounded-xl border text-xs font-medium tabular-nums outline-none ${t.card} ${t.border} ${t.text}`}
                      />
                    </div>

                    <div>
                      <label htmlFor="payout-account-name" className={`block text-[11px] font-medium mb-1 ${t.muted}`}>
                        Registered Account Name
                      </label>
                      <input
                        id="payout-account-name"
                        type="text"
                        placeholder="Full legal or M-Pesa registered name"
                        value={payoutAccountName}
                        onChange={(e) => setPayoutAccountName(e.target.value)}
                        className={`w-full min-h-[44px] px-3.5 rounded-xl border text-xs font-medium outline-none ${t.card} ${t.border} ${t.text}`}
                      />
                    </div>

                    {payoutFeedback && (
                      <p
                        className={`text-xs font-medium ${
                          payoutFeedback.kind === 'ok' ? 'text-emerald-500' : 'text-rose-500'
                        }`}
                      >
                        {payoutFeedback.text}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={savingPayout}
                      className={`w-full min-h-[44px] rounded-xl border ${t.border} ${t.card} text-xs font-semibold flex items-center justify-center gap-2 hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50`}
                    >
                      {savingPayout && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{savingPayout ? 'Saving payout destination...' : 'Save Payout Details'}</span>
                    </button>
                  </form>
                </div>
              )}
            </div>
          </>
        )}
      </motion.div>

      <MonetizationModal
        isOpen={showMonetization}
        onClose={() => setShowMonetization(false)}
      />
    </motion.div>
  );
};
