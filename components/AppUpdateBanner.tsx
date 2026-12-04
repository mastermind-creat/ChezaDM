import React, { useEffect, useRef } from 'react';
import { Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';
import { useAppUpdate } from '../utils/appUpdater';

export const AppUpdateBanner: React.FC = () => {
  const { theme } = useApp();
  const { updateAvailable, isUpdating, bannerDismissed, applyUpdate, dismissBanner } =
    useAppUpdate();
  const bannerRef = useRef<HTMLDivElement>(null);

  // Publish the height we occupy so the toast stack can sit underneath instead of on top.
  // The two update banners are mutually exclusive, so they can share the variable.
  useEffect(() => {
    const el = bannerRef.current;
    if (!el) return;
    const root = document.documentElement;
    const sync = () => root.style.setProperty('--cheza-top-banner-h', `${el.offsetHeight + 8}px`);
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--cheza-top-banner-h');
    };
  }, [updateAvailable, bannerDismissed]);

  if (!updateAvailable || bannerDismissed) return null;

  const t = THEMES[theme];

  return (
    <div
      ref={bannerRef}
      role="status"
      aria-live="polite"
      className={`fixed top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[190] w-[calc(100%-1.5rem)] max-w-md ${t.card} border border-[var(--cheza-accent-line)] rounded-2xl px-3.5 py-3 shadow-2xl animate-toast-in flex items-center justify-between gap-3`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-[var(--cheza-accent-soft)] text-[var(--cheza-accent,#007BFF)] flex items-center justify-center shrink-0">
          <Sparkles className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <p className={`text-xs font-bold truncate ${t.text}`}>New update available</p>
          <p className={`text-[11px] truncate ${t.muted}`}>
            Refresh to load the latest deploy.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          disabled={isUpdating}
          onClick={() => applyUpdate()}
          className="min-h-[38px] px-3.5 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-60 whitespace-nowrap"
        >
          {isUpdating ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Updating...</span>
            </>
          ) : (
            <>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Update</span>
            </>
          )}
        </button>
        {!isUpdating && (
          <button
            type="button"
            onClick={dismissBanner}
            aria-label="Dismiss update notification"
            className={`min-w-[34px] min-h-[38px] rounded-xl flex items-center justify-center ${
              t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
            } ${t.muted}`}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
