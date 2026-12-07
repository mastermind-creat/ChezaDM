import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Coins, ExternalLink, Loader2, ShieldCheck, X } from 'lucide-react';
import { THEMES } from '../constants';
import { ThemeType } from '../types';
import { triggerHaptic } from '../utils/haptics';
import { isPaystackCheckoutUrl } from '../utils/safeUrl';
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
  onInitializeTip: (
    recipientId: string,
    amountKes: number,
    note?: string
  ) => Promise<{
    configured: boolean;
    authorizationUrl?: string;
    reference?: string;
    amountKes: number;
    recipientName: string;
    message?: string;
  }>;
  onClose: () => void;
}

const PRESET_AMOUNTS = [50, 100, 250, 500];

export const TipModal: React.FC<TipModalProps> = ({
  target,
  theme,
  onInitializeTip,
  onClose,
}) => {
  const t = THEMES[theme] || THEMES.dark;
  const [amount, setAmount] = useState<string>('100');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    configured: boolean;
    authorizationUrl?: string;
    reference?: string;
    amountKes: number;
    recipientName: string;
    message?: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Math.round(Number(amount));
    if (!Number.isFinite(numeric) || numeric < 10) {
      setError('Enter an amount of at least KES 10.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await onInitializeTip(target.id, numeric, note.trim() || undefined);
      triggerHaptic('success');
      setResult(data);
    } catch (err: any) {
      triggerHaptic('warning');
      setError(err?.message || 'Unable to start Paystack tip');
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <motion.div
        initial={{ y: 40, opacity: 0, scale: 0.96 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 40, opacity: 0, scale: 0.96 }}
        transition={{ type: 'spring', stiffness: 360, damping: 28 }}
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border shadow-2xl p-5 ${t.card} ${t.border} ${t.text}`}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <AvatarWithRings
              name={target.name}
              avatarUrl={target.avatarUrl}
              size="sm"
              theme={theme}
              isDirect
              showExpiryRing={false}
            />
            <div>
              <h3 className="text-base font-bold leading-tight">Tip {target.name}</h3>
              <p className={`text-xs ${t.muted}`}>
                {target.username ? `@${target.username} · ` : ''}Powered by Paystack (KES)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tip modal"
            className={`w-9 h-9 rounded-xl flex items-center justify-center ${t.muted}`}
          >
            <X size={18} />
          </button>
        </div>

        {result ? (
          <div className="space-y-4">
            {result.configured && result.authorizationUrl && isPaystackCheckoutUrl(result.authorizationUrl) ? (
              <>
                <div className={`p-3.5 rounded-xl border ${t.card} ${t.border} space-y-1`}>
                  <div className="flex items-center gap-2 text-emerald-500 font-semibold text-sm">
                    <ShieldCheck size={16} />
                    <span>Paystack checkout ready</span>
                  </div>
                  <p className={`text-xs ${t.muted}`}>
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
                  onClick={() => triggerHaptic('success')}
                  className="w-full h-12 rounded-xl text-white font-semibold text-sm flex items-center justify-center gap-2 transition-opacity"
                  style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                >
                  <span>Complete KES {result.amountKes.toLocaleString()} on Paystack</span>
                  <ExternalLink size={15} />
                </a>
              </>
            ) : result.configured && result.authorizationUrl ? (
              <div className={`p-3.5 rounded-xl border border-rose-500/30 bg-rose-500/10 space-y-1.5`}>
                <p className="text-sm font-semibold text-rose-500">Blocked unexpected checkout link</p>
                <p className={`text-xs leading-relaxed ${t.muted}`}>
                  The payment URL returned did not match a verified Paystack checkout domain.
                </p>
              </div>
            ) : (
              <div className={`p-3.5 rounded-xl border ${t.card} ${t.border} space-y-1.5`}>
                <p className="text-sm font-semibold">Paystack keys not configured yet</p>
                <p className={`text-xs leading-relaxed ${t.muted}`}>
                  {result.message ||
                    'Add PAYSTACK_SECRET_KEY in your server environment to enable live KES checkout.'}
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className={`w-full h-11 rounded-xl font-semibold text-sm border ${t.border} ${t.card}`}
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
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
                    className={`h-11 rounded-xl text-xs font-bold border transition-all tabular-nums ${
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
                className={`w-full h-11 px-3.5 rounded-xl border text-sm font-semibold tabular-nums outline-none ${t.card} ${t.border} ${t.text}`}
              />
            </div>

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
                className={`w-full h-11 px-3.5 rounded-xl border text-sm outline-none ${t.card} ${t.border} ${t.text}`}
              />
            </div>

            {error && <p className="text-xs text-rose-500">{error}</p>}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 rounded-xl text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60 active:scale-[0.99] transition-transform"
              style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
            >
              {loading ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Coins size={16} />
              )}
              <span>
                Send KES {Number(amount) > 0 ? Math.round(Number(amount)).toLocaleString() : '0'} Tip
              </span>
            </button>
          </form>
        )}
      </motion.div>
    </motion.div>
  );
};
