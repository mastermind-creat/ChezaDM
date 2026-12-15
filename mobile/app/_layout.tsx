import '../global.css';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack, useRouter, useSegments } from 'expo-router';
import { setApiBase } from '@shared/services/apiClient';
import { AuthProvider } from '../context/AuthContext';
import { useAuth } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { connect, disconnect } from '../services/wsClient';
import { useAppUpdates } from '../hooks/useAppUpdates';
import ForceUpdateScreen from '../components/ForceUpdateScreen';

// Set API base synchronously at module load time so it is available
// before any hook runs (avoids race with SecureStore token restore).
setApiBase(process.env.EXPO_PUBLIC_API_URL ?? '');

function AppShell() {
  const { user, token, isLoading } = useAuth();
  const { forcedUpdate } = useAppUpdates();
  const router = useRouter();
  const segments = useSegments();

  // Connect/disconnect WS when token changes
  useEffect(() => {
    if (token) {
      // Small defer so setApiBase (module-level) is guaranteed to have run
      // before the first connect attempt on slow JS engines.
      const t = setTimeout(() => connect(token), 0);
      return () => clearTimeout(t);
    } else {
      disconnect();
    }
  }, [token]);

  // Auth guard: redirect to login when unauthenticated, to chats when authenticated
  useEffect(() => {
    if (isLoading || forcedUpdate) return;

    const firstSegment = segments[0] as string | undefined;
    const inAuthGroup = firstSegment === '(auth)';

    if (!user && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (user && inAuthGroup) {
      router.replace('/(tabs)/chats');
    }
  }, [user, isLoading, forcedUpdate, segments, router]);

  if (forcedUpdate) {
    return <ForceUpdateScreen {...forcedUpdate} />;
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#0a0f1e' }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AuthProvider>
            <AppShell />
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
