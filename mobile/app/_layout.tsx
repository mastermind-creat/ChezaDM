import '../global.css';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack, useRouter, useSegments } from 'expo-router';
import { setApiBase } from '@shared/services/apiClient';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { E2eeProvider } from '../context/E2eeContext';
import { ThemeProvider } from '../context/ThemeContext';
import { WalletProvider } from '../context/WalletContext';
import { NotificationProvider } from '../context/NotificationContext';
import { useNotifications } from '../context/NotificationContext';
import { ToastProvider } from '../context/ToastContext';
import { useToast } from '../context/ToastContext';
import { connect, disconnect } from '../services/wsClient';
import { useWS } from '../hooks/useWS';
import {
  cancelSystemNotification,
  dispatchSystemNotification,
  ensureNotificationChannels,
  hashNotificationId,
  requestSystemNotificationPermission,
} from '../services/nativeNotifications';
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
  callerName?: string;
  callerAvatar?: string;
  caller?: {
    id?: string;
    name?: string;
    username?: string;
    avatarUrl?: string;
  };
}

interface CallEndPayload {
  type: 'CALL_END';
  callId?: string;
}

interface ChatMessageGlobalPayload {
  roomId?: string;
  message?: {
    id?: string;
    senderId?: string;
    senderName?: string;
    content?: string;
    type?: string;
  };
}

interface RoomNotificationPayload {
  roomName?: string;
  message?: { id?: string; senderId?: string; senderName?: string; content?: string; type?: string };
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

  // Ensure Android notification channels exist immediately at startup
  useEffect(() => {
    void ensureNotificationChannels();
  }, []);

  // Ensure Android 13+ notification permission is requested automatically once for authenticated users
  useEffect(() => {
    if (!user || Platform.OS !== 'android') return;
    let cancelled = false;
    (async () => {
      try {
        await ensureNotificationChannels();
        if (Number(Platform.Version) < 33 || cancelled) return;
        const prompted = await SecureStore.getItemAsync('chezadm_notif_auto_prompted');
        if (prompted === '1' || cancelled) return;
        await SecureStore.setItemAsync('chezadm_notif_auto_prompted', '1');
        await requestSystemNotificationPermission();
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

  // Global CALL_INVITE listener — fires from any screen & wakes device screen.
  useWS<CallInvitePayload>('CALL_INVITE', useCallback((data) => {
    const resolvedCallerName =
      data.callerName ?? data.caller?.name ?? data.roomName ?? 'Incoming call';
    const resolvedCallerAvatar = data.callerAvatar ?? data.caller?.avatarUrl;
    setCallModalData({
      callId: data.callId,
      roomId: data.roomId,
      roomName: data.roomName,
      kind: data.kind,
      callerName: resolvedCallerName,
      callerAvatar: resolvedCallerAvatar,
    });
    void dispatchSystemNotification({
      id: hashNotificationId(`call_${data.callId}`),
      title: `Incoming ${data.kind === 'video' ? 'Video' : 'Voice'} Call`,
      body: `${resolvedCallerName} is calling in ${data.roomName || 'ChezaDM'}`,
      channel: 'calls',
      roomId: data.roomId,
      isCall: true,
      wakeScreen: true,
    });
  }, []));

  useWS<CallEndPayload>('CALL_END', useCallback((data) => {
    if (data.callId) {
      cancelSystemNotification(hashNotificationId(`call_${data.callId}`));
    }
  }, []));

  // ROOM_NOTIFICATION — add to inbox, show toast, and post wake-capable OS notification
  useWS<RoomNotificationPayload>(
    'ROOM_NOTIFICATION',
    useCallback(
      (data) => {
        if (data.message?.senderId && data.message.senderId === user?.id) return;
        const title = data.roomName ?? 'New message';
        const senderPrefix = data.message?.senderName ? `${data.message.senderName}: ` : '';
        const rawText = (data.message?.content ?? '').trim();
        const isEncrypted =
          rawText.startsWith('{"v":1,') ||
          (rawText.startsWith('{') && rawText.includes('"ciphertext"'));
        const fallbackBody =
          data.message?.type === 'IMAGE'
            ? 'Sent a photo'
            : data.message?.type === 'AUDIO'
              ? 'Sent a voice note'
              : data.message?.type === 'FILE'
                ? 'Shared a file'
                : 'New message';
        const safeText = isEncrypted ? 'New encrypted message' : rawText || fallbackBody;
        const body = `${senderPrefix}${safeText}`.slice(0, 140);
        addNotification({ kind: 'message', title, body, roomId: data.roomId });
        showToast({ kind: 'message', title, body: body.slice(0, 60), roomId: data.roomId });
        void dispatchSystemNotification({
          id: hashNotificationId(`msg_${data.message?.id ?? data.roomId ?? Date.now()}`),
          title,
          body,
          channel: 'messages',
          roomId: data.roomId,
          wakeScreen: true,
        });
      },
      [addNotification, showToast, user?.id]
    )
  );

  // CHAT_MESSAGE while app is backgrounded or screen is off — wake screen & alert user
  useWS<ChatMessageGlobalPayload>(
    'CHAT_MESSAGE',
    useCallback(
      (data) => {
        const msg = data.message;
        if (!msg || (msg.senderId && msg.senderId === user?.id)) return;
        if (msg.type === 'SYSTEM') return;
        if (AppState.currentState === 'active') return;
        const title = msg.senderName ?? 'New message';
        const rawText = (msg.content ?? '').trim();
        const isEncrypted =
          rawText.startsWith('{"v":1,') ||
          (rawText.startsWith('{') && rawText.includes('"ciphertext"'));
        const body = isEncrypted
          ? 'New encrypted message'
          : rawText.slice(0, 140) ||
            (msg.type === 'IMAGE' ? 'Sent a photo' : msg.type === 'AUDIO' ? 'Sent a voice note' : 'New message');
        void dispatchSystemNotification({
          id: hashNotificationId(`msg_${msg.id ?? data.roomId ?? Date.now()}`),
          title,
          body,
          channel: 'messages',
          roomId: data.roomId,
          wakeScreen: true,
        });
      },
      [user?.id]
    )
  );

  // FRIEND_REQUEST_RECEIVED
  useWS<FriendRequestPayload>(
    'FRIEND_REQUEST_RECEIVED',
    useCallback(
      (data) => {
        const body = `${data.senderName ?? 'Someone'} sent you a friend request`;
        addNotification({
          kind: 'presence',
          title: 'Friend Request',
          body,
        });
        void dispatchSystemNotification({
          title: 'Friend Request',
          body,
          channel: 'social',
          wakeScreen: true,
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
        const body = `${data.addedByName ?? 'Someone'} added you to ${data.room?.name ?? 'a room'}`;
        addNotification({
          kind: 'info',
          title: 'Added to room',
          body,
          roomId: data.room?.id,
        });
        void dispatchSystemNotification({
          title: 'Added to room',
          body,
          channel: 'social',
          roomId: data.room?.id,
          wakeScreen: true,
        });
      },
      [addNotification]
    )
  );

  // MOMENT_REACTION — add to inbox, show toast, and wake screen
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
        void dispatchSystemNotification({
          title,
          body,
          channel: 'social',
          wakeScreen: true,
        });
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
              <E2eeProvider>
                <WalletProvider>
                  <ToastProvider>
                    <AppShell />
                  </ToastProvider>
                </WalletProvider>
              </E2eeProvider>
            </AuthProvider>
          </NotificationProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
