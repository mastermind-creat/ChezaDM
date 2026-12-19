import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  GripVertical,
  History,
  Palette,
  Plus,
  Rocket,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Upload,
  UserCheck,
  UserMinus,
} from 'lucide-react';
import {
  RADIUS_PRESETS,
  THEME_MOTIONS,
  THEME_PATTERNS,
  THEME_TIERS,
  ThemeMetadataSchema,
  evaluateThemeContrast,
  type ThemeCatalogStatus,
  type ThemeCatalogTier,
  type ThemeMotion,
  type ThemePattern,
  type ThemeRadiusPreset,
  type ThemeTokens,
} from '../../shared/themes';
import { ThemePhoneLivePreview } from '../ThemeBubbleRenderer';
import {
  adminFetch,
  type AdminThemeItem,
  type AdminThemeVersionItem,
  type ThemeEntitlementRow,
} from './adminApi';
import { EmptyState, ErrorState, Modal } from './ui';

interface ThemeDraftState {
  id?: string;
  slug: string;
  name: string;
  description: string;
  status: ThemeCatalogStatus;
  tier: ThemeCatalogTier;
  priceKes: string;
  isFree: boolean;
  isFounderEdition: boolean;
  featured: boolean;
  startsAtInput: string;
  endsAtInput: string;
  maxSupplyInput: string;
  changeNote: string;
  tokens: ThemeTokens;
}

function defaultTokens(): ThemeTokens {
  return {
    version: 1,
    sent: {
      background: {
        type: 'linear',
        angle: 135,
        stops: [
          { color: '#0284C7', position: 0 },
          { color: '#1D4ED8', position: 100 },
        ],
      },
      textColor: '#FFFFFF',
      border: { width: 1, color: '#38BDF8' },
      shadows: [{ x: 0, y: 6, blur: 16, spread: -2, color: 'rgba(2, 132, 199, 0.35)' }],
      radius: { mode: 'preset', preset: 'soft' },
      backdropBlur: 0,
      fontWeight: 600,
    },
    stagePreview: {
      mode: 'dark',
      background: { type: 'solid', color: '#0B111E' },
    },
    pattern: 'none',
    motion: 'none',
  };
}

function toDatetimeLocalValue(ms: number | null): string {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

function draftFromTheme(t: AdminThemeItem): ThemeDraftState {
  return {
    id: t.id,
    slug: t.slug,
    name: t.name,
    description: t.description,
    status: t.status,
    tier: t.tier,
    priceKes: String(Math.round(t.priceKesSubunits / 100)),
    isFree: t.isFree,
    isFounderEdition: t.isFounderEdition,
    featured: t.featured,
    startsAtInput: toDatetimeLocalValue(t.startsAt),
    endsAtInput: toDatetimeLocalValue(t.endsAt),
    maxSupplyInput: t.maxSupply !== null ? String(t.maxSupply) : '',
    changeNote: '',
    tokens: structuredClone(t.tokens),
  };
}

function emptyDraft(): ThemeDraftState {
  return {
    slug: '',
    name: '',
    description: '',
    status: 'draft',
    tier: 'standard',
    priceKes: '50',
    isFree: false,
    isFounderEdition: false,
    featured: false,
    startsAtInput: '',
    endsAtInput: '',
    maxSupplyInput: '',
    changeNote: '',
    tokens: defaultTokens(),
  };
}

export const AdminThemesPage: React.FC<{
  permissions: string[];
  onToast: (t: { kind: 'success' | 'error' | 'info'; title: string; body?: string }) => void;
}> = ({ permissions, onToast }) => {
  const perms = new Set(permissions);
  const canWrite = perms.has('themes:write');
  const canGrant = perms.has('themes:grant');

  const [themes, setThemes] = useState<AdminThemeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [tierFilter, setTierFilter] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<ThemeDraftState>(emptyDraft());
  const [stageOverride, setStageOverride] = useState<'auto' | 'dark' | 'light'>('auto');
  const [jsonModalOpen, setJsonModalOpen] = useState(false);
  const [jsonText, setJsonText] = useState('');

  // Versions & Entitlements drawer modal
  const [inspectTheme, setInspectTheme] = useState<AdminThemeItem | null>(null);
  const [inspectTab, setInspectTab] = useState<'entitlements' | 'versions'>('entitlements');
  const [versions, setVersions] = useState<AdminThemeVersionItem[]>([]);
  const [entitlements, setEntitlements] = useState<ThemeEntitlementRow[]>([]);
  const [salesSummary, setSalesSummary] = useState<{
    ownerCount: number;
    purchaseCount: number;
    grantCount: number;
    promoCount: number;
    revenueKesSubunits: number;
  } | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);

  const [grantUserInput, setGrantUserInput] = useState('');
  const [grantReason, setGrantReason] = useState('');
  const [grantSource, setGrantSource] = useState<'grant' | 'promo'>('grant');
  const [revokeTarget, setRevokeTarget] = useState<ThemeEntitlementRow | null>(null);
  const [revokeReason, setRevokeReason] = useState('');

  const loadThemes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (statusFilter) qs.set('status', statusFilter);
      if (tierFilter) qs.set('tier', tierFilter);
      if (search.trim()) qs.set('q', search.trim());
      const res = await adminFetch<{ items: AdminThemeItem[] }>(`/api/admin/themes?${qs.toString()}`);
      setThemes(res.items);
    } catch (err: any) {
      setError(err?.message || 'Failed to load themes.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, tierFilter, search]);

  useEffect(() => {
    void loadThemes();
  }, [loadThemes]);

  const contrast = useMemo(() => evaluateThemeContrast(draft.tokens), [draft.tokens]);

  const openCreate = () => {
    setDraft(emptyDraft());
    setStageOverride('auto');
    setEditorOpen(true);
  };

  const openEdit = (t: AdminThemeItem) => {
    setDraft(draftFromTheme(t));
    setStageOverride('auto');
    setEditorOpen(true);
  };

  const handleSaveTheme = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;

    const priceNum = draft.isFree ? 0 : Math.max(0, Math.round(Number(draft.priceKes || '0') * 100));
    const payload = {
      slug: draft.slug.trim().toLowerCase(),
      name: draft.name.trim(),
      description: draft.description.trim(),
      status: draft.status,
      tier: draft.tier,
      priceKesSubunits: priceNum,
      isFree: draft.isFree,
      isFounderEdition: draft.isFounderEdition,
      featured: draft.featured,
      startsAt: draft.startsAtInput ? new Date(draft.startsAtInput).getTime() : null,
      endsAt: draft.endsAtInput ? new Date(draft.endsAtInput).getTime() : null,
      maxSupply: draft.maxSupplyInput.trim() ? Number.parseInt(draft.maxSupplyInput, 10) : null,
      tokens: draft.tokens,
      changeNote: draft.changeNote.trim() || undefined,
    };

    const clientCheck = ThemeMetadataSchema.safeParse(payload);
    if (!clientCheck.success) {
      onToast({
        kind: 'error',
        title: 'Schema validation error',
        body: clientCheck.error.issues[0]?.message || 'Check your inputs.',
      });
      return;
    }
    if (payload.status === 'active' && !contrast.passesActiveGate) {
      onToast({
        kind: 'error',
        title: 'Contrast gate blocked publishing',
        body: `Minimum contrast is ${contrast.minRatio}:1. Every fill/stop needs at least 4.5:1 to save as Active.`,
      });
      return;
    }

    setBusy(true);
    try {
      if (draft.id) {
        await adminFetch(`/api/admin/themes/${encodeURIComponent(draft.id)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onToast({ kind: 'success', title: `Updated "${payload.name}"` });
      } else {
        await adminFetch('/api/admin/themes', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast({ kind: 'success', title: `Created "${payload.name}"` });
      }
      setEditorOpen(false);
      await loadThemes();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Could not save theme', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (t: AdminThemeItem, nextStatus: ThemeCatalogStatus) => {
    setBusy(true);
    try {
      await adminFetch(`/api/admin/themes/${encodeURIComponent(t.id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onToast({ kind: 'success', title: `${t.name} → ${nextStatus}` });
      await loadThemes();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Status change failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicate = async (t: AdminThemeItem) => {
    setBusy(true);
    try {
      await adminFetch(`/api/admin/themes/${encodeURIComponent(t.id)}/duplicate`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onToast({ kind: 'success', title: `Duplicated "${t.name}" as draft` });
      await loadThemes();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Duplicate failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const persistReorder = async (nextList: AdminThemeItem[]) => {
    setThemes(nextList);
    try {
      await adminFetch('/api/admin/themes/reorder', {
        method: 'POST',
        body: JSON.stringify({ orderedIds: nextList.map((i) => i.id) }),
      });
      onToast({ kind: 'info', title: 'Theme order saved' });
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Reorder failed', body: err?.message });
      await loadThemes();
    }
  };

  const moveItem = async (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= themes.length) return;
    const copy = [...themes];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    await persistReorder(copy);
  };

  const handleDropOn = async (targetId: string) => {
    if (!draggingId || draggingId === targetId) return;
    const fromIdx = themes.findIndex((t) => t.id === draggingId);
    const toIdx = themes.findIndex((t) => t.id === targetId);
    setDraggingId(null);
    if (fromIdx === -1 || toIdx === -1) return;
    const copy = [...themes];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    await persistReorder(copy);
  };

  const openInspect = async (t: AdminThemeItem, tab: 'entitlements' | 'versions') => {
    setInspectTheme(t);
    setInspectTab(tab);
    setInspectLoading(true);
    try {
      const [detailRes, entRes] = await Promise.all([
        adminFetch<{ versions: AdminThemeVersionItem[]; sales: typeof salesSummary }>(
          `/api/admin/themes/${encodeURIComponent(t.id)}`
        ),
        adminFetch<{ entitlements: ThemeEntitlementRow[] }>(
          `/api/admin/themes/${encodeURIComponent(t.id)}/entitlements`
        ),
      ]);
      setVersions(detailRes.versions);
      setSalesSummary(detailRes.sales);
      setEntitlements(entRes.entitlements);
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Failed to load details', body: err?.message });
    } finally {
      setInspectLoading(false);
    }
  };

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectTheme) return;
    setBusy(true);
    try {
      await adminFetch(`/api/admin/themes/${encodeURIComponent(inspectTheme.id)}/grant`, {
        method: 'POST',
        body: JSON.stringify({
          username: grantUserInput.trim(),
          source: grantSource,
          reason: grantReason.trim(),
        }),
      });
      onToast({ kind: 'success', title: `Granted "${inspectTheme.name}"` });
      setGrantUserInput('');
      setGrantReason('');
      await openInspect(inspectTheme, 'entitlements');
      await loadThemes();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Grant failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRevoke = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectTheme || !revokeTarget) return;
    setBusy(true);
    try {
      await adminFetch(`/api/admin/themes/${encodeURIComponent(inspectTheme.id)}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ userId: revokeTarget.userId, reason: revokeReason.trim() }),
      });
      onToast({ kind: 'success', title: 'Entitlement revoked' });
      setRevokeTarget(null);
      setRevokeReason('');
      await openInspect(inspectTheme, 'entitlements');
      await loadThemes();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Revoke failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (versionId: string, versionNumber: number) => {
    if (!inspectTheme) return;
    setBusy(true);
    try {
      await adminFetch(
        `/api/admin/themes/${encodeURIComponent(inspectTheme.id)}/rollback/${encodeURIComponent(versionId)}`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      onToast({ kind: 'success', title: `Rolled back "${inspectTheme.name}" to v${versionNumber}` });
      await openInspect(inspectTheme, 'versions');
      await loadThemes();
    } catch (err: any) {
      onToast({ kind: 'error', title: 'Rollback failed', body: err?.message });
    } finally {
      setBusy(false);
    }
  };

  const openJsonExport = () => {
    setJsonText(JSON.stringify(draft.tokens, null, 2));
    setJsonModalOpen(true);
  };

  const handleImportJson = () => {
    try {
      const parsed = JSON.parse(jsonText);
      const result = ThemeMetadataSchema.shape.tokens.safeParse(parsed);
      if (!result.success) {
        onToast({
          kind: 'error',
          title: 'Invalid tokens JSON',
          body: result.error.issues[0]?.message,
        });
        return;
      }
      setDraft((d) => ({ ...d, tokens: result.data }));
      setJsonModalOpen(false);
      onToast({ kind: 'success', title: 'Imported validated tokens' });
    } catch {
      onToast({ kind: 'error', title: 'Malformed JSON' });
    }
  };

  const updateSent = (patch: Partial<ThemeTokens['sent']>) => {
    setDraft((d) => ({ ...d, tokens: { ...d.tokens, sent: { ...d.tokens.sent, ...patch } } }));
  };

  const reorderAllowed = canWrite && !search && !statusFilter && !tierFilter;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100 tracking-tight">Chat Bubble Themes</h1>
          <p className="text-xs text-slate-400 mt-1">
            Schema-validated token builder, WCAG 4.5:1 publish gate, version rollback, and user entitlements.
          </p>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
          >
            <Plus className="w-4 h-4" />
            <span>New Theme</span>
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          type="search"
          aria-label="Search themes"
          placeholder="Search slug, name, or description…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-[200px] max-w-xs rounded-xl bg-[#11192B] border border-slate-800 px-3 py-2 text-xs text-slate-100"
        />
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl bg-[#11192B] border border-slate-800 px-3 py-2 text-xs text-slate-200"
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="draft">Draft</option>
          <option value="archived">Archived</option>
        </select>
        <select
          aria-label="Filter by tier"
          value={tierFilter}
          onChange={(e) => setTierFilter(e.target.value)}
          className="rounded-xl bg-[#11192B] border border-slate-800 px-3 py-2 text-xs text-slate-200"
        >
          <option value="">All tiers</option>
          {THEME_TIERS.map((tier) => (
            <option key={tier} value={tier}>
              {tier}
            </option>
          ))}
        </select>
        {!reorderAllowed && canWrite && (
          <span className="text-[11px] text-slate-500">Clear filters to drag-reorder catalog</span>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-36 rounded-2xl border border-slate-800 bg-[#11192B]" />
          ))}
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={loadThemes} />
      ) : themes.length === 0 ? (
        <EmptyState title="No themes found" description="Try clearing your filters or create a new theme." />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {themes.map((t, idx) => {
            const c = evaluateThemeContrast(t.tokens);
            return (
              <div
                key={t.id}
                draggable={reorderAllowed}
                onDragStart={() => reorderAllowed && setDraggingId(t.id)}
                onDragOver={(e) => reorderAllowed && e.preventDefault()}
                onDrop={() => reorderAllowed && void handleDropOn(t.id)}
                className={`rounded-2xl border bg-[#11192B] p-4 flex flex-col justify-between gap-4 transition-colors ${
                  draggingId === t.id ? 'border-sky-500 opacity-75' : 'border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {reorderAllowed && (
                      <div className="flex flex-col items-center gap-0.5 pt-0.5 text-slate-500">
                        <GripVertical className="w-4 h-4 cursor-grab" />
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => void moveItem(idx, -1)}
                          aria-label={`Move ${t.name} up`}
                          className="p-0.5 hover:text-slate-200 disabled:opacity-25"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === themes.length - 1}
                          onClick={() => void moveItem(idx, 1)}
                          aria-label={`Move ${t.name} down`}
                          className="p-0.5 hover:text-slate-200 disabled:opacity-25"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-slate-100">{t.name}</h3>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            t.status === 'active'
                              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                              : t.status === 'draft'
                                ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                                : 'bg-slate-700/40 text-slate-400 border-slate-600'
                          }`}
                        >
                          {t.status}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                          {t.tier}
                        </span>
                        {t.isFounderEdition && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            <Sparkles className="w-2.5 h-2.5" />
                            Founder
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 font-mono mt-0.5">/{t.slug}</p>
                      <p className="text-xs text-slate-300 mt-1 line-clamp-2">{t.description}</p>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold text-slate-100">
                      {t.isFree ? 'FREE' : `KES ${(t.priceKesSubunits / 100).toLocaleString()}`}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {t.ownerCount ?? 0} owners · {t.soldCount} sold
                      {t.maxSupply ? ` / ${t.maxSupply}` : ''}
                    </p>
                    <p
                      className={`text-[10px] font-mono mt-0.5 ${
                        c.passesActiveGate ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      WCAG {c.minRatio}:1
                    </p>
                  </div>
                </div>

                {/* Action bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canWrite && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEdit(t)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 text-[11px] font-semibold text-slate-200 hover:bg-white/5"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDuplicate(t)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 text-[11px] font-semibold text-slate-300 hover:bg-white/5"
                        >
                          <Copy className="w-3 h-3" />
                          <span>Duplicate</span>
                        </button>
                        {t.status !== 'active' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleStatusChange(t, 'active')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                          >
                            <Rocket className="w-3 h-3" />
                            <span>Publish</span>
                          </button>
                        )}
                        {t.status !== 'archived' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleStatusChange(t, 'archived')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 text-[11px] font-semibold text-slate-400 hover:bg-white/5"
                          >
                            <Archive className="w-3 h-3" />
                            <span>Archive</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void openInspect(t, 'entitlements')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-500/30 bg-sky-500/10 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20"
                    >
                      <UserCheck className="w-3 h-3" />
                      <span>Owners & Grant</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void openInspect(t, 'versions')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 text-[11px] font-semibold text-slate-300 hover:bg-white/5"
                    >
                      <History className="w-3 h-3" />
                      <span>Versions</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Theme Builder Modal */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={draft.id ? `Edit Theme: ${draft.name}` : 'Create Chat Bubble Theme'}
        subtitle="Strict JSON token builder — zero raw CSS/HTML."
        maxWidthClass="max-w-5xl"
      >
        <form onSubmit={handleSaveTheme} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Grouped Form Sections */}
          <div className="lg:col-span-7 space-y-5">
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={openJsonExport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-700 text-xs font-semibold text-slate-200 hover:bg-white/5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>JSON Import / Export</span>
              </button>
            </div>

            {/* Section 1: Identity & Pricing */}
            <fieldset className="rounded-xl border border-slate-800 bg-[#0B111E] p-4 space-y-3">
              <legend className="px-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
                1. Identity & Pricing
              </legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Name</label>
                  <input
                    type="text"
                    required
                    value={draft.name}
                    onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Slug</label>
                  <input
                    type="text"
                    required
                    value={draft.slug}
                    onChange={(e) => setDraft((d) => ({ ...d, slug: e.target.value }))}
                    placeholder="savannah-gold"
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Description</label>
                <input
                  type="text"
                  value={draft.description}
                  onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                  className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Status</label>
                  <select
                    value={draft.status}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, status: e.target.value as ThemeCatalogStatus }))
                    }
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  >
                    <option value="draft">Draft</option>
                    <option value="active">Active</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Tier</label>
                  <select
                    value={draft.tier}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, tier: e.target.value as ThemeCatalogTier }))
                    }
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  >
                    {THEME_TIERS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Price (KES)</label>
                  <input
                    type="number"
                    min={0}
                    disabled={draft.isFree}
                    value={draft.isFree ? '0' : draft.priceKes}
                    onChange={(e) => setDraft((d) => ({ ...d, priceKes: e.target.value }))}
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100 disabled:opacity-50"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-4 pt-1 text-xs text-slate-300">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.isFree}
                    onChange={(e) => setDraft((d) => ({ ...d, isFree: e.target.checked }))}
                  />
                  <span>Free theme</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.isFounderEdition}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, isFounderEdition: e.target.checked }))
                    }
                  />
                  <span>Founder edition</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.featured}
                    onChange={(e) => setDraft((d) => ({ ...d, featured: e.target.checked }))}
                  />
                  <span>Featured</span>
                </label>
              </div>
            </fieldset>

            {/* Section 2: Sent Bubble Background & Typography */}
            <fieldset className="rounded-xl border border-slate-800 bg-[#0B111E] p-4 space-y-3">
              <legend className="px-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
                2. Sent Bubble Fill & Typography
              </legend>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Fill Type</label>
                  <select
                    value={draft.tokens.sent.background.type}
                    onChange={(e) => {
                      const nextType = e.target.value;
                      if (nextType === 'solid') {
                        updateSent({ background: { type: 'solid', color: '#0F766E' } });
                      } else if (nextType === 'linear') {
                        updateSent({
                          background: {
                            type: 'linear',
                            angle: 135,
                            stops: [{ color: '#C2410C' }, { color: '#6D28D9' }],
                          },
                        });
                      } else if (nextType === 'radial') {
                        updateSent({
                          background: {
                            type: 'radial',
                            stops: [{ color: '#0284C7' }, { color: '#1E1B4B' }],
                          },
                        });
                      } else {
                        updateSent({
                          background: {
                            type: 'pattern_preset',
                            baseColor: '#991B1B',
                            accentColor: '#111827',
                          },
                        });
                      }
                    }}
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  >
                    <option value="solid">Solid Color</option>
                    <option value="linear">Linear Gradient</option>
                    <option value="radial">Radial Gradient</option>
                    <option value="pattern_preset">Pattern Preset</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Text Color (Hex/RGBA)</label>
                  <input
                    type="text"
                    value={draft.tokens.sent.textColor}
                    onChange={(e) => updateSent({ textColor: e.target.value })}
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Font Weight (500–800)</label>
                  <input
                    type="number"
                    min={500}
                    max={800}
                    step={100}
                    value={draft.tokens.sent.fontWeight}
                    onChange={(e) =>
                      updateSent({ fontWeight: Number.parseInt(e.target.value, 10) || 600 })
                    }
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  />
                </div>
              </div>

              {draft.tokens.sent.background.type === 'solid' && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Solid Fill Color</label>
                  <input
                    type="text"
                    value={draft.tokens.sent.background.color}
                    onChange={(e) =>
                      updateSent({ background: { type: 'solid', color: e.target.value } })
                    }
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100"
                  />
                </div>
              )}

              {draft.tokens.sent.background.type === 'pattern_preset' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Base Color</label>
                    <input
                      type="text"
                      value={draft.tokens.sent.background.baseColor}
                      onChange={(e) =>
                        updateSent({
                          background: {
                            type: 'pattern_preset',
                            baseColor: e.target.value,
                            accentColor:
                              draft.tokens.sent.background.type === 'pattern_preset'
                                ? draft.tokens.sent.background.accentColor
                                : '#111827',
                          },
                        })
                      }
                      className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Pattern Accent Color</label>
                    <input
                      type="text"
                      value={draft.tokens.sent.background.accentColor}
                      onChange={(e) =>
                        updateSent({
                          background: {
                            type: 'pattern_preset',
                            baseColor:
                              draft.tokens.sent.background.type === 'pattern_preset'
                                ? draft.tokens.sent.background.baseColor
                                : '#991B1B',
                            accentColor: e.target.value,
                          },
                        })
                      }
                      className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100"
                    />
                  </div>
                </div>
              )}

              {(draft.tokens.sent.background.type === 'linear' ||
                draft.tokens.sent.background.type === 'radial') && (
                <div className="space-y-2">
                  {draft.tokens.sent.background.type === 'linear' && (
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Angle (0–360°)</label>
                      <input
                        type="number"
                        min={0}
                        max={360}
                        value={draft.tokens.sent.background.angle}
                        onChange={(e) =>
                          draft.tokens.sent.background.type === 'linear' &&
                          updateSent({
                            background: {
                              ...draft.tokens.sent.background,
                              angle: Number.parseInt(e.target.value, 10) || 135,
                            },
                          })
                        }
                        className="w-28 rounded-xl bg-[#11192B] border border-slate-700 px-3 py-1.5 text-xs text-slate-100"
                      />
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    {draft.tokens.sent.background.stops.map((stop, sIdx) => (
                      <div key={sIdx} className="flex items-center gap-1">
                        <input
                          type="text"
                          aria-label={`Stop ${sIdx + 1} color`}
                          value={stop.color}
                          onChange={(e) => {
                            const bg = draft.tokens.sent.background;
                            if (bg.type !== 'linear' && bg.type !== 'radial') return;
                            const nextStops = bg.stops.map((s, i) =>
                              i === sIdx ? { ...s, color: e.target.value } : s
                            );
                            updateSent({ background: { ...bg, stops: nextStops } });
                          }}
                          className="w-28 rounded-xl bg-[#11192B] border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100"
                        />
                        {draft.tokens.sent.background.type !== 'solid' &&
                          draft.tokens.sent.background.type !== 'pattern_preset' &&
                          draft.tokens.sent.background.stops.length > 2 && (
                            <button
                              type="button"
                              onClick={() => {
                                const bg = draft.tokens.sent.background;
                                if (bg.type !== 'linear' && bg.type !== 'radial') return;
                                updateSent({
                                  background: {
                                    ...bg,
                                    stops: bg.stops.filter((_, i) => i !== sIdx),
                                  },
                                });
                              }}
                              className="text-xs text-rose-400 px-1"
                            >
                              ×
                            </button>
                          )}
                      </div>
                    ))}
                    {draft.tokens.sent.background.stops.length < 4 && (
                      <button
                        type="button"
                        onClick={() => {
                          const bg = draft.tokens.sent.background;
                          if (bg.type !== 'linear' && bg.type !== 'radial') return;
                          updateSent({
                            background: { ...bg, stops: [...bg.stops, { color: '#1E293B' }] },
                          });
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-700 text-[11px] text-sky-300"
                      >
                        + Stop
                      </button>
                    )}
                  </div>
                </div>
              )}
            </fieldset>

            {/* Section 3: Border, Blur, Radius & Pattern/Motion */}
            <fieldset className="rounded-xl border border-slate-800 bg-[#0B111E] p-4 space-y-3">
              <legend className="px-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
                3. Border, Blur, Pattern & Motion
              </legend>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Border Width (0–4)</label>
                  <input
                    type="number"
                    min={0}
                    max={4}
                    value={draft.tokens.sent.border.width}
                    onChange={(e) =>
                      updateSent({
                        border: {
                          ...draft.tokens.sent.border,
                          width: Math.min(4, Math.max(0, Number.parseInt(e.target.value, 10) || 0)),
                        },
                      })
                    }
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Border Color</label>
                  <input
                    type="text"
                    value={draft.tokens.sent.border.color}
                    onChange={(e) =>
                      updateSent({ border: { ...draft.tokens.sent.border, color: e.target.value } })
                    }
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Backdrop Blur (0–20)</label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={draft.tokens.sent.backdropBlur}
                    onChange={(e) =>
                      updateSent({
                        backdropBlur: Math.min(20, Math.max(0, Number.parseInt(e.target.value, 10) || 0)),
                      })
                    }
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Radius Preset</label>
                  <select
                    value={
                      draft.tokens.sent.radius.mode === 'preset'
                        ? draft.tokens.sent.radius.preset
                        : 'soft'
                    }
                    onChange={(e) =>
                      updateSent({
                        radius: { mode: 'preset', preset: e.target.value as ThemeRadiusPreset },
                      })
                    }
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  >
                    {RADIUS_PRESETS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Pattern</label>
                  <select
                    value={draft.tokens.pattern}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        tokens: { ...d.tokens, pattern: e.target.value as ThemePattern },
                      }))
                    }
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  >
                    {THEME_PATTERNS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Motion (disabled under prefers-reduced-motion)
                  </label>
                  <select
                    value={draft.tokens.motion}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        tokens: { ...d.tokens, motion: e.target.value as ThemeMotion },
                      }))
                    }
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  >
                    {THEME_MOTIONS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </fieldset>

            {/* Section 4: Schedule & Limited Supply */}
            <fieldset className="rounded-xl border border-slate-800 bg-[#0B111E] p-4 space-y-3">
              <legend className="px-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
                4. Availability Window, Supply & Note
              </legend>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Starts At (Optional)</label>
                  <input
                    type="datetime-local"
                    value={draft.startsAtInput}
                    onChange={(e) => setDraft((d) => ({ ...d, startsAtInput: e.target.value }))}
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-2.5 py-2 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Ends At (Optional)</label>
                  <input
                    type="datetime-local"
                    value={draft.endsAtInput}
                    onChange={(e) => setDraft((d) => ({ ...d, endsAtInput: e.target.value }))}
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-2.5 py-2 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Max Supply (Optional)</label>
                  <input
                    type="number"
                    min={1}
                    placeholder="Unlimited"
                    value={draft.maxSupplyInput}
                    onChange={(e) => setDraft((d) => ({ ...d, maxSupplyInput: e.target.value }))}
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  />
                </div>
              </div>
              {draft.id && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Version Change Note</label>
                  <input
                    type="text"
                    placeholder="e.g., Adjusted gradient contrast"
                    value={draft.changeNote}
                    onChange={(e) => setDraft((d) => ({ ...d, changeNote: e.target.value }))}
                    className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  />
                </div>
              )}
            </fieldset>
          </div>

          {/* Right Column: Live Preview & WCAG Contrast Checker */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-xl border border-slate-800 bg-[#0B111E] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-sky-400" />
                  Live Phone Preview
                </h3>
                <div className="inline-flex rounded-lg border border-slate-700 p-0.5 text-[11px]">
                  {(['auto', 'dark', 'light'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setStageOverride(m)}
                      className={`px-2 py-0.5 rounded-md font-semibold ${
                        stageOverride === m ? 'bg-sky-600 text-white' : 'text-slate-400'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <ThemePhoneLivePreview
                tokens={draft.tokens}
                stageModeOverride={stageOverride === 'auto' ? undefined : stageOverride}
                themeName={draft.name || 'Draft Theme'}
              />
            </div>

            {/* WCAG Contrast Panel */}
            <div
              className={`rounded-xl border p-4 space-y-2 text-xs ${
                contrast.passesActiveGate
                  ? 'border-emerald-500/30 bg-emerald-950/15'
                  : 'border-rose-500/40 bg-rose-950/25'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold flex items-center gap-1.5">
                  {contrast.passesActiveGate ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                  )}
                  WCAG Contrast Gate (≥ 4.5:1)
                </span>
                <span className="font-mono font-bold">{contrast.minRatio}:1 min</span>
              </div>

              <div className="space-y-1 text-[11px]">
                {contrast.checks.map((chk, idx) => (
                  <div key={idx} className="flex items-center justify-between">
                    <span className="text-slate-300">{chk.label}</span>
                    <span className={`font-mono ${chk.pass ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {chk.ratio}:1 {chk.pass ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                ))}
              </div>

              {contrast.glassWarning && (
                <p className="flex items-start gap-1.5 text-[11px] text-amber-300 pt-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{contrast.glassWarning}</span>
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || (draft.status === 'active' && !contrast.passesActiveGate)}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-xs font-semibold text-white"
              >
                {busy ? 'Saving…' : draft.id ? 'Save New Version' : 'Create Theme'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* JSON Import / Export Modal */}
      <Modal
        open={jsonModalOpen}
        onClose={() => setJsonModalOpen(false)}
        title="Theme Tokens JSON"
        subtitle="Paste or copy strictly validated token JSON (never raw CSS)."
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-3">
          <textarea
            rows={14}
            aria-label="Theme tokens JSON"
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            className="w-full rounded-xl bg-[#0B111E] border border-slate-700 p-3 text-xs font-mono text-slate-100"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(jsonText);
                onToast({ kind: 'info', title: 'JSON copied to clipboard' });
              }}
              className="px-3 py-2 rounded-xl border border-slate-700 text-xs font-semibold text-slate-200"
            >
              Copy JSON
            </button>
            <button
              type="button"
              onClick={handleImportJson}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Validate & Apply</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* Entitlements & Version History Modal */}
      <Modal
        open={Boolean(inspectTheme)}
        onClose={() => {
          setInspectTheme(null);
          setRevokeTarget(null);
        }}
        title={inspectTheme ? `${inspectTheme.name} — Owners & History` : 'Theme Details'}
        subtitle={inspectTheme ? `/${inspectTheme.slug} · ${inspectTheme.tier}` : undefined}
        maxWidthClass="max-w-3xl"
      >
        {inspectTheme && (
          <div className="space-y-4">
            {salesSummary && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                <div className="rounded-xl border border-slate-800 bg-[#0B111E] p-2.5">
                  <p className="text-[10px] text-slate-400 uppercase">Total Owners</p>
                  <p className="text-sm font-bold text-slate-100">{salesSummary.ownerCount}</p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0B111E] p-2.5">
                  <p className="text-[10px] text-slate-400 uppercase">Purchases</p>
                  <p className="text-sm font-bold text-emerald-300">{salesSummary.purchaseCount}</p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0B111E] p-2.5">
                  <p className="text-[10px] text-slate-400 uppercase">Admin Grants</p>
                  <p className="text-sm font-bold text-sky-300">{salesSummary.grantCount + salesSummary.promoCount}</p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0B111E] p-2.5">
                  <p className="text-[10px] text-slate-400 uppercase">Gross Sales</p>
                  <p className="text-sm font-bold text-slate-100">
                    KES {(salesSummary.revenueKesSubunits / 100).toLocaleString()}
                  </p>
                </div>
              </div>
            )}

            <div className="flex border-b border-slate-800 gap-4 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setInspectTab('entitlements')}
                className={`pb-2 border-b-2 ${
                  inspectTab === 'entitlements'
                    ? 'border-sky-400 text-sky-300'
                    : 'border-transparent text-slate-400'
                }`}
              >
                Entitlements ({entitlements.length})
              </button>
              <button
                type="button"
                onClick={() => setInspectTab('versions')}
                className={`pb-2 border-b-2 ${
                  inspectTab === 'versions'
                    ? 'border-sky-400 text-sky-300'
                    : 'border-transparent text-slate-400'
                }`}
              >
                Version History ({versions.length})
              </button>
            </div>

            {inspectLoading ? (
              <p className="text-xs text-slate-400 py-8 text-center">Loading…</p>
            ) : inspectTab === 'entitlements' ? (
              <div className="space-y-4">
                {canGrant && (
                  <form
                    onSubmit={handleGrant}
                    className="rounded-xl border border-slate-800 bg-[#0B111E] p-3.5 flex flex-wrap items-end gap-2.5 text-xs"
                  >
                    <div className="flex-1 min-w-[140px]">
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Username or User ID
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="@username or ID"
                        value={grantUserInput}
                        onChange={(e) => setGrantUserInput(e.target.value)}
                        className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Source</label>
                      <select
                        value={grantSource}
                        onChange={(e) => setGrantSource(e.target.value as 'grant' | 'promo')}
                        className="rounded-xl bg-[#11192B] border border-slate-700 px-2.5 py-2 text-xs text-slate-100"
                      >
                        <option value="grant">grant</option>
                        <option value="promo">promo</option>
                      </select>
                    </div>
                    <div className="flex-1 min-w-[180px]">
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Reason (Required, audit-logged)
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g., Community giveaway winner"
                        value={grantReason}
                        onChange={(e) => setGrantReason(e.target.value)}
                        className="w-full rounded-xl bg-[#11192B] border border-slate-700 px-3 py-2 text-xs text-slate-100"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
                    >
                      Grant Theme
                    </button>
                  </form>
                )}

                {revokeTarget && (
                  <form
                    onSubmit={handleConfirmRevoke}
                    className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-3 flex flex-wrap items-end gap-2 text-xs"
                  >
                    <div className="flex-1 min-w-[200px]">
                      <label className="block text-[11px] text-rose-200 mb-1">
                        Revoke reason for @{revokeTarget.userUsername || revokeTarget.userId} (required)
                      </label>
                      <input
                        type="text"
                        required
                        value={revokeReason}
                        onChange={(e) => setRevokeReason(e.target.value)}
                        placeholder="e.g., Refund issued or erroneous grant"
                        className="w-full rounded-xl bg-[#0B111E] border border-rose-500/40 px-3 py-1.5 text-xs text-slate-100"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setRevokeTarget(null)}
                      className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
                    >
                      Confirm Revoke
                    </button>
                  </form>
                )}

                <div className="rounded-xl border border-slate-800 bg-[#0B111E] divide-y divide-slate-800/80 text-xs">
                  {entitlements.length === 0 ? (
                    <p className="p-4 text-slate-500 text-center">No users hold an explicit entitlement yet.</p>
                  ) : (
                    entitlements.map((e) => (
                      <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                        <div>
                          <p className="font-semibold text-slate-100">
                            {e.userName} ({e.userUsername ? `@${e.userUsername}` : e.userId})
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {e.source} · {e.reason || '—'} · {new Date(e.createdAt).toLocaleString()}
                          </p>
                        </div>
                        {canGrant && (
                          <button
                            type="button"
                            onClick={() => setRevokeTarget(e)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-500/30 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/10"
                          >
                            <UserMinus className="w-3 h-3" />
                            <span>Revoke</span>
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-800 bg-[#0B111E] divide-y divide-slate-800/80 text-xs">
                {versions.map((v) => (
                  <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
                    <div>
                      <p className="font-semibold text-slate-100">
                        v{v.versionNumber} — {v.name} ({v.status})
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {v.changeNote || 'Snapshot'} · {new Date(v.createdAt).toLocaleString()}
                      </p>
                    </div>
                    {canWrite && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRollback(v.id, v.versionNumber)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-700 text-[11px] font-semibold text-slate-200 hover:bg-white/5"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Rollback</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
