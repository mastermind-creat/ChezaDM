import { useCallback, useEffect, useState } from 'react';
import { ThemeTokensSchema, type ThemeTokens } from '../shared/themes';

export interface CatalogThemeItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  tier: string;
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

export interface ClientThemesPayload {
  selectedThemeId: string;
  ownedThemeIds: string[];
  themes: CatalogThemeItem[];
}

let cachedThemes: CatalogThemeItem[] = [];
let cachedMeKey = '';
let cachedOwnedIds: string[] = [];
let cachedSelectedId = '';

const listeners = new Set<() => void>();
function notifyListeners() {
  for (const fn of listeners) fn();
}

function sanitizeThemesList(raw: unknown): CatalogThemeItem[] {
  if (!Array.isArray(raw)) return [];
  const valid: CatalogThemeItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const parsedTokens = ThemeTokensSchema.safeParse(obj.tokens);
    if (!parsedTokens.success) continue;
    valid.push({
      id: String(obj.id || ''),
      slug: String(obj.slug || ''),
      name: String(obj.name || ''),
      description: String(obj.description || ''),
      tier: String(obj.tier || 'standard'),
      priceKesSubunits: Number(obj.priceKesSubunits || 0),
      isFree: Boolean(obj.isFree),
      isFounderEdition: Boolean(obj.isFounderEdition),
      featured: Boolean(obj.featured),
      sortOrder: Number(obj.sortOrder || 0),
      startsAt: typeof obj.startsAt === 'number' ? obj.startsAt : null,
      endsAt: typeof obj.endsAt === 'number' ? obj.endsAt : null,
      maxSupply: typeof obj.maxSupply === 'number' ? obj.maxSupply : null,
      soldCount: Number(obj.soldCount || 0),
      tokens: parsedTokens.data,
    });
  }
  return valid;
}

export function useCatalogThemes(userId?: string | null) {
  const [, setTick] = useState(0);

  useEffect(() => {
    const cb = () => setTick((t) => t + 1);
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      if (userId) {
        const res = await fetch('/api/me/themes', { credentials: 'include' });
        if (res.ok) {
          const data = (await res.json()) as Record<string, unknown>;
          cachedThemes = sanitizeThemesList(data.themes);
          cachedOwnedIds = Array.isArray(data.ownedThemeIds)
            ? data.ownedThemeIds.map(String)
            : [];
          cachedSelectedId =
            typeof data.selectedThemeId === 'string' ? data.selectedThemeId : '';
          cachedMeKey = userId;
          notifyListeners();
          return;
        }
      }
      const res = await fetch('/api/themes', { credentials: 'include' });
      if (res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        cachedThemes = sanitizeThemesList(data.themes);
        notifyListeners();
      }
    } catch {
      // ignore offline errors
    }
  }, [userId]);

  useEffect(() => {
    if (cachedThemes.length === 0 || (userId && cachedMeKey !== userId)) {
      void refresh();
    }
  }, [userId, refresh]);

  const selectTheme = useCallback(async (themeId: string | null) => {
    const res = await fetch('/api/me/themes/select', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ themeId }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      selectedThemeId?: string;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || 'Could not select theme.');
    }
    cachedSelectedId = data.selectedThemeId || '';
    notifyListeners();
    return cachedSelectedId;
  }, []);

  const findThemeById = useCallback(
    (id?: string | null) => {
      if (!id) return undefined;
      return cachedThemes.find((t) => t.id === id || t.slug === id);
    },
    []
  );

  return {
    themes: cachedThemes,
    ownedThemeIds: cachedOwnedIds,
    selectedThemeId: cachedSelectedId,
    refresh,
    selectTheme,
    findThemeById,
  };
}
