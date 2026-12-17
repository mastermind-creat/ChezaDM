import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type {
  MonetizationItemType,
  MonetizationPaymentMethod,
  MonetizationPurchaseResponse,
  MonetizationStatus,
  PaystackBankOption,
  Room,
  User,
  WalletPayoutMethod,
  WalletSummary,
  WalletTransactionItem,
} from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';
import { useAuth } from './AuthContext';
import { useWS } from '../hooks/useWS';

interface TipInitResult {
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
  wallet?: WalletSummary;
}

interface TopupInitResult {
  configured: boolean;
  mode?: 'STK_PUSH' | 'CHECKOUT';
  status?: 'SUCCESS' | 'PENDING';
  authorizationUrl?: string;
  reference?: string;
  amountKes: number;
  phone?: string;
  chargeStatus?: string;
  displayText?: string;
  message?: string;
  wallet?: WalletSummary;
}

interface PaystackVerifyResult {
  status: 'SUCCESS' | 'PENDING' | 'FAILED';
  kind?: 'TIP' | 'TOPUP' | 'PURCHASE';
  amountKes?: number;
  recipientName?: string;
  itemType?: MonetizationItemType;
  itemId?: string;
  message?: string;
  wallet?: WalletSummary;
  user?: User;
  monetization?: MonetizationStatus;
  room?: Room;
}

interface WalletContextValue {
  wallet: WalletSummary | null;
  transactions: WalletTransactionItem[];
  loading: boolean;
  monetization: MonetizationStatus | null;
  refreshWallet: () => Promise<void>;
  refreshMonetization: () => Promise<void>;
  purchaseMonetizationItem: (params: {
    itemType: MonetizationItemType;
    itemId?: string;
    roomId?: string;
    paymentMethod?: MonetizationPaymentMethod;
    phone?: string;
  }) => Promise<MonetizationPurchaseResponse>;
  initializeWalletTopup: (
    amountKes: number,
    options?: { phone?: string; method?: 'STK_PUSH' | 'CHECKOUT' }
  ) => Promise<TopupInitResult>;
  verifyPaystackPayment: (reference: string) => Promise<PaystackVerifyResult>;
  listPaystackBanks: () => Promise<PaystackBankOption[]>;
  saveWalletPayoutSettings: (settings: {
    method: WalletPayoutMethod;
    accountName: string;
    accountNumber: string;
    bankCode: string;
  }) => Promise<WalletSummary>;
  withdrawWalletFunds: (amountKes: number) => Promise<{
    ok: boolean;
    reference: string;
    status: string;
    wallet: WalletSummary;
  }>;
  initializeTip: (
    recipientId: string,
    amountKes: number,
    note?: string,
    roomId?: string,
    options?: { phone?: string; method?: 'STK_PUSH' | 'CHECKOUT' }
  ) => Promise<TipInitResult>;
  sendTipFromWallet: (
    recipientId: string,
    amountKes: number,
    note?: string,
    roomId?: string
  ) => Promise<{
    ok: boolean;
    reference: string;
    amountKes: number;
    recipientName: string;
    wallet?: WalletSummary;
  }>;
}

const WalletContext = createContext<WalletContextValue | null>(null);

function apiBase(): string {
  return (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const { user, token, updateUserLocal } = useAuth();
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [transactions, setTransactions] = useState<WalletTransactionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [monetization, setMonetization] = useState<MonetizationStatus | null>(null);

  const authHeaders = useCallback(
    (json = true): Record<string, string> => {
      const headers: Record<string, string> = {
        'X-Requested-With': 'ChezaDM',
      };
      if (json) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = `Bearer ${token}`;
      return headers;
    },
    [token]
  );

  const refreshMonetization = useCallback(async () => {
    if (!token || !user || user.isAnonymous) {
      setMonetization(null);
      return;
    }
    try {
      const res = await fetch(`${apiBase()}/api/monetization/status`, {
        headers: authHeaders(false),
      });
      if (!res.ok) return;
      const data = (await res.json()) as MonetizationStatus;
      setMonetization(data);
    } catch {
      // ignore transient network errors
    }
  }, [token, user, authHeaders]);

  const refreshWallet = useCallback(async () => {
    if (!token || !user || user.isAnonymous) {
      setWallet(null);
      setTransactions([]);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${apiBase()}/api/wallet`, {
        headers: authHeaders(false),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        wallet?: WalletSummary | null;
        transactions?: WalletTransactionItem[];
      };
      setWallet(data.wallet ?? null);
      if (Array.isArray(data.transactions)) {
        setTransactions(data.transactions);
      }
    } catch {
      // ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, [token, user, authHeaders]);

  useEffect(() => {
    void refreshWallet();
    void refreshMonetization();
  }, [refreshWallet, refreshMonetization]);

  useWS<{ type: 'WALLET_UPDATED'; wallet?: WalletSummary; transaction?: WalletTransactionItem }>(
    'WALLET_UPDATED',
    useCallback((payload) => {
      if (payload.wallet) setWallet(payload.wallet);
      if (payload.transaction) {
        setTransactions((prev) => {
          const without = prev.filter((t) => t.id !== payload.transaction!.id);
          return [payload.transaction!, ...without].slice(0, 60);
        });
      }
    }, [])
  );

  useWS<{ type: 'USER_UPDATED'; user?: User }>(
    'USER_UPDATED',
    useCallback(
      (payload) => {
        if (payload.user && payload.user.id === user?.id) {
          void updateUserLocal(payload.user);
          void refreshMonetization();
        }
      },
      [user?.id, updateUserLocal, refreshMonetization]
    )
  );

  const initializeWalletTopup = useCallback(
    async (
      amountKes: number,
      options?: { phone?: string; method?: 'STK_PUSH' | 'CHECKOUT' }
    ): Promise<TopupInitResult> => {
      const res = await fetch(`${apiBase()}/api/wallet/topup/initialize`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          amountKes,
          phone: options?.phone,
          method: options?.method,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as TopupInitResult & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not start M-Pesa STK Push top-up.');
      if (data.status === 'SUCCESS' && data.wallet) {
        setWallet(data.wallet);
        void refreshWallet();
      }
      return data;
    },
    [authHeaders, refreshWallet]
  );

  const verifyPaystackPayment = useCallback(
    async (reference: string): Promise<PaystackVerifyResult> => {
      const res = await fetch(`${apiBase()}/api/payments/paystack/verify`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ reference }),
      });
      const data = (await res.json().catch(() => ({}))) as PaystackVerifyResult & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not verify Paystack payment.');
      if (data.wallet) setWallet(data.wallet);
      if (data.monetization) setMonetization(data.monetization);
      if (data.user) await updateUserLocal(data.user);
      return data;
    },
    [authHeaders, updateUserLocal]
  );

  const purchaseMonetizationItem = useCallback(
    async (params: {
      itemType: MonetizationItemType;
      itemId?: string;
      roomId?: string;
      paymentMethod?: MonetizationPaymentMethod;
      phone?: string;
    }): Promise<MonetizationPurchaseResponse> => {
      const res = await fetch(`${apiBase()}/api/monetization/purchase`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(params),
      });
      const data = (await res.json().catch(() => ({}))) as MonetizationPurchaseResponse & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not complete ChezaDM Store purchase.');
      }
      if (data.wallet) setWallet(data.wallet);
      if (data.monetization) setMonetization(data.monetization);
      if (data.user) await updateUserLocal(data.user);
      if (data.status === 'COMPLETED') {
        void refreshWallet();
        void refreshMonetization();
      }
      return data;
    },
    [authHeaders, updateUserLocal, refreshWallet, refreshMonetization]
  );

  const listPaystackBanks = useCallback(async (): Promise<PaystackBankOption[]> => {
    const res = await fetch(`${apiBase()}/api/payments/paystack/banks`, {
      headers: authHeaders(false),
    });
    const data = (await res.json().catch(() => ({}))) as {
      banks?: PaystackBankOption[];
      error?: string;
    };
    if (!res.ok) throw new Error(data.error || 'Could not load Kenyan banks.');
    return Array.isArray(data.banks) ? data.banks : [];
  }, [authHeaders]);

  const saveWalletPayoutSettings = useCallback(
    async (settings: {
      method: WalletPayoutMethod;
      accountName: string;
      accountNumber: string;
      bankCode: string;
    }): Promise<WalletSummary> => {
      const res = await fetch(`${apiBase()}/api/wallet/payout-settings`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(settings),
      });
      const data = (await res.json().catch(() => ({}))) as {
        wallet?: WalletSummary;
        error?: string;
      };
      if (!res.ok || !data.wallet) throw new Error(data.error || 'Could not save payout settings.');
      setWallet(data.wallet);
      return data.wallet;
    },
    [authHeaders]
  );

  const withdrawWalletFunds = useCallback(
    async (
      amountKes: number
    ): Promise<{ ok: boolean; reference: string; status: string; wallet: WalletSummary }> => {
      const res = await fetch(`${apiBase()}/api/wallet/withdraw`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ amountKes }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        reference?: string;
        status?: string;
        wallet?: WalletSummary;
        transactions?: WalletTransactionItem[];
        error?: string;
      };
      if (!res.ok || !data.wallet) throw new Error(data.error || 'Withdrawal failed.');
      setWallet(data.wallet);
      if (Array.isArray(data.transactions)) setTransactions(data.transactions);
      return {
        ok: Boolean(data.ok),
        reference: data.reference || '',
        status: data.status || 'PENDING',
        wallet: data.wallet,
      };
    },
    [authHeaders]
  );

  const initializeTip = useCallback(
    async (
      recipientId: string,
      amountKes: number,
      note?: string,
      roomId?: string,
      options?: { phone?: string; method?: 'STK_PUSH' | 'CHECKOUT' }
    ): Promise<TipInitResult> => {
      const res = await fetch(`${apiBase()}/api/tips/initialize`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          recipientId,
          amountKes,
          note,
          roomId,
          phone: options?.phone,
          method: options?.method,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as TipInitResult & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Unable to start M-Pesa STK tip.');
      if (data.status === 'SUCCESS' && data.wallet) {
        setWallet(data.wallet);
        void refreshWallet();
      }
      return data;
    },
    [authHeaders, refreshWallet]
  );

  const sendTipFromWallet = useCallback(
    async (
      recipientId: string,
      amountKes: number,
      note?: string,
      roomId?: string
    ): Promise<{
      ok: boolean;
      reference: string;
      amountKes: number;
      recipientName: string;
      wallet?: WalletSummary;
    }> => {
      const res = await fetch(`${apiBase()}/api/tips/send-from-wallet`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ recipientId, amountKes, note, roomId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        reference?: string;
        amountKes?: number;
        recipientName?: string;
        wallet?: WalletSummary;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Unable to send wallet tip.');
      if (data.wallet) setWallet(data.wallet);
      void refreshWallet();
      return {
        ok: Boolean(data.ok),
        reference: data.reference || '',
        amountKes: Number(data.amountKes ?? amountKes),
        recipientName: data.recipientName || 'Recipient',
        wallet: data.wallet,
      };
    },
    [authHeaders, refreshWallet]
  );

  return (
    <WalletContext.Provider
      value={{
        wallet,
        transactions,
        loading,
        monetization,
        refreshWallet,
        refreshMonetization,
        purchaseMonetizationItem,
        initializeWalletTopup,
        verifyPaystackPayment,
        listPaystackBanks,
        saveWalletPayoutSettings,
        withdrawWalletFunds,
        initializeTip,
        sendTipFromWallet,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used within WalletProvider');
  return ctx;
}
