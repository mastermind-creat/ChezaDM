import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Check, MessageCircle, Search, UserCheck, UserPlus, Users, X } from 'lucide-react-native';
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

type FriendsTab = 'all' | 'friends';

interface FriendsResponse {
  friends: FriendSummary[];
  incomingRequests: FriendRequestSummary[];
  outgoingRequests: FriendRequestSummary[];
}

interface DirectoryResponse {
  users?: CommunityUser[];
  totalCount?: number;
  hasMore?: boolean;
}

const PAGE_LIMIT = 60;

export default function FriendsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { token, user } = useAuth();
  const { theme, accent } = useTheme();

  const isAmoled = theme.id === 'amoled';
  const isDark = theme.isDark;

  const neu = isAmoled
    ? {
        surface: '#11141B',
        hi: 'rgba(255,255,255,0.10)',
        lo: 'rgba(0,0,0,0.92)',
        wellBg: '#06080C',
        wellHi: 'rgba(0,0,0,0.90)',
        wellLo: 'rgba(255,255,255,0.08)',
        shadow: '#000000',
      }
    : isDark
      ? {
          surface: '#1A253B',
          hi: 'rgba(255,255,255,0.10)',
          lo: 'rgba(0,0,0,0.52)',
          wellBg: '#0D1424',
          wellHi: 'rgba(0,0,0,0.58)',
          wellLo: 'rgba(255,255,255,0.08)',
          shadow: '#000000',
        }
      : {
          surface: '#F4F6FB',
          hi: 'rgba(255,255,255,0.96)',
          lo: 'rgba(15,23,42,0.10)',
          wellBg: '#E4E8F1',
          wellHi: 'rgba(15,23,42,0.12)',
          wellLo: 'rgba(255,255,255,0.95)',
          shadow: '#0F172A',
        };

  const [activeTab, setActiveTab] = useState<FriendsTab>('all');
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequestSummary[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequestSummary[]>([]);
  const [friendsLoading, setFriendsLoading] = useState(false);

  const [directoryUsers, setDirectoryUsers] = useState<CommunityUser[]>([]);
  const [directoryTotal, setDirectoryTotal] = useState(0);
  const [directoryHasMore, setDirectoryHasMore] = useState(false);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryLoadingMore, setDirectoryLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [sentIds, setSentIds] = useState<Set<string>>(new Set());
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [tipTarget, setTipTarget] = useState<TipTarget | null>(null);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);

  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchFriends = useCallback(async () => {
    if (!token) return;
    setFriendsLoading(true);
    try {
      const res = await fetch(`${getApiBase()}/api/friends`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'ChezaDM',
        },
      });
      if (!res.ok) return;
      const data = (await res.json()) as FriendsResponse;
      setFriends(data.friends ?? []);
      setIncomingRequests(data.incomingRequests ?? []);
      setOutgoingRequests(data.outgoingRequests ?? []);
    } catch {
      // keep existing state on transient errors
    } finally {
      setFriendsLoading(false);
    }
  }, [token]);

  const fetchDirectory = useCallback(
    async (opts?: { q?: string; offset?: number; append?: boolean }) => {
      if (!token) return;
      const q = (opts?.q ?? searchQuery).trim();
      const offset = opts?.offset ?? 0;
      const append = Boolean(opts?.append);

      if (append) setDirectoryLoadingMore(true);
      else setDirectoryLoading(true);

      try {
        const params = new URLSearchParams({
          limit: String(PAGE_LIMIT),
          offset: String(offset),
        });
        if (q) params.set('q', q);
        const res = await fetch(`${getApiBase()}/api/users/directory?${params.toString()}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Requested-With': 'ChezaDM',
          },
        });
        if (!res.ok) return;
        const data = (await res.json()) as DirectoryResponse | CommunityUser[];
        const list = Array.isArray(data) ? data : data.users ?? [];
        const total = Array.isArray(data) ? list.length : Number(data.totalCount ?? list.length);
        const hasMore = Array.isArray(data) ? false : Boolean(data.hasMore);

        setDirectoryUsers((prev) => {
          if (!append) return list;
          const seen = new Set(prev.map((u) => u.id));
          return [...prev, ...list.filter((u) => !seen.has(u.id))];
        });
        setDirectoryTotal(total);
        setDirectoryHasMore(hasMore);
      } catch {
        // keep existing state
      } finally {
        setDirectoryLoading(false);
        setDirectoryLoadingMore(false);
      }
    },
    [token, searchQuery]
  );

  // Initial load for both lists immediately (no typing required)
  useEffect(() => {
    void fetchFriends();
    void fetchDirectory({ q: '', offset: 0, append: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Debounced live search against the community directory
  useEffect(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      void fetchDirectory({ q: searchQuery, offset: 0, append: false });
    }, 220);
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  const handleRefreshAll = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        fetchFriends(),
        fetchDirectory({ q: searchQuery, offset: 0, append: false }),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [fetchFriends, fetchDirectory, searchQuery]);

  const refreshQuietly = useCallback(() => {
    void fetchFriends();
    void fetchDirectory({ q: searchQuery, offset: 0, append: false });
  }, [fetchFriends, fetchDirectory, searchQuery]);

  useWS('FRIENDS_UPDATED', refreshQuietly);
  useWS<{ userId?: string; isOnline?: boolean; lastSeen?: number }>(
    'PRESENCE_UPDATE',
    useCallback((data) => {
      if (!data.userId) return;
      const uid = data.userId;
      const online = Boolean(data.isOnline);
      const seen = data.lastSeen;
      setFriends((prev) =>
        prev.map((f) =>
          f.id === uid ? { ...f, isOnline: online, lastSeen: seen ?? f.lastSeen } : f
        )
      );
      setDirectoryUsers((prev) =>
        prev.map((u) =>
          u.id === uid ? { ...u, isOnline: online, lastSeen: seen ?? u.lastSeen } : u
        )
      );
    }, [])
  );

  function setUserBusy(id: string, busy: boolean) {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function respondToRequest(id: string, action: 'accept' | 'decline') {
    if (!token) return;
    setUserBusy(id, true);
    try {
      const res = await fetch(`${getApiBase()}/api/friends/requests/${id}/respond`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
        },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) throw new Error('Failed');
      refreshQuietly();
    } catch {
      Alert.alert('Error', 'Could not respond to request.');
    } finally {
      setUserBusy(id, false);
    }
  }

  async function cancelOutgoingRequest(userId: string) {
    if (!token) return;
    setUserBusy(userId, true);
    try {
      const res = await fetch(`${getApiBase()}/api/friends/requests/${userId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'ChezaDM',
        },
      });
      if (!res.ok) throw new Error('Failed');
      setSentIds((prev) => {
        const next = new Set(prev);
        next.delete(userId);
        return next;
      });
      refreshQuietly();
    } catch {
      Alert.alert('Error', 'Could not cancel request.');
    } finally {
      setUserBusy(userId, false);
    }
  }

  async function sendRequest(userId: string) {
    if (!token) return;
    setUserBusy(userId, true);
    try {
      const res = await fetch(`${getApiBase()}/api/friends/requests`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
        },
        body: JSON.stringify({ recipientId: userId }),
      });
      if (res.ok || res.status === 409) {
        setSentIds((prev) => new Set([...prev, userId]));
        refreshQuietly();
      } else {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        Alert.alert('Error', data.error ?? 'Could not send request.');
      }
    } catch {
      Alert.alert('Error', 'Could not send friend request.');
    } finally {
      setUserBusy(userId, false);
    }
  }

  async function openChat(targetUserId: string) {
    if (!token) return;
    setUserBusy(targetUserId, true);
    try {
      const res = await fetch(`${getApiBase()}/api/friends/${targetUserId}/chat`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'ChezaDM',
        },
      });
      const data = (await res.json().catch(() => ({}))) as { roomId?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Failed');
      if (data.roomId) router.push(`/${data.roomId}` as never);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not open chat.');
    } finally {
      setUserBusy(targetUserId, false);
    }
  }

  const friendIdSet = useMemo(() => new Set(friends.map((f) => f.id)), [friends]);
  const incomingIdSet = useMemo(() => new Set(incomingRequests.map((r) => r.id)), [incomingRequests]);
  const outgoingIdSet = useMemo(() => new Set(outgoingRequests.map((r) => r.id)), [outgoingRequests]);

  const displayedFriends = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return friends.filter((f) => {
      if (onlineOnly && !f.isOnline) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        (f.username || '').toLowerCase().includes(q)
      );
    });
  }, [friends, onlineOnly, searchQuery]);

  const displayedDirectory = useMemo(() => {
    return directoryUsers.filter((u) => {
      if (u.id === user?.id) return false;
      if (onlineOnly && !u.isOnline) return false;
      return true;
    });
  }, [directoryUsers, onlineOnly, user?.id]);

  const onlineAllCount = useMemo(
    () => directoryUsers.filter((u) => u.id !== user?.id && u.isOnline).length,
    [directoryUsers, user?.id]
  );

  const onlineFriendsCount = useMemo(
    () => friends.filter((f) => f.isOnline).length,
    [friends]
  );

  const renderHeader = () => (
    <View style={styles.headerBlock}>
      {/* Incoming Friend Requests */}
      {incomingRequests.length > 0 && (
        <View style={styles.sectionWrap}>
          <Text style={[styles.sectionLabel, { color: theme.muted }]}>
            REQUESTS · {incomingRequests.length}
          </Text>
          {incomingRequests.map((req) => (
            <View
              key={req.id}
              style={[
                styles.cardRow,
                {
                  backgroundColor: neu.surface,
                  borderTopColor: neu.hi,
                  borderLeftColor: neu.hi,
                  borderBottomColor: neu.lo,
                  borderRightColor: neu.lo,
                  shadowColor: neu.shadow,
                },
              ]}
            >
              <TouchableOpacity
                style={styles.userHit}
                onPress={() => setProfileUserId(req.id)}
                activeOpacity={0.78}
              >
                <AvatarWithRings
                  name={req.name}
                  avatarUrl={req.avatarUrl}
                  size="sm"
                  style={{ marginRight: 11 }}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.nameText, { color: theme.text }]} numberOfLines={1}>
                    {req.name}
                  </Text>
                  <Text style={[styles.subText, { color: theme.muted }]} numberOfLines={1}>
                    @{req.username}
                  </Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.acceptBtn}
                disabled={busyIds.has(req.id)}
                onPress={() => void respondToRequest(req.id, 'accept')}
                activeOpacity={0.82}
              >
                <Text style={styles.acceptBtnText}>Accept</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.declineBtn}
                disabled={busyIds.has(req.id)}
                onPress={() => void respondToRequest(req.id, 'decline')}
                activeOpacity={0.82}
              >
                <Text style={styles.declineBtnText}>Decline</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      {/* Outgoing Requests (compact when on My Friends tab) */}
      {activeTab === 'friends' && outgoingRequests.length > 0 && (
        <View style={styles.sectionWrap}>
          <Text style={[styles.sectionLabel, { color: theme.muted }]}>
            SENT · {outgoingRequests.length}
          </Text>
          {outgoingRequests.map((req) => (
            <View
              key={req.id}
              style={[
                styles.cardRow,
                {
                  backgroundColor: neu.surface,
                  borderTopColor: neu.hi,
                  borderLeftColor: neu.hi,
                  borderBottomColor: neu.lo,
                  borderRightColor: neu.lo,
                  shadowColor: neu.shadow,
                },
              ]}
            >
              <TouchableOpacity
                style={styles.userHit}
                onPress={() => setProfileUserId(req.id)}
                activeOpacity={0.78}
              >
                <AvatarWithRings
                  name={req.name}
                  avatarUrl={req.avatarUrl}
                  size="sm"
                  style={{ marginRight: 11 }}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.nameText, { color: theme.text }]} numberOfLines={1}>
                    {req.name}
                  </Text>
                  <Text style={[styles.subText, { color: theme.muted }]} numberOfLines={1}>
                    @{req.username} · Pending
                  </Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.declineBtn}
                disabled={busyIds.has(req.id)}
                onPress={() => void cancelOutgoingRequest(req.id)}
                activeOpacity={0.82}
              >
                <Text style={styles.declineBtnText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      <Text style={[styles.sectionLabel, { color: theme.muted, marginTop: 4 }]}>
        {activeTab === 'all'
          ? `ALL PEOPLE · ${directoryTotal || displayedDirectory.length}`
          : `MY FRIENDS · ${displayedFriends.length}`}
      </Text>
    </View>
  );

  const renderFriendRow = ({ item }: { item: FriendSummary }) => (
    <View
      style={[
        styles.cardRow,
        {
          backgroundColor: neu.surface,
          borderTopColor: neu.hi,
          borderLeftColor: neu.hi,
          borderBottomColor: neu.lo,
          borderRightColor: neu.lo,
          shadowColor: neu.shadow,
        },
      ]}
    >
      <TouchableOpacity
        style={styles.userHit}
        onPress={() => setProfileUserId(item.id)}
        activeOpacity={0.78}
      >
        <AvatarWithRings
          name={item.name}
          avatarUrl={item.avatarUrl}
          size="md"
          isOnline={item.isOnline}
          style={{ marginRight: 12 }}
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.nameRow}>
            <Text style={[styles.nameText, { color: theme.text }]} numberOfLines={1}>
              {item.name}
            </Text>
            {item.isVerified && <VerifiedBadge size="xs" />}
          </View>
          <Text style={[styles.subText, { color: item.isOnline ? '#10B981' : theme.muted }]} numberOfLines={1}>
            @{item.username} · {item.isOnline ? 'Online' : formatLastSeen(item.lastSeen)}
          </Text>
        </View>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.tipBtn}
        onPress={() =>
          setTipTarget({
            id: item.id,
            name: item.name,
            username: item.username,
            avatarUrl: item.avatarUrl,
          })
        }
        hitSlop={4}
      >
        <Text style={styles.tipBtnText}>Tip</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.primaryActionBtn, { backgroundColor: accent.hex }]}
        disabled={busyIds.has(item.id)}
        onPress={() => void openChat(item.id)}
        activeOpacity={0.82}
      >
        <MessageCircle size={13} color="#ffffff" />
        <Text style={styles.primaryActionText}>Chat</Text>
      </TouchableOpacity>
    </View>
  );

  const renderDirectoryRow = ({ item }: { item: CommunityUser }) => {
    const isFriend = item.relationship === 'FRIEND' || friendIdSet.has(item.id);
    const isIncoming = item.relationship === 'INCOMING_REQUEST' || incomingIdSet.has(item.id);
    const isOutgoing =
      item.relationship === 'OUTGOING_REQUEST' ||
      outgoingIdSet.has(item.id) ||
      sentIds.has(item.id);
    const busy = busyIds.has(item.id);

    return (
      <View
        style={[
          styles.cardRow,
          {
            backgroundColor: neu.surface,
            borderTopColor: neu.hi,
            borderLeftColor: neu.hi,
            borderBottomColor: neu.lo,
            borderRightColor: neu.lo,
            shadowColor: neu.shadow,
          },
        ]}
      >
        <TouchableOpacity
          style={styles.userHit}
          onPress={() => setProfileUserId(item.id)}
          activeOpacity={0.78}
        >
          <AvatarWithRings
            name={item.name}
            avatarUrl={item.avatarUrl}
            size="md"
            isOnline={item.isOnline}
            style={{ marginRight: 12 }}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.nameRow}>
              <Text style={[styles.nameText, { color: theme.text }]} numberOfLines={1}>
                {item.name}
              </Text>
              {item.isVerified && <VerifiedBadge size="xs" />}
            </View>
            <Text style={[styles.subText, { color: item.isOnline ? '#10B981' : theme.muted }]} numberOfLines={1}>
              @{item.username} · {item.isOnline ? 'Online' : formatLastSeen(item.lastSeen)}
            </Text>
          </View>
        </TouchableOpacity>

        {isFriend ? (
          <View style={styles.actionGroup}>
            <TouchableOpacity
              style={styles.tipBtn}
              onPress={() =>
                setTipTarget({
                  id: item.id,
                  name: item.name,
                  username: item.username,
                  avatarUrl: item.avatarUrl,
                })
              }
              hitSlop={4}
            >
              <Text style={styles.tipBtnText}>Tip</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.primaryActionBtn, { backgroundColor: accent.hex }]}
              disabled={busy}
              onPress={() => void openChat(item.id)}
              activeOpacity={0.82}
            >
              <MessageCircle size={13} color="#ffffff" />
              <Text style={styles.primaryActionText}>Chat</Text>
            </TouchableOpacity>
          </View>
        ) : isIncoming ? (
          <View style={styles.actionGroup}>
            <TouchableOpacity
              style={styles.acceptBtn}
              disabled={busy}
              onPress={() => void respondToRequest(item.id, 'accept')}
              activeOpacity={0.82}
            >
              <Check size={13} color="#ffffff" />
              <Text style={styles.acceptBtnText}>Accept</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.declineBtn}
              disabled={busy}
              onPress={() => void respondToRequest(item.id, 'decline')}
              activeOpacity={0.82}
            >
              <X size={13} color="#E11D48" />
            </TouchableOpacity>
          </View>
        ) : isOutgoing ? (
          <TouchableOpacity
            style={styles.sentBtn}
            disabled={busy}
            onPress={() => void cancelOutgoingRequest(item.id)}
            activeOpacity={0.82}
          >
            <Text style={[styles.sentBtnText, { color: theme.muted }]}>Sent</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[styles.primaryActionBtn, { backgroundColor: accent.hex }]}
            disabled={busy}
            onPress={() => void sendRequest(item.id)}
            activeOpacity={0.82}
          >
            {busy ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <>
                <UserPlus size={13} color="#ffffff" />
                <Text style={styles.primaryActionText}>Add</Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const activeLoading = activeTab === 'all' ? directoryLoading && displayedDirectory.length === 0 : friendsLoading && displayedFriends.length === 0;

  return (
    <View style={[styles.container, { paddingTop: insets.top, backgroundColor: theme.bg }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <Text style={[styles.headerTitle, { color: theme.text }]}>People</Text>
        <TouchableOpacity
          style={[
            styles.onlineChip,
            onlineOnly
              ? {
                  backgroundColor: 'rgba(16,185,129,0.16)',
                  borderColor: 'rgba(16,185,129,0.45)',
                }
              : {
                  backgroundColor: neu.surface,
                  borderTopColor: neu.hi,
                  borderLeftColor: neu.hi,
                  borderBottomColor: neu.lo,
                  borderRightColor: neu.lo,
                },
          ]}
          onPress={() => setOnlineOnly((v) => !v)}
          activeOpacity={0.82}
        >
          <View style={[styles.onlineDot, { backgroundColor: onlineOnly ? '#10B981' : theme.muted }]} />
          <Text style={[styles.onlineChipText, { color: onlineOnly ? '#10B981' : theme.muted }]}>
            Online · {activeTab === 'all' ? onlineAllCount : onlineFriendsCount}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Controls: 3D Neumorphic Segmented Toggle + Recessed Search Bar */}
      <View style={styles.controlsWrap}>
        <View
          style={[
            styles.segmentTrack,
            {
              backgroundColor: neu.wellBg,
              borderTopColor: neu.wellHi,
              borderLeftColor: neu.wellHi,
              borderBottomColor: neu.wellLo,
              borderRightColor: neu.wellLo,
            },
          ]}
        >
          <TouchableOpacity
            style={[
              styles.segmentBtn,
              activeTab === 'all' && {
                backgroundColor: neu.surface,
                borderTopColor: neu.hi,
                borderLeftColor: neu.hi,
                borderBottomColor: neu.lo,
                borderRightColor: neu.lo,
                shadowColor: neu.shadow,
                shadowOffset: { width: 2, height: 3 },
                shadowOpacity: 0.2,
                shadowRadius: 4,
                elevation: 3,
              },
            ]}
            onPress={() => setActiveTab('all')}
            activeOpacity={0.85}
          >
            <Users size={14} color={activeTab === 'all' ? accent.hex : theme.muted} />
            <Text
              style={[
                styles.segmentText,
                { color: activeTab === 'all' ? theme.text : theme.muted },
              ]}
            >
              All People ({directoryTotal || displayedDirectory.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.segmentBtn,
              activeTab === 'friends' && {
                backgroundColor: neu.surface,
                borderTopColor: neu.hi,
                borderLeftColor: neu.hi,
                borderBottomColor: neu.lo,
                borderRightColor: neu.lo,
                shadowColor: neu.shadow,
                shadowOffset: { width: 2, height: 3 },
                shadowOpacity: 0.2,
                shadowRadius: 4,
                elevation: 3,
              },
            ]}
            onPress={() => setActiveTab('friends')}
            activeOpacity={0.85}
          >
            <UserCheck size={14} color={activeTab === 'friends' ? accent.hex : theme.muted} />
            <Text
              style={[
                styles.segmentText,
                { color: activeTab === 'friends' ? theme.text : theme.muted },
              ]}
            >
              My Friends ({friends.length})
            </Text>
          </TouchableOpacity>
        </View>

        <View
          style={[
            styles.searchWell,
            {
              backgroundColor: neu.wellBg,
              borderTopColor: neu.wellHi,
              borderLeftColor: neu.wellHi,
              borderBottomColor: neu.wellLo,
              borderRightColor: neu.wellLo,
            },
          ]}
        >
          <Search size={16} color={theme.muted} />
          <TextInput
            style={[styles.searchInput, { color: theme.text }]}
            placeholder={activeTab === 'all' ? 'Search all people by name or @username…' : 'Search your friends…'}
            placeholderTextColor={theme.muted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
          />
          {directoryLoading && activeTab === 'all' && (
            <ActivityIndicator size="small" color={theme.muted} />
          )}
          {searchQuery.length > 0 && (
            <TouchableOpacity
              onPress={() => setSearchQuery('')}
              hitSlop={8}
              style={[
                styles.clearBtn,
                {
                  backgroundColor: neu.surface,
                  borderTopColor: neu.hi,
                  borderLeftColor: neu.hi,
                  borderBottomColor: neu.lo,
                  borderRightColor: neu.lo,
                },
              ]}
            >
              <X size={13} color={theme.text} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {activeTab === 'all' ? (
        <FlatList
          data={displayedDirectory}
          keyExtractor={(item) => item.id}
          renderItem={renderDirectoryRow}
          ListHeaderComponent={renderHeader}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void handleRefreshAll()}
              tintColor={accent.hex}
              colors={[accent.hex]}
            />
          }
          ListEmptyComponent={
            activeLoading ? (
              <View style={styles.emptyState}>
                <ActivityIndicator size="small" color={accent.hex} />
                <Text style={[styles.emptyText, { color: theme.muted, marginTop: 10 }]}>
                  Loading community…
                </Text>
              </View>
            ) : (
              <View style={styles.emptyState}>
                <Text style={[styles.emptyText, { color: theme.muted }]}>
                  {searchQuery.trim()
                    ? 'No users match your search'
                    : onlineOnly
                      ? 'No one is online right now'
                      : 'No users found'}
                </Text>
              </View>
            )
          }
          ListFooterComponent={
            directoryHasMore && !onlineOnly ? (
              <TouchableOpacity
                style={[
                  styles.loadMoreBtn,
                  {
                    backgroundColor: neu.surface,
                    borderTopColor: neu.hi,
                    borderLeftColor: neu.hi,
                    borderBottomColor: neu.lo,
                    borderRightColor: neu.lo,
                  },
                ]}
                disabled={directoryLoadingMore}
                onPress={() =>
                  void fetchDirectory({
                    q: searchQuery,
                    offset: directoryUsers.length,
                    append: true,
                  })
                }
                activeOpacity={0.82}
              >
                {directoryLoadingMore ? (
                  <ActivityIndicator size="small" color={accent.hex} />
                ) : (
                  <Text style={[styles.loadMoreText, { color: theme.text }]}>Load more people</Text>
                )}
              </TouchableOpacity>
            ) : null
          }
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: 112 + insets.bottom },
            displayedDirectory.length === 0 ? { flexGrow: 1 } : null,
          ]}
        />
      ) : (
        <FlatList
          data={displayedFriends}
          keyExtractor={(item) => item.id}
          renderItem={renderFriendRow}
          ListHeaderComponent={renderHeader}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void handleRefreshAll()}
              tintColor={accent.hex}
              colors={[accent.hex]}
            />
          }
          ListEmptyComponent={
            activeLoading ? (
              <View style={styles.emptyState}>
                <ActivityIndicator size="small" color={accent.hex} />
              </View>
            ) : (
              <View style={styles.emptyState}>
                <Text style={[styles.emptyText, { color: theme.muted }]}>
                  {searchQuery.trim()
                    ? 'No matching friends'
                    : onlineOnly
                      ? 'No friends online right now'
                      : 'No friends yet — switch to All People to connect!'}
                </Text>
              </View>
            )
          }
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: 112 + insets.bottom },
            displayedFriends.length === 0 ? { flexGrow: 1 } : null,
          ]}
        />
      )}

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
    fontSize: 21,
    fontWeight: '800',
  },
  onlineChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  onlineDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  onlineChipText: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  controlsWrap: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 6,
    gap: 10,
  },
  segmentTrack: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 16,
    borderWidth: 1,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segmentText: {
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  searchWell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    padding: 0,
  },
  clearBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  listContent: {
    paddingHorizontal: 14,
    paddingTop: 4,
    gap: 8,
  },
  headerBlock: {
    marginBottom: 2,
  },
  sectionWrap: {
    marginBottom: 10,
    gap: 8,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    marginHorizontal: 4,
    marginBottom: 4,
    marginTop: 6,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 18,
    borderWidth: 1,
    shadowOffset: { width: 2, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 5,
    elevation: 2,
  },
  userHit: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    marginRight: 8,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  nameText: {
    fontSize: 14.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  subText: {
    fontSize: 12,
    marginTop: 1,
  },
  actionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  primaryActionText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '700',
  },
  acceptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#10B981',
    borderRadius: 11,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginRight: 5,
  },
  acceptBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  declineBtn: {
    backgroundColor: 'rgba(225,29,72,0.14)',
    borderRadius: 11,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  declineBtnText: {
    color: '#E11D48',
    fontSize: 12,
    fontWeight: '700',
  },
  sentBtn: {
    backgroundColor: 'rgba(100,116,139,0.18)',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  sentBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  tipBtn: {
    backgroundColor: 'rgba(16,185,129,0.14)',
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  tipBtnText: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '700',
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
    paddingHorizontal: 24,
  },
  emptyText: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  loadMoreBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 4,
  },
  loadMoreText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
