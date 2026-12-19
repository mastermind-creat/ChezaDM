import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Eye, EyeOff } from 'lucide-react-native';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import AuthShowcase from '../../components/AuthShowcase';
import * as authService from '../../services/auth';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function RegisterScreen() {
  const { register, completeOAuthTicket } = useAuth();
  const { theme, accent } = useTheme();
  const insets = useSafeAreaInsets();
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<'google' | 'github' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  const strengthScore =
    password.length === 0
      ? 0
      : password.length >= 10 && /[A-Z]/.test(password) && /[\d\W]/.test(password)
        ? 3
        : password.length >= 6
          ? 2
          : 1;
  const strengthLabel = strengthScore === 3 ? 'Strong' : strengthScore === 2 ? 'Fair' : 'Weak';
  const strengthColor = strengthScore === 3 ? '#10B981' : strengthScore === 2 ? '#F59E0B' : '#F43F5E';

  async function handleOAuth(provider: 'google' | 'github') {
    setErrorMsg(null);
    setOauthBusy(provider);
    try {
      const handoff = await authService.startMobileHandoff({ kind: 'oauth_login', provider });
      await Linking.openURL(handoff.url);
      stopPolling();
      let attempts = 0;
      pollRef.current = setInterval(async () => {
        attempts += 1;
        if (attempts > 150) {
          stopPolling();
          setOauthBusy(null);
          return;
        }
        const res = await authService.pollMobileAuth(handoff.pollId);
        if (res.status === 'ready') {
          stopPolling();
          try {
            if (res.type === 'OAUTH_AUTH_SUCCESS' && res.ticket) {
              await completeOAuthTicket(res.ticket);
              router.replace('/(tabs)/chats');
            } else if (res.type === 'OAUTH_2FA_REQUIRED') {
              router.replace('/(auth)/login');
            } else if (res.error) {
              setErrorMsg(res.error);
            }
          } finally {
            setOauthBusy(null);
          }
        }
      }, 1300);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not start sign-up.');
      setOauthBusy(null);
    }
  }

  async function handleRegister() {
    setErrorMsg(null);
    const trimName = name.trim();
    const trimUsername = username.trim().replace(/^@+/, '');
    const trimEmail = email.trim();

    if (!trimName) {
      setErrorMsg('Please enter your display name.');
      return;
    }
    if (!/^[a-zA-Z0-9._-]{3,24}$/.test(trimUsername)) {
      setErrorMsg('Username must be 3–24 characters: letters, numbers, . _ or -');
      return;
    }
    if (!EMAIL_REGEX.test(trimEmail)) {
      setErrorMsg('Enter a valid email address.');
      return;
    }
    if (password.length < 6 || password.length > 128) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      await register(trimUsername, password, trimName, trimEmail);
      router.replace('/(tabs)/chats');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.flex, { backgroundColor: theme.bg }]}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: Math.max(16, insets.top + 8), paddingBottom: Math.max(24, insets.bottom + 14) },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <AuthShowcase compact />

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          {errorMsg ? <Text style={styles.errBanner}>{errorMsg}</Text> : null}

          <View style={styles.socialRow}>
            <TouchableOpacity
              disabled={oauthBusy !== null}
              onPress={() => handleOAuth('google')}
              style={[styles.socialBtn, { backgroundColor: theme.bg, borderColor: theme.border }]}
            >
              {oauthBusy === 'google' ? (
                <ActivityIndicator size="small" color={theme.text} />
              ) : (
                <Text style={[styles.socialBtnText, { color: theme.text }]}>Google</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              disabled={oauthBusy !== null}
              onPress={() => handleOAuth('github')}
              style={[styles.socialBtn, { backgroundColor: theme.bg, borderColor: theme.border }]}
            >
              {oauthBusy === 'github' ? (
                <ActivityIndicator size="small" color={theme.text} />
              ) : (
                <Text style={[styles.socialBtnText, { color: theme.text }]}>GitHub</Text>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.dividerRow}>
            <View style={[styles.dividerLine, { backgroundColor: theme.border }]} />
            <Text style={[styles.dividerText, { color: theme.muted }]}>or email</Text>
            <View style={[styles.dividerLine, { backgroundColor: theme.border }]} />
          </View>

          <TextInput
            style={[styles.input, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.text }]}
            placeholder="Display name"
            placeholderTextColor={theme.muted}
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
            autoCorrect={false}
          />

          <View style={[styles.prefixWrap, { backgroundColor: theme.bg, borderColor: theme.border }]}>
            <Text style={[styles.atSign, { color: theme.muted }]}>@</Text>
            <TextInput
              style={[styles.prefixInput, { color: theme.text }]}
              placeholder="username"
              placeholderTextColor={theme.muted}
              value={username}
              onChangeText={(v) => setUsername(v.toLowerCase().replace(/[^a-z0-9._-]/g, ''))}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <TextInput
            style={[styles.input, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.text }]}
            placeholder="Email"
            placeholderTextColor={theme.muted}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />

          <View style={[styles.pwWrap, { backgroundColor: theme.bg, borderColor: theme.border }]}>
            <TextInput
              style={[styles.pwInput, { color: theme.text }]}
              placeholder="Password (6+ chars)"
              placeholderTextColor={theme.muted}
              secureTextEntry={!showPassword}
              value={password}
              onChangeText={setPassword}
            />
            <TouchableOpacity onPress={() => setShowPassword((v) => !v)} hitSlop={8}>
              {showPassword ? <EyeOff size={18} color={theme.muted} /> : <Eye size={18} color={theme.muted} />}
            </TouchableOpacity>
          </View>

          {strengthScore > 0 && (
            <View style={styles.meterWrap}>
              <View style={styles.meterRow}>
                {[1, 2, 3].map((lvl) => (
                  <View
                    key={lvl}
                    style={[
                      styles.meterSeg,
                      { backgroundColor: lvl <= strengthScore ? strengthColor : theme.border },
                    ]}
                  />
                ))}
              </View>
              <Text style={[styles.meterLabel, { color: strengthColor }]}>{strengthLabel}</Text>
            </View>
          )}

          <TextInput
            style={[styles.input, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.text }]}
            placeholder="Confirm password"
            placeholderTextColor={theme.muted}
            secureTextEntry={!showPassword}
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            onSubmitEditing={handleRegister}
          />

          <TouchableOpacity
            style={[styles.btn, { backgroundColor: accent.hex, opacity: loading ? 0.6 : 1 }]}
            onPress={handleRegister}
            disabled={loading || oauthBusy !== null}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.btnText}>Create Account</Text>
            )}
          </TouchableOpacity>

          <View style={styles.switchRow}>
            <Text style={[styles.switchText, { color: theme.muted }]}>Already have an account? </Text>
            <TouchableOpacity onPress={() => router.replace('/(auth)/login')}>
              <Text style={[styles.switchLink, { color: accent.hex }]}>Sign In</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20 },
  card: { borderRadius: 24, borderWidth: 1, padding: 18, gap: 10 },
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
  socialRow: { flexDirection: 'row', gap: 10 },
  socialBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  socialBtnText: { fontSize: 13.5, fontWeight: '700' },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 2 },
  dividerLine: { flex: 1, height: 1 },
  dividerText: { fontSize: 11.5, fontWeight: '600' },
  input: {
    borderRadius: 14,
    paddingHorizontal: 15,
    paddingVertical: 12,
    fontSize: 15,
    borderWidth: 1,
  },
  prefixWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  atSign: { fontSize: 15, marginRight: 2, fontWeight: '600' },
  prefixInput: { flex: 1, paddingVertical: 12, fontSize: 15 },
  pwWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 15,
  },
  pwInput: { flex: 1, paddingVertical: 12, fontSize: 15 },
  meterWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 2 },
  meterRow: { flex: 1, flexDirection: 'row', gap: 4 },
  meterSeg: { flex: 1, height: 3, borderRadius: 99 },
  meterLabel: { fontSize: 11, fontWeight: '700' },
  btn: {
    borderRadius: 14,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  switchRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 4 },
  switchText: { fontSize: 13 },
  switchLink: { fontSize: 13, fontWeight: '700' },
});
