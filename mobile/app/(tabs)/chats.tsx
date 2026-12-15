import React, { useState } from 'react';
import {
  Alert,
  Animated,
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Bell, Menu, Plus, Search } from 'lucide-react-native';
import TipModal, { TipTarget } from '../../components/TipModal';
import WalletModal from '../../components/WalletModal';
import {
  Camera,
  Check,
  CheckCheck,
  Clock,
  FileText,
  Film,
  Flame,
  Gamepad2,
  ListChecks,
  Mic,
  PhoneCall,
  PhoneMissed,
  Receipt,
  Sparkles,
  Video,
  Volume2,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Room } from '@shared/types';
import { RoomType } from '@shared/types';
import { useAuth } from '../../context/AuthContext';
import { useWallet } from '../../context/WalletContext';
import { useRooms } from '../../hooks/useRooms';
import { buildSmartPreview, formatConversationTimestamp } from '../../utils/smartPreview';
import { formatLastSeen } from '@shared/utils/presence';
import Drawer from '../../components/Drawer';

const FORTY_EIGHT_H = 48 * 3600 * 1000;
const ACCENT_COLORS = ['#007BFF', '#10B981', '#F97316', '#E11D48', '#8B5CF6'] as const;
const FILTERS = ['All', 'Unread', 'Groups', 'Live', 'Expiring soon'] as const;
type Filter = (typeof FILTERS)[number];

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

function PreviewIcon({ name }: { name: string }) {
  const size = 13;
  const color = name === 'PhoneMissed' ? '#E11D48' : '#64748B';
  switch (name) {
    case 'Camera':
      return <Camera size={size} color={color} />;
    case 'Mic':
      return <Mic size={size} color={color} />;
    case 'Video':
      return <Video size={size} color={color} />;
    case 'Film':
      return <Film size={size} color={color} />;
    case 'FileText':
      return <FileText size={size} color={color} />;
    case 'ListChecks':
      return <ListChecks size={size} color={color} />;
    case 'Sparkles':
      return <Sparkles size={size} color={color} />;
    case 'Receipt':
      return <Receipt size={size} color={color} />;
    case 'Flame':
      return <Flame size={size} color={color} />;
    case 'Volume2':
      return <Volume2 size={size} color={color} />;
    case 'Gamepad2':
      return <Gamepad2 size={size} color={color} />;
    case 'Clock':
      return <Clock size={size} color={color} />;
    case 'PhoneCall':
      return <PhoneCall size={size} color={color} />;
    case 'PhoneMissed':
      return <PhoneMissed size={size} color={color} />;
    default:
      return null;
  }
}

export default function ChatsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, logout, token } = useAuth();
  const { wallet } = useWallet();
  const { rooms } = useRooms();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState<Filter>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [tipTarget, setTipTarget] = useState<TipTarget | null>(null);
  const [tipRoomId, setTipRoomId] = useState<string | undefined>(undefined);

  let filtered: Room[] = rooms;
  if (activeFilter === 'Unread') filtered = rooms.filter((r) => (r.unreadCount ?? 0) > 0);
  if (activeFilter === 'Groups') filtered = rooms.filter((r) => !r.isDirect && !r.isBroadcast);
  if (activeFilter === 'Live') filtered = rooms.filter((r) => r.isBroadcast === true);
  if (activeFilter === 'Expiring soon')
    filtered = rooms.filter(
      (r) => r.expiresAt !== undefined && r.expiresAt < Date.now() + FORTY_EIGHT_H
    );
  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase();
    filtered = filtered.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.directParticipant?.name ?? '').toLowerCase().includes(q)
    );
  }

  function RoomRow({ item }: { item: Room }) {
    const preview = buildSmartPreview(item.lastMessage, item.isDirect ?? false, user?.id ?? '');
    const isUnread = (item.unreadCount ?? 0) > 0;
    const title = item.isDirect ? item.directParticipant?.name ?? item.name : item.name;
    const timestamp = item.lastMessage?.timestamp ?? item.createdAt;
    const tsFormatted = formatConversationTimestamp(timestamp);

    const peerOnline = item.isDirect
      ? item.directParticipant?.isOnline ?? false
      : (item.onlineCount ?? 0) > 0;

    let statusLine: string;
    if (item.isDirect) {
      statusLine = item.directParticipant?.isOnline
        ? 'Online'
        : formatLastSeen(item.directParticipant?.lastSeen);
    } else if (item.isBroadcast) {
      statusLine = `Live room · ${item.onlineCount ?? 0} active`;
    } else {
      statusLine = `${item.onlineCount ?? 0} online · ${
        item.type === RoomType.GROUP ? 'Group' : 'Private'
      }`;
    }

    let previewColor = '#64748B';
    let previewFontWeight: '400' | '700' = '400';
    if (preview.tone === 'missed') {
      previewColor = '#E11D48';
      previewFontWeight = isUnread ? '700' : '400';
    } else if (isUnread) {
      previewColor = '#ffffff';
      previewFontWeight = '700';
    }

    return (
      <TouchableOpacity
        style={styles.row}
        onPress={() => router.push(`/(room)/${item.id}` as never)}
        activeOpacity={0.75}
      >
        {/* Avatar */}
        <View style={styles.avatarContainer}>
          {item.isDirect && item.directParticipant?.avatarUrl ? (
            <Image
              source={{ uri: item.directParticipant.avatarUrl }}
              style={styles.avatar}
              contentFit="cover"
            />
          ) : (
            <View
              style={[
                styles.avatar,
                { backgroundColor: getAvatarColor(item.id), alignItems: 'center', justifyContent: 'center' },
              ]}
            >
              <Text style={styles.avatarInitials}>{getInitials(title)}</Text>
            </View>
          )}
          {peerOnline && <View style={styles.onlineDot} />}
        </View>

        {/* Center content */}
        <View style={styles.rowCenter}>
          {/* Row 1: name + pin + timestamp */}
          <View style={styles.row1}>
            <Text style={[styles.roomName, isUnread && styles.roomNameUnread]} numberOfLines={1}>
              {title}
              {item.isPinned ? '  📌' : ''}
            </Text>
            <Text
              style={[
                styles.timestamp,
                isUnread && { color: '#007BFF', fontWeight: '700' },
              ]}
            >
              {tsFormatted}
            </Text>
          </View>

          {/* Row 2: presence subtitle */}
          <Text style={styles.statusLine} numberOfLines={1}>
            {statusLine}
          </Text>

          {/* Row 3: preview + tip + badge */}
          <View style={styles.row3}>
            <View style={styles.previewLeft}>
              {preview.icon ? <PreviewIcon name={preview.icon} /> : null}
              <Text
                style={[
                  styles.previewText,
                  { color: previewColor, fontWeight: previewFontWeight, marginLeft: preview.icon ? 4 : 0 },
                ]}
                numberOfLines={1}
              >
                {preview.text}
              </Text>
            </View>
            <View style={styles.row3Right}>
              {item.isDirect && (
                <TouchableOpacity
                  style={styles.tipBtn}
                  onPress={() => {
                    const peer = item.directParticipant;
                    if (peer) {
                      setTipRoomId(item.id);
                      setTipTarget({
                        id: peer.id,
                        name: peer.name,
                        username: peer.username,
                        avatarUrl: peer.avatarUrl,
                      });
                    }
                  }}
                  hitSlop={4}
                >
                  <Text style={styles.tipBtnText}>💰 Tip</Text>
                </TouchableOpacity>
              )}
              {/* Delivery/read ticks for own last message */}
              {(() => {
                const lastMsg = item.lastMessage;
                const isOwn = lastMsg && lastMsg.senderId === user?.id && !lastMsg.isBot;
                if (!isOwn || isUnread) return null;
                const hasRead = Boolean(lastMsg && (item.peerLastReadAt ?? 0) >= lastMsg.timestamp);
                const hasDelivered = Boolean(lastMsg && (item.peerLastDeliveredAt ?? 0) >= lastMsg.timestamp);
                const isPending = lastMsg?.status === 'PENDING';
                if (hasRead) return <CheckCheck size={14} color="#10B981" strokeWidth={2.5} />;
                if (hasDelivered) return <CheckCheck size={14} color="#64748B" />;
                if (isPending) return <Clock size={13} color="#64748B" />;
                return <Check size={14} color="#64748B" />;
              })()}
              {isUnread && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>
                    {(item.unreadCount ?? 0) > 99 ? '99+' : item.unreadCount}
                  </Text>
                </View>
              )}
            </View>
          </View>
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => setDrawerOpen(true)} hitSlop={8}>
          <Menu size={24} color="#ffffff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>ChezaDM</Text>
        <TouchableOpacity hitSlop={8}>
          <Bell size={22} color="#ffffff" />
        </TouchableOpacity>
      </View>

      {/* Search bar */}
      <View style={styles.searchBar}>
        <Search size={16} color="#64748B" />
        <TextInput
          style={styles.searchInput}
          placeholder="Search conversations…"
          placeholderTextColor="#64748B"
          value={searchQuery}
          onChangeText={setSearchQuery}
          returnKeyType="search"
        />
      </View>

      {/* Filter chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterRow}
        contentContainerStyle={styles.filterContent}
      >
        {FILTERS.map((f) => (
          <TouchableOpacity
            key={f}
            style={[styles.chip, activeFilter === f && styles.chipActive]}
            onPress={() => setActiveFilter(f)}
            activeOpacity={0.7}
          >
            <Text style={[styles.chipText, activeFilter === f && styles.chipTextActive]}>
              {f}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Room list */}
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <RoomRow item={item} />}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={styles.emptyText}>No conversations yet</Text>
          </View>
        }
        contentContainerStyle={filtered.length === 0 ? { flexGrow: 1 } : undefined}
      />

      {/* FAB */}
      <TouchableOpacity
        style={[styles.fab, { bottom: 20 + insets.bottom }]}
        onPress={() => router.push('/(tabs)/join')}
        activeOpacity={0.85}
      >
        <Plus size={28} color="#ffffff" />
      </TouchableOpacity>

      {/* Drawer */}
      {user && (
        <Drawer
          visible={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          user={user}
          rooms={rooms}
          incomingRequestCount={0}
          walletBalanceKes={wallet?.balanceKes}
          onNavigate={(dest) => {
            setDrawerOpen(false);
            if (dest === 'chats') router.push('/(tabs)/chats');
            else if (dest === 'calls') router.push('/(tabs)/calls');
            else if (dest === 'friends') router.push('/(tabs)/friends');
            else if (dest === 'live') router.push('/(tabs)/live' as never);
            else if (dest === 'join') router.push('/(tabs)/join');
            else if (dest === 'wallet') setWalletOpen(true);
            else if (dest === 'preferences') router.push('/settings');
            else if (dest === 'notifications') Alert.alert('Notifications', 'Notification inbox coming in Phase 4');
          }}
          onLogout={async () => {
            await logout();
            router.replace('/(auth)/login');
          }}
        />
      )}

      {/* Tip Modal */}
      <TipModal
        visible={tipTarget !== null}
        target={tipTarget}
        token={token}
        roomId={tipRoomId}
        onClose={() => {
          setTipTarget(null);
          setTipRoomId(undefined);
        }}
      />

      {/* Wallet Modal */}
      <WalletModal visible={walletOpen} onClose={() => setWalletOpen(false)} />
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
    fontSize: 18,
    fontWeight: '700',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#131C2E',
    borderRadius: 20,
    marginHorizontal: 12,
    marginVertical: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: '#ffffff',
    fontSize: 14,
    padding: 0,
  },
  filterRow: {
    flexShrink: 0,
  },
  filterContent: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  chip: {
    backgroundColor: '#131C2E',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginRight: 8,
  },
  chipActive: {
    backgroundColor: '#007BFF',
  },
  chipText: {
    color: '#64748B',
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
    backgroundColor: '#0a0f1e',
  },
  avatarContainer: {
    width: 48,
    height: 48,
    marginRight: 12,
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
  onlineDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#10B981',
    borderWidth: 2,
    borderColor: '#0a0f1e',
  },
  rowCenter: {
    flex: 1,
  },
  row1: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
  },
  roomName: {
    flex: 1,
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '500',
  },
  roomNameUnread: {
    fontWeight: '700',
  },
  timestamp: {
    color: '#64748B',
    fontSize: 11,
    marginLeft: 8,
  },
  statusLine: {
    color: '#64748B',
    fontSize: 11,
    marginBottom: 3,
  },
  row3: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  previewLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 8,
  },
  previewText: {
    fontSize: 13,
    flex: 1,
  },
  row3Right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tipBtn: {
    backgroundColor: 'rgba(16,185,129,0.15)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  tipBtnText: {
    color: '#10B981',
    fontSize: 11,
    fontWeight: '600',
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
  separator: {
    height: 1,
    backgroundColor: '#1B273E',
    marginLeft: 76,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 80,
  },
  emptyText: {
    color: '#64748B',
    fontSize: 15,
    textAlign: 'center',
  },
  fab: {
    position: 'absolute',
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#007BFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#007BFF',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 8,
  },
});
