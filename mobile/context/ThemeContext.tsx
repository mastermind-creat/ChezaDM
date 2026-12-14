/**
 * ThemeContext — app-wide accent colour and theme selection.
 * Values are persisted in AsyncStorage-free SecureStore.
 * Any component can read `useTheme()` to get the current accent hex and apply it.
 */
import React, { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';
import { getApiBase } from '@shared/services/apiClient';

// ─── Accent options (matches web ACCENT_THEMES) ───────────────────────────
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

// ─── Theme options ─────────────────────────────────────────────────────────
export type AppTheme = 'dark' | 'amoled' | 'light' | 'kenya' | 'midnight' | 'sunset' | 'matrix';

export interface ThemeOption {
  id: AppTheme;
  label: string;
  icon: string;   // emoji or glyph fallback
  bg: string;     // screen background colour
  card: string;   // elevated card / input colour
  surface: string; // grouped section container colour (matches web t.surface)
  input: string;  // input fill colour
  border: string;
  text: string;
  muted: string;
  isDark: boolean;
  stripColors: string[];
}

export const THEME_OPTIONS: ThemeOption[] = [
  { id: 'light',    label: 'Light',    icon: '☀️', bg: '#F8FAFC', card: '#FFFFFF', surface: '#F1F5F9', input: '#F1F5F9', border: '#E2E8F0', text: '#0F172A', muted: '#64748B', isDark: false, stripColors: ['#E2E8F0', '#007BFF'] },
  { id: 'dark',     label: 'Dark',     icon: '🌙', bg: '#0B111E', card: '#131C2E', surface: '#1B273E', input: '#1B273E', border: '#1E293B', text: '#F1F5F9', muted: '#94A3B8', isDark: true,  stripColors: ['#1B273E', '#38BDF8'] },
  { id: 'amoled',   label: 'AMOLED',   icon: '◆',  bg: '#000000', card: '#09090B', surface: '#141418', input: '#141418', border: '#27272A', text: '#F4F4F5', muted: '#A1A1AA', isDark: true,  stripColors: ['#27272A', '#A1A1AA'] },
  { id: 'kenya',    label: 'Kenya',    icon: '🇰🇪', bg: '#F8F6F2', card: '#FFFFFF', surface: '#F5F5F4', input: '#F5F5F4', border: '#E7E5E4', text: '#1C1917', muted: '#78716C', isDark: false, stripColors: ['#111111', '#C8231D', '#0B6623'] },
  { id: 'midnight', label: 'Midnight', icon: '✦',  bg: '#050816', card: '#0F172A', surface: '#1E293B', input: '#0F172A', border: '#1E293B', text: '#F1F5F9', muted: '#94A3B8', isDark: true,  stripColors: ['#1E1B4B', '#6366F1'] },
  { id: 'sunset',   label: 'Sunset',   icon: '🌅', bg: '#FFF8F5', card: '#FFFFFF', surface: '#FFF7ED', input: '#FFF7ED', border: '#FED7AA', text: '#431407', muted: '#C2410C', isDark: false, stripColors: ['#F97316', '#E11D48'] },
  { id: 'matrix',   label: 'Matrix',   icon: '>_', bg: '#000000', card: '#09090B', surface: '#031C14', input: '#09090B', border: '#064E3B', text: '#34D399', muted: '#059669', isDark: true,  stripColors: ['#052E16', '#10B981'] },
];

// ─── Chat backdrop options ─────────────────────────────────────────────────
export interface BackdropOption {
  id: string;
  label: string;
  color1: string;   // top/left gradient colour
  color2?: string;  // optional second colour
  pattern?: 'grid' | 'dots';
}

export const BACKDROP_OPTIONS: BackdropOption[] = [
  { id: 'clean',     label: 'Clean',     color1: '#E2E8F0', color2: '#CBD5E1' },
  { id: 'savanna',   label: 'Savanna',   color1: '#0F172A', color2: '#064E3B' },
  { id: 'gridlines', label: 'Gridlines', color1: '#0F172A', color2: '#1E293B', pattern: 'grid' },
  { id: 'cobalt',    label: 'Cobalt',    color1: '#06204E', color2: '#3730A3' },
  { id: 'dusk',      label: 'Dusk',      color1: '#7C2D12', color2: '#9D174D' },
  { id: 'dotted',    label: 'Dotted',    color1: '#0F172A', color2: '#1E293B', pattern: 'dots' },
  { id: 'aurora',    label: 'Aurora',    color1: '#064E3B', color2: '#0284C7' },
  { id: 'forest',    label: 'Forest',    color1: '#052E16', color2: '#15803D' },
  { id: 'obsidian',  label: 'Obsidian',  color1: '#09090B', color2: '#27272A' },
];

export function extractVideoChatBgUrl(bgKey?: string | null): string | null {
  if (!bgKey || typeof bgKey !== 'string') return null;
  const trimmed = bgKey.trim();
  if (!trimmed.startsWith('video:')) return null;
  const rawUrl = trimmed.slice('video:'.length).trim();
  if (!rawUrl) return null;
  if (/^\/api\/chat-theme-videos\/[a-f0-9-]+(?:\?s=[a-f0-9]{32})?$/i.test(rawUrl)) {
    return rawUrl;
  }
  if (rawUrl.startsWith('https://') && rawUrl.length <= 1000) {
    return rawUrl;
  }
  return null;
}

export function resolveVideoChatBgUri(bgKey?: string | null): string | null {
  const pathOrUrl = extractVideoChatBgUrl(bgKey);
  if (!pathOrUrl) return null;
  if (pathOrUrl.startsWith('https://') || pathOrUrl.startsWith('http://')) {
    return pathOrUrl;
  }
  const base = (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
  return base ? `${base}${pathOrUrl}` : pathOrUrl;
}

// ─── Context ───────────────────────────────────────────────────────────────
interface ThemeContextValue {
  accent: AccentOption;
  theme: ThemeOption;
  backdrop: BackdropOption;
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
  const [accentId,    setAccentId]    = useState('blue');
  const [themeId,     setThemeId]     = useState<AppTheme>('dark');
  const [backdropId,  setBackdropId]  = useState('clean');
  const [videoChatBg, setVideoBgState] = useState('');

  // Restore from storage on mount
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

  const accent   = ACCENT_OPTIONS.find(o => o.id === accentId)   ?? ACCENT_OPTIONS[0];
  const theme    = THEME_OPTIONS.find(o => o.id === themeId)     ?? THEME_OPTIONS[1];
  const backdrop = BACKDROP_OPTIONS.find(o => o.id === backdropId) ?? BACKDROP_OPTIONS[0];

  function setAccent(id: string) {
    setAccentId(id);
    SecureStore.setItemAsync(STORE_KEY_ACCENT, id).catch(() => {});
  }
  function setTheme(id: AppTheme) {
    setThemeId(id);
    SecureStore.setItemAsync(STORE_KEY_THEME, id).catch(() => {});
  }
  function setBackdrop(id: string) {
    setBackdropId(id);
    SecureStore.setItemAsync(STORE_KEY_BACKDROP, id).catch(() => {});
  }
  function setVideoChatBg(val: string) {
    const clean = (val || '').trim();
    setVideoBgState(clean);
    if (clean) {
      SecureStore.setItemAsync(STORE_KEY_VIDEO_CHAT_BG, clean).catch(() => {});
    } else {
      SecureStore.deleteItemAsync(STORE_KEY_VIDEO_CHAT_BG).catch(() => {});
    }
  }

  return (
    <ThemeContext.Provider value={{ accent, theme, backdrop, videoChatBg, setAccent, setTheme, setBackdrop, setVideoChatBg }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
