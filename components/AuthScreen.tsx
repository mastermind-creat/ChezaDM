import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  Radio,
  ShieldCheck,
  User,
  UserCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';
import { PWAInstallButton } from './PWAInstallButton';
import { triggerHaptic } from '../utils/haptics';

type AuthMode = 'signin' | 'register' | 'forgot' | 'guest' | '2fa';
type ResetStep = 'email' | 'otp' | 'password';

const GoogleMark: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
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

const GitHubMark: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
  </svg>
);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,24}$/;

export const AuthScreen: React.FC = () => {
  const {
    registerAccount,
    signIn,
    completeTwoFactorLogin,
    completeOAuthTicket,
    signInWithPasskey,
    requestPasswordResetOtp,
    verifyPasswordResetOtpCode,
    resetPasswordWithOtp,
    login,
    clearConnectionError,
    connectionError,
    theme,
  } = useApp();

  const t = THEMES[theme];

  const [authMode, setAuthMode] = useState<AuthMode>('signin');
  const [formError, setFormError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  // Sign In state
  const [signInIdentifier, setSignInIdentifier] = useState('');
  const [signInPassword, setSignInPassword] = useState('');
  const [showSignInPassword, setShowSignInPassword] = useState(false);

  // Short Registration state
  const [regName, setRegName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  // Guest state
  const [guestName, setGuestName] = useState('');

  // Forgot Password (Email OTP) state
  const [resetStep, setResetStep] = useState<ResetStep>('email');
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resendCooldownSec, setResendCooldownSec] = useState(0);

  // OAuth / Passkey / 2FA state
  const [signInBusy, setSignInBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<'google' | 'github' | 'passkey' | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);
  const oauthPollIdRef = useRef<string | null>(null);
  const oauthHandledRef = useRef(false);
  const completeOAuthRef = useRef(completeOAuthTicket);
  const [twoFactorToken, setTwoFactorToken] = useState('');
  const [twoFactorPreviewName, setTwoFactorPreviewName] = useState('');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);

  useEffect(() => {
    completeOAuthRef.current = completeOAuthTicket;
  }, [completeOAuthTicket]);

  const stopOAuthPolling = () => {
    if (pollRef.current) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
    oauthPollIdRef.current = null;
  };

  const applyOAuthResult = (data: any) => {
    if (!data || typeof data !== 'object' || oauthHandledRef.current) return;

    if (data.type === 'OAUTH_AUTH_SUCCESS' && typeof data.ticket === 'string') {
      oauthHandledRef.current = true;
      stopOAuthPolling();
      setOauthBusy(null);
      setFormError(null);
      void completeOAuthRef.current(data.ticket).catch((err: any) => {
        setFormError(err?.message || 'Unable to finish sign-in.');
      });
    } else if (data.type === 'OAUTH_2FA_REQUIRED' && typeof data.challengeToken === 'string') {
      oauthHandledRef.current = true;
      stopOAuthPolling();
      setOauthBusy(null);
      setFormError(null);
      setTwoFactorToken(data.challengeToken);
      setTwoFactorPreviewName(data.provider === 'github' ? 'GitHub account' : 'Google account');
      setTwoFactorCode('');
      setAuthMode('2fa');
    } else if (data.type === 'OAUTH_AUTH_ERROR') {
      oauthHandledRef.current = true;
      stopOAuthPolling();
      setOauthBusy(null);
      setFormError(typeof data.error === 'string' ? data.error : 'Sign-in could not be completed.');
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source !== popupRef.current) return;
      applyOAuthResult(event.data);
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopOAuthPolling();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldownSec]);

  const switchMode = (nextMode: AuthMode) => {
    triggerHaptic('selection');
    setAuthMode(nextMode);
    setFormError(null);
    setInfoMessage(null);
    clearConnectionError();
    if (nextMode === 'forgot') {
      setResetStep('email');
      setResetOtp('');
      setResetNewPassword('');
      setResetConfirmPassword('');
      if (!resetEmail && EMAIL_REGEX.test(signInIdentifier.trim())) {
        setResetEmail(signInIdentifier.trim());
      }
    }
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setInfoMessage(null);
    const cleanId = signInIdentifier.trim();
    if (!cleanId || !signInPassword) {
      setFormError('Enter your username or email and password.');
      return;
    }
    triggerHaptic('light');
    setSignInBusy(true);
    try {
      const result = await signIn(cleanId, signInPassword);
      if (result?.requiresTwoFactor) {
        setTwoFactorToken(result.challengeToken);
        setTwoFactorPreviewName(
          result.userPreview?.username
            ? `@${result.userPreview.username}`
            : result.userPreview?.name || cleanId
        );
        setTwoFactorCode('');
        setAuthMode('2fa');
      }
    } finally {
      setSignInBusy(false);
    }
  };

  const pollOAuthStatus = async (pollId: string): Promise<boolean> => {
    if (!pollId || oauthHandledRef.current) return true;
    try {
      const res = await fetch('/api/auth/oauth/poll', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ pollId }),
      });
      if (!res.ok) return false;
      const data = await res.json().catch(() => null);
      if (data?.status === 'ready') {
        applyOAuthResult(data);
        return true;
      }
    } catch {
      // ignore transient polling error
    }
    return false;
  };

  const handleOAuthLogin = async (provider: 'google' | 'github') => {
    setFormError(null);
    setInfoMessage(null);
    clearConnectionError();
    triggerHaptic('light');
    oauthHandledRef.current = false;
    stopOAuthPolling();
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
      setFormError('Popup blocked. Please allow popups for this site and try again.');
      return;
    }

    try {
      const res = await fetch(`/api/auth/oauth/${provider}/url?mode=login`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        popup.close();
        throw new Error(data.error || `Unable to start ${provider} sign-in.`);
      }
      const pollId = typeof data.pollId === 'string' ? data.pollId : '';
      oauthPollIdRef.current = pollId || null;
      popup.location.href = data.url;
      let closedGraceTicks = 0;
      let inFlight = false;
      pollRef.current = window.setInterval(() => {
        if (oauthHandledRef.current) {
          stopOAuthPolling();
          return;
        }
        if (pollId && !inFlight) {
          inFlight = true;
          void pollOAuthStatus(pollId).finally(() => {
            inFlight = false;
          });
        }
        if (!popup || popup.closed) {
          closedGraceTicks += 1;
          if (!pollId || closedGraceTicks >= 4) {
            stopOAuthPolling();
            if (!oauthHandledRef.current) {
              setOauthBusy(null);
            }
          }
        }
      }, 1200);
    } catch (err: any) {
      stopOAuthPolling();
      setOauthBusy(null);
      setFormError(err?.message || 'Unable to start sign-in.');
    }
  };

  const handlePasskeyLogin = async () => {
    setFormError(null);
    setInfoMessage(null);
    clearConnectionError();
    triggerHaptic('light');
    setOauthBusy('passkey');
    try {
      await signInWithPasskey();
    } catch (err: any) {
      setFormError(err?.message || 'Passkey sign-in failed.');
    } finally {
      setOauthBusy(null);
    }
  };

  const handleTwoFactorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleaned = twoFactorCode.trim();
    if (!cleaned) {
      setFormError('Enter your 6-digit Google Authenticator code or a backup code.');
      return;
    }
    setTwoFactorBusy(true);
    try {
      await completeTwoFactorLogin(twoFactorToken, cleaned);
      triggerHaptic('success');
    } catch (err: any) {
      setFormError(err?.message || 'Invalid verification code.');
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleRegisterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setInfoMessage(null);
    const cleanName = regName.trim();
    const cleanUsername = regUsername.trim().replace(/^@+/, '');
    const cleanEmail = regEmail.trim();

    if (!cleanName) {
      setFormError('Enter your display name.');
      return;
    }
    if (!USERNAME_REGEX.test(cleanUsername)) {
      setFormError('Username must be 3–24 characters using letters, numbers, ., _, or -.');
      return;
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      setFormError('Enter a valid email address for password recovery.');
      return;
    }
    if (regPassword.length < 6 || regPassword.length > 128) {
      setFormError('Password must be between 6 and 128 characters.');
      return;
    }

    triggerHaptic('light');
    registerAccount({
      name: cleanName,
      username: cleanUsername,
      email: cleanEmail,
      password: regPassword,
    });
  };

  const handleGuestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setInfoMessage(null);
    const clean = guestName.trim();
    if (!clean) {
      setFormError('Enter a nickname for your guest session.');
      return;
    }
    triggerHaptic('light');
    login(clean);
  };

  const handleSendResetOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setFormError(null);
    setInfoMessage(null);
    clearConnectionError();

    const cleanEmail = resetEmail.trim();
    if (!EMAIL_REGEX.test(cleanEmail)) {
      setFormError('Enter the email address linked to your account.');
      return;
    }

    setResetBusy(true);
    try {
      const res = await requestPasswordResetOtp(cleanEmail);
      triggerHaptic('success');
      setResendCooldownSec(res.cooldownSec || 45);
      setInfoMessage(res.message);
      setResetStep('otp');
    } catch (err: any) {
      if (typeof err?.retryAfterSec === 'number' && err.retryAfterSec > 0) {
        setResendCooldownSec(err.retryAfterSec);
      }
      setFormError(err?.message || 'Could not send verification code.');
    } finally {
      setResetBusy(false);
    }
  };

  const handleVerifyResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setInfoMessage(null);
    const cleanOtp = resetOtp.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setFormError('Enter the 6-digit verification code from your email.');
      return;
    }

    setResetBusy(true);
    try {
      await verifyPasswordResetOtpCode(resetEmail.trim(), cleanOtp);
      triggerHaptic('success');
      setResetOtp(cleanOtp);
      setResetStep('password');
      setInfoMessage('Code verified. Choose a new password below.');
    } catch (err: any) {
      setFormError(err?.message || 'Invalid or expired verification code.');
    } finally {
      setResetBusy(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setInfoMessage(null);

    if (resetNewPassword.length < 6 || resetNewPassword.length > 128) {
      setFormError('New password must be between 6 and 128 characters.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }

    setResetBusy(true);
    try {
      await resetPasswordWithOtp(resetEmail.trim(), resetOtp, resetNewPassword);
      triggerHaptic('success');
    } catch (err: any) {
      const msg = err?.message || 'Could not reset password.';
      setFormError(msg);
      if (err?.code === 'EXPIRED' || err?.code === 'TOO_MANY_ATTEMPTS') {
        setResetStep('email');
      }
    } finally {
      setResetBusy(false);
    }
  };

  const activeError = formError || connectionError;

  const inputBase = `w-full min-h-[46px] rounded-xl border text-sm font-medium outline-none transition-colors ${
    t.isDark
      ? 'bg-slate-950/90 border-slate-800 text-white placeholder:text-slate-500 focus:border-[var(--cheza-accent,#007BFF)]'
      : 'bg-slate-50/90 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[var(--cheza-accent,#007BFF)]'
  }`;

  const errorBannerClass = t.isDark
    ? 'rounded-xl border border-rose-500/35 bg-rose-500/12 px-3.5 py-2.5 text-xs font-medium text-rose-300'
    : 'rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700';

  const infoBannerClass = t.isDark
    ? 'rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3.5 py-2.5 text-xs font-medium text-emerald-300'
    : 'rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700';

  const stepNumber = resetStep === 'email' ? 1 : resetStep === 'otp' ? 2 : 3;

  return (
    <div
      className={`relative min-h-full w-full overflow-y-auto ${t.bg} ${t.text} flex flex-col justify-center px-4 py-6 sm:px-6 lg:px-10`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-25"
        style={{
          backgroundImage: t.isDark
            ? 'radial-gradient(circle at 18% 18%, rgba(0, 123, 255, 0.28), transparent 46%), radial-gradient(circle at 82% 82%, rgba(16, 185, 129, 0.16), transparent 46%)'
            : 'radial-gradient(circle at 18% 18%, rgba(0, 123, 255, 0.14), transparent 46%), radial-gradient(circle at 82% 82%, rgba(16, 185, 129, 0.1), transparent 46%)',
        }}
      />

      <div className="relative z-10 w-full max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-center my-auto">
        {/* Left Editorial / Brand Showcase (Desktop) & Compact Header (Mobile) */}
        <div className="lg:col-span-6 flex flex-col items-center text-center lg:items-start lg:text-left space-y-5">
          <div className="flex items-center gap-3">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center shadow-lg text-white shrink-0"
              style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
            >
              <MessageSquare className="w-6 h-6" />
            </div>
            <span className={`text-2xl font-extrabold tracking-tight ${t.text}`}>ChezaDM</span>
          </div>

          <div className="space-y-2 max-w-md">
            <h1 className={`text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight ${t.text}`}>
              Fast, private conversations built for your circle.
            </h1>
            <p className={`text-xs sm:text-sm leading-relaxed ${t.muted}`}>
              Sign in or create your profile in seconds. You can finish adding your bio, photo, and preferences anytime after joining.
            </p>
          </div>

          <div className="hidden lg:grid grid-cols-1 gap-3.5 w-full max-w-md pt-2">
            <div className={`flex items-start gap-3 p-3.5 rounded-2xl border ${t.border} ${t.card}`}>
              <div className="w-9 h-9 rounded-xl bg-emerald-500/12 text-emerald-500 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className={`text-sm font-bold ${t.text}`}>End-to-end encrypted DMs</p>
                <p className={`text-xs ${t.muted}`}>
                  Direct messages and media lock on your device with automatic key sync.
                </p>
              </div>
            </div>

            <div className={`flex items-start gap-3 p-3.5 rounded-2xl border ${t.border} ${t.card}`}>
              <div className="w-9 h-9 rounded-xl bg-blue-500/12 text-[var(--cheza-accent,#007BFF)] flex items-center justify-center shrink-0">
                <Radio className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className={`text-sm font-bold ${t.text}`}>Moments, calls &amp; live rooms</p>
                <p className={`text-xs ${t.muted}`}>
                  Share 24-hour status moments, custom video chat themes, and HD voice or video calls.
                </p>
              </div>
            </div>

            <div className={`flex items-start gap-3 p-3.5 rounded-2xl border ${t.border} ${t.card}`}>
              <div className="w-9 h-9 rounded-xl bg-amber-500/12 text-amber-500 flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className={`text-sm font-bold ${t.text}`}>Email OTP account recovery</p>
                <p className={`text-xs ${t.muted}`}>
                  Reset a forgotten password securely using a one-time code sent to your email.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Interactive Auth Card */}
        <div className="lg:col-span-6 w-full max-w-md mx-auto lg:max-w-none">
          <div
            className={`w-full rounded-3xl border ${t.border} ${t.card} p-5 sm:p-7 shadow-2xl space-y-5`}
          >
            {/* Primary Tabs for Sign In / Register */}
            {(authMode === 'signin' || authMode === 'register') && (
              <div
                role="tablist"
                aria-label="Authentication mode"
                className={`grid grid-cols-2 gap-1 p-1 rounded-2xl border ${t.border} ${t.surface}`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={authMode === 'signin'}
                  onClick={() => switchMode('signin')}
                  className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                    authMode === 'signin'
                      ? 'text-white shadow-sm'
                      : `${t.muted} hover:opacity-90`
                  }`}
                  style={
                    authMode === 'signin'
                      ? { backgroundColor: 'var(--cheza-accent, #007BFF)' }
                      : undefined
                  }
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authMode === 'register'}
                  onClick={() => switchMode('register')}
                  className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                    authMode === 'register'
                      ? 'text-white shadow-sm'
                      : `${t.muted} hover:opacity-90`
                  }`}
                  style={
                    authMode === 'register'
                      ? { backgroundColor: 'var(--cheza-accent, #007BFF)' }
                      : undefined
                  }
                >
                  Create Account
                </button>
              </div>
            )}

            {/* SIGN IN FORM */}
            {authMode === 'signin' && (
              <form onSubmit={handleSignInSubmit} className="space-y-4">
                <div>
                  <h2 className={`text-lg font-bold tracking-tight ${t.text}`}>Welcome back</h2>
                  <p className={`text-xs mt-0.5 ${t.muted}`}>
                    Sign in with your username or email address.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="signin-identifier"
                    className={`block text-xs font-semibold mb-1.5 ${t.text}`}
                  >
                    Username or email
                  </label>
                  <div className="relative">
                    <AtSign
                      className={`w-4 h-4 ${t.muted} absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none`}
                    />
                    <input
                      id="signin-identifier"
                      type="text"
                      required
                      autoComplete="username"
                      placeholder="@username or you@example.com"
                      value={signInIdentifier}
                      onChange={(e) => setSignInIdentifier(e.target.value)}
                      className={`${inputBase} pl-10 pr-4`}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label htmlFor="signin-password" className={`block text-xs font-semibold ${t.text}`}>
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-semibold text-[var(--cheza-accent,#007BFF)] hover:underline py-1"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock
                      className={`w-4 h-4 ${t.muted} absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none`}
                    />
                    <input
                      id="signin-password"
                      type={showSignInPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={signInPassword}
                      onChange={(e) => setSignInPassword(e.target.value)}
                      className={`${inputBase} pl-10 pr-12`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowSignInPassword((prev) => !prev)}
                      aria-label={showSignInPassword ? 'Hide password' : 'Show password'}
                      className={`absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg ${t.muted}`}
                    >
                      {showSignInPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {activeError && (
                  <div role="alert" className={errorBannerClass}>
                    {activeError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={signInBusy}
                  className="w-full min-h-[48px] py-3 px-5 rounded-2xl text-white font-semibold text-sm shadow-lg transition-all active:scale-[0.99] disabled:opacity-70 flex items-center justify-center gap-2 hover:brightness-110"
                  style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                >
                  {signInBusy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Signing In...</span>
                    </>
                  ) : (
                    <>
                      <span>Sign In</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            )}

            {/* SHORT & PRECISE REGISTRATION FORM */}
            {authMode === 'register' && (
              <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                <div>
                  <h2 className={`text-lg font-bold tracking-tight ${t.text}`}>Create your account</h2>
                  <p className={`text-xs mt-0.5 ${t.muted}`}>
                    Just the essentials to get started. Add bio, photo, and extras later in Settings.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="reg-name" className={`block text-xs font-semibold mb-1 ${t.text}`}>
                      Name
                    </label>
                    <div className="relative">
                      <User
                        className={`w-4 h-4 ${t.muted} absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none`}
                      />
                      <input
                        id="reg-name"
                        type="text"
                        required
                        maxLength={40}
                        autoComplete="name"
                        placeholder="Wanjiku Mwangi"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        className={`${inputBase} pl-9 pr-3`}
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-username" className={`block text-xs font-semibold mb-1 ${t.text}`}>
                      Username
                    </label>
                    <div className="relative">
                      <AtSign
                        className={`w-4 h-4 ${t.muted} absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none`}
                      />
                      <input
                        id="reg-username"
                        type="text"
                        required
                        maxLength={24}
                        autoComplete="username"
                        placeholder="wanjiku_ke"
                        value={regUsername}
                        onChange={(e) => setRegUsername(e.target.value)}
                        className={`${inputBase} pl-9 pr-3`}
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-email" className={`block text-xs font-semibold mb-1 ${t.text}`}>
                    Email
                  </label>
                  <div className="relative">
                    <Mail
                      className={`w-4 h-4 ${t.muted} absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none`}
                    />
                    <input
                      id="reg-email"
                      type="email"
                      required
                      maxLength={120}
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      className={`${inputBase} pl-10 pr-4`}
                    />
                  </div>
                  <p className={`text-[11px] mt-1 ${t.muted}`}>
                    Used if you ever need an OTP code to reset your password.
                  </p>
                </div>

                <div>
                  <label htmlFor="reg-password" className={`block text-xs font-semibold mb-1 ${t.text}`}>
                    Password
                  </label>
                  <div className="relative">
                    <Lock
                      className={`w-4 h-4 ${t.muted} absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none`}
                    />
                    <input
                      id="reg-password"
                      type={showRegPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      maxLength={128}
                      autoComplete="new-password"
                      placeholder="At least 6 characters"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      className={`${inputBase} pl-10 pr-12`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPassword((prev) => !prev)}
                      aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                      className={`absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg ${t.muted}`}
                    >
                      {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {activeError && (
                  <div role="alert" className={errorBannerClass}>
                    {activeError}
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full min-h-[48px] py-3 px-5 rounded-2xl text-white font-semibold text-sm shadow-lg transition-all active:scale-[0.99] flex items-center justify-center gap-2 hover:brightness-110"
                  style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                >
                  <UserCheck className="w-4 h-4" />
                  <span>Create Account</span>
                </button>
              </form>
            )}

            {/* FORGOT PASSWORD WITH EMAIL OTP */}
            {authMode === 'forgot' && (
              <div className="space-y-4">
                <div className={`flex items-center justify-between gap-2 pb-3 border-b ${t.border}`}>
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className={`min-h-[44px] -ml-2 px-2 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold ${t.text} ${
                      t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                    }`}
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back to Sign In</span>
                  </button>
                  <span className={`text-[11px] font-semibold tabular-nums ${t.muted}`}>
                    Step {stepNumber} of 3
                  </span>
                </div>

                {resetStep === 'email' && (
                  <form onSubmit={handleSendResetOtp} className="space-y-4">
                    <div>
                      <h2 className={`text-lg font-bold tracking-tight ${t.text}`}>Reset your password</h2>
                      <p className={`text-xs mt-0.5 leading-relaxed ${t.muted}`}>
                        Enter the email address on your ChezaDM account and we will send you a 6-digit verification code.
                      </p>
                    </div>

                    <div>
                      <label htmlFor="reset-email" className={`block text-xs font-semibold mb-1.5 ${t.text}`}>
                        Account email
                      </label>
                      <div className="relative">
                        <Mail
                          className={`w-4 h-4 ${t.muted} absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none`}
                        />
                        <input
                          id="reset-email"
                          type="email"
                          required
                          autoComplete="email"
                          placeholder="you@example.com"
                          value={resetEmail}
                          onChange={(e) => setResetEmail(e.target.value)}
                          className={`${inputBase} pl-10 pr-4`}
                        />
                      </div>
                    </div>

                    {activeError && (
                      <div role="alert" className={errorBannerClass}>
                        {activeError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={resetBusy}
                      className="w-full min-h-[48px] py-3 px-5 rounded-2xl text-white font-semibold text-sm shadow-lg transition-all active:scale-[0.99] disabled:opacity-60 flex items-center justify-center gap-2 hover:brightness-110"
                      style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                    >
                      {resetBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Mail className="w-4 h-4" />
                      )}
                      <span>{resetBusy ? 'Sending Code...' : 'Send Verification Code'}</span>
                    </button>
                  </form>
                )}

                {resetStep === 'otp' && (
                  <form onSubmit={handleVerifyResetOtp} className="space-y-4">
                    <div>
                      <h2 className={`text-lg font-bold tracking-tight ${t.text}`}>Enter verification code</h2>
                      <p className={`text-xs mt-0.5 leading-relaxed ${t.muted}`}>
                        We sent a 6-digit code to <span className={`font-semibold ${t.text}`}>{resetEmail.trim()}</span>.
                      </p>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label htmlFor="reset-otp" className={`block text-xs font-semibold ${t.text}`}>
                          6-digit code
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setFormError(null);
                            setInfoMessage(null);
                            setResetStep('email');
                          }}
                          className="text-xs font-semibold text-[var(--cheza-accent,#007BFF)] hover:underline"
                        >
                          Change email
                        </button>
                      </div>
                      <input
                        id="reset-otp"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="one-time-code"
                        maxLength={6}
                        required
                        placeholder="000000"
                        value={resetOtp}
                        onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        className={`${inputBase} px-4 text-center font-mono text-2xl font-bold tracking-[0.35em] tabular-nums`}
                      />
                    </div>

                    {infoMessage && (
                      <div className={infoBannerClass}>{infoMessage}</div>
                    )}
                    {activeError && (
                      <div role="alert" className={errorBannerClass}>
                        {activeError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={resetBusy || resetOtp.length !== 6}
                      className="w-full min-h-[48px] py-3 px-5 rounded-2xl text-white font-semibold text-sm shadow-lg transition-all active:scale-[0.99] disabled:opacity-60 flex items-center justify-center gap-2 hover:brightness-110"
                      style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                    >
                      {resetBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      <span>{resetBusy ? 'Verifying...' : 'Verify Code'}</span>
                    </button>

                    <div className="flex items-center justify-center pt-1">
                      <button
                        type="button"
                        disabled={resetBusy || resendCooldownSec > 0}
                        onClick={() => void handleSendResetOtp()}
                        className="min-h-[44px] px-3 text-xs font-semibold text-[var(--cheza-accent,#007BFF)] disabled:opacity-50 hover:underline tabular-nums"
                      >
                        {resendCooldownSec > 0
                          ? `Resend code in ${resendCooldownSec}s`
                          : 'Resend verification code'}
                      </button>
                    </div>
                  </form>
                )}

                {resetStep === 'password' && (
                  <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
                    <div>
                      <h2 className={`text-lg font-bold tracking-tight ${t.text}`}>Choose a new password</h2>
                      <p className={`text-xs mt-0.5 leading-relaxed ${t.muted}`}>
                        Set a new password of at least 6 characters. Previous sessions will be signed out.
                      </p>
                    </div>

                    <div>
                      <label htmlFor="reset-new-pw" className={`block text-xs font-semibold mb-1.5 ${t.text}`}>
                        New password
                      </label>
                      <div className="relative">
                        <Lock
                          className={`w-4 h-4 ${t.muted} absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none`}
                        />
                        <input
                          id="reset-new-pw"
                          type={showResetPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          maxLength={128}
                          autoComplete="new-password"
                          placeholder="At least 6 characters"
                          value={resetNewPassword}
                          onChange={(e) => setResetNewPassword(e.target.value)}
                          className={`${inputBase} pl-10 pr-12`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowResetPassword((prev) => !prev)}
                          aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                          className={`absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg ${t.muted}`}
                        >
                          {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="reset-confirm-pw"
                        className={`block text-xs font-semibold mb-1.5 ${t.text}`}
                      >
                        Confirm new password
                      </label>
                      <div className="relative">
                        <Lock
                          className={`w-4 h-4 ${t.muted} absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none`}
                        />
                        <input
                          id="reset-confirm-pw"
                          type={showResetPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          maxLength={128}
                          autoComplete="new-password"
                          placeholder="Repeat new password"
                          value={resetConfirmPassword}
                          onChange={(e) => setResetConfirmPassword(e.target.value)}
                          className={`${inputBase} pl-10 pr-4`}
                        />
                      </div>
                    </div>

                    {infoMessage && !activeError && (
                      <div className={infoBannerClass}>{infoMessage}</div>
                    )}
                    {activeError && (
                      <div role="alert" className={errorBannerClass}>
                        {activeError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={resetBusy}
                      className="w-full min-h-[48px] py-3 px-5 rounded-2xl text-white font-semibold text-sm shadow-lg transition-all active:scale-[0.99] disabled:opacity-60 flex items-center justify-center gap-2 hover:brightness-110"
                      style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                    >
                      {resetBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <KeyRound className="w-4 h-4" />
                      )}
                      <span>{resetBusy ? 'Updating Password...' : 'Reset Password & Sign In'}</span>
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* QUICK GUEST SESSION */}
            {authMode === 'guest' && (
              <form onSubmit={handleGuestSubmit} className="space-y-4">
                <div className={`flex items-center justify-between pb-3 border-b ${t.border}`}>
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className={`min-h-[44px] -ml-2 px-2 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold ${t.text} ${
                      t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                    }`}
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                  <span className={`text-xs font-semibold ${t.muted}`}>Guest session</span>
                </div>

                <div>
                  <h2 className={`text-lg font-bold tracking-tight ${t.text}`}>Quick guest entry</h2>
                  <p className={`text-xs mt-0.5 ${t.muted}`}>
                    Jump right in with a temporary nickname. You can register permanently anytime in Settings.
                  </p>
                </div>

                <div>
                  <label htmlFor="guest-nickname" className={`block text-xs font-semibold mb-1.5 ${t.text}`}>
                    Display nickname
                  </label>
                  <input
                    id="guest-nickname"
                    type="text"
                    required
                    maxLength={40}
                    placeholder="Enter a nickname"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    className={`${inputBase} px-4`}
                  />
                </div>

                {activeError && (
                  <div role="alert" className={errorBannerClass}>
                    {activeError}
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full min-h-[48px] py-3 px-5 rounded-2xl text-white font-semibold text-sm shadow-lg transition-all active:scale-[0.99] flex items-center justify-center gap-2 hover:brightness-110"
                  style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                >
                  <span>Start Guest Session</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            {/* TWO-FACTOR AUTHENTICATION (GOOGLE AUTHENTICATOR) */}
            {authMode === '2fa' && (
              <form onSubmit={handleTwoFactorSubmit} className="space-y-4">
                <div className={`flex items-center justify-between pb-3 border-b ${t.border}`}>
                  <button
                    type="button"
                    onClick={() => {
                      setTwoFactorToken('');
                      setTwoFactorCode('');
                      switchMode('signin');
                    }}
                    className={`min-h-[44px] -ml-2 px-2 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold ${t.text} ${
                      t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                    }`}
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                  <span className={`text-xs font-semibold ${t.muted}`}>2FA Verification</span>
                </div>

                <div>
                  <h2 className={`text-lg font-bold tracking-tight ${t.text}`}>
                    Enter authenticator code
                  </h2>
                  <p className={`text-xs mt-0.5 leading-relaxed ${t.muted}`}>
                    Open Google Authenticator and enter the 6-digit code for{' '}
                    <span className={`font-semibold ${t.text}`}>{twoFactorPreviewName}</span>, or use one of your backup recovery codes.
                  </p>
                </div>

                <div>
                  <label htmlFor="two-factor-code" className={`block text-xs font-semibold mb-1.5 ${t.text}`}>
                    Authenticator or backup code
                  </label>
                  <input
                    id="two-factor-code"
                    type="text"
                    autoComplete="one-time-code"
                    required
                    maxLength={12}
                    placeholder="123456 or XXXX-XXXX"
                    value={twoFactorCode}
                    onChange={(e) => setTwoFactorCode(e.target.value)}
                    className={`${inputBase} px-4 text-center font-mono text-lg font-bold tracking-[0.2em]`}
                  />
                </div>

                {activeError && (
                  <div role="alert" className={errorBannerClass}>
                    {activeError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={twoFactorBusy || !twoFactorCode.trim()}
                  className="w-full min-h-[48px] py-3 px-5 rounded-2xl text-white font-semibold text-sm shadow-lg transition-all active:scale-[0.99] disabled:opacity-60 flex items-center justify-center gap-2 hover:brightness-110"
                  style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                >
                  {twoFactorBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  <span>{twoFactorBusy ? 'Verifying…' : 'Verify & Sign In'}</span>
                </button>
              </form>
            )}

            {(authMode === 'signin' || authMode === 'register') && (
              <div className="space-y-3 pt-1">
                <div className="relative flex items-center">
                  <div className={`flex-1 border-t ${t.border}`} />
                  <span className={`px-3 text-[11px] font-medium ${t.muted}`}>or continue with</span>
                  <div className={`flex-1 border-t ${t.border}`} />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={oauthBusy !== null}
                    onClick={() => void handleOAuthLogin('google')}
                    className={`min-h-[44px] px-3 rounded-xl border ${t.border} ${t.surface} text-xs font-semibold ${t.text} flex items-center justify-center gap-2 transition-colors hover:brightness-95 disabled:opacity-55`}
                  >
                    {oauthBusy === 'google' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <GoogleMark className="w-4 h-4 shrink-0" />
                    )}
                    <span>Google</span>
                  </button>

                  <button
                    type="button"
                    disabled={oauthBusy !== null}
                    onClick={() => void handleOAuthLogin('github')}
                    className={`min-h-[44px] px-3 rounded-xl border ${t.border} ${t.surface} text-xs font-semibold ${t.text} flex items-center justify-center gap-2 transition-colors hover:brightness-95 disabled:opacity-55`}
                  >
                    {oauthBusy === 'github' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <GitHubMark className="w-4 h-4 shrink-0" />
                    )}
                    <span>GitHub</span>
                  </button>
                </div>

                {authMode === 'signin' && (
                  <button
                    type="button"
                    disabled={oauthBusy !== null}
                    onClick={() => void handlePasskeyLogin()}
                    className={`w-full min-h-[44px] px-3 rounded-xl border ${t.border} ${t.surface} text-xs font-semibold ${t.text} flex items-center justify-center gap-2 transition-colors hover:brightness-95 disabled:opacity-55`}
                  >
                    {oauthBusy === 'passkey' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Fingerprint className="w-4 h-4 shrink-0 text-[var(--cheza-accent,#007BFF)]" />
                    )}
                    <span>Sign in with Passkey</span>
                  </button>
                )}

                <div className={`pt-2 border-t ${t.border} flex items-center justify-center`}>
                  <button
                    type="button"
                    onClick={() => switchMode('guest')}
                    className={`min-h-[44px] px-3 rounded-xl text-xs font-medium ${t.muted} hover:underline transition-colors`}
                  >
                    Continue as guest without an account
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="mt-4 flex justify-center">
            <PWAInstallButton variant="compact" />
          </div>
        </div>
      </div>
    </div>
  );
};
