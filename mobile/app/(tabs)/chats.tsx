import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { PlusCircle } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Room } from '@shared/types';
import { useAuth } from '../../context/AuthContext';
import { useRooms } from '../../hooks/useRooms';

const ACCENT_COLORS = ['#007BFF', '#10B981', '#F97316', '#E11D48', '#8B5CF6'] as const;

function getAvatarColor(roomId: string): string {
  const code = roomId.charCodeAt(0) || 0;
  return ACCENT_COLORS[code % ACCENT_COLORS.length];
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function RoomAvatar({ room }: { room: Room }) {
  if (room.isDirect && room.directParticipant?.avatarUrl) {
    return (
      <Image
        source={{ uri: room.directParticipant.avatarUrl }}
        style={styles.avatar}
        contentFit="cover"
      />
    );
  }
  return (
    <View style={[styles.avatar, { backgroundColor: getAvatarColor(room.id), alignItems: 'center', justifyContent: 'center' }]}>
      <Text style={styles.avatarInitials}>{getInitials(room.name)}</Text>
    </View>
  );
}

function RoomRow({ room, onPress }: { room: Room; onPress: () => void }) {
  const lastMsg = room.lastMessage;
  return (
    <TouchableOpacity style={styles.row} onPress={onPress} activeOpacity={0.7}>
      <RoomAvatar room={room} />

      <View style={styles.rowCenter}>
        <Text style={styles.roomName} numberOfLines={1}>{room.name}</Text>
        {lastMsg ? (
          <Text style={styles.preview} numberOfLines={1} ellipsizeMode="tail">
            {lastMsg.isSpoiler ? '🔒 Spoiler message' : lastMsg.content}
          </Text>
        ) : (
          <Text style={styles.preview}>No messages yet</Text>
        )}
      </View>

      <View style={styles.rowRight}>
        {lastMsg ? (
          <Text style={styles.timestamp}>{formatTime(lastMsg.timestamp)}</Text>
        ) : null}
        {room.unreadCount && room.unreadCount > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{room.unreadCount > 99 ? '99+' : room.unreadCount}</Text>
          </View>
        ) : room.isPinned ? (
          <Text style={styles.pinIcon}>📌</Text>
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

export default function ChatsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  // useAuth is available but not needed for rendering; keep for future use
  useAuth();
  const { rooms, loading, error, refresh } = useRooms();

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>ChezaDM</Text>
        <TouchableOpacity onPress={() => router.push('/(tabs)/join')} hitSlop={8}>
          <PlusCircle color="#007BFF" size={24} />
        </TouchableOpacity>
      </View>

      {/* Body */}
      {loading && rooms.length === 0 ? (
        <View style={styles.centered}>
          <ActivityIndicator color="#007BFF" size="large" />
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : (
        <FlatList
          data={rooms}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) =>
            <RoomRow room={item} onPress={() => router.push(`/(room)/${item.id}` as never)} />
          }
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          refreshControl={
            <RefreshControl
              refreshing={loading}
              onRefresh={refresh}
              tintColor="#007BFF"
              colors={['#007BFF']}
            />
          }
          ListEmptyComponent={
            <View style={styles.centered}>
              <Text style={styles.emptyText}>No chats yet — join or create a room</Text>
            </View>
          }
          contentContainerStyle={rooms.length === 0 ? styles.emptyContainer : undefined}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0f1e',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1B273E',
  },
  headerTitle: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#0a0f1e',
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    marginRight: 12,
  },
  avatarInitials: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  rowCenter: {
    flex: 1,
    marginRight: 8,
  },
  roomName: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 2,
  },
  preview: {
    color: '#64748B',
    fontSize: 13,
  },
  rowRight: {
    alignItems: 'flex-end',
    minWidth: 44,
  },
  timestamp: {
    color: '#64748B',
    fontSize: 11,
    marginBottom: 4,
  },
  badge: {
    backgroundColor: '#007BFF',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    minWidth: 20,
    alignItems: 'center',
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  pinIcon: {
    fontSize: 12,
  },
  separator: {
    height: 1,
    backgroundColor: '#1B273E',
    marginLeft: 76,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
    flexGrow: 1,
  },
  emptyText: {
    color: '#64748B',
    fontSize: 15,
    textAlign: 'center',
  },
  errorText: {
    color: '#E11D48',
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
});
