import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  Bell,
  BellOff,
  ChevronLeft,
  Download,
  Hash,
  Lock,
  Mail,
  MailOpen,
  Menu,
  Palette,
  Pin,
  Plus,
  Radio,
  Search,
  Users,
  X,
} from 'lucide-react-native';
import AvatarWithRings from '../../components/AvatarWithRings';
import ChatProfileModal from '../../components/ChatProfileModal';
import RoomThemeModal from '../../components/RoomThemeModal';
import TipModal, { TipTarget } from '../../components/TipModal';
import VerifiedBadge from '../../components/VerifiedBadge';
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
import { prefetchRoom } from '../../services/roomCache';
import { buildSmartPreview, formatConversationTimestamp } from '../../utils/smartPreview';
import { formatLastSeen } from '@shared/utils/presence';
import Drawer from '../../components/Drawer';
import { useTheme } from '../../context/ThemeContext';
import { useNotifications } from '../../context/NotificationContext';
import NotificationInbox from '../../components/NotificationInbox';
import MomentsBar from '../../components/MomentsBar';
import { generateShortID } from '@shared/utils/id';
import { getApiBase } from '@shared/services/apiClient';
import {
  areSystemNotificationsEnabled,
  openAppNotificationSettings,
} from '../../services/nativeNotifications';
import {
  checkForAndroidAppUpdate,
  dismissAndroidUpdateVersion,
  openApkDownload,
  type NativeAndroidRelease,
} from '../../services/appUpdater';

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

/** Pulsing red dot for the live rooms strip header */
function LiveDot() {
  const opacity = React.useRef(new Animated.Value(1)).current;
  React.useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.3, duration: 600, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 600, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [opacity]);
  return (
    <Animated.View
      style={{
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: '#E11D48',
        opacity,
        marginRight: 6,
      }}
    />
  );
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
    case 'Lock':
      return <Lock size={size} color={color} />;
    default:
      return null;
  }
}

export default function ChatsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, logout, token } = useAuth();
  const { wallet } = useWallet();
  const { rooms, loading, typingByRoom, refresh } = useRooms();
  const { theme, accent } = useTheme();
  const { unreadCount } = useNotifications();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const [showMyProfile, setShowMyProfile] = useState(false);
  const [activeFilter, setActiveFilter] = useState<Filter>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [tipTarget, setTipTarget] = useState<TipTarget | null>(null);
  const [tipRoomId, setTipRoomId] = useState<string | undefined>(undefined);
  const [showInbox, setShowInbox] = useState(false);

  // FAB bottom sheet state
  const [showStartSheet, setShowStartSheet] = useState(false);
  const [fabMode, setFabMode] = useState<null | 'group' | 'broadcast'>(null);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomNote, setNewRoomNote] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [peekRoom, setPeekRoom] = useState<Room | null>(null);
  const [themeRoom, setThemeRoom] = useState<Room | null>(null);
  const [notifBlocked, setNotifBlocked] = useState(false);
  const [availableApkRelease, setAvailableApkRelease] = useState<NativeAndroidRelease | null>(null);
  const lastUpdateCheckRef = React.useRef<number>(0);

  useFocusEffect(
    React.useCallback(() => {
      void refresh();
    }, [refresh])
  );

  React.useEffect(() => {
    let active = true;
    const checkNotif = async () => {
      const enabled = await areSystemNotificationsEnabled();
      if (active) setNotifBlocked(!enabled);
    };
    const checkAppUpdate = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastUpdateCheckRef.current < 10 * 60 * 1000) return;
      lastUpdateCheckRef.current = now;
      const result = await checkForAndroidAppUpdate();
      if (!active) return;
      if (result.hasUpdate && !result.dismissed && result.release) {
        setAvailableApkRelease(result.release);
      } else {
        setAvailableApkRelease(null);
      }
    };
    void checkNotif();
    void checkAppUpdate(true);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void checkNotif();
        void checkAppUpdate(false);
      }
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  async function patchRoomPrefs(room: Room, updates: { isPinned?: boolean; isMuted?: boolean }) {
    if (!token) return;
    try {
      const res = await fetch(`${getApiBase()}/api/rooms/${encodeURIComponent(String(room.id).toUpperCase())}/prefs`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error('prefs failed');
      setPeekRoom(null);
      void refresh();
    } catch {
      Alert.alert('Could not update', 'Please try again.');
    }
  }

  async function roomAction(room: Room, path: 'mark-read' | 'mark-unread' | 'extend') {
    if (!token) return;
    try {
      const res = await fetch(`${getApiBase()}/api/rooms/${encodeURIComponent(String(room.id).toUpperCase())}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error('action failed');
      setPeekRoom(null);
      void refresh();
    } catch {
      Alert.alert('Could not update', 'Please try again.');
    }
  }

  async function createRoom(type: 'PRIVATE' | 'GROUP' | 'BROADCAST') {
    if (!token) return;
    setCreatingRoom(true);
    try {
      const body: Record<string, unknown> = { id: generateShortID(), type };
      if (type === 'GROUP' || type === 'BROADCAST') body.name = newRoomName.trim() || 'New Room';
      if (type === 'BROADCAST') {
        body.isBroadcast = true;
        body.requiresApproval = false;
        body.broadcastNote = newRoomNote.trim() || undefined;
      }
      const res = await fetch(`${getApiBase()}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const room = (await res.json()) as { id?: string; error?: string };
      if (!res.ok) throw new Error(room.error ?? 'Failed to create room');
      setShowStartSheet(false);
      setFabMode(null);
      setNewRoomName('');
      setNewRoomNote('');
      if (room.id) router.push(`/${room.id}` as never);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Failed to create room');
    } finally {
      setCreatingRoom(false);
    }
  }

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

    let previewColor = theme.muted;
    let previewFontWeight: '400' | '700' = '400';
    if (preview.tone === 'missed') {
      previewColor = '#E11D48';
      previewFontWeight = isUnread ? '700' : '400';
    } else if (isUnread) {
      previewColor = theme.text;
      previewFontWeight = '700';
    }

    return (
      <TouchableOpacity
        style={[styles.row, { backgroundColor: theme.bg }]}
        onPressIn={() => {
          if (token) void prefetchRoom(item.id, token);
        }}
        onPress={() => router.push(`/${item.id}` as never)}
        onLongPress={() => setPeekRoom(item)}
        activeOpacity={0.75}
      >
        {/* Avatar */}
        <AvatarWithRings
          name={title}
          avatarUrl={item.isDirect ? item.directParticipant?.avatarUrl : undefined}
          size="md"
          expiresAt={item.expiresAt}
          isBroadcast={item.isBroadcast}
          isOnline={peerOnline}
          style={styles.avatarContainer}
        />

        {/* Center content */}
        <View style={styles.rowCenter}>
          {/* Row 1: name + verified + pin + timestamp */}
          <View style={styles.row1}>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 }}>
              <Text
                style={[styles.roomName, { color: theme.text, flex: 0, flexShrink: 1 }, isUnread && styles.roomNameUnread]}
                numberOfLines={1}
              >
                {title}
                {item.isPinned ? '  📌' : ''}
              </Text>
              {item.isDirect && item.directParticipant?.isVerified && <VerifiedBadge size="xs" />}
            </View>
            <Text
              style={[
                styles.timestamp,
                { color: isUnread ? accent.hex : theme.muted },
                isUnread && { fontWeight: '700' },
              ]}
            >
              {tsFormatted}
            </Text>
          </View>

          {/* Row 2: presence subtitle */}
          <Text style={[styles.statusLine, { color: theme.muted }]} numberOfLines={1}>
            {statusLine}
          </Text>

          {/* Row 3: preview / typing indicator + tip + ticks + badge */}
          <View style={styles.row3}>
            <View style={styles.previewLeft}>
              {(() => {
                const typingText = typingByRoom[item.id.toUpperCase()];
                if (typingText) {
                  return (
                    <Text
                      style={[
                        styles.previewText,
                        { color: '#10B981', fontWeight: '600' },
                      ]}
                      numberOfLines={1}
                    >
                      {item.isDirect ? 'typing…' : `${typingText} is typing…`}
                    </Text>
                  );
                }
                return (
                  <>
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
                  </>
                );
              })()}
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
              {/* Delivery/read ticks for own last message (green when read) */}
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
                <View style={[styles.badge, { backgroundColor: accent.hex }]}>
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
    <View style={[styles.container, { paddingTop: insets.top, backgroundColor: theme.bg }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: theme.bg, borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => setDrawerOpen(true)} hitSlop={8}>
          <View>
            <Menu size={24} color={theme.text} />
            {activeFilter !== 'All' && (
              <View style={[styles.menuFilterDot, { backgroundColor: accent.hex }]} />
            )}
          </View>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.text }]}>ChezaDM</Text>
        {/* Bell with unread badge */}
        <TouchableOpacity hitSlop={8} onPress={() => setShowInbox(true)}>
          <View>
            <Bell size={22} color={theme.text} />
            {unreadCount > 0 && (
              <View
                style={[
                  styles.bellBadge,
                  { backgroundColor: '#E11D48' },
                ]}
              >
                <Text style={styles.bellBadgeText}>
                  {unreadCount > 9 ? '9+' : unreadCount}
                </Text>
              </View>
            )}
          </View>
        </TouchableOpacity>
      </View>

      {notifBlocked && (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => void openAppNotificationSettings()}
          style={[
            styles.notifBanner,
            { backgroundColor: 'rgba(244,63,94,0.12)', borderColor: 'rgba(244,63,94,0.32)' },
          ]}
        >
          <BellOff size={16} color="#F43F5E" />
          <View style={{ flex: 1 }}>
            <Text style={[styles.notifBannerTitle, { color: theme.text }]}>
              Notifications are blocked by Android
            </Text>
            <Text style={[styles.notifBannerSub, { color: theme.muted }]}>
              Tap Enable to turn on message, call, and screen-wake alerts.
            </Text>
          </View>
          <View style={[styles.notifBannerBtn, { backgroundColor: '#F43F5E' }]}>
            <Text style={styles.notifBannerBtnText}>Enable</Text>
          </View>
        </TouchableOpacity>
      )}

      {availableApkRelease && (
        <View
          style={[
            styles.notifBanner,
            { backgroundColor: 'rgba(16,185,129,0.12)', borderColor: 'rgba(16,185,129,0.35)' },
          ]}
        >
          <Download size={16} color="#10B981" />
          <View style={{ flex: 1 }}>
            <Text style={[styles.notifBannerTitle, { color: theme.text }]}>
              App update available · v{availableApkRelease.versionName}
            </Text>
            <Text style={[styles.notifBannerSub, { color: theme.muted }]}>
              Tap Download to install the latest Android APK.
            </Text>
          </View>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => void openApkDownload(availableApkRelease)}
            style={[styles.notifBannerBtn, { backgroundColor: '#10B981' }]}
          >
            <Text style={styles.notifBannerBtnText}>Download</Text>
          </TouchableOpacity>
          <TouchableOpacity
            hitSlop={8}
            onPress={() => {
              const ver = availableApkRelease.versionName;
              setAvailableApkRelease(null);
              void dismissAndroidUpdateVersion(ver);
            }}
          >
            <X size={16} color={theme.muted} />
          </TouchableOpacity>
        </View>
      )}

      {/* Search bar */}
      <View style={[styles.searchBar, { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border }]}>
        <Search size={16} color={theme.muted} />
        <TextInput
          style={[styles.searchInput, { color: theme.text }]}
          placeholder="Search conversations…"
          placeholderTextColor={theme.muted}
          value={searchQuery}
          onChangeText={setSearchQuery}
          returnKeyType="search"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={8}>
            <X size={16} color={theme.muted} />
          </TouchableOpacity>
        )}
      </View>

      {/* Moments */}
      {!searchQuery.trim() && (
        <MomentsBar
          token={token}
          currentUserId={user?.id}
          currentUserName={user?.name ?? user?.username}
          currentUserAvatarUrl={user?.avatarUrl}
        />
      )}

      {/* Filter chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterRow}
        contentContainerStyle={styles.filterContent}
      >
        {FILTERS.map((f) => {
          const isActive = activeFilter === f;
          return (
            <TouchableOpacity
              key={f}
              style={[
                styles.chip,
                {
                  backgroundColor: isActive ? accent.hex : theme.card,
                  borderColor: theme.border,
                  borderWidth: 1,
                },
              ]}
              onPress={() => setActiveFilter(f)}
              activeOpacity={0.7}
            >
              <Text style={[styles.chipText, { color: isActive ? '#ffffff' : theme.muted }]}>
                {f}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Live rooms strip */}
      {activeFilter === 'All' && !searchQuery.trim() && rooms.some((r) => r.isBroadcast === true) && (
        <View>
          <View style={styles.stripHeader}>
            <LiveDot />
            <Text style={[styles.stripLabel, { color: theme.text }]}>
              {`Live now · ${rooms.filter((r) => r.isBroadcast).length}`}
            </Text>
            <TouchableOpacity onPress={() => router.push('/(tabs)/live' as never)} hitSlop={6}>
              <Text style={[styles.stripLink, { color: accent.hex }]}>Directory</Text>
            </TouchableOpacity>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, flexShrink: 0 }}
            contentContainerStyle={styles.stripScroll}
          >
            {rooms
              .filter((r) => r.isBroadcast === true)
              .map((r) => (
                <TouchableOpacity
                  key={r.id}
                  style={styles.stripItem}
                  onPress={() => router.push(`/${r.id}` as never)}
                  activeOpacity={0.75}
                >
                  <AvatarWithRings
                    name={r.name}
                    size="sm"
                    isBroadcast
                  />
                  <Text style={[styles.stripName, { color: theme.text }]} numberOfLines={1}>
                    {r.name.slice(0, 7)}
                  </Text>
                  <Text style={styles.stripActiveCount}>
                    {`${r.onlineCount ?? 0} active`}
                  </Text>
                </TouchableOpacity>
              ))}
          </ScrollView>
        </View>
      )}

      {/* Pinned rooms strip */}
      {activeFilter === 'All' && !searchQuery.trim() && rooms.some((r) => r.isPinned === true) && (
        <View>
          <View style={styles.stripHeader}>
            <Pin size={13} color={theme.muted} />
            <Text style={[styles.stripLabel, { color: theme.muted }]}>Pinned</Text>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, flexShrink: 0 }}
            contentContainerStyle={styles.stripScroll}
          >
            {rooms
              .filter((r) => r.isPinned === true)
              .map((r) => {
                const rTitle = r.isDirect ? (r.directParticipant?.name ?? r.name) : r.name;
                return (
                  <TouchableOpacity
                    key={r.id}
                    style={styles.stripItem}
                    onPress={() => router.push(`/${r.id}` as never)}
                    activeOpacity={0.75}
                  >
                    <AvatarWithRings
                      name={rTitle}
                      avatarUrl={r.isDirect ? r.directParticipant?.avatarUrl : undefined}
                      size="sm"
                      expiresAt={r.expiresAt}
                    />
                    <Text style={[styles.stripName, { color: theme.text }]} numberOfLines={1}>
                      {rTitle.slice(0, 7)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
          </ScrollView>
        </View>
      )}

      {/* Room list */}
      <View style={{ flex: 1, minHeight: 0 }}>
        <FlashList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <RoomRow item={item} />}
          estimatedItemSize={76}
          contentContainerStyle={{ paddingBottom: 84 }}
          ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: theme.border }]} />}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Text style={[styles.emptyText, { color: theme.muted }]}>No conversations yet</Text>
            </View>
          }
          refreshControl={
            <RefreshControl refreshing={loading} onRefresh={refresh} tintColor={accent.hex} />
          }
        />
      </View>

      {/* Restyled FAB (matches web Home.tsx) */}
      <TouchableOpacity
        style={[
          styles.fab,
          {
            bottom: 18,
            backgroundColor: accent.hex,
            shadowColor: accent.hex,
            borderWidth: 1,
            borderColor: 'rgba(255,255,255,0.28)',
          },
        ]}
        onPress={() => setShowStartSheet(true)}
        activeOpacity={0.85}
      >
        <Plus size={25} color="#ffffff" strokeWidth={2.4} />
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
            if (dest === 'chats') setActiveFilter('All');
            else if (dest === 'unread') setActiveFilter('Unread');
            else if (dest === 'expiring') setActiveFilter('Expiring soon');
            else if (dest === 'calls') router.push('/(tabs)/calls');
            else if (dest === 'friends') router.push('/(tabs)/friends');
            else if (dest === 'live') router.push('/(tabs)/live' as never);
            else if (dest === 'join') router.push('/(tabs)/join');
            else if (dest === 'profile') setShowMyProfile(true);
            else if (dest === 'wallet') setWalletOpen(true);
            else if (dest === 'preferences') router.push('/settings');
            else if (dest === 'notifications') setShowInbox(true);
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

      {/* Owner Profile Modal */}
      {user && (
        <ChatProfileModal
          visible={showMyProfile}
          userId={user.id}
          onClose={() => setShowMyProfile(false)}
        />
      )}

      {/* Notification Inbox */}
      <NotificationInbox visible={showInbox} onClose={() => setShowInbox(false)} />

      {/* FAB Start/Join Sheet */}
      <Modal
        visible={showStartSheet}
        transparent
        animationType="slide"
        onRequestClose={() => { setShowStartSheet(false); setFabMode(null); }}
      >
        <TouchableOpacity
          style={{ flex: 1 }}
          activeOpacity={1}
          onPress={() => { setShowStartSheet(false); setFabMode(null); }}
        />
        <View style={[styles.sheet, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
          {/* Handle bar */}
          <View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />

          {fabMode === null ? (
            <>
              <View style={styles.sheetHeaderRow}>
                <Text style={[styles.sheetTitle, { color: theme.text }]}>Start or Join</Text>
                <TouchableOpacity
                  onPress={() => { setShowStartSheet(false); setFabMode(null); }}
                  hitSlop={8}
                >
                  <X size={20} color={theme.muted} />
                </TouchableOpacity>
              </View>
              <View style={styles.tileGrid}>
                {/* Private */}
                <TouchableOpacity
                  style={[styles.tile, { backgroundColor: theme.bg, borderColor: theme.border }]}
                  onPress={() => createRoom('PRIVATE')}
                >
                  <View style={[styles.tileIcon, { backgroundColor: '#7C3AED20' }]}>
                    <Lock size={20} color="#8B5CF6" />
                  </View>
                  <Text style={[styles.tileTitle, { color: theme.text }]}>{`New Private\nSession`}</Text>
                  <Text style={[styles.tileSub, { color: theme.muted }]}>One-on-one private room</Text>
                </TouchableOpacity>

                {/* Group */}
                <TouchableOpacity
                  style={[styles.tile, { backgroundColor: theme.bg, borderColor: theme.border }]}
                  onPress={() => setFabMode('group')}
                >
                  <View style={[styles.tileIcon, { backgroundColor: '#10B98120' }]}>
                    <Users size={20} color="#10B981" />
                  </View>
                  <Text style={[styles.tileTitle, { color: theme.text }]}>{`Create\nGroup`}</Text>
                  <Text style={[styles.tileSub, { color: theme.muted }]}>Group chat room</Text>
                </TouchableOpacity>

                {/* Join with code */}
                <TouchableOpacity
                  style={[styles.tile, { backgroundColor: theme.bg, borderColor: theme.border }]}
                  onPress={() => { setShowStartSheet(false); setFabMode(null); router.push('/(tabs)/join'); }}
                >
                  <View style={[styles.tileIcon, { backgroundColor: `${accent.hex}20` }]}>
                    <Hash size={20} color={accent.hex} />
                  </View>
                  <Text style={[styles.tileTitle, { color: theme.text }]}>{`Join with\nCode`}</Text>
                  <Text style={[styles.tileSub, { color: theme.muted }]}>Enter a room code</Text>
                </TouchableOpacity>

                {/* Broadcast */}
                <TouchableOpacity
                  style={[styles.tile, { backgroundColor: theme.bg, borderColor: theme.border }]}
                  onPress={() => setFabMode('broadcast')}
                >
                  <View style={[styles.tileIcon, { backgroundColor: '#E11D4820' }]}>
                    <Radio size={20} color="#E11D48" />
                  </View>
                  <Text style={[styles.tileTitle, { color: theme.text }]}>{`Broadcast\nRoom Live`}</Text>
                  <Text style={[styles.tileSub, { color: theme.muted }]}>Stream to audience</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : fabMode === 'group' ? (
            <>
              <View style={styles.sheetHeaderRow}>
                <TouchableOpacity onPress={() => setFabMode(null)} hitSlop={8}>
                  <ChevronLeft size={22} color={theme.text} />
                </TouchableOpacity>
                <Text style={[styles.sheetTitle, { color: theme.text, flex: 1, marginBottom: 0 }]}>Create Group</Text>
                <TouchableOpacity onPress={() => { setShowStartSheet(false); setFabMode(null); }} hitSlop={8}>
                  <X size={20} color={theme.muted} />
                </TouchableOpacity>
              </View>
              <TextInput
                style={[styles.sheetInput, { backgroundColor: theme.bg, color: theme.text, borderColor: theme.border }]}
                placeholder="Group name"
                placeholderTextColor={theme.muted}
                value={newRoomName}
                onChangeText={setNewRoomName}
              />
              <TouchableOpacity
                style={[styles.sheetBtn, { backgroundColor: accent.hex }]}
                onPress={() => createRoom('GROUP')}
                disabled={creatingRoom}
              >
                {creatingRoom ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.sheetBtnText}>Create Group</Text>
                )}
              </TouchableOpacity>
            </>
          ) : (
            <>
              <View style={styles.sheetHeaderRow}>
                <TouchableOpacity onPress={() => setFabMode(null)} hitSlop={8}>
                  <ChevronLeft size={22} color={theme.text} />
                </TouchableOpacity>
                <Text style={[styles.sheetTitle, { color: theme.text, flex: 1, marginBottom: 0 }]}>Broadcast Room</Text>
                <TouchableOpacity onPress={() => { setShowStartSheet(false); setFabMode(null); }} hitSlop={8}>
                  <X size={20} color={theme.muted} />
                </TouchableOpacity>
              </View>
              <TextInput
                style={[styles.sheetInput, { backgroundColor: theme.bg, color: theme.text, borderColor: theme.border }]}
                placeholder="Room name"
                placeholderTextColor={theme.muted}
                value={newRoomName}
                onChangeText={setNewRoomName}
              />
              <TextInput
                style={[
                  styles.sheetInput,
                  { backgroundColor: theme.bg, color: theme.text, borderColor: theme.border, marginTop: 10 },
                ]}
                placeholder="Optional description"
                placeholderTextColor={theme.muted}
                value={newRoomNote}
                onChangeText={setNewRoomNote}
              />
              <TouchableOpacity
                style={[styles.sheetBtn, { backgroundColor: '#E11D48' }]}
                onPress={() => createRoom('BROADCAST')}
                disabled={creatingRoom}
              >
                {creatingRoom ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.sheetBtnText}>Go Live</Text>
                )}
              </TouchableOpacity>
            </>
          )}
        </View>
      </Modal>

      {/* Long-press peek / quick actions */}
      <Modal visible={peekRoom !== null} transparent animationType="slide" onRequestClose={() => setPeekRoom(null)}>
        <TouchableOpacity style={styles.peekBackdrop} activeOpacity={1} onPress={() => setPeekRoom(null)} />
        {peekRoom ? (
          <View style={[styles.peekPanel, { backgroundColor: theme.card, paddingBottom: insets.bottom + 16 }]}>
            <View style={styles.peekHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.peekTitle, { color: theme.text }]} numberOfLines={1}>
                  {peekRoom.isDirect ? peekRoom.directParticipant?.name ?? peekRoom.name : peekRoom.name}
                </Text>
                <Text style={[styles.peekPreview, { color: theme.muted }]} numberOfLines={3}>
                  {(() => {
                    const last = peekRoom.lastMessage;
                    if (!last) return 'No messages yet';
                    if (
                      last.e2eeError ||
                      last.e2eeEncrypted ||
                      (typeof last.content === 'string' && last.content.startsWith('e2ee:v1:'))
                    ) {
                      return `${last.senderName ? `${last.senderName}: ` : ''}Encrypted message`;
                    }
                    return last.content?.trim()
                      ? `${last.senderName ? `${last.senderName}: ` : ''}${last.content}`
                      : 'No messages yet';
                  })()}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setPeekRoom(null)} hitSlop={8}>
                <X color={theme.muted} size={20} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.peekAction}
              onPress={() => {
                const target = peekRoom;
                setPeekRoom(null);
                router.push(`/${target.id}` as never);
              }}
              activeOpacity={0.7}
            >
              <Text style={{ fontSize: 18 }}>↗</Text>
              <Text style={[styles.peekActionLabel, { color: theme.text }]}>Open chat</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.peekAction}
              onPress={() => {
                const target = peekRoom;
                setPeekRoom(null);
                setThemeRoom(target);
              }}
              activeOpacity={0.7}
            >
              <Palette color={accent.hex} size={18} />
              <Text style={[styles.peekActionLabel, { color: theme.text, flex: 1 }]}>Chat theme</Text>
              {(peekRoom.sharedTheme || peekRoom.sharedAccentColor || peekRoom.sharedWallpaper) ? (
                <Text style={{ color: accent.hex, fontSize: 11, fontWeight: '700' }}>Shared</Text>
              ) : null}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.peekAction}
              onPress={() => void patchRoomPrefs(peekRoom, { isPinned: !peekRoom.isPinned })}
              activeOpacity={0.7}
            >
              <Pin color={peekRoom.isPinned ? '#F59E0B' : theme.muted} size={18} />
              <Text style={[styles.peekActionLabel, { color: peekRoom.isPinned ? '#F59E0B' : theme.text }]}>
                {peekRoom.isPinned ? 'Unpin chat' : 'Pin chat'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.peekAction}
              onPress={() => void patchRoomPrefs(peekRoom, { isMuted: !peekRoom.isMuted })}
              activeOpacity={0.7}
            >
              {peekRoom.isMuted ? <Bell color={theme.muted} size={18} /> : <BellOff color={theme.muted} size={18} />}
              <Text style={[styles.peekActionLabel, { color: theme.text }]}>
                {peekRoom.isMuted ? 'Unmute notifications' : 'Mute notifications'}
              </Text>
            </TouchableOpacity>
            {(peekRoom.unreadCount ?? 0) > 0 ? (
              <TouchableOpacity style={styles.peekAction} onPress={() => void roomAction(peekRoom, 'mark-read')} activeOpacity={0.7}>
                <MailOpen color={theme.muted} size={18} />
                <Text style={[styles.peekActionLabel, { color: theme.text }]}>Mark as read</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={styles.peekAction} onPress={() => void roomAction(peekRoom, 'mark-unread')} activeOpacity={0.7}>
                <Mail color={theme.muted} size={18} />
                <Text style={[styles.peekActionLabel, { color: theme.text }]}>Mark as unread</Text>
              </TouchableOpacity>
            )}
            {peekRoom.expiresAt !== undefined && peekRoom.expiresAt !== null ? (
              <TouchableOpacity style={styles.peekAction} onPress={() => void roomAction(peekRoom, 'extend')} activeOpacity={0.7}>
                <Clock color={theme.muted} size={18} />
                <Text style={[styles.peekActionLabel, { color: theme.text }]}>Extend +48 hours</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </Modal>

      {themeRoom ? (
        <RoomThemeModal
          visible={themeRoom !== null}
          room={themeRoom}
          onClose={() => setThemeRoom(null)}
          onUpdateRoom={(patch) => {
            setThemeRoom((prev) => (prev ? { ...prev, ...patch } : prev));
            void refresh();
          }}
          token={token}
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
    fontSize: 18,
    fontWeight: '700',
  },
  bellBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  menuFilterDot: {
    position: 'absolute',
    top: 0,
    right: -2,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  bellBadgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '700',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    marginHorizontal: 12,
    marginVertical: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    padding: 0,
  },
  filterRow: {
    flexGrow: 0,
    flexShrink: 0,
  },
  filterContent: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  chip: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 6,
    alignSelf: 'flex-start',
  },
  chipText: {
    fontSize: 13,
    fontWeight: '500',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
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
    fontSize: 15,
    fontWeight: '500',
  },
  roomNameUnread: {
    fontWeight: '700',
  },
  timestamp: {
    fontSize: 11,
    marginLeft: 8,
  },
  statusLine: {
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
    marginLeft: 76,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 80,
  },
  emptyText: {
    fontSize: 15,
    textAlign: 'center',
  },
  fab: {
    position: 'absolute',
    right: 16,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 8,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  // Sheet styles
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 32,
    borderTopWidth: 1,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
  },
  tileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 8,
  },
  tile: {
    width: '47%',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    gap: 8,
  },
  tileIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  tileSub: {
    fontSize: 12,
  },
  sheetInput: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    borderWidth: 1,
    marginTop: 12,
  },
  sheetBtn: {
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 16,
  },
  sheetBtnText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 16,
  },
  // Strip styles
  stripHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 4,
    gap: 4,
  },
  stripLabel: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  stripLink: {
    fontSize: 12,
    fontWeight: '600',
  },
  stripScroll: {
    paddingHorizontal: 12,
    paddingBottom: 8,
    gap: 12,
  },
  stripItem: {
    alignItems: 'center',
    width: 52,
  },
  stripName: {
    fontSize: 10,
    marginTop: 4,
    textAlign: 'center',
  },
  stripActiveCount: {
    fontSize: 9,
    color: '#E11D48',
    textAlign: 'center',
  },
  // Peek sheet
  peekBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  peekPanel: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  peekHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingBottom: 12,
  },
  peekTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  peekPreview: {
    fontSize: 13,
    marginTop: 4,
    lineHeight: 18,
  },
  peekAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 13,
  },
  peekActionLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
  notifBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 12,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  notifBannerTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  notifBannerSub: {
    fontSize: 11,
    marginTop: 1,
  },
  notifBannerBtn: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  notifBannerBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
});
