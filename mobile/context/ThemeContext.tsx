/**
 * ThemeContext — app-wide accent colour and theme selection.
 * Values are persisted in AsyncStorage-free SecureStore.
 * Any component can read `useTheme()` to get the current accent hex and apply it.
 */
import React, { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';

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
  icon: string;   // emoji used in the pill
  bg: string;     // screen background colour
  card: string;
  border: string;
  text: string;
  muted: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  { id: 'light',    label: 'Light',    icon: '☀️',  bg: '#F8FAFC', card: '#ffffff', border: '#E2E8F0', text: '#0F172A', muted: '#64748B' },
  { id: 'dark',     label: 'Dark',     icon: '🌙',  bg: '#0a0f1e', card: '#0B111E', border: '#1B273E', text: '#ffffff', muted: '#64748B' },
  { id: 'amoled',   label: 'AMOLED',   icon: '⬛',  bg: '#000000', card: '#0a0a0a', border: '#1a1a1a', text: '#ffffff', muted: '#555555' },
  { id: 'kenya',    label: 'Kenya',    icon: '🏳️',  bg: '#F8F6F2', card: '#ffffff', border: '#E5E0D8', text: '#1a1a1a', muted: '#6B6260' },
  { id: 'midnight', label: 'Midnight', icon: '🌙',  bg: '#050816', card: '#0C1230', border: '#1E2A50', text: '#E2E8F0', muted: '#6B7280' },
  { id: 'sunset',   label: 'Sunset',   icon: '🌅',  bg: '#FFF8F5', card: '#ffffff', border: '#FDDCCC', text: '#1a1a1a', muted: '#9A6B5A' },
  { id: 'matrix',   label: 'Matrix',   icon: '>_',  bg: '#000000', card: '#000000', border: '#003300', text: '#00FF41', muted: '#006600' },
];

// ─── Chat backdrop options ─────────────────────────────────────────────────
export interface BackdropOption {
  id: string;
  label: string;
  color1: string;   // top/left gradient colour
  color2?: string;  // optional second colour
}

export const BACKDROP_OPTIONS: BackdropOption[] = [
  { id: 'clean',    label: 'Clean',   color1: '#0a0f1e' },
  { id: 'savanna',  label: 'Savanna', color1: '#1a1200', color2: '#3d2b00' },
  { id: 'cobalt',   label: 'Cobalt',  color1: '#001a3d', color2: '#003380' },
  { id: 'dusk',     label: 'Dusk',    color1: '#1a0a1a', color2: '#3d1a3d' },
  { id: 'snow',     label: 'Snow',    color1: '#f0f4f8', color2: '#ffffff' },
  { id: 'forest',   label: 'Forest',  color1: '#001a0a', color2: '#003d1a' },
];

// ─── Context ───────────────────────────────────────────────────────────────
interface ThemeContextValue {
  accent: AccentOption;
  theme: ThemeOption;
  backdrop: BackdropOption;
  setAccent: (id: string) => void;
  setTheme: (id: AppTheme) => void;
  setBackdrop: (id: string) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const STORE_KEY_ACCENT   = 'chezadm_accent';
const STORE_KEY_THEME    = 'chezadm_theme';
const STORE_KEY_BACKDROP = 'chezadm_backdrop';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [accentId,   setAccentId]   = useState('blue');
  const [themeId,    setThemeId]    = useState<AppTheme>('dark');
  const [backdropId, setBackdropId] = useState('clean');

  // Restore from storage on mount
  useEffect(() => {
    (async () => {
      const [a, t, b] = await Promise.all([
        SecureStore.getItemAsync(STORE_KEY_ACCENT),
        SecureStore.getItemAsync(STORE_KEY_THEME),
        SecureStore.getItemAsync(STORE_KEY_BACKDROP),
      ]);
      if (a) setAccentId(a);
      if (t) setThemeId(t as AppTheme);
      if (b) setBackdropId(b);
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

  return (
    <ThemeContext.Provider value={{ accent, theme, backdrop, setAccent, setTheme, setBackdrop }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
