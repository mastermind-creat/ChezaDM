import React from 'react';
import { Clock, Eye, EyeOff, X } from 'lucide-react';
import { THEMES } from '../../constants';
import { ThemeType } from '../../types';

interface ActiveModeChipsProps {
  theme: ThemeType;
  isViewOnceMode: boolean;
  ghostSeconds: 0 | 60 | 600 | 3600;
  isSpoilerMode: boolean;
  onClearViewOnce: () => void;
  onClearGhost: () => void;
  onClearSpoiler: () => void;
}

export const ActiveModeChips: React.FC<ActiveModeChipsProps> = ({
  theme,
  isViewOnceMode,
  ghostSeconds,
  isSpoilerMode,
  onClearViewOnce,
  onClearGhost,
  onClearSpoiler,
}) => {
  if (!isViewOnceMode && ghostSeconds === 0 && !isSpoilerMode) return null;

  const t = THEMES[theme];
  const ghostLabel = ghostSeconds === 60 ? '1m' : ghostSeconds === 600 ? '10m' : '1h';

  return (
    <div
      className="flex flex-wrap items-center gap-1.5 pb-2"
      role="status"
      aria-label="Active message modes"
    >
      {isViewOnceMode && (
        <button
          type="button"
          onClick={onClearViewOnce}
          aria-label="Turn off view-once mode"
          className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-full text-xs font-semibold bg-violet-500/15 text-violet-600 dark:text-violet-300 border border-violet-500/30 hover:bg-violet-500/25 transition-colors"
        >
          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          <span>1× View once</span>
          <X className="w-3 h-3 opacity-80" aria-hidden="true" />
        </button>
      )}

      {ghostSeconds > 0 && (
        <button
          type="button"
          onClick={onClearGhost}
          aria-label={`Turn off ${ghostLabel} disappearing timer`}
          className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 transition-colors"
        >
          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="tabular-nums">{ghostLabel}</span>
          <X className="w-3 h-3 opacity-80" aria-hidden="true" />
        </button>
      )}

      {isSpoilerMode && (
        <button
          type="button"
          onClick={onClearSpoiler}
          aria-label="Turn off spoiler preview cloak"
          className={`inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-full text-xs font-semibold ${t.surface} ${t.text} border ${t.border} hover:opacity-80 transition-opacity`}
        >
          <EyeOff className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
          <span>Spoiler</span>
          <X className="w-3 h-3 opacity-70" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
