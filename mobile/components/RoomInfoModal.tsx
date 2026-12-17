/**
 * RoomInfoModal — bottom sheet with room details, members, shared/personal themes, and admin controls.
 */
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image } from 'expo-image';
import {
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  ExternalLink,
  Film,
  Globe,
  Lock,
  Palette,
  Pin,
  PinOff,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UserMinus,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { findBubbleStyleById } from '@shared/constants/bubbleStyles';
import { MONETIZATION_PRICING } from '@shared/constants/videoThemes';
import type { Room, RoomMemberSummary, ThemeType } from '@shared/types';
import { RoomType } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';
import { isPaystackCheckoutUrl } from '@shared/utils/safeUrl';
import {
  useTheme,
  THEME_OPTIONS,
  BACKDROP_OPTIONS,
  extractChatBgMedia,
} from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useWallet } from '../context/WalletContext';
import MonetizationModal from './MonetizationModal';
import VerifiedBadge from './VerifiedBadge';
import VideoThemePickerModal from './VideoThemePickerModal';
import BubbleStyleModal from './BubbleStyleModal';

export interface RoomInfoModalProps {
  visible: boolean;
  room: Room;
  members: RoomMemberSummary[];
  onClose: () => void;
  onUpdateRoom?: (patch: Partial<Room>) => void;
  token: string | null;
}

const ACCENT_OPTIONS = ['#007BFF', '#10B981', '#F97316', '#E11D48', '#8B5CF6'];

const AVATAR_COLORS = [
  '#6366F1', '#8B5CF6', '#EC4899', '#F59E0B', '#10B981',
  '#3B82F6', '#EF4444', '#14B8A6', '#F97316', '#06B6D4',
];

function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

interface JoinRequest {
  id: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  message?: string;
}

export default function RoomInfoModal({
  visible,
  room,
  members,
  onClose,
  onUpdateRoom,
  token,
}: RoomInfoModalProps) {
  const insets = useSafeAreaInsets();
  const { theme, accent, chatBg, setVideoChatBg } = useTheme();
  const { user } = useAuth();
  const {
    wallet,
    monetization,
    purchaseMonetizationItem,
    verifyPaystackPayment,
    refreshMonetization,
  } = useWallet();

  const [roomName, setRoomName] = useState(room.name);
  const [isMuted, setIsMuted] = useState(room.isMuted ?? false);
  const [isPinned, setIsPinned] = useState(room.isPinned ?? false);
  const [joinRequests, setJoinRequests] = useState<JoinRequest[]>([]);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [sharedCopied, setSharedCopied] = useState(false);
  const [newMemberUsername, setNewMemberUsername] = useState('');
  const [addingMember, setAddingMember] = useState(false);
  const [requiresApproval, setRequiresApproval] = useState(room.requiresApproval ?? false);
  const [allowMemberApproval, setAllowMemberApproval] = useState(room.allowMemberApproval ?? false);
  const [broadcastNote, setBroadcastNote] = useState(room.broadcastNote ?? '');
  const [showMediaPicker, setShowMediaPicker] = useState(false);
  const [showBubblePicker, setShowBubblePicker] = useState(false);
  const [showMonetization, setShowMonetization] = useState(false);
  const [showBoostPanel, setShowBoostPanel] = useState(false);
  const [boostPhone, setBoostPhone] = useState(
    wallet?.payoutSettings.method === 'MPESA'
      ? wallet.payoutSettings.accountNumber
      : user?.phone || ''
  );
  const [boostBusy, setBoostBusy] = useState<'WALLET' | 'STK_PUSH' | 'CHECKOUT' | null>(null);
  const [boostVerifying, setBoostVerifying] = useState(false);
  const [boostError, setBoostError] = useState<string | null>(null);
  const [pendingBoost, setPendingBoost] = useState<{
    mode: 'STK_PUSH' | 'CHECKOUT';
    reference: string;
    displayText?: string;
    authorizationUrl?: string;
  } | null>(null);
  const boostVerifyingRef = useRef(false);
  const [togglingAdminId, setTogglingAdminId] = useState<string | null>(null);
  const [adminActionError, setAdminActionError] = useState<string | null>(null);
  const [localMembers, setLocalMembers] = useState<RoomMemberSummary[]>(members);

  const isVerified = useMemo(() => {
    const exp = Number(monetization?.premiumExpiresAt || user?.premiumExpiresAt || 0);
    return Boolean(monetization?.isVerified || user?.isVerified) && exp > Date.now();
  }, [monetization?.isVerified, monetization?.premiumExpiresAt, user?.isVerified, user?.premiumExpiresAt]);

  const isAdmin =
    room.adminIds?.includes(user?.id ?? '') || room.createdBy === user?.id;
  const isCreator = room.createdBy === user?.id;
  const isLive = room.isBroadcast ?? false;

  const hasSharedRoomTheme = Boolean(
    room.sharedTheme || room.sharedAccentColor || room.sharedWallpaper
  );
  const hasPersonalRoomTheme = Boolean(
    room.theme || room.accentColor || room.wallpaper
  );
  const canEditSharedTheme = Boolean(room.isDirect || isAdmin);

  const [themeAudience, setThemeAudience] = useState<'me' | 'shared'>(() => {
    if (room.isDirect) return hasSharedRoomTheme ? 'shared' : 'me';
    if (isAdmin) return hasPersonalRoomTheme && !hasSharedRoomTheme ? 'me' : 'shared';
    return 'me';
  });

  useEffect(() => {
    setLocalMembers(members);
  }, [members]);

  useEffect(() => {
    if (!visible) return;
    setRoomName(room.name);
    setRequiresApproval(room.requiresApproval ?? false);
    setAllowMemberApproval(room.allowMemberApproval ?? false);
    setBroadcastNote(room.broadcastNote ?? '');
    setIsMuted(room.isMuted ?? false);
    setIsPinned(room.isPinned ?? false);
    setAdminActionError(null);
    setShowBoostPanel(false);
    setPendingBoost(null);
    setBoostError(null);
    if (room.isDirect) {
      setThemeAudience(hasSharedRoomTheme ? 'shared' : 'me');
    } else if (isAdmin) {
      setThemeAudience(hasPersonalRoomTheme && !hasSharedRoomTheme ? 'me' : 'shared');
    } else {
      setThemeAudience('me');
    }
  }, [
    visible,
    room.id,
    room.name,
    room.requiresApproval,
    room.allowMemberApproval,
    room.broadcastNote,
    room.isMuted,
    room.isPinned,
    room.isDirect,
    isAdmin,
    hasSharedRoomTheme,
    hasPersonalRoomTheme,
  ]);

  useEffect(() => {
    if (boostPhone.trim()) return;
    const fallback =
      wallet?.payoutSettings.method === 'MPESA'
        ? wallet.payoutSettings.accountNumber
        : user?.phone || '';
    if (fallback) setBoostPhone(fallback);
  }, [wallet?.payoutSettings.method, wallet?.payoutSettings.accountNumber, user?.phone, boostPhone]);

  const handleVerifyBoost = useCallback(
    async (silentIfPending = false) => {
      const ref = pendingBoost?.reference;
      if (!ref || boostVerifyingRef.current) return;
      boostVerifyingRef.current = true;
      setBoostVerifying(true);
      if (!silentIfPending) setBoostError(null);
      try {
        const res = await verifyPaystackPayment(ref);
        if (res.status === 'SUCCESS') {
          setPendingBoost(null);
          setShowBoostPanel(false);
          if (res.room?.expiresAt) {
            onUpdateRoom?.({ expiresAt: res.room.expiresAt });
          }
          await refreshMonetization().catch(() => {});
          Alert.alert(
            'Room Boosted!',
            `Extended room expiry by ${MONETIZATION_PRICING.ROOM_BOOST_DAYS} days.`
          );
        } else if (res.status === 'FAILED') {
          setPendingBoost(null);
          setBoostError(res.message || 'Payment declined or cancelled.');
        } else if (!silentIfPending) {
          setBoostError(res.message || 'Still awaiting confirmation.');
        }
      } catch (err) {
        if (!silentIfPending) {
          setBoostError(err instanceof Error ? err.message : 'Unable to verify payment.');
        }
      } finally {
        boostVerifyingRef.current = false;
        setBoostVerifying(false);
      }
    },
    [pendingBoost?.reference, verifyPaystackPayment, onUpdateRoom, refreshMonetization]
  );

  useEffect(() => {
    if (!visible || pendingBoost?.mode !== 'STK_PUSH' || !pendingBoost.reference) return;
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      if (attempts > 30) {
        clearInterval(timer);
        return;
      }
      void handleVerifyBoost(true);
    }, 3000);
    return () => clearInterval(timer);
  }, [visible, pendingBoost?.mode, pendingBoost?.reference, handleVerifyBoost]);

  const handleBoostRoom = useCallback(
    async (method: 'WALLET' | 'STK_PUSH' | 'CHECKOUT') => {
      if (boostBusy) return;
      if (method === 'STK_PUSH' && !isVerified && !boostPhone.trim()) {
        setBoostError('Enter your M-Pesa phone number (e.g. 0712345678).');
        return;
      }
      setBoostError(null);
      setBoostBusy(method);
      try {
        const res = await purchaseMonetizationItem({
          itemType: 'ROOM_BOOST',
          itemId: room.id,
          roomId: room.id,
          paymentMethod: isVerified ? 'WALLET' : method,
          phone: method === 'STK_PUSH' && !isVerified ? boostPhone.trim() : undefined,
        });
        if (res.status === 'COMPLETED') {
          setShowBoostPanel(false);
          if (res.room?.expiresAt) {
            onUpdateRoom?.({ expiresAt: res.room.expiresAt });
          }
          Alert.alert(
            'Room Boosted!',
            `Extended room expiry by ${MONETIZATION_PRICING.ROOM_BOOST_DAYS} days.`
          );
        } else if (res.reference) {
          setPendingBoost({
            mode: res.paymentMethod === 'CHECKOUT' ? 'CHECKOUT' : 'STK_PUSH',
            reference: res.reference,
            displayText: res.displayText,
            authorizationUrl: res.authorizationUrl,
          });
        }
      } catch (err) {
        setBoostError(err instanceof Error ? err.message : 'Could not boost room.');
      } finally {
        setBoostBusy(null);
      }
    },
    [boostBusy, isVerified, boostPhone, purchaseMonetizationItem, room.id, onUpdateRoom]
  );

  const effectiveAudience: 'me' | 'shared' = canEditSharedTheme ? themeAudience : 'me';
  const displayedTheme =
    effectiveAudience === 'shared' ? room.sharedTheme || '' : room.theme || '';
  const displayedAccent =
    effectiveAudience === 'shared' ? room.sharedAccentColor || '' : room.accentColor || '';
  const displayedWallpaper =
    effectiveAudience === 'shared' ? room.sharedWallpaper || '' : room.wallpaper || '';

  const ownRoomMedia = extractChatBgMedia(displayedWallpaper);

  const typeBadge =
    room.type === RoomType.GROUP
      ? 'Group'
      : room.isDirect
        ? 'Private'
        : isLive
          ? 'Live'
          : 'Room';

  const baseUrl = (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
  const roomCode = encodeURIComponent(String(room.id).toUpperCase());

  // Load join requests for admins.
  useEffect(() => {
    if (!visible || !isAdmin || !token) return;
    fetch(`${baseUrl}/api/rooms/${roomCode}/join-requests`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Requested-With': 'ChezaDM',
      },
    })
      .then((r) => r.json())
      .then((data: JoinRequest[]) => setJoinRequests(Array.isArray(data) ? data : []))
      .catch(() => setJoinRequests([]));
  }, [visible, isAdmin, token, roomCode, baseUrl]);

  const handleShareCode = useCallback(async () => {
    try {
      await Share.share({
        message: `Join my ChezaDM room "${room.name}" using code: ${room.id}`,
      });
      setSharedCopied(true);
      setTimeout(() => setSharedCopied(false), 1800);
    } catch {
      Alert.alert('Room code', room.id);
    }
  }, [room.id, room.name]);

  const patchPrefs = useCallback(
    async (updates: {
      isPinned?: boolean;
      isMuted?: boolean;
      theme?: ThemeType | '';
      accentColor?: string;
      wallpaper?: string;
    }) => {
      const res = await fetch(`${baseUrl}/api/rooms/${roomCode}/prefs`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error('Could not update room preferences');
    },
    [baseUrl, roomCode, token]
  );

  const patchSharedTheme = useCallback(
    async (updates: {
      theme?: ThemeType | '';
      accentColor?: string;
      wallpaper?: string;
      preserveCallerPrefs?: boolean;
    }) => {
      const res = await fetch(`${baseUrl}/api/rooms/${roomCode}/shared-theme`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(updates),
      });
      const data = (await res.json().catch(() => ({}))) as {
        room?: Room;
        clearPersonalTheme?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not update shared theme');
      if (data.room) {
        onUpdateRoom?.({
          sharedTheme: data.room.sharedTheme,
          sharedAccentColor: data.room.sharedAccentColor,
          sharedWallpaper: data.room.sharedWallpaper,
          sharedThemeBy: data.room.sharedThemeBy,
          ...(data.clearPersonalTheme
            ? { theme: undefined, accentColor: undefined, wallpaper: undefined }
            : {}),
        });
      }
    },
    [baseUrl, roomCode, token, onUpdateRoom]
  );

  const applyThemeUpdate = useCallback(
    async (updates: { theme?: ThemeType | ''; accentColor?: string; wallpaper?: string }) => {
      try {
        if (effectiveAudience === 'shared') {
          onUpdateRoom?.({
            ...(updates.theme !== undefined ? { sharedTheme: updates.theme || undefined } : {}),
            ...(updates.accentColor !== undefined
              ? { sharedAccentColor: updates.accentColor || undefined }
              : {}),
            ...(updates.wallpaper !== undefined
              ? { sharedWallpaper: updates.wallpaper || undefined }
              : {}),
            ...(updates.theme ? { theme: undefined } : {}),
            ...(updates.accentColor ? { accentColor: undefined } : {}),
            ...(updates.wallpaper ? { wallpaper: undefined } : {}),
          });
          await patchSharedTheme(updates);
        } else {
          onUpdateRoom?.({
            ...(updates.theme !== undefined ? { theme: updates.theme || undefined } : {}),
            ...(updates.accentColor !== undefined
              ? { accentColor: updates.accentColor || undefined }
              : {}),
            ...(updates.wallpaper !== undefined
              ? { wallpaper: updates.wallpaper || undefined }
              : {}),
          });
          await patchPrefs(updates);
        }
      } catch (err) {
        Alert.alert('Theme error', err instanceof Error ? err.message : 'Could not update theme.');
      }
    },
    [effectiveAudience, onUpdateRoom, patchSharedTheme, patchPrefs]
  );

  const handleSwitchAudience = useCallback(
    async (next: 'me' | 'shared') => {
      if (next === effectiveAudience || !canEditSharedTheme) return;
      try {
        if (next === 'shared') {
          if (!hasSharedRoomTheme && hasPersonalRoomTheme) {
            await patchSharedTheme({
              theme: room.theme || '',
              accentColor: room.accentColor || '',
              wallpaper: room.wallpaper || '',
            });
          }
          setThemeAudience('shared');
          return;
        }
        if (room.isDirect && hasSharedRoomTheme) {
          await patchSharedTheme({
            theme: '',
            accentColor: '',
            wallpaper: '',
            preserveCallerPrefs: true,
          });
          onUpdateRoom?.({
            theme: room.sharedTheme || room.theme,
            accentColor: room.sharedAccentColor || room.accentColor,
            wallpaper: room.sharedWallpaper || room.wallpaper,
            sharedTheme: undefined,
            sharedAccentColor: undefined,
            sharedWallpaper: undefined,
          });
        }
        setThemeAudience('me');
      } catch (err) {
        Alert.alert('Error', err instanceof Error ? err.message : 'Could not switch theme visibility.');
      }
    },
    [
      effectiveAudience,
      canEditSharedTheme,
      hasSharedRoomTheme,
      hasPersonalRoomTheme,
      room.theme,
      room.accentColor,
      room.wallpaper,
      room.isDirect,
      room.sharedTheme,
      room.sharedAccentColor,
      room.sharedWallpaper,
      patchSharedTheme,
      onUpdateRoom,
    ]
  );

  const togglePin = useCallback(() => {
    const next = !isPinned;
    setIsPinned(next);
    onUpdateRoom?.({ isPinned: next });
    patchPrefs({ isPinned: next }).catch(() => {
      setIsPinned(!next);
      onUpdateRoom?.({ isPinned: !next });
    });
  }, [isPinned, patchPrefs, onUpdateRoom]);

  const toggleMute = useCallback(() => {
    const next = !isMuted;
    setIsMuted(next);
    onUpdateRoom?.({ isMuted: next });
    patchPrefs({ isMuted: next }).catch(() => {
      setIsMuted(!next);
      onUpdateRoom?.({ isMuted: !next });
    });
  }, [isMuted, patchPrefs, onUpdateRoom]);

  const patchBroadcast = useCallback(
    async (updates: {
      requiresApproval?: boolean;
      allowMemberApproval?: boolean;
      broadcastNote?: string;
    }) => {
      const res = await fetch(`${baseUrl}/api/rooms/${roomCode}/broadcast`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error('broadcast failed');
    },
    [baseUrl, roomCode, token]
  );

  const handleAddMember = useCallback(async () => {
    const username = newMemberUsername.trim().replace(/^@/, '');
    if (!username || addingMember) return;
    setAddingMember(true);
    try {
      const res = await fetch(`${baseUrl}/api/rooms/${roomCode}/members`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ username }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Could not add member');
      setNewMemberUsername('');
      Alert.alert('Member added', `@${username} was added to the room.`);
    } catch (e) {
      Alert.alert('Could not add member', e instanceof Error ? e.message : 'Please check the username.');
    } finally {
      setAddingMember(false);
    }
  }, [baseUrl, roomCode, token, newMemberUsername, addingMember]);

  const handleToggleAdmin = useCallback(
    async (memberId: string, makeAdmin: boolean) => {
      if (togglingAdminId || !token) return;
      setTogglingAdminId(memberId);
      setAdminActionError(null);
      try {
        const res = await fetch(
          `${baseUrl}/api/rooms/${roomCode}/members/${encodeURIComponent(memberId)}/admin`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'ChezaDM',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ isAdmin: makeAdmin }),
          }
        );
        const data = (await res.json().catch(() => ({}))) as {
          room?: Room;
          members?: RoomMemberSummary[];
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Unable to update admin role');
        if (Array.isArray(data.members)) {
          setLocalMembers(data.members);
        } else {
          setLocalMembers((prev) =>
            prev.map((m) => (m.id === memberId ? { ...m, isAdmin: makeAdmin } : m))
          );
        }
        if (data.room) {
          onUpdateRoom?.({ adminIds: data.room.adminIds });
        }
      } catch (err) {
        setAdminActionError(err instanceof Error ? err.message : 'Unable to update admin role');
      } finally {
        setTogglingAdminId(null);
      }
    },
    [togglingAdminId, token, baseUrl, roomCode, onUpdateRoom]
  );

  const handleClearChat = useCallback(() => {
    Alert.alert('Clear chat history?', 'Messages will be cleared for everyone in this room.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await fetch(`${baseUrl}/api/rooms/${roomCode}/clear`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'X-Requested-With': 'ChezaDM',
              },
            });
            if (!res.ok) throw new Error('clear failed');
            Alert.alert('Cleared', 'Chat history was cleared.');
          } catch {
            Alert.alert('Error', 'Could not clear chat history');
          }
        },
      },
    ]);
  }, [baseUrl, roomCode, token]);

  const handleRename = useCallback(async () => {
    if (!roomName.trim() || roomName.trim() === room.name) return;
    try {
      const res = await fetch(`${baseUrl}/api/rooms/${roomCode}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name: roomName.trim() }),
      });
      if (res.ok) {
        onUpdateRoom?.({ name: roomName.trim() });
      }
    } catch {
      Alert.alert('Error', 'Could not rename room');
    }
  }, [roomName, room.name, roomCode, token, baseUrl, onUpdateRoom]);

  const handleExtend = useCallback(async () => {
    try {
      await fetch(`${baseUrl}/api/rooms/${roomCode}/extend`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'ChezaDM',
        },
      });
      Alert.alert('Extended', 'Room extended by 48 hours');
    } catch {
      Alert.alert('Error', 'Could not extend room');
    }
  }, [roomCode, token, baseUrl]);

  const handleEndSession = useCallback(async () => {
    try {
      await fetch(`${baseUrl}/api/rooms/${roomCode}/end`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'ChezaDM',
        },
      });
      onClose();
    } catch {
      Alert.alert('Error', 'Could not end session');
    }
  }, [roomCode, token, baseUrl, onClose]);

  const handleRemoveMember = useCallback(
    (memberId: string, memberName: string) => {
      Alert.alert('Remove member', `Remove ${memberName} from this room?`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await fetch(`${baseUrl}/api/rooms/${roomCode}/members/${memberId}`, {
                method: 'DELETE',
                headers: {
                  Authorization: `Bearer ${token}`,
                  'X-Requested-With': 'ChezaDM',
                },
              });
              if (res.ok) {
                setLocalMembers((prev) => prev.filter((m) => m.id !== memberId));
              }
            } catch {
              Alert.alert('Error', 'Could not remove member');
            }
          },
        },
      ]);
    },
    [roomCode, token, baseUrl]
  );

  const handleRespondRequest = useCallback(
    async (requestId: string, action: 'approve' | 'reject') => {
      try {
        await fetch(`${baseUrl}/api/rooms/${roomCode}/join-requests/${requestId}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'ChezaDM',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action }),
        });
        setJoinRequests((prev) => prev.filter((r) => r.id !== requestId));
      } catch {
        Alert.alert('Error', 'Could not handle request');
      }
    },
    [roomCode, token, baseUrl]
  );

  return (
    <>
      <Modal
        visible={visible && !showMediaPicker && !showBubblePicker && !showMonetization}
        transparent
        animationType="slide"
        onRequestClose={onClose}
      >
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            {
              paddingBottom: insets.bottom + 16,
              backgroundColor: theme.card,
            },
          ]}
        >
          {/* Handle */}
          <View style={[styles.handle, { backgroundColor: theme.border }]} />

          {/* Header */}
          <View style={[styles.header, { borderBottomColor: theme.border }]}>
            <Users color={accent.hex} size={20} />
            <Text style={[styles.headerTitle, { color: theme.text }]}>
              {room.isDirect ? 'Chat Settings' : 'Room Details'}
            </Text>
            {isLive && (
              <View style={styles.liveChip}>
                <View style={styles.liveDot} />
                <Text style={styles.liveText}>Live</Text>
              </View>
            )}
            <TouchableOpacity onPress={onClose} hitSlop={8} style={{ marginLeft: 'auto' }}>
              <X color={theme.muted} size={20} />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {/* ── Room identity ── */}
            {!room.isDirect && (
              <View style={[styles.section, { borderColor: theme.border, backgroundColor: theme.bg }]}>
                {isAdmin ? (
                  <View style={styles.renameRow}>
                    <TextInput
                      style={[
                        styles.renameInput,
                        { color: theme.text, borderColor: theme.border, backgroundColor: theme.card },
                      ]}
                      value={roomName}
                      onChangeText={setRoomName}
                      onSubmitEditing={handleRename}
                      returnKeyType="done"
                      placeholder="Room name"
                      placeholderTextColor={theme.muted}
                    />
                  </View>
                ) : (
                  <Text style={[styles.roomNameText, { color: theme.text }]}>{room.name}</Text>
                )}

                <View style={styles.codeRow}>
                  <View style={styles.codeBlock}>
                    <Text style={[styles.codeLabel, { color: theme.muted }]}>Invite code</Text>
                    <Text style={[styles.codeText, { color: theme.text }]}>{room.id}</Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.copyBtn, { backgroundColor: sharedCopied ? '#10B981' : accent.hex }]}
                    onPress={() => void handleShareCode()}
                    activeOpacity={0.8}
                  >
                    {sharedCopied ? (
                      <Check color="#ffffff" size={14} />
                    ) : (
                      <Share2 color="#ffffff" size={14} />
                    )}
                    <Text style={styles.copyBtnText}>{sharedCopied ? 'Shared' : 'Share'}</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.badgeRow}>
                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: accent.hex + '22', borderColor: accent.hex + '44' },
                    ]}
                  >
                    <Text style={[styles.badgeText, { color: accent.hex }]}>{typeBadge}</Text>
                  </View>
                  {room.onlineCount !== undefined && (
                    <Text style={[styles.onlineCount, { color: theme.muted }]}>
                      {room.onlineCount} online
                    </Text>
                  )}
                </View>
              </View>
            )}

            {/* ── Actions row ── */}
            <View style={styles.actionsRow}>
              <TouchableOpacity
                style={[
                  styles.actionBtn,
                  {
                    borderColor: isPinned ? '#F59E0B44' : theme.border,
                    backgroundColor: isPinned ? '#F59E0B11' : theme.bg,
                  },
                ]}
                onPress={togglePin}
                activeOpacity={0.8}
              >
                {isPinned ? (
                  <PinOff color="#F59E0B" size={16} />
                ) : (
                  <Pin color={theme.muted} size={16} />
                )}
                <Text style={[styles.actionBtnText, { color: isPinned ? '#F59E0B' : theme.text }]}>
                  {isPinned ? 'Pinned' : 'Pin'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.actionBtn,
                  { borderColor: theme.border, backgroundColor: theme.bg },
                ]}
                onPress={toggleMute}
                activeOpacity={0.8}
              >
                {isMuted ? (
                  <BellOff color={theme.muted} size={16} />
                ) : (
                  <Bell color={theme.muted} size={16} />
                )}
                <Text style={[styles.actionBtnText, { color: theme.text }]}>
                  {isMuted ? 'Muted' : 'Mute'}
                </Text>
              </TouchableOpacity>

              {isAdmin && (
                <TouchableOpacity
                  style={[styles.actionBtn, { borderColor: '#10B98144', backgroundColor: '#10B98111' }]}
                  onPress={handleExtend}
                  activeOpacity={0.8}
                >
                  <Clock color="#10B981" size={16} />
                  <Text style={[styles.actionBtnText, { color: '#10B981' }]}>+48h</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={[styles.actionBtn, { borderColor: '#EF444444', backgroundColor: '#EF444411' }]}
                onPress={() => {
                  if (isAdmin) {
                    setConfirmEnd(true);
                  } else {
                    Alert.alert('Leave room', 'Leave this room?', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Leave', style: 'destructive', onPress: onClose },
                    ]);
                  }
                }}
                activeOpacity={0.8}
              >
                <Trash2 color="#EF4444" size={16} />
                <Text style={[styles.actionBtnText, { color: '#EF4444' }]}>
                  {isAdmin ? 'End' : 'Leave'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* ── 7-Day Room Expiry Boost Card ── */}
            {!room.isDirect && !user?.isAnonymous && (
              <View
                style={[
                  styles.section,
                  {
                    borderColor: isVerified ? 'rgba(14,165,233,0.35)' : 'rgba(245,158,11,0.35)',
                    backgroundColor: isVerified ? 'rgba(14,165,233,0.08)' : 'rgba(245,158,11,0.08)',
                  },
                ]}
              >
                <View style={styles.boostHeaderRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                    <View
                      style={[
                        styles.boostIconBox,
                        { backgroundColor: isVerified ? 'rgba(14,165,233,0.16)' : 'rgba(245,158,11,0.18)' },
                      ]}
                    >
                      <Zap size={16} color={isVerified ? '#0EA5E9' : '#F59E0B'} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.boostTitle, { color: theme.text }]}>
                        Boost Room +{MONETIZATION_PRICING.ROOM_BOOST_DAYS} Days
                      </Text>
                      <Text style={[styles.boostSub, { color: theme.muted }]}>
                        {isVerified
                          ? 'Free unlimited perk with ChezaDM Verified'
                          : `KES ${MONETIZATION_PRICING.ROOM_BOOST_KES} via M-Pesa or Wallet · Free with Verified`}
                      </Text>
                    </View>
                  </View>

                  {isVerified ? (
                    <TouchableOpacity
                      style={[styles.boostCtaBtn, { backgroundColor: '#0EA5E9', opacity: boostBusy ? 0.6 : 1 }]}
                      disabled={Boolean(boostBusy)}
                      onPress={() => void handleBoostRoom('WALLET')}
                      activeOpacity={0.85}
                    >
                      {boostBusy ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <Text style={styles.boostCtaText}>Boost Free</Text>
                      )}
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={[styles.boostCtaBtn, { backgroundColor: '#F59E0B' }]}
                      onPress={() => setShowBoostPanel((v) => !v)}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.boostCtaText}>
                        {showBoostPanel ? 'Close' : `KES ${MONETIZATION_PRICING.ROOM_BOOST_KES}`}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                {boostError ? (
                  <Text style={{ color: '#EF4444', fontSize: 12, marginTop: 8, fontWeight: '600' }}>
                    {boostError}
                  </Text>
                ) : null}

                {showBoostPanel && !isVerified && (
                  <View style={{ marginTop: 12, gap: 8 }}>
                    {pendingBoost ? (
                      <View style={{ gap: 8 }}>
                        <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600' }}>
                          {pendingBoost.displayText ||
                            `Check ${boostPhone} and enter M-Pesa PIN for KES ${MONETIZATION_PRICING.ROOM_BOOST_KES}.`}
                        </Text>
                        {pendingBoost.mode === 'CHECKOUT' &&
                        pendingBoost.authorizationUrl &&
                        isPaystackCheckoutUrl(pendingBoost.authorizationUrl) ? (
                          <TouchableOpacity
                            style={[styles.boostPayBtn, { backgroundColor: accent.hex }]}
                            onPress={() => void Linking.openURL(pendingBoost.authorizationUrl!)}
                            activeOpacity={0.85}
                          >
                            <ExternalLink size={14} color="#ffffff" />
                            <Text style={styles.boostPayBtnText}>Open Paystack Checkout</Text>
                          </TouchableOpacity>
                        ) : null}
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <TouchableOpacity
                            style={[styles.boostPayBtn, { flex: 1, backgroundColor: '#10B981' }]}
                            disabled={boostVerifying}
                            onPress={() => void handleVerifyBoost(false)}
                          >
                            {boostVerifying ? (
                              <ActivityIndicator size="small" color="#ffffff" />
                            ) : (
                              <CheckCircle2 size={14} color="#ffffff" />
                            )}
                            <Text style={styles.boostPayBtnText}>
                              {boostVerifying ? 'Checking...' : "I've Paid · Apply"}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.boostOutlineBtn, { borderColor: theme.border, backgroundColor: theme.card }]}
                            onPress={() => setPendingBoost(null)}
                          >
                            <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600' }}>Cancel</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : (
                      <>
                        <TextInput
                          style={[
                            styles.boostPhoneInput,
                            { borderColor: theme.border, color: theme.text, backgroundColor: theme.card },
                          ]}
                          value={boostPhone}
                          onChangeText={setBoostPhone}
                          keyboardType="phone-pad"
                          placeholder="M-Pesa number (0712345678)"
                          placeholderTextColor={theme.muted}
                        />
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <TouchableOpacity
                            style={[styles.boostPayBtn, { flex: 1, backgroundColor: '#10B981' }]}
                            disabled={Boolean(boostBusy)}
                            onPress={() => void handleBoostRoom('STK_PUSH')}
                            activeOpacity={0.85}
                          >
                            <Smartphone size={14} color="#ffffff" />
                            <Text style={styles.boostPayBtnText}>
                              M-Pesa KES {MONETIZATION_PRICING.ROOM_BOOST_KES}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[
                              styles.boostOutlineBtn,
                              {
                                flex: 1,
                                borderColor: theme.border,
                                backgroundColor: theme.card,
                                opacity:
                                  (wallet?.balanceKes ?? 0) < MONETIZATION_PRICING.ROOM_BOOST_KES ? 0.45 : 1,
                              },
                            ]}
                            disabled={
                              Boolean(boostBusy) ||
                              (wallet?.balanceKes ?? 0) < MONETIZATION_PRICING.ROOM_BOOST_KES
                            }
                            onPress={() => void handleBoostRoom('WALLET')}
                            activeOpacity={0.85}
                          >
                            <Wallet size={14} color="#10B981" />
                            <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>
                              Wallet ({(wallet?.balanceKes ?? 0).toLocaleString()})
                            </Text>
                          </TouchableOpacity>
                        </View>
                        <TouchableOpacity
                          style={{ alignItems: 'center', paddingVertical: 4 }}
                          onPress={() => setShowMonetization(true)}
                        >
                          <Text style={{ color: '#0EA5E9', fontSize: 11, fontWeight: '700' }}>
                            Or unlock ChezaDM Verified (KES {MONETIZATION_PRICING.VERIFIED_BADGE_KES}) for free boosts
                          </Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                )}
              </View>
            )}

            {/* ── Confirm end session ── */}
            {confirmEnd && (
              <View style={[styles.section, { borderColor: '#EF444444', backgroundColor: '#EF444411' }]}>
                <Text style={[styles.sectionTitle, { color: '#EF4444' }]}>
                  End session for everyone?
                </Text>
                <View style={styles.confirmRow}>
                  <TouchableOpacity
                    style={[
                      styles.confirmCancelBtn,
                      { borderColor: theme.border, backgroundColor: theme.card },
                    ]}
                    onPress={() => setConfirmEnd(false)}
                  >
                    <Text style={[styles.confirmCancelText, { color: theme.text }]}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.confirmEndBtn} onPress={handleEndSession}>
                    <Text style={styles.confirmEndText}>End Session</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* ── Add member (creator only, groups only) ── */}
            {isCreator && !room.isDirect && room.type === RoomType.GROUP && (
              <View style={[styles.section, { borderColor: theme.border, backgroundColor: theme.bg }]}>
                <Text style={[styles.fieldLabel, { color: theme.muted }]}>Add member by username</Text>
                <View style={styles.addMemberRow}>
                  <TextInput
                    style={[
                      styles.addMemberInput,
                      { borderColor: theme.border, color: theme.text, backgroundColor: theme.card },
                    ]}
                    placeholder="@username"
                    placeholderTextColor={theme.muted}
                    value={newMemberUsername}
                    onChangeText={setNewMemberUsername}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="done"
                    onSubmitEditing={() => void handleAddMember()}
                  />
                  <TouchableOpacity
                    style={[
                      styles.addMemberBtn,
                      { backgroundColor: accent.hex, opacity: newMemberUsername.trim() ? 1 : 0.5 },
                    ]}
                    onPress={() => void handleAddMember()}
                    disabled={addingMember || !newMemberUsername.trim()}
                    activeOpacity={0.8}
                  >
                    {addingMember ? (
                      <ActivityIndicator color="#ffffff" size="small" />
                    ) : (
                      <Text style={styles.addMemberBtnText}>Add</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* ── Members list (groups only) ── */}
            {!room.isDirect && room.type === RoomType.GROUP && (
              <>
                <View style={styles.sectionHeader}>
                  <Text style={[styles.sectionTitle, { color: theme.text }]}>
                    Members · {localMembers.length}
                  </Text>
                </View>
                <FlatList
                  data={localMembers}
                  keyExtractor={(m) => m.id}
                  scrollEnabled={false}
                  renderItem={({ item: m }) => {
                    const memberIsCreator = Boolean(m.isCreator || m.id === room.createdBy);
                    const memberIsAdmin = Boolean(m.isAdmin || room.adminIds?.includes(m.id));
                    const busyAdmin = togglingAdminId === m.id;
                    return (
                      <View style={[styles.memberRow, { borderBottomColor: theme.border }]}>
                        <View style={styles.memberAvatarWrap}>
                          <View
                            style={[
                              styles.memberAvatar,
                              {
                                backgroundColor: avatarColor(m.name),
                                alignItems: 'center',
                                justifyContent: 'center',
                              },
                            ]}
                          >
                            <Text style={styles.memberAvatarInitials}>{getInitials(m.name)}</Text>
                          </View>
                          {m.avatarUrl ? (
                            <Image
                              source={{ uri: m.avatarUrl }}
                              style={[styles.memberAvatar, { position: 'absolute', top: 0, left: 0 }]}
                              contentFit="cover"
                            />
                          ) : null}
                          {m.isOnline && (
                            <View style={[styles.onlineDot, { borderColor: theme.card }]} />
                          )}
                        </View>

                        <View style={{ flex: 1 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            <Text style={[styles.memberName, { color: theme.text, flexShrink: 1 }]} numberOfLines={1}>
                              {m.name}
                            </Text>
                            {m.isVerified && <VerifiedBadge size="xs" />}
                          </View>
                          <Text style={[styles.memberUsername, { color: theme.muted }]} numberOfLines={1}>
                            @{m.username ?? m.name}
                          </Text>
                        </View>

                        {memberIsCreator ? (
                          <View
                            style={[
                              styles.roleBadge,
                              { backgroundColor: accent.hex + '22', borderColor: accent.hex + '44' },
                            ]}
                          >
                            <Text style={[styles.roleBadgeText, { color: accent.hex }]}>Creator</Text>
                          </View>
                        ) : memberIsAdmin ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <View
                              style={[
                                styles.roleBadge,
                                { backgroundColor: accent.hex + '22', borderColor: accent.hex + '44' },
                              ]}
                            >
                              <Text style={[styles.roleBadgeText, { color: accent.hex }]}>Admin</Text>
                            </View>
                            {isAdmin && m.id !== user?.id && (
                              <TouchableOpacity
                                style={[
                                  styles.adminToggleBtn,
                                  { borderColor: theme.border, backgroundColor: theme.bg },
                                ]}
                                disabled={busyAdmin}
                                onPress={() => void handleToggleAdmin(m.id, false)}
                              >
                                <Text style={[styles.adminToggleText, { color: '#EF4444' }]}>
                                  {busyAdmin ? '...' : 'Demote'}
                                </Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        ) : isAdmin && m.id !== user?.id ? (
                          <TouchableOpacity
                            style={[
                              styles.adminToggleBtn,
                              { borderColor: accent.hex + '55', backgroundColor: accent.hex + '16' },
                            ]}
                            disabled={busyAdmin}
                            onPress={() => void handleToggleAdmin(m.id, true)}
                          >
                            <ShieldCheck size={12} color={accent.hex} />
                            <Text style={[styles.adminToggleText, { color: accent.hex }]}>
                              {busyAdmin ? '...' : 'Make admin'}
                            </Text>
                          </TouchableOpacity>
                        ) : null}

                        {isAdmin && m.id !== user?.id && !memberIsCreator && (
                          <TouchableOpacity hitSlop={8} onPress={() => handleRemoveMember(m.id, m.name)}>
                            <UserMinus color="#EF4444" size={18} />
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  }}
                />
                {adminActionError ? (
                  <Text style={{ color: '#EF4444', fontSize: 12, marginBottom: 10 }}>
                    {adminActionError}
                  </Text>
                ) : null}
              </>
            )}

            {/* ── Join requests ── */}
            {isAdmin && joinRequests.length > 0 && (
              <>
                <View style={styles.sectionHeader}>
                  <Text style={[styles.sectionTitle, { color: theme.text }]}>
                    Join requests · {joinRequests.length}
                  </Text>
                </View>
                {joinRequests.map((req) => (
                  <View
                    key={req.id}
                    style={[styles.requestRow, { borderColor: theme.border, backgroundColor: theme.bg }]}
                  >
                    <View
                      style={[
                        styles.reqAvatar,
                        {
                          backgroundColor: avatarColor(req.userName),
                          alignItems: 'center',
                          justifyContent: 'center',
                        },
                      ]}
                    >
                      <Text style={styles.memberAvatarInitials}>{getInitials(req.userName)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.memberName, { color: theme.text }]}>{req.userName}</Text>
                      {req.message ? (
                        <Text style={[styles.memberUsername, { color: theme.muted }]} numberOfLines={1}>
                          {req.message}
                        </Text>
                      ) : null}
                    </View>
                    <TouchableOpacity
                      style={[styles.reqBtn, { backgroundColor: '#10B981' }]}
                      onPress={() => handleRespondRequest(req.id, 'approve')}
                    >
                      <Text style={styles.reqBtnText}>Approve</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.reqBtn, { backgroundColor: '#EF4444', marginLeft: 6 }]}
                      onPress={() => handleRespondRequest(req.id, 'reject')}
                    >
                      <Text style={styles.reqBtnText}>Decline</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </>
            )}

            {/* ── Appearance (per-user & shared themes) ── */}
            <>
              <View style={[styles.sectionHeader, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Palette size={15} color={accent.hex} />
                  <Text style={[styles.sectionTitle, { color: theme.text }]}>
                    Chat Theme & Appearance
                  </Text>
                </View>
                {(displayedTheme || displayedAccent || displayedWallpaper) ? (
                  <TouchableOpacity
                    onPress={() =>
                      void applyThemeUpdate({ theme: '', accentColor: '', wallpaper: '' })
                    }
                  >
                    <Text style={{ color: '#EF4444', fontSize: 12, fontWeight: '700' }}>Reset</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              <View style={[styles.section, { borderColor: theme.border, backgroundColor: theme.bg }]}>
                {canEditSharedTheme ? (
                  <View style={{ marginBottom: 14 }}>
                    <View
                      style={[
                        styles.audienceToggle,
                        { backgroundColor: theme.card, borderColor: theme.border },
                      ]}
                    >
                      <TouchableOpacity
                        style={[
                          styles.audienceBtn,
                          effectiveAudience === 'me' && { backgroundColor: accent.hex },
                        ]}
                        onPress={() => void handleSwitchAudience('me')}
                        activeOpacity={0.8}
                      >
                        <Lock
                          size={12}
                          color={effectiveAudience === 'me' ? '#ffffff' : theme.muted}
                        />
                        <Text
                          style={[
                            styles.audienceBtnText,
                            { color: effectiveAudience === 'me' ? '#ffffff' : theme.muted },
                          ]}
                        >
                          Only for me
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[
                          styles.audienceBtn,
                          effectiveAudience === 'shared' && { backgroundColor: accent.hex },
                        ]}
                        onPress={() => void handleSwitchAudience('shared')}
                        activeOpacity={0.8}
                      >
                        <Globe
                          size={12}
                          color={effectiveAudience === 'shared' ? '#ffffff' : theme.muted}
                        />
                        <Text
                          style={[
                            styles.audienceBtnText,
                            { color: effectiveAudience === 'shared' ? '#ffffff' : theme.muted },
                          ]}
                        >
                          {room.isDirect ? 'Both of us' : 'Everyone in group'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                    <Text style={{ color: theme.muted, fontSize: 11, marginTop: 6 }}>
                      {effectiveAudience === 'shared'
                        ? room.isDirect
                          ? 'Visible to both you and the person you are chatting with.'
                          : 'Group admins can set a shared look seen by all members.'
                        : 'Applies privately on your account only.'}
                    </Text>
                  </View>
                ) : hasSharedRoomTheme ? (
                  <Text style={{ color: accent.hex, fontSize: 11, fontWeight: '600', marginBottom: 10 }}>
                    Group admin theme is active. Customizing here overrides it for you only.
                  </Text>
                ) : null}

                <Text style={[styles.fieldLabel, { color: theme.muted }]}>Color theme</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, paddingBottom: 12 }}
                >
                  <TouchableOpacity
                    style={[
                      styles.wallpaperChip,
                      {
                        backgroundColor: theme.card,
                        borderColor: !displayedTheme ? accent.hex : theme.border,
                      },
                    ]}
                    onPress={() => void applyThemeUpdate({ theme: '' })}
                  >
                    <Text style={{ color: theme.text, fontSize: 11, fontWeight: '700' }}>
                      Default
                    </Text>
                  </TouchableOpacity>
                  {THEME_OPTIONS.map((opt) => {
                    const selected = displayedTheme === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        style={[
                          styles.wallpaperChip,
                          {
                            backgroundColor: opt.bg,
                            borderColor: selected ? accent.hex : theme.border,
                          },
                        ]}
                        onPress={() => void applyThemeUpdate({ theme: opt.id })}
                      >
                        <Text style={{ color: opt.text, fontSize: 11, fontWeight: '700' }}>
                          {opt.icon} {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <Text style={[styles.fieldLabel, { color: theme.muted }]}>Accent color</Text>
                <View style={[styles.accentRow, { flexWrap: 'wrap' }]}>
                  <TouchableOpacity
                    style={[
                      styles.wallpaperChip,
                      {
                        backgroundColor: theme.card,
                        borderColor: !displayedAccent ? accent.hex : theme.border,
                        justifyContent: 'center',
                      },
                    ]}
                    onPress={() => void applyThemeUpdate({ accentColor: '' })}
                  >
                    <Text style={{ color: theme.text, fontSize: 11, fontWeight: '700' }}>Auto</Text>
                  </TouchableOpacity>
                  {ACCENT_OPTIONS.map((hex) => {
                    const selected = displayedAccent === hex;
                    return (
                      <TouchableOpacity
                        key={hex}
                        style={[
                          styles.accentCircle,
                          { backgroundColor: hex },
                          selected && styles.accentCircleSelected,
                        ]}
                        onPress={() => void applyThemeUpdate({ accentColor: hex })}
                        activeOpacity={0.8}
                      >
                        {selected && <Check color="#ffffff" size={14} />}
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.fieldLabel, { color: theme.muted, marginTop: 14 }]}>
                  Wallpaper, Photo or Video
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, paddingBottom: 4 }}
                >
                  {BACKDROP_OPTIONS.map((opt) => {
                    const selected =
                      (opt.url === '' && !displayedWallpaper) || displayedWallpaper === opt.url;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        style={[
                          styles.wallpaperChip,
                          {
                            backgroundColor: opt.url ? opt.color1 : theme.card,
                            borderColor: selected ? accent.hex : theme.border,
                          },
                        ]}
                        onPress={() => void applyThemeUpdate({ wallpaper: opt.url })}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={{
                            color: opt.id === 'snow' ? '#0F172A' : opt.url ? '#ffffff' : theme.text,
                            fontSize: 11,
                            fontWeight: '700',
                          }}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity
                    style={[
                      styles.wallpaperChip,
                      {
                        backgroundColor: ownRoomMedia ? accent.hex : theme.card,
                        borderColor: ownRoomMedia ? accent.hex : theme.border,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 5,
                      },
                    ]}
                    onPress={() => setShowMediaPicker(true)}
                    activeOpacity={0.8}
                  >
                    <Film color={ownRoomMedia ? '#ffffff' : accent.hex} size={13} />
                    <Text
                      style={{
                        color: ownRoomMedia ? '#ffffff' : theme.text,
                        fontSize: 11,
                        fontWeight: '700',
                      }}
                    >
                      {ownRoomMedia
                        ? ownRoomMedia.kind === 'image'
                          ? 'Photo Active'
                          : 'Video Active'
                        : 'Video Themes'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.wallpaperChip,
                      {
                        backgroundColor:
                          findBubbleStyleById(user?.bubbleStyle)?.animationKind !== 'glass' &&
                          findBubbleStyleById(user?.bubbleStyle)
                            ? accent.hex
                            : theme.card,
                        borderColor:
                          findBubbleStyleById(user?.bubbleStyle)?.animationKind !== 'glass' &&
                          findBubbleStyleById(user?.bubbleStyle)
                            ? accent.hex
                            : theme.border,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 5,
                      },
                    ]}
                    onPress={() => setShowBubblePicker(true)}
                    activeOpacity={0.8}
                  >
                    <Sparkles
                      color={
                        findBubbleStyleById(user?.bubbleStyle)?.animationKind !== 'glass' &&
                        findBubbleStyleById(user?.bubbleStyle)
                          ? '#ffffff'
                          : accent.hex
                      }
                      size={13}
                    />
                    <Text
                      style={{
                        color:
                          findBubbleStyleById(user?.bubbleStyle)?.animationKind !== 'glass' &&
                          findBubbleStyleById(user?.bubbleStyle)
                            ? '#ffffff'
                            : theme.text,
                        fontSize: 11,
                        fontWeight: '700',
                      }}
                    >
                      {findBubbleStyleById(user?.bubbleStyle)?.title ?? 'Bubbles'}
                    </Text>
                  </TouchableOpacity>
                  {ownRoomMedia ? (
                    <TouchableOpacity
                      style={[
                        styles.wallpaperChip,
                        { backgroundColor: theme.card, borderColor: '#EF444466' },
                      ]}
                      onPress={() => void applyThemeUpdate({ wallpaper: '' })}
                    >
                      <Text style={{ color: '#EF4444', fontSize: 11, fontWeight: '700' }}>
                        Clear Media
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </ScrollView>

                <TouchableOpacity
                  style={[styles.clearChatBtn, { borderColor: '#EF444444' }]}
                  onPress={handleClearChat}
                  activeOpacity={0.8}
                >
                  <Trash2 color="#EF4444" size={16} />
                  <Text style={styles.clearChatText}>Clear chat history</Text>
                </TouchableOpacity>
              </View>
            </>

            {/* ── Broadcast settings (live rooms, creator/admin) ── */}
            {isLive && isAdmin && (
              <>
                <View style={styles.sectionHeader}>
                  <Text style={[styles.sectionTitle, { color: theme.text }]}>Broadcast settings</Text>
                </View>
                <View style={[styles.section, { borderColor: theme.border, backgroundColor: theme.bg }]}>
                  <View style={styles.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.switchLabel, { color: theme.text }]}>
                        Require approval to join
                      </Text>
                      <Text style={[styles.switchHint, { color: theme.muted }]}>
                        New viewers must be approved before they can watch
                      </Text>
                    </View>
                    <Switch
                      value={requiresApproval}
                      onValueChange={(v) => {
                        setRequiresApproval(v);
                        patchBroadcast({ requiresApproval: v }).catch(() =>
                          setRequiresApproval(!v)
                        );
                      }}
                      trackColor={{ false: theme.border, true: accent.hex }}
                      thumbColor="#ffffff"
                    />
                  </View>
                  <View style={[styles.switchRow, { marginTop: 12 }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.switchLabel, { color: theme.text }]}>
                        Allow member approvals
                      </Text>
                      <Text style={[styles.switchHint, { color: theme.muted }]}>
                        Room members can approve join requests too
                      </Text>
                    </View>
                    <Switch
                      value={allowMemberApproval}
                      onValueChange={(v) => {
                        setAllowMemberApproval(v);
                        patchBroadcast({ allowMemberApproval: v }).catch(() =>
                          setAllowMemberApproval(!v)
                        );
                      }}
                      trackColor={{ false: theme.border, true: accent.hex }}
                      thumbColor="#ffffff"
                    />
                  </View>
                  <Text style={[styles.fieldLabel, { color: theme.muted, marginTop: 14 }]}>
                    Broadcast note
                  </Text>
                  <TextInput
                    style={[
                      styles.broadcastNoteInput,
                      { borderColor: theme.border, color: theme.text, backgroundColor: theme.card },
                    ]}
                    placeholder="What is this live about?"
                    placeholderTextColor={theme.muted}
                    value={broadcastNote}
                    onChangeText={setBroadcastNote}
                    returnKeyType="done"
                  />
                  <TouchableOpacity
                    style={[styles.broadcastSaveBtn, { backgroundColor: accent.hex }]}
                    onPress={() => {
                      patchBroadcast({ broadcastNote: broadcastNote.trim() })
                        .then(() => Alert.alert('Saved', 'Broadcast note updated.'))
                        .catch(() => Alert.alert('Error', 'Could not update broadcast note'));
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.broadcastSaveText}>Save note</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </Modal>
      <VideoThemePickerModal
        visible={showMediaPicker}
        onClose={() => setShowMediaPicker(false)}
        onSelect={async (themeValue, scope) => {
          if (scope === 'all') {
            setVideoChatBg(themeValue);
            if (token) {
              await fetch(`${baseUrl}/api/users/me`, {
                method: 'PATCH',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Requested-With': 'ChezaDM',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ chatBg: themeValue }),
              }).catch(() => {});
            }
            if (room.wallpaper) {
              await applyThemeUpdate({ wallpaper: '' });
            }
          } else {
            await applyThemeUpdate({ wallpaper: themeValue });
          }
        }}
        authToken={token}
        title={
          effectiveAudience === 'shared'
            ? room.isDirect
              ? `Shared theme with ${room.name}`
              : 'Group Video Theme'
            : 'Chat Video Theme'
        }
        subtitle={
          effectiveAudience === 'shared'
            ? room.isDirect
              ? 'Visible to both of you in this DM.'
              : 'Visible to everyone in this group.'
            : 'Choose for this chat or set as default.'
        }
        allowScopeChoice={effectiveAudience === 'me'}
        defaultScope="chat"
        scopeChatLabel={room.isDirect ? room.name : 'This chat'}
        activeWallpaper={displayedWallpaper || room.sharedWallpaper || chatBg}
      />
      <BubbleStyleModal
        visible={showBubblePicker}
        onClose={() => setShowBubblePicker(false)}
        activeBackdrop={displayedWallpaper || room.sharedWallpaper || chatBg}
      />
      <MonetizationModal
        visible={showMonetization}
        onClose={() => setShowMonetization(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '88%',
  },
  handle: {
    width: 40,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginVertical: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  liveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EF444422',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#EF4444',
  },
  liveText: {
    color: '#EF4444',
    fontSize: 11,
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
  },
  section: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
  },
  sectionHeader: {
    marginBottom: 10,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  renameRow: {
    marginBottom: 10,
  },
  renameInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    fontWeight: '600',
  },
  roomNameText: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 10,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  codeBlock: {
    flex: 1,
  },
  codeLabel: {
    fontSize: 11,
    marginBottom: 2,
  },
  codeText: {
    fontFamily: 'monospace',
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 2,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  copyBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
  },
  badge: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  onlineCount: {
    fontSize: 12,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
    flexWrap: 'wrap',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  confirmRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  confirmCancelBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  confirmCancelText: {
    fontSize: 13,
    fontWeight: '600',
  },
  confirmEndBtn: {
    flex: 1,
    borderRadius: 12,
    backgroundColor: '#EF4444',
    paddingVertical: 10,
    alignItems: 'center',
  },
  confirmEndText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  memberAvatarWrap: {
    position: 'relative',
  },
  memberAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  memberAvatarInitials: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  onlineDot: {
    position: 'absolute',
    bottom: 1,
    right: 1,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#10B981',
    borderWidth: 2,
  },
  memberName: {
    fontSize: 14,
    fontWeight: '600',
  },
  memberUsername: {
    fontSize: 12,
    marginTop: 1,
  },
  roleBadge: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  roleBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  adminToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  adminToggleText: {
    fontSize: 11,
    fontWeight: '700',
  },
  requestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
  },
  reqAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  reqBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  reqBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  audienceToggle: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  audienceBtn: {
    flex: 1,
    minHeight: 34,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  audienceBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 10,
  },
  accentRow: {
    flexDirection: 'row',
    gap: 10,
  },
  accentCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accentCircleSelected: {
    borderWidth: 3,
    borderColor: '#ffffff',
  },
  addMemberRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  addMemberInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  addMemberBtn: {
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 64,
  },
  addMemberBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  wallpaperChip: {
    borderWidth: 2,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  clearChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    marginTop: 16,
  },
  clearChatText: {
    color: '#EF4444',
    fontWeight: '700',
    fontSize: 14,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  switchLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  switchHint: {
    fontSize: 12,
    marginTop: 2,
  },
  broadcastNoteInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  broadcastSaveBtn: {
    borderRadius: 10,
    alignItems: 'center',
    paddingVertical: 11,
    marginTop: 10,
  },
  broadcastSaveText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  boostHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  boostIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boostTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  boostSub: {
    fontSize: 11,
    marginTop: 1,
  },
  boostCtaBtn: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boostCtaText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  boostPhoneInput: {
    minHeight: 42,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 13,
    fontWeight: '600',
  },
  boostPayBtn: {
    minHeight: 42,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  boostPayBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  boostOutlineBtn: {
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
});
