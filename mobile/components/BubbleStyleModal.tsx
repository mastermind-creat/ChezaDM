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
  Wallet,
} from 'lucide-react-native';
import {
  BUBBLE_STYLES,
  DEFAULT_BUBBLE_STYLE_ID,
  findBubbleStyleById,
  type BubbleStyleId,
  type CuratedBubbleStyle,
} from '@shared/constants/bubbleStyles';
import { getApiBase } from '@shared/services/apiClient';
import { isPaystackCheckoutUrl } from '@shared/utils/safeUrl';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useWallet } from '../context/WalletContext';
import BubbleFrameDecoration from './BubbleFrameDecoration';
import ChatBackdropView from './ChatBackdropView';
import ChatBubbleSurface from './ChatBubbleSurface';
import MonetizationModal from './MonetizationModal';

interface BubbleStyleModalProps {
  visible: boolean;
  onClose: () => void;
  activeBackdrop?: string;
  onEquipped?: (bubbleStyle: BubbleStyleId) => void;
}

type BubbleFilter = 'all' | 'free' | 'exclusive' | 'playful' | 'seasonal';

const FILTER_OPTIONS: { id: BubbleFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'free', label: 'Free' },
  { id: 'exclusive', label: 'Exclusive' },
  { id: 'playful', label: 'Playful' },
  { id: 'seasonal', label: 'Seasonal' },
];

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
  const [filter, setFilter] = useState<BubbleFilter>('all');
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

  const scrollRef = useRef<ScrollView | null>(null);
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

  const filteredStyles = useMemo(() => {
    if (filter === 'all') return BUBBLE_STYLES;
    if (filter === 'free') return BUBBLE_STYLES.filter((b) => b.isFree);
    if (filter === 'exclusive') return BUBBLE_STYLES.filter((b) => !b.isFree);
    return BUBBLE_STYLES.filter((b) => b.category === filter);
  }, [filter]);

  useEffect(() => {
    if (!visible) return;
    setSelectedId(currentEquippedId);
    setFilter('all');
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
  const canSave = isStyleUnlocked && !isEquipped && !equipping && !busyMethod;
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
        text: 'Save a username & password in Settings first to unlock Exclusive bubble styles.',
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
  const hasBackdrop = Boolean(previewBackdropSource || backdrop.id !== 'clean');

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
          <View
            style={[
              styles.fullSheet,
              {
                backgroundColor: theme.card,
                paddingTop: Math.max(12, insets.top),
              },
            ]}
          >
            {/* Cancel | Select bubble style | Save */}
            <View style={[styles.topBar, { borderBottomColor: theme.border }]}>
              <TouchableOpacity
                onPress={onClose}
                style={styles.topActionBtn}
                hitSlop={8}
              >
                <Text style={[styles.cancelText, { color: theme.text }]}>Cancel</Text>
              </TouchableOpacity>
              <Text style={[styles.headerTitle, { color: theme.text }]} numberOfLines={1}>
                Select bubble style
              </Text>
              <TouchableOpacity
                onPress={() => void handleEquipSelected()}
                disabled={!canSave}
                style={[styles.topActionBtn, { alignItems: 'flex-end', opacity: canSave ? 1 : 0.35 }]}
                hitSlop={8}
              >
                <Text style={[styles.saveText, { color: accent.hex }]}>
                  {equipping ? 'Saving…' : 'Save'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Live Conversation Preview Stage */}
            <View style={[styles.previewStage, { backgroundColor: theme.bg }]}>
              {previewBackdropSource ? (
                <ChatBackdropView wallpaper={previewBackdropSource} opacity={0.75} />
              ) : backdrop.id !== 'clean' ? (
                <ChatBackdropView backdrop={backdrop} opacity={0.72} />
              ) : null}
              {hasBackdrop ? <View style={styles.previewScrim} /> : null}
              <View style={styles.previewContent}>
                <ChatBubbleSurface
                  isOwn
                  bubbleStyleId={selectedStyle.id}
                  accentHex={accent.hex}
                  theme={theme}
                  hasMediaBackdrop={hasBackdrop}
                  style={[styles.previewBubbleRight, { maxWidth: '84%' }]}
                >
                  <Text
                    style={{
                      color:
                        selectedStyle.animationKind !== 'glass'
                          ? selectedStyle.textColor
                          : '#FFFFFF',
                      fontSize: 13,
                      lineHeight: 18,
                      fontWeight: '500',
                    }}
                  >
                    Did you know you can change your bubble style and all your chats get the new look?
                  </Text>
                </ChatBubbleSurface>

                <View style={styles.incomingRow}>
                  <View style={[styles.previewAvatar, { backgroundColor: theme.border }]} />
                  <ChatBubbleSurface
                    isOwn={false}
                    accentHex={accent.hex}
                    theme={theme}
                    hasMediaBackdrop={hasBackdrop}
                    style={[styles.previewBubbleLeft, { maxWidth: '78%' }]}
                  >
                    <Text style={{ color: theme.id === 'kenya' ? '#FFFFFF' : theme.text, fontSize: 13 }}>
                      Looks awesome! I&apos;m changing mine.
                    </Text>
                  </ChatBubbleSurface>
                </View>
              </View>
            </View>

            {/* Rounded White/Dark Bottom Drawer */}
            <View
              style={[
                styles.pickerSurface,
                {
                  backgroundColor: theme.card,
                  borderTopColor: theme.border,
                },
              ]}
            >
              <View style={[styles.handle, { backgroundColor: theme.border }]} />

              <ScrollView
                ref={scrollRef}
                style={{ flex: 1 }}
                contentContainerStyle={[
                  styles.body,
                  { paddingBottom: Math.max(24, insets.bottom + 14) },
                ]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <View style={styles.suggestedHeader}>
                  <Text style={[styles.suggestedTitle, { color: theme.text }]}>Suggested</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.filterRow}
                  >
                    {FILTER_OPTIONS.map((opt) => {
                      const active = filter === opt.id;
                      return (
                        <TouchableOpacity
                          key={opt.id}
                          onPress={() => setFilter(opt.id)}
                          activeOpacity={0.8}
                          style={[
                            styles.filterChip,
                            {
                              backgroundColor: active ? theme.surface : 'transparent',
                              borderColor: active ? theme.border : 'transparent',
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.filterChipText,
                              { color: active ? theme.text : theme.muted },
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>

                {/* 3-Column Illustrated Mini-Bubble Grid */}
                <View style={styles.grid}>
                  {filteredStyles.map((item) => {
                    const selected = selectedId === item.id;
                    const equipped = currentEquippedId === item.id;
                    const unlocked = Boolean(item.isFree || isVerified || unlockedSet.has(item.id));
                    const caption = equipped
                      ? 'Active'
                      : item.isFree
                        ? 'Free'
                        : isVerified
                          ? 'Verified free'
                          : unlocked
                            ? 'Owned'
                            : `Exclusive`;

                    return (
                      <TouchableOpacity
                        key={item.id}
                        onPress={() => {
                          setSelectedId(item.id);
                          setPendingSession(null);
                          setFeedback(null);
                          if (!unlocked) {
                            setTimeout(() => {
                              scrollRef.current?.scrollToEnd({ animated: true });
                            }, 80);
                          }
                        }}
                        activeOpacity={0.82}
                        style={[
                          styles.gridTile,
                          {
                            backgroundColor: selected ? theme.surface : 'transparent',
                            borderColor: selected ? accent.hex : 'transparent',
                            borderWidth: selected ? 1.5 : 1,
                          },
                        ]}
                      >
                        <View style={styles.miniBubbleWrap}>
                          <View
                            style={[
                              styles.miniBubble,
                              item.animationKind === 'glass'
                                ? {
                                    backgroundColor: accent.hex,
                                    borderRadius: 99,
                                  }
                                : item.isIllustrated
                                  ? {
                                      backgroundColor: item.bgRgba,
                                      borderColor: item.borderRgba,
                                      borderWidth: item.borderWidth ?? 1.5,
                                      borderStyle: item.borderStyle ?? 'solid',
                                      borderRadius: Math.min(item.borderRadiusPx ?? 12, 13),
                                    }
                                  : {
                                      backgroundColor: item.bgRgba,
                                      borderColor: item.borderRgba,
                                      borderWidth: 1.5,
                                      borderRadius: 99,
                                    },
                            ]}
                          >
                            {item.isIllustrated ? (
                              <BubbleFrameDecoration kind={item.decorationKind} compact />
                            ) : null}
                          </View>
                        </View>

                        <View style={styles.tileLabelRow}>
                          {!unlocked ? <Lock size={10} color={theme.muted} /> : null}
                          <Text
                            style={[
                              styles.tileTitle,
                              { color: theme.text, opacity: unlocked ? 1 : 0.7 },
                            ]}
                            numberOfLines={1}
                          >
                            {item.shortTitle}
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.tileSub,
                            {
                              color: equipped
                                ? '#10B981'
                                : unlocked && !item.isFree
                                  ? '#0EA5E9'
                                  : theme.muted,
                              fontWeight: equipped || (!item.isFree && unlocked) ? '700' : '500',
                            },
                          ]}
                          numberOfLines={1}
                        >
                          {caption}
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
                          feedback.kind === 'ok'
                            ? 'rgba(16,185,129,0.14)'
                            : 'rgba(244,63,94,0.14)',
                        borderColor:
                          feedback.kind === 'ok'
                            ? 'rgba(16,185,129,0.35)'
                            : 'rgba(244,63,94,0.35)',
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

                {/* Inline Action / Unlock Card */}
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
                      {isEquipped ? `${selectedStyle.title} Active` : `Use ${selectedStyle.title}`}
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
                        `Approve KES ${selectedStyle.priceKes} on ${phone}.`}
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
                      style={[
                        styles.primaryBtn,
                        { backgroundColor: '#10B981', opacity: verifying ? 0.65 : 1 },
                      ]}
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
                          Unlock {selectedStyle.title}
                        </Text>
                      </View>
                      <Text style={styles.priceText}>KES {selectedStyle.priceKes}</Text>
                    </View>

                    {!user || user.isAnonymous ? (
                      <Text style={[styles.unlockSub, { color: theme.muted }]}>
                        Save your account in Settings first to unlock Exclusive chat bubbles.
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
                                  busyMethod || walletBalanceKes < selectedStyle.priceKes
                                    ? 0.45
                                    : 1,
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
  },
  fullSheet: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topActionBtn: {
    minWidth: 64,
    minHeight: 38,
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 15,
    fontWeight: '500',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  saveText: {
    fontSize: 15,
    fontWeight: '700',
  },
  previewStage: {
    minHeight: 162,
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  previewScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(2,6,23,0.2)',
  },
  previewContent: {
    paddingHorizontal: 16,
    paddingVertical: 18,
    gap: 12,
  },
  previewBubbleRight: {
    alignSelf: 'flex-end',
    borderRadius: 18,
    borderBottomRightRadius: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  incomingRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  previewAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  previewBubbleLeft: {
    borderRadius: 18,
    borderBottomLeftRadius: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  pickerSurface: {
    flex: 1,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: StyleSheet.hairlineWidth,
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
  body: {
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 14,
  },
  suggestedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  suggestedTitle: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -4,
  },
  gridTile: {
    width: '31.33%',
    marginHorizontal: '1%',
    marginBottom: 10,
    borderRadius: 16,
    paddingHorizontal: 6,
    paddingTop: 16,
    paddingBottom: 10,
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 102,
  },
  miniBubbleWrap: {
    width: '100%',
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniBubble: {
    width: '82%',
    maxWidth: 84,
    height: 32,
    position: 'relative',
    overflow: 'visible',
  },
  tileLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    marginTop: 8,
    maxWidth: '100%',
  },
  tileTitle: {
    fontSize: 11.5,
    fontWeight: '600',
    flexShrink: 1,
  },
  tileSub: {
    fontSize: 10,
    marginTop: 2,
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
