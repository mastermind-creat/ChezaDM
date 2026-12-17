import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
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
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Coins,
  Crown,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MONETIZATION_PRICING } from '@shared/constants/videoThemes';
import type {
  PaystackBankOption,
  WalletPayoutMethod,
  WalletTransactionItem,
} from '@shared/types';
import { isPaystackCheckoutUrl } from '@shared/utils/safeUrl';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useWallet } from '../context/WalletContext';
import MonetizationModal from './MonetizationModal';
import VerifiedBadge from './VerifiedBadge';

interface WalletModalProps {
  visible: boolean;
  onClose: () => void;
}

type WalletTab = 'overview' | 'topup' | 'withdraw';

const TOPUP_PRESETS = [50, 100, 250, 500, 1000] as const;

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
    case 'PURCHASE':
      return tx.description || 'ChezaDM Store purchase';
    case 'WITHDRAWAL':
      return 'Wallet withdrawal';
    case 'WITHDRAWAL_REFUND':
      return 'Withdrawal refund';
    default:
      return tx.description || 'Wallet transaction';
  }
}

export default function WalletModal({ visible, onClose }: WalletModalProps) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { accent } = useTheme();
  const {
    wallet,
    transactions,
    loading: walletLoading,
    monetization,
    refreshWallet,
    initializeWalletTopup,
    verifyPaystackPayment,
    listPaystackBanks,
    saveWalletPayoutSettings,
    withdrawWalletFunds,
  } = useWallet();

  const [activeTab, setActiveTab] = useState<WalletTab>('overview');
  const [refreshing, setRefreshing] = useState(false);
  const [showMonetization, setShowMonetization] = useState(false);

  // Top-up state
  const [topupAmount, setTopupAmount] = useState('250');
  const [topupPhone, setTopupPhone] = useState(
    wallet?.payoutSettings.method === 'MPESA'
      ? wallet.payoutSettings.accountNumber
      : user?.phone || ''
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

  // Payout state
  const [payoutMethod, setPayoutMethod] = useState<WalletPayoutMethod>(
    wallet?.payoutSettings.method === 'BANK' ? 'BANK' : 'MPESA'
  );
  const [payoutAccountName, setPayoutAccountName] = useState(
    wallet?.payoutSettings.accountName || user?.name || ''
  );
  const [payoutAccountNumber, setPayoutAccountNumber] = useState(
    wallet?.payoutSettings.accountNumber || user?.phone || ''
  );
  const [payoutBankCode, setPayoutBankCode] = useState(
    wallet?.payoutSettings.bankCode && wallet.payoutSettings.bankCode !== 'MPESA'
      ? wallet.payoutSettings.bankCode
      : ''
  );
  const [banks, setBanks] = useState<PaystackBankOption[]>([]);
  const [banksLoading, setBanksLoading] = useState(false);
  const [bankPickerOpen, setBankPickerOpen] = useState(false);
  const [bankSearch, setBankSearch] = useState('');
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
    if (!visible || !user || user.isAnonymous) return;
    void refreshWallet();
  }, [visible, user, refreshWallet]);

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
    if (!visible || activeTab !== 'withdraw' || payoutMethod !== 'BANK' || banks.length > 0) return;
    let cancelled = false;
    setBanksLoading(true);
    listPaystackBanks()
      .then((list) => {
        if (cancelled) return;
        const bankOnly = list.filter((b) => b.type === 'BANK');
        setBanks(bankOnly);
        if (!payoutBankCode && bankOnly.length > 0) {
          setPayoutBankCode(bankOnly[0].code);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setBanksLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, activeTab, payoutMethod, banks.length, listPaystackBanks, payoutBankCode]);

  const bankOptions = useMemo(() => banks.filter((b) => b.type === 'BANK'), [banks]);
  const selectedBank = useMemo(
    () => bankOptions.find((b) => b.code === payoutBankCode) ?? null,
    [bankOptions, payoutBankCode]
  );
  const filteredBanks = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    if (!q) return bankOptions;
    return bankOptions.filter(
      (b) => b.name.toLowerCase().includes(q) || b.code.toLowerCase().includes(q)
    );
  }, [bankOptions, bankSearch]);

  const handleManualRefresh = async () => {
    if (refreshing) return;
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
          setTopupVerifiedMessage(
            `KES ${(res.amountKes ?? topupSession.amountKes).toLocaleString()} added to your wallet.`
          );
          setTopupSession(null);
          setTopupOpenedLink(false);
          await refreshWallet().catch(() => {});
        } else if (res.status === 'FAILED') {
          setTopupError(res.message || 'Paystack reported that this top-up failed.');
          setTopupSession(null);
          setTopupOpenedLink(false);
        } else if (!silentIfPending) {
          setTopupError(
            res.message || 'Payment not confirmed yet. Finish checkout on Paystack, then tap Verify again.'
          );
        }
      } catch (err) {
        if (!silentIfPending) {
          setTopupError(err instanceof Error ? err.message : 'Unable to verify Paystack top-up.');
        }
      } finally {
        verifyingRef.current = false;
        setTopupVerifying(false);
      }
    },
    [topupSession, verifyPaystackPayment, refreshWallet]
  );

  // Auto-verify when returning to the app after Paystack browser checkout
  useEffect(() => {
    if (!visible || !topupOpenedLink || !topupSession?.reference || topupVerifiedMessage) return;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void handleVerifyTopup(true);
      }
    });
    return () => sub.remove();
  }, [visible, topupOpenedLink, topupSession?.reference, topupVerifiedMessage, handleVerifyTopup]);

  // Auto-poll Paystack verify while waiting for M-Pesa STK Push PIN confirmation
  useEffect(() => {
    if (!visible || topupSession?.mode !== 'STK_PUSH' || !topupSession?.reference || topupVerifiedMessage) {
      return;
    }
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      if (attempts > 30) {
        clearInterval(timer);
        return;
      }
      void handleVerifyTopup(true);
    }, 3000);
    return () => clearInterval(timer);
  }, [visible, topupSession?.mode, topupSession?.reference, topupVerifiedMessage, handleVerifyTopup]);

  async function handleStartTopup(mode: 'STK_PUSH' | 'CHECKOUT' = 'STK_PUSH') {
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
    } catch (err) {
      setTopupError(err instanceof Error ? err.message : 'Could not start M-Pesa STK Push top-up.');
    } finally {
      setTopupBusy(false);
    }
  }

  async function handleOpenTopupCheckout() {
    const url = topupSession?.authorizationUrl;
    if (!url || !isPaystackCheckoutUrl(url)) {
      setTopupError('Blocked unexpected Paystack checkout domain.');
      return;
    }
    setTopupOpenedLink(true);
    await Linking.openURL(url);
  }

  async function handleSavePayout() {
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
      setPayoutFeedback({ kind: 'ok', text: 'Payout destination saved.' });
    } catch (err) {
      setPayoutFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not save payout settings.',
      });
    } finally {
      setSavingPayout(false);
    }
  }

  async function handleWithdraw() {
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
      setWithdrawAmount('');
      setWithdrawFeedback({
        kind: 'ok',
        text: `Withdrawal of KES ${numeric.toLocaleString()} initiated (${res.status.toLowerCase()} · ${res.reference}).`,
      });
    } catch (err) {
      setWithdrawFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Withdrawal failed.',
      });
    } finally {
      setWithdrawing(false);
    }
  }

  const balanceKes = wallet?.balanceKes ?? 0;
  const pendingKes = wallet?.pendingKes ?? 0;
  const payoutConfigured = Boolean(
    wallet?.payoutSettings?.method && wallet?.payoutSettings?.accountNumber
  );

  return (
    <>
      <Modal
        visible={visible && !showMonetization && !bankPickerOpen}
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

        <View style={[styles.sheet, { paddingBottom: Math.max(20, insets.bottom + 12) }]}>
          <View style={styles.handle} />

          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.walletIconBox}>
                <Wallet size={20} color="#10B981" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.headerTitle}>ChezaDM Wallet</Text>
                <Text style={styles.headerSub} numberOfLines={1}>
                  Receive tips, tip friends & withdraw via Paystack (KES)
                </Text>
              </View>
            </View>
            <View style={styles.headerActions}>
              {!user?.isAnonymous && (
                <TouchableOpacity
                  onPress={handleManualRefresh}
                  disabled={refreshing || walletLoading}
                  style={styles.iconBtn}
                  hitSlop={8}
                >
                  {refreshing || walletLoading ? (
                    <ActivityIndicator size="small" color="#94A3B8" />
                  ) : (
                    <RefreshCw size={17} color="#94A3B8" />
                  )}
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={onClose} style={styles.iconBtn} hitSlop={8}>
                <X size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>
          </View>

          {user?.isAnonymous ? (
            <View style={styles.guestBox}>
              <View style={styles.guestIconBox}>
                <ShieldCheck size={24} color="#F59E0B" />
              </View>
              <Text style={styles.guestTitle}>Save your account to activate your wallet</Text>
              <Text style={styles.guestCopy}>
                Guest sessions cannot receive or hold KES tip funds. Open Settings and save a
                username and password to unlock your wallet.
              </Text>
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: accent.hex }]}
                onPress={onClose}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryBtnText}>Got it</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {/* Balance Hero */}
              <View style={styles.heroCard}>
                <View style={styles.heroTop}>
                  <View>
                    <Text style={styles.heroOverline}>AVAILABLE BALANCE</Text>
                    <Text style={styles.heroBalance}>KES {balanceKes.toLocaleString()}</Text>
                    {pendingKes > 0 && (
                      <Text style={styles.heroPending}>
                        KES {pendingKes.toLocaleString()} withdrawal processing
                      </Text>
                    )}
                  </View>
                  <View style={styles.statusRow}>
                    <ShieldCheck
                      size={14}
                      color={wallet?.paystackConfigured ? '#10B981' : '#F59E0B'}
                    />
                    <Text
                      style={[
                        styles.statusText,
                        { color: wallet?.paystackConfigured ? '#10B981' : '#F59E0B' },
                      ]}
                    >
                      {wallet?.paystackConfigured ? 'Paystack live' : 'Setup pending'}
                    </Text>
                  </View>
                </View>

                <Text style={styles.heroStats}>
                  Received KES {(wallet?.totalReceivedKes ?? 0).toLocaleString()} · Sent KES{' '}
                  {(wallet?.totalSentKes ?? 0).toLocaleString()} · Withdrawn KES{' '}
                  {(wallet?.totalWithdrawnKes ?? 0).toLocaleString()}
                </Text>

                {/* Tabs */}
                <View style={styles.tabBar}>
                  {(
                    [
                      { id: 'overview', label: 'Activity' },
                      { id: 'topup', label: 'Top Up' },
                      { id: 'withdraw', label: 'Withdraw' },
                    ] as const
                  ).map((tab) => {
                    const selected = activeTab === tab.id;
                    return (
                      <TouchableOpacity
                        key={tab.id}
                        onPress={() => setActiveTab(tab.id)}
                        style={[
                          styles.tabBtn,
                          selected && { backgroundColor: accent.hex },
                        ]}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.tabText, selected && styles.tabTextActive]}>
                          {tab.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Tab Content */}
              <ScrollView
                style={styles.body}
                contentContainerStyle={styles.bodyContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {activeTab === 'overview' && (
                  <View style={{ gap: 14 }}>
                    <View style={styles.quickRow}>
                      <TouchableOpacity
                        style={[styles.quickPrimaryBtn, { backgroundColor: accent.hex }]}
                        onPress={() => setActiveTab('topup')}
                        activeOpacity={0.85}
                      >
                        <ArrowDownLeft size={16} color="#ffffff" />
                        <Text style={styles.quickPrimaryText}>Top Up via Paystack</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.quickSecondaryBtn}
                        onPress={() => setActiveTab('withdraw')}
                        activeOpacity={0.85}
                      >
                        <ArrowUpRight size={16} color="#10B981" />
                        <Text style={styles.quickSecondaryText}>Withdraw Funds</Text>
                      </TouchableOpacity>
                    </View>

                    {/* ChezaDM Verified Pass / Profit Account Card */}
                    <TouchableOpacity
                      style={styles.verifiedPromoCard}
                      onPress={() => setShowMonetization(true)}
                      activeOpacity={0.85}
                    >
                      <View style={styles.verifiedPromoIcon}>
                        {monetization?.isVerified || user?.isVerified ? (
                          <VerifiedBadge size="md" />
                        ) : (
                          <Crown size={18} color="#F59E0B" />
                        )}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.verifiedPromoTitle}>
                          {monetization?.isVerified || user?.isVerified
                            ? 'ChezaDM Verified Active'
                            : `ChezaDM Verified Pass · KES ${MONETIZATION_PRICING.VERIFIED_BADGE_KES}/30d`}
                        </Text>
                        <Text style={styles.verifiedPromoSub} numberOfLines={1}>
                          {monetization?.platformRevenue
                            ? `ChezaDM Profit Account: KES ${monetization.platformRevenue.totalKes.toLocaleString()}`
                            : 'All 8 video themes + 7-day room boosts free'}
                        </Text>
                      </View>
                      <Text style={styles.verifiedPromoAction}>
                        {monetization?.isVerified || user?.isVerified ? 'Manage' : 'Get Verified'}
                      </Text>
                    </TouchableOpacity>

                    <View style={styles.txHeaderRow}>
                      <Text style={styles.sectionLabel}>RECENT TRANSACTIONS</Text>
                      <Text style={styles.txCount}>
                        {transactions.length} {transactions.length === 1 ? 'entry' : 'entries'}
                      </Text>
                    </View>

                    {walletLoading && transactions.length === 0 ? (
                      <View style={styles.centerSpinner}>
                        <ActivityIndicator color={accent.hex} />
                      </View>
                    ) : transactions.length === 0 ? (
                      <View style={styles.emptyCard}>
                        <Coins size={26} color="#64748B" />
                        <Text style={styles.emptyTitle}>No wallet activity yet</Text>
                        <Text style={styles.emptyCopy}>
                          Tips you receive from friends or top-ups via Paystack appear here automatically.
                        </Text>
                      </View>
                    ) : (
                      transactions.map((tx) => {
                        const isCredit = tx.direction === 'CREDIT';
                        return (
                          <View key={tx.id} style={styles.txRow}>
                            <View
                              style={[
                                styles.txIconBox,
                                {
                                  backgroundColor: isCredit
                                    ? 'rgba(16,185,129,0.14)'
                                    : 'rgba(100,116,139,0.16)',
                                },
                              ]}
                            >
                              {isCredit ? (
                                <ArrowDownLeft size={16} color="#10B981" />
                              ) : (
                                <ArrowUpRight size={16} color="#94A3B8" />
                              )}
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.txTitle} numberOfLines={1}>
                                {getTxTitle(tx)}
                              </Text>
                              <Text style={styles.txMeta} numberOfLines={1}>
                                {tx.source === 'PAYSTACK' ? 'Paystack' : 'Wallet'} ·{' '}
                                {formatTxTimestamp(tx.createdAt)}
                                {tx.status !== 'COMPLETED' ? ` · ${tx.status.toLowerCase()}` : ''}
                              </Text>
                            </View>
                            <View style={{ alignItems: 'flex-end' }}>
                              <Text
                                style={[
                                  styles.txAmount,
                                  { color: isCredit ? '#10B981' : '#ffffff' },
                                ]}
                              >
                                {isCredit ? '+' : '-'}KES {tx.amountKes.toLocaleString()}
                              </Text>
                              <Text style={styles.txBalanceAfter}>
                                Bal KES {tx.balanceAfterKes.toLocaleString()}
                              </Text>
                            </View>
                          </View>
                        );
                      })
                    )}
                  </View>
                )}

                {activeTab === 'topup' && (
                  <View style={{ gap: 14 }}>
                    {topupVerifiedMessage ? (
                      <View style={styles.successBanner}>
                        <CheckCircle2 size={18} color="#10B981" />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.successBannerTitle}>Top-up credited</Text>
                          <Text style={styles.successBannerText}>{topupVerifiedMessage}</Text>
                        </View>
                      </View>
                    ) : null}

                    {topupSession ? (
                      <View style={{ gap: 12 }}>
                        {topupSession.configured && topupSession.mode === 'STK_PUSH' ? (
                          <>
                            <View style={styles.stkCard}>
                              <View style={styles.sessionBadgeRow}>
                                <Smartphone size={16} color="#10B981" />
                                <Text style={styles.sessionBadgeText}>M-Pesa STK Push Sent</Text>
                              </View>
                              <Text style={styles.sessionDesc}>
                                {topupSession.displayText ||
                                  `Check ${topupSession.phone || topupPhone} and enter your M-Pesa PIN to top up KES ${topupSession.amountKes.toLocaleString()}.`}
                              </Text>
                              <Text style={styles.helperText}>
                                Note: The M-Pesa prompt shows Paystack as our payment processor for ChezaDM.
                              </Text>
                              {topupSession.reference ? (
                                <Text style={styles.sessionRef}>Ref: {topupSession.reference}</Text>
                              ) : null}
                              <View style={styles.stkWaitRow}>
                                <ActivityIndicator size="small" color="#10B981" />
                                <Text style={styles.stkWaitText}>
                                  Waiting for M-Pesa confirmation...
                                </Text>
                              </View>
                            </View>

                            <TouchableOpacity
                              style={[styles.primaryBtn, { backgroundColor: '#10B981' }, topupVerifying && { opacity: 0.65 }]}
                              disabled={topupVerifying}
                              onPress={() => void handleVerifyTopup(false)}
                              activeOpacity={0.85}
                            >
                              {topupVerifying ? (
                                <ActivityIndicator size="small" color="#ffffff" />
                              ) : (
                                <CheckCircle2 size={16} color="#ffffff" />
                              )}
                              <Text style={styles.primaryBtnText}>
                                {topupVerifying ? 'Checking M-Pesa...' : "I've Entered PIN · Verify Now"}
                              </Text>
                            </TouchableOpacity>
                          </>
                        ) : topupSession.configured &&
                          topupSession.authorizationUrl &&
                          isPaystackCheckoutUrl(topupSession.authorizationUrl) ? (
                          <>
                            <View style={styles.sessionBox}>
                              <View style={styles.sessionBadgeRow}>
                                <ShieldCheck size={16} color="#10B981" />
                                <Text style={styles.sessionBadgeText}>Paystack checkout ready</Text>
                              </View>
                              <Text style={styles.sessionDesc}>
                                Top up KES {topupSession.amountKes.toLocaleString()} with M-Pesa or Card.
                              </Text>
                              {topupSession.reference ? (
                                <Text style={styles.sessionRef}>Ref: {topupSession.reference}</Text>
                              ) : null}
                            </View>

                            <TouchableOpacity
                              style={[styles.primaryBtn, { backgroundColor: accent.hex }]}
                              onPress={() => void handleOpenTopupCheckout()}
                              activeOpacity={0.85}
                            >
                              <Text style={styles.primaryBtnText}>
                                Pay KES {topupSession.amountKes.toLocaleString()} on Paystack
                              </Text>
                              <ExternalLink size={15} color="#ffffff" />
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={styles.secondaryBtn}
                              disabled={topupVerifying}
                              onPress={() => void handleVerifyTopup(false)}
                              activeOpacity={0.85}
                            >
                              {topupVerifying ? (
                                <ActivityIndicator size="small" color="#10B981" />
                              ) : (
                                <CheckCircle2 size={16} color="#10B981" />
                              )}
                              <Text style={styles.secondaryBtnText}>
                                {topupVerifying ? 'Verifying payment...' : "I've Completed Payment · Verify"}
                              </Text>
                            </TouchableOpacity>
                          </>
                        ) : (
                          <View style={styles.sessionBox}>
                            <Text style={styles.emptyTitle}>Paystack not configured yet</Text>
                            <Text style={styles.emptyCopy}>
                              {topupSession.message ||
                                'Add PAYSTACK_SECRET_KEY in your server environment to enable live KES top-ups.'}
                            </Text>
                          </View>
                        )}

                        {topupError ? <Text style={styles.errorText}>{topupError}</Text> : null}

                        <TouchableOpacity
                          onPress={() => {
                            setTopupSession(null);
                            setTopupOpenedLink(false);
                            setTopupError('');
                          }}
                          style={styles.ghostBtn}
                        >
                          <Text style={styles.ghostBtnText}>Change number or amount</Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <View style={{ gap: 14 }}>
                        <View>
                          <Text style={styles.inputLabel}>Quick top-up amounts (KES)</Text>
                          <View style={styles.presetRow}>
                            {TOPUP_PRESETS.map((preset) => {
                              const selected = Number(topupAmount) === preset;
                              return (
                                <TouchableOpacity
                                  key={preset}
                                  style={[
                                    styles.presetChip,
                                    selected && {
                                      backgroundColor: accent.hex,
                                      borderColor: accent.hex,
                                    },
                                  ]}
                                  onPress={() => setTopupAmount(String(preset))}
                                  activeOpacity={0.8}
                                >
                                  <Text
                                    style={[styles.presetText, selected && styles.presetTextActive]}
                                  >
                                    {preset}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        </View>

                        <View>
                          <Text style={styles.inputLabel}>Amount (KES)</Text>
                          <TextInput
                            style={styles.amountInput}
                            value={topupAmount}
                            onChangeText={(v) => setTopupAmount(v.replace(/[^0-9]/g, ''))}
                            keyboardType="number-pad"
                            placeholder="250"
                            placeholderTextColor="#64748B"
                            maxLength={6}
                          />
                        </View>

                        <View>
                          <Text style={styles.inputLabel}>M-Pesa Phone Number (STK Push)</Text>
                          <TextInput
                            style={styles.textInput}
                            value={topupPhone}
                            onChangeText={setTopupPhone}
                            keyboardType="phone-pad"
                            placeholder="0712345678 or 254712345678"
                            placeholderTextColor="#64748B"
                            maxLength={16}
                          />
                          <Text style={styles.helperText}>
                            Your M-Pesa PIN prompt may display Paystack for this ChezaDM top-up.
                          </Text>
                        </View>

                        {topupError ? <Text style={styles.errorText}>{topupError}</Text> : null}

                        <TouchableOpacity
                          style={[
                            styles.primaryBtn,
                            { backgroundColor: '#10B981' },
                            topupBusy && { opacity: 0.6 },
                          ]}
                          onPress={() => void handleStartTopup('STK_PUSH')}
                          disabled={topupBusy}
                          activeOpacity={0.85}
                        >
                          {topupBusy ? (
                            <ActivityIndicator size="small" color="#ffffff" />
                          ) : (
                            <Smartphone size={16} color="#ffffff" />
                          )}
                          <Text style={styles.primaryBtnText}>
                            Send M-Pesa STK Push (KES{' '}
                            {Number(topupAmount) > 0
                              ? Math.round(Number(topupAmount)).toLocaleString()
                              : '0'}
                            )
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.ghostBtn}
                          disabled={topupBusy}
                          onPress={() => void handleStartTopup('CHECKOUT')}
                        >
                          <Text style={styles.ghostBtnText}>
                            Or pay with Card / Paystack Checkout link
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                )}

                {activeTab === 'withdraw' && (
                  <View style={{ gap: 16 }}>
                    {/* Withdraw Funds Card */}
                    <View style={styles.formCard}>
                      <View style={styles.cardHeaderRow}>
                        <Text style={styles.cardTitle}>WITHDRAW TO PAYOUT ACCOUNT</Text>
                        <Text style={styles.minText}>Min KES 50</Text>
                      </View>

                      {payoutConfigured ? (
                        <Text style={styles.destSummary}>
                          Destination:{' '}
                          <Text style={{ color: '#ffffff', fontWeight: '600' }}>
                            {wallet?.payoutSettings.method === 'MPESA' ? 'M-Pesa' : 'Bank'} ·{' '}
                            {wallet?.payoutSettings.accountNumber} ({wallet?.payoutSettings.accountName})
                          </Text>
                        </Text>
                      ) : (
                        <Text style={styles.destWarn}>
                          Save your M-Pesa number or bank account below before withdrawing.
                        </Text>
                      )}

                      <View style={styles.withdrawInputRow}>
                        <TextInput
                          style={[styles.textInput, { flex: 1 }]}
                          value={withdrawAmount}
                          onChangeText={(v) => setWithdrawAmount(v.replace(/[^0-9]/g, ''))}
                          keyboardType="number-pad"
                          placeholder="Amount in KES"
                          placeholderTextColor="#64748B"
                        />
                        <TouchableOpacity
                          style={[styles.maxBtn, balanceKes < 50 && { opacity: 0.4 }]}
                          disabled={balanceKes < 50}
                          onPress={() => setWithdrawAmount(String(balanceKes))}
                        >
                          <Text style={styles.maxBtnText}>Max</Text>
                        </TouchableOpacity>
                      </View>

                      {withdrawFeedback ? (
                        <Text
                          style={[
                            styles.feedbackText,
                            { color: withdrawFeedback.kind === 'ok' ? '#10B981' : '#E11D48' },
                          ]}
                        >
                          {withdrawFeedback.text}
                        </Text>
                      ) : null}

                      <TouchableOpacity
                        style={[
                          styles.primaryBtn,
                          { backgroundColor: accent.hex },
                          (withdrawing || !payoutConfigured || balanceKes < 50) && { opacity: 0.5 },
                        ]}
                        disabled={withdrawing || !payoutConfigured || balanceKes < 50}
                        onPress={() => void handleWithdraw()}
                        activeOpacity={0.85}
                      >
                        {withdrawing ? (
                          <ActivityIndicator size="small" color="#ffffff" />
                        ) : (
                          <ArrowUpRight size={16} color="#ffffff" />
                        )}
                        <Text style={styles.primaryBtnText}>
                          {withdrawing ? 'Sending transfer...' : 'Withdraw Funds'}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {/* Payout Destination Form */}
                    <View style={styles.formCard}>
                      <Text style={styles.cardTitle}>PAYOUT DESTINATION</Text>

                      <View style={styles.methodToggle}>
                        <TouchableOpacity
                          style={[
                            styles.methodBtn,
                            payoutMethod === 'MPESA' && { backgroundColor: accent.hex },
                          ]}
                          onPress={() => setPayoutMethod('MPESA')}
                          activeOpacity={0.8}
                        >
                          <Smartphone
                            size={15}
                            color={payoutMethod === 'MPESA' ? '#ffffff' : '#64748B'}
                          />
                          <Text
                            style={[
                              styles.methodText,
                              payoutMethod === 'MPESA' && styles.methodTextActive,
                            ]}
                          >
                            M-Pesa
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[
                            styles.methodBtn,
                            payoutMethod === 'BANK' && { backgroundColor: accent.hex },
                          ]}
                          onPress={() => setPayoutMethod('BANK')}
                          activeOpacity={0.8}
                        >
                          <Building2
                            size={15}
                            color={payoutMethod === 'BANK' ? '#ffffff' : '#64748B'}
                          />
                          <Text
                            style={[
                              styles.methodText,
                              payoutMethod === 'BANK' && styles.methodTextActive,
                            ]}
                          >
                            Kenyan Bank
                          </Text>
                        </TouchableOpacity>
                      </View>

                      {payoutMethod === 'BANK' && (
                        <View>
                          <Text style={styles.inputLabel}>Bank</Text>
                          {banksLoading ? (
                            <View style={styles.bankPickerBtn}>
                              <ActivityIndicator size="small" color="#64748B" />
                              <Text style={{ color: '#64748B', fontSize: 13 }}>
                                Loading Kenyan banks...
                              </Text>
                            </View>
                          ) : (
                            <TouchableOpacity
                              style={styles.bankPickerBtn}
                              onPress={() => setBankPickerOpen(true)}
                              activeOpacity={0.8}
                            >
                              <Text style={styles.bankPickerText} numberOfLines={1}>
                                {selectedBank ? selectedBank.name : 'Select Kenyan bank'}
                              </Text>
                              <ChevronDown size={16} color="#94A3B8" />
                            </TouchableOpacity>
                          )}
                        </View>
                      )}

                      <View>
                        <Text style={styles.inputLabel}>
                          {payoutMethod === 'MPESA' ? 'M-Pesa Phone Number' : 'Bank Account Number'}
                        </Text>
                        <TextInput
                          style={styles.textInput}
                          value={payoutAccountNumber}
                          onChangeText={setPayoutAccountNumber}
                          placeholder={
                            payoutMethod === 'MPESA' ? '0712345678 or 254712345678' : 'Account number'
                          }
                          placeholderTextColor="#64748B"
                          keyboardType="phone-pad"
                        />
                      </View>

                      <View>
                        <Text style={styles.inputLabel}>Registered Account Name</Text>
                        <TextInput
                          style={styles.textInput}
                          value={payoutAccountName}
                          onChangeText={setPayoutAccountName}
                          placeholder="Full legal or M-Pesa registered name"
                          placeholderTextColor="#64748B"
                        />
                      </View>

                      {payoutFeedback ? (
                        <Text
                          style={[
                            styles.feedbackText,
                            { color: payoutFeedback.kind === 'ok' ? '#10B981' : '#E11D48' },
                          ]}
                        >
                          {payoutFeedback.text}
                        </Text>
                      ) : null}

                      <TouchableOpacity
                        style={[styles.secondaryBtn, savingPayout && { opacity: 0.6 }]}
                        disabled={savingPayout}
                        onPress={() => void handleSavePayout()}
                        activeOpacity={0.85}
                      >
                        {savingPayout ? <ActivityIndicator size="small" color="#ffffff" /> : null}
                        <Text style={styles.secondaryBtnText}>
                          {savingPayout ? 'Saving payout destination...' : 'Save Payout Details'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </ScrollView>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
      </Modal>

      {/* Kenyan Bank Picker Modal */}
      <Modal
        visible={bankPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setBankPickerOpen(false)}
      >
        <View style={styles.bankModalBackdrop}>
          <View style={styles.bankModalCard}>
            <View style={styles.bankModalHeader}>
              <Text style={styles.bankModalTitle}>Select Kenyan Bank</Text>
              <TouchableOpacity onPress={() => setBankPickerOpen(false)} hitSlop={8}>
                <X size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>
            <TextInput
              style={styles.bankSearchInput}
              value={bankSearch}
              onChangeText={setBankSearch}
              placeholder="Search bank name or code..."
              placeholderTextColor="#64748B"
            />
            <FlatList
              data={filteredBanks}
              keyExtractor={(item) => item.code}
              style={{ maxHeight: 340 }}
              renderItem={({ item }) => {
                const selected = item.code === payoutBankCode;
                return (
                  <TouchableOpacity
                    style={styles.bankOptionRow}
                    onPress={() => {
                      setPayoutBankCode(item.code);
                      setBankPickerOpen(false);
                    }}
                  >
                    <Text style={styles.bankOptionName}>{item.name}</Text>
                    {selected ? <Check size={16} color={accent.hex} /> : null}
                  </TouchableOpacity>
                );
              }}
              ListEmptyComponent={
                <Text style={{ color: '#64748B', textAlign: 'center', padding: 20 }}>
                  No banks matched your search.
                </Text>
              }
            />
          </View>
        </View>
      </Modal>

      <MonetizationModal
        visible={showMonetization}
        onClose={() => setShowMonetization(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  sheet: {
    backgroundColor: '#0B111E',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: '#1B273E',
    maxHeight: '90%',
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#1B273E',
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1B273E',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  walletIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(16,185,129,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  headerSub: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconBtn: {
    padding: 6,
  },
  guestBox: {
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  guestIconBox: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: 'rgba(245,158,11,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestTitle: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  guestCopy: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  heroCard: {
    backgroundColor: '#131C2E',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#1B273E',
    gap: 10,
  },
  heroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  heroOverline: {
    color: '#64748B',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  heroBalance: {
    color: '#ffffff',
    fontSize: 26,
    fontWeight: '800',
    marginTop: 2,
  },
  heroPending: {
    color: '#F59E0B',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  heroStats: {
    color: '#94A3B8',
    fontSize: 11,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#0B111E',
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: '#1B273E',
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: 'center',
  },
  tabText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '700',
  },
  tabTextActive: {
    color: '#ffffff',
  },
  body: {
    maxHeight: 460,
  },
  bodyContent: {
    padding: 18,
  },
  quickRow: {
    flexDirection: 'row',
    gap: 10,
  },
  quickPrimaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  quickPrimaryText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  quickSecondaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1B273E',
    backgroundColor: '#131C2E',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  quickSecondaryText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  txHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  sectionLabel: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  txCount: {
    color: '#64748B',
    fontSize: 11,
  },
  centerSpinner: {
    paddingVertical: 30,
    alignItems: 'center',
  },
  emptyCard: {
    padding: 20,
    borderRadius: 16,
    backgroundColor: '#131C2E',
    borderWidth: 1,
    borderColor: '#1B273E',
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  emptyCopy: {
    color: '#94A3B8',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#131C2E',
    borderWidth: 1,
    borderColor: '#1B273E',
  },
  txIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txTitle: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  txMeta: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 2,
  },
  txAmount: {
    fontSize: 13,
    fontWeight: '700',
  },
  txBalanceAfter: {
    color: '#64748B',
    fontSize: 10,
    marginTop: 2,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.35)',
    backgroundColor: 'rgba(16,185,129,0.12)',
  },
  successBannerTitle: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '700',
  },
  successBannerText: {
    color: '#E2E8F0',
    fontSize: 12,
    marginTop: 2,
  },
  sessionBox: {
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#131C2E',
    borderWidth: 1,
    borderColor: '#1B273E',
    gap: 4,
  },
  sessionBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sessionBadgeText: {
    color: '#10B981',
    fontSize: 13,
    fontWeight: '700',
  },
  sessionDesc: {
    color: '#CBD5E1',
    fontSize: 12,
  },
  sessionRef: {
    color: '#64748B',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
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
  helperText: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 5,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 6,
  },
  presetChip: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: '#131C2E',
    borderWidth: 1,
    borderColor: '#1B273E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '700',
  },
  presetTextActive: {
    color: '#ffffff',
  },
  inputLabel: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 6,
  },
  amountInput: {
    backgroundColor: '#131C2E',
    borderWidth: 1,
    borderColor: '#1B273E',
    borderRadius: 12,
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '700',
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  textInput: {
    backgroundColor: '#0B111E',
    borderWidth: 1,
    borderColor: '#1B273E',
    borderRadius: 12,
    color: '#ffffff',
    fontSize: 13,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  formCard: {
    backgroundColor: '#131C2E',
    borderWidth: 1,
    borderColor: '#1B273E',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTitle: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  minText: {
    color: '#64748B',
    fontSize: 11,
  },
  destSummary: {
    color: '#94A3B8',
    fontSize: 12,
  },
  destWarn: {
    color: '#F59E0B',
    fontSize: 12,
    fontWeight: '500',
  },
  withdrawInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  maxBtn: {
    backgroundColor: '#0B111E',
    borderWidth: 1,
    borderColor: '#1B273E',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  maxBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  methodToggle: {
    flexDirection: 'row',
    backgroundColor: '#0B111E',
    borderWidth: 1,
    borderColor: '#1B273E',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  methodBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  methodText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '700',
  },
  methodTextActive: {
    color: '#ffffff',
  },
  bankPickerBtn: {
    backgroundColor: '#0B111E',
    borderWidth: 1,
    borderColor: '#1B273E',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  bankPickerText: {
    color: '#ffffff',
    fontSize: 13,
    flex: 1,
  },
  primaryBtn: {
    width: '100%',
    minHeight: 46,
    borderRadius: 12,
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
  secondaryBtn: {
    width: '100%',
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: '#0B111E',
    borderWidth: 1,
    borderColor: '#1B273E',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  secondaryBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  ghostBtn: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  ghostBtnText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  errorText: {
    color: '#E11D48',
    fontSize: 12,
  },
  feedbackText: {
    fontSize: 12,
    fontWeight: '500',
  },
  bankModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    padding: 20,
  },
  bankModalCard: {
    backgroundColor: '#0B111E',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1B273E',
    padding: 16,
    gap: 10,
  },
  bankModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bankModalTitle: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  bankSearchInput: {
    backgroundColor: '#131C2E',
    borderWidth: 1,
    borderColor: '#1B273E',
    borderRadius: 10,
    color: '#ffffff',
    fontSize: 13,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  bankOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#1B273E',
  },
  bankOptionName: {
    color: '#ffffff',
    fontSize: 13,
    flex: 1,
    marginRight: 8,
  },
  verifiedPromoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(14,165,233,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(14,165,233,0.32)',
    borderRadius: 14,
    padding: 12,
  },
  verifiedPromoIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(14,165,233,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  verifiedPromoTitle: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  verifiedPromoSub: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 1,
  },
  verifiedPromoAction: {
    color: '#0EA5E9',
    fontSize: 12,
    fontWeight: '700',
  },
});
