import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatLastSeen } from '@shared/utils/presence';
import type { FriendRequestSummary, FriendSummary } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useWS } from '../../hooks/useWS';

const ACCENT_COLORS = ['#007BFF', '#10B981', '#F97316', '#E11D48', '#8B5CF6'] as const;

function getAvatarColor(id: string): string {
  return ACCENT_COLORS[(id.charCodeAt(0) || 0) % ACCENT_COLORS.length];
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();
}

interface FriendsResponse {
  friends: FriendSummary[];
  incomingRequests: FriendRequestSummary[];
  outgoingRequests: FriendRequestSummary[];
}

export default function FriendsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { token } = useAuth();
  const { theme, accent } = useTheme();

  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequestSummary[]>([]);
  const [loading, setLoading] = useState(false);
  // Error state reserved for future use
  const [, setError] = useState<string | null>(null);

  const fetchFriends = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${getApiBase()}/api/friends`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as FriendsResponse;
      setFriends(data.friends ?? []);
      setIncomingRequests(data.incomingRequests ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load friends');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchFriends();
  }, [fetchFriends]);

  useWS('FRIENDS_UPDATED', fetchFriends);

  async function respondToRequest(id: string, action: 'accept' | 'decline') {
    if (!token) return;
    try {
      await fetch(`${getApiBase()}/api/friends/requests/${id}/respond`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action }),
      });
      fetchFriends();
    } catch {
      Alert.alert('Error', 'Could not respond to request.');
    }
  }

  async function openChat(friendId: string) {
    if (!token) return;
    try {
      const res = await fetch(`${getApiBase()}/api/friends/${friendId}/chat`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { roomId?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Failed');
      if (data.roomId) router.push(`/(room)/${data.roomId}` as never);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not open chat.');
    }
  }

  function AvatarOrInitials({
    name,
    avatarUrl,
    id,
    isOnline,
    size,
  }: {
    name: string;
    avatarUrl?: string;
    id: string;
    isOnline?: boolean;
    size: number;
  }) {
    return (
      <View style={{ width: size, height: size, marginRight: 12 }}>
        {avatarUrl ? (
          <Image
            source={{ uri: avatarUrl }}
            style={{ width: size, height: size, borderRadius: size / 2 }}
            contentFit="cover"
          />
        ) : (
          <View
            style={{
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: getAvatarColor(id),
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ color: '#ffffff', fontSize: size * 0.33, fontWeight: '700' }}>
              {getInitials(name)}
            </Text>
          </View>
        )}
        {isOnline && (
          <View
            style={{
              position: 'absolute',
              bottom: 0,
              right: 0,
              width: 11,
              height: 11,
              borderRadius: 6,
              backgroundColor: '#10B981',
              borderWidth: 2,
              borderColor: theme.bg,
            }}
          />
        )}
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top, backgroundColor: theme.bg }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Friends · {friends.length}</Text>
      </View>

      <FlatList
        data={friends}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={
          incomingRequests.length > 0 ? (
            <View>
              <Text style={[styles.sectionLabel, { color: theme.muted }]}>REQUESTS · {incomingRequests.length}</Text>
              {incomingRequests.map((req) => (
                <View key={req.id} style={styles.requestRow}>
                  <AvatarOrInitials
                    name={req.name}
                    avatarUrl={req.avatarUrl}
                    id={req.id}
                    size={40}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.friendName, { color: theme.text }]}>{req.name}</Text>
                    <Text style={[styles.friendUsername, { color: theme.muted }]}>@{req.username}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.acceptBtn}
                    onPress={() => respondToRequest(req.id, 'accept')}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.acceptBtnText}>Accept</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.declineBtn}
                    onPress={() => respondToRequest(req.id, 'decline')}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.declineBtnText}>Decline</Text>
                  </TouchableOpacity>
                </View>
              ))}
              <View style={[styles.divider, { backgroundColor: theme.border }]} />
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          <View style={styles.friendRow}>
            <AvatarOrInitials
              name={item.name}
              avatarUrl={item.avatarUrl}
              id={item.id}
              isOnline={item.isOnline}
              size={48}
            />
            <View style={{ flex: 1 }}>
              <Text style={[styles.friendName, { color: theme.text }]}>{item.name}</Text>
              <Text style={[styles.friendSubtitle, { color: theme.muted }]}>
                {item.isOnline ? 'Online' : formatLastSeen(item.lastSeen)}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.tipBtn}
              onPress={() => Alert.alert('Tip', 'Tip feature coming in Phase 4')}
              hitSlop={4}
            >
              <Text style={styles.tipBtnText}>💰 Tip</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.chatBtn, { backgroundColor: accent.hex }]}
              onPress={() => openChat(item.id)}
              activeOpacity={0.8}
            >
              <Text style={styles.chatBtnText}>Chat</Text>
            </TouchableOpacity>
          </View>
        )}
        ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: theme.border }]} />}
        ListEmptyComponent={
          loading ? null : (
            <View style={styles.emptyState}>
              <Text style={[styles.emptyText, { color: theme.muted }]}>No friends yet</Text>
            </View>
          )
        }
        contentContainerStyle={friends.length === 0 ? { flexGrow: 1 } : undefined}
      />

      {/* FAB */}
      <TouchableOpacity
        style={[styles.fab, { bottom: 20 + insets.bottom, backgroundColor: accent.hex, shadowColor: accent.hex }]}
        onPress={() =>
          Alert.alert(
            'Add Friend',
            'Enter a username in the Join tab to send a friend request.'
          )
        }
        activeOpacity={0.85}
      >
        <Plus size={28} color="#ffffff" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 1,
    marginHorizontal: 16,
    marginTop: 16,
    marginBottom: 8,
  },
  requestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  friendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  friendName: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 2,
  },
  friendUsername: {
    fontSize: 13,
  },
  friendSubtitle: {
    fontSize: 12,
  },
  acceptBtn: {
    backgroundColor: '#10B981',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 6,
  },
  acceptBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  declineBtn: {
    backgroundColor: 'rgba(225,29,72,0.15)',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  declineBtnText: {
    color: '#E11D48',
    fontSize: 13,
    fontWeight: '600',
  },
  tipBtn: {
    backgroundColor: 'rgba(16,185,129,0.15)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginRight: 8,
  },
  tipBtnText: {
    color: '#10B981',
    fontSize: 11,
    fontWeight: '600',
  },
  chatBtn: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chatBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  separator: {
    height: 1,
    marginLeft: 76,
  },
  divider: {
    height: 1,
    marginVertical: 8,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 80,
  },
  emptyText: {
    fontSize: 15,
  },
  fab: {
    position: 'absolute',
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
  },
});
