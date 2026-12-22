/**
 * ThemeContext — app-wide accent colour, theme, and chat backdrop selection,
 * plus shared helpers for per-room theme overrides and image/video backdrops.
 */
import React, { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';
import type { ThemeType } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';
import { resolveApiMediaUrl } from '@shared/utils/safeUrl';
import { isCuratedVideoAssetUrl } from '@shared/constants/videoThemes';

export interface AccentOption {
  id: string;
  label: string;
  hex: string;
}

export const ACCENT_OPTIONS: AccentOption[] = [
  { id: 'blue',    label: 'Cobalt',   hex: '#007BFF' },
  { id: 'emerald', label: 'Emerald',  hex: '#10B981' },
  { id: 'orange',  label: 'Sunset',   hex: '#F97316' },
  { id: 'rose',    label: 'Crimson',  hex: '#E11D48' },
];

export type AppTheme = ThemeType;

export interface ThemeOption {
  id: AppTheme;
  label: string;
  icon: string;
  bg: string;
  card: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
  bubbleThem: string;
  isDark: boolean;
  stripColors: string[];
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'light',
    label: 'Light',
    icon: '☀️',
    bg: '#F8FAFC',
    card: '#FFFFFF',
    surface: '#F1F5F9',
    border: '#E2E8F0',
    text: '#0F172A',
    muted: '#64748B',
    bubbleThem: '#FFFFFF',
    isDark: false,
    stripColors: ['#E2E8F0', '#007BFF'],
  },
  {
    id: 'dark',
    label: 'Dark',
    icon: '🌙',
    bg: '#0B111E',
    card: '#131C2E',
    surface: '#1B273E',
    border: '#1E293B',
    text: '#F1F5F9',
    muted: '#94A3B8',
    bubbleThem: '#1B273E',
    isDark: true,
    stripColors: ['#1B273E', '#38BDF8'],
  },
  {
    id: 'amoled',
    label: 'AMOLED',
    icon: '⬛',
    bg: '#000000',
    card: '#09090B',
    surface: '#141418',
    border: '#27272A',
    text: '#F4F4F5',
    muted: '#A1A1AA',
    bubbleThem: '#141418',
    isDark: true,
    stripColors: ['#27272A', '#A1A1AA'],
  },
  {
    id: 'kenya',
    label: 'Kenya',
    icon: '🇰🇪',
    bg: '#F8F6F2',
    card: '#FFFFFF',
    surface: '#F5F5F4',
    border: '#E7E5E4',
    text: '#1C1917',
    muted: '#78716C',
    bubbleThem: '#0B6623',
    isDark: false,
    stripColors: ['#111111', '#C8231D', '#0B6623'],
  },
  {
    id: 'midnight',
    label: 'Midnight',
    icon: '🌌',
    bg: '#050816',
    card: '#0F172A',
    surface: '#1E293B',
    border: '#1E293B',
    text: '#F1F5F9',
    muted: '#94A3B8',
    bubbleThem: '#1E293B',
    isDark: true,
    stripColors: ['#1E1B4B', '#6366F1'],
  },
  {
    id: 'sunset',
    label: 'Sunset',
    icon: '🌅',
    bg: '#FFF8F5',
    card: '#FFFFFF',
    surface: '#FFF7ED',
    border: '#FED7AA',
    text: '#431407',
    muted: '#9A3412',
    bubbleThem: '#FFEDD5',
    isDark: false,
    stripColors: ['#F97316', '#E11D48'],
  },
  {
    id: 'matrix',
    label: 'Matrix',
    icon: '>_',
    bg: '#000000',
    card: '#09090B',
    surface: '#052E16',
    border: '#064E3B',
    text: '#34D399',
    muted: '#059669',
    bubbleThem: '#18181B',
    isDark: true,
    stripColors: ['#052E16', '#10B981'],
  },
];

export interface BackdropOption {
  id: string;
  url: string;
  label: string;
  color1: string;
  color2?: string;
  pattern?: 'grid' | 'dots';
}

export const BACKDROP_OPTIONS: BackdropOption[] = [
  { id: 'clean',   url: '',                label: 'Clean',     color1: '#0B111E' },
  { id: 'savanna', url: 'pattern:savanna', label: 'Savanna',   color1: '#0F172A', color2: '#132A2E' },
  { id: 'grid',    url: 'pattern:grid',    label: 'Gridlines', color1: '#0F172A', color2: '#1E293B', pattern: 'grid' },
  { id: 'cobalt',  url: 'pattern:cobalt',  label: 'Cobalt',    color1: '#001A3D', color2: '#1E1B4B' },
  { id: 'dusk',    url: 'pattern:dusk',    label: 'Dusk',      color1: '#2A1019', color2: '#3B0F26' },
  { id: 'dots',    url: 'pattern:dots',    label: 'Dotted',    color1: '#0B111E', color2: '#131C2E', pattern: 'dots' },
  { id: 'aurora',  url: 'pattern:aurora',  label: 'Aurora',    color1: '#064E3B', color2: '#0284C7' },
  { id: 'snow',    url: 'pattern:snow',    label: 'Snow',      color1: '#F0F4F8', color2: '#FFFFFF' },
  { id: 'forest',  url: 'pattern:forest',  label: 'Forest',    color1: '#001A0A', color2: '#052E16' },
];

export function resolveThemeOption(themeId?: string | null): ThemeOption | undefined {
  if (!themeId) return undefined;
  return THEME_OPTIONS.find((o) => o.id === themeId);
}

export function resolveAccentHex(accentIdOrHex?: string | null, fallbackTheme?: ThemeType): string {
  if (accentIdOrHex) {
    if (accentIdOrHex.startsWith('#') && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(accentIdOrHex.trim())) {
      return accentIdOrHex.trim();
    }
    const found = ACCENT_OPTIONS.find((a) => a.id === accentIdOrHex);
    if (found) return found.hex;
  }
  switch (fallbackTheme) {
    case 'kenya':
      return '#C8231D';
    case 'midnight':
      return '#4F46E5';
    case 'sunset':
      return '#EA580C';
    case 'matrix':
      return '#10B981';
    default:
      return '#007BFF';
  }
}

export function hexToRgba(hexColor: string, alpha: number): string {
  const clean = (hexColor || '').trim().replace('#', '');
  const expanded =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  if (!/^[0-9a-f]{6}$/i.test(expanded)) {
    return `rgba(0, 123, 255, ${alpha})`;
  }
  const num = parseInt(expanded, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function extractVideoChatBgUrl(bgKey?: string | null): string | null {
  if (!bgKey || typeof bgKey !== 'string') return null;
  const trimmed = bgKey.trim();
  if (!trimmed.startsWith('video:')) return null;
  const rawUrl = trimmed.slice('video:'.length).trim();
  if (!rawUrl) return null;
  if (isCuratedVideoAssetUrl(rawUrl)) {
    return rawUrl;
  }
  if (/^\/api\/chat-theme-videos\/[a-f0-9-]+(?:\?s=[a-f0-9]{32})?$/i.test(rawUrl)) {
    return rawUrl;
  }
  if (rawUrl.startsWith('https://') && rawUrl.length <= 1000) {
    return rawUrl;
  }
  return null;
}

export function extractImageChatBgUrl(bgKey?: string | null): string | null {
  if (!bgKey || typeof bgKey !== 'string') return null;
  const trimmed = bgKey.trim();
  if (trimmed.startsWith('image:')) {
    const rawUrl = trimmed.slice('image:'.length).trim();
    if (!rawUrl) return null;
    if (/^\/api\/chat-theme-images\/[a-f0-9-]+(?:\?s=[a-f0-9]{32})?$/i.test(rawUrl)) {
      return rawUrl;
    }
    if (rawUrl.startsWith('https://') && rawUrl.length <= 1000) {
      return rawUrl;
    }
    return null;
  }
  if (trimmed.startsWith('https://') && trimmed.length <= 1000) {
    return trimmed;
  }
  return null;
}

export function extractChatBgMedia(
  bgKey?: string | null,
  apiBase?: string
): { kind: 'video' | 'image'; url: string } | null {
  const resolvedBase = apiBase ?? (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '');
  const videoUrl = extractVideoChatBgUrl(bgKey);
  if (videoUrl) {
    return {
      kind: 'video',
      url: resolveApiMediaUrl(videoUrl, resolvedBase),
    };
  }
  const imageUrl = extractImageChatBgUrl(bgKey);
  if (imageUrl) {
    return {
      kind: 'image',
      url: resolveApiMediaUrl(imageUrl, resolvedBase),
    };
  }
  return null;
}

export function resolveBackdropOption(bgKey?: string | null): BackdropOption | undefined {
  if (!bgKey || bgKey === 'none' || bgKey === 'default') return undefined;
  const normalized = bgKey.replace(/^pattern:/, '');
  return BACKDROP_OPTIONS.find(
    (b) => b.id === bgKey || b.id === normalized || b.url === bgKey
  );
}

export function resolveVideoChatBgUri(bgKey?: string | null): string | null {
  const pathOrUrl = extractVideoChatBgUrl(bgKey);
  if (!pathOrUrl) return null;
  return resolveApiMediaUrl(pathOrUrl, getApiBase() || process.env.EXPO_PUBLIC_API_URL || '');
}

interface ThemeContextValue {
  accent: AccentOption;
  theme: ThemeOption;
  backdrop: BackdropOption;
  chatBg: string;
  videoChatBg: string;
  setAccent: (id: string) => void;
  setTheme: (id: AppTheme) => void;
  setBackdrop: (id: string) => void;
  setVideoChatBg: (val: string) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const STORE_KEY_ACCENT        = 'chezadm_accent';
const STORE_KEY_THEME         = 'chezadm_theme';
const STORE_KEY_BACKDROP      = 'chezadm_backdrop';
const STORE_KEY_VIDEO_CHAT_BG = 'chezadm_video_chat_bg';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [accentId,    setAccentId]     = useState('blue');
  const [themeId,     setThemeId]      = useState<AppTheme>('dark');
  const [backdropId,  setBackdropId]   = useState('clean');
  const [videoChatBg, setVideoBgState] = useState('');
  const backdropIdRef = React.useRef(backdropId);
  backdropIdRef.current = backdropId;

  useEffect(() => {
    (async () => {
      const [a, t, b, v] = await Promise.all([
        SecureStore.getItemAsync(STORE_KEY_ACCENT),
        SecureStore.getItemAsync(STORE_KEY_THEME),
        SecureStore.getItemAsync(STORE_KEY_BACKDROP),
        SecureStore.getItemAsync(STORE_KEY_VIDEO_CHAT_BG),
      ]);
      if (a) setAccentId(a);
      if (t) setThemeId(t as AppTheme);
      if (b) setBackdropId(b);
      if (v) setVideoBgState(v);
    })();
  }, []);

  const theme = React.useMemo(
    () => THEME_OPTIONS.find((o) => o.id === themeId) ?? THEME_OPTIONS[1],
    [themeId]
  );

  const accent: AccentOption = React.useMemo(() => {
    const presetAccent = ACCENT_OPTIONS.find((o) => o.id === accentId);
    if (presetAccent) return presetAccent;
    if (accentId.startsWith('#')) return { id: accentId, label: 'Custom', hex: accentId };
    return ACCENT_OPTIONS[0];
  }, [accentId]);

  const backdrop = React.useMemo(
    () => BACKDROP_OPTIONS.find((o) => o.id === backdropId || o.url === backdropId) ?? BACKDROP_OPTIONS[0],
    [backdropId]
  );

  const setAccent = React.useCallback((id: string) => {
    setAccentId(id);
    SecureStore.setItemAsync(STORE_KEY_ACCENT, id).catch(() => {});
  }, []);

  const setTheme = React.useCallback((id: AppTheme) => {
    setThemeId(id);
    SecureStore.setItemAsync(STORE_KEY_THEME, id).catch(() => {});
  }, []);

  const setBackdrop = React.useCallback((id: string) => {
    setBackdropId(id);
    SecureStore.setItemAsync(STORE_KEY_BACKDROP, id).catch(() => {});
    if (extractChatBgMedia(id)) {
      setVideoBgState(id);
      SecureStore.setItemAsync(STORE_KEY_VIDEO_CHAT_BG, id).catch(() => {});
    }
  }, []);

  const setVideoChatBg = React.useCallback((val: string) => {
    const clean = (val || '').trim();
    setVideoBgState(clean);
    if (clean) {
      SecureStore.setItemAsync(STORE_KEY_VIDEO_CHAT_BG, clean).catch(() => {});
      setBackdropId(clean);
      SecureStore.setItemAsync(STORE_KEY_BACKDROP, clean).catch(() => {});
    } else {
      SecureStore.deleteItemAsync(STORE_KEY_VIDEO_CHAT_BG).catch(() => {});
      if (extractChatBgMedia(backdropIdRef.current)) {
        setBackdropId('clean');
        SecureStore.setItemAsync(STORE_KEY_BACKDROP, 'clean').catch(() => {});
      }
    }
  }, []);

  const value = React.useMemo<ThemeContextValue>(() => {
    const effectiveChatBg = videoChatBg || backdropId;
    return {
      accent,
      theme,
      backdrop,
      chatBg: effectiveChatBg,
      videoChatBg: extractChatBgMedia(effectiveChatBg) ? effectiveChatBg : '',
      setAccent,
      setTheme,
      setBackdrop,
      setVideoChatBg,
    };
  }, [accent, theme, backdrop, videoChatBg, backdropId, setAccent, setTheme, setBackdrop, setVideoChatBg]);

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
