import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Fingerprint,
  KeyRound,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Unlink,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';
import { triggerHaptic } from '../utils/haptics';

interface LinkedAccount {
  provider: 'google' | 'github';
  email: string;
  createdAt: number;
}

interface PasskeyItem {
  id: string;
  label: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: number;
  lastUsedAt: number;
}

const GoogleIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

const GitHubIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
  </svg>
);

export const SignInSecuritySection: React.FC = () => {
  const { currentUser, authToken, theme, refreshCurrentUser } = useApp();
  const t = THEMES[theme];

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Connected OAuth accounts
  const [linkedAccounts, setLinkedAccounts] = useState<LinkedAccount[]>([]);
  const [providersConfigured, setProvidersConfigured] = useState({ google: false, github: false });
  const [hasPassword, setHasPassword] = useState(true);
  const [oauthBusy, setOauthBusy] = useState<'google' | 'github' | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);

  // Passkeys
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [newPasskeyLabel, setNewPasskeyLabel] = useState('');
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  // 2FA (Google Authenticator)
  const [totpEnabled, setTotpEnabled] = useState(Boolean(currentUser?.totpEnabled));
  const [backupRemaining, setBackupRemaining] = useState(0);
  const [setupData, setSetupData] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [regenCode, setRegenCode] = useState('');
  const [showDisableForm, setShowDisableForm] = useState(false);
  const [showRegenForm, setShowRegenForm] = useState(false);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [totpBusy, setTotpBusy] = useState(false);

  const authHeaders = useCallback(
    (json = false): Record<string, string> => {
      const headers: Record<string, string> = {
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (json) headers['Content-Type'] = 'application/json';
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      return headers;
    },
    [authToken]
  );

  const loadSecurityState = useCallback(async () => {
    if (!currentUser || currentUser.isAnonymous) return;
    setLoading(true);
    try {
      const [linkedRes, passkeyRes, totpRes] = await Promise.all([
        fetch('/api/auth/linked-accounts', { credentials: 'include', cache: 'no-store', headers: authHeaders() }),
        fetch('/api/auth/passkeys', { credentials: 'include', cache: 'no-store', headers: authHeaders() }),
        fetch('/api/auth/2fa/status', { credentials: 'include', cache: 'no-store', headers: authHeaders() }),
      ]);
      if (linkedRes.ok) {
        const d = await linkedRes.json();
        setLinkedAccounts(Array.isArray(d.accounts) ? d.accounts : []);
        setHasPassword(Boolean(d.hasPassword));
        if (d.providers) {
          setProvidersConfigured({
            google: Boolean(d.providers.google),
            github: Boolean(d.providers.github),
          });
        }
      }
      if (passkeyRes.ok) {
        const d = await passkeyRes.json();
        setPasskeys(Array.isArray(d.passkeys) ? d.passkeys : []);
      }
      if (totpRes.ok) {
        const d = await totpRes.json();
        setTotpEnabled(Boolean(d.enabled));
        setBackupRemaining(Number(d.backupCodesRemaining || 0));
      }
    } catch {
      // ignore initial load hiccup
    } finally {
      setLoading(false);
    }
  }, [currentUser, authHeaders]);

  useEffect(() => {
    void loadSecurityState();
  }, [loadSecurityState]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source !== popupRef.current) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'OAUTH_LINK_SUCCESS') {
        if (pollRef.current) {
          window.clearInterval(pollRef.current);
          pollRef.current = null;
        }
        setOauthBusy(null);
        triggerHaptic('success');
        setFeedback({
          kind: 'ok',
          text: `${data.provider === 'github' ? 'GitHub' : 'Google'} account linked successfully.`,
        });
        void loadSecurityState();
        void refreshCurrentUser();
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        if (pollRef.current) {
          window.clearInterval(pollRef.current);
          pollRef.current = null;
        }
        setOauthBusy(null);
        setFeedback({
          kind: 'err',
          text: typeof data.error === 'string' ? data.error : 'Could not link account.',
        });
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [loadSecurityState, refreshCurrentUser]);

  if (!currentUser || currentUser.isAnonymous) return null;

  const handleLinkProvider = async (provider: 'google' | 'github') => {
    setFeedback(null);
    setOauthBusy(provider);
    const width = 560;
    const height = 680;
    const left = window.screenX + Math.max(0, (window.outerWidth - width) / 2);
    const top = window.screenY + Math.max(0, (window.outerHeight - height) / 2);
    const popup = window.open(
      'about:blank',
      'oauth_popup',
      `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`
    );
    popupRef.current = popup;

    if (!popup) {
      setOauthBusy(null);
      setFeedback({
        kind: 'err',
        text: 'Popup was blocked by your browser. Allow popups for ChezaDM and try again.',
      });
      return;
    }

    try {
      const res = await fetch(`/api/auth/oauth/${provider}/url?mode=link`, {
        credentials: 'include',
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        popup.close();
        throw new Error(data.error || `Could not start ${provider} linking.`);
      }
      popup.location.href = data.url;
      if (pollRef.current) window.clearInterval(pollRef.current);
      pollRef.current = window.setInterval(() => {
        if (!popup || popup.closed) {
          if (pollRef.current) {
            window.clearInterval(pollRef.current);
            pollRef.current = null;
          }
          setOauthBusy(null);
        }
      }, 500);
    } catch (err: any) {
      setOauthBusy(null);
      setFeedback({ kind: 'err', text: err?.message || 'Unable to start account linking.' });
    }
  };

  const handleUnlinkProvider = async (provider: 'google' | 'github') => {
    setFeedback(null);
    setOauthBusy(provider);
    try {
      const res = await fetch(`/api/auth/linked-accounts/${provider}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not unlink account.');
      }
      setLinkedAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      triggerHaptic('selection');
      setFeedback({
        kind: 'ok',
        text: `${provider === 'github' ? 'GitHub' : 'Google'} disconnected.`,
      });
      await refreshCurrentUser();
    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'Unable to unlink account.' });
    } finally {
      setOauthBusy(null);
    }
  };

  const handleAddPasskey = async () => {
    setFeedback(null);
    setPasskeyBusy(true);
    try {
      const { startRegistration } = await import('@simplewebauthn/browser');
      const optRes = await fetch('/api/auth/passkey/register/options', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(true),
      });
      const optData = await optRes.json().catch(() => ({}));
      if (!optRes.ok || !optData.options || !optData.challengeId) {
        throw new Error(optData.error || 'Could not start passkey setup.');
      }
      const attestation = await startRegistration({ optionsJSON: optData.options });
      const label =
        newPasskeyLabel.trim() ||
        (/Android/i.test(navigator.userAgent)
          ? 'Android device'
          : /iPhone|iPad/i.test(navigator.userAgent)
            ? 'iPhone / iPad'
            : /Mac/i.test(navigator.userAgent)
              ? 'Mac passkey'
              : /Win/i.test(navigator.userAgent)
                ? 'Windows Hello'
                : 'Device passkey');

      const verifyRes = await fetch('/api/auth/passkey/register/verify', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(true),
        body: JSON.stringify({
          challengeId: optData.challengeId,
          label,
          response: attestation,
        }),
      });
      const verifyData = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok) {
        throw new Error(verifyData.error || 'Passkey could not be verified.');
      }
      setNewPasskeyLabel('');
      triggerHaptic('success');
      setFeedback({ kind: 'ok', text: `Passkey "${verifyData.passkey?.label || label}" added.` });
      await loadSecurityState();
    } catch (err: any) {
      if (err?.name === 'NotAllowedError') {
        setFeedback({ kind: 'err', text: 'Passkey setup was cancelled.' });
      } else {
        setFeedback({ kind: 'err', text: err?.message || 'Unable to register passkey.' });
      }
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleDeletePasskey = async (id: string) => {
    setFeedback(null);
    setPasskeyBusy(true);
    try {
      const res = await fetch(`/api/auth/passkeys/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not remove passkey.');
      setPasskeys((prev) => prev.filter((p) => p.id !== id));
      triggerHaptic('selection');
      setFeedback({ kind: 'ok', text: 'Passkey removed.' });
    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'Unable to remove passkey.' });
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleStartTotpSetup = async () => {
    setFeedback(null);
    setTotpBusy(true);
    try {
      const res = await fetch('/api/auth/2fa/setup', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(true),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.qrDataUrl || !data.secret) {
        throw new Error(data.error || 'Could not start 2FA setup.');
      }
      setSetupData({ secret: data.secret, qrDataUrl: data.qrDataUrl });
      setVerifyCode('');
      setBackupCodes(null);
    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'Unable to generate QR code.' });
    } finally {
      setTotpBusy(false);
    }
  };

  const handleEnableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setTotpBusy(true);
    try {
      const res = await fetch('/api/auth/2fa/enable', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(true),
        body: JSON.stringify({ code: verifyCode.replace(/\D/g, '') }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Invalid 6-digit code.');
      setTotpEnabled(true);
      setBackupCodes(Array.isArray(data.backupCodes) ? data.backupCodes : []);
      setBackupRemaining(Number(data.backupCodesRemaining || 0));
      setSetupData(null);
      setVerifyCode('');
      triggerHaptic('success');
      setFeedback({
        kind: 'ok',
        text: 'Google Authenticator 2FA is now enabled. Save your backup codes below.',
      });
      await refreshCurrentUser();
    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'Could not enable 2FA.' });
    } finally {
      setTotpBusy(false);
    }
  };

  const handleDisableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setTotpBusy(true);
    try {
      const res = await fetch('/api/auth/2fa/disable', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(true),
        body: JSON.stringify({ code: disableCode.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Invalid verification code.');
      setTotpEnabled(false);
      setBackupCodes(null);
      setBackupRemaining(0);
      setShowDisableForm(false);
      setDisableCode('');
      triggerHaptic('warning');
      setFeedback({ kind: 'ok', text: 'Two-factor authentication turned off.' });
      await refreshCurrentUser();
    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'Could not disable 2FA.' });
    } finally {
      setTotpBusy(false);
    }
  };

  const handleRegenerateCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setTotpBusy(true);
    try {
      const res = await fetch('/api/auth/2fa/backup-codes/regenerate', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(true),
        body: JSON.stringify({ code: regenCode.replace(/\D/g, '') }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Invalid 6-digit code.');
      setBackupCodes(Array.isArray(data.backupCodes) ? data.backupCodes : []);
      setBackupRemaining(Number(data.backupCodesRemaining || 0));
      setShowRegenForm(false);
      setRegenCode('');
      triggerHaptic('success');
      setFeedback({ kind: 'ok', text: 'Fresh backup codes generated. Old codes are now invalid.' });
    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'Could not regenerate backup codes.' });
    } finally {
      setTotpBusy(false);
    }
  };

  const downloadBackupCodes = (codes: string[]) => {
    const content = [
      'ChezaDM Two-Factor Backup Recovery Codes',
      `Account: ${currentUser.username ? `@${currentUser.username}` : currentUser.email || currentUser.name}`,
      'Each code can be used once if you lose access to Google Authenticator.',
      '',
      ...codes,
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'chezadm-2fa-backup-codes.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const googleLink = linkedAccounts.find((a) => a.provider === 'google');
  const githubLink = linkedAccounts.find((a) => a.provider === 'github');

  return (
    <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-4`}>
      <div className="flex items-start gap-2.5">
        <div className="w-9 h-9 bg-blue-600/15 text-[var(--cheza-accent,#007BFF)] rounded-xl flex items-center justify-center shrink-0">
          <ShieldCheck className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <h3 className={`text-xs font-bold ${t.text}`}>Sign-in &amp; Security</h3>
          <p className={`text-[11px] mt-0.5 ${t.muted}`}>
            Protect your account with Google Authenticator 2FA, passkeys, and linked Google or GitHub sign-in.
          </p>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          className={`px-3 py-2 rounded-xl border text-[11px] font-medium ${
            feedback.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-500'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {loading ? (
        <div className={`flex items-center gap-2 text-xs ${t.muted} py-2`}>
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading security settings…</span>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Two-Factor Authentication (Google Authenticator) */}
          <div className={`p-3.5 rounded-xl border ${t.border} ${t.card} space-y-3`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className={`text-xs font-bold ${t.text}`}>Two-Factor Authentication (2FA)</h4>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                      totpEnabled
                        ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/25'
                        : `${t.surface} ${t.muted} ${t.border}`
                    }`}
                  >
                    {totpEnabled ? 'Enabled' : 'Off'}
                  </span>
                </div>
                <p className={`text-[11px] mt-0.5 ${t.muted}`}>
                  Require a 6-digit code from Google Authenticator (or another TOTP app) when signing in.
                </p>
              </div>

              {!totpEnabled && !setupData && (
                <button
                  type="button"
                  disabled={totpBusy}
                  onClick={() => void handleStartTotpSetup()}
                  className="shrink-0 min-h-[38px] px-3 rounded-xl text-white text-xs font-semibold hover:brightness-110 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                >
                  {totpBusy ? 'Starting…' : 'Set up 2FA'}
                </button>
              )}
            </div>

            {/* Setup QR Step */}
            {!totpEnabled && setupData && (
              <form onSubmit={handleEnableTotp} className={`pt-2 border-t ${t.border} space-y-3`}>
                <div className="flex flex-col sm:flex-row gap-3 items-center sm:items-start">
                  <div className="p-2 rounded-xl bg-white border border-slate-200 shrink-0">
                    <img
                      src={setupData.qrDataUrl}
                      alt="Scan with Google Authenticator"
                      className="w-36 h-36 block"
                    />
                  </div>
                  <div className="space-y-2 text-[11px] min-w-0 flex-1">
                    <p className={`font-semibold ${t.text}`}>
                      1. Open Google Authenticator and scan this QR code.
                    </p>
                    <p className={t.muted}>
                      Or enter this setup key manually:
                    </p>
                    <div className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border ${t.border} ${t.surface}`}>
                      <code className={`font-mono text-[11px] break-all flex-1 ${t.text}`}>
                        {setupData.secret}
                      </code>
                      <button
                        type="button"
                        aria-label="Copy setup key"
                        onClick={() => {
                          void navigator.clipboard.writeText(setupData.secret);
                          setCopiedKey(true);
                          window.setTimeout(() => setCopiedKey(false), 1800);
                        }}
                        className={`p-1.5 rounded-md ${t.muted} hover:text-emerald-500`}
                      >
                        {copiedKey ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <label htmlFor="totp-verify-code" className={`block text-[11px] font-semibold ${t.text}`}>
                    2. Enter the 6-digit code shown in the app
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="totp-verify-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      required
                      placeholder="123456"
                      value={verifyCode}
                      onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className={`flex-1 min-h-[40px] px-3 rounded-xl border font-mono text-sm tracking-[0.2em] ${t.border} ${t.surface} ${t.text} outline-none focus:border-emerald-500`}
                    />
                    <button
                      type="submit"
                      disabled={totpBusy || verifyCode.length !== 6}
                      className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                    >
                      {totpBusy ? 'Verifying…' : 'Verify & Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSetupData(null);
                        setVerifyCode('');
                      }}
                      className={`min-h-[40px] px-3 rounded-xl border ${t.border} text-xs font-semibold ${t.muted}`}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* Enabled Controls */}
            {totpEnabled && (
              <div className={`pt-2 border-t ${t.border} space-y-2.5`}>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className={`text-[11px] ${t.muted}`}>
                    Backup codes remaining: <strong className={t.text}>{backupRemaining}</strong>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowRegenForm((v) => !v);
                        setShowDisableForm(false);
                      }}
                      className={`min-h-[34px] px-2.5 rounded-lg border ${t.border} text-[11px] font-semibold ${t.text} inline-flex items-center gap-1`}
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>New backup codes</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowDisableForm((v) => !v);
                        setShowRegenForm(false);
                      }}
                      className="min-h-[34px] px-2.5 rounded-lg border border-rose-500/30 text-rose-500 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <ShieldOff className="w-3 h-3" />
                      <span>Turn off</span>
                    </button>
                  </div>
                </div>

                {showRegenForm && (
                  <form onSubmit={handleRegenerateCodes} className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      placeholder="Current 6-digit code"
                      value={regenCode}
                      onChange={(e) => setRegenCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className={`flex-1 min-h-[38px] px-3 rounded-xl border font-mono text-xs ${t.border} ${t.surface} ${t.text} outline-none`}
                    />
                    <button
                      type="submit"
                      disabled={totpBusy || regenCode.length !== 6}
                      className="min-h-[38px] px-3 rounded-xl text-white text-xs font-semibold disabled:opacity-50"
                      style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                    >
                      Generate Codes
                    </button>
                  </form>
                )}

                {showDisableForm && (
                  <form onSubmit={handleDisableTotp} className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      required
                      placeholder="6-digit code or backup code"
                      value={disableCode}
                      onChange={(e) => setDisableCode(e.target.value)}
                      className={`flex-1 min-h-[38px] px-3 rounded-xl border font-mono text-xs ${t.border} ${t.surface} ${t.text} outline-none`}
                    />
                    <button
                      type="submit"
                      disabled={totpBusy || !disableCode.trim()}
                      className="min-h-[38px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50"
                    >
                      Confirm Disable
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* Newly Generated Backup Recovery Codes */}
            {backupCodes && backupCodes.length > 0 && (
              <div className="p-3 rounded-xl border border-amber-500/35 bg-amber-500/10 space-y-2.5">
                <p className={`text-[11px] font-semibold ${t.text}`}>
                  Save these one-time backup codes in a safe place. They won&apos;t be shown again.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {backupCodes.map((code) => (
                    <code
                      key={code}
                      className={`px-2 py-1 rounded-lg border ${t.border} ${t.surface} font-mono text-[11px] text-center font-semibold ${t.text}`}
                    >
                      {code}
                    </code>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(backupCodes.join('\n'));
                      setCopiedCodes(true);
                      window.setTimeout(() => setCopiedCodes(false), 1800);
                    }}
                    className={`min-h-[34px] px-3 rounded-lg border ${t.border} ${t.surface} text-[11px] font-semibold ${t.text} inline-flex items-center gap-1.5`}
                  >
                    {copiedCodes ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCodes ? 'Copied' : 'Copy all'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadBackupCodes(backupCodes)}
                    className={`min-h-[34px] px-3 rounded-lg border ${t.border} ${t.surface} text-[11px] font-semibold ${t.text} inline-flex items-center gap-1.5`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .txt</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Passkeys (WebAuthn) */}
          <div className={`p-3.5 rounded-xl border ${t.border} ${t.card} space-y-3`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className={`text-xs font-bold ${t.text} flex items-center gap-1.5`}>
                  <Fingerprint className="w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)]" />
                  <span>Passkeys</span>
                </h4>
                <p className={`text-[11px] mt-0.5 ${t.muted}`}>
                  Sign in instantly with fingerprint, Face ID, Windows Hello, or a hardware security key.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                maxLength={60}
                placeholder="Label (e.g. My Phone, Work Laptop)"
                value={newPasskeyLabel}
                onChange={(e) => setNewPasskeyLabel(e.target.value)}
                className={`flex-1 min-h-[38px] px-3 rounded-xl border text-xs ${t.border} ${t.surface} ${t.text} outline-none`}
              />
              <button
                type="button"
                disabled={passkeyBusy}
                onClick={() => void handleAddPasskey()}
                className="min-h-[38px] px-3.5 rounded-xl text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
              >
                {passkeyBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>Add Passkey</span>
              </button>
            </div>

            {passkeys.length > 0 ? (
              <div className="space-y-1.5">
                {passkeys.map((pk) => (
                  <div
                    key={pk.id}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${t.border} ${t.surface}`}
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <KeyRound className={`w-3.5 h-3.5 shrink-0 ${t.muted}`} />
                      <div className="min-w-0">
                        <p className={`text-xs font-semibold truncate ${t.text}`}>{pk.label}</p>
                        <p className={`text-[10px] ${t.muted}`}>
                          {pk.backedUp ? 'Synced passkey' : 'Device-bound'} · Added{' '}
                          {new Date(pk.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={passkeyBusy}
                      aria-label={`Remove passkey ${pk.label}`}
                      onClick={() => void handleDeletePasskey(pk.id)}
                      className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-rose-500 hover:bg-rose-500/10 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className={`text-[11px] ${t.muted}`}>No passkeys added yet.</p>
            )}
          </div>

          {/* Connected Accounts (Google & GitHub) */}
          <div className={`p-3.5 rounded-xl border ${t.border} ${t.card} space-y-2.5`}>
            <div>
              <h4 className={`text-xs font-bold ${t.text} flex items-center gap-1.5`}>
                <Link2 className="w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)]" />
                <span>Connected Sign-in Accounts</span>
              </h4>
              <p className={`text-[11px] mt-0.5 ${t.muted}`}>
                {hasPassword
                  ? 'Link Google or GitHub for one-tap sign-in.'
                  : 'You currently sign in with a linked provider or passkey.'}
              </p>
            </div>

            {(['google', 'github'] as const).map((provider) => {
              const link = provider === 'google' ? googleLink : githubLink;
              const configured = providersConfigured[provider];
              const label = provider === 'google' ? 'Google' : 'GitHub';
              return (
                <div
                  key={provider}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border ${t.border} ${t.surface}`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {provider === 'google' ? (
                      <GoogleIcon className="w-4 h-4 shrink-0" />
                    ) : (
                      <GitHubIcon className={`w-4 h-4 shrink-0 ${t.text}`} />
                    )}
                    <div className="min-w-0">
                      <p className={`text-xs font-semibold ${t.text}`}>{label}</p>
                      <p className={`text-[10px] truncate ${t.muted}`}>
                        {link
                          ? link.email || 'Connected'
                          : configured
                            ? 'Not connected'
                            : 'Setup required on server'}
                      </p>
                    </div>
                  </div>
                  {link ? (
                    <button
                      type="button"
                      disabled={oauthBusy !== null}
                      onClick={() => void handleUnlinkProvider(provider)}
                      className="min-h-[34px] px-2.5 rounded-lg border border-rose-500/30 text-rose-500 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <Unlink className="w-3 h-3" />
                      <span>Disconnect</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={oauthBusy !== null}
                      onClick={() => void handleLinkProvider(provider)}
                      className={`min-h-[34px] px-3 rounded-lg border ${t.border} ${t.card} text-[11px] font-semibold ${t.text} disabled:opacity-50`}
                    >
                      {oauthBusy === provider ? 'Connecting…' : 'Connect'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
