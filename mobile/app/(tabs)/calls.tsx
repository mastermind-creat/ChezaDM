import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatConversationTimestamp } from '../../utils/smartPreview';
import type { CallLogEntry, FriendSummary } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useWS } from '../../hooks/useWS';
import { send } from '../../services/wsClient';
import { generateShortID } from '@shared/utils/id';
import AvatarWithRings from '../../components/AvatarWithRings';

type CallFilter = 'All' | 'Missed';

export default function CallsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { token } = useAuth();
  const { theme, accent } = useTheme();

  const [entries, setEntries] = useState<CallLogEntry[]>([]);
  const [activeFilter, setActiveFilter] = useState<CallFilter>('All');
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  // friendsLoading tracks the initial fetch; unused in render but kept for
  // potential future loading indicator on the strip.
  const [friendsLoading, setFriendsLoading] = useState(false); // eslint-disable-line @typescript-eslint/no-unused-vars

  const fetchCalls = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${getApiBase()}/api/calls`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as CallLogEntry[];
      setEntries(data);
    } catch {
      // silent — calls log is non-critical
    }
  }, [token]);

  async function markSeen() {
    if (!token) return;
    try {
      await fetch(`${getApiBase()}/api/calls/seen`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // silent
    }
  }

  async function fetchFriends() {
    if (!token) return;
    setFriendsLoading(true);
    try {
      const res = await fetch(`${getApiBase()}/api/friends`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as FriendSummary[];
      setFriends(data.slice(0, 8));
    } catch {
      // silent
    } finally {
      setFriendsLoading(false);
    }
  }

  useEffect(() => {
    fetchCalls();
    markSeen();
    fetchFriends();
  // fetchFriends is defined in the same render scope and doesn't need to be
  // in deps — it only uses token which is stable for the life of the session.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchCalls]);

  useWS('CALL_LOGS_UPDATED', fetchCalls);

  function sendCallInvite(targetId: string, kind: 'audio' | 'video') {
    send({ type: 'CALL_INVITE', callId: generateShortID(), roomId: targetId, kind });
  }

  const filtered =
    activeFilter === 'Missed'
      ? entries.filter(
          (e) => e.direction === 'missed' || e.direction === 'declined'
        )
      : entries;

  function DirectionIcon({ entry }: { entry: CallLogEntry }) {
    const missed = entry.direction === 'missed' || entry.direction === 'declined';
    if (missed) {
      return <PhoneMissed size={12} color="#E11D48" />;
    }
    if (entry.direction === 'outgoing') {
      return <PhoneOutgoing size={12} color={accent.hex} />;
    }
    return <PhoneIncoming size={12} color="#10B981" />;
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top, backgroundColor: theme.bg }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Calls</Text>
      </View>

      {/* Filter bar */}
      <View style={styles.filterRow}>
        {(['All', 'Missed'] as CallFilter[]).map((f) => (
          <TouchableOpacity
            key={f}
            style={[
              styles.chip,
              { backgroundColor: theme.card, borderColor: theme.border, borderWidth: 1 },
              activeFilter === f && { backgroundColor: accent.hex, borderColor: accent.hex },
            ]}
            onPress={() => setActiveFilter(f)}
            activeOpacity={0.7}
          >
            <Text style={[styles.chipText, { color: theme.muted }, activeFilter === f && styles.chipTextActive]}>
              {f}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Quick-call friends strip */}
      {friends.length > 0 && (
        <View style={{ marginBottom: 8 }}>
          <Text
            style={{
              color: theme.muted,
              fontSize: 12,
              fontWeight: '600',
              paddingHorizontal: 16,
              paddingVertical: 6,
              textTransform: 'uppercase',
              letterSpacing: 0.5,
            }}
          >
            Quick call
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 12, gap: 12 }}
          >
            {friends.map((f) => (
              <TouchableOpacity
                key={f.id}
                onPress={() => sendCallInvite(f.id, 'audio')}
                style={{ alignItems: 'center', width: 56 }}
              >
                <AvatarWithRings
                  name={f.name}
                  avatarUrl={f.avatarUrl}
                  size="md"
                  isOnline={f.isOnline}
                />
                <Text
                  style={{ color: theme.muted, fontSize: 11, marginTop: 4 }}
                  numberOfLines={1}
                >
                  {f.name.slice(0, 8)}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => {
          const isMissed = item.direction === 'missed' || item.direction === 'declined';
          const durationLabel =
            item.durationSec > 0
              ? ` · ${Math.floor(item.durationSec / 60)}m ${item.durationSec % 60}s`
              : ' · Missed';
          const kindLabel = item.kind === 'video' ? 'Video call' : 'Voice call';

          return (
            <TouchableOpacity
              style={[styles.row, isMissed && styles.rowMissed]}
              onPress={() => router.push(`/${item.roomId}` as never)}
              activeOpacity={0.75}
            >
              {/* Avatar */}
              <View style={{ marginRight: 12 }}>
                <AvatarWithRings
                  name={item.peer.name}
                  avatarUrl={item.peer.avatarUrl}
                  size="md"
                />
              </View>

              {/* Center */}
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                  <Text style={[styles.peerName, { color: theme.text }]}>{item.peer.name}</Text>
                  <DirectionIcon entry={item} />
                </View>
                <Text style={[styles.callSubtitle, { color: theme.muted }]}>
                  {kindLabel}
                  {durationLabel}
                </Text>
              </View>

              {/* Right side: timestamp + call-back buttons */}
              <View style={styles.rightSide}>
                <Text style={[styles.timestamp, { color: theme.muted }]}>
                  {formatConversationTimestamp(item.startedAt)}
                </Text>
                <View style={styles.callBtns}>
                  {/* Audio call-back */}
                  <TouchableOpacity
                    style={[styles.callBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
                    onPress={() =>
                      send({ type: 'CALL_INVITE', callId: generateShortID(), roomId: item.roomId, kind: 'audio' })
                    }
                    hitSlop={4}
                  >
                    <Phone size={16} color={accent.hex} />
                  </TouchableOpacity>
                  {/* Video call-back — only for video calls */}
                  {item.kind === 'video' && (
                    <TouchableOpacity
                      style={[styles.callBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
                      onPress={() =>
                        send({ type: 'CALL_INVITE', callId: generateShortID(), roomId: item.roomId, kind: 'video' })
                      }
                      hitSlop={4}
                    >
                      <Video size={16} color={accent.hex} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </TouchableOpacity>
          );
        }}
        ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: theme.border }]} />}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={[styles.emptyText, { color: theme.muted }]}>No calls yet</Text>
          </View>
        }
        contentContainerStyle={[
          { paddingBottom: 108 + insets.bottom },
          filtered.length === 0 ? { flexGrow: 1 } : null,
        ]}
      />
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
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  chip: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '500',
  },
  chipTextActive: {
    color: '#ffffff',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  rowMissed: {
    backgroundColor: '#1a0a0f',
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  avatarInitials: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  peerName: {
    fontSize: 15,
    fontWeight: '700',
  },
  callSubtitle: {
    fontSize: 12,
  },
  rightSide: {
    alignItems: 'flex-end',
    gap: 6,
  },
  timestamp: {
    fontSize: 11,
  },
  callBtns: {
    flexDirection: 'row',
    gap: 6,
  }, 
  callBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  separator: {
    height: 1,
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
});
