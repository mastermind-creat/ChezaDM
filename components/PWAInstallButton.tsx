import React, { useState } from 'react';
import { CheckCircle2, Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'compact' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    if (variant === 'card') {
      return (
        <div className="flex items-center gap-3 p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <div>
            <p className="text-sm font-bold">Installed as App</p>
            <p className="text-xs opacity-85">ChezaDM is running in standalone app mode.</p>
          </div>
        </div>
      );
    }
    return null;
  }

  const guideModal = showGuideModal && (
    <div
      className="fixed inset-0 z-[260] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={() => setShowGuideModal(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl border border-slate-200 dark:border-slate-800 animate-slide-up"
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[var(--cheza-accent-soft)] text-[var(--cheza-accent,#007BFF)] flex items-center justify-center">
              <Smartphone className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold">Install ChezaDM</h3>
          </div>
          <button
            type="button"
            onClick={() => setShowGuideModal(false)}
            aria-label="Close install instructions"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isIOS ? (
          <ol className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
            <li className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-lg bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                1
              </span>
              <span>
                Tap the <Share className="w-4 h-4 inline mx-1 text-[var(--cheza-accent,#007BFF)]" /> <strong>Share</strong> button in Safari&apos;s toolbar.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-lg bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <span>
                Scroll down and select <PlusSquare className="w-4 h-4 inline mx-1 text-[var(--cheza-accent,#007BFF)]" /> <strong>Add to Home Screen</strong>.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-lg bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                3
              </span>
              <span>
                Tap <strong>Add</strong> to launch ChezaDM full-screen like a native app.
              </span>
            </li>
          </ol>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Open your browser menu and choose <strong>Install ChezaDM</strong> or <strong>Add to Home Screen</strong> to launch ChezaDM in its own native window.
          </p>
        )}

        <button
          type="button"
          onClick={() => setShowGuideModal(false)}
          className="mt-5 w-full min-h-[44px] rounded-2xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-sm font-semibold transition-colors"
        >
          Got it
        </button>
      </div>
    </div>
  );

  if (variant === 'card') {
    if (isInstallable) {
      return (
        <button
          type="button"
          onClick={install}
          className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2 shadow-sm"
        >
          <Download className="w-4 h-4" />
          <span>Install ChezaDM App</span>
        </button>
      );
    }

    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuideModal(true)}
          className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-[var(--cheza-accent-soft)] hover:bg-[var(--cheza-accent-line)] text-[var(--cheza-accent,#007BFF)] border border-[var(--cheza-accent-line)] font-semibold text-sm transition-colors flex items-center justify-center gap-2"
        >
          <Smartphone className="w-4 h-4" />
          <span>{isIOS ? 'Install on iPhone / iPad' : 'How to Install App'}</span>
        </button>
        {guideModal}
      </>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        aria-label="Install ChezaDM app"
        className="min-h-[44px] px-3.5 py-2 flex items-center gap-2 rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white hover:brightness-110 text-xs font-semibold shadow-sm transition-colors"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuideModal(true)}
          aria-label="Install ChezaDM on iOS"
          className="min-h-[44px] px-3 py-2 flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>Install</span>
        </button>
        {guideModal}
      </>
    );
  }

  return null;
};
