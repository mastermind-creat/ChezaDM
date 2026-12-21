import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Bell,
  BellOff,
  Clock,
  Coins,
  Fingerprint,
  Hash,
  KeyRound,
  Landmark,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Menu,
  MessageCircle,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Pin,
  PinOff,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  Settings as SettingsIcon,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  UserPlus,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../context/NotificationContext';
import { Room, RoomType } from '../types';
import { THEMES } from '../constants';
import { AuthScreen } from './AuthScreen';
import { LoadingScreen } from './LoadingScreen';
import { Settings } from './Settings';
import { NotificationCenter } from './NotificationCenter';
import { PWAInstallButton } from './PWAInstallButton';
import { AvatarWithRings, getExpiryStatus } from './AvatarWithRings';
import { ChatListRow } from './ChatListRow';
import { ChatPeekOverlay } from './ChatPeekOverlay';
import { TipModal, TipTarget } from './TipModal';
import { WalletModal } from './WalletModal';
import { MomentsBar } from './MomentsBar';
import { ChatProfileModal } from './ChatProfileModal';
import { VerifiedBadge } from './VerifiedBadge';
import { TrustCenterModal } from './TrustCenterModal';
import { getDefaultAvatarUrl, resolveAvatarUrl } from '../utils/avatar';
import { formatLastSeen } from '../utils/presence';
import { triggerHaptic } from '../utils/haptics';
import { useAppUpdate } from '../utils/appUpdater';
import { useBackHandler } from '../utils/backNavigation';

const getDefaultAvatar = (seed: string) => getDefaultAvatarUrl(seed);

function formatConversationTimestamp(timestamp?: number): string {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86_400_000);

  if (diffDays === 0) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  if (diffDays === 1) {
    return 'Yesterday';
  }
  if (diffDays > 1 && diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export const Home: React.FC = () => {
  const {
    currentUser,
    isRestoringSession,
    currentRoom,
    recentRooms,
    friends,
    incomingFriendRequests,
    outgoingFriendRequests,
    communityUsers,
    communityTotalCount,
    communityHasMore,
    communityLoading,
    fetchCommunityUsers,
    broadcastRooms,
    pendingPermissionRoom,
    clearPendingPermission,
    refreshRooms,
    refreshFriends,
    callLogs,
    unseenMissedCalls,
    refreshCalls,
    markCallsSeen,
    startDirectCall,
    unreadByRoom,
    starredMessages,
    refreshStarredMessages,
    toggleStarMessage,
    draftsByRoom,
    typingByRoom,
    createRoom,
    joinRoom,
    prefetchRoom,
    joiningRoomCode,
    sendFriendRequest,
    respondToFriendRequest,
    cancelFriendRequest,
    removeFriend,
    openFriendChat,
    requestJoinRoom,
    togglePinRoom,
    toggleMuteRoom,
    extendRoomExpiry,
    markRoomAsReadById,
    markRoomAsUnreadById,
    endRoomSession,
    dropOutRoom,
    fetchPeekMessages,
    quickReplyToRoom,
    initializeTip,
    wallet,
    refreshWallet,
    requestedHomeTab,
    requestHomeTab,
    isConnecting,
    connectionError,
    theme,
    e2eeNeedsUnlock,
    e2eeHasPasskey,
    e2eeHasPasskeyVault,
    e2eeHasSyncedKey,
    unlockE2eeWithPasskey,
  } = useApp();
  const { unreadCount, prefs, toggleQuietHours, notify } = useNotifications();
  const { updateAvailable, isChecking, isUpdating, checkForUpdates, applyUpdate } = useAppUpdate();

  const [joinId, setJoinId] = useState('');
  const [activeTab, setActiveTab] = useState<'main' | 'calls' | 'broadcasts' | 'join' | 'friends'>(() => {
    if (typeof window !== 'undefined') {
      const tab = new URLSearchParams(window.location.search).get('tab');
      if (tab === 'calls') return 'calls';
    }
    return 'main';
  });
  const [callFilter, setCallFilter] = useState<'all' | 'missed'>('all');
  const [callBusyId, setCallBusyId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [chatFilter, setChatFilter] = useState<'all' | 'unread' | 'groups' | 'live' | 'expiring'>('all');
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 1023px)').matches : true
  );
  const [peekRoom, setPeekRoom] = useState<Room | null>(null);
  const [expiryRoom, setExpiryRoom] = useState<Room | null>(null);
  const [confirmActionRoom, setConfirmActionRoom] = useState<Room | null>(null);
  const [tipTarget, setTipTarget] = useState<(TipTarget & { roomId?: string }) | null>(null);
  const [roomActionBusy, setRoomActionBusy] = useState(false);

  const [showMobileDrawer, setShowMobileDrawer] = useState(false);
  const [isRailCollapsed, setIsRailCollapsed] = useState(false);

  // In the desktop split view the rail sits beside a 300-350px list column, so the expanded
  // 224px rail left the chat pane under 500px wide at 1024-1279px. Collapse it once when the
  // viewport is that narrow; it can still be expanded from the list header.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1280px)');
    const collapseIfNarrow = () => {
      if (!mq.matches) setIsRailCollapsed(true);
    };
    collapseIfNarrow();
    mq.addEventListener('change', collapseIfNarrow);
    return () => mq.removeEventListener('change', collapseIfNarrow);
  }, []);
  const [showQuickActionsSheet, setShowQuickActionsSheet] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createRoomType, setCreateRoomType] = useState<RoomType>(RoomType.PRIVATE);

  const [showSettings, setShowSettings] = useState(false);
  const [e2eeUnlockBusy, setE2eeUnlockBusy] = useState(false);
  const [e2eeUnlockDismissed, setE2eeUnlockDismissed] = useState(false);
  const [showWallet, setShowWallet] = useState(false);
  const [trustFlags, setTrustFlags] = useState({
    scam_shield_enabled: false,
    scam_alerts_enabled: false,
    verification_enabled: false,
    chamas_enabled: false,
  });
  const [trustModalOpen, setTrustModalOpen] = useState(false);
  const [trustModalTab, setTrustModalTab] = useState<'shield' | 'alerts' | 'verify' | 'chamas'>('shield');
  const [showNotifications, setShowNotifications] = useState(false);
  const [showStarredSheet, setShowStarredSheet] = useState(false);
  const [friendsSubTab, setFriendsSubTab] = useState<'all' | 'friends'>('all');
  const [peopleSearchQuery, setPeopleSearchQuery] = useState('');
  const [peopleOnlineOnly, setPeopleOnlineOnly] = useState(false);
  const [confirmRemoveFriendId, setConfirmRemoveFriendId] = useState<string | null>(null);
  const [friendUsernameInput, setFriendUsernameInput] = useState('');
  const [friendError, setFriendError] = useState<string | null>(null);
  const [friendBusyId, setFriendBusyId] = useState<string | null>(null);

  // Room creation modal state
  const [roomNameInput, setRoomNameInput] = useState('');
  const [broadcastOnCreate, setBroadcastOnCreate] = useState(false);
  const [approvalOnCreate, setApprovalOnCreate] = useState(true);
  const [memberApprovalOnCreate, setMemberApprovalOnCreate] = useState(false);
  const [broadcastNoteInput, setBroadcastNoteInput] = useState('');

  // Permission knock state
  const [knockRoomId, setKnockRoomId] = useState<string | null>(null);
  const [knockMessage, setKnockMessage] = useState('');
  const [sendingRequestId, setSendingRequestId] = useState<string | null>(null);
  const [refreshingLive, setRefreshingLive] = useState(false);

  const [selectedHomeProfileId, setSelectedHomeProfileId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  useBackHandler(Boolean(selectedHomeProfileId), () => setSelectedHomeProfileId(null));

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (activeTab === 'calls' && unseenMissedCalls > 0) {
      markCallsSeen();
    }
  }, [activeTab, unseenMissedCalls, markCallsSeen]);

  useEffect(() => {
    if (activeTab !== 'friends' || !currentUser || currentUser.isAnonymous || friendsSubTab !== 'all') {
      return;
    }
    const timer = window.setTimeout(() => {
      fetchCommunityUsers({ query: peopleSearchQuery, offset: 0 }).catch((err: any) => {
        setFriendError(err?.message || 'Could not load ChezaDM members.');
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [activeTab, friendsSubTab, peopleSearchQuery, currentUser?.id, currentUser?.isAnonymous, fetchCommunityUsers]);

  useEffect(() => {
    if (!requestedHomeTab) return;
    setActiveTab(requestedHomeTab);
    if (requestedHomeTab === 'friends') setFriendsSubTab('all');
    requestHomeTab(null);
  }, [requestedHomeTab, requestHomeTab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (tipTarget) setTipTarget(null);
      else if (trustModalOpen) setTrustModalOpen(false);
      else if (showWallet) setShowWallet(false);
      else if (showStarredSheet) setShowStarredSheet(false);
      else if (confirmActionRoom) setConfirmActionRoom(null);
      else if (expiryRoom) setExpiryRoom(null);
      else if (peekRoom) setPeekRoom(null);
      else if (showCreateModal) setShowCreateModal(false);
      else if (showQuickActionsSheet) setShowQuickActionsSheet(false);
      else if (showMobileDrawer) setShowMobileDrawer(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    tipTarget,
    trustModalOpen,
    showWallet,
    showStarredSheet,
    confirmActionRoom,
    expiryRoom,
    peekRoom,
    showCreateModal,
    showQuickActionsSheet,
    showMobileDrawer,
  ]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/trust/flags', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.flags) {
          setTrustFlags({
            scam_shield_enabled: Boolean(d.flags.scam_shield_enabled),
            scam_alerts_enabled: Boolean(d.flags.scam_alerts_enabled),
            verification_enabled: Boolean(d.flags.verification_enabled),
            chamas_enabled: Boolean(d.flags.chamas_enabled),
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useBackHandler(trustModalOpen, () => setTrustModalOpen(false));
  useBackHandler(activeTab !== 'main' && !currentRoom, () => setActiveTab('main'));
  useBackHandler(showMobileDrawer, () => setShowMobileDrawer(false));
  useBackHandler(showQuickActionsSheet, () => setShowQuickActionsSheet(false));
  useBackHandler(showCreateModal, () => setShowCreateModal(false));
  useBackHandler(Boolean(peekRoom), () => setPeekRoom(null));
  useBackHandler(Boolean(expiryRoom), () => setExpiryRoom(null));
  useBackHandler(Boolean(confirmActionRoom), () => setConfirmActionRoom(null));
  useBackHandler(Boolean(tipTarget), () => setTipTarget(null));
  useBackHandler(showWallet, () => setShowWallet(false));
  useBackHandler(showStarredSheet, () => setShowStarredSheet(false));

  const pinnedRooms = useMemo(() => {
    return recentRooms
      .filter((r) => r.isPinned)
      .sort((a, b) => {
        const aOnline = a.isDirect ? (a.directParticipant?.isOnline ? 1 : 0) : (a.onlineCount || 0) > 0 ? 1 : 0;
        const bOnline = b.isDirect ? (b.directParticipant?.isOnline ? 1 : 0) : (b.onlineCount || 0) > 0 ? 1 : 0;
        if (bOnline !== aOnline) return bOnline - aOnline;
        return (b.lastMessage?.timestamp || b.createdAt) - (a.lastMessage?.timestamp || a.createdAt);
      });
  }, [recentRooms]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recentRooms
      .filter((room) => {
        if (chatFilter === 'unread') {
          const unread = unreadByRoom[room.id] ?? room.unreadCount ?? 0;
          if (unread <= 0) return false;
        } else if (chatFilter === 'groups') {
          if (room.isDirect || room.type !== RoomType.GROUP) return false;
        } else if (chatFilter === 'live') {
          if (!room.isBroadcast) return false;
        } else if (chatFilter === 'expiring') {
          const exp = getExpiryStatus(room.expiresAt, nowTick);
          if (exp.remainingMs > 12 * 60 * 60 * 1000) return false;
        }
        if (!q) return true;
        const nameMatch = room.name.toLowerCase().includes(q);
        const idMatch = room.id.toLowerCase().includes(q);
        const friendNameMatch = room.directParticipant?.name?.toLowerCase().includes(q);
        const friendUserMatch = room.directParticipant?.username?.toLowerCase().includes(q);
        const noteMatch = room.broadcastNote?.toLowerCase().includes(q);
        const lastMsgMatch = room.lastMessage?.content?.toLowerCase().includes(q);
        return Boolean(nameMatch || idMatch || friendNameMatch || friendUserMatch || noteMatch || lastMsgMatch);
      })
      .sort((a, b) => {
        const pinDiff = (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0);
        if (pinDiff !== 0) return pinDiff;
        const aTs = a.lastMessage?.timestamp || a.createdAt;
        const bTs = b.lastMessage?.timestamp || b.createdAt;
        return bTs - aTs;
      });
  }, [recentRooms, searchQuery, chatFilter, unreadByRoom, nowTick]);

  const unreadChatCount = useMemo(
    () =>
      recentRooms.reduce((sum, room) => {
        const count = unreadByRoom[room.id] ?? room.unreadCount ?? 0;
        return count > 0 ? sum + 1 : sum;
      }, 0),
    [recentRooms, unreadByRoom]
  );

  const expiringSoonCount = useMemo(
    () =>
      recentRooms.filter((room) => {
        if (room.isBroadcast) return false;
        const exp = getExpiryStatus(room.expiresAt, nowTick);
        return exp.remainingMs <= 12 * 60 * 60 * 1000;
      }).length,
    [recentRooms, nowTick]
  );

  const t = THEMES[theme];

  if (isRestoringSession && !currentUser) {
    return <LoadingScreen tone="dark" message="Restoring your profile..." />;
  }

  if (isConnecting && currentUser && !currentRoom) {
    return <LoadingScreen message="Creating room..." />;
  }

  if (!currentUser) {
    return <AuthScreen />;
  }

  const openCreateRoomModal = (opts: { type: RoomType; broadcast: boolean }) => {
    setCreateRoomType(opts.type);
    setBroadcastOnCreate(opts.broadcast);
    setApprovalOnCreate(opts.broadcast);
    setMemberApprovalOnCreate(false);
    setShowMobileDrawer(false);
    setShowQuickActionsSheet(false);
    setShowCreateModal(true);
  };

  const handleActionClick = (actionId: 'private' | 'group' | 'join' | 'broadcast') => {
    setShowMobileDrawer(false);
    setShowQuickActionsSheet(false);
    if (actionId === 'private') {
      openCreateRoomModal({ type: RoomType.PRIVATE, broadcast: false });
    } else if (actionId === 'group') {
      openCreateRoomModal({ type: RoomType.GROUP, broadcast: false });
    } else if (actionId === 'broadcast') {
      openCreateRoomModal({ type: RoomType.GROUP, broadcast: true });
    } else {
      setActiveTab('join');
    }
  };

  const handleSubmitCreateModal = (e: React.FormEvent) => {
    e.preventDefault();
    const allowApprovalSetting = createRoomType === RoomType.GROUP || broadcastOnCreate;
    const effectiveRequiresApproval = allowApprovalSetting ? approvalOnCreate : false;
    createRoom(createRoomType, {
      name: roomNameInput.trim() || undefined,
      isBroadcast: broadcastOnCreate,
      requiresApproval: effectiveRequiresApproval,
      allowMemberApproval:
        createRoomType === RoomType.GROUP && effectiveRequiresApproval
          ? memberApprovalOnCreate
          : false,
      broadcastNote: broadcastOnCreate ? broadcastNoteInput.trim() : '',
    });
    setShowCreateModal(false);
    setRoomNameInput('');
    setBroadcastNoteInput('');
    setMemberApprovalOnCreate(false);
  };

  const handleRefreshBroadcasts = async () => {
    setRefreshingLive(true);
    try {
      await refreshRooms();
    } finally {
      setRefreshingLive(false);
    }
  };

  const handleAskPermission = async (roomId: string, msg?: string) => {
    setSendingRequestId(roomId);
    try {
      await requestJoinRoom(roomId, msg);
      setKnockRoomId(null);
      setKnockMessage('');
    } catch {
      // handled by toast notification in context
    } finally {
      setSendingRequestId(null);
    }
  };

  const quickActions = [
    {
      id: 'private' as const,
      label: 'New Private Session',
      shortHint: 'Invite-only 1:1 or small room',
      icon: Lock,
      accent: 'bg-blue-500/15 text-[var(--cheza-accent,#007BFF)]',
    },
    {
      id: 'group' as const,
      label: 'Create Group',
      shortHint: 'Multi-member chat & permissions',
      icon: Users,
      accent: `bg-emerald-500/15 ${t.isDark ? 'text-emerald-400' : 'text-emerald-600'}`,
    },
    {
      id: 'join' as const,
      label: 'Join with Code',
      shortHint: 'Enter 6-character invite code',
      icon: Hash,
      accent: `bg-indigo-500/15 ${t.isDark ? 'text-indigo-400' : 'text-indigo-600'}`,
    },
    {
      id: 'broadcast' as const,
      label: 'Broadcast Room Live',
      shortHint: 'List in Live room directory',
      icon: Radio,
      accent: 'bg-rose-500/15 text-rose-500',
    },
    ...(trustFlags.chamas_enabled
      ? [
          {
            id: 'chama' as const,
            label: 'Chama Group',
            shortHint: 'Start or join a record-keeping Chama',
            icon: Landmark,
            accent: 'bg-emerald-500/15 text-emerald-400',
          },
        ]
      : []),
  ];

  const sidebarActions = [
    {
      id: 'all-chats' as const,
      label: 'All Conversations',
      icon: MessageCircle,
      accent: 'bg-blue-500/15 text-[var(--cheza-accent,#007BFF)]',
      active: activeTab === 'main' && chatFilter === 'all',
      badge: 0,
    },
    {
      id: 'unread-chats' as const,
      label: 'Unread Chats',
      icon: MessageSquare,
      accent: `bg-sky-500/15 ${t.isDark ? 'text-sky-400' : 'text-sky-600'}`,
      active: activeTab === 'main' && chatFilter === 'unread',
      badge: unreadChatCount,
    },
    {
      id: 'expiring-chats' as const,
      label: 'Expiring Soon',
      icon: Clock,
      accent: 'bg-amber-500/15 text-amber-500',
      active: activeTab === 'main' && chatFilter === 'expiring',
      badge: expiringSoonCount,
    },
    {
      id: 'live-directory' as const,
      label: 'Live Directory',
      icon: Radio,
      accent: 'bg-rose-500/15 text-rose-500',
      active: activeTab === 'broadcasts',
      badge: broadcastRooms.length,
    },
    {
      id: 'call-history' as const,
      label: 'Call History',
      icon: Phone,
      accent: `bg-emerald-500/15 ${t.isDark ? 'text-emerald-400' : 'text-emerald-600'}`,
      active: activeTab === 'calls',
      badge: unseenMissedCalls,
    },
    {
      id: 'friends-list' as const,
      label: 'People & Friends',
      icon: UserPlus,
      accent: `bg-indigo-500/15 ${t.isDark ? 'text-indigo-400' : 'text-indigo-600'}`,
      active: activeTab === 'friends',
      badge: incomingFriendRequests.length,
    },
    {
      id: 'starred-messages' as const,
      label: 'Starred Messages',
      icon: Star,
      accent: 'bg-amber-500/15 text-amber-500',
      active: showStarredSheet,
      badge: starredMessages.length,
    },
    {
      id: 'inbox-alerts' as const,
      label: 'Notifications Inbox',
      icon: Bell,
      accent: `bg-purple-500/15 ${t.isDark ? 'text-purple-400' : 'text-purple-600'}`,
      active: false,
      badge: unreadCount,
      valueLabel: '',
    },
    {
      id: 'wallet-balance' as const,
      label: 'My Wallet',
      icon: Wallet,
      accent: `bg-emerald-500/15 ${t.isDark ? 'text-emerald-400' : 'text-emerald-600'}`,
      active: showWallet,
      badge: 0,
      valueLabel:
        !currentUser.isAnonymous && wallet && wallet.balanceKes > 0
          ? `KES ${wallet.balanceKes.toLocaleString()}`
          : '',
    },
  ];

  const handleSidebarActionClick = (actionId: (typeof sidebarActions)[number]['id']) => {
    triggerHaptic('selection');
    setShowMobileDrawer(false);
    if (actionId === 'all-chats') {
      setActiveTab('main');
      setChatFilter('all');
    } else if (actionId === 'unread-chats') {
      setActiveTab('main');
      setChatFilter('unread');
    } else if (actionId === 'expiring-chats') {
      setActiveTab('main');
      setChatFilter('expiring');
    } else if (actionId === 'live-directory') {
      setActiveTab('broadcasts');
      refreshRooms();
    } else if (actionId === 'call-history') {
      setActiveTab('calls');
      refreshCalls();
      if (unseenMissedCalls > 0) markCallsSeen();
    } else if (actionId === 'friends-list') {
      setActiveTab('friends');
      setFriendError(null);
      refreshFriends().catch((err) => setFriendError(err?.message || 'Could not load friends.'));
    } else if (actionId === 'starred-messages') {
      setShowStarredSheet(true);
      refreshStarredMessages();
    } else if (actionId === 'inbox-alerts') {
      setShowNotifications(true);
    } else if (actionId === 'wallet-balance') {
      setShowWallet(true);
      if (!currentUser.isAnonymous) {
        refreshWallet().catch(() => {});
      }
    }
  };

  const neuMode = theme === 'amoled' ? 'amoled' : t.isDark ? 'dark' : 'light';
  const neuSidebar =
    neuMode === 'amoled'
      ? 'cheza-neu-sidebar-amoled'
      : neuMode === 'dark'
        ? 'cheza-neu-sidebar-dark'
        : 'cheza-neu-sidebar-light';
  const neuCard =
    neuMode === 'amoled'
      ? 'cheza-neu-card-amoled'
      : neuMode === 'dark'
        ? 'cheza-neu-card-dark'
        : 'cheza-neu-card-light';
  const neuAvatarWell =
    neuMode === 'amoled'
      ? 'cheza-neu-avatar-well-amoled'
      : neuMode === 'dark'
        ? 'cheza-neu-avatar-well-dark'
        : 'cheza-neu-avatar-well-light';
  const neuRow =
    neuMode === 'amoled'
      ? 'cheza-neu-row-amoled'
      : neuMode === 'dark'
        ? 'cheza-neu-row-dark'
        : 'cheza-neu-row-light';
  const neuRowActive =
    neuMode === 'amoled'
      ? 'cheza-neu-row-active-amoled'
      : neuMode === 'dark'
        ? 'cheza-neu-row-active-dark'
        : 'cheza-neu-row-active-light';
  const neuIcon =
    neuMode === 'amoled'
      ? 'cheza-neu-icon-amoled'
      : neuMode === 'dark'
        ? 'cheza-neu-icon-dark'
        : 'cheza-neu-icon-light';
  const neuGroove =
    neuMode === 'amoled'
      ? 'cheza-neu-groove-amoled'
      : neuMode === 'dark'
        ? 'cheza-neu-groove-dark'
        : 'cheza-neu-groove-light';
  const neuWell =
    neuMode === 'amoled'
      ? 'cheza-neu-well-amoled'
      : neuMode === 'dark'
        ? 'cheza-neu-well-dark'
        : 'cheza-neu-well-light';
  const neuChip =
    neuMode === 'amoled'
      ? 'cheza-neu-chip-amoled'
      : neuMode === 'dark'
        ? 'cheza-neu-chip-dark'
        : 'cheza-neu-chip-light';
  const neuSheet =
    neuMode === 'amoled'
      ? 'cheza-neu-sheet-amoled'
      : neuMode === 'dark'
        ? 'cheza-neu-sheet-dark'
        : 'cheza-neu-sheet-light';

  const renderSidebarContent = (collapsed: boolean, isMobileDrawer: boolean) => {

    return (
    <div className={`flex flex-col h-full ${neuSidebar}`}>
      {/* Top Row: Collapse Toggle (desktop) or Close (mobile) + 3D Profile Card */}
      <div className="p-3 shrink-0">
        <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between'} mb-3`}>
          {!collapsed && (
            <span className={`text-xs font-semibold ${t.muted} px-1`}>Account</span>
          )}
          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setShowMobileDrawer(false)}
              aria-label="Close sidebar"
              className={`cheza-neu-surface-btn min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl ${neuCard} ${t.text} focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cheza-accent,#007BFF)]`}
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsRailCollapsed((prev) => !prev)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={`cheza-neu-surface-btn min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl ${neuCard} ${t.text} focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cheza-accent,#007BFF)]`}
            >
              {collapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setShowMobileDrawer(false);
            setSelectedHomeProfileId(currentUser.id);
          }}
          title={
            collapsed
              ? `${currentUser.name}${currentUser.username ? ` (@${currentUser.username})` : ''}${currentUser.location ? ` · ${currentUser.location}` : ''}`
              : 'View your profile'
          }
          className={`cheza-neu-surface-btn w-full flex items-center ${
            collapsed ? 'justify-center p-1.5 rounded-full' : 'gap-3 p-2.5 rounded-2xl'
          } ${neuCard} text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cheza-accent,#007BFF)]`}
        >
          <span className={`p-[3px] rounded-full shrink-0 ${neuAvatarWell}`}>
            <img
              src={currentUser.avatarUrl || getDefaultAvatar(currentUser.name)}
              width={40}
              height={40}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full bg-slate-200 object-cover block"
              alt={currentUser.name}
            />
          </span>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1 min-w-0">
                <p className={`text-sm font-bold truncate ${t.text}`}>{currentUser.name}</p>
                {currentUser.isVerified && <VerifiedBadge size="xs" />}
              </div>
              <p className={`text-xs truncate ${t.muted}`}>
                {currentUser.username ? `@${currentUser.username}` : 'Guest session'}
              </p>
              {currentUser.location && (
                <p className={`text-[11px] truncate ${t.muted} flex items-center gap-1 mt-0.5`}>
                  <MapPin className="w-3 h-3 shrink-0" />
                  <span className="truncate">{currentUser.location}</span>
                </p>
              )}
            </div>
          )}
        </button>
      </div>

      <div className={`mx-3 shrink-0 ${neuGroove}`} aria-hidden="true" />

      {/* Workspace Navigation */}
      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-1.5">
        {!collapsed && (
          <p className={`px-2 pt-0.5 pb-1 text-[11px] font-semibold tracking-wide ${t.muted}`}>
            Workspace
          </p>
        )}
        {sidebarActions.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.id}
              type="button"
              onClick={() => handleSidebarActionClick(action.id)}
              title={action.label}
              aria-label={action.label}
              className={`cheza-neu-surface-btn w-full min-h-[46px] flex items-center ${
                collapsed ? 'justify-center px-0' : 'gap-3 px-2.5'
              } py-2 rounded-2xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cheza-accent,#007BFF)] ${
                action.active
                  ? `${neuRowActive} text-[var(--cheza-accent,#007BFF)]`
                  : `${neuRow} ${t.text}`
              }`}
            >
              <span
                className={`relative w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${neuIcon} ${action.accent}`}
              >
                <Icon className="w-4 h-4" />
                {collapsed && action.badge > 0 && (
                  <span
                    className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full text-white text-[9px] font-bold tabular-nums flex items-center justify-center"
                    style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                  >
                    {action.badge > 9 ? '9+' : action.badge}
                  </span>
                )}
              </span>
              {!collapsed && (
                <span className="flex-1 min-w-0 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate whitespace-nowrap">{action.label}</span>
                  {'valueLabel' in action && action.valueLabel ? (
                    <span className="text-[11px] font-bold text-emerald-500 tabular-nums shrink-0">
                      {action.valueLabel}
                    </span>
                  ) : action.badge > 0 ? (
                    <span
                      className="min-w-[20px] h-5 px-1.5 rounded-full text-white text-[10px] font-bold tabular-nums flex items-center justify-center shrink-0"
                      style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                    >
                      {action.badge > 99 ? '99+' : action.badge}
                    </span>
                  ) : null}
                </span>
              )}
            </button>
          );
        })}
        {(trustFlags.scam_shield_enabled ||
          trustFlags.scam_alerts_enabled ||
          trustFlags.verification_enabled ||
          trustFlags.chamas_enabled) && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setShowMobileDrawer(false);
              const firstTab = trustFlags.scam_shield_enabled
                ? 'shield'
                : trustFlags.scam_alerts_enabled
                  ? 'alerts'
                  : trustFlags.verification_enabled
                    ? 'verify'
                    : 'chamas';
              setTrustModalTab(firstTab);
              setTrustModalOpen(true);
            }}
            title="Safety & Trust"
            aria-label="Safety & Trust"
            className={`cheza-neu-surface-btn w-full min-h-[46px] flex items-center ${
              collapsed ? 'justify-center px-0' : 'gap-3 px-2.5'
            } py-2 rounded-2xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
              trustModalOpen
                ? `${neuRowActive} text-emerald-400`
                : `${neuRow} ${t.text}`
            }`}
          >
            <span className={`relative w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${neuIcon} bg-emerald-500/15 text-emerald-400`}>
              <ShieldAlert className="w-4 h-4" />
            </span>
            {!collapsed && (
              <span className="flex-1 min-w-0 text-xs font-semibold truncate whitespace-nowrap">
                Safety & Trust
              </span>
            )}
          </button>
        )}
        {Boolean(
          currentUser?.role &&
            ['super_admin', 'admin', 'moderator', 'support', 'finance'].includes(currentUser.role)
        ) && (
          <div className="pt-2 mt-2">
            <div className={`mb-2.5 mx-1 ${neuGroove}`} aria-hidden="true" />
            {!collapsed && (
              <p className={`px-2 pb-1 text-[11px] font-semibold tracking-wide ${t.muted}`}>
                Operations
              </p>
            )}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setShowMobileDrawer(false);
                if (typeof window !== 'undefined') {
                  if (window.location.pathname !== '/admin') {
                    window.history.pushState({}, '', '/admin');
                  }
                  window.dispatchEvent(new Event('cheza-navigate'));
                }
              }}
              title="Admin Dashboard"
              aria-label="Admin Dashboard"
              className={`cheza-neu-surface-btn w-full min-h-[46px] flex items-center ${
                collapsed ? 'justify-center px-0' : 'gap-3 px-2.5'
              } py-2 rounded-2xl text-left ${neuRow} ${
                t.isDark ? 'text-sky-300' : 'text-sky-700'
              }`}
            >
              <span className={`relative w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${neuIcon} bg-sky-500/18 text-sky-400`}>
                <ShieldCheck className="w-4 h-4" />
              </span>
              {!collapsed && (
                <span className="flex-1 min-w-0 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate whitespace-nowrap">
                    Admin Dashboard
                  </span>
                  <span className="text-[10px] font-semibold opacity-75 shrink-0">
                    {currentUser.role === 'super_admin' ? 'Super' : currentUser.role}
                  </span>
                </span>
              )}
            </button>
          </div>
        )}
      </nav>

      <div className={`mx-3 shrink-0 ${neuGroove}`} aria-hidden="true" />

      {/* Bottom: Install, Quiet Hours, Update Check & Preferences */}
      <div className="p-2.5 space-y-1.5 shrink-0">
        {!collapsed && (
          <div className="px-1 pb-1">
            <PWAInstallButton variant="compact" />
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            toggleQuietHours();
          }}
          title={prefs.quietHoursEnabled ? 'Quiet hours active (silenced)' : 'Enable quiet hours'}
          aria-label="Toggle quiet hours"
          aria-pressed={prefs.quietHoursEnabled}
          className={`cheza-neu-surface-btn w-full min-h-[46px] flex items-center ${
            collapsed ? 'justify-center px-0' : 'gap-3 px-2.5'
          } py-2 rounded-2xl text-left ${
            prefs.quietHoursEnabled
              ? `${neuRowActive} text-amber-500`
              : `${neuRow} ${t.text}`
          }`}
        >
          <span
            className={`relative w-9 h-9 rounded-xl ${neuIcon} ${
              prefs.quietHoursEnabled
                ? 'bg-amber-500 text-white'
                : `${t.surface} ${t.muted}`
            } flex items-center justify-center shrink-0`}
          >
            <Moon className="w-4 h-4" />
          </span>
          {!collapsed && (
            <span className="flex-1 min-w-0 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold truncate whitespace-nowrap">Quiet hours</span>
              <span
                className={`w-9 h-5 rounded-full transition-colors relative shrink-0 ${
                  prefs.quietHoursEnabled
                    ? 'bg-amber-500'
                    : neuMode === 'light'
                      ? 'cheza-neu-toggle-well-light'
                      : 'cheza-neu-toggle-well-dark'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-md transition-transform duration-200 ${
                    prefs.quietHoursEnabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </span>
            </span>
          )}
        </button>
        <button
          type="button"
          disabled={isChecking || isUpdating}
          onClick={async () => {
            triggerHaptic('light');
            if (updateAvailable) {
              await applyUpdate();
              return;
            }
            const found = await checkForUpdates();
            if (found) {
              notify({
                kind: 'info',
                title: 'Update available',
                body: 'A newer deploy is ready. Tap Update in the banner or sidebar to reload.',
                skipInbox: true,
              });
            } else {
              notify({
                kind: 'success',
                title: 'Up to date',
                body: 'ChezaDM is running the latest deploy.',
                skipInbox: true,
              });
            }
          }}
          title={updateAvailable ? 'Install new update' : 'Check for updates'}
          aria-label={updateAvailable ? 'Install new update' : 'Check for updates'}
          className={`cheza-neu-surface-btn w-full min-h-[46px] flex items-center ${
            collapsed ? 'justify-center px-0' : 'gap-3 px-2.5'
          } py-2 rounded-2xl text-left disabled:opacity-60 ${
            updateAvailable ? neuRowActive : `${neuRow} ${t.text}`
          }`}
          style={updateAvailable ? { color: 'var(--cheza-accent, #007BFF)' } : undefined}
        >
          <span
            className={`relative w-9 h-9 rounded-xl ${neuIcon} ${
              updateAvailable ? 'text-white' : `${t.surface} ${t.muted}`
            } flex items-center justify-center shrink-0`}
            style={updateAvailable ? { backgroundColor: 'var(--cheza-accent, #007BFF)' } : undefined}
          >
            <RefreshCw
              className={`w-4 h-4 ${isChecking || isUpdating ? 'animate-spin' : ''}`}
            />
          </span>
          {!collapsed && (
            <span className="flex-1 min-w-0 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold truncate whitespace-nowrap">
                {isUpdating
                  ? 'Updating...'
                  : isChecking
                    ? 'Checking...'
                    : updateAvailable
                      ? 'Update ready'
                      : 'Check for updates'}
              </span>
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setShowMobileDrawer(false);
            setShowSettings(true);
          }}
          title="Preferences"
          aria-label="Preferences"
          className={`cheza-neu-surface-btn w-full min-h-[46px] flex items-center ${
            collapsed ? 'justify-center px-0' : 'gap-3 px-2.5'
          } py-2 rounded-2xl text-left ${neuRow} ${t.text}`}
        >
          <span className={`w-9 h-9 rounded-xl ${neuIcon} ${t.surface} flex items-center justify-center shrink-0 ${t.muted}`}>
            <SettingsIcon className="w-4 h-4" />
          </span>
          {!collapsed && (
            <span className="text-xs font-semibold truncate whitespace-nowrap">Preferences</span>
          )}
        </button>
      </div>
    </div>
    );
  };

  const navTabs = [
    { id: 'main' as const, label: 'Chats', icon: MessageCircle, badge: 0 },
    { id: 'calls' as const, label: 'Calls', icon: Phone, badge: unseenMissedCalls },
    { id: 'broadcasts' as const, label: 'Live', icon: Radio, badge: broadcastRooms.length },
    { id: 'friends' as const, label: 'Friends', icon: UserPlus, badge: incomingFriendRequests.length },
  ];

  return (
    <div className={`flex h-full min-h-0 min-w-0 w-full ${t.bg} overflow-hidden relative`}>
      {/* Persistent Collapsible Sidebar Rail on Desktop (md+) */}
      <aside
        aria-label="Primary sidebar"
        className="hidden md:flex flex-col shrink-0 h-full relative z-20 transition-[width] duration-200 ease-out overflow-hidden"
        style={{ width: isRailCollapsed ? 72 : 236 }}
      >
        {renderSidebarContent(isRailCollapsed, false)}
      </aside>

      {/* Smooth 3D Neumorphic Mobile Slide-over Drawer (< md) */}
      <AnimatePresence>
        {showMobileDrawer && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 md:hidden flex"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation drawer"
          >
            <div
              onClick={() => setShowMobileDrawer(false)}
              className="fixed inset-0 bg-black/50 backdrop-blur-sm"
              aria-hidden="true"
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 320, damping: 32 }}
              className="relative z-10 w-[294px] max-w-[84vw] h-full overflow-hidden rounded-r-3xl shadow-2xl"
            >
              {renderSidebarContent(false, true)}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Column: Header + Scrollable Content + Bottom Tab Bar */}
      <div className="flex-1 lg:flex-none flex flex-col min-w-0 min-h-0 h-full relative lg:w-[300px] xl:w-[350px]">
        <header
          className={`px-3 sm:px-4 h-14 border-b ${t.border} ${t.card} flex items-center justify-between gap-3 shrink-0 z-20`}
        >
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              if (window.innerWidth < 768) {
                setShowMobileDrawer(true);
              } else {
                setIsRailCollapsed((prev) => !prev);
              }
            }}
            aria-label={updateAvailable ? 'Toggle sidebar menu (update available)' : 'Toggle sidebar menu'}
            className={`cheza-neu-surface-btn relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl ${neuCard} ${t.text} focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cheza-accent,#007BFF)]`}
          >
            <Menu className="w-[19px] h-[19px]" />
            {updateAvailable && (
              <span
                aria-hidden="true"
                className={`md:hidden absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full ring-2 ${
                  theme === 'amoled' ? 'ring-black' : t.isDark ? 'ring-[#131C2E]' : 'ring-white'
                }`}
                style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
              />
            )}
          </button>

          <div className="flex items-center gap-1.5 min-w-0">
            <h1 className={`text-base font-extrabold tracking-tight whitespace-nowrap ${t.text}`}>
              ChezaDM
            </h1>
            {prefs.quietHoursEnabled && (
              <Moon size={13} className="text-amber-500 shrink-0" aria-label="Quiet hours active" />
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setShowNotifications(true);
            }}
            aria-label={unreadCount > 0 ? `Open notifications (${unreadCount} unread)` : 'Open notifications'}
            className={`cheza-neu-surface-btn relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl ${neuCard} ${t.text} focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cheza-accent,#007BFF)]`}
          >
            <Bell className="w-[19px] h-[19px]" />
            {unreadCount > 0 && (
              <span
                aria-hidden="true"
                className={`absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full ring-2 ${
                  theme === 'amoled' ? 'ring-black' : t.isDark ? 'ring-[#131C2E]' : 'ring-white'
                }`}
                style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
              />
            )}
          </button>
        </header>

        {/* Scrollable Content */}
        <div
          ref={listScrollRef}
          className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain pb-28"
        >
          {/* TAB 1: CHATS */}
          {activeTab === 'main' && (
            <div>
              <MomentsBar />
              {/* Rounded Search Bar + Filter Chips (scrolls naturally with the list to avoid scroll-clamp flicker) */}
              <div
                className={`px-3 sm:px-4 pt-2.5 pb-2 border-b ${t.border} ${t.card} space-y-2 ${
                  searchQuery.trim() || chatFilter !== 'all' ? 'sticky top-0 z-20' : ''
                }`}
              >
                <div
                  className={`flex items-center gap-2 rounded-full px-3.5 py-2 ${neuWell}`}
                >
                  <Search className={`w-4 h-4 shrink-0 ${t.muted}`} />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search conversations..."
                    aria-label="Search conversations"
                    className={`flex-1 min-w-0 bg-transparent outline-none text-sm ${t.text} placeholder:opacity-60`}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setSearchQuery('');
                      }}
                      aria-label="Clear search"
                      className={`cheza-neu-surface-btn w-6 h-6 rounded-full flex items-center justify-center ${neuCard} ${t.muted}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Interactive Filter Chips */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 px-0.5" role="group" aria-label="Filter chats">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'unread', label: 'Unread' },
                      { id: 'groups', label: 'Groups' },
                      { id: 'live', label: 'Live' },
                      { id: 'expiring', label: 'Expiring soon' },
                    ] as const
                  ).map((chip) => {
                    const selected = chatFilter === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setChatFilter(chip.id);
                        }}
                        aria-pressed={selected}
                        className={`h-8 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cheza-accent,#007BFF)] ${
                          selected
                            ? 'cheza-neu-chip-active'
                            : `${neuChip} ${t.muted}`
                        }`}
                        style={
                          selected
                            ? { backgroundColor: 'var(--cheza-accent, #007BFF)' }
                            : undefined
                        }
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              {trustFlags.scam_shield_enabled && chatFilter === 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setTrustModalTab('shield');
                    setTrustModalOpen(true);
                  }}
                  className={`mx-3 my-2 px-3 py-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/15 transition-colors flex items-center gap-3 text-left w-[calc(100%-1.5rem)]`}
                >
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className={`text-xs font-bold truncate ${t.text}`}>Scam Shield</p>
                      <span className="text-[10px] font-semibold text-emerald-400 uppercase tracking-wider shrink-0">
                        Bot
                      </span>
                    </div>
                    <p className={`text-[11px] truncate ${t.muted}`}>
                      Paste a suspicious message or link to check red flags
                    </p>
                  </div>
                </button>
              )}
              {e2eeNeedsUnlock && !e2eeUnlockDismissed && (
                <div className="mx-3 my-2 px-3 py-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={`text-xs font-bold truncate ${t.text}`}>Encrypted chats locked</p>
                    <p className={`text-[10.5px] leading-snug ${t.muted}`}>
                      {e2eeHasPasskey && (e2eeHasPasskeyVault || e2eeHasSyncedKey)
                        ? 'Unlock with your passkey to read older messages.'
                        : 'Unlock in Settings to view older messages on this device.'}
                    </p>
                  </div>
                  {e2eeHasPasskey && (e2eeHasPasskeyVault || e2eeHasSyncedKey) ? (
                    <button
                      type="button"
                      disabled={e2eeUnlockBusy}
                      onClick={async () => {
                        setE2eeUnlockBusy(true);
                        try {
                          await unlockE2eeWithPasskey();
                          triggerHaptic('success');
                        } catch (err: any) {
                          notify({
                            kind: 'error',
                            title: 'Passkey unlock failed',
                            body: err?.message || 'Could not unlock encrypted chats.',
                            skipInbox: true,
                          });
                        } finally {
                          setE2eeUnlockBusy(false);
                        }
                      }}
                      className="min-h-[34px] px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-semibold flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                    >
                      {e2eeUnlockBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Fingerprint className="w-3.5 h-3.5" />
                      )}
                      <span>Unlock</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowSettings(true)}
                      className="min-h-[34px] px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-semibold shrink-0"
                    >
                      Settings
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Dismiss encryption unlock prompt"
                    onClick={() => setE2eeUnlockDismissed(true)}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${t.muted} hover:bg-black/10 dark:hover:bg-white/10`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {/* Live Rooms Carousel Strip */}
              {broadcastRooms.length > 0 &&
                !searchQuery.trim() &&
                (chatFilter === 'all' || chatFilter === 'live') && (
                  <section className={`border-b ${t.border} py-2.5`}>
                    <div className="px-4 mb-2 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="relative flex h-2 w-2" aria-hidden="true">
                          <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75" />
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
                        </span>
                        <h2 className={`text-[11px] font-bold uppercase tracking-wider ${t.muted}`}>
                          Live now · {broadcastRooms.length}
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setActiveTab('broadcasts');
                        }}
                        className="text-[11px] font-semibold"
                        style={{ color: 'var(--cheza-accent, #007BFF)' }}
                      >
                        Directory
                      </button>
                    </div>
                    <div className="px-4 flex items-start gap-3.5 overflow-x-auto no-scrollbar">
                      {broadcastRooms.map((liveRoom) => {
                        const canEnter =
                          liveRoom.isMember ||
                          !liveRoom.requiresApproval ||
                          liveRoom.requestStatus === 'APPROVED';
                        return (
                          <button
                            key={liveRoom.id}
                            type="button"
                            onMouseEnter={() => canEnter && prefetchRoom(liveRoom.id)}
                            onClick={() => {
                              triggerHaptic('light');
                              if (canEnter) {
                                joinRoom(liveRoom.id);
                              } else {
                                setActiveTab('broadcasts');
                              }
                            }}
                            className="flex flex-col items-center gap-1 w-[64px] shrink-0 group active:scale-95 transition-transform"
                          >
                            <AvatarWithRings
                              name={liveRoom.name}
                              size="md"
                              theme={theme}
                              isGroup={liveRoom.type === RoomType.GROUP}
                              isOnline={(liveRoom.onlineCount || 0) > 0}
                              isBroadcast
                            />
                            <span className={`text-[11px] font-semibold truncate w-full text-center ${t.text}`}>
                              {liveRoom.name}
                            </span>
                            <span className="text-[10px] text-rose-500 font-medium tabular-nums">
                              {liveRoom.onlineCount || 0} active
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

              {/* Pinned Favorites Strip (Online ones first) */}
              {pinnedRooms.length > 0 && !searchQuery.trim() && chatFilter === 'all' && (
                <section className={`border-b ${t.border} py-2.5`}>
                  <div className="px-4 mb-2 flex items-center gap-1.5">
                    <Pin size={11} className={t.muted} />
                    <h2 className={`text-[11px] font-bold uppercase tracking-wider ${t.muted}`}>
                      Pinned
                    </h2>
                  </div>
                  <div className="px-4 flex items-start gap-3.5 overflow-x-auto no-scrollbar">
                    {pinnedRooms.map((pinned) => {
                      const pinnedTitle = pinned.isDirect
                        ? pinned.directParticipant?.name || pinned.name
                        : pinned.name;
                      const pinnedOnline = Boolean(
                        pinned.isDirect
                          ? pinned.directParticipant?.isOnline
                          : (pinned.onlineCount || 0) > 0
                      );
                      return (
                        <button
                          key={pinned.id}
                          type="button"
                          onMouseEnter={() => prefetchRoom(pinned.id)}
                          onClick={() => {
                            triggerHaptic('light');
                            joinRoom(pinned.id);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            triggerHaptic('medium');
                            setPeekRoom(pinned);
                          }}
                          className="flex flex-col items-center gap-1 w-[60px] shrink-0 active:scale-95 transition-transform"
                        >
                          <AvatarWithRings
                            name={pinnedTitle}
                            avatarUrl={pinned.isDirect ? pinned.directParticipant?.avatarUrl : undefined}
                            size="md"
                            theme={theme}
                            isDirect={Boolean(pinned.isDirect)}
                            isGroup={pinned.type === RoomType.GROUP}
                            isOnline={pinnedOnline}
                            isBroadcast={Boolean(pinned.isBroadcast)}
                            expiresAt={pinned.expiresAt}
                            showExpiryRing={!pinned.isBroadcast}
                          />
                          <span className={`text-[11px] font-medium truncate w-full text-center ${t.text}`}>
                            {pinnedTitle.split(' ')[0]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {recentRooms.length === 0 ? (
                <div className="px-6 py-16 text-center flex flex-col items-center">
                  <div className={`w-14 h-14 rounded-2xl ${t.surface} border ${t.border} flex items-center justify-center mb-3.5`}>
                    <MessageCircle
                      className="w-6 h-6"
                      style={{ color: 'var(--cheza-accent, #007BFF)' }}
                    />
                  </div>
                  <p className={`text-sm font-bold ${t.text}`}>No conversations yet</p>
                  <p className={`text-xs mt-1 max-w-xs leading-relaxed ${t.muted}`}>
                    Start a private session, create a group, or message one of your friends.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setShowQuickActionsSheet(true);
                      }}
                      className="min-h-[44px] px-5 rounded-full text-white text-xs font-semibold flex items-center gap-2 transition-opacity hover:opacity-90"
                      style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                    >
                      <Plus className="w-4 h-4" />
                      <span>Start a chat</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setActiveTab('friends');
                      }}
                      className={`min-h-[44px] px-4 rounded-full ${t.surface} border ${t.border} ${t.text} text-xs font-semibold`}
                    >
                      Browse friends
                    </button>
                  </div>
                </div>
              ) : filteredConversations.length === 0 ? (
                <div className="px-6 py-14 text-center flex flex-col items-center">
                  <div className={`w-12 h-12 rounded-2xl ${t.surface} border ${t.border} flex items-center justify-center mb-3 ${t.muted}`}>
                    <Search className="w-5 h-5" />
                  </div>
                  <p className={`text-sm font-bold ${t.text}`}>No matching chats</p>
                  <p className={`text-xs mt-1 max-w-xs ${t.muted}`}>
                    {chatFilter !== 'all'
                      ? 'No conversations match the active filter right now.'
                      : 'Try another name, @username, or 6-character room code.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setSearchQuery('');
                      setChatFilter('all');
                    }}
                    className={`mt-4 min-h-[40px] px-4 rounded-full ${t.surface} border ${t.border} text-xs font-semibold`}
                    style={{ color: 'var(--cheza-accent, #007BFF)' }}
                  >
                    Clear search & filters
                  </button>
                </div>
              ) : (
                <div>
                  {filteredConversations.map((room) => {
                    const unread = unreadByRoom[room.id] ?? room.unreadCount ?? 0;
                    const roomTypingValues = Object.values(typingByRoom[room.id] || {});
                    const typingText =
                      roomTypingValues.length > 0 ? roomTypingValues[0] : undefined;

                    return (
                      <ChatListRow
                        key={room.id}
                        room={room}
                        currentUserId={currentUser.id}
                        unreadCount={unread}
                        typingText={typingText}
                        draftText={draftsByRoom[room.id]}
                        isActive={currentRoom?.id === room.id}
                        isLoading={joiningRoomCode === room.id}
                        theme={theme}
                        sharedLayoutId={isMobileViewport ? `chat-avatar-${room.id}` : undefined}
                        onSelect={(r) => joinRoom(r.id)}
                        onPrefetch={prefetchRoom}
                        onOpenExpirySheet={(r) => setExpiryRoom(r)}
                        onPeek={(r) => setPeekRoom(r)}
                        onTogglePin={(r) => togglePinRoom(r.id)}
                        onToggleMute={(r) => toggleMuteRoom(r.id)}
                        onToggleRead={(r, markUnread) =>
                          markUnread
                            ? markRoomAsUnreadById(r.id)
                            : markRoomAsReadById(r.id)
                        }
                        onExtendExpiry={(r) => extendRoomExpiry(r.id)}
                        onDeleteOrLeave={(r) => setConfirmActionRoom(r)}
                        onTipPeer={
                          room.isDirect && room.directParticipant
                            ? (r) => {
                                if (r.directParticipant) {
                                  setTipTarget({
                                    id: r.directParticipant.id,
                                    name: r.directParticipant.name,
                                    username: r.directParticipant.username,
                                    avatarUrl: r.directParticipant.avatarUrl,
                                  });
                                }
                              }
                            : undefined
                        }
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB: CALLS */}
          {activeTab === 'calls' && (
            <div className="p-3 sm:p-4 space-y-4 animate-pop-in">
              <div className="flex items-center justify-between gap-2 px-1">
                <div>
                  <h2 className={`text-sm font-bold ${t.text}`}>Calls</h2>
                  <p className={`text-xs ${t.muted}`}>Recent voice, video, and missed calls</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className={`inline-flex p-0.5 rounded-xl ${t.surface} border ${t.border}`}>
                    <button
                      type="button"
                      onClick={() => setCallFilter('all')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                        callFilter === 'all' ? `${t.card} ${t.text} shadow-sm` : t.muted
                      }`}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setCallFilter('missed')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                        callFilter === 'missed' ? `${t.card} text-rose-500 shadow-sm` : t.muted
                      }`}
                    >
                      Missed
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => refreshCalls()}
                    aria-label="Refresh calls"
                    className={`w-9 h-9 rounded-xl ${t.card} border ${t.border} flex items-center justify-center ${t.text} hover:opacity-80`}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {(() => {
                const visibleCalls =
                  callFilter === 'missed'
                    ? callLogs.filter((c) => c.direction === 'missed')
                    : callLogs;

                if (visibleCalls.length === 0) {
                  return (
                    <div className={`${t.card} rounded-2xl p-6 border ${t.border} text-center space-y-2`}>
                      <div className={`w-12 h-12 rounded-2xl ${t.surface} mx-auto flex items-center justify-center text-[var(--cheza-accent,#007BFF)]`}>
                        {callFilter === 'missed' ? (
                          <PhoneMissed className="w-5 h-5 text-rose-500" />
                        ) : (
                          <Phone className="w-5 h-5" />
                        )}
                      </div>
                      <p className={`text-sm font-bold ${t.text}`}>
                        {callFilter === 'missed' ? 'No missed calls' : 'No recent calls'}
                      </p>
                      <p className={`text-xs ${t.muted}`}>
                        {callFilter === 'missed'
                          ? 'Missed voice and video calls will appear here.'
                          : 'Start a voice or video call from any chat or friend below.'}
                      </p>
                    </div>
                  );
                }

                return (
                  <div
                    className={`${t.card} rounded-2xl border ${t.border} divide-y ${
                      t.isDark ? 'divide-slate-800/70' : 'divide-slate-200/70'
                    } overflow-hidden`}
                  >
                    {visibleCalls.map((call) => {
                      const peerLabel = call.peer.username ? `@${call.peer.username}` : call.peer.name;
                      const isMissed = call.direction === 'missed';
                      const isDeclined = call.direction === 'declined';
                      const durationLabel =
                        call.durationSec > 0
                          ? call.durationSec >= 60
                            ? `${Math.floor(call.durationSec / 60)}m ${call.durationSec % 60}s`
                            : `${call.durationSec}s`
                          : isMissed
                            ? 'Missed'
                            : isDeclined
                              ? 'Declined'
                              : 'No answer';
                      const callTime = formatConversationTimestamp(call.startedAt);
                      const isBusy = callBusyId === call.id;

                      return (
                        <div
                          key={call.id}
                          className="px-3.5 py-3 flex items-center gap-3"
                        >
                          <button
                            type="button"
                            onClick={() => joinRoom(call.roomId)}
                            className="flex-1 min-w-0 flex items-center gap-3 text-left"
                          >
                            <img
                              src={resolveAvatarUrl(
                                call.peer.avatarUrl,
                                call.peer.username || call.peer.id || call.peer.name
                              )}
                              width={44}
                              height={44}
                              alt=""
                              className={`w-11 h-11 rounded-full object-cover shrink-0 ${t.surface}`}
                            />
                            <div className="flex-1 min-w-0">
                              <p
                                className={`text-sm font-semibold truncate ${
                                  isMissed ? 'text-rose-500' : t.text
                                }`}
                              >
                                {peerLabel}
                              </p>
                              <div className={`flex items-center gap-1.5 text-xs mt-0.5 ${t.muted}`}>
                                {isMissed ? (
                                  <PhoneMissed className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                                ) : call.direction === 'outgoing' ? (
                                  <PhoneOutgoing className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                ) : (
                                  <PhoneIncoming className="w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)] shrink-0" />
                                )}
                                <span className="truncate">
                                  {call.kind === 'video' ? 'Video' : 'Voice'} · {durationLabel}
                                </span>
                                {callTime && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-[11px] tabular-nums shrink-0">{callTime}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setCallBusyId(call.id);
                                try {
                                  if (call.isDirect && call.peer.id) {
                                    await startDirectCall(call.peer.id, 'audio');
                                  } else {
                                    await joinRoom(call.roomId);
                                  }
                                } finally {
                                  setCallBusyId(null);
                                }
                              }}
                              aria-label={`Voice call ${peerLabel}`}
                              title="Voice call"
                              className={`w-9 h-9 rounded-xl ${t.surface} hover:bg-[var(--cheza-accent-soft)] text-[var(--cheza-accent,#007BFF)] flex items-center justify-center transition-colors disabled:opacity-50`}
                            >
                              <Phone className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setCallBusyId(call.id);
                                try {
                                  if (call.isDirect && call.peer.id) {
                                    await startDirectCall(call.peer.id, 'video');
                                  } else {
                                    await joinRoom(call.roomId);
                                  }
                                } finally {
                                  setCallBusyId(null);
                                }
                              }}
                              aria-label={`Video call ${peerLabel}`}
                              title="Video call"
                              className={`w-9 h-9 rounded-xl ${t.surface} hover:bg-[var(--cheza-accent-soft)] text-[var(--cheza-accent,#007BFF)] flex items-center justify-center transition-colors disabled:opacity-50`}
                            >
                              <Video className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {friends.length > 0 && (
                <section className="space-y-2 pt-1">
                  <h3 className={`px-1 text-xs font-semibold ${t.muted}`}>Quick call a friend</h3>
                  <div
                    className={`${t.card} rounded-2xl border ${t.border} divide-y ${
                      t.isDark ? 'divide-slate-800/70' : 'divide-slate-200/70'
                    } overflow-hidden`}
                  >
                    {friends.slice(0, 8).map((friend) => (
                      <div key={friend.id} className="px-3.5 py-2.5 flex items-center gap-3">
                        <div className="relative shrink-0">
                          <img
                            src={resolveAvatarUrl(friend.avatarUrl, friend.username || friend.name)}
                            width={38}
                            height={38}
                            alt=""
                            className={`w-9 h-9 rounded-full object-cover ${t.surface}`}
                          />
                          {friend.isOnline && (
                            <span
                              title="Online"
                              className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ${
                                theme === 'amoled' ? 'ring-black' : t.isDark ? 'ring-[#0F172A]' : 'ring-white'
                              }`}
                            />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1 min-w-0">
                            <p className={`text-xs font-bold truncate ${t.text}`}>
                              @{friend.username}
                            </p>
                            {friend.isVerified && <VerifiedBadge size="xs" />}
                          </div>
                          <p className={`text-[11px] truncate ${t.muted} tabular-nums`}>
                            <span className={friend.isOnline ? 'text-emerald-500 font-medium' : undefined}>
                              {friend.isOnline ? 'Online' : formatLastSeen(friend.lastSeen, nowTick)}
                            </span>
                            {' · '}
                            <span>{friend.name}</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startDirectCall(friend.id, 'audio').catch(() => {})}
                            aria-label={`Voice call @${friend.username}`}
                            className={`w-9 h-9 rounded-xl ${t.surface} text-[var(--cheza-accent,#007BFF)] hover:bg-[var(--cheza-accent-soft)] flex items-center justify-center`}
                          >
                            <Phone className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startDirectCall(friend.id, 'video').catch(() => {})}
                            aria-label={`Video call @${friend.username}`}
                            className={`w-9 h-9 rounded-xl ${t.surface} text-[var(--cheza-accent,#007BFF)] hover:bg-[var(--cheza-accent-soft)] flex items-center justify-center`}
                          >
                            <Video className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* TAB 2: LIVE BROADCASTS */}
          {activeTab === 'broadcasts' && (
            <div className="p-3 sm:p-4 space-y-3 animate-pop-in">
              <div className="flex items-center justify-between px-1">
                <div>
                  <h2 className={`text-sm font-bold ${t.text}`}>Live Broadcasted Rooms</h2>
                  <p className={`text-xs ${t.muted}`}>
                    Discover active rooms and ask the creator for entry permission
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRefreshBroadcasts}
                  disabled={refreshingLive}
                  aria-label="Refresh live rooms"
                  className={`min-w-[40px] min-h-[40px] rounded-xl ${t.card} border ${t.border} flex items-center justify-center hover:opacity-80 transition-opacity ${t.text}`}
                >
                  <RefreshCw className={`w-4 h-4 ${refreshingLive ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {broadcastRooms.length === 0 ? (
                <div className={`${t.card} rounded-2xl p-6 border ${t.border} text-center space-y-2`}>
                  <Radio className={`w-7 h-7 mx-auto ${t.muted}`} />
                  <p className={`text-sm font-semibold ${t.text}`}>No live broadcasts yet</p>
                  <p className={`text-xs ${t.muted}`}>
                    Start a broadcast from the + actions menu or Sidebar.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {broadcastRooms.map((room) => {
                    const isKnocking = knockRoomId === room.id;
                    const isBusy = sendingRequestId === room.id;
                    const online = room.onlineCount || 0;
                    const members = room.memberCount || 1;
                    const canEnterDirectly =
                      room.isMember || !room.requiresApproval || room.requestStatus === 'APPROVED';

                    return (
                      <div
                        key={room.id}
                        className={`${t.card} rounded-2xl p-4 border ${t.border} space-y-3`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="relative w-10 h-10 rounded-full bg-rose-500/10 text-rose-500 flex items-center justify-center shrink-0 mt-0.5">
                              <Radio className="w-4 h-4" />
                              <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5" aria-hidden="true">
                                <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75" />
                                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                              </span>
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className={`font-bold text-sm truncate ${t.text}`}>{room.name}</h3>
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-500 shrink-0">
                                  Live
                                </span>
                              </div>
                              {room.broadcastNote && (
                                <p className={`text-xs ${t.muted} mt-0.5 line-clamp-2`}>
                                  {room.broadcastNote}
                                </p>
                              )}
                              <p className={`text-[11px] ${t.muted} mt-1 tabular-nums`}>
                                {online} online · {members} {members === 1 ? 'member' : 'members'}
                                {room.creatorName ? ` · by ${room.creatorName}` : ''} ·{' '}
                                <span className="font-mono">{room.id}</span>
                                {room.requiresApproval
                                  ? room.allowMemberApproval
                                    ? ' · Member approval'
                                    : ' · Admin approval'
                                  : ' · Open'}
                              </p>
                            </div>
                          </div>
                        </div>

                        {isKnocking && (
                          <div className="flex gap-2">
                            <input
                              type="text"
                              maxLength={120}
                              autoFocus
                              value={knockMessage}
                              onChange={(e) => setKnockMessage(e.target.value)}
                              placeholder="Optional note to creator (e.g. Hey, let me back in)"
                              className={`flex-1 px-3 py-2 rounded-xl ${t.input} border ${t.border} focus:border-[var(--cheza-accent,#007BFF)] outline-none text-xs ${t.text}`}
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleAskPermission(room.id, knockMessage)}
                              className="min-h-[40px] px-3.5 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>{isBusy ? 'Sending' : 'Send'}</span>
                            </button>
                          </div>
                        )}

                        <div className="flex items-center gap-2">
                          {canEnterDirectly ? (
                            <button
                              type="button"
                              onMouseEnter={() => prefetchRoom(room.id)}
                              onFocus={() => prefetchRoom(room.id)}
                              onPointerDown={() => prefetchRoom(room.id)}
                              onClick={() => joinRoom(room.id)}
                              className="flex-1 min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                            >
                              <ArrowRight className="w-4 h-4" />
                              <span>
                                {room.isMember
                                  ? 'Rejoin Room'
                                  : room.requestStatus === 'APPROVED'
                                    ? 'Approved · Enter Room'
                                    : 'Join Live Room'}
                              </span>
                            </button>
                          ) : room.requestStatus === 'PENDING' ? (
                            <button
                              type="button"
                              disabled
                              className={`flex-1 min-h-[44px] px-4 rounded-xl ${t.surface} border ${t.border} ${t.muted} text-xs font-semibold flex items-center justify-center gap-2 opacity-80`}
                            >
                              <Clock className="w-4 h-4" />
                              <span>Waiting for Creator Approval</span>
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleAskPermission(room.id)}
                                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                              >
                                <KeyRound className="w-4 h-4" />
                                <span>
                                  {room.requestStatus === 'REJECTED'
                                    ? 'Declined · Ask Again'
                                    : 'Ask Permission to Join'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setKnockRoomId(isKnocking ? null : room.id);
                                  setKnockMessage('');
                                }}
                                className={`min-h-[44px] px-3 rounded-xl ${t.surface} border ${t.border} ${t.text} text-xs font-semibold hover:opacity-80`}
                              >
                                {isKnocking ? 'Cancel' : 'Add Note'}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: JOIN WITH CODE */}
          {activeTab === 'join' && (
            <div className="p-3 sm:p-4 space-y-4 animate-slide-up">
              <div className={`${t.card} rounded-2xl p-5 border ${t.border} space-y-4`}>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      clearPendingPermission();
                      setActiveTab('main');
                    }}
                    aria-label="Back to chats"
                    className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.text}`}
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div>
                    <h2 className={`text-base font-bold ${t.text}`}>Join with Invite Code</h2>
                    <p className={`text-xs ${t.muted}`}>Enter the 6-character room code</p>
                  </div>
                </div>

                <input
                  type="text"
                  placeholder="e.g. A7K9P2"
                  value={joinId}
                  onChange={(e) => {
                    setJoinId(e.target.value.toUpperCase());
                    if (pendingPermissionRoom) clearPendingPermission();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && joinId.trim()) joinRoom(joinId);
                  }}
                  className={`w-full px-4 py-3.5 rounded-xl ${t.input} border ${t.border} focus:border-[var(--cheza-accent,#007BFF)] transition-colors outline-none font-mono font-semibold text-center text-lg tracking-widest ${t.text}`}
                />

                {connectionError && (
                  <p className="text-rose-500 text-xs font-medium text-center">{connectionError}</p>
                )}

                <button
                  type="button"
                  onClick={() => joinRoom(joinId)}
                  disabled={!joinId.trim() || Boolean(joiningRoomCode)}
                  className="w-full min-h-[48px] py-3 px-4 bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white font-semibold text-sm rounded-xl disabled:opacity-40 transition-colors flex items-center justify-center gap-2"
                >
                  {joiningRoomCode ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Joining...</span>
                    </>
                  ) : (
                    <>
                      <span>Join Room</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>

              {pendingPermissionRoom && (
                <div className={`${t.card} rounded-2xl p-5 border border-[var(--cheza-accent-line)] space-y-3`}>
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-[var(--cheza-accent,#007BFF)] flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className={`text-sm font-bold ${t.text}`}>
                        {pendingPermissionRoom.room.allowMemberApproval
                          ? 'Member approval required'
                          : 'Admin approval required'}
                      </h3>
                      <p className={`text-xs ${t.muted} mt-0.5`}>
                        {pendingPermissionRoom.room.name}
                        {pendingPermissionRoom.room.creatorName
                          ? ` · created by ${pendingPermissionRoom.room.creatorName}`
                          : ''}
                        {' · '}
                        <span className="font-mono">{pendingPermissionRoom.room.id}</span>
                      </p>
                    </div>
                  </div>

                  {pendingPermissionRoom.requestStatus === 'PENDING' ? (
                    <div
                      className={`px-3.5 py-2.5 rounded-xl ${t.surface} border ${t.border} text-xs font-medium ${t.muted} flex items-center gap-2`}
                    >
                      <Clock className="w-4 h-4 text-[var(--cheza-accent,#007BFF)] shrink-0" />
                      <span>Your request is pending. You will be notified once the creator approves.</span>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        maxLength={120}
                        value={knockMessage}
                        onChange={(e) => setKnockMessage(e.target.value)}
                        placeholder="Optional intro note for the room creator..."
                        className={`w-full px-3.5 py-2.5 rounded-xl ${t.input} border ${t.border} focus:border-[var(--cheza-accent,#007BFF)] outline-none text-xs ${t.text}`}
                      />
                      <button
                        type="button"
                        disabled={sendingRequestId === pendingPermissionRoom.room.id}
                        onClick={() => handleAskPermission(pendingPermissionRoom.room.id, knockMessage)}
                        className="w-full min-h-[44px] py-2.5 px-4 bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white font-semibold text-xs rounded-xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                      >
                        <KeyRound className="w-4 h-4" />
                        <span>
                          {pendingPermissionRoom.requestStatus === 'REJECTED'
                            ? 'Request Permission Again'
                            : 'Ask Creator Permission'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: PEOPLE & FRIENDS */}
          {activeTab === 'friends' && (
            <div className="p-3 sm:p-4 space-y-4 animate-pop-in">
              <div className="flex items-center justify-between gap-3 px-1">
                <div>
                  <h2 className={`text-sm font-bold ${t.text}`}>People &amp; Friends</h2>
                  <p className={`text-xs ${t.muted}`}>
                    Find anyone on ChezaDM by @username or manage your friends.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setFriendError(null);
                    refreshFriends().catch((err) =>
                      setFriendError(err?.message || 'Could not load friends.')
                    );
                    if (!currentUser.isAnonymous && friendsSubTab === 'all') {
                      fetchCommunityUsers({ query: peopleSearchQuery, offset: 0 }).catch((err) =>
                        setFriendError(err?.message || 'Could not refresh people directory.')
                      );
                    }
                  }}
                  aria-label="Refresh people and friends"
                  className={`min-w-[40px] min-h-[40px] rounded-xl ${t.card} border ${t.border} flex items-center justify-center hover:opacity-80 ${t.text}`}
                >
                  <RefreshCw className={`w-4 h-4 ${communityLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {friendError && (
                <p role="alert" className="text-rose-500 text-xs font-medium px-1">
                  {friendError}
                </p>
              )}

              {currentUser.isAnonymous ? (
                <div className={`${t.card} rounded-2xl p-4 border ${t.border}`}>
                  <p className={`text-sm font-semibold ${t.text}`}>Create an account to connect with people</p>
                  <p className={`text-xs mt-1 ${t.muted}`}>
                    Seeing members and sending friend requests requires a saved @username account.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowSettings(true)}
                    className="mt-3 min-h-[44px] px-4 rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold"
                  >
                    Save this guest account
                  </button>
                </div>
              ) : (
                <>
                  {/* Incoming Requests Banner (Always visible whenever pending) */}
                  {incomingFriendRequests.length > 0 && (
                    <section className="space-y-2">
                      <h3 className={`px-1 text-xs font-semibold ${t.muted}`}>
                        Incoming requests · {incomingFriendRequests.length}
                      </h3>
                      <div
                        className={`${t.card} rounded-2xl border ${t.border} divide-y divide-slate-200/60 dark:divide-slate-800/60 overflow-hidden`}
                      >
                        {incomingFriendRequests.map((request) => (
                          <div key={request.id} className="p-3 sm:p-4 flex items-center gap-3">
                            <img
                              src={request.avatarUrl || getDefaultAvatar(request.username || request.name)}
                              width={40}
                              height={40}
                              alt=""
                              className="w-10 h-10 rounded-full object-cover shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <p className={`text-sm font-semibold truncate ${t.text}`}>{request.name}</p>
                              <p className={`text-xs truncate ${t.muted}`}>@{request.username}</p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={friendBusyId === request.id}
                                onClick={async () => {
                                  triggerHaptic('success');
                                  setFriendError(null);
                                  setFriendBusyId(request.id);
                                  try {
                                    await respondToFriendRequest(request.id, 'accept');
                                  } catch (err: any) {
                                    setFriendError(err?.message || 'Could not accept request.');
                                  } finally {
                                    setFriendBusyId(null);
                                  }
                                }}
                                aria-label={`Accept ${request.name}'s friend request`}
                                className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center transition-colors disabled:opacity-50 whitespace-nowrap"
                              >
                                Accept
                              </button>
                              <button
                                type="button"
                                disabled={friendBusyId === request.id}
                                onClick={async () => {
                                  triggerHaptic('light');
                                  setFriendError(null);
                                  setFriendBusyId(request.id);
                                  try {
                                    await respondToFriendRequest(request.id, 'decline');
                                  } catch (err: any) {
                                    setFriendError(err?.message || 'Could not reject request.');
                                  } finally {
                                    setFriendBusyId(null);
                                  }
                                }}
                                aria-label={`Reject ${request.name}'s friend request`}
                                className={`min-h-[40px] px-3.5 rounded-xl border ${t.border} ${t.surface} text-rose-500 hover:bg-rose-500/10 text-xs font-semibold flex items-center justify-center transition-colors disabled:opacity-50 whitespace-nowrap`}
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Segmented Switch: All People on ChezaDM vs My Friends */}
                  <div className={`grid grid-cols-2 gap-1.5 p-1 rounded-2xl ${t.surface} border ${t.border}`}>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setFriendsSubTab('all');
                      }}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                        friendsSubTab === 'all' ? `${t.card} ${t.text} shadow-sm` : t.muted
                      }`}
                    >
                      <span>All People</span>
                      {communityTotalCount > 0 && (
                        <span className="tabular-nums opacity-75">({communityTotalCount})</span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setFriendsSubTab('friends');
                      }}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                        friendsSubTab === 'friends' ? `${t.card} ${t.text} shadow-sm` : t.muted
                      }`}
                    >
                      <span>My Friends</span>
                      <span className="tabular-nums opacity-75">({friends.length})</span>
                    </button>
                  </div>

                  {friendsSubTab === 'all' ? (
                    <div className="space-y-3">
                      {/* Live Search + Online Filter */}
                      <div className="flex items-center gap-2">
                        <div className={`flex-1 min-w-0 flex items-center gap-2 px-3 rounded-xl ${t.input} border ${t.border} focus-within:border-[var(--cheza-accent,#007BFF)]`}>
                          <Search className={`w-4 h-4 shrink-0 ${t.muted}`} />
                          <input
                            type="text"
                            maxLength={40}
                            value={peopleSearchQuery}
                            onChange={(e) => setPeopleSearchQuery(e.target.value)}
                            placeholder="Search by @username or name..."
                            aria-label="Search ChezaDM members by username or name"
                            className={`flex-1 min-w-0 min-h-[42px] bg-transparent outline-none text-sm ${t.text}`}
                          />
                          {peopleSearchQuery && (
                            <button
                              type="button"
                              onClick={() => setPeopleSearchQuery('')}
                              aria-label="Clear search"
                              className={`p-1 rounded-lg ${t.muted} hover:opacity-80`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            setPeopleOnlineOnly((v) => !v);
                          }}
                          aria-pressed={peopleOnlineOnly}
                          className={`min-h-[42px] px-3.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap ${
                            peopleOnlineOnly
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-500'
                              : `${t.border} ${t.card} ${t.muted}`
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${
                              peopleOnlineOnly ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          <span>Online</span>
                        </button>
                      </div>

                      {(() => {
                        const visiblePeople = peopleOnlineOnly
                          ? communityUsers.filter((u) => u.isOnline)
                          : communityUsers;

                        if (communityLoading && visiblePeople.length === 0) {
                          return (
                            <div className={`${t.card} rounded-2xl p-8 border ${t.border} flex items-center justify-center gap-2`}>
                              <Loader2 className="w-4 h-4 animate-spin text-[var(--cheza-accent,#007BFF)]" />
                              <span className={`text-xs font-medium ${t.muted}`}>Loading ChezaDM members...</span>
                            </div>
                          );
                        }

                        if (visiblePeople.length === 0) {
                          const cleanHandle = peopleSearchQuery.trim().replace(/^@+/, '');
                          return (
                            <div className={`${t.card} rounded-2xl p-6 border ${t.border} text-center space-y-2`}>
                              <p className={`text-sm font-bold ${t.text}`}>
                                {peopleOnlineOnly
                                  ? 'No members online right now'
                                  : peopleSearchQuery.trim()
                                    ? `No one found matching "${peopleSearchQuery.trim()}"`
                                    : 'No other registered members yet'}
                              </p>
                              <p className={`text-xs ${t.muted}`}>
                                {peopleOnlineOnly
                                  ? 'Turn off the Online filter to view everyone who joined ChezaDM.'
                                  : 'When new people join ChezaDM with a @username, they appear here immediately.'}
                              </p>
                              {cleanHandle && /^[a-zA-Z0-9._-]{3,24}$/.test(cleanHandle) && (
                                <button
                                  type="button"
                                  disabled={friendBusyId === `handle:${cleanHandle}`}
                                  onClick={async () => {
                                    setFriendError(null);
                                    setFriendBusyId(`handle:${cleanHandle}`);
                                    try {
                                      await sendFriendRequest(cleanHandle);
                                    } catch (err: any) {
                                      setFriendError(err?.message || 'Could not send friend request.');
                                    } finally {
                                      setFriendBusyId(null);
                                    }
                                  }}
                                  className="mt-2 min-h-[40px] px-4 rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                                >
                                  <UserPlus className="w-3.5 h-3.5" />
                                  <span>Try adding @{cleanHandle}</span>
                                </button>
                              )}
                            </div>
                          );
                        }

                        return (
                          <div className="space-y-3">
                            <div
                              className={`${t.card} rounded-2xl border ${t.border} divide-y divide-slate-200/60 dark:divide-slate-800/60 overflow-hidden`}
                            >
                              {visiblePeople.map((person) => {
                                const metaParts = [
                                  person.location,
                                  person.vibe,
                                ].filter(Boolean) as string[];

                                return (
                                  <div key={person.id} className="p-3 sm:p-4 flex items-center gap-3">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        triggerHaptic('light');
                                        setSelectedHomeProfileId(person.id);
                                      }}
                                      className="flex-1 min-w-0 flex items-center gap-3 text-left rounded-xl hover:opacity-90 focus:outline-none"
                                    >
                                      <div className="relative shrink-0">
                                        <img
                                          src={
                                            person.avatarUrl ||
                                            getDefaultAvatar(person.username || person.name)
                                          }
                                          width={44}
                                          height={44}
                                          alt=""
                                          className="w-11 h-11 rounded-full object-cover"
                                        />
                                        {person.isOnline && (
                                          <span
                                            title="Online"
                                            className={`absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ${
                                              theme === 'amoled'
                                                ? 'ring-black'
                                                : t.isDark
                                                  ? 'ring-[#0B111E]'
                                                  : 'ring-white'
                                            }`}
                                          />
                                        )}
                                      </div>

                                      <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          <p className={`text-sm font-semibold truncate ${t.text}`}>
                                            {person.name}
                                          </p>
                                          {person.isVerified && <VerifiedBadge size="xs" />}
                                          <span className="text-xs font-medium text-[var(--cheza-accent,#007BFF)] truncate shrink-0">
                                            @{person.username}
                                          </span>
                                        </div>
                                        <p className={`text-xs truncate mt-0.5 ${t.muted} tabular-nums`}>
                                          <span
                                            className={
                                              person.isOnline ? 'text-emerald-500 font-medium' : undefined
                                            }
                                          >
                                            {person.isOnline
                                              ? 'Online'
                                              : formatLastSeen(person.lastSeen, nowTick)}
                                          </span>
                                          {metaParts.length > 0 && ` · ${metaParts.join(' · ')}`}
                                        </p>
                                        {person.bio && (
                                          <p className={`text-xs truncate mt-0.5 ${t.muted} opacity-85`}>
                                            {person.bio}
                                          </p>
                                        )}
                                      </div>
                                    </button>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {person.relationship === 'FRIEND' ? (
                                        <button
                                          type="button"
                                          disabled={friendBusyId === person.id}
                                          onClick={async () => {
                                            triggerHaptic('light');
                                            setFriendError(null);
                                            setFriendBusyId(person.id);
                                            try {
                                              await openFriendChat(person.id);
                                            } catch (err: any) {
                                              setFriendError(err?.message || 'Could not open chat.');
                                            } finally {
                                              setFriendBusyId(null);
                                            }
                                          }}
                                          className="min-h-[40px] px-3 rounded-xl text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                                          style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                                        >
                                          {friendBusyId === person.id ? (
                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                          ) : (
                                            <MessageCircle className="w-3.5 h-3.5" />
                                          )}
                                          <span>Chat</span>
                                        </button>
                                      ) : person.relationship === 'OUTGOING_REQUEST' ? (
                                        <button
                                          type="button"
                                          disabled={friendBusyId === person.id}
                                          onClick={async () => {
                                            triggerHaptic('light');
                                            setFriendError(null);
                                            setFriendBusyId(person.id);
                                            try {
                                              await cancelFriendRequest(person.id);
                                            } catch (err: any) {
                                              setFriendError(err?.message || 'Could not cancel request.');
                                            } finally {
                                              setFriendBusyId(null);
                                            }
                                          }}
                                          className={`min-h-[40px] px-3 rounded-xl border ${t.border} ${t.surface} text-rose-500 hover:bg-rose-500/10 text-xs font-semibold whitespace-nowrap disabled:opacity-50`}
                                        >
                                          {friendBusyId === person.id ? 'Cancelling...' : 'Cancel'}
                                        </button>
                                      ) : person.relationship === 'INCOMING_REQUEST' ? (
                                        <>
                                          <button
                                            type="button"
                                            disabled={friendBusyId === person.id}
                                            onClick={async () => {
                                              triggerHaptic('success');
                                              setFriendError(null);
                                              setFriendBusyId(person.id);
                                              try {
                                                await respondToFriendRequest(person.id, 'accept');
                                              } catch (err: any) {
                                                setFriendError(err?.message || 'Could not accept request.');
                                              } finally {
                                                setFriendBusyId(null);
                                              }
                                            }}
                                            className="min-h-[40px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                                          >
                                            Accept
                                          </button>
                                          <button
                                            type="button"
                                            disabled={friendBusyId === person.id}
                                            onClick={async () => {
                                              triggerHaptic('light');
                                              setFriendError(null);
                                              setFriendBusyId(person.id);
                                              try {
                                                await respondToFriendRequest(person.id, 'decline');
                                              } catch (err: any) {
                                                setFriendError(err?.message || 'Could not reject request.');
                                              } finally {
                                                setFriendBusyId(null);
                                              }
                                            }}
                                            className={`min-h-[40px] px-3 rounded-xl border ${t.border} ${t.surface} text-rose-500 hover:bg-rose-500/10 text-xs font-semibold whitespace-nowrap disabled:opacity-50`}
                                          >
                                            Reject
                                          </button>
                                        </>
                                      ) : (
                                        <button
                                          type="button"
                                          disabled={friendBusyId === person.id}
                                          onClick={async () => {
                                            triggerHaptic('light');
                                            setFriendError(null);
                                            setFriendBusyId(person.id);
                                            try {
                                              await sendFriendRequest(person.username);
                                            } catch (err: any) {
                                              setFriendError(err?.message || 'Could not send friend request.');
                                            } finally {
                                              setFriendBusyId(null);
                                            }
                                          }}
                                          className="min-h-[40px] px-3 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                                        >
                                          {friendBusyId === person.id ? (
                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                          ) : (
                                            <UserPlus className="w-3.5 h-3.5" />
                                          )}
                                          <span>Add Friend</span>
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {communityHasMore && (
                              <button
                                type="button"
                                disabled={communityLoading}
                                onClick={() =>
                                  fetchCommunityUsers({
                                    query: peopleSearchQuery,
                                    offset: communityUsers.length,
                                    append: true,
                                  }).catch((err: any) =>
                                    setFriendError(err?.message || 'Could not load more members.')
                                  )
                                }
                                className={`w-full min-h-[42px] rounded-xl border ${t.border} ${t.card} ${t.text} text-xs font-semibold flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50`}
                              >
                                {communityLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                <span>{communityLoading ? 'Loading...' : 'Load more people'}</span>
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  ) : (
                    <>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setFriendError(null);
                          setFriendBusyId('send');
                          try {
                            await sendFriendRequest(friendUsernameInput);
                            setFriendUsernameInput('');
                          } catch (err: any) {
                            setFriendError(err?.message || 'Could not send friend request.');
                          } finally {
                            setFriendBusyId(null);
                          }
                        }}
                        className={`${t.card} rounded-2xl p-3 sm:p-4 border ${t.border} flex flex-col sm:flex-row gap-2`}
                      >
                        <input
                          type="text"
                          maxLength={25}
                          value={friendUsernameInput}
                          onChange={(e) => setFriendUsernameInput(e.target.value)}
                          placeholder="Add directly by @username"
                          aria-label="Friend username"
                          className={`flex-1 min-w-0 min-h-[44px] px-3 rounded-xl ${t.input} border ${t.border} focus:border-[var(--cheza-accent,#007BFF)] outline-none text-sm ${t.text}`}
                        />
                        <button
                          type="submit"
                          disabled={!friendUsernameInput.trim() || friendBusyId === 'send'}
                          className="min-h-[44px] px-4 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap"
                        >
                          <UserPlus className="w-4 h-4" />
                          <span>Send request</span>
                        </button>
                      </form>

                      <section className="space-y-2">
                        <h3 className={`px-1 text-xs font-semibold ${t.muted}`}>Friends · {friends.length}</h3>
                        {friends.length === 0 ? (
                          <div className={`${t.card} rounded-2xl p-5 border ${t.border} text-center`}>
                            <p className={`text-sm font-semibold ${t.text}`}>Your friend list is empty</p>
                            <p className={`text-xs mt-1 ${t.muted}`}>
                              Browse All People or send a request using someone&apos;s @username to start a private chat.
                            </p>
                          </div>
                        ) : (
                          <div
                            className={`${t.card} rounded-2xl border ${t.border} divide-y divide-slate-200/60 dark:divide-slate-800/60 overflow-hidden`}
                          >
                            {friends.map((friend) => (
                              <div key={friend.id} className="p-3 sm:p-4 flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => {
                                    triggerHaptic('light');
                                    setSelectedHomeProfileId(friend.id);
                                  }}
                                  className="flex-1 min-w-0 flex items-center gap-3 text-left rounded-xl hover:opacity-90 focus:outline-none"
                                >
                                  <div className="relative shrink-0">
                                    <img
                                      src={friend.avatarUrl || getDefaultAvatar(friend.username || friend.name)}
                                      width={40}
                                      height={40}
                                      alt=""
                                      className="w-10 h-10 rounded-full object-cover"
                                    />
                                    {friend.isOnline && (
                                      <span
                                        title="Online"
                                        className={`absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ${
                                          theme === 'amoled' ? 'ring-black' : t.isDark ? 'ring-[#0B111E]' : 'ring-white'
                                        }`}
                                      />
                                    )}
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-1 min-w-0">
                                      <p className={`text-sm font-semibold truncate ${t.text}`}>{friend.name}</p>
                                      {friend.isVerified && <VerifiedBadge size="xs" />}
                                    </div>
                                    <p className={`text-xs truncate ${t.muted} flex items-center gap-1.5 tabular-nums`}>
                                      <span className={friend.isOnline ? 'text-emerald-500 font-medium' : undefined}>
                                        {friend.isOnline
                                          ? 'Online'
                                          : formatLastSeen(friend.lastSeen, nowTick)}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span className="truncate">
                                        @{friend.username}
                                        {friend.vibe ? ` · ${friend.vibe}` : ''}
                                      </span>
                                    </p>
                                  </div>
                                </button>
                                {confirmRemoveFriendId === friend.id ? (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRemoveFriendId(null)}
                                      className={`min-h-[38px] px-2.5 rounded-xl border ${t.border} ${t.surface} ${t.text} text-xs font-semibold`}
                                    >
                                      Keep
                                    </button>
                                    <button
                                      type="button"
                                      disabled={friendBusyId === friend.id}
                                      onClick={async () => {
                                        triggerHaptic('warning');
                                        setFriendError(null);
                                        setFriendBusyId(friend.id);
                                        try {
                                          await removeFriend(friend.id);
                                          setConfirmRemoveFriendId(null);
                                        } catch (err: any) {
                                          setFriendError(err?.message || 'Could not remove friend.');
                                        } finally {
                                          setFriendBusyId(null);
                                        }
                                      }}
                                      className="min-h-[38px] px-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50"
                                    >
                                      Remove
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        triggerHaptic('light');
                                        setTipTarget({
                                          id: friend.id,
                                          name: friend.name,
                                          username: friend.username,
                                          avatarUrl: friend.avatarUrl,
                                        });
                                      }}
                                      aria-label={`Tip ${friend.name}`}
                                      className={`min-h-[40px] px-2.5 rounded-xl text-xs font-semibold flex items-center gap-1 ${
                                        t.isDark
                                          ? 'bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'
                                          : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                      }`}
                                    >
                                      <Coins className="w-3.5 h-3.5" />
                                      <span>Tip</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={friendBusyId === friend.id}
                                      onClick={async () => {
                                        triggerHaptic('light');
                                        setFriendError(null);
                                        setFriendBusyId(friend.id);
                                        try {
                                          await openFriendChat(friend.id);
                                        } catch (err: any) {
                                          setFriendError(err?.message || 'Could not open friend chat.');
                                        } finally {
                                          setFriendBusyId(null);
                                        }
                                      }}
                                      className="min-h-[40px] px-3 rounded-xl text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                                      style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                                    >
                                      {friendBusyId === friend.id ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <MessageCircle className="w-3.5 h-3.5" />
                                      )}
                                      <span>{friendBusyId === friend.id ? 'Opening' : 'Chat'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRemoveFriendId(friend.id)}
                                      aria-label={`Remove ${friend.name} from friends`}
                                      title="Remove friend"
                                      className={`min-h-[40px] px-2.5 rounded-xl border ${t.border} ${t.surface} text-rose-500 hover:bg-rose-500/10 text-xs font-semibold`}
                                    >
                                      Remove
                                    </button>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </section>

                      {outgoingFriendRequests.length > 0 && (
                        <section className="space-y-2">
                          <h3 className={`px-1 text-xs font-semibold ${t.muted}`}>
                            Sent requests · {outgoingFriendRequests.length}
                          </h3>
                          <div
                            className={`${t.card} rounded-2xl border ${t.border} divide-y divide-slate-200/60 dark:divide-slate-800/60 overflow-hidden`}
                          >
                            {outgoingFriendRequests.map((request) => (
                              <div key={request.id} className="px-4 py-3 flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <img
                                    src={request.avatarUrl || getDefaultAvatar(request.username || request.name)}
                                    width={36}
                                    height={36}
                                    alt=""
                                    className="w-9 h-9 rounded-full object-cover shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <p className={`text-sm font-semibold truncate ${t.text}`}>{request.name}</p>
                                    <p className={`text-xs truncate ${t.muted}`}>@{request.username}</p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  disabled={friendBusyId === request.id}
                                  onClick={async () => {
                                    triggerHaptic('light');
                                    setFriendError(null);
                                    setFriendBusyId(request.id);
                                    try {
                                      await cancelFriendRequest(request.id);
                                    } catch (err: any) {
                                      setFriendError(err?.message || 'Could not cancel request.');
                                    } finally {
                                      setFriendBusyId(null);
                                    }
                                  }}
                                  className={`min-h-[38px] px-3 rounded-xl border ${t.border} ${t.surface} text-rose-500 hover:bg-rose-500/10 text-xs font-semibold shrink-0 disabled:opacity-50 whitespace-nowrap`}
                                >
                                  {friendBusyId === request.id ? 'Cancelling...' : 'Cancel'}
                                </button>
                              </div>
                            ))}
                          </div>
                        </section>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Neumorphic Center-FAB Bottom Navigation (Style #06) */}
        <nav
          aria-label="Main sections"
          className={`relative shrink-0 z-20 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] overflow-visible ${
            theme === 'amoled'
              ? 'cheza-neu-nav-amoled'
              : t.isDark
                ? 'cheza-neu-nav-dark'
                : 'cheza-neu-nav-light'
          }`}
        >
          {/* Subtle curved top saddle behind the raised center FAB */}
          <svg
            aria-hidden="true"
            viewBox="0 0 128 26"
            className="pointer-events-none absolute left-1/2 -translate-x-1/2 -top-[24px] w-[124px] h-[26px] overflow-visible"
          >
            <path
              d="M0 26 C24 26 30 2 64 2 C98 2 104 26 128 26 Z"
              fill={
                theme === 'amoled'
                  ? '#101218'
                  : t.isDark
                    ? '#192338'
                    : '#f6f8fc'
              }
            />
            <path
              d="M0 24.5 C24 24.5 30 2 64 2 C98 2 104 24.5 128 24.5"
              fill="none"
              stroke={
                theme === 'amoled'
                  ? 'rgba(255,255,255,0.11)'
                  : t.isDark
                    ? 'rgba(255,255,255,0.09)'
                    : 'rgba(255,255,255,0.95)'
              }
              strokeWidth="1.5"
            />
          </svg>

          <div className="relative z-10 grid grid-cols-[1fr_1fr_64px_1fr_1fr] items-center gap-0.5">
            {(() => {
              const renderNavTab = (tab: (typeof navTabs)[number]) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                const activeKeycapClass =
                  theme === 'amoled'
                    ? 'cheza-neu-tab-active-amoled'
                    : t.isDark
                      ? 'cheza-neu-tab-active-dark'
                      : 'cheza-neu-tab-active-light';
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                      triggerHaptic('selection');
                      if (tab.id === 'main' && activeTab === 'main') {
                        listScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                      }
                      setActiveTab(tab.id);
                      if (tab.id === 'calls') {
                        refreshCalls();
                        if (unseenMissedCalls > 0) markCallsSeen();
                      }
                      if (tab.id === 'broadcasts') refreshRooms();
                      if (tab.id === 'friends') {
                        setFriendError(null);
                        refreshFriends().catch((err) =>
                          setFriendError(err?.message || 'Could not load friends.')
                        );
                      }
                    }}
                    className={`cheza-neu-tab-inactive min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cheza-accent,#007BFF)] ${
                      isActive ? '' : `${t.muted} hover:opacity-90`
                    }`}
                    style={isActive ? { color: 'var(--cheza-accent, #007BFF)' } : undefined}
                  >
                    <span
                      className={`relative w-10 h-7 rounded-xl flex items-center justify-center transition-all duration-150 ${
                        isActive ? activeKeycapClass : ''
                      }`}
                    >
                      <Icon className={`w-[18px] h-[18px] ${isActive ? 'stroke-[2.3]' : 'stroke-[1.9]'}`} />
                      {tab.badge > 0 && (
                        <span
                          className={`absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full text-white text-[9px] font-bold tabular-nums flex items-center justify-center ring-2 ${
                            theme === 'amoled'
                              ? 'ring-[#0b0d12]'
                              : t.isDark
                                ? 'ring-[#151e31]'
                                : 'ring-[#f0f3f9]'
                          } ${tab.id === 'broadcasts' || tab.id === 'calls' ? 'bg-rose-500' : ''}`}
                          style={
                            tab.id !== 'broadcasts' && tab.id !== 'calls'
                              ? { backgroundColor: 'var(--cheza-accent, #007BFF)' }
                              : undefined
                          }
                        >
                          {tab.badge > 9 ? '9+' : tab.badge}
                        </span>
                      )}
                    </span>
                    <span className={`text-[10px] leading-tight whitespace-nowrap ${isActive ? 'font-bold' : 'font-medium'}`}>
                      {tab.label}
                    </span>
                  </button>
                );
              };

              return (
                <>
                  {navTabs.slice(0, 2).map(renderNavTab)}

                  {/* Center Raised Neumorphic FAB Cradle (Style #06) */}
                  <div className="flex items-center justify-center -mt-7">
                    <div
                      className={`p-[5px] rounded-full ${
                        theme === 'amoled'
                          ? 'cheza-neu-cradle-amoled'
                          : t.isDark
                            ? 'cheza-neu-cradle-dark'
                            : 'cheza-neu-cradle-light'
                      }`}
                    >
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.92 }}
                        transition={{ type: 'spring', stiffness: 440, damping: 24 }}
                        onClick={() => {
                          triggerHaptic('light');
                          setShowQuickActionsSheet((open) => !open);
                        }}
                        aria-label="New conversation, group, or join with code"
                        aria-expanded={showQuickActionsSheet}
                        title="Start or join"
                        className="cheza-neu-fab relative w-[52px] h-[52px] rounded-full text-white flex items-center justify-center overflow-hidden group focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--cheza-accent,#007BFF)]"
                        style={{
                          backgroundColor: 'var(--cheza-accent, #007BFF)',
                        }}
                      >
                        <Plus
                          className={`relative w-6 h-6 stroke-[2.5] transition-transform duration-200 ${
                            showQuickActionsSheet ? 'rotate-45' : 'group-hover:rotate-90'
                          }`}
                        />
                      </motion.button>
                    </div>
                  </div>

                  {navTabs.slice(2, 4).map(renderNavTab)}
                </>
              );
            })()}
          </div>
        </nav>
      </div>

      {/* FAB Bottom Sheet: 2x2 Grid of Quick Actions (Spring Animated) */}
      <AnimatePresence>
        {showQuickActionsSheet && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[210] bg-black/50 backdrop-blur-sm flex items-end justify-center sm:items-center sm:p-4"
            onClick={() => setShowQuickActionsSheet(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Quick actions"
          >
            <motion.div
              initial={{ y: 48, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 48, opacity: 0, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className={`w-full sm:max-w-md ${neuSheet} rounded-t-3xl sm:rounded-3xl p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]`}
            >
              <div className={`sm:hidden w-10 h-1.5 rounded-full mx-auto mb-3 ${neuWell}`} />
              <div className="flex items-center justify-between mb-4 px-1">
                <div>
                  <h2 className={`text-sm font-extrabold tracking-tight ${t.text}`}>Start or join</h2>
                  <p className={`text-[11px] ${t.muted}`}>Create a room or enter an invite code</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowQuickActionsSheet(false)}
                  aria-label="Close actions"
                  className={`cheza-neu-surface-btn min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl ${neuCard} ${t.muted} focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cheza-accent,#007BFF)]`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {quickActions.map((action) => {
                  const Icon = action.icon;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        if (action.id === 'chama') {
                          setShowQuickActionsSheet(false);
                          setTrustModalTab('chamas');
                          setTrustModalOpen(true);
                          return;
                        }
                        handleActionClick(action.id);
                      }}
                      className={`cheza-neu-surface-btn group min-h-[104px] p-3.5 rounded-2xl ${neuCard} text-left flex flex-col justify-between gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cheza-accent,#007BFF)]`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className={`w-9 h-9 rounded-xl ${neuIcon} flex items-center justify-center ${action.accent}`}>
                          <Icon className="w-4 h-4" />
                        </span>
                        <ArrowRight className={`w-3.5 h-3.5 opacity-0 group-hover:opacity-75 transition-opacity ${t.muted}`} />
                      </div>
                      <div>
                        <p className={`text-xs font-bold leading-snug ${t.text}`}>{action.label}</p>
                        <p className={`text-[11px] leading-tight mt-0.5 line-clamp-2 ${t.muted}`}>
                          {action.shortHint}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* New Private / Group / Broadcast Modal (Spring Animated) */}
      <AnimatePresence>
        {showCreateModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[215] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
            onClick={() => setShowCreateModal(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Create room"
          >
            <motion.form
              initial={{ y: 48, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 48, opacity: 0, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              onSubmit={handleSubmitCreateModal}
              onClick={(e) => e.stopPropagation()}
              className={`w-full sm:max-w-md ${t.card} rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] border ${t.border} shadow-2xl space-y-4`}
            >
              <div className={`sm:hidden w-10 h-1.5 ${t.isDark ? 'bg-slate-700' : 'bg-slate-300'} rounded-full mx-auto -mt-1`} />
              <div className="flex items-center justify-between">
                <h2 className={`text-base font-bold ${t.text}`}>
                  {broadcastOnCreate
                    ? 'Broadcast Room Live'
                    : createRoomType === RoomType.PRIVATE
                      ? 'New Private Session'
                      : 'Create Group'}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  aria-label="Close modal"
                  className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl ${
                    t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                  } ${t.text}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Room Type Selector */}
              <div className={`grid grid-cols-2 gap-1 p-1 rounded-xl ${t.surface} border ${t.border}`}>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setCreateRoomType(RoomType.PRIVATE);
                  }}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    createRoomType === RoomType.PRIVATE ? `${t.card} ${t.text} shadow-sm` : t.muted
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Private</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setCreateRoomType(RoomType.GROUP);
                  }}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    createRoomType === RoomType.GROUP ? `${t.card} ${t.text} shadow-sm` : t.muted
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Group</span>
                </button>
              </div>

              <div>
                <label htmlFor="modal-room-title" className={`block text-xs font-medium ${t.muted} mb-1.5`}>
                  Room title (optional)
                </label>
                <input
                  id="modal-room-title"
                  type="text"
                  maxLength={50}
                  autoFocus
                  placeholder="e.g. Nairobi Weekend Hangout"
                  value={roomNameInput}
                  onChange={(e) => setRoomNameInput(e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl ${t.input} border ${t.border} focus:border-[var(--cheza-accent,#007BFF)] outline-none text-sm font-medium ${t.text}`}
                />
              </div>

              <div className={`p-3.5 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
                <label className="flex items-start gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={broadcastOnCreate}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setBroadcastOnCreate(next);
                      if (next) setApprovalOnCreate(true);
                    }}
                    className="mt-0.5 w-4 h-4 accent-[var(--cheza-accent,#007BFF)] rounded"
                  />
                  <div className="min-w-0">
                    <span className={`text-xs font-semibold block ${t.text}`}>
                      Broadcast active room live
                    </span>
                    <span className={`text-[11px] ${t.muted} block`}>
                      List in Live directory (auto-drops after 10 min with 0 active users while keeping the room).
                    </span>
                  </div>
                </label>

                {createRoomType === RoomType.GROUP && (
                  <div className={`pt-2.5 border-t ${t.border} space-y-2.5`}>
                    <p className={`text-[11px] font-semibold ${t.text}`}>Group join permission</p>
                    <div className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl ${t.card} border ${t.border}`}>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setApprovalOnCreate(false);
                          setMemberApprovalOnCreate(false);
                        }}
                        className={`min-h-[36px] px-2 rounded-lg text-[11px] font-semibold transition-colors ${
                          !approvalOnCreate ? 'text-white shadow-sm' : t.muted
                        }`}
                        style={!approvalOnCreate ? { backgroundColor: 'var(--cheza-accent, #007BFF)' } : undefined}
                      >
                        Join without approval
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setApprovalOnCreate(true);
                        }}
                        className={`min-h-[36px] px-2 rounded-lg text-[11px] font-semibold transition-colors ${
                          approvalOnCreate ? 'text-white shadow-sm' : t.muted
                        }`}
                        style={approvalOnCreate ? { backgroundColor: 'var(--cheza-accent, #007BFF)' } : undefined}
                      >
                        Require approval
                      </button>
                    </div>

                    {approvalOnCreate && (
                      <label className="flex items-start gap-3 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={memberApprovalOnCreate}
                          onChange={(e) => setMemberApprovalOnCreate(e.target.checked)}
                          className="mt-0.5 w-4 h-4 accent-[var(--cheza-accent,#007BFF)] rounded"
                        />
                        <div className="min-w-0">
                          <span className={`text-xs font-semibold block ${t.text}`}>
                            Allow group members to approve others
                          </span>
                          <span className={`text-[11px] ${t.muted} block`}>
                            Any current group member can approve new join requests (otherwise admins only).
                          </span>
                        </div>
                      </label>
                    )}
                  </div>
                )}

                {broadcastOnCreate && createRoomType !== RoomType.GROUP && (
                  <div className={`pt-2.5 border-t ${t.border}`}>
                    <label className="flex items-start gap-3 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={approvalOnCreate}
                        onChange={(e) => setApprovalOnCreate(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-[var(--cheza-accent,#007BFF)] rounded"
                      />
                      <div className="min-w-0">
                        <span className={`text-xs font-semibold block ${t.text}`}>
                          Require creator permission to join
                        </span>
                        <span className={`text-[11px] ${t.muted} block`}>
                          Non-members must send a join request for you to approve first.
                        </span>
                      </div>
                    </label>
                  </div>
                )}

                {broadcastOnCreate && (
                  <input
                    type="text"
                    maxLength={120}
                    placeholder="Short broadcast note or topic (optional)"
                    value={broadcastNoteInput}
                    onChange={(e) => setBroadcastNoteInput(e.target.value)}
                    className={`w-full px-3.5 py-2 rounded-xl ${t.input} border ${t.border} focus:border-[var(--cheza-accent,#007BFF)] outline-none text-xs font-medium ${t.text}`}
                  />
                )}
              </div>

              <button
                type="submit"
                onClick={() => triggerHaptic('success')}
                className="w-full min-h-[48px] py-3 px-4 text-white font-semibold text-sm rounded-xl transition-opacity hover:opacity-95 flex items-center justify-center gap-2"
                style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
              >
                {broadcastOnCreate ? (
                  <Radio className="w-4 h-4" />
                ) : createRoomType === RoomType.PRIVATE ? (
                  <Lock className="w-4 h-4" />
                ) : (
                  <Users className="w-4 h-4" />
                )}
                <span>
                  {broadcastOnCreate
                    ? 'Start Live Broadcast'
                    : createRoomType === RoomType.PRIVATE
                      ? 'Create Private Session'
                      : 'Create Group'}
                </span>
              </button>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Expiry Ring Quick Sheet (+48h Extension) */}
      <AnimatePresence>
        {expiryRoom && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setExpiryRoom(null)}
            className="fixed inset-0 z-[220] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Conversation expiry"
          >
            <motion.div
              initial={{ y: 48, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 48, opacity: 0, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className={`w-full sm:max-w-sm ${t.card} rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] border ${t.border} shadow-2xl space-y-4`}
            >
              <div className={`sm:hidden w-10 h-1.5 ${t.isDark ? 'bg-slate-700' : 'bg-slate-300'} rounded-full mx-auto -mt-1`} />
              {(() => {
                const exp = getExpiryStatus(expiryRoom.expiresAt, nowTick);
                const title = expiryRoom.isDirect
                  ? expiryRoom.directParticipant?.name || expiryRoom.name
                  : expiryRoom.name;
                return (
                  <>
                    <div className="flex items-center gap-3">
                      <AvatarWithRings
                        name={title}
                        avatarUrl={expiryRoom.isDirect ? expiryRoom.directParticipant?.avatarUrl : undefined}
                        size="md"
                        theme={theme}
                        isDirect={Boolean(expiryRoom.isDirect)}
                        isGroup={expiryRoom.type === RoomType.GROUP}
                        isOnline={Boolean(
                          expiryRoom.isDirect
                            ? expiryRoom.directParticipant?.isOnline
                            : (expiryRoom.onlineCount || 0) > 0
                        )}
                        isBroadcast={Boolean(expiryRoom.isBroadcast)}
                        expiresAt={expiryRoom.expiresAt}
                        showExpiryRing={!expiryRoom.isBroadcast}
                      />
                      <div className="flex-1 min-w-0">
                        <h3 className={`text-sm font-bold truncate ${t.text}`}>{title}</h3>
                        <p
                          className={`text-xs font-medium mt-0.5 ${
                            exp.tone === 'critical'
                              ? 'text-rose-500'
                              : exp.tone === 'warning'
                                ? 'text-amber-500'
                                : t.muted
                          }`}
                        >
                          {expiryRoom.isBroadcast ? 'Active Live room' : `Session window · ${exp.label}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExpiryRoom(null)}
                        aria-label="Close"
                        className={`w-9 h-9 rounded-xl flex items-center justify-center ${t.muted}`}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="space-y-2">
                      <button
                        type="button"
                        disabled={roomActionBusy}
                        onClick={async () => {
                          setRoomActionBusy(true);
                          try {
                            await extendRoomExpiry(expiryRoom.id);
                            triggerHaptic('success');
                            setExpiryRoom(null);
                          } finally {
                            setRoomActionBusy(false);
                          }
                        }}
                        className="w-full min-h-[46px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                      >
                        <Clock className="w-4 h-4" />
                        <span>Extend 48h</span>
                      </button>

                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const target = expiryRoom;
                            setExpiryRoom(null);
                            triggerHaptic('light');
                            joinRoom(target.id);
                          }}
                          className={`min-h-[42px] rounded-xl ${t.surface} border ${t.border} ${t.text} text-xs font-semibold flex items-center justify-center gap-1`}
                        >
                          <span>Open</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            togglePinRoom(expiryRoom.id);
                            setExpiryRoom(null);
                          }}
                          className={`min-h-[42px] rounded-xl ${t.surface} border ${t.border} ${t.text} text-xs font-semibold flex items-center justify-center gap-1`}
                        >
                          {expiryRoom.isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                          <span>{expiryRoom.isPinned ? 'Unpin' : 'Pin'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            toggleMuteRoom(expiryRoom.id);
                            setExpiryRoom(null);
                          }}
                          className={`min-h-[42px] rounded-xl ${t.surface} border ${t.border} ${t.text} text-xs font-semibold flex items-center justify-center gap-1`}
                        >
                          {expiryRoom.isMuted ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                          <span>{expiryRoom.isMuted ? 'Unmute' : 'Mute'}</span>
                        </button>
                      </div>
                    </div>
                  </>
                );
              })()}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Confirm Delete / Leave Room Sheet */}
      <AnimatePresence>
        {confirmActionRoom && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setConfirmActionRoom(null)}
            className="fixed inset-0 z-[225] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Confirm room action"
          >
            <motion.div
              initial={{ y: 40, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 40, opacity: 0, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className={`w-full sm:max-w-sm ${t.card} rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] border ${t.border} shadow-2xl space-y-4`}
            >
              {(() => {
                const isCreator = confirmActionRoom.createdBy === currentUser.id;
                return (
                  <>
                    <div>
                      <h3 className={`text-base font-bold ${t.text}`}>
                        {isCreator ? `End "${confirmActionRoom.name}"?` : `Leave "${confirmActionRoom.name}"?`}
                      </h3>
                      <p className={`text-xs mt-1 leading-relaxed ${t.muted}`}>
                        {isCreator
                          ? 'Ending this session closes it for everyone and clears its history.'
                          : 'This removes the room from your chat list. You can rejoin with the invite code later.'}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmActionRoom(null)}
                        className={`flex-1 min-h-[44px] rounded-xl ${t.surface} border ${t.border} ${t.text} text-xs font-semibold`}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={roomActionBusy}
                        onClick={async () => {
                          setRoomActionBusy(true);
                          try {
                            if (isCreator) {
                              await endRoomSession(confirmActionRoom.id);
                            } else {
                              await dropOutRoom(confirmActionRoom.id);
                            }
                            triggerHaptic('warning');
                            setConfirmActionRoom(null);
                          } finally {
                            setRoomActionBusy(false);
                          }
                        }}
                        className="flex-1 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                      >
                        {isCreator ? <Trash2 className="w-3.5 h-3.5" /> : <LogOut className="w-3.5 h-3.5" />}
                        <span>{isCreator ? 'End Session' : 'Leave Room'}</span>
                      </button>
                    </div>
                  </>
                );
              })()}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Long-Press Peek & Quick Reply */}
      <AnimatePresence>
        {peekRoom && (
          <ChatPeekOverlay
            room={peekRoom}
            currentUserId={currentUser.id}
            theme={theme}
            loadMessages={fetchPeekMessages}
            onQuickReply={quickReplyToRoom}
            onOpenChat={(r) => joinRoom(r.id)}
            onTogglePin={(r) => togglePinRoom(r.id)}
            onToggleMute={(r) => toggleMuteRoom(r.id)}
            onExtendExpiry={(r) => extendRoomExpiry(r.id)}
            onTip={
              peekRoom.isDirect && peekRoom.directParticipant
                ? (r) => {
                    if (r.directParticipant) {
                      setTipTarget({
                        id: r.directParticipant.id,
                        name: r.directParticipant.name,
                        username: r.directParticipant.username,
                        avatarUrl: r.directParticipant.avatarUrl,
                        roomId: r.id,
                      });
                    }
                  }
                : undefined
            }
            onClose={() => setPeekRoom(null)}
          />
        )}
      </AnimatePresence>

      {/* Paystack KES Tipping Modal */}
      <AnimatePresence>
        {tipTarget && (
          <TipModal
            target={tipTarget}
            roomId={tipTarget.roomId}
            theme={theme}
            onInitializeTip={initializeTip}
            onClose={() => setTipTarget(null)}
          />
        )}
      </AnimatePresence>

      {/* User KES Wallet Modal */}
      <AnimatePresence>
        {showWallet && <WalletModal onClose={() => setShowWallet(false)} />}
      </AnimatePresence>

      {/* Safety, Verification & Chamas Modal */}
      <TrustCenterModal
        open={trustModalOpen}
        initialTab={trustModalTab}
        onClose={() => setTrustModalOpen(false)}
      />

      {selectedHomeProfileId && (
        <ChatProfileModal
          userId={selectedHomeProfileId}
          onClose={() => setSelectedHomeProfileId(null)}
          onOpenSettings={() => {
            setSelectedHomeProfileId(null);
            setShowSettings(true);
          }}
          onOpenWallet={() => {
            setSelectedHomeProfileId(null);
            setShowWallet(true);
            if (!currentUser.isAnonymous) {
              refreshWallet().catch(() => {});
            }
          }}
        />
      )}

      {/* Starred Messages Drawer / Modal */}
      <AnimatePresence>
        {showStarredSheet && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowStarredSheet(false)}
            className="fixed inset-0 z-[225] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Starred messages"
          >
            <motion.div
              initial={{ y: 40, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 40, opacity: 0, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className={`w-full sm:max-w-lg ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} shadow-2xl overflow-hidden flex flex-col max-h-[82dvh]`}
            >
              <div className={`px-5 py-4 border-b ${t.border} flex items-center justify-between gap-3 shrink-0`}>
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                    <Star className="w-4 h-4 fill-amber-400" />
                  </div>
                  <div className="min-w-0">
                    <h3 className={`text-sm font-bold truncate ${t.text}`}>Starred Messages</h3>
                    <p className={`text-xs truncate ${t.muted} tabular-nums`}>
                      {starredMessages.length} saved across your conversations
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowStarredSheet(false)}
                  aria-label="Close starred messages"
                  className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center ${t.muted} hover:bg-black/5 dark:hover:bg-white/5`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                {starredMessages.length === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <Star className={`w-8 h-8 mx-auto ${t.muted} opacity-50`} />
                    <p className={`text-sm font-semibold ${t.text}`}>No starred messages yet</p>
                    <p className={`text-xs max-w-xs mx-auto ${t.muted}`}>
                      Star important replies, links, or notes inside any conversation to keep them handy here.
                    </p>
                  </div>
                ) : (
                  starredMessages.map((item) => {
                    const previewLabel =
                      item.type === 'IMAGE'
                        ? item.meta?.caption || 'Photo'
                        : item.type === 'VIDEO'
                          ? item.meta?.caption || 'Video'
                          : item.type === 'AUDIO'
                            ? 'Voice message'
                            : item.type === 'FILE'
                              ? item.meta?.file?.name || 'Shared file'
                              : item.type === 'GIF'
                                ? 'GIF'
                                : item.content;
                    return (
                      <div
                        key={item.messageId}
                        className={`p-3.5 rounded-2xl border ${t.border} ${t.surface} flex items-start gap-3`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            setShowStarredSheet(false);
                            joinRoom(item.roomId);
                          }}
                          className="flex-1 min-w-0 text-left space-y-1"
                        >
                          <div className={`flex items-center gap-1.5 text-xs ${t.muted} min-w-0`}>
                            <span className="font-semibold text-[var(--cheza-accent,#007BFF)] truncate">
                              {item.roomName}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">
                              {item.senderUsername ? `@${item.senderUsername}` : item.senderName}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums shrink-0">
                              {formatConversationTimestamp(item.timestamp)}
                            </span>
                          </div>
                          {item.e2eeError ? (
                            <div className={`flex items-center pt-0.5 ${t.muted}`} aria-label="Encrypted message">
                              <Lock className="w-3.5 h-3.5" />
                            </div>
                          ) : (
                            <p className={`text-xs font-medium line-clamp-3 break-words ${t.text}`}>
                              {previewLabel}
                            </p>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            toggleStarMessage(item.roomId, item.messageId).catch(() => {});
                          }}
                          aria-label="Remove star"
                          title="Unstar"
                          className={`min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-amber-500 hover:bg-amber-500/10 shrink-0`}
                        >
                          <Star className="w-4 h-4 fill-amber-400" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {showSettings && (
        <Settings
          onClose={() => setShowSettings(false)}
          onOpenWallet={() => {
            setShowSettings(false);
            setShowWallet(true);
            if (!currentUser.isAnonymous) {
              refreshWallet().catch(() => {});
            }
          }}
        />
      )}
      {showNotifications && <NotificationCenter onClose={() => setShowNotifications(false)} />}
    </div>
  );
};
