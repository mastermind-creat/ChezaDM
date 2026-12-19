import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { AdminApiError, adminFetch, type AdminMeResponse } from './adminApi';
import { AdminAuditPage } from './AdminAuditPage';
import { AdminShell, type AdminSectionId } from './AdminShell';
import { AdminTeamPage } from './AdminTeamPage';
import { AdminToastList, ErrorState, ReauthModal, type AdminToastItem } from './ui';

const AdminApp: React.FC<{ onExitAdmin: () => void }> = ({ onExitAdmin }) => {
  const { logout } = useApp();
  const [me, setMe] = useState<AdminMeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<AdminSectionId>('team');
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
    try {
      const data = await adminFetch<AdminMeResponse>('/api/admin/me');
      setMe(data);
      const perms = new Set(data.permissions);
      if (!perms.has('admins:manage') && perms.has('audit:read')) {
        setActiveSection('audit');
      }
    } catch (err: any) {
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
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#080D18] p-6">
        <div className="max-w-md w-full space-y-4">
          <ErrorState title="Admin Access Unavailable" message={loadError || 'Session expired.'} onRetry={loadMe} />
          <div className="flex justify-center">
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
        {activeSection === 'team' && perms.has('admins:manage') ? (
          <AdminTeamPage
            currentUserId={me.user.id}
            withReauth={withReauth}
            onToast={pushToast}
          />
        ) : perms.has('audit:read') ? (
          <AdminAuditPage />
        ) : (
          <div className="rounded-2xl border border-slate-800 bg-[#11192B] p-6 text-sm text-slate-300">
            Signed in with role <strong>{me.role}</strong>. Additional dashboard modules arrive in Phase 2.
          </div>
        )}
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
