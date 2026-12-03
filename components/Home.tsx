import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Bell,
  Camera,
  Check,
  Clock,
  Eye,
  EyeOff,
  Hash,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  Settings as SettingsIcon,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../context/NotificationContext';
import { CallData, MessageType, Room, RoomType } from '../types';
import { THEMES } from '../constants';
import { LoadingScreen } from './LoadingScreen';
import { Settings } from './Settings';
import { NotificationCenter } from './NotificationCenter';
import { PWAInstallButton } from './PWAInstallButton';
import { getDefaultAvatarUrl, resolveAvatarUrl } from '../utils/avatar';
import { formatLastSeen } from '../utils/presence';
import { useAppUpdate } from '../utils/appUpdater';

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

function formatChatListPreview(room: Room, currentUserId?: string): string {
  const msg = room.lastMessage;
  if (!msg) {
    return room.isDirect ? 'Say hello to start chatting' : `No messages yet · ${room.id}`;
  }

  let body = '';
  if (msg.isSpoiler) {
    body = 'Hidden spoiler message';
  } else {
    switch (msg.type) {
      case MessageType.IMAGE:
        body = msg.meta?.caption ? `📷 Photo: ${msg.meta.caption}` : '📷 Photo';
        break;
      case MessageType.VIDEO:
        body = msg.meta?.caption ? `🎬 Video: ${msg.meta.caption}` : '🎬 Video';
        break;
      case MessageType.AUDIO: {
        const dur = msg.meta?.file?.durationSec;
        if (typeof dur === 'number' && dur > 0) {
          const mins = Math.floor(dur / 60);
          const secs = Math.round(dur % 60);
          body = `🎤 Voice note (${mins}:${String(secs).padStart(2, '0')})`;
        } else {
          body = '🎤 Voice note';
        }
        break;
      }
      case MessageType.FILE:
        body = `📎 ${msg.meta?.file?.name || 'Attachment'}`;
        break;
      case MessageType.GIF:
        body = 'GIF';
        break;
      case MessageType.STICKER:
        body = 'Sticker';
        break;
      case MessageType.POLL: {
        try {
          const parsed = JSON.parse(msg.content);
          body = parsed?.question ? `📊 Poll: ${parsed.question}` : '📊 Poll';
        } catch {
          body = '📊 Poll';
        }
        break;
      }
      case MessageType.TRIVIA:
        body = '🎯 Trivia challenge';
        break;
      case MessageType.SPLIT:
        body = '💸 Bill split';
        break;
      case MessageType.ICEBREAKER:
        body = '✨ Icebreaker';
        break;
      case MessageType.SOUNDBOARD:
        body = '🔊 Sound cue';
        break;
      case MessageType.DUEL:
        body = '⚔️ Quick duel';
        break;
      case MessageType.TIMER:
        body = '⏱️ Timer';
        break;
      case MessageType.CALL: {
        try {
          const call = JSON.parse(msg.content) as CallData;
          const mediaLabel = call.kind === 'video' ? 'video' : 'voice';
          if (call.outcome === 'missed') {
            body =
              msg.senderId === currentUserId
                ? `Unanswered ${mediaLabel} call`
                : `Missed ${mediaLabel} call`;
          } else if (call.outcome === 'declined') {
            body = `Declined ${mediaLabel} call`;
          } else {
            body = call.kind === 'video' ? 'Video call' : 'Voice call';
          }
        } catch {
          body = 'Call';
        }
        break;
      }
      default:
        body = msg.content.replace(/\s+/g, ' ').trim();
        break;
    }
  }

  if (msg.type === MessageType.SYSTEM || msg.type === MessageType.CALL) {
    return body || 'New update';
  }

  if (msg.senderId === currentUserId) {
    return `You: ${body}`;
  }

  if (!room.isDirect) {
    const senderLabel = msg.senderUsername
      ? `@${msg.senderUsername}`
      : (msg.senderName || 'Someone').split(/\s+/)[0];
    return `${senderLabel}: ${body}`;
  }

  return body;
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
    registerAccount,
    signIn,
    login,
    createRoom,
    joinRoom,
    prefetchRoom,
    joiningRoomCode,
    sendFriendRequest,
    respondToFriendRequest,
    openFriendChat,
    requestJoinRoom,
    isConnecting,
    connectionError,
    theme,
  } = useApp();
  const { unreadCount, notify } = useNotifications();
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
  const [showMobileDrawer, setShowMobileDrawer] = useState(false);
  const [isRailCollapsed, setIsRailCollapsed] = useState(false);
  const [showQuickActionsSheet, setShowQuickActionsSheet] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createRoomType, setCreateRoomType] = useState<RoomType>(RoomType.PRIVATE);

  const [showSettings, setShowSettings] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [friendUsernameInput, setFriendUsernameInput] = useState('');
  const [friendError, setFriendError] = useState<string | null>(null);
  const [friendBusyId, setFriendBusyId] = useState<string | null>(null);

  // Room creation modal state
  const [roomNameInput, setRoomNameInput] = useState('');
  const [broadcastOnCreate, setBroadcastOnCreate] = useState(false);
  const [approvalOnCreate, setApprovalOnCreate] = useState(true);
  const [broadcastNoteInput, setBroadcastNoteInput] = useState('');

  // Permission knock state
  const [knockRoomId, setKnockRoomId] = useState<string | null>(null);
  const [knockMessage, setKnockMessage] = useState('');
  const [sendingRequestId, setSendingRequestId] = useState<string | null>(null);
  const [refreshingLive, setRefreshingLive] = useState(false);

  const [avatarUrl, setAvatarUrl] = useState(() => getDefaultAvatar('guest'));
  const [customAvatar, setCustomAvatar] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 15_000);
    return () => window.clearInterval(timer);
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
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showCreateModal) setShowCreateModal(false);
      else if (showQuickActionsSheet) setShowQuickActionsSheet(false);
      else if (showMobileDrawer) setShowMobileDrawer(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCreateModal, showQuickActionsSheet, showMobileDrawer]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recentRooms;
    return recentRooms.filter((room) => {
      const nameMatch = room.name.toLowerCase().includes(q);
      const idMatch = room.id.toLowerCase().includes(q);
      const friendNameMatch = room.directParticipant?.name?.toLowerCase().includes(q);
      const friendUserMatch = room.directParticipant?.username?.toLowerCase().includes(q);
      const noteMatch = room.broadcastNote?.toLowerCase().includes(q);
      const lastMsgMatch = room.lastMessage?.content?.toLowerCase().includes(q);
      return Boolean(nameMatch || idMatch || friendNameMatch || friendUserMatch || noteMatch || lastMsgMatch);
    });
  }, [recentRooms, searchQuery]);

  const t = THEMES[theme];

  if (isRestoringSession && !currentUser) {
    return <LoadingScreen message="Restoring your profile..." />;
  }

  if (isConnecting && !currentUser) {
    return (
      <LoadingScreen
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
    createRoom(createRoomType, {
      name: roomNameInput.trim() || undefined,
      isBroadcast: broadcastOnCreate,
      requiresApproval: broadcastOnCreate ? approvalOnCreate : false,
      broadcastNote: broadcastOnCreate ? broadcastNoteInput.trim() : '',
    });
    setShowCreateModal(false);
    setRoomNameInput('');
    setBroadcastNoteInput('');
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

  const sidebarActions = [
    {
      id: 'private' as const,
      label: 'New Private Session',
      shortHint: 'Invite-only 1:1 or small room',
      icon: Lock,
      accent: 'bg-blue-500/15 text-[#007BFF]',
    },
    {
      id: 'group' as const,
      label: 'Create Group',
      shortHint: 'Multi-member chat & games',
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

      {/* Actions */}
      <nav aria-label="Workspace actions" className="flex-1 overflow-y-auto p-2 space-y-1">
        {!collapsed && (
          <p className={`px-2.5 pt-1 pb-1.5 text-[11px] font-semibold ${t.muted}`}>Actions</p>
        )}
        {sidebarActions.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.id}
              type="button"
              onClick={() => handleActionClick(action.id)}
              title={action.label}
              aria-label={action.label}
              className={`w-full min-h-[44px] flex items-center ${
                collapsed ? 'justify-center px-0' : 'gap-3 px-2.5'
              } py-2 rounded-xl ${t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'} transition-colors text-left ${t.text}`}
            >
              <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${action.accent}`}>
                <Icon className="w-4 h-4" />
              </span>
              {!collapsed && (
                <span className="text-xs font-semibold truncate whitespace-nowrap">{action.label}</span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom: Install, Update Check & Preferences */}
      <div className={`p-2 border-t ${t.border} space-y-1 shrink-0`}>
        {!collapsed && (
          <div className="px-1.5 pb-1">
            <PWAInstallButton variant="compact" />
          </div>
        )}
        <button
          type="button"
          disabled={isChecking || isUpdating}
          onClick={async () => {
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
              ? 'bg-[#007BFF]/10 text-[#007BFF] hover:bg-[#007BFF]/15'
              : `${t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'} ${t.text}`
          } transition-colors text-left disabled:opacity-60`}
        >
          <span
            className={`relative w-9 h-9 rounded-xl ${
              updateAvailable ? 'bg-[#007BFF] text-white' : `${t.surface} ${t.muted}`
            } flex items-center justify-center shrink-0`}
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
                <span className="w-2 h-2 rounded-full bg-[#007BFF] shrink-0" />
              )}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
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
    { id: 'join' as const, label: 'Join', icon: Hash, badge: 0 },
    { id: 'friends' as const, label: 'Friends', icon: UserPlus, badge: incomingFriendRequests.length },
  ];

  return (
    <div className={`flex h-full min-h-0 min-w-0 w-full ${t.bg} overflow-hidden relative`}>
      {/* Persistent Collapsible Sidebar Rail on Desktop (md+) */}
      <aside
        aria-label="Primary sidebar"
        className={`hidden md:flex flex-col shrink-0 h-full border-r ${t.border} transition-[width] duration-200 overflow-hidden ${
          isRailCollapsed ? 'w-[68px]' : 'w-[224px]'
        }`}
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

      {/* Main Column: Header + Search + Scrollable Content + Bottom Tab Bar */}
      <div className="flex-1 lg:flex-none flex flex-col min-w-0 min-h-0 h-full relative lg:w-[300px] xl:w-[350px]">
        {/* Compact Header */}
        <header
          className={`px-3 sm:px-4 h-14 border-b ${t.border} ${t.card} flex items-center justify-between gap-3 shrink-0 z-20`}
        >
          <button
            type="button"
            onClick={() => {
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
                className={`md:hidden absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full bg-[#007BFF] ring-2 ${
                  t.isDark ? 'ring-[#131C2E]' : 'ring-white'
                }`}
              />
            )}
          </button>

          <h1 className={`text-base font-extrabold tracking-tight whitespace-nowrap ${t.text}`}>
            ChezaDM
          </h1>

          <button
            type="button"
            onClick={() => setShowNotifications(true)}
            aria-label={unreadCount > 0 ? `Open notifications (${unreadCount} unread)` : 'Open notifications'}
            className={`relative min-w-[44px] min-h-[44px] -mr-1.5 flex items-center justify-center rounded-xl ${
              t.isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
            } transition-colors ${t.text}`}
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span
                aria-hidden="true"
                className={`absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full bg-[#007BFF] ring-2 ${
                  t.isDark ? 'ring-[#131C2E]' : 'ring-white'
                }`}
              />
            )}
          </button>
        </header>

        {/* Rounded Search Bar (on Chats view) */}
        {activeTab === 'main' && (
          <div className={`px-3 sm:px-4 py-2.5 border-b ${t.border} ${t.card} shrink-0`}>
            <div
              className={`flex items-center gap-2 rounded-full px-3.5 py-2 ${t.input} border ${t.border} focus-within:border-[#007BFF] transition-colors`}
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
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className={`w-6 h-6 rounded-full flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 ${t.muted}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto pb-20">
          {/* TAB 1: CHATS (WhatsApp-style flat conversation rows, hairline dividers, no cards) */}
          {activeTab === 'main' && (
            <div>
              {recentRooms.length === 0 ? (
                <div className="px-6 py-14 text-center flex flex-col items-center">
                  <div className={`w-12 h-12 rounded-2xl ${t.surface} flex items-center justify-center mb-3`}>
                    <MessageCircle className="w-6 h-6 text-[#007BFF]" />
                  </div>
                  <p className={`text-sm font-bold ${t.text}`}>No conversations yet</p>
                  <p className={`text-xs mt-1 max-w-xs ${t.muted}`}>
                    Tap the + button below to start a private session, create a group, or join with a code.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowQuickActionsSheet(true)}
                    className="mt-4 min-h-[44px] px-5 rounded-full bg-[#007BFF] hover:bg-blue-600 text-white text-xs font-semibold flex items-center gap-2 transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Start a conversation</span>
                  </button>
                </div>
              ) : filteredConversations.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <p className={`text-sm font-semibold ${t.text}`}>No matching chats</p>
                  <p className={`text-xs mt-1 ${t.muted}`}>
                    Try another name, @username, or 6-character room code.
                  </p>
                </div>
              ) : (
                <div className={`divide-y ${t.isDark ? 'divide-slate-800/70' : 'divide-slate-200/70'}`}>
                  {filteredConversations.map((room) => {
                    const unread = unreadByRoom[room.id] ?? room.unreadCount ?? 0;
                    const isUnread = unread > 0;
                    const isActive = currentRoom?.id === room.id;
                    const online = room.onlineCount || 0;
                    const isDirectOnline = Boolean(room.directParticipant?.isOnline);
                    const displayTitle = room.isDirect
                      ? room.directParticipant?.username
                        ? `@${room.directParticipant.username}`
                        : room.directParticipant?.name || room.name
                      : room.name;
                    const friendSeed =
                      room.directParticipant?.username ||
                      room.directParticipant?.id ||
                      room.directParticipant?.name ||
                      room.name;
                    const directAvatarSrc = resolveAvatarUrl(room.directParticipant?.avatarUrl, friendSeed);
                    const activityTs = room.lastMessage?.timestamp || room.createdAt;
                    const formattedTime = formatConversationTimestamp(activityTs);
                    const messageSnippet = formatChatListPreview(room, currentUser?.id);
                    const directStatusLabel = isDirectOnline
                      ? 'Online'
                      : formatLastSeen(room.directParticipant?.lastSeen, nowTick);

                    return (
                      <button
                        key={room.id}
                        type="button"
                        onMouseEnter={() => prefetchRoom(room.id)}
                        onFocus={() => prefetchRoom(room.id)}
                        onPointerDown={() => prefetchRoom(room.id)}
                        onClick={() => joinRoom(room.id)}
                        className={`w-full min-h-[70px] px-4 py-3 flex items-center gap-3.5 text-left transition-colors ${
                          isActive
                            ? t.surface
                            : t.isDark
                              ? 'hover:bg-white/[0.03]'
                              : 'hover:bg-black/[0.03]'
                        }`}
                      >
                        {/* Avatar: Profile picture for friends, Users icon for groups, Lock for private rooms + Online Dot */}
                        <div className="relative shrink-0">
                          {room.isDirect ? (
                            <img
                              src={directAvatarSrc}
                              width={48}
                              height={48}
                              referrerPolicy="no-referrer"
                              alt={displayTitle}
                              onError={(e) => {
                                if (e.currentTarget.dataset.fallbackApplied) return;
                                e.currentTarget.dataset.fallbackApplied = '1';
                                e.currentTarget.src = getDefaultAvatarUrl(friendSeed);
                              }}
                              className={`w-12 h-12 rounded-full object-cover ${t.surface}`}
                            />
                          ) : (
                            <div
                              className={`w-12 h-12 rounded-full flex items-center justify-center ${
                                room.type === RoomType.PRIVATE
                                  ? 'bg-blue-500/15 text-[#007BFF]'
                                  : `bg-emerald-500/15 ${t.isDark ? 'text-emerald-400' : 'text-emerald-600'}`
                              }`}
                            >
                              {room.type === RoomType.PRIVATE ? (
                                <Lock className="w-5 h-5" />
                              ) : (
                                <Users className="w-5 h-5" />
                              )}
                            </div>
                          )}

                          {/* Live Online / Broadcast Dot */}
                          {room.isBroadcast ? (
                            <span
                              title="Live broadcast"
                              className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-rose-500 ring-2 ${
                                t.isDark ? 'ring-[#0B111E]' : 'ring-white'
                              }`}
                            />
                          ) : room.isDirect ? (
                            isDirectOnline ? (
                              <span
                                title="Online"
                                className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-emerald-500 ring-2 ${
                                  t.isDark ? 'ring-[#0B111E]' : 'ring-white'
                                }`}
                              />
                            ) : (
                              <span
                                title={formatLastSeen(room.directParticipant?.lastSeen, nowTick)}
                                className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full ${
                                  t.isDark ? 'bg-slate-600 ring-[#0B111E]' : 'bg-slate-300 ring-white'
                                } ring-2`}
                              />
                            )
                          ) : online > 0 ? (
                            <span
                              title={`${online} online`}
                              className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-emerald-500 ring-2 ${
                                t.isDark ? 'ring-[#0B111E]' : 'ring-white'
                              }`}
                            />
                          ) : (
                            <span
                              title="Offline"
                              className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full ${
                                t.isDark ? 'bg-slate-600 ring-[#0B111E]' : 'bg-slate-300 ring-white'
                              } ring-2`}
                            />
                          )}
                        </div>

                        {/* Middle: Line 1 (Title + Compact Status/Expiry Tag + Timestamp) & Line 2 (Last Message Snippet + Unread Count) */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <p
                                className={`text-[15px] truncate ${
                                  isUnread ? 'font-bold' : 'font-semibold'
                                } ${t.text}`}
                              >
                                {displayTitle}
                              </p>
                              {room.isDirect ? (
                                <span
                                  title={`${directStatusLabel} · 48h expiry`}
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] leading-none font-medium max-w-[140px] truncate shrink-0 border ${
                                    isDirectOnline
                                      ? t.isDark
                                        ? 'bg-emerald-500/12 text-emerald-400 border-emerald-500/25'
                                        : 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20'
                                      : t.isDark
                                        ? 'bg-white/[0.05] text-slate-400 border-white/10'
                                        : 'bg-slate-100 text-slate-500 border-slate-200/80'
                                  }`}
                                >
                                  <span className="truncate">{directStatusLabel}</span>
                                  <span aria-hidden="true" className="opacity-60">·</span>
                                  <span className="shrink-0">48h</span>
                                </span>
                              ) : (
                                <span
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] leading-none font-medium shrink-0 border ${
                                    room.isBroadcast
                                      ? t.isDark
                                        ? 'bg-rose-500/12 text-rose-400 border-rose-500/25'
                                        : 'bg-rose-500/10 text-rose-600 border-rose-500/20'
                                      : t.isDark
                                        ? 'bg-white/[0.05] text-slate-400 border-white/10'
                                        : 'bg-slate-100 text-slate-500 border-slate-200/80'
                                  }`}
                                >
                                  {online > 0 && (
                                    <>
                                      <span className="text-emerald-500 font-semibold">{online} online</span>
                                      <span aria-hidden="true" className="opacity-60">·</span>
                                    </>
                                  )}
                                  <span>{room.type === RoomType.PRIVATE ? 'Private' : 'Group'}</span>
                                  {room.isBroadcast && (
                                    <>
                                      <span aria-hidden="true" className="opacity-60">·</span>
                                      <span className="text-rose-500 font-semibold">Live</span>
                                    </>
                                  )}
                                </span>
                              )}
                            </div>

                            {formattedTime && (
                              <span
                                className={`text-[11px] font-mono tabular-nums shrink-0 ${
                                  isUnread ? 'text-[#007BFF] font-bold' : t.muted
                                }`}
                              >
                                {formattedTime}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2 mt-1">
                            <p
                              className={`text-[13px] leading-snug truncate ${
                                isUnread
                                  ? `font-bold ${t.text}`
                                  : room.lastMessage
                                    ? t.muted
                                    : `${t.muted} italic opacity-80`
                              }`}
                            >
                              {messageSnippet}
                            </p>

                            {isUnread && (
                              <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#007BFF] text-white text-[11px] font-bold tabular-nums flex items-center justify-center shrink-0">
                                {unread > 99 ? '99+' : unread}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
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
                      <div className={`w-12 h-12 rounded-2xl ${t.surface} mx-auto flex items-center justify-center text-[#007BFF]`}>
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
                                  <PhoneIncoming className="w-3.5 h-3.5 text-[#007BFF] shrink-0" />
                                )}
                                <span className="truncate">
                                  {call.kind === 'video' ? 'Video' : 'Voice'} · {durationLabel}
                                </span>
                                {callTime && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono text-[11px] shrink-0">{callTime}</span>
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
                              className={`w-9 h-9 rounded-xl ${t.surface} hover:bg-[#007BFF]/15 text-[#007BFF] flex items-center justify-center transition-colors disabled:opacity-50`}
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
                              className={`w-9 h-9 rounded-xl ${t.surface} hover:bg-[#007BFF]/15 text-[#007BFF] flex items-center justify-center transition-colors disabled:opacity-50`}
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
                          <span
                            title={friend.isOnline ? 'Online' : formatLastSeen(friend.lastSeen, nowTick)}
                            className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ${
                              t.isDark ? 'ring-[#0F172A]' : 'ring-white'
                            } ${friend.isOnline ? 'bg-emerald-500' : t.isDark ? 'bg-slate-600' : 'bg-slate-300'}`}
                          />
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
                            className={`w-9 h-9 rounded-xl ${t.surface} text-[#007BFF] hover:bg-[#007BFF]/15 flex items-center justify-center`}
                          >
                            <Phone className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startDirectCall(friend.id, 'video').catch(() => {})}
                            aria-label={`Video call @${friend.username}`}
                            className={`w-9 h-9 rounded-xl ${t.surface} text-[#007BFF] hover:bg-[#007BFF]/15 flex items-center justify-center`}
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
                                {room.requiresApproval ? ' · Creator approval' : ' · Open'}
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
                              className={`flex-1 px-3 py-2 rounded-xl ${t.input} border ${t.border} focus:border-[#007BFF] outline-none text-xs ${t.text}`}
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleAskPermission(room.id, knockMessage)}
                              className="min-h-[40px] px-3.5 rounded-xl bg-[#007BFF] hover:bg-blue-600 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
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
                                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#007BFF] hover:bg-blue-600 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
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
                  className={`w-full px-4 py-3.5 rounded-xl ${t.input} border ${t.border} focus:border-[#007BFF] transition-colors outline-none font-mono font-semibold text-center text-lg tracking-widest ${t.text}`}
                />

                {connectionError && (
                  <p className="text-rose-500 text-xs font-medium text-center">{connectionError}</p>
                )}

                <button
                  type="button"
                  onClick={() => joinRoom(joinId)}
                  disabled={!joinId.trim() || Boolean(joiningRoomCode)}
                  className="w-full min-h-[48px] py-3 px-4 bg-[#007BFF] hover:bg-blue-600 text-white font-semibold text-sm rounded-xl disabled:opacity-40 transition-colors flex items-center justify-center gap-2"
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
                <div className={`${t.card} rounded-2xl p-5 border border-[#007BFF]/40 space-y-3`}>
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-[#007BFF] flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className={`text-sm font-bold ${t.text}`}>Creator permission required</h3>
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
                      <Clock className="w-4 h-4 text-[#007BFF] shrink-0" />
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
                        className={`w-full px-3.5 py-2.5 rounded-xl ${t.input} border ${t.border} focus:border-[#007BFF] outline-none text-xs ${t.text}`}
                      />
                      <button
                        type="button"
                        disabled={sendingRequestId === pendingPermissionRoom.room.id}
                        onClick={() => handleAskPermission(pendingPermissionRoom.room.id, knockMessage)}
                        className="w-full min-h-[44px] py-2.5 px-4 bg-[#007BFF] hover:bg-blue-600 text-white font-semibold text-xs rounded-xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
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

          {/* TAB 4: FRIENDS */}
          {activeTab === 'friends' && (
            <div className="p-3 sm:p-4 space-y-4 animate-pop-in">
              <div className="flex items-center justify-between gap-3 px-1">
                <div>
                  <h2 className={`text-sm font-bold ${t.text}`}>Your friends</h2>
                  <p className={`text-xs ${t.muted}`}>Private chats disappear 48 hours after each message.</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    refreshFriends().catch((err) => setFriendError(err?.message || 'Could not load friends.'))
                  }
                  aria-label="Refresh friends"
                  className={`min-w-[40px] min-h-[40px] rounded-xl ${t.card} border ${t.border} flex items-center justify-center hover:opacity-80 ${t.text}`}
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>

              {friendError && (
                <p role="alert" className="text-rose-500 text-xs font-medium">
                  {friendError}
                </p>
              )}

              {currentUser.isAnonymous ? (
                <div className={`${t.card} rounded-2xl p-4 border ${t.border}`}>
                  <p className={`text-sm font-semibold ${t.text}`}>Create an account to add friends</p>
                  <p className={`text-xs mt-1 ${t.muted}`}>
                    Friends are linked to your username so your requests and chats stay with your account.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowSettings(true)}
                    className="mt-3 min-h-[44px] px-4 rounded-xl bg-[#007BFF] text-white text-xs font-semibold"
                  >
                    Save this guest account
                  </button>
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
                      placeholder="Add by username"
                      aria-label="Friend username"
                      className={`flex-1 min-w-0 min-h-[44px] px-3 rounded-xl ${t.input} border ${t.border} focus:border-[#007BFF] outline-none text-sm ${t.text}`}
                    />
                    <button
                      type="submit"
                      disabled={!friendUsernameInput.trim() || friendBusyId === 'send'}
                      className="min-h-[44px] px-4 rounded-xl bg-[#007BFF] hover:bg-blue-600 text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Send request</span>
                    </button>
                  </form>

                  {incomingFriendRequests.length > 0 && (
                    <section className="space-y-2">
                      <h3 className={`px-1 text-xs font-semibold ${t.muted}`}>Incoming requests</h3>
                      <div
                        className={`${t.card} rounded-2xl border ${t.border} divide-y divide-slate-200/60 dark:divide-slate-800/60 overflow-hidden`}
                      >
                        {incomingFriendRequests.map((request) => (
                          <div key={request.id} className="p-3 sm:p-4 flex items-center gap-3">
                            <img
                              src={request.avatarUrl || getDefaultAvatar(request.name)}
                              width={40}
                              height={40}
                              alt=""
                              className="w-10 h-10 rounded-full object-cover shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <p className={`text-sm font-semibold truncate ${t.text}`}>{request.name}</p>
                              <p className={`text-xs truncate ${t.muted}`}>@{request.username}</p>
                            </div>
                            <div className="flex gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={friendBusyId === request.id}
                                onClick={async () => {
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
                                className="min-w-[40px] min-h-[40px] rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center disabled:opacity-50"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={friendBusyId === request.id}
                                onClick={async () => {
                                  setFriendError(null);
                                  setFriendBusyId(request.id);
                                  try {
                                    await respondToFriendRequest(request.id, 'decline');
                                  } catch (err: any) {
                                    setFriendError(err?.message || 'Could not decline request.');
                                  } finally {
                                    setFriendBusyId(null);
                                  }
                                }}
                                aria-label={`Decline ${request.name}'s friend request`}
                                className={`min-w-[40px] min-h-[40px] rounded-xl ${t.surface} ${t.muted} flex items-center justify-center disabled:opacity-50`}
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  <section className="space-y-2">
                    <h3 className={`px-1 text-xs font-semibold ${t.muted}`}>Friends · {friends.length}</h3>
                    {friends.length === 0 ? (
                      <div className={`${t.card} rounded-2xl p-5 border ${t.border} text-center`}>
                        <p className={`text-sm font-semibold ${t.text}`}>Your friend list is empty</p>
                        <p className={`text-xs mt-1 ${t.muted}`}>
                          Send a request using someone's username to start a private chat.
                        </p>
                      </div>
                    ) : (
                      <div
                        className={`${t.card} rounded-2xl border ${t.border} divide-y divide-slate-200/60 dark:divide-slate-800/60 overflow-hidden`}
                      >
                        {friends.map((friend) => (
                          <div key={friend.id} className="p-3 sm:p-4 flex items-center gap-3">
                            <div className="relative shrink-0">
                              <img
                                src={friend.avatarUrl || getDefaultAvatar(friend.username || friend.name)}
                                width={40}
                                height={40}
                                alt=""
                                className="w-10 h-10 rounded-full object-cover"
                              />
                              <span
                                title={friend.isOnline ? 'Online' : formatLastSeen(friend.lastSeen, nowTick)}
                                className={`absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ${
                                  t.isDark ? 'ring-[#0B111E]' : 'ring-white'
                                } ${
                                  friend.isOnline
                                    ? 'bg-emerald-500'
                                    : t.isDark
                                      ? 'bg-slate-600'
                                      : 'bg-slate-300'
                                }`}
                              />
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
                            <button
                              type="button"
                              disabled={friendBusyId === friend.id}
                              onClick={async () => {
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
                              className="min-h-[40px] px-3 rounded-xl bg-[#007BFF] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {friendBusyId === friend.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <MessageCircle className="w-3.5 h-3.5" />
                              )}
                              <span>{friendBusyId === friend.id ? 'Opening' : 'Chat'}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {outgoingFriendRequests.length > 0 && (
                    <section className="space-y-2">
                      <h3 className={`px-1 text-xs font-semibold ${t.muted}`}>Sent requests</h3>
                      <div
                        className={`${t.card} rounded-2xl border ${t.border} divide-y divide-slate-200/60 dark:divide-slate-800/60 overflow-hidden`}
                      >
                        {outgoingFriendRequests.map((request) => (
                          <div key={request.id} className="px-4 py-3 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className={`text-sm font-semibold truncate ${t.text}`}>{request.name}</p>
                              <p className={`text-xs truncate ${t.muted}`}>@{request.username}</p>
                            </div>
                            <span className={`shrink-0 text-xs ${t.muted}`}>Pending</span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Floating Action Button (bottom-right, above bottom tab bar) */}
        <button
          type="button"
          onClick={() => setShowQuickActionsSheet(true)}
          aria-label="New conversation or broadcast"
          title="Quick actions"
          className="absolute right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 w-14 h-14 rounded-2xl bg-[#007BFF] hover:bg-blue-600 text-white shadow-xl flex items-center justify-center transition-transform active:scale-95"
        >
          <Plus className="w-6 h-6" />
        </button>

        {/* Bottom Tab Bar (Chats, Calls, Live, Join, Friends with pill highlight & safe-area-inset-bottom) */}
        <nav
          aria-label="Main sections"
          className={`shrink-0 z-20 ${t.card} border-t ${t.border} px-1.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]`}
        >
          <div className="grid grid-cols-5 gap-0.5">
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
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
                    isActive ? 'text-[#007BFF]' : `${t.muted} hover:opacity-85`
                  }`}
                >
                  <span
                    className={`relative px-3 py-1 rounded-full flex items-center justify-center transition-colors ${
                      isActive ? 'bg-[#007BFF]/15 text-[#007BFF]' : ''
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {tab.badge > 0 && (
                      <span
                        className={`absolute -top-1 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full text-white text-[9px] font-bold tabular-nums flex items-center justify-center ${
                          tab.id === 'broadcasts' || tab.id === 'calls' ? 'bg-rose-500' : 'bg-[#007BFF]'
                        }`}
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

      {/* FAB Bottom Sheet: 2x2 Grid of Quick Actions */}
      {showQuickActionsSheet && (
        <div
          className="fixed inset-0 z-[210] bg-black/50 backdrop-blur-sm flex items-end justify-center sm:items-center sm:p-4"
          onClick={() => setShowQuickActionsSheet(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Quick actions"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} shadow-2xl p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] animate-slide-up`}
          >
            <div className={`sm:hidden w-10 h-1.5 ${t.isDark ? 'bg-slate-700' : 'bg-slate-300'} rounded-full mx-auto mb-3`} />
            <div className="flex items-center justify-between mb-3 px-1">
              <h2 className={`text-sm font-bold ${t.text}`}>Start or join</h2>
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
              {sidebarActions.map((action) => {
                const Icon = action.icon;
                return (
                  <button
                    key={action.id}
                    type="button"
                    onClick={() => handleActionClick(action.id)}
                    className={`min-h-[96px] p-3.5 rounded-2xl ${t.surface} border ${t.border} hover:border-[#007BFF] text-left flex flex-col justify-between gap-2 transition-colors`}
                  >
                    <span className={`w-9 h-9 rounded-xl flex items-center justify-center ${action.accent}`}>
                      <Icon className="w-4 h-4" />
                    </span>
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
          </div>
        </div>
      )}

      {/* New Private / Group / Broadcast Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-[215] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setShowCreateModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Create room"
        >
          <form
            onSubmit={handleSubmitCreateModal}
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md ${t.card} rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] border ${t.border} shadow-2xl space-y-4 animate-slide-up`}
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
                onClick={() => setCreateRoomType(RoomType.PRIVATE)}
                className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  createRoomType === RoomType.PRIVATE ? `${t.card} ${t.text} shadow-sm` : t.muted
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Private</span>
              </button>
              <button
                type="button"
                onClick={() => setCreateRoomType(RoomType.GROUP)}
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
                className={`w-full px-3.5 py-2.5 rounded-xl ${t.input} border ${t.border} focus:border-[#007BFF] outline-none text-sm font-medium ${t.text}`}
              />
            </div>

            <div className={`p-3.5 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={broadcastOnCreate}
                  onChange={(e) => setBroadcastOnCreate(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#007BFF] rounded"
                />
                <div className="min-w-0">
                  <span className={`text-xs font-semibold block ${t.text}`}>
                    Broadcast active room live
                  </span>
                  <span className={`text-[11px] ${t.muted} block`}>
                    List this room in the Live directory so others can discover and request to join.
                  </span>
                </div>
              </label>

              {broadcastOnCreate && (
                <div className={`pt-2.5 border-t ${t.border} space-y-2.5`}>
                  <label className="flex items-start gap-3 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={approvalOnCreate}
                      onChange={(e) => setApprovalOnCreate(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#007BFF] rounded"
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

                  <input
                    type="text"
                    maxLength={120}
                    placeholder="Short broadcast note or topic (optional)"
                    value={broadcastNoteInput}
                    onChange={(e) => setBroadcastNoteInput(e.target.value)}
                    className={`w-full px-3.5 py-2 rounded-xl ${t.input} border ${t.border} focus:border-[#007BFF] outline-none text-xs font-medium ${t.text}`}
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              className="w-full min-h-[48px] py-3 px-4 bg-[#007BFF] hover:bg-blue-600 text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2"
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
          </form>
        </div>
      )}

      {showSettings && <Settings onClose={() => setShowSettings(false)} />}
      {showNotifications && <NotificationCenter onClose={() => setShowNotifications(false)} />}
    </div>
  );
};
