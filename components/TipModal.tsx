import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import { THEMES } from '../constants';
import { ThemeType } from '../types';
import { useApp } from '../context/AppContext';
import { triggerHaptic } from '../utils/haptics';
import { isPaystackCheckoutUrl } from '../utils/safeUrl';
import { useBackHandler } from '../utils/backNavigation';
import { AvatarWithRings } from './AvatarWithRings';

export interface TipTarget {
  id: string;
  name: string;
  username?: string;
  avatarUrl?: string;
}

interface TipModalProps {
  target: TipTarget;
  theme: ThemeType;
  roomId?: string;
  onInitializeTip: (
    recipientId: string,
    amountKes: number,
    note?: string,
    roomId?: string,
    options?: { phone?: string; method?: 'STK_PUSH' | 'CHECKOUT' }
  ) => Promise<{
    configured: boolean;
    mode?: 'STK_PUSH' | 'CHECKOUT';
    status?: 'SUCCESS' | 'PENDING';
    authorizationUrl?: string;
    reference?: string;
    amountKes: number;
    recipientName: string;
    phone?: string;
    chargeStatus?: string;
    displayText?: string;
    message?: string;
  }>;
  onClose: () => void;
}

const PRESET_AMOUNTS = [50, 100, 250, 500];

export const TipModal: React.FC<TipModalProps> = ({
  target,
  theme,
  roomId,
  onInitializeTip,
  onClose,
}) => {
  const { currentUser, wallet, sendTipFromWallet, verifyPaystackPayment } = useApp();
  const t = THEMES[theme] || THEMES.dark;
  useBackHandler(true, onClose);

  const [amount, setAmount] = useState<string>('100');
  const [note, setNote] = useState('');
  const [mpesaPhone, setMpesaPhone] = useState(
    wallet?.payoutSettings.method === 'MPESA'
      ? wallet.payoutSettings.accountNumber
      : currentUser?.phone || ''
  );
  const [paymentSource, setPaymentSource] = useState<'paystack' | 'wallet'>('paystack');
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [openedCheckout, setOpenedCheckout] = useState(false);
  const [error, setError] = useState('');
  const [delivered, setDelivered] = useState<{
    amountKes: number;
    recipientName: string;
    reference?: string;
    source: 'PAYSTACK' | 'WALLET';
  } | null>(null);
  const [result, setResult] = useState<{
    configured: boolean;
    mode?: 'STK_PUSH' | 'CHECKOUT';
    status?: 'SUCCESS' | 'PENDING';
    authorizationUrl?: string;
    reference?: string;
    amountKes: number;
    recipientName: string;
    phone?: string;
    chargeStatus?: string;
    displayText?: string;
    message?: string;
  } | null>(null);

  const verifyingRef = useRef(false);
  const walletBalanceKes = wallet?.balanceKes ?? 0;
  const canUseWallet = Boolean(currentUser && !currentUser.isAnonymous && walletBalanceKes > 0);
  const numericAmount = Math.round(Number(amount));
  const walletEnough = Number.isFinite(numericAmount) && numericAmount >= 10 && walletBalanceKes >= numericAmount;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleVerifyPaystack = useCallback(
    async (silentIfPending = false) => {
      const ref = result?.reference;
      if (!ref || verifyingRef.current) return;
      verifyingRef.current = true;
      setVerifying(true);
      setError('');
      try {
        const res = await verifyPaystackPayment(ref);
        if (res.status === 'SUCCESS') {
          triggerHaptic('success');
          setDelivered({
            amountKes: res.amountKes ?? result.amountKes,
            recipientName: res.recipientName || result.recipientName,
            reference: ref,
            source: 'PAYSTACK',
          });
        } else if (res.status === 'FAILED') {
          triggerHaptic('warning');
          setError(res.message || 'Paystack reported that this tip payment failed.');
        } else if (!silentIfPending) {
          setError(
            res.message || 'Payment not confirmed yet. Complete checkout on Paystack, then tap Verify.'
          );
        }
      } catch (err: any) {
        if (!silentIfPending) {
          setError(err?.message || 'Could not verify Paystack payment.');
        }
      } finally {
        verifyingRef.current = false;
        setVerifying(false);
      }
    },
    [result, verifyPaystackPayment]
  );

  useEffect(() => {
    if (!openedCheckout || !result?.reference || delivered) return;
    const onReturn = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      void handleVerifyPaystack(true);
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [openedCheckout, result?.reference, delivered, handleVerifyPaystack]);

  // Auto-poll Paystack verify while waiting for M-Pesa STK Push PIN confirmation
  useEffect(() => {
    if (result?.mode !== 'STK_PUSH' || !result?.reference || delivered) return;
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      if (attempts > 30) {
        window.clearInterval(timer);
        return;
      }
      void handleVerifyPaystack(true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [result?.mode, result?.reference, delivered, handleVerifyPaystack]);

  const startPaystackTip = async (mode: 'STK_PUSH' | 'CHECKOUT') => {
    const numeric = Math.round(Number(amount));
    if (!Number.isFinite(numeric) || numeric < 10) {
      setError('Enter an amount of at least KES 10.');
      return;
    }
    const cleanPhone = mpesaPhone.trim();
    if (mode === 'STK_PUSH' && !cleanPhone) {
      setError('Enter your M-Pesa phone number (e.g. 0712345678) to receive the STK prompt.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const data = await onInitializeTip(
        target.id,
        numeric,
        note.trim() || undefined,
        roomId,
        {
          phone: mode === 'STK_PUSH' ? cleanPhone : undefined,
          method: mode,
        }
      );
      triggerHaptic('success');
      if (data.status === 'SUCCESS') {
        setDelivered({
          amountKes: data.amountKes ?? numeric,
          recipientName: data.recipientName || target.name,
          reference: data.reference,
          source: 'PAYSTACK',
        });
      } else {
        setResult(data);
        setOpenedCheckout(false);
      }
    } catch (err: any) {
      triggerHaptic('warning');
      setError(err?.message || 'Unable to start Paystack tip');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Math.round(Number(amount));
    if (!Number.isFinite(numeric) || numeric < 10) {
      setError('Enter an amount of at least KES 10.');
      return;
    }

    if (paymentSource === 'wallet') {
      if (!canUseWallet || walletBalanceKes < numeric) {
        setError('Insufficient wallet balance for this amount.');
        return;
      }
      setLoading(true);
      setError('');
      try {
        const res = await sendTipFromWallet(
          target.id,
          numeric,
          note.trim() || undefined,
          roomId
        );
        triggerHaptic('success');
        setDelivered({
          amountKes: res.amountKes,
          recipientName: res.recipientName,
          reference: res.reference,
          source: 'WALLET',
        });
      } catch (err: any) {
        triggerHaptic('warning');
        setError(err?.message || 'Unable to send wallet tip');
      } finally {
        setLoading(false);
      }
      return;
    }

    await startPaystackTip('STK_PUSH');
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-[240] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Tip ${target.name}`}
    >
      <motion.div
        initial={{ y: 40, opacity: 0, scale: 0.96 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 40, opacity: 0, scale: 0.96 }}
        transition={{ type: 'spring', stiffness: 360, damping: 28 }}
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border shadow-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] ${t.card} ${t.border} ${t.text}`}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <AvatarWithRings
              name={target.name}
              avatarUrl={target.avatarUrl}
              size="sm"
              theme={theme}
              isDirect
              showExpiryRing={false}
            />
            <div className="min-w-0">
              <h3 className="text-base font-bold leading-tight truncate">Tip {target.name}</h3>
              <p className={`text-xs truncate ${t.muted}`}>
                {target.username ? `@${target.username} · ` : ''}
                {paymentSource === 'wallet' ? 'Instant Wallet Transfer (KES)' : 'M-Pesa STK Push · Paystack (KES)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tip modal"
            className={`min-w-[44px] min-h-[44px] -mr-2 rounded-xl flex items-center justify-center ${t.muted}`}
          >
            <X size={18} />
          </button>
        </div>

        {delivered ? (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 space-y-1.5 text-center">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
              <p className="text-sm font-bold text-emerald-500">Tip Delivered!</p>
              <p className="text-xs font-medium tabular-nums">
                KES {delivered.amountKes.toLocaleString()} credited to {delivered.recipientName}&apos;s wallet via{' '}
                {delivered.source === 'WALLET' ? 'ChezaDM Wallet' : 'M-Pesa / Paystack'}.
              </p>
              {delivered.reference && (
                <p className={`text-[11px] font-mono ${t.muted}`}>Ref: {delivered.reference}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] rounded-xl text-white font-semibold text-sm"
              style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
            >
              Done
            </button>
          </div>
        ) : result ? (
          <div className="space-y-3.5">
            {result.configured && result.mode === 'STK_PUSH' ? (
              <>
                <div className={`p-4 rounded-xl border ${t.surface} ${t.border} space-y-2`}>
                  <div className="flex items-center gap-2 text-emerald-500 font-semibold text-sm">
                    <Smartphone size={16} />
                    <span>M-Pesa STK Push sent</span>
                  </div>
                  <p className={`text-xs leading-relaxed ${t.text} tabular-nums`}>
                    {result.displayText ||
                      `Check ${result.phone || 'your phone'} and enter your M-Pesa PIN to send KES ${result.amountKes.toLocaleString()} to ${result.recipientName}.`}
                  </p>
                  <p className={`text-[11px] leading-relaxed ${t.muted}`}>
                    Note: The M-Pesa prompt on your phone shows <strong className={t.text}>Paystack</strong> as our payment processor for <strong className={t.text}>ChezaDM</strong>.
                  </p>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    {result.phone && (
                      <span className={`text-[11px] font-semibold ${t.muted}`}>Phone: {result.phone}</span>
                    )}
                    {result.reference && (
                      <span className={`text-[11px] font-mono ${t.muted}`}>Ref: {result.reference}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-emerald-500 pt-1">
                    <Loader2 size={14} className="animate-spin" />
                    <span>Listening automatically for M-Pesa PIN confirmation…</span>
                  </div>
                </div>

                {result.reference && (
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={() => void handleVerifyPaystack(false)}
                    className="w-full min-h-[46px] rounded-xl text-white font-semibold text-xs flex items-center justify-center gap-2 disabled:opacity-60"
                    style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                  >
                    {verifying ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={15} />
                    )}
                    <span>{verifying ? 'Checking M-Pesa…' : "I've Entered PIN · Verify Now"}</span>
                  </button>
                )}
              </>
            ) : result.configured && result.authorizationUrl && isPaystackCheckoutUrl(result.authorizationUrl) ? (
              <>
                <div className={`p-3.5 rounded-xl border ${t.surface} ${t.border} space-y-1`}>
                  <div className="flex items-center gap-2 text-emerald-500 font-semibold text-sm">
                    <ShieldCheck size={16} />
                    <span>Paystack checkout ready</span>
                  </div>
                  <p className={`text-xs ${t.muted} tabular-nums`}>
                    Tip of KES {result.amountKes.toLocaleString()} for {result.recipientName}.
                  </p>
                  {result.reference && (
                    <p className={`text-[11px] font-mono ${t.muted}`}>
                      Ref: {result.reference}
                    </p>
                  )}
                </div>
                <a
                  href={result.authorizationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    triggerHaptic('success');
                    setOpenedCheckout(true);
                  }}
                  className="w-full min-h-[48px] rounded-xl text-white font-semibold text-sm flex items-center justify-center gap-2 transition-opacity"
                  style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                >
                  <span>Complete KES {result.amountKes.toLocaleString()} on Paystack</span>
                  <ExternalLink size={15} />
                </a>
                {result.reference && (
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={() => void handleVerifyPaystack(false)}
                    className={`w-full min-h-[44px] rounded-xl border ${t.border} ${t.surface} font-semibold text-xs flex items-center justify-center gap-2 disabled:opacity-60`}
                  >
                    {verifying ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={15} className="text-emerald-500" />
                    )}
                    <span>{verifying ? 'Verifying payment...' : "I've Paid · Verify & Credit"}</span>
                  </button>
                )}
              </>
            ) : result.configured && result.authorizationUrl ? (
              <div className="p-3.5 rounded-xl border border-rose-500/30 bg-rose-500/10 space-y-1.5">
                <p className="text-sm font-semibold text-rose-500">Blocked unexpected checkout link</p>
                <p className={`text-xs leading-relaxed ${t.muted}`}>
                  The payment URL returned did not match a verified Paystack checkout domain.
                </p>
              </div>
            ) : (
              <div className={`p-3.5 rounded-xl border ${t.surface} ${t.border} space-y-1.5`}>
                <p className="text-sm font-semibold">Paystack keys not configured yet</p>
                <p className={`text-xs leading-relaxed ${t.muted}`}>
                  {result.message ||
                    'Add PAYSTACK_SECRET_KEY in your server environment to enable live M-Pesa STK Push.'}
                </p>
              </div>
            )}

            {error && <p className="text-xs text-rose-500">{error}</p>}

            <button
              type="button"
              onClick={() => {
                setResult(null);
                setError('');
              }}
              className={`w-full min-h-[40px] rounded-xl font-semibold text-xs ${t.muted}`}
            >
              Change number or amount
            </button>

            <button
              type="button"
              onClick={onClose}
              className={`w-full min-h-[44px] rounded-xl font-semibold text-sm border ${t.border} ${t.card}`}
            >
              Close
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {canUseWallet && (
              <div className={`grid grid-cols-2 gap-1 p-1 rounded-xl border ${t.border} ${t.surface}`}>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setPaymentSource('paystack');
                    setError('');
                  }}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    paymentSource === 'paystack' ? 'text-white shadow-sm' : t.muted
                  }`}
                  style={
                    paymentSource === 'paystack'
                      ? { backgroundColor: '#10B981' }
                      : undefined
                  }
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>M-Pesa STK</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setPaymentSource('wallet');
                    setError('');
                  }}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors tabular-nums ${
                    paymentSource === 'wallet' ? 'text-white shadow-sm' : t.muted
                  }`}
                  style={
                    paymentSource === 'wallet'
                      ? { backgroundColor: 'var(--cheza-accent, #007BFF)' }
                      : undefined
                  }
                >
                  <Wallet className="w-3.5 h-3.5" />
                  <span>Wallet · KES {walletBalanceKes.toLocaleString()}</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-4 gap-2">
              {PRESET_AMOUNTS.map((preset) => {
                const selected = Number(amount) === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setAmount(String(preset));
                    }}
                    className={`min-h-[44px] rounded-xl text-xs font-bold border transition-all tabular-nums ${
                      selected
                        ? 'text-white border-transparent'
                        : `${t.card} ${t.border} ${t.text}`
                    }`}
                    style={
                      selected ? { backgroundColor: 'var(--cheza-accent, #007BFF)' } : undefined
                    }
                  >
                    KES {preset}
                  </button>
                );
              })}
            </div>

            <div>
              <label className={`block text-xs font-medium mb-1 ${t.muted}`}>
                Amount (KES)
              </label>
              <input
                type="number"
                min={10}
                max={100000}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={`w-full min-h-[44px] px-3.5 rounded-xl border text-sm font-semibold tabular-nums outline-none ${t.card} ${t.border} ${t.text}`}
              />
              {paymentSource === 'wallet' && !walletEnough && Number(amount) >= 10 && (
                <p className="mt-1 text-[11px] text-amber-500">
                  Wallet balance is KES {walletBalanceKes.toLocaleString()}. Switch to M-Pesa STK or lower amount.
                </p>
              )}
            </div>

            {paymentSource === 'paystack' && (
              <div>
                <label className={`block text-xs font-medium mb-1 ${t.muted}`}>
                  Your M-Pesa Phone Number (STK Push)
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  value={mpesaPhone}
                  onChange={(e) => setMpesaPhone(e.target.value)}
                  placeholder="0712 345 678 or +2547..."
                  className={`w-full min-h-[44px] px-3.5 rounded-xl border text-sm font-semibold outline-none ${t.card} ${t.border} ${t.text}`}
                />
                <p className={`mt-1 text-[11px] ${t.muted}`}>
                  Your M-Pesa PIN prompt may display <strong className={t.text}>Paystack</strong> for this ChezaDM tip.
                </p>
              </div>
            )}

            <div>
              <label className={`block text-xs font-medium mb-1 ${t.muted}`}>
                Note (optional)
              </label>
              <input
                type="text"
                maxLength={120}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Coffee, data bundles, or appreciation…"
                className={`w-full min-h-[44px] px-3.5 rounded-xl border text-sm outline-none ${t.card} ${t.border} ${t.text}`}
              />
            </div>

            {error && <p className="text-xs text-rose-500">{error}</p>}

            <button
              type="submit"
              disabled={loading || (paymentSource === 'wallet' && !walletEnough)}
              className="w-full min-h-[48px] rounded-xl text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60 active:scale-[0.99] transition-transform"
              style={{
                backgroundColor:
                  paymentSource === 'wallet' ? 'var(--cheza-accent, #007BFF)' : '#10B981',
              }}
            >
              {loading ? (
                <Loader2 size={16} className="animate-spin" />
              ) : paymentSource === 'wallet' ? (
                <Wallet size={16} />
              ) : (
                <Smartphone size={16} />
              )}
              <span>
                {paymentSource === 'wallet'
                  ? `Send KES ${Number(amount) > 0 ? Math.round(Number(amount)).toLocaleString() : '0'} from Wallet`
                  : `Send KES ${Number(amount) > 0 ? Math.round(Number(amount)).toLocaleString() : '0'} via M-Pesa STK`}
              </span>
            </button>

            {paymentSource === 'paystack' && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void startPaystackTip('CHECKOUT')}
                className={`w-full min-h-[38px] rounded-xl text-[11px] font-semibold border ${t.border} ${t.muted} hover:opacity-80 disabled:opacity-50`}
              >
                Or pay with Card / Paystack Checkout link
              </button>
            )}
          </form>
        )}
      </motion.div>
    </motion.div>
  );
};
