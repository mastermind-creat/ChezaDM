/**
 * ChatProfileModal — user profile bottom sheet with tipping & per-person/shared DM themes.
 */
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Coins,
  Copy,
  Film,
  Flag,
  Globe,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  Palette,
  Pencil,
  Phone,
  Shield,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Star,
  UserCheck,
  UserMinus,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ChatUserProfile, Room, ThemeType } from '@shared/types';
import { formatLastSeen } from '@shared/utils/presence';
import { getApiBase } from '@shared/services/apiClient';
import {
  useTheme,
  THEME_OPTIONS,
  BACKDROP_OPTIONS,
  extractChatBgMedia,
} from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useWallet } from '../context/WalletContext';
import VideoThemePickerModal from './VideoThemePickerModal';
import TipModal from './TipModal';
import VerifiedBadge from './VerifiedBadge';
import WalletModal from './WalletModal';

export interface ChatProfileModalProps {
  visible: boolean;
  roomId?: string;
  userId: string;
  onClose: () => void;
  onRoomUpdated?: (patch: Partial<Room>) => void;
}

type FriendStatus = 'none' | 'friends' | 'incoming' | 'outgoing';

const REPORT_REASONS = [
  'Spam',
  'Harassment or abuse',
  'Scam or fraud',
  'Impersonation',
  'Inappropriate content',
];

const ACCENT_CHOICES = ['#007BFF', '#10B981', '#F97316', '#E11D48', '#8B5CF6'];

function formatFingerprintShort(fingerprint?: string): string {
  if (!fingerprint) return 'Not set';
  const clean = fingerprint.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (clean.length < 8) return fingerprint;
  return clean.match(/.{1,4}/g)?.slice(0, 4).join(' ') ?? fingerprint;
}

interface ProfileApiResponse extends ChatUserProfile {
  friendStatus?: FriendStatus;
  directRoomId?: string;
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

const AVATAR_COLORS = [
  '#6366F1', '#8B5CF6', '#EC4899', '#F59E0B', '#10B981',
  '#3B82F6', '#EF4444', '#14B8A6', '#F97316', '#06B6D4',
];

function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export default function ChatProfileModal({
  visible,
  roomId,
  userId,
  onClose,
  onRoomUpdated,
}: ChatProfileModalProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { theme, accent, chatBg, setVideoChatBg } = useTheme();
  const { token, user } = useAuth();
  const { wallet } = useWallet();

  const [profile, setProfile] = useState<ProfileApiResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [friendStatus, setFriendStatus] = useState<FriendStatus>('none');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [isCloseFriend, setIsCloseFriend] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);

  // Per-person / shared DM theme customization
  const [showThemePanel, setShowThemePanel] = useState(false);
  const [themeAudience, setThemeAudience] = useState<'me' | 'shared'>('me');
  const [savingTheme, setSavingTheme] = useState(false);
  const [showMediaPicker, setShowMediaPicker] = useState(false);
  const [showTipModal, setShowTipModal] = useState(false);
  const [showWalletModal, setShowWalletModal] = useState(false);

  const baseUrl = (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');

  useEffect(() => {
    if (!visible || !userId || !token) return;
    setProfile(null);
    setError('');
    setLoading(true);
    setConfirmRemove(false);
    setShowReport(false);
    setShowThemePanel(false);
    setShowMediaPicker(false);
    setShowTipModal(false);
    setShowWalletModal(false);

    (async () => {
      try {
        const profileUrl = roomId
          ? `${baseUrl}/api/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(userId)}/profile`
          : `${baseUrl}/api/users/${encodeURIComponent(userId)}/profile`;
        const [profileRes, friendsRes] = await Promise.all([
          fetch(profileUrl, {
            headers: {
              Authorization: `Bearer ${token}`,
              'X-Requested-With': 'ChezaDM',
            },
          }),
          fetch(`${baseUrl}/api/friends`, {
            headers: {
              Authorization: `Bearer ${token}`,
              'X-Requested-With': 'ChezaDM',
            },
          }).catch(() => null),
        ]);
        if (!profileRes.ok) throw new Error(`${profileRes.status}`);
        const raw = (await profileRes.json()) as
          | ProfileApiResponse
          | { profile: ProfileApiResponse };
        const data: ProfileApiResponse =
          'profile' in raw && raw.profile ? raw.profile : (raw as ProfileApiResponse);
        setProfile(data);
        setIsBlocked(Boolean(data.isBlockedByMe));
        setIsCloseFriend(Boolean(data.isCloseFriend));

        if (
          data.directRoomSharedTheme ||
          data.directRoomSharedAccentColor ||
          data.directRoomSharedWallpaper
        ) {
          setThemeAudience('shared');
        } else {
          setThemeAudience('me');
        }

        let status: FriendStatus = 'none';
        if (friendsRes?.ok) {
          const lists = (await friendsRes.json()) as {
            friends?: Array<{ id: string }>;
            incomingRequests?: Array<{ id: string }>;
            outgoingRequests?: Array<{ id: string }>;
          };
          if ((lists.friends ?? []).some((f) => f.id === data.id)) status = 'friends';
          else if ((lists.incomingRequests ?? []).some((f) => f.id === data.id)) status = 'incoming';
          else if ((lists.outgoingRequests ?? []).some((f) => f.id === data.id)) status = 'outgoing';
        }
        setFriendStatus(data.friendStatus ?? status);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Could not load profile');
      } finally {
        setLoading(false);
      }
    })();
  }, [visible, userId, roomId, token, baseUrl]);

  const ensureDirectRoom = useCallback(
    async (targetUserId: string): Promise<string | null> => {
      if (profile?.directRoomId) return profile.directRoomId;
      if (!token) return null;
      const res = await fetch(`${baseUrl}/api/friends/${encodeURIComponent(targetUserId)}/chat`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'ChezaDM',
        },
      });
      const data = (await res.json().catch(() => ({}))) as { roomId?: string; error?: string };
      if (!res.ok || !data.roomId) {
        throw new Error(data.error || 'Could not open private chat');
      }
      return data.roomId;
    },
    [profile?.directRoomId, token, baseUrl]
  );

  const hasSharedDmTheme = Boolean(
    profile?.directRoomSharedTheme ||
      profile?.directRoomSharedAccentColor ||
      profile?.directRoomSharedWallpaper
  );
  const hasPersonalDmTheme = Boolean(
    profile?.directRoomTheme ||
      profile?.directRoomAccentColor ||
      profile?.directRoomWallpaper
  );

  const displayedTheme =
    themeAudience === 'shared'
      ? profile?.directRoomSharedTheme || ''
      : profile?.directRoomTheme || '';
  const displayedAccent =
    themeAudience === 'shared'
      ? profile?.directRoomSharedAccentColor || ''
      : profile?.directRoomAccentColor || '';
  const displayedWallpaper =
    themeAudience === 'shared'
      ? profile?.directRoomSharedWallpaper || ''
      : profile?.directRoomWallpaper || '';
  const ownMedia = extractChatBgMedia(displayedWallpaper);

  const dmThemeSummary = useMemo(() => {
    const activeTheme = profile?.directRoomTheme || profile?.directRoomSharedTheme;
    const activeAccent = profile?.directRoomAccentColor || profile?.directRoomSharedAccentColor;
    const activeWall = profile?.directRoomWallpaper || profile?.directRoomSharedWallpaper;
    const media = extractChatBgMedia(activeWall);
    const parts: string[] = [];
    if (hasSharedDmTheme && !hasPersonalDmTheme) parts.push('Shared');
    if (activeTheme) {
      parts.push(
        activeTheme === 'amoled'
          ? 'AMOLED'
          : activeTheme.charAt(0).toUpperCase() + activeTheme.slice(1)
      );
    }
    if (media?.kind === 'video') parts.push('Video');
    else if (media?.kind === 'image') parts.push('Photo');
    else if (activeWall && activeWall !== 'none') parts.push('Pattern');
    if (activeAccent) parts.push('Custom accent');
    return parts.length > 0 ? parts.join(' · ') : 'Global default';
  }, [profile, hasSharedDmTheme, hasPersonalDmTheme]);

  const applyPersonThemeUpdates = useCallback(
    async (
      updates: { theme?: ThemeType | ''; accentColor?: string; wallpaper?: string },
      forceAudience?: 'me' | 'shared'
    ) => {
      if (!profile || savingTheme || !token) return;
      const targetAudience = forceAudience ?? themeAudience;
      setSavingTheme(true);
      try {
        const targetId =
          profile.directRoomId || (friendStatus === 'friends' ? await ensureDirectRoom(profile.id) : null);
        if (!targetId) {
          Alert.alert(
            'Add friend first',
            `Add ${profile.name.split(' ')[0]} as a friend first to customize a private chat theme.`
          );
          return;
        }
        const code = encodeURIComponent(targetId.toUpperCase());

        if (targetAudience === 'shared') {
          const res = await fetch(`${baseUrl}/api/rooms/${code}/shared-theme`, {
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
          if (!res.ok) throw new Error(data.error || 'Could not update shared chat theme');
          setProfile((prev) =>
            prev
              ? {
                  ...prev,
                  directRoomId: prev.directRoomId || targetId,
                  directRoomSharedTheme:
                    updates.theme !== undefined
                      ? updates.theme || undefined
                      : prev.directRoomSharedTheme,
                  directRoomSharedAccentColor:
                    updates.accentColor !== undefined
                      ? updates.accentColor || undefined
                      : prev.directRoomSharedAccentColor,
                  directRoomSharedWallpaper:
                    updates.wallpaper !== undefined
                      ? updates.wallpaper || undefined
                      : prev.directRoomSharedWallpaper,
                  directRoomTheme: updates.theme ? undefined : prev.directRoomTheme,
                  directRoomAccentColor: updates.accentColor
                    ? undefined
                    : prev.directRoomAccentColor,
                  directRoomWallpaper: updates.wallpaper ? undefined : prev.directRoomWallpaper,
                }
              : prev
          );
          if (roomId && targetId === roomId && data.room) {
            onRoomUpdated?.({
              sharedTheme: data.room.sharedTheme,
              sharedAccentColor: data.room.sharedAccentColor,
              sharedWallpaper: data.room.sharedWallpaper,
              ...(data.clearPersonalTheme
                ? { theme: undefined, accentColor: undefined, wallpaper: undefined }
                : {}),
            });
          }
        } else {
          const res = await fetch(`${baseUrl}/api/rooms/${code}/prefs`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'ChezaDM',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(updates),
          });
          if (!res.ok) throw new Error('Could not update chat theme');
          setProfile((prev) =>
            prev
              ? {
                  ...prev,
                  directRoomId: prev.directRoomId || targetId,
                  directRoomTheme:
                    updates.theme !== undefined ? updates.theme || undefined : prev.directRoomTheme,
                  directRoomAccentColor:
                    updates.accentColor !== undefined
                      ? updates.accentColor || undefined
                      : prev.directRoomAccentColor,
                  directRoomWallpaper:
                    updates.wallpaper !== undefined
                      ? updates.wallpaper || undefined
                      : prev.directRoomWallpaper,
                }
              : prev
          );
          if (roomId && targetId === roomId) {
            onRoomUpdated?.({
              ...(updates.theme !== undefined ? { theme: updates.theme || undefined } : {}),
              ...(updates.accentColor !== undefined
                ? { accentColor: updates.accentColor || undefined }
                : {}),
              ...(updates.wallpaper !== undefined
                ? { wallpaper: updates.wallpaper || undefined }
                : {}),
            });
          }
        }
      } catch (err) {
        Alert.alert('Theme error', err instanceof Error ? err.message : 'Could not update chat theme');
      } finally {
        setSavingTheme(false);
      }
    },
    [
      profile,
      savingTheme,
      token,
      themeAudience,
      friendStatus,
      ensureDirectRoom,
      baseUrl,
      roomId,
      onRoomUpdated,
    ]
  );

  const handleSwitchAudience = useCallback(
    async (next: 'me' | 'shared') => {
      if (next === themeAudience || !profile || savingTheme || !token) return;
      const targetId =
        profile.directRoomId ||
        (friendStatus === 'friends' ? await ensureDirectRoom(profile.id).catch(() => null) : null);

      if (!targetId) {
        setThemeAudience(next);
        return;
      }
      const code = encodeURIComponent(targetId.toUpperCase());

      if (next === 'shared') {
        if (!hasSharedDmTheme && hasPersonalDmTheme) {
          setSavingTheme(true);
          try {
            const res = await fetch(`${baseUrl}/api/rooms/${code}/shared-theme`, {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'ChezaDM',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                theme: profile.directRoomTheme || '',
                accentColor: profile.directRoomAccentColor || '',
                wallpaper: profile.directRoomWallpaper || '',
              }),
            });
            if (!res.ok) throw new Error('Could not share theme');
            setProfile((prev) =>
              prev
                ? {
                    ...prev,
                    directRoomId: prev.directRoomId || targetId,
                    directRoomSharedTheme: prev.directRoomTheme,
                    directRoomSharedAccentColor: prev.directRoomAccentColor,
                    directRoomSharedWallpaper: prev.directRoomWallpaper,
                    directRoomTheme: undefined,
                    directRoomAccentColor: undefined,
                    directRoomWallpaper: undefined,
                  }
                : prev
            );
            if (roomId && targetId === roomId) {
              onRoomUpdated?.({
                sharedTheme: profile.directRoomTheme,
                sharedAccentColor: profile.directRoomAccentColor,
                sharedWallpaper: profile.directRoomWallpaper,
                theme: undefined,
                accentColor: undefined,
                wallpaper: undefined,
              });
            }
          } catch (err) {
            Alert.alert('Error', err instanceof Error ? err.message : 'Could not share theme');
            return;
          } finally {
            setSavingTheme(false);
          }
        }
        setThemeAudience('shared');
        return;
      }

      if (hasSharedDmTheme) {
        setSavingTheme(true);
        try {
          const res = await fetch(`${baseUrl}/api/rooms/${code}/shared-theme`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'ChezaDM',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              theme: '',
              accentColor: '',
              wallpaper: '',
              preserveCallerPrefs: true,
            }),
          });
          if (!res.ok) throw new Error('Could not update visibility');
          setProfile((prev) =>
            prev
              ? {
                  ...prev,
                  directRoomId: prev.directRoomId || targetId,
                  directRoomTheme: prev.directRoomSharedTheme || prev.directRoomTheme,
                  directRoomAccentColor:
                    prev.directRoomSharedAccentColor || prev.directRoomAccentColor,
                  directRoomWallpaper: prev.directRoomSharedWallpaper || prev.directRoomWallpaper,
                  directRoomSharedTheme: undefined,
                  directRoomSharedAccentColor: undefined,
                  directRoomSharedWallpaper: undefined,
                }
              : prev
          );
          if (roomId && targetId === roomId) {
            onRoomUpdated?.({
              theme: profile.directRoomSharedTheme || profile.directRoomTheme,
              accentColor: profile.directRoomSharedAccentColor || profile.directRoomAccentColor,
              wallpaper: profile.directRoomSharedWallpaper || profile.directRoomWallpaper,
              sharedTheme: undefined,
              sharedAccentColor: undefined,
              sharedWallpaper: undefined,
            });
          }
        } catch (err) {
          Alert.alert('Error', err instanceof Error ? err.message : 'Could not switch visibility');
          return;
        } finally {
          setSavingTheme(false);
        }
      }
      setThemeAudience('me');
    },
    [
      themeAudience,
      profile,
      savingTheme,
      token,
      friendStatus,
      ensureDirectRoom,
      hasSharedDmTheme,
      hasPersonalDmTheme,
      baseUrl,
      roomId,
      onRoomUpdated,
    ]
  );

  const handleSendRequest = useCallback(async () => {
    if (!profile || working) return;
    setWorking(true);
    try {
      const res = await fetch(`${baseUrl}/api/friends/requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ recipientId: profile.id }),
      });
      if (!res.ok && res.status !== 409) throw new Error('Request failed');
      setFriendStatus('outgoing');
    } catch {
      Alert.alert('Error', 'Could not send friend request');
    } finally {
      setWorking(false);
    }
  }, [profile, working, token, baseUrl]);

  const handleAcceptRequest = useCallback(async () => {
    if (!profile || working) return;
    setWorking(true);
    try {
      const res = await fetch(`${baseUrl}/api/friends/requests/${profile.id}/respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'accept' }),
      });
      if (!res.ok) throw new Error('Accept failed');
      setFriendStatus('friends');
    } catch {
      Alert.alert('Error', 'Could not accept request');
    } finally {
      setWorking(false);
    }
  }, [profile, working, token, baseUrl]);

  const handleDeclineRequest = useCallback(async () => {
    if (!profile || working) return;
    setWorking(true);
    try {
      const res = await fetch(`${baseUrl}/api/friends/requests/${profile.id}/respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'decline' }),
      });
      if (!res.ok) throw new Error('Decline failed');
      setFriendStatus('none');
    } catch {
      Alert.alert('Error', 'Could not decline request');
    } finally {
      setWorking(false);
    }
  }, [profile, working, token, baseUrl]);

  const handleCancelRequest = useCallback(async () => {
    if (!profile || working) return;
    setWorking(true);
    try {
      const res = await fetch(`${baseUrl}/api/friends/requests/${profile.id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'ChezaDM',
        },
      });
      if (!res.ok) throw new Error('Cancel failed');
      setFriendStatus('none');
    } catch {
      Alert.alert('Error', 'Could not cancel request');
    } finally {
      setWorking(false);
    }
  }, [profile, working, token, baseUrl]);

  const handleRemoveFriend = useCallback(async () => {
    if (!profile || working) return;
    setWorking(true);
    try {
      const res = await fetch(`${baseUrl}/api/friends/${profile.id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'ChezaDM',
        },
      });
      if (!res.ok) throw new Error('Remove failed');
      setFriendStatus('none');
      setIsCloseFriend(false);
      setConfirmRemove(false);
    } catch {
      Alert.alert('Error', 'Could not remove friend');
    } finally {
      setWorking(false);
    }
  }, [profile, working, token, baseUrl]);

  const handleToggleBlock = useCallback(async () => {
    if (!profile || working) return;
    const nextBlocked = !isBlocked;
    Alert.alert(
      nextBlocked ? 'Block user?' : 'Unblock user?',
      nextBlocked
        ? 'They can no longer message, call, or send you requests.'
        : 'Messaging and calls will be restored.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: nextBlocked ? 'Block' : 'Unblock',
          style: nextBlocked ? 'destructive' : 'default',
          onPress: async () => {
            setWorking(true);
            try {
              const res = await fetch(`${baseUrl}/api/users/${profile.id}/block`, {
                method: nextBlocked ? 'POST' : 'DELETE',
                headers: {
                  Authorization: `Bearer ${token}`,
                  'X-Requested-With': 'ChezaDM',
                  'Content-Type': 'application/json',
                },
                body: nextBlocked ? JSON.stringify({}) : undefined,
              });
              if (!res.ok) throw new Error('Block failed');
              setIsBlocked(nextBlocked);
            } catch {
              Alert.alert('Error', nextBlocked ? 'Could not block user' : 'Could not unblock user');
            } finally {
              setWorking(false);
            }
          },
        },
      ]
    );
  }, [profile, working, isBlocked, token, baseUrl]);

  const handleToggleCloseFriend = useCallback(async () => {
    if (!profile || working) return;
    setWorking(true);
    try {
      const listRes = await fetch(`${baseUrl}/api/close-friends`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'ChezaDM',
        },
      });
      const listData = (await listRes.json().catch(() => ({}))) as {
        friendIds?: string[];
        error?: string;
      };
      if (!listRes.ok) throw new Error(listData.error || 'Could not load Close Friends');
      const current = listData.friendIds ?? [];
      const next = isCloseFriend
        ? current.filter((id) => id !== profile.id)
        : [...current, profile.id];
      const putRes = await fetch(`${baseUrl}/api/close-friends`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'ChezaDM',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ friendIds: next }),
      });
      const putData = (await putRes.json().catch(() => ({}))) as { error?: string };
      if (!putRes.ok) throw new Error(putData.error || 'Could not update Close Friends');
      setIsCloseFriend((v) => !v);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not update Close Friends');
    } finally {
      setWorking(false);
    }
  }, [profile, working, isCloseFriend, token, baseUrl]);

  const handleSubmitReport = useCallback(async () => {
    if (!profile || working) return;
    setWorking(true);
    try {
      const res = await fetch(`${baseUrl}/api/users/${profile.id}/report`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'ChezaDM',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          reason: reportReason,
          details: '',
          roomId,
          alsoBlock: false,
          alsoClearChat: false,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not submit report');
      setShowReport(false);
      Alert.alert('Report submitted', 'Thank you. Your report has been recorded.');
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not submit report');
    } finally {
      setWorking(false);
    }
  }, [profile, working, reportReason, roomId, token, baseUrl]);

  const isSelf = Boolean(profile && (profile.isOwnProfile || profile.id === user?.id));
  const firstName = (profile?.name || 'User').split(' ')[0];
  const memberSinceLabel = useMemo(() => {
    if (!profile?.createdAt) return '';
    try {
      return new Date(profile.createdAt).toLocaleDateString(undefined, {
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return '';
    }
  }, [profile?.createdAt]);
  const ownerKeyFingerprint = isSelf
    ? profile?.e2eeKeyFingerprint || user?.e2eeKeyFingerprint || ''
    : '';
  const ownerEmail = isSelf ? profile?.email || user?.email || '' : '';
  const ownerPhone = isSelf ? profile?.phone || user?.phone || '' : '';

  return (
    <>
      <Modal
        visible={visible && !showMediaPicker && !showTipModal && !showWalletModal}
        transparent
        animationType="slide"
        onRequestClose={onClose}
      >
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            {
              paddingBottom: insets.bottom + 12,
              backgroundColor: theme.card,
            },
          ]}
        >
          {/* Handle */}
          <View style={[styles.handle, { backgroundColor: theme.border }]} />

          {/* Header Bar */}
          <View style={[styles.topBar, { borderBottomColor: theme.border }]}>
            <Text style={[styles.topBarTitle, { color: theme.muted }]}>
              {isSelf ? 'My Profile' : 'Profile'}
            </Text>
            <View style={styles.topBarActions}>
              {isSelf && (
                <TouchableOpacity
                  style={styles.topEditBtn}
                  onPress={() => {
                    onClose();
                    router.push('/settings' as never);
                  }}
                  activeOpacity={0.75}
                >
                  <Pencil color={accent.hex} size={14} />
                  <Text style={[styles.topEditText, { color: accent.hex }]}>Edit</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={onClose}
                style={styles.closeHitbox}
                accessibilityLabel="Close profile"
              >
                <X color={theme.muted} size={20} />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView
            contentContainerStyle={[styles.scrollContent, { paddingBottom: 24 }]}
            showsVerticalScrollIndicator={false}
          >
            {loading && !profile ? (
              <ActivityIndicator color={accent.hex} style={{ marginVertical: 40 }} />
            ) : error && !profile ? (
              <Text style={[styles.errorText, { color: '#EF4444' }]}>{error}</Text>
            ) : profile ? (
              <>
                {/* Identity Hero Banner */}
                <View
                  style={[
                    styles.heroWrap,
                    { backgroundColor: `${accent.hex}12`, borderBottomColor: theme.border },
                  ]}
                >
                  <View style={styles.avatarBlock}>
                    {profile.avatarUrl ? (
                      <Image
                        source={{ uri: profile.avatarUrl }}
                        style={[styles.avatar, { borderColor: theme.card }]}
                        contentFit="cover"
                      />
                    ) : (
                      <View
                        style={[
                          styles.avatar,
                          {
                            backgroundColor: avatarColor(profile.name),
                            borderColor: theme.card,
                            alignItems: 'center',
                            justifyContent: 'center',
                          },
                        ]}
                      >
                        <Text style={styles.avatarInitials}>{getInitials(profile.name)}</Text>
                      </View>
                    )}
                    {!isSelf && (
                      <View
                        style={[
                          styles.onlineDot,
                          {
                            backgroundColor: profile.isOnline ? '#10B981' : '#94A3B8',
                            borderColor: theme.card,
                          },
                        ]}
                      />
                    )}
                  </View>

                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                    <Text style={[styles.name, { color: theme.text }]}>{profile.name}</Text>
                    {profile.isVerified && <VerifiedBadge size="md" />}
                  </View>

                  {profile.username ? (
                    <TouchableOpacity
                      onPress={() => {
                        void Share.share({ message: `@${profile.username}` }).catch(() => {});
                      }}
                      activeOpacity={0.75}
                      style={styles.usernameBtn}
                    >
                      <Text style={[styles.username, { color: accent.hex }]}>
                        @{profile.username}
                      </Text>
                      <Copy size={12} color={accent.hex} style={{ opacity: 0.7 }} />
                    </TouchableOpacity>
                  ) : isSelf && profile.isAnonymous ? (
                    <Text style={[styles.metaLine, { color: '#F59E0B', fontWeight: '600' }]}>
                      Guest account
                    </Text>
                  ) : null}

                  <Text style={[styles.metaLine, { color: theme.muted }]}>
                    {!isSelf
                      ? profile.isOnline
                        ? 'Online'
                        : formatLastSeen(profile.lastSeen)
                      : 'Active now'}
                    {profile.location ? ` · ${profile.location}` : ''}
                    {memberSinceLabel ? ` · Joined ${memberSinceLabel}` : ''}
                  </Text>

                  {profile.vibe ? (
                    <Text style={[styles.vibe, { color: theme.text }]}>{profile.vibe}</Text>
                  ) : null}

                  {/* Owner Quick Actions */}
                  {isSelf && (
                    <View style={styles.ownerQuickRow}>
                      <TouchableOpacity
                        style={[styles.ownerPrimaryBtn, { backgroundColor: accent.hex }]}
                        onPress={() => {
                          onClose();
                          router.push('/settings' as never);
                        }}
                        activeOpacity={0.85}
                      >
                        <Pencil size={15} color="#ffffff" />
                        <Text style={styles.ownerPrimaryBtnText}>Edit Profile</Text>
                      </TouchableOpacity>
                      {!profile.isAnonymous && (
                        <TouchableOpacity
                          style={[
                            styles.ownerSecondaryBtn,
                            { backgroundColor: theme.card, borderColor: theme.border },
                          ]}
                          onPress={() => setShowWalletModal(true)}
                          activeOpacity={0.85}
                        >
                          <Wallet size={15} color="#10B981" />
                          <Text style={[styles.ownerSecondaryBtnText, { color: theme.text }]}>
                            KES {(wallet?.balanceKes ?? 0).toLocaleString()}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>

                {/* OWNER SECTIONS (Public Profile -> Private Account Info -> Security Keys) */}
                {isSelf && (
                  <View style={styles.sectionsWrap}>
                    {/* 1. Public Profile */}
                    <View style={styles.sectionBlock}>
                      <View style={styles.sectionHeaderRow}>
                        <Text style={[styles.sectionTitle, { color: theme.muted }]}>
                          PUBLIC PROFILE
                        </Text>
                        <View style={styles.sectionHintRow}>
                          <Globe size={12} color={theme.muted} />
                          <Text style={[styles.sectionHint, { color: theme.muted }]}>
                            Visible to others
                          </Text>
                        </View>
                      </View>
                      <View
                        style={[
                          styles.groupCard,
                          { backgroundColor: theme.bg, borderColor: theme.border },
                        ]}
                      >
                        <View style={styles.detailStackRow}>
                          <Text style={[styles.detailLabel, { color: theme.muted }]}>Bio</Text>
                          <Text
                            style={[
                              styles.detailBody,
                              { color: profile.bio ? theme.text : theme.muted },
                            ]}
                          >
                            {profile.bio || 'No bio added yet.'}
                          </Text>
                        </View>
                        <View style={[styles.hairline, { backgroundColor: theme.border }]} />
                        <View style={styles.detailLineRow}>
                          <View style={styles.detailLeft}>
                            <Sparkles size={15} color={accent.hex} />
                            <Text style={[styles.detailLabel, { color: theme.muted }]}>Vibe</Text>
                          </View>
                          <Text
                            style={[
                              styles.detailValue,
                              { color: profile.vibe ? theme.text : theme.muted },
                            ]}
                            numberOfLines={1}
                          >
                            {profile.vibe || 'Not set'}
                          </Text>
                        </View>
                        <View style={[styles.hairline, { backgroundColor: theme.border }]} />
                        <View style={styles.detailLineRow}>
                          <View style={styles.detailLeft}>
                            <MapPin size={15} color={theme.muted} />
                            <Text style={[styles.detailLabel, { color: theme.muted }]}>Location</Text>
                          </View>
                          <Text
                            style={[
                              styles.detailValue,
                              { color: profile.location ? theme.text : theme.muted },
                            ]}
                            numberOfLines={1}
                          >
                            {profile.location || 'Not set'}
                          </Text>
                        </View>
                        {memberSinceLabel ? (
                          <>
                            <View style={[styles.hairline, { backgroundColor: theme.border }]} />
                            <View style={styles.detailLineRow}>
                              <View style={styles.detailLeft}>
                                <Calendar size={15} color={theme.muted} />
                                <Text style={[styles.detailLabel, { color: theme.muted }]}>
                                  Member since
                                </Text>
                              </View>
                              <Text style={[styles.detailValue, { color: theme.text }]}>
                                {memberSinceLabel}
                              </Text>
                            </View>
                          </>
                        ) : null}
                      </View>
                    </View>

                    {/* 2. Private Account Info (Owner-Only) */}
                    <View style={styles.sectionBlock}>
                      <View style={styles.sectionHeaderRow}>
                        <Text style={[styles.sectionTitle, { color: theme.muted }]}>
                          PRIVATE ACCOUNT INFO
                        </Text>
                        <View style={styles.sectionHintRow}>
                          <Lock size={12} color="#10B981" />
                          <Text style={[styles.sectionHint, { color: '#10B981' }]}>
                            Only visible to you
                          </Text>
                        </View>
                      </View>
                      <View
                        style={[
                          styles.groupCard,
                          { backgroundColor: theme.bg, borderColor: theme.border },
                        ]}
                      >
                        <View style={styles.detailLineRow}>
                          <View style={styles.detailLeft}>
                            <Mail size={15} color={theme.muted} />
                            <Text style={[styles.detailLabel, { color: theme.muted }]}>Email</Text>
                          </View>
                          <Text
                            style={[
                              styles.detailValue,
                              { color: ownerEmail ? theme.text : theme.muted },
                            ]}
                            numberOfLines={1}
                          >
                            {ownerEmail || 'Not linked'}
                          </Text>
                        </View>
                        <View style={[styles.hairline, { backgroundColor: theme.border }]} />
                        <View style={styles.detailLineRow}>
                          <View style={styles.detailLeft}>
                            <Phone size={15} color={theme.muted} />
                            <Text style={[styles.detailLabel, { color: theme.muted }]}>Phone</Text>
                          </View>
                          <Text
                            style={[
                              styles.detailValue,
                              { color: ownerPhone ? theme.text : theme.muted },
                            ]}
                            numberOfLines={1}
                          >
                            {ownerPhone || 'Not added'}
                          </Text>
                        </View>
                        <View style={[styles.hairline, { backgroundColor: theme.border }]} />
                        <TouchableOpacity
                          style={styles.detailLineRow}
                          onPress={() => {
                            void Share.share({ message: profile.id }).catch(() => {});
                          }}
                          activeOpacity={0.75}
                        >
                          <Text style={[styles.detailLabel, { color: theme.muted }]}>
                            Account ID
                          </Text>
                          <View style={styles.sectionHintRow}>
                            <Text style={[styles.monoShort, { color: theme.text }]}>
                              {profile.id.slice(0, 12)}
                            </Text>
                            <Copy size={12} color={theme.muted} />
                          </View>
                        </TouchableOpacity>
                      </View>
                    </View>

                    {/* 3. Security Keys (Owner-Only) */}
                    <View style={styles.sectionBlock}>
                      <View style={styles.sectionHeaderRow}>
                        <Text style={[styles.sectionTitle, { color: theme.muted }]}>
                          SECURITY KEYS
                        </Text>
                        <View style={styles.sectionHintRow}>
                          <ShieldCheck size={12} color="#10B981" />
                          <Text style={[styles.sectionHint, { color: '#10B981' }]}>
                            Only visible to you
                          </Text>
                        </View>
                      </View>
                      <View
                        style={[
                          styles.groupCard,
                          styles.securityCardPad,
                          { backgroundColor: theme.bg, borderColor: theme.border },
                        ]}
                      >
                        <View style={styles.securityTopRow}>
                          <View style={styles.securityIconTile}>
                            <KeyRound size={17} color="#10B981" />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.safetyTitle, { color: theme.text }]}>
                              End-to-End Identity Key
                            </Text>
                            <Text style={[styles.securitySub, { color: theme.muted }]}>
                              Your security keys are private and never shown on public profile views.
                            </Text>
                          </View>
                        </View>

                        {ownerKeyFingerprint ? (
                          <TouchableOpacity
                            style={[
                              styles.fingerprintBox,
                              { backgroundColor: theme.card, borderColor: theme.border },
                            ]}
                            onPress={() => {
                              void Share.share({
                                message: formatFingerprintShort(ownerKeyFingerprint),
                              }).catch(() => {});
                            }}
                            activeOpacity={0.75}
                          >
                            <Text
                              style={[styles.safetyValue, { color: theme.text, flex: 1 }]}
                              numberOfLines={1}
                            >
                              {formatFingerprintShort(ownerKeyFingerprint)}
                            </Text>
                            <Copy size={14} color={accent.hex} />
                          </TouchableOpacity>
                        ) : (
                          <Text style={[styles.securitySub, { color: theme.muted }]}>
                            Security key not synced on this account yet.
                          </Text>
                        )}

                        <View style={[styles.hairline, { backgroundColor: theme.border }]} />

                        <View style={styles.securityMetaRow}>
                          <Text style={[styles.detailLabel, { color: theme.muted }]}>
                            Cloud key backup
                          </Text>
                          <Text
                            style={[
                              styles.detailValue,
                              { color: profile.hasE2eeBackup ? '#10B981' : theme.muted },
                            ]}
                          >
                            {profile.hasE2eeBackup ? 'Saved' : 'Not backed up'}
                          </Text>
                        </View>

                        {profile.e2eeKeyUpdatedAt ? (
                          <View style={styles.securityMetaRow}>
                            <Text style={[styles.detailLabel, { color: theme.muted }]}>
                              Last key update
                            </Text>
                            <Text style={[styles.detailValue, { color: theme.text }]}>
                              {new Date(profile.e2eeKeyUpdatedAt).toLocaleDateString()}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  </View>
                )}

                {/* NON-OWNER SECTIONS (Contact Profile) */}
                {!isSelf && (
                  <View style={styles.sectionsWrap}>
                    {/* About & Privacy Note */}
                    {(profile.bio || profile.directRoomId) && (
                      <View style={styles.sectionBlock}>
                        <Text style={[styles.sectionTitle, { color: theme.muted }]}>ABOUT</Text>
                        <View
                          style={[
                            styles.groupCard,
                            { backgroundColor: theme.bg, borderColor: theme.border },
                          ]}
                        >
                          {profile.bio ? (
                            <View style={styles.detailStackRow}>
                              <Text style={[styles.detailBody, { color: theme.text }]}>
                                {profile.bio}
                              </Text>
                            </View>
                          ) : null}
                          {profile.bio && profile.directRoomId ? (
                            <View style={[styles.hairline, { backgroundColor: theme.border }]} />
                          ) : null}
                          {profile.directRoomId ? (
                            <View style={styles.privacyReassuranceRow}>
                              <Lock size={14} color="#10B981" />
                              <Text style={[styles.privacyReassuranceText, { color: theme.muted }]}>
                                Direct messages are encrypted and auto-expire after 48h.
                              </Text>
                            </View>
                          ) : null}
                        </View>
                      </View>
                    )}

                    {/* Friend Connection & Actions */}
                    <View style={styles.sectionBlock}>
                      <Text style={[styles.sectionTitle, { color: theme.muted }]}>CONNECTION</Text>
                      <View style={styles.actionsBlock}>
                    {friendStatus === 'friends' ? (
                      confirmRemove ? (
                        <View style={styles.confirmRow}>
                          <TouchableOpacity
                            style={[
                              styles.confirmCancelBtn,
                              { borderColor: theme.border, backgroundColor: theme.bg },
                            ]}
                            onPress={() => setConfirmRemove(false)}
                          >
                            <Text style={[styles.confirmCancelText, { color: theme.text }]}>
                              Keep friend
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.confirmRemoveBtn}
                            onPress={handleRemoveFriend}
                            disabled={working}
                          >
                            <Text style={styles.confirmRemoveText}>
                              {working ? 'Removing…' : 'Remove'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <View style={styles.confirmRow}>
                          <View
                            style={[
                              styles.friendsChip,
                              { borderColor: theme.border, backgroundColor: theme.bg },
                            ]}
                          >
                            <UserCheck color="#10B981" size={16} />
                            <Text style={[styles.friendsChipText, { color: theme.text }]}>
                              Friends
                            </Text>
                          </View>
                          <TouchableOpacity
                            style={[
                              styles.removeBtn,
                              { borderColor: theme.border, backgroundColor: theme.bg },
                            ]}
                            onPress={() => setConfirmRemove(true)}
                          >
                            <UserMinus color="#EF4444" size={16} />
                          </TouchableOpacity>
                        </View>
                      )
                    ) : friendStatus === 'outgoing' ? (
                      <View style={styles.confirmRow}>
                        <View
                          style={[
                            styles.sentChip,
                            { borderColor: theme.border, backgroundColor: theme.bg },
                          ]}
                        >
                          <Text style={[styles.sentChipText, { color: theme.muted }]}>
                            Request sent
                          </Text>
                        </View>
                        <TouchableOpacity
                          style={[
                            styles.cancelBtn,
                            { borderColor: theme.border, backgroundColor: theme.bg },
                          ]}
                          onPress={handleCancelRequest}
                          disabled={working}
                        >
                          <Text style={[styles.cancelBtnText, { color: '#EF4444' }]}>
                            {working ? '…' : 'Cancel'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : friendStatus === 'incoming' ? (
                      <View style={styles.confirmRow}>
                        <TouchableOpacity
                          style={[styles.acceptBtn, { backgroundColor: '#10B981' }]}
                          onPress={handleAcceptRequest}
                          disabled={working}
                        >
                          <Text style={styles.acceptBtnText}>{working ? '…' : 'Accept'}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[
                            styles.declineBtn,
                            { borderColor: theme.border, backgroundColor: theme.bg },
                          ]}
                          onPress={handleDeclineRequest}
                          disabled={working}
                        >
                          <Text style={[styles.declineBtnText, { color: '#EF4444' }]}>Decline</Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={[styles.addFriendBtn, { backgroundColor: accent.hex }]}
                        onPress={handleSendRequest}
                        disabled={working}
                        activeOpacity={0.8}
                      >
                        {working ? (
                          <ActivityIndicator color="#ffffff" size="small" />
                        ) : (
                          <UserPlus color="#ffffff" size={18} />
                        )}
                        <Text style={styles.addFriendText}>Add friend</Text>
                      </TouchableOpacity>
                    )}

                    {/* Send DM */}
                    {profile.directRoomId && (
                      <TouchableOpacity
                        style={[styles.dmBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
                        onPress={() => {
                          onClose();
                          router.push(`/${profile.directRoomId}` as never);
                        }}
                        activeOpacity={0.8}
                      >
                        <MessageSquare color={accent.hex} size={18} />
                        <Text style={[styles.dmBtnText, { color: theme.text }]}>Send message</Text>
                      </TouchableOpacity>
                    )}

                    {/* Send Tip */}
                    {!user?.isAnonymous && (
                      <TouchableOpacity
                        style={[
                          styles.dmBtn,
                          {
                            borderColor: 'rgba(16,185,129,0.35)',
                            backgroundColor: 'rgba(16,185,129,0.1)',
                          },
                        ]}
                        onPress={() => setShowTipModal(true)}
                        activeOpacity={0.8}
                      >
                        <Coins color="#10B981" size={18} />
                        <Text style={[styles.dmBtnText, { color: '#10B981' }]}>
                          Send tip to {firstName}
                        </Text>
                      </TouchableOpacity>
                    )}
                      </View>
                    </View>

                    {/* Chat Theme & Close Friends */}
                    {(profile.directRoomId || friendStatus === 'friends') && (
                      <View style={styles.sectionBlock}>
                        <Text style={[styles.sectionTitle, { color: theme.muted }]}>
                          CHAT &amp; PREFERENCES
                        </Text>
                        <View style={styles.actionsBlock}>
                          <View
                            style={[
                              styles.themePanelContainer,
                              { borderColor: theme.border, backgroundColor: theme.bg },
                            ]}
                          >
                        <TouchableOpacity
                          style={styles.themePanelHeader}
                          onPress={() => setShowThemePanel((v) => !v)}
                          activeOpacity={0.8}
                        >
                          <Palette size={17} color={accent.hex} />
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.themePanelTitle, { color: theme.text }]}>
                              Chat Theme & Wallpaper
                            </Text>
                            <Text style={[styles.themePanelSub, { color: theme.muted }]}>
                              {dmThemeSummary}
                            </Text>
                          </View>
                          {showThemePanel ? (
                            <ChevronDown size={18} color={theme.muted} />
                          ) : (
                            <ChevronRight size={18} color={theme.muted} />
                          )}
                        </TouchableOpacity>

                        {showThemePanel && (
                          <View style={styles.themePanelBody}>
                            <View
                              style={[
                                styles.audienceToggle,
                                { backgroundColor: theme.card, borderColor: theme.border },
                              ]}
                            >
                              <TouchableOpacity
                                style={[
                                  styles.audienceBtn,
                                  themeAudience === 'me' && { backgroundColor: accent.hex },
                                ]}
                                onPress={() => void handleSwitchAudience('me')}
                              >
                                <Lock
                                  size={12}
                                  color={themeAudience === 'me' ? '#ffffff' : theme.muted}
                                />
                                <Text
                                  style={[
                                    styles.audienceText,
                                    { color: themeAudience === 'me' ? '#ffffff' : theme.muted },
                                  ]}
                                >
                                  Only for me
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={[
                                  styles.audienceBtn,
                                  themeAudience === 'shared' && { backgroundColor: accent.hex },
                                ]}
                                onPress={() => void handleSwitchAudience('shared')}
                              >
                                <Globe
                                  size={12}
                                  color={themeAudience === 'shared' ? '#ffffff' : theme.muted}
                                />
                                <Text
                                  style={[
                                    styles.audienceText,
                                    { color: themeAudience === 'shared' ? '#ffffff' : theme.muted },
                                  ]}
                                >
                                  Both of us
                                </Text>
                              </TouchableOpacity>
                            </View>

                            <Text style={[styles.subLabel, { color: theme.muted }]}>
                              {themeAudience === 'shared'
                                ? `Both you and ${firstName} see this look in your DM.`
                                : `Private chat look for your DM with ${firstName}.`}
                            </Text>

                            <ScrollView
                              horizontal
                              showsHorizontalScrollIndicator={false}
                              contentContainerStyle={{ gap: 8 }}
                            >
                              <TouchableOpacity
                                style={[
                                  styles.chip,
                                  {
                                    backgroundColor: theme.card,
                                    borderColor: !displayedTheme ? accent.hex : theme.border,
                                  },
                                ]}
                                onPress={() => void applyPersonThemeUpdates({ theme: '' })}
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
                                      styles.chip,
                                      {
                                        backgroundColor: opt.bg,
                                        borderColor: selected ? accent.hex : theme.border,
                                      },
                                    ]}
                                    onPress={() => void applyPersonThemeUpdates({ theme: opt.id })}
                                  >
                                    <Text style={{ color: opt.text, fontSize: 11, fontWeight: '700' }}>
                                      {opt.icon} {opt.label}
                                    </Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </ScrollView>

                            <View style={styles.accentRow}>
                              <TouchableOpacity
                                style={[
                                  styles.chip,
                                  {
                                    backgroundColor: theme.card,
                                    borderColor: !displayedAccent ? accent.hex : theme.border,
                                  },
                                ]}
                                onPress={() => void applyPersonThemeUpdates({ accentColor: '' })}
                              >
                                <Text style={{ color: theme.text, fontSize: 11, fontWeight: '700' }}>
                                  Auto
                                </Text>
                              </TouchableOpacity>
                              {ACCENT_CHOICES.map((hex) => {
                                const selected = displayedAccent === hex;
                                return (
                                  <TouchableOpacity
                                    key={hex}
                                    style={[
                                      styles.accentCircle,
                                      { backgroundColor: hex },
                                      selected && { borderWidth: 2.5, borderColor: '#ffffff' },
                                    ]}
                                    onPress={() => void applyPersonThemeUpdates({ accentColor: hex })}
                                  >
                                    {selected && <Check size={13} color="#ffffff" />}
                                  </TouchableOpacity>
                                );
                              })}
                            </View>

                            <ScrollView
                              horizontal
                              showsHorizontalScrollIndicator={false}
                              contentContainerStyle={{ gap: 8 }}
                            >
                              {BACKDROP_OPTIONS.map((opt) => {
                                const selected =
                                  (opt.url === '' && !displayedWallpaper) ||
                                  displayedWallpaper === opt.url;
                                return (
                                  <TouchableOpacity
                                    key={opt.id}
                                    style={[
                                      styles.chip,
                                      {
                                        backgroundColor: opt.url ? opt.color1 : theme.card,
                                        borderColor: selected ? accent.hex : theme.border,
                                      },
                                    ]}
                                    onPress={() => void applyPersonThemeUpdates({ wallpaper: opt.url })}
                                  >
                                    <Text
                                      style={{
                                        color:
                                          opt.id === 'snow'
                                            ? '#0F172A'
                                            : opt.url
                                              ? '#ffffff'
                                              : theme.text,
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
                                  styles.chip,
                                  {
                                    backgroundColor: ownMedia ? accent.hex : theme.card,
                                    borderColor: ownMedia ? accent.hex : theme.border,
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: 4,
                                  },
                                ]}
                                onPress={() => setShowMediaPicker(true)}
                              >
                                <Film size={13} color={ownMedia ? '#ffffff' : accent.hex} />
                                <Text
                                  style={{
                                    color: ownMedia ? '#ffffff' : theme.text,
                                    fontSize: 11,
                                    fontWeight: '700',
                                  }}
                                >
                                  {ownMedia
                                    ? ownMedia.kind === 'image'
                                      ? 'Photo Active'
                                      : 'Video Active'
                                    : 'Video Themes'}
                                </Text>
                              </TouchableOpacity>
                              {ownMedia ? (
                                <TouchableOpacity
                                  style={[
                                    styles.chip,
                                    { backgroundColor: theme.card, borderColor: '#EF444466' },
                                  ]}
                                  onPress={() => void applyPersonThemeUpdates({ wallpaper: '' })}
                                >
                                  <Text style={{ color: '#EF4444', fontSize: 11, fontWeight: '700' }}>
                                    Clear
                                  </Text>
                                </TouchableOpacity>
                              ) : null}
                            </ScrollView>
                          </View>
                        )}
                      </View>

                          {/* Close Friends (friends only) */}
                          {friendStatus === 'friends' && (
                            <TouchableOpacity
                              style={[styles.dmBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
                              onPress={handleToggleCloseFriend}
                              disabled={working}
                              activeOpacity={0.8}
                            >
                              <Star color={isCloseFriend ? '#F59E0B' : theme.muted} size={18} />
                              <Text style={[styles.dmBtnText, { color: theme.text }]}>
                                {isCloseFriend
                                  ? 'Close Friend — sees Close Friends Moments'
                                  : 'Add to Close Friends'}
                              </Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>
                    )}

                    {/* Mutual groups */}
                    {profile.mutualGroups && profile.mutualGroups.length > 0 ? (
                      <View style={styles.sectionBlock}>
                        <Text style={[styles.sectionTitle, { color: theme.muted }]}>
                          {profile.mutualGroups.length} MUTUAL GROUP
                          {profile.mutualGroups.length === 1 ? '' : 'S'}
                        </Text>
                        <View
                          style={[
                            styles.groupCard,
                            { backgroundColor: theme.bg, borderColor: theme.border },
                          ]}
                        >
                          {profile.mutualGroups.slice(0, 5).map((g, idx) => (
                            <View key={g.id}>
                              {idx > 0 && (
                                <View style={[styles.hairline, { backgroundColor: theme.border }]} />
                              )}
                              <View style={styles.detailLineRow}>
                                <Text
                                  style={[styles.mutualItem, { color: theme.text, flex: 1 }]}
                                  numberOfLines={1}
                                >
                                  {g.name}
                                </Text>
                                <Text style={[styles.detailLabel, { color: theme.muted }]}>
                                  {g.memberCount} members{g.isBroadcast ? ' · Live' : ''}
                                </Text>
                              </View>
                            </View>
                          ))}
                        </View>
                      </View>
                    ) : null}

                    {/* Block / Report */}
                    <View style={styles.sectionBlock}>
                      <Text style={[styles.sectionTitle, { color: theme.muted }]}>
                        SAFETY &amp; MODERATION
                      </Text>
                      <View style={styles.safetyRow}>
                        <TouchableOpacity
                          style={[
                            styles.safetyBtn,
                            { borderColor: '#EF444444', backgroundColor: '#EF444411' },
                          ]}
                          onPress={handleToggleBlock}
                          disabled={working}
                          activeOpacity={0.8}
                        >
                          {isBlocked ? (
                            <ShieldOff color="#EF4444" size={16} />
                          ) : (
                            <Shield color="#EF4444" size={16} />
                          )}
                          <Text style={[styles.safetyBtnText, { color: '#EF4444' }]}>
                            {isBlocked ? 'Unblock' : 'Block'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.safetyBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
                          onPress={() => setShowReport((v) => !v)}
                          activeOpacity={0.8}
                        >
                          <Flag color={theme.muted} size={16} />
                          <Text style={[styles.safetyBtnText, { color: theme.text }]}>Report</Text>
                        </TouchableOpacity>
                      </View>

                      {showReport && (
                        <View
                          style={[styles.reportBox, { borderColor: theme.border, backgroundColor: theme.bg }]}
                        >
                          <Text style={[styles.reportTitle, { color: theme.text }]}>
                            Why are you reporting this user?
                          </Text>
                          {REPORT_REASONS.map((reason) => (
                            <TouchableOpacity
                              key={reason}
                              style={styles.reportOption}
                              onPress={() => setReportReason(reason)}
                              activeOpacity={0.7}
                            >
                              <View
                                style={[
                                  styles.reportRadio,
                                  {
                                    borderColor: reportReason === reason ? accent.hex : theme.muted,
                                    backgroundColor:
                                      reportReason === reason ? accent.hex : 'transparent',
                                  },
                                ]}
                              />
                              <Text style={[styles.reportOptionText, { color: theme.text }]}>
                                {reason}
                              </Text>
                            </TouchableOpacity>
                          ))}
                          <TouchableOpacity
                            style={[styles.reportSubmitBtn, { backgroundColor: '#EF4444' }]}
                            onPress={handleSubmitReport}
                            disabled={working}
                            activeOpacity={0.8}
                          >
                            <Text style={styles.reportSubmitText}>
                              {working ? 'Submitting…' : 'Submit report'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  </View>
                )}
              </>
            ) : null}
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
            if (profile?.directRoomWallpaper) {
              await applyPersonThemeUpdates({ wallpaper: '' }, 'me');
            }
          } else {
            await applyPersonThemeUpdates({ wallpaper: themeValue });
          }
        }}
        authToken={token}
        title={
          themeAudience === 'shared'
            ? `Shared theme with ${firstName}`
            : `Theme with ${firstName}`
        }
        subtitle={
          themeAudience === 'shared'
            ? `Visible to both you and ${firstName}.`
            : `Only you see this look with ${firstName}.`
        }
        allowScopeChoice={themeAudience === 'me'}
        defaultScope={profile?.directRoomId || friendStatus === 'friends' ? 'chat' : 'all'}
        scopeChatLabel={firstName}
        activeWallpaper={displayedWallpaper || profile?.directRoomSharedWallpaper || chatBg}
      />

      {profile && (
        <TipModal
          visible={showTipModal}
          target={{
            id: profile.id,
            name: profile.name,
            username: profile.username,
            avatarUrl: profile.avatarUrl,
          }}
          roomId={profile.directRoomId || roomId || undefined}
          onClose={() => setShowTipModal(false)}
        />
      )}

      <WalletModal visible={showWalletModal} onClose={() => setShowWalletModal(false)} />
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
    maxHeight: '85%',
  },
  handle: {
    width: 40,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 4,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  topBarTitle: {
    fontSize: 12,
    fontWeight: '600',
  },
  topBarActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  topEditBtn: {
    minHeight: 44,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  topEditText: {
    fontSize: 13,
    fontWeight: '600',
  },
  closeHitbox: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    width: '100%',
  },
  heroWrap: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 18,
    borderBottomWidth: 1,
  },
  errorText: {
    marginTop: 32,
    fontSize: 14,
    textAlign: 'center',
  },
  avatarBlock: {
    position: 'relative',
    marginBottom: 12,
  },
  avatar: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 3,
  },
  avatarInitials: {
    color: '#ffffff',
    fontSize: 24,
    fontWeight: '700',
  },
  onlineDot: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 2,
  },
  name: {
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 2,
  },
  usernameBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 32,
    paddingHorizontal: 8,
  },
  username: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  metaLine: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 2,
  },
  vibe: {
    fontSize: 13,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 6,
  },
  ownerQuickRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 14,
  },
  ownerPrimaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  ownerPrimaryBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  ownerSecondaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  ownerSecondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  sectionsWrap: {
    width: '100%',
    paddingHorizontal: 18,
    paddingTop: 16,
    gap: 18,
  },
  sectionBlock: {
    width: '100%',
    gap: 8,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  sectionHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  sectionHint: {
    fontSize: 11,
    fontWeight: '600',
  },
  groupCard: {
    width: '100%',
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
    width: '100%',
  },
  detailStackRow: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 4,
  },
  detailLineRow: {
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  detailLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  detailLabel: {
    fontSize: 12,
    fontWeight: '500',
  },
  detailValue: {
    fontSize: 13,
    fontWeight: '600',
    maxWidth: '58%',
    textAlign: 'right',
  },
  detailBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  monoShort: {
    fontSize: 12,
    fontFamily: 'monospace',
    fontWeight: '600',
  },
  securityCardPad: {
    padding: 14,
    gap: 11,
  },
  securityTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  securityIconTile: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(16,185,129,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  securitySub: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  fingerprintBox: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  securityMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  privacyReassuranceRow: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  privacyReassuranceText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  actionsBlock: {
    width: '100%',
    gap: 10,
  },
  confirmRow: {
    flexDirection: 'row',
    gap: 8,
  },
  friendsChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
  },
  friendsChipText: {
    fontSize: 14,
    fontWeight: '600',
  },
  removeBtn: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sentChip: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
  },
  sentChipText: {
    fontSize: 14,
    fontWeight: '500',
  },
  cancelBtn: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  acceptBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    paddingVertical: 12,
  },
  acceptBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  declineBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
  },
  declineBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  addFriendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    paddingVertical: 14,
    width: '100%',
  },
  addFriendText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  dmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
    width: '100%',
  },
  dmBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  themePanelContainer: {
    width: '100%',
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  themePanelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  themePanelTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  themePanelSub: {
    fontSize: 11,
    marginTop: 1,
  },
  themePanelBody: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    gap: 10,
  },
  audienceToggle: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  audienceBtn: {
    flex: 1,
    minHeight: 32,
    borderRadius: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  audienceText: {
    fontSize: 11,
    fontWeight: '700',
  },
  subLabel: {
    fontSize: 11,
  },
  chip: {
    borderWidth: 1.5,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  accentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  accentCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
  },
  confirmCancelText: {
    fontSize: 14,
    fontWeight: '600',
  },
  confirmRemoveBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: '#EF4444',
    paddingVertical: 12,
  },
  confirmRemoveText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  safetyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    width: '100%',
  },
  safetyTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  safetyValue: {
    fontSize: 12,
    fontFamily: 'monospace',
    marginTop: 2,
  },
  mutualBlock: {
    width: '100%',
    gap: 4,
  },
  mutualTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  mutualItem: {
    fontSize: 13,
  },
  safetyRow: {
    flexDirection: 'row',
    gap: 8,
    width: '100%',
  },
  safetyBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
  },
  safetyBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  reportBox: {
    width: '100%',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  reportTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  reportOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  reportRadio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
  },
  reportOptionText: {
    fontSize: 14,
  },
  reportSubmitBtn: {
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4,
  },
  reportSubmitText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});
