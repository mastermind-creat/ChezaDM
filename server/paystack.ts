import crypto from 'node:crypto';
import type { PaystackBankOption, WalletPayoutMethod } from '../types.ts';
import { isPaystackCheckoutUrl } from '../utils/safeUrl.ts';

const PAYSTACK_BASE_URL = 'https://api.paystack.co';

const FALLBACK_KENYA_BANKS: PaystackBankOption[] = [
  { name: 'M-Pesa Mobile Money', code: 'MPESA', type: 'MPESA' },
  { name: 'Equity Bank Kenya', code: '068', type: 'BANK' },
  { name: 'KCB Bank Kenya', code: '01', type: 'BANK' },
  { name: 'Co-operative Bank of Kenya', code: '11', type: 'BANK' },
  { name: 'NCBA Bank Kenya', code: '07', type: 'BANK' },
  { name: 'Absa Bank Kenya', code: '03', type: 'BANK' },
  { name: 'Standard Chartered Kenya', code: '02', type: 'BANK' },
  { name: 'Stanbic Bank Kenya', code: '31', type: 'BANK' },
  { name: 'I&M Bank Kenya', code: '57', type: 'BANK' },
  { name: 'Diamond Trust Bank (DTB)', code: '63', type: 'BANK' },
  { name: 'Family Bank Kenya', code: '70', type: 'BANK' },
];

let cachedBanks: { items: PaystackBankOption[]; fetchedAt: number } | null = null;

export function getPaystackSecret(): string {
  return process.env.PAYSTACK_SECRET_KEY?.trim() || '';
}

export function getPaystackWebhookSecret(): string {
  return process.env.PAYSTACK_WEBHOOK_SECRET?.trim() || getPaystackSecret();
}

export function isPaystackConfigured(): boolean {
  return Boolean(getPaystackSecret());
}

export function verifyPaystackWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined
): boolean {
  const secret = getPaystackWebhookSecret();
  if (!secret || !signatureHeader || !Buffer.isBuffer(rawBody)) {
    return false;
  }
  const provided = signatureHeader.trim().toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(provided)) {
    return false;
  }
  const expected = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

export function normalizeKenyaPhoneForPaystack(raw: string): string | null {
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.startsWith('254') && digits.length === 12) {
    return digits;
  }
  if (digits.startsWith('0') && digits.length === 10) {
    return `254${digits.slice(1)}`;
  }
  if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length === 9) {
    return `254${digits}`;
  }
  return null;
}

export async function initializePaystackTransaction(input: {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl?: string;
  metadata?: Record<string, unknown>;
}): Promise<{
  authorizationUrl: string;
  accessCode: string;
  reference: string;
}> {
  const secret = getPaystackSecret();
  if (!secret) {
    throw new Error('Add PAYSTACK_SECRET_KEY on the server to enable live Paystack checkout.');
  }

  const body: Record<string, unknown> = {
    email: input.email,
    amount: Math.round(input.amountKobo),
    currency: 'KES',
    reference: input.reference,
    channels: ['card', 'mobile_money', 'bank', 'apple_pay'],
    metadata: input.metadata || {},
  };
  if (input.callbackUrl) {
    body.callback_url = input.callbackUrl;
  }

  const resp = await fetch(`${PAYSTACK_BASE_URL}/transaction/initialize`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });

  const data: any = await resp.json().catch(() => null);
  if (!resp.ok || !data?.status || !data?.data?.authorization_url) {
    throw new Error(data?.message || 'Unable to initialize Paystack checkout right now.');
  }

  const authorizationUrl = String(data.data.authorization_url);
  if (!isPaystackCheckoutUrl(authorizationUrl)) {
    throw new Error('Paystack returned an unexpected checkout domain.');
  }

  return {
    authorizationUrl,
    accessCode: String(data.data.access_code || ''),
    reference: String(data.data.reference || input.reference),
  };
}

export async function chargeMpesaStkPush(input: {
  email: string;
  amountKobo: number;
  reference: string;
  phone: string;
  metadata?: Record<string, unknown>;
}): Promise<{
  reference: string;
  status: string;
  displayText: string;
  phone: string;
}> {
  const secret = getPaystackSecret();
  if (!secret) {
    throw new Error('Add PAYSTACK_SECRET_KEY on the server to enable live M-Pesa STK Push.');
  }

  const normalizedDigits = normalizeKenyaPhoneForPaystack(input.phone);
  if (!normalizedDigits) {
    throw new Error('Enter a valid Kenyan M-Pesa phone number (e.g. 0712345678 or +254712345678).');
  }
  const e164Phone = `+${normalizedDigits}`;

  const resp = await fetch(`${PAYSTACK_BASE_URL}/charge`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: input.email,
      amount: Math.round(input.amountKobo),
      currency: 'KES',
      reference: input.reference,
      mobile_money: {
        phone: e164Phone,
        provider: 'mpesa',
      },
      metadata: {
        brand: 'ChezaDM',
        ...(input.metadata || {}),
        custom_fields: [
          {
            display_name: 'Merchant',
            variable_name: 'merchant',
            value: 'ChezaDM',
          },
          ...(Array.isArray((input.metadata as any)?.custom_fields)
            ? (input.metadata as any).custom_fields
            : []),
        ],
      },
    }),
    signal: AbortSignal.timeout(25000),
  });

  const data: any = await resp.json().catch(() => null);
  if (!resp.ok || !data?.status || !data?.data) {
    throw new Error(
      data?.data?.message ||
        data?.message ||
        'Unable to send M-Pesa STK Push right now. Check your phone number and try again.'
    );
  }

  const chargeStatus = String(data.data.status || 'pay_offline').toLowerCase();
  if (chargeStatus === 'failed') {
    throw new Error(
      data.data.gateway_response ||
        data.data.display_text ||
        'M-Pesa STK prompt was declined.'
    );
  }

  return {
    reference: String(data.data.reference || input.reference),
    status: chargeStatus,
    displayText: String(
      data.data.display_text ||
        data.message ||
        `Check ${e164Phone} and enter your M-Pesa PIN to pay ChezaDM (processed via Paystack).`
    ),
    phone: e164Phone,
  };
}

export async function verifyPaystackTransaction(reference: string): Promise<{
  status: string;
  amountKobo: number;
  currency: string;
  channel: string;
  gatewayResponse: string;
  paidAt?: string;
  metadata?: Record<string, unknown>;
}> {
  const secret = getPaystackSecret();
  if (!secret) {
    throw new Error('PAYSTACK_SECRET_KEY is not configured on the server.');
  }

  const resp = await fetch(
    `${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(reference)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${secret}`,
      },
      signal: AbortSignal.timeout(20000),
    }
  );

  const data: any = await resp.json().catch(() => null);
  if (!resp.ok || !data?.status || !data?.data) {
    throw new Error(data?.message || 'Could not verify Paystack transaction.');
  }

  return {
    status: String(data.data.status || '').toLowerCase(),
    amountKobo: Number(data.data.amount || 0),
    currency: String(data.data.currency || 'KES').toUpperCase(),
    channel: String(data.data.channel || ''),
    gatewayResponse: String(data.data.gateway_response || ''),
    paidAt: typeof data.data.paid_at === 'string' ? data.data.paid_at : undefined,
    metadata:
      data.data.metadata && typeof data.data.metadata === 'object'
        ? (data.data.metadata as Record<string, unknown>)
        : undefined,
  };
}

export async function listKenyaPaystackBanks(): Promise<PaystackBankOption[]> {
  if (cachedBanks && Date.now() - cachedBanks.fetchedAt < 60 * 60 * 1000) {
    return cachedBanks.items;
  }

  const secret = getPaystackSecret();
  if (!secret) {
    return FALLBACK_KENYA_BANKS;
  }

  try {
    const resp = await fetch(`${PAYSTACK_BASE_URL}/bank?country=kenya`, {
      headers: {
        Authorization: `Bearer ${secret}`,
      },
      signal: AbortSignal.timeout(12000),
    });
    const data: any = await resp.json().catch(() => null);
    if (!resp.ok || !data?.status || !Array.isArray(data?.data)) {
      return FALLBACK_KENYA_BANKS;
    }

    const mapped: PaystackBankOption[] = [
      { name: 'M-Pesa Mobile Money', code: 'MPESA', type: 'MPESA' },
    ];
    const seen = new Set<string>(['MPESA']);

    for (const item of data.data) {
      const name = typeof item?.name === 'string' ? item.name.trim() : '';
      const code = typeof item?.code === 'string' ? item.code.trim() : '';
      if (!name || !code || seen.has(code)) continue;
      if (item?.type === 'mobile_money' && code.toUpperCase() === 'MPESA') continue;
      seen.add(code);
      mapped.push({
        name,
        code,
        type: item?.type === 'mobile_money' ? 'MPESA' : 'BANK',
      });
    }

    if (mapped.length > 1) {
      cachedBanks = { items: mapped, fetchedAt: Date.now() };
      return mapped;
    }
    return FALLBACK_KENYA_BANKS;
  } catch {
    return FALLBACK_KENYA_BANKS;
  }
}

export async function createPaystackTransferRecipient(input: {
  method: WalletPayoutMethod;
  accountName: string;
  accountNumber: string;
  bankCode: string;
}): Promise<string> {
  const secret = getPaystackSecret();
  if (!secret) {
    throw new Error('PAYSTACK_SECRET_KEY is not configured on the server.');
  }

  const type = input.method === 'MPESA' ? 'mobile_money' : 'kepss';
  const bankCode = input.method === 'MPESA' ? 'MPESA' : input.bankCode;

  const resp = await fetch(`${PAYSTACK_BASE_URL}/transferrecipient`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      type,
      name: input.accountName,
      account_number: input.accountNumber,
      bank_code: bankCode,
      currency: 'KES',
    }),
    signal: AbortSignal.timeout(20000),
  });

  const data: any = await resp.json().catch(() => null);
  if (!resp.ok || !data?.status || !data?.data?.recipient_code) {
    throw new Error(data?.message || 'Unable to register Paystack payout recipient.');
  }
  return String(data.data.recipient_code);
}

export async function initiatePaystackTransfer(input: {
  amountKobo: number;
  recipientCode: string;
  reference: string;
  reason: string;
}): Promise<{ transferCode: string; status: string }> {
  const secret = getPaystackSecret();
  if (!secret) {
    throw new Error('PAYSTACK_SECRET_KEY is not configured on the server.');
  }

  const resp = await fetch(`${PAYSTACK_BASE_URL}/transfer`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      source: 'balance',
      amount: Math.round(input.amountKobo),
      recipient: input.recipientCode,
      reference: input.reference,
      reason: input.reason,
      currency: 'KES',
    }),
    signal: AbortSignal.timeout(20000),
  });

  const data: any = await resp.json().catch(() => null);
  if (!resp.ok || !data?.status || !data?.data?.transfer_code) {
    throw new Error(data?.message || 'Paystack could not initiate payout transfer right now.');
  }

  return {
    transferCode: String(data.data.transfer_code),
    status: String(data.data.status || 'pending').toLowerCase(),
  };
}

export async function createPaystackRefund(input: {
  reference: string;
  amountKobo: number;
  currency?: string;
  merchantNote: string;
}): Promise<{
  refundId: string;
  status: string;
  amountKobo: number;
  raw: Record<string, unknown>;
}> {
  const secret = getPaystackSecret();
  if (!secret) {
    throw new Error('PAYSTACK_SECRET_KEY is not configured on the server.');
  }

  const resp = await fetch(`${PAYSTACK_BASE_URL}/refund`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      transaction: input.reference,
      amount: Math.round(input.amountKobo),
      currency: (input.currency || 'KES').toUpperCase(),
      merchant_note: input.merchantNote.slice(0, 250),
    }),
    signal: AbortSignal.timeout(25000),
  });

  const data: any = await resp.json().catch(() => null);
  if (!resp.ok || !data?.status || !data?.data) {
    throw new Error(data?.message || 'Paystack refund request failed.');
  }

  return {
    refundId: String(data.data.id ?? data.data.transaction ?? ''),
    status: String(data.data.status || 'pending').toLowerCase(),
    amountKobo: Number(data.data.amount || input.amountKobo),
    raw: data.data as Record<string, unknown>,
  };
}

export async function listRecentPaystackTransactions(perPage = 50): Promise<
  Array<{
    reference: string;
    status: string;
    amountKobo: number;
    currency: string;
    channel: string;
    paidAt?: string;
  }>
> {
  const secret = getPaystackSecret();
  if (!secret) {
    throw new Error('PAYSTACK_SECRET_KEY is not configured on the server.');
  }

  const safePerPage = Math.min(100, Math.max(10, Math.round(perPage)));
  const resp = await fetch(`${PAYSTACK_BASE_URL}/transaction?perPage=${safePerPage}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${secret}`,
    },
    signal: AbortSignal.timeout(20000),
  });

  const data: any = await resp.json().catch(() => null);
  if (!resp.ok || !data?.status || !Array.isArray(data?.data)) {
    throw new Error(data?.message || 'Unable to list Paystack transactions.');
  }

  return data.data.map((row: any) => ({
    reference: String(row?.reference || ''),
    status: String(row?.status || '').toLowerCase(),
    amountKobo: Number(row?.amount || 0),
    currency: String(row?.currency || 'KES').toUpperCase(),
    channel: String(row?.channel || ''),
    paidAt: typeof row?.paid_at === 'string' ? row.paid_at : undefined,
  }));
}
