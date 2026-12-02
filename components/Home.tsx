import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Bell,
  Camera,
  Check,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  Hash,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Settings as SettingsIcon,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../context/NotificationContext';
import { RoomType } from '../types';
import { THEMES } from '../constants';
import { LoadingScreen } from './LoadingScreen';
import { Settings } from './Settings';
import { NotificationCenter } from './NotificationCenter';
import { PWAInstallButton } from './PWAInstallButton';
import { getDefaultAvatarUrl } from '../utils/avatar';

const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
};

const getDefaultAvatar = (seed: string) => getDefaultAvatarUrl(seed);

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
    unreadByRoom,
    registerAccount,
    signIn,
    login,
    createRoom,
    joinRoom,
    sendFriendRequest,
    respondToFriendRequest,
    openFriendChat,
    requestJoinRoom,
    isConnecting,
    connectionError,
    theme,
  } = useApp();
  const { unreadCount } = useNotifications();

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
  const [activeTab, setActiveTab] = useState<'main' | 'broadcasts' | 'join' | 'friends'>('main');
  const [showSettings, setShowSettings] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [friendUsernameInput, setFriendUsernameInput] = useState('');
  const [friendError, setFriendError] = useState<string | null>(null);
  const [friendBusyId, setFriendBusyId] = useState<string | null>(null);

  // Room creation options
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
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!currentUser && !customAvatar) {
      setAvatarUrl(getDefaultAvatar(usernameInput || displayName || 'guest'));
    }
  }, [usernameInput, displayName, currentUser, customAvatar]);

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
    return (
      <LoadingScreen
        message={activeTab === 'join' || activeTab === 'broadcasts' ? 'Joining room...' : 'Creating space...'}
      />
    );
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

  const handleCreate = (type: RoomType) => {
    createRoom(type, {
      name: roomNameInput.trim() || undefined,
      isBroadcast: broadcastOnCreate,
      requiresApproval: broadcastOnCreate ? approvalOnCreate : false,
      broadcastNote: broadcastOnCreate ? broadcastNoteInput.trim() : '',
    });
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

  return (
    <div className={`flex flex-col h-full min-h-0 min-w-0 ${t.bg} overflow-hidden relative`}>
      {/* Compact Header */}
      <div className={`px-3 py-3 sm:px-5 sm:py-4 border-b ${t.border} ${t.card} flex items-center justify-between gap-3 shrink-0`}>
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={currentUser.avatarUrl || getDefaultAvatar(currentUser.name)}
            width={44}
            height={44}
            referrerPolicy="no-referrer"
            className={`w-11 h-11 rounded-2xl border ${t.border} bg-slate-200 object-cover shrink-0`}
            alt={currentUser.name}
          />
          <div className="min-w-0">
            <h2 className={`text-base font-bold truncate ${t.text}`}>{currentUser.name}</h2>
            <p className={`text-xs truncate ${t.muted}`}>
              {currentUser.username ? `@${currentUser.username}` : 'Guest session'}
              {currentUser.location ? ` · ${currentUser.location}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <PWAInstallButton variant="compact" />
          <button
            onClick={() => setShowNotifications(true)}
            aria-label="Open notifications"
            className={`relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors ${t.text}`}
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span className="absolute top-2 right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-[#007BFF] text-white text-[10px] font-bold tabular-nums flex items-center justify-center">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setShowSettings(true)}
            aria-label="Open settings"
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors ${t.text}`}
          >
            <SlidersHorizontal className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 space-y-4 sm:space-y-6">
        {/* Segmented Mode Switch */}
        <div className={`grid grid-cols-4 gap-1 p-1 rounded-2xl ${t.surface} border ${t.border}`}>
          <button
            onClick={() => setActiveTab('main')}
            className={`min-h-[44px] rounded-xl text-[10px] sm:text-xs font-semibold transition-all flex items-center justify-center gap-1 sm:gap-1.5 ${
              activeTab === 'main'
                ? `${t.card} ${t.text} shadow-sm`
                : `${t.muted} hover:opacity-80`
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>Rooms</span>
          </button>
          <button
            onClick={() => {
              setActiveTab('broadcasts');
              refreshRooms();
            }}
            className={`min-h-[44px] rounded-xl text-[10px] sm:text-xs font-semibold transition-all flex items-center justify-center gap-1 sm:gap-1.5 ${
              activeTab === 'broadcasts'
                ? `${t.card} ${t.text} shadow-sm`
                : `${t.muted} hover:opacity-80`
            }`}
          >
            <span className="relative inline-flex items-center justify-center">
              <Radio className={`w-4 h-4 ${broadcastRooms.length > 0 ? 'text-rose-500' : ''}`} />
              {broadcastRooms.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 flex h-2 w-2" aria-hidden="true">
                  <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
                </span>
              )}
            </span>
            <span>Live</span>
            {broadcastRooms.length > 0 && (
              <span className="font-mono tabular-nums text-[11px] opacity-80">
                {broadcastRooms.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('join')}
            className={`min-h-[44px] rounded-xl text-[10px] sm:text-xs font-semibold transition-all flex items-center justify-center gap-1 sm:gap-1.5 ${
              activeTab === 'join'
                ? `${t.card} ${t.text} shadow-sm`
                : `${t.muted} hover:opacity-80`
            }`}
          >
            <Hash className="w-4 h-4" />
            <span>Join</span>
          </button>
          <button
            onClick={() => {
              setActiveTab('friends');
              setFriendError(null);
              refreshFriends().catch((err) => setFriendError(err?.message || 'Could not load friends.'));
            }}
            className={`min-h-[44px] rounded-xl text-[10px] sm:text-xs font-semibold transition-all flex items-center justify-center gap-1 sm:gap-1.5 ${
              activeTab === 'friends'
                ? `${t.card} ${t.text} shadow-sm`
                : `${t.muted} hover:opacity-80`
            }`}
          >
            <UserPlus className="w-4 h-4" />
            <span>Friends</span>
            {incomingFriendRequests.length > 0 && (
              <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                {incomingFriendRequests.length}
              </span>
            )}
          </button>
        </div>

        {activeTab === 'friends' && (
          <div className="space-y-4 animate-pop-in">
            <div className="flex items-center justify-between gap-3 px-1">
              <div>
                <h3 className={`text-sm font-bold ${t.text}`}>Your friends</h3>
                <p className={`text-xs ${t.muted}`}>Private chats disappear 48 hours after each message.</p>
              </div>
              <button
                type="button"
                onClick={() => refreshFriends().catch((err) => setFriendError(err?.message || 'Could not load friends.'))}
                aria-label="Refresh friends"
                className={`min-w-[40px] min-h-[40px] rounded-xl ${t.card} border ${t.border} flex items-center justify-center hover:opacity-80 ${t.text}`}
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            {friendError && <p role="alert" className="text-rose-500 text-xs font-medium">{friendError}</p>}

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
                    <h4 className={`px-1 text-xs font-semibold ${t.muted}`}>Incoming requests</h4>
                    <div className={`${t.card} rounded-2xl border ${t.border} divide-y divide-slate-200/60 dark:divide-slate-800/60 overflow-hidden`}>
                      {incomingFriendRequests.map((request) => (
                        <div key={request.id} className="p-3 sm:p-4 flex items-center gap-3">
                          <img
                            src={request.avatarUrl || getDefaultAvatar(request.name)}
                            width={40}
                            height={40}
                            alt=""
                            className="w-10 h-10 rounded-xl object-cover shrink-0"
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
                  <h4 className={`px-1 text-xs font-semibold ${t.muted}`}>Friends · {friends.length}</h4>
                  {friends.length === 0 ? (
                    <div className={`${t.card} rounded-2xl p-5 border ${t.border} text-center`}>
                      <p className={`text-sm font-semibold ${t.text}`}>Your friend list is empty</p>
                      <p className={`text-xs mt-1 ${t.muted}`}>Send a request using someone's username to start a private chat.</p>
                    </div>
                  ) : (
                    <div className={`${t.card} rounded-2xl border ${t.border} divide-y divide-slate-200/60 dark:divide-slate-800/60 overflow-hidden`}>
                      {friends.map((friend) => (
                        <div key={friend.id} className="p-3 sm:p-4 flex items-center gap-3">
                          <img
                            src={friend.avatarUrl || getDefaultAvatar(friend.name)}
                            width={40}
                            height={40}
                            alt=""
                            className="w-10 h-10 rounded-xl object-cover shrink-0"
                          />
                          <div className="flex-1 min-w-0">
                            <p className={`text-sm font-semibold truncate ${t.text}`}>{friend.name}</p>
                            <p className={`text-xs truncate ${t.muted}`}>
                              @{friend.username}{friend.vibe ? ` · ${friend.vibe}` : ''}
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
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Chat</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {outgoingFriendRequests.length > 0 && (
                  <section className="space-y-2">
                    <h4 className={`px-1 text-xs font-semibold ${t.muted}`}>Sent requests</h4>
                    <div className={`${t.card} rounded-2xl border ${t.border} divide-y divide-slate-200/60 dark:divide-slate-800/60 overflow-hidden`}>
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

        {activeTab === 'main' && (
          <div className="space-y-4 animate-pop-in">
            {/* Room Name & Broadcast Configuration */}
            <div className={`${t.card} rounded-2xl p-4 border ${t.border} space-y-3`}>
              <div>
                <label className={`block text-xs font-medium ${t.muted} mb-1.5`}>
                  Room title (optional)
                </label>
                <input
                  type="text"
                  maxLength={50}
                  placeholder="e.g. Nairobi Weekend Hangout"
                  value={roomNameInput}
                  onChange={(e) => setRoomNameInput(e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl ${t.input} border ${t.border} focus:border-[#007BFF] outline-none text-sm font-medium ${t.text}`}
                />
              </div>

              <label className="flex items-start gap-3 cursor-pointer select-none pt-1">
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
                <div className={`pt-2 border-t ${t.border} space-y-2.5`}>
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

            {/* Private Room Card */}
            <div className={`${t.card} rounded-2xl p-5 border ${t.border}`}>
              <div className="flex items-start justify-between gap-4 mb-4">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-blue-500/10 text-[#007BFF] flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className={`text-base font-bold ${t.text}`}>Private Session</h3>
                    <p className={`text-xs ${t.muted}`}>Direct invite or permission-gated session</p>
                  </div>
                </div>
              </div>
              <div className="flex gap-2.5">
                <button
                  onClick={() => handleCreate(RoomType.PRIVATE)}
                  className="flex-1 min-h-[44px] py-2.5 px-4 bg-[#007BFF] hover:bg-blue-600 text-white rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  <span>New Private</span>
                </button>
                <button
                  onClick={() => setActiveTab('join')}
                  className={`min-h-[44px] py-2.5 px-4 ${t.surface} hover:opacity-80 rounded-xl font-semibold text-sm transition-opacity ${t.text}`}
                >
                  Join
                </button>
              </div>
            </div>

            {/* Group Room Card */}
            <div className={`${t.card} rounded-2xl p-5 border ${t.border}`}>
              <div className="flex items-center gap-3.5 mb-4">
                <div className="w-11 h-11 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className={`text-base font-bold ${t.text}`}>Group Space</h3>
                  <p className={`text-xs ${t.muted}`}>Multi-member chat with games & assistants</p>
                </div>
              </div>
              <button
                onClick={() => handleCreate(RoomType.GROUP)}
                className="w-full min-h-[44px] py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                <span>Create Group</span>
              </button>
            </div>
          </div>
        )}

        {activeTab === 'broadcasts' && (
          <div className="space-y-3 animate-pop-in">
            <div className="flex items-center justify-between px-1">
              <div>
                <h3 className={`text-sm font-bold ${t.text}`}>Live Broadcasted Rooms</h3>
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
                  Start a room with Live Broadcast turned on, or broadcast an existing room from Room Details.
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
                          <div className="relative w-10 h-10 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center shrink-0 mt-0.5">
                            <Radio className="w-4 h-4" />
                            <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5" aria-hidden="true">
                              <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75" />
                              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                            </span>
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className={`font-bold text-sm truncate ${t.text}`}>{room.name}</h4>
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-500 shrink-0">
                                <span className="relative flex h-2 w-2" aria-hidden="true">
                                  <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75" />
                                  <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
                                </span>
                                <span>Live</span>
                              </span>
                            </div>
                            {room.broadcastNote && (
                              <p className={`text-xs ${t.muted} mt-0.5 line-clamp-2`}>
                                {room.broadcastNote}
                              </p>
                            )}
                            <p className={`text-[11px] ${t.muted} mt-1 tabular-nums`}>
                              {online} online
                              {' · '}
                              {members} {members === 1 ? 'member' : 'members'}
                              {room.creatorName ? ` · by ${room.creatorName}` : ''}
                              {' · '}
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

        {activeTab === 'join' && (
          <div className="space-y-4 animate-slide-up">
            <div className={`${t.card} rounded-2xl p-5 border ${t.border} space-y-4`}>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    clearPendingPermission();
                    setActiveTab('main');
                  }}
                  aria-label="Back to room options"
                  className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.text}`}
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div>
                  <h3 className={`text-base font-bold ${t.text}`}>Join with Invite Code</h3>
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
                onClick={() => joinRoom(joinId)}
                disabled={!joinId.trim()}
                className="w-full min-h-[48px] py-3 px-4 bg-[#007BFF] hover:bg-blue-600 text-white font-semibold text-sm rounded-xl disabled:opacity-40 transition-colors flex items-center justify-center gap-2"
              >
                <span>Join Room</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {pendingPermissionRoom && (
              <div className={`${t.card} rounded-2xl p-5 border border-[#007BFF]/40 space-y-3`}>
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-[#007BFF] flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h4 className={`text-sm font-bold ${t.text}`}>
                      Creator permission required
                    </h4>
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
                  <div className={`px-3.5 py-2.5 rounded-xl ${t.surface} border ${t.border} text-xs font-medium ${t.muted} flex items-center gap-2`}>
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

        {/* Active & Joined Rooms List (One-Tap Rejoin) */}
        {recentRooms.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-3 px-1">
              <h3 className={`text-xs font-semibold ${t.muted}`}>Your conversations</h3>
              <span className={`text-xs font-mono tabular-nums ${t.muted}`}>{recentRooms.length}</span>
            </div>
            <div className={`${t.card} rounded-2xl border ${t.border} divide-y divide-slate-200/60 dark:divide-slate-800/60 overflow-hidden`}>
              {recentRooms.map((room) => {
                const unread = unreadByRoom[room.id] || 0;
                const isActive = currentRoom?.id === room.id;
                const online = room.onlineCount || 0;
                return (
                  <button
                    key={room.id}
                    onClick={() => joinRoom(room.id)}
                    className={`w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors ${
                      isActive ? `${t.surface}` : 'hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`relative w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          room.isDirect || room.type === RoomType.PRIVATE
                            ? 'bg-blue-500/10 text-[#007BFF]'
                            : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {room.isDirect ? (
                          <MessageCircle className="w-4 h-4" />
                        ) : room.type === RoomType.PRIVATE ? (
                          <Lock className="w-4 h-4" />
                        ) : (
                          <Users className="w-4 h-4" />
                        )}
                        {room.isBroadcast && (
                          <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5" aria-hidden="true">
                            <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75" />
                            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className={`font-semibold text-sm truncate ${t.text}`}>
                          {room.isDirect && room.directParticipant?.username
                            ? `@${room.directParticipant.username}`
                            : room.name}
                        </p>
                        <p className={`text-xs ${t.muted} flex items-center gap-1.5 tabular-nums truncate`}>
                          <span>{online} online</span>
                          <span aria-hidden="true">·</span>
                          <span>{room.isDirect ? 'Friend chat · 48h expiry' : room.type === RoomType.PRIVATE ? 'Private' : 'Group'}</span>
                          {!room.isDirect && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">{room.id}</span>
                            </>
                          )}
                          {room.isBroadcast && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-rose-500 font-semibold">
                                <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
                                  <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75" />
                                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-rose-500" />
                                </span>
                                <span>Live</span>
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {unread > 0 && (
                        <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#007BFF] text-white text-xs font-bold tabular-nums flex items-center justify-center">
                          {unread}
                        </span>
                      )}
                      {!isActive && (
                        <span className="text-xs font-semibold text-[#007BFF]">{room.isDirect ? 'Chat' : 'Rejoin'}</span>
                      )}
                      <ChevronRight className={`w-4 h-4 ${t.muted}`} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Subtle Footer */}
      <div className={`px-3 py-3 sm:px-5 border-t ${t.border} flex items-center justify-between text-xs ${t.muted} shrink-0`}>
        <span>ChezaDM</span>
        <button
          onClick={() => setShowSettings(true)}
          className="inline-flex items-center gap-1.5 hover:underline"
        >
          <SettingsIcon className="w-3.5 h-3.5" />
          <span>Preferences</span>
        </button>
      </div>

      {showSettings && <Settings onClose={() => setShowSettings(false)} />}
      {showNotifications && <NotificationCenter onClose={() => setShowNotifications(false)} />}
    </div>
  );
};
