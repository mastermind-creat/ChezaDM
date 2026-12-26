import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  CheckCircle2,
  Crown,
  ExternalLink,
  Loader2,
  Lock,
  Smartphone,
  Wallet,
} from 'lucide-react';
import {
  BUBBLE_STYLES,
  CuratedBubbleStyle,
  DEFAULT_BUBBLE_STYLE_ID,
  THEMES,
  extractChatBgMedia,
  findBubbleStyleById,
  getChatBgStyle,
  withAlpha,
} from '../constants';
import { useApp } from '../context/AppContext';
import { useBackHandler } from '../utils/backNavigation';
import { triggerHaptic } from '../utils/haptics';
import { isPaystackCheckoutUrl } from '../utils/safeUrl';
import { MonetizationModal } from './MonetizationModal';
import { useCatalogThemes } from '../hooks/useCatalogThemes';
import { TokenStyledBubble } from './ThemeBubbleRenderer';
import { BubbleFrameDecoration } from './BubbleFrameDecoration';

interface BubbleStyleModalProps {
  isOpen: boolean;
  onClose: () => void;
  accentHex?: string;
}

type BubbleFilter = 'all' | 'free' | 'exclusive' | 'playful' | 'seasonal';

const FILTER_OPTIONS: { id: BubbleFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'free', label: 'Free' },
  { id: 'exclusive', label: 'Exclusive' },
  { id: 'playful', label: 'Playful' },
  { id: 'seasonal', label: 'Seasonal' },
];

export const BubbleStyleModal: React.FC<BubbleStyleModalProps> = ({
  isOpen,
  onClose,
  accentHex = '#007BFF',
}) => {
  const {
    currentUser,
    theme,
    chatBg,
    wallet,
    monetization,
    updateUser,
    refreshMonetization,
    purchaseMonetizationItem,
    verifyPaystackPayment,
  } = useApp();

  const t = THEMES[theme] || THEMES.dark;
  useBackHandler(isOpen, onClose);
  const {
    themes: catalogThemes,
    ownedThemeIds: catalogOwnedIds,
    selectedThemeId: catalogSelectedThemeId,
    selectTheme: selectCatalogTheme,
  } = useCatalogThemes(currentUser?.id);

  const equippedId = currentUser?.bubbleStyle || DEFAULT_BUBBLE_STYLE_ID;
  const [selectedId, setSelectedId] = useState<string>(equippedId);
  const [filter, setFilter] = useState<BubbleFilter>('all');
  const [phone, setPhone] = useState(
    wallet?.payoutSettings?.method === 'MPESA'
      ? wallet.payoutSettings.accountNumber
      : currentUser?.phone || ''
  );
  const [busyMethod, setBusyMethod] = useState<'EQUIP' | 'WALLET' | 'STK_PUSH' | 'CHECKOUT' | null>(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [pendingSession, setPendingSession] = useState<{
    mode: 'STK_PUSH' | 'CHECKOUT';
    reference: string;
    bubbleId: string;
    displayText?: string;
    authorizationUrl?: string;
    amountKes: number;
  } | null>(null);
  const [openedLink, setOpenedLink] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [showVerifiedModal, setShowVerifiedModal] = useState(false);
  const verifyingRef = useRef(false);
  const unlockRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedId(currentUser?.bubbleStyle || DEFAULT_BUBBLE_STYLE_ID);
    setFilter('all');
    setError('');
    setSuccessMsg('');
    setPendingSession(null);
    setOpenedLink(false);
    if (currentUser && !currentUser.isAnonymous) {
      refreshMonetization().catch(() => {});
    }
  }, [isOpen, currentUser?.id, currentUser?.isAnonymous, currentUser?.bubbleStyle, refreshMonetization]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showVerifiedModal) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, showVerifiedModal]);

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
          const unlockedStyle = findBubbleStyleById(pendingSession?.bubbleId);
          setSuccessMsg(`${unlockedStyle?.title || 'Bubble style'} unlocked and equipped!`);
          setPendingSession(null);
          setOpenedLink(false);
          await refreshMonetization().catch(() => {});
        } else if (res.status === 'FAILED') {
          triggerHaptic('warning');
          setError(res.message || 'Payment did not complete.');
          setPendingSession(null);
          setOpenedLink(false);
        } else if (!silentIfPending) {
          setError(
            res.message || 'Awaiting confirmation. Enter your M-Pesa PIN or finish checkout, then tap Verify.'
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
    [pendingSession?.reference, pendingSession?.bubbleId, verifyPaystackPayment, refreshMonetization]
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

  const filteredStyles = useMemo(() => {
    if (filter === 'all') return BUBBLE_STYLES;
    if (filter === 'free') return BUBBLE_STYLES.filter((b) => b.isFree);
    if (filter === 'exclusive') return BUBBLE_STYLES.filter((b) => !b.isFree);
    return BUBBLE_STYLES.filter((b) => b.category === filter);
  }, [filter]);

  if (!isOpen) return null;

  const isGuest = !currentUser || currentUser.isAnonymous;
  const isVerified =
    Boolean(monetization?.isVerified || currentUser?.isVerified) &&
    Number(monetization?.premiumExpiresAt || currentUser?.premiumExpiresAt || 0) > Date.now();
  const unlockedSet = new Set<string>(
    monetization?.unlockedBubbleIds || [DEFAULT_BUBBLE_STYLE_ID]
  );
  const isBubbleUnlocked = (b: CuratedBubbleStyle) =>
    b.isFree || isVerified || unlockedSet.has(b.id);

  const selectedStyle = findBubbleStyleById(selectedId) || BUBBLE_STYLES[0];
  const selectedUnlocked = isBubbleUnlocked(selectedStyle);
  const isAlreadyEquipped = equippedId === selectedStyle.id;
  const canSave = selectedUnlocked && !isAlreadyEquipped && !busyMethod;
  const walletBalanceKes = wallet?.balanceKes ?? 0;

  const bgMedia = extractChatBgMedia(chatBg);
  const bgStyle = getChatBgStyle(chatBg);

  const handleEquip = async (style: CuratedBubbleStyle, closeAfter = false) => {
    if (busyMethod) return;
    setBusyMethod('EQUIP');
    setError('');
    setSuccessMsg('');
    try {
      await updateUser({ bubbleStyle: style.id });
      triggerHaptic('success');
      if (closeAfter) {
        onClose();
      } else {
        setSuccessMsg(`"${style.title}" is now active on your chats.`);
      }
    } catch (err: any) {
      triggerHaptic('warning');
      setError(err?.message || 'Could not apply chat bubble style.');
    } finally {
      setBusyMethod(null);
    }
  };

  const handleUnlockAndEquip = async (method: 'WALLET' | 'STK_PUSH' | 'CHECKOUT') => {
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
        itemType: 'BUBBLE_STYLE',
        itemId: selectedStyle.id,
        paymentMethod: method,
        phone: method === 'STK_PUSH' ? phone.trim() : undefined,
      });
      triggerHaptic('success');
      if (res.status === 'COMPLETED') {
        setPendingSession(null);
        setOpenedLink(false);
        setSuccessMsg(`"${selectedStyle.title}" unlocked & equipped!`);
      } else if (res.reference) {
        setPendingSession({
          mode: res.paymentMethod === 'CHECKOUT' ? 'CHECKOUT' : 'STK_PUSH',
          reference: res.reference,
          bubbleId: selectedStyle.id,
          displayText: res.displayText,
          authorizationUrl: res.authorizationUrl,
          amountKes: res.amountKes || selectedStyle.priceKes,
        });
        setOpenedLink(false);
      }
    } catch (err: any) {
      triggerHaptic('warning');
      setError(err?.message || 'Could not start purchase.');
    } finally {
      setBusyMethod(null);
    }
  };

  const getPreviewBubbleCss = (style: CuratedBubbleStyle): React.CSSProperties => {
    if (style.animationKind === 'glass') {
      return {
        backgroundColor: accentHex,
        color: '#ffffff',
        border: '1px solid rgba(255,255,255,0.22)',
        borderRadius: 20,
      };
    }
    if (style.isIllustrated) {
      return {
        background: `linear-gradient(180deg, ${style.bgRgba}, ${style.secondaryBgRgba})`,
        border: `${style.borderWidth ?? 1.5}px ${style.borderStyle ?? 'solid'} ${style.borderRgba}`,
        borderRadius: style.borderRadiusPx ?? 16,
        color: style.textColor,
        paddingLeft: 14 + (style.padLeftPx ?? 0),
        paddingRight: 14 + (style.padRightPx ?? 0),
        paddingTop: 10 + (style.padTopPx ?? 0),
        paddingBottom: 10 + (style.padBottomPx ?? 0),
      };
    }
    return {
      background: `linear-gradient(135deg, ${style.bgRgba}, ${style.secondaryBgRgba})`,
      border: `1px solid ${style.borderRgba}`,
      borderRadius: 20,
      color: style.textColor,
      '--cheza-sheen-color': style.shimmerHex,
    } as React.CSSProperties;
  };

  const isGlassAnim =
    selectedStyle.animationKind !== 'glass' && selectedStyle.animationKind !== 'illustrated';

  return (
    <>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 z-[230] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Select bubble style"
      >
        <motion.div
          initial={{ y: 36, opacity: 0, scale: 0.98 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: 36, opacity: 0, scale: 0.98 }}
          transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          onClick={(e) => e.stopPropagation()}
          className={`w-full sm:max-w-xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden ${t.card} ${t.border} ${t.text}`}
        >
          {/* Cancel | Select bubble style | Save */}
          <div className={`px-4 py-3 border-b ${t.border} flex items-center justify-between gap-2 shrink-0`}>
            <button
              type="button"
              onClick={onClose}
              className={`min-h-[40px] px-2.5 text-sm font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 hover:bg-black/5 dark:hover:bg-white/5 ${t.text}`}
            >
              Cancel
            </button>
            <h2 className="text-base font-bold leading-tight truncate">
              Select bubble style
            </h2>
            <button
              type="button"
              disabled={!canSave}
              onClick={() => void handleEquip(selectedStyle, true)}
              className="min-h-[40px] px-2.5 text-sm font-bold rounded-xl transition-opacity whitespace-nowrap shrink-0 disabled:opacity-35"
              style={{ color: accentHex }}
            >
              {busyMethod === 'EQUIP' ? 'Saving…' : 'Save'}
            </button>
          </div>

          {/* Live preview stage (mirrors real conversation view) */}
          <div
            className="relative shrink-0 px-5 pt-5 pb-4 flex flex-col gap-3 overflow-hidden"
            style={
              bgMedia
                ? undefined
                : bgStyle
                  ? bgStyle
                  : { backgroundColor: theme === 'light' ? '#F8FAFC' : '#0B1220' }
            }
          >
            {bgMedia?.kind === 'video' && (
              <video
                src={bgMedia.url}
                autoPlay
                loop
                muted
                playsInline
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}
            {bgMedia?.kind === 'image' && (
              <img
                src={bgMedia.url}
                alt="Chat backdrop preview"
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}
            {bgMedia && <div className="absolute inset-0 bg-black/25 pointer-events-none" />}

            <div className="relative z-10 flex justify-end pt-1">
              <div
                className={`relative px-4 py-2.5 text-[13px] leading-snug font-medium shadow-md max-w-[82%] transition-all ${
                  isGlassAnim
                    ? `cheza-bubble-animated cheza-bubble-anim-${selectedStyle.id}`
                    : selectedStyle.isIllustrated
                      ? 'overflow-visible'
                      : 'backdrop-blur-md'
                }`}
                style={getPreviewBubbleCss(selectedStyle)}
              >
                {isGlassAnim && <span aria-hidden="true" className="cheza-bubble-sheen" />}
                {selectedStyle.isIllustrated && (
                  <BubbleFrameDecoration kind={selectedStyle.decorationKind} />
                )}
                <span className="relative z-[1]">
                  Did you know you can change your bubble style and all your chats get the new look?
                </span>
              </div>
            </div>

            <div className="relative z-10 flex items-end gap-2 justify-start">
              <div className="w-7 h-7 rounded-full bg-slate-400/35 shrink-0" aria-hidden="true" />
              <div className={`px-3.5 py-2 rounded-2xl text-[13px] shadow-sm max-w-[76%] ${t.bubbleThem}`}>
                Looks awesome! I&apos;m changing mine.
              </div>
            </div>
          </div>

          {/* Scrollable Sheet Body */}
          <div className={`flex-1 overflow-y-auto px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 border-t ${t.border}`}>
            <div className="w-10 h-1 rounded-full bg-slate-400/35 mx-auto" aria-hidden="true" />

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-base font-extrabold tracking-tight">Suggested</h3>
              <div className="flex items-center gap-1 p-0.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.06] overflow-x-auto max-w-full">
                {FILTER_OPTIONS.map((opt) => {
                  const active = filter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setFilter(opt.id);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? `${t.card} ${t.text} shadow-sm`
                          : `${t.muted} hover:opacity-90`
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3-Column Illustrated Bubble Grid */}
            <div className="grid grid-cols-3 gap-2.5">
              {filteredStyles.map((style) => {
                const unlocked = isBubbleUnlocked(style);
                const selected = selectedStyle.id === style.id;
                const active = equippedId === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setSelectedId(style.id);
                      setError('');
                      setSuccessMsg('');
                      setPendingSession(null);
                      if (!unlocked) {
                        window.requestAnimationFrame(() => {
                          unlockRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                        });
                      }
                    }}
                    className={`px-2 pt-4 pb-2.5 rounded-2xl transition-all flex flex-col items-center justify-between gap-2.5 ${
                      selected
                        ? 'bg-black/[0.06] dark:bg-white/[0.1] ring-2 ring-[var(--cheza-accent,#007BFF)]'
                        : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    {/* Mini illustrated bubble preview */}
                    <div className="w-full flex items-center justify-center min-h-[42px] px-1">
                      <div
                        className="relative w-full max-w-[88px] h-[34px] flex items-center justify-center"
                        style={
                          style.animationKind === 'glass'
                            ? {
                                backgroundColor: accentHex,
                                borderRadius: 999,
                              }
                            : style.isIllustrated
                              ? {
                                  background: `linear-gradient(180deg, ${style.bgRgba}, ${style.secondaryBgRgba})`,
                                  border: `${style.borderWidth ?? 1.5}px ${style.borderStyle ?? 'solid'} ${style.borderRgba}`,
                                  borderRadius: Math.min(style.borderRadiusPx ?? 12, 14),
                                }
                              : {
                                  background: `linear-gradient(135deg, ${style.bgRgba}, ${style.secondaryBgRgba})`,
                                  border: `1.5px solid ${style.borderRgba}`,
                                  borderRadius: 999,
                                  boxShadow: `0 0 10px ${withAlpha(style.glowHex, 0.35)}`,
                                }
                        }
                      >
                        {style.isIllustrated && (
                          <BubbleFrameDecoration kind={style.decorationKind} compact />
                        )}
                      </div>
                    </div>

                    {/* Clean unboxed title + status caption */}
                    <div className="w-full text-center min-w-0">
                      <p className="text-[11px] font-semibold leading-tight flex items-center justify-center gap-1 truncate">
                        {!unlocked && <Lock className="w-2.5 h-2.5 opacity-60 shrink-0" />}
                        <span className={!unlocked ? 'opacity-75 truncate' : 'truncate'}>
                          {style.shortTitle}
                        </span>
                      </p>
                      <p
                        className={`text-[10px] leading-tight mt-0.5 tabular-nums ${
                          active
                            ? 'text-emerald-500 font-semibold'
                            : style.isFree
                              ? `${t.muted} opacity-70`
                              : unlocked
                                ? 'text-sky-500 font-semibold'
                                : `${t.muted}`
                        }`}
                      >
                        {active
                          ? 'Active'
                          : style.isFree
                            ? 'Free'
                            : isVerified
                              ? 'Verified free'
                              : unlocked
                                ? 'Owned'
                                : `Exclusive · KES ${style.priceKes}`}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {successMsg && (
              <div className="p-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 flex items-center gap-2 text-xs font-semibold text-emerald-500">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            {error && <p className="text-xs font-medium text-rose-500 text-center">{error}</p>}

            {/* Inline Unlock Drawer when selecting a locked Exclusive style */}
            <div ref={unlockRef}>
              {selectedUnlocked ? (
                <button
                  type="button"
                  disabled={isAlreadyEquipped || Boolean(busyMethod)}
                  onClick={() => void handleEquip(selectedStyle, true)}
                  className="w-full min-h-[46px] px-4 rounded-2xl text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                  style={{ backgroundColor: accentHex }}
                >
                  {busyMethod === 'EQUIP' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4" />
                  )}
                  <span>
                    {isAlreadyEquipped
                      ? `${selectedStyle.title} is active`
                      : `Use ${selectedStyle.title}`}
                  </span>
                </button>
              ) : isGuest ? (
                <div className={`p-4 rounded-2xl border ${t.border} ${t.surface} text-center space-y-1.5`}>
                  <p className="text-xs font-bold">Sign in to unlock Exclusive bubbles</p>
                  <p className={`text-[11px] ${t.muted}`}>
                    Add a username and password in Settings so your unlocked styles sync across Web and Mobile.
                  </p>
                </div>
              ) : pendingSession ? (
                <div className={`p-4 rounded-2xl border ${t.border} ${t.surface} space-y-3`}>
                  {pendingSession.mode === 'STK_PUSH' ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 text-emerald-500 text-xs font-bold">
                        <Smartphone className="w-4 h-4" />
                        <span>M-Pesa STK Push sent</span>
                      </div>
                      <p className="text-xs leading-relaxed">
                        {pendingSession.displayText ||
                          `Check ${phone} and enter your M-Pesa PIN to pay KES ${pendingSession.amountKes}.`}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] text-emerald-500">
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
                        onClick={() => setOpenedLink(true)}
                        className="w-full min-h-[44px] rounded-xl bg-sky-500 text-white text-xs font-semibold flex items-center justify-center gap-2"
                      >
                        <span>Pay KES {pendingSession.amountKes} on Paystack</span>
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    )
                  )}

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={verifying}
                      onClick={() => void handleVerifyPending(false)}
                      className="flex-1 min-h-[42px] rounded-xl text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                      style={{ backgroundColor: accentHex }}
                    >
                      {verifying ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      <span>{verifying ? 'Verifying…' : "I've Paid · Verify"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingSession(null);
                        setOpenedLink(false);
                      }}
                      className={`min-h-[42px] px-3.5 rounded-xl border ${t.border} ${t.card} text-xs font-semibold`}
                    >
                      Back
                    </button>
                  </div>
                </div>
              ) : (
                <div className={`p-4 rounded-2xl border ${t.border} ${t.surface} space-y-3`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">Unlock {selectedStyle.title}</p>
                      <p className={`text-[11px] truncate ${t.muted}`}>
                        Permanent unlock · Free for Verified accounts
                      </p>
                    </div>
                    <span className="text-sm font-extrabold text-emerald-500 tabular-nums shrink-0">
                      KES {selectedStyle.priceKes}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={Boolean(busyMethod) || walletBalanceKes < selectedStyle.priceKes}
                    onClick={() => void handleUnlockAndEquip('WALLET')}
                    className="w-full min-h-[42px] px-4 rounded-xl text-white text-xs font-semibold flex items-center justify-between gap-2 disabled:opacity-45"
                    style={{ backgroundColor: accentHex }}
                  >
                    <span className="inline-flex items-center gap-2">
                      {busyMethod === 'WALLET' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Wallet className="w-4 h-4" />
                      )}
                      <span>Pay with Wallet (KES {selectedStyle.priceKes})</span>
                    </span>
                    <span className="text-[11px] opacity-90 tabular-nums">
                      Bal: KES {walletBalanceKes.toLocaleString()}
                    </span>
                  </button>

                  <div className="flex gap-2">
                    <input
                      type="tel"
                      inputMode="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="M-Pesa phone (0712...)"
                      className={`flex-1 min-h-[42px] px-3 rounded-xl border text-xs font-semibold outline-none ${t.card} ${t.border} ${t.text}`}
                    />
                    <button
                      type="button"
                      disabled={Boolean(busyMethod)}
                      onClick={() => void handleUnlockAndEquip('STK_PUSH')}
                      className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-55 shrink-0"
                    >
                      {busyMethod === 'STK_PUSH' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Smartphone className="w-4 h-4" />
                      )}
                      <span>STK Push</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={Boolean(busyMethod)}
                      onClick={() => void handleUnlockAndEquip('CHECKOUT')}
                      className={`min-h-[38px] px-3 rounded-xl border ${t.border} ${t.card} text-[11px] font-semibold ${t.muted} hover:opacity-90`}
                    >
                      Card / Checkout
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowVerifiedModal(true)}
                      className="min-h-[38px] px-3 rounded-xl border border-sky-500/40 bg-sky-500/10 text-sky-500 text-[11px] font-bold inline-flex items-center justify-center gap-1"
                    >
                      <Crown className="w-3.5 h-3.5" />
                      <span>All Free w/ Verified</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {catalogThemes.length > 0 && (
              <div className={`pt-4 border-t ${t.border} space-y-3`}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold">Curated Bubble Editions</p>
                    <p className={`text-[11px] ${t.muted}`}>
                      Limited token-styled editions
                    </p>
                  </div>
                  {(catalogSelectedThemeId || currentUser?.selectedThemeId) && (
                    <button
                      type="button"
                      onClick={() => {
                        void selectCatalogTheme(null)
                          .then(() => setSuccessMsg('Reset curated edition to standard bubble.'))
                          .catch((err: any) => setError(err?.message || 'Could not reset theme.'));
                      }}
                      className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border ${t.border}`}
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {catalogThemes.map((ct) => {
                    const owned = ct.isFree || catalogOwnedIds.includes(ct.id);
                    const isEquipped =
                      (catalogSelectedThemeId || currentUser?.selectedThemeId) === ct.id;
                    return (
                      <div
                        key={ct.id}
                        className={`p-3 rounded-2xl border ${t.border} ${t.surface} space-y-2`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold truncate">{ct.name}</span>
                          <span className={`text-[10px] font-semibold shrink-0 ${t.muted}`}>
                            {isEquipped
                              ? 'Active'
                              : ct.isFree
                                ? 'Free'
                                : owned
                                  ? 'Owned'
                                  : `KES ${Math.round(ct.priceKesSubunits / 100)}`}
                          </span>
                        </div>
                        <TokenStyledBubble
                          tokens={ct.tokens}
                          side="sent"
                          className="px-3 py-1.5 text-[11px]"
                        >
                          <span>Habari! ChezaDM</span>
                        </TokenStyledBubble>
                        <button
                          type="button"
                          disabled={!owned || isEquipped}
                          onClick={() => {
                            setError('');
                            void selectCatalogTheme(ct.id)
                              .then(() => {
                                triggerHaptic('success');
                                setSuccessMsg(`Equipped "${ct.name}" edition!`);
                              })
                              .catch((err: any) => setError(err?.message || 'Could not equip theme.'));
                          }}
                          className={`w-full py-1.5 rounded-xl text-[11px] font-semibold transition-colors ${
                            isEquipped
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : owned
                                ? 'bg-sky-600 text-white hover:bg-sky-500'
                                : `border ${t.border} ${t.muted} opacity-65 cursor-not-allowed`
                          }`}
                        >
                          {isEquipped ? 'Active' : owned ? 'Use Edition' : 'Locked'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </motion.div>

      <MonetizationModal
        isOpen={showVerifiedModal}
        onClose={() => setShowVerifiedModal(false)}
      />
    </>
  );
};
