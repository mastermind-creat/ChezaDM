import type { PoolClient } from 'pg';

export const TRUST_SUITE_TABLES: string[] = [
  'scam_rules',
  'scam_trusted_domains',
  'scam_check_events',
  'scam_check_cache',
  'ai_global_daily_usage',
  'scam_reports',
  'scam_alerts',
  'scam_reporter_reputation',
  'scam_indicator_appeals',
  'business_verifications',
  'business_phone_otps',
  'business_entitlements',
  'chama_configs',
  'chama_ledger_entries',
  'chama_approval_requests',
  'chama_approvals',
  'chama_disputes',
  'chama_plan_entitlements',
  'chama_reminder_runs',
  'chama_admin_inspections',
];

const SHARED_TRUST_DDL = `
  CREATE TABLE IF NOT EXISTS scam_rules (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    pattern_type TEXT NOT NULL DEFAULT 'keyword',
    pattern TEXT NOT NULL,
    weight INTEGER NOT NULL DEFAULT 25,
    locale TEXT NOT NULL DEFAULT 'both',
    description_en TEXT NOT NULL,
    description_sw TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL DEFAULT 'system',
    created_by TEXT NOT NULL DEFAULT 'system',
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_scam_rules_enabled ON scam_rules(enabled, category);

  CREATE TABLE IF NOT EXISTS scam_trusted_domains (
    id TEXT PRIMARY KEY,
    domain TEXT NOT NULL UNIQUE,
    brand_name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'official',
    enabled INTEGER NOT NULL DEFAULT 1,
    created_by TEXT NOT NULL DEFAULT 'system',
    created_at BIGINT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS scam_check_events (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    day_key TEXT NOT NULL,
    input_hash TEXT NOT NULL,
    verdict TEXT NOT NULL,
    score INTEGER NOT NULL DEFAULT 0,
    categories_json TEXT NOT NULL DEFAULT '[]',
    rule_hits_json TEXT NOT NULL DEFAULT '[]',
    used_gemini INTEGER NOT NULL DEFAULT 0,
    cache_hit INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_scam_check_user_day ON scam_check_events(user_id, day_key);
  CREATE INDEX IF NOT EXISTS idx_scam_check_day ON scam_check_events(day_key, verdict);
  CREATE INDEX IF NOT EXISTS idx_scam_check_hash ON scam_check_events(input_hash);

  CREATE TABLE IF NOT EXISTS scam_check_cache (
    input_hash TEXT PRIMARY KEY,
    verdict TEXT NOT NULL,
    score INTEGER NOT NULL DEFAULT 0,
    categories_json TEXT NOT NULL DEFAULT '[]',
    rule_hits_json TEXT NOT NULL DEFAULT '[]',
    explanation_en TEXT NOT NULL DEFAULT '',
    explanation_sw TEXT NOT NULL DEFAULT '',
    next_steps_json TEXT NOT NULL DEFAULT '[]',
    used_gemini INTEGER NOT NULL DEFAULT 0,
    expires_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_global_daily_usage (
    day_key TEXT PRIMARY KEY,
    provider TEXT NOT NULL DEFAULT 'gemini',
    calls_count INTEGER NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS scam_reports (
    id TEXT PRIMARY KEY,
    reporter_id TEXT NOT NULL,
    category TEXT NOT NULL,
    description_redacted TEXT NOT NULL DEFAULT '',
    indicator_type TEXT NOT NULL DEFAULT 'none',
    indicator_hash TEXT NOT NULL DEFAULT '',
    indicator_normalized TEXT NOT NULL DEFAULT '',
    county TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    merged_into_id TEXT,
    rule_candidate_id TEXT,
    reviewed_by TEXT,
    review_note TEXT NOT NULL DEFAULT '',
    reviewed_at BIGINT,
    day_key TEXT NOT NULL,
    created_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_scam_reports_status ON scam_reports(status, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_scam_reports_indicator ON scam_reports(indicator_hash, status);
  CREATE INDEX IF NOT EXISTS idx_scam_reports_reporter_day ON scam_reports(reporter_id, day_key);
  CREATE INDEX IF NOT EXISTS idx_scam_reports_county ON scam_reports(county, status);

  CREATE TABLE IF NOT EXISTS scam_alerts (
    id TEXT PRIMARY KEY,
    indicator_hash TEXT NOT NULL,
    indicator_type TEXT NOT NULL,
    indicator_value TEXT NOT NULL,
    category TEXT NOT NULL,
    county TEXT NOT NULL DEFAULT 'National',
    report_count INTEGER NOT NULL DEFAULT 0,
    summary_en TEXT NOT NULL,
    summary_sw TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'published',
    published_by TEXT NOT NULL,
    published_at BIGINT NOT NULL,
    taken_down_at BIGINT,
    taken_down_by TEXT,
    taken_down_reason TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS idx_scam_alerts_county_status ON scam_alerts(status, county, published_at DESC);
  CREATE INDEX IF NOT EXISTS idx_scam_alerts_indicator ON scam_alerts(indicator_hash, status);

  CREATE TABLE IF NOT EXISTS scam_reporter_reputation (
    user_id TEXT PRIMARY KEY,
    confirmed_count INTEGER NOT NULL DEFAULT 0,
    rejected_count INTEGER NOT NULL DEFAULT 0,
    score INTEGER NOT NULL DEFAULT 0,
    badge_level TEXT NOT NULL DEFAULT 'new',
    updated_at BIGINT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS scam_indicator_appeals (
    id TEXT PRIMARY KEY,
    alert_id TEXT NOT NULL,
    appellant_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    contact_note_redacted TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    reviewed_by TEXT,
    review_note TEXT NOT NULL DEFAULT '',
    created_at BIGINT NOT NULL,
    reviewed_at BIGINT
  );
  CREATE INDEX IF NOT EXISTS idx_scam_appeals_status ON scam_indicator_appeals(status, created_at DESC);

  CREATE TABLE IF NOT EXISTS business_verifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    business_name TEXT NOT NULL,
    category TEXT NOT NULL,
    county TEXT NOT NULL,
    registration_number TEXT NOT NULL,
    verified_phone TEXT NOT NULL,
    phone_verified_at BIGINT,
    links_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'pending_payment',
    payment_reference TEXT UNIQUE,
    review_reason TEXT NOT NULL DEFAULT '',
    reviewed_by TEXT,
    reviewed_at BIGINT,
    expires_at BIGINT,
    renewal_reminded_at BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_business_verifications_user ON business_verifications(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_business_verifications_status ON business_verifications(status, created_at DESC);

  CREATE TABLE IF NOT EXISTS business_phone_otps (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    phone_e164 TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at BIGINT NOT NULL,
    verified_at BIGINT,
    created_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_business_phone_otps_user ON business_phone_otps(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS business_entitlements (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    verification_id TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'purchase',
    reference TEXT NOT NULL UNIQUE,
    starts_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    revoked_at BIGINT,
    created_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_business_entitlements_user ON business_entitlements(user_id, expires_at DESC);

  CREATE TABLE IF NOT EXISTS chama_configs (
    room_id TEXT PRIMARY KEY,
    contribution_minor BIGINT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'KES',
    frequency TEXT NOT NULL DEFAULT 'monthly',
    start_date TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'rotation',
    rotation_order_json TEXT NOT NULL DEFAULT '[]',
    fine_minor BIGINT NOT NULL DEFAULT 0,
    plan_tier TEXT NOT NULL DEFAULT 'free',
    status TEXT NOT NULL DEFAULT 'active',
    suspended_reason TEXT NOT NULL DEFAULT '',
    suspended_by TEXT,
    suspended_at BIGINT,
    next_due_at BIGINT,
    created_by TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_chama_configs_status ON chama_configs(status, plan_tier);

  CREATE TABLE IF NOT EXISTS chama_ledger_entries (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    seq BIGINT NOT NULL,
    entry_type TEXT NOT NULL,
    member_id TEXT NOT NULL,
    amount_minor BIGINT NOT NULL,
    method TEXT NOT NULL DEFAULT 'mpesa_ref',
    reference_text TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL DEFAULT '',
    reverses_entry_id TEXT,
    actor_id TEXT NOT NULL,
    approval_request_id TEXT,
    prev_hash TEXT NOT NULL,
    entry_hash TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    UNIQUE(room_id, seq)
  );
  CREATE INDEX IF NOT EXISTS idx_chama_ledger_room_seq ON chama_ledger_entries(room_id, seq ASC);
  CREATE INDEX IF NOT EXISTS idx_chama_ledger_member ON chama_ledger_entries(room_id, member_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS chama_approval_requests (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    proposed_by TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    idempotency_key TEXT NOT NULL UNIQUE,
    required_approvals INTEGER NOT NULL DEFAULT 2,
    executed_entry_id TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_chama_approval_req_room ON chama_approval_requests(room_id, status, created_at DESC);

  CREATE TABLE IF NOT EXISTS chama_approvals (
    id TEXT PRIMARY KEY,
    request_id TEXT NOT NULL,
    room_id TEXT NOT NULL,
    proposed_by TEXT NOT NULL,
    approver_id TEXT NOT NULL,
    decision TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at BIGINT NOT NULL,
    UNIQUE(request_id, approver_id),
    CHECK (approver_id <> proposed_by)
  );
  CREATE INDEX IF NOT EXISTS idx_chama_approvals_req ON chama_approvals(request_id);

  CREATE TABLE IF NOT EXISTS chama_disputes (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    ledger_entry_id TEXT NOT NULL,
    raised_by TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    resolution_note TEXT NOT NULL DEFAULT '',
    resolved_by TEXT,
    created_at BIGINT NOT NULL,
    resolved_at BIGINT
  );
  CREATE INDEX IF NOT EXISTS idx_chama_disputes_room ON chama_disputes(room_id, status, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_chama_disputes_status ON chama_disputes(status, created_at DESC);

  CREATE TABLE IF NOT EXISTS chama_plan_entitlements (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    purchased_by TEXT NOT NULL,
    plan TEXT NOT NULL DEFAULT 'plus',
    source TEXT NOT NULL DEFAULT 'purchase',
    reference TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'active',
    expires_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_chama_plan_entitlements_room ON chama_plan_entitlements(room_id, status);

  CREATE TABLE IF NOT EXISTS chama_reminder_runs (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    cycle_key TEXT NOT NULL,
    reminder_type TEXT NOT NULL,
    sent_count INTEGER NOT NULL DEFAULT 0,
    sent_at BIGINT NOT NULL,
    UNIQUE(room_id, cycle_key, reminder_type)
  );

  CREATE TABLE IF NOT EXISTS chama_admin_inspections (
    id TEXT PRIMARY KEY,
    admin_id TEXT NOT NULL,
    room_id TEXT NOT NULL,
    dispute_or_report_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_chama_inspections_room ON chama_admin_inspections(room_id, created_at DESC);
`;

export async function ensureTrustSchemaPg(
  client: PoolClient,
  enableRls: (c: PoolClient, tables: string[]) => Promise<void>
): Promise<void> {
  await client.query(SHARED_TRUST_DDL);
  await client.query(`
    ALTER TABLE room_members ADD COLUMN IF NOT EXISTS chama_role TEXT;
  `);
  // Enable RLS with NO policies on every new Postgres table (backend service role bypasses RLS).
  await enableRls(client, TRUST_SUITE_TABLES);
}

export function ensureTrustSchemaSqlite(db: { exec: (sql: string) => unknown; prepare: (sql: string) => { all: () => Array<{ name: string }> } }): void {
  db.exec(SHARED_TRUST_DDL);
  const cols = db.prepare("PRAGMA table_info('room_members')").all();
  if (!cols.some((c) => c.name === 'chama_role')) {
    db.exec('ALTER TABLE room_members ADD COLUMN chama_role TEXT');
  }
}
