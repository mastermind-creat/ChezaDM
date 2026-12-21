import React, { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  MotionConfig,
  useMotionValue,
  useSpring,
} from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Check,
  Copy,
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
import { TurnstileWidget } from './TurnstileWidget';
import { triggerHaptic } from '../utils/haptics';
import {
  AUTH_ATMOSPHERE,
  AUTH_SLIDES,
  AUTH_THEME_ORDER,
  AuthBackdrop,
  AuthHeroCanvas,
  AuthThemeSwitch,
  useAuthStoryCarousel,
} from './AuthVisualStage';

type AuthMode = 'signin' | 'register' | 'forgot' | 'guest' | '2fa' | 'admin_pw' | 'admin_2fa' | 'admin_recovery';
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

const PANEL_TRANSITION = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -10 },
  transition: { duration: 0.24, ease: [0.16, 1, 0.3, 1] as const },
};

export const AuthScreen: React.FC = () => {
  const {
    registerAccount,
    signIn,
    completeTwoFactorLogin,
    completeAdminPasswordChange,
    completeAdminTwoFactorSetup,
    finalizePendingAdminSession,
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
    setAppTheme,
  } = useApp();

  const t = THEMES[theme];
  const atm = AUTH_ATMOSPHERE[theme] || AUTH_ATMOSPHERE.dark;
  const carousel = useAuthStoryCarousel(theme);
  const [capsLockOn, setCapsLockOn] = useState(false);

  const handlePasswordKeyEvent = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  // Smooth spring-driven pointer coordinates for GPU parallax (zero React re-renders!)
  const rawPointerX = useMotionValue(0);
  const rawPointerY = useMotionValue(0);
  const pointerX = useSpring(rawPointerX, { stiffness: 120, damping: 24, mass: 0.6 });
  const pointerY = useSpring(rawPointerY, { stiffness: 120, damping: 24, mass: 0.6 });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    rawPointerX.set(Math.max(-1, Math.min(1, nx)));
    rawPointerY.set(Math.max(-1, Math.min(1, ny)));
  };

  const handlePointerLeave = () => {
    rawPointerX.set(0);
    rawPointerY.set(0);
  };

  const handleCycleTheme = () => {
    triggerHaptic('selection');
    const idx = AUTH_THEME_ORDER.indexOf(theme);
    const next = AUTH_THEME_ORDER[(idx + 1) % AUTH_THEME_ORDER.length];
    setAppTheme(next);
  };

  const [authMode, setAuthMode] = useState<AuthMode>('signin');
  const [formError, setFormError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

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

  // Cloudflare Turnstile (web anti-bot verification)
  const [turnstileConfig, setTurnstileConfig] = useState<{
    enabled: boolean;
    siteKey: string | null;
  }>({ enabled: false, siteKey: null });
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const turnstileActive = Boolean(turnstileConfig.enabled && turnstileConfig.siteKey);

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

  // Admin first-login onboarding state (forced password change -> mandatory 2FA -> 10 recovery codes)
  const [adminNewPw, setAdminNewPw] = useState('');
  const [adminConfirmPw, setAdminConfirmPw] = useState('');
  const [adminShowPw, setAdminShowPw] = useState(false);
  const [adminTotpSecret, setAdminTotpSecret] = useState('');
  const [adminQrDataUrl, setAdminQrDataUrl] = useState('');
  const [adminEnrollCode, setAdminEnrollCode] = useState('');
  const [adminRecoveryCodes, setAdminRecoveryCodes] = useState<string[]>([]);
  const [adminPendingSession, setAdminPendingSession] = useState<Record<string, unknown> | null>(null);
  const [adminCopiedKey, setAdminCopiedKey] = useState(false);
  const [adminCopiedCodes, setAdminCopiedCodes] = useState(false);
  const [adminOnboardingBusy, setAdminOnboardingBusy] = useState(false);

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
    let active = true;
    fetch('/api/auth/providers', {
      credentials: 'include',
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.turnstile) return;
        const enabled = Boolean(data.turnstile.enabled && data.turnstile.siteKey);
        const siteKey =
          typeof data.turnstile.siteKey === 'string' && data.turnstile.siteKey.trim()
            ? data.turnstile.siteKey.trim()
            : null;
        setTurnstileConfig({ enabled, siteKey });
      })
      .catch(() => {
        // Keep Turnstile disabled on provider fetch error; server enforces if configured.
      });
    return () => {
      active = false;
    };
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
    setTurnstileToken('');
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
    if (turnstileActive && !turnstileToken) {
      setFormError('Please complete the verification check.');
      return;
    }
    triggerHaptic('light');
    setSignInBusy(true);
    try {
      const result = await signIn(
        cleanId,
        signInPassword,
        turnstileActive ? turnstileToken : undefined
      );
      if ('requiresAdminOnboarding' in result && result.requiresAdminOnboarding) {
        const preview = result.userPreview?.username
          ? `@${result.userPreview.username}`
          : result.userPreview?.name || cleanId;
        setChallengeToken(result.challengeToken);
        setChallengePreview(preview);
        setFormError(null);
        setInfoMessage(null);
        if (result.step === 'SETUP_2FA') {
          setAdminTotpSecret(result.secret || '');
          setAdminQrDataUrl(result.qrDataUrl || '');
          setAdminEnrollCode('');
          setAuthMode('admin_2fa');
        } else {
          setAdminNewPw('');
          setAdminConfirmPw('');
          setAuthMode('admin_pw');
        }
        return;
      }
      if ('requiresTwoFactor' in result && result.requiresTwoFactor) {
        const preview = result.userPreview?.username
          ? `@${result.userPreview.username}`
          : result.userPreview?.name || cleanId;
        enterStepUp(result.challengeToken, preview, result.methods);
      }
    } finally {
      setSignInBusy(false);
      if (turnstileActive) {
        setTurnstileToken('');
        setTurnstileResetKey((prev) => prev + 1);
      }
    }
  };

  const handleAdminPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (adminNewPw.length < 12) {
      setFormError('Admin password must be at least 12 characters.');
      return;
    }
    if (adminNewPw !== adminConfirmPw) {
      setFormError('Passwords do not match.');
      return;
    }
    setAdminOnboardingBusy(true);
    try {
      const next = await completeAdminPasswordChange(challengeToken, adminNewPw, adminConfirmPw);
      if (next.nextStep === 'SETUP_2FA') {
        setChallengeToken(next.challengeToken);
        setAdminTotpSecret(next.secret);
        setAdminQrDataUrl(next.qrDataUrl);
        setAdminEnrollCode('');
        setAuthMode('admin_2fa');
      } else if (next.nextStep === 'VERIFY_2FA') {
        enterStepUp(next.challengeToken, challengePreview, next.methods);
      }
    } catch (err: any) {
      setFormError(err?.message || 'Unable to update password.');
    } finally {
      setAdminOnboardingBusy(false);
    }
  };

  const handleAdminEnroll2faSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!adminEnrollCode.trim()) {
      setFormError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    setAdminOnboardingBusy(true);
    try {
      const res = await completeAdminTwoFactorSetup(challengeToken, adminEnrollCode);
      setAdminRecoveryCodes(res.backupCodes);
      setAdminPendingSession(res.sessionPayload);
      setAdminCopiedCodes(false);
      setAuthMode('admin_recovery');
    } catch (err: any) {
      setFormError(err?.message || 'Invalid authenticator code.');
    } finally {
      setAdminOnboardingBusy(false);
    }
  };

  const handleFinishAdminOnboarding = async () => {
    if (!adminPendingSession) return;
    setAdminOnboardingBusy(true);
    try {
      await finalizePendingAdminSession(adminPendingSession);
    } finally {
      setAdminOnboardingBusy(false);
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

  const handleRegisterSubmit = async (e: React.FormEvent) => {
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
    if (turnstileActive && !turnstileToken) {
      setFormError('Please complete the verification check.');
      return;
    }

    triggerHaptic('light');
    try {
      await registerAccount({
        name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        password: regPassword,
        ...(turnstileActive ? { turnstileToken } : {}),
      });
    } finally {
      if (turnstileActive) {
        setTurnstileToken('');
        setTurnstileResetKey((prev) => prev + 1);
      }
    }
  };

  const handleGuestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setInfoMessage(null);
    const clean = guestName.trim();
    if (!clean) {
      setFormError('Enter a nickname.');
      return;
    }
    if (turnstileActive && !turnstileToken) {
      setFormError('Please complete the verification check.');
      return;
    }
    triggerHaptic('light');
    try {
      await login(clean, undefined, turnstileActive ? turnstileToken : undefined);
    } finally {
      if (turnstileActive) {
        setTurnstileToken('');
        setTurnstileResetKey((prev) => prev + 1);
      }
    }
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
    if (turnstileActive && !turnstileToken) {
      setFormError('Please complete the verification check.');
      return;
    }

    setResetBusy(true);
    try {
      const res = await requestPasswordResetOtp(
        cleanEmail,
        turnstileActive ? turnstileToken : undefined
      );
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
      if (turnstileActive) {
        setTurnstileToken('');
        setTurnstileResetKey((prev) => prev + 1);
      }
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
  const bothVerifyMethods = verifyMethods.passkey && verifyMethods.totp;
  const regPasswordScore =
    regPassword.length === 0
      ? 0
      : regPassword.length >= 10 && /[A-Z]/.test(regPassword) && /[\d\W]/.test(regPassword)
        ? 3
        : regPassword.length >= 6
          ? 2
          : 1;

  const inputBase = `w-full min-h-[48px] rounded-2xl border text-[15px] font-medium outline-none transition-all duration-200 backdrop-blur-md ${
    atm.isDark
      ? 'bg-slate-950/45 border-white/10 text-white placeholder:text-slate-400/75 focus:bg-slate-950/70 focus:border-white/30'
      : 'bg-white/65 border-slate-900/10 text-slate-900 placeholder:text-slate-500/75 focus:bg-white/95 focus:border-slate-900/25'
  }`;

  const socialBtnBase = `min-h-[48px] px-3 rounded-2xl border backdrop-blur-md text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-55 whitespace-nowrap ${
    atm.isDark
      ? 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-slate-100'
      : 'bg-white/75 hover:bg-white border-slate-900/10 text-slate-800 shadow-sm'
  }`;

  const errorBannerClass = atm.isDark
    ? 'rounded-2xl border border-rose-500/35 bg-rose-500/15 backdrop-blur-md px-3.5 py-2.5 text-xs font-medium text-rose-200'
    : 'rounded-2xl border border-rose-200 bg-rose-50/90 backdrop-blur-md px-3.5 py-2.5 text-xs font-medium text-rose-700';

  const infoBannerClass = atm.isDark
    ? 'rounded-2xl border border-emerald-500/35 bg-emerald-500/15 backdrop-blur-md px-3.5 py-2.5 text-xs font-medium text-emerald-200'
    : 'rounded-2xl border border-emerald-200 bg-emerald-50/90 backdrop-blur-md px-3.5 py-2.5 text-xs font-medium text-emerald-700';

  const primaryBtnClass =
    'w-full min-h-[50px] py-3 px-5 rounded-2xl text-white font-semibold text-sm transition-all disabled:opacity-60 flex items-center justify-center gap-2 hover:brightness-110 shadow-xl';

  return (
    <MotionConfig reducedMotion="user">
      <div
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className={`relative min-h-full w-full overflow-y-auto overflow-x-hidden ${t.text} grid grid-cols-1 lg:grid-cols-12`}
      >
        {/* Dynamic Theme-Reactive Animated Parallax Backdrop */}
        <AuthBackdrop
          theme={theme}
          activeSlide={carousel.slide}
          pointerX={pointerX}
          pointerY={pointerY}
        />

        {/* Sleek Top-Right Theme Switcher */}
        <AuthThemeSwitch theme={theme} onCycleTheme={handleCycleTheme} />

        {/* Desktop Left Auto-Transitioning Photorealistic Parallax Showcase Canvas */}
        <AuthHeroCanvas
          theme={theme}
          slideIndex={carousel.slideIndex}
          slide={carousel.slide}
          isPaused={carousel.isPaused}
          onSelectSlide={carousel.goTo}
          onPrev={carousel.prev}
          onNext={carousel.next}
          onTogglePause={carousel.togglePause}
          onHoverChange={carousel.setIsPaused}
          pointerX={pointerX}
          pointerY={pointerY}
        />

        {/* Right Interactive Frosted-Glass App Auth Panel */}
        <main className="relative z-10 lg:col-span-6 flex flex-col justify-center items-center px-5 py-10 sm:px-8 lg:px-12 min-h-full">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-[400px] my-auto"
          >
            {/* Compact App Mark + Styled Mobile Headline + Animated Follow-Up (Mobile Only) */}
            <motion.div
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col items-center text-center gap-2 mb-6 lg:hidden"
            >
              <div
                className="w-[52px] h-[52px] rounded-2xl flex items-center justify-center text-white shadow-xl ring-1 ring-white/25 transition-colors duration-500"
                style={{
                  backgroundColor: atm.accentHex,
                  boxShadow: `0 14px 36px -10px ${atm.accentHex}`,
                }}
              >
                <MessageSquare className="w-6 h-6" />
              </div>
              <span className={`text-lg font-bold tracking-tight ${t.text}`}>ChezaDM</span>
              <p className="text-[19px] font-extrabold tracking-[-0.025em] leading-tight">
                <span className={t.text}>Private chat. </span>
                <span
                  className="bg-clip-text text-transparent"
                  style={{
                    backgroundImage: atm.isDark
                      ? `linear-gradient(100deg, #FFFFFF 0%, ${atm.accentGlowHex} 70%, #FFFFFF 100%)`
                      : `linear-gradient(100deg, ${atm.accentHex} 0%, ${atm.accentGlowHex} 100%)`,
                  }}
                >
                  Your Circle.
                </span>
              </p>
              <div className="min-h-[18px] flex items-center justify-center">
                <AnimatePresence mode="wait">
                  <motion.span
                    key={`mobile-follow-${carousel.slide.id}`}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.35 }}
                    className={`text-xs font-medium ${t.muted}`}
                  >
                    {carousel.slide.followUp}
                  </motion.span>
                </AnimatePresence>
              </div>
              <div className="flex items-center gap-1.5 pt-0.5" aria-hidden="true">
                {AUTH_SLIDES.map((s, idx) => (
                  <span
                    key={s.id}
                    className="h-1 rounded-full transition-all duration-500"
                    style={{
                      width: idx === carousel.slideIndex ? 16 : 5,
                      backgroundColor:
                        idx === carousel.slideIndex
                          ? atm.accentHex
                          : atm.isDark
                            ? 'rgba(255,255,255,0.2)'
                            : 'rgba(15,23,42,0.18)',
                    }}
                  />
                ))}
              </div>
            </motion.div>

            {/* Single-Elevation Frosted Glass Form Surface */}
            <div
              className={`rounded-[28px] p-5 sm:p-7 backdrop-blur-2xl border space-y-5 transition-colors duration-500 ${
                atm.isDark
                  ? 'bg-slate-900/42 border-white/[0.11] shadow-[0_24px_70px_-24px_rgba(0,0,0,0.65)]'
                  : 'bg-white/62 border-white/80 shadow-[0_24px_60px_-24px_rgba(15,23,42,0.16)]'
              }`}
            >
              {/* Primary Segmented Switch with Sliding Spring Pill */}
              {(authMode === 'signin' || authMode === 'register') && (
                <div
                  role="tablist"
                  aria-label="Auth mode"
                  className={`relative grid grid-cols-2 gap-1 p-1 rounded-2xl ${
                    atm.isDark ? 'bg-black/30' : 'bg-slate-900/[0.06]'
                  }`}
                >
                  {(['signin', 'register'] as const).map((mode) => {
                    const selected = authMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => switchMode(mode)}
                        className={`relative min-h-[44px] rounded-xl text-sm font-semibold transition-colors whitespace-nowrap z-10 ${
                          selected
                            ? atm.isDark
                              ? 'text-white'
                              : 'text-slate-900'
                            : `${t.muted} hover:opacity-90`
                        }`}
                      >
                        {selected && (
                          <motion.span
                            layoutId="auth-mode-thumb"
                            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                            className={`absolute inset-0 -z-10 rounded-xl shadow-sm ${
                              atm.isDark ? 'bg-white/14' : 'bg-white'
                            }`}
                          />
                        )}
                        {mode === 'signin' ? 'Sign In' : 'Sign Up'}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Smooth Animated Form View Transitions */}
              <AnimatePresence mode="wait">
                {authMode === 'signin' && (
                  <motion.form
                    key="signin"
                    {...PANEL_TRANSITION}
                    onSubmit={handleSignInSubmit}
                    className="space-y-3.5"
                  >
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
                        onKeyUp={handlePasswordKeyEvent}
                        onKeyDown={handlePasswordKeyEvent}
                        onBlur={() => setCapsLockOn(false)}
                        className={`${inputBase} pl-11 pr-12`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowSignInPassword((prev) => !prev)}
                        aria-label={showSignInPassword ? 'Hide password' : 'Show password'}
                        className={`absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl ${t.muted}`}
                      >
                        {showSignInPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>

                    <div className="flex items-center justify-between -mt-1">
                      <span className={`text-[11px] font-medium ${capsLockOn ? 'text-amber-400' : 'opacity-0'}`}>
                        Caps Lock on
                      </span>
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="min-h-[34px] px-1 text-xs font-semibold hover:underline"
                        style={{ color: atm.accentHex }}
                      >
                        Forgot?
                      </button>
                    </div>

                    {turnstileActive && turnstileConfig.siteKey && (
                      <TurnstileWidget
                        siteKey={turnstileConfig.siteKey}
                        action="login"
                        isDark={atm.isDark}
                        resetKey={turnstileResetKey}
                        onTokenChange={setTurnstileToken}
                      />
                    )}

                    <AnimatePresence>
                      {activeError && (
                        <motion.div
                          key="err-signin"
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          role="alert"
                          className={errorBannerClass}
                        >
                          {activeError}
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <motion.button
                      type="submit"
                      disabled={signInBusy}
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.985 }}
                      className={primaryBtnClass}
                      style={{
                        backgroundColor: atm.accentHex,
                        boxShadow: `0 12px 30px -10px ${atm.accentHex}`,
                      }}
                    >
                      {signInBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <span>Sign In</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </motion.button>
                  </motion.form>
                )}

                {authMode === 'register' && (
                  <motion.form
                    key="register"
                    {...PANEL_TRANSITION}
                    onSubmit={handleRegisterSubmit}
                    className="space-y-3"
                  >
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
                        {showRegPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>

                    {regPasswordScore > 0 && (
                      <div className="flex items-center gap-2 px-1">
                        <div className="flex-1 grid grid-cols-3 gap-1">
                          {[1, 2, 3].map((lvl) => (
                            <span
                              key={lvl}
                              className={`h-1 rounded-full transition-colors duration-300 ${
                                regPasswordScore >= lvl
                                  ? regPasswordScore === 3
                                    ? 'bg-emerald-500'
                                    : regPasswordScore === 2
                                      ? 'bg-amber-400'
                                      : 'bg-rose-400'
                                  : atm.isDark
                                    ? 'bg-white/10'
                                    : 'bg-slate-900/10'
                              }`}
                            />
                          ))}
                        </div>
                        <span className={`text-[11px] font-medium ${t.muted}`}>
                          {regPasswordScore === 3
                            ? 'Strong'
                            : regPasswordScore === 2
                              ? 'Fair'
                              : 'Weak'}
                        </span>
                      </div>
                    )}

                    {turnstileActive && turnstileConfig.siteKey && (
                      <TurnstileWidget
                        siteKey={turnstileConfig.siteKey}
                        action="register"
                        isDark={atm.isDark}
                        resetKey={turnstileResetKey}
                        onTokenChange={setTurnstileToken}
                      />
                    )}

                    <AnimatePresence>
                      {activeError && (
                        <motion.div
                          key="err-reg"
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          role="alert"
                          className={errorBannerClass}
                        >
                          {activeError}
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <motion.button
                      type="submit"
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.985 }}
                      className={primaryBtnClass}
                      style={{
                        backgroundColor: atm.accentHex,
                        boxShadow: `0 12px 30px -10px ${atm.accentHex}`,
                      }}
                    >
                      <span>Create Account</span>
                      <ArrowRight className="w-4 h-4" />
                    </motion.button>
                  </motion.form>
                )}

                {authMode === 'forgot' && (
                  <motion.div key="forgot" {...PANEL_TRANSITION} className="space-y-5">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => switchMode('signin')}
                        className={`min-h-[44px] -ml-2 px-2 rounded-xl inline-flex items-center gap-1.5 text-sm font-semibold ${t.text} ${
                          atm.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                        }`}
                      >
                        <ArrowLeft className="w-4 h-4" />
                        <span>Back</span>
                      </button>
                      <span className={`text-xs font-medium tabular-nums ${t.muted}`}>
                        {resetStep === 'email' ? '1 / 3' : resetStep === 'otp' ? '2 / 3' : '3 / 3'}
                      </span>
                    </div>

                    <AnimatePresence mode="wait">
                      {resetStep === 'email' && (
                        <motion.form
                          key="reset-email"
                          {...PANEL_TRANSITION}
                          onSubmit={handleSendResetOtp}
                          className="space-y-4"
                        >
                          <h2 className={`text-xl font-bold tracking-tight ${t.text}`}>
                            Reset password
                          </h2>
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
                          {turnstileActive && turnstileConfig.siteKey && (
                            <TurnstileWidget
                              siteKey={turnstileConfig.siteKey}
                              action="forgot_password"
                              isDark={atm.isDark}
                              resetKey={turnstileResetKey}
                              onTokenChange={setTurnstileToken}
                            />
                          )}
                          {activeError && (
                            <div role="alert" className={errorBannerClass}>
                              {activeError}
                            </div>
                          )}
                          <motion.button
                            type="submit"
                            disabled={resetBusy}
                            whileTap={{ scale: 0.985 }}
                            className={primaryBtnClass}
                            style={{
                              backgroundColor: atm.accentHex,
                              boxShadow: `0 12px 30px -10px ${atm.accentHex}`,
                            }}
                          >
                            {resetBusy ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <span>Send Code</span>
                            )}
                          </motion.button>
                        </motion.form>
                      )}

                      {resetStep === 'otp' && (
                        <motion.form
                          key="reset-otp"
                          {...PANEL_TRANSITION}
                          onSubmit={handleVerifyResetOtp}
                          className="space-y-4"
                        >
                          <div className="space-y-1">
                            <h2 className={`text-xl font-bold tracking-tight ${t.text}`}>
                              Enter code
                            </h2>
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
                            onChange={(e) =>
                              setResetOtp(e.target.value.replace(/\D/g, '').slice(0, 6))
                            }
                            className={`${inputBase} px-4 text-center font-mono text-2xl font-bold tracking-[0.35em] tabular-nums`}
                          />
                          {infoMessage && <div className={infoBannerClass}>{infoMessage}</div>}
                          {activeError && (
                            <div role="alert" className={errorBannerClass}>
                              {activeError}
                            </div>
                          )}
                          <motion.button
                            type="submit"
                            disabled={resetBusy || resetOtp.length !== 6}
                            whileTap={{ scale: 0.985 }}
                            className={primaryBtnClass}
                            style={{
                              backgroundColor: atm.accentHex,
                              boxShadow: `0 12px 30px -10px ${atm.accentHex}`,
                            }}
                          >
                            {resetBusy ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <span>Verify</span>
                            )}
                          </motion.button>
                          {turnstileActive && turnstileConfig.siteKey && resendCooldownSec === 0 && (
                            <TurnstileWidget
                              siteKey={turnstileConfig.siteKey}
                              action="forgot_password"
                              isDark={atm.isDark}
                              resetKey={turnstileResetKey}
                              onTokenChange={setTurnstileToken}
                            />
                          )}
                          <div className="flex items-center justify-center">
                            <button
                              type="button"
                              disabled={resetBusy || resendCooldownSec > 0}
                              onClick={() => void handleSendResetOtp()}
                              className="min-h-[44px] px-3 text-xs font-semibold disabled:opacity-50 hover:underline tabular-nums"
                              style={{ color: atm.accentHex }}
                            >
                              {resendCooldownSec > 0 ? `Resend in ${resendCooldownSec}s` : 'Resend'}
                            </button>
                          </div>
                        </motion.form>
                      )}

                      {resetStep === 'password' && (
                        <motion.form
                          key="reset-pw"
                          {...PANEL_TRANSITION}
                          onSubmit={handleResetPasswordSubmit}
                          className="space-y-4"
                        >
                          <h2 className={`text-xl font-bold tracking-tight ${t.text}`}>
                            New password
                          </h2>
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
                              {showResetPassword ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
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
                          <motion.button
                            type="submit"
                            disabled={resetBusy}
                            whileTap={{ scale: 0.985 }}
                            className={primaryBtnClass}
                            style={{
                              backgroundColor: atm.accentHex,
                              boxShadow: `0 12px 30px -10px ${atm.accentHex}`,
                            }}
                          >
                            {resetBusy ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <>
                                <KeyRound className="w-4 h-4" />
                                <span>Update Password</span>
                              </>
                            )}
                          </motion.button>
                        </motion.form>
                      )}
                    </AnimatePresence>
                  </motion.div>
                )}

                {authMode === 'guest' && (
                  <motion.form
                    key="guest"
                    {...PANEL_TRANSITION}
                    onSubmit={handleGuestSubmit}
                    className="space-y-4"
                  >
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className={`min-h-[44px] -ml-2 px-2 rounded-xl inline-flex items-center gap-1.5 text-sm font-semibold ${t.text} ${
                        atm.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                      }`}
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Back</span>
                    </button>

                    <h2 className={`text-xl font-bold tracking-tight ${t.text}`}>
                      Continue as guest
                    </h2>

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

                    {turnstileActive && turnstileConfig.siteKey && (
                      <TurnstileWidget
                        siteKey={turnstileConfig.siteKey}
                        action="guest"
                        isDark={atm.isDark}
                        resetKey={turnstileResetKey}
                        onTokenChange={setTurnstileToken}
                      />
                    )}

                    {activeError && (
                      <div role="alert" className={errorBannerClass}>
                        {activeError}
                      </div>
                    )}

                    <motion.button
                      type="submit"
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.985 }}
                      className={primaryBtnClass}
                      style={{
                        backgroundColor: atm.accentHex,
                        boxShadow: `0 12px 30px -10px ${atm.accentHex}`,
                      }}
                    >
                      <span>Enter</span>
                      <ArrowRight className="w-4 h-4" />
                    </motion.button>
                  </motion.form>
                )}

                {authMode === '2fa' && (
                  <motion.div key="2fa" {...PANEL_TRANSITION} className="space-y-5">
                    <button
                      type="button"
                      onClick={() => {
                        setChallengeToken('');
                        setTwoFactorCode('');
                        switchMode('signin');
                      }}
                      className={`min-h-[44px] -ml-2 px-2 rounded-xl inline-flex items-center gap-1.5 text-sm font-semibold ${t.text} ${
                        atm.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                      }`}
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Back</span>
                    </button>

                    <div className="space-y-1">
                      <h2 className={`text-xl font-bold tracking-tight ${t.text}`}>
                        Verify it&apos;s you
                      </h2>
                      {challengePreview && (
                        <p className={`text-xs truncate ${t.muted}`}>{challengePreview}</p>
                      )}
                    </div>

                    {bothVerifyMethods && (
                      <div
                        role="tablist"
                        aria-label="Verification method"
                        className={`relative grid grid-cols-2 gap-1 p-1 rounded-2xl ${
                          atm.isDark ? 'bg-black/30' : 'bg-slate-900/[0.06]'
                        }`}
                      >
                        {(['passkey', 'totp'] as const).map((method) => {
                          const selected = activeVerifyMethod === method;
                          return (
                            <button
                              key={method}
                              type="button"
                              role="tab"
                              aria-selected={selected}
                              onClick={() => {
                                setFormError(null);
                                setActiveVerifyMethod(method);
                              }}
                              className={`relative min-h-[44px] rounded-xl text-sm font-semibold transition-colors whitespace-nowrap z-10 ${
                                selected
                                  ? atm.isDark
                                    ? 'text-white'
                                    : 'text-slate-900'
                                  : `${t.muted} hover:opacity-90`
                              }`}
                            >
                              {selected && (
                                <motion.span
                                  layoutId="verify-method-thumb"
                                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                                  className={`absolute inset-0 -z-10 rounded-xl shadow-sm ${
                                    atm.isDark ? 'bg-white/14' : 'bg-white'
                                  }`}
                                />
                              )}
                              {method === 'passkey' ? 'Passkey' : '2FA Code'}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <AnimatePresence mode="wait">
                      {activeVerifyMethod === 'passkey' && verifyMethods.passkey ? (
                        <motion.div
                          key="verify-passkey"
                          {...PANEL_TRANSITION}
                          className="space-y-4 pt-1"
                        >
                          <div className="flex justify-center py-4">
                            <motion.div
                              animate={{ scale: [1, 1.04, 1] }}
                              transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
                              className={`w-20 h-20 rounded-3xl flex items-center justify-center ring-1 ${
                                atm.isDark
                                  ? 'bg-white/[0.06] ring-white/15'
                                  : 'bg-slate-900/[0.04] ring-slate-900/10'
                              }`}
                            >
                              <Fingerprint
                                className="w-10 h-10"
                                style={{ color: atm.accentHex }}
                              />
                            </motion.div>
                          </div>

                          {activeError && (
                            <div role="alert" className={errorBannerClass}>
                              {activeError}
                            </div>
                          )}

                          <motion.button
                            type="button"
                            disabled={verifyBusy}
                            whileHover={{ scale: 1.01 }}
                            whileTap={{ scale: 0.985 }}
                            onClick={() => void handleStepUpPasskey()}
                            className={primaryBtnClass}
                            style={{
                              backgroundColor: atm.accentHex,
                              boxShadow: `0 12px 30px -10px ${atm.accentHex}`,
                            }}
                          >
                            {verifyBusy ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <>
                                <Fingerprint className="w-4 h-4" />
                                <span>Verify with Passkey</span>
                              </>
                            )}
                          </motion.button>
                        </motion.div>
                      ) : (
                        <motion.form
                          key="verify-totp"
                          {...PANEL_TRANSITION}
                          onSubmit={handleTwoFactorSubmit}
                          className="space-y-4"
                        >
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

                          <motion.button
                            type="submit"
                            disabled={verifyBusy || !twoFactorCode.trim()}
                            whileHover={{ scale: 1.01 }}
                            whileTap={{ scale: 0.985 }}
                            className={primaryBtnClass}
                            style={{
                              backgroundColor: atm.accentHex,
                              boxShadow: `0 12px 30px -10px ${atm.accentHex}`,
                            }}
                          >
                            {verifyBusy ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <>
                                <ShieldCheck className="w-4 h-4" />
                                <span>Verify</span>
                              </>
                            )}
                          </motion.button>
                        </motion.form>
                      )}
                    </AnimatePresence>
                  </motion.div>
                )}

                {authMode === 'admin_pw' && (
                  <motion.form
                    key="admin_pw"
                    {...PANEL_TRANSITION}
                    onSubmit={handleAdminPasswordSubmit}
                    className="space-y-4"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setChallengeToken('');
                        switchMode('signin');
                      }}
                      className={`min-h-[44px] -ml-2 px-2 rounded-xl inline-flex items-center gap-1.5 text-sm font-semibold ${t.text} ${
                        atm.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                      }`}
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Back</span>
                    </button>

                    <div className="space-y-1">
                      <h2 className={`text-xl font-bold tracking-tight ${t.text}`}>
                        Change Admin Password
                      </h2>
                      <p className={`text-xs ${t.muted}`}>
                        {challengePreview ? `${challengePreview} · ` : ''}Minimum 12 characters. Avoid common words or your username.
                      </p>
                    </div>

                    <div className="relative">
                      <Lock className={`w-4 h-4 ${t.muted} absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none`} />
                      <input
                        id="admin-new-password"
                        type={adminShowPw ? 'text' : 'password'}
                        required
                        minLength={12}
                        maxLength={128}
                        autoComplete="new-password"
                        aria-label="New password"
                        placeholder="New password (12+ chars)"
                        value={adminNewPw}
                        onChange={(e) => setAdminNewPw(e.target.value)}
                        className={`${inputBase} pl-11 pr-12`}
                      />
                      <button
                        type="button"
                        onClick={() => setAdminShowPw((p) => !p)}
                        aria-label={adminShowPw ? 'Hide password' : 'Show password'}
                        className={`absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl ${t.muted}`}
                      >
                        {adminShowPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    <div className="relative">
                      <Lock className={`w-4 h-4 ${t.muted} absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none`} />
                      <input
                        id="admin-confirm-password"
                        type={adminShowPw ? 'text' : 'password'}
                        required
                        minLength={12}
                        maxLength={128}
                        autoComplete="new-password"
                        aria-label="Confirm new password"
                        placeholder="Confirm new password"
                        value={adminConfirmPw}
                        onChange={(e) => setAdminConfirmPw(e.target.value)}
                        className={`${inputBase} pl-11 pr-4`}
                      />
                    </div>

                    {activeError && (
                      <div role="alert" className={errorBannerClass}>
                        {activeError}
                      </div>
                    )}

                    <motion.button
                      type="submit"
                      disabled={adminOnboardingBusy}
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.985 }}
                      className={primaryBtnClass}
                      style={{
                        backgroundColor: atm.accentHex,
                        boxShadow: `0 12px 30px -10px ${atm.accentHex}`,
                      }}
                    >
                      {adminOnboardingBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <KeyRound className="w-4 h-4" />
                          <span>Save Password & Continue</span>
                        </>
                      )}
                    </motion.button>
                  </motion.form>
                )}

                {authMode === 'admin_2fa' && (
                  <motion.form
                    key="admin_2fa"
                    {...PANEL_TRANSITION}
                    onSubmit={handleAdminEnroll2faSubmit}
                    className="space-y-4"
                  >
                    <div className="space-y-1">
                      <h2 className={`text-xl font-bold tracking-tight ${t.text}`}>
                        Set Up 2FA Authenticator
                      </h2>
                      <p className={`text-xs ${t.muted}`}>
                        Scan the QR code or enter the setup key manually, then confirm with a 6-digit code.
                      </p>
                    </div>

                    {adminQrDataUrl && (
                      <div className="flex justify-center">
                        <div className="p-2.5 rounded-2xl bg-white shadow-sm">
                          <img src={adminQrDataUrl} alt="Authenticator QR code" className="w-40 h-40" />
                        </div>
                      </div>
                    )}

                    {adminTotpSecret && (
                      <div
                        className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${
                          atm.isDark ? 'bg-black/30 border-white/10' : 'bg-slate-900/[0.04] border-slate-900/10'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className={`text-[10px] uppercase tracking-wider ${t.muted}`}>Manual key</p>
                          <p className={`text-xs font-mono font-semibold truncate select-all ${t.text}`}>
                            {adminTotpSecret}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(adminTotpSecret).catch(() => {});
                            setAdminCopiedKey(true);
                          }}
                          className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold ${
                            atm.isDark ? 'bg-white/10 text-white' : 'bg-white text-slate-800 border border-slate-200'
                          }`}
                        >
                          {adminCopiedKey ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{adminCopiedKey ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    )}

                    <input
                      id="admin-totp-enroll"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      maxLength={6}
                      aria-label="6-digit authenticator code"
                      placeholder="123456"
                      value={adminEnrollCode}
                      onChange={(e) => setAdminEnrollCode(e.target.value)}
                      className={`${inputBase} px-4 text-center font-mono text-xl font-bold tracking-[0.25em] tabular-nums`}
                    />

                    {activeError && (
                      <div role="alert" className={errorBannerClass}>
                        {activeError}
                      </div>
                    )}

                    <motion.button
                      type="submit"
                      disabled={adminOnboardingBusy || !adminEnrollCode.trim()}
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.985 }}
                      className={primaryBtnClass}
                      style={{
                        backgroundColor: atm.accentHex,
                        boxShadow: `0 12px 30px -10px ${atm.accentHex}`,
                      }}
                    >
                      {adminOnboardingBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4" />
                          <span>Verify & Generate Recovery Codes</span>
                        </>
                      )}
                    </motion.button>
                  </motion.form>
                )}

                {authMode === 'admin_recovery' && (
                  <motion.div key="admin_recovery" {...PANEL_TRANSITION} className="space-y-4">
                    <div className="space-y-1">
                      <h2 className={`text-xl font-bold tracking-tight ${t.text}`}>
                        Save Recovery Codes
                      </h2>
                      <p className={`text-xs ${t.muted}`}>
                        Store these 10 single-use backup codes safely. They will not be shown again.
                      </p>
                    </div>

                    <div
                      className={`grid grid-cols-2 gap-1.5 rounded-2xl border p-3 ${
                        atm.isDark ? 'bg-black/35 border-white/10' : 'bg-slate-900/[0.04] border-slate-900/10'
                      }`}
                    >
                      {adminRecoveryCodes.map((rc) => (
                        <code key={rc} className={`text-xs font-mono text-center py-1 rounded ${t.text}`}>
                          {rc}
                        </code>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(adminRecoveryCodes.join('\n')).catch(() => {});
                        setAdminCopiedCodes(true);
                      }}
                      className={`w-full ${socialBtnBase}`}
                    >
                      {adminCopiedCodes ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                      <span>{adminCopiedCodes ? 'Copied All 10 Codes' : 'Copy Recovery Codes'}</span>
                    </button>

                    <motion.button
                      type="button"
                      disabled={adminOnboardingBusy}
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.985 }}
                      onClick={() => void handleFinishAdminOnboarding()}
                      className={primaryBtnClass}
                      style={{
                        backgroundColor: atm.accentHex,
                        boxShadow: `0 12px 30px -10px ${atm.accentHex}`,
                      }}
                    >
                      <span>Continue to Admin Dashboard</span>
                      <ArrowRight className="w-4 h-4" />
                    </motion.button>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Social / Passkey / Guest Actions */}
              {(authMode === 'signin' || authMode === 'register') && (
                <div className="space-y-3.5 pt-1">
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex-1 border-t ${
                        atm.isDark ? 'border-white/10' : 'border-slate-900/10'
                      }`}
                    />
                    <span className={`text-xs ${t.muted}`}>or</span>
                    <div
                      className={`flex-1 border-t ${
                        atm.isDark ? 'border-white/10' : 'border-slate-900/10'
                      }`}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <motion.button
                      type="button"
                      disabled={oauthBusy !== null}
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.98 }}
                      onClick={() => void handleOAuthLogin('google')}
                      aria-label="Continue with Google"
                      className={socialBtnBase}
                    >
                      {oauthBusy === 'google' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <GoogleMark className="w-4 h-4 shrink-0" />
                      )}
                      <span>Google</span>
                    </motion.button>

                    <motion.button
                      type="button"
                      disabled={oauthBusy !== null}
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.98 }}
                      onClick={() => void handleOAuthLogin('github')}
                      aria-label="Continue with GitHub"
                      className={socialBtnBase}
                    >
                      {oauthBusy === 'github' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <GitHubMark className="w-4 h-4 shrink-0" />
                      )}
                      <span>GitHub</span>
                    </motion.button>
                  </div>

                  {authMode === 'signin' && (
                    <motion.button
                      type="button"
                      disabled={oauthBusy !== null}
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.98 }}
                      onClick={() => void handlePasskeyLogin()}
                      aria-label="Sign in with Passkey"
                      className={`w-full ${socialBtnBase}`}
                    >
                      {oauthBusy === 'passkey' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Fingerprint
                          className="w-4 h-4 shrink-0"
                          style={{ color: atm.accentHex }}
                        />
                      )}
                      <span>Sign in with Passkey</span>
                    </motion.button>
                  )}

                  <div className="flex items-center justify-center pt-0.5">
                    <button
                      type="button"
                      onClick={() => switchMode('guest')}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-medium ${t.muted} hover:underline transition-colors`}
                    >
                      Guest
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-center pt-4">
              <PWAInstallButton variant="compact" />
            </div>
          </motion.div>
        </main>
      </div>
    </MotionConfig>
  );
};
