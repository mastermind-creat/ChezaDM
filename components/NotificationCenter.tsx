import React, { useEffect } from 'react';
import {
  AlertCircle,
  Bell,
  BellOff,
  Bot,
  CheckCheck,
  CheckCircle2,
  Info,
  MessageSquare,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AppNotification, useNotifications } from '../context/NotificationContext';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';
import { useBackHandler } from '../utils/backNavigation';

interface NotificationCenterProps {
  onClose: () => void;
}

const NotificationIcon: React.FC<{ kind: AppNotification['kind'] }> = ({ kind }) => {
  switch (kind) {
    case 'message':
      return <MessageSquare className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />;
    case 'presence':
      return <Users className="w-4 h-4 text-emerald-500" />;
    case 'bot':
      return <Bot className="w-4 h-4 text-indigo-500" />;
    case 'success':
      return <CheckCircle2 className="w-4 h-4 text-emerald-500" />;
    case 'error':
      return <AlertCircle className="w-4 h-4 text-rose-500" />;
    case 'info':
    default:
      return <Info className="w-4 h-4 text-slate-500" />;
  }
};

export const NotificationCenter: React.FC<NotificationCenterProps> = ({ onClose }) => {
  const {
    notifications,
    unreadCount,
    prefs,
    desktopPermission,
    markAsRead,
    markAllRead,
    clearNotifications,
    toggleSound,
    toggleDesktopAlerts,
  } = useNotifications();
  const { currentRoom, joinRoom, theme, push } = useApp();
  const t = THEMES[theme];

  useBackHandler(true, onClose);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Notifications"
      className="fixed inset-0 z-[220] bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-md ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} shadow-2xl flex flex-col max-h-[85dvh] animate-slide-up`}
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3" />

        <div className={`flex items-center justify-between px-5 py-4 border-b ${t.border}`}>
          <div className="flex items-center gap-2.5">
            <Bell className={`w-5 h-5 ${t.text}`} />
            <h2 className={`text-base font-bold ${t.text}`}>Notifications</h2>
            {unreadCount > 0 && (
              <span className={`text-xs font-mono tabular-nums ${t.muted}`}>
                · {unreadCount} unread
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close notifications"
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.text}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Alert Preferences Bar */}
        <div className={`px-5 py-3 border-b ${t.border} flex flex-wrap items-center justify-between gap-2 ${t.surface}`}>
          <button
            onClick={toggleSound}
            className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium border ${t.border} ${
              prefs.soundEnabled ? 'bg-[var(--cheza-accent,#007BFF)] text-white border-[var(--cheza-accent,#007BFF)]' : `${t.card} ${t.text}`
            } transition-colors whitespace-nowrap`}
          >
            {prefs.soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{prefs.soundEnabled ? 'Sound on' : 'Sound muted'}</span>
          </button>

          {push.isSupported && push.serverConfigured && !push.needsIosInstall && (
            <button
              type="button"
              disabled={push.isBusy || push.permission === 'denied'}
              onClick={() => (push.isSubscribed ? push.disablePush() : push.enablePush())}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium border ${t.border} ${
                push.isSubscribed
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : `${t.card} ${t.text}`
              } transition-colors whitespace-nowrap disabled:opacity-50`}
            >
              {push.isSubscribed ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
              <span>
                {push.permission === 'denied'
                  ? 'Push blocked'
                  : push.isSubscribed
                    ? 'Web Push on'
                    : 'Enable Web Push'}
              </span>
            </button>
          )}

          {desktopPermission !== 'unsupported' && (
            <button
              onClick={toggleDesktopAlerts}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium border ${t.border} ${
                prefs.desktopEnabled && desktopPermission === 'granted'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : `${t.card} ${t.text}`
              } transition-colors whitespace-nowrap`}
            >
              {prefs.desktopEnabled && desktopPermission === 'granted' ? (
                <Bell className="w-3.5 h-3.5" />
              ) : (
                <BellOff className="w-3.5 h-3.5" />
              )}
              <span>
                {desktopPermission === 'denied'
                  ? 'Blocked in browser'
                  : prefs.desktopEnabled && desktopPermission === 'granted'
                    ? 'Desktop alerts on'
                    : 'Desktop alerts'}
              </span>
            </button>
          )}

          {push.error && (
            <p role="alert" className="w-full text-[11px] font-medium text-rose-500 leading-snug">
              {push.error}
            </p>
          )}
        </div>

        {/* Notification Actions */}
        {notifications.length > 0 && (
          <div className={`px-5 py-2.5 border-b ${t.border} flex items-center justify-between`}>
            <button
              onClick={markAllRead}
              className="flex items-center gap-1.5 text-xs font-semibold text-[var(--cheza-accent,#007BFF)] hover:underline py-1"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read</span>
            </button>
            <button
              onClick={clearNotifications}
              className={`flex items-center gap-1.5 text-xs font-medium ${t.muted} hover:text-rose-500 py-1`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          </div>
        )}

        {/* List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200/60 dark:divide-slate-800/60">
          {notifications.length === 0 ? (
            <div className="py-14 px-6 text-center flex flex-col items-center">
              <div className={`w-12 h-12 rounded-2xl ${t.surface} flex items-center justify-center mb-3`}>
                <Bell className={`w-5 h-5 ${t.muted}`} />
              </div>
              <p className={`text-sm font-semibold ${t.text}`}>All caught up</p>
              <p className={`text-xs mt-1 ${t.muted}`}>
                New messages, room joins, and assistant updates appear here.
              </p>
            </div>
          ) : (
            notifications.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  markAsRead(item.id);
                  if (item.roomId && item.roomId !== currentRoom?.id) {
                    joinRoom(item.roomId);
                    onClose();
                  }
                }}
                className={`w-full text-left px-5 py-3.5 flex items-start gap-3 transition-colors hover:bg-black/5 ${
                  item.read ? 'opacity-65' : ''
                }`}
              >
                <div className={`w-9 h-9 rounded-xl ${t.surface} flex items-center justify-center shrink-0 mt-0.5`}>
                  <NotificationIcon kind={item.kind} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className={`text-xs font-semibold truncate ${t.text}`}>{item.title}</p>
                    <span className={`text-[11px] font-mono tabular-nums shrink-0 ${t.muted}`}>
                      {new Date(item.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className={`text-xs mt-0.5 line-clamp-2 ${t.muted}`}>{item.body}</p>
                  {item.roomId && (
                    <p className="text-[11px] font-medium text-[var(--cheza-accent,#007BFF)] mt-1">
                      Room {item.roomId}
                    </p>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
