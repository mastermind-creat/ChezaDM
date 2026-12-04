import React from 'react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';

interface LoadingScreenProps {
  message?: string;
  /**
   * `auto` (default) follows the resolved theme. Use `dark` while the sign-in screen is next,
   * because that screen is a fixed dark brand surface and a light splash in front of it
   * flashed twice on every cold start.
   */
  tone?: 'auto' | 'dark';
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  message = 'Loading',
  tone = 'auto',
}) => {
  const { theme } = useApp();
  const t = THEMES[theme];
  const isDark = tone === 'dark' || t.isDark;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={message}
      className={`fixed inset-0 z-[100] flex items-center justify-center p-8 ${
        isDark ? 'bg-[#0B111E]' : t.bg
      }`}
    >
      <div className="relative w-12 h-12 flex items-center justify-center">
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full blur-md opacity-30"
          style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
        />
        <span
          aria-hidden="true"
          className={`absolute inset-0 rounded-full border-[3px] ${
            isDark ? 'border-white/10' : 'border-slate-900/10'
          }`}
        />
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full border-[3px] border-transparent animate-spin"
          style={{
            borderTopColor: 'var(--cheza-accent, #007BFF)',
            borderRightColor: 'var(--cheza-accent, #007BFF)',
          }}
        />
      </div>
    </div>
  );
};
