import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  BarChart3,
  CreditCard,
  FileText,
  Flag,
  Landmark,
  LogOut,
  Menu,
  MessagesSquare,
  Palette,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import type { AdminMeResponse } from './adminApi';

export type AdminSectionId =
  | 'dashboard'
  | 'users'
  | 'rooms'
  | 'reports'
  | 'scam_shield'
  | 'scam_reports'
  | 'verifications'
  | 'chamas'
  | 'themes'
  | 'payments'
  | 'operations'
  | 'system'
  | 'team'
  | 'audit';

export const AdminShell: React.FC<{
  me: AdminMeResponse;
  activeSection: AdminSectionId;
  onSelectSection: (section: AdminSectionId) => void;
  onExitAdmin: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}> = ({ me, activeSection, onSelectSection, onExitAdmin, onLogout, children }) => {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const perms = new Set(me.permissions);
  const navItems: Array<{
    id: AdminSectionId;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
  }> = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <BarChart3 className="w-4 h-4" />,
      visible: perms.has('users:read'),
    },
    {
      id: 'users',
      label: 'Users',
      icon: <Users className="w-4 h-4" />,
      visible: perms.has('users:read'),
    },
    {
      id: 'rooms',
      label: 'Rooms',
      icon: <MessagesSquare className="w-4 h-4" />,
      visible: perms.has('rooms:manage'),
    },
    {
      id: 'reports',
      label: 'Reports',
      icon: <Flag className="w-4 h-4" />,
      visible: perms.has('reports:review'),
    },
    {
      id: 'scam_shield',
      label: 'Scam Shield',
      icon: <ShieldAlert className="w-4 h-4" />,
      visible: perms.has('scam:read'),
    },
    {
      id: 'scam_reports',
      label: 'Scam Reports',
      icon: <AlertTriangle className="w-4 h-4" />,
      visible: perms.has('scam:reports:review') || perms.has('alerts:publish'),
    },
    {
      id: 'verifications',
      label: 'Businesses',
      icon: <BadgeCheck className="w-4 h-4" />,
      visible: perms.has('verification:review') || perms.has('verification:revoke'),
    },
    {
      id: 'chamas',
      label: 'Chamas',
      icon: <Landmark className="w-4 h-4" />,
      visible: perms.has('chamas:read'),
    },
    {
      id: 'themes',
      label: 'Bubble Themes',
      icon: <Palette className="w-4 h-4" />,
      visible: perms.has('themes:read'),
    },
    {
      id: 'payments',
      label: 'Payments',
      icon: <CreditCard className="w-4 h-4" />,
      visible: perms.has('payments:read'),
    },
    {
      id: 'operations',
      label: 'Operations',
      icon: <Sliders className="w-4 h-4" />,
      visible:
        perms.has('announcements:send') || perms.has('flags:write') || perms.has('rooms:manage'),
    },
    {
      id: 'system',
      label: 'System Health',
      icon: <Server className="w-4 h-4" />,
      visible: perms.has('flags:write'),
    },
    {
      id: 'team',
      label: 'Admin Team',
      icon: <UserCog className="w-4 h-4" />,
      visible: perms.has('admins:manage'),
    },
    {
      id: 'audit',
      label: 'Audit Log',
      icon: <FileText className="w-4 h-4" />,
      visible: perms.has('audit:read'),
    },
  ];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0B111E] border-r border-slate-800/90 text-slate-100">
      <div className="flex items-center justify-between px-4 h-16 border-b border-slate-800/90">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-sky-600/20 border border-sky-500/40 flex items-center justify-center text-sky-400">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <p className="text-sm font-bold leading-tight">ChezaDM Admin</p>
            <p className="text-[10px] uppercase tracking-wider text-slate-400">{me.role.replace('_', ' ')}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav aria-label="Admin sections" className="flex-1 p-3 space-y-1 overflow-y-auto">
        {navItems
          .filter((item) => item.visible)
          .map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectSection(item.id);
                  setDrawerOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                  active
                    ? 'bg-sky-600/15 text-sky-300 border border-sky-500/30'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
      </nav>

      <div className="p-3 border-t border-slate-800/90 space-y-1.5">
        <button
          type="button"
          onClick={onExitAdmin}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        >
          <ArrowLeft className="w-4 h-4 text-slate-400" />
          <span>Return to ChezaDM Chat</span>
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-300 hover:bg-rose-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#080D18] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 h-full">{sidebarContent}</aside>

      {/* Tablet / Mobile Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-black/60 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <div className="w-64 h-full">{sidebarContent}</div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <header className="h-16 shrink-0 border-b border-slate-800/90 bg-[#0B111E]/90 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-xl border border-slate-800 text-slate-300 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs text-slate-400 truncate">
              Signed in as <strong className="text-slate-100">@{me.user.username || me.user.name}</strong>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
              2FA Protected
            </span>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
};
