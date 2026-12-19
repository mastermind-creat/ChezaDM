import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';
import { PWAInstallButton } from './PWAInstallButton';
import { triggerHaptic } from '../utils/haptics';
import authCartoonImg from '../src/assets/images/auth_cartoon_phone_1797666227291.jpg';

type AuthMode = 'signin' | 'register' | 'forgot' | 'guest' | '2fa';
type ResetStep = 'email' | 'otp' | 'password';
type VerifyMethod = 'passkey' | 'totp';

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
    completeStepUpPasskey,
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
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  // Sign In state
  const [signInIdentifier, setSignInIdentifier] = useState('');
  const [signInPassword, setSignInPassword] = useState('');
  const [showSignInPassword, setShowSignInPassword] = useState(false);
  const [signInBusy, setSignInBusy] = useState(false);

  // Registration state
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

  // OAuth / Passkey / Step-Up Verification state
  const [oauthBusy, setOauthBusy] = useState<'google' | 'github' | 'passkey' | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);
  const oauthPollIdRef = useRef<string | null>(null);
  const oauthHandledRef = useRef(false);
  const completeOAuthRef = useRef(completeOAuthTicket);

  const [challengeToken, setChallengeToken] = useState('');
  const [challengePreview, setChallengePreview] = useState('');
  const [verifyMethods, setVerifyMethods] = useState<{ totp: boolean; passkey: boolean }>({
    totp: true,
    passkey: false,
  });
  const [activeVerifyMethod, setActiveVerifyMethod] = useState<VerifyMethod>('totp');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);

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

  const enterStepUp = (
    token: string,
    preview: string,
    methods?: { totp?: boolean; passkey?: boolean }
  ) => {
    const resolved = {
      totp: Boolean(methods?.totp),
      passkey: Boolean(methods?.passkey),
    };
    if (!resolved.totp && !resolved.passkey) {
      resolved.totp = true;
    }
    setChallengeToken(token);
    setChallengePreview(preview);
    setVerifyMethods(resolved);
    setActiveVerifyMethod(resolved.passkey ? 'passkey' : 'totp');
    setTwoFactorCode('');
    setFormError(null);
    setInfoMessage(null);
    setAuthMode('2fa');
  };

  const applyOAuthResult = (data: any) => {
    if (!data || typeof data !== 'object' || oauthHandledRef.current) return;

    if (data.type === 'OAUTH_AUTH_SUCCESS' && typeof data.ticket === 'string') {
      oauthHandledRef.current = true;
      stopOAuthPolling();
      setOauthBusy(null);
      setFormError(null);
      void completeOAuthRef.current(data.ticket).catch((err: any) => {
        setFormError(err?.message || 'Could not finish sign-in.');
      });
    } else if (data.type === 'OAUTH_2FA_REQUIRED' && typeof data.challengeToken === 'string') {
      oauthHandledRef.current = true;
      stopOAuthPolling();
      setOauthBusy(null);
      enterStepUp(
        data.challengeToken,
        data.provider === 'github' ? 'GitHub' : 'Google',
        data.methods
      );
    } else if (data.type === 'OAUTH_AUTH_ERROR') {
      oauthHandledRef.current = true;
      stopOAuthPolling();
      setOauthBusy(null);
      setFormError(typeof data.error === 'string' ? data.error : 'Sign-in failed.');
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
        const preview = result.userPreview?.username
          ? `@${result.userPreview.username}`
          : result.userPreview?.name || cleanId;
        enterStepUp(result.challengeToken, preview, result.methods);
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
      setFormError('Allow popups and try again.');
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

  const handleStepUpPasskey = async () => {
    setFormError(null);
    triggerHaptic('light');
    setVerifyBusy(true);
    try {
      await completeStepUpPasskey(challengeToken);
      triggerHaptic('success');
    } catch (err: any) {
      setFormError(err?.message || 'Passkey verification failed.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleTwoFactorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleaned = twoFactorCode.trim();
    if (!cleaned) {
      setFormError('Enter your 6-digit or backup code.');
      return;
    }
    setVerifyBusy(true);
    try {
      await completeTwoFactorLogin(challengeToken, cleaned);
      triggerHaptic('success');
    } catch (err: any) {
      setFormError(err?.message || 'Invalid code.');
    } finally {
      setVerifyBusy(false);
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
      setFormError('Enter your name.');
      return;
    }
    if (!USERNAME_REGEX.test(cleanUsername)) {
      setFormError('Username: 3–24 chars (letters, numbers, . _ -).');
      return;
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      setFormError('Enter a valid email.');
      return;
    }
    if (regPassword.length < 6 || regPassword.length > 128) {
      setFormError('Password must be 6+ characters.');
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
      setFormError('Enter a nickname.');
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
      setFormError('Enter a valid email.');
      return;
    }

    setResetBusy(true);
    try {
      const res = await requestPasswordResetOtp(cleanEmail);
      triggerHaptic('success');
      setResendCooldownSec(res.cooldownSec || 45);
      setInfoMessage('Code sent.');
      setResetStep('otp');
    } catch (err: any) {
      if (typeof err?.retryAfterSec === 'number' && err.retryAfterSec > 0) {
        setResendCooldownSec(err.retryAfterSec);
      }
      setFormError(err?.message || 'Could not send code.');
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
      setFormError('Enter the 6-digit code.');
      return;
    }

    setResetBusy(true);
    try {
      await verifyPasswordResetOtpCode(resetEmail.trim(), cleanOtp);
      triggerHaptic('success');
      setResetOtp(cleanOtp);
      setResetStep('password');
      setInfoMessage(null);
    } catch (err: any) {
      setFormError(err?.message || 'Invalid code.');
    } finally {
      setResetBusy(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setInfoMessage(null);

    if (resetNewPassword.length < 6 || resetNewPassword.length > 128) {
      setFormError('Password must be 6+ characters.');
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
      setFormError(err?.message || 'Reset failed.');
      if (err?.code === 'EXPIRED' || err?.code === 'TOO_MANY_ATTEMPTS') {
        setResetStep('email');
      }
    } finally {
      setResetBusy(false);
    }
  };

  const activeError = formError || connectionError;

  const inputBase = `w-full min-h-[48px] rounded-2xl border text-[15px] font-medium outline-none transition-colors ${
    t.isDark
      ? 'bg-slate-900/75 border-slate-800 text-white placeholder:text-slate-500 focus:bg-slate-900 focus:border-[var(--cheza-accent,#007BFF)]'
      : 'bg-slate-100/80 border-slate-200/90 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[var(--cheza-accent,#007BFF)]'
  }`;

  const errorBannerClass = t.isDark
    ? 'rounded-2xl border border-rose-500/35 bg-rose-500/12 px-3.5 py-2.5 text-xs font-medium text-rose-300'
    : 'rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700';

  const infoBannerClass = t.isDark
    ? 'rounded-2xl border border-emerald-500/35 bg-emerald-500/12 px-3.5 py-2.5 text-xs font-medium text-emerald-300'
    : 'rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700';

  const primaryBtnClass =
    'w-full min-h-[48px] py-3 px-5 rounded-2xl text-white font-semibold text-sm transition-all active:scale-[0.985] disabled:opacity-60 flex items-center justify-center gap-2 hover:brightness-110 shadow-lg shadow-blue-500/20';

  const bothVerifyMethods = verifyMethods.passkey && verifyMethods.totp;

  return (
    <div
      className={`relative min-h-full w-full overflow-y-auto ${t.bg} ${t.text} grid grid-cols-1 lg:grid-cols-12`}
    >
      {/* Desktop Left Illustration Canvas */}
      <aside className="hidden lg:flex lg:col-span-6 p-5 xl:p-7 items-stretch">
        <div className="relative w-full h-full min-h-[640px] rounded-[28px] overflow-hidden bg-gradient-to-br from-[#081226] via-[#0d1f42] to-[#08101f] shadow-2xl">
          {!heroImgFailed ? (
            <img
              src={authCartoonImg}
              alt="Smiling character chatting on a smartphone"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#0b1933] via-[#0f2c59] to-[#091426]">
              <MessageSquare className="w-24 h-24 text-white/20" />
            </div>
          )}

          {/* Measured scrims for crisp brand legibility */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/55 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/70 via-black/25 to-transparent"
          />

          <div className="relative z-10 h-full flex flex-col justify-between p-8">
            <div className="flex items-center gap-3">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center text-white shadow-lg"
                style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
              >
                <MessageSquare className="w-5 h-5" />
              </div>
              <span className="text-xl font-bold tracking-tight text-white">ChezaDM</span>
            </div>

            <p className="text-2xl xl:text-[28px] font-bold tracking-tight text-white leading-tight max-w-xs [text-wrap:balance]">
              Private chat. Your circle.
            </p>
          </div>
        </div>
      </aside>

      {/* Right Interactive App Auth Panel (Desktop) / Full-Screen App Auth (Mobile) */}
      <main className="lg:col-span-6 flex flex-col justify-center items-center px-5 py-8 sm:px-8 lg:px-12 min-h-full">
        <div className="w-full max-w-[380px] space-y-6 my-auto">
          {/* Compact App Mark (Mobile Only — Desktop already shows it on the canvas) */}
          <div className="flex flex-col items-center gap-2.5 lg:hidden">
            <div
              className="w-14 h-14 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-blue-500/20"
              style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
            >
              <MessageSquare className="w-7 h-7" />
            </div>
            <span className={`text-xl font-bold tracking-tight ${t.text}`}>ChezaDM</span>
          </div>

          {/* Primary Segmented Switch: Sign In / Sign Up */}
          {(authMode === 'signin' || authMode === 'register') && (
            <div
              role="tablist"
              aria-label="Auth mode"
              className={`grid grid-cols-2 gap-1 p-1 rounded-2xl ${
                t.isDark ? 'bg-slate-900/90' : 'bg-slate-100'
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'signin'}
                onClick={() => switchMode('signin')}
                className={`min-h-[44px] rounded-xl text-sm font-semibold transition-all whitespace-nowrap ${
                  authMode === 'signin'
                    ? t.isDark
                      ? 'bg-slate-800 text-white shadow-sm'
                      : 'bg-white text-slate-900 shadow-sm'
                    : `${t.muted} hover:opacity-90`
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'register'}
                onClick={() => switchMode('register')}
                className={`min-h-[44px] rounded-xl text-sm font-semibold transition-all whitespace-nowrap ${
                  authMode === 'register'
                    ? t.isDark
                      ? 'bg-slate-800 text-white shadow-sm'
                      : 'bg-white text-slate-900 shadow-sm'
                    : `${t.muted} hover:opacity-90`
                }`}
              >
                Sign Up
              </button>
            </div>
          )}

          {/* SIGN IN */}
          {authMode === 'signin' && (
            <form onSubmit={handleSignInSubmit} className="space-y-3.5">
              <div className="relative">
                <AtSign
                  className={`w-4 h-4 ${t.muted} absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none`}
                />
                <input
                  id="signin-identifier"
                  type="text"
                  required
                  autoComplete="username"
                  aria-label="Username or email"
                  placeholder="Username or email"
                  value={signInIdentifier}
                  onChange={(e) => setSignInIdentifier(e.target.value)}
                  className={`${inputBase} pl-11 pr-4`}
                />
              </div>

              <div className="relative">
                <Lock
                  className={`w-4 h-4 ${t.muted} absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none`}
                />
                <input
                  id="signin-password"
                  type={showSignInPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  aria-label="Password"
                  placeholder="Password"
                  value={signInPassword}
                  onChange={(e) => setSignInPassword(e.target.value)}
                  className={`${inputBase} pl-11 pr-12`}
                />
                <button
                  type="button"
                  onClick={() => setShowSignInPassword((prev) => !prev)}
                  aria-label={showSignInPassword ? 'Hide password' : 'Show password'}
                  className={`absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl ${t.muted}`}
                >
                  {showSignInPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex justify-end -mt-1">
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="min-h-[36px] px-1 text-xs font-semibold text-[var(--cheza-accent,#007BFF)] hover:underline"
                >
                  Forgot?
                </button>
              </div>

              {activeError && (
                <div role="alert" className={errorBannerClass}>
                  {activeError}
                </div>
              )}

              <button
                type="submit"
                disabled={signInBusy}
                className={primaryBtnClass}
                style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
              >
                {signInBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>Sign In</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* SIGN UP */}
          {authMode === 'register' && (
            <form onSubmit={handleRegisterSubmit} className="space-y-3">
              <div className="relative">
                <User
                  className={`w-4 h-4 ${t.muted} absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none`}
                />
                <input
                  id="reg-name"
                  type="text"
                  required
                  maxLength={40}
                  autoComplete="name"
                  aria-label="Full name"
                  placeholder="Name"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  className={`${inputBase} pl-11 pr-4`}
                />
              </div>

              <div className="relative">
                <AtSign
                  className={`w-4 h-4 ${t.muted} absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none`}
                />
                <input
                  id="reg-username"
                  type="text"
                  required
                  maxLength={24}
                  autoComplete="username"
                  aria-label="Username"
                  placeholder="Username"
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value)}
                  className={`${inputBase} pl-11 pr-4`}
                />
              </div>

              <div className="relative">
                <Mail
                  className={`w-4 h-4 ${t.muted} absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none`}
                />
                <input
                  id="reg-email"
                  type="email"
                  required
                  maxLength={120}
                  autoComplete="email"
                  aria-label="Email"
                  placeholder="Email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  className={`${inputBase} pl-11 pr-4`}
                />
              </div>

              <div className="relative">
                <Lock
                  className={`w-4 h-4 ${t.muted} absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none`}
                />
                <input
                  id="reg-password"
                  type={showRegPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  maxLength={128}
                  autoComplete="new-password"
                  aria-label="Password"
                  placeholder="Password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  className={`${inputBase} pl-11 pr-12`}
                />
                <button
                  type="button"
                  onClick={() => setShowRegPassword((prev) => !prev)}
                  aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                  className={`absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl ${t.muted}`}
                >
                  {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {activeError && (
                <div role="alert" className={errorBannerClass}>
                  {activeError}
                </div>
              )}

              <button
                type="submit"
                className={primaryBtnClass}
                style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
              >
                <span>Create Account</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {/* FORGOT PASSWORD */}
          {authMode === 'forgot' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className={`min-h-[44px] -ml-2 px-2 rounded-xl inline-flex items-center gap-1.5 text-sm font-semibold ${t.text} ${
                    t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                  }`}
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back</span>
                </button>
                <span className={`text-xs font-medium tabular-nums ${t.muted}`}>
                  {resetStep === 'email' ? '1 / 3' : resetStep === 'otp' ? '2 / 3' : '3 / 3'}
                </span>
              </div>

              {resetStep === 'email' && (
                <form onSubmit={handleSendResetOtp} className="space-y-4">
                  <h2 className={`text-xl font-bold tracking-tight ${t.text}`}>Reset password</h2>
                  <div className="relative">
                    <Mail
                      className={`w-4 h-4 ${t.muted} absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none`}
                    />
                    <input
                      id="reset-email"
                      type="email"
                      required
                      autoComplete="email"
                      aria-label="Account email"
                      placeholder="Email"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      className={`${inputBase} pl-11 pr-4`}
                    />
                  </div>
                  {activeError && (
                    <div role="alert" className={errorBannerClass}>
                      {activeError}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={resetBusy}
                    className={primaryBtnClass}
                    style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                  >
                    {resetBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Send Code</span>}
                  </button>
                </form>
              )}

              {resetStep === 'otp' && (
                <form onSubmit={handleVerifyResetOtp} className="space-y-4">
                  <div className="space-y-1">
                    <h2 className={`text-xl font-bold tracking-tight ${t.text}`}>Enter code</h2>
                    <p className={`text-xs truncate ${t.muted}`}>{resetEmail.trim()}</p>
                  </div>
                  <input
                    id="reset-otp"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    aria-label="6-digit code"
                    placeholder="000000"
                    value={resetOtp}
                    onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className={`${inputBase} px-4 text-center font-mono text-2xl font-bold tracking-[0.35em] tabular-nums`}
                  />
                  {infoMessage && <div className={infoBannerClass}>{infoMessage}</div>}
                  {activeError && (
                    <div role="alert" className={errorBannerClass}>
                      {activeError}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={resetBusy || resetOtp.length !== 6}
                    className={primaryBtnClass}
                    style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                  >
                    {resetBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Verify</span>}
                  </button>
                  <div className="flex items-center justify-center">
                    <button
                      type="button"
                      disabled={resetBusy || resendCooldownSec > 0}
                      onClick={() => void handleSendResetOtp()}
                      className="min-h-[44px] px-3 text-xs font-semibold text-[var(--cheza-accent,#007BFF)] disabled:opacity-50 hover:underline tabular-nums"
                    >
                      {resendCooldownSec > 0 ? `Resend in ${resendCooldownSec}s` : 'Resend'}
                    </button>
                  </div>
                </form>
              )}

              {resetStep === 'password' && (
                <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
                  <h2 className={`text-xl font-bold tracking-tight ${t.text}`}>New password</h2>
                  <div className="relative">
                    <Lock
                      className={`w-4 h-4 ${t.muted} absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none`}
                    />
                    <input
                      id="reset-new-pw"
                      type={showResetPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      maxLength={128}
                      autoComplete="new-password"
                      aria-label="New password"
                      placeholder="New password"
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      className={`${inputBase} pl-11 pr-12`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPassword((prev) => !prev)}
                      aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                      className={`absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl ${t.muted}`}
                    >
                      {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <div className="relative">
                    <Lock
                      className={`w-4 h-4 ${t.muted} absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none`}
                    />
                    <input
                      id="reset-confirm-pw"
                      type={showResetPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      maxLength={128}
                      autoComplete="new-password"
                      aria-label="Confirm password"
                      placeholder="Confirm password"
                      value={resetConfirmPassword}
                      onChange={(e) => setResetConfirmPassword(e.target.value)}
                      className={`${inputBase} pl-11 pr-4`}
                    />
                  </div>
                  {activeError && (
                    <div role="alert" className={errorBannerClass}>
                      {activeError}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={resetBusy}
                    className={primaryBtnClass}
                    style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                  >
                    {resetBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <KeyRound className="w-4 h-4" />
                        <span>Update Password</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* GUEST */}
          {authMode === 'guest' && (
            <form onSubmit={handleGuestSubmit} className="space-y-4">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className={`min-h-[44px] -ml-2 px-2 rounded-xl inline-flex items-center gap-1.5 text-sm font-semibold ${t.text} ${
                  t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                }`}
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              <h2 className={`text-xl font-bold tracking-tight ${t.text}`}>Continue as guest</h2>

              <input
                id="guest-nickname"
                type="text"
                required
                maxLength={40}
                aria-label="Nickname"
                placeholder="Nickname"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                className={`${inputBase} px-4`}
              />

              {activeError && (
                <div role="alert" className={errorBannerClass}>
                  {activeError}
                </div>
              )}

              <button
                type="submit"
                className={primaryBtnClass}
                style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
              >
                <span>Enter</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {/* POST-SIGN-IN STEP-UP: PASSKEY OR 2FA CODE */}
          {authMode === '2fa' && (
            <div className="space-y-5">
              <button
                type="button"
                onClick={() => {
                  setChallengeToken('');
                  setTwoFactorCode('');
                  switchMode('signin');
                }}
                className={`min-h-[44px] -ml-2 px-2 rounded-xl inline-flex items-center gap-1.5 text-sm font-semibold ${t.text} ${
                  t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                }`}
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              <div className="space-y-1">
                <h2 className={`text-xl font-bold tracking-tight ${t.text}`}>Verify it&apos;s you</h2>
                {challengePreview && (
                  <p className={`text-xs truncate ${t.muted}`}>{challengePreview}</p>
                )}
              </div>

              {bothVerifyMethods && (
                <div
                  role="tablist"
                  aria-label="Verification method"
                  className={`grid grid-cols-2 gap-1 p-1 rounded-2xl ${
                    t.isDark ? 'bg-slate-900/90' : 'bg-slate-100'
                  }`}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeVerifyMethod === 'passkey'}
                    onClick={() => {
                      setFormError(null);
                      setActiveVerifyMethod('passkey');
                    }}
                    className={`min-h-[44px] rounded-xl text-sm font-semibold transition-all whitespace-nowrap ${
                      activeVerifyMethod === 'passkey'
                        ? t.isDark
                          ? 'bg-slate-800 text-white shadow-sm'
                          : 'bg-white text-slate-900 shadow-sm'
                        : `${t.muted} hover:opacity-90`
                    }`}
                  >
                    Passkey
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeVerifyMethod === 'totp'}
                    onClick={() => {
                      setFormError(null);
                      setActiveVerifyMethod('totp');
                    }}
                    className={`min-h-[44px] rounded-xl text-sm font-semibold transition-all whitespace-nowrap ${
                      activeVerifyMethod === 'totp'
                        ? t.isDark
                          ? 'bg-slate-800 text-white shadow-sm'
                          : 'bg-white text-slate-900 shadow-sm'
                        : `${t.muted} hover:opacity-90`
                    }`}
                  >
                    2FA Code
                  </button>
                </div>
              )}

              {activeVerifyMethod === 'passkey' && verifyMethods.passkey ? (
                <div className="space-y-4 pt-1">
                  <div className="flex justify-center py-4">
                    <div
                      className={`w-20 h-20 rounded-3xl flex items-center justify-center ${
                        t.isDark ? 'bg-blue-500/12' : 'bg-blue-50'
                      }`}
                    >
                      <Fingerprint className="w-10 h-10 text-[var(--cheza-accent,#007BFF)]" />
                    </div>
                  </div>

                  {activeError && (
                    <div role="alert" className={errorBannerClass}>
                      {activeError}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={verifyBusy}
                    onClick={() => void handleStepUpPasskey()}
                    className={primaryBtnClass}
                    style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                  >
                    {verifyBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <Fingerprint className="w-4 h-4" />
                        <span>Verify with Passkey</span>
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <form onSubmit={handleTwoFactorSubmit} className="space-y-4">
                  <input
                    id="two-factor-code"
                    type="text"
                    autoComplete="one-time-code"
                    required
                    maxLength={12}
                    aria-label="Authenticator or backup code"
                    placeholder="123456"
                    value={twoFactorCode}
                    onChange={(e) => setTwoFactorCode(e.target.value)}
                    className={`${inputBase} px-4 text-center font-mono text-xl font-bold tracking-[0.25em] tabular-nums`}
                  />

                  {activeError && (
                    <div role="alert" className={errorBannerClass}>
                      {activeError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={verifyBusy || !twoFactorCode.trim()}
                    className={primaryBtnClass}
                    style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                  >
                    {verifyBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Verify</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Social / Passkey / Guest Actions */}
          {(authMode === 'signin' || authMode === 'register') && (
            <div className="space-y-4 pt-1">
              <div className="flex items-center gap-3">
                <div className={`flex-1 border-t ${t.border}`} />
                <span className={`text-xs ${t.muted}`}>or</span>
                <div className={`flex-1 border-t ${t.border}`} />
              </div>

              <div className={authMode === 'signin' ? 'grid grid-cols-3 gap-2.5' : 'grid grid-cols-2 gap-2.5'}>
                <button
                  type="button"
                  disabled={oauthBusy !== null}
                  onClick={() => void handleOAuthLogin('google')}
                  aria-label="Continue with Google"
                  className={`min-h-[48px] px-3 rounded-2xl border ${t.border} ${
                    t.isDark ? 'bg-slate-900/75 hover:bg-slate-900' : 'bg-white hover:bg-slate-50'
                  } text-xs font-semibold ${t.text} flex items-center justify-center gap-2 transition-colors disabled:opacity-55 whitespace-nowrap`}
                >
                  {oauthBusy === 'google' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <GoogleMark className="w-4 h-4 shrink-0" />
                  )}
                  <span className={authMode === 'signin' ? 'hidden sm:inline' : ''}>Google</span>
                </button>

                <button
                  type="button"
                  disabled={oauthBusy !== null}
                  onClick={() => void handleOAuthLogin('github')}
                  aria-label="Continue with GitHub"
                  className={`min-h-[48px] px-3 rounded-2xl border ${t.border} ${
                    t.isDark ? 'bg-slate-900/75 hover:bg-slate-900' : 'bg-white hover:bg-slate-50'
                  } text-xs font-semibold ${t.text} flex items-center justify-center gap-2 transition-colors disabled:opacity-55 whitespace-nowrap`}
                >
                  {oauthBusy === 'github' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <GitHubMark className="w-4 h-4 shrink-0" />
                  )}
                  <span className={authMode === 'signin' ? 'hidden sm:inline' : ''}>GitHub</span>
                </button>

                {authMode === 'signin' && (
                  <button
                    type="button"
                    disabled={oauthBusy !== null}
                    onClick={() => void handlePasskeyLogin()}
                    aria-label="Sign in with Passkey"
                    className={`min-h-[48px] px-3 rounded-2xl border ${t.border} ${
                      t.isDark ? 'bg-slate-900/75 hover:bg-slate-900' : 'bg-white hover:bg-slate-50'
                    } text-xs font-semibold ${t.text} flex items-center justify-center gap-2 transition-colors disabled:opacity-55 whitespace-nowrap`}
                  >
                    {oauthBusy === 'passkey' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Fingerprint className="w-4 h-4 shrink-0 text-[var(--cheza-accent,#007BFF)]" />
                    )}
                    <span className="hidden sm:inline">Passkey</span>
                  </button>
                )}
              </div>

              <div className="flex items-center justify-center gap-4 pt-1">
                <button
                  type="button"
                  onClick={() => switchMode('guest')}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-medium ${t.muted} hover:underline transition-colors`}
                >
                  Guest
                </button>
              </div>
            </div>
          )}

          <div className="flex justify-center pt-1">
            <PWAInstallButton variant="compact" />
          </div>
        </div>
      </main>
    </div>
  );
};
