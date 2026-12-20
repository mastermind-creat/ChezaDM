import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP_DB = path.join(os.tmpdir(), `chezadm-trust-p1-${process.pid}-${Date.now()}.sqlite`);
process.env.DATABASE_URL = '';
process.env.DATABASE_PATH = TMP_DB;

import { ALL_ADMIN_PERMISSIONS, ROLE_PERMISSIONS } from '../server/admin.ts';
import { getDefaultExecutor, initDb } from '../server/db.ts';
import { getTrustSuiteConfig } from '../server/trust-flags.ts';
import { TRUST_SUITE_TABLES } from '../server/trust-schema.ts';
import {
  GENESIS_PREV_HASH,
  checkLinksAgainstAllowlist,
  computeLedgerEntryHash,
  evaluateScamRules,
  hashInputForDedup,
  redactSensitiveText,
  verifyChamaLedgerChain,
  verifyConstantTimeSecret,
} from '../server/trust-security.ts';

after(() => {
  try {
    if (fs.existsSync(TMP_DB)) fs.unlinkSync(TMP_DB);
  } catch {
    // ignore cleanup error
  }
});

describe('Trust Suite Phase 1: Foundations', () => {
  it('redacts emails, Luhn card numbers, national IDs, OTP/PIN codes, and phones unless keepPhones=true', () => {
    const sample =
      'Email me at alice@example.com, ID 12345678, OTP 482910, PIN 9912, card 4111 1111 1111 1111, call 0712345678.';
    const masked = redactSensitiveText(sample);
    assert.ok(!masked.redacted.includes('alice@example.com'));
    assert.ok(!masked.redacted.includes('12345678'));
    assert.ok(!masked.redacted.includes('482910'));
    assert.ok(!masked.redacted.includes('9912'));
    assert.ok(!masked.redacted.includes('4111 1111 1111 1111'));
    assert.ok(!masked.redacted.includes('0712345678'));
    assert.ok(masked.counts.emails >= 1);
    assert.ok(masked.counts.cards >= 1);
    assert.ok(masked.counts.phones >= 1);

    const flagged = redactSensitiveText('Scammer called from 0712345678 with email bob@test.com', {
      keepPhones: true,
    });
    assert.ok(flagged.redacted.includes('0712345678'));
    assert.ok(!flagged.redacted.includes('bob@test.com'));
  });

  it('produces stable normalized hashes for deduplication', () => {
    const h1 = hashInputForDedup('  Hello   SCAM  WORLD ');
    const h2 = hashInputForDedup('hello scam world');
    assert.equal(h1, h2);
    assert.equal(h1.length, 64);
  });

  it('checks links for trusted allowlist, lookalikes, shorteners, and punycode', () => {
    const allowlist = [
      { domain: 'safaricom.co.ke', brandName: 'Safaricom', enabled: true },
      { domain: 'kra.go.ke', brandName: 'KRA', enabled: true },
    ];
    const okRes = checkLinksAgainstAllowlist('Visit https://www.safaricom.co.ke/help', allowlist);
    assert.equal(okRes.some((f) => f.flags.includes('trusted')), true);
    assert.equal(okRes.some((f) => f.flags.includes('lookalike')), false);

    const badRes = checkLinksAgainstAllowlist(
      'Claim at https://safaric0m.co.ke/win or https://bit.ly/free or https://xn--kra-9qa.go.ke',
      allowlist
    );
    assert.equal(badRes.some((f) => f.flags.includes('lookalike')), true);
    assert.equal(badRes.some((f) => f.flags.includes('shortener')), true);
    assert.equal(badRes.some((f) => f.flags.includes('punycode')), true);
  });

  it('evaluates deterministic rules and detects scam patterns', () => {
    const rules = [
      {
        id: 'r1',
        category: 'otp_pin',
        patternType: 'keyword' as const,
        pattern: 'share your otp',
        weight: 45,
        locale: 'en' as const,
        descriptionEn: 'Asks for a secret OTP or PIN.',
        descriptionSw: 'Inaomba OTP au PIN ya siri.',
        enabled: true,
      },
      {
        id: 'r2',
        category: 'urgency',
        patternType: 'keyword' as const,
        pattern: 'immediately',
        weight: 25,
        locale: 'en' as const,
        descriptionEn: 'Pressures you to act immediately.',
        descriptionSw: 'Inakulazimisha uchukue hatua haraka.',
        enabled: true,
      },
    ];
    const evalRes = evaluateScamRules('URGENT: account suspended! Share your OTP immediately', rules, []);
    assert.equal(evalRes.verdict, 'likely_scam');
    assert.ok(evalRes.score >= 70);
    assert.equal(evalRes.ruleHits.length, 2);
  });

  it('verifies CRON secrets in constant time and rejects short/empty values', () => {
    assert.equal(verifyConstantTimeSecret('short', 'short'), false);
    assert.equal(verifyConstantTimeSecret('', 'a'.repeat(32)), false);
    assert.equal(verifyConstantTimeSecret('a'.repeat(32), 'b'.repeat(32)), false);
    assert.equal(verifyConstantTimeSecret('s'.repeat(32), 's'.repeat(32)), true);
  });

  it('verifies Chama hash chain and detects tampering', () => {
    const e1Base = {
      roomId: 'CHMTEST',
      seq: 1,
      entryType: 'contribution',
      memberId: 'u1',
      amountMinor: 100000,
      method: 'mpesa_ref',
      referenceText: 'ABC123',
      reason: 'Monthly',
      actorId: 't1',
      prevHash: GENESIS_PREV_HASH,
      createdAt: 1000,
    };
    const e1 = { id: 'e1', ...e1Base, entryHash: computeLedgerEntryHash(e1Base) };
    const e2Base = {
      roomId: 'CHMTEST',
      seq: 2,
      entryType: 'contribution',
      memberId: 'u2',
      amountMinor: 200000,
      method: 'cash',
      referenceText: '',
      reason: 'Monthly',
      actorId: 't1',
      prevHash: e1.entryHash,
      createdAt: 2000,
    };
    const e2 = { id: 'e2', ...e2Base, entryHash: computeLedgerEntryHash(e2Base) };
    assert.equal(verifyChamaLedgerChain([e1, e2]).valid, true);

    const tampered = [e1, { ...e2, amountMinor: 999999 }];
    const check = verifyChamaLedgerChain(tampered);
    assert.equal(check.valid, false);
    assert.equal(check.brokenAtSeq, 2);
  });

  it('registers all 10 new permissions and defaults all feature flags to OFF', async () => {
    const required = [
      'scam:read',
      'scam:rules:write',
      'scam:reports:review',
      'alerts:publish',
      'verification:review',
      'verification:revoke',
      'chamas:read',
      'chamas:inspect',
      'chamas:suspend',
      'plans:write',
    ];
    for (const perm of required) {
      assert.ok((ALL_ADMIN_PERMISSIONS as readonly string[]).includes(perm), `Missing perm ${perm}`);
      assert.ok(ROLE_PERMISSIONS.super_admin.includes(perm as any), `super_admin missing ${perm}`);
    }

    await initDb();
    await initDb(); // idempotent second call
    const cfg = await getTrustSuiteConfig();
    assert.equal(cfg.scam_shield_enabled, false);
    assert.equal(cfg.scam_alerts_enabled, false);
    assert.equal(cfg.verification_enabled, false);
    assert.equal(cfg.chamas_enabled, false);
    assert.equal(cfg.chama_reminders_enabled, false);
    assert.equal(cfg.scam_daily_free_limit, 5);

    const exec = getDefaultExecutor();
    for (const tbl of TRUST_SUITE_TABLES) {
      const row = await exec.get<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
        [tbl]
      );
      assert.ok(row?.name === tbl, `Expected table ${tbl} to exist`);
    }
  });
});
