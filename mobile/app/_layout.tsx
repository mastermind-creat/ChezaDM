import '../global.css';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack, useRouter, useSegments } from 'expo-router';
import { setApiBase } from '@shared/services/apiClient';
import { AuthProvider } from '../context/AuthContext';
import { useAuth } from '../context/AuthContext';
import { connect, disconnect } from '../services/wsClient';

function AppShell() {
  const { user, token, isLoading } = useAuth();
  const router = useRouter();
  const segments = useSegments();

  // Connect/disconnect WS when token changes
  useEffect(() => {
    if (token) {
      connect(token);
    } else {
      disconnect();
    }
  }, [token]);

  // Auth guard: redirect to login when unauthenticated, to chats when authenticated
  useEffect(() => {
    if (isLoading) return;

    const firstSegment = segments[0] as string | undefined;
    const inAuthGroup = firstSegment === '(auth)';

    if (!user && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (user && inAuthGroup) {
      router.replace('/(tabs)/chats');
    }
  }, [user, isLoading, segments, router]);

  return <Stack screenOptions={{ headerShown: false }} />;
}

export default function RootLayout() {
  useEffect(() => {
    setApiBase(process.env.EXPO_PUBLIC_API_URL ?? '');
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#0a0f1e' }}>
      <SafeAreaProvider>
        <AuthProvider>
          <AppShell />
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
