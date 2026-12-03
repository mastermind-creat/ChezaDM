import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Users, Lock } from 'lucide-react';
import { THEMES } from '../constants';
import { ThemeType } from '../types';

const WINDOW_48H_MS = 48 * 60 * 60 * 1000;

export function getExpiryStatus(expiresAt?: number, now = Date.now()) {
  if (!expiresAt || !Number.isFinite(expiresAt)) {
    return {
      remainingMs: WINDOW_48H_MS,
      fraction: 1,
      tone: 'normal' as const,
      stroke: 'var(--cheza-accent, #007BFF)',
      label: '48h active',
    };
  }
  const remainingMs = Math.max(0, expiresAt - now);
  const fraction = Math.max(0.04, Math.min(1, remainingMs / WINDOW_48H_MS));
  const hours = remainingMs / (60 * 60 * 1000);

  let tone: 'normal' | 'warning' | 'critical' = 'normal';
  let stroke = 'var(--cheza-accent, #007BFF)';
  if (hours <= 4) {
    tone = 'critical';
    stroke = '#F43F5E';
  } else if (hours <= 12) {
    tone = 'warning';
    stroke = '#F59E0B';
  }

  let label = 'Expiring';
  if (remainingMs <= 0) {
    label = 'Expired';
  } else if (hours >= 1) {
    label = `${Math.ceil(hours)}h left`;
  } else {
    const mins = Math.max(1, Math.ceil(remainingMs / 60000));
    label = `${mins}m left`;
  }

  return { remainingMs, fraction, tone, stroke, label };
}

interface AvatarWithRingsProps {
  name: string;
  avatarUrl?: string;
  size?: 'sm' | 'md' | 'lg';
  theme: ThemeType;
  isDirect?: boolean;
  isGroup?: boolean;
  isOnline?: boolean;
  isBroadcast?: boolean;
  expiresAt?: number;
  showExpiryRing?: boolean;
  layoutId?: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  ariaLabel?: string;
}

const SIZE_MAP = {
  sm: { box: 40, img: 34, radius: 18, stroke: 2, dot: 'w-2.5 h-2.5 right-0 bottom-0' },
  md: { box: 52, img: 44, radius: 24, stroke: 2.25, dot: 'w-3 h-3 right-0.5 bottom-0.5' },
  lg: { box: 60, img: 52, radius: 28, stroke: 2.5, dot: 'w-3.5 h-3.5 right-0.5 bottom-0.5' },
};

export const AvatarWithRings: React.FC<AvatarWithRingsProps> = ({
  name,
  avatarUrl,
  size = 'md',
  theme,
  isDirect = false,
  isGroup = false,
  isOnline = false,
  isBroadcast = false,
  expiresAt,
  showExpiryRing = true,
  layoutId,
  onClick,
  ariaLabel,
}) => {
  const t = THEMES[theme] || THEMES.dark;
  const dims = SIZE_MAP[size];
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const expiry = getExpiryStatus(expiresAt);
  const circumference = 2 * Math.PI * dims.radius;
  const dashOffset = circumference * (1 - expiry.fraction);

  const initials = (name || '?').trim().charAt(0).toUpperCase() || '?';
  const showImage = Boolean(avatarUrl && !imgFailed);

  const core = (
    <motion.div
      layoutId={layoutId}
      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
      className="relative flex items-center justify-center shrink-0 select-none"
      style={{ width: dims.box, height: dims.box }}
    >
      {/* Pulsing Instagram-Stories-style red gradient ring for Live rooms */}
      {isBroadcast && (
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full animate-pulse"
          style={{
            background: 'conic-gradient(from 0deg, #F43F5E, #FB7185, #F97316, #EF4444, #F43F5E)',
            padding: '2px',
            WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px))',
            mask: 'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px))',
          }}
        />
      )}

      {/* Thin 48h draining SVG expiry arc around non-broadcast avatars */}
      {!isBroadcast && showExpiryRing && (
        <svg
          aria-hidden="true"
          width={dims.box}
          height={dims.box}
          viewBox={`0 0 ${dims.box} ${dims.box}`}
          className="absolute inset-0 -rotate-90 pointer-events-none"
        >
          <circle
            cx={dims.box / 2}
            cy={dims.box / 2}
            r={dims.radius}
            fill="none"
            stroke={t.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)'}
            strokeWidth={dims.stroke}
          />
          <circle
            cx={dims.box / 2}
            cy={dims.box / 2}
            r={dims.radius}
            fill="none"
            stroke={expiry.stroke}
            strokeWidth={dims.stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 0.35s ease, stroke 0.25s ease' }}
          />
        </svg>
      )}

      {/* Inner Avatar Circle */}
      <div
        className={`relative rounded-full overflow-hidden flex items-center justify-center font-bold border ${
          isDirect
            ? `${t.card} ${t.text}`
            : isGroup
              ? t.isDark
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/20'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : t.isDark
                ? 'bg-sky-500/15 text-sky-300 border-sky-500/20'
                : 'bg-sky-50 text-sky-700 border-sky-200'
        } ${t.border}`}
        style={{ width: dims.img, height: dims.img }}
      >
        {showImage ? (
          <img
            src={avatarUrl}
            alt={name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : isDirect ? (
          <span className={size === 'lg' ? 'text-lg' : size === 'sm' ? 'text-xs' : 'text-sm'}>
            {initials}
          </span>
        ) : isGroup ? (
          <Users size={size === 'sm' ? 16 : 18} />
        ) : (
          <Lock size={size === 'sm' ? 15 : 17} />
        )}
      </div>

      {/* Cleaner status dot: green ONLY when online, none when offline */}
      {isOnline && (
        <span
          aria-label="Online"
          className={`absolute ${dims.dot} rounded-full bg-emerald-500 ring-2 ${
            theme === 'amoled'
              ? 'ring-black'
              : t.isDark
                ? 'ring-[#0F172A]'
                : 'ring-white'
          }`}
        />
      )}
    </motion.div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick(e);
        }}
        aria-label={ariaLabel || `${name} timer and quick options`}
        className="relative shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cheza-accent)] active:scale-95 transition-transform"
      >
        {core}
      </button>
    );
  }

  return core;
};
