import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chezadm-admin-p3-test-'));
const tempDbPath = path.join(tempDir, 'test.db');

process.env.DATABASE_PATH = tempDbPath;
process.env.DATABASE_URL = '';

const {
  closeDbForTesting,
  getDefaultExecutor,
  initDb,
  registerUserAccount,
} = await import('../server/db.ts');
const {
  INITIAL_SEED_THEMES,
  ThemeTokensSchema,
  evaluateThemeContrast,
  themeTokensToBubblePresentation,
} = await import('../shared/themes.ts');
const {
  createAdminTheme,
  duplicateAdminTheme,
  getAdminThemeDetail,
  getClientThemesState,
  grantThemeAfterVerifiedPaystackPurchase,
  grantThemeToUser,
  listAdminThemes,
  listPublicActiveThemes,
  reorderAdminThemes,
  revokeThemeFromUser,
  rollbackAdminThemeVersion,
  seedInitialThemes,
  selectClientTheme,
  updateAdminTheme,
  updateAdminThemeStatus,
} = await import('../server/admin-themes.ts');

describe('Phase 3 Admin Themes, Zod Tokens, Contrast Gate & Entitlements', () => {
  let userId = '';

  before(async () => {
    await initDb();
    const res = await registerUserAccount({
      username: 'theme_tester',
      password: 'TesterPassword123!',
      name: 'Theme Tester',
      email: 'themes@example.com',
    });
    assert.equal(res.ok, true);
    if (res.ok) userId = res.record.user.id;
  });

  after(async () => {
    await closeDbForTesting();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('rejects CSS injection strings and invalid color formats in ThemeTokensSchema', () => {
    const base = structuredClone(INITIAL_SEED_THEMES[0].tokens);

    const badColor = structuredClone(base);
    badColor.sent.textColor = 'red; background-image: url(https://evil.test)';
    assert.equal(ThemeTokensSchema.safeParse(badColor).success, false);

    const badStop = structuredClone(base);
    if (badStop.sent.background.type === 'linear') {
      badStop.sent.background.stops[0].color = 'expression(alert(1))';
    }
    assert.equal(ThemeTokensSchema.safeParse(badStop).success, false);

    const badBlur = structuredClone(base);
    badBlur.sent.backdropBlur = 99;
    assert.equal(ThemeTokensSchema.safeParse(badBlur).success, false);

    const badWeight = structuredClone(base);
    badWeight.sent.fontWeight = 900;
    assert.equal(ThemeTokensSchema.safeParse(badWeight).success, false);

    assert.equal(ThemeTokensSchema.safeParse(base).success, true);
  });

  it('seeds all 8 curated themes idempotently and passes WCAG 4.5:1 contrast across stops', async () => {
    const first = await seedInitialThemes();
    assert.equal(first.inserted, 8);
    assert.equal(first.skipped, 0);

    const second = await seedInitialThemes();
    assert.equal(second.inserted, 0);
    assert.equal(second.skipped, 8);

    const all = await listAdminThemes({ status: 'active' });
    assert.equal(all.length, 8);
    const slugs = new Set(all.map((t) => t.slug));
    for (const expected of [
      'savannah-gold',
      'maasai-shuka',
      'neon-nairobi',
      'kisumu-sunset',
      'kitenge',
      'barafu',
      'matatu-art',
      'dhahabu',
    ]) {
      assert.equal(slugs.has(expected), true, `Missing seeded theme ${expected}`);
    }

    for (const theme of all) {
      const check = evaluateThemeContrast(theme.tokens);
      assert.equal(
        check.passesActiveGate,
        true,
        `Theme ${theme.slug} contrast ${check.minRatio} failed 4.5:1`
      );
      const rendered = themeTokensToBubblePresentation(theme.tokens, 'sent');
      assert.ok(rendered.style.background);
      assert.ok(rendered.style.color);
    }

    const barafu = all.find((t) => t.slug === 'barafu');
    assert.ok(barafu);
    const barafuCheck = evaluateThemeContrast(barafu.tokens);
    assert.equal(barafuCheck.isGlass, true);
    assert.ok(barafuCheck.glassWarning);
  });

  it('enforces 4.5:1 WCAG contrast gate for active themes, versions, and rollback', async () => {
    const lowContrastTokens = structuredClone(INITIAL_SEED_THEMES[0].tokens);
    lowContrastTokens.sent.background = { type: 'solid', color: '#E2E8F0' };
    lowContrastTokens.sent.textColor = '#CBD5E1';

    const blockedActive = await createAdminTheme(
      {
        slug: 'pale-draft',
        name: 'Pale Draft',
        description: 'Low contrast test',
        status: 'active',
        tier: 'standard',
        priceKesSubunits: 4000,
        isFree: false,
        isFounderEdition: false,
        featured: false,
        tokens: lowContrastTokens,
      },
      'ADMIN1'
    );
    assert.equal(blockedActive.ok, false);

    // Allowed as draft
    const createdDraft = await createAdminTheme(
      {
        slug: 'pale-draft',
        name: 'Pale Draft',
        description: 'Low contrast test',
        status: 'draft',
        tier: 'standard',
        priceKesSubunits: 4000,
        isFree: false,
        isFounderEdition: false,
        featured: false,
        tokens: lowContrastTokens,
      },
      'ADMIN1'
    );
    assert.equal(createdDraft.ok, true);
    if (!createdDraft.ok) return;

    // Cannot promote low-contrast draft directly to active
    const publishFail = await updateAdminThemeStatus(createdDraft.theme.id, 'active', 'ADMIN1');
    assert.equal(publishFail.ok, false);

    // Fix contrast and publish in v2
    const fixedTokens = structuredClone(lowContrastTokens);
    fixedTokens.sent.textColor = '#0F172A';
    const updated = await updateAdminTheme(
      createdDraft.theme.id,
      {
        slug: 'pale-draft',
        name: 'Pale Draft Fixed',
        description: 'High contrast now',
        status: 'active',
        tier: 'standard',
        priceKesSubunits: 4000,
        isFree: false,
        isFounderEdition: false,
        featured: false,
        tokens: fixedTokens,
      },
      'ADMIN1',
      'Fixed dark ink contrast'
    );
    assert.equal(updated.ok, true);

    const detail = await getAdminThemeDetail(createdDraft.theme.id);
    assert.ok(detail);
    assert.equal(detail.versions.length, 2);
    const v1 = detail.versions.find((v) => v.versionNumber === 1);
    assert.ok(v1);

    const rolled = await rollbackAdminThemeVersion(createdDraft.theme.id, v1.id, 'ADMIN1');
    assert.equal(rolled.ok, true);
    if (rolled.ok) {
      assert.equal(rolled.restoredVersionNumber, 1);
      assert.equal(rolled.theme.name, 'Pale Draft');
    }

    const dup = await duplicateAdminTheme(createdDraft.theme.id, 'ADMIN1');
    assert.equal(dup.ok, true);
    if (dup.ok) {
      assert.equal(dup.theme.status, 'draft');
    }
  });

  it('enforces entitlements, Paystack purchase hook, maxSupply, schedule window, and reordering', async () => {
    // Paid theme cannot be selected without entitlement
    const denied = await selectClientTheme(userId, 'dhahabu');
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.status, 403);

    // Grant requires reason
    const noReason = await grantThemeToUser({
      themeId: 'dhahabu',
      userIdentifier: 'theme_tester',
      grantedBy: 'ADMIN1',
      reason: '   ',
    });
    assert.equal(noReason.ok, false);

    // Grant with reason succeeds and allows selecting
    const granted = await grantThemeToUser({
      themeId: 'dhahabu',
      userIdentifier: '@theme_tester',
      grantedBy: 'ADMIN1',
      reason: 'Founder preview grant',
    });
    assert.equal(granted.ok, true);

    const equipped = await selectClientTheme(userId, 'dhahabu');
    assert.equal(equipped.ok, true);

    // Revoke clears selected_theme_id
    const revoked = await revokeThemeFromUser({
      themeId: 'dhahabu',
      userId,
      reason: 'Trial ended',
    });
    assert.equal(revoked.ok, true);

    const afterRevokeState = await getClientThemesState(userId);
    assert.equal(afterRevokeState.selectedThemeId, '');
    assert.equal(afterRevokeState.ownedThemeIds.includes('thm_dhahabu'), false);

    // Free theme can be selected without purchase
    const freeTheme = await createAdminTheme(
      {
        slug: 'jamhuri-free',
        name: 'Jamhuri Free',
        description: 'Community free edition',
        status: 'active',
        tier: 'free',
        priceKesSubunits: 0,
        isFree: true,
        isFounderEdition: false,
        featured: false,
        tokens: INITIAL_SEED_THEMES[0].tokens,
      },
      'ADMIN1'
    );
    assert.equal(freeTheme.ok, true);
    const selectFree = await selectClientTheme(userId, 'jamhuri-free');
    assert.equal(selectFree.ok, true);

    // Limited supply + Paystack hook idempotency
    const exec = getDefaultExecutor();
    await exec.run('UPDATE themes SET max_supply = 1 WHERE slug = ?', ['dhahabu']);

    const purchase1 = await grantThemeAfterVerifiedPaystackPurchase({
      userId,
      themeIdOrSlug: 'dhahabu',
      reference: 'PSK_THEME_REF_001',
      verifiedAmountKesSubunits: 15000,
    });
    assert.equal(purchase1.ok, true);
    if (purchase1.ok) assert.equal(purchase1.alreadyGranted, false);

    // Same reference is idempotent
    const purchaseReplay = await grantThemeAfterVerifiedPaystackPurchase({
      userId,
      themeIdOrSlug: 'dhahabu',
      reference: 'PSK_THEME_REF_001',
      verifiedAmountKesSubunits: 15000,
    });
    assert.equal(purchaseReplay.ok, true);
    if (purchaseReplay.ok) assert.equal(purchaseReplay.alreadyGranted, true);

    // Second buyer sees SOLD_OUT
    const user2 = await registerUserAccount({
      username: 'second_buyer',
      password: 'BuyerPassword123!',
      name: 'Second Buyer',
      email: 'buyer2@example.com',
    });
    assert.equal(user2.ok, true);
    if (user2.ok) {
      const soldOut = await grantThemeAfterVerifiedPaystackPurchase({
        userId: user2.record.user.id,
        themeIdOrSlug: 'dhahabu',
        reference: 'PSK_THEME_REF_002',
        verifiedAmountKesSubunits: 15000,
      });
      assert.equal(soldOut.ok, false);
      if (!soldOut.ok) assert.equal(soldOut.code, 'SOLD_OUT');
    }

    // Future-scheduled theme hidden from public /api/themes
    const future = Date.now() + 3_600_000;
    const scheduled = await createAdminTheme(
      {
        slug: 'future-drop',
        name: 'Future Drop',
        description: 'Scheduled launch',
        status: 'active',
        tier: 'premium',
        priceKesSubunits: 9000,
        isFree: false,
        isFounderEdition: false,
        featured: false,
        startsAt: future,
        endsAt: future + 86_400_000,
        tokens: INITIAL_SEED_THEMES[2].tokens,
      },
      'ADMIN1'
    );
    assert.equal(scheduled.ok, true);
    const pubNow = await listPublicActiveThemes(Date.now());
    assert.equal(pubNow.some((t) => t.slug === 'future-drop'), false);

    // Reorder persists sort order
    await reorderAdminThemes(['thm_dhahabu', 'thm_savannah_gold']);
    const afterReorder = await listAdminThemes();
    assert.equal(afterReorder[0].slug, 'dhahabu');
  });
});
