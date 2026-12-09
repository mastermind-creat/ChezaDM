import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  AppState,
  type AppStateStatus,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  Phone,
  Send,
  Video,
  X,
} from 'lucide-react-native';
import type { Message, RoomMemberSummary, RoomReadReceipt } from '@shared/types';
import { MessageStatus, MessageType } from '@shared/types';
import { getApiBase } from '@shared/services/apiClient';
import { getAvatarPngUrl } from '@shared/utils/avatar';
import { useAuth } from '../../context/AuthContext';
import { useSendWS, useWS } from '../../hooks/useWS';
import { isConnected as wsIsConnected } from '../../services/wsClient';

// ---------------------------------------------------------------------------
// Types for WS payloads (the server sends these; we don't own their shape)
// ---------------------------------------------------------------------------

/** @internal */
interface RoomStatePayload {
  type: 'ROOM_STATE';
  room: { id: string; name: string; memberCount?: number; onlineCount?: number; isDirect?: boolean };
  messages: Message[];
  members: RoomMemberSummary[];
  onlineUsers: string[];
  readReceipts: RoomReadReceipt[];
}

/** @internal */
interface ChatMessagePayload {
  type: 'CHAT_MESSAGE';
  message: Message;
}

/** @internal */
interface MessageEditPayload {
  type: 'MESSAGE_EDIT';
  messageId: string;
  content: string;
}

/** @internal */
interface MessageDeletePayload {
  type: 'MESSAGE_DELETE';
  messageId: string;
}

/** @internal */
interface ReactionPayload {
  type: 'REACTION';
  messageId: string;
  reactions: Record<string, string[]>;
}

/** @internal */
interface TypingPayload {
  type: 'TYPING_INDICATOR';
  userId: string;
  userName: string;
  isTyping: boolean;
}

/** @internal */
interface ReadReceiptPayload {
  type: 'READ_RECEIPT_UPDATED';
  readReceipts: RoomReadReceipt[];
}

/** @internal */
interface PresencePayload {
  type: 'PRESENCE_UPDATE';
  userId: string;
  isOnline: boolean;
}

/** @internal */
interface RoomUpdatedPayload {
  type: 'ROOM_UPDATED';
  room: { id: string; name: string; memberCount?: number; onlineCount?: number };
}

/** @internal */
interface MessagesExpiredPayload {
  type: 'MESSAGES_EXPIRED';
  messageIds: string[];
}

/** @internal */
interface CallContent {
  kind: 'audio' | 'video';
  outcome: 'missed' | 'declined' | 'ended' | 'busy';
  durationSec?: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ACCENT_COLORS = ['#007BFF', '#10B981', '#F97316', '#E11D48', '#8B5CF6'] as const;

function getAvatarColor(id: string): string {
  return ACCENT_COLORS[(id.charCodeAt(0) || 0) % ACCENT_COLORS.length];
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatCallContent(content: string): string {
  try {
    const d = JSON.parse(content) as CallContent;
    const kindLabel = d.kind === 'video' ? 'Video call' : 'Voice call';
    if (d.outcome === 'missed') return `Missed ${kindLabel.toLowerCase()}`;
    if (d.outcome === 'declined') return `Declined ${kindLabel.toLowerCase()}`;
    if (d.durationSec && d.durationSec > 0) {
      const mins = Math.floor(d.durationSec / 60);
      const secs = d.durationSec % 60;
      const dur = mins > 0 ? `${mins} min${secs > 0 ? ` ${secs}s` : ''}` : `${secs}s`;
      return `${kindLabel} · ${dur}`;
    }
    return kindLabel;
  } catch {
    return 'Call';
  }
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

interface AvatarProps {
  name: string;
  avatarUrl?: string;
  size?: number;
}

function Avatar({ name, avatarUrl, size = 32 }: AvatarProps) {
  const url = avatarUrl ?? getAvatarPngUrl(name);
  return (
    <Image
      source={{ uri: url }}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: getAvatarColor(name) }}
      contentFit="cover"
    />
  );
}

interface ReadTickProps {
  status?: MessageStatus | string;
  readReceipts: RoomReadReceipt[];
  timestamp: number;
}

function ReadTick({ status, readReceipts, timestamp }: ReadTickProps) {
  const hasRead = readReceipts.some((r) => r.lastReadAt >= timestamp);
  const hasDelivered = readReceipts.some((r) => r.lastDeliveredAt >= timestamp);

  if (status === MessageStatus.PENDING) {
    return <Clock size={11} color="#64748B" />;
  }
  if (hasRead) {
    return <CheckCheck size={13} color="#10B981" strokeWidth={2.5} />;
  }
  if (hasDelivered) {
    return <CheckCheck size={13} color="#64748B" />;
  }
  return <Check size={13} color="#64748B" />;
}

// ---------------------------------------------------------------------------
// Message bubble
// ---------------------------------------------------------------------------

interface BubbleProps {
  message: Message;
  isOwn: boolean;
  isGroupStart: boolean;
  replySource: Message | null;
  readReceipts: RoomReadReceipt[];
  onSwipeReply: (msg: Message) => void;
}

function Bubble({
  message,
  isOwn,
  isGroupStart,
  replySource,
  readReceipts,
  onSwipeReply,
}: BubbleProps) {
  const panGesture = Gesture.Pan()
    .runOnJS(true)
    .onEnd((e) => {
      if (e.translationX > 60) {
        onSwipeReply(message);
      }
    });

  if (message.type === MessageType.SYSTEM) {
    return (
      <View style={bubbleStyles.systemRow}>
        <Text style={bubbleStyles.systemText}>{message.content}</Text>
      </View>
    );
  }

  if (message.type === MessageType.CALL) {
    const summary = formatCallContent(message.content);
    return (
      <View style={[bubbleStyles.systemRow, { flexDirection: 'row', gap: 6 }]}>
        <Phone size={14} color="#64748B" />
        <Text style={bubbleStyles.systemText}>{summary}</Text>
      </View>
    );
  }

  return (
    <GestureDetector gesture={panGesture}>
      <View
        style={[
          bubbleStyles.row,
          isOwn ? bubbleStyles.rowOwn : bubbleStyles.rowOther,
          { marginTop: isGroupStart ? 10 : 2 },
        ]}
      >
        {/* Avatar (incoming, group start only) */}
        {!isOwn && isGroupStart ? (
          <Avatar name={message.senderName} size={28} />
        ) : !isOwn ? (
          <View style={{ width: 28 }} />
        ) : null}

        <View style={[bubbleStyles.bubbleWrap, isOwn ? bubbleStyles.bubbleWrapOwn : bubbleStyles.bubbleWrapOther]}>
          {/* Sender name (incoming group start) */}
          {!isOwn && isGroupStart && (
            <Text style={bubbleStyles.senderName}>{message.senderName}</Text>
          )}

          {/* Reply quote */}
          {replySource && (
            <View style={bubbleStyles.replyQuote}>
              <Text style={bubbleStyles.replyQuoteSender} numberOfLines={1}>
                {replySource.senderName}
              </Text>
              <Text style={bubbleStyles.replyQuoteText} numberOfLines={1}>
                {replySource.isDeleted ? 'Deleted message' : replySource.content}
              </Text>
            </View>
          )}

          {/* Bubble */}
          <View
            style={[
              bubbleStyles.bubble,
              isOwn ? bubbleStyles.bubbleOwn : bubbleStyles.bubbleOther,
            ]}
          >
            {message.isDeleted ? (
              <Text style={bubbleStyles.deletedText}>This message was deleted</Text>
            ) : (
              <Text style={[bubbleStyles.contentText, isOwn ? bubbleStyles.contentOwn : bubbleStyles.contentOther]}>
                {message.content}
              </Text>
            )}

            {/* Timestamp + tick */}
            <View style={bubbleStyles.meta}>
              <Text style={bubbleStyles.ts}>{formatTime(message.timestamp)}</Text>
              {isOwn && (
                <ReadTick
                  status={message.status}
                  readReceipts={readReceipts}
                  timestamp={message.timestamp}
                />
              )}
            </View>
          </View>
        </View>
      </View>
    </GestureDetector>
  );
}

const bubbleStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 10,
    gap: 6,
  },
  rowOwn: {
    justifyContent: 'flex-end',
  },
  rowOther: {
    justifyContent: 'flex-start',
  },
  bubbleWrap: {
    maxWidth: '75%',
  },
  bubbleWrapOwn: {
    alignItems: 'flex-end',
  },
  bubbleWrapOther: {
    alignItems: 'flex-start',
  },
  senderName: {
    color: '#007BFF',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 2,
    marginLeft: 4,
  },
  replyQuote: {
    backgroundColor: 'rgba(0,0,0,0.3)',
    borderLeftWidth: 3,
    borderLeftColor: '#007BFF',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 3,
    maxWidth: '100%',
  },
  replyQuoteSender: {
    color: '#007BFF',
    fontSize: 11,
    fontWeight: '600',
  },
  replyQuoteText: {
    color: '#94a3b8',
    fontSize: 12,
  },
  bubble: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 7,
    paddingBottom: 4,
  },
  bubbleOwn: {
    backgroundColor: '#007BFF',
    borderBottomRightRadius: 4,
  },
  bubbleOther: {
    backgroundColor: '#131C2E',
    borderBottomLeftRadius: 4,
  },
  contentText: {
    fontSize: 15,
    lineHeight: 20,
  },
  contentOwn: {
    color: '#ffffff',
  },
  contentOther: {
    color: '#e2e8f0',
  },
  deletedText: {
    color: '#64748B',
    fontStyle: 'italic',
    fontSize: 14,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 3,
    marginTop: 2,
  },
  ts: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 10,
  },
  systemRow: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 6,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 4,
  },
  systemText: {
    color: '#64748B',
    fontSize: 12,
    fontStyle: 'italic',
    textAlign: 'center',
  },
});

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------

interface RoomInfo {
  id: string;
  name: string;
  memberCount?: number;
  onlineCount?: number;
  isDirect?: boolean;
}

export default function ChatScreen() {
  const { roomId } = useLocalSearchParams<{ roomId: string }>();
  const { user, token } = useAuth();
  const insets = useSafeAreaInsets();
  const sendWS = useSendWS();

  // State
  const [roomInfo, setRoomInfo] = useState<RoomInfo | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [members, setMembers] = useState<RoomMemberSummary[]>([]);
  const [readReceipts, setReadReceipts] = useState<RoomReadReceipt[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);
  const [typingUsers, setTypingUsers] = useState<Map<string, string>>(new Map());
  const [roomEnded, setRoomEnded] = useState(false);
  const [inputText, setInputText] = useState('');
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);

  // Typing debounce refs
  const typingSentRef = useRef(false);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---------------------------------------------------------------------------
  // Mark room as read
  // ---------------------------------------------------------------------------

  const markRead = useCallback(() => {
    if (!roomId) return;
    sendWS({ type: 'MARK_ROOM_READ', roomId });
  }, [roomId, sendWS]);

  // ---------------------------------------------------------------------------
  // Mount / unmount
  // ---------------------------------------------------------------------------

  useEffect(() => {
    if (!roomId) return;
    sendWS({ type: 'JOIN_ROOM', roomId });
    sendWS({ type: 'MARK_ROOM_READ', roomId });

    return () => {
      sendWS({ type: 'LEAVE_ROOM', roomId });
    };
  }, [roomId, sendWS]);

  // AppState: re-mark read when foregrounded
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') markRead();
    });
    return () => sub.remove();
  }, [markRead]);

  // ---------------------------------------------------------------------------
  // WS event handlers
  // ---------------------------------------------------------------------------

  useWS<RoomStatePayload>('ROOM_STATE', useCallback((data) => {
    if (data.room.id !== roomId) return;
    setRoomInfo(data.room);
    // FlashList is inverted — newest first
    setMessages([...data.messages].reverse());
    setMembers(data.members);
    setReadReceipts(data.readReceipts);
    setOnlineUsers(data.onlineUsers);
  }, [roomId]));

  useWS<ChatMessagePayload>('CHAT_MESSAGE', useCallback((data) => {
    if (data.message.roomId !== roomId) return;
    setMessages((prev) => {
      // Remove matching optimistic message if present
      const withoutOptimistic = prev.filter(
        (m) => !(m.id.startsWith('optimistic-') && m.content === data.message.content && m.senderId === data.message.senderId)
      );
      // Avoid duplicates
      if (withoutOptimistic.some((m) => m.id === data.message.id)) return prev;
      return [data.message, ...withoutOptimistic];
    });
    // Mark read on new incoming messages
    if (data.message.senderId !== user?.id) markRead();
  }, [roomId, user?.id, markRead]));

  useWS<MessageEditPayload>('MESSAGE_EDIT', useCallback((data) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === data.messageId ? { ...m, content: data.content, isEdited: true } : m))
    );
  }, []));

  useWS<MessageDeletePayload>('MESSAGE_DELETE', useCallback((data) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === data.messageId ? { ...m, isDeleted: true, content: '' } : m))
    );
  }, []));

  useWS<ReactionPayload>('REACTION', useCallback((data) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === data.messageId ? { ...m, reactions: data.reactions } : m))
    );
  }, []));

  useWS<TypingPayload>('TYPING_INDICATOR', useCallback((data) => {
    if (data.userId === user?.id) return;
    setTypingUsers((prev) => {
      const next = new Map(prev);
      if (data.isTyping) {
        next.set(data.userId, data.userName);
      } else {
        next.delete(data.userId);
      }
      return next;
    });
  }, [user?.id]));

  useWS<ReadReceiptPayload>('READ_RECEIPT_UPDATED', useCallback((data) => {
    setReadReceipts(data.readReceipts);
  }, []));

  useWS<PresencePayload>('PRESENCE_UPDATE', useCallback((data) => {
    setOnlineUsers((prev) =>
      data.isOnline ? [...new Set([...prev, data.userId])] : prev.filter((id) => id !== data.userId)
    );
  }, []));

  useWS<RoomUpdatedPayload>('ROOM_UPDATED', useCallback((data) => {
    if (data.room.id !== roomId) return;
    setRoomInfo((prev) => (prev ? { ...prev, ...data.room } : data.room));
  }, [roomId]));

  useWS<{ type: 'ROOM_ENDED'; roomId: string }>('ROOM_ENDED', useCallback((data) => {
    if (data.roomId !== roomId) return;
    setRoomEnded(true);
  }, [roomId]));

  useWS<MessagesExpiredPayload>('MESSAGES_EXPIRED', useCallback((data) => {
    setMessages((prev) => prev.filter((m) => !data.messageIds.includes(m.id)));
  }, []));

  // ---------------------------------------------------------------------------
  // Typing indicator
  // ---------------------------------------------------------------------------

  function handleTyping(text: string) {
    setInputText(text);
    if (!roomId) return;

    if (!typingSentRef.current) {
      typingSentRef.current = true;
      sendWS({ type: 'TYPING_INDICATOR', roomId, isTyping: true });
    }

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      typingSentRef.current = false;
      sendWS({ type: 'TYPING_INDICATOR', roomId, isTyping: false });
    }, 3000);
  }

  // ---------------------------------------------------------------------------
  // Send message
  // ---------------------------------------------------------------------------

  async function handleSend() {
    const text = inputText.trim();
    if (!text || !roomId || !user) return;

    setInputText('');
    const replyId = replyTarget?.id;
    setReplyTarget(null);

    // Optimistic message
    const optimistic: Message = {
      id: `optimistic-${Date.now()}`,
      roomId,
      type: MessageType.TEXT,
      content: text,
      senderId: user.id,
      senderName: user.name,
      timestamp: Date.now(),
      status: MessageStatus.PENDING,
      replyTo: replyId,
    };
    setMessages((prev) => [optimistic, ...prev]);

    // Clear typing
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (typingSentRef.current) {
      typingSentRef.current = false;
      sendWS({ type: 'TYPING_INDICATOR', roomId, isTyping: false });
    }

    // Try WS first, fall back to REST
    const wsMsg = { type: 'CHAT_MESSAGE', roomId, content: text, messageType: 'TEXT', replyTo: replyId };
    if (wsIsConnected()) {
      sendWS(wsMsg);
    } else {
      await sendViaRest(text, replyId);
    }
  }

  async function sendViaRest(content: string, replyTo?: string) {
    if (!token || !roomId) return;
    try {
      await fetch(`${getApiBase()}/api/rooms/${roomId}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'ChezaDM',
        },
        body: JSON.stringify({ content, type: 'TEXT', replyTo }),
      });
    } catch {
      // Best effort; optimistic message already shown
    }
  }

  // ---------------------------------------------------------------------------
  // Derived data
  // ---------------------------------------------------------------------------

  // Build a map of id → message for reply lookups
  const messageMap = useMemo(() => {
    const m = new Map<string, Message>();
    for (const msg of messages) m.set(msg.id, msg);
    return m;
  }, [messages]);

  // Group logic: same sender within 2 minutes of previous
  const groupedItems = useMemo(() => {
    // messages is already newest-first (inverted list), so for group logic we
    // need to compare each item with its neighbor in the same order.
    return messages.map((msg, idx) => {
      const prev = messages[idx + 1]; // older neighbour (index + 1 in inverted list)
      const isGroupStart =
        !prev ||
        prev.senderId !== msg.senderId ||
        Math.abs(msg.timestamp - prev.timestamp) >= 120_000;
      return { msg, isGroupStart };
    });
  }, [messages]);

  // Typing banner text
  const typingText = useMemo(() => {
    const names = Array.from(typingUsers.values());
    if (names.length === 0) return null;
    if (names.length === 1) return `${names[0]} is typing…`;
    if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
    return 'Several people are typing…';
  }, [typingUsers]);

  // Header subtitle
  const headerSubtitle = useMemo(() => {
    if (!roomInfo) return '';
    if (roomInfo.isDirect) {
      const isOnline = onlineUsers.length > 0;
      return isOnline ? 'Online' : '';
    }
    const mc = roomInfo.memberCount ?? members.length;
    const oc = roomInfo.onlineCount ?? onlineUsers.length;
    return `${mc} members · ${oc} online`;
  }, [roomInfo, members.length, onlineUsers]);

  // ---------------------------------------------------------------------------
  // Render item
  // ---------------------------------------------------------------------------

  const renderItem = useCallback(
    ({ item }: { item: { msg: Message; isGroupStart: boolean } }) => {
      const { msg, isGroupStart } = item;
      const isOwn = msg.senderId === user?.id;
      const replySource = msg.replyTo ? (messageMap.get(msg.replyTo) ?? null) : null;
      return (
        <Bubble
          message={msg}
          isOwn={isOwn}
          isGroupStart={isGroupStart}
          replySource={replySource}
          readReceipts={readReceipts}
          onSwipeReply={setReplyTarget}
        />
      );
    },
    [user?.id, messageMap, readReceipts]
  );

  // ---------------------------------------------------------------------------
  // JSX
  // ---------------------------------------------------------------------------

  return (
    <GestureHandlerRootView style={styles.root}>
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} hitSlop={8} style={styles.backBtn}>
            <ArrowLeft size={22} color="#ffffff" />
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {roomInfo?.name ?? '…'}
            </Text>
            {headerSubtitle ? (
              <Text style={styles.headerSub} numberOfLines={1}>
                {headerSubtitle}
              </Text>
            ) : null}
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              hitSlop={8}
              onPress={() => Alert.alert('Calls coming in Phase 5')}
            >
              <Phone size={20} color="#ffffff" />
            </TouchableOpacity>
            <TouchableOpacity
              hitSlop={8}
              onPress={() => Alert.alert('Calls coming in Phase 5')}
            >
              <Video size={20} color="#ffffff" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Room ended banner */}
        {roomEnded && (
          <View style={styles.endedBanner}>
            <Text style={styles.endedText}>This room has ended</Text>
          </View>
        )}

        {/* Message list (inverted) */}
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={insets.top}
        >
          <FlashList
            data={groupedItems}
            keyExtractor={(item) => item.msg.id}
            renderItem={renderItem}
            estimatedItemSize={56}
            inverted
            contentContainerStyle={styles.listContent}
          />

          {/* Typing banner */}
          {typingText ? (
            <View style={styles.typingBanner}>
              <Text style={styles.typingText}>{typingText}</Text>
            </View>
          ) : null}

          {/* Reply preview */}
          {replyTarget && (
            <View style={styles.replyBar}>
              <View style={styles.replyBarContent}>
                <Text style={styles.replyBarSender} numberOfLines={1}>
                  {replyTarget.senderName}
                </Text>
                <Text style={styles.replyBarText} numberOfLines={1}>
                  {replyTarget.content}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setReplyTarget(null)} hitSlop={8}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
          )}

          {/* Composer */}
          <View style={[styles.composer, { paddingBottom: insets.bottom + 8 }]}>
            <TextInput
              style={styles.composerInput}
              placeholder="Message…"
              placeholderTextColor="#64748B"
              multiline
              value={inputText}
              onChangeText={handleTyping}
              returnKeyType="default"
              maxLength={4000}
            />
            <TouchableOpacity
              style={[styles.sendBtn, !inputText.trim() && styles.sendBtnDisabled]}
              onPress={handleSend}
              disabled={!inputText.trim()}
              activeOpacity={0.8}
            >
              <Send size={20} color={inputText.trim() ? '#ffffff' : '#64748B'} />
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </View>
    </GestureHandlerRootView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0a0f1e',
  },
  flex: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: '#0a0f1e',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1B273E',
    backgroundColor: '#0a0f1e',
    gap: 8,
  },
  backBtn: {
    padding: 4,
  },
  headerCenter: {
    flex: 1,
  },
  headerTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  headerSub: {
    color: '#64748B',
    fontSize: 12,
    marginTop: 1,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 16,
    paddingRight: 4,
  },
  endedBanner: {
    backgroundColor: '#1B273E',
    paddingVertical: 8,
    alignItems: 'center',
  },
  endedText: {
    color: '#64748B',
    fontSize: 13,
    fontStyle: 'italic',
  },
  listContent: {
    paddingVertical: 8,
  },
  typingBanner: {
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  typingText: {
    color: '#64748B',
    fontSize: 12,
    fontStyle: 'italic',
  },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#131C2E',
    borderTopWidth: 1,
    borderTopColor: '#1B273E',
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 10,
  },
  replyBarContent: {
    flex: 1,
    borderLeftWidth: 3,
    borderLeftColor: '#007BFF',
    paddingLeft: 8,
  },
  replyBarSender: {
    color: '#007BFF',
    fontSize: 12,
    fontWeight: '600',
  },
  replyBarText: {
    color: '#94a3b8',
    fontSize: 13,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: '#131C2E',
    borderTopWidth: 1,
    borderTopColor: '#1B273E',
    paddingHorizontal: 10,
    paddingTop: 8,
    gap: 8,
  },
  composerInput: {
    flex: 1,
    color: '#ffffff',
    fontSize: 15,
    backgroundColor: '#0a0f1e',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 10 : 8,
    maxHeight: 120,
    borderWidth: 1,
    borderColor: '#1B273E',
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#007BFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  sendBtnDisabled: {
    backgroundColor: '#1B273E',
  },
});
