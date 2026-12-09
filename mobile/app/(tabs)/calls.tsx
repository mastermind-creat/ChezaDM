import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { PhoneIncoming, PhoneMissed, PhoneOutgoing } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatConversationTimestamp } from '../../utils/smartPreview';
import type { CallLogEntry } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useWS } from '../../hooks/useWS';

const ACCENT_COLORS = ['#007BFF', '#10B981', '#F97316', '#E11D48', '#8B5CF6'] as const;
type CallFilter = 'All' | 'Missed';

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

export default function CallsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { token } = useAuth();
  const { theme, accent } = useTheme();

  const [entries, setEntries] = useState<CallLogEntry[]>([]);
  const [activeFilter, setActiveFilter] = useState<CallFilter>('All');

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

  useEffect(() => {
    fetchCalls();
    markSeen();
  }, [fetchCalls]);

  useWS('CALL_LOGS_UPDATED', fetchCalls);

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
              onPress={() => router.push(`/(room)/${item.roomId}` as never)}
              activeOpacity={0.75}
            >
              {/* Avatar */}
              <View style={{ marginRight: 12 }}>
                {item.peer.avatarUrl ? (
                  <Image
                    source={{ uri: item.peer.avatarUrl }}
                    style={styles.avatar}
                    contentFit="cover"
                  />
                ) : (
                  <View
                    style={[
                      styles.avatar,
                      {
                        backgroundColor: getAvatarColor(item.peer.id),
                        alignItems: 'center',
                        justifyContent: 'center',
                      },
                    ]}
                  >
                    <Text style={styles.avatarInitials}>
                      {getInitials(item.peer.name)}
                    </Text>
                  </View>
                )}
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

              {/* Timestamp */}
              <Text style={[styles.timestamp, { color: theme.muted }]}>
                {formatConversationTimestamp(item.startedAt)}
              </Text>
            </TouchableOpacity>
          );
        }}
        ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: theme.border }]} />}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={[styles.emptyText, { color: theme.muted }]}>No calls yet</Text>
          </View>
        }
        contentContainerStyle={filtered.length === 0 ? { flexGrow: 1 } : undefined}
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
  timestamp: {
    fontSize: 11,
    marginLeft: 8,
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
