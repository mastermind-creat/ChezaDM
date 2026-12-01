import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Camera,
  ChevronRight,
  Download,
  Hash,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../context/NotificationContext';
import { RoomType } from '../types';
import { THEMES } from '../constants';
import { LoadingScreen } from './LoadingScreen';
import { Settings } from './Settings';
import { NotificationCenter } from './NotificationCenter';

const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
};

const getDefaultAvatar = (seed: string) =>
  `https://api.dicebear.com/9.x/avataaars/svg?seed=${encodeURIComponent(seed || 'guest')}`;

export const Home: React.FC = () => {
  const {
    currentUser,
    currentRoom,
    recentRooms,
    unreadByRoom,
    login,
    createRoom,
    joinRoom,
    isConnecting,
    connectionError,
    theme,
  } = useApp();
  const { unreadCount } = useNotifications();

  const [username, setUsername] = useState('');
  const [joinId, setJoinId] = useState('');
  const [activeTab, setActiveTab] = useState<'main' | 'join'>('main');
  const [showSettings, setShowSettings] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  const [avatarUrl, setAvatarUrl] = useState(() => getDefaultAvatar('guest'));
  const [customAvatar, setCustomAvatar] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!currentUser && !customAvatar) {
      setAvatarUrl(getDefaultAvatar(username || 'guest'));
    }
  }, [username, currentUser, customAvatar]);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  };

  const t = THEMES[theme];

  if (isConnecting && !currentUser) {
    return <LoadingScreen message="Creating session..." />;
  }

  if (isConnecting && currentUser && !currentRoom) {
    return (
      <LoadingScreen
        message={activeTab === 'join' ? 'Joining room...' : 'Creating space...'}
      />
    );
  }

  if (!currentUser) {
    return (
      <div className="flex flex-col items-center justify-center h-full w-full p-6 bg-slate-950 text-white relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-20 pointer-events-none"
          style={{
            backgroundImage:
              'radial-gradient(circle at 25% 20%, rgba(0, 123, 255, 0.35), transparent 50%), radial-gradient(circle at 75% 80%, rgba(0, 230, 118, 0.25), transparent 50%)',
          }}
        />
        <div className="z-10 flex flex-col items-center w-full max-w-sm">
          <div className="w-16 h-16 mb-5 rounded-2xl bg-[#007BFF] flex items-center justify-center shadow-lg">
            <MessageSquare className="w-8 h-8 text-white" />
          </div>

          <h1 className="text-4xl font-extrabold mb-1.5 tracking-tight text-white">ChezaDM</h1>
          <p className="text-slate-400 text-sm mb-8 text-center">
            Private and group messaging built for fast connections.
          </p>

          <div className="w-full space-y-5 animate-slide-up bg-slate-900/90 backdrop-blur-md p-6 rounded-3xl border border-slate-800 shadow-2xl">
            <div className="flex justify-center">
              <div className="relative">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt="Profile avatar preview"
                    referrerPolicy="no-referrer"
                    className="w-24 h-24 rounded-2xl bg-slate-800 border border-slate-700 object-cover"
                  />
                ) : (
                  <div className="w-24 h-24 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-400">
                    <Users className="w-8 h-8" />
                  </div>
                )}
                <div className="absolute -bottom-2 -right-2 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCustomAvatar(true);
                      setAvatarUrl(getDefaultAvatar(String(Math.random())));
                    }}
                    aria-label="Randomize avatar"
                    className="w-9 h-9 bg-slate-800 hover:bg-slate-700 text-white rounded-xl border border-slate-700 flex items-center justify-center shadow-md transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Upload avatar photo"
                    className="w-9 h-9 bg-[#007BFF] hover:bg-blue-600 text-white rounded-xl flex items-center justify-center shadow-md transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="nickname-input" className="block text-xs font-medium text-slate-400 mb-1.5">
                Display nickname
              </label>
              <input
                id="nickname-input"
                type="text"
                placeholder="Enter your name"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') login(username, avatarUrl);
                }}
                className="w-full px-4 py-3.5 rounded-2xl text-white bg-slate-950 border border-slate-800 focus:border-[#007BFF] outline-none font-semibold text-sm transition-colors"
              />
            </div>

            {connectionError && (
              <p className="text-rose-400 text-xs font-medium text-center">{connectionError}</p>
            )}

            <button
              onClick={() => login(username, avatarUrl)}
              className="w-full min-h-[48px] py-3.5 px-6 bg-[#007BFF] hover:bg-blue-600 text-white font-semibold text-sm rounded-2xl shadow-lg transition-all active:scale-[0.99] flex items-center justify-center gap-2"
            >
              <span>Continue to ChezaDM</span>
              <ArrowRight className="w-4 h-4" />
            </button>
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

  return (
    <div className={`flex flex-col h-full ${t.bg} overflow-hidden relative`}>
      {/* Compact Header */}
      <div className={`px-5 py-4 border-b ${t.border} ${t.card} flex items-center justify-between gap-3 shrink-0`}>
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={currentUser.avatarUrl || getDefaultAvatar(currentUser.name)}
            referrerPolicy="no-referrer"
            className={`w-11 h-11 rounded-2xl border ${t.border} bg-slate-200 object-cover shrink-0`}
            alt={currentUser.name}
          />
          <div className="min-w-0">
            <p className={`text-xs ${t.muted}`}>Sasa,</p>
            <h2 className={`text-base font-bold truncate ${t.text}`}>{currentUser.name}</h2>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {deferredPrompt && (
            <button
              onClick={handleInstallClick}
              aria-label="Install app"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#007BFF] text-white hover:bg-blue-600 transition-colors"
            >
              <Download className="w-5 h-5" />
            </button>
          )}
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
      <div className="flex-1 overflow-y-auto p-5 space-y-6">
        {/* Segmented Mode Switch */}
        <div className={`grid grid-cols-2 gap-1 p-1 rounded-2xl ${t.surface} border ${t.border}`}>
          <button
            onClick={() => setActiveTab('main')}
            className={`min-h-[44px] rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-2 ${
              activeTab === 'main'
                ? `${t.card} ${t.text} shadow-sm`
                : `${t.muted} hover:opacity-80`
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>Start Room</span>
          </button>
          <button
            onClick={() => setActiveTab('join')}
            className={`min-h-[44px] rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-2 ${
              activeTab === 'join'
                ? `${t.card} ${t.text} shadow-sm`
                : `${t.muted} hover:opacity-80`
            }`}
          >
            <Hash className="w-4 h-4" />
            <span>Join by Code</span>
          </button>
        </div>

        {activeTab === 'main' ? (
          <div className="space-y-4 animate-pop-in">
            {/* Private Room Card */}
            <div className={`${t.card} rounded-2xl p-5 border ${t.border}`}>
              <div className="flex items-start justify-between gap-4 mb-4">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-blue-500/10 text-[#007BFF] flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className={`text-base font-bold ${t.text}`}>Private Session</h3>
                    <p className={`text-xs ${t.muted}`}>Direct invite conversation</p>
                  </div>
                </div>
              </div>
              <div className="flex gap-2.5">
                <button
                  onClick={() => createRoom(RoomType.PRIVATE)}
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
                  <p className={`text-xs ${t.muted}`}>Multi-member chat with AI assistants</p>
                </div>
              </div>
              <button
                onClick={() => createRoom(RoomType.GROUP)}
                className="w-full min-h-[44px] py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                <span>Create Group</span>
              </button>
            </div>
          </div>
        ) : (
          <div className={`${t.card} rounded-2xl p-5 border ${t.border} space-y-4 animate-slide-up`}>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setActiveTab('main')}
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
              onChange={(e) => setJoinId(e.target.value.toUpperCase())}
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
        )}

        {/* Recent Rooms List */}
        {recentRooms.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-3 px-1">
              <h3 className={`text-xs font-semibold ${t.muted}`}>Recent rooms</h3>
              <span className={`text-xs font-mono tabular-nums ${t.muted}`}>{recentRooms.length}</span>
            </div>
            <div className={`${t.card} rounded-2xl border ${t.border} divide-y divide-slate-200/60 dark:divide-slate-800/60 overflow-hidden`}>
              {recentRooms.map((room) => {
                const unread = unreadByRoom[room.id] || 0;
                const isActive = currentRoom?.id === room.id;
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
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          room.type === RoomType.PRIVATE
                            ? 'bg-blue-500/10 text-[#007BFF]'
                            : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {room.type === RoomType.PRIVATE ? (
                          <Lock className="w-4 h-4" />
                        ) : (
                          <Users className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className={`font-semibold text-sm truncate ${t.text}`}>{room.name}</p>
                        <p className={`text-xs ${t.muted} flex items-center gap-1.5`}>
                          <span>{room.type === RoomType.PRIVATE ? 'Private' : 'Group'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{room.id}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {unread > 0 && (
                        <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#007BFF] text-white text-xs font-bold tabular-nums flex items-center justify-center">
                          {unread}
                        </span>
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
      <div className={`px-5 py-3 border-t ${t.border} flex items-center justify-between text-xs ${t.muted} shrink-0`}>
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
