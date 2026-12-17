import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Check,
  CheckCircle2,
  Crown,
  ExternalLink,
  Lock,
  Smartphone,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react-native';
import {
  BUBBLE_STYLES,
  DEFAULT_BUBBLE_STYLE_ID,
  findBubbleStyleById,
  type BubbleStyleId,
  type CuratedBubbleStyle,
} from '@shared/constants/bubbleStyles';
import { MONETIZATION_PRICING } from '@shared/constants/videoThemes';
import { getApiBase } from '@shared/services/apiClient';
import { isPaystackCheckoutUrl } from '@shared/utils/safeUrl';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useWallet } from '../context/WalletContext';
import ChatBackdropView from './ChatBackdropView';
import ChatBubbleSurface from './ChatBubbleSurface';
import MonetizationModal from './MonetizationModal';

interface BubbleStyleModalProps {
  visible: boolean;
  onClose: () => void;
  activeBackdrop?: string;
  onEquipped?: (bubbleStyle: BubbleStyleId) => void;
}

export default function BubbleStyleModal({
  visible,
  onClose,
  activeBackdrop,
  onEquipped,
}: BubbleStyleModalProps) {
  const insets = useSafeAreaInsets();
  const { user, token, updateUserLocal } = useAuth();
  const { theme, accent, backdrop, chatBg } = useTheme();
  const {
    wallet,
    monetization,
    refreshMonetization,
    refreshWallet,
    purchaseMonetizationItem,
    verifyPaystackPayment,
  } = useWallet();

  const currentEquippedId =
    findBubbleStyleById(user?.bubbleStyle)?.id ?? DEFAULT_BUBBLE_STYLE_ID;

  const [selectedId, setSelectedId] = useState<BubbleStyleId>(currentEquippedId);
  const [phone, setPhone] = useState(
    wallet?.payoutSettings.method === 'MPESA'
      ? wallet.payoutSettings.accountNumber
      : user?.phone || ''
  );
  const [equipping, setEquipping] = useState(false);
  const [busyMethod, setBusyMethod] = useState<'WALLET' | 'STK_PUSH' | 'CHECKOUT' | null>(null);
  const [pendingSession, setPendingSession] = useState<{
    mode: 'STK_PUSH' | 'CHECKOUT';
    reference: string;
    itemId: BubbleStyleId;
    displayText?: string;
    authorizationUrl?: string;
  } | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [openedCheckout, setOpenedCheckout] = useState(false);
  const [showVerifiedModal, setShowVerifiedModal] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const verifyingRef = useRef(false);
  const baseUrl = (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');

  const isVerified = useMemo(() => {
    const exp = Number(monetization?.premiumExpiresAt || user?.premiumExpiresAt || 0);
    return Boolean(monetization?.isVerified || user?.isVerified) && exp > Date.now();
  }, [monetization?.isVerified, monetization?.premiumExpiresAt, user?.isVerified, user?.premiumExpiresAt]);

  const unlockedSet = useMemo(() => {
    const set = new Set<string>([DEFAULT_BUBBLE_STYLE_ID]);
    for (const id of monetization?.unlockedBubbleIds || []) {
      set.add(id);
    }
    return set;
  }, [monetization?.unlockedBubbleIds]);

  useEffect(() => {
    if (!visible) return;
    setSelectedId(currentEquippedId);
    setFeedback(null);
    setPendingSession(null);
    setOpenedCheckout(false);
    if (user && !user.isAnonymous) {
      void refreshMonetization();
    }
  }, [visible, currentEquippedId, user, refreshMonetization]);

  useEffect(() => {
    if (phone.trim()) return;
    const fallback =
      wallet?.payoutSettings.method === 'MPESA'
        ? wallet.payoutSettings.accountNumber
        : user?.phone || '';
    if (fallback) setPhone(fallback);
  }, [wallet?.payoutSettings.method, wallet?.payoutSettings.accountNumber, user?.phone, phone]);

  const selectedStyle: CuratedBubbleStyle =
    findBubbleStyleById(selectedId) ?? BUBBLE_STYLES[0];

  const isStyleUnlocked = Boolean(
    selectedStyle.isFree || isVerified || unlockedSet.has(selectedStyle.id)
  );
  const isEquipped = currentEquippedId === selectedStyle.id;
  const walletBalanceKes = wallet?.balanceKes ?? 0;

  const equipStyleOnServer = useCallback(
    async (styleId: BubbleStyleId) => {
      if (token && baseUrl) {
        const res = await fetch(`${baseUrl}/api/users/me`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'ChezaDM',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ bubbleStyle: styleId }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error || 'Could not apply bubble style.');
        }
      }
      await updateUserLocal({ bubbleStyle: styleId });
      onEquipped?.(styleId);
    },
    [token, baseUrl, updateUserLocal, onEquipped]
  );

  const handleVerifyPending = useCallback(
    async (silentIfPending = false) => {
      const ref = pendingSession?.reference;
      if (!ref || verifyingRef.current) return;
      verifyingRef.current = true;
      setVerifying(true);
      if (!silentIfPending) setFeedback(null);
      try {
        const res = await verifyPaystackPayment(ref);
        if (res.status === 'SUCCESS') {
          setPendingSession(null);
          setOpenedCheckout(false);
          await Promise.all([refreshMonetization(), refreshWallet()]).catch(() => {});
          if (pendingSession?.itemId) {
            setSelectedId(pendingSession.itemId);
            await updateUserLocal({ bubbleStyle: pendingSession.itemId });
            onEquipped?.(pendingSession.itemId);
          }
          setFeedback({
            kind: 'ok',
            text: `${selectedStyle.title} unlocked and equipped!`,
          });
        } else if (res.status === 'FAILED') {
          setPendingSession(null);
          setOpenedCheckout(false);
          setFeedback({ kind: 'err', text: res.message || 'Payment declined or cancelled.' });
        } else if (!silentIfPending) {
          setFeedback({
            kind: 'err',
            text: res.message || 'Still awaiting payment confirmation.',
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
    [
      pendingSession,
      verifyPaystackPayment,
      refreshMonetization,
      refreshWallet,
      updateUserLocal,
      onEquipped,
      selectedStyle.title,
    ]
  );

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

  useEffect(() => {
    if (!visible || !openedCheckout || !pendingSession?.reference) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void handleVerifyPending(true);
    });
    return () => sub.remove();
  }, [visible, openedCheckout, pendingSession?.reference, handleVerifyPending]);

  const handleEquipSelected = async () => {
    if (equipping) return;
    setEquipping(true);
    setFeedback(null);
    try {
      await equipStyleOnServer(selectedStyle.id);
      setFeedback({ kind: 'ok', text: `${selectedStyle.title} is now active.` });
      onClose();
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not equip style.',
      });
    } finally {
      setEquipping(false);
    }
  };

  const handlePurchase = async (method: 'WALLET' | 'STK_PUSH' | 'CHECKOUT') => {
    if (busyMethod) return;
    if (!user || user.isAnonymous) {
      setFeedback({
        kind: 'err',
        text: 'Save a username & password in Settings first to unlock animated bubble styles.',
      });
      return;
    }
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
        itemType: 'BUBBLE_STYLE',
        itemId: selectedStyle.id,
        paymentMethod: method,
        phone: method === 'STK_PUSH' ? phone.trim() : undefined,
      });
      if (res.status === 'COMPLETED') {
        await equipStyleOnServer(selectedStyle.id);
        setFeedback({ kind: 'ok', text: `${selectedStyle.title} unlocked & equipped!` });
        onClose();
      } else if (res.reference) {
        setPendingSession({
          mode: res.paymentMethod === 'CHECKOUT' ? 'CHECKOUT' : 'STK_PUSH',
          reference: res.reference,
          itemId: selectedStyle.id,
          displayText: res.displayText,
          authorizationUrl: res.authorizationUrl,
        });
        setOpenedCheckout(false);
      }
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to unlock bubble style.',
      });
    } finally {
      setBusyMethod(null);
    }
  };

  const previewBackdropSource = activeBackdrop || chatBg;

  return (
    <>
      <Modal
        visible={visible && !showVerifiedModal}
        transparent
        animationType="slide"
        onRequestClose={onClose}
        statusBarTranslucent
      >
        <KeyboardAvoidingView
          style={styles.overlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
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
              <View style={[styles.headerIconBox, { backgroundColor: `${accent.hex}22` }]}>
                <Sparkles size={19} color={accent.hex} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.headerTitle, { color: theme.text }]} numberOfLines={1}>
                  Animated Chat Bubbles
                </Text>
                <Text style={[styles.headerSub, { color: theme.muted }]} numberOfLines={1}>
                  Translucent glass &amp; premium animated effects
                </Text>
              </View>
              <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={8}>
                <X size={20} color={theme.muted} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={{ flexGrow: 0 }}
              contentContainerStyle={styles.body}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Live translucent & animated preview stage */}
              <View style={[styles.previewStage, { borderColor: theme.border, backgroundColor: theme.bg }]}>
                {previewBackdropSource ? (
                  <ChatBackdropView wallpaper={previewBackdropSource} opacity={0.75} />
                ) : (
                  <ChatBackdropView backdrop={backdrop} opacity={0.72} />
                )}
                <View style={styles.previewScrim} />
                <View style={styles.previewContent}>
                  <ChatBubbleSurface
                    isOwn={false}
                    accentHex={accent.hex}
                    theme={theme}
                    hasMediaBackdrop
                    style={[styles.previewBubbleLeft, { maxWidth: '80%' }]}
                  >
                    <Text style={{ color: theme.id === 'kenya' ? '#FFFFFF' : theme.text, fontSize: 12 }}>
                      Your video theme peeks right through! ✨
                    </Text>
                  </ChatBubbleSurface>

                  <ChatBubbleSurface
                    isOwn
                    bubbleStyleId={selectedStyle.id}
                    accentHex={accent.hex}
                    theme={theme}
                    hasMediaBackdrop
                    style={[styles.previewBubbleRight, { maxWidth: '82%' }]}
                  >
                    <Text
                      style={{
                        color:
                          selectedStyle.animationKind !== 'glass'
                            ? selectedStyle.textColor
                            : '#FFFFFF',
                        fontSize: 12,
                        fontWeight: '600',
                      }}
                    >
                      {selectedStyle.title} · {selectedStyle.badgeLabel}
                    </Text>
                  </ChatBubbleSurface>
                </View>
              </View>

              {!isVerified && !user?.isAnonymous ? (
                <TouchableOpacity
                  style={styles.verifiedPromo}
                  onPress={() => setShowVerifiedModal(true)}
                  activeOpacity={0.85}
                >
                  <Crown size={15} color="#F59E0B" />
                  <Text style={[styles.verifiedPromoText, { color: theme.text }]}>
                    Verified gets all 5 animated bubbles free (KES {MONETIZATION_PRICING.VERIFIED_BADGE_KES} / 30d)
                  </Text>
                  <Text style={styles.verifiedPromoLink}>Upgrade</Text>
                </TouchableOpacity>
              ) : null}

              {/* Style Grid */}
              <View style={styles.grid}>
                {BUBBLE_STYLES.map((item) => {
                  const selected = selectedId === item.id;
                  const equipped = currentEquippedId === item.id;
                  const unlocked = Boolean(item.isFree || isVerified || unlockedSet.has(item.id));
                  const badgeText = equipped
                    ? 'Active'
                    : item.isFree
                      ? 'Free'
                      : isVerified
                        ? 'Verified'
                        : unlocked
                          ? 'Owned'
                          : `KES ${item.priceKes}`;
                  return (
                    <TouchableOpacity
                      key={item.id}
                      onPress={() => {
                        setSelectedId(item.id);
                        setPendingSession(null);
                        setFeedback(null);
                      }}
                      activeOpacity={0.85}
                      style={[
                        styles.styleCard,
                        {
                          backgroundColor: theme.surface,
                          borderColor: selected ? accent.hex : theme.border,
                          borderWidth: selected ? 2 : 1,
                        },
                      ]}
                    >
                      <View style={styles.styleCardTop}>
                        <View
                          style={[
                            styles.swatchPill,
                            {
                              backgroundColor: item.bgRgba,
                              borderColor: item.borderRgba,
                            },
                          ]}
                        >
                          <View style={[styles.swatchDot, { backgroundColor: item.glowHex }]} />
                        </View>
                        <View
                          style={[
                            styles.badgePill,
                            {
                              backgroundColor: equipped
                                ? accent.hex
                                : unlocked
                                  ? 'rgba(16,185,129,0.16)'
                                  : 'rgba(15,23,42,0.75)',
                            },
                          ]}
                        >
                          {!unlocked ? <Lock size={9} color="#F59E0B" /> : null}
                          <Text
                            style={[
                              styles.badgePillText,
                              { color: equipped ? '#ffffff' : unlocked ? '#10B981' : '#ffffff' },
                            ]}
                          >
                            {badgeText}
                          </Text>
                        </View>
                      </View>
                      <Text style={[styles.styleCardTitle, { color: theme.text }]} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={[styles.styleCardSub, { color: theme.muted }]} numberOfLines={2}>
                        {item.subtitle}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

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
                    style={{
                      color: feedback.kind === 'ok' ? '#10B981' : '#F43F5E',
                      fontSize: 12,
                      fontWeight: '600',
                    }}
                  >
                    {feedback.text}
                  </Text>
                </View>
              ) : null}

              {/* Action panel for selected bubble style */}
              {isStyleUnlocked ? (
                <TouchableOpacity
                  onPress={() => void handleEquipSelected()}
                  disabled={equipping || isEquipped}
                  activeOpacity={0.85}
                  style={[
                    styles.primaryBtn,
                    {
                      backgroundColor: isEquipped ? '#10B981' : accent.hex,
                      opacity: equipping ? 0.65 : 1,
                    },
                  ]}
                >
                  {equipping ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Check size={16} color="#ffffff" />
                  )}
                  <Text style={styles.primaryBtnText}>
                    {isEquipped ? `${selectedStyle.title} Equipped` : `Use ${selectedStyle.title}`}
                  </Text>
                </TouchableOpacity>
              ) : pendingSession ? (
                <View
                  style={[
                    styles.unlockCard,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <View style={styles.unlockRow}>
                    <Smartphone size={16} color="#10B981" />
                    <Text style={[styles.unlockTitle, { color: theme.text }]}>
                      {pendingSession.mode === 'STK_PUSH'
                        ? 'M-Pesa STK Push Sent'
                        : 'Complete Paystack Checkout'}
                    </Text>
                  </View>
                  <Text style={[styles.unlockSub, { color: theme.muted }]}>
                    {pendingSession.displayText ||
                      `Approve KES ${selectedStyle.priceKes} for ChezaDM via Paystack on ${phone}.`}
                  </Text>
                  {pendingSession.mode === 'CHECKOUT' &&
                  pendingSession.authorizationUrl &&
                  isPaystackCheckoutUrl(pendingSession.authorizationUrl) ? (
                    <TouchableOpacity
                      style={[styles.primaryBtn, { backgroundColor: accent.hex }]}
                      onPress={async () => {
                        setOpenedCheckout(true);
                        await Linking.openURL(pendingSession.authorizationUrl!);
                      }}
                    >
                      <ExternalLink size={15} color="#ffffff" />
                      <Text style={styles.primaryBtnText}>Open Paystack Checkout</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: '#10B981', opacity: verifying ? 0.65 : 1 }]}
                    disabled={verifying}
                    onPress={() => void handleVerifyPending(false)}
                  >
                    {verifying ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <CheckCircle2 size={16} color="#ffffff" />
                    )}
                    <Text style={styles.primaryBtnText}>
                      {verifying ? 'Checking...' : "I've Paid · Equip Now"}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View
                  style={[
                    styles.unlockCard,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <View style={styles.unlockHeader}>
                    <View style={styles.unlockRow}>
                      <Lock size={15} color="#F59E0B" />
                      <Text style={[styles.unlockTitle, { color: theme.text }]}>
                        Unlock {selectedStyle.title} forever
                      </Text>
                    </View>
                    <Text style={styles.priceText}>KES {selectedStyle.priceKes}</Text>
                  </View>

                  {!user || user.isAnonymous ? (
                    <Text style={[styles.unlockSub, { color: theme.muted }]}>
                      Save your account in Settings first to purchase animated chat bubbles.
                    </Text>
                  ) : (
                    <>
                      <TextInput
                        style={[
                          styles.phoneInput,
                          {
                            backgroundColor: theme.card,
                            borderColor: theme.border,
                            color: theme.text,
                          },
                        ]}
                        value={phone}
                        onChangeText={setPhone}
                        keyboardType="phone-pad"
                        placeholder="M-Pesa number (0712345678)"
                        placeholderTextColor={theme.muted}
                      />

                      <TouchableOpacity
                        style={[
                          styles.primaryBtn,
                          { backgroundColor: '#10B981', opacity: busyMethod ? 0.6 : 1 },
                        ]}
                        disabled={Boolean(busyMethod)}
                        onPress={() => void handlePurchase('STK_PUSH')}
                      >
                        {busyMethod === 'STK_PUSH' ? (
                          <ActivityIndicator size="small" color="#ffffff" />
                        ) : (
                          <Smartphone size={16} color="#ffffff" />
                        )}
                        <Text style={styles.primaryBtnText}>
                          Pay via M-Pesa (KES {selectedStyle.priceKes})
                        </Text>
                      </TouchableOpacity>

                      <View style={styles.rowBtns}>
                        <TouchableOpacity
                          style={[
                            styles.secondaryBtn,
                            {
                              backgroundColor: theme.card,
                              borderColor: theme.border,
                              opacity:
                                busyMethod || walletBalanceKes < selectedStyle.priceKes ? 0.45 : 1,
                            },
                          ]}
                          disabled={
                            Boolean(busyMethod) || walletBalanceKes < selectedStyle.priceKes
                          }
                          onPress={() => void handlePurchase('WALLET')}
                        >
                          {busyMethod === 'WALLET' ? (
                            <ActivityIndicator size="small" color={accent.hex} />
                          ) : (
                            <Wallet size={14} color="#10B981" />
                          )}
                          <Text style={[styles.secondaryBtnText, { color: theme.text }]}>
                            Wallet ({walletBalanceKes.toLocaleString()})
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[
                            styles.secondaryBtn,
                            {
                              backgroundColor: 'rgba(14,165,233,0.14)',
                              borderColor: 'rgba(14,165,233,0.35)',
                            },
                          ]}
                          onPress={() => setShowVerifiedModal(true)}
                        >
                          <Crown size={14} color="#0EA5E9" />
                          <Text style={[styles.secondaryBtnText, { color: '#0EA5E9' }]}>
                            Verified · Free
                          </Text>
                        </TouchableOpacity>
                      </View>

                      <TouchableOpacity
                        style={styles.checkoutLink}
                        disabled={Boolean(busyMethod)}
                        onPress={() => void handlePurchase('CHECKOUT')}
                      >
                        <Text style={[styles.checkoutLinkText, { color: theme.muted }]}>
                          {busyMethod === 'CHECKOUT'
                            ? 'Preparing Paystack link...'
                            : 'Or pay with Card / Paystack Checkout'}
                        </Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <MonetizationModal
        visible={showVerifiedModal}
        onClose={() => setShowVerifiedModal(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'flex-end',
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
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 10,
  },
  headerIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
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
  body: {
    padding: 16,
    gap: 12,
  },
  previewStage: {
    height: 152,
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    position: 'relative',
  },
  previewScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(2,6,23,0.22)',
  },
  previewContent: {
    padding: 12,
    gap: 8,
  },
  previewBubbleLeft: {
    alignSelf: 'flex-start',
    borderRadius: 16,
    borderBottomLeftRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  previewBubbleRight: {
    alignSelf: 'flex-end',
    borderRadius: 16,
    borderBottomRightRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  verifiedPromo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(14,165,233,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(14,165,233,0.32)',
  },
  verifiedPromoText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  verifiedPromoLink: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0EA5E9',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  styleCard: {
    width: '48.3%',
    borderRadius: 16,
    padding: 12,
    gap: 6,
  },
  styleCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  swatchPill: {
    width: 34,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 99,
  },
  badgePillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  styleCardTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  styleCardSub: {
    fontSize: 11,
    lineHeight: 15,
  },
  feedbackBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 11,
  },
  primaryBtn: {
    minHeight: 46,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  unlockCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  unlockHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  unlockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  unlockTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  unlockSub: {
    fontSize: 12,
    lineHeight: 17,
  },
  priceText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#10B981',
  },
  phoneInput: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13,
    fontWeight: '600',
  },
  rowBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 8,
  },
  secondaryBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  checkoutLink: {
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkoutLinkText: {
    fontSize: 11,
    fontWeight: '600',
  },
});
