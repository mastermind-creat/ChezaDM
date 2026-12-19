import React, { useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Camera,
  Check,
  CheckCheck,
  Clock,
  Coins,
  FileText,
  Film,
  Flame,
  Gamepad2,
  ListChecks,
  Lock,
  LogOut,
  MailCheck,
  MailOpen,
  Mic,
  PhoneCall,
  PhoneMissed,
  Pin,
  PinOff,
  Receipt,
  Sparkles,
  Trash2,
  Video,
  Volume2,
} from 'lucide-react';
import { THEMES } from '../constants';
import { CallData, MessageStatus, MessageType, Room, RoomType, ThemeType } from '../types';
import { formatLastSeen } from '../utils/presence';
import { triggerHaptic } from '../utils/haptics';
import { stripMarkdownFormatting } from '../utils/richText';
import { AvatarWithRings, getExpiryStatus } from './AvatarWithRings';
import { VerifiedBadge } from './VerifiedBadge';

interface ChatListRowProps {
  room: Room;
  currentUserId: string;
  unreadCount: number;
  typingText?: string;
  draftText?: string;
  isActive: boolean;
  isLoading: boolean;
  theme: ThemeType;
  sharedLayoutId?: string;
  onSelect: (room: Room) => void;
  onPrefetch: (roomId: string) => void;
  onOpenExpirySheet: (room: Room) => void;
  onPeek: (room: Room) => void;
  onTogglePin: (room: Room) => void;
  onToggleMute: (room: Room) => void;
  onToggleRead: (room: Room, markUnread: boolean) => void;
  onExtendExpiry: (room: Room) => void;
  onDeleteOrLeave: (room: Room) => void;
  onTipPeer?: (room: Room) => void;
}

function formatConversationTimestamp(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return 'Yesterday';
  }
  const diffDays = Math.floor((now.getTime() - ts) / 86_400_000);
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

interface SmartPreviewSpec {
  icon?: React.ReactNode;
  text: string;
  tone: 'default' | 'missed' | 'spoiler';
}

function buildSmartPreview(
  room: Room,
  currentUserId: string,
  mutedClass: string
): SmartPreviewSpec {
  const last = room.lastMessage;
  if (!last) {
    return {
      text: room.isDirect
        ? 'Say hello to start chatting'
        : `Code ${room.id} · Tap to open`,
      tone: 'default',
    };
  }

  const isMine = last.senderId === currentUserId;
  const senderPrefix = !room.isDirect
    ? isMine
      ? 'You: '
      : `${last.senderName.split(' ')[0] || 'Member'}: `
    : '';

  if (
    last.e2eeError ||
    (typeof last.content === 'string' && last.content.startsWith('e2ee:v1:'))
  ) {
    return {
      icon: <Lock size={12} className={`shrink-0 ${mutedClass}`} aria-label="Encrypted message" />,
      text: `${senderPrefix}Encrypted message`,
      tone: 'default',
    };
  }

  if (last.isSpoiler) {
    return {
      icon: <Sparkles size={13} className="shrink-0 text-amber-500" />,
      text: `${senderPrefix}Hidden spoiler`,
      tone: 'spoiler',
    };
  }

  switch (last.type) {
    case MessageType.IMAGE:
      return {
        icon: <Camera size={13} className={`shrink-0 ${mutedClass}`} />,
        text: `${senderPrefix}Photo`,
        tone: 'default',
      };
    case MessageType.VIDEO:
      return {
        icon: <Video size={13} className={`shrink-0 ${mutedClass}`} />,
        text: `${senderPrefix}Video`,
        tone: 'default',
      };
    case MessageType.AUDIO:
      return {
        icon: <Mic size={13} className={`shrink-0 ${mutedClass}`} />,
        text: `${senderPrefix}Voice message`,
        tone: 'default',
      };
    case MessageType.GIF:
    case MessageType.STICKER:
      return {
        icon: <Film size={13} className={`shrink-0 ${mutedClass}`} />,
        text: `${senderPrefix}GIF`,
        tone: 'default',
      };
    case MessageType.FILE:
      return {
        icon: <FileText size={13} className={`shrink-0 ${mutedClass}`} />,
        text: `${senderPrefix}${last.meta?.file?.name || 'Document'}`,
        tone: 'default',
      };
    case MessageType.POLL:
      return {
        icon: <ListChecks size={13} className={`shrink-0 ${mutedClass}`} />,
        text: `${senderPrefix}Poll`,
        tone: 'default',
      };
    case MessageType.TRIVIA:
      return {
        icon: <Sparkles size={13} className={`shrink-0 ${mutedClass}`} />,
        text: `${senderPrefix}Trivia challenge`,
        tone: 'default',
      };
    case MessageType.SPLIT:
      return {
        icon: <Receipt size={13} className={`shrink-0 ${mutedClass}`} />,
        text: `${senderPrefix}Bill split`,
        tone: 'default',
      };
    case MessageType.ICEBREAKER:
      return {
        icon: <Flame size={13} className={`shrink-0 ${mutedClass}`} />,
        text: `${senderPrefix}Icebreaker`,
        tone: 'default',
      };
    case MessageType.SOUNDBOARD:
      return {
        icon: <Volume2 size={13} className={`shrink-0 ${mutedClass}`} />,
        text: `${senderPrefix}Sound cue`,
        tone: 'default',
      };
    case MessageType.DUEL:
      return {
        icon: <Gamepad2 size={13} className={`shrink-0 ${mutedClass}`} />,
        text: `${senderPrefix}Mini duel`,
        tone: 'default',
      };
    case MessageType.TIMER:
      return {
        icon: <Clock size={13} className={`shrink-0 ${mutedClass}`} />,
        text: `${senderPrefix}Shared timer`,
        tone: 'default',
      };
    case MessageType.CALL: {
      try {
        const call = JSON.parse(last.content) as CallData;
        const kindLabel = call.kind === 'video' ? 'Video call' : 'Voice call';
        if (call.outcome === 'missed' || call.outcome === 'declined' || call.outcome === 'busy') {
          return {
            icon: <PhoneMissed size={13} className="shrink-0 text-rose-500" />,
            text: `${kindLabel} · Missed`,
            tone: 'missed',
          };
        }
        return {
          icon:
            call.kind === 'video' ? (
              <Video size={13} className={`shrink-0 ${mutedClass}`} />
            ) : (
              <PhoneCall size={13} className={`shrink-0 ${mutedClass}`} />
            ),
          text: `${kindLabel} · Ended`,
          tone: 'default',
        };
      } catch {
        return {
          icon: <PhoneCall size={13} className={`shrink-0 ${mutedClass}`} />,
          text: 'Call update',
          tone: 'default',
        };
      }
    }
    default: {
      const clean = stripMarkdownFormatting(last.content) || 'New message';
      if (last.meta?.momentReply) {
        return {
          icon: <Sparkles size={13} className={`shrink-0 ${mutedClass}`} />,
          text: `${senderPrefix}Status reply · ${clean}`,
          tone: 'default',
        };
      }
      return {
        text: `${senderPrefix}${clean}`,
        tone: 'default',
      };
    }
  }
}

export const ChatListRow: React.FC<ChatListRowProps> = ({
  room,
  currentUserId,
  unreadCount,
  typingText,
  draftText,
  isActive,
  isLoading,
  theme,
  sharedLayoutId,
  onSelect,
  onPrefetch,
  onOpenExpirySheet,
  onPeek,
  onTogglePin,
  onToggleMute,
  onToggleRead,
  onExtendExpiry,
  onDeleteOrLeave,
  onTipPeer,
}) => {
  const t = THEMES[theme] || THEMES.dark;
  const isUnread = unreadCount > 0;
  const isCreator = room.createdBy === currentUserId;
  const isPeerOnline = Boolean(room.isDirect && room.directParticipant?.isOnline);
  const groupOnline = Boolean(!room.isDirect && (room.onlineCount || 0) > 0);
  const showGreenDot = isPeerOnline || groupOnline;

  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const gestureRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    baseOffset: number;
    axis: 'none' | 'h' | 'v';
    didMove: boolean;
    longPressTriggered: boolean;
    longPressTimer: number | null;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    baseOffset: 0,
    axis: 'none',
    didMove: false,
    longPressTriggered: false,
    longPressTimer: null,
  });

  const suppressNextClickRef = useRef(false);

  const clearLongPressTimer = () => {
    if (gestureRef.current.longPressTimer !== null) {
      window.clearTimeout(gestureRef.current.longPressTimer);
      gestureRef.current.longPressTimer = null;
    }
  };

  const rightRevealWidth = room.isDirect ? 120 : 176;
  const leftRevealWidth = 120;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('[data-row-control="true"]')) return;

    clearLongPressTimer();
    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      baseOffset: offsetX,
      axis: 'none',
      didMove: false,
      longPressTriggered: false,
      longPressTimer: window.setTimeout(() => {
        gestureRef.current.longPressTriggered = true;
        suppressNextClickRef.current = true;
        triggerHaptic('medium');
        setOffsetX(0);
        onPeek(room);
      }, 420),
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (Math.hypot(dx, dy) > 8) {
      g.didMove = true;
      clearLongPressTimer();
    }

    if (g.axis === 'none') {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        g.axis = 'h';
        setDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      } else if (Math.abs(dy) > 10) {
        g.axis = 'v';
        return;
      } else {
        return;
      }
    }

    if (g.axis === 'h') {
      const next = Math.max(-rightRevealWidth, Math.min(leftRevealWidth, g.baseOffset + dx));
      setOffsetX(next);
    }
  };

  const finalizeGesture = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;
    clearLongPressTimer();
    g.pointerId = null;
    setDragging(false);

    if (g.axis === 'h') {
      suppressNextClickRef.current = true;
      if (offsetX > 52) {
        triggerHaptic('light');
        setOffsetX(leftRevealWidth);
      } else if (offsetX < -52) {
        triggerHaptic('light');
        setOffsetX(-rightRevealWidth);
      } else {
        setOffsetX(0);
      }
    }
  };

  const title = room.isDirect
    ? room.directParticipant?.name || room.name
    : room.name;

  const statusLine = room.isDirect
    ? room.directParticipant?.isOnline
      ? 'Online'
      : room.directParticipant?.lastSeen
        ? formatLastSeen(room.directParticipant.lastSeen)
        : 'Offline'
    : room.isBroadcast
      ? `Live room · ${room.onlineCount || 0} active`
      : `${room.onlineCount || 0} online · ${
          room.type === RoomType.GROUP ? 'Group' : 'Private'
        }`;

  const preview = buildSmartPreview(room, currentUserId, t.muted);
  const lastMsg = room.lastMessage;
  const isOwnLastMsg = Boolean(
    lastMsg &&
      lastMsg.senderId === currentUserId &&
      !lastMsg.isBot &&
      lastMsg.type !== MessageType.SYSTEM &&
      lastMsg.type !== MessageType.CALL
  );
  const isPendingTick = lastMsg?.status === MessageStatus.PENDING;
  const hasReadTick = Boolean(lastMsg && (room.peerLastReadAt || 0) >= lastMsg.timestamp);
  const hasDeliveredTick = Boolean(
    lastMsg && (room.peerLastDeliveredAt || 0) >= lastMsg.timestamp
  );
  const timestamp = lastMsg?.timestamp || room.createdAt;
  const expiry = getExpiryStatus(room.expiresAt);
  const displayCount = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <div
      className={`relative overflow-hidden border-b ${t.border} select-none`}
      onContextMenu={(e) => {
        e.preventDefault();
        triggerHaptic('medium');
        setOffsetX(0);
        onPeek(room);
      }}
    >
      {/* Left Swipe-Right Actions (Pin & Mark Read/Unread) */}
      <div
        className="absolute inset-y-0 left-0 flex items-stretch"
        style={{ width: leftRevealWidth }}
        aria-hidden={offsetX <= 0}
      >
        <button
          type="button"
          data-row-control="true"
          onClick={(e) => {
            e.stopPropagation();
            triggerHaptic('light');
            setOffsetX(0);
            onTogglePin(room);
          }}
          className="flex-1 flex flex-col items-center justify-center gap-1 bg-amber-500 text-white text-[10px] font-semibold active:brightness-90"
        >
          {room.isPinned ? <PinOff size={15} /> : <Pin size={15} />}
          <span>{room.isPinned ? 'Unpin' : 'Pin'}</span>
        </button>
        <button
          type="button"
          data-row-control="true"
          onClick={(e) => {
            e.stopPropagation();
            triggerHaptic('light');
            setOffsetX(0);
            onToggleRead(room, !isUnread);
          }}
          className="flex-1 flex flex-col items-center justify-center gap-1 text-white text-[10px] font-semibold active:brightness-90"
          style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
        >
          {isUnread ? <MailOpen size={15} /> : <MailCheck size={15} />}
          <span>{isUnread ? 'Read' : 'Unread'}</span>
        </button>
      </div>

      {/* Right Swipe-Left Actions (Mute, Extend 48h, Delete/Leave) */}
      <div
        className="absolute inset-y-0 right-0 flex items-stretch"
        style={{ width: rightRevealWidth }}
        aria-hidden={offsetX >= 0}
      >
        <button
          type="button"
          data-row-control="true"
          onClick={(e) => {
            e.stopPropagation();
            triggerHaptic('light');
            setOffsetX(0);
            onToggleMute(room);
          }}
          className="flex-1 flex flex-col items-center justify-center gap-1 bg-slate-600 text-white text-[10px] font-semibold active:brightness-90"
        >
          {room.isMuted ? <Bell size={15} /> : <BellOff size={15} />}
          <span>{room.isMuted ? 'Unmute' : 'Mute'}</span>
        </button>
        <button
          type="button"
          data-row-control="true"
          onClick={(e) => {
            e.stopPropagation();
            triggerHaptic('success');
            setOffsetX(0);
            onExtendExpiry(room);
          }}
          className="flex-1 flex flex-col items-center justify-center gap-1 bg-emerald-600 text-white text-[10px] font-semibold active:brightness-90"
        >
          <Clock size={15} />
          <span>+48h</span>
        </button>
        {!room.isDirect && (
          <button
            type="button"
            data-row-control="true"
            onClick={(e) => {
              e.stopPropagation();
              triggerHaptic('warning');
              setOffsetX(0);
              onDeleteOrLeave(room);
            }}
            className="flex-1 flex flex-col items-center justify-center gap-1 bg-rose-600 text-white text-[10px] font-semibold active:brightness-90"
          >
            {isCreator ? <Trash2 size={15} /> : <LogOut size={15} />}
            <span>{isCreator ? 'End' : 'Leave'}</span>
          </button>
        )}
      </div>

      {/* Foreground Swipeable Row */}
      <div
        role="button"
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finalizeGesture}
        onPointerCancel={finalizeGesture}
        onMouseEnter={() => onPrefetch(room.id)}
        onFocus={() => onPrefetch(room.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            triggerHaptic('light');
            onSelect(room);
          }
        }}
        onClick={() => {
          if (suppressNextClickRef.current) {
            suppressNextClickRef.current = false;
            return;
          }
          if (offsetX !== 0) {
            setOffsetX(0);
            return;
          }
          triggerHaptic('light');
          onSelect(room);
        }}
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          transition: dragging
            ? 'none'
            : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className={`relative z-10 w-full flex items-center gap-3 px-4 py-3 text-left cursor-pointer focus:outline-none ${
          theme === 'amoled'
            ? isActive
              ? 'bg-zinc-900'
              : 'bg-black hover:bg-zinc-950'
            : isActive
              ? t.isDark
                ? 'bg-[#172236]'
                : 'bg-slate-100'
              : t.isDark
                ? 'bg-[#0F172A] hover:bg-white/[0.03]'
                : 'bg-white hover:bg-slate-50'
        }`}
      >
        {/* Tappable Avatar + Expiry Arc / Live Red Story Ring */}
        <div data-row-control="true" className="shrink-0">
          <AvatarWithRings
            name={title}
            avatarUrl={room.isDirect ? room.directParticipant?.avatarUrl : undefined}
            size="md"
            theme={theme}
            isDirect={Boolean(room.isDirect)}
            isGroup={room.type === RoomType.GROUP}
            isOnline={showGreenDot}
            isBroadcast={Boolean(room.isBroadcast)}
            expiresAt={room.expiresAt}
            showExpiryRing={!room.isBroadcast}
            layoutId={sharedLayoutId}
            ariaLabel={`${title} · ${expiry.label}. Tap to extend 48h`}
            onClick={() => {
              triggerHaptic('light');
              onOpenExpirySheet(room);
            }}
          />
        </div>

        {/* 3-line Clean Typography */}
        <div className="flex-1 min-w-0">
          {/* Line 1: Title + Pin/Mute subtle icons + Normal UI Timestamp */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`text-[15px] truncate tracking-[-0.01em] ${t.text} ${
                  isUnread ? 'font-bold' : 'font-semibold'
                }`}
              >
                {title}
              </span>
              {room.isDirect && room.directParticipant?.isVerified && (
                <VerifiedBadge size="xs" />
              )}
              {room.isPinned && (
                <Pin size={12} className={`shrink-0 ${t.muted}`} aria-label="Pinned" />
              )}
              {room.isMuted && (
                <BellOff size={12} className={`shrink-0 ${t.muted}`} aria-label="Muted" />
              )}
            </div>

            <span
              className={`shrink-0 text-[11px] font-sans tabular-nums ${
                isUnread ? 'font-bold' : `font-medium ${t.muted}`
              }`}
              style={isUnread ? { color: 'var(--cheza-accent, #007BFF)' } : undefined}
            >
              {isLoading ? 'Opening…' : formatConversationTimestamp(timestamp)}
            </span>
          </div>

          {/* Line 2: Small clean gray status line under the name */}
          <p className={`text-[11px] leading-tight truncate mt-0.5 ${t.muted}`}>
            {statusLine}
          </p>

          {/* Line 3: Smart preview / Typing indicator + Tip shortcut + Unread badge */}
          <div className="flex items-center justify-between gap-2 mt-1">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              {typingText ? (
                <span
                  className="text-[13px] font-semibold truncate animate-pulse"
                  style={{ color: 'var(--cheza-accent, #007BFF)' }}
                >
                  {room.isDirect ? 'typing…' : `${typingText} is typing…`}
                </span>
              ) : draftText?.trim() ? (
                <span className="text-[13px] truncate flex items-center gap-1 min-w-0">
                  <span className="font-semibold text-amber-500 dark:text-amber-400 shrink-0">
                    Draft:
                  </span>
                  <span className={`truncate ${t.muted}`}>
                    {draftText.replace(/\s+/g, ' ').trim()}
                  </span>
                </span>
              ) : (
                <>
                  {isOwnLastMsg && (
                    <span
                      className="inline-flex items-center shrink-0"
                      title={
                        isPendingTick
                          ? 'Sending…'
                          : hasReadTick
                            ? 'Read'
                            : hasDeliveredTick
                              ? 'Delivered'
                              : 'Sent'
                      }
                      aria-label={
                        isPendingTick
                          ? 'Sending'
                          : hasReadTick
                            ? 'Read'
                            : hasDeliveredTick
                              ? 'Delivered'
                              : 'Sent'
                      }
                    >
                      {isPendingTick ? (
                        <Clock size={13} className={t.muted} />
                      ) : hasReadTick ? (
                        <CheckCheck
                          size={14}
                          strokeWidth={2.5}
                          className={t.isDark ? 'text-emerald-400' : 'text-emerald-600'}
                        />
                      ) : hasDeliveredTick ? (
                        <CheckCheck size={14} className={t.muted} />
                      ) : (
                        <Check size={14} className={t.muted} />
                      )}
                    </span>
                  )}
                  {lastMsg?.e2eeEncrypted && !lastMsg?.e2eeError && (
                    <Lock
                      size={11}
                      className={`shrink-0 opacity-75 ${t.muted}`}
                      aria-label="End-to-end encrypted"
                    />
                  )}
                  {preview.icon}
                  {preview.text && (
                    <span
                      className={`text-[13px] truncate ${
                        preview.tone === 'missed'
                          ? isUnread
                            ? 'text-rose-500 font-bold'
                            : 'text-rose-500 font-medium'
                          : isUnread
                            ? `font-bold ${t.isDark ? 'text-white' : 'text-slate-950'}`
                            : `font-normal ${t.muted}`
                      }`}
                    >
                      {preview.text}
                    </span>
                  )}
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {room.isDirect && room.directParticipant && onTipPeer && (
                <button
                  type="button"
                  data-row-control="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerHaptic('light');
                    onTipPeer(room);
                  }}
                  title={`Tip ${room.directParticipant.name}`}
                  aria-label={`Send Paystack tip to ${room.directParticipant.name}`}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors active:scale-95 ${
                    t.isDark
                      ? 'bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                      : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  }`}
                >
                  <Coins size={12} />
                  <span>Tip</span>
                </button>
              )}

              {isUnread && (
                <span
                  className="min-w-[20px] h-5 px-1.5 rounded-full text-white text-[11px] font-bold inline-flex items-center justify-center tabular-nums shadow-sm"
                  style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                >
                  {displayCount}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
