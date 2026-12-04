import React from 'react';
import { Loader2, MessageSquare } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';

interface LoadingScreenProps {
  message: string;
  /**
   * `auto` (default) follows the resolved theme. Use `dark` while the sign-in screen is next,
   * because that screen is a fixed dark brand surface and a light splash in front of it
   * flashed twice on every cold start.
   */
  tone?: 'auto' | 'dark';
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({ message, tone = 'auto' }) => {
  const { theme } = useApp();
  const t = THEMES[theme];
  const isDark = tone === 'dark' || t.isDark;

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center p-8 ${
        isDark ? 'bg-[#0B111E] text-slate-100' : `${t.bg} ${t.text}`
      }`}
    >
      <div className="flex flex-col items-center max-w-xs text-center">
        <div className="w-16 h-16 bg-[var(--cheza-accent,#007BFF)] rounded-2xl flex items-center justify-center mb-6 shadow-xl">
          <MessageSquare className="w-8 h-8 text-white" />
        </div>
        <h2 className="text-xl font-bold mb-2 tracking-tight">{message}</h2>
        <div className={`flex items-center gap-2 text-xs ${isDark ? 'text-slate-400' : t.muted}`}>
          <Loader2 className="w-4 h-4 animate-spin text-[var(--cheza-accent,#007BFF)]" />
          <span>Connecting to ChezaDM...</span>
        </div>
      </div>
    </div>
  );
};
