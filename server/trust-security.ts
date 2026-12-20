import crypto from 'node:crypto';

// =========================================================================
// 1. Hashing & Constant-Time Secret Verification
// =========================================================================

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function normalizeForHash(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function hashInputForDedup(text: string): string {
  return sha256Hex(`scam-input:v1:${normalizeForHash(text)}`);
}

export function normalizeKenyanPhone(raw: string): string | null {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (/^254[71]\d{8}$/.test(digits)) return `+${digits}`;
  if (/^0[71]\d{8}$/.test(digits)) return `+254${digits.slice(1)}`;
  if (/^[71]\d{8}$/.test(digits)) return `+254${digits}`;
  return null;
}

export function normalizePaybillOrTill(raw: string): string | null {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (/^\d{5,10}$/.test(digits)) return digits;
  return null;
}

export function normalizeUrlDomain(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    const m = candidate.match(/^https?:\/\/([^/?#:]+)/i);
    const host = m?.[1]?.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    if (host && host.includes('.') && host.includes('xn--')) return host;
    return null;
  }
}

export function normalizeIndicatorValue(
  type: 'phone' | 'url' | 'paybill' | 'none',
  raw: string
): string | null {
  if (type === 'none') return null;
  if (type === 'phone') return normalizeKenyanPhone(raw);
  if (type === 'paybill') return normalizePaybillOrTill(raw);
  if (type === 'url') return normalizeUrlDomain(raw);
  return null;
}

export function hashIndicator(type: 'phone' | 'url' | 'paybill', normalizedValue: string): string {
  return sha256Hex(`scam-ind:v1:${type}:${normalizedValue.toLowerCase().trim()}`);
}

export function verifyConstantTimeSecret(provided: string | undefined, expected: string | undefined): boolean {
  const a = String(provided || '').trim();
  const b = String(expected || '').trim();
  if (!a || !b || a.length < 16 || b.length < 16) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// =========================================================================
// 2. Redaction Library
// =========================================================================

function isValidLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export interface RedactionResult {
  redacted: string;
  counts: {
    emails: number;
    cards: number;
    nationalIds: number;
    otpsOrPins: number;
    phones: number;
  };
}

/**
 * Masks sensitive personal data before LLM calls or DB storage.
 * Phone numbers are masked by default; set `keepPhones: true` ONLY when the
 * user explicitly flags the number as a scammer indicator.
 */
export function redactSensitiveText(
  rawText: string,
  options: { keepPhones?: boolean } = {}
): RedactionResult {
  const counts = {
    emails: 0,
    cards: 0,
    nationalIds: 0,
    otpsOrPins: 0,
    phones: 0,
  };

  let text = String(rawText || '');

  // 1. Emails
  text = text.replace(/\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g, () => {
    counts.emails += 1;
    return '[REDACTED_EMAIL]';
  });

  // 2. Credit/Debit card numbers (Luhn validated)
  text = text.replace(/\b(?:\d[ -]?){13,19}\b/g, (match) => {
    const digits = match.replace(/[^\d]/g, '');
    if (isValidLuhn(digits)) {
      counts.cards += 1;
      return '[REDACTED_CARD]';
    }
    return match;
  });

  // 3. Explicit PIN / OTP / verification code mentions
  text = text.replace(
    /\b((?:otp|pin|code|passcode|verification(?:\s+code)?|m-?pesa\s+pin|namba\s+ya\s+siri)\s*(?:is|:|=|-)?\s*)(\d{4,8})\b/gi,
    (_m, prefix: string) => {
      counts.otpsOrPins += 1;
      return `${prefix}[REDACTED_CODE]`;
    }
  );

  // 4. Kenyan National ID numbers (7-8 digits prefixed with ID/National ID/Kitambulisho)
  text = text.replace(
    /\b((?:national\s+id|id\s*(?:no|number|#)?|kitambulisho)\s*(?:is|:|=|-)?\s*)(\d{7,8})\b/gi,
    (_m, prefix: string) => {
      counts.nationalIds += 1;
      return `${prefix}[REDACTED_ID]`;
    }
  );

  // 5. Phone numbers (Kenyan +254 / 07 / 01 and general international E.164-like)
  if (!options.keepPhones) {
    text = text.replace(
      /(?<!\w)(?:\+?254[\s-]?(?:7|1)\d{2}[\s-]?\d{3}[\s-]?\d{3}|0(?:7|1)\d{2}[\s-]?\d{3}[\s-]?\d{3}|\+\d{1,3}[\s-]?\d{3,4}[\s-]?\d{3,4}[\s-]?\d{2,4})(?!\w)/g,
      () => {
        counts.phones += 1;
        return '[REDACTED_PHONE]';
      }
    );
  }

  // 6. Standalone 8-digit Kenyan-like ID numbers if clearly not a phone/paybill/price
  // (Only catch when not preceded by KES/Ksh/paybill/till)
  text = text.replace(
    /(?<!(?:kes|ksh|paybill|till|ref|account|acc)\.?\s{0,3})\b\d{8}\b/gi,
    (match, offset, full) => {
      const before = full.slice(Math.max(0, offset - 20), offset).toLowerCase();
      if (/kes|ksh|paybill|till|ref|account|acc|amount|shs/.test(before)) return match;
      counts.nationalIds += 1;
      return '[REDACTED_ID]';
    }
  );

  return { redacted: text, counts };
}

// =========================================================================
// 3. URL / Domain Allowlist, Lookalike, Shortener & Punycode Detection
// =========================================================================

export const KNOWN_URL_SHORTENERS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'rb.gy',
  'goo.gl',
  'ow.ly',
  'shorturl.at',
  'cutt.ly',
  'is.gd',
  'tiny.cc',
  'buff.ly',
  'rebrand.ly',
  's.id',
]);

export interface TrustedDomainEntry {
  domain: string;
  brandName: string;
  category?: string;
  enabled?: boolean;
}

export interface LinkCheckFinding {
  url: string;
  domain: string;
  flags: Array<'trusted' | 'shortener' | 'punycode' | 'lookalike' | 'suspicious_tld' | 'unverified_ip'>;
  matchedBrand?: string;
  weight: number;
  reasonEn: string;
  reasonSw: string;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) dp[j] = j;
  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function foldHomoglyphs(input: string): string {
  return input
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'l')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/rn/g, 'm')
    .replace(/vv/g, 'w');
}

function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+|(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+\/[^\s<>"{}|\\^`[\]]*|(?:www\.)?(?:xn--[a-z0-9-]+|[a-z0-9-]+)\.(?:co\.ke|go\.ke|ac\.ke|or\.ke|com|net|org|xyz|top|tk|ml|ga|cf|click|info|ly|co|cc|me|biz|vip|loan|win)\b/gi);
  if (!matches) return [];
  return Array.from(new Set(matches.map((u) => u.replace(/[.,;:!?)]+$/, '')))).slice(0, 10);
}

const SUSPICIOUS_TLDS = ['.xyz', '.top', '.tk', '.ml', '.ga', '.cf', '.click', '.loan', '.vip', '.win'];

export function checkLinksAgainstAllowlist(
  text: string,
  trustedDomains: TrustedDomainEntry[]
): LinkCheckFinding[] {
  const activeTrusted = trustedDomains.filter((d) => d.enabled !== false);
  const urls = extractUrls(text);
  const findings: LinkCheckFinding[] = [];

  for (const rawUrl of urls) {
    const domain = normalizeUrlDomain(rawUrl);
    if (!domain) continue;

    // Exact or subdomain match of trusted domain
    const exactTrusted = activeTrusted.find(
      (t) => domain === t.domain.toLowerCase() || domain.endsWith(`.${t.domain.toLowerCase()}`)
    );
    if (exactTrusted) {
      findings.push({
        url: rawUrl,
        domain,
        flags: ['trusted'],
        matchedBrand: exactTrusted.brandName,
        weight: 0,
        reasonEn: `Link matches official ${exactTrusted.brandName} domain (${exactTrusted.domain}).`,
        reasonSw: `Kiungo kinalingana na tovuti rasmi ya ${exactTrusted.brandName} (${exactTrusted.domain}).`,
      });
      continue;
    }

    const flags: LinkCheckFinding['flags'] = [];
    let weight = 0;
    let matchedBrand: string | undefined;
    const reasonsEn: string[] = [];
    const reasonsSw: string[] = [];

    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(domain)) {
      flags.push('unverified_ip');
      weight += 40;
      reasonsEn.push('Uses a raw IP address instead of a verified website domain.');
      reasonsSw.push('Inatumia namba ya IP badala ya jina rasmi la tovuti.');
    }

    if (domain.includes('xn--')) {
      flags.push('punycode');
      weight += 45;
      reasonsEn.push('Uses punycode characters that can disguise a fake lookalike website.');
      reasonsSw.push('Inatumia herufi za siri (punycode) zinazoweza kuficha tovuti bandia.');
    }

    if (KNOWN_URL_SHORTENERS.has(domain)) {
      flags.push('shortener');
      weight += 30;
      reasonsEn.push('Uses a shortened link that hides the real destination website.');
      reasonsSw.push('Inatumia kiungo kifupi kinachoficha tovuti halisi unayoenda.');
    }

    const domainRoot = domain.split('.')[0] || '';
    const foldedDomain = foldHomoglyphs(domain.replace(/[^a-z0-9.-]/g, ''));
    const foldedRoot = foldHomoglyphs(domainRoot);

    for (const trusted of activeTrusted) {
      const tDomain = trusted.domain.toLowerCase();
      const tRoot = tDomain.split('.')[0] || '';
      const tFoldedRoot = foldHomoglyphs(tRoot);
      const tBrandSlug = foldHomoglyphs(trusted.brandName.toLowerCase().replace(/[^a-z0-9]/g, ''));

      const mentionsBrand =
        (tRoot.length >= 4 && (foldedDomain.includes(tFoldedRoot) || domain.includes(tRoot))) ||
        (tBrandSlug.length >= 5 && foldedDomain.includes(tBrandSlug));

      const closeTypo =
        tRoot.length >= 4 &&
        foldedRoot.length >= 4 &&
        Math.abs(foldedRoot.length - tFoldedRoot.length) <= 2 &&
        levenshtein(foldedRoot, tFoldedRoot) <= 2 &&
        domain !== tDomain;

      if (mentionsBrand || closeTypo) {
        flags.push('lookalike');
        matchedBrand = trusted.brandName;
        weight += 55;
        reasonsEn.push(
          `Looks similar to ${trusted.brandName} (${trusted.domain}), but is NOT their official domain.`
        );
        reasonsSw.push(
          `Inafanana na ${trusted.brandName} (${trusted.domain}), lakini SI tovuti yao rasmi.`
        );
        break;
      }
    }

    if (SUSPICIOUS_TLDS.some((tld) => domain.endsWith(tld))) {
      flags.push('suspicious_tld');
      weight += 20;
      reasonsEn.push('Uses a high-risk domain ending frequently seen in scam links.');
      reasonsSw.push('Inatumia kiishio cha tovuti kinachotumiwa mara nyingi na walaghai.');
    }

    if (flags.length > 0) {
      findings.push({
        url: rawUrl,
        domain,
        flags,
        matchedBrand,
        weight: Math.min(80, weight),
        reasonEn: reasonsEn.join(' '),
        reasonSw: reasonsSw.join(' '),
      });
    }
  }

  return findings;
}

// =========================================================================
// 4. Deterministic Scam Rule Engine
// =========================================================================

export type ScamVerdict = 'likely_scam' | 'suspicious' | 'no_red_flags' | 'cant_tell';

export interface ScamRuleRecord {
  id: string;
  category: string;
  patternType: 'keyword' | 'regex';
  pattern: string;
  weight: number;
  locale: 'en' | 'sw' | 'both';
  descriptionEn: string;
  descriptionSw: string;
  enabled: boolean;
}

export interface ScamRuleHit {
  ruleId: string;
  category: string;
  weight: number;
  reasonEn: string;
  reasonSw: string;
}

export interface DeterministicEvaluation {
  verdict: ScamVerdict;
  score: number;
  categories: string[];
  ruleHits: ScamRuleHit[];
  linkFindings: LinkCheckFinding[];
  reasonsEn: string[];
  reasonsSw: string[];
  nextStepsEn: string[];
  nextStepsSw: string[];
}

export function safeRegexTest(pattern: string, input: string): boolean {
  try {
    // Reject overly long patterns to guard against catastrophic backtracking
    if (!pattern || pattern.length > 180) return false;
    const re = new RegExp(pattern, 'i');
    return re.test(input.slice(0, 4000));
  } catch {
    return false;
  }
}

export function evaluateScamRules(
  inputText: string,
  rules: ScamRuleRecord[],
  trustedDomains: TrustedDomainEntry[]
): DeterministicEvaluation {
  const cleaned = String(inputText || '').trim();
  if (cleaned.length < 8) {
    return {
      verdict: 'cant_tell',
      score: 0,
      categories: [],
      ruleHits: [],
      linkFindings: [],
      reasonsEn: ['The message is too short to check reliably. Paste more context or the full link.'],
      reasonsSw: ['Ujumbe ni mfupi sana kukaguliwa vizuri. Bandika maelezo zaidi au kiungo chote.'],
      nextStepsEn: ['Paste the full message or link before deciding.', 'When unsure, do not send money or share codes.'],
      nextStepsSw: ['Bandika ujumbe wote au kiungo kabla ya kuamua.', 'Kama huna uhakika, usitume pesa wala kushiriki namba ya siri.'],
    };
  }

  const normalized = cleaned.normalize('NFKC').toLowerCase();
  const ruleHits: ScamRuleHit[] = [];
  const categories = new Set<string>();
  const reasonsEn: string[] = [];
  const reasonsSw: string[] = [];
  let score = 0;

  for (const rule of rules) {
    if (!rule.enabled) continue;
    let matched = false;
    if (rule.patternType === 'keyword') {
      const terms = rule.pattern
        .split('|')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);
      matched = terms.some((term) => normalized.includes(term));
    } else {
      matched = safeRegexTest(rule.pattern, cleaned);
    }

    if (matched) {
      ruleHits.push({
        ruleId: rule.id,
        category: rule.category,
        weight: rule.weight,
        reasonEn: rule.descriptionEn,
        reasonSw: rule.descriptionSw,
      });
      categories.add(rule.category);
      score += Math.max(0, Math.min(100, Number(rule.weight || 0)));
      if (!reasonsEn.includes(rule.descriptionEn)) reasonsEn.push(rule.descriptionEn);
      if (!reasonsSw.includes(rule.descriptionSw)) reasonsSw.push(rule.descriptionSw);
    }
  }

  const linkFindings = checkLinksAgainstAllowlist(cleaned, trustedDomains);
  for (const lf of linkFindings) {
    if (lf.weight > 0) {
      score += lf.weight;
      categories.add('suspicious_link');
      if (!reasonsEn.includes(lf.reasonEn)) reasonsEn.push(lf.reasonEn);
      if (!reasonsSw.includes(lf.reasonSw)) reasonsSw.push(lf.reasonSw);
    }
  }

  // Cap score cleanly at 100
  const finalScore = Math.min(100, score);
  let verdict: ScamVerdict = 'no_red_flags';
  if (finalScore >= 60) verdict = 'likely_scam';
  else if (finalScore >= 25) verdict = 'suspicious';

  if (verdict === 'no_red_flags') {
    const trustedOnly = linkFindings.length > 0 && linkFindings.every((f) => f.flags.includes('trusted'));
    reasonsEn.push(
      trustedOnly
        ? 'No known scam phrases found and the link matches a trusted official domain.'
        : 'No known scam patterns were triggered by our automated checks.'
    );
    reasonsSw.push(
      trustedOnly
        ? 'Hakuna dalili za ulaghai zilizopatikana na kiungo kinalingana na tovuti rasmi.'
        : 'Hakuna mifumo ya ulaghai iliyopatikana kwenye ukaguzi wetu wa kiotomatiki.'
    );
  }

  const nextStepsEn =
    verdict === 'no_red_flags'
      ? [
          'Stay cautious — scammers constantly invent new tricks.',
          'Confirm directly via official phone numbers before sending money.',
          'Never share your M-Pesa PIN or OTP codes with anyone.',
        ]
      : [
          "Don't send money, airtime, or pay any 'release fee'.",
          'Call the official company number (do not use numbers in the message).',
          'Never share your OTP, PIN, or ID details.',
          'Report this message or number to warn others in Kenya.',
        ];

  const nextStepsSw =
    verdict === 'no_red_flags'
      ? [
          'Endelea kuwa mwangalifu — walaghai hubuni mbinu mpya kila siku.',
          'Thibitisha moja kwa moja kupitia namba rasmi kabla ya kutuma pesa.',
          'Usimpe mtu yeyote PIN yako ya M-Pesa au namba ya OTP.',
        ]
      : [
          'Usitume pesa, airtime, wala kulipa ada yoyote ya "kutoa pesa/kazi".',
          'Piga namba rasmi ya kampuni (usitumie namba zilizo kwenye ujumbe).',
          'Usishiriki OTP, PIN, au maelezo ya kitambulisho chako.',
          'Ripoti ujumbe au namba hii ili kuwaonya wengine.',
        ];

  return {
    verdict,
    score: finalScore,
    categories: Array.from(categories),
    ruleHits,
    linkFindings,
    reasonsEn: reasonsEn.slice(0, 6),
    reasonsSw: reasonsSw.slice(0, 6),
    nextStepsEn,
    nextStepsSw,
  };
}

// =========================================================================
// 5. Chama Tamper-Evident Ledger Hash Chain
// =========================================================================

export const GENESIS_PREV_HASH = '0'.repeat(64);

export interface ChamaLedgerHashPayload {
  roomId: string;
  seq: number;
  entryType: string;
  memberId: string;
  amountMinor: number;
  method: string;
  referenceText: string;
  reason: string;
  reversesEntryId?: string | null;
  actorId: string;
  approvalRequestId?: string | null;
  prevHash: string;
  createdAt: number;
}

export function computeLedgerEntryHash(entry: ChamaLedgerHashPayload): string {
  const canonical = JSON.stringify({
    roomId: entry.roomId,
    seq: Number(entry.seq),
    entryType: entry.entryType,
    memberId: entry.memberId,
    amountMinor: Number(entry.amountMinor),
    method: entry.method,
    referenceText: entry.referenceText || '',
    reason: entry.reason || '',
    reversesEntryId: entry.reversesEntryId || '',
    actorId: entry.actorId,
    approvalRequestId: entry.approvalRequestId || '',
    prevHash: entry.prevHash,
    createdAt: Number(entry.createdAt),
  });
  return sha256Hex(`chama-ledger:v1:${canonical}`);
}

export interface StoredLedgerRowForVerify extends ChamaLedgerHashPayload {
  id: string;
  entryHash: string;
}

export function verifyChamaLedgerChain(entries: StoredLedgerRowForVerify[]): {
  valid: boolean;
  checkedCount: number;
  brokenAtSeq: number | null;
  reason: string | null;
} {
  const sorted = [...entries].sort((a, b) => Number(a.seq) - Number(b.seq));
  let expectedPrev = GENESIS_PREV_HASH;
  let expectedSeq = 1;

  for (const row of sorted) {
    if (Number(row.seq) !== expectedSeq) {
      return {
        valid: false,
        checkedCount: expectedSeq - 1,
        brokenAtSeq: Number(row.seq),
        reason: `Sequence gap or duplicate detected (expected ${expectedSeq}, found ${row.seq}).`,
      };
    }
    if (row.prevHash !== expectedPrev) {
      return {
        valid: false,
        checkedCount: expectedSeq - 1,
        brokenAtSeq: Number(row.seq),
        reason: `Previous hash mismatch at sequence ${row.seq}.`,
      };
    }
    const computed = computeLedgerEntryHash(row);
    if (computed !== row.entryHash) {
      return {
        valid: false,
        checkedCount: expectedSeq - 1,
        brokenAtSeq: Number(row.seq),
        reason: `Entry hash mismatch at sequence ${row.seq}.`,
      };
    }
    expectedPrev = row.entryHash;
    expectedSeq += 1;
  }

  return {
    valid: true,
    checkedCount: sorted.length,
    brokenAtSeq: null,
    reason: null,
  };
}
