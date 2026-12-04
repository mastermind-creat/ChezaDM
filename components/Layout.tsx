import React from 'react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';

interface LayoutProps {
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({ children }) => {
  const { theme } = useApp();
  const t = THEMES[theme];

  // The `dark` class, color-scheme and accent variables are owned by AppProvider so they are
  // applied before this subtree mounts (and keep working for portals such as modals and toasts).
  return (
    <div className={`h-full min-h-0 w-full min-w-0 flex flex-col ${t.bg} transition-colors duration-300 lg:p-4`}>
      <div
        className={`flex flex-col h-full min-h-0 w-full min-w-0 lg:max-w-7xl lg:mx-auto lg:rounded-3xl lg:border ${t.border} lg:shadow-xl relative overflow-hidden ${t.bg}`}
      >
        <div className="h-safe-top w-full shrink-0" />
        <main className="flex-1 min-h-0 min-w-0 overflow-hidden flex flex-col relative">{children}</main>
        <div className="h-safe-bottom w-full shrink-0" />
      </div>
    </div>
  );
};
