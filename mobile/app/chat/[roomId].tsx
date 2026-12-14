import { Redirect, useLocalSearchParams } from 'expo-router';

/**
 * Legacy route. All chat traffic now lives in the richer `(room)/[id]` screen.
 * This redirect keeps old deep links (e.g. `/chat/ABC123` from notifications)
 * working without maintaining a second chat implementation.
 */
export default function LegacyChatRedirect() {
  const { roomId } = useLocalSearchParams<{ roomId: string }>();
  if (!roomId) return <Redirect href="/(tabs)/chats" />;
  return <Redirect href={`/(room)/${roomId}` as never} />;
}
