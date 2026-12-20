import React, { useEffect, useRef } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';
import { useAppUpdate } from '../utils/appUpdater';

/**
 * Nudges a stale Android wrapper to the newest APK published on GitHub.
 *
 * Only renders inside the wrapper: the web app knows its shell version from the
 * `?shell=` start-URL marker, so a Chrome tab or an installed PWA never sees it.
 */
export const AndroidAppUpdateBanner: React.FC = () => {
  const { theme } = useApp();
  const {
    apkUpdateAvailable,
    apkUpdateDismissed,
    androidRelease,
    updateAvailable,
    dismissApkUpdateBanner,
  } = useAppUpdate();
  const bannerRef = useRef<HTMLDivElement>(null);

  // Shares --cheza-top-banner-h with the web update banner: only one is ever visible.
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
  }, [apkUpdateAvailable, apkUpdateDismissed, updateAvailable, androidRelease]);

  // A pending web deploy takes priority: reloading first re-runs this check on
  // the fresh bundle, and two stacked toasts would overlap.
  if (!apkUpdateAvailable || apkUpdateDismissed || updateAvailable || !androidRelease) {
    return null;
  }

  const t = THEMES[theme];

  return (
    <div
      ref={bannerRef}
      role="status"
      aria-live="polite"
      className={`fixed top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[191] w-[calc(100%-1.5rem)] max-w-md ${t.card} border border-[#00E676]/45 rounded-2xl px-3.5 py-3 shadow-2xl animate-toast-in flex items-center justify-between gap-3`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-[#00E676]/15 text-[#00E676] flex items-center justify-center shrink-0">
          <Smartphone className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <p className={`text-xs font-bold truncate ${t.text}`}>App update available</p>
          <p className={`text-[11px] truncate ${t.muted}`}>
            ChezaDM {androidRelease.versionName}
            {androidRelease.fileSize ? ` (${(androidRelease.fileSize / (1024 * 1024)).toFixed(1)} MB)` : ''} is ready to install.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <a
          href={androidRelease.apkUrl}
          download={`ChezaDM-v${androidRelease.versionName}.apk`}
          onClick={dismissApkUpdateBanner}
          className="min-h-[38px] px-3.5 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Download</span>
        </a>
        <button
          type="button"
          onClick={dismissApkUpdateBanner}
          aria-label="Dismiss app update notification"
          className={`min-w-[34px] min-h-[38px] rounded-xl flex items-center justify-center ${
            t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
          } ${t.muted}`}
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
