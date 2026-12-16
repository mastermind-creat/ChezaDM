import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import {
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isPaystackCheckoutUrl } from '@shared/utils/safeUrl';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useWallet } from '../context/WalletContext';

export interface TipTarget {
  id: string;
  name: string;
  username?: string;
  avatarUrl?: string;
}

interface TipModalProps {
  visible: boolean;
  target: TipTarget | null;
  token?: string | null;
  roomId?: string;
  onClose: () => void;
}

const PRESETS = [50, 100, 250, 500];

function getInitials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();
}

export default function TipModal({ visible, target, roomId, onClose }: TipModalProps) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { accent } = useTheme();
  const { wallet, initializeTip, sendTipFromWallet, verifyPaystackPayment } = useWallet();

  const [amount, setAmount] = useState('100');
  const [note, setNote] = useState('');
  const [mpesaPhone, setMpesaPhone] = useState(
    wallet?.payoutSettings.method === 'MPESA'
      ? wallet.payoutSettings.accountNumber
      : user?.phone || ''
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

  // Reset state whenever the modal opens for a target
  useEffect(() => {
    if (visible) {
      setAmount('100');
      setNote('');
      setMpesaPhone(
        wallet?.payoutSettings.method === 'MPESA'
          ? wallet.payoutSettings.accountNumber
          : user?.phone || ''
      );
      setPaymentSource('paystack');
      setError('');
      setDelivered(null);
      setResult(null);
      setOpenedCheckout(false);
      setVerifying(false);
    }
  }, [visible, target?.id, wallet?.payoutSettings.method, wallet?.payoutSettings.accountNumber, user?.phone]);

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
          setDelivered({
            amountKes: res.amountKes ?? result.amountKes,
            recipientName: res.recipientName || result.recipientName,
            reference: ref,
            source: 'PAYSTACK',
          });
        } else if (res.status === 'FAILED') {
          setError(res.message || 'Paystack reported that this tip payment failed.');
        } else if (!silentIfPending) {
          setError(
            res.message || 'Payment not confirmed yet. Complete checkout on Paystack, then tap Verify.'
          );
        }
      } catch (err) {
        if (!silentIfPending) {
          setError(err instanceof Error ? err.message : 'Could not verify Paystack payment.');
        }
      } finally {
        verifyingRef.current = false;
        setVerifying(false);
      }
    },
    [result, verifyPaystackPayment]
  );

  useEffect(() => {
    if (!visible || !openedCheckout || !result?.reference || delivered) return;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void handleVerifyPaystack(true);
      }
    });
    return () => sub.remove();
  }, [visible, openedCheckout, result?.reference, delivered, handleVerifyPaystack]);

  // Auto-poll Paystack verify while waiting for M-Pesa STK Push PIN confirmation
  useEffect(() => {
    if (!visible || result?.mode !== 'STK_PUSH' || !result?.reference || delivered) return;
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      if (attempts > 30) {
        clearInterval(timer);
        return;
      }
      void handleVerifyPaystack(true);
    }, 3000);
    return () => clearInterval(timer);
  }, [visible, result?.mode, result?.reference, delivered, handleVerifyPaystack]);

  if (!target) return null;

  const walletBalanceKes = wallet?.balanceKes ?? 0;
  const canUseWallet = Boolean(user && !user.isAnonymous && walletBalanceKes > 0);
  const numericAmount = Math.round(Number(amount));
  const amountValid = Number.isFinite(numericAmount) && numericAmount >= 10;
  const walletEnough = amountValid && walletBalanceKes >= numericAmount;

  async function startPaystackTip(mode: 'STK_PUSH' | 'CHECKOUT') {
    if (!target) return;
    if (!amountValid) {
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
      const data = await initializeTip(
        target.id,
        numericAmount,
        note.trim() || undefined,
        roomId,
        {
          phone: mode === 'STK_PUSH' ? cleanPhone : undefined,
          method: mode,
        }
      );
      if (data.status === 'SUCCESS') {
        setDelivered({
          amountKes: data.amountKes ?? numericAmount,
          recipientName: data.recipientName || target.name,
          reference: data.reference,
          source: 'PAYSTACK',
        });
      } else {
        setResult(data);
        setOpenedCheckout(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start M-Pesa STK tip.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSend() {
    if (!target) return;
    if (!amountValid) {
      setError('Enter an amount of at least KES 10.');
      return;
    }

    if (paymentSource === 'wallet') {
      if (!canUseWallet || !walletEnough) {
        setError('Insufficient wallet balance for this amount.');
        return;
      }
      setLoading(true);
      setError('');
      try {
        const res = await sendTipFromWallet(
          target.id,
          numericAmount,
          note.trim() || undefined,
          roomId
        );
        setDelivered({
          amountKes: res.amountKes,
          recipientName: res.recipientName,
          reference: res.reference,
          source: 'WALLET',
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send wallet tip.');
      } finally {
        setLoading(false);
      }
      return;
    }

    await startPaystackTip('STK_PUSH');
  }

  async function handleOpenCheckoutUrl() {
    const url = result?.authorizationUrl;
    if (!url || !isPaystackCheckoutUrl(url)) {
      setError('The payment URL returned did not match a verified Paystack checkout domain.');
      return;
    }
    setOpenedCheckout(true);
    await Linking.openURL(url);
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        style={{ flex: 1, justifyContent: 'flex-end' }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />

        <View style={[styles.sheet, { paddingBottom: Math.max(28, insets.bottom + 14) }]}>
          <View style={styles.handle} />

          {/* Header row */}
          <View style={styles.headerRow}>
            <View style={styles.headerLeft}>
              {target.avatarUrl ? (
                <Image
                  source={{ uri: target.avatarUrl }}
                  style={styles.avatar}
                  contentFit="cover"
                />
              ) : (
                <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: accent.hex }]}>
                  <Text style={styles.avatarInitials}>{getInitials(target.name)}</Text>
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.headerTitle} numberOfLines={1}>
                  Tip {target.name}
                </Text>
                <Text style={styles.headerSub} numberOfLines={1}>
                  {target.username ? `@${target.username} · ` : ''}
                  {paymentSource === 'wallet'
                    ? 'Instant Wallet Transfer (KES)'
                    : 'M-Pesa STK Push · Paystack (KES)'}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={8} style={styles.closeBtn}>
              <X size={18} color="#94A3B8" />
            </TouchableOpacity>
          </View>

          {delivered ? (
            <View style={{ gap: 14 }}>
              <View style={styles.deliveredCard}>
                <CheckCircle2 size={32} color="#10B981" />
                <Text style={styles.deliveredTitle}>Tip Delivered!</Text>
                <Text style={styles.deliveredCopy}>
                  KES {delivered.amountKes.toLocaleString()} credited to {delivered.recipientName}'s
                  wallet via {delivered.source === 'WALLET' ? 'ChezaDM Wallet' : 'Paystack'}.
                </Text>
                {delivered.reference ? (
                  <Text style={styles.refText}>Ref: {delivered.reference}</Text>
                ) : null}
              </View>
              <TouchableOpacity
                style={[styles.sendBtn, { backgroundColor: accent.hex }]}
                onPress={onClose}
                activeOpacity={0.85}
              >
                <Text style={styles.sendBtnText}>Done</Text>
              </TouchableOpacity>
            </View>
          ) : result ? (
            <View style={{ gap: 12 }}>
              {result.configured && result.mode === 'STK_PUSH' ? (
                <>
                  <View style={styles.stkCard}>
                    <View style={styles.checkoutBadgeRow}>
                      <Smartphone size={16} color="#10B981" />
                      <Text style={styles.checkoutBadgeText}>M-Pesa STK Push Sent</Text>
                    </View>
                    <Text style={styles.checkoutDesc}>
                      {result.displayText ||
                        `Check ${result.phone || mpesaPhone} and enter your M-Pesa PIN to tip ${result.recipientName} KES ${result.amountKes.toLocaleString()}.`}
                    </Text>
                    <Text style={styles.helperText}>
                      Note: The M-Pesa prompt shows Paystack as our payment processor for ChezaDM.
                    </Text>
                    {result.reference ? (
                      <Text style={styles.refText}>Ref: {result.reference}</Text>
                    ) : null}
                    <View style={styles.stkWaitRow}>
                      <ActivityIndicator size="small" color="#10B981" />
                      <Text style={styles.stkWaitText}>Waiting for M-Pesa confirmation...</Text>
                    </View>
                  </View>

                  {result.reference ? (
                    <TouchableOpacity
                      style={[styles.sendBtn, { backgroundColor: '#10B981' }, verifying && { opacity: 0.65 }]}
                      disabled={verifying}
                      onPress={() => void handleVerifyPaystack(false)}
                      activeOpacity={0.85}
                    >
                      {verifying ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <CheckCircle2 size={16} color="#ffffff" />
                      )}
                      <Text style={styles.sendBtnText}>
                        {verifying ? 'Checking M-Pesa...' : "I've Entered PIN · Verify Now"}
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  <TouchableOpacity
                    style={styles.ghostBtn}
                    onPress={() => {
                      setResult(null);
                      setError('');
                    }}
                  >
                    <Text style={styles.ghostBtnText}>Change number or amount</Text>
                  </TouchableOpacity>
                </>
              ) : result.configured &&
                result.authorizationUrl &&
                isPaystackCheckoutUrl(result.authorizationUrl) ? (
                <>
                  <View style={styles.checkoutCard}>
                    <View style={styles.checkoutBadgeRow}>
                      <ShieldCheck size={16} color="#10B981" />
                      <Text style={styles.checkoutBadgeText}>Paystack checkout ready</Text>
                    </View>
                    <Text style={styles.checkoutDesc}>
                      Tip of KES {result.amountKes.toLocaleString()} for {result.recipientName}.
                    </Text>
                    {result.reference ? (
                      <Text style={styles.refText}>Ref: {result.reference}</Text>
                    ) : null}
                  </View>

                  <TouchableOpacity
                    style={[styles.sendBtn, { backgroundColor: accent.hex }]}
                    onPress={() => void handleOpenCheckoutUrl()}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.sendBtnText}>
                      Complete KES {result.amountKes.toLocaleString()} on Paystack
                    </Text>
                    <ExternalLink size={16} color="#ffffff" />
                  </TouchableOpacity>

                  {result.reference ? (
                    <TouchableOpacity
                      style={[styles.verifyBtn, verifying && { opacity: 0.6 }]}
                      disabled={verifying}
                      onPress={() => void handleVerifyPaystack(false)}
                      activeOpacity={0.85}
                    >
                      {verifying ? (
                        <ActivityIndicator size="small" color="#10B981" />
                      ) : (
                        <CheckCircle2 size={16} color="#10B981" />
                      )}
                      <Text style={styles.verifyBtnText}>
                        {verifying ? 'Verifying payment...' : "I've Paid · Verify & Credit"}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </>
              ) : result.configured && result.authorizationUrl ? (
                <View style={styles.blockedCard}>
                  <Text style={styles.blockedTitle}>Blocked unexpected checkout link</Text>
                  <Text style={styles.blockedCopy}>
                    The payment URL returned did not match a verified Paystack checkout domain.
                  </Text>
                </View>
              ) : (
                <View style={styles.checkoutCard}>
                  <Text style={styles.unconfiguredTitle}>Paystack keys not configured yet</Text>
                  <Text style={styles.checkoutDesc}>
                    {result.message ||
                      'Add PAYSTACK_SECRET_KEY in your server environment to enable live KES checkout.'}
                  </Text>
                </View>
              )}

              {error ? <Text style={styles.errorText}>{error}</Text> : null}

              <TouchableOpacity style={styles.closeOutlineBtn} onPress={onClose}>
                <Text style={styles.closeOutlineText}>Close</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View>
              {canUseWallet && (
                <View style={styles.sourceToggle}>
                  <TouchableOpacity
                    style={[
                      styles.sourceBtn,
                      paymentSource === 'paystack' && { backgroundColor: '#10B981' },
                    ]}
                    onPress={() => {
                      setPaymentSource('paystack');
                      setError('');
                    }}
                    activeOpacity={0.8}
                  >
                    <Smartphone
                      size={14}
                      color={paymentSource === 'paystack' ? '#ffffff' : '#64748B'}
                    />
                    <Text
                      style={[
                        styles.sourceBtnText,
                        paymentSource === 'paystack' && styles.sourceBtnTextActive,
                      ]}
                    >
                      M-Pesa STK
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.sourceBtn,
                      paymentSource === 'wallet' && { backgroundColor: accent.hex },
                    ]}
                    onPress={() => {
                      setPaymentSource('wallet');
                      setError('');
                    }}
                    activeOpacity={0.8}
                  >
                    <Wallet
                      size={14}
                      color={paymentSource === 'wallet' ? '#ffffff' : '#64748B'}
                    />
                    <Text
                      style={[
                        styles.sourceBtnText,
                        paymentSource === 'wallet' && styles.sourceBtnTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      Wallet · KES {walletBalanceKes.toLocaleString()}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              <View style={styles.presets}>
                {PRESETS.map((p) => {
                  const selected = numericAmount === p;
                  return (
                    <TouchableOpacity
                      key={p}
                      style={[
                        styles.presetBtn,
                        selected && { backgroundColor: accent.hex, borderColor: accent.hex },
                      ]}
                      onPress={() => setAmount(String(p))}
                      activeOpacity={0.75}
                    >
                      <Text style={[styles.presetText, selected && styles.presetTextActive]}>
                        KES {p}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.label}>Amount (KES)</Text>
              <TextInput
                style={styles.amountInput}
                value={amount}
                onChangeText={(v) => setAmount(v.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                placeholder="100"
                placeholderTextColor="#64748B"
                maxLength={7}
              />
              {paymentSource === 'wallet' && !walletEnough && numericAmount >= 10 && (
                <Text style={styles.warnText}>
                  Wallet balance is KES {walletBalanceKes.toLocaleString()}. Switch to M-Pesa STK or lower amount.
                </Text>
              )}

              {paymentSource === 'paystack' && (
                <View style={{ marginTop: 12 }}>
                  <Text style={styles.label}>M-Pesa Phone Number (STK Push)</Text>
                  <TextInput
                    style={styles.phoneInput}
                    value={mpesaPhone}
                    onChangeText={setMpesaPhone}
                    keyboardType="phone-pad"
                    placeholder="0712345678 or 254712345678"
                    placeholderTextColor="#64748B"
                    maxLength={16}
                  />
                  <Text style={styles.helperText}>
                    Your M-Pesa PIN prompt may display Paystack for this ChezaDM tip.
                  </Text>
                </View>
              )}

              <Text style={[styles.label, { marginTop: 12 }]}>Note (optional)</Text>
              <TextInput
                style={styles.noteInput}
                value={note}
                onChangeText={setNote}
                placeholder="Coffee, data bundles, or appreciation…"
                placeholderTextColor="#64748B"
                maxLength={120}
              />

              {error ? <Text style={styles.errorText}>{error}</Text> : null}

              <TouchableOpacity
                style={[
                  styles.sendBtn,
                  { backgroundColor: paymentSource === 'wallet' ? accent.hex : '#10B981' },
                  (!amountValid || loading || (paymentSource === 'wallet' && !walletEnough)) &&
                    styles.sendBtnDisabled,
                ]}
                onPress={() => void handleSend()}
                disabled={!amountValid || loading || (paymentSource === 'wallet' && !walletEnough)}
                activeOpacity={0.85}
              >
                {loading ? (
                  <ActivityIndicator color="#ffffff" size="small" />
                ) : (
                  <>
                    {paymentSource === 'wallet' ? (
                      <Wallet size={16} color="#ffffff" />
                    ) : (
                      <Smartphone size={16} color="#ffffff" />
                    )}
                    <Text style={styles.sendBtnText}>
                      {paymentSource === 'wallet'
                        ? `Send KES ${amountValid ? numericAmount.toLocaleString() : '0'} from Wallet`
                        : `Send KES ${amountValid ? numericAmount.toLocaleString() : '—'} via M-Pesa STK`}
                    </Text>
                  </>
                )}
              </TouchableOpacity>

              {paymentSource === 'paystack' && (
                <TouchableOpacity
                  style={styles.ghostBtn}
                  disabled={!amountValid || loading}
                  onPress={() => void startPaystackTip('CHECKOUT')}
                >
                  <Text style={styles.ghostBtnText}>
                    Or pay with Card / Paystack Checkout link
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  sheet: {
    backgroundColor: '#0B111E',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    borderTopWidth: 1,
    borderColor: '#1B273E',
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#1B273E',
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  headerTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  headerSub: {
    color: '#64748B',
    fontSize: 12,
    marginTop: 1,
  },
  closeBtn: {
    padding: 6,
  },
  sourceToggle: {
    flexDirection: 'row',
    backgroundColor: '#131C2E',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1B273E',
    padding: 4,
    gap: 4,
    marginBottom: 14,
  },
  sourceBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
  },
  sourceBtnText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '700',
  },
  sourceBtnTextActive: {
    color: '#ffffff',
  },
  presets: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  presetBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#131C2E',
    borderWidth: 1,
    borderColor: '#1B273E',
    alignItems: 'center',
  },
  presetText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '700',
  },
  presetTextActive: {
    color: '#ffffff',
  },
  label: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 6,
  },
  amountInput: {
    backgroundColor: '#131C2E',
    borderWidth: 1,
    borderColor: '#1B273E',
    borderRadius: 12,
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '700',
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  warnText: {
    color: '#F59E0B',
    fontSize: 11,
    marginTop: 6,
  },
  noteInput: {
    backgroundColor: '#131C2E',
    borderWidth: 1,
    borderColor: '#1B273E',
    borderRadius: 12,
    color: '#ffffff',
    fontSize: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 16,
  },
  phoneInput: {
    backgroundColor: '#131C2E',
    borderWidth: 1,
    borderColor: '#1B273E',
    borderRadius: 12,
    color: '#ffffff',
    fontSize: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  helperText: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 5,
    lineHeight: 16,
  },
  stkCard: {
    padding: 14,
    borderRadius: 14,
    backgroundColor: 'rgba(16,185,129,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.35)',
    gap: 6,
  },
  stkWaitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  stkWaitText: {
    color: '#10B981',
    fontSize: 11,
    fontWeight: '600',
  },
  ghostBtn: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  ghostBtnText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  errorText: {
    color: '#E11D48',
    fontSize: 12,
    marginBottom: 10,
  },
  sendBtn: {
    borderRadius: 14,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  sendBtnDisabled: {
    opacity: 0.5,
  },
  sendBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  deliveredCard: {
    padding: 18,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.35)',
    backgroundColor: 'rgba(16,185,129,0.12)',
    alignItems: 'center',
    gap: 8,
  },
  deliveredTitle: {
    color: '#10B981',
    fontSize: 15,
    fontWeight: '700',
  },
  deliveredCopy: {
    color: '#E2E8F0',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  checkoutCard: {
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#131C2E',
    borderWidth: 1,
    borderColor: '#1B273E',
    gap: 6,
  },
  checkoutBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  checkoutBadgeText: {
    color: '#10B981',
    fontSize: 13,
    fontWeight: '700',
  },
  checkoutDesc: {
    color: '#CBD5E1',
    fontSize: 12,
    lineHeight: 18,
  },
  refText: {
    color: '#64748B',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  verifyBtn: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1B273E',
    backgroundColor: '#131C2E',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  verifyBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  blockedCard: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(225,29,72,0.35)',
    backgroundColor: 'rgba(225,29,72,0.1)',
    gap: 4,
  },
  blockedTitle: {
    color: '#E11D48',
    fontSize: 13,
    fontWeight: '700',
  },
  blockedCopy: {
    color: '#E2E8F0',
    fontSize: 12,
    lineHeight: 18,
  },
  unconfiguredTitle: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  closeOutlineBtn: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1B273E',
    backgroundColor: '#131C2E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeOutlineText: {
    color: '#94A3B8',
    fontSize: 13,
    fontWeight: '700',
  },
});
