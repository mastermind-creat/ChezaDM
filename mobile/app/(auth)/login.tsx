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
import { router } from 'expo-router';

export default function LoginScreen() {
  const { login } = useAuth();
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
      style={{ flex: 1, backgroundColor: '#0a0f1e' }}
    >
      <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 28 }}>
        {/* Title */}
        <Text style={{ color: '#fff', fontSize: 32, fontWeight: '700', marginBottom: 6 }}>
          ChezaDM
        </Text>
        <Text style={{ color: '#64748B', fontSize: 15, marginBottom: 36 }}>
          Sign in to continue
        </Text>

        {/* Username */}
        <TextInput
          style={{
            backgroundColor: '#131C2E',
            color: '#fff',
            borderRadius: 10,
            paddingHorizontal: 16,
            paddingVertical: 14,
            fontSize: 15,
            marginBottom: 14,
            borderWidth: 1,
            borderColor: '#1B273E',
          }}
          placeholder="Username"
          placeholderTextColor="#64748B"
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
            backgroundColor: '#131C2E',
            color: '#fff',
            borderRadius: 10,
            paddingHorizontal: 16,
            paddingVertical: 14,
            fontSize: 15,
            marginBottom: 24,
            borderWidth: 1,
            borderColor: '#1B273E',
          }}
          placeholder="Password"
          placeholderTextColor="#64748B"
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
            backgroundColor: '#007BFF',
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
          <View style={{ flex: 1, height: 1, backgroundColor: '#1B273E' }} />
          <Text style={{ color: '#64748B', fontSize: 12, marginHorizontal: 12 }}>or</Text>
          <View style={{ flex: 1, height: 1, backgroundColor: '#1B273E' }} />
        </View>

        {/* Switch to register */}
        <TouchableOpacity
          onPress={() => router.push('/(auth)/register')}
          style={{
            borderWidth: 1,
            borderColor: '#1B273E',
            borderRadius: 10,
            paddingVertical: 14,
            alignItems: 'center',
          }}
          activeOpacity={0.8}
        >
          <Text style={{ color: '#ffffff', fontWeight: '600', fontSize: 16 }}>
            Create Account
          </Text>
        </TouchableOpacity>

        <Text style={{ color: '#64748B', fontSize: 12, textAlign: 'center', marginTop: 20 }}>
          New to ChezaDM? Tap Create Account above.
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}
