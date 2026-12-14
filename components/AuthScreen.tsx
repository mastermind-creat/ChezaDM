import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  CheckCircle2,
  Eye,
  EyeOff,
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

type AuthMode = 'signin' | 'register' | 'forgot' | 'guest';
type ResetStep = 'email' | 'otp' | 'password';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,24}$/;

export const AuthScreen: React.FC = () => {
  const {
    registerAccount,
    signIn,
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

  const handleSignInSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setInfoMessage(null);
    const cleanId = signInIdentifier.trim();
    if (!cleanId || !signInPassword) {
      setFormError('Enter your username or email and password.');
      return;
    }
    triggerHaptic('light');
    signIn(cleanId, signInPassword);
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
                  className="w-full min-h-[48px] py-3 px-5 rounded-2xl text-white font-semibold text-sm shadow-lg transition-all active:scale-[0.99] flex items-center justify-center gap-2 hover:brightness-110"
                  style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                >
                  <span>Sign In</span>
                  <ArrowRight className="w-4 h-4" />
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

            {(authMode === 'signin' || authMode === 'register') && (
              <div className={`pt-3 border-t ${t.border} flex items-center justify-center`}>
                <button
                  type="button"
                  onClick={() => switchMode('guest')}
                  className={`min-h-[44px] px-3 rounded-xl text-xs font-medium ${t.muted} hover:underline transition-colors`}
                >
                  Continue as guest without an account
                </button>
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
