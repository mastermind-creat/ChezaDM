export interface CuratedVideoTheme {
  id: string;
  title: string;
  subtitle: string;
  path: string;
  themeValue: string;
  priceKes: number;
  isFree: boolean;
  accentHex: string;
}

export const MONETIZATION_PRICING = {
  VERIFIED_BADGE_KES: 50,
  VERIFIED_BADGE_DAYS: 30,
  VIDEO_THEME_KES: 10,
  BUBBLE_STYLE_KES: 10,
  ROOM_BOOST_KES: 15,
  ROOM_BOOST_DAYS: 7,
} as const;

export const CURATED_VIDEO_THEMES: CuratedVideoTheme[] = [
  {
    id: 'zen_fountain',
    title: 'Zen Fountain',
    subtitle: 'Tranquil bamboo water & warm candlelight',
    path: '/assets/aistudio/WhatsApp_Video_2026-12-16_at_13.39.22_6f23d046.mp4',
    themeValue: 'video:/assets/aistudio/WhatsApp_Video_2026-12-16_at_13.39.22_6f23d046.mp4',
    priceKes: 0,
    isFree: true,
    accentHex: '#10B981',
  },
  {
    id: 'amber_plume',
    title: 'Amber Plume',
    subtitle: 'Flowing golden smoke in deep obsidian',
    path: '/assets/aistudio/WhatsApp_Video_2026-12-16_at_13.39.18_75615bb1.mp4',
    themeValue: 'video:/assets/aistudio/WhatsApp_Video_2026-12-16_at_13.39.18_75615bb1.mp4',
    priceKes: MONETIZATION_PRICING.VIDEO_THEME_KES,
    isFree: false,
    accentHex: '#F59E0B',
  },
  {
    id: 'glowing_embers',
    title: 'Glowing Embers',
    subtitle: 'Crackling volcanic charcoal flame',
    path: '/assets/aistudio/WhatsApp_Video_2026-12-16_at_13.39.23_848bcf85.mp4',
    themeValue: 'video:/assets/aistudio/WhatsApp_Video_2026-12-16_at_13.39.23_848bcf85.mp4',
    priceKes: MONETIZATION_PRICING.VIDEO_THEME_KES,
    isFree: false,
    accentHex: '#EA580C',
  },
  {
    id: 'moss_pebbles',
    title: 'Moss & Pebbles',
    subtitle: 'Soft forest mist over river stones',
    path: '/assets/aistudio/WhatsApp_Video_2026-12-16_at_13.39.27__1__9b35d980.mp4',
    themeValue: 'video:/assets/aistudio/WhatsApp_Video_2026-12-16_at_13.39.27__1__9b35d980.mp4',
    priceKes: MONETIZATION_PRICING.VIDEO_THEME_KES,
    isFree: false,
    accentHex: '#059669',
  },
  {
    id: 'forest_campfire',
    title: 'Forest Campfire',
    subtitle: 'Twilight pines with floating golden sparks',
    path: '/assets/aistudio/WhatsApp_Video_2026-12-16_at_13.39.27_29231079.mp4',
    themeValue: 'video:/assets/aistudio/WhatsApp_Video_2026-12-16_at_13.39.27_29231079.mp4',
    priceKes: MONETIZATION_PRICING.VIDEO_THEME_KES,
    isFree: false,
    accentHex: '#F97316',
  },
  {
    id: 'solar_infinity',
    title: 'Solar Infinity',
    subtitle: 'Molten orbit swirling through storm clouds',
    path: '/assets/aistudio/WhatsApp_Video_2026-12-16_at_14.11.18_d76feca1.mp4',
    themeValue: 'video:/assets/aistudio/WhatsApp_Video_2026-12-16_at_14.11.18_d76feca1.mp4',
    priceKes: MONETIZATION_PRICING.VIDEO_THEME_KES,
    isFree: false,
    accentHex: '#D97706',
  },
  {
    id: 'monochrome_ink',
    title: 'Monochrome Ink',
    subtitle: 'Silk silver ripples in midnight black',
    path: '/assets/aistudio/WhatsApp_Video_2026-12-16_at_14.11.20_89c490a2.mp4',
    themeValue: 'video:/assets/aistudio/WhatsApp_Video_2026-12-16_at_14.11.20_89c490a2.mp4',
    priceKes: MONETIZATION_PRICING.VIDEO_THEME_KES,
    isFree: false,
    accentHex: '#94A3B8',
  },
  {
    id: 'particle_wave',
    title: 'Particle Wave',
    subtitle: 'Crimson & cobalt cosmic light trails',
    path: '/assets/aistudio/WhatsApp_Video_2026-12-16_at_14.11.25_391752e8.mp4',
    themeValue: 'video:/assets/aistudio/WhatsApp_Video_2026-12-16_at_14.11.25_391752e8.mp4',
    priceKes: MONETIZATION_PRICING.VIDEO_THEME_KES,
    isFree: false,
    accentHex: '#3B82F6',
  },
];

const CURATED_VIDEO_PATH_SET = new Set(CURATED_VIDEO_THEMES.map((t) => t.path));

export function isCuratedVideoAssetUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  return CURATED_VIDEO_PATH_SET.has(rawUrl.trim());
}

export function findCuratedVideoThemeByValue(themeValue?: string | null): CuratedVideoTheme | undefined {
  if (!themeValue || typeof themeValue !== 'string') return undefined;
  const trimmed = themeValue.trim();
  const rawUrl = trimmed.startsWith('video:') ? trimmed.slice('video:'.length).trim() : trimmed;
  return CURATED_VIDEO_THEMES.find((t) => t.themeValue === trimmed || t.path === rawUrl || t.id === trimmed);
}

export function findCuratedVideoThemeById(themeId?: string | null): CuratedVideoTheme | undefined {
  if (!themeId || typeof themeId !== 'string') return undefined;
  const clean = themeId.trim();
  return CURATED_VIDEO_THEMES.find((t) => t.id === clean);
}
