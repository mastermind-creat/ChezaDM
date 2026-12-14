import { AccentColorId, ThemeType } from '../types';

export interface AccentThemeOption {
  id: AccentColorId;
  label: string;
  hex: string;
  softBg: string;
}

export const ACCENT_THEMES: AccentThemeOption[] = [
  { id: 'blue', label: 'Cobalt', hex: '#007BFF', softBg: 'rgba(0, 123, 255, 0.14)' },
  { id: 'emerald', label: 'Emerald', hex: '#10B981', softBg: 'rgba(16, 185, 129, 0.14)' },
  { id: 'orange', label: 'Sunset', hex: '#F97316', softBg: 'rgba(249, 115, 22, 0.14)' },
  { id: 'rose', label: 'Crimson', hex: '#E11D48', softBg: 'rgba(225, 29, 72, 0.14)' },
];

export function resolveAccentHex(accentIdOrHex?: string, fallbackTheme?: ThemeType): string {
  if (accentIdOrHex) {
    if (accentIdOrHex.startsWith('#')) return accentIdOrHex;
    const found = ACCENT_THEMES.find((a) => a.id === accentIdOrHex);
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

/**
 * Page backdrop per theme. The pre-paint script in index.html duplicates this map so the
 * first frame is already correct; keep the two in sync when adding a theme.
 */
export const THEME_BACKDROP: Record<ThemeType, string> = {
  light: '#F8FAFC',
  dark: '#0B111E',
  amoled: '#000000',
  kenya: '#F8F6F2',
  midnight: '#050816',
  sunset: '#FFF8F5',
  matrix: '#000000',
};

/** `#007BFF` + `0.14` -> `rgba(0, 123, 255, 0.14)`. Used for the soft accent surfaces. */
export function withAlpha(hexColor: string, alpha: number): string {
  const hex = String(hexColor || '').trim().replace('#', '');
  if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return `rgba(0, 123, 255, ${alpha})`;
  const expanded = hex.length === 3 ? `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}` : hex;
  const value = parseInt(expanded, 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}
