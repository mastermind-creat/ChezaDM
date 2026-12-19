import React, { useEffect, useState } from 'react';
import { AlertTriangle, Megaphone, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';

interface LayoutProps {
  children: React.ReactNode;
}

interface ActiveBanner {
  id: string;
  title: string;
  body: string;
  severity: 'info' | 'warning' | 'critical';
  linkUrl?: string;
}

export const Layout: React.FC<LayoutProps> = ({ children }) => {
  const { theme, authToken, currentUser } = useApp();
  const t = THEMES[theme];
  const [announcements, setAnnouncements] = useState<ActiveBanner[]>([]);
  const [maintenance, setMaintenance] = useState<{ active: boolean; readOnly: boolean; message: string } | null>(null);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const headers: Record<string, string> = {};
        if (authToken) headers.Authorization = `Bearer ${authToken}`;
        const res = await fetch('/api/announcements/active', {
          credentials: 'include',
          headers,
        });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          announcements?: ActiveBanner[];
          maintenance?: { active: boolean; readOnly: boolean; message: string };
        };
        if (Array.isArray(data.announcements)) setAnnouncements(data.announcements);
        if (data.maintenance) setMaintenance(data.maintenance);
      } catch {
        // ignore offline errors
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 120_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [authToken, currentUser?.id]);

  const topBanner = announcements.find((a) => !dismissedIds.includes(a.id));

  // The `dark` class, color-scheme and accent variables are owned by AppProvider so they are
  // applied before this subtree mounts (and keep working for portals such as modals and toasts).
  return (
    <div className={`h-full min-h-0 w-full min-w-0 flex flex-col ${t.bg} transition-colors duration-300 lg:p-4`}>
      <div
        className={`flex flex-col h-full min-h-0 w-full min-w-0 lg:max-w-7xl lg:mx-auto lg:rounded-3xl lg:border ${t.border} lg:shadow-xl relative overflow-hidden ${t.bg}`}
      >
        <div className="h-safe-top w-full shrink-0" />
        {maintenance?.active && (
          <div
            role="status"
            className="px-4 py-2 bg-amber-600/95 text-white text-xs font-medium flex items-center justify-center gap-2 shrink-0"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {maintenance.message} {maintenance.readOnly ? '(Read-only mode)' : ''}
            </span>
          </div>
        )}
        {topBanner && (
          <div
            role="region"
            aria-label="Announcement"
            className={`px-4 py-2 text-xs flex items-center justify-between gap-3 shrink-0 border-b ${t.border} ${
              topBanner.severity === 'critical'
                ? 'bg-rose-600 text-white'
                : topBanner.severity === 'warning'
                  ? 'bg-amber-500/15 text-amber-300'
                  : 'bg-sky-600/15 text-sky-300'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Megaphone className="w-3.5 h-3.5 shrink-0" />
              <span className="font-semibold shrink-0">{topBanner.title}:</span>
              <span className="truncate">{topBanner.body}</span>
            </div>
            <button
              type="button"
              onClick={() => setDismissedIds((prev) => [...prev, topBanner.id])}
              aria-label="Dismiss announcement"
              className="p-1 rounded hover:bg-black/10 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <main className="flex-1 min-h-0 min-w-0 overflow-hidden flex flex-col relative">{children}</main>
        <div className="h-safe-bottom w-full shrink-0" />
      </div>
    </div>
  );
};
