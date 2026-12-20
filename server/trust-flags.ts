import { getDefaultExecutor, initDb } from './db.ts';

export interface TrustSuiteConfig {
  // Feature flags — ALL default OFF (false) and strictly enforced on the server
  scam_shield_enabled: boolean;
  scam_alerts_enabled: boolean;
  verification_enabled: boolean;
  chamas_enabled: boolean;
  chama_reminders_enabled: boolean;
  scam_rewards_enabled: boolean;

  // Settings
  scam_daily_free_limit: number;
  scam_daily_premium_limit: number;
  chama_plus_price_kes_subunits: number;
  business_verification_fee_kes_subunits: number;
  chama_free_member_limit: number;

  updatedAt: number;
  updatedBy: string;
}

export const DEFAULT_TRUST_SUITE_CONFIG: TrustSuiteConfig = {
  scam_shield_enabled: false,
  scam_alerts_enabled: false,
  verification_enabled: false,
  chamas_enabled: false,
  chama_reminders_enabled: false,
  scam_rewards_enabled: false,

  scam_daily_free_limit: 5,
  scam_daily_premium_limit: 50,
  chama_plus_price_kes_subunits: 49900, // KES 499/mo
  business_verification_fee_kes_subunits: 150000, // KES 1,500/yr
  chama_free_member_limit: 15,

  updatedAt: 0,
  updatedBy: 'system',
};

const SETTINGS_KEY = 'trust_suite_config';
let cachedConfig: { data: TrustSuiteConfig; expiresAt: number } | null = null;

export function invalidateTrustSuiteConfigCache(): void {
  cachedConfig = null;
}

export async function getTrustSuiteConfig(): Promise<TrustSuiteConfig> {
  const now = Date.now();
  if (cachedConfig && cachedConfig.expiresAt > now) {
    return cachedConfig.data;
  }
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<{ value_json: string; updated_at: number | string; updated_by: string }>(
    'SELECT value_json, updated_at, updated_by FROM admin_settings WHERE key = ?',
    [SETTINGS_KEY]
  );
  const merged: TrustSuiteConfig = { ...DEFAULT_TRUST_SUITE_CONFIG };
  if (row?.value_json) {
    try {
      const parsed = JSON.parse(row.value_json);
      if (parsed && typeof parsed === 'object') {
        for (const k of Object.keys(DEFAULT_TRUST_SUITE_CONFIG) as Array<keyof TrustSuiteConfig>) {
          if (k === 'updatedAt' || k === 'updatedBy') continue;
          const defVal = DEFAULT_TRUST_SUITE_CONFIG[k];
          if (typeof defVal === 'boolean' && typeof parsed[k] === 'boolean') {
            (merged as any)[k] = parsed[k];
          } else if (typeof defVal === 'number' && typeof parsed[k] === 'number' && Number.isFinite(parsed[k])) {
            (merged as any)[k] = Math.round(parsed[k]);
          }
        }
      }
      merged.updatedAt = Number(row.updated_at || 0);
      merged.updatedBy = String(row.updated_by || 'system');
    } catch {
      // Keep strict OFF defaults on corrupt JSON
    }
  }
  cachedConfig = { data: merged, expiresAt: now + 10_000 };
  return merged;
}

export async function updateTrustSuiteConfig(
  patch: Partial<Omit<TrustSuiteConfig, 'updatedAt' | 'updatedBy'>>,
  actorId: string
): Promise<
  | { ok: true; config: TrustSuiteConfig; before: TrustSuiteConfig }
  | { ok: false; status: number; error: string }
> {
  const before = await getTrustSuiteConfig();
  const next: TrustSuiteConfig = {
    ...before,
    scam_shield_enabled:
      typeof patch.scam_shield_enabled === 'boolean' ? patch.scam_shield_enabled : before.scam_shield_enabled,
    scam_alerts_enabled:
      typeof patch.scam_alerts_enabled === 'boolean' ? patch.scam_alerts_enabled : before.scam_alerts_enabled,
    verification_enabled:
      typeof patch.verification_enabled === 'boolean' ? patch.verification_enabled : before.verification_enabled,
    chamas_enabled:
      typeof patch.chamas_enabled === 'boolean' ? patch.chamas_enabled : before.chamas_enabled,
    chama_reminders_enabled:
      typeof patch.chama_reminders_enabled === 'boolean'
        ? patch.chama_reminders_enabled
        : before.chama_reminders_enabled,
    scam_rewards_enabled:
      typeof patch.scam_rewards_enabled === 'boolean' ? patch.scam_rewards_enabled : before.scam_rewards_enabled,
    scam_daily_free_limit:
      typeof patch.scam_daily_free_limit === 'number'
        ? Math.round(patch.scam_daily_free_limit)
        : before.scam_daily_free_limit,
    scam_daily_premium_limit:
      typeof patch.scam_daily_premium_limit === 'number'
        ? Math.round(patch.scam_daily_premium_limit)
        : before.scam_daily_premium_limit,
    chama_plus_price_kes_subunits:
      typeof patch.chama_plus_price_kes_subunits === 'number'
        ? Math.round(patch.chama_plus_price_kes_subunits)
        : before.chama_plus_price_kes_subunits,
    business_verification_fee_kes_subunits:
      typeof patch.business_verification_fee_kes_subunits === 'number'
        ? Math.round(patch.business_verification_fee_kes_subunits)
        : before.business_verification_fee_kes_subunits,
    chama_free_member_limit:
      typeof patch.chama_free_member_limit === 'number'
        ? Math.round(patch.chama_free_member_limit)
        : before.chama_free_member_limit,
    updatedAt: Date.now(),
    updatedBy: actorId,
  };

  if (next.scam_daily_free_limit < 0 || next.scam_daily_free_limit > 1000) {
    return { ok: false, status: 400, error: 'Free daily scam limit must be between 0 and 1,000.' };
  }
  if (next.scam_daily_premium_limit < next.scam_daily_free_limit || next.scam_daily_premium_limit > 10000) {
    return { ok: false, status: 400, error: 'Premium daily scam limit must be >= free limit and <= 10,000.' };
  }
  if (next.chama_plus_price_kes_subunits < 1000 || next.chama_plus_price_kes_subunits > 10_000_000) {
    return { ok: false, status: 400, error: 'Chama Plus price must be between KES 10 and KES 100,000.' };
  }
  if (
    next.business_verification_fee_kes_subunits < 1000 ||
    next.business_verification_fee_kes_subunits > 50_000_000
  ) {
    return { ok: false, status: 400, error: 'Verification fee must be between KES 10 and KES 500,000.' };
  }
  if (next.chama_free_member_limit < 2 || next.chama_free_member_limit > 500) {
    return { ok: false, status: 400, error: 'Free chama member limit must be between 2 and 500.' };
  }

  const exec = getDefaultExecutor();
  const payload = {
    scam_shield_enabled: next.scam_shield_enabled,
    scam_alerts_enabled: next.scam_alerts_enabled,
    verification_enabled: next.verification_enabled,
    chamas_enabled: next.chamas_enabled,
    chama_reminders_enabled: next.chama_reminders_enabled,
    scam_rewards_enabled: next.scam_rewards_enabled,
    scam_daily_free_limit: next.scam_daily_free_limit,
    scam_daily_premium_limit: next.scam_daily_premium_limit,
    chama_plus_price_kes_subunits: next.chama_plus_price_kes_subunits,
    business_verification_fee_kes_subunits: next.business_verification_fee_kes_subunits,
    chama_free_member_limit: next.chama_free_member_limit,
  };

  await exec.run(
    `INSERT INTO admin_settings (key, value_json, updated_by, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_by = excluded.updated_by,
       updated_at = excluded.updated_at`,
    [SETTINGS_KEY, JSON.stringify(payload), actorId, next.updatedAt]
  );

  invalidateTrustSuiteConfigCache();
  return { ok: true, config: next, before };
}
