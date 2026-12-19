import crypto from 'node:crypto';
import {
  INITIAL_SEED_THEMES,
  ThemeMetadataSchema,
  ThemeTokensSchema,
  evaluateThemeContrast,
  type ThemeCatalogStatus,
  type ThemeCatalogTier,
  type ThemeTokens,
} from '../shared/themes.ts';
import { getDefaultExecutor, initDb, withTransaction } from './db.ts';
import { maskEmailForAudit } from './admin.ts';

export interface StoredThemeRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  status: ThemeCatalogStatus;
  tier: ThemeCatalogTier;
  priceKesSubunits: number;
  isFree: boolean;
  isFounderEdition: boolean;
  featured: boolean;
  sortOrder: number;
  startsAt: number | null;
  endsAt: number | null;
  maxSupply: number | null;
  soldCount: number;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  tokens: ThemeTokens;
  ownerCount?: number;
  purchaseCount?: number;
}

export interface StoredThemeVersion {
  id: string;
  themeId: string;
  versionNumber: number;
  name: string;
  description: string;
  status: ThemeCatalogStatus;
  tier: ThemeCatalogTier;
  priceKesSubunits: number;
  isFree: boolean;
  isFounderEdition: boolean;
  tokens: ThemeTokens;
  changeNote: string;
  createdBy: string;
  createdAt: number;
}

function parseTokensJson(raw: unknown): ThemeTokens {
  if (typeof raw === 'string') {
    const parsed = JSON.parse(raw);
    return ThemeTokensSchema.parse(parsed);
  }
  return ThemeTokensSchema.parse(raw);
}

function mapThemeRow(row: any): StoredThemeRecord {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    description: String(row.description || ''),
    status: (row.status || 'draft') as ThemeCatalogStatus,
    tier: (row.tier || 'standard') as ThemeCatalogTier,
    priceKesSubunits: Number(row.price_kes_subunits || 0),
    isFree: Boolean(row.is_free),
    isFounderEdition: Boolean(row.is_founder_edition),
    featured: Boolean(row.featured),
    sortOrder: Number(row.sort_order || 0),
    startsAt: row.starts_at !== null && row.starts_at !== undefined ? Number(row.starts_at) : null,
    endsAt: row.ends_at !== null && row.ends_at !== undefined ? Number(row.ends_at) : null,
    maxSupply:
      row.max_supply !== null && row.max_supply !== undefined ? Number(row.max_supply) : null,
    soldCount: Number(row.sold_count || 0),
    createdBy: String(row.created_by || 'system'),
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
    tokens: parseTokensJson(row.tokens_json),
    ...(row.owner_count !== undefined ? { ownerCount: Number(row.owner_count || 0) } : {}),
    ...(row.purchase_count !== undefined ? { purchaseCount: Number(row.purchase_count || 0) } : {}),
  };
}

function mapThemeVersionRow(row: any): StoredThemeVersion {
  return {
    id: String(row.id),
    themeId: String(row.theme_id),
    versionNumber: Number(row.version_number || 1),
    name: String(row.name),
    description: String(row.description || ''),
    status: (row.status || 'draft') as ThemeCatalogStatus,
    tier: (row.tier || 'standard') as ThemeCatalogTier,
    priceKesSubunits: Number(row.price_kes_subunits || 0),
    isFree: Boolean(row.is_free),
    isFounderEdition: Boolean(row.is_founder_edition),
    tokens: parseTokensJson(row.tokens_json),
    changeNote: String(row.change_note || ''),
    createdBy: String(row.created_by || 'system'),
    createdAt: Number(row.created_at || 0),
  };
}

// =========================================================================
// Idempotent Seed (8 Active Kenyan Curated Themes)
// =========================================================================

export async function seedInitialThemes(): Promise<{ inserted: number; skipped: number }> {
  await initDb();
  let inserted = 0;
  let skipped = 0;

  await withTransaction(async (exec) => {
    const now = Date.now();
    for (const def of INITIAL_SEED_THEMES) {
      const existing = await exec.get<{ id: string }>(
        'SELECT id FROM themes WHERE slug = ?',
        [def.slug]
      );
      if (existing) {
        skipped += 1;
        continue;
      }

      const tokens = ThemeTokensSchema.parse(def.tokens);
      const contrast = evaluateThemeContrast(tokens);
      if (!contrast.passesActiveGate) {
        throw new Error(
          `Seeded theme "${def.slug}" failed WCAG 4.5:1 contrast check (min ${contrast.minRatio}).`
        );
      }

      const id = `thm_${def.slug.replace(/-/g, '_')}`;
      const tokensJson = JSON.stringify(tokens);

      await exec.run(
        `INSERT INTO themes (
           id, slug, name, description, status, tier, price_kes_subunits,
           is_free, is_founder_edition, tokens_json, sort_order, featured,
           starts_at, ends_at, max_supply, sold_count, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, 0, 'system', ?, ?)`,
        [
          id,
          def.slug,
          def.name,
          def.description,
          def.status,
          def.tier,
          def.priceKesSubunits,
          def.isFree ? 1 : 0,
          def.isFounderEdition ? 1 : 0,
          tokensJson,
          def.sortOrder,
          def.featured ? 1 : 0,
          now,
          now,
        ]
      );

      await exec.run(
        `INSERT INTO theme_versions (
           id, theme_id, version_number, name, description, status, tier,
           price_kes_subunits, is_free, is_founder_edition, tokens_json,
           change_note, created_by, created_at
         ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 'Initial curated seed', 'system', ?)`,
        [
          crypto.randomUUID(),
          id,
          def.name,
          def.description,
          def.status,
          def.tier,
          def.priceKesSubunits,
          def.isFree ? 1 : 0,
          def.isFounderEdition ? 1 : 0,
          tokensJson,
          now,
        ]
      );

      inserted += 1;
    }
  });

  if (inserted > 0) {
    console.info(`[themes] Seeded ${inserted} curated themes (${skipped} already present).`);
  }
  return { inserted, skipped };
}

// =========================================================================
// Admin Theme Catalog CRUD, Versioning, Contrast Gate, Reorder
// =========================================================================

export async function listAdminThemes(filters?: {
  status?: string;
  tier?: string;
  q?: string;
}): Promise<StoredThemeRecord[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const whereParts: string[] = ['1 = 1'];
  const params: unknown[] = [];

  if (filters?.status && ['draft', 'active', 'archived'].includes(filters.status)) {
    whereParts.push('t.status = ?');
    params.push(filters.status);
  }
  if (filters?.tier && ['free', 'standard', 'premium', 'founder'].includes(filters.tier)) {
    whereParts.push('t.tier = ?');
    params.push(filters.tier);
  }
  const q = (filters?.q || '').trim().toLowerCase();
  if (q) {
    whereParts.push(
      '(LOWER(t.slug) LIKE ? OR LOWER(t.name) LIKE ? OR LOWER(t.description) LIKE ?)'
    );
    const like = `%${q}%`;
    params.push(like, like, like);
  }

  const rows = await exec.all<any>(
    `SELECT t.*,
            (SELECT COUNT(*) FROM user_themes ut WHERE ut.theme_id = t.id) AS owner_count,
            (SELECT COUNT(*) FROM user_themes ut WHERE ut.theme_id = t.id AND ut.source = 'purchase') AS purchase_count
     FROM themes t
     WHERE ${whereParts.join(' AND ')}
     ORDER BY t.sort_order ASC, t.created_at ASC`,
    params
  );

  return rows.map(mapThemeRow);
}

export async function getAdminThemeDetail(themeId: string): Promise<{
  theme: StoredThemeRecord;
  versions: StoredThemeVersion[];
  contrast: ReturnType<typeof evaluateThemeContrast>;
  sales: {
    ownerCount: number;
    purchaseCount: number;
    grantCount: number;
    promoCount: number;
    revenueKesSubunits: number;
  };
} | null> {
  await initDb();
  const exec = getDefaultExecutor();
  const row = await exec.get<any>('SELECT * FROM themes WHERE id = ? OR slug = ?', [
    themeId,
    themeId,
  ]);
  if (!row) return null;

  const theme = mapThemeRow(row);
  const [versionRows, statsRow] = await Promise.all([
    exec.all<any>(
      'SELECT * FROM theme_versions WHERE theme_id = ? ORDER BY version_number DESC',
      [theme.id]
    ),
    exec.get<any>(
      `SELECT
         COUNT(*) AS owner_count,
         SUM(CASE WHEN source = 'purchase' THEN 1 ELSE 0 END) AS purchase_count,
         SUM(CASE WHEN source = 'grant' THEN 1 ELSE 0 END) AS grant_count,
         SUM(CASE WHEN source = 'promo' THEN 1 ELSE 0 END) AS promo_count
       FROM user_themes
       WHERE theme_id = ?`,
      [theme.id]
    ),
  ]);

  const purchaseCount = Number(statsRow?.purchase_count || 0);
  return {
    theme,
    versions: versionRows.map(mapThemeVersionRow),
    contrast: evaluateThemeContrast(theme.tokens),
    sales: {
      ownerCount: Number(statsRow?.owner_count || 0),
      purchaseCount,
      grantCount: Number(statsRow?.grant_count || 0),
      promoCount: Number(statsRow?.promo_count || 0),
      revenueKesSubunits: purchaseCount * theme.priceKesSubunits,
    },
  };
}

export async function createAdminTheme(
  rawInput: unknown,
  actorId: string
): Promise<
  | { ok: true; theme: StoredThemeRecord }
  | { ok: false; status: number; error: string; details?: unknown }
> {
  const parsed = ThemeMetadataSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.error.issues[0]?.message || 'Invalid theme schema.',
      details: parsed.error.issues,
    };
  }

  const data = parsed.data;
  if (data.startsAt && data.endsAt && data.endsAt <= data.startsAt) {
    return { ok: false, status: 400, error: 'Schedule end date must be after start date.' };
  }

  const effectivePrice = data.isFree ? 0 : data.priceKesSubunits;
  const contrast = evaluateThemeContrast(data.tokens);
  if (data.status === 'active' && !contrast.passesActiveGate) {
    return {
      ok: false,
      status: 400,
      error: `Cannot publish theme as active: minimum contrast ratio is ${contrast.minRatio}:1 (WCAG 4.5:1 required across all fills/stops).`,
      details: contrast,
    };
  }

  return withTransaction(async (exec) => {
    const slugExists = await exec.get('SELECT id FROM themes WHERE slug = ?', [data.slug]);
    if (slugExists) {
      return { ok: false as const, status: 409, error: `Slug "${data.slug}" already exists.` };
    }

    const maxSortRow = await exec.get<{ m: number | string | null }>(
      'SELECT COALESCE(MAX(sort_order), 0) AS m FROM themes'
    );
    const nextSort = Number(maxSortRow?.m || 0) + 1;
    const id = `thm_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const now = Date.now();
    const tokensJson = JSON.stringify(data.tokens);

    await exec.run(
      `INSERT INTO themes (
         id, slug, name, description, status, tier, price_kes_subunits,
         is_free, is_founder_edition, tokens_json, sort_order, featured,
         starts_at, ends_at, max_supply, sold_count, created_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [
        id,
        data.slug,
        data.name,
        data.description,
        data.status,
        data.tier,
        effectivePrice,
        data.isFree ? 1 : 0,
        data.isFounderEdition ? 1 : 0,
        tokensJson,
        nextSort,
        data.featured ? 1 : 0,
        data.startsAt ?? null,
        data.endsAt ?? null,
        data.maxSupply ?? null,
        actorId,
        now,
        now,
      ]
    );

    await exec.run(
      `INSERT INTO theme_versions (
         id, theme_id, version_number, name, description, status, tier,
         price_kes_subunits, is_free, is_founder_edition, tokens_json,
         change_note, created_by, created_at
       ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 'Initial creation', ?, ?)`,
      [
        crypto.randomUUID(),
        id,
        data.name,
        data.description,
        data.status,
        data.tier,
        effectivePrice,
        data.isFree ? 1 : 0,
        data.isFounderEdition ? 1 : 0,
        tokensJson,
        actorId,
        now,
      ]
    );

    const created = await exec.get('SELECT * FROM themes WHERE id = ?', [id]);
    return { ok: true as const, theme: mapThemeRow(created) };
  });
}

export async function updateAdminTheme(
  themeId: string,
  rawInput: unknown,
  actorId: string,
  changeNote = 'Updated theme tokens'
): Promise<
  | { ok: true; theme: StoredThemeRecord; before: StoredThemeRecord }
  | { ok: false; status: number; error: string; details?: unknown }
> {
  const parsed = ThemeMetadataSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.error.issues[0]?.message || 'Invalid theme schema.',
      details: parsed.error.issues,
    };
  }

  const data = parsed.data;
  if (data.startsAt && data.endsAt && data.endsAt <= data.startsAt) {
    return { ok: false, status: 400, error: 'Schedule end date must be after start date.' };
  }

  const effectivePrice = data.isFree ? 0 : data.priceKesSubunits;
  const contrast = evaluateThemeContrast(data.tokens);
  if (data.status === 'active' && !contrast.passesActiveGate) {
    return {
      ok: false,
      status: 400,
      error: `Cannot save as active: minimum contrast ratio is ${contrast.minRatio}:1 (WCAG 4.5:1 required).`,
      details: contrast,
    };
  }

  return withTransaction(async (exec) => {
    const existingRow = await exec.get('SELECT * FROM themes WHERE id = ?', [themeId]);
    if (!existingRow) {
      return { ok: false as const, status: 404, error: 'Theme not found.' };
    }
    const before = mapThemeRow(existingRow);

    if (data.slug !== before.slug) {
      const conflict = await exec.get('SELECT id FROM themes WHERE slug = ? AND id != ?', [
        data.slug,
        themeId,
      ]);
      if (conflict) {
        return { ok: false as const, status: 409, error: `Slug "${data.slug}" is already in use.` };
      }
    }

    const verRow = await exec.get<{ max_v: number | string | null }>(
      'SELECT COALESCE(MAX(version_number), 0) AS max_v FROM theme_versions WHERE theme_id = ?',
      [themeId]
    );
    const nextVersion = Number(verRow?.max_v || 0) + 1;
    const now = Date.now();
    const tokensJson = JSON.stringify(data.tokens);

    await exec.run(
      `UPDATE themes
       SET slug = ?,
           name = ?,
           description = ?,
           status = ?,
           tier = ?,
           price_kes_subunits = ?,
           is_free = ?,
           is_founder_edition = ?,
           tokens_json = ?,
           featured = ?,
           starts_at = ?,
           ends_at = ?,
           max_supply = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        data.slug,
        data.name,
        data.description,
        data.status,
        data.tier,
        effectivePrice,
        data.isFree ? 1 : 0,
        data.isFounderEdition ? 1 : 0,
        tokensJson,
        data.featured ? 1 : 0,
        data.startsAt ?? null,
        data.endsAt ?? null,
        data.maxSupply ?? null,
        now,
        themeId,
      ]
    );

    await exec.run(
      `INSERT INTO theme_versions (
         id, theme_id, version_number, name, description, status, tier,
         price_kes_subunits, is_free, is_founder_edition, tokens_json,
         change_note, created_by, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        themeId,
        nextVersion,
        data.name,
        data.description,
        data.status,
        data.tier,
        effectivePrice,
        data.isFree ? 1 : 0,
        data.isFounderEdition ? 1 : 0,
        tokensJson,
        changeNote.slice(0, 200),
        actorId,
        now,
      ]
    );

    const updated = await exec.get('SELECT * FROM themes WHERE id = ?', [themeId]);
    return { ok: true as const, theme: mapThemeRow(updated), before };
  });
}

export async function updateAdminThemeStatus(
  themeId: string,
  nextStatus: ThemeCatalogStatus,
  actorId: string
): Promise<
  | { ok: true; theme: StoredThemeRecord; previousStatus: ThemeCatalogStatus }
  | { ok: false; status: number; error: string }
> {
  return withTransaction(async (exec) => {
    const row = await exec.get('SELECT * FROM themes WHERE id = ?', [themeId]);
    if (!row) return { ok: false as const, status: 404, error: 'Theme not found.' };
    const theme = mapThemeRow(row);

    if (nextStatus === 'active') {
      const contrast = evaluateThemeContrast(theme.tokens);
      if (!contrast.passesActiveGate) {
        return {
          ok: false as const,
          status: 400,
          error: `Cannot publish "${theme.name}" as active: contrast ${contrast.minRatio}:1 is below 4.5:1.`,
        };
      }
    }

    const verRow = await exec.get<{ max_v: number | string | null }>(
      'SELECT COALESCE(MAX(version_number), 0) AS max_v FROM theme_versions WHERE theme_id = ?',
      [themeId]
    );
    const nextVersion = Number(verRow?.max_v || 0) + 1;
    const now = Date.now();
    const tokensJson = JSON.stringify(theme.tokens);

    await exec.run('UPDATE themes SET status = ?, updated_at = ? WHERE id = ?', [
      nextStatus,
      now,
      themeId,
    ]);

    await exec.run(
      `INSERT INTO theme_versions (
         id, theme_id, version_number, name, description, status, tier,
         price_kes_subunits, is_free, is_founder_edition, tokens_json,
         change_note, created_by, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        themeId,
        nextVersion,
        theme.name,
        theme.description,
        nextStatus,
        theme.tier,
        theme.priceKesSubunits,
        theme.isFree ? 1 : 0,
        theme.isFounderEdition ? 1 : 0,
        tokensJson,
        `Status changed: ${theme.status} -> ${nextStatus}`,
        actorId,
        now,
      ]
    );

    const refreshed = await exec.get('SELECT * FROM themes WHERE id = ?', [themeId]);
    return {
      ok: true as const,
      theme: mapThemeRow(refreshed),
      previousStatus: theme.status,
    };
  });
}

export async function duplicateAdminTheme(
  themeId: string,
  actorId: string
): Promise<
  | { ok: true; theme: StoredThemeRecord }
  | { ok: false; status: number; error: string }
> {
  return withTransaction(async (exec) => {
    const sourceRow = await exec.get('SELECT * FROM themes WHERE id = ?', [themeId]);
    if (!sourceRow) return { ok: false as const, status: 404, error: 'Theme not found.' };
    const source = mapThemeRow(sourceRow);

    let copySlug = `${source.slug}-copy`;
    for (let i = 2; i <= 50; i += 1) {
      const exists = await exec.get('SELECT 1 FROM themes WHERE slug = ?', [copySlug]);
      if (!exists) break;
      copySlug = `${source.slug}-copy-${i}`;
    }

    const maxSortRow = await exec.get<{ m: number | string | null }>(
      'SELECT COALESCE(MAX(sort_order), 0) AS m FROM themes'
    );
    const nextSort = Number(maxSortRow?.m || 0) + 1;
    const newId = `thm_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const now = Date.now();
    const tokensJson = JSON.stringify(source.tokens);
    const copyName = `${source.name} Copy`.slice(0, 60);

    await exec.run(
      `INSERT INTO themes (
         id, slug, name, description, status, tier, price_kes_subunits,
         is_free, is_founder_edition, tokens_json, sort_order, featured,
         starts_at, ends_at, max_supply, sold_count, created_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 0, ?, ?, ?)`,
      [
        newId,
        copySlug,
        copyName,
        source.description,
        source.tier,
        source.priceKesSubunits,
        source.isFree ? 1 : 0,
        source.isFounderEdition ? 1 : 0,
        tokensJson,
        nextSort,
        source.startsAt,
        source.endsAt,
        source.maxSupply,
        actorId,
        now,
        now,
      ]
    );

    await exec.run(
      `INSERT INTO theme_versions (
         id, theme_id, version_number, name, description, status, tier,
         price_kes_subunits, is_free, is_founder_edition, tokens_json,
         change_note, created_by, created_at
       ) VALUES (?, ?, 1, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        newId,
        copyName,
        source.description,
        source.tier,
        source.priceKesSubunits,
        source.isFree ? 1 : 0,
        source.isFounderEdition ? 1 : 0,
        tokensJson,
        `Duplicated from ${source.slug}`,
        actorId,
        now,
      ]
    );

    const created = await exec.get('SELECT * FROM themes WHERE id = ?', [newId]);
    return { ok: true as const, theme: mapThemeRow(created) };
  });
}

export async function reorderAdminThemes(orderedIds: string[]): Promise<void> {
  await withTransaction(async (exec) => {
    const now = Date.now();
    for (let idx = 0; idx < orderedIds.length; idx += 1) {
      const id = String(orderedIds[idx] || '').trim();
      if (!id) continue;
      await exec.run('UPDATE themes SET sort_order = ?, updated_at = ? WHERE id = ?', [
        idx + 1,
        now,
        id,
      ]);
    }
  });
}

export async function rollbackAdminThemeVersion(
  themeId: string,
  versionId: string,
  actorId: string
): Promise<
  | { ok: true; theme: StoredThemeRecord; restoredVersionNumber: number }
  | { ok: false; status: number; error: string }
> {
  return withTransaction(async (exec) => {
    const [themeRow, versionRow] = await Promise.all([
      exec.get('SELECT * FROM themes WHERE id = ?', [themeId]),
      exec.get('SELECT * FROM theme_versions WHERE id = ? AND theme_id = ?', [versionId, themeId]),
    ]);
    if (!themeRow || !versionRow) {
      return { ok: false as const, status: 404, error: 'Theme or version snapshot not found.' };
    }

    const ver = mapThemeVersionRow(versionRow);
    const contrast = evaluateThemeContrast(ver.tokens);
    const targetStatus: ThemeCatalogStatus =
      ver.status === 'active' && !contrast.passesActiveGate ? 'draft' : ver.status;

    const maxVerRow = await exec.get<{ max_v: number | string | null }>(
      'SELECT COALESCE(MAX(version_number), 0) AS max_v FROM theme_versions WHERE theme_id = ?',
      [themeId]
    );
    const nextVersion = Number(maxVerRow?.max_v || 0) + 1;
    const now = Date.now();
    const tokensJson = JSON.stringify(ver.tokens);

    await exec.run(
      `UPDATE themes
       SET name = ?,
           description = ?,
           status = ?,
           tier = ?,
           price_kes_subunits = ?,
           is_free = ?,
           is_founder_edition = ?,
           tokens_json = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        ver.name,
        ver.description,
        targetStatus,
        ver.tier,
        ver.priceKesSubunits,
        ver.isFree ? 1 : 0,
        ver.isFounderEdition ? 1 : 0,
        tokensJson,
        now,
        themeId,
      ]
    );

    await exec.run(
      `INSERT INTO theme_versions (
         id, theme_id, version_number, name, description, status, tier,
         price_kes_subunits, is_free, is_founder_edition, tokens_json,
         change_note, created_by, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        themeId,
        nextVersion,
        ver.name,
        ver.description,
        targetStatus,
        ver.tier,
        ver.priceKesSubunits,
        ver.isFree ? 1 : 0,
        ver.isFounderEdition ? 1 : 0,
        tokensJson,
        `Rolled back to v${ver.versionNumber}`,
        actorId,
        now,
      ]
    );

    const updated = await exec.get('SELECT * FROM themes WHERE id = ?', [themeId]);
    return {
      ok: true as const,
      theme: mapThemeRow(updated),
      restoredVersionNumber: ver.versionNumber,
    };
  });
}

// =========================================================================
// Entitlements (Grant / Revoke / List) + Paystack Purchase Hook
// =========================================================================

export async function listThemeEntitlements(themeId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const themeRow = await exec.get('SELECT * FROM themes WHERE id = ? OR slug = ?', [
    themeId,
    themeId,
  ]);
  if (!themeRow) return null;
  const theme = mapThemeRow(themeRow);

  const rows = await exec.all<any>(
    `SELECT ut.id, ut.user_id, ut.source, ut.granted_by, ut.reason, ut.reference, ut.created_at,
            u.name AS user_name, u.username AS user_username, u.email AS user_email,
            gb.username AS granted_by_username
     FROM user_themes ut
     INNER JOIN users u ON u.id = ut.user_id
     LEFT JOIN users gb ON gb.id = ut.granted_by
     WHERE ut.theme_id = ?
     ORDER BY ut.created_at DESC
     LIMIT 200`,
    [theme.id]
  );

  return {
    theme,
    entitlements: rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      userName: String(r.user_name || ''),
      userUsername: String(r.user_username || ''),
      maskedEmail: r.user_email ? maskEmailForAudit(String(r.user_email)) : '',
      source: String(r.source || 'grant'),
      grantedBy: r.granted_by ? String(r.granted_by) : null,
      grantedByUsername: r.granted_by_username ? String(r.granted_by_username) : null,
      reason: String(r.reason || ''),
      reference: r.reference ? String(r.reference) : null,
      createdAt: Number(r.created_at || 0),
    })),
  };
}

export async function listUserThemeEntitlements(userId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const userRow = await exec.get<{ id: string; selected_theme_id: string | null }>(
    'SELECT id, selected_theme_id FROM users WHERE id = ?',
    [userId]
  );
  if (!userRow) return null;

  const [ownedRows, allThemes] = await Promise.all([
    exec.all<any>(
      `SELECT ut.id, ut.theme_id, ut.source, ut.granted_by, ut.reason, ut.reference, ut.created_at,
              t.slug, t.name, t.tier, t.price_kes_subunits, t.status,
              gb.username AS granted_by_username
       FROM user_themes ut
       INNER JOIN themes t ON t.id = ut.theme_id
       LEFT JOIN users gb ON gb.id = ut.granted_by
       WHERE ut.user_id = ?
       ORDER BY ut.created_at DESC`,
      [userId]
    ),
    listAdminThemes(),
  ]);

  return {
    selectedThemeId: String(userRow.selected_theme_id || ''),
    entitlements: ownedRows.map((r) => ({
      id: String(r.id),
      themeId: String(r.theme_id),
      slug: String(r.slug),
      name: String(r.name),
      tier: String(r.tier),
      priceKesSubunits: Number(r.price_kes_subunits || 0),
      status: String(r.status),
      source: String(r.source || 'grant'),
      grantedBy: r.granted_by ? String(r.granted_by) : null,
      grantedByUsername: r.granted_by_username ? String(r.granted_by_username) : null,
      reason: String(r.reason || ''),
      reference: r.reference ? String(r.reference) : null,
      createdAt: Number(r.created_at || 0),
    })),
    catalogThemes: allThemes.map((t) => ({
      id: t.id,
      slug: t.slug,
      name: t.name,
      tier: t.tier,
      status: t.status,
      isFree: t.isFree,
      priceKesSubunits: t.priceKesSubunits,
    })),
  };
}

export async function grantThemeToUser(input: {
  themeId: string;
  userIdentifier: string;
  source?: 'grant' | 'promo';
  grantedBy: string;
  reason: string;
}): Promise<
  | { ok: true; userId: string; userUsername: string; themeId: string; themeSlug: string }
  | { ok: false; status: number; error: string }
> {
  const cleanReason = input.reason.trim().slice(0, 300);
  if (!cleanReason) {
    return { ok: false, status: 400, error: 'A reason is required to grant a theme.' };
  }

  return withTransaction(async (exec) => {
    const themeRow = await exec.get('SELECT * FROM themes WHERE id = ? OR slug = ?', [
      input.themeId,
      input.themeId,
    ]);
    if (!themeRow) return { ok: false as const, status: 404, error: 'Theme not found.' };
    const theme = mapThemeRow(themeRow);

    const cleanTarget = input.userIdentifier.trim().replace(/^@/, '');
    const userRow = await exec.get<{ id: string; username: string | null; is_anonymous: number }>(
      'SELECT id, username, is_anonymous FROM users WHERE id = ? OR username_lower = ?',
      [cleanTarget, cleanTarget.toLowerCase()]
    );
    if (!userRow) {
      return { ok: false as const, status: 404, error: 'Target user not found.' };
    }

    const existing = await exec.get(
      'SELECT id FROM user_themes WHERE user_id = ? AND theme_id = ?',
      [userRow.id, theme.id]
    );
    if (existing) {
      return { ok: false as const, status: 409, error: 'User already owns this theme.' };
    }

    const source = input.source === 'promo' ? 'promo' : 'grant';
    await exec.run(
      `INSERT INTO user_themes (
         id, user_id, theme_id, source, granted_by, reason, reference, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
      [crypto.randomUUID(), userRow.id, theme.id, source, input.grantedBy, cleanReason, Date.now()]
    );

    return {
      ok: true as const,
      userId: String(userRow.id),
      userUsername: String(userRow.username || userRow.id),
      themeId: theme.id,
      themeSlug: theme.slug,
    };
  });
}

export async function revokeThemeFromUser(input: {
  themeId: string;
  userId: string;
  reason: string;
}): Promise<
  | { ok: true; userId: string; themeId: string }
  | { ok: false; status: number; error: string }
> {
  const cleanReason = input.reason.trim().slice(0, 300);
  if (!cleanReason) {
    return { ok: false, status: 400, error: 'A reason is required to revoke a theme.' };
  }

  return withTransaction(async (exec) => {
    const themeRow = await exec.get('SELECT * FROM themes WHERE id = ? OR slug = ?', [
      input.themeId,
      input.themeId,
    ]);
    if (!themeRow) return { ok: false as const, status: 404, error: 'Theme not found.' };
    const theme = mapThemeRow(themeRow);

    const del = await exec.run(
      'DELETE FROM user_themes WHERE user_id = ? AND theme_id = ?',
      [input.userId, theme.id]
    );
    if (del.changes === 0) {
      return { ok: false as const, status: 404, error: 'User does not have an entitlement for this theme.' };
    }

    if (!theme.isFree) {
      await exec.run(
        `UPDATE users
         SET selected_theme_id = '', updated_at = ?
         WHERE id = ? AND selected_theme_id = ?`,
        [Date.now(), input.userId, theme.id]
      );
    }

    return { ok: true as const, userId: input.userId, themeId: theme.id };
  });
}

/**
 * Purchase integration hook for the future Paystack theme checkout flow:
 * Creates a `user_themes` entitlement (`source = 'purchase'`) idempotently on `reference`,
 * verifies verified payment subunits >= theme price, and increments `themes.sold_count`
 * while respecting optional `max_supply`.
 */
export async function grantThemeAfterVerifiedPaystackPurchase(input: {
  userId: string;
  themeIdOrSlug: string;
  reference: string;
  verifiedAmountKesSubunits: number;
}): Promise<
  | { ok: true; alreadyGranted: boolean; themeId: string }
  | { ok: false; code: 'NOT_FOUND' | 'AMOUNT_MISMATCH' | 'SOLD_OUT'; error: string }
> {
  return withTransaction(async (exec) => {
    const existingByRef = await exec.get<{ theme_id: string }>(
      'SELECT theme_id FROM user_themes WHERE reference = ?',
      [input.reference]
    );
    if (existingByRef) {
      return { ok: true as const, alreadyGranted: true, themeId: String(existingByRef.theme_id) };
    }

    const themeRow = await exec.get('SELECT * FROM themes WHERE id = ? OR slug = ?', [
      input.themeIdOrSlug,
      input.themeIdOrSlug,
    ]);
    if (!themeRow) {
      return { ok: false as const, code: 'NOT_FOUND', error: 'Theme not found.' };
    }
    const theme = mapThemeRow(themeRow);

    if (input.verifiedAmountKesSubunits < theme.priceKesSubunits) {
      return {
        ok: false as const,
        code: 'AMOUNT_MISMATCH',
        error: 'Verified Paystack amount is less than theme price.',
      };
    }

    const existingOwned = await exec.get(
      'SELECT id FROM user_themes WHERE user_id = ? AND theme_id = ?',
      [input.userId, theme.id]
    );
    if (existingOwned) {
      return { ok: true as const, alreadyGranted: true, themeId: theme.id };
    }

    if (theme.maxSupply !== null) {
      const supplyClaim = await exec.run(
        `UPDATE themes
         SET sold_count = sold_count + 1, updated_at = ?
         WHERE id = ? AND sold_count < max_supply`,
        [Date.now(), theme.id]
      );
      if (supplyClaim.changes === 0) {
        return { ok: false as const, code: 'SOLD_OUT', error: 'Theme edition is sold out.' };
      }
    } else {
      await exec.run(
        'UPDATE themes SET sold_count = sold_count + 1, updated_at = ? WHERE id = ?',
        [Date.now(), theme.id]
      );
    }

    await exec.run(
      `INSERT INTO user_themes (
         id, user_id, theme_id, source, granted_by, reason, reference, created_at
       ) VALUES (?, ?, ?, 'purchase', NULL, 'Paystack verified purchase', ?, ?)
       ON CONFLICT (user_id, theme_id) DO NOTHING`,
      [crypto.randomUUID(), input.userId, theme.id, input.reference, Date.now()]
    );

    return { ok: true as const, alreadyGranted: false, themeId: theme.id };
  });
}

// =========================================================================
// Public Read-Only & Client Theme Endpoints
// =========================================================================

export interface PublicThemeSummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  tier: ThemeCatalogTier;
  priceKesSubunits: number;
  isFree: boolean;
  isFounderEdition: boolean;
  featured: boolean;
  sortOrder: number;
  startsAt: number | null;
  endsAt: number | null;
  maxSupply: number | null;
  soldCount: number;
  tokens: ThemeTokens;
}

function toPublicThemeSummary(t: StoredThemeRecord): PublicThemeSummary {
  return {
    id: t.id,
    slug: t.slug,
    name: t.name,
    description: t.description,
    tier: t.tier,
    priceKesSubunits: t.priceKesSubunits,
    isFree: t.isFree,
    isFounderEdition: t.isFounderEdition,
    featured: t.featured,
    sortOrder: t.sortOrder,
    startsAt: t.startsAt,
    endsAt: t.endsAt,
    maxSupply: t.maxSupply,
    soldCount: t.soldCount,
    tokens: t.tokens,
  };
}

export async function listPublicActiveThemes(now = Date.now()): Promise<PublicThemeSummary[]> {
  await initDb();
  const exec = getDefaultExecutor();
  const rows = await exec.all<any>(
    `SELECT * FROM themes
     WHERE status = 'active'
       AND (starts_at IS NULL OR starts_at <= ?)
       AND (ends_at IS NULL OR ends_at >= ?)
     ORDER BY sort_order ASC, created_at ASC`,
    [now, now]
  );
  return rows.map(mapThemeRow).map(toPublicThemeSummary);
}

export async function getClientThemesState(userId: string) {
  await initDb();
  const exec = getDefaultExecutor();
  const now = Date.now();
  const [userRow, activeThemes, ownedRows] = await Promise.all([
    exec.get<{ selected_theme_id: string | null }>(
      'SELECT selected_theme_id FROM users WHERE id = ?',
      [userId]
    ),
    listPublicActiveThemes(now),
    exec.all<any>(
      `SELECT ut.theme_id, ut.source, ut.created_at, t.*
       FROM user_themes ut
       INNER JOIN themes t ON t.id = ut.theme_id
       WHERE ut.user_id = ?`,
      [userId]
    ),
  ]);

  const byId = new Map<string, PublicThemeSummary>();
  for (const t of activeThemes) byId.set(t.id, t);

  const ownedThemeIds: string[] = [];
  const entitlements: Array<{ themeId: string; source: string; createdAt: number }> = [];

  for (const r of ownedRows) {
    const mapped = mapThemeRow(r);
    ownedThemeIds.push(mapped.id);
    entitlements.push({
      themeId: mapped.id,
      source: String(r.source || 'grant'),
      createdAt: Number(r.created_at || 0),
    });
    if (!byId.has(mapped.id) && mapped.status !== 'archived') {
      byId.set(mapped.id, toPublicThemeSummary(mapped));
    }
  }

  return {
    selectedThemeId: String(userRow?.selected_theme_id || ''),
    ownedThemeIds,
    entitlements,
    themes: Array.from(byId.values()).sort((a, b) => a.sortOrder - b.sortOrder),
  };
}

export async function selectClientTheme(
  userId: string,
  themeIdInput: string | null
): Promise<
  | { ok: true; selectedThemeId: string }
  | { ok: false; status: number; error: string }
> {
  await initDb();
  const exec = getDefaultExecutor();
  const cleanId = (themeIdInput || '').trim();
  if (!cleanId) {
    await exec.run('UPDATE users SET selected_theme_id = ?, updated_at = ? WHERE id = ?', [
      '',
      Date.now(),
      userId,
    ]);
    return { ok: true, selectedThemeId: '' };
  }

  const row = await exec.get('SELECT * FROM themes WHERE id = ? OR slug = ?', [cleanId, cleanId]);
  if (!row) {
    return { ok: false, status: 404, error: 'Theme not found.' };
  }
  const theme = mapThemeRow(row);
  const owned = await exec.get(
    'SELECT id FROM user_themes WHERE user_id = ? AND theme_id = ?',
    [userId, theme.id]
  );

  const now = Date.now();
  const inWindow =
    theme.status === 'active' &&
    (theme.startsAt === null || theme.startsAt <= now) &&
    (theme.endsAt === null || theme.endsAt >= now);

  if (!owned && !inWindow) {
    return { ok: false, status: 404, error: 'Theme is not currently available.' };
  }

  if (!theme.isFree && !owned) {
    return {
      ok: false,
      status: 403,
      error: 'Purchase or unlock this theme before equipping it.',
    };
  }

  await exec.run('UPDATE users SET selected_theme_id = ?, updated_at = ? WHERE id = ?', [
    theme.id,
    now,
    userId,
  ]);
  return { ok: true, selectedThemeId: theme.id };
}
