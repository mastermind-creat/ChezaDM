import '../global.css';
import { useCallback, useEffect, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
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

interface MomentReactionPayload {
  momentId?: string;
  emoji?: string;
  reactorName?: string;
  reactorUsername?: string;
  momentText?: string;
  momentMediaType?: string | null;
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

  // Ensure Android 13+ notification permission is requested automatically once for authenticated users
  useEffect(() => {
    if (!user || Platform.OS !== 'android' || Number(Platform.Version) < 33) return;
    let cancelled = false;
    (async () => {
      try {
        const perm = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
        const alreadyGranted = await PermissionsAndroid.check(perm);
        if (alreadyGranted || cancelled) return;
        const prompted = await SecureStore.getItemAsync('chezadm_notif_auto_prompted');
        if (prompted === '1' || cancelled) return;
        await SecureStore.setItemAsync('chezadm_notif_auto_prompted', '1');
        await PermissionsAndroid.request(perm);
      } catch {
        // ignore unsupported runtime errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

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

  // MOMENT_REACTION — add to inbox AND show toast
  useWS<MomentReactionPayload>(
    'MOMENT_REACTION',
    useCallback(
      (data) => {
        const reactorLabel = data.reactorUsername
          ? `@${data.reactorUsername}`
          : data.reactorName ?? 'Someone';
        const emoji = data.emoji ?? '❤️';
        const snippet = typeof data.momentText === 'string' ? data.momentText.trim() : '';
        const body = snippet
          ? `"${snippet}"`
          : data.momentMediaType?.startsWith('video')
            ? 'On your video status'
            : data.momentMediaType
              ? 'On your photo status'
              : 'Tap Moments to see reactions';
        const title = `${reactorLabel} reacted ${emoji} to your status`;
        addNotification({ kind: 'info', title, body });
        showToast({ kind: 'info', title, body });
      },
      [addNotification, showToast]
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
