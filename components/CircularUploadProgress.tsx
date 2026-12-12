import React from 'react';
import { Check, X } from 'lucide-react';
import { THEMES } from '../constants';
import { ThemeType } from '../types';

interface CircularUploadProgressProps {
  percent: number;
  label?: string;
  sublabel?: string;
  variant?: 'inline' | 'overlay';
  theme?: ThemeType;
  onCancel?: () => void;
  cancelLabel?: string;
}

export const CircularUploadProgress: React.FC<CircularUploadProgressProps> = ({
  percent,
  label = 'Uploading...',
  sublabel,
  variant = 'inline',
  theme = 'dark',
  onCancel,
  cancelLabel = 'Cancel upload',
}) => {
  const t = THEMES[theme];
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const isComplete = clamped >= 100;

  if (variant === 'overlay') {
    const size = 88;
    const strokeWidth = 6;
    const radius = (size - strokeWidth) / 2;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference - (clamped / 100) * circumference;

    return (
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        aria-label={label}
        className="absolute inset-0 z-20 bg-black/70 backdrop-blur-md flex flex-col items-center justify-center p-4 text-center text-white select-none"
      >
        <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
          <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            className="-rotate-90"
            aria-hidden="true"
          >
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="rgba(255,255,255,0.18)"
              strokeWidth={strokeWidth}
            />
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={isComplete ? '#10B981' : 'var(--cheza-accent, #007BFF)'}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              className="transition-[stroke-dashoffset] duration-150 ease-out motion-reduce:transition-none"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            {isComplete ? (
              <Check className="w-6 h-6 text-emerald-400" strokeWidth={2.75} />
            ) : (
              <span className="text-base font-bold font-mono tabular-nums tracking-tight text-white">
                {clamped}%
              </span>
            )}
          </div>
        </div>

        <p className="mt-3 text-xs font-semibold text-white max-w-[220px] truncate">{label}</p>
        {sublabel && (
          <p className="mt-0.5 text-[11px] text-white/75 max-w-[220px] truncate font-mono tabular-nums">
            {sublabel}
          </p>
        )}

        {onCancel && !isComplete && (
          <button
            type="button"
            onClick={onCancel}
            className="mt-3 min-h-[36px] px-3.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            <span>Cancel</span>
          </button>
        )}
      </div>
    );
  }

  const size = 44;
  const strokeWidth = 3.5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      aria-label={label}
      className={`px-3 py-2.5 rounded-2xl ${t.surface} border ${t.border} flex items-center gap-3`}
    >
      <div
        className="relative flex items-center justify-center shrink-0"
        style={{ width: size, height: size }}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          aria-hidden="true"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            className="opacity-15"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={isComplete ? '#10B981' : 'var(--cheza-accent, #007BFF)'}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            className="transition-[stroke-dashoffset] duration-150 ease-out motion-reduce:transition-none"
          />
        </svg>
        <span className={`absolute text-[10px] font-bold font-mono tabular-nums ${t.text}`}>
          {isComplete ? <Check className="w-4 h-4 text-emerald-500" strokeWidth={2.75} /> : `${clamped}%`}
        </span>
      </div>

      <div className="flex-1 min-w-0">
        <p className={`text-xs font-semibold truncate ${t.text}`}>{label}</p>
        {sublabel && (
          <p className={`text-[11px] truncate ${t.muted}`}>{sublabel}</p>
        )}
      </div>

      {onCancel && !isComplete && (
        <button
          type="button"
          onClick={onCancel}
          aria-label={cancelLabel}
          className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 ${t.muted} shrink-0 transition-colors`}
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
