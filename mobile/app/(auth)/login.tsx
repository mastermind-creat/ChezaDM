import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Mail,
  ShieldCheck,
  X,
} from 'lucide-react-native';
import { router } from 'expo-router';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import AuthShowcase from '../../components/AuthShowcase';
import * as authService from '../../services/auth';
import type { TwoFactorMethods } from '../../services/auth';

type ResetStep = 'email' | 'otp' | 'password';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginScreen() {
  const { login, verifyTwoFactor, completeOAuthTicket, setSession } = useAuth();
  const { theme, accent } = useTheme();
  const insets = useSafeAreaInsets();
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<'google' | 'github' | 'passkey' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [providers, setProviders] = useState({ google: true, github: true, passkey: true });

  // Step-up 2FA / Passkey challenge state
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [verifyMethods, setVerifyMethods] = useState<TwoFactorMethods>({ totp: true, passkey: false });
  const [verifyTab, setVerifyTab] = useState<'totp' | 'passkey'>('totp');
  const [totpCode, setTotpCode] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);

  // Forgot password Email OTP modal
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetStep, setResetStep] = useState<ResetStep>('email');
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetInfo, setResetInfo] = useState<string | null>(null);
  const [resendCooldownSec, setResendCooldownSec] = useState(0);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => {
    void authService.fetchAuthProviders().then(setProviders);
    return () => stopPolling();
  }, [stopPolling]);

  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const t = setInterval(() => {
      setResendCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [resendCooldownSec]);

  function beginChallenge(tokenVal: string, methods: TwoFactorMethods) {
    setChallengeToken(tokenVal);
    setVerifyMethods(methods);
    setVerifyTab(methods.passkey ? 'passkey' : 'totp');
    setTotpCode('');
    setErrorMsg(null);
  }

  function startPollLoop(pollId: string, onDone: (res: authService.MobilePollResult) => Promise<void> | void) {
    stopPolling();
    let attempts = 0;
    pollRef.current = setInterval(async () => {
      attempts += 1;
      if (attempts > 150) {
        stopPolling();
        setOauthBusy(null);
        setVerifyBusy(false);
        return;
      }
      const res = await authService.pollMobileAuth(pollId);
      if (res.status === 'ready') {
        stopPolling();
        await onDone(res);
      }
    }, 1300);
  }

  async function handleLogin() {
    if (!identifier.trim() || !password) {
      setErrorMsg('Enter your username or email and password.');
      return;
    }
    setErrorMsg(null);
    setLoading(true);
    try {
      const outcome = await login(identifier.trim(), password);
      if (outcome.requiresTwoFactor) {
        beginChallenge(outcome.challengeToken, outcome.methods);
      } else {
        router.replace('/(tabs)/chats');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleOAuthOrPasskey(kind: 'google' | 'github' | 'passkey') {
    setErrorMsg(null);
    setOauthBusy(kind);
    try {
      const handoff = await authService.startMobileHandoff(
        kind === 'passkey'
          ? { kind: 'passkey_login' }
          : { kind: 'oauth_login', provider: kind }
      );
      await Linking.openURL(handoff.url);
      startPollLoop(handoff.pollId, async (res) => {
        try {
          if (res.type === 'OAUTH_2FA_REQUIRED' && res.challengeToken) {
            beginChallenge(res.challengeToken, res.methods ?? { totp: true, passkey: false });
          } else if (
            (res.type === 'OAUTH_AUTH_SUCCESS' || res.type === 'PASSKEY_AUTH_SUCCESS') &&
            res.ticket
          ) {
            await completeOAuthTicket(res.ticket);
            router.replace('/(tabs)/chats');
          } else if (res.error) {
            setErrorMsg(res.error);
          }
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Could not complete sign-in.');
        } finally {
          setOauthBusy(null);
        }
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not start sign-in.');
      setOauthBusy(null);
    }
  }

  async function handleVerifyTotp() {
    if (!challengeToken || totpCode.trim().length < 6) {
      setErrorMsg('Enter your 6-digit authenticator code or backup code.');
      return;
    }
    setErrorMsg(null);
    setVerifyBusy(true);
    try {
      await verifyTwoFactor(challengeToken, totpCode);
      router.replace('/(tabs)/chats');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setVerifyBusy(false);
    }
  }

  async function handleVerifyPasskeyStepUp() {
    if (!challengeToken) return;
    setErrorMsg(null);
    setVerifyBusy(true);
    try {
      const handoff = await authService.startMobileHandoff({
        kind: 'passkey_step_up',
        challengeToken,
      });
      await Linking.openURL(handoff.url);
      startPollLoop(handoff.pollId, async (res) => {
        try {
          if (res.type === 'PASSKEY_AUTH_SUCCESS' && res.ticket) {
            await completeOAuthTicket(res.ticket);
            router.replace('/(tabs)/chats');
          } else if (res.error) {
            setErrorMsg(res.error);
          }
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Passkey verification failed.');
        } finally {
          setVerifyBusy(false);
        }
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not start passkey check.');
      setVerifyBusy(false);
    }
  }

  function openForgotModal() {
    setResetStep('email');
    setResetOtp('');
    setResetNewPassword('');
    setResetConfirmPassword('');
    setResetError(null);
    setResetInfo(null);
    if (EMAIL_REGEX.test(identifier.trim())) setResetEmail(identifier.trim());
    setForgotOpen(true);
  }

  async function handleSendOtp() {
    setResetError(null);
    setResetInfo(null);
    const cleanEmail = resetEmail.trim();
    if (!EMAIL_REGEX.test(cleanEmail)) {
      setResetError('Enter the email address linked to your account.');
      return;
    }
    setResetBusy(true);
    try {
      const res = await authService.requestPasswordResetOtp(cleanEmail);
      setResendCooldownSec(res.cooldownSec || 45);
      setResetInfo(res.message);
      setResetStep('otp');
    } catch (err: unknown) {
      const typed = err as Error & { retryAfterSec?: number };
      if (typeof typed?.retryAfterSec === 'number' && typed.retryAfterSec > 0) {
        setResendCooldownSec(typed.retryAfterSec);
      }
      setResetError(typed?.message || 'Could not send verification code.');
    } finally {
      setResetBusy(false);
    }
  }

  async function handleVerifyOtp() {
    setResetError(null);
    setResetInfo(null);
    const cleanOtp = resetOtp.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setResetError('Enter the 6-digit verification code sent to your email.');
      return;
    }
    setResetBusy(true);
    try {
      await authService.verifyPasswordResetOtpCode(resetEmail.trim(), cleanOtp);
      setResetOtp(cleanOtp);
      setResetStep('password');
      setResetInfo('Code verified. Choose a new password below.');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Invalid or expired code.');
    } finally {
      setResetBusy(false);
    }
  }

  async function handleResetPassword() {
    setResetError(null);
    setResetInfo(null);
    if (resetNewPassword.length < 6 || resetNewPassword.length > 128) {
      setResetError('New password must be between 6 and 128 characters.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setResetError('Passwords do not match.');
      return;
    }
    setResetBusy(true);
    try {
      const session = await authService.resetPasswordWithOtp(
        resetEmail.trim(),
        resetOtp,
        resetNewPassword
      );
      setForgotOpen(false);
      await setSession(session.user, session.token);
      router.replace('/(tabs)/chats');
    } catch (err: unknown) {
      const typed = err as Error & { code?: string };
      setResetError(typed?.message || 'Could not reset password.');
      if (typed?.code === 'EXPIRED' || typed?.code === 'TOO_MANY_ATTEMPTS') {
        setResetStep('email');
      }
    } finally {
      setResetBusy(false);
    }
  }

  const stepNum = resetStep === 'email' ? 1 : resetStep === 'otp' ? 2 : 3;
  const bothStepUpMethods = verifyMethods.passkey && verifyMethods.totp;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.flex, { backgroundColor: theme.bg }]}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: Math.max(18, insets.top + 8), paddingBottom: Math.max(24, insets.bottom + 14) },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <AuthShowcase compact={Boolean(challengeToken)} />

        {challengeToken ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.verifyHeader}>
              <View style={[styles.verifyIcon, { backgroundColor: 'rgba(16,185,129,0.14)' }]}>
                <ShieldCheck size={20} color="#10B981" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { color: theme.text }]}>Verify it&apos;s you</Text>
                <Text style={[styles.cardSub, { color: theme.muted }]}>
                  {verifyTab === 'passkey'
                    ? 'Confirm with your passkey to continue.'
                    : 'Enter your 6-digit authenticator or backup code.'}
                </Text>
              </View>
            </View>

            {bothStepUpMethods && (
              <View style={[styles.segRow, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <TouchableOpacity
                  onPress={() => {
                    setErrorMsg(null);
                    setVerifyTab('passkey');
                  }}
                  style={[styles.segBtn, verifyTab === 'passkey' && { backgroundColor: accent.hex }]}
                >
                  <Text style={[styles.segText, { color: verifyTab === 'passkey' ? '#fff' : theme.muted }]}>
                    Passkey
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    setErrorMsg(null);
                    setVerifyTab('totp');
                  }}
                  style={[styles.segBtn, verifyTab === 'totp' && { backgroundColor: accent.hex }]}
                >
                  <Text style={[styles.segText, { color: verifyTab === 'totp' ? '#fff' : theme.muted }]}>
                    2FA Code
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {errorMsg ? <Text style={styles.errBanner}>{errorMsg}</Text> : null}

            {verifyTab === 'passkey' ? (
              <TouchableOpacity
                disabled={verifyBusy}
                onPress={handleVerifyPasskeyStepUp}
                style={[styles.primaryBtn, { backgroundColor: accent.hex, opacity: verifyBusy ? 0.7 : 1 }]}
              >
                {verifyBusy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Fingerprint size={18} color="#fff" />
                    <Text style={styles.primaryBtnText}>Verify with Passkey</Text>
                  </>
                )}
              </TouchableOpacity>
            ) : (
              <>
                <TextInput
                  style={[
                    styles.input,
                    styles.otpInput,
                    { backgroundColor: theme.bg, borderColor: theme.border, color: theme.text },
                  ]}
                  placeholder="000000"
                  placeholderTextColor={theme.muted}
                  value={totpCode}
                  onChangeText={setTotpCode}
                  autoCapitalize="none"
                  returnKeyType="go"
                  onSubmitEditing={handleVerifyTotp}
                />
                <TouchableOpacity
                  disabled={verifyBusy}
                  onPress={handleVerifyTotp}
                  style={[styles.primaryBtn, { backgroundColor: '#10B981', opacity: verifyBusy ? 0.7 : 1 }]}
                >
                  {verifyBusy ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Verify & Enter</Text>
                  )}
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity
              onPress={() => {
                stopPolling();
                setChallengeToken(null);
                setErrorMsg(null);
                setVerifyBusy(false);
              }}
              style={styles.cancelLink}
            >
              <Text style={[styles.cancelLinkText, { color: theme.muted }]}>Back to sign in</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            {errorMsg ? <Text style={styles.errBanner}>{errorMsg}</Text> : null}

            <TextInput
              style={[styles.input, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.text }]}
              placeholder="Username or email"
              placeholderTextColor={theme.muted}
              autoCapitalize="none"
              autoCorrect={false}
              value={identifier}
              onChangeText={setIdentifier}
              returnKeyType="next"
            />

            <View style={[styles.pwWrap, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <TextInput
                style={[styles.pwInput, { color: theme.text }]}
                placeholder="Password"
                placeholderTextColor={theme.muted}
                secureTextEntry={!showPassword}
                value={password}
                onChangeText={setPassword}
                onSubmitEditing={handleLogin}
                returnKeyType="go"
              />
              <TouchableOpacity onPress={() => setShowPassword((v) => !v)} hitSlop={8}>
                {showPassword ? <EyeOff size={18} color={theme.muted} /> : <Eye size={18} color={theme.muted} />}
              </TouchableOpacity>
            </View>

            <TouchableOpacity onPress={openForgotModal} style={styles.forgotWrap} hitSlop={6}>
              <Text style={[styles.forgotLink, { color: accent.hex }]}>Forgot password?</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleLogin}
              disabled={loading || oauthBusy !== null}
              style={[styles.primaryBtn, { backgroundColor: accent.hex, opacity: loading ? 0.7 : 1 }]}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryBtnText}>Sign In</Text>
              )}
            </TouchableOpacity>

            <View style={styles.dividerRow}>
              <View style={[styles.dividerLine, { backgroundColor: theme.border }]} />
              <Text style={[styles.dividerText, { color: theme.muted }]}>or continue with</Text>
              <View style={[styles.dividerLine, { backgroundColor: theme.border }]} />
            </View>

            <View style={styles.socialRow}>
              {providers.google && (
                <TouchableOpacity
                  disabled={oauthBusy !== null}
                  onPress={() => handleOAuthOrPasskey('google')}
                  style={[styles.socialBtn, { backgroundColor: theme.bg, borderColor: theme.border }]}
                >
                  {oauthBusy === 'google' ? (
                    <ActivityIndicator size="small" color={theme.text} />
                  ) : (
                    <Text style={[styles.socialBtnText, { color: theme.text }]}>Google</Text>
                  )}
                </TouchableOpacity>
              )}
              {providers.github && (
                <TouchableOpacity
                  disabled={oauthBusy !== null}
                  onPress={() => handleOAuthOrPasskey('github')}
                  style={[styles.socialBtn, { backgroundColor: theme.bg, borderColor: theme.border }]}
                >
                  {oauthBusy === 'github' ? (
                    <ActivityIndicator size="small" color={theme.text} />
                  ) : (
                    <Text style={[styles.socialBtnText, { color: theme.text }]}>GitHub</Text>
                  )}
                </TouchableOpacity>
              )}
            </View>

            <TouchableOpacity
              disabled={oauthBusy !== null}
              onPress={() => handleOAuthOrPasskey('passkey')}
              style={[styles.passkeyBtn, { backgroundColor: theme.bg, borderColor: theme.border }]}
            >
              {oauthBusy === 'passkey' ? (
                <ActivityIndicator size="small" color={accent.hex} />
              ) : (
                <>
                  <Fingerprint size={18} color={accent.hex} />
                  <Text style={[styles.passkeyBtnText, { color: theme.text }]}>Sign in with Passkey</Text>
                </>
              )}
            </TouchableOpacity>

            <View style={styles.switchRow}>
              <Text style={[styles.switchText, { color: theme.muted }]}>New here? </Text>
              <TouchableOpacity onPress={() => router.push('/(auth)/register')}>
                <Text style={[styles.switchLink, { color: accent.hex }]}>Create account</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>

      {/* Forgot password Email OTP modal */}
      <Modal
        visible={forgotOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setForgotOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setForgotOpen(false)}
          />
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: theme.card,
                borderColor: theme.border,
                paddingBottom: Math.max(24, insets.bottom + 12),
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderLeft}>
                {resetStep !== 'email' && (
                  <TouchableOpacity
                    onPress={() => {
                      setResetError(null);
                      setResetInfo(null);
                      setResetStep(resetStep === 'password' ? 'otp' : 'email');
                    }}
                    hitSlop={8}
                    style={styles.iconBtn}
                  >
                    <ArrowLeft size={18} color={theme.text} />
                  </TouchableOpacity>
                )}
                <View style={styles.keyIconCircle}>
                  <KeyRound size={18} color="#F59E0B" />
                </View>
                <View>
                  <Text style={[styles.modalTitle, { color: theme.text }]}>Reset Password</Text>
                  <Text style={[styles.modalStepText, { color: theme.muted }]}>Step {stepNum} of 3 · Email OTP</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setForgotOpen(false)} hitSlop={8} style={styles.iconBtn}>
                <X size={18} color={theme.muted} />
              </TouchableOpacity>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
              {resetStep === 'email' && (
                <>
                  <Text style={[styles.modalDesc, { color: theme.muted }]}>
                    Enter your linked email to receive a 6-digit verification code.
                  </Text>
                  <View style={[styles.inputIconWrap, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                    <Mail size={16} color={theme.muted} />
                    <TextInput
                      style={[styles.inputIconField, { color: theme.text }]}
                      placeholder="you@example.com"
                      placeholderTextColor={theme.muted}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      value={resetEmail}
                      onChangeText={setResetEmail}
                      returnKeyType="send"
                      onSubmitEditing={handleSendOtp}
                    />
                  </View>
                  {resetError && <Text style={styles.errText}>{resetError}</Text>}
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: accent.hex, opacity: resetBusy ? 0.6 : 1 }]}
                    disabled={resetBusy}
                    onPress={handleSendOtp}
                  >
                    {resetBusy ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.primaryBtnText}>Send Code</Text>}
                  </TouchableOpacity>
                </>
              )}

              {resetStep === 'otp' && (
                <>
                  <Text style={[styles.modalDesc, { color: theme.muted }]}>
                    Enter the 6-digit code sent to {resetEmail.trim()}.
                  </Text>
                  {resetInfo && (
                    <View style={styles.infoBox}>
                      <CheckCircle2 size={15} color="#10B981" />
                      <Text style={styles.infoBoxText}>{resetInfo}</Text>
                    </View>
                  )}
                  <TextInput
                    style={[styles.input, styles.otpInput, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.text }]}
                    placeholder="000000"
                    placeholderTextColor={theme.muted}
                    keyboardType="number-pad"
                    maxLength={6}
                    value={resetOtp}
                    onChangeText={(v) => setResetOtp(v.replace(/\D/g, '').slice(0, 6))}
                    returnKeyType="done"
                    onSubmitEditing={handleVerifyOtp}
                  />
                  {resetError && <Text style={styles.errText}>{resetError}</Text>}
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: accent.hex, opacity: resetBusy ? 0.6 : 1 }]}
                    disabled={resetBusy}
                    onPress={handleVerifyOtp}
                  >
                    {resetBusy ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.primaryBtnText}>Verify Code</Text>}
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={handleSendOtp}
                    disabled={resetBusy || resendCooldownSec > 0}
                    style={styles.resendBtn}
                  >
                    <Text style={[styles.resendText, { color: resendCooldownSec > 0 ? theme.muted : accent.hex }]}>
                      {resendCooldownSec > 0 ? `Resend code in ${resendCooldownSec}s` : 'Resend code'}
                    </Text>
                  </TouchableOpacity>
                </>
              )}

              {resetStep === 'password' && (
                <>
                  {resetInfo && (
                    <View style={styles.infoBox}>
                      <CheckCircle2 size={15} color="#10B981" />
                      <Text style={styles.infoBoxText}>{resetInfo}</Text>
                    </View>
                  )}
                  <TextInput
                    style={[styles.input, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.text }]}
                    placeholder="New password (6+ characters)"
                    placeholderTextColor={theme.muted}
                    secureTextEntry
                    value={resetNewPassword}
                    onChangeText={setResetNewPassword}
                  />
                  <TextInput
                    style={[styles.input, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.text }]}
                    placeholder="Confirm new password"
                    placeholderTextColor={theme.muted}
                    secureTextEntry
                    value={resetConfirmPassword}
                    onChangeText={setResetConfirmPassword}
                    onSubmitEditing={handleResetPassword}
                  />
                  {resetError && <Text style={styles.errText}>{resetError}</Text>}
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: '#10B981', opacity: resetBusy ? 0.6 : 1 }]}
                    disabled={resetBusy}
                    onPress={handleResetPassword}
                  >
                    {resetBusy ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.primaryBtnText}>Save & Sign In</Text>}
                  </TouchableOpacity>
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { flexGrow: 1, paddingHorizontal: 20, justifyContent: 'center' },
  card: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
    gap: 11,
  },
  cardTitle: { fontSize: 17, fontWeight: '800' },
  cardSub: { fontSize: 12.5, lineHeight: 17 },
  verifyHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  verifyIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segRow: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 12,
    padding: 3,
    gap: 4,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: 'center',
  },
  segText: { fontSize: 13, fontWeight: '700' },
  errBanner: {
    backgroundColor: 'rgba(244,63,94,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.32)',
    color: '#FB7185',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 12.5,
    fontWeight: '600',
  },
  input: {
    borderRadius: 14,
    paddingHorizontal: 15,
    paddingVertical: 13,
    fontSize: 15,
    borderWidth: 1,
  },
  pwWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 15,
  },
  pwInput: { flex: 1, paddingVertical: 13, fontSize: 15 },
  forgotWrap: { alignSelf: 'flex-end', marginTop: -2 },
  forgotLink: { fontSize: 12.5, fontWeight: '600' },
  primaryBtn: {
    borderRadius: 14,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 2 },
  dividerLine: { flex: 1, height: 1 },
  dividerText: { fontSize: 11.5, fontWeight: '600' },
  socialRow: { flexDirection: 'row', gap: 10 },
  socialBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  socialBtnText: { fontSize: 13.5, fontWeight: '700' },
  passkeyBtn: {
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  passkeyBtnText: { fontSize: 13.5, fontWeight: '700' },
  switchRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 4 },
  switchText: { fontSize: 13 },
  switchLink: { fontSize: 13, fontWeight: '700' },
  cancelLink: { alignItems: 'center', paddingVertical: 6 },
  cancelLinkText: { fontSize: 13, fontWeight: '600' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  modalSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, padding: 20 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  modalHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBtn: { padding: 6 },
  keyIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(245,158,11,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: { fontSize: 16, fontWeight: '700' },
  modalStepText: { fontSize: 11 },
  modalDesc: { fontSize: 13, lineHeight: 19 },
  inputIconWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  inputIconField: { flex: 1, paddingVertical: 13, fontSize: 15 },
  otpInput: {
    textAlign: 'center',
    fontFamily: 'monospace',
    fontSize: 22,
    letterSpacing: 7,
    fontWeight: '700',
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(16,185,129,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.3)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  infoBoxText: { color: '#6EE7B7', fontSize: 12, flex: 1 },
  errText: { color: '#F43F5E', fontSize: 12, fontWeight: '600' },
  resendBtn: { alignItems: 'center', paddingVertical: 8 },
  resendText: { fontSize: 13, fontWeight: '600' },
});
