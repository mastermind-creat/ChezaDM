import crypto from 'node:crypto';
import { getDefaultExecutor, initDb, withTransaction } from './db.ts';
import { initializePaystackTransaction } from './paystack.ts';
import { getTrustSuiteConfig } from './trust-flags.ts';
import { normalizeKenyanPhone, sha256Hex } from './trust-security.ts';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const RENEWAL_REMINDER_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export const BUSINESS_CATEGORIES = [
  'Retail & Shops',
  'Food & Hospitality',
  'Transport & Logistics',
  'Beauty & Wellness',
  'Tech & Electronics',
  'Professional Services',
  'Health & Pharmacy',
  'Education & Training',
  'Agriculture & Produce',
  'Property & Housing',
  'Other',
] as const;

function sanitizeLinks(links: unknown): string[] {
  if (!Array.isArray(links)) return [];
  const clean: string[] = [];
  for (const raw of links.slice(0, 5)) {
    const str = String(raw || '').trim();
    if (!str) continue;
    try {
      const parsed = new URL(/^https?:\/\//i.test(str) ? str : `https://${str}`);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        clean.push(parsed.toString().slice(0, 300));
      }
    } catch {
      // skip invalid URLs
    }
  }
  return clean;
}

// =========================================================================
// Phone OTP Verification (No ID documents collected)
// =========================================================================

export async function sendBusinessPhoneOtp(input: {
  userId: string;
  phone: string;
}): Promise<
  | { ok: true; phoneE164: string; expiresInSec: number; previewCode?: string }
  | { ok: false; status: number; error: string }
> {
  await initDb();
  const phoneE164 = normalizeKenyanPhone(input.phone);
  if (!phoneE164) {
    return { ok: false, status: 400, error: 'Enter a valid Kenyan phone number (e.g. 0712345678).' };
  }

  const exec = getDefaultExecutor();
  const now = Date.now();
  const recent = await exec.get<{ cnt: number | string }>(
    'SELECT COUNT(*) AS cnt FROM business_phone_otps WHERE user_id = ? AND created_at >= ?',
    [input.userId, now - 10 * 60 * 1000]
  );
  if (Number(recent?.cnt || 0) >= 5) {
    return { ok: false, status: 429, error: 'Too many OTP requests. Please wait 10 minutes.' };
  }

  const code = String(crypto.randomInt(100000, 999999));
  const otpHash = sha256Hex(`biz-otp:v1:${input.userId}:${phoneE164}:${code}`);

  await exec.run(
    `INSERT INTO business_phone_otps (id, user_id, phone_e164, otp_hash, attempts, expires_at, created_at)
     VALUES (?, ?, ?, ?, 0, ?, ?)`,
    [crypto.randomUUID(), input.userId, phoneE164, otpHash, now + OTP_TTL_MS, now]
  );

  // Operational log without exposing secret OTP code in production
  const isProd = process.env.NODE_ENV === 'production' && process.env.RENDER === 'true';
  console.info(`[business-verification] otp issued user=${input.userId} phone=***${phoneE164.slice(-4)}`);

  return {
    ok: true,
    phoneE164,
    expiresInSec: Math.round(OTP_TTL_MS / 1000),
    ...(isProd ? {} : { previewCode: code }),
  };
}

export async function verifyBusinessPhoneOtp(input: {
  userId: string;
  phone: string;
  code: string;
}): Promise<{ ok: true; phoneE164: string; verifiedAt: number } | { ok: false; status: number; error: string }> {
  await initDb();
  const phoneE164 = normalizeKenyanPhone(input.phone);
  if (!phoneE164) {
    return { ok: false, status: 400, error: 'Enter a valid Kenyan phone number.' };
  }
  const code = String(input.code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) {
    return { ok: false, status: 400, error: 'Enter the 6-digit verification code.' };
  }

  const exec = getDefaultExecutor();
  const now = Date.now();
  const otpRow = await exec.get<any>(
    `SELECT * FROM business_phone_otps
     WHERE user_id = ? AND phone_e164 = ? AND verified_at IS NULL
     ORDER BY created_at DESC
     LIMIT 1`,
    [input.userId, phoneE164]
  );
  if (!otpRow) {
    return { ok: false, status: 400, error: 'Request a verification code first.' };
  }
  if (Number(otpRow.expires_at) < now) {
    return { ok: false, status: 400, error: 'That code has expired. Request a new one.' };
  }
  if (Number(otpRow.attempts || 0) >= OTP_MAX_ATTEMPTS) {
    return { ok: false, status: 429, error: 'Too many invalid attempts. Request a new code.' };
  }

  const expectedHash = String(otpRow.otp_hash);
  const actualHash = sha256Hex(`biz-otp:v1:${input.userId}:${phoneE164}:${code}`);
  const match =
    expectedHash.length === actualHash.length &&
    crypto.timingSafeEqual(Buffer.from(expectedHash, 'hex'), Buffer.from(actualHash, 'hex'));

  if (!match) {
    await exec.run('UPDATE business_phone_otps SET attempts = attempts + 1 WHERE id = ?', [
      String(otpRow.id),
    ]);
    return { ok: false, status: 400, error: 'Incorrect verification code.' };
  }

  await exec.run('UPDATE business_phone_otps SET verified_at = ? WHERE id = ?', [
    now,
    String(otpRow.id),
  ]);
  return { ok: true, phoneE164, verifiedAt: now };
}

// =========================================================================
// Applications & Paystack Yearly Fee Checkout + Idempotent Entitlement
// =========================================================================

export async function createBusinessVerificationApplication(input: {
  userId: string;
  businessName: string;
  category: string;
  county: string;
  registrationNumber: string;
  phone: string;
  links?: string[];
}): Promise<{ ok: true; application: any } | { ok: false; status: number; error: string }> {
  await initDb();
  const businessName = String(input.businessName || '').trim().slice(0, 120);
  const category = String(input.category || '').trim().slice(0, 64);
  const county = String(input.county || '').trim().slice(0, 48);
  const regNo = String(input.registrationNumber || '').trim().slice(0, 64);
  const phoneE164 = normalizeKenyanPhone(input.phone);

  if (businessName.length < 2) return { ok: false, status: 400, error: 'Business name is required.' };
  if (!category) return { ok: false, status: 400, error: 'Business category is required.' };
  if (!county) return { ok: false, status: 400, error: 'County is required.' };
  if (regNo.length < 3) {
    return { ok: false, status: 400, error: 'Registration number (text) is required.' };
  }
  if (!phoneE164) {
    return { ok: false, status: 400, error: 'Enter a valid Kenyan business phone number.' };
  }

  const exec = getDefaultExecutor();
  const now = Date.now();
  // Require verified phone OTP within the last 24 hours
  const verifiedOtp = await exec.get<{ verified_at: number | string }>(
    `SELECT verified_at FROM business_phone_otps
     WHERE user_id = ? AND phone_e164 = ? AND verified_at IS NOT NULL AND verified_at >= ?
     ORDER BY verified_at DESC
     LIMIT 1`,
    [input.userId, phoneE164, now - 24 * 60 * 60 * 1000]
  );
  if (!verifiedOtp) {
    return { ok: false, status: 400, error: 'Verify your business phone number with OTP first.' };
  }

  const links = sanitizeLinks(input.links);
  const id = crypto.randomUUID();
  await exec.run(
    `INSERT INTO business_verifications (
       id, user_id, business_name, category, county, registration_number,
       verified_phone, phone_verified_at, links_json, status, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_payment', ?, ?)`,
    [
      id,
      input.userId,
      businessName,
      category,
      county,
      regNo,
      phoneE164,
      Number(verifiedOtp.verified_at),
      JSON.stringify(links),
      now,
      now,
    ]
  );

  const row = await exec.get('SELECT * FROM business_verifications WHERE id = ?', [id]);
  return { ok: true, application: mapVerificationRow(row) };
}

export async function initializeBusinessVerificationCheckout(input: {
  userId: string;
  userEmail: string;
  applicationId: string;
  callbackUrl?: string;
}): Promise<
  | { ok: true; authorizationUrl: string; reference: string; amountKesSubunits: number }
  | { ok: false; status: number; error: string }
> {
  await initDb();
  const exec = getDefaultExecutor();
  const appRow = await exec.get<any>(
    'SELECT * FROM business_verifications WHERE id = ? AND user_id = ?',
    [input.applicationId, input.userId]
  );
  if (!appRow) return { ok: false, status: 404, error: 'Application not found.' };
  if (!['pending_payment', 'changes_requested', 'expired'].includes(String(appRow.status))) {
    return { ok: false, status: 400, error: 'This application is not awaiting payment.' };
  }

  const cfg = await getTrustSuiteConfig();
  const amountSubunits = cfg.business_verification_fee_kes_subunits;
  const reference = `bizver_${appRow.id.slice(0, 8)}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  try {
    const checkout = await initializePaystackTransaction({
      email: input.userEmail || `${input.userId.toLowerCase()}@chezadm.app`,
      amountKobo: amountSubunits,
      reference,
      callbackUrl: input.callbackUrl,
      metadata: {
        item_type: 'business_verification',
        application_id: String(appRow.id),
        user_id: input.userId,
      },
    });
    await exec.run(
      'UPDATE business_verifications SET payment_reference = ?, updated_at = ? WHERE id = ?',
      [reference, Date.now(), String(appRow.id)]
    );
    return {
      ok: true,
      authorizationUrl: checkout.authorizationUrl,
      reference: checkout.reference,
      amountKesSubunits: amountSubunits,
    };
  } catch (err: any) {
    return { ok: false, status: 503, error: err?.message || 'Unable to start Paystack checkout.' };
  }
}

/**
 * Idempotent webhook/verify fulfillment for yearly business verification fee.
 */
export async function fulfillBusinessVerificationPayment(input: {
  reference: string;
  applicationId: string;
  userId: string;
  verifiedAmountSubunits: number;
}): Promise<{ ok: true; alreadyFulfilled: boolean } | { ok: false; error: string }> {
  await initDb();
  const cfg = await getTrustSuiteConfig();
  if (input.verifiedAmountSubunits < cfg.business_verification_fee_kes_subunits) {
    return { ok: false, error: 'Verified payment amount is less than verification fee.' };
  }

  return withTransaction(async (exec) => {
    const existing = await exec.get(
      'SELECT id FROM business_entitlements WHERE reference = ?',
      [input.reference]
    );
    if (existing) return { ok: true as const, alreadyFulfilled: true };

    const appRow = await exec.get<any>('SELECT * FROM business_verifications WHERE id = ?', [
      input.applicationId,
    ]);
    if (!appRow) return { ok: false as const, error: 'Business verification application not found.' };

    const now = Date.now();
    await exec.run(
      `INSERT INTO business_entitlements (
         id, user_id, verification_id, source, reference, starts_at, expires_at, created_at
       ) VALUES (?, ?, ?, 'purchase', ?, ?, ?, ?)
       ON CONFLICT (reference) DO NOTHING`,
      [
        crypto.randomUUID(),
        input.userId,
        input.applicationId,
        input.reference,
        now,
        now + ONE_YEAR_MS,
        now,
      ]
    );

    await exec.run(
      `UPDATE business_verifications
       SET status = 'pending_review', payment_reference = ?, updated_at = ?
       WHERE id = ? AND status IN ('pending_payment', 'changes_requested', 'expired')`,
      [input.reference, now, input.applicationId]
    );
    return { ok: true as const, alreadyFulfilled: false };
  });
}

function mapVerificationRow(r: any) {
  let links: string[] = [];
  try {
    links = JSON.parse(String(r.links_json || '[]'));
  } catch {
    links = [];
  }
  return {
    id: String(r.id),
    userId: String(r.user_id),
    businessName: String(r.business_name),
    category: String(r.category),
    county: String(r.county),
    registrationNumber: String(r.registration_number),
    verifiedPhone: String(r.verified_phone),
    phoneVerifiedAt: r.phone_verified_at ? Number(r.phone_verified_at) : null,
    links,
    status: String(r.status),
    paymentReference: r.payment_reference ? String(r.payment_reference) : null,
    reviewReason: String(r.review_reason || ''),
    reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
    reviewedAt: r.reviewed_at ? Number(r.reviewed_at) : null,
    expiresAt: r.expires_at ? Number(r.expires_at) : null,
    createdAt: Number(r.created_at || 0),
    updatedAt: Number(r.updated_at || 0),
  };
}

export async function getUserBusinessVerifications(userId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    'SELECT * FROM business_verifications WHERE user_id = ? ORDER BY created_at DESC',
    [userId]
  );
  return rows.map(mapVerificationRow);
}

/**
 * Distinct from legacy user.isVerified (premium perk). Returns public Verified Business badge info.
 */
export async function getActiveVerifiedBusinessBadge(userId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const row = await exec.get<any>(
    `SELECT id, business_name, category, county, expires_at
     FROM business_verifications
     WHERE user_id = ? AND status = 'approved' AND expires_at > ?
     ORDER BY expires_at DESC
     LIMIT 1`,
    [userId, now]
  );
  if (!row) return null;
  return {
    verificationId: String(row.id),
    businessName: String(row.business_name),
    category: String(row.category),
    county: String(row.county),
    expiresAt: Number(row.expires_at),
  };
}

// =========================================================================
// Admin Queue & Daily Cron Expiry / Renewal Reminder Job
// =========================================================================

export async function listAdminBusinessVerifications(statusFilter?: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const allowed = [
    'pending_payment',
    'pending_review',
    'changes_requested',
    'approved',
    'rejected',
    'expired',
    'revoked',
  ];
  const rows = await exec.all<any>(
    statusFilter && allowed.includes(statusFilter)
      ? `SELECT bv.*, u.username AS owner_username
         FROM business_verifications bv
         LEFT JOIN users u ON u.id = bv.user_id
         WHERE bv.status = ?
         ORDER BY bv.updated_at DESC
         LIMIT 100`
      : `SELECT bv.*, u.username AS owner_username
         FROM business_verifications bv
         LEFT JOIN users u ON u.id = bv.user_id
         ORDER BY CASE WHEN bv.status = 'pending_review' THEN 0 ELSE 1 END, bv.updated_at DESC
         LIMIT 100`,
    statusFilter && allowed.includes(statusFilter) ? [statusFilter] : []
  );
  return rows.map((r) => ({
    ...mapVerificationRow(r),
    ownerUsername: String(r.owner_username || ''),
  }));
}

export async function reviewAdminBusinessVerification(input: {
  id: string;
  action: 'approve' | 'reject' | 'request_changes' | 'revoke';
  reason?: string;
  actorId: string;
}): Promise<{ ok: true; application: any } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<any>('SELECT * FROM business_verifications WHERE id = ?', [input.id]);
  if (!row) return { ok: false, status: 404, error: 'Application not found.' };

  const reason = String(input.reason || '').trim().slice(0, 400);
  if (input.action !== 'approve' && reason.length < 4) {
    return { ok: false, status: 400, error: 'A clear reason is required for this action.' };
  }

  const now = Date.now();
  let nextStatus = 'approved';
  let expiresAt = row.expires_at ? Number(row.expires_at) : null;
  if (input.action === 'approve') {
    nextStatus = 'approved';
    expiresAt = now + ONE_YEAR_MS;
  } else if (input.action === 'reject') {
    nextStatus = 'rejected';
  } else if (input.action === 'request_changes') {
    nextStatus = 'changes_requested';
  } else if (input.action === 'revoke') {
    nextStatus = 'revoked';
    await exec.run(
      'UPDATE business_entitlements SET revoked_at = ? WHERE verification_id = ? AND revoked_at IS NULL',
      [now, input.id]
    );
  }

  await exec.run(
    `UPDATE business_verifications
     SET status = ?, review_reason = ?, reviewed_by = ?, reviewed_at = ?, expires_at = ?, updated_at = ?
     WHERE id = ?`,
    [nextStatus, reason, input.actorId, now, expiresAt, now, input.id]
  );

  const updated = await exec.get('SELECT * FROM business_verifications WHERE id = ?', [input.id]);
  return { ok: true, application: mapVerificationRow(updated) };
}

export async function runVerificationExpiryCron(
  notifyFn?: (userId: string, title: string, body: string) => Promise<void>
): Promise<{ expiredCount: number; remindedCount: number }> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();

  const expirable = await exec.all<any>(
    `SELECT id, user_id, business_name
     FROM business_verifications
     WHERE status = 'approved' AND expires_at IS NOT NULL AND expires_at <= ?`,
    [now]
  );
  for (const row of expirable) {
    await exec.run(
      "UPDATE business_verifications SET status = 'expired', updated_at = ? WHERE id = ?",
      [now, String(row.id)]
    );
    if (notifyFn) {
      await notifyFn(
        String(row.user_id),
        'Verified Business badge expired',
        `Your Verified Business badge for ${row.business_name} has expired. Renew to restore it.`
      ).catch(() => {});
    }
  }

  const reminders = await exec.all<any>(
    `SELECT id, user_id, business_name, expires_at
     FROM business_verifications
     WHERE status = 'approved' AND expires_at IS NOT NULL
       AND expires_at > ? AND expires_at <= ? AND renewal_reminded_at IS NULL`,
    [now, now + RENEWAL_REMINDER_WINDOW_MS]
  );
  for (const row of reminders) {
    await exec.run(
      'UPDATE business_verifications SET renewal_reminded_at = ?, updated_at = ? WHERE id = ?',
      [now, now, String(row.id)]
    );
    if (notifyFn) {
      const daysLeft = Math.max(1, Math.ceil((Number(row.expires_at) - now) / (24 * 60 * 60 * 1000)));
      await notifyFn(
        String(row.user_id),
        'Verified Business renewal reminder',
        `Your Verified Business badge for ${row.business_name} expires in ${daysLeft} day(s).`
      ).catch(() => {});
    }
  }

  return { expiredCount: expirable.length, remindedCount: reminders.length };
}
