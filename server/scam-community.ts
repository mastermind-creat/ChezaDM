import crypto from 'node:crypto';
import { getDefaultExecutor, initDb, withTransaction } from './db.ts';
import { createOrUpdateScamRule } from './scam-shield.ts';
import {
  hashIndicator,
  normalizeIndicatorValue,
  redactSensitiveText,
} from './trust-security.ts';

export const MIN_INDEPENDENT_REPORTS_FOR_ALERT = 3;
const MAX_REPORTS_PER_USER_PER_DAY = 10;

export const KENYAN_COUNTIES = [
  'National',
  'Nairobi',
  'Mombasa',
  'Kisumu',
  'Nakuru',
  'Kiambu',
  'Uasin Gishu',
  'Machakos',
  'Kajiado',
  'Meru',
  'Kilifi',
  'Kakamega',
  'Nyeri',
  'Kisii',
  'Garissa',
  'Turkana',
  'Other',
] as const;

export function computeReporterBadge(confirmedCount: number): { score: number; badgeLevel: string } {
  const score = Math.max(0, confirmedCount * 10);
  if (confirmedCount >= 20) return { score, badgeLevel: 'guardian' };
  if (confirmedCount >= 10) return { score, badgeLevel: 'sentinel' };
  if (confirmedCount >= 3) return { score, badgeLevel: 'scout' };
  return { score, badgeLevel: 'new' };
}

function utcDayKey(ms = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10);
}

// =========================================================================
// User: Submit Report, View Own Reputation, Browse Alerts, Lookup Indicator
// =========================================================================

export async function submitScamReport(input: {
  reporterId: string;
  category: string;
  description: string;
  indicatorType: 'phone' | 'url' | 'paybill' | 'none';
  indicatorValue?: string;
  county?: string;
}): Promise<
  | { ok: true; reportId: string; duplicate: boolean }
  | { ok: false; status: number; error: string }
> {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const dayKey = utcDayKey(now);

  const countRow = await exec.get<{ cnt: number | string }>(
    'SELECT COUNT(*) AS cnt FROM scam_reports WHERE reporter_id = ? AND day_key = ?',
    [input.reporterId, dayKey]
  );
  if (Number(countRow?.cnt || 0) >= MAX_REPORTS_PER_USER_PER_DAY) {
    return {
      ok: false,
      status: 429,
      error: `Daily report limit (${MAX_REPORTS_PER_USER_PER_DAY}) reached. Thank you for helping keep the community safe.`,
    };
  }

  const category = String(input.category || 'other').trim().slice(0, 48);
  const rawDesc = String(input.description || '').trim();
  if (rawDesc.length < 10) {
    return { ok: false, status: 400, error: 'Provide at least 10 characters describing what happened.' };
  }

  const indicatorType = input.indicatorType || 'none';
  let indicatorNormalized = '';
  let indicatorHash = '';
  if (indicatorType !== 'none') {
    const rawInd = String(input.indicatorValue || '').trim();
    const norm = normalizeIndicatorValue(indicatorType, rawInd);
    if (!norm) {
      return {
        ok: false,
        status: 400,
        error:
          indicatorType === 'phone'
            ? 'Enter a valid Kenyan phone number (e.g. 0712345678).'
            : indicatorType === 'paybill'
              ? 'Enter a valid Paybill or Till number (5–10 digits).'
              : 'Enter a valid website domain or link.',
      };
    }
    indicatorNormalized = norm;
    indicatorHash = hashIndicator(indicatorType, norm);
  }

  // Redact personal data from description (never keep bystander phones/emails/IDs/cards/OTPs)
  const { redacted } = redactSensitiveText(rawDesc.slice(0, 1000), { keepPhones: false });

  // Duplicate check: same reporter + same indicator on same day
  if (indicatorHash) {
    const dup = await exec.get<{ id: string }>(
      `SELECT id FROM scam_reports
       WHERE reporter_id = ? AND indicator_hash = ? AND day_key = ?`,
      [input.reporterId, indicatorHash, dayKey]
    );
    if (dup) {
      return { ok: true, reportId: String(dup.id), duplicate: true };
    }
  }

  const county = KENYAN_COUNTIES.includes((input.county || '') as any)
    ? String(input.county)
    : 'National';
  const id = crypto.randomUUID();
  await exec.run(
    `INSERT INTO scam_reports (
       id, reporter_id, category, description_redacted,
       indicator_type, indicator_hash, indicator_normalized,
       county, status, day_key, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
    [
      id,
      input.reporterId,
      category,
      redacted,
      indicatorType,
      indicatorHash,
      indicatorNormalized,
      county,
      dayKey,
      now,
    ]
  );

  return { ok: true, reportId: id, duplicate: false };
}

export async function getUserScamReportsAndReputation(userId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const [reports, rep] = await Promise.all([
    exec.all<any>(
      `SELECT id, category, indicator_type, county, status, created_at, review_note
       FROM scam_reports
       WHERE reporter_id = ?
       ORDER BY created_at DESC
       LIMIT 30`,
      [userId]
    ),
    exec.get<any>('SELECT * FROM scam_reporter_reputation WHERE user_id = ?', [userId]),
  ]);

  return {
    reputation: {
      confirmedCount: Number(rep?.confirmed_count || 0),
      rejectedCount: Number(rep?.rejected_count || 0),
      score: Number(rep?.score || 0),
      badgeLevel: String(rep?.badge_level || 'new'),
    },
    reports: reports.map((r) => ({
      id: String(r.id),
      category: String(r.category),
      indicatorType: String(r.indicator_type),
      county: String(r.county || 'National'),
      status: String(r.status),
      reviewNote: String(r.review_note || ''),
      createdAt: Number(r.created_at || 0),
    })),
  };
}

export async function listPublicScamAlerts(county?: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const hasCounty = county && county !== 'All' && KENYAN_COUNTIES.includes(county as any);
  const rows = await exec.all<any>(
    hasCounty
      ? `SELECT id, indicator_type, indicator_value, category, county, report_count, summary_en, summary_sw, published_at
         FROM scam_alerts
         WHERE status = 'published' AND (county = ? OR county = 'National')
         ORDER BY published_at DESC
         LIMIT 50`
      : `SELECT id, indicator_type, indicator_value, category, county, report_count, summary_en, summary_sw, published_at
         FROM scam_alerts
         WHERE status = 'published'
         ORDER BY published_at DESC
         LIMIT 50`,
    hasCounty ? [county] : []
  );

  return rows.map((r) => ({
    id: String(r.id),
    indicatorType: String(r.indicator_type),
    indicatorValue: String(r.indicator_value),
    category: String(r.category),
    county: String(r.county || 'National'),
    reportCount: Number(r.report_count || 0),
    label: `reported by ${Number(r.report_count || 0)} users`,
    summaryEn: String(r.summary_en),
    summarySw: String(r.summary_sw),
    publishedAt: Number(r.published_at || 0),
  }));
}

/**
 * Lookup returns ONLY counts and approved published alerts — never raw reports or individual names.
 */
export async function lookupScamIndicator(rawQuery: string) {
  await initDb();
  const q = String(rawQuery || '').trim();
  if (!q) return { found: false, indicatorType: 'none', reportCount: 0, alerts: [] };

  let indicatorType: 'phone' | 'url' | 'paybill' | null = null;
  let normalized: string | null = null;
  if (/^\+?[\d\s-]{9,15}$/.test(q)) {
    normalized = normalizeIndicatorValue('phone', q);
    if (normalized) indicatorType = 'phone';
  }
  if (!normalized && /^\d{5,10}$/.test(q.replace(/\s/g, ''))) {
    normalized = normalizeIndicatorValue('paybill', q);
    if (normalized) indicatorType = 'paybill';
  }
  if (!normalized) {
    normalized = normalizeIndicatorValue('url', q);
    if (normalized) indicatorType = 'url';
  }
  if (!indicatorType || !normalized) {
    return { found: false, indicatorType: 'none', reportCount: 0, alerts: [] };
  }

  const hash = hashIndicator(indicatorType, normalized);
  const exec = getDefaultExecutor();
  const [distinctReportersRow, alerts] = await Promise.all([
    exec.get<{ cnt: number | string }>(
      `SELECT COUNT(DISTINCT reporter_id) AS cnt
       FROM scam_reports
       WHERE indicator_hash = ? AND status IN ('approved', 'merged', 'open')`,
      [hash]
    ),
    exec.all<any>(
      `SELECT id, indicator_type, indicator_value, category, county, report_count, summary_en, summary_sw, published_at
       FROM scam_alerts
       WHERE indicator_hash = ? AND status = 'published'
       ORDER BY published_at DESC`,
      [hash]
    ),
  ]);

  const count = Number(distinctReportersRow?.cnt || 0);
  return {
    found: count > 0 || alerts.length > 0,
    indicatorType,
    reportCount: count,
    label: count > 0 ? `reported by ${count} users` : null,
    alerts: alerts.map((r) => ({
      id: String(r.id),
      indicatorType: String(r.indicator_type),
      indicatorValue: String(r.indicator_value),
      category: String(r.category),
      county: String(r.county),
      reportCount: Number(r.report_count || 0),
      label: `reported by ${Number(r.report_count || 0)} users`,
      summaryEn: String(r.summary_en),
      summarySw: String(r.summary_sw),
      publishedAt: Number(r.published_at || 0),
    })),
  };
}

export async function submitAlertAppeal(input: {
  alertId: string;
  appellantId: string;
  reason: string;
  contactNote?: string;
}): Promise<{ ok: true; appealId: string } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const alert = await exec.get('SELECT id FROM scam_alerts WHERE id = ?', [input.alertId]);
  if (!alert) return { ok: false, status: 404, error: 'Alert not found.' };
  const reason = String(input.reason || '').trim();
  if (reason.length < 10) {
    return { ok: false, status: 400, error: 'Provide at least 10 characters explaining your appeal.' };
  }
  const { redacted: cleanContact } = redactSensitiveText(String(input.contactNote || '').slice(0, 300), {
    keepPhones: false,
  });
  const id = crypto.randomUUID();
  await exec.run(
    `INSERT INTO scam_indicator_appeals (id, alert_id, appellant_id, reason, contact_note_redacted, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'open', ?)`,
    [id, input.alertId, input.appellantId, reason.slice(0, 1000), cleanContact, Date.now()]
  );
  return { ok: true, appealId: id };
}

// =========================================================================
// Admin Moderation Queue, Merge, Publish Alert, Takedown, Appeals, Rule Promote
// =========================================================================

export async function listAdminScamReports(filters: { status?: string; county?: string } = {}) {
  await initDb();
  const exec = getDefaultExecutor();
  const where: string[] = ['1 = 1'];
  const params: unknown[] = [];
  if (filters.status && ['open', 'approved', 'rejected', 'merged', 'taken_down'].includes(filters.status)) {
    where.push('r.status = ?');
    params.push(filters.status);
  }
  if (filters.county && filters.county !== 'All') {
    where.push('r.county = ?');
    params.push(filters.county);
  }
  const rows = await exec.all<any>(
    `SELECT r.*,
            (SELECT COUNT(DISTINCT sr2.reporter_id) FROM scam_reports sr2
             WHERE sr2.indicator_hash = r.indicator_hash AND r.indicator_hash <> ''
               AND sr2.status IN ('open', 'approved', 'merged')) AS independent_count
     FROM scam_reports r
     WHERE ${where.join(' AND ')}
     ORDER BY CASE WHEN r.status = 'open' THEN 0 ELSE 1 END, r.created_at DESC
     LIMIT 100`,
    params
  );

  return rows.map((r) => ({
    id: String(r.id),
    reporterId: String(r.reporter_id),
    category: String(r.category),
    descriptionRedacted: String(r.description_redacted || ''),
    indicatorType: String(r.indicator_type),
    indicatorNormalized: String(r.indicator_normalized || ''),
    indicatorHash: String(r.indicator_hash || ''),
    independentCount: Number(r.independent_count || 0),
    county: String(r.county || 'National'),
    status: String(r.status),
    mergedIntoId: r.merged_into_id ? String(r.merged_into_id) : null,
    ruleCandidateId: r.rule_candidate_id ? String(r.rule_candidate_id) : null,
    reviewNote: String(r.review_note || ''),
    reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
    reviewedAt: r.reviewed_at ? Number(r.reviewed_at) : null,
    createdAt: Number(r.created_at || 0),
  }));
}

async function adjustReporterReputation(exec: any, userId: string, deltaConfirmed: number, deltaRejected: number) {
  const existing = await exec.get('SELECT * FROM scam_reporter_reputation WHERE user_id = ?', [userId]);
  const confirmed = Math.max(0, Number(existing?.confirmed_count || 0) + deltaConfirmed);
  const rejected = Math.max(0, Number(existing?.rejected_count || 0) + deltaRejected);
  const { score, badgeLevel } = computeReporterBadge(confirmed);
  await exec.run(
    `INSERT INTO scam_reporter_reputation (user_id, confirmed_count, rejected_count, score, badge_level, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET
       confirmed_count = excluded.confirmed_count,
       rejected_count = excluded.rejected_count,
       score = excluded.score,
       badge_level = excluded.badge_level,
       updated_at = excluded.updated_at`,
    [userId, confirmed, rejected, score, badgeLevel, Date.now()]
  );
}

export async function reviewAdminScamReport(input: {
  reportId: string;
  action: 'approve' | 'reject';
  reviewNote?: string;
  actorId: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  return withTransaction(async (exec) => {
    const row = await exec.get<any>('SELECT * FROM scam_reports WHERE id = ?', [input.reportId]);
    if (!row) return { ok: false as const, status: 404, error: 'Report not found.' };
    const nextStatus = input.action === 'approve' ? 'approved' : 'rejected';
    await exec.run(
      `UPDATE scam_reports
       SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = ?
       WHERE id = ?`,
      [nextStatus, String(input.reviewNote || '').slice(0, 400), input.actorId, Date.now(), input.reportId]
    );
    if (String(row.status) !== nextStatus) {
      await adjustReporterReputation(
        exec,
        String(row.reporter_id),
        nextStatus === 'approved' ? 1 : 0,
        nextStatus === 'rejected' ? 1 : 0
      );
    }
    return { ok: true as const };
  });
}

export async function mergeAdminScamReport(input: {
  sourceReportId: string;
  targetReportId: string;
  actorId: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (input.sourceReportId === input.targetReportId) {
    return { ok: false, status: 400, error: 'Cannot merge a report into itself.' };
  }
  const exec = getDefaultExecutor();
  const [src, tgt] = await Promise.all([
    exec.get('SELECT id FROM scam_reports WHERE id = ?', [input.sourceReportId]),
    exec.get('SELECT id FROM scam_reports WHERE id = ?', [input.targetReportId]),
  ]);
  if (!src || !tgt) return { ok: false, status: 404, error: 'Source or target report not found.' };
  await exec.run(
    `UPDATE scam_reports
     SET status = 'merged', merged_into_id = ?, reviewed_by = ?, reviewed_at = ?
     WHERE id = ?`,
    [input.targetReportId, input.actorId, Date.now(), input.sourceReportId]
  );
  return { ok: true };
}

/**
 * HARD GATE: An indicator (phone/url/paybill) may be published publicly ONLY after
 * >= 3 independent user reports AND explicit admin approval. Never publishes names of individuals.
 */
export async function publishScamAlertFromReport(input: {
  reportId: string;
  county?: string;
  summaryEn: string;
  summarySw: string;
  actorId: string;
}): Promise<{ ok: true; alertId: string; reportCount: number } | { ok: false; status: number; error: string }> {
  await initDb();
  const exec = getDefaultExecutor();
  const report = await exec.get<any>('SELECT * FROM scam_reports WHERE id = ?', [input.reportId]);
  if (!report) return { ok: false, status: 404, error: 'Report not found.' };
  if (String(report.indicator_type) === 'none' || !String(report.indicator_hash || '')) {
    return { ok: false, status: 400, error: 'Report does not contain a phone, link, or paybill indicator.' };
  }
  if (String(report.status) !== 'approved') {
    return { ok: false, status: 400, error: 'Approve this report before publishing a public alert.' };
  }

  const countRow = await exec.get<{ cnt: number | string }>(
    `SELECT COUNT(DISTINCT reporter_id) AS cnt
     FROM scam_reports
     WHERE indicator_hash = ? AND status IN ('approved', 'merged')`,
    [String(report.indicator_hash)]
  );
  const independentCount = Number(countRow?.cnt || 0);
  if (independentCount < MIN_INDEPENDENT_REPORTS_FOR_ALERT) {
    return {
      ok: false,
      status: 400,
      error: `At least ${MIN_INDEPENDENT_REPORTS_FOR_ALERT} independent approved/merged reports are required before publishing (currently ${independentCount}).`,
    };
  }

  const alertId = crypto.randomUUID();
  const county = KENYAN_COUNTIES.includes((input.county || report.county) as any)
    ? String(input.county || report.county)
    : 'National';
  const summaryEn = redactSensitiveText(String(input.summaryEn || '').trim().slice(0, 320), {
    keepPhones: false,
  }).redacted;
  const summarySw = redactSensitiveText(String(input.summarySw || '').trim().slice(0, 320), {
    keepPhones: false,
  }).redacted;
  if (!summaryEn || !summarySw) {
    return { ok: false, status: 400, error: 'Both English and Swahili alert summaries are required.' };
  }

  await exec.run(
    `INSERT INTO scam_alerts (
       id, indicator_hash, indicator_type, indicator_value, category, county,
       report_count, summary_en, summary_sw, status, published_by, published_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?)`,
    [
      alertId,
      String(report.indicator_hash),
      String(report.indicator_type),
      String(report.indicator_normalized),
      String(report.category),
      county,
      independentCount,
      summaryEn,
      summarySw,
      input.actorId,
      Date.now(),
    ]
  );

  return { ok: true, alertId, reportCount: independentCount };
}

export async function takedownScamAlert(input: {
  alertId: string;
  reason: string;
  actorId: string;
}): Promise<boolean> {
  await initDb();
  const exec = getDefaultExecutor();
  const res = await exec.run(
    `UPDATE scam_alerts
     SET status = 'taken_down', taken_down_at = ?, taken_down_by = ?, taken_down_reason = ?
     WHERE id = ? AND status = 'published'`,
    [Date.now(), input.actorId, String(input.reason || '').slice(0, 300), input.alertId]
  );
  return res.changes > 0;
}

export async function promoteReportToScamRule(input: {
  reportId: string;
  pattern: string;
  patternType: 'keyword' | 'regex';
  weight: number;
  descriptionEn: string;
  descriptionSw: string;
  actorId: string;
}) {
  await initDb();
  const exec = getDefaultExecutor();
  const report = await exec.get<any>('SELECT * FROM scam_reports WHERE id = ?', [input.reportId]);
  if (!report) return { ok: false as const, status: 404, error: 'Report not found.' };
  if (String(report.status) !== 'approved') {
    return { ok: false as const, status: 400, error: 'Only approved reports can feed the rule library.' };
  }
  const created = await createOrUpdateScamRule({
    category: String(report.category),
    patternType: input.patternType,
    pattern: input.pattern,
    weight: input.weight,
    locale: 'both',
    descriptionEn: input.descriptionEn,
    descriptionSw: input.descriptionSw,
    enabled: false, // Requires explicit admin enable after testing
    source: 'report',
    actorId: input.actorId,
  });
  if (!created.ok) return created;
  await exec.run('UPDATE scam_reports SET rule_candidate_id = ? WHERE id = ?', [
    created.id,
    input.reportId,
  ]);
  return { ok: true as const, ruleId: created.id };
}

export async function listAdminScamAlertsAndAppeals() {
  await initDb();
  const exec = getDefaultExecutor();
  const [alerts, appeals] = await Promise.all([
    exec.all<any>('SELECT * FROM scam_alerts ORDER BY published_at DESC LIMIT 100'),
    exec.all<any>(
      `SELECT ap.*, al.indicator_value, al.indicator_type, al.county
       FROM scam_indicator_appeals ap
       LEFT JOIN scam_alerts al ON al.id = ap.alert_id
       ORDER BY CASE WHEN ap.status = 'open' THEN 0 ELSE 1 END, ap.created_at DESC
       LIMIT 100`
    ),
  ]);
  return {
    alerts: alerts.map((r) => ({
      id: String(r.id),
      indicatorType: String(r.indicator_type),
      indicatorValue: String(r.indicator_value),
      category: String(r.category),
      county: String(r.county),
      reportCount: Number(r.report_count || 0),
      summaryEn: String(r.summary_en),
      summarySw: String(r.summary_sw),
      status: String(r.status),
      publishedAt: Number(r.published_at || 0),
      takenDownReason: String(r.taken_down_reason || ''),
    })),
    appeals: appeals.map((a) => ({
      id: String(a.id),
      alertId: String(a.alert_id),
      indicatorValue: String(a.indicator_value || ''),
      indicatorType: String(a.indicator_type || ''),
      county: String(a.county || ''),
      appellantId: String(a.appellant_id),
      reason: String(a.reason),
      contactNoteRedacted: String(a.contact_note_redacted || ''),
      status: String(a.status),
      reviewNote: String(a.review_note || ''),
      createdAt: Number(a.created_at || 0),
    })),
  };
}

export async function resolveAdminAlertAppeal(input: {
  appealId: string;
  decision: 'upheld' | 'overturned';
  reviewNote: string;
  actorId: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  return withTransaction(async (exec) => {
    const appeal = await exec.get<any>('SELECT * FROM scam_indicator_appeals WHERE id = ?', [
      input.appealId,
    ]);
    if (!appeal) return { ok: false as const, status: 404, error: 'Appeal not found.' };
    await exec.run(
      `UPDATE scam_indicator_appeals
       SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = ?
       WHERE id = ?`,
      [input.decision, String(input.reviewNote || '').slice(0, 400), input.actorId, Date.now(), input.appealId]
    );
    if (input.decision === 'overturned') {
      await exec.run(
        `UPDATE scam_alerts
         SET status = 'taken_down', taken_down_at = ?, taken_down_by = ?, taken_down_reason = ?
         WHERE id = ?`,
        [Date.now(), input.actorId, `Appeal overturned: ${String(input.reviewNote || '').slice(0, 200)}`, String(appeal.alert_id)]
      );
    }
    return { ok: true as const };
  });
}
