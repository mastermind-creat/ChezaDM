import React from 'react';
import {
  resolveStageBackgroundCssValue,
  themeTokensToBubblePresentation,
  type ThemePattern,
  type ThemeTokens,
} from '../shared/themes';

export function PatternOverlay({
  pattern,
  accentColor = '#F59E0B',
}: {
  pattern: ThemePattern;
  accentColor?: string;
}) {
  if (pattern === 'none') return null;

  if (pattern === 'shuka_check') {
    return (
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full opacity-25"
        preserveAspectRatio="none"
      >
        <defs>
          <pattern id="cheza-shuka-pat" width="20" height="20" patternUnits="userSpaceOnUse">
            <rect width="20" height="20" fill="transparent" />
            <rect x="0" y="0" width="20" height="4" fill={accentColor} />
            <rect x="0" y="0" width="4" height="20" fill={accentColor} />
            <rect x="10" y="0" width="2" height="20" fill="#FFFFFF" fillOpacity="0.45" />
            <rect x="0" y="10" width="20" height="2" fill="#FFFFFF" fillOpacity="0.45" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#cheza-shuka-pat)" />
      </svg>
    );
  }

  if (pattern === 'kitenge_corners') {
    return (
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full opacity-85"
        viewBox="0 0 240 100"
        preserveAspectRatio="none"
      >
        <circle cx="0" cy="0" r="24" fill="none" stroke="#F59E0B" strokeWidth="4" />
        <circle cx="0" cy="0" r="14" fill="none" stroke="#FB923C" strokeWidth="3" />
        <circle cx="240" cy="100" r="26" fill="none" stroke="#F59E0B" strokeWidth="4" />
        <circle cx="240" cy="100" r="15" fill="none" stroke="#EA580C" strokeWidth="3" />
      </svg>
    );
  }

  if (pattern === 'stripes') {
    return (
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 w-full h-full opacity-20">
        <defs>
          <pattern
            id="cheza-stripe-pat"
            width="12"
            height="12"
            patternTransform="rotate(45)"
            patternUnits="userSpaceOnUse"
          >
            <rect width="5" height="12" fill={accentColor} />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#cheza-stripe-pat)" />
      </svg>
    );
  }

  if (pattern === 'dots') {
    return (
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 w-full h-full opacity-25">
        <defs>
          <pattern id="cheza-dots-pat" width="14" height="14" patternUnits="userSpaceOnUse">
            <circle cx="4" cy="4" r="1.8" fill={accentColor} />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#cheza-dots-pat)" />
      </svg>
    );
  }

  return null;
}

export const TokenStyledBubble: React.FC<{
  tokens: ThemeTokens;
  side: 'sent' | 'received';
  className?: string;
  children: React.ReactNode;
}> = ({ tokens, side, className = '', children }) => {
  const pres = themeTokensToBubblePresentation(tokens, side);
  const motionClass =
    pres.motion === 'glow_pulse'
      ? 'cheza-theme-motion-glow_pulse'
      : pres.motion === 'gradient_drift'
        ? 'cheza-theme-motion-gradient_drift'
        : '';
  const hasShimmer = pres.motion === 'shimmer_sweep';
  const hasFoil = Boolean(pres.foilBorderGradient && pres.foilBorderGradient.length >= 2 && pres.borderWidth > 0);

  const innerBubble = (
    <div
      style={pres.style as React.CSSProperties}
      className={`relative overflow-hidden ${motionClass} ${className}`}
    >
      <PatternOverlay pattern={pres.pattern} accentColor={pres.patternAccent} />
      {hasShimmer && <span aria-hidden="true" className="cheza-bubble-sheen" />}
      <div className="relative z-[1]">{children}</div>
    </div>
  );

  if (!hasFoil || !pres.foilBorderGradient) {
    return innerBubble;
  }

  const foilCss = `linear-gradient(135deg, ${pres.foilBorderGradient.join(', ')})`;
  return (
    <div
      style={{
        background: foilCss,
        padding: `${pres.borderWidth}px`,
        borderRadius: pres.borderRadius,
        boxShadow: pres.style.boxShadow ? String(pres.style.boxShadow) : undefined,
      }}
      className={`relative ${motionClass}`}
    >
      <div
        style={{
          ...pres.style,
          border: undefined,
          boxShadow: undefined,
          borderRadius: `calc(${pres.borderRadius} - ${pres.borderWidth}px)`,
        } as React.CSSProperties}
        className={`relative overflow-hidden ${className}`}
      >
        <PatternOverlay pattern={pres.pattern} accentColor={pres.patternAccent} />
        {hasShimmer && <span aria-hidden="true" className="cheza-bubble-sheen" />}
        <div className="relative z-[1]">{children}</div>
      </div>
    </div>
  );
};

export const ThemePhoneLivePreview: React.FC<{
  tokens: ThemeTokens;
  stageModeOverride?: 'dark' | 'light';
  themeName?: string;
}> = ({ tokens, stageModeOverride, themeName }) => {
  const mode = stageModeOverride || tokens.stagePreview.mode;
  const stageBg =
    stageModeOverride === 'light'
      ? '#F1F5F9'
      : stageModeOverride === 'dark'
        ? '#0B111E'
        : resolveStageBackgroundCssValue(tokens.stagePreview.background);
  const headerCls =
    mode === 'light'
      ? 'bg-white/90 text-slate-900 border-slate-200'
      : 'bg-slate-900/90 text-slate-100 border-slate-800';
  const metaColor = mode === 'light' ? 'text-slate-500' : 'text-slate-400';

  return (
    <div className="w-full max-w-[340px] mx-auto rounded-[28px] border-4 border-slate-800 bg-slate-950 overflow-hidden shadow-2xl">
      <div className={`px-4 py-2.5 border-b flex items-center justify-between text-xs ${headerCls}`}>
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-full bg-sky-500/20 border border-sky-500/40 flex items-center justify-center text-[10px] font-bold text-sky-400">
            AK
          </div>
          <div>
            <p className="font-semibold leading-tight">Amani Kamau</p>
            <p className={`text-[10px] ${metaColor}`}>Online · {themeName || 'Preview'}</p>
          </div>
        </div>
        <span className="text-[10px] font-mono opacity-60">{mode.toUpperCase()}</span>
      </div>

      <div style={{ background: stageBg }} className="p-3.5 space-y-3 min-h-[250px] flex flex-col justify-end">
        <div className="flex justify-start">
          <TokenStyledBubble
            tokens={
              stageModeOverride
                ? { ...tokens, stagePreview: { ...tokens.stagePreview, mode: stageModeOverride } }
                : tokens
            }
            side="received"
            className="px-3.5 py-2.5 max-w-[82%] text-xs leading-relaxed"
          >
            <p>Habari! Ready for the Nairobi meetup tonight?</p>
            <p className="text-[9px] opacity-65 mt-1 text-right">19:41</p>
          </TokenStyledBubble>
        </div>

        <div className="flex justify-end">
          <TokenStyledBubble
            tokens={tokens}
            side="sent"
            className="px-3.5 py-2.5 max-w-[82%] text-xs leading-relaxed"
          >
            <p>Sawa kabisa! Pull up at 8pm — looking sharp in the new theme.</p>
            <p className="text-[9px] opacity-75 mt-1 text-right">19:42 ✓✓</p>
          </TokenStyledBubble>
        </div>

        <div className="flex justify-end">
          <TokenStyledBubble
            tokens={tokens}
            side="sent"
            className="px-3.5 py-2 max-w-[75%] text-xs leading-relaxed"
          >
            <p>Tuko pamoja 🔥</p>
          </TokenStyledBubble>
        </div>
      </div>
    </div>
  );
};
