import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Bell,
  BellOff,
  Camera,
  Clock,
  Coins,
  Eye,
  EyeOff,
  Hash,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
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
  ShieldCheck,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../context/NotificationContext';
import { Room, RoomType } from '../types';
import { THEMES } from '../constants';
import { LoadingScreen } from './LoadingScreen';
import { Settings } from './Settings';
import { NotificationCenter } from './NotificationCenter';
import { PWAInstallButton } from './PWAInstallButton';
import { AvatarWithRings, getExpiryStatus } from './AvatarWithRings';
import { ChatListRow } from './ChatListRow';
import { ChatPeekOverlay } from './ChatPeekOverlay';
import { TipModal, TipTarget } from './TipModal';
import { MomentsBar } from './MomentsBar';
import { ChatProfileModal } from './ChatProfileModal';
import { getDefaultAvatarUrl, resolveAvatarUrl } from '../utils/avatar';
import { formatLastSeen } from '../utils/presence';
import { triggerHaptic } from '../utils/haptics';
import { useAppUpdate } from '../utils/appUpdater';
import { useBackHandler } from '../utils/backNavigation';

const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
};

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
    clearConnectionError,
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
    registerAccount,
    signIn,
    login,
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
    requestedHomeTab,
    requestHomeTab,
    isConnecting,
    connectionError,
    theme,
  } = useApp();
  const { unreadCount, prefs, toggleQuietHours, notify } = useNotifications();
  const { updateAvailable, isChecking, isUpdating, checkForUpdates, applyUpdate } = useAppUpdate();

  const [authMode, setAuthMode] = useState<'register' | 'signin' | 'guest'>('register');
  const [usernameInput, setUsernameInput] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const [bioInput, setBioInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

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
  const [tipTarget, setTipTarget] = useState<TipTarget | null>(null);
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

  const [avatarUrl, setAvatarUrl] = useState(() => getDefaultAvatar('guest'));
  const [customAvatar, setCustomAvatar] = useState(false);
  const [selectedHomeProfileId, setSelectedHomeProfileId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const fileInputRef = useRef<HTMLInputElement>(null);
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
    if (!currentUser && !customAvatar) {
      setAvatarUrl(getDefaultAvatar(usernameInput || displayName || 'guest'));
    }
  }, [usernameInput, displayName, currentUser, customAvatar]);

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
    showStarredSheet,
    confirmActionRoom,
    expiryRoom,
    peekRoom,
    showCreateModal,
    showQuickActionsSheet,
    showMobileDrawer,
  ]);

  useBackHandler(activeTab !== 'main' && !currentRoom, () => setActiveTab('main'));
  useBackHandler(showMobileDrawer, () => setShowMobileDrawer(false));
  useBackHandler(showQuickActionsSheet, () => setShowQuickActionsSheet(false));
  useBackHandler(showCreateModal, () => setShowCreateModal(false));
  useBackHandler(Boolean(peekRoom), () => setPeekRoom(null));
  useBackHandler(Boolean(expiryRoom), () => setExpiryRoom(null));
  useBackHandler(Boolean(confirmActionRoom), () => setConfirmActionRoom(null));
  useBackHandler(Boolean(tipTarget), () => setTipTarget(null));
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

  if (isConnecting && !currentUser) {
    return (
      <LoadingScreen
        tone="dark"
        message={
          authMode === 'register'
            ? 'Creating your profile...'
            : authMode === 'signin'
              ? 'Signing in...'
              : 'Creating guest session...'
        }
      />
    );
  }

  if (isConnecting && currentUser && !currentRoom) {
    return <LoadingScreen message="Creating room..." />;
  }

  if (!currentUser) {
    const switchAuthMode = (nextMode: 'register' | 'signin' | 'guest') => {
      setAuthMode(nextMode);
      setFormError(null);
      clearConnectionError();
    };

    const handleRegisterSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      const cleanUsername = usernameInput.trim().replace(/^@+/, '');
      if (!/^[a-zA-Z0-9._-]{3,24}$/.test(cleanUsername)) {
        setFormError('Username must be 3-24 characters using letters, numbers, ., _, or -.');
        return;
      }
      if (!displayName.trim()) {
        setFormError('Display name is required.');
        return;
      }
      if (passwordInput.length < 6) {
        setFormError('Password must be at least 6 characters.');
        return;
      }
      registerAccount({
        username: cleanUsername,
        password: passwordInput,
        name: displayName.trim(),
        email: emailInput.trim() || undefined,
        phone: phoneInput.trim() || undefined,
        location: locationInput.trim() || undefined,
        bio: bioInput.trim() || undefined,
        avatarUrl,
      });
    };

    const handleSignInSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      const cleanUsername = usernameInput.trim().replace(/^@+/, '');
      if (!cleanUsername || !passwordInput) {
        setFormError('Enter both your username and password.');
        return;
      }
      signIn(cleanUsername, passwordInput);
    };

    const handleGuestSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      login(displayName, avatarUrl);
    };

    const activeError = formError || connectionError;
    return (
      <div className="flex flex-col items-center justify-start sm:justify-center h-full w-full p-5 py-8 bg-slate-950 text-white relative overflow-y-auto">
        <div
          className="fixed inset-0 opacity-20 pointer-events-none"
          style={{
            backgroundImage:
              'radial-gradient(circle at 25% 20%, rgba(0, 123, 255, 0.35), transparent 50%), radial-gradient(circle at 75% 80%, rgba(0, 230, 118, 0.25), transparent 50%)',
          }}
        />
        <div className="z-10 flex flex-col items-center w-full max-w-md my-auto">
          <div className="w-14 h-14 mb-4 rounded-2xl bg-[#007BFF] flex items-center justify-center shadow-lg">
            <MessageSquare className="w-7 h-7 text-white" />
          </div>

          <h1 className="text-3xl font-extrabold mb-1 tracking-tight text-white">ChezaDM</h1>
          <p className="text-slate-400 text-xs sm:text-sm mb-6 text-center">
            Private and group messaging built for fast connections.
          </p>

          <div className="w-full space-y-5 animate-slide-up bg-slate-900/90 backdrop-blur-md p-5 sm:p-6 rounded-3xl border border-slate-800 shadow-2xl">
            {authMode !== 'guest' ? (
              <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-950 border border-slate-800">
                <button
                  type="button"
                  onClick={() => switchAuthMode('register')}
                  className={`min-h-[44px] rounded-xl text-xs font-semibold transition-all ${
                    authMode === 'register'
                      ? 'bg-[#007BFF] text-white shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Create Profile
                </button>
                <button
                  type="button"
                  onClick={() => switchAuthMode('signin')}
                  className={`min-h-[44px] rounded-xl text-xs font-semibold transition-all ${
                    authMode === 'signin'
                      ? 'bg-[#007BFF] text-white shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Sign In
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <span className="text-sm font-bold text-white">Quick Guest Session</span>
                <button
                  type="button"
                  onClick={() => switchAuthMode('register')}
                  className="text-xs font-semibold text-[#007BFF] hover:underline"
                >
                  Create Profile Instead
                </button>
              </div>
            )}

            {authMode === 'register' && (
              <form onSubmit={handleRegisterSubmit} className="space-y-4">
                <div className="flex items-center gap-4">
                  <div className="relative shrink-0">
                    <img
                      src={avatarUrl}
                      width={64}
                      height={64}
                      alt="Profile avatar preview"
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 rounded-2xl bg-slate-800 border border-slate-700 object-cover"
                    />
                    <div className="absolute -bottom-1.5 -right-1.5 flex gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setCustomAvatar(true);
                          setAvatarUrl(getDefaultAvatar(String(Math.random())));
                        }}
                        aria-label="Randomize avatar"
                        className="w-7 h-7 bg-slate-800 hover:bg-slate-700 text-white rounded-lg border border-slate-700 flex items-center justify-center shadow"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        aria-label="Upload avatar photo"
                        className="w-7 h-7 bg-[#007BFF] hover:bg-blue-600 text-white rounded-lg flex items-center justify-center shadow"
                      >
                        <Camera className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white">Set up your profile</p>
                    <p className="text-xs text-slate-400">
                      Saved permanently so you stay signed in on future visits.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="reg-username" className="block text-xs font-medium text-slate-400 mb-1">
                      Username *
                    </label>
                    <div className="relative">
                      <AtSign className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="reg-username"
                        type="text"
                        required
                        autoComplete="username"
                        placeholder="wanjiku_ke"
                        value={usernameInput}
                        onChange={(e) => setUsernameInput(e.target.value)}
                        className="w-full pl-9 pr-3 py-2.5 rounded-xl text-white bg-slate-950 border border-slate-800 focus:border-[#007BFF] outline-none font-medium text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-name" className="block text-xs font-medium text-slate-400 mb-1">
                      Display Name *
                    </label>
                    <input
                      id="reg-name"
                      type="text"
                      required
                      autoComplete="name"
                      placeholder="Wanjiku Mwangi"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl text-white bg-slate-950 border border-slate-800 focus:border-[#007BFF] outline-none font-medium text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-password" className="block text-xs font-medium text-slate-400 mb-1">
                    Password *
                  </label>
                  <div className="relative">
                    <input
                      id="reg-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      placeholder="At least 6 characters"
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      className="w-full pl-3.5 pr-11 py-2.5 rounded-xl text-white bg-slate-950 border border-slate-800 focus:border-[#007BFF] outline-none font-medium text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-white"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-email" className="block text-xs font-medium text-slate-400 mb-1">
                    Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="reg-email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2.5 rounded-xl text-white bg-slate-950 border border-slate-800 focus:border-[#007BFF] outline-none font-medium text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="reg-phone" className="block text-xs font-medium text-slate-400 mb-1">
                      Phone
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="reg-phone"
                        type="tel"
                        autoComplete="tel"
                        placeholder="+254 712 345 678"
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        className="w-full pl-9 pr-3 py-2.5 rounded-xl text-white bg-slate-950 border border-slate-800 focus:border-[#007BFF] outline-none font-medium text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="reg-location" className="block text-xs font-medium text-slate-400 mb-1">
                      Location
                    </label>
                    <div className="relative">
                      <MapPin className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="reg-location"
                        type="text"
                        placeholder="Nairobi, KE"
                        value={locationInput}
                        onChange={(e) => setLocationInput(e.target.value)}
                        className="w-full pl-9 pr-3 py-2.5 rounded-xl text-white bg-slate-950 border border-slate-800 focus:border-[#007BFF] outline-none font-medium text-sm"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-bio" className="block text-xs font-medium text-slate-400 mb-1">
                    Bio
                  </label>
                  <input
                    id="reg-bio"
                    type="text"
                    maxLength={200}
                    placeholder="Short intro about you (optional)"
                    value={bioInput}
                    onChange={(e) => setBioInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl text-white bg-slate-950 border border-slate-800 focus:border-[#007BFF] outline-none font-medium text-sm"
                  />
                </div>

                {activeError && (
                  <p className="text-rose-400 text-xs font-medium text-center">{activeError}</p>
                )}

                <button
                  type="submit"
                  className="w-full min-h-[48px] py-3.5 px-6 bg-[#007BFF] hover:bg-blue-600 text-white font-semibold text-sm rounded-2xl shadow-lg transition-all active:scale-[0.99] flex items-center justify-center gap-2"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>Create Profile & Sign In</span>
                </button>
              </form>
            )}

            {authMode === 'signin' && (
              <form onSubmit={handleSignInSubmit} className="space-y-4">
                <div>
                  <label htmlFor="signin-username" className="block text-xs font-medium text-slate-400 mb-1.5">
                    Username
                  </label>
                  <div className="relative">
                    <AtSign className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="signin-username"
                      type="text"
                      required
                      autoComplete="username"
                      placeholder="Enter your @username"
                      value={usernameInput}
                      onChange={(e) => setUsernameInput(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 rounded-2xl text-white bg-slate-950 border border-slate-800 focus:border-[#007BFF] outline-none font-semibold text-sm transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="signin-password" className="block text-xs font-medium text-slate-400 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="signin-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      className="w-full pl-4 pr-11 py-3 rounded-2xl text-white bg-slate-950 border border-slate-800 focus:border-[#007BFF] outline-none font-semibold text-sm transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-white"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {activeError && (
                  <p className="text-rose-400 text-xs font-medium text-center">{activeError}</p>
                )}

                <button
                  type="submit"
                  className="w-full min-h-[48px] py-3.5 px-6 bg-[#007BFF] hover:bg-blue-600 text-white font-semibold text-sm rounded-2xl shadow-lg transition-all active:scale-[0.99] flex items-center justify-center gap-2"
                >
                  <span>Sign In</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <p className="text-[11px] text-slate-400 text-center">
                  Your session stays active automatically so you will not have to re-enter details.
                </p>
              </form>
            )}

            {authMode === 'guest' && (
              <form onSubmit={handleGuestSubmit} className="space-y-4">
                <div className="flex justify-center">
                  <div className="relative">
                    <img
                      src={avatarUrl}
                      width={80}
                      height={80}
                      alt="Profile avatar preview"
                      referrerPolicy="no-referrer"
                      className="w-20 h-20 rounded-2xl bg-slate-800 border border-slate-700 object-cover"
                    />
                    <div className="absolute -bottom-2 -right-2 flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setCustomAvatar(true);
                          setAvatarUrl(getDefaultAvatar(String(Math.random())));
                        }}
                        aria-label="Randomize avatar"
                        className="w-8 h-8 bg-slate-800 hover:bg-slate-700 text-white rounded-xl border border-slate-700 flex items-center justify-center shadow-md transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        aria-label="Upload avatar photo"
                        className="w-8 h-8 bg-[#007BFF] hover:bg-blue-600 text-white rounded-xl flex items-center justify-center shadow-md transition-colors"
                      >
                        <Camera className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="nickname-input" className="block text-xs font-medium text-slate-400 mb-1.5">
                    Guest display nickname
                  </label>
                  <input
                    id="nickname-input"
                    type="text"
                    placeholder="Enter a nickname"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full px-4 py-3 rounded-2xl text-white bg-slate-950 border border-slate-800 focus:border-[#007BFF] outline-none font-semibold text-sm transition-colors"
                  />
                </div>

                {activeError && (
                  <p className="text-rose-400 text-xs font-medium text-center">{activeError}</p>
                )}

                <button
                  type="submit"
                  className="w-full min-h-[48px] py-3.5 px-6 bg-[#007BFF] hover:bg-blue-600 text-white font-semibold text-sm rounded-2xl shadow-lg transition-all active:scale-[0.99] flex items-center justify-center gap-2"
                >
                  <span>Start Guest Session</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            {authMode !== 'guest' && (
              <div className="pt-2 border-t border-slate-800 text-center">
                <button
                  type="button"
                  onClick={() => switchAuthMode('guest')}
                  className="text-xs font-medium text-slate-400 hover:text-white transition-colors"
                >
                  Or continue as guest without registering
                </button>
              </div>
            )}
          </div>

          <div className="mt-4 flex justify-center">
            <PWAInstallButton variant="compact" />
          </div>
        </div>

        <input
          type="file"
          ref={fileInputRef}
          className="hidden"
          accept="image/*"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) {
              setCustomAvatar(true);
              setAvatarUrl(await fileToBase64(file));
            }
          }}
        />
      </div>
    );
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
    }
  };

  const renderSidebarContent = (collapsed: boolean, isMobileDrawer: boolean) => (
    <div className={`flex flex-col h-full ${t.card}`}>
      {/* Top Row: Collapse Toggle (desktop) or Close (mobile) + Profile */}
      <div className={`p-3 border-b ${t.border} shrink-0`}>
        <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between'} mb-3`}>
          {!collapsed && (
            <span className={`text-xs font-semibold ${t.muted} px-1`}>Account</span>
          )}
          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setShowMobileDrawer(false)}
              aria-label="Close sidebar"
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl ${
                t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
              } ${t.text}`}
            >
              <X className="w-5 h-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsRailCollapsed((prev) => !prev)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl ${
                t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
              } ${t.text} transition-colors`}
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
            setShowSettings(true);
          }}
          title={
            collapsed
              ? `${currentUser.name}${currentUser.username ? ` (@${currentUser.username})` : ''}${currentUser.location ? ` · ${currentUser.location}` : ''}`
              : 'Edit profile & preferences'
          }
          className={`w-full flex items-center ${collapsed ? 'justify-center' : 'gap-3 px-1'} py-1.5 rounded-xl ${
            t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
          } text-left transition-colors`}
        >
          <img
            src={currentUser.avatarUrl || getDefaultAvatar(currentUser.name)}
            width={40}
            height={40}
            referrerPolicy="no-referrer"
            className={`w-10 h-10 rounded-full border ${t.border} bg-slate-200 object-cover shrink-0`}
            alt={currentUser.name}
          />
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-bold truncate ${t.text}`}>{currentUser.name}</p>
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

      {/* Workspace Navigation */}
      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto p-2 space-y-1">
        {!collapsed && (
          <p className={`px-2.5 pt-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider ${t.muted}`}>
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
              className={`w-full min-h-[44px] flex items-center ${
                collapsed ? 'justify-center px-0' : 'gap-3 px-2.5'
              } py-2 rounded-xl transition-colors text-left ${
                action.active
                  ? 'bg-[var(--cheza-accent-soft,rgba(0,123,255,0.12))] text-[var(--cheza-accent,#007BFF)]'
                  : `${t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'} ${t.text}`
              }`}
            >
              <span className={`relative w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${action.accent}`}>
                <Icon className="w-4 h-4" />
                {collapsed && action.badge > 0 && (
                  <span
                    className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full text-white text-[9px] font-bold flex items-center justify-center"
                    style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                  >
                    {action.badge > 9 ? '9+' : action.badge}
                  </span>
                )}
              </span>
              {!collapsed && (
                <span className="flex-1 min-w-0 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate whitespace-nowrap">{action.label}</span>
                  {action.badge > 0 && (
                    <span
                      className="min-w-[20px] h-5 px-1.5 rounded-full text-white text-[10px] font-bold tabular-nums flex items-center justify-center shrink-0"
                      style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                    >
                      {action.badge > 99 ? '99+' : action.badge}
                    </span>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom: Install, Quiet Hours, Update Check & Preferences */}
      <div className={`p-2 border-t ${t.border} space-y-1 shrink-0`}>
        {!collapsed && (
          <div className="px-1.5 pb-1">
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
          className={`w-full min-h-[44px] flex items-center ${
            collapsed ? 'justify-center px-0' : 'gap-3 px-2.5'
          } py-2 rounded-xl ${
            prefs.quietHoursEnabled
              ? 'bg-amber-500/12 text-amber-500'
              : `${t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'} ${t.text}`
          } transition-colors text-left`}
        >
          <span
            className={`relative w-9 h-9 rounded-xl ${
              prefs.quietHoursEnabled
                ? 'bg-amber-500 text-white'
                : `${t.surface} ${t.muted}`
            } flex items-center justify-center shrink-0`}
          >
            <Moon className="w-4 h-4" />
            {prefs.quietHoursEnabled && collapsed && (
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-white" />
            )}
          </span>
          {!collapsed && (
            <span className="flex-1 min-w-0 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold truncate whitespace-nowrap">Quiet hours</span>
              <span
                className={`w-8 h-[18px] rounded-full transition-colors relative shrink-0 ${
                  prefs.quietHoursEnabled
                    ? 'bg-amber-500'
                    : t.isDark
                      ? 'bg-white/15'
                      : 'bg-slate-300'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
                    prefs.quietHoursEnabled ? 'translate-x-3.5' : 'translate-x-0'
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
          className={`w-full min-h-[44px] flex items-center ${
            collapsed ? 'justify-center px-0' : 'gap-3 px-2.5'
          } py-2 rounded-xl ${
            updateAvailable
              ? 'bg-blue-500/10 hover:bg-blue-500/15'
              : `${t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'} ${t.text}`
          } transition-colors text-left disabled:opacity-60`}
          style={updateAvailable ? { color: 'var(--cheza-accent, #007BFF)' } : undefined}
        >
          <span
            className={`relative w-9 h-9 rounded-xl ${
              updateAvailable ? 'text-white' : `${t.surface} ${t.muted}`
            } flex items-center justify-center shrink-0`}
            style={updateAvailable ? { backgroundColor: 'var(--cheza-accent, #007BFF)' } : undefined}
          >
            <RefreshCw
              className={`w-4 h-4 ${isChecking || isUpdating ? 'animate-spin' : ''}`}
            />
            {updateAvailable && collapsed && (
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white" />
            )}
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
              {updateAvailable && (
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                />
              )}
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
          className={`w-full min-h-[44px] flex items-center ${
            collapsed ? 'justify-center px-0' : 'gap-3 px-2.5'
          } py-2 rounded-xl ${t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'} transition-colors text-left ${t.text}`}
        >
          <span className={`w-9 h-9 rounded-xl ${t.surface} flex items-center justify-center shrink-0 ${t.muted}`}>
            <SettingsIcon className="w-4 h-4" />
          </span>
          {!collapsed && (
            <span className="text-xs font-semibold truncate whitespace-nowrap">Preferences</span>
          )}
        </button>
      </div>
    </div>
  );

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
        className={`hidden md:flex flex-col shrink-0 h-full border-r ${t.border} transition-[width] duration-200 overflow-hidden`}
        // Width lives inline rather than in w-[68px]/w-[224px] classes: one source of truth for
        // the two states, and readable without inspecting the generated stylesheet. Note that a
        // computed width sampled while this transition runs can look stuck — automated browsers
        // suspend CSS transitions, so measure with transition disabled.
        style={{ width: isRailCollapsed ? 68 : 224 }}
      >
        {renderSidebarContent(isRailCollapsed, false)}
      </aside>

      {/* Telegram-style Mobile Slide-over Drawer (< md) */}
      {showMobileDrawer && (
        <div
          className="fixed inset-0 z-50 md:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation drawer"
        >
          <div
            onClick={() => setShowMobileDrawer(false)}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
            aria-hidden="true"
          />
          <div className={`relative z-10 w-[290px] max-w-[84vw] h-full shadow-2xl border-r ${t.border}`}>
            {renderSidebarContent(false, true)}
          </div>
        </div>
      )}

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
            className={`relative min-w-[44px] min-h-[44px] -ml-1.5 flex items-center justify-center rounded-xl ${
              t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
            } transition-colors ${t.text}`}
          >
            <Menu className="w-5 h-5" />
            {updateAvailable && (
              <span
                aria-hidden="true"
                className={`md:hidden absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full ring-2 ${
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
            className={`relative min-w-[44px] min-h-[44px] -mr-1.5 flex items-center justify-center rounded-xl ${
              t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
            } transition-colors ${t.text}`}
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span
                aria-hidden="true"
                className={`absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full ring-2 ${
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
          className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain pb-24"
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
                  className={`flex items-center gap-2 rounded-full px-3.5 py-2 ${t.input} border ${t.border} transition-colors`}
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
                      className={`w-6 h-6 rounded-full flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 ${t.muted}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Interactive Filter Chips */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5" role="group" aria-label="Filter chats">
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
                        className={`h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap transition-all shrink-0 border ${
                          selected
                            ? 'text-white border-transparent shadow-sm'
                            : `${t.surface} ${t.border} ${t.muted} hover:opacity-90`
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
                          <p className={`text-xs font-bold truncate ${t.text}`}>
                            @{friend.username}
                          </p>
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
                                        <div className="flex items-baseline gap-1.5 min-w-0">
                                          <p className={`text-sm font-semibold truncate ${t.text}`}>
                                            {person.name}
                                          </p>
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
                                    <p className={`text-sm font-semibold truncate ${t.text}`}>{friend.name}</p>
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

        {/* Restyled Floating Action Button -> Opens Start / Join Quick Actions Sheet */}
        <motion.button
          type="button"
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.92 }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
          onClick={() => {
            triggerHaptic('light');
            setShowQuickActionsSheet(true);
          }}
          aria-label="New conversation, group, or join with code"
          title="Start or join"
          className="absolute right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 w-14 h-14 rounded-full text-white flex items-center justify-center ring-1 ring-white/25 overflow-hidden group"
          style={{
            backgroundColor: 'var(--cheza-accent, #007BFF)',
            boxShadow: '0 12px 28px -6px var(--cheza-accent-glow, rgba(0, 123, 255, 0.55))',
          }}
        >
          <span
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-br from-white/25 via-transparent to-black/20 pointer-events-none"
          />
          <Plus className="relative w-6 h-6 stroke-[2.4] transition-transform duration-200 group-hover:rotate-90" />
        </motion.button>

        {/* Bottom Tab Bar (Chats, Calls, Live, Friends with pill highlight & safe-area-inset-bottom) */}
        <nav
          aria-label="Main sections"
          className={`shrink-0 z-20 ${t.card} border-t ${t.border} px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]`}
        >
          <div className="grid grid-cols-4 gap-1">
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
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
                  className={`min-h-[46px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                    isActive ? '' : `${t.muted} hover:opacity-85`
                  }`}
                  style={isActive ? { color: 'var(--cheza-accent, #007BFF)' } : undefined}
                >
                  <span
                    className={`relative px-3 py-1 rounded-full flex items-center justify-center transition-colors ${
                      isActive ? 'bg-[var(--cheza-accent-soft,rgba(0,123,255,0.14))]' : ''
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {tab.badge > 0 && (
                      <span
                        className={`absolute -top-1 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full text-white text-[9px] font-bold tabular-nums flex items-center justify-center ${
                          tab.id === 'broadcasts' || tab.id === 'calls' ? 'bg-rose-500' : ''
                        }`}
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
            })}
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
              className={`w-full sm:max-w-md ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} shadow-2xl p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]`}
            >
              <div className={`sm:hidden w-10 h-1.5 ${t.isDark ? 'bg-slate-700' : 'bg-slate-300'} rounded-full mx-auto mb-3`} />
              <div className="flex items-center justify-between mb-3.5 px-1">
                <div>
                  <h2 className={`text-sm font-extrabold tracking-tight ${t.text}`}>Start or join</h2>
                  <p className={`text-[11px] ${t.muted}`}>Create a room or enter an invite code</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowQuickActionsSheet(false)}
                  aria-label="Close actions"
                  className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl ${
                    t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
                  } ${t.muted}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {quickActions.map((action) => {
                  const Icon = action.icon;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        handleActionClick(action.id);
                      }}
                      className={`group min-h-[100px] p-3.5 rounded-2xl ${t.surface} border ${t.border} hover:border-[var(--cheza-accent-line,rgba(0,123,255,0.4))] text-left flex flex-col justify-between gap-2.5 transition-all active:scale-[0.98]`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className={`w-9 h-9 rounded-xl flex items-center justify-center ${action.accent}`}>
                          <Icon className="w-4 h-4" />
                        </span>
                        <ArrowRight className={`w-3.5 h-3.5 opacity-0 group-hover:opacity-70 transition-opacity ${t.muted}`} />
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
            theme={theme}
            onInitializeTip={initializeTip}
            onClose={() => setTipTarget(null)}
          />
        )}
      </AnimatePresence>

      {selectedHomeProfileId && (
        <ChatProfileModal
          userId={selectedHomeProfileId}
          onClose={() => setSelectedHomeProfileId(null)}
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

      {showSettings && <Settings onClose={() => setShowSettings(false)} />}
      {showNotifications && <NotificationCenter onClose={() => setShowNotifications(false)} />}
    </div>
  );
};
