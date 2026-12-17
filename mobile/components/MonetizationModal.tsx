import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CheckCircle2,
  Crown,
  ExternalLink,
  Film,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TrendingUp,
  Wallet,
  X,
  Zap,
} from 'lucide-react-native';
import { MONETIZATION_PRICING } from '@shared/constants/videoThemes';
import { isPaystackCheckoutUrl } from '@shared/utils/safeUrl';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useWallet } from '../context/WalletContext';
import VerifiedBadge from './VerifiedBadge';

interface MonetizationModalProps {
  visible: boolean;
  onClose: () => void;
}

function formatExpiryDate(ts?: number): string {
  if (!ts) return '';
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

export default function MonetizationModal({ visible, onClose }: MonetizationModalProps) {
  const insets = useSafeAreaInsets();
  const { user, refreshUser } = useAuth();
  const { theme, accent } = useTheme();
  const {
    wallet,
    monetization,
    refreshMonetization,
    refreshWallet,
    purchaseMonetizationItem,
    verifyPaystackPayment,
  } = useWallet();

  const [phone, setPhone] = useState(
    wallet?.payoutSettings.method === 'MPESA'
      ? wallet.payoutSettings.accountNumber
      : user?.phone || ''
  );
  const [busyMethod, setBusyMethod] = useState<'WALLET' | 'STK_PUSH' | 'CHECKOUT' | null>(null);
  const [pendingSession, setPendingSession] = useState<{
    mode: 'STK_PUSH' | 'CHECKOUT';
    reference: string;
    authorizationUrl?: string;
    displayText?: string;
  } | null>(null);
  const [openedCheckout, setOpenedCheckout] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const verifyingRef = useRef(false);

  useEffect(() => {
    if (!visible) return;
    setFeedback(null);
    setPendingSession(null);
    setOpenedCheckout(false);
    void refreshMonetization();
  }, [visible, refreshMonetization]);

  useEffect(() => {
    if (wallet?.payoutSettings.method === 'MPESA' && wallet.payoutSettings.accountNumber) {
      setPhone((prev) => prev || wallet.payoutSettings.accountNumber);
    }
  }, [wallet?.payoutSettings.method, wallet?.payoutSettings.accountNumber]);

  const handleVerifyPending = useCallback(
    async (silentIfPending = false) => {
      const ref = pendingSession?.reference;
      if (!ref || verifyingRef.current) return;
      verifyingRef.current = true;
      setVerifying(true);
      try {
        const res = await verifyPaystackPayment(ref);
        if (res.status === 'SUCCESS') {
          setPendingSession(null);
          setOpenedCheckout(false);
          setFeedback({
            kind: 'ok',
            text: 'Welcome to ChezaDM Verified! All curated video themes & 7-day boosts are unlocked.',
          });
          await Promise.all([refreshMonetization(), refreshWallet(), refreshUser()]).catch(() => {});
        } else if (res.status === 'FAILED') {
          setPendingSession(null);
          setOpenedCheckout(false);
          setFeedback({ kind: 'err', text: res.message || 'Payment did not complete.' });
        } else if (!silentIfPending) {
          setFeedback({
            kind: 'err',
            text: res.message || 'Still awaiting payment confirmation. Try Verify again in a moment.',
          });
        }
      } catch (err) {
        if (!silentIfPending) {
          setFeedback({
            kind: 'err',
            text: err instanceof Error ? err.message : 'Verification failed.',
          });
        }
      } finally {
        verifyingRef.current = false;
        setVerifying(false);
      }
    },
    [pendingSession, verifyPaystackPayment, refreshMonetization, refreshWallet, refreshUser]
  );

  // Auto-poll M-Pesa STK Push
  useEffect(() => {
    if (!visible || pendingSession?.mode !== 'STK_PUSH' || !pendingSession.reference) return;
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      if (attempts > 30) {
        clearInterval(timer);
        return;
      }
      void handleVerifyPending(true);
    }, 3000);
    return () => clearInterval(timer);
  }, [visible, pendingSession?.mode, pendingSession?.reference, handleVerifyPending]);

  // Verify on AppState return after checkout link
  useEffect(() => {
    if (!visible || !openedCheckout || !pendingSession?.reference) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void handleVerifyPending(true);
    });
    return () => sub.remove();
  }, [visible, openedCheckout, pendingSession?.reference, handleVerifyPending]);

  async function startPurchase(method: 'WALLET' | 'STK_PUSH' | 'CHECKOUT') {
    if (busyMethod) return;
    if (method === 'STK_PUSH' && !phone.trim()) {
      setFeedback({
        kind: 'err',
        text: 'Enter your M-Pesa phone number (e.g. 0712345678).',
      });
      return;
    }
    setBusyMethod(method);
    setFeedback(null);
    try {
      const res = await purchaseMonetizationItem({
        itemType: 'VERIFIED_BADGE',
        itemId: 'verified_30d',
        paymentMethod: method,
        phone: method === 'STK_PUSH' ? phone.trim() : undefined,
      });
      if (res.status === 'COMPLETED') {
        setPendingSession(null);
        setFeedback({
          kind: 'ok',
          text: 'ChezaDM Verified Pass activated for 30 days!',
        });
        await refreshUser().catch(() => {});
      } else if (res.reference) {
        setPendingSession({
          mode: res.paymentMethod === 'CHECKOUT' ? 'CHECKOUT' : 'STK_PUSH',
          reference: res.reference,
          authorizationUrl: res.authorizationUrl,
          displayText: res.displayText,
        });
      }
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Purchase failed.',
      });
    } finally {
      setBusyMethod(null);
    }
  }

  const isVerified = Boolean(monetization?.isVerified || user?.isVerified);
  const expiresAt = monetization?.premiumExpiresAt || user?.premiumExpiresAt;
  const walletBalance = wallet?.balanceKes ?? 0;
  const revenue = monetization?.platformRevenue;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.card,
              borderColor: theme.border,
              paddingBottom: Math.max(20, insets.bottom + 12),
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: theme.border }]} />

          {/* Header */}
          <View style={[styles.header, { borderBottomColor: theme.border }]}>
            <View style={styles.headerLeft}>
              <View style={styles.headerIconBox}>
                {isVerified ? <VerifiedBadge size="lg" /> : <Crown size={20} color="#F59E0B" />}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.headerTitle, { color: theme.text }]}>
                  ChezaDM Verified Pass
                </Text>
                <Text style={[styles.headerSub, { color: theme.muted }]} numberOfLines={1}>
                  {isVerified && expiresAt
                    ? `Active until ${formatExpiryDate(expiresAt)}`
                    : `KES ${MONETIZATION_PRICING.VERIFIED_BADGE_KES} for ${MONETIZATION_PRICING.VERIFIED_BADGE_DAYS} days · Supports ChezaDM`}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={8}>
              <X size={20} color={theme.muted} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={{ flexGrow: 0 }}
            contentContainerStyle={styles.bodyContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Status Banner */}
            <View
              style={[
                styles.heroCard,
                {
                  backgroundColor: isVerified ? 'rgba(14,165,233,0.12)' : theme.surface,
                  borderColor: isVerified ? 'rgba(14,165,233,0.35)' : theme.border,
                },
              ]}
            >
              <View style={styles.heroTopRow}>
                <View style={styles.heroBadgeRow}>
                  <VerifiedBadge size="lg" />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.heroTitle, { color: theme.text }]}>
                      {isVerified ? 'You are ChezaDM Verified' : 'Unlock ChezaDM Verified'}
                    </Text>
                    <Text style={[styles.heroSub, { color: theme.muted }]}>
                      {isVerified && expiresAt
                        ? `Renews or extends from ${formatExpiryDate(expiresAt)}`
                        : `KES ${MONETIZATION_PRICING.VERIFIED_BADGE_KES} / 30 days`}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.perksList}>
                <View style={styles.perkRow}>
                  <Film size={15} color="#0EA5E9" />
                  <Text style={[styles.perkText, { color: theme.text }]}>
                    All 8 curated looping video themes unlocked free
                  </Text>
                </View>
                <View style={styles.perkRow}>
                  <Sparkles size={15} color="#A855F7" />
                  <Text style={[styles.perkText, { color: theme.text }]}>
                    All 5 animated translucent chat bubble styles unlocked free
                  </Text>
                </View>
                <View style={styles.perkRow}>
                  <Zap size={15} color="#F59E0B" />
                  <Text style={[styles.perkText, { color: theme.text }]}>
                    Unlimited 7-day room expiry boosts (normally KES{' '}
                    {MONETIZATION_PRICING.ROOM_BOOST_KES} each)
                  </Text>
                </View>
                <View style={styles.perkRow}>
                  <ShieldCheck size={15} color="#10B981" />
                  <Text style={[styles.perkText, { color: theme.text }]}>
                    Verified checkmark across chats, groups, friends &amp; profiles
                  </Text>
                </View>
              </View>
            </View>

            {/* Payment Flow */}
            {user?.isAnonymous ? (
              <View
                style={[styles.infoCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <Text style={[styles.infoText, { color: theme.muted }]}>
                  Save a username &amp; password in Settings first to unlock ChezaDM Verified.
                </Text>
              </View>
            ) : pendingSession ? (
              <View
                style={[styles.pendingCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <View style={styles.pendingHeader}>
                  <Smartphone size={16} color="#10B981" />
                  <Text style={[styles.pendingTitle, { color: theme.text }]}>
                    {pendingSession.mode === 'STK_PUSH'
                      ? 'M-Pesa STK Push Sent'
                      : 'Complete Paystack Checkout'}
                  </Text>
                </View>
                <Text style={[styles.pendingSub, { color: theme.muted }]}>
                  {pendingSession.displayText ||
                    'Enter your M-Pesa PIN to pay KES 50 to ChezaDM via Paystack.'}
                </Text>

                {pendingSession.mode === 'CHECKOUT' &&
                pendingSession.authorizationUrl &&
                isPaystackCheckoutUrl(pendingSession.authorizationUrl) ? (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: accent.hex }]}
                    onPress={async () => {
                      setOpenedCheckout(true);
                      await Linking.openURL(pendingSession.authorizationUrl!);
                    }}
                    activeOpacity={0.85}
                  >
                    <ExternalLink size={15} color="#ffffff" />
                    <Text style={styles.actionBtnText}>Open Paystack Checkout</Text>
                  </TouchableOpacity>
                ) : null}

                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: '#10B981' }, verifying && { opacity: 0.6 }]}
                  disabled={verifying}
                  onPress={() => void handleVerifyPending(false)}
                  activeOpacity={0.85}
                >
                  {verifying ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <CheckCircle2 size={16} color="#ffffff" />
                  )}
                  <Text style={styles.actionBtnText}>
                    {verifying ? 'Verifying...' : "I've Paid · Verify Now"}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.ghostLink}
                  onPress={() => setPendingSession(null)}
                >
                  <Text style={[styles.ghostLinkText, { color: theme.muted }]}>
                    Choose a different payment method
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                <View>
                  <Text style={[styles.inputLabel, { color: theme.muted }]}>
                    M-Pesa Phone Number (STK Push)
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text },
                    ]}
                    value={phone}
                    onChangeText={setPhone}
                    keyboardType="phone-pad"
                    placeholder="0712345678 or 254712345678"
                    placeholderTextColor={theme.muted}
                  />
                </View>

                <TouchableOpacity
                  style={[
                    styles.actionBtn,
                    { backgroundColor: '#10B981' },
                    busyMethod !== null && { opacity: 0.6 },
                  ]}
                  disabled={busyMethod !== null}
                  onPress={() => void startPurchase('STK_PUSH')}
                  activeOpacity={0.85}
                >
                  {busyMethod === 'STK_PUSH' ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Smartphone size={16} color="#ffffff" />
                  )}
                  <Text style={styles.actionBtnText}>
                    {isVerified ? 'Extend +30d' : 'Verify'} via M-Pesa (KES{' '}
                    {MONETIZATION_PRICING.VERIFIED_BADGE_KES})
                  </Text>
                </TouchableOpacity>

                {walletBalance >= MONETIZATION_PRICING.VERIFIED_BADGE_KES && (
                  <TouchableOpacity
                    style={[
                      styles.secondaryBtn,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                    disabled={busyMethod !== null}
                    onPress={() => void startPurchase('WALLET')}
                    activeOpacity={0.85}
                  >
                    {busyMethod === 'WALLET' ? (
                      <ActivityIndicator size="small" color={accent.hex} />
                    ) : (
                      <Wallet size={15} color="#10B981" />
                    )}
                    <Text style={[styles.secondaryBtnText, { color: theme.text }]}>
                      Pay with Wallet (Bal KES {walletBalance.toLocaleString()})
                    </Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={styles.ghostLink}
                  disabled={busyMethod !== null}
                  onPress={() => void startPurchase('CHECKOUT')}
                >
                  <Text style={[styles.ghostLinkText, { color: theme.muted }]}>
                    {busyMethod === 'CHECKOUT'
                      ? 'Preparing Paystack link...'
                      : 'Or pay with Card / Paystack Checkout'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {feedback ? (
              <View
                style={[
                  styles.feedbackBox,
                  {
                    backgroundColor:
                      feedback.kind === 'ok' ? 'rgba(16,185,129,0.14)' : 'rgba(244,63,94,0.14)',
                    borderColor:
                      feedback.kind === 'ok' ? 'rgba(16,185,129,0.35)' : 'rgba(244,63,94,0.35)',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.feedbackText,
                    { color: feedback.kind === 'ok' ? '#10B981' : '#F43F5E' },
                  ]}
                >
                  {feedback.text}
                </Text>
              </View>
            ) : null}

            {/* Admin-only ChezaDM Profit Account */}
            {revenue ? (
              <View
                style={[
                  styles.adminCard,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <View style={styles.adminHeader}>
                  <View style={styles.adminTitleRow}>
                    <TrendingUp size={16} color="#10B981" />
                    <Text style={[styles.adminTitle, { color: theme.text }]}>
                      ChezaDM Profit Account
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => void refreshMonetization()} hitSlop={8}>
                    <RefreshCw size={14} color={theme.muted} />
                  </TouchableOpacity>
                </View>

                <Text style={styles.profitTotal}>
                  KES {revenue.totalKes.toLocaleString()}
                </Text>
                <Text style={[styles.profitMeta, { color: theme.muted }]}>
                  Badges KES {revenue.verifiedKes.toLocaleString()} · Themes KES{' '}
                  {revenue.themesKes.toLocaleString()} · Bubbles KES{' '}
                  {(revenue.bubblesKes ?? 0).toLocaleString()} · Boosts KES{' '}
                  {revenue.boostsKes.toLocaleString()} · {revenue.totalCount} sales
                </Text>

                {revenue.recentEntries.slice(0, 5).map((entry) => (
                  <View
                    key={entry.id}
                    style={[styles.entryRow, { borderTopColor: theme.border }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.entryTitle, { color: theme.text }]} numberOfLines={1}>
                        {entry.description || entry.itemType}
                      </Text>
                      <Text style={[styles.entrySub, { color: theme.muted }]} numberOfLines={1}>
                        {entry.source}
                        {entry.channel ? ` · ${entry.channel}` : ''}
                      </Text>
                    </View>
                    <Text style={styles.entryAmount}>+KES {entry.amountKes.toLocaleString()}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 10,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(14,165,233,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  headerSub: {
    fontSize: 11,
    marginTop: 1,
  },
  closeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyContent: {
    padding: 16,
    gap: 14,
  },
  heroCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  heroTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  heroSub: {
    fontSize: 12,
    marginTop: 1,
  },
  perksList: {
    gap: 8,
  },
  perkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  perkText: {
    fontSize: 12,
    fontWeight: '500',
    flex: 1,
  },
  infoCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
  },
  infoText: {
    fontSize: 12,
    lineHeight: 18,
  },
  pendingCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  pendingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pendingTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  pendingSub: {
    fontSize: 12,
    lineHeight: 17,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 14,
  },
  actionBtn: {
    minHeight: 46,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  actionBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  secondaryBtn: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  ghostLink: {
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostLinkText: {
    fontSize: 12,
    fontWeight: '600',
  },
  feedbackBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
  },
  feedbackText: {
    fontSize: 12,
    fontWeight: '600',
  },
  adminCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 8,
  },
  adminHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  adminTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  adminTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  profitTotal: {
    fontSize: 22,
    fontWeight: '800',
    color: '#10B981',
  },
  profitMeta: {
    fontSize: 11,
    lineHeight: 16,
  },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
  },
  entryTitle: {
    fontSize: 12,
    fontWeight: '600',
  },
  entrySub: {
    fontSize: 11,
  },
  entryAmount: {
    fontSize: 12,
    fontWeight: '700',
    color: '#10B981',
  },
});
