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
import { useE2ee } from '../../context/E2eeContext';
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

interface RoomRowProps {
  item: Room;
  typingText?: string;
  userId: string;
  theme: ReturnType<typeof useTheme>['theme'];
  accentHex: string;
  token: string | null;
  decryptMessageContent: ReturnType<typeof useE2ee>['decryptMessageContent'];
  onOpenRoom: (roomId: string) => void;
  onLongPressRoom: (room: Room) => void;
  onTipPeer: (roomId: string, target: TipTarget) => void;
}

const RoomRow = React.memo(function RoomRow({
  item,
  typingText,
  userId,
  theme,
  accentHex,
  token,
  decryptMessageContent,
  onOpenRoom,
  onLongPressRoom,
  onTipPeer,
}: RoomRowProps) {
  const decLast = item.lastMessage
    ? decryptMessageContent(item.lastMessage, item.id, item.directParticipant?.e2eePublicKey)
    : null;
  const effectiveLast =
    item.lastMessage && decLast && decLast.isEncrypted && !decLast.isLocked
      ? {
          ...item.lastMessage,
          content: decLast.text,
          e2eeEncrypted: false,
          e2eeError: undefined,
        }
      : item.lastMessage;
  const preview = buildSmartPreview(effectiveLast, item.isDirect ?? false, userId);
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
    statusLine = `Live · ${item.onlineCount ?? 0}`;
  } else {
    statusLine = `${item.onlineCount ?? 0} online`;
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

  const lastMsg = item.lastMessage;
  const isOwnLast = Boolean(lastMsg && lastMsg.senderId === userId && !lastMsg.isBot);
  const hasRead = Boolean(lastMsg && (item.peerLastReadAt ?? 0) >= lastMsg.timestamp);
  const hasDelivered = Boolean(lastMsg && (item.peerLastDeliveredAt ?? 0) >= lastMsg.timestamp);
  const isPending = lastMsg?.status === 'PENDING';

  return (
    <TouchableOpacity
      style={[styles.row, { backgroundColor: theme.bg }]}
      onPressIn={() => {
        if (token) void prefetchRoom(item.id, token);
      }}
      onPress={() => onOpenRoom(item.id)}
      onLongPress={() => onLongPressRoom(item)}
      activeOpacity={0.75}
    >
      <AvatarWithRings
        name={title}
        avatarUrl={item.isDirect ? item.directParticipant?.avatarUrl : undefined}
        size="md"
        expiresAt={item.expiresAt}
        isBroadcast={item.isBroadcast}
        isOnline={peerOnline}
        style={styles.avatarContainer}
      />

      <View style={styles.rowCenter}>
        <View style={styles.row1}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 }}>
            <Text
              style={[
                styles.roomName,
                { color: theme.text, flex: 0, flexShrink: 1 },
                isUnread && styles.roomNameUnread,
              ]}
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
              { color: isUnread ? accentHex : theme.muted },
              isUnread && { fontWeight: '700' },
            ]}
          >
            {tsFormatted}
          </Text>
        </View>

        <Text style={[styles.statusLine, { color: theme.muted }]} numberOfLines={1}>
          {statusLine}
        </Text>

        <View style={styles.row3}>
          <View style={styles.previewLeft}>
            {typingText ? (
              <Text
                style={[styles.previewText, { color: '#10B981', fontWeight: '600' }]}
                numberOfLines={1}
              >
                {item.isDirect ? 'typing…' : `${typingText} typing…`}
              </Text>
            ) : (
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
            )}
          </View>
          <View style={styles.row3Right}>
            {item.isDirect && (
              <TouchableOpacity
                style={styles.tipBtn}
                onPress={() => {
                  const peer = item.directParticipant;
                  if (peer) {
                    onTipPeer(item.id, {
                      id: peer.id,
                      name: peer.name,
                      username: peer.username,
                      avatarUrl: peer.avatarUrl,
                    });
                  }
                }}
                hitSlop={4}
              >
                <Text style={styles.tipBtnText}>Tip</Text>
              </TouchableOpacity>
            )}
            {isOwnLast && !isUnread && (
              hasRead ? (
                <CheckCheck size={14} color="#10B981" strokeWidth={2.5} />
              ) : hasDelivered ? (
                <CheckCheck size={14} color="#64748B" />
              ) : isPending ? (
                <Clock size={13} color="#64748B" />
              ) : (
                <Check size={14} color="#64748B" />
              )
            )}
            {isUnread && (
              <View style={[styles.badge, { backgroundColor: accentHex }]}>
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
});

export default function ChatsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, logout, token } = useAuth();
  const { decryptMessageContent } = useE2ee();
  const { wallet } = useWallet();
  const { rooms, loading, refreshing, typingByRoom, refresh, updateRoomLocal } = useRooms();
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

  const [peekRoom, setPeekRoom] = useState<Room | null>(null);
  const [themeRoom, setThemeRoom] = useState<Room | null>(null);
  const [notifBlocked, setNotifBlocked] = useState(false);
  const [availableApkRelease, setAvailableApkRelease] = useState<NativeAndroidRelease | null>(null);
  const lastUpdateCheckRef = React.useRef<number>(0);
  const pendingDownloadRef = React.useRef<boolean>(false);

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
        pendingDownloadRef.current = false;
      }
    };
    void checkNotif();
    void checkAppUpdate(true);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        const shouldForce = pendingDownloadRef.current;
        pendingDownloadRef.current = false;
        void checkNotif();
        void checkAppUpdate(shouldForce);
      }
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  const patchRoomPrefs = React.useCallback(
    async (room: Room, updates: { isPinned?: boolean; isMuted?: boolean }) => {
      if (!token) return;
      updateRoomLocal(room.id, updates);
      setPeekRoom(null);
      try {
        const res = await fetch(`${getApiBase()}/api/rooms/${encodeURIComponent(String(room.id).toUpperCase())}/prefs`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'ChezaDM',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(updates),
        });
        if (!res.ok) throw new Error('prefs failed');
      } catch {
        Alert.alert('Could not update', 'Please try again.');
        void refresh({ force: true });
      }
    },
    [token, updateRoomLocal, refresh]
  );

  const roomAction = React.useCallback(
    async (room: Room, path: 'mark-read' | 'mark-unread' | 'extend') => {
      if (!token) return;
      if (path === 'mark-read') updateRoomLocal(room.id, { unreadCount: 0 });
      setPeekRoom(null);
      try {
        const res = await fetch(`${getApiBase()}/api/rooms/${encodeURIComponent(String(room.id).toUpperCase())}/${path}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'ChezaDM',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({}),
        });
        if (!res.ok) throw new Error('action failed');
        void refresh({ force: true });
      } catch {
        Alert.alert('Could not update', 'Please try again.');
        void refresh({ force: true });
      }
    },
    [token, updateRoomLocal, refresh]
  );

  const filtered = React.useMemo(() => {
    let list: Room[] = rooms;
    if (activeFilter === 'Unread') list = list.filter((r) => (r.unreadCount ?? 0) > 0);
    else if (activeFilter === 'Groups') list = list.filter((r) => !r.isDirect && !r.isBroadcast);
    else if (activeFilter === 'Live') list = list.filter((r) => r.isBroadcast === true);
    else if (activeFilter === 'Expiring soon') {
      const cutoff = Date.now() + FORTY_EIGHT_H;
      list = list.filter((r) => r.expiresAt !== undefined && r.expiresAt < cutoff);
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          (r.directParticipant?.name ?? '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [rooms, activeFilter, searchQuery]);

  const liveRooms = React.useMemo(
    () => (activeFilter === 'All' && !searchQuery.trim() ? rooms.filter((r) => r.isBroadcast === true) : []),
    [rooms, activeFilter, searchQuery]
  );

  const pinnedRooms = React.useMemo(
    () => (activeFilter === 'All' && !searchQuery.trim() ? rooms.filter((r) => r.isPinned === true) : []),
    [rooms, activeFilter, searchQuery]
  );

  const handleOpenRoom = React.useCallback(
    (roomId: string) => {
      router.push(`/${roomId}` as never);
    },
    [router]
  );

  const handleLongPressRoom = React.useCallback((room: Room) => {
    setPeekRoom(room);
  }, []);

  const handleTipPeer = React.useCallback((roomId: string, target: TipTarget) => {
    setTipRoomId(roomId);
    setTipTarget(target);
  }, []);

  const keyExtractor = React.useCallback((item: Room) => item.id, []);

  const renderRoomItem = React.useCallback(
    ({ item }: { item: Room }) => (
      <RoomRow
        item={item}
        typingText={typingByRoom[item.id.toUpperCase()]}
        userId={user?.id ?? ''}
        theme={theme}
        accentHex={accent.hex}
        token={token}
        decryptMessageContent={decryptMessageContent}
        onOpenRoom={handleOpenRoom}
        onLongPressRoom={handleLongPressRoom}
        onTipPeer={handleTipPeer}
      />
    ),
    [
      typingByRoom,
      user?.id,
      theme,
      accent.hex,
      token,
      decryptMessageContent,
      handleOpenRoom,
      handleLongPressRoom,
      handleTipPeer,
    ]
  );

  const renderSeparator = React.useCallback(
    () => <View style={[styles.separator, { backgroundColor: theme.border }]} />,
    [theme.border]
  );

  const isAmoled = theme.id === 'amoled';
  const isDark = theme.isDark;
  const neu = isAmoled
    ? {
        btnBg: '#12151E',
        btnHi: 'rgba(255,255,255,0.12)',
        btnLo: 'rgba(0,0,0,0.92)',
        wellBg: '#06080D',
        wellHi: 'rgba(0,0,0,0.92)',
        wellLo: 'rgba(255,255,255,0.08)',
        chipBg: '#11141C',
        chipHi: 'rgba(255,255,255,0.10)',
        chipLo: 'rgba(0,0,0,0.88)',
        shadow: '#000000',
      }
    : isDark
      ? {
          btnBg: '#1A253C',
          btnHi: 'rgba(255,255,255,0.11)',
          btnLo: 'rgba(0,0,0,0.58)',
          wellBg: '#0F1625',
          wellHi: 'rgba(0,0,0,0.62)',
          wellLo: 'rgba(255,255,255,0.075)',
          chipBg: '#182237',
          chipHi: 'rgba(255,255,255,0.09)',
          chipLo: 'rgba(0,0,0,0.52)',
          shadow: '#000000',
        }
      : {
          btnBg: '#F6F8FC',
          btnHi: 'rgba(255,255,255,0.98)',
          btnLo: 'rgba(15,23,42,0.11)',
          wellBg: '#EBF0F8',
          wellHi: 'rgba(15,23,42,0.12)',
          wellLo: 'rgba(255,255,255,0.96)',
          chipBg: '#F5F7FC',
          chipHi: 'rgba(255,255,255,0.96)',
          chipLo: 'rgba(15,23,42,0.10)',
          shadow: '#0F172A',
        };

  return (
    <View style={[styles.container, { paddingTop: insets.top, backgroundColor: theme.bg }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: theme.bg, borderBottomColor: theme.border }]}>
        <TouchableOpacity
          onPress={() => setDrawerOpen(true)}
          activeOpacity={0.8}
          hitSlop={6}
          style={[
            styles.neuHeaderBtn,
            {
              backgroundColor: neu.btnBg,
              borderTopColor: neu.btnHi,
              borderLeftColor: neu.btnHi,
              borderBottomColor: neu.btnLo,
              borderRightColor: neu.btnLo,
              shadowColor: neu.shadow,
            },
          ]}
        >
          <View>
            <Menu size={20} color={theme.text} />
            {activeFilter !== 'All' && (
              <View style={[styles.menuFilterDot, { backgroundColor: accent.hex }]} />
            )}
          </View>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.text }]}>ChezaDM</Text>
        {/* Bell with unread badge */}
        <TouchableOpacity
          hitSlop={6}
          activeOpacity={0.8}
          onPress={() => setShowInbox(true)}
          style={[
            styles.neuHeaderBtn,
            {
              backgroundColor: neu.btnBg,
              borderTopColor: neu.btnHi,
              borderLeftColor: neu.btnHi,
              borderBottomColor: neu.btnLo,
              borderRightColor: neu.btnLo,
              shadowColor: neu.shadow,
            },
          ]}
        >
          <View>
            <Bell size={19} color={theme.text} />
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
              Notifications off
            </Text>
            <Text style={[styles.notifBannerSub, { color: theme.muted }]}>
              Tap to enable alerts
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
              Update v{availableApkRelease.versionName}
            </Text>
            <Text style={[styles.notifBannerSub, { color: theme.muted }]}>
              Ready to install
            </Text>
          </View>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              pendingDownloadRef.current = true;
              void openApkDownload(availableApkRelease);
            }}
            style={[styles.notifBannerBtn, { backgroundColor: '#10B981' }]}
          >
            <Text style={styles.notifBannerBtnText}>Install</Text>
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

      {/* Search bar (recessed neumorphic well) */}
      <View
        style={[
          styles.searchBar,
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
          placeholder="Search conversations…"
          placeholderTextColor={theme.muted}
          value={searchQuery}
          onChangeText={setSearchQuery}
          returnKeyType="search"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity
            onPress={() => setSearchQuery('')}
            hitSlop={8}
            style={[
              styles.searchClearBtn,
              {
                backgroundColor: neu.btnBg,
                borderTopColor: neu.btnHi,
                borderLeftColor: neu.btnHi,
                borderBottomColor: neu.btnLo,
                borderRightColor: neu.btnLo,
              },
            ]}
          >
            <X size={13} color={theme.muted} />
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

      {/* Filter chips (extruded 3D resting / domed active) */}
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
                isActive
                  ? {
                      backgroundColor: accent.hex,
                      borderTopColor: 'rgba(255,255,255,0.34)',
                      borderLeftColor: 'rgba(255,255,255,0.22)',
                      borderBottomColor: 'rgba(0,0,0,0.24)',
                      borderRightColor: 'rgba(0,0,0,0.18)',
                      shadowColor: accent.hex,
                      shadowOffset: { width: 0, height: 4 },
                      shadowOpacity: 0.36,
                      shadowRadius: 8,
                      elevation: 5,
                    }
                  : {
                      backgroundColor: neu.chipBg,
                      borderTopColor: neu.chipHi,
                      borderLeftColor: neu.chipHi,
                      borderBottomColor: neu.chipLo,
                      borderRightColor: neu.chipLo,
                      shadowColor: neu.shadow,
                      shadowOffset: { width: 0, height: 2 },
                      shadowOpacity: isDark ? 0.38 : 0.10,
                      shadowRadius: 5,
                      elevation: 2,
                    },
              ]}
              onPress={() => setActiveFilter(f)}
              activeOpacity={0.78}
            >
              <Text
                style={[
                  styles.chipText,
                  {
                    color: isActive ? '#ffffff' : theme.muted,
                    fontWeight: isActive ? '700' : '600',
                  },
                ]}
              >
                {f}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Live rooms strip */}
      {liveRooms.length > 0 && (
        <View>
          <View style={styles.stripHeader}>
            <LiveDot />
            <Text style={[styles.stripLabel, { color: theme.text }]}>
              {`Live · ${liveRooms.length}`}
            </Text>
            <TouchableOpacity onPress={() => router.push('/(tabs)/live' as never)} hitSlop={6}>
              <Text style={[styles.stripLink, { color: accent.hex }]}>All</Text>
            </TouchableOpacity>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, flexShrink: 0 }}
            contentContainerStyle={styles.stripScroll}
          >
            {liveRooms.map((r) => (
              <TouchableOpacity
                key={r.id}
                style={styles.stripItem}
                onPress={() => handleOpenRoom(r.id)}
                activeOpacity={0.75}
              >
                <AvatarWithRings name={r.name} size="sm" isBroadcast />
                <Text style={[styles.stripName, { color: theme.text }]} numberOfLines={1}>
                  {r.name.slice(0, 7)}
                </Text>
                <Text style={styles.stripActiveCount}>{`${r.onlineCount ?? 0}`}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Pinned rooms strip */}
      {pinnedRooms.length > 0 && (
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
            {pinnedRooms.map((r) => {
              const rTitle = r.isDirect ? (r.directParticipant?.name ?? r.name) : r.name;
              return (
                <TouchableOpacity
                  key={r.id}
                  style={styles.stripItem}
                  onPress={() => handleOpenRoom(r.id)}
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
          keyExtractor={keyExtractor}
          renderItem={renderRoomItem}
          extraData={typingByRoom}
          estimatedItemSize={76}
          contentContainerStyle={{ paddingBottom: 112 + insets.bottom }}
          ItemSeparatorComponent={renderSeparator}
          ListEmptyComponent={
            loading && rooms.length === 0 ? (
              <View style={styles.skeletonList}>
                {[0, 1, 2, 3, 4].map((idx) => (
                  <View key={idx} style={styles.skeletonRow}>
                    <View
                      style={[
                        styles.skeletonAvatar,
                        { backgroundColor: theme.card, opacity: 1 - idx * 0.14 },
                      ]}
                    />
                    <View style={styles.skeletonBody}>
                      <View
                        style={[
                          styles.skeletonLine,
                          { width: '48%', backgroundColor: theme.card, opacity: 1 - idx * 0.14 },
                        ]}
                      />
                      <View
                        style={[
                          styles.skeletonLineShort,
                          { width: '76%', backgroundColor: theme.card, opacity: 0.75 - idx * 0.12 },
                        ]}
                      />
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <View style={styles.emptyState}>
                <Text style={[styles.emptyText, { color: theme.muted }]}>No chats yet</Text>
                <TouchableOpacity
                  onPress={() => router.push('/(tabs)/friends' as never)}
                  activeOpacity={0.85}
                  style={[styles.emptyCta, { backgroundColor: accent.hex }]}
                >
                  <Text style={styles.emptyCtaText}>Find people</Text>
                </TouchableOpacity>
              </View>
            )
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => refresh({ manual: true })}
              tintColor={accent.hex}
            />
          }
        />
      </View>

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
                    const dec = decryptMessageContent(
                      last,
                      peekRoom.id,
                      peekRoom.directParticipant?.e2eePublicKey
                    );
                    if (dec.isLocked) {
                      return `${last.senderName ? `${last.senderName}: ` : ''}Encrypted message`;
                    }
                    const text = dec.isEncrypted ? dec.text : last.content;
                    return text?.trim()
                      ? `${last.senderName ? `${last.senderName}: ` : ''}${text}`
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
            updateRoomLocal(themeRoom.id, patch);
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
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  neuHeaderBtn: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  bellBadge: {
    position: 'absolute',
    top: -6,
    right: -6,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  menuFilterDot: {
    position: 'absolute',
    top: -2,
    right: -3,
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
    borderRadius: 22,
    borderWidth: 1,
    marginHorizontal: 12,
    marginVertical: 8,
    paddingVertical: 9,
    paddingHorizontal: 14,
    gap: 8,
  },
  searchClearBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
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
    paddingVertical: 10,
    gap: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  chip: {
    borderRadius: 17,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 7,
    alignSelf: 'flex-start',
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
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
  skeletonList: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
  },
  skeletonAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  skeletonBody: {
    flex: 1,
    gap: 8,
  },
  skeletonLine: {
    height: 12,
    borderRadius: 6,
  },
  skeletonLineShort: {
    height: 10,
    borderRadius: 5,
  },
  emptyText: {
    fontSize: 15,
    textAlign: 'center',
    marginBottom: 12,
  },
  emptyCta: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 14,
  },
  emptyCtaText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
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
