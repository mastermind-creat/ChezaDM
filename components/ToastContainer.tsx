import React from 'react';
import { AlertCircle, Bell, Bot, CheckCircle2, Info, MessageSquare, Users, X } from 'lucide-react';
import { AppNotification, useNotifications } from '../context/NotificationContext';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';

const ToastKindIcon: React.FC<{ kind: AppNotification['kind'] }> = ({ kind }) => {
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

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast, markAsRead } = useNotifications();
  const { currentRoom, joinRoom, theme } = useApp();
  const t = THEMES[theme];

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="toast-stack fixed right-4 left-4 sm:left-auto sm:w-96 z-[250] flex flex-col gap-2 pointer-events-none"
    >
      {toasts.map((toast) => {
        const canJump = Boolean(toast.roomId && toast.roomId !== currentRoom?.id);
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-2xl ${t.card} border ${t.border} shadow-lg backdrop-blur-md animate-toast-in`}
          >
            <div className={`w-8 h-8 rounded-xl ${t.surface} flex items-center justify-center shrink-0 mt-0.5`}>
              <ToastKindIcon kind={toast.kind} />
            </div>
            <div className="flex-1 min-w-0">
              <p className={`text-xs font-semibold truncate ${t.text}`}>{toast.title}</p>
              <p className={`text-xs mt-0.5 line-clamp-2 ${t.muted}`}>{toast.body}</p>
              {canJump && toast.roomId && (
                <button
                  onClick={() => {
                    markAsRead(toast.id);
                    dismissToast(toast.id);
                    joinRoom(toast.roomId!);
                  }}
                  className="mt-1.5 text-xs font-semibold text-[var(--cheza-accent,#007BFF)] hover:underline"
                >
                  Open room {toast.roomId}
                </button>
              )}
            </div>
            <button
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className={`min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-black/5 ${t.muted} transition-colors`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
