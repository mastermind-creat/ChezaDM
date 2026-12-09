import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  TextInput,
  TouchableOpacity,
  Text,
  View,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { router } from 'expo-router';

export default function LoginScreen() {
  const { login } = useAuth();
  const { theme, accent } = useTheme();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleLogin() {
    if (!username.trim() || !password) return;
    setLoading(true);
    try {
      await login(username.trim(), password);
      router.replace('/(tabs)/chats');
    } catch (err) {
      Alert.alert('Sign in failed', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1, backgroundColor: theme.bg }}
    >
      <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 28 }}>
        {/* Title */}
        <Text style={{ color: theme.text, fontSize: 32, fontWeight: '700', marginBottom: 6 }}>
          ChezaDM
        </Text>
        <Text style={{ color: theme.muted, fontSize: 15, marginBottom: 36 }}>
          Sign in to continue
        </Text>

        {/* Username */}
        <TextInput
          style={{
            backgroundColor: theme.card,
            color: theme.text,
            borderRadius: 10,
            paddingHorizontal: 16,
            paddingVertical: 14,
            fontSize: 15,
            marginBottom: 14,
            borderWidth: 1,
            borderColor: theme.border,
          }}
          placeholder="Username"
          placeholderTextColor={theme.muted}
          autoCapitalize="none"
          autoCorrect={false}
          value={username}
          onChangeText={setUsername}
          onSubmitEditing={handleLogin}
          returnKeyType="next"
        />

        {/* Password */}
        <TextInput
          style={{
            backgroundColor: theme.card,
            color: theme.text,
            borderRadius: 10,
            paddingHorizontal: 16,
            paddingVertical: 14,
            fontSize: 15,
            marginBottom: 24,
            borderWidth: 1,
            borderColor: theme.border,
          }}
          placeholder="Password"
          placeholderTextColor={theme.muted}
          secureTextEntry
          value={password}
          onChangeText={setPassword}
          onSubmitEditing={handleLogin}
          returnKeyType="go"
        />

        {/* Sign In button */}
        <TouchableOpacity
          onPress={handleLogin}
          disabled={loading}
          style={{
            backgroundColor: accent.hex,
            borderRadius: 10,
            paddingVertical: 15,
            alignItems: 'center',
            marginBottom: 20,
          }}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={{ color: '#fff', fontWeight: '600', fontSize: 16 }}>Sign In</Text>
          )}
        </TouchableOpacity>

        {/* Divider */}
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 20 }}>
          <View style={{ flex: 1, height: 1, backgroundColor: theme.border }} />
          <Text style={{ color: theme.muted, fontSize: 12, marginHorizontal: 12 }}>or</Text>
          <View style={{ flex: 1, height: 1, backgroundColor: theme.border }} />
        </View>

        {/* Switch to register */}
        <TouchableOpacity
          onPress={() => router.push('/(auth)/register')}
          style={{
            borderWidth: 1,
            borderColor: theme.border,
            borderRadius: 10,
            paddingVertical: 14,
            alignItems: 'center',
          }}
          activeOpacity={0.8}
        >
          <Text style={{ color: theme.text, fontWeight: '600', fontSize: 16 }}>
            Create Account
          </Text>
        </TouchableOpacity>

        <Text style={{ color: theme.muted, fontSize: 12, textAlign: 'center', marginTop: 20 }}>
          New to ChezaDM? Tap Create Account above.
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}
