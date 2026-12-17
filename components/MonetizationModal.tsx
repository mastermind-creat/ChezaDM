import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  Clock,
  Crown,
  ExternalLink,
  Film,
  Loader2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { MONETIZATION_PRICING, THEMES } from '../constants';
import { useBackHandler } from '../utils/backNavigation';
import { triggerHaptic } from '../utils/haptics';
import { isPaystackCheckoutUrl } from '../utils/safeUrl';
import { VerifiedBadge } from './VerifiedBadge';

interface MonetizationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenThemes?: () => void;
  initialFocus?: 'verified' | 'profit';
}

function formatExpiryDate(ts?: number): string {
  if (!ts || ts <= 0) return '';
  try {
    return new Date(ts).toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function formatDaysLeft(ts?: number): string {
  if (!ts || ts <= Date.now()) return 'Expired';
  const diffDays = Math.ceil((ts - Date.now()) / (24 * 60 * 60 * 1000));
  return `${diffDays} ${diffDays === 1 ? 'day' : 'days'} left`;
}

export const MonetizationModal: React.FC<MonetizationModalProps> = ({
  isOpen,
  onClose,
  onOpenThemes,
  initialFocus = 'verified',
}) => {
  const {
    currentUser,
    theme,
    wallet,
    monetization,
    refreshMonetization,
    refreshWallet,
    purchaseMonetizationItem,
    verifyPaystackPayment,
  } = useApp();

  const t = THEMES[theme] || THEMES.dark;
  useBackHandler(isOpen, onClose);

  const [phone, setPhone] = useState(
    wallet?.payoutSettings?.method === 'MPESA'
      ? wallet.payoutSettings.accountNumber
      : currentUser?.phone || ''
  );
  const [busyMethod, setBusyMethod] = useState<'WALLET' | 'STK_PUSH' | 'CHECKOUT' | null>(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [pendingSession, setPendingSession] = useState<{
    mode: 'STK_PUSH' | 'CHECKOUT';
    reference: string;
    displayText?: string;
    authorizationUrl?: string;
    amountKes: number;
  } | null>(null);
  const [openedLink, setOpenedLink] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [showProfitPanel, setShowProfitPanel] = useState(initialFocus === 'profit');
  const verifyingRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setSuccessMsg('');
    setPendingSession(null);
    setOpenedLink(false);
    setShowProfitPanel(initialFocus === 'profit');
    if (currentUser && !currentUser.isAnonymous) {
      refreshMonetization().catch(() => {});
      refreshWallet().catch(() => {});
    }
  }, [isOpen, initialFocus, currentUser?.id, currentUser?.isAnonymous, refreshMonetization, refreshWallet]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (phone.trim()) return;
    const fallback =
      wallet?.payoutSettings?.method === 'MPESA'
        ? wallet.payoutSettings.accountNumber
        : currentUser?.phone || '';
    if (fallback) setPhone(fallback);
  }, [wallet?.payoutSettings?.method, wallet?.payoutSettings?.accountNumber, currentUser?.phone, phone]);

  const handleVerifyPending = useCallback(
    async (silentIfPending = false) => {
      const ref = pendingSession?.reference;
      if (!ref || verifyingRef.current) return;
      verifyingRef.current = true;
      setVerifying(true);
      if (!silentIfPending) setError('');
      try {
        const res = await verifyPaystackPayment(ref);
        if (res.status === 'SUCCESS') {
          triggerHaptic('success');
          setSuccessMsg(
            `ChezaDM Verified is now active for ${MONETIZATION_PRICING.VERIFIED_BADGE_DAYS} days!`
          );
          setPendingSession(null);
          setOpenedLink(false);
          await refreshMonetization().catch(() => {});
        } else if (res.status === 'FAILED') {
          triggerHaptic('warning');
          setError(res.message || 'Payment was not completed.');
          setPendingSession(null);
          setOpenedLink(false);
        } else if (!silentIfPending) {
          setError(
            res.message || 'Awaiting confirmation. Enter your M-Pesa PIN or complete checkout, then verify.'
          );
        }
      } catch (err: any) {
        if (!silentIfPending) {
          setError(err?.message || 'Could not verify payment.');
        }
      } finally {
        verifyingRef.current = false;
        setVerifying(false);
      }
    },
    [pendingSession?.reference, verifyPaystackPayment, refreshMonetization]
  );

  useEffect(() => {
    if (!openedLink || !pendingSession?.reference || successMsg) return;
    const check = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      void handleVerifyPending(true);
    };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [openedLink, pendingSession?.reference, successMsg, handleVerifyPending]);

  useEffect(() => {
    if (pendingSession?.mode !== 'STK_PUSH' || !pendingSession?.reference || successMsg) return;
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      if (attempts > 30) {
        window.clearInterval(timer);
        return;
      }
      void handleVerifyPending(true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [pendingSession?.mode, pendingSession?.reference, successMsg, handleVerifyPending]);

  if (!isOpen) return null;

  const isGuest = !currentUser || currentUser.isAnonymous;
  const premiumExpiresAt = Number(monetization?.premiumExpiresAt || currentUser?.premiumExpiresAt || 0);
  const isVerified =
    Boolean(monetization?.isVerified || currentUser?.isVerified) && premiumExpiresAt > Date.now();
  const walletBalanceKes = wallet?.balanceKes ?? 0;
  const verifiedPriceKes = monetization?.verifiedPriceKes ?? MONETIZATION_PRICING.VERIFIED_BADGE_KES;
  const verifiedDays = monetization?.verifiedDurationDays ?? MONETIZATION_PRICING.VERIFIED_BADGE_DAYS;
  const unlockedCount = isVerified ? 8 : Math.min(8, monetization?.unlockedThemeIds?.length ?? 1);
  const platformRevenue = monetization?.platformRevenue;

  const startVerifiedPurchase = async (method: 'WALLET' | 'STK_PUSH' | 'CHECKOUT') => {
    if (busyMethod || isGuest) return;
    if (method === 'STK_PUSH' && !phone.trim()) {
      setError('Enter your M-Pesa phone number (e.g. 0712345678).');
      return;
    }
    setBusyMethod(method);
    setError('');
    setSuccessMsg('');
    try {
      const res = await purchaseMonetizationItem({
        itemType: 'VERIFIED_BADGE',
        itemId: 'verified_30d',
        paymentMethod: method,
        phone: method === 'STK_PUSH' ? phone.trim() : undefined,
      });
      triggerHaptic('success');
      if (res.status === 'COMPLETED') {
        setSuccessMsg(`ChezaDM Verified is active for ${verifiedDays} days!`);
        setPendingSession(null);
        setOpenedLink(false);
      } else if (res.reference) {
        setPendingSession({
          mode: res.paymentMethod === 'CHECKOUT' ? 'CHECKOUT' : 'STK_PUSH',
          reference: res.reference,
          displayText: res.displayText,
          authorizationUrl: res.authorizationUrl,
          amountKes: res.amountKes || verifiedPriceKes,
        });
        setOpenedLink(false);
      }
    } catch (err: any) {
      triggerHaptic('warning');
      setError(err?.message || 'Could not start Verified purchase.');
    } finally {
      setBusyMethod(null);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-[240] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ChezaDM Verified and Perks"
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
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-500 flex items-center justify-center shrink-0">
              <Crown className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="text-base font-bold leading-tight truncate">ChezaDM Verified</h2>
                <VerifiedBadge size="sm" />
              </div>
              <p className={`text-xs truncate ${t.muted}`}>
                KES {verifiedPriceKes} for {verifiedDays} days · All themes &amp; boosts free
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={`min-w-[44px] min-h-[44px] -mr-2 rounded-xl flex items-center justify-center ${t.muted} hover:bg-black/5 dark:hover:bg-white/5`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-5">
          {/* Status Hero */}
          <div
            className={`p-4 rounded-2xl border ${
              isVerified
                ? 'border-sky-500/35 bg-sky-500/10'
                : `${t.border} ${t.surface}`
            } space-y-3`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-bold">
                    {isVerified ? 'Verified Pass Active' : 'Unlock Verified Membership'}
                  </span>
                  {isVerified && <VerifiedBadge size="sm" />}
                </div>
                <p className={`text-xs mt-1 ${t.muted}`}>
                  {isVerified
                    ? `Active until ${formatExpiryDate(premiumExpiresAt)} · ${formatDaysLeft(premiumExpiresAt)}`
                    : `One affordable pass for KES ${verifiedPriceKes} / ${verifiedDays} days.`}
                </p>
              </div>
              <div className="text-right shrink-0">
                <span className="text-lg font-extrabold tabular-nums text-sky-500">
                  KES {verifiedPriceKes}
                </span>
                <p className={`text-[10px] ${t.muted}`}>{verifiedDays} days</p>
              </div>
            </div>

            <div className={`pt-2.5 border-t ${t.border} space-y-2 text-xs`}>
              <div className="flex items-center gap-2.5">
                <VerifiedBadge size="xs" />
                <span>Verified badge beside your name across chats, DMs &amp; profiles</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Film className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                <span>
                  All 8 curated looping video themes free ({unlockedCount}/8 unlocked)
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                <span>
                  All 5 premium animated translucent chat bubbles unlocked free
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <Clock className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Free unlimited 7-day chat expiry boosts (normally KES 15 each)</span>
              </div>
            </div>

            {onOpenThemes && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenThemes();
                }}
                className={`w-full min-h-[40px] px-3.5 rounded-xl border ${t.border} ${t.card} text-xs font-semibold flex items-center justify-center gap-1.5 hover:border-sky-500/50 transition-colors`}
              >
                <Sparkles className="w-3.5 h-3.5 text-sky-500" />
                <span>Browse 8 Video Themes</span>
              </button>
            )}
          </div>

          {successMsg && (
            <div className="p-3.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold text-emerald-500">Payment Confirmed</p>
                <p className="text-xs mt-0.5">{successMsg}</p>
              </div>
            </div>
          )}

          {isGuest ? (
            <div className={`p-4 rounded-2xl border ${t.border} ${t.surface} text-center space-y-2`}>
              <ShieldCheck className="w-6 h-6 text-amber-500 mx-auto" />
              <p className="text-xs font-bold">Save your account first</p>
              <p className={`text-xs ${t.muted}`}>
                Guest sessions cannot purchase Verified passes. Add a username and password in Settings to keep your badge and unlocked themes.
              </p>
            </div>
          ) : pendingSession ? (
            <div className="space-y-3">
              {pendingSession.mode === 'STK_PUSH' ? (
                <div className={`p-4 rounded-2xl border ${t.border} ${t.surface} space-y-2`}>
                  <div className="flex items-center gap-2 text-emerald-500 text-xs font-bold">
                    <Smartphone className="w-4 h-4" />
                    <span>M-Pesa STK Push sent</span>
                  </div>
                  <p className="text-xs leading-relaxed">
                    {pendingSession.displayText ||
                      `Check ${phone} and enter your M-Pesa PIN to activate ChezaDM Verified (KES ${pendingSession.amountKes}).`}
                  </p>
                  <p className={`text-[11px] ${t.muted}`}>
                    Payment goes to <strong className={t.text}>ChezaDM</strong> via Paystack.
                  </p>
                  <div className="flex items-center gap-2 text-[11px] text-emerald-500 pt-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Waiting for PIN confirmation…</span>
                  </div>
                </div>
              ) : (
                pendingSession.authorizationUrl &&
                isPaystackCheckoutUrl(pendingSession.authorizationUrl) && (
                  <a
                    href={pendingSession.authorizationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      triggerHaptic('success');
                      setOpenedLink(true);
                    }}
                    className="w-full min-h-[46px] rounded-xl bg-sky-500 text-white text-xs font-semibold flex items-center justify-center gap-2"
                  >
                    <span>Pay KES {pendingSession.amountKes} on Paystack</span>
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )
              )}

              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleVerifyPending(false)}
                className="w-full min-h-[44px] rounded-xl text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
                style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
              >
                {verifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>{verifying ? 'Verifying…' : "I've Entered PIN · Verify Now"}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPendingSession(null);
                  setOpenedLink(false);
                  setError('');
                }}
                className={`w-full min-h-[38px] text-xs font-semibold ${t.muted}`}
              >
                Change payment option
              </button>
            </div>
          ) : (
            <div className={`p-4 rounded-2xl border ${t.border} ${t.surface} space-y-3`}>
              <p className="text-xs font-bold uppercase tracking-wider">
                {isVerified ? 'Extend Verified (+30 days)' : 'Activate via Wallet or M-Pesa'}
              </p>

              <button
                type="button"
                disabled={Boolean(busyMethod) || walletBalanceKes < verifiedPriceKes}
                onClick={() => void startVerifiedPurchase('WALLET')}
                className="w-full min-h-[44px] px-4 rounded-xl text-white text-xs font-semibold flex items-center justify-between gap-2 disabled:opacity-45"
                style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
              >
                <span className="inline-flex items-center gap-2">
                  {busyMethod === 'WALLET' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Wallet className="w-4 h-4" />
                  )}
                  <span>Pay with Wallet (KES {verifiedPriceKes})</span>
                </span>
                <span className="text-[11px] opacity-90 tabular-nums">
                  Bal: KES {walletBalanceKes.toLocaleString()}
                </span>
              </button>

              <div className={`pt-2 border-t ${t.border} space-y-2.5`}>
                <label htmlFor="verified-mpesa-phone" className={`block text-[11px] font-medium ${t.muted}`}>
                  Or M-Pesa STK Push (ChezaDM via Paystack)
                </label>
                <div className="flex gap-2">
                  <input
                    id="verified-mpesa-phone"
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0712 345 678"
                    className={`flex-1 min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold outline-none ${t.card} ${t.border} ${t.text}`}
                  />
                  <button
                    type="button"
                    disabled={Boolean(busyMethod)}
                    onClick={() => void startVerifiedPurchase('STK_PUSH')}
                    className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-55 shrink-0"
                  >
                    {busyMethod === 'STK_PUSH' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Smartphone className="w-4 h-4" />
                    )}
                    <span>STK Push</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={Boolean(busyMethod)}
                  onClick={() => void startVerifiedPurchase('CHECKOUT')}
                  className={`w-full min-h-[38px] rounded-xl border ${t.border} ${t.card} text-[11px] font-semibold ${t.muted} hover:opacity-85 disabled:opacity-50`}
                >
                  {busyMethod === 'CHECKOUT' ? 'Preparing link…' : 'Pay via Card / Paystack Checkout link'}
                </button>
              </div>
            </div>
          )}

          {error && <p className="text-xs font-medium text-rose-500 text-center">{error}</p>}

          {/* Admin-only ChezaDM Profit Account */}
          {platformRevenue && (
            <div className={`rounded-2xl border ${t.border} ${t.surface} overflow-hidden`}>
              <button
                type="button"
                onClick={() => setShowProfitPanel((v) => !v)}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">ChezaDM Profit Account</p>
                    <p className={`text-[11px] tabular-nums ${t.muted}`}>
                      Total KES {platformRevenue.totalKes.toLocaleString()} · {platformRevenue.totalCount} sales
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-emerald-500 shrink-0">
                  {showProfitPanel ? 'Hide' : 'View'}
                </span>
              </button>

              {showProfitPanel && (
                <div className={`px-4 pb-4 pt-3 border-t ${t.border} space-y-3`}>
                  <div className="grid grid-cols-3 gap-2">
                    <div className={`p-2.5 rounded-xl border ${t.border} ${t.card}`}>
                      <p className={`text-[10px] ${t.muted}`}>Total Profit</p>
                      <p className="text-sm font-extrabold text-emerald-500 tabular-nums mt-0.5">
                        KES {platformRevenue.totalKes.toLocaleString()}
                      </p>
                    </div>
                    <div className={`p-2.5 rounded-xl border ${t.border} ${t.card}`}>
                      <p className={`text-[10px] ${t.muted}`}>Verified</p>
                      <p className="text-sm font-extrabold tabular-nums mt-0.5">
                        KES {platformRevenue.verifiedKes.toLocaleString()}
                      </p>
                    </div>
                    <div className={`p-2.5 rounded-xl border ${t.border} ${t.card}`}>
                      <p className={`text-[10px] ${t.muted}`}>Sales</p>
                      <p className="text-sm font-extrabold tabular-nums mt-0.5">
                        {platformRevenue.totalCount}
                      </p>
                    </div>
                  </div>

                  <p className={`text-[11px] tabular-nums ${t.muted}`}>
                    Verified KES {platformRevenue.verifiedKes.toLocaleString()} · Themes KES{' '}
                    {platformRevenue.themesKes.toLocaleString()} · Bubbles KES{' '}
                    {(platformRevenue.bubblesKes ?? 0).toLocaleString()} · Boosts KES{' '}
                    {platformRevenue.boostsKes.toLocaleString()}
                  </p>

                  {platformRevenue.recentEntries.length > 0 && (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {platformRevenue.recentEntries.map((entry) => (
                        <div
                          key={entry.id}
                          className={`px-3 py-2 rounded-xl border ${t.border} ${t.card} flex items-center justify-between gap-2`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold truncate">{entry.description}</p>
                            <p className={`text-[10px] truncate ${t.muted} tabular-nums`}>
                              {entry.source} · {entry.reference}
                            </p>
                          </div>
                          <span className="text-xs font-bold text-emerald-500 tabular-nums shrink-0">
                            +KES {entry.amountKes.toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
