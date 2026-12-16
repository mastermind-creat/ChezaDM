import '../global.css';
import { useCallback, useEffect, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack, useRouter, useSegments } from 'expo-router';
import { setApiBase } from '@shared/services/apiClient';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { WalletProvider } from '../context/WalletContext';
import { NotificationProvider } from '../context/NotificationContext';
import { useNotifications } from '../context/NotificationContext';
import { ToastProvider } from '../context/ToastContext';
import { useToast } from '../context/ToastContext';
import { connect, disconnect } from '../services/wsClient';
import { useWS } from '../hooks/useWS';
import CallModal from '../components/CallModal';
import OfflineIndicator from '../components/OfflineIndicator';

// Set API base synchronously at module load time so it is available
// before any hook runs (avoids race with SecureStore token restore).
setApiBase(process.env.EXPO_PUBLIC_API_URL ?? '');

interface CallInvitePayload {
  type: 'CALL_INVITE';
  callId: string;
  roomId: string;
  roomName: string;
  kind: 'audio' | 'video';
  callerName: string;
  callerAvatar?: string;
}

interface RoomNotificationPayload {
  roomName?: string;
  message?: { content?: string };
  roomId?: string;
}

interface FriendRequestPayload {
  senderName?: string;
}

interface AddedToRoomPayload {
  addedByName?: string;
  room?: { name?: string; id?: string };
}

function AppShell() {
  const { user, token, isLoading } = useAuth();
  const router = useRouter();
  const segments = useSegments();
  const { addNotification } = useNotifications();
  const { showToast } = useToast();

  const [callModalData, setCallModalData] = useState<{
    callId: string; roomId: string; roomName: string;
    kind: 'audio' | 'video'; callerName: string; callerAvatar?: string;
  } | null>(null);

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
    if (isLoading) return;

    const firstSegment = segments[0] as string | undefined;
    const inAuthGroup = firstSegment === '(auth)';

    if (!user && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (user && inAuthGroup) {
      router.replace('/(tabs)/chats');
    }
  }, [user, isLoading, segments, router]);

  // Global CALL_INVITE listener — fires from any screen.
  useWS<CallInvitePayload>('CALL_INVITE', useCallback((data) => {
    setCallModalData({
      callId: data.callId,
      roomId: data.roomId,
      roomName: data.roomName,
      kind: data.kind,
      callerName: data.callerName,
      callerAvatar: data.callerAvatar,
    });
  }, []));

  // ROOM_NOTIFICATION — add to inbox AND show toast
  useWS<RoomNotificationPayload>(
    'ROOM_NOTIFICATION',
    useCallback(
      (data) => {
        const title = data.roomName ?? 'New message';
        const body = (data.message?.content ?? '').slice(0, 80) || 'New message';
        addNotification({ kind: 'message', title, body, roomId: data.roomId });
        showToast({ kind: 'message', title, body: body.slice(0, 60), roomId: data.roomId });
      },
      [addNotification, showToast]
    )
  );

  // FRIEND_REQUEST_RECEIVED
  useWS<FriendRequestPayload>(
    'FRIEND_REQUEST_RECEIVED',
    useCallback(
      (data) => {
        addNotification({
          kind: 'presence',
          title: 'Friend Request',
          body: `${data.senderName ?? 'Someone'} sent you a friend request`,
        });
      },
      [addNotification]
    )
  );

  // ADDED_TO_ROOM
  useWS<AddedToRoomPayload>(
    'ADDED_TO_ROOM',
    useCallback(
      (data) => {
        addNotification({
          kind: 'info',
          title: 'Added to room',
          body: `${data.addedByName ?? 'Someone'} added you to ${data.room?.name ?? 'a room'}`,
          roomId: data.room?.id,
        });
      },
      [addNotification]
    )
  );

  return (
    <>
      <Stack screenOptions={{ headerShown: false }} />
      <OfflineIndicator />
      {callModalData !== null && (
        <CallModal
          visible
          callId={callModalData.callId}
          roomId={callModalData.roomId}
          roomName={callModalData.roomName}
          kind={callModalData.kind}
          callerName={callModalData.callerName}
          callerAvatar={callModalData.callerAvatar}
          isIncoming
          onClose={() => setCallModalData(null)}
        />
      )}
    </>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <NotificationProvider>
            <AuthProvider>
              <WalletProvider>
                <ToastProvider>
                  <AppShell />
                </ToastProvider>
              </WalletProvider>
            </AuthProvider>
          </NotificationProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
