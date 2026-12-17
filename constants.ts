import type { CSSProperties } from 'react';
import { AccentColorId, BotConfig, BotType, ThemeType } from './types';
import {
  CURATED_VIDEO_THEMES,
  CuratedVideoTheme,
  MONETIZATION_PRICING,
  isCuratedVideoAssetUrl,
} from './shared/constants/videoThemes';

import {
  BUBBLE_STYLES,
  CuratedBubbleStyle,
  DEFAULT_BUBBLE_STYLE_ID,
  findBubbleStyleById,
} from './shared/constants/bubbleStyles';

export {
  CURATED_VIDEO_THEMES,
  MONETIZATION_PRICING,
  BUBBLE_STYLES,
  DEFAULT_BUBBLE_STYLE_ID,
  findBubbleStyleById,
};
export type { CuratedVideoTheme, CuratedBubbleStyle };

export const APP_NAME = 'ChezaDM';

export const BOTS: Record<BotType, BotConfig> = {
  [BotType.MODERATOR]: {
    type: BotType.MODERATOR,
    name: 'Linda (Mod)',
    description: 'Filters offensive content.',
    icon: 'shield',
    systemInstruction: "Strict moderator. Return 'SAFE' or a warning.",
  },
  [BotType.TRANSLATOR]: {
    type: BotType.TRANSLATOR,
    name: 'Mtafsiri',
    description: 'Sheng & Swahili translator.',
    icon: 'languages',
    systemInstruction: 'Translate Sheng to English or vice-versa.',
  },
  [BotType.MEME]: {
    type: BotType.MEME,
    name: 'Cheka',
    description: 'Kenyan humor & banter.',
    icon: 'laugh',
    systemInstruction: 'Funny Kenyan jokes.',
  },
  [BotType.SUMMARY]: {
    type: BotType.SUMMARY,
    name: 'Recap',
    description: 'Summarizes recent chat.',
    icon: 'file-text',
    systemInstruction: 'Summarize chat in 3 bullets.',
  },
  [BotType.HELPER]: {
    type: BotType.HELPER,
    name: 'Rafiki',
    description: 'Smart search assistant.',
    icon: 'bot',
    systemInstruction: 'Smart AI with search.',
  },
};

export interface ThemeConfig {
  bg: string;
  text: string;
  muted: string;
  accent: string;
  card: string;
  surface: string;
  bubbleMe: string;
  bubbleThem: string;
  input: string;
  border: string;
  isDark: boolean;
}

export const THEMES: Record<ThemeType, ThemeConfig> = {
  light: {
    bg: 'bg-slate-50',
    text: 'text-slate-900',
    muted: 'text-slate-500',
    accent: 'bg-[var(--cheza-accent,#007BFF)]',
    card: 'bg-white',
    surface: 'bg-slate-100',
    bubbleMe: 'bg-[var(--cheza-accent,#007BFF)]/80 backdrop-blur-md text-white border border-white/20',
    bubbleThem: 'bg-white/75 backdrop-blur-md text-slate-900 border border-slate-200/75',
    input: 'bg-slate-100',
    border: 'border-slate-200',
    isDark: false,
  },
  dark: {
    bg: 'bg-[#0B111E]',
    text: 'text-slate-100',
    muted: 'text-slate-400',
    accent: 'bg-[var(--cheza-accent,#007BFF)]',
    card: 'bg-[#131C2E]',
    surface: 'bg-[#1B273E]',
    bubbleMe: 'bg-[var(--cheza-accent,#007BFF)]/80 backdrop-blur-md text-white border border-white/15',
    bubbleThem: 'bg-[#1B273E]/72 backdrop-blur-md text-slate-100 border border-slate-700/60',
    input: 'bg-[#1B273E]',
    border: 'border-slate-800',
    isDark: true,
  },
  amoled: {
    bg: 'bg-black',
    text: 'text-zinc-100',
    muted: 'text-zinc-400',
    accent: 'bg-[var(--cheza-accent,#007BFF)]',
    card: 'bg-[#09090B]',
    surface: 'bg-[#141418]',
    bubbleMe: 'bg-[var(--cheza-accent,#007BFF)]/80 backdrop-blur-md text-white border border-white/15',
    bubbleThem: 'bg-[#141418]/72 backdrop-blur-md text-zinc-100 border border-zinc-800/70',
    input: 'bg-[#141418]',
    border: 'border-zinc-800/80',
    isDark: true,
  },
  kenya: {
    bg: 'bg-[#F8F6F2]',
    text: 'text-stone-900',
    muted: 'text-stone-500',
    accent: 'bg-[#C8231D]',
    card: 'bg-white',
    surface: 'bg-stone-100',
    bubbleMe: 'bg-[#C8231D]/78 backdrop-blur-md text-white border border-white/20',
    bubbleThem: 'bg-[#0B6623]/76 backdrop-blur-md text-white border border-emerald-400/20',
    input: 'bg-stone-100',
    border: 'border-stone-200',
    isDark: false,
  },
  midnight: {
    bg: 'bg-[#050816]',
    text: 'text-slate-100',
    muted: 'text-slate-400',
    accent: 'bg-indigo-600',
    card: 'bg-slate-900/95',
    surface: 'bg-slate-800/80',
    bubbleMe: 'bg-indigo-600/78 backdrop-blur-md text-white border border-indigo-300/25',
    bubbleThem: 'bg-slate-800/72 backdrop-blur-md text-slate-100 border border-slate-700/60',
    input: 'bg-slate-900',
    border: 'border-slate-800',
    isDark: true,
  },
  sunset: {
    bg: 'bg-[#FFF8F5]',
    text: 'text-orange-950',
    muted: 'text-orange-700/70',
    accent: 'bg-orange-600',
    card: 'bg-white',
    surface: 'bg-orange-50',
    bubbleMe: 'bg-orange-600/80 backdrop-blur-md text-white border border-white/20',
    bubbleThem: 'bg-orange-50/78 backdrop-blur-md text-orange-950 border border-orange-200/75',
    input: 'bg-orange-50',
    border: 'border-orange-200/70',
    isDark: false,
  },
  matrix: {
    bg: 'bg-black',
    text: 'text-emerald-400',
    muted: 'text-emerald-600',
    accent: 'bg-emerald-600',
    card: 'bg-zinc-950',
    surface: 'bg-emerald-950/30',
    bubbleMe: 'bg-emerald-900/48 backdrop-blur-md text-emerald-200 border border-emerald-500/45',
    bubbleThem: 'bg-zinc-900/70 backdrop-blur-md text-emerald-400 border border-emerald-900/60',
    input: 'bg-zinc-950 text-emerald-400',
    border: 'border-emerald-900/50',
    isDark: true,
  },
};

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

export interface ChatBgOption {
  id: string;
  url: string;
  label: string;
  previewStyle: string;
}

export const CHAT_BGS: ChatBgOption[] = [
  { id: 'none', url: '', label: 'Clean', previewStyle: 'linear-gradient(135deg, #e2e8f0, #cbd5e1)' },
  {
    id: 'savanna_mesh',
    url: 'pattern:savanna',
    label: 'Savanna',
    previewStyle: 'radial-gradient(circle at 20% 20%, rgba(0, 123, 255, 0.25), transparent 55%), radial-gradient(circle at 80% 80%, rgba(0, 230, 118, 0.22), transparent 55%), #0f172a',
  },
  {
    id: 'nairobi_grid',
    url: 'pattern:grid',
    label: 'Gridlines',
    previewStyle: 'linear-gradient(to right, rgba(100,116,139,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(100,116,139,0.18) 1px, transparent 1px)',
  },
  {
    id: 'cobalt_wave',
    url: 'pattern:cobalt',
    label: 'Cobalt',
    previewStyle: 'linear-gradient(135deg, rgba(0, 123, 255, 0.22), rgba(79, 70, 229, 0.28))',
  },
  {
    id: 'dusk_horizon',
    url: 'pattern:dusk',
    label: 'Dusk',
    previewStyle: 'linear-gradient(160deg, rgba(249, 115, 22, 0.22), rgba(225, 29, 72, 0.20))',
  },
  {
    id: 'dotted_silk',
    url: 'pattern:dots',
    label: 'Dotted',
    previewStyle: 'radial-gradient(rgba(100,116,139,0.35) 1.25px, transparent 1.25px)',
  },
];

export function extractVideoChatBgUrl(bgKey?: string): string | null {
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

export function extractImageChatBgUrl(bgKey?: string): string | null {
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
  bgKey?: string
): { kind: 'video' | 'image'; url: string } | null {
  const videoUrl = extractVideoChatBgUrl(bgKey);
  if (videoUrl) return { kind: 'video', url: videoUrl };
  const imageUrl = extractImageChatBgUrl(bgKey);
  if (imageUrl) return { kind: 'image', url: imageUrl };
  return null;
}

export function getChatBgStyle(bgKey: string): CSSProperties | undefined {
  if (!bgKey || bgKey.startsWith('video:') || bgKey.startsWith('image:')) return undefined;
  switch (bgKey) {
    case 'pattern:savanna':
      return {
        backgroundImage:
          'radial-gradient(circle at 18% 22%, rgba(0, 123, 255, 0.14), transparent 50%), radial-gradient(circle at 82% 78%, rgba(0, 230, 118, 0.12), transparent 50%)',
      };
    case 'pattern:grid':
      return {
        backgroundImage:
          'linear-gradient(to right, rgba(100,116,139,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(100,116,139,0.08) 1px, transparent 1px)',
        backgroundSize: '28px 28px',
      };
    case 'pattern:cobalt':
      return {
        backgroundImage:
          'linear-gradient(135deg, rgba(0, 123, 255, 0.12), rgba(79, 70, 229, 0.14))',
      };
    case 'pattern:dusk':
      return {
        backgroundImage:
          'linear-gradient(160deg, rgba(249, 115, 22, 0.12), rgba(225, 29, 72, 0.10))',
      };
    case 'pattern:dots':
      return {
        backgroundImage: 'radial-gradient(rgba(100,116,139,0.20) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      };
    default:
      return undefined;
  }
}
