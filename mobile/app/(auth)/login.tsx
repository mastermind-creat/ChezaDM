import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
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
import { ArrowLeft, CheckCircle2, KeyRound, Mail, X } from 'lucide-react-native';
import { router } from 'expo-router';
import { useAuth } from '../../context/AuthContext';
import * as authService from '../../services/auth';

type ResetStep = 'email' | 'otp' | 'password';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginScreen() {
  const { login, setSession } = useAuth();
  const insets = useSafeAreaInsets();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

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

  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const t = setInterval(() => {
      setResendCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [resendCooldownSec]);

  async function handleLogin() {
    if (!identifier.trim() || !password) return;
    setLoading(true);
    try {
      await login(identifier.trim(), password);
      router.replace('/(tabs)/chats');
    } catch (err) {
      Alert.alert('Sign in failed', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function openForgotModal() {
    setResetStep('email');
    setResetOtp('');
    setResetNewPassword('');
    setResetConfirmPassword('');
    setResetError(null);
    setResetInfo(null);
    if (EMAIL_REGEX.test(identifier.trim())) {
      setResetEmail(identifier.trim());
    }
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
    } catch (err: unknown) {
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

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.flex}
    >
      <View style={styles.container}>
        <Text style={styles.brand}>ChezaDM</Text>
        <Text style={styles.subtitle}>Sign in with your username or email</Text>

        <TextInput
          style={styles.input}
          placeholder="Username or email"
          placeholderTextColor="#64748B"
          autoCapitalize="none"
          autoCorrect={false}
          value={identifier}
          onChangeText={setIdentifier}
          returnKeyType="next"
        />

        <View style={styles.passwordHeader}>
          <Text style={styles.passwordLabel}>Password</Text>
          <TouchableOpacity onPress={openForgotModal} hitSlop={8}>
            <Text style={styles.forgotLink}>Forgot password?</Text>
          </TouchableOpacity>
        </View>

        <TextInput
          style={[styles.input, { marginBottom: 24 }]}
          placeholder="Password"
          placeholderTextColor="#64748B"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
          onSubmitEditing={handleLogin}
          returnKeyType="go"
        />

        <TouchableOpacity
          onPress={handleLogin}
          disabled={loading}
          style={[styles.primaryBtn, loading && { opacity: 0.7 }]}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.primaryBtnText}>Sign In</Text>
          )}
        </TouchableOpacity>

        <View style={styles.dividerRow}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>or</Text>
          <View style={styles.dividerLine} />
        </View>

        <TouchableOpacity
          onPress={() => router.push('/(auth)/register')}
          style={styles.secondaryBtn}
          activeOpacity={0.8}
        >
          <Text style={styles.secondaryBtnText}>Create Account</Text>
        </TouchableOpacity>

        <Text style={styles.footerHint}>
          New to ChezaDM? Tap Create Account above.
        </Text>
      </View>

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
          <View style={[styles.modalSheet, { paddingBottom: Math.max(24, insets.bottom + 12) }]}>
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
                    <ArrowLeft size={18} color="#F1F5F9" />
                  </TouchableOpacity>
                )}
                <View style={styles.keyIconCircle}>
                  <KeyRound size={18} color="#F59E0B" />
                </View>
                <View>
                  <Text style={styles.modalTitle}>Reset Password</Text>
                  <Text style={styles.modalStepText}>Step {stepNum} of 3 · Email OTP</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setForgotOpen(false)} hitSlop={8} style={styles.iconBtn}>
                <X size={18} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
              {resetStep === 'email' && (
                <>
                  <Text style={styles.modalDesc}>
                    Enter the email address linked to your account. We will send a 6-digit verification code.
                  </Text>
                  <View style={styles.inputIconWrap}>
                    <Mail size={16} color="#64748B" />
                    <TextInput
                      style={styles.inputIconField}
                      placeholder="you@example.com"
                      placeholderTextColor="#64748B"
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
                    style={[styles.primaryBtn, resetBusy && { opacity: 0.6 }]}
                    disabled={resetBusy}
                    onPress={handleSendOtp}
                  >
                    {resetBusy ? (
                      <ActivityIndicator color="#fff" size="small" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Send Verification Code</Text>
                    )}
                  </TouchableOpacity>
                </>
              )}

              {resetStep === 'otp' && (
                <>
                  <Text style={styles.modalDesc}>
                    Enter the 6-digit code sent to {resetEmail.trim()}.
                  </Text>
                  {resetInfo && (
                    <View style={styles.infoBox}>
                      <CheckCircle2 size={15} color="#10B981" />
                      <Text style={styles.infoBoxText}>{resetInfo}</Text>
                    </View>
                  )}
                  <TextInput
                    style={[styles.input, styles.otpInput]}
                    placeholder="000000"
                    placeholderTextColor="#475569"
                    keyboardType="number-pad"
                    maxLength={6}
                    value={resetOtp}
                    onChangeText={(v) => setResetOtp(v.replace(/\D/g, '').slice(0, 6))}
                    returnKeyType="done"
                    onSubmitEditing={handleVerifyOtp}
                  />
                  {resetError && <Text style={styles.errText}>{resetError}</Text>}
                  <TouchableOpacity
                    style={[styles.primaryBtn, resetBusy && { opacity: 0.6 }]}
                    disabled={resetBusy}
                    onPress={handleVerifyOtp}
                  >
                    {resetBusy ? (
                      <ActivityIndicator color="#fff" size="small" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Verify Code</Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={handleSendOtp}
                    disabled={resetBusy || resendCooldownSec > 0}
                    style={styles.resendBtn}
                  >
                    <Text
                      style={[
                        styles.resendText,
                        resendCooldownSec > 0 && { color: '#64748B' },
                      ]}
                    >
                      {resendCooldownSec > 0
                        ? `Resend code in ${resendCooldownSec}s`
                        : 'Resend code'}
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
                    style={styles.input}
                    placeholder="New password (6+ characters)"
                    placeholderTextColor="#64748B"
                    secureTextEntry
                    value={resetNewPassword}
                    onChangeText={setResetNewPassword}
                    returnKeyType="next"
                  />
                  <TextInput
                    style={styles.input}
                    placeholder="Confirm new password"
                    placeholderTextColor="#64748B"
                    secureTextEntry
                    value={resetConfirmPassword}
                    onChangeText={setResetConfirmPassword}
                    returnKeyType="done"
                    onSubmitEditing={handleResetPassword}
                  />
                  {resetError && <Text style={styles.errText}>{resetError}</Text>}
                  <TouchableOpacity
                    style={[styles.primaryBtn, resetBusy && { opacity: 0.6 }]}
                    disabled={resetBusy}
                    onPress={handleResetPassword}
                  >
                    {resetBusy ? (
                      <ActivityIndicator color="#fff" size="small" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Save Password & Sign In</Text>
                    )}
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
  flex: {
    flex: 1,
    backgroundColor: '#0a0f1e',
  },
  container: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  brand: {
    color: '#fff',
    fontSize: 32,
    fontWeight: '700',
    marginBottom: 6,
  },
  subtitle: {
    color: '#64748B',
    fontSize: 15,
    marginBottom: 32,
  },
  input: {
    backgroundColor: '#131C2E',
    color: '#fff',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#1B273E',
  },
  passwordHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  passwordLabel: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  forgotLink: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '600',
  },
  primaryBtn: {
    backgroundColor: '#007BFF',
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
    marginBottom: 16,
  },
  primaryBtnText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 16,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
    marginTop: 4,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#1B273E',
  },
  dividerText: {
    color: '#64748B',
    fontSize: 12,
    marginHorizontal: 12,
  },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: '#1B273E',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 16,
  },
  footerHint: {
    color: '#64748B',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 20,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#0B111E',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: '#1B273E',
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  modalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBtn: {
    padding: 6,
  },
  keyIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(245,158,11,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  modalStepText: {
    color: '#64748B',
    fontSize: 11,
  },
  modalDesc: {
    color: '#94A3B8',
    fontSize: 13,
    lineHeight: 19,
  },
  inputIconWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#131C2E',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1B273E',
    paddingHorizontal: 14,
  },
  inputIconField: {
    flex: 1,
    color: '#ffffff',
    paddingVertical: 14,
    fontSize: 15,
  },
  otpInput: {
    textAlign: 'center',
    fontFamily: 'monospace',
    fontSize: 24,
    letterSpacing: 8,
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
  infoBoxText: {
    color: '#6EE7B7',
    fontSize: 12,
    flex: 1,
  },
  errText: {
    color: '#F43F5E',
    fontSize: 12,
    fontWeight: '600',
  },
  resendBtn: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  resendText: {
    color: '#38BDF8',
    fontSize: 13,
    fontWeight: '600',
  },
});
