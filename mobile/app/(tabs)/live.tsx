import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Radio, RefreshCw } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type Room, RoomType } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { useWS } from '../../hooks/useWS';
import { useTheme } from '../../context/ThemeContext';

// RoomType is imported for completeness per spec; kept here to avoid unused-import lint noise.
void RoomType;

export default function LiveScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { token } = useAuth();
  const { theme, accent } = useTheme();

  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [knockRoomId, setKnockRoomId] = useState<string | null>(null);
  const [knockMessage, setKnockMessage] = useState('');
  const [sendingId, setSendingId] = useState<string | null>(null);

  // Animated pulse for the header Live dot
  const pulseAnim = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 0.2, duration: 800, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 800, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [pulseAnim]);

  const fetchRooms = useCallback(async () => {
    if (!token) return;
    try {
      setError(null);
      const res = await fetch(`${getApiBase()}/api/rooms/broadcasts`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? 'Failed to load live rooms');
      }
      const data = (await res.json()) as Room[];
      setRooms(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load live rooms');
    }
  }, [token]);

  useEffect(() => {
    setLoading(true);
    fetchRooms().finally(() => setLoading(false));
  }, [fetchRooms]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchRooms();
    setRefreshing(false);
  }, [fetchRooms]);

  useWS('DISCOVER_ROOMS_UPDATED', fetchRooms);

  async function sendJoinRequest(roomId: string) {
    if (!token) return;
    setSendingId(roomId);
    try {
      const res = await fetch(`${getApiBase()}/api/rooms/${roomId}/request-join`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: knockMessage }),
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? 'Failed to send request');
      }
      setKnockRoomId(null);
      setKnockMessage('');
      Alert.alert('Request sent');
      await fetchRooms();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Failed to send request');
    } finally {
      setSendingId(null);
    }
  }

  function RoomCard({ item }: { item: Room }) {
    const dotAnim = useRef(new Animated.Value(1)).current;

    useEffect(() => {
      const anim = Animated.loop(
        Animated.sequence([
          Animated.timing(dotAnim, { toValue: 0.2, duration: 800, useNativeDriver: true }),
          Animated.timing(dotAnim, { toValue: 1, duration: 800, useNativeDriver: true }),
        ])
      );
      anim.start();
      return () => anim.stop();
    }, [dotAnim]);

    const canEnter =
      item.isMember === true ||
      !item.requiresApproval ||
      item.requestStatus === 'APPROVED';
    const isPending = item.requestStatus === 'PENDING';
    const isKnocking = knockRoomId === item.id;
    const isSending = sendingId === item.id;

    let approvalBadgeText = 'Open';
    let approvalBadgeBg = '#10B98120';
    let approvalBadgeColor = '#10B981';
    if (item.requiresApproval) {
      approvalBadgeText = item.allowMemberApproval ? 'Member approval' : 'Admin approval';
      approvalBadgeBg = '#F9731620';
      approvalBadgeColor = '#F97316';
    }

    // Stats: N online · M members [· by X]
    const statParts: string[] = [
      `${item.onlineCount ?? 0} online`,
      `${item.memberCount ?? 0} members`,
    ];
    if (item.creatorName) statParts.push(`by ${item.creatorName}`);
    const statsText = statParts.join(' · ');

    return (
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {/* Row 1: animated dot + name + LIVE pill */}
        <View style={styles.cardRow1}>
          <Animated.View style={[styles.liveDot, { opacity: dotAnim }]} />
          <Text style={[styles.cardName, { color: theme.text }]} numberOfLines={1}>
            {item.name}
          </Text>
          <View style={styles.liveBadge}>
            <Text style={styles.liveBadgeText}>LIVE</Text>
          </View>
        </View>

        {/* Broadcast note */}
        {!!item.broadcastNote && (
          <Text style={[styles.cardDesc, { color: theme.muted }]} numberOfLines={2}>
            {item.broadcastNote}
          </Text>
        )}

        {/* Stats row */}
        <Text style={[styles.cardStats, { color: theme.muted }]}>{statsText}</Text>

        {/* Code + approval badge */}
        <View style={styles.cardRow4}>
          <Text
            style={[
              styles.cardCode,
              {
                color: theme.muted,
                fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
              },
            ]}
          >
            {item.id}
          </Text>
          <View style={[styles.approvalBadge, { backgroundColor: approvalBadgeBg }]}>
            <Text style={[styles.approvalBadgeText, { color: approvalBadgeColor }]}>
              {approvalBadgeText}
            </Text>
          </View>
        </View>

        {/* Action button */}
        <View style={styles.cardActions}>
          {canEnter ? (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: accent.hex }]}
              onPress={() => router.push(`/${item.id}` as never)}
            >
              <Text style={styles.actionBtnText}>Enter</Text>
            </TouchableOpacity>
          ) : isPending ? (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: '#F59E0B' }]}
              disabled
            >
              <Text style={styles.actionBtnText}>Request Pending</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: '#F97316' }]}
              onPress={() => setKnockRoomId(item.id)}
            >
              <Text style={styles.actionBtnText}>Request to Join</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Inline knock form */}
        {isKnocking && (
          <View style={styles.knockRow}>
            <TextInput
              style={[
                styles.knockInput,
                {
                  backgroundColor: theme.bg,
                  color: theme.text,
                  borderColor: theme.border,
                },
              ]}
              placeholder="Optional message"
              placeholderTextColor={theme.muted}
              value={knockMessage}
              onChangeText={setKnockMessage}
            />
            <TouchableOpacity
              style={[styles.knockSendBtn, { backgroundColor: accent.hex }]}
              onPress={() => sendJoinRequest(item.id)}
              disabled={isSending}
            >
              {isSending ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text style={styles.actionBtnText}>Send</Text>
              )}
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top, backgroundColor: theme.bg }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Live Directory</Text>
        <View style={styles.headerRight}>
          <View style={styles.liveIndicator}>
            <Animated.View style={[styles.liveIndicatorDot, { opacity: pulseAnim }]} />
            <Text style={styles.liveIndicatorText}>Live</Text>
          </View>
          <TouchableOpacity onPress={fetchRooms} hitSlop={8} style={styles.refreshBtn}>
            <RefreshCw size={22} color={theme.text} />
          </TouchableOpacity>
        </View>
      </View>

      {loading && rooms.length === 0 ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={accent.hex} />
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text style={[styles.errorText, { color: '#E11D48' }]}>{error}</Text>
          <TouchableOpacity
            style={[styles.retryBtn, { borderColor: accent.hex }]}
            onPress={fetchRooms}
          >
            <Text style={[styles.retryBtnText, { color: accent.hex }]}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={rooms}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <RoomCard item={item} />}
          contentContainerStyle={rooms.length === 0 ? styles.emptyContent : styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={accent.hex}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Radio size={48} color={theme.muted} />
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                No live rooms right now
              </Text>
              <Text style={[styles.emptySubtitle, { color: theme.muted }]}>
                Create a broadcast from the + button
              </Text>
            </View>
          }
        />
      )}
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
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  liveIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  liveIndicatorDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#E11D48',
  },
  liveIndicatorText: {
    color: '#E11D48',
    fontSize: 12,
    fontWeight: '600',
  },
  refreshBtn: {
    padding: 2,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  errorText: {
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  retryBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 24,
    paddingVertical: 10,
    marginTop: 4,
  },
  retryBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  listContent: {
    paddingTop: 8,
    paddingBottom: 112,
  },
  emptyContent: {
    flexGrow: 1,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 80,
    gap: 10,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 8,
  },
  emptySubtitle: {
    fontSize: 13,
  },
  card: {
    borderRadius: 16,
    marginHorizontal: 12,
    marginBottom: 12,
    padding: 16,
    borderWidth: 1,
    gap: 8,
  },
  cardRow1: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#E11D48',
  },
  cardName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
  },
  liveBadge: {
    backgroundColor: '#E11D48',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  liveBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  cardDesc: {
    fontSize: 13,
  },
  cardStats: {
    fontSize: 11,
  },
  cardRow4: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardCode: {
    fontSize: 11,
    flex: 1,
  },
  approvalBadge: {
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  approvalBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  cardActions: {
    flexDirection: 'row',
    gap: 8,
  },
  actionBtn: {
    flex: 1,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  actionBtnText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 13,
  },
  knockRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  knockInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
  },
  knockSendBtn: {
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    minWidth: 70,
  },
});
