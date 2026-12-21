import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter } from 'expo-router';
import { Plus, Search, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatLastSeen } from '@shared/utils/presence';
import type { CommunityUser, FriendRequestSummary, FriendSummary } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useWS } from '../../hooks/useWS';
import AvatarWithRings from '../../components/AvatarWithRings';
import TipModal, { TipTarget } from '../../components/TipModal';
import ChatProfileModal from '../../components/ChatProfileModal';
import VerifiedBadge from '../../components/VerifiedBadge';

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
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequestSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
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
      setOutgoingRequests(data.outgoingRequests ?? []);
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

  async function cancelOutgoingRequest(userId: string) {
    if (!token) return;
    try {
      const res = await fetch(`${getApiBase()}/api/friends/requests/${userId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Failed');
      fetchFriends();
    } catch {
      Alert.alert('Error', 'Could not cancel request.');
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
      if (data.roomId) router.push(`/${data.roomId}` as never);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not open chat.');
    }
  }

  // ---------------------------------------------------------------------------
  // Add-friend modal
  // ---------------------------------------------------------------------------

  const [addModalVisible, setAddModalVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<CommunityUser[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [sentIds, setSentIds] = useState<Set<string>>(new Set());
  const [tipTarget, setTipTarget] = useState<TipTarget | null>(null);

  async function searchUsers(q: string) {
    setSearchQuery(q);
    if (q.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    if (!token) return;
    setSearchLoading(true);
    try {
      const res = await fetch(
        `${getApiBase()}/api/users/directory?q=${encodeURIComponent(q.trim())}&limit=60`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) return;
      const data = (await res.json()) as { users: CommunityUser[] } | CommunityUser[];
      const list = Array.isArray(data) ? data : (data as { users: CommunityUser[] }).users ?? [];
      setSearchResults(list);
    } catch {
      // silent
    } finally {
      setSearchLoading(false);
    }
  }

  async function sendRequest(userId: string) {
    if (!token) return;
    try {
      const res = await fetch(`${getApiBase()}/api/friends/requests`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ recipientId: userId }),
      });
      if (res.ok || res.status === 409) {
        setSentIds((prev) => new Set([...prev, userId]));
      } else {
        const data = (await res.json()) as { error?: string };
        Alert.alert('Error', data.error ?? 'Could not send request.');
      }
    } catch {
      Alert.alert('Error', 'Could not send friend request.');
    }
  }

  function closeAddModal() {
    setAddModalVisible(false);
    setSearchQuery('');
    setSearchResults([]);
    setSentIds(new Set());
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top, backgroundColor: theme.bg }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Friends · {friends.length}</Text>
        <TouchableOpacity
          style={[styles.headerAddBtn, { backgroundColor: accent.hex }]}
          onPress={() => setAddModalVisible(true)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Add friend"
        >
          <Plus size={16} color="#ffffff" strokeWidth={2.5} />
          <Text style={styles.headerAddText}>Add</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={friends}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={
          <>
          {incomingRequests.length > 0 ? (
            <View>
              <Text style={[styles.sectionLabel, { color: theme.muted }]}>REQUESTS · {incomingRequests.length}</Text>
              {incomingRequests.map((req) => (
                <View key={req.id} style={styles.requestRow}>
                  <AvatarWithRings
                    name={req.name}
                    avatarUrl={req.avatarUrl}
                    size="sm"
                    style={{ marginRight: 12 }}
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
          ) : null}
          {outgoingRequests.length > 0 ? (
            <View>
              <Text style={[styles.sectionLabel, { color: theme.muted }]}>SENT · {outgoingRequests.length}</Text>
              {outgoingRequests.map((req) => (
                <View key={req.id} style={styles.requestRow}>
                  <AvatarWithRings
                    name={req.name}
                    avatarUrl={req.avatarUrl}
                    size="sm"
                    style={{ marginRight: 12 }}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.friendName, { color: theme.text }]}>{req.name}</Text>
                    <Text style={[styles.friendUsername, { color: theme.muted }]}>@{req.username} · Waiting</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.declineBtn}
                    onPress={() => cancelOutgoingRequest(req.id)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.declineBtnText}>Cancel</Text>
                  </TouchableOpacity>
                </View>
              ))}
              <View style={[styles.divider, { backgroundColor: theme.border }]} />
            </View>
          ) : null}
          </>
        }
        renderItem={({ item }) => (
          <View style={styles.friendRow}>
            <TouchableOpacity
              style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}
              onPress={() => setProfileUserId(item.id)}
              activeOpacity={0.75}
            >
              <AvatarWithRings
                name={item.name}
                avatarUrl={item.avatarUrl}
                size="md"
                isOnline={item.isOnline}
                style={{ marginRight: 12 }}
              />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={[styles.friendName, { color: theme.text }]} numberOfLines={1}>
                    {item.name}
                  </Text>
                  {item.isVerified && <VerifiedBadge size="xs" />}
                </View>
                <Text style={[styles.friendSubtitle, { color: theme.muted }]}>
                  {item.isOnline ? 'Online' : formatLastSeen(item.lastSeen)}
                </Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.tipBtn}
              onPress={() => setTipTarget({
                id: item.id,
                name: item.name,
                username: item.username,
                avatarUrl: item.avatarUrl,
              })}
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
        contentContainerStyle={[
          { paddingBottom: 108 + insets.bottom },
          friends.length === 0 ? { flexGrow: 1 } : null,
        ]}
      />

      {/* Add Friend Modal */}
      <Modal
        visible={addModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={closeAddModal}
      >
        <View style={[styles.modalContainer, { backgroundColor: theme.bg }]}>
          {/* Modal header */}
          <View style={[styles.modalHeader, { borderBottomColor: theme.border }]}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>Add Friend</Text>
            <TouchableOpacity onPress={closeAddModal} hitSlop={8}>
              <X size={22} color={theme.muted} />
            </TouchableOpacity>
          </View>

          {/* Search bar */}
          <View style={[styles.modalSearch, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Search size={16} color={theme.muted} />
            <TextInput
              style={[styles.modalSearchInput, { color: theme.text }]}
              placeholder="Search by username or name…"
              placeholderTextColor={theme.muted}
              value={searchQuery}
              onChangeText={searchUsers}
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              returnKeyType="search"
            />
            {searchLoading && <ActivityIndicator size="small" color={theme.muted} />}
          </View>

          {/* Results */}
          <FlatList
            data={searchResults}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => {
              const alreadyFriend = item.relationship === 'FRIEND';
              const requested =
                sentIds.has(item.id) ||
                item.relationship === 'OUTGOING_REQUEST' ||
                outgoingRequests.some((r) => r.id === item.id);
              const incoming = item.relationship === 'INCOMING_REQUEST';

              return (
                <View style={styles.resultRow}>
                  {item.avatarUrl ? (
                    <ExpoImage
                      source={{ uri: item.avatarUrl }}
                      style={styles.resultAvatar}
                      contentFit="cover"
                    />
                  ) : (
                    <View
                      style={[
                        styles.resultAvatar,
                        {
                          backgroundColor:
                            ['#007BFF', '#10B981', '#F97316', '#E11D48', '#8B5CF6'][
                              (item.id.charCodeAt(0) || 0) % 5
                            ],
                          alignItems: 'center',
                          justifyContent: 'center',
                        },
                      ]}
                    >
                      <Text style={styles.resultAvatarInitials}>
                        {item.name
                          .split(' ')
                          .slice(0, 2)
                          .map((w) => w[0] ?? '')
                          .join('')
                          .toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Text style={[styles.resultName, { color: theme.text }]} numberOfLines={1}>
                        {item.name}
                      </Text>
                      {item.isVerified && <VerifiedBadge size="xs" />}
                    </View>
                    <Text style={[styles.resultUsername, { color: theme.muted }]}>@{item.username}</Text>
                  </View>
                  {alreadyFriend ? (
                    <View style={styles.alreadyFriendBadge}>
                      <Text style={styles.alreadyFriendText}>Friends</Text>
                    </View>
                  ) : incoming ? (
                    <TouchableOpacity
                      style={styles.acceptBtn}
                      onPress={() => respondToRequest(item.id, 'accept')}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.acceptBtnText}>Accept</Text>
                    </TouchableOpacity>
                  ) : requested ? (
                    <View style={styles.sentBadge}>
                      <Text style={styles.sentBadgeText}>Sent</Text>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={[styles.addBtn, { backgroundColor: accent.hex }]}
                      onPress={() => sendRequest(item.id)}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.addBtnText}>Add</Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            }}
            ListEmptyComponent={
              searchQuery.trim().length >= 2 && !searchLoading ? (
                <View style={styles.emptyState}>
                  <Text style={[styles.emptyText, { color: theme.muted }]}>No users found</Text>
                </View>
              ) : searchQuery.trim().length === 0 ? (
                <View style={styles.emptyState}>
                  <Text style={[styles.emptyText, { color: theme.muted }]}>
                    Type a name or username to search
                  </Text>
                </View>
              ) : null
            }
          />
        </View>
      </Modal>

      <TipModal
        visible={tipTarget !== null}
        target={tipTarget}
        token={token}
        onClose={() => setTipTarget(null)}
      />

      {profileUserId ? (
        <ChatProfileModal
          visible={profileUserId !== null}
          roomId=""
          userId={profileUserId}
          onClose={() => setProfileUserId(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
  headerAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  headerAddText: {
    color: '#ffffff',
    fontSize: 13,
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
  modalContainer: {
    flex: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  modalSearch: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    marginHorizontal: 16,
    marginVertical: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    gap: 8,
  },
  modalSearchInput: {
    flex: 1,
    fontSize: 15,
    padding: 0,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  resultAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  resultAvatarInitials: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  resultName: {
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 2,
  },
  resultUsername: {
    fontSize: 13,
  },
  addBtn: {
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  addBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  sentBadge: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: 'rgba(100,116,139,0.2)',
  },
  sentBadgeText: {
    color: '#64748B',
    fontSize: 13,
    fontWeight: '600',
  },
  alreadyFriendBadge: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: 'rgba(16,185,129,0.15)',
  },
  alreadyFriendText: {
    color: '#10B981',
    fontSize: 13,
    fontWeight: '600',
  },
});
