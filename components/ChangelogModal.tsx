import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Sparkles, Check, Wrench, PlusCircle, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';
import { useAppUpdate } from '../utils/appUpdater';
import { useBackHandler } from '../utils/backNavigation';
import { triggerHaptic } from '../utils/haptics';
import type { ChangelogCategory } from '../changelog';

function categoryBadge(category: ChangelogCategory, isDark: boolean) {
  if (category === 'New') {
    return {
      icon: PlusCircle,
      className: isDark ? 'text-emerald-400' : 'text-emerald-600',
    };
  }
  if (category === 'Fixed') {
    return {
      icon: Wrench,
      className: isDark ? 'text-amber-400' : 'text-amber-600',
    };
  }
  return {
    icon: Sparkles,
    className: isDark ? 'text-sky-400' : 'text-sky-600',
  };
}

export const ChangelogModal: React.FC = () => {
  const { currentUser, isRestoringSession, welcomeUser, theme, markChangelogSeenOnServer } = useApp();
  const {
    changelogOpen,
    changelogEntries,
    changelogAllEntries,
    evaluatePostUpdateChangelog,
    markChangelogSeen,
  } = useAppUpdate();
  const prefersReducedMotion = useReducedMotion();
  const [showEarlier, setShowEarlier] = useState(false);

  const handleDismiss = () => {
    triggerHaptic('light');
    markChangelogSeen({
      userId: currentUser?.id,
      onPersistSeenId: markChangelogSeenOnServer,
    });
  };

  // Evaluate only after auth/session settles and only open when newer changelog entries exist.
  useEffect(() => {
    if (isRestoringSession || welcomeUser || !currentUser) return;
    evaluatePostUpdateChangelog({
      userId: currentUser.id,
      serverSeenId: currentUser.seenChangelogId,
      onPersistSeenId: markChangelogSeenOnServer,
    });
  }, [
    isRestoringSession,
    welcomeUser,
    currentUser?.id,
    currentUser?.seenChangelogId,
    markChangelogSeenOnServer,
    evaluatePostUpdateChangelog,
  ]);

  useEffect(() => {
    if (!changelogOpen) {
      setShowEarlier(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        markChangelogSeen({
          userId: currentUser?.id,
          onPersistSeenId: markChangelogSeenOnServer,
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [changelogOpen, currentUser?.id, markChangelogSeenOnServer, markChangelogSeen]);

  useBackHandler(changelogOpen && Boolean(currentUser) && !welcomeUser, () => {
    markChangelogSeen({
      userId: currentUser?.id,
      onPersistSeenId: markChangelogSeenOnServer,
    });
  });

  if (!currentUser || welcomeUser) return null;

  const t = THEMES[theme] || THEMES.dark;
  const displayedIds = new Set(changelogEntries.map((entry) => entry.id));
  const earlierEntries = changelogAllEntries.filter((entry) => !displayedIds.has(entry.id));

  return (
    <AnimatePresence>
      {changelogOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.18 }}
          onClick={handleDismiss}
          role="dialog"
          aria-modal="true"
          aria-labelledby="changelog-dialog-title"
          className="fixed inset-0 z-[240] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
        >
          <motion.div
            initial={prefersReducedMotion ? { opacity: 0 } : { y: 40, opacity: 0, scale: 0.97 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { y: 40, opacity: 0, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-lg ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} shadow-2xl overflow-hidden flex flex-col max-h-[86dvh]`}
          >
            {/* Header */}
            <div className={`px-5 pt-4 pb-3.5 border-b ${t.border} flex items-center justify-between gap-3 shrink-0`}>
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-[var(--cheza-accent-soft,rgba(0,123,255,0.12))] text-[var(--cheza-accent,#007BFF)] flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 id="changelog-dialog-title" className={`text-base font-bold truncate ${t.text}`}>
                    What's new in ChezaDM
                  </h2>
                  <p className={`text-xs truncate tabular-nums ${t.muted}`}>
                    {changelogEntries.length === 1
                      ? `Update ${changelogEntries[0].version} · ${changelogEntries[0].date}`
                      : `${changelogEntries.length} updates installed · Up to ${changelogEntries[0]?.version}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDismiss}
                aria-label="Close what's new"
                className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center ${
                  t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                } ${t.muted} shrink-0`}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Changelog Content */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
              {changelogEntries.map((entry, entryIdx) => (
                <section key={entry.id} className="space-y-3">
                  <div className="space-y-1">
                    <div className={`flex items-center gap-2 text-xs tabular-nums ${t.muted}`}>
                      <span className="font-bold text-[var(--cheza-accent,#007BFF)]">
                        v{entry.version}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{entry.date}</span>
                      {entryIdx === 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-emerald-500">Latest</span>
                        </>
                      )}
                    </div>
                    <h3 className={`text-sm font-bold ${t.text}`}>{entry.title}</h3>
                    {entry.summary && (
                      <p className={`text-xs leading-relaxed ${t.muted}`}>{entry.summary}</p>
                    )}
                  </div>

                  <div className={`rounded-2xl border ${t.border} ${t.surface} divide-y ${t.isDark ? 'divide-slate-800/70' : 'divide-slate-200/70'}`}>
                    {entry.highlights.map((item, idx) => {
                      const badge = categoryBadge(item.category, t.isDark);
                      const Icon = badge.icon;
                      return (
                        <div key={`${entry.id}-${idx}`} className="p-3.5 flex items-start gap-3">
                          <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${badge.className}`} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-1.5 flex-wrap">
                              <span className={`text-[11px] font-bold uppercase tracking-wide ${badge.className}`}>
                                {item.category}
                              </span>
                              <span aria-hidden="true" className={`text-xs ${t.muted}`}>·</span>
                              <span className={`text-xs font-bold ${t.text}`}>{item.title}</span>
                            </div>
                            <p className={`text-xs mt-1 leading-relaxed ${t.muted}`}>
                              {item.description}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}

              {earlierEntries.length > 0 && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setShowEarlier((prev) => !prev);
                    }}
                    className={`w-full min-h-[40px] px-3 rounded-xl border ${t.border} ${t.surface} ${t.text} text-xs font-semibold flex items-center justify-between transition-colors hover:opacity-90`}
                  >
                    <span>
                      {showEarlier
                        ? 'Hide earlier updates'
                        : `View earlier updates (${earlierEntries.length})`}
                    </span>
                    {showEarlier ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>

                  {showEarlier && (
                    <div className="mt-4 space-y-4">
                      {earlierEntries.map((entry) => (
                        <section key={entry.id} className="space-y-2.5 opacity-90">
                          <div>
                            <div className={`flex items-center gap-2 text-xs tabular-nums ${t.muted}`}>
                              <span className="font-bold">v{entry.version}</span>
                              <span aria-hidden="true">·</span>
                              <span>{entry.date}</span>
                            </div>
                            <h3 className={`text-sm font-bold mt-0.5 ${t.text}`}>{entry.title}</h3>
                          </div>
                          <div className={`rounded-2xl border ${t.border} ${t.surface} divide-y ${t.isDark ? 'divide-slate-800/70' : 'divide-slate-200/70'}`}>
                            {entry.highlights.map((item, idx) => {
                              const badge = categoryBadge(item.category, t.isDark);
                              const Icon = badge.icon;
                              return (
                                <div key={`${entry.id}-prev-${idx}`} className="p-3 flex items-start gap-2.5">
                                  <Icon className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${badge.className}`} />
                                  <div className="min-w-0 flex-1">
                                    <p className={`text-xs font-bold ${t.text}`}>{item.title}</p>
                                    <p className={`text-xs mt-0.5 leading-relaxed ${t.muted}`}>
                                      {item.description}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className={`px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t ${t.border} ${t.card} shrink-0`}>
              <button
                type="button"
                onClick={handleDismiss}
                className="w-full min-h-[44px] rounded-2xl text-white text-sm font-semibold flex items-center justify-center gap-2 transition-opacity hover:opacity-95 active:scale-[0.99]"
                style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
              >
                <Check className="w-4 h-4" />
                <span>Got it</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
