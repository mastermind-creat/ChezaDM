export type BubbleStyleId =
  | 'classic_glass'
  | 'aurora_shimmer'
  | 'neon_pulse'
  | 'ember_glow'
  | 'cyber_prism'
  | 'royal_gold';

export type BubbleAnimationKind =
  | 'glass'
  | 'shimmer'
  | 'pulse'
  | 'ember'
  | 'prism'
  | 'royal';

export interface CuratedBubbleStyle {
  id: BubbleStyleId;
  title: string;
  subtitle: string;
  priceKes: number;
  isFree: boolean;
  animationKind: BubbleAnimationKind;
  bgRgba: string;
  secondaryBgRgba: string;
  borderRgba: string;
  glowHex: string;
  shimmerHex: string;
  textColor: string;
  badgeLabel: string;
}

export const DEFAULT_BUBBLE_STYLE_ID: BubbleStyleId = 'classic_glass';

export const BUBBLE_STYLES: CuratedBubbleStyle[] = [
  {
    id: 'classic_glass',
    title: 'Translucent Glass',
    subtitle: 'Subtle frosted glass that lets your backdrop breathe',
    priceKes: 0,
    isFree: true,
    animationKind: 'glass',
    bgRgba: 'rgba(15, 23, 42, 0.56)',
    secondaryBgRgba: 'rgba(30, 41, 59, 0.62)',
    borderRgba: 'rgba(255, 255, 255, 0.22)',
    glowHex: '#38BDF8',
    shimmerHex: 'rgba(255, 255, 255, 0.14)',
    textColor: '#FFFFFF',
    badgeLabel: 'Free Default',
  },
  {
    id: 'aurora_shimmer',
    title: 'Aurora Shimmer',
    subtitle: 'Translucent emerald-indigo sheen with sweeping northern light',
    priceKes: 10,
    isFree: false,
    animationKind: 'shimmer',
    bgRgba: 'rgba(6, 78, 75, 0.66)',
    secondaryBgRgba: 'rgba(49, 46, 129, 0.62)',
    borderRgba: 'rgba(52, 211, 153, 0.52)',
    glowHex: '#34D399',
    shimmerHex: 'rgba(167, 243, 208, 0.34)',
    textColor: '#FFFFFF',
    badgeLabel: 'Shimmer',
  },
  {
    id: 'neon_pulse',
    title: 'Neon Pulse',
    subtitle: 'Electric cobalt glass with a rhythmic luminous rim pulse',
    priceKes: 15,
    isFree: false,
    animationKind: 'pulse',
    bgRgba: 'rgba(15, 23, 66, 0.68)',
    secondaryBgRgba: 'rgba(30, 58, 138, 0.64)',
    borderRgba: 'rgba(56, 189, 248, 0.72)',
    glowHex: '#38BDF8',
    shimmerHex: 'rgba(125, 211, 252, 0.28)',
    textColor: '#FFFFFF',
    badgeLabel: 'Pulse',
  },
  {
    id: 'ember_glow',
    title: 'Ember Drift',
    subtitle: 'Warm volcanic glass with breathing amber-crimson radiance',
    priceKes: 15,
    isFree: false,
    animationKind: 'ember',
    bgRgba: 'rgba(124, 45, 18, 0.68)',
    secondaryBgRgba: 'rgba(159, 18, 57, 0.62)',
    borderRgba: 'rgba(251, 146, 60, 0.64)',
    glowHex: '#FB923C',
    shimmerHex: 'rgba(253, 186, 116, 0.30)',
    textColor: '#FFFFFF',
    badgeLabel: 'Ember',
  },
  {
    id: 'cyber_prism',
    title: 'Cyber Prism',
    subtitle: 'Iridescent violet-cyan glass with diagonal prism glint',
    priceKes: 15,
    isFree: false,
    animationKind: 'prism',
    bgRgba: 'rgba(76, 29, 149, 0.64)',
    secondaryBgRgba: 'rgba(14, 116, 144, 0.64)',
    borderRgba: 'rgba(192, 132, 252, 0.68)',
    glowHex: '#C084FC',
    shimmerHex: 'rgba(103, 232, 249, 0.36)',
    textColor: '#FFFFFF',
    badgeLabel: 'Prism',
  },
  {
    id: 'royal_gold',
    title: 'Royal Gold',
    subtitle: 'Smoked obsidian glass framed by liquid champagne gleam',
    priceKes: 20,
    isFree: false,
    animationKind: 'royal',
    bgRgba: 'rgba(28, 25, 23, 0.72)',
    secondaryBgRgba: 'rgba(120, 53, 15, 0.62)',
    borderRgba: 'rgba(251, 191, 36, 0.72)',
    glowHex: '#FBBF24',
    shimmerHex: 'rgba(253, 230, 138, 0.38)',
    textColor: '#FEF9C3',
    badgeLabel: 'Royal',
  },
];

const BUBBLE_STYLE_MAP = new Map<string, CuratedBubbleStyle>(
  BUBBLE_STYLES.map((b) => [b.id, b])
);

export function findBubbleStyleById(styleId?: string | null): CuratedBubbleStyle | undefined {
  if (!styleId || typeof styleId !== 'string') return undefined;
  return BUBBLE_STYLE_MAP.get(styleId.trim());
}

export function isPaidBubbleStyleId(styleId?: string | null): boolean {
  const found = findBubbleStyleById(styleId);
  return Boolean(found && !found.isFree);
}
