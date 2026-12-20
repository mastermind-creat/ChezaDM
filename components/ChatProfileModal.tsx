import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Bell,
  BellOff,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Coins,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Film,
  Flag,
  FolderPlus,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Mic,
  Palette,
  Pencil,
  Phone,
  Pin,
  PinOff,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  UserPlus,
  UserRoundCheck,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { MessageType, ThemeType } from '../types';
import type { ChatUserProfile } from '../types';
import {
  ACCENT_THEMES,
  CHAT_BGS,
  THEMES,
  extractChatBgMedia,
  resolveAccentHex,
} from '../constants';
import { getDefaultAvatarUrl } from '../utils/avatar';
import { formatLastSeen } from '../utils/presence';
import { formatFingerprintShort } from '../utils/e2ee';
import { triggerHaptic } from '../utils/haptics';
import { VideoThemePickerModal } from './VideoThemePickerModal';
import { TipModal } from './TipModal';
import { VerifiedBadge } from './VerifiedBadge';
import { VerifiedBusinessBadge } from './VerifiedBusinessBadge';

interface ChatProfileModalProps {
  roomId?: string;
  userId: string;
  onClose: () => void;
  onJumpToSearch?: () => void;
  onOpenStarred?: () => void;
  onOpenSettings?: () => void;
  onOpenWallet?: () => void;
}

type ProfileTab = 'info' | 'media' | 'files' | 'links' | 'groups';

const REPORT_REASONS = [
  'Spam',
  'Harassment or abuse',
  'Scam or fraud',
  'Impersonation',
  'Inappropriate content',
];

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatMemberSince(ts?: number): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
}

function extractUrls(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/https?:\/\/[^\s<>"')]+/gi);
  return matches ? Array.from(new Set(matches)) : [];
}

export const ChatProfileModal: React.FC<ChatProfileModalProps> = ({
  roomId,
  userId,
  onClose,
  onJumpToSearch,
  onOpenStarred,
  onOpenSettings,
  onOpenWallet,
}) => {
  const {
    currentUser,
    currentRoom,
    recentRooms,
    roomMembers,
    messages,
    starredMessages,
    getUserProfile,
    friends,
    blockedUserIds,
    incomingFriendRequests,
    outgoingFriendRequests,
    sendFriendRequest,
    respondToFriendRequest,
    cancelFriendRequest,
    removeFriend,
    openFriendChat,
    joinRoom,
    addMemberToRoom,
    createGroupWithUser,
    toggleMuteRoom,
    togglePinRoom,
    blockUser,
    unblockUser,
    clearChatHistory,
    reportUser,
    startCall,
    startDirectCall,
    e2eeSupported,
    e2eeFingerprint,
    e2eeHasBackupToRestore,
    e2eeKeyMismatch,
    ensureDirectRoomId,
    updateRoomAppearance,
    updateRoomSharedTheme,
    setChatBg,
    initializeTip,
    wallet,
    authToken,
    chatBg,
    theme,
  } = useApp();

  const [profile, setProfile] = useState<ChatUserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<ProfileTab>('info');

  // Interactive panels & confirmations
  const [avatarZoomed, setAvatarZoomed] = useState(false);
  const [previewMedia, setPreviewMedia] = useState<{ url: string; kind: 'image' | 'video'; name?: string } | null>(null);
  const [copiedUsername, setCopiedUsername] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedAccountId, setCopiedAccountId] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [confirmClearChat, setConfirmClearChat] = useState(false);

  // Per-person chat theme customization state
  const [showThemePanel, setShowThemePanel] = useState(false);
  const [themeAudience, setThemeAudience] = useState<'me' | 'shared'>('me');
  const [savingTheme, setSavingTheme] = useState(false);
  const [showMediaThemeModal, setShowMediaThemeModal] = useState(false);

  // Close friend state
  const [isCloseFriend, setIsCloseFriend] = useState(false);
  const [togglingCloseFriend, setTogglingCloseFriend] = useState(false);

  // Add to group state
  const [showAddGroupPanel, setShowAddGroupPanel] = useState(false);
  const [addedGroupIds, setAddedGroupIds] = useState<Record<string, boolean>>({});
  const [addingGroupId, setAddingGroupId] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);

  // Report flow state
  const [showReportPanel, setShowReportPanel] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');
  const [reportAlsoBlock, setReportAlsoBlock] = useState(true);
  const [reportAlsoClear, setReportAlsoClear] = useState(false);
  const [submittingReport, setSubmittingReport] = useState(false);
  const [showTipModal, setShowTipModal] = useState(false);

  const t = THEMES[theme];

  // Ref to keep modal initialization effect stable and prevent re-fetch loops
  const getUserProfileRef = useRef(getUserProfile);
  getUserProfileRef.current = getUserProfile;

  useEffect(() => {
    let active = true;
    setProfile(null);
    setLoading(true);
    setError('');
    setActiveTab('info');
    setConfirmRemove(false);
    setConfirmBlock(false);
    setConfirmClearChat(false);
    setShowThemePanel(false);
    setThemeAudience('me');
    setSavingTheme(false);
    setShowMediaThemeModal(false);
    setShowAddGroupPanel(false);
    setShowReportPanel(false);
    setAddedGroupIds({});

    getUserProfileRef
      .current(userId, roomId)
      .then((loadedProfile) => {
        if (!active) return;
        setProfile(loadedProfile);
        setIsCloseFriend(Boolean(loadedProfile.isCloseFriend));
        if (
          loadedProfile.directRoomSharedTheme ||
          loadedProfile.directRoomSharedAccentColor ||
          loadedProfile.directRoomSharedWallpaper
        ) {
          setThemeAudience('shared');
        }
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Could not load this profile');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [roomId, userId]);

  const isSelf = Boolean(profile && (profile.isOwnProfile || profile.id === currentUser?.id));
  const matchedFriend = friends.find((friend) => friend.id === (profile?.id || userId));
  const matchedMember = roomMembers.find((member) => member.id === (profile?.id || userId));
  const matchedDirect =
    roomId &&
    currentRoom?.id === roomId &&
    currentRoom.isDirect &&
    currentRoom.directParticipant?.id === (profile?.id || userId)
      ? currentRoom.directParticipant
      : undefined;

  const liveIsOnline =
    matchedDirect?.isOnline ??
    matchedMember?.isOnline ??
    matchedFriend?.isOnline ??
    profile?.isOnline ??
    false;
  const liveLastSeen = liveIsOnline
    ? undefined
    : (matchedDirect?.lastSeen ?? matchedMember?.lastSeen ?? matchedFriend?.lastSeen ?? profile?.lastSeen);

  const isFriend = Boolean(matchedFriend);
  const hasIncomingRequest = incomingFriendRequests.some((request) => request.id === profile?.id);
  const hasOutgoingRequest = outgoingFriendRequests.some((request) => request.id === profile?.id);
  const canSendRequest = Boolean(currentUser && !currentUser.isAnonymous && profile?.username);

  const isBlockedByMe = Boolean(
    profile ? blockedUserIds.includes(profile.id) || profile.isBlockedByMe : blockedUserIds.includes(userId)
  );
  const hasBlockedMe = Boolean(profile?.hasBlockedMe);

  const directRoomId =
    profile?.directRoomId ||
    (roomId && currentRoom?.id === roomId && currentRoom.isDirect && currentRoom.directParticipant?.id === userId
      ? roomId
      : undefined);

  const liveDirectRoom = directRoomId
    ? recentRooms.find((r) => r.id === directRoomId) || (currentRoom?.id === directRoomId ? currentRoom : undefined)
    : undefined;

  const directRoomMuted = liveDirectRoom?.isMuted ?? profile?.directRoomMuted ?? false;
  const directRoomPinned = liveDirectRoom?.isPinned ?? profile?.directRoomPinned ?? false;

  const dmPersonalTheme = (liveDirectRoom?.theme ?? profile?.directRoomTheme ?? '') as ThemeType | '';
  const dmPersonalAccent = liveDirectRoom?.accentColor ?? profile?.directRoomAccentColor ?? '';
  const dmPersonalWallpaper = liveDirectRoom?.wallpaper ?? profile?.directRoomWallpaper ?? '';

  const dmSharedTheme = (liveDirectRoom?.sharedTheme ?? profile?.directRoomSharedTheme ?? '') as ThemeType | '';
  const dmSharedAccent = liveDirectRoom?.sharedAccentColor ?? profile?.directRoomSharedAccentColor ?? '';
  const dmSharedWallpaper = liveDirectRoom?.sharedWallpaper ?? profile?.directRoomSharedWallpaper ?? '';

  const hasSharedDmTheme = Boolean(dmSharedTheme || dmSharedAccent || dmSharedWallpaper);
  const hasPersonalDmTheme = Boolean(dmPersonalTheme || dmPersonalAccent || dmPersonalWallpaper);

  const dmTheme = (themeAudience === 'shared' ? dmSharedTheme : dmPersonalTheme) as ThemeType | '';
  const dmAccent = themeAudience === 'shared' ? dmSharedAccent : dmPersonalAccent;
  const dmWallpaper = themeAudience === 'shared' ? dmSharedWallpaper : dmPersonalWallpaper;

  const dmOwnMedia = extractChatBgMedia(dmWallpaper);
  const dmActiveMedia =
    dmOwnMedia ||
    (themeAudience === 'me' && !dmWallpaper
      ? extractChatBgMedia(dmSharedWallpaper || chatBg)
      : null);
  const dmHasCustomLook = Boolean(dmTheme || dmAccent || dmWallpaper);

  const effectiveSummaryTheme = dmPersonalTheme || dmSharedTheme;
  const effectiveSummaryAccent = dmPersonalAccent || dmSharedAccent;
  const effectiveSummaryWallpaper = dmPersonalWallpaper || dmSharedWallpaper;
  const effectiveSummaryMedia = extractChatBgMedia(effectiveSummaryWallpaper);

  const clearTargetRoomId =
    directRoomId || (roomId && currentRoom?.id === roomId && currentRoom.isDirect ? roomId : undefined);

  const isViewingInActiveRoom = Boolean(roomId && currentRoom?.id === roomId);

  // Derive shared Media, Files, Links from active room messages
  const { mediaItems, fileItems, linkItems, roomStarredCount } = useMemo(() => {
    const media: Array<{
      id: string;
      url: string;
      kind: 'image' | 'video';
      name?: string;
      timestamp: number;
    }> = [];
    const files: Array<{
      id: string;
      url: string;
      name: string;
      size?: number;
      isAudio: boolean;
      durationSec?: number;
      timestamp: number;
    }> = [];
    const links: Array<{
      id: string;
      url: string;
      title?: string;
      domain: string;
      timestamp: number;
    }> = [];

    if (isViewingInActiveRoom && profile) {
      const filterBySender = !currentRoom?.isDirect;
      const now = Date.now();
      const sorted = [...messages].sort((a, b) => b.timestamp - a.timestamp);
      for (const m of sorted) {
        if (m.isDeleted || m.e2eeError) continue;
        if (m.expiresAt && m.expiresAt <= now) continue;
        if (filterBySender && m.senderId !== profile.id) continue;

        if (m.type === MessageType.IMAGE || m.type === MessageType.GIF) {
          const url = m.meta?.file?.url || m.meta?.gif?.url || (m.content.startsWith('http') || m.content.startsWith('data:') || m.content.startsWith('/uploads/') ? m.content : '');
          if (url) {
            media.push({
              id: m.id,
              url,
              kind: 'image',
              name: m.meta?.file?.name || m.meta?.gif?.title,
              timestamp: m.timestamp,
            });
          }
        } else if (m.type === MessageType.VIDEO) {
          const url = m.meta?.file?.url || m.content;
          if (url) {
            media.push({
              id: m.id,
              url,
              kind: 'video',
              name: m.meta?.file?.name,
              timestamp: m.timestamp,
            });
          }
        } else if (m.type === MessageType.FILE || m.type === MessageType.AUDIO) {
          const url = m.meta?.file?.url || '';
          if (url) {
            files.push({
              id: m.id,
              url,
              name: m.meta?.file?.name || (m.type === MessageType.AUDIO ? 'Voice note' : 'Attachment'),
              size: m.meta?.file?.size,
              isAudio: m.type === MessageType.AUDIO,
              durationSec: m.meta?.file?.durationSec,
              timestamp: m.timestamp,
            });
          }
        }

        if (m.meta?.linkPreview?.url) {
          links.push({
            id: `${m.id}-lp`,
            url: m.meta.linkPreview.url,
            title: m.meta.linkPreview.title,
            domain: m.meta.linkPreview.domain,
            timestamp: m.timestamp,
          });
        } else if (m.type === MessageType.TEXT && m.content) {
          for (const url of extractUrls(m.content)) {
            try {
              const parsed = new URL(url);
              links.push({
                id: `${m.id}-${url}`,
                url,
                domain: parsed.hostname.replace(/^www\./, ''),
                timestamp: m.timestamp,
              });
            } catch {
              // ignore malformed URL
            }
          }
        }
      }
    }

    const starCount = clearTargetRoomId
      ? starredMessages.filter((s) => s.roomId === clearTargetRoomId).length
      : 0;

    return {
      mediaItems: media,
      fileItems: files,
      linkItems: links,
      roomStarredCount: starCount,
    };
  }, [isViewingInActiveRoom, profile, currentRoom?.isDirect, messages, starredMessages, clearTargetRoomId]);

  const mutualGroups = profile?.mutualGroups || [];
  const eligibleGroups = profile?.eligibleAddGroups || [];
  const displayAvatar = profile
    ? profile.avatarUrl ||
      getDefaultAvatarUrl(profile.username || profile.id || profile.name || 'guest')
    : '';
  const ownerKeyFingerprint = isSelf
    ? profile?.e2eeKeyFingerprint || e2eeFingerprint || currentUser?.e2eeKeyFingerprint || ''
    : '';
  const ownerEmail = isSelf ? profile?.email || currentUser?.email || '' : '';
  const ownerPhone = isSelf ? profile?.phone || currentUser?.phone || '' : '';

  const handleCopyUsername = async () => {
    if (!profile?.username) return;
    try {
      await navigator.clipboard.writeText(`@${profile.username}`);
      triggerHaptic('light');
      setCopiedUsername(true);
      window.setTimeout(() => setCopiedUsername(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyOwnerKey = async () => {
    if (!ownerKeyFingerprint) return;
    try {
      await navigator.clipboard.writeText(formatFingerprintShort(ownerKeyFingerprint));
      triggerHaptic('light');
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyAccountId = async () => {
    if (!profile?.id) return;
    try {
      await navigator.clipboard.writeText(profile.id);
      triggerHaptic('light');
      setCopiedAccountId(true);
      window.setTimeout(() => setCopiedAccountId(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleOpenMessage = async () => {
    if (!profile || isBlockedByMe || hasBlockedMe) return;
    if (isViewingInActiveRoom && currentRoom?.isDirect && currentRoom.directParticipant?.id === profile.id) {
      onClose();
      return;
    }
    setWorking(true);
    setError('');
    try {
      await openFriendChat(profile.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open direct message');
    } finally {
      setWorking(false);
    }
  };

  const handleStartVoiceOrVideo = async (kind: 'audio' | 'video') => {
    if (!profile || isBlockedByMe || hasBlockedMe) return;
    setWorking(true);
    setError('');
    try {
      if (isViewingInActiveRoom && currentRoom?.isDirect && currentRoom.directParticipant?.id === profile.id) {
        onClose();
        startCall(kind);
      } else {
        await startDirectCall(profile.id, kind);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not start ${kind} call`);
    } finally {
      setWorking(false);
    }
  };

  const handleToggleCloseFriend = async () => {
    if (!profile || !isFriend || togglingCloseFriend) return;
    setTogglingCloseFriend(true);
    setError('');
    try {
      const listRes = await fetch('/api/close-friends', { credentials: 'include' });
      const listData = await listRes.json().catch(() => ({}));
      if (!listRes.ok) throw new Error(listData.error || 'Could not update Close Friends');
      const currentIds: string[] = Array.isArray(listData.friendIds) ? listData.friendIds : [];
      const nextIds = isCloseFriend
        ? currentIds.filter((id) => id !== profile.id)
        : Array.from(new Set([...currentIds, profile.id]));

      const putRes = await fetch('/api/close-friends', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ friendIds: nextIds }),
      });
      const putData = await putRes.json().catch(() => ({}));
      if (!putRes.ok) throw new Error(putData.error || 'Could not update Close Friends');
      setIsCloseFriend(!isCloseFriend);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update Close Friends');
    } finally {
      setTogglingCloseFriend(false);
    }
  };

  const handleSendRequest = async () => {
    if (!profile?.username || !canSendRequest) return;
    setWorking(true);
    setError('');
    try {
      await sendFriendRequest(profile.username);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send friend request');
    } finally {
      setWorking(false);
    }
  };

  const handleRespond = async (action: 'accept' | 'decline') => {
    if (!profile) return;
    setWorking(true);
    setError('');
    try {
      await respondToFriendRequest(profile.id, action);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update friend request');
    } finally {
      setWorking(false);
    }
  };

  const handleCancelOutgoing = async () => {
    if (!profile) return;
    setWorking(true);
    setError('');
    try {
      await cancelFriendRequest(profile.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not cancel request');
    } finally {
      setWorking(false);
    }
  };

  const handleRemoveFriend = async () => {
    if (!profile) return;
    setWorking(true);
    setError('');
    try {
      await removeFriend(profile.id);
      setIsCloseFriend(false);
      setConfirmRemove(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove friend');
    } finally {
      setWorking(false);
    }
  };

  const handleAddToGroup = async (groupId: string) => {
    if (!profile || addingGroupId) return;
    setAddingGroupId(groupId);
    setError('');
    try {
      await addMemberToRoom(groupId, { userId: profile.id });
      setAddedGroupIds((prev) => ({ ...prev, [groupId]: true }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add to group');
    } finally {
      setAddingGroupId(null);
    }
  };

  const handleCreateGroupWithUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || creatingGroup) return;
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    setCreatingGroup(true);
    setError('');
    try {
      const created = await createGroupWithUser(trimmed, profile.id);
      if (created) {
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create group');
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleBlockToggle = async () => {
    if (!profile || working) return;
    setWorking(true);
    setError('');
    try {
      if (isBlockedByMe) {
        await unblockUser(profile.id);
      } else {
        await blockUser(profile.id);
        setConfirmBlock(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update block status');
    } finally {
      setWorking(false);
    }
  };

  const handleClearChat = async () => {
    if (!clearTargetRoomId || working) return;
    setWorking(true);
    setError('');
    try {
      await clearChatHistory(clearTargetRoomId);
      setConfirmClearChat(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear chat');
    } finally {
      setWorking(false);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || submittingReport) return;
    setSubmittingReport(true);
    setError('');
    try {
      await reportUser({
        userId: profile.id,
        reason: reportReason,
        details: reportDetails.trim(),
        roomId: clearTargetRoomId,
        alsoBlock: reportAlsoBlock,
        alsoClearChat: reportAlsoClear && Boolean(clearTargetRoomId),
      });
      setShowReportPanel(false);
      setReportDetails('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit report');
    } finally {
      setSubmittingReport(false);
    }
  };

  const firstName = (profile?.name || 'User').split(' ')[0];
  const memberSinceLabel = formatMemberSince(profile?.createdAt);

  const applyPersonThemeUpdates = async (
    updates: {
      theme?: ThemeType | '';
      accentColor?: string;
      wallpaper?: string;
    },
    forceAudience?: 'me' | 'shared'
  ): Promise<boolean> => {
    if (!profile || savingTheme) return false;
    const targetAudience = forceAudience ?? themeAudience;
    setError('');
    setSavingTheme(true);
    try {
      const targetId = directRoomId || (isFriend ? await ensureDirectRoomId(profile.id) : null);
      if (!targetId) {
        setError(`Add ${firstName} as a friend first to customize a private chat theme.`);
        return false;
      }
      if (targetAudience === 'shared') {
        await updateRoomSharedTheme(targetId, updates);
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
                directRoomTheme:
                  updates.theme ? undefined : prev.directRoomTheme,
                directRoomAccentColor:
                  updates.accentColor ? undefined : prev.directRoomAccentColor,
                directRoomWallpaper:
                  updates.wallpaper ? undefined : prev.directRoomWallpaper,
              }
            : prev
        );
      } else {
        await updateRoomAppearance(targetId, updates);
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                directRoomId: prev.directRoomId || targetId,
                directRoomTheme:
                  updates.theme !== undefined ? (updates.theme || undefined) : prev.directRoomTheme,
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
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update chat theme');
      return false;
    } finally {
      setSavingTheme(false);
    }
  };

  const handleSwitchDmAudience = async (next: 'me' | 'shared') => {
    if (next === themeAudience || !profile || savingTheme) return;
    triggerHaptic('selection');
    setError('');

    const canCustomizeDm = Boolean(directRoomId || isFriend);
    if (!canCustomizeDm) {
      setThemeAudience(next);
      return;
    }

    if (next === 'shared') {
      if (!hasSharedDmTheme && hasPersonalDmTheme) {
        setSavingTheme(true);
        try {
          const targetId = directRoomId || (isFriend ? await ensureDirectRoomId(profile.id) : null);
          if (!targetId) return;
          await updateRoomSharedTheme(targetId, {
            theme: dmPersonalTheme || '',
            accentColor: dmPersonalAccent || '',
            wallpaper: dmPersonalWallpaper || '',
          });
          setProfile((prev) =>
            prev
              ? {
                  ...prev,
                  directRoomId: prev.directRoomId || targetId,
                  directRoomSharedTheme: dmPersonalTheme || undefined,
                  directRoomSharedAccentColor: dmPersonalAccent || undefined,
                  directRoomSharedWallpaper: dmPersonalWallpaper || undefined,
                  directRoomTheme: undefined,
                  directRoomAccentColor: undefined,
                  directRoomWallpaper: undefined,
                }
              : prev
          );
          setThemeAudience('shared');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not share theme');
        } finally {
          setSavingTheme(false);
        }
        return;
      }
      setThemeAudience('shared');
      return;
    }

    if (hasSharedDmTheme) {
      setSavingTheme(true);
      try {
        const targetId = directRoomId || (isFriend ? await ensureDirectRoomId(profile.id) : null);
        if (!targetId) return;
        await updateRoomSharedTheme(targetId, {
          theme: '',
          accentColor: '',
          wallpaper: '',
          preserveCallerPrefs: true,
        });
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                directRoomId: prev.directRoomId || targetId,
                directRoomTheme: dmSharedTheme || prev.directRoomTheme,
                directRoomAccentColor: dmSharedAccent || prev.directRoomAccentColor,
                directRoomWallpaper: dmSharedWallpaper || prev.directRoomWallpaper,
                directRoomSharedTheme: undefined,
                directRoomSharedAccentColor: undefined,
                directRoomSharedWallpaper: undefined,
              }
            : prev
        );
        setThemeAudience('me');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not update theme visibility');
      } finally {
        setSavingTheme(false);
      }
      return;
    }

    setThemeAudience('me');
  };

  const dmThemeSummary = useMemo(() => {
    const parts: string[] = [];
    if (hasSharedDmTheme && !hasPersonalDmTheme) {
      parts.push('Shared');
    }
    if (effectiveSummaryTheme) {
      parts.push(
        effectiveSummaryTheme === 'amoled'
          ? 'AMOLED'
          : effectiveSummaryTheme.charAt(0).toUpperCase() + effectiveSummaryTheme.slice(1)
      );
    }
    if (effectiveSummaryMedia?.kind === 'video') parts.push('Video');
    else if (effectiveSummaryMedia?.kind === 'image') parts.push('Photo');
    else if (effectiveSummaryWallpaper && effectiveSummaryWallpaper !== 'none') parts.push('Pattern');
    if (effectiveSummaryAccent) parts.push('Custom accent');
    return parts.length > 0 ? parts.join(' · ') : 'Global default';
  }, [
    hasSharedDmTheme,
    hasPersonalDmTheme,
    effectiveSummaryTheme,
    effectiveSummaryMedia,
    effectiveSummaryWallpaper,
    effectiveSummaryAccent,
  ]);

  return (
    <>
      <div
        className="fixed inset-0 z-[230] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
        onClick={onClose}
      >
        <section
          role="dialog"
          aria-modal="true"
          aria-label="User profile"
          onClick={(event) => event.stopPropagation()}
          className={`w-full sm:max-w-[440px] max-h-[90dvh] flex flex-col ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} shadow-2xl overflow-hidden animate-slide-up`}
        >
          {/* Sticky top bar */}
          <div className={`flex items-center justify-between px-4 py-2.5 border-b ${t.border} ${t.surface} shrink-0`}>
            <span className={`text-xs font-semibold ${t.muted}`}>
              {isSelf ? 'My Profile' : 'Profile'}
            </span>
            <div className="flex items-center gap-1 -mr-1">
              {isSelf && onOpenSettings && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onOpenSettings();
                  }}
                  className="min-h-[40px] px-3 rounded-xl text-xs font-semibold text-[var(--cheza-accent,#007BFF)] hover:bg-[var(--cheza-accent-soft)] inline-flex items-center gap-1.5 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close profile"
                className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center ${t.muted} hover:bg-black/5 dark:hover:bg-white/5`}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto">
            {loading && !profile ? (
              <div className="py-16 flex justify-center">
                <Loader2 className={`w-6 h-6 animate-spin ${t.muted}`} />
              </div>
            ) : error && !profile ? (
              <p className="py-12 px-6 text-center text-sm text-rose-500">{error}</p>
            ) : profile ? (
              <div>
                {/* Hero Header with subtle accent wash */}
                <div className="relative px-6 pt-6 pb-5 text-center overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 top-0 h-28 pointer-events-none"
                    style={{
                      background:
                        'linear-gradient(180deg, var(--cheza-accent-soft, rgba(0,123,255,0.12)) 0%, transparent 100%)',
                    }}
                  />
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setAvatarZoomed(true)}
                      aria-label="View profile photo full screen"
                      className="relative inline-block mx-auto group focus:outline-none"
                    >
                      <img
                        src={displayAvatar}
                        width={92}
                        height={92}
                        alt={profile.name}
                        className="w-[92px] h-[92px] rounded-full object-cover border-4 border-white/90 dark:border-slate-800 shadow-lg bg-slate-200 transition-transform group-hover:scale-[1.03]"
                      />
                      {!isSelf && (
                        <span
                          title={liveIsOnline ? 'Online' : formatLastSeen(liveLastSeen)}
                          className={`absolute bottom-1 right-1 w-4 h-4 rounded-full ring-2 ${
                            t.isDark ? 'ring-[#0F172A]' : 'ring-white'
                          } ${liveIsOnline ? 'bg-emerald-500' : 'bg-slate-400'}`}
                        />
                      )}
                    </button>

                    <h2 className={`mt-3 text-xl font-bold tracking-tight ${t.text} inline-flex items-center justify-center gap-1.5 flex-wrap`}>
                      <span>{profile.name}</span>
                      {profile.isVerified && <VerifiedBadge size="md" />}
                    </h2>
                    <div className="mt-1 flex justify-center">
                      <VerifiedBusinessBadge userId={profile.id} />
                    </div>

                    {profile.username ? (
                      <button
                        type="button"
                        onClick={handleCopyUsername}
                        className="mt-0.5 inline-flex items-center gap-1.5 min-h-[32px] px-2 rounded-lg text-sm font-semibold text-[var(--cheza-accent,#007BFF)] hover:bg-[var(--cheza-accent-soft)] transition-colors"
                        title="Copy username"
                      >
                        <span>@{profile.username}</span>
                        {copiedUsername ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3 opacity-60" />
                        )}
                      </button>
                    ) : isSelf && profile.isAnonymous ? (
                      <p className="mt-0.5 text-xs font-medium text-amber-500">Guest account</p>
                    ) : null}

                    {/* Unboxed inline metadata row */}
                    <p className={`mt-1 text-xs tabular-nums ${t.muted} flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5`}>
                      {!isSelf ? (
                        <span className={liveIsOnline ? 'text-emerald-500 font-medium' : undefined}>
                          {liveIsOnline ? 'Online' : formatLastSeen(liveLastSeen)}
                        </span>
                      ) : (
                        <span className="text-emerald-500 font-medium">Active now</span>
                      )}
                      {profile.location && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3" />
                            {profile.location}
                          </span>
                        </>
                      )}
                      {memberSinceLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Joined {memberSinceLabel}</span>
                        </>
                      )}
                    </p>

                    {profile.vibe && (
                      <p className={`mt-2 text-xs font-medium ${t.text} opacity-85`}>
                        {profile.vibe}
                      </p>
                    )}

                    {isBlockedByMe && (
                      <p className="mt-3 text-xs font-medium text-rose-500">
                        You blocked this user. Unblock to message or call.
                      </p>
                    )}
                    {!isBlockedByMe && hasBlockedMe && (
                      <p className={`mt-3 text-xs ${t.muted}`}>
                        Messaging and calls are unavailable with this user.
                      </p>
                    )}

                    {/* Owner Quick Actions */}
                    {isSelf && (onOpenSettings || (onOpenWallet && !profile.isAnonymous)) && (
                      <div className="mt-4 flex items-center justify-center gap-2">
                        {onOpenSettings && (
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('light');
                              onOpenSettings();
                            }}
                            className="flex-1 min-h-[44px] px-4 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-all"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit Profile</span>
                          </button>
                        )}
                        {onOpenWallet && !profile.isAnonymous && (
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('light');
                              onOpenWallet();
                            }}
                            className={`flex-1 min-h-[44px] px-4 rounded-xl border ${t.border} ${t.surface} hover:bg-black/5 dark:hover:bg-white/5 ${t.text} text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors tabular-nums`}
                          >
                            <Wallet className="w-3.5 h-3.5 text-emerald-500" />
                            <span>KES {(wallet?.balanceKes ?? 0).toLocaleString()}</span>
                          </button>
                        )}
                      </div>
                    )}

                    {/* Contact Quick Action Strip */}
                    {!isSelf && (
                      <div className="mt-4 grid grid-cols-4 gap-2">
                        <button
                          type="button"
                          disabled={working || isBlockedByMe || hasBlockedMe}
                          onClick={handleOpenMessage}
                          className={`min-h-[54px] rounded-2xl border ${t.border} ${t.surface} hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-45 flex flex-col items-center justify-center gap-1 transition-colors`}
                        >
                          <MessageCircle className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                          <span className={`text-[11px] font-medium ${t.text}`}>Message</span>
                        </button>

                        <button
                          type="button"
                          disabled={working || isBlockedByMe || hasBlockedMe}
                          onClick={() => handleStartVoiceOrVideo('audio')}
                          className={`min-h-[54px] rounded-2xl border ${t.border} ${t.surface} hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-45 flex flex-col items-center justify-center gap-1 transition-colors`}
                        >
                          <Phone className="w-4 h-4 text-emerald-500" />
                          <span className={`text-[11px] font-medium ${t.text}`}>Audio</span>
                        </button>

                        <button
                          type="button"
                          disabled={working || isBlockedByMe || hasBlockedMe}
                          onClick={() => handleStartVoiceOrVideo('video')}
                          className={`min-h-[54px] rounded-2xl border ${t.border} ${t.surface} hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-45 flex flex-col items-center justify-center gap-1 transition-colors`}
                        >
                          <Video className="w-4 h-4 text-violet-500" />
                          <span className={`text-[11px] font-medium ${t.text}`}>Video</span>
                        </button>

                        {directRoomId ? (
                          <button
                            type="button"
                            onClick={() => {
                              void toggleMuteRoom(directRoomId);
                            }}
                            className={`min-h-[54px] rounded-2xl border ${t.border} ${t.surface} hover:bg-black/5 dark:hover:bg-white/5 flex flex-col items-center justify-center gap-1 transition-colors`}
                          >
                            {directRoomMuted ? (
                              <BellOff className="w-4 h-4 text-amber-500" />
                            ) : (
                              <Bell className={`w-4 h-4 ${t.text}`} />
                            )}
                            <span className={`text-[11px] font-medium ${t.text}`}>
                              {directRoomMuted ? 'Unmute' : 'Mute'}
                            </span>
                          </button>
                        ) : onJumpToSearch ? (
                          <button
                            type="button"
                            onClick={onJumpToSearch}
                            className={`min-h-[54px] rounded-2xl border ${t.border} ${t.surface} hover:bg-black/5 dark:hover:bg-white/5 flex flex-col items-center justify-center gap-1 transition-colors`}
                          >
                            <Search className={`w-4 h-4 ${t.text}`} />
                            <span className={`text-[11px] font-medium ${t.text}`}>Search</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setShowAddGroupPanel((v) => !v)}
                            className={`min-h-[54px] rounded-2xl border ${t.border} ${t.surface} hover:bg-black/5 dark:hover:bg-white/5 flex flex-col items-center justify-center gap-1 transition-colors`}
                          >
                            <Users className={`w-4 h-4 ${t.text}`} />
                            <span className={`text-[11px] font-medium ${t.text}`}>Group</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Segmented Tabs for Contact Profile */}
                {!isSelf && (
                  <div className={`sticky top-0 z-10 flex border-y ${t.border} ${t.card} px-2`}>
                    {(
                      [
                        { id: 'info', label: 'Info' },
                        { id: 'media', label: 'Media', count: mediaItems.length },
                        { id: 'files', label: 'Files', count: fileItems.length },
                        { id: 'links', label: 'Links', count: linkItems.length },
                        { id: 'groups', label: 'Groups', count: mutualGroups.length },
                      ] as Array<{ id: ProfileTab; label: string; count?: number }>
                    ).map((tab) => {
                      const active = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setActiveTab(tab.id)}
                          className={`flex-1 min-h-[44px] px-1.5 text-xs font-semibold border-b-2 transition-colors flex items-center justify-center gap-1 ${
                            active
                              ? 'border-[var(--cheza-accent,#007BFF)] text-[var(--cheza-accent,#007BFF)]'
                              : `border-transparent ${t.muted} hover:${t.text}`
                          }`}
                        >
                          <span>{tab.label}</span>
                          {typeof tab.count === 'number' && tab.count > 0 && (
                            <span className="text-[10px] opacity-75 tabular-nums">{tab.count}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* OWNER PROFILE SECTIONS (Organized: Public -> Private Account -> Security Keys) */}
                {isSelf && (
                  <div className="px-5 pb-6 space-y-5 border-t border-black/5 dark:border-white/5 pt-5">
                    {/* Section 1: Public Profile */}
                    <section className="space-y-2">
                      <div className="flex items-center justify-between px-1">
                        <h3 className={`text-[11px] font-bold uppercase tracking-wider ${t.muted}`}>
                          Public Profile
                        </h3>
                        <span className={`text-[11px] ${t.muted} inline-flex items-center gap-1`}>
                          <Globe className="w-3 h-3" />
                          <span>Visible to others</span>
                        </span>
                      </div>
                      <div className={`rounded-2xl border ${t.border} ${t.surface} divide-y ${t.border} overflow-hidden`}>
                        <div className="px-4 py-3 space-y-1">
                          <p className={`text-[11px] font-medium ${t.muted}`}>Bio</p>
                          <p className={`text-sm leading-relaxed ${profile.bio ? t.text : t.muted}`}>
                            {profile.bio || 'No bio added yet.'}
                          </p>
                        </div>
                        <div className="px-4 py-3 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Sparkles className={`w-4 h-4 shrink-0 text-[var(--cheza-accent,#007BFF)]`} />
                            <span className={`text-xs font-medium ${t.muted}`}>Vibe</span>
                          </div>
                          <span className={`text-xs font-semibold truncate ${profile.vibe ? t.text : t.muted}`}>
                            {profile.vibe || 'Not set'}
                          </span>
                        </div>
                        <div className="px-4 py-3 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <MapPin className={`w-4 h-4 shrink-0 ${t.muted}`} />
                            <span className={`text-xs font-medium ${t.muted}`}>Location</span>
                          </div>
                          <span className={`text-xs font-semibold truncate ${profile.location ? t.text : t.muted}`}>
                            {profile.location || 'Not set'}
                          </span>
                        </div>
                        {memberSinceLabel && (
                          <div className="px-4 py-3 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Calendar className={`w-4 h-4 shrink-0 ${t.muted}`} />
                              <span className={`text-xs font-medium ${t.muted}`}>Member since</span>
                            </div>
                            <span className={`text-xs font-semibold tabular-nums ${t.text}`}>
                              {memberSinceLabel}
                            </span>
                          </div>
                        )}
                      </div>
                    </section>

                    {/* Section 2: Private Account Details (Owner-Only) */}
                    <section className="space-y-2">
                      <div className="flex items-center justify-between px-1">
                        <h3 className={`text-[11px] font-bold uppercase tracking-wider ${t.muted}`}>
                          Private Account Info
                        </h3>
                        <span className="text-[11px] font-medium text-emerald-500 inline-flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          <span>Only visible to you</span>
                        </span>
                      </div>
                      <div className={`rounded-2xl border ${t.border} ${t.surface} divide-y ${t.border} overflow-hidden`}>
                        <div className="px-4 py-3 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Mail className={`w-4 h-4 shrink-0 ${t.muted}`} />
                            <span className={`text-xs font-medium ${t.muted}`}>Email</span>
                          </div>
                          <span className={`text-xs font-semibold truncate ${ownerEmail ? t.text : t.muted}`}>
                            {ownerEmail || 'Not linked'}
                          </span>
                        </div>
                        <div className="px-4 py-3 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Phone className={`w-4 h-4 shrink-0 ${t.muted}`} />
                            <span className={`text-xs font-medium ${t.muted}`}>Phone</span>
                          </div>
                          <span className={`text-xs font-semibold tabular-nums truncate ${ownerPhone ? t.text : t.muted}`}>
                            {ownerPhone || 'Not added'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyAccountId}
                          className="w-full min-h-[44px] px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                        >
                          <span className={`text-xs font-medium ${t.muted}`}>Account ID</span>
                          <span className={`inline-flex items-center gap-1.5 text-xs font-mono ${t.text}`}>
                            <span>{copiedAccountId ? 'Copied' : profile.id.slice(0, 12)}</span>
                            {copiedAccountId ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3 h-3 opacity-60" />
                            )}
                          </span>
                        </button>
                      </div>
                    </section>

                    {/* Section 3: Security Keys (Owner-Only) */}
                    <section className="space-y-2">
                      <div className="flex items-center justify-between px-1">
                        <h3 className={`text-[11px] font-bold uppercase tracking-wider ${t.muted}`}>
                          Security Keys
                        </h3>
                        <span className="text-[11px] font-medium text-emerald-500 inline-flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3" />
                          <span>Only visible to you</span>
                        </span>
                      </div>
                      <div className={`rounded-2xl border ${t.border} ${t.surface} p-4 space-y-3`}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-xl bg-emerald-500/12 text-emerald-500 flex items-center justify-center shrink-0">
                              <KeyRound className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className={`text-xs font-bold ${t.text}`}>End-to-End Identity Key</p>
                              <p className={`text-[11px] leading-relaxed ${t.muted}`}>
                                Your private device fingerprint is hidden from other users&apos; profile views.
                              </p>
                            </div>
                          </div>
                        </div>

                        {ownerKeyFingerprint ? (
                          <div className={`p-3 rounded-xl border ${t.border} ${t.card} flex items-center justify-between gap-2`}>
                            <span className={`font-mono text-xs font-semibold tracking-wider ${t.text} truncate`}>
                              {formatFingerprintShort(ownerKeyFingerprint)}
                            </span>
                            <button
                              type="button"
                              onClick={handleCopyOwnerKey}
                              aria-label="Copy security key fingerprint"
                              className={`min-h-[32px] px-2.5 rounded-lg border ${t.border} ${t.surface} text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 ${t.text} hover:border-[var(--cheza-accent,#007BFF)]`}
                            >
                              {copiedKey ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-500" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                        ) : (
                          <p className={`text-xs ${t.muted}`}>
                            {e2eeSupported
                              ? 'Security key has not been synced on this device yet.'
                              : 'Encryption keys require a modern browser context.'}
                          </p>
                        )}

                        <div className={`pt-2 border-t ${t.border} flex items-center justify-between gap-3 text-xs`}>
                          <span className={t.muted}>Cloud key backup</span>
                          <span
                            className={`font-semibold ${
                              e2eeHasBackupToRestore || e2eeKeyMismatch
                                ? 'text-amber-500'
                                : profile.hasE2eeBackup
                                  ? 'text-emerald-500'
                                  : t.muted
                            }`}
                          >
                            {e2eeHasBackupToRestore
                              ? 'Restore available'
                              : e2eeKeyMismatch
                                ? 'Sync needed'
                                : profile.hasE2eeBackup
                                  ? 'Saved'
                                  : 'Not backed up'}
                          </span>
                        </div>

                        {profile.e2eeKeyUpdatedAt ? (
                          <div className="flex items-center justify-between gap-3 text-xs">
                            <span className={t.muted}>Last key update</span>
                            <span className={`font-medium tabular-nums ${t.text}`}>
                              {new Date(profile.e2eeKeyUpdatedAt).toLocaleDateString()}
                            </span>
                          </div>
                        ) : null}

                        {onOpenSettings && (
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('light');
                              onOpenSettings();
                            }}
                            className={`w-full min-h-[40px] rounded-xl border ${t.border} ${t.card} hover:border-[var(--cheza-accent,#007BFF)] ${t.text} text-xs font-semibold flex items-center justify-center gap-2 transition-colors`}
                          >
                            <Lock className="w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)]" />
                            <span>Manage Key Backup &amp; Security</span>
                          </button>
                        )}
                      </div>
                    </section>
                  </div>
                )}

                {/* TAB: INFO (Non-owner cleanly organized sections) */}
                {!isSelf && activeTab === 'info' && (
                  <div className="p-5 space-y-5">
                    {/* Section 1: About & Privacy */}
                    {(profile.bio || directRoomId) && (
                      <section className="space-y-2">
                        <h3 className={`px-1 text-[11px] font-bold uppercase tracking-wider ${t.muted}`}>
                          About
                        </h3>
                        <div className={`rounded-2xl border ${t.border} ${t.surface} divide-y ${t.border} overflow-hidden`}>
                          {profile.bio && (
                            <p className={`px-4 py-3 text-sm leading-relaxed ${t.text}`}>
                              {profile.bio}
                            </p>
                          )}
                          {directRoomId && (
                            <div className="px-4 py-2.5 flex items-center gap-2.5">
                              <Lock className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                              <span className={`text-xs ${t.muted}`}>
                                Direct messages are encrypted and auto-expire after 48h.
                              </span>
                            </div>
                          )}
                        </div>
                      </section>
                    )}

                    {/* Section 2: Friend Connection & Close Friends */}
                    <section className="space-y-2">
                      <h3 className={`px-1 text-[11px] font-bold uppercase tracking-wider ${t.muted}`}>
                        Connection
                      </h3>
                      <div className="space-y-2.5">
                        {isFriend ? (
                          confirmRemove ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={working}
                                onClick={() => setConfirmRemove(false)}
                                className={`flex-1 min-h-[44px] rounded-xl border ${t.border} ${t.surface} ${t.text} font-semibold text-xs whitespace-nowrap`}
                              >
                                Keep friend
                              </button>
                              <button
                                type="button"
                                disabled={working}
                                onClick={handleRemoveFriend}
                                className="flex-1 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
                              >
                                {working && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                <span>Remove friend</span>
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <div className={`flex-1 min-h-[44px] rounded-xl border ${t.border} ${t.surface} ${t.text} font-semibold text-sm flex items-center justify-center gap-2`}>
                                <UserRoundCheck className="w-4 h-4 text-emerald-500" />
                                <span>Friends</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => setConfirmRemove(true)}
                                className={`min-h-[44px] px-3.5 rounded-xl border ${t.border} ${t.surface} text-rose-500 hover:bg-rose-500/10 font-semibold text-xs whitespace-nowrap transition-colors`}
                              >
                                Remove
                              </button>
                            </div>
                          )
                        ) : hasOutgoingRequest ? (
                          <div className="flex items-center gap-2">
                            <div className={`flex-1 min-h-[44px] rounded-xl border ${t.border} ${t.surface} ${t.muted} font-semibold text-sm flex items-center justify-center`}>
                              <span>Request sent</span>
                            </div>
                            <button
                              type="button"
                              disabled={working}
                              onClick={handleCancelOutgoing}
                              className={`min-h-[44px] px-3.5 rounded-xl border ${t.border} ${t.surface} text-rose-500 hover:bg-rose-500/10 font-semibold text-xs whitespace-nowrap transition-colors disabled:opacity-60`}
                            >
                              {working ? 'Cancelling...' : 'Cancel'}
                            </button>
                          </div>
                        ) : hasIncomingRequest ? (
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={working}
                              onClick={() => handleRespond('accept')}
                              className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center transition-colors whitespace-nowrap"
                            >
                              {working ? 'Saving...' : 'Accept'}
                            </button>
                            <button
                              type="button"
                              disabled={working}
                              onClick={() => handleRespond('decline')}
                              className={`min-h-[44px] rounded-xl border ${t.border} ${t.surface} text-rose-500 hover:bg-rose-500/10 disabled:opacity-60 font-semibold text-sm flex items-center justify-center transition-colors whitespace-nowrap`}
                            >
                              Reject
                            </button>
                          </div>
                        ) : canSendRequest && !isBlockedByMe && !hasBlockedMe ? (
                          <button
                            type="button"
                            onClick={handleSendRequest}
                            disabled={working}
                            className="w-full min-h-[46px] rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                          >
                            {working ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <UserPlus className="w-4 h-4" />
                            )}
                            <span>Add friend</span>
                          </button>
                        ) : null}

                        {/* Close Friend toggle */}
                        {isFriend && !currentUser?.isAnonymous && (
                          <button
                            type="button"
                            disabled={togglingCloseFriend}
                            onClick={handleToggleCloseFriend}
                            className={`w-full min-h-[46px] px-3.5 rounded-xl border ${t.border} ${t.surface} hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-between transition-colors`}
                          >
                            <div className="flex items-center gap-3">
                              <Star
                                className={`w-4 h-4 ${
                                  isCloseFriend ? 'text-emerald-500 fill-emerald-500' : t.muted
                                }`}
                              />
                              <div className="text-left">
                                <p className={`text-sm font-medium ${t.text}`}>Close Friend</p>
                                <p className={`text-[11px] ${t.muted}`}>
                                  {isCloseFriend ? 'Sees your Close Friends Moments' : 'Add to your Close Friends list'}
                                </p>
                              </div>
                            </div>
                            {togglingCloseFriend ? (
                              <Loader2 className={`w-4 h-4 animate-spin ${t.muted}`} />
                            ) : (
                              <span
                                className={`text-xs font-semibold ${
                                  isCloseFriend ? 'text-emerald-500' : 'text-[var(--cheza-accent,#007BFF)]'
                                }`}
                              >
                                {isCloseFriend ? 'Added' : 'Add'}
                              </span>
                            )}
                          </button>
                        )}
                      </div>
                    </section>

                    {/* Section 3: Conversation Controls & Group Actions */}
                    <section className="space-y-2">
                      <h3 className={`px-1 text-[11px] font-bold uppercase tracking-wider ${t.muted}`}>
                        Chat &amp; Preferences
                      </h3>
                      <div className={`rounded-2xl border ${t.border} ${t.surface} divide-y ${t.border} overflow-hidden`}>
                        {/* Per-Person Custom Theme & Appearance */}
                        <div>
                          <button
                            type="button"
                            onClick={() => setShowThemePanel((v) => !v)}
                            className="w-full min-h-[48px] px-3.5 py-2 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <Palette
                                className="w-4 h-4 shrink-0"
                                style={{
                                  color: effectiveSummaryAccent
                                    ? resolveAccentHex(
                                        effectiveSummaryAccent,
                                        effectiveSummaryTheme || theme
                                      )
                                    : 'var(--cheza-accent, #007BFF)',
                                }}
                              />
                              <div className="text-left min-w-0">
                                <p className={`text-sm font-medium ${t.text}`}>
                                  Chat theme &amp; look
                                </p>
                                <p className={`text-[11px] truncate ${t.muted}`}>
                                  {dmThemeSummary}
                                </p>
                              </div>
                            </div>
                            <ChevronDown
                              className={`w-4 h-4 ${t.muted} shrink-0 transition-transform ${
                                showThemePanel ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {showThemePanel && (
                            <div className={`px-3.5 pb-4 pt-3 border-t ${t.border} space-y-3.5`}>
                              <div className="flex items-center justify-between gap-2">
                                <span className={`text-[11px] font-medium ${t.muted}`}>
                                  {themeAudience === 'shared'
                                    ? `Visible to both you and ${firstName}`
                                    : `Private for your DM with ${firstName}`}
                                </span>
                                {dmHasCustomLook && (
                                  <button
                                    type="button"
                                    disabled={savingTheme}
                                    onClick={() => {
                                      triggerHaptic('light');
                                      void applyPersonThemeUpdates({
                                        theme: '',
                                        accentColor: '',
                                        wallpaper: '',
                                      });
                                    }}
                                    className={`text-[11px] font-semibold ${t.muted} hover:underline disabled:opacity-50`}
                                  >
                                    {themeAudience === 'shared'
                                      ? 'Clear shared theme'
                                      : 'Reset to default'}
                                  </button>
                                )}
                              </div>

                              {(directRoomId || isFriend) && (
                                <div className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl ${t.card} border ${t.border}`}>
                                  <button
                                    type="button"
                                    disabled={savingTheme}
                                    onClick={() => void handleSwitchDmAudience('me')}
                                    className={`min-h-[36px] px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 ${
                                      themeAudience === 'me'
                                        ? 'bg-[var(--cheza-accent,#007BFF)] text-white shadow-sm'
                                        : t.muted
                                    }`}
                                  >
                                    <Lock className="w-3 h-3 shrink-0" />
                                    <span className="truncate">Only for me</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingTheme}
                                    onClick={() => void handleSwitchDmAudience('shared')}
                                    className={`min-h-[36px] px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 ${
                                      themeAudience === 'shared'
                                        ? 'bg-[var(--cheza-accent,#007BFF)] text-white shadow-sm'
                                        : t.muted
                                    }`}
                                  >
                                    <Globe className="w-3 h-3 shrink-0" />
                                    <span className="truncate">Both of us</span>
                                  </button>
                                </div>
                              )}

                              {!directRoomId && !isFriend && (
                                <p className={`text-[11px] ${t.muted}`}>
                                  Add {firstName} as a friend to customize or share a DM chat theme, or choose All chats when setting a photo/video backdrop.
                                </p>
                              )}

                              <div>
                                <p className={`text-[11px] font-medium mb-1.5 ${t.muted}`}>
                                  Color theme
                                </p>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <button
                                    type="button"
                                    disabled={savingTheme || (!directRoomId && !isFriend)}
                                    onClick={() => {
                                      triggerHaptic('selection');
                                      void applyPersonThemeUpdates({ theme: '' });
                                    }}
                                    className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-semibold border disabled:opacity-50 ${
                                      !dmTheme ? `${t.card} ${t.text}` : `${t.border} ${t.muted}`
                                    }`}
                                    style={
                                      !dmTheme
                                        ? { borderColor: 'var(--cheza-accent, #007BFF)' }
                                        : undefined
                                    }
                                  >
                                    Default
                                  </button>
                                  {(Object.keys(THEMES) as ThemeType[]).map((mode) => {
                                    const selected = dmTheme === mode;
                                    return (
                                      <button
                                        key={mode}
                                        type="button"
                                        disabled={savingTheme || (!directRoomId && !isFriend)}
                                        onClick={() => {
                                          triggerHaptic('selection');
                                          void applyPersonThemeUpdates({ theme: mode });
                                        }}
                                        className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-semibold border disabled:opacity-50 ${
                                          mode === 'amoled' ? 'uppercase' : 'capitalize'
                                        } ${selected ? `${t.card} ${t.text}` : `${t.border} ${t.muted}`}`}
                                        style={
                                          selected
                                            ? { borderColor: 'var(--cheza-accent, #007BFF)' }
                                            : undefined
                                        }
                                      >
                                        {mode === 'amoled' ? 'AMOLED' : mode}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <div>
                                <p className={`text-[11px] font-medium mb-1.5 ${t.muted}`}>
                                  Bubble &amp; accent color
                                </p>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <button
                                    type="button"
                                    disabled={savingTheme || (!directRoomId && !isFriend)}
                                    onClick={() => {
                                      triggerHaptic('selection');
                                      void applyPersonThemeUpdates({ accentColor: '' });
                                    }}
                                    className={`h-8 px-2.5 rounded-xl text-[11px] font-semibold border disabled:opacity-50 ${
                                      !dmAccent ? `${t.card} ${t.text}` : `${t.border} ${t.muted}`
                                    }`}
                                    style={
                                      !dmAccent
                                        ? { borderColor: 'var(--cheza-accent, #007BFF)' }
                                        : undefined
                                    }
                                  >
                                    Default
                                  </button>
                                  {ACCENT_THEMES.map((acc) => {
                                    const selected = dmAccent === acc.id;
                                    return (
                                      <button
                                        key={acc.id}
                                        type="button"
                                        disabled={savingTheme || (!directRoomId && !isFriend)}
                                        onClick={() => {
                                          triggerHaptic('selection');
                                          void applyPersonThemeUpdates({ accentColor: acc.id });
                                        }}
                                        aria-label={`Set ${acc.label} accent for ${firstName}`}
                                        className={`w-8 h-8 rounded-full flex items-center justify-center border-2 transition-transform active:scale-95 disabled:opacity-50 ${
                                          selected
                                            ? 'scale-105 border-white shadow'
                                            : 'border-transparent opacity-85 hover:opacity-100'
                                        }`}
                                        style={{ backgroundColor: acc.hex }}
                                      >
                                        {selected && <Check className="w-3.5 h-3.5 text-white" />}
                                      </button>
                                    );
                                  })}
                                  <label
                                    title="Pick any custom bubble color"
                                    className={`w-8 h-8 rounded-full border-2 flex items-center justify-center cursor-pointer overflow-hidden transition-transform active:scale-95 ${
                                      dmAccent.startsWith('#')
                                        ? 'scale-105 border-white shadow'
                                        : `${t.border}`
                                    } ${!directRoomId && !isFriend ? 'opacity-50 pointer-events-none' : ''}`}
                                    style={{
                                      background: dmAccent.startsWith('#')
                                        ? dmAccent
                                        : 'conic-gradient(#ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ef4444)',
                                    }}
                                  >
                                    <input
                                      type="color"
                                      aria-label="Custom accent color"
                                      disabled={savingTheme || (!directRoomId && !isFriend)}
                                      value={
                                        dmAccent.startsWith('#')
                                          ? dmAccent
                                          : resolveAccentHex(dmAccent, dmTheme || theme)
                                      }
                                      onChange={(e) => {
                                        void applyPersonThemeUpdates({ accentColor: e.target.value });
                                      }}
                                      className="sr-only"
                                    />
                                    {dmAccent.startsWith('#') && (
                                      <Check className="w-3.5 h-3.5 text-white drop-shadow" />
                                    )}
                                  </label>
                                </div>
                              </div>

                              <div>
                                <p className={`text-[11px] font-medium mb-1.5 ${t.muted}`}>
                                  Chat wallpaper
                                </p>
                                <div className="grid grid-cols-6 gap-1.5">
                                  {CHAT_BGS.map((bg) => {
                                    const roomVal = bg.url || 'none';
                                    const selected = dmWallpaper === roomVal;
                                    return (
                                      <button
                                        key={bg.id}
                                        type="button"
                                        disabled={savingTheme || (!directRoomId && !isFriend)}
                                        onClick={() => {
                                          triggerHaptic('selection');
                                          void applyPersonThemeUpdates({ wallpaper: roomVal });
                                        }}
                                        title={bg.label}
                                        className={`h-9 rounded-xl border-2 relative overflow-hidden transition-all disabled:opacity-50 ${
                                          selected ? '' : `${t.border} opacity-80 hover:opacity-100`
                                        }`}
                                        style={{
                                          background: bg.previewStyle,
                                          borderColor: selected ? 'var(--cheza-accent, #007BFF)' : undefined,
                                        }}
                                      >
                                        <span className="sr-only">{bg.label}</span>
                                      </button>
                                    );
                                  })}
                                </div>

                                <div className={`mt-2.5 p-2.5 rounded-xl border ${t.border} ${t.card} flex items-center justify-between gap-2.5 flex-wrap`}>
                                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    {dmActiveMedia ? (
                                      <div className="w-12 h-9 rounded-lg overflow-hidden bg-black shrink-0 border border-white/10">
                                        {dmActiveMedia.kind === 'video' ? (
                                          <video
                                            key={dmActiveMedia.url}
                                            src={dmActiveMedia.url}
                                            autoPlay
                                            loop
                                            muted
                                            playsInline
                                            className="w-full h-full object-cover"
                                          />
                                        ) : (
                                          <img
                                            key={dmActiveMedia.url}
                                            src={dmActiveMedia.url}
                                            alt="Chat backdrop"
                                            className="w-full h-full object-cover"
                                          />
                                        )}
                                      </div>
                                    ) : (
                                      <div
                                        className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0"
                                        style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                                      >
                                        <Film className="w-4 h-4" />
                                      </div>
                                    )}
                                    <div className="min-w-0">
                                      <p className={`text-[11px] font-bold truncate ${t.text}`}>
                                        {dmOwnMedia
                                          ? dmOwnMedia.kind === 'video'
                                            ? themeAudience === 'shared'
                                              ? `Shared video with ${firstName}`
                                              : `Video for ${firstName}`
                                            : themeAudience === 'shared'
                                              ? `Shared photo with ${firstName}`
                                              : `Photo for ${firstName}`
                                          : dmActiveMedia
                                            ? dmActiveMedia.kind === 'video'
                                              ? dmSharedWallpaper && extractChatBgMedia(dmSharedWallpaper)
                                                ? 'Shared video active'
                                                : 'Global video active'
                                              : dmSharedWallpaper && extractChatBgMedia(dmSharedWallpaper)
                                                ? 'Shared photo active'
                                                : 'Global photo active'
                                            : 'Photo or Video theme'}
                                      </p>
                                      <p className={`text-[10px] truncate ${t.muted}`}>
                                        {dmOwnMedia
                                          ? themeAudience === 'shared'
                                            ? `Seen by you and ${firstName}`
                                            : 'Custom media backdrop'
                                          : dmActiveMedia
                                            ? dmSharedWallpaper && extractChatBgMedia(dmSharedWallpaper)
                                              ? `Shared by ${firstName} or you`
                                              : 'Inherited from all-chats theme'
                                            : 'Set a picture or looping clip'}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      disabled={savingTheme}
                                      onClick={() => {
                                        triggerHaptic('selection');
                                        setShowMediaThemeModal(true);
                                      }}
                                      className="min-h-[36px] px-3 rounded-lg text-[11px] font-semibold text-white flex items-center gap-1 disabled:opacity-50"
                                      style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                                    >
                                      <Film className="w-3 h-3" />
                                      <span>{dmOwnMedia ? 'Change' : 'Set Media'}</span>
                                    </button>
                                    {dmOwnMedia && (
                                      <button
                                        type="button"
                                        disabled={savingTheme}
                                        onClick={() => {
                                          triggerHaptic('light');
                                          void applyPersonThemeUpdates({ wallpaper: '' });
                                        }}
                                        className={`min-h-[36px] px-2.5 rounded-lg border ${t.border} ${t.surface} text-rose-500 text-[11px] font-semibold disabled:opacity-50`}
                                      >
                                        Clear
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>

                        {directRoomId && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                void togglePinRoom(directRoomId);
                              }}
                              className="w-full min-h-[48px] px-3.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                            >
                              <div className="flex items-center gap-3">
                                {directRoomPinned ? (
                                  <PinOff className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                                ) : (
                                  <Pin className={`w-4 h-4 ${t.muted}`} />
                                )}
                                <span className={`text-sm font-medium ${t.text}`}>
                                  {directRoomPinned ? 'Unpin conversation' : 'Pin conversation'}
                                </span>
                              </div>
                              <ChevronRight className={`w-4 h-4 ${t.muted}`} />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                void toggleMuteRoom(directRoomId);
                              }}
                              className="w-full min-h-[48px] px-3.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                            >
                              <div className="flex items-center gap-3">
                                {directRoomMuted ? (
                                  <BellOff className="w-4 h-4 text-amber-500" />
                                ) : (
                                  <Bell className={`w-4 h-4 ${t.muted}`} />
                                )}
                                <span className={`text-sm font-medium ${t.text}`}>
                                  {directRoomMuted ? 'Unmute notifications' : 'Mute notifications'}
                                </span>
                              </div>
                              <span className={`text-xs ${directRoomMuted ? 'text-amber-500 font-semibold' : t.muted}`}>
                                {directRoomMuted ? 'Muted' : 'On'}
                              </span>
                            </button>
                          </>
                        )}

                        {onJumpToSearch && isViewingInActiveRoom && (
                          <button
                            type="button"
                            onClick={onJumpToSearch}
                            className="w-full min-h-[48px] px-3.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <Search className={`w-4 h-4 ${t.muted}`} />
                              <span className={`text-sm font-medium ${t.text}`}>Search in conversation</span>
                            </div>
                            <ChevronRight className={`w-4 h-4 ${t.muted}`} />
                          </button>
                        )}

                        {onOpenStarred && isViewingInActiveRoom && (
                          <button
                            type="button"
                            onClick={onOpenStarred}
                            className="w-full min-h-[48px] px-3.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <Star className="w-4 h-4 text-amber-500" />
                              <span className={`text-sm font-medium ${t.text}`}>Starred messages</span>
                            </div>
                            <span className={`text-xs tabular-nums ${t.muted}`}>
                              {roomStarredCount > 0 ? roomStarredCount : ''}
                            </span>
                          </button>
                        )}

                        {!isSelf &&
                          !profile.isAnonymous &&
                          Boolean(profile.username) &&
                          Boolean(currentUser && !currentUser.isAnonymous) &&
                          !isBlockedByMe &&
                          !hasBlockedMe && (
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic('light');
                                setShowTipModal(true);
                              }}
                              className="w-full min-h-[48px] px-3.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                            >
                              <div className="flex items-center gap-3">
                                <Coins className="w-4 h-4 text-emerald-500" />
                                <span className={`text-sm font-medium ${t.text}`}>
                                  Send tip to {firstName}
                                </span>
                              </div>
                              <span className={`text-xs font-semibold ${t.muted}`}>KES · Paystack</span>
                            </button>
                          )}

                        {/* Add to a Group */}
                        <div>
                          <button
                            type="button"
                            onClick={() => setShowAddGroupPanel((v) => !v)}
                            className="w-full min-h-[48px] px-3.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <FolderPlus className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                              <span className={`text-sm font-medium ${t.text}`}>Add {firstName} to a group</span>
                            </div>
                            <ChevronDown
                              className={`w-4 h-4 ${t.muted} transition-transform ${
                                showAddGroupPanel ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {showAddGroupPanel && (
                            <div className={`px-3.5 pb-3.5 pt-2 border-t ${t.border} space-y-3`}>
                              {eligibleGroups.length > 0 && (
                                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                                  {eligibleGroups.map((g) => {
                                    const isMember = g.alreadyMember || Boolean(addedGroupIds[g.id]);
                                    return (
                                      <div
                                        key={g.id}
                                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl ${t.card} border ${t.border}`}
                                      >
                                        <div className="min-w-0">
                                          <p className={`text-xs font-semibold truncate ${t.text}`}>{g.name}</p>
                                          <p className={`text-[11px] ${t.muted} tabular-nums`}>
                                            {g.memberCount} {g.memberCount === 1 ? 'member' : 'members'}
                                          </p>
                                        </div>
                                        {isMember ? (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              void joinRoom(g.id);
                                              onClose();
                                            }}
                                            className={`min-h-[34px] px-3 rounded-lg border ${t.border} text-xs font-semibold text-emerald-500 shrink-0`}
                                          >
                                            Open
                                          </button>
                                        ) : (
                                          <button
                                            type="button"
                                            disabled={addingGroupId === g.id || isBlockedByMe || hasBlockedMe}
                                            onClick={() => handleAddToGroup(g.id)}
                                            className="min-h-[34px] px-3 rounded-lg bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold disabled:opacity-50 shrink-0 inline-flex items-center gap-1"
                                          >
                                            {addingGroupId === g.id ? (
                                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            ) : (
                                              <Plus className="w-3.5 h-3.5" />
                                            )}
                                            <span>Add</span>
                                          </button>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              <form onSubmit={handleCreateGroupWithUser} className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={newGroupName}
                                  onChange={(e) => setNewGroupName(e.target.value)}
                                  placeholder={`New group with ${firstName}...`}
                                  maxLength={48}
                                  disabled={isBlockedByMe || hasBlockedMe}
                                  className={`flex-1 min-h-[40px] px-3 rounded-xl border ${t.border} ${t.card} ${t.text} text-xs focus:outline-none focus:ring-2 focus:ring-[var(--cheza-accent,#007BFF)]`}
                                />
                                <button
                                  type="submit"
                                  disabled={!newGroupName.trim() || creatingGroup || isBlockedByMe || hasBlockedMe}
                                  className="min-h-[40px] px-3 rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold disabled:opacity-50 shrink-0"
                                >
                                  {creatingGroup ? 'Creating...' : 'Create'}
                                </button>
                              </form>
                            </div>
                          )}
                        </div>
                      </div>
                    </section>

                    {/* Section 4: Danger Zone: Clear Chat, Block / Unblock, Report */}
                    <section className="space-y-2">
                      <h3 className={`px-1 text-[11px] font-bold uppercase tracking-wider ${t.muted}`}>
                        Safety &amp; Moderation
                      </h3>
                      <div className={`rounded-2xl border ${t.border} ${t.surface} divide-y ${t.border} overflow-hidden`}>
                        {clearTargetRoomId && (
                          <div>
                            {confirmClearChat ? (
                              <div className="p-3 flex items-center justify-between gap-2">
                                <span className={`text-xs font-medium ${t.text}`}>
                                  Clear chat messages for you?
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={working}
                                    onClick={() => setConfirmClearChat(false)}
                                    className={`min-h-[36px] px-3 rounded-lg border ${t.border} ${t.card} ${t.text} text-xs font-semibold`}
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={working}
                                    onClick={handleClearChat}
                                    className="min-h-[36px] px-3 rounded-lg bg-rose-600 text-white text-xs font-semibold disabled:opacity-60"
                                  >
                                    Clear
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmClearChat(true)}
                                className="w-full min-h-[48px] px-3.5 flex items-center gap-3 text-left text-rose-500 hover:bg-rose-500/10 transition-colors"
                              >
                                <Trash2 className="w-4 h-4 shrink-0" />
                                <span className="text-sm font-medium">Clear chat</span>
                              </button>
                            )}
                          </div>
                        )}

                        <div>
                          {isBlockedByMe ? (
                            <button
                              type="button"
                              disabled={working}
                              onClick={handleBlockToggle}
                              className="w-full min-h-[48px] px-3.5 flex items-center gap-3 text-left text-emerald-500 hover:bg-emerald-500/10 transition-colors"
                            >
                              <ShieldCheck className="w-4 h-4 shrink-0" />
                              <span className="text-sm font-medium">Unblock {firstName}</span>
                            </button>
                          ) : confirmBlock ? (
                            <div className="p-3 space-y-2">
                              <p className={`text-xs ${t.muted}`}>
                                Blocked contacts can&apos;t call you, add you to groups, or send you messages.
                              </p>
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={working}
                                  onClick={() => setConfirmBlock(false)}
                                  className={`min-h-[36px] px-3 rounded-lg border ${t.border} ${t.card} ${t.text} text-xs font-semibold`}
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={working}
                                  onClick={handleBlockToggle}
                                  className="min-h-[36px] px-3.5 rounded-lg bg-rose-600 text-white text-xs font-semibold disabled:opacity-60"
                                >
                                  Block user
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmBlock(true)}
                              className="w-full min-h-[48px] px-3.5 flex items-center gap-3 text-left text-rose-500 hover:bg-rose-500/10 transition-colors"
                            >
                              <Ban className="w-4 h-4 shrink-0" />
                              <span className="text-sm font-medium">Block {firstName}</span>
                            </button>
                          )}
                        </div>

                        <div>
                          <button
                            type="button"
                            onClick={() => setShowReportPanel((v) => !v)}
                            className="w-full min-h-[48px] px-3.5 flex items-center justify-between text-left text-rose-500 hover:bg-rose-500/10 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <Flag className="w-4 h-4 shrink-0" />
                              <span className="text-sm font-medium">Report {firstName}</span>
                            </div>
                            <ChevronDown
                              className={`w-4 h-4 transition-transform ${showReportPanel ? 'rotate-180' : ''}`}
                            />
                          </button>

                          {showReportPanel && (
                            <form onSubmit={handleSubmitReport} className={`p-3.5 border-t ${t.border} space-y-3`}>
                              <div className="flex flex-wrap gap-1.5">
                                {REPORT_REASONS.map((r) => (
                                  <button
                                    key={r}
                                    type="button"
                                    onClick={() => setReportReason(r)}
                                    className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium border transition-colors ${
                                      reportReason === r
                                        ? 'border-rose-500 bg-rose-500/15 text-rose-500'
                                        : `${t.border} ${t.card} ${t.muted}`
                                    }`}
                                  >
                                    {r}
                                  </button>
                                ))}
                              </div>
                              <textarea
                                value={reportDetails}
                                onChange={(e) => setReportDetails(e.target.value)}
                                rows={2}
                                maxLength={400}
                                placeholder="Optional details..."
                                className={`w-full px-3 py-2 rounded-xl border ${t.border} ${t.card} ${t.text} text-xs resize-none focus:outline-none focus:ring-2 focus:ring-rose-500`}
                              />
                              <label className={`flex items-center gap-2 text-xs ${t.text} cursor-pointer`}>
                                <input
                                  type="checkbox"
                                  checked={reportAlsoBlock}
                                  onChange={(e) => setReportAlsoBlock(e.target.checked)}
                                  className="rounded"
                                />
                                <span>Also block {firstName}</span>
                              </label>
                              {clearTargetRoomId && (
                                <label className={`flex items-center gap-2 text-xs ${t.text} cursor-pointer`}>
                                  <input
                                    type="checkbox"
                                    checked={reportAlsoClear}
                                    onChange={(e) => setReportAlsoClear(e.target.checked)}
                                    className="rounded"
                                  />
                                  <span>Also clear chat history</span>
                                </label>
                              )}
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setShowReportPanel(false)}
                                  className={`min-h-[38px] px-3 rounded-lg border ${t.border} ${t.card} ${t.text} text-xs font-semibold`}
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  disabled={submittingReport}
                                  className="min-h-[38px] px-3.5 rounded-lg bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                                >
                                  <ShieldAlert className="w-3.5 h-3.5" />
                                  <span>{submittingReport ? 'Sending...' : 'Submit report'}</span>
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      </div>
                    </section>

                    {error && (
                      <p role="alert" className="text-xs text-center text-rose-500">
                        {error}
                      </p>
                    )}
                  </div>
                )}

                {/* TAB: MEDIA */}
                {!isSelf && activeTab === 'media' && (
                  <div className="p-4">
                    {!isViewingInActiveRoom ? (
                      <div className="py-10 text-center space-y-3">
                        <ImageIcon className={`w-8 h-8 mx-auto ${t.muted} opacity-50`} />
                        <p className={`text-xs ${t.muted}`}>
                          Open the conversation to browse shared photos and videos.
                        </p>
                        <button
                          type="button"
                          onClick={handleOpenMessage}
                          disabled={isBlockedByMe || hasBlockedMe}
                          className="min-h-[40px] px-4 rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold disabled:opacity-50"
                        >
                          Open Chat
                        </button>
                      </div>
                    ) : mediaItems.length === 0 ? (
                      <div className="py-12 text-center">
                        <ImageIcon className={`w-8 h-8 mx-auto ${t.muted} opacity-40`} />
                        <p className={`mt-2 text-xs ${t.muted}`}>No shared photos or videos yet.</p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-1.5">
                        {mediaItems.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setPreviewMedia({ url: item.url, kind: item.kind, name: item.name })}
                            className="relative aspect-square rounded-xl overflow-hidden bg-black/20 group focus:outline-none"
                          >
                            {item.kind === 'video' ? (
                              <>
                                <video
                                  src={item.url}
                                  muted
                                  playsInline
                                  preload="metadata"
                                  className="w-full h-full object-cover"
                                />
                                <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                                  <Film className="w-5 h-5 text-white drop-shadow" />
                                </span>
                              </>
                            ) : (
                              <img
                                src={item.url}
                                alt={item.name || 'Shared media'}
                                loading="lazy"
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                              />
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB: FILES */}
                {!isSelf && activeTab === 'files' && (
                  <div className="p-4">
                    {!isViewingInActiveRoom ? (
                      <div className="py-10 text-center space-y-3">
                        <FileText className={`w-8 h-8 mx-auto ${t.muted} opacity-50`} />
                        <p className={`text-xs ${t.muted}`}>
                          Open the conversation to view shared documents and voice notes.
                        </p>
                      </div>
                    ) : fileItems.length === 0 ? (
                      <div className="py-12 text-center">
                        <FileText className={`w-8 h-8 mx-auto ${t.muted} opacity-40`} />
                        <p className={`mt-2 text-xs ${t.muted}`}>No shared files or voice notes yet.</p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {fileItems.map((f) => (
                          <a
                            key={f.id}
                            href={f.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            download={f.name}
                            className={`flex items-center justify-between gap-3 p-3 rounded-2xl border ${t.border} ${t.surface} hover:bg-black/5 dark:hover:bg-white/5 transition-colors`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className={`w-10 h-10 rounded-xl ${t.card} border ${t.border} flex items-center justify-center shrink-0`}>
                                {f.isAudio ? (
                                  <Mic className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                                ) : (
                                  <FileText className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className={`text-xs font-semibold truncate ${t.text}`}>{f.name}</p>
                                <p className={`text-[11px] ${t.muted} tabular-nums`}>
                                  {f.durationSec
                                    ? `${Math.round(f.durationSec)}s · `
                                    : f.size
                                      ? `${formatBytes(f.size)} · `
                                      : ''}
                                  {new Date(f.timestamp).toLocaleDateString()}
                                </p>
                              </div>
                            </div>
                            <Download className={`w-4 h-4 ${t.muted} shrink-0`} />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB: LINKS */}
                {!isSelf && activeTab === 'links' && (
                  <div className="p-4">
                    {!isViewingInActiveRoom ? (
                      <div className="py-10 text-center space-y-3">
                        <Link2 className={`w-8 h-8 mx-auto ${t.muted} opacity-50`} />
                        <p className={`text-xs ${t.muted}`}>
                          Open the conversation to browse shared links.
                        </p>
                      </div>
                    ) : linkItems.length === 0 ? (
                      <div className="py-12 text-center">
                        <Link2 className={`w-8 h-8 mx-auto ${t.muted} opacity-40`} />
                        <p className={`mt-2 text-xs ${t.muted}`}>No shared links yet.</p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {linkItems.map((link) => (
                          <a
                            key={link.id}
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`flex items-center justify-between gap-3 p-3 rounded-2xl border ${t.border} ${t.surface} hover:bg-black/5 dark:hover:bg-white/5 transition-colors`}
                          >
                            <div className="min-w-0">
                              <p className={`text-xs font-semibold truncate ${t.text}`}>
                                {link.title || link.domain}
                              </p>
                              <p className="text-[11px] text-[var(--cheza-accent,#007BFF)] truncate">
                                {link.url}
                              </p>
                            </div>
                            <ExternalLink className={`w-4 h-4 ${t.muted} shrink-0`} />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB: MUTUAL GROUPS */}
                {!isSelf && activeTab === 'groups' && (
                  <div className="p-4 space-y-2">
                    {mutualGroups.length === 0 ? (
                      <div className="py-12 text-center space-y-3">
                        <Users className={`w-8 h-8 mx-auto ${t.muted} opacity-40`} />
                        <p className={`text-xs ${t.muted}`}>
                          No groups in common with {firstName} yet.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('info');
                            setShowAddGroupPanel(true);
                          }}
                          className="min-h-[40px] px-4 rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold"
                        >
                          Add to a group
                        </button>
                      </div>
                    ) : (
                      mutualGroups.map((group) => (
                        <button
                          key={group.id}
                          type="button"
                          onClick={() => {
                            void joinRoom(group.id);
                            onClose();
                          }}
                          className={`w-full min-h-[56px] px-3.5 py-2.5 rounded-2xl border ${t.border} ${t.surface} hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-between gap-3 text-left transition-colors`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={`w-10 h-10 rounded-full ${t.card} border ${t.border} flex items-center justify-center shrink-0`}>
                              <Users className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                            </div>
                            <div className="min-w-0">
                              <p className={`text-sm font-semibold truncate ${t.text}`}>{group.name}</p>
                              <p className={`text-[11px] ${t.muted} tabular-nums`}>
                                {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}
                                {group.isBroadcast ? ' · Live' : ''}
                              </p>
                            </div>
                          </div>
                          <ChevronRight className={`w-4 h-4 ${t.muted} shrink-0`} />
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="py-10 text-center text-sm text-rose-500">
                {error || 'Profile unavailable'}
              </p>
            )}
          </div>
        </section>
      </div>

      {/* Avatar Fullscreen Zoom Lightbox */}
      {avatarZoomed && profile && (
        <div
          className="fixed inset-0 z-[260] bg-black/95 flex flex-col items-center justify-center p-4"
          onClick={() => setAvatarZoomed(false)}
        >
          <button
            type="button"
            onClick={() => setAvatarZoomed(false)}
            aria-label="Close photo"
            className="absolute top-4 right-4 min-w-[44px] min-h-[44px] rounded-full bg-white/10 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={displayAvatar}
            alt={profile.name}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[75dvh] rounded-3xl object-contain shadow-2xl"
          />
          <p className="mt-4 text-base font-bold text-white">{profile.name}</p>
          {profile.username && (
            <p className="text-sm text-white/70">@{profile.username}</p>
          )}
        </div>
      )}

      {/* Shared Media Lightbox */}
      {previewMedia && (
        <div
          className="fixed inset-0 z-[260] bg-black/95 flex flex-col items-center justify-center p-4"
          onClick={() => setPreviewMedia(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewMedia(null)}
            aria-label="Close media preview"
            className="absolute top-4 right-4 min-w-[44px] min-h-[44px] rounded-full bg-white/10 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          {previewMedia.kind === 'video' ? (
            <video
              src={previewMedia.url}
              controls
              autoPlay
              playsInline
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[82dvh] rounded-2xl"
            />
          ) : (
            <img
              src={previewMedia.url}
              alt={previewMedia.name || 'Shared media'}
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[82dvh] rounded-2xl object-contain"
            />
          )}
        </div>
      )}
      {profile && (
        <VideoThemePickerModal
          isOpen={showMediaThemeModal}
          onClose={() => setShowMediaThemeModal(false)}
          onSelect={async (themeValue, scope) => {
            if (themeAudience === 'shared') {
              await applyPersonThemeUpdates({ wallpaper: themeValue }, 'shared');
            } else if (scope === 'all') {
              await setChatBg(themeValue);
              if (dmPersonalWallpaper) {
                await applyPersonThemeUpdates({ wallpaper: '' }, 'me');
              }
            } else {
              await applyPersonThemeUpdates({ wallpaper: themeValue }, 'me');
            }
          }}
          authToken={authToken}
          theme={dmTheme || theme}
          accentHex={
            dmAccent ? resolveAccentHex(dmAccent, dmTheme || theme) : undefined
          }
          title={
            themeAudience === 'shared'
              ? `Shared theme with ${firstName}`
              : `Theme for ${firstName}`
          }
          allowScopeChoice={themeAudience === 'me' && Boolean(directRoomId || isFriend)}
          defaultScope={directRoomId || isFriend ? 'chat' : 'all'}
          scopeChatLabel={firstName}
          activeWallpaper={dmWallpaper || dmSharedWallpaper || chatBg}
        />
      )}
      {profile && showTipModal && (
        <TipModal
          target={{
            id: profile.id,
            name: profile.name,
            username: profile.username,
            avatarUrl: profile.avatarUrl,
          }}
          roomId={directRoomId || undefined}
          theme={theme}
          onInitializeTip={initializeTip}
          onClose={() => setShowTipModal(false)}
        />
      )}
    </>
  );
};
