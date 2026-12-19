import { z } from 'zod';

// =========================================================================
// Strict Color Validation (Hex or rgba() ONLY — never arbitrary CSS strings)
// =========================================================================

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGBA_COLOR_RE =
  /^rgba?\(\s*(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\s*,\s*(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\s*,\s*(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\s*,\s*(?:0|1|0?\.\d+|1\.0+))?\s*\)$/;

export function isValidThemeColor(value: string): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return HEX_COLOR_RE.test(trimmed) || RGBA_COLOR_RE.test(trimmed);
}

export const ThemeColorSchema = z
  .string()
  .trim()
  .refine(isValidThemeColor, {
    message: 'Color must be a valid hex (#RGB, #RRGGBB, #RRGGBBAA) or rgba(r, g, b, a) value.',
  });

export const THEME_PATTERNS = [
  'none',
  'shuka_check',
  'kitenge_corners',
  'stripes',
  'dots',
] as const;

export type ThemePattern = (typeof THEME_PATTERNS)[number];

export const THEME_MOTIONS = [
  'none',
  'glow_pulse',
  'shimmer_sweep',
  'gradient_drift',
] as const;

export type ThemeMotion = (typeof THEME_MOTIONS)[number];

export const RADIUS_PRESETS = ['soft', 'pill', 'sharp', 'brutalist'] as const;
export type ThemeRadiusPreset = (typeof RADIUS_PRESETS)[number];

const GradientStopSchema = z.object({
  color: ThemeColorSchema,
  position: z.number().min(0).max(100).optional(),
});

export const BubbleBackgroundSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('solid'),
    color: ThemeColorSchema,
  }),
  z.object({
    type: z.literal('linear'),
    angle: z.number().min(0).max(360),
    stops: z.array(GradientStopSchema).min(2).max(4),
  }),
  z.object({
    type: z.literal('radial'),
    stops: z.array(GradientStopSchema).min(2).max(4),
  }),
  z.object({
    type: z.literal('pattern_preset'),
    baseColor: ThemeColorSchema,
    accentColor: ThemeColorSchema,
  }),
]);

export const StageBackgroundSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('solid'),
    color: ThemeColorSchema,
  }),
  z.object({
    type: z.literal('linear'),
    angle: z.number().min(0).max(360),
    stops: z.array(GradientStopSchema).min(2).max(4),
  }),
]);

export const BubbleShadowSchema = z.object({
  x: z.number().min(-24).max(24),
  y: z.number().min(-24).max(24),
  blur: z.number().min(0).max(48),
  spread: z.number().min(-12).max(24),
  color: ThemeColorSchema,
});

export const BubbleBorderSchema = z.object({
  width: z.number().min(0).max(4),
  color: ThemeColorSchema,
  foilGradient: z.array(ThemeColorSchema).min(2).max(4).optional(),
});

export const BubbleRadiusSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('preset'),
    preset: z.enum(RADIUS_PRESETS),
  }),
  z.object({
    mode: z.literal('custom'),
    tl: z.number().min(0).max(28),
    tr: z.number().min(0).max(28),
    br: z.number().min(0).max(28),
    bl: z.number().min(0).max(28),
  }),
]);

export const BubbleSurfaceSchema = z.object({
  background: BubbleBackgroundSchema,
  textColor: ThemeColorSchema,
  border: BubbleBorderSchema,
  shadows: z.array(BubbleShadowSchema).max(3),
  radius: BubbleRadiusSchema,
  backdropBlur: z.number().min(0).max(20),
  fontWeight: z.number().int().min(500).max(800),
});

export const ReceivedBubbleOverrideSchema = z.object({
  background: BubbleBackgroundSchema.optional(),
  textColor: ThemeColorSchema.optional(),
  border: BubbleBorderSchema.optional(),
  shadows: z.array(BubbleShadowSchema).max(3).optional(),
  radius: BubbleRadiusSchema.optional(),
  backdropBlur: z.number().min(0).max(20).optional(),
  fontWeight: z.number().int().min(500).max(800).optional(),
});

export const StagePreviewSchema = z.object({
  mode: z.enum(['dark', 'light']),
  background: StageBackgroundSchema,
});

export const ThemeTokensSchema = z.object({
  version: z.literal(1).default(1),
  sent: BubbleSurfaceSchema,
  received: ReceivedBubbleOverrideSchema.optional(),
  stagePreview: StagePreviewSchema,
  pattern: z.enum(THEME_PATTERNS).default('none'),
  motion: z.enum(THEME_MOTIONS).default('none'),
});

export type ThemeTokens = z.infer<typeof ThemeTokensSchema>;
export type BubbleSurfaceTokens = z.infer<typeof BubbleSurfaceSchema>;
export type BubbleBackgroundTokens = z.infer<typeof BubbleBackgroundSchema>;

export const THEME_STATUSES = ['draft', 'active', 'archived'] as const;
export type ThemeCatalogStatus = (typeof THEME_STATUSES)[number];

export const THEME_TIERS = ['free', 'standard', 'premium', 'founder'] as const;
export type ThemeCatalogTier = (typeof THEME_TIERS)[number];

export const ThemeMetadataSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must contain lowercase letters, numbers, and hyphens.')
    .min(2)
    .max(64),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).default(''),
  status: z.enum(THEME_STATUSES).default('draft'),
  tier: z.enum(THEME_TIERS).default('standard'),
  priceKesSubunits: z.number().int().min(0).max(10_000_000),
  isFree: z.boolean().default(false),
  isFounderEdition: z.boolean().default(false),
  featured: z.boolean().default(false),
  startsAt: z.number().int().nullable().optional(),
  endsAt: z.number().int().nullable().optional(),
  maxSupply: z.number().int().min(1).nullable().optional(),
  tokens: ThemeTokensSchema,
});

// =========================================================================
// WCAG Contrast Math (4.5:1 required across EVERY background stop to publish)
// =========================================================================

export interface RgbaTuple {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function parseColorToRgba(color: string): RgbaTuple | null {
  const c = color.trim();
  if (HEX_COLOR_RE.test(c)) {
    const raw = c.slice(1);
    if (raw.length === 3) {
      return {
        r: Number.parseInt(raw[0] + raw[0], 16),
        g: Number.parseInt(raw[1] + raw[1], 16),
        b: Number.parseInt(raw[2] + raw[2], 16),
        a: 1,
      };
    }
    if (raw.length === 6) {
      return {
        r: Number.parseInt(raw.slice(0, 2), 16),
        g: Number.parseInt(raw.slice(2, 4), 16),
        b: Number.parseInt(raw.slice(4, 6), 16),
        a: 1,
      };
    }
    if (raw.length === 8) {
      return {
        r: Number.parseInt(raw.slice(0, 2), 16),
        g: Number.parseInt(raw.slice(2, 4), 16),
        b: Number.parseInt(raw.slice(4, 6), 16),
        a: Number.parseInt(raw.slice(6, 8), 16) / 255,
      };
    }
  }
  const match = c.match(
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)$/
  );
  if (!match) return null;
  return {
    r: Math.min(255, Number.parseInt(match[1], 10)),
    g: Math.min(255, Number.parseInt(match[2], 10)),
    b: Math.min(255, Number.parseInt(match[3], 10)),
    a: match[4] !== undefined ? Math.min(1, Math.max(0, Number.parseFloat(match[4]))) : 1,
  };
}

function compositeOver(fg: RgbaTuple, bg: RgbaTuple): RgbaTuple {
  const a = fg.a;
  return {
    r: Math.round(fg.r * a + bg.r * (1 - a)),
    g: Math.round(fg.g * a + bg.g * (1 - a)),
    b: Math.round(fg.b * a + bg.b * (1 - a)),
    a: 1,
  };
}

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(rgb: RgbaTuple): number {
  return (
    0.2126 * srgbToLinear(rgb.r) +
    0.7152 * srgbToLinear(rgb.g) +
    0.0722 * srgbToLinear(rgb.b)
  );
}

export function contrastRatio(c1: RgbaTuple, c2: RgbaTuple): number {
  const l1 = relativeLuminance(c1);
  const l2 = relativeLuminance(c2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

function extractStageColors(tokens: ThemeTokens): RgbaTuple[] {
  const fallback: RgbaTuple =
    tokens.stagePreview.mode === 'light'
      ? { r: 248, g: 250, b: 252, a: 1 }
      : { r: 15, g: 23, b: 42, a: 1 };
  const rawList =
    tokens.stagePreview.background.type === 'solid'
      ? [tokens.stagePreview.background.color]
      : tokens.stagePreview.background.stops.map((s) => s.color);
  const parsed = rawList
    .map((c) => parseColorToRgba(c))
    .filter((v): v is RgbaTuple => Boolean(v));
  return parsed.length > 0 ? parsed : [fallback];
}

function extractSurfaceFillColors(bg: BubbleBackgroundTokens): Array<{ label: string; color: RgbaTuple }> {
  if (bg.type === 'solid') {
    const parsed = parseColorToRgba(bg.color);
    return parsed ? [{ label: 'Solid fill', color: parsed }] : [];
  }
  if (bg.type === 'pattern_preset') {
    const out: Array<{ label: string; color: RgbaTuple }> = [];
    const base = parseColorToRgba(bg.baseColor);
    const accent = parseColorToRgba(bg.accentColor);
    if (base) out.push({ label: 'Pattern base', color: base });
    if (accent) out.push({ label: 'Pattern accent', color: accent });
    return out;
  }
  return bg.stops
    .map((stop, idx) => {
      const parsed = parseColorToRgba(stop.color);
      return parsed ? { label: `Gradient stop ${idx + 1}`, color: parsed } : null;
    })
    .filter((v): v is { label: string; color: RgbaTuple } => Boolean(v));
}

export interface ContrastCheckResult {
  passesActiveGate: boolean;
  minRatio: number;
  checks: Array<{ label: string; ratio: number; pass: boolean }>;
  isGlass: boolean;
  glassWarning: string | null;
}

export function evaluateThemeContrast(tokens: ThemeTokens): ContrastCheckResult {
  const fgRaw = parseColorToRgba(tokens.sent.textColor) || { r: 255, g: 255, b: 255, a: 1 };
  const fillStops = extractSurfaceFillColors(tokens.sent.background);
  const stageStops = extractStageColors(tokens);

  const checks: Array<{ label: string; ratio: number; pass: boolean }> = [];
  let minAlpha = 1;

  for (const fill of fillStops) {
    if (fill.color.a < minAlpha) minAlpha = fill.color.a;
    if (fill.color.a < 0.99) {
      stageStops.forEach((stageColor, sIdx) => {
        const effBg = compositeOver(fill.color, stageColor);
        const effFg = compositeOver(fgRaw, effBg);
        const ratio = contrastRatio(effFg, effBg);
        checks.push({
          label: `${fill.label} on stage ${sIdx + 1}`,
          ratio,
          pass: ratio >= 4.5,
        });
      });
    } else {
      const effFg = compositeOver(fgRaw, fill.color);
      const ratio = contrastRatio(effFg, fill.color);
      checks.push({
        label: fill.label,
        ratio,
        pass: ratio >= 4.5,
      });
    }
  }

  const minRatio = checks.length > 0 ? Math.min(...checks.map((c) => c.ratio)) : 0;
  const isGlass = tokens.sent.backdropBlur > 0 || minAlpha < 0.88;
  const glassWarning = isGlass
    ? 'Translucent / frosted glass bubble: actual contrast can drop if a user sets a bright custom wallpaper behind the chat.'
    : null;

  return {
    passesActiveGate: checks.length > 0 && checks.every((c) => c.pass),
    minRatio,
    checks,
    isGlass,
    glassWarning,
  };
}

// =========================================================================
// Safe Token -> Style Converter (NO raw CSS strings or HTML ever)
// =========================================================================

export function resolveRadiusCssValue(radius: BubbleSurfaceTokens['radius']): string {
  if (radius.mode === 'custom') {
    return `${radius.tl}px ${radius.tr}px ${radius.br}px ${radius.bl}px`;
  }
  switch (radius.preset) {
    case 'pill':
      return '24px';
    case 'sharp':
      return '6px';
    case 'brutalist':
      return '4px';
    case 'soft':
    default:
      return '18px 18px 6px 18px';
  }
}

export function resolveBackgroundCssValue(bg: BubbleBackgroundTokens): string {
  if (bg.type === 'solid') {
    return bg.color;
  }
  if (bg.type === 'pattern_preset') {
    return bg.baseColor;
  }
  const stops = bg.stops
    .map((s, idx) =>
      typeof s.position === 'number'
        ? `${s.color} ${s.position}%`
        : `${s.color} ${Math.round((idx / Math.max(1, bg.stops.length - 1)) * 100)}%`
    )
    .join(', ');
  if (bg.type === 'radial') {
    return `radial-gradient(circle at 25% 20%, ${stops})`;
  }
  return `linear-gradient(${Math.round(bg.angle)}deg, ${stops})`;
}

export function resolveStageBackgroundCssValue(stage: ThemeTokens['stagePreview']['background']): string {
  if (stage.type === 'solid') return stage.color;
  const stops = stage.stops
    .map((s, idx) =>
      typeof s.position === 'number'
        ? `${s.color} ${s.position}%`
        : `${s.color} ${Math.round((idx / Math.max(1, stage.stops.length - 1)) * 100)}%`
    )
    .join(', ');
  return `linear-gradient(${Math.round(stage.angle)}deg, ${stops})`;
}

export interface RenderedBubbleStyle {
  style: Record<string, string | number | undefined>;
  pattern: ThemePattern;
  patternAccent?: string;
  motion: ThemeMotion;
  foilBorderGradient?: string[];
  borderWidth: number;
  borderRadius: string;
}

export function themeTokensToBubblePresentation(
  tokens: ThemeTokens,
  side: 'sent' | 'received'
): RenderedBubbleStyle {
  const sent = tokens.sent;
  const rec = tokens.received;
  const surface: BubbleSurfaceTokens =
    side === 'sent'
      ? sent
      : {
          background: rec?.background || { type: 'solid', color: tokens.stagePreview.mode === 'light' ? '#FFFFFF' : '#1E293B' },
          textColor: rec?.textColor || (tokens.stagePreview.mode === 'light' ? '#0F172A' : '#F8FAFC'),
          border: rec?.border || { width: 1, color: tokens.stagePreview.mode === 'light' ? 'rgba(15, 23, 42, 0.10)' : 'rgba(255, 255, 255, 0.12)' },
          shadows: rec?.shadows || [],
          radius: rec?.radius || { mode: 'custom', tl: 18, tr: 18, br: 18, bl: 6 },
          backdropBlur: rec?.backdropBlur ?? 0,
          fontWeight: rec?.fontWeight ?? 500,
        };

  const borderRadius = resolveRadiusCssValue(surface.radius);
  const bgCss = resolveBackgroundCssValue(surface.background);
  const boxShadow =
    surface.shadows.length > 0
      ? surface.shadows
          .map((s) => `${s.x}px ${s.y}px ${s.blur}px ${s.spread}px ${s.color}`)
          .join(', ')
      : undefined;

  const style: Record<string, string | number | undefined> = {
    background: bgCss,
    color: surface.textColor,
    borderRadius,
    fontWeight: surface.fontWeight,
    boxShadow,
    border:
      surface.border.width > 0 && !surface.border.foilGradient
        ? `${surface.border.width}px solid ${surface.border.color}`
        : undefined,
    backdropFilter: surface.backdropBlur > 0 ? `blur(${surface.backdropBlur}px)` : undefined,
    WebkitBackdropFilter: surface.backdropBlur > 0 ? `blur(${surface.backdropBlur}px)` : undefined,
  };

  if (tokens.motion === 'gradient_drift') {
    style.backgroundSize = '220% 220%';
  }

  return {
    style,
    pattern: side === 'sent' ? tokens.pattern : 'none',
    patternAccent:
      surface.background.type === 'pattern_preset' ? surface.background.accentColor : surface.border.color,
    motion: side === 'sent' ? tokens.motion : 'none',
    foilBorderGradient: side === 'sent' ? surface.border.foilGradient : undefined,
    borderWidth: surface.border.width,
    borderRadius,
  };
}

// =========================================================================
// 8 Curated Active Themes (Seeded Idempotently by Slug)
// =========================================================================

export interface SeededThemeDefinition {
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
  tokens: ThemeTokens;
}

export const INITIAL_SEED_THEMES: SeededThemeDefinition[] = [
  {
    slug: 'savannah-gold',
    name: 'Savannah Gold',
    description: 'Warm East African amber gradient with crisp dark typography and soft golden glow.',
    status: 'active',
    tier: 'standard',
    priceKesSubunits: 5000,
    isFree: false,
    isFounderEdition: false,
    featured: true,
    sortOrder: 1,
    tokens: {
      version: 1,
      sent: {
        background: {
          type: 'linear',
          angle: 135,
          stops: [
            { color: '#FDE047', position: 0 },
            { color: '#F59E0B', position: 55 },
            { color: '#D97706', position: 100 },
          ],
        },
        textColor: '#1C1917',
        border: { width: 1, color: '#FEF08A' },
        shadows: [{ x: 0, y: 6, blur: 18, spread: -2, color: 'rgba(245, 158, 11, 0.36)' }],
        radius: { mode: 'preset', preset: 'soft' },
        backdropBlur: 0,
        fontWeight: 600,
      },
      stagePreview: {
        mode: 'dark',
        background: {
          type: 'linear',
          angle: 160,
          stops: [{ color: '#0F172A' }, { color: '#1E1B18' }],
        },
      },
      pattern: 'none',
      motion: 'none',
    },
  },
  {
    slug: 'maasai-shuka',
    name: 'Maasai Shuka',
    description: 'Iconic crimson woven shuka check pattern with bold high-contrast white lettering.',
    status: 'active',
    tier: 'premium',
    priceKesSubunits: 8000,
    isFree: false,
    isFounderEdition: false,
    featured: true,
    sortOrder: 2,
    tokens: {
      version: 1,
      sent: {
        background: {
          type: 'pattern_preset',
          baseColor: '#991B1B',
          accentColor: '#111827',
        },
        textColor: '#FFFFFF',
        border: { width: 1, color: '#EF4444' },
        shadows: [{ x: 0, y: 6, blur: 16, spread: 0, color: 'rgba(153, 27, 27, 0.38)' }],
        radius: { mode: 'preset', preset: 'soft' },
        backdropBlur: 0,
        fontWeight: 600,
      },
      stagePreview: {
        mode: 'dark',
        background: { type: 'solid', color: '#111827' },
      },
      pattern: 'shuka_check',
      motion: 'none',
    },
  },
  {
    slug: 'neon-nairobi',
    name: 'Neon Nairobi',
    description: 'Midnight skyline bubble framed by electric cyan neon border and rhythmic glow pulse.',
    status: 'active',
    tier: 'standard',
    priceKesSubunits: 6000,
    isFree: false,
    isFounderEdition: false,
    featured: false,
    sortOrder: 3,
    tokens: {
      version: 1,
      sent: {
        background: {
          type: 'linear',
          angle: 135,
          stops: [{ color: '#090D16' }, { color: '#0F172A' }],
        },
        textColor: '#ECFEFF',
        border: { width: 2, color: '#22D3EE' },
        shadows: [
          { x: 0, y: 0, blur: 16, spread: 1, color: 'rgba(34, 211, 238, 0.42)' },
          { x: 0, y: 4, blur: 12, spread: 0, color: 'rgba(8, 145, 178, 0.35)' },
        ],
        radius: { mode: 'preset', preset: 'soft' },
        backdropBlur: 0,
        fontWeight: 600,
      },
      stagePreview: {
        mode: 'dark',
        background: {
          type: 'linear',
          angle: 180,
          stops: [{ color: '#050814' }, { color: '#0B132B' }],
        },
      },
      pattern: 'none',
      motion: 'glow_pulse',
    },
  },
  {
    slug: 'kisumu-sunset',
    name: 'Kisumu Sunset',
    description: 'Lake Victoria dusk gradient drifting from burnt orange through magenta into deep violet.',
    status: 'active',
    tier: 'standard',
    priceKesSubunits: 6000,
    isFree: false,
    isFounderEdition: false,
    featured: true,
    sortOrder: 4,
    tokens: {
      version: 1,
      sent: {
        background: {
          type: 'linear',
          angle: 135,
          stops: [
            { color: '#C2410C', position: 0 },
            { color: '#BE185D', position: 50 },
            { color: '#6D28D9', position: 100 },
          ],
        },
        textColor: '#FFFFFF',
        border: { width: 1, color: 'rgba(255, 255, 255, 0.24)' },
        shadows: [{ x: 0, y: 8, blur: 20, spread: -3, color: 'rgba(190, 24, 93, 0.42)' }],
        radius: { mode: 'preset', preset: 'soft' },
        backdropBlur: 0,
        fontWeight: 600,
      },
      stagePreview: {
        mode: 'dark',
        background: {
          type: 'linear',
          angle: 180,
          stops: [{ color: '#1F122B' }, { color: '#0F172A' }],
        },
      },
      pattern: 'none',
      motion: 'gradient_drift',
    },
  },
  {
    slug: 'kitenge',
    name: 'Kitenge',
    description: 'Coastal teal weave trimmed in warm gold with authentic gold and tangerine corner motifs.',
    status: 'active',
    tier: 'premium',
    priceKesSubunits: 10000,
    isFree: false,
    isFounderEdition: false,
    featured: false,
    sortOrder: 5,
    tokens: {
      version: 1,
      sent: {
        background: { type: 'solid', color: '#0F766E' },
        textColor: '#FFFFFF',
        border: { width: 2, color: '#F59E0B' },
        shadows: [{ x: 0, y: 6, blur: 16, spread: -2, color: 'rgba(15, 118, 110, 0.40)' }],
        radius: { mode: 'preset', preset: 'soft' },
        backdropBlur: 0,
        fontWeight: 600,
      },
      stagePreview: {
        mode: 'dark',
        background: { type: 'solid', color: '#0B131E' },
      },
      pattern: 'kitenge_corners',
      motion: 'none',
    },
  },
  {
    slug: 'barafu',
    name: 'Barafu',
    description: 'Frosted glacial glass floating over an aurora blue-to-purple-to-pink stage.',
    status: 'active',
    tier: 'premium',
    priceKesSubunits: 7000,
    isFree: false,
    isFounderEdition: false,
    featured: false,
    sortOrder: 6,
    tokens: {
      version: 1,
      sent: {
        background: { type: 'solid', color: 'rgba(15, 23, 42, 0.48)' },
        textColor: '#FFFFFF',
        border: { width: 1, color: 'rgba(255, 255, 255, 0.34)' },
        shadows: [{ x: 0, y: 8, blur: 24, spread: 0, color: 'rgba(15, 23, 42, 0.35)' }],
        radius: { mode: 'preset', preset: 'soft' },
        backdropBlur: 10,
        fontWeight: 600,
      },
      stagePreview: {
        mode: 'dark',
        background: {
          type: 'linear',
          angle: 135,
          stops: [
            { color: '#1E3A8A', position: 0 },
            { color: '#6D28D9', position: 50 },
            { color: '#9D174D', position: 100 },
          ],
        },
      },
      pattern: 'none',
      motion: 'none',
    },
  },
  {
    slug: 'matatu-art',
    name: 'Matatu Art',
    description: 'Bold Nairobi nganya graphic style: bright yellow slab, 3px ink border, hard 4px drop shadow.',
    status: 'active',
    tier: 'premium',
    priceKesSubunits: 8000,
    isFree: false,
    isFounderEdition: false,
    featured: true,
    sortOrder: 7,
    tokens: {
      version: 1,
      sent: {
        background: { type: 'solid', color: '#FACC15' },
        textColor: '#000000',
        border: { width: 3, color: '#000000' },
        shadows: [{ x: 4, y: 4, blur: 0, spread: 0, color: '#000000' }],
        radius: { mode: 'preset', preset: 'brutalist' },
        backdropBlur: 0,
        fontWeight: 800,
      },
      received: {
        background: { type: 'solid', color: '#FFFFFF' },
        textColor: '#000000',
        border: { width: 2, color: '#000000' },
        shadows: [{ x: 3, y: 3, blur: 0, spread: 0, color: '#000000' }],
        radius: { mode: 'preset', preset: 'brutalist' },
        fontWeight: 700,
      },
      stagePreview: {
        mode: 'light',
        background: { type: 'solid', color: '#F1F5F9' },
      },
      pattern: 'none',
      motion: 'none',
    },
  },
  {
    slug: 'dhahabu',
    name: 'Dhahabu',
    description: 'Founder Edition obsidian bubble framed in shimmering 24K gold foil gradient.',
    status: 'active',
    tier: 'founder',
    priceKesSubunits: 15000,
    isFree: false,
    isFounderEdition: true,
    featured: true,
    sortOrder: 8,
    tokens: {
      version: 1,
      sent: {
        background: {
          type: 'linear',
          angle: 145,
          stops: [{ color: '#0C0A09' }, { color: '#1C1917' }],
        },
        textColor: '#FEF3C7',
        border: {
          width: 2,
          color: '#F59E0B',
          foilGradient: ['#FDE68A', '#F59E0B', '#B45309'],
        },
        shadows: [{ x: 0, y: 0, blur: 20, spread: 1, color: 'rgba(245, 158, 11, 0.36)' }],
        radius: { mode: 'preset', preset: 'soft' },
        backdropBlur: 0,
        fontWeight: 700,
      },
      stagePreview: {
        mode: 'dark',
        background: {
          type: 'linear',
          angle: 180,
          stops: [{ color: '#09090B' }, { color: '#18181B' }],
        },
      },
      pattern: 'none',
      motion: 'shimmer_sweep',
    },
  },
];
