import React, { useEffect } from 'react';
import { ArrowRight, Clock, MessageSquare, Radio, Users, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';
import { getDefaultAvatarUrl } from '../utils/avatar';
import { useBackHandler } from '../utils/backNavigation';
import { triggerHaptic } from '../utils/haptics';

const WELCOME_HIGHLIGHTS = [
  {
    icon: Users,
    title: 'Find anyone across ChezaDM',
    description: 'Search people by @username, send friend requests, and start private DMs.',
  },
  {
    icon: Radio,
    title: 'Join live rooms & group sessions',
    description: 'Drop into public live conversations, voice and video calls, or quick polls.',
  },
  {
    icon: Clock,
    title: 'Lightweight 48-hour chats',
    description: 'Conversations clear automatically after 48 hours, or extend any room in one tap.',
  },
];

export const WelcomeOverlay: React.FC = () => {
  const { currentUser, welcomeUser, dismissWelcome, requestHomeTab, theme, push } = useApp();
  const prefersReducedMotion = useReducedMotion();

  const isOpen = Boolean(currentUser && welcomeUser);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismissWelcome();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, dismissWelcome]);

  useBackHandler(isOpen, dismissWelcome);

  const t = THEMES[theme] || THEMES.dark;
  const firstName = welcomeUser
    ? welcomeUser.name.trim().split(/\s+/)[0] || welcomeUser.name
    : '';
  const avatarSrc = welcomeUser
    ? welcomeUser.avatarUrl ||
      getDefaultAvatarUrl(welcomeUser.username || welcomeUser.name || 'user')
    : '';

  const maybeActivatePushOnGesture = () => {
    if (
      push.isSupported &&
      push.serverConfigured &&
      push.permission === 'default' &&
      !push.isSubscribed
    ) {
      try {
        if (window.localStorage.getItem('chezadm:push-opted-out') === '1') return;
      } catch {
        // ignore
      }
      void push.enablePush();
    }
  };

  const handleStartChatting = () => {
    triggerHaptic('medium');
    maybeActivatePushOnGesture();
    dismissWelcome();
  };

  const handleBrowsePeople = () => {
    triggerHaptic('light');
    maybeActivatePushOnGesture();
    requestHomeTab('friends');
    dismissWelcome();
  };

  return (
    <AnimatePresence>
      {isOpen && welcomeUser && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.22 }}
          onClick={handleStartChatting}
          role="dialog"
          aria-modal="true"
          aria-labelledby="welcome-overlay-title"
          className="fixed inset-0 z-[245] bg-black/65 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-6 overflow-y-auto"
        >
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 28, scale: 0.96 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 20, scale: 0.97 }
            }
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className={`relative w-full sm:max-w-lg ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} shadow-2xl overflow-hidden`}
          >
            {/* Subtle ambient glow using the active ChezaDM accent */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-80 h-48 rounded-full blur-3xl opacity-25"
              style={{
                background:
                  'radial-gradient(circle, var(--cheza-accent, #007BFF), transparent 70%)',
              }}
            />

            {/* Top bar */}
            <div className="relative px-6 pt-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <motion.img
                  initial={prefersReducedMotion ? false : { scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ delay: 0.06, type: 'spring', stiffness: 360, damping: 24 }}
                  src={avatarSrc}
                  width={44}
                  height={44}
                  alt={welcomeUser.name}
                  className="w-11 h-11 rounded-2xl object-cover bg-slate-200 dark:bg-slate-800 shrink-0 ring-2 ring-[var(--cheza-accent-line)]"
                />
                <div className={`min-w-0 flex items-center gap-1.5 text-xs ${t.muted}`}>
                  <span
                    className="font-semibold"
                    style={{ color: 'var(--cheza-accent, #007BFF)' }}
                  >
                    Account ready
                  </span>
                  {welcomeUser.username && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono truncate">@{welcomeUser.username}</span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={handleStartChatting}
                aria-label="Close welcome message"
                className={`min-w-[44px] min-h-[44px] -mr-2 rounded-xl flex items-center justify-center ${
                  t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                } ${t.muted} transition-colors shrink-0`}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Expressive Welcome Text Reveal */}
            <div className="relative px-6 pt-5 pb-6">
              <motion.h2
                id="welcome-overlay-title"
                initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1, duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className={`text-3xl sm:text-[34px] font-extrabold tracking-tight leading-[1.12] [text-wrap:balance] ${t.text}`}
              >
                Karibu, {firstName}.
                <span
                  className="block mt-1 font-bold text-xl sm:text-2xl tracking-tight"
                  style={{ color: 'var(--cheza-accent, #007BFF)' }}
                >
                  Your space on ChezaDM is live.
                </span>
              </motion.h2>

              <motion.p
                initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.16, duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className={`mt-3 text-sm sm:text-[15px] leading-relaxed ${t.muted}`}
              >
                You’re signed in and ready to go. Connect with people across ChezaDM, launch private or live group rooms, and keep every thread fast and clutter-free.
              </motion.p>

              {/* Hairline-divided highlights (no cards-within-cards) */}
              <motion.div
                initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.22, duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className={`mt-6 border-t border-b ${
                  t.isDark ? 'border-slate-800/80 divide-slate-800/80' : 'border-slate-200/80 divide-slate-200/80'
                } divide-y`}
              >
                {WELCOME_HIGHLIGHTS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.title} className="py-3.5 flex items-start gap-3.5">
                      <div
                        className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                        style={{
                          backgroundColor: 'var(--cheza-accent-soft, rgba(0,123,255,0.12))',
                          color: 'var(--cheza-accent, #007BFF)',
                        }}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-semibold leading-snug ${t.text}`}>
                          {item.title}
                        </p>
                        <p className={`text-xs mt-0.5 leading-relaxed ${t.muted}`}>
                          {item.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </motion.div>

              {/* Thumb-zone actions */}
              <motion.div
                initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.28, duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className="mt-6 pb-[env(safe-area-inset-bottom)] flex flex-col sm:flex-row gap-2.5"
              >
                <button
                  type="button"
                  onClick={handleBrowsePeople}
                  className={`sm:flex-1 min-h-[46px] px-4 rounded-2xl border ${t.border} ${t.surface} ${t.text} text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap hover:brightness-95 active:scale-[0.99] transition-all`}
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span>Browse people</span>
                </button>
                <button
                  type="button"
                  onClick={handleStartChatting}
                  className="sm:flex-1 min-h-[46px] px-5 rounded-2xl text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap shadow-lg hover:brightness-110 active:scale-[0.99] transition-all"
                  style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                >
                  <MessageSquare className="w-4 h-4 shrink-0" />
                  <span>Start chatting</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </motion.div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
