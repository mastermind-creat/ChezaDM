import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Bell,
  BellOff,
  Clock,
  Coins,
  Loader2,
  Lock,
  Pin,
  PinOff,
  Send,
  X,
} from 'lucide-react';
import { THEMES } from '../constants';
import { Message, MessageType, Room, RoomType, ThemeType } from '../types';
import { formatLastSeen } from '../utils/presence';
import { triggerHaptic } from '../utils/haptics';
import { AvatarWithRings, getExpiryStatus } from './AvatarWithRings';

interface ChatPeekOverlayProps {
  room: Room;
  currentUserId: string;
  theme: ThemeType;
  loadMessages: (roomId: string) => Promise<Message[]>;
  onQuickReply: (roomId: string, content: string) => Promise<Message>;
  onOpenChat: (room: Room) => void;
  onTogglePin: (room: Room) => void;
  onToggleMute: (room: Room) => void;
  onExtendExpiry: (room: Room) => void;
  onTip?: (room: Room) => void;
  onClose: () => void;
}

export const ChatPeekOverlay: React.FC<ChatPeekOverlayProps> = ({
  room,
  currentUserId,
  theme,
  loadMessages,
  onQuickReply,
  onOpenChat,
  onTogglePin,
  onToggleMute,
  onExtendExpiry,
  onTip,
  onClose,
}) => {
  const t = THEMES[theme] || THEMES.dark;
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadMessages(room.id)
      .then((list) => {
        if (active) setMessages(list);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [room.id, loadMessages]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const title = room.isDirect ? room.directParticipant?.name || room.name : room.name;
  const expiry = getExpiryStatus(room.expiresAt);
  const subtitle = room.isDirect
    ? room.directParticipant?.isOnline
      ? `Online · ${expiry.label}`
      : `${
          room.directParticipant?.lastSeen
            ? formatLastSeen(room.directParticipant.lastSeen)
            : 'Offline'
        } · ${expiry.label}`
    : `${room.onlineCount || 0} online · ${expiry.label}`;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = replyText.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setError('');
    try {
      const saved = await onQuickReply(room.id, trimmed);
      triggerHaptic('success');
      setMessages((prev) => [...prev.slice(-5), saved]);
      setReplyText('');
    } catch (err: any) {
      setError(err?.message || 'Failed to send');
    } finally {
      setSending(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 14 }}
        transition={{ type: 'spring', stiffness: 360, damping: 28 }}
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden ${t.card} ${t.border} ${t.text}`}
      >
        {/* Header */}
        <div className={`px-4 py-3.5 border-b ${t.border} flex items-center gap-3`}>
          <AvatarWithRings
            name={title}
            avatarUrl={room.isDirect ? room.directParticipant?.avatarUrl : undefined}
            size="sm"
            theme={theme}
            isDirect={Boolean(room.isDirect)}
            isGroup={room.type === RoomType.GROUP}
            isOnline={Boolean(room.isDirect ? room.directParticipant?.isOnline : (room.onlineCount || 0) > 0)}
            isBroadcast={Boolean(room.isBroadcast)}
            expiresAt={room.expiresAt}
          />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="text-sm font-bold truncate">{title}</h3>
              {room.isDirect && room.directParticipant?.e2eePublicKey && (
                <Lock size={12} className="shrink-0 text-emerald-500" aria-label="End-to-end encrypted" />
              )}
            </div>
            <p className={`text-[11px] truncate ${t.muted}`}>{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onOpenChat(room);
              onClose();
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold text-white shrink-0"
            style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
          >
            <span>Open</span>
            <ArrowRight size={13} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close peek"
            className={`w-9 h-9 rounded-xl flex items-center justify-center ${t.muted} hover:bg-black/10 dark:hover:bg-white/10`}
          >
            <X size={16} />
          </button>
        </div>

        {/* Last few messages preview */}
        <div className="p-4 max-h-64 overflow-y-auto space-y-2.5">
          {loading ? (
            <div className={`py-8 flex items-center justify-center gap-2 text-xs ${t.muted}`}>
              <Loader2 size={15} className="animate-spin" />
              <span>Loading preview…</span>
            </div>
          ) : messages.length === 0 ? (
            <p className={`py-8 text-center text-xs ${t.muted}`}>
              No recent messages yet. Send a quick reply below.
            </p>
          ) : (
            messages.map((m) => {
              const mine = m.senderId === currentUserId;
              const label = m.e2eeError
                ? ''
                : m.type === MessageType.TEXT
                  ? m.isSpoiler
                    ? 'Hidden spoiler message'
                    : m.content
                  : `[${m.type.toLowerCase()}]`;
              return (
                <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  {!mine && !room.isDirect && (
                    <span className={`text-[10px] font-medium mb-0.5 px-1 ${t.muted}`}>
                      {m.senderName}
                    </span>
                  )}
                  <div
                    className={`max-w-[85%] px-3 py-2 rounded-2xl text-xs leading-relaxed ${
                      mine
                        ? 'text-white rounded-br-sm'
                        : t.isDark
                          ? 'bg-white/[0.07] text-slate-100 rounded-bl-sm'
                          : 'bg-slate-100 text-slate-900 rounded-bl-sm'
                    }`}
                    style={mine ? { backgroundColor: 'var(--cheza-accent, #007BFF)' } : undefined}
                  >
                    {m.e2eeError ? (
                      <Lock size={13} className="opacity-80" aria-label="Encrypted message" />
                    ) : (
                      label
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Inline Quick Reply */}
        <form onSubmit={handleSend} className={`px-3.5 py-2.5 border-t ${t.border} flex items-center gap-2`}>
          <input
            type="text"
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder={`Reply to ${title}…`}
            className={`flex-1 h-10 px-3 rounded-xl text-sm border outline-none ${t.card} ${t.border} ${t.text}`}
          />
          <button
            type="submit"
            disabled={!replyText.trim() || sending}
            aria-label="Send quick reply"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-white disabled:opacity-40 transition-opacity shrink-0"
            style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
          >
            {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
          </button>
        </form>
        {error && <p className="px-4 pb-2 text-[11px] text-rose-500">{error}</p>}

        {/* Quick Actions Footer */}
        <div className={`px-3.5 py-2.5 border-t ${t.border} grid ${onTip ? 'grid-cols-4' : 'grid-cols-3'} gap-2`}>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onTogglePin(room);
              onClose();
            }}
            className={`h-10 rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold ${t.card} border ${t.border}`}
          >
            {room.isPinned ? <PinOff size={14} /> : <Pin size={14} />}
            <span>{room.isPinned ? 'Unpin' : 'Pin'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onToggleMute(room);
              onClose();
            }}
            className={`h-10 rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold ${t.card} border ${t.border}`}
          >
            {room.isMuted ? <Bell size={14} /> : <BellOff size={14} />}
            <span>{room.isMuted ? 'Unmute' : 'Mute'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('success');
              onExtendExpiry(room);
              onClose();
            }}
            className={`h-10 rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold text-emerald-500 ${t.card} border ${t.border}`}
          >
            <Clock size={14} />
            <span>+48h</span>
          </button>
          {onTip && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onClose();
                onTip(room);
              }}
              className={`h-10 rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold text-emerald-500 ${t.card} border ${t.border}`}
            >
              <Coins size={14} />
              <span>Tip</span>
            </button>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
