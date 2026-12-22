import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { AdminApiError, adminFetch, type AdminMeResponse } from './adminApi';
import { AdminAuditPage } from './AdminAuditPage';
import { AdminChamasPage } from './AdminChamasPage';
import { AdminDashboardPage } from './AdminDashboardPage';
import { AdminOperationsPage } from './AdminOperationsPage';
import { AdminPaymentsPage } from './AdminPaymentsPage';
import { AdminReportsPage } from './AdminReportsPage';
import { AdminRoomsPage } from './AdminRoomsPage';
import { AdminScamReportsPage } from './AdminScamReportsPage';
import { AdminScamShieldPage } from './AdminScamShieldPage';
import { AdminShell, type AdminSectionId } from './AdminShell';
import { AdminSystemPage } from './AdminSystemPage';
import { AdminTeamPage } from './AdminTeamPage';
import { AdminThemesPage } from './AdminThemesPage';
import { AdminUsersPage } from './AdminUsersPage';
import { AdminVerificationsPage } from './AdminVerificationsPage';
import { AdminToastList, ErrorState, ReauthModal, type AdminToastItem } from './ui';

const AdminApp: React.FC<{ onExitAdmin: () => void }> = ({ onExitAdmin }) => {
  const { logout } = useApp();
  const [me, setMe] = useState<AdminMeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadErrorStatus, setLoadErrorStatus] = useState<number | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [activeSection, setActiveSection] = useState<AdminSectionId>('dashboard');
  const [toasts, setToasts] = useState<AdminToastItem[]>([]);

  // Password re-entry gate state
  const [reauthOpen, setReauthOpen] = useState(false);
  const reauthResolverRef = useRef<((confirmed: boolean) => void) | null>(null);

  const pushToast = useCallback(
    (t: { kind: 'success' | 'error' | 'info'; title: string; body?: string }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, ...t }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4500);
    },
    []
  );

  const loadMe = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setLoadErrorStatus(null);
    try {
      const data = await adminFetch<AdminMeResponse>('/api/admin/me');
      setMe(data);
      const perms = new Set(data.permissions);
      if (perms.has('users:read')) {
        setActiveSection('dashboard');
      } else if (perms.has('rooms:manage')) {
        setActiveSection('rooms');
      } else if (perms.has('admins:manage')) {
        setActiveSection('team');
      } else if (perms.has('audit:read')) {
        setActiveSection('audit');
      }
    } catch (err: any) {
      setLoadErrorStatus(err instanceof AdminApiError ? err.status : null);
      setLoadError(err?.message || 'Unable to verify admin session.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  const promptReauth = useCallback(() => {
    return new Promise<boolean>((resolve) => {
      reauthResolverRef.current = resolve;
      setReauthOpen(true);
    });
  }, []);

  const withReauth = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | null> => {
      try {
        return await fn();
      } catch (err) {
        if (err instanceof AdminApiError && err.code === 'REAUTH_REQUIRED') {
          const confirmed = await promptReauth();
          if (!confirmed) return null;
          return await fn();
        }
        throw err;
      }
    },
    [promptReauth]
  );

  const handleVerifyReauth = async (password: string) => {
    await adminFetch('/api/admin/reauth', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
    setReauthOpen(false);
    const resolve = reauthResolverRef.current;
    reauthResolverRef.current = null;
    if (resolve) resolve(true);
  };

  const handleCloseReauth = () => {
    setReauthOpen(false);
    const resolve = reauthResolverRef.current;
    reauthResolverRef.current = null;
    if (resolve) resolve(false);
  };

  if (loading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#080D18] text-slate-300 gap-2.5 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
        <span>Verifying admin session…</span>
      </div>
    );
  }

  if (loadError || !me) {
    const isAuthError = loadErrorStatus === 401;
    const handleSignInAgain = () => {
      if (signingOut) return;
      setSigningOut(true);
      void logout().finally(() => {
        setSigningOut(false);
        onExitAdmin();
      });
    };
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#080D18] p-6">
        <div className="max-w-md w-full space-y-4">
          <ErrorState title="Admin Access Unavailable" message={loadError || 'Session expired.'} onRetry={loadMe} />
          <div className="flex flex-col items-center gap-3">
            {isAuthError && (
              <button
                type="button"
                onClick={handleSignInAgain}
                disabled={signingOut}
                className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 text-xs font-semibold transition-colors"
              >
                {signingOut ? 'Clearing session…' : 'Sign in again'}
              </button>
            )}
            <button
              type="button"
              onClick={onExitAdmin}
              className="text-xs font-semibold text-sky-400 hover:underline"
            >
              Return to ChezaDM
            </button>
          </div>
        </div>
      </div>
    );
  }

  const perms = new Set(me.permissions);

  const renderSection = () => {
    if (activeSection === 'dashboard' && perms.has('users:read')) {
      return (
        <AdminDashboardPage
          onNavigate={(target) => {
            if (target === 'users' && perms.has('users:read')) setActiveSection('users');
            if (target === 'rooms' && perms.has('rooms:manage')) setActiveSection('rooms');
            if (target === 'audit' && perms.has('audit:read')) setActiveSection('audit');
          }}
        />
      );
    }
    if (activeSection === 'users' && perms.has('users:read')) {
      return (
        <AdminUsersPage
          currentUserId={me.user.id}
          permissions={me.permissions}
          withReauth={withReauth}
          onToast={pushToast}
        />
      );
    }
    if (activeSection === 'rooms' && perms.has('rooms:manage')) {
      return <AdminRoomsPage permissions={me.permissions} onToast={pushToast} />;
    }
    if (activeSection === 'reports' && perms.has('reports:review')) {
      return <AdminReportsPage currentUserId={me.user.id} onToast={pushToast} />;
    }
    if (activeSection === 'scam_shield' && perms.has('scam:read')) {
      return <AdminScamShieldPage permissions={me.permissions} onToast={pushToast} />;
    }
    if (activeSection === 'scam_reports' && (perms.has('scam:reports:review') || perms.has('alerts:publish'))) {
      return <AdminScamReportsPage permissions={me.permissions} onToast={pushToast} />;
    }
    if (activeSection === 'verifications' && (perms.has('verification:review') || perms.has('verification:revoke'))) {
      return <AdminVerificationsPage permissions={me.permissions} onToast={pushToast} />;
    }
    if (activeSection === 'chamas' && perms.has('chamas:read')) {
      return <AdminChamasPage permissions={me.permissions} withReauth={withReauth} onToast={pushToast} />;
    }
    if (activeSection === 'themes' && perms.has('themes:read')) {
      return <AdminThemesPage permissions={me.permissions} onToast={pushToast} />;
    }
    if (activeSection === 'payments' && perms.has('payments:read')) {
      return (
        <AdminPaymentsPage
          permissions={me.permissions}
          withReauth={withReauth}
          onToast={pushToast}
        />
      );
    }
    if (
      activeSection === 'operations' &&
      (perms.has('announcements:send') || perms.has('flags:write') || perms.has('rooms:manage'))
    ) {
      return (
        <AdminOperationsPage
          permissions={me.permissions}
          withReauth={withReauth}
          onToast={pushToast}
        />
      );
    }
    if (activeSection === 'system' && perms.has('flags:write')) {
      return (
        <AdminSystemPage
          permissions={me.permissions}
          withReauth={withReauth}
          onToast={pushToast}
        />
      );
    }
    if (activeSection === 'team' && perms.has('admins:manage')) {
      return (
        <AdminTeamPage
          currentUserId={me.user.id}
          withReauth={withReauth}
          onToast={pushToast}
        />
      );
    }
    if (activeSection === 'audit' && perms.has('audit:read')) {
      return <AdminAuditPage onToast={pushToast} />;
    }
    return (
      <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-6 text-sm text-slate-300">
        Signed in with role <strong>{me.role}</strong>. Select an available section from the sidebar.
      </div>
    );
  };

  return (
    <>
      <AdminShell
        me={me}
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        onExitAdmin={onExitAdmin}
        onLogout={() => {
          void logout().finally(() => onExitAdmin());
        }}
      >
        {renderSection()}
      </AdminShell>

      <ReauthModal open={reauthOpen} onClose={handleCloseReauth} onVerify={handleVerifyReauth} />
      <AdminToastList
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </>
  );
};

export default AdminApp;
