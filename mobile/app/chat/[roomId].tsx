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
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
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
  Copy,
  Pencil,
  Phone,
  Reply,
  Send,
  Trash2,
  Users,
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
// WS payload types
// ---------------------------------------------------------------------------

interface RoomStatePayload {
  type: 'ROOM_STATE';
  room: { id: string; name: string; memberCount?: number; onlineCount?: number; isDirect?: boolean };
  messages: Message[];
  members: RoomMemberSummary[];
  onlineUsers: string[];
  readReceipts: RoomReadReceipt[];
}
interface ChatMessagePayload { type: 'CHAT_MESSAGE'; message: Message }
interface MessageEditPayload { type: 'MESSAGE_EDIT'; messageId: string; content: string }
interface MessageDeletePayload { type: 'MESSAGE_DELETE'; messageId: string }
interface ReactionPayload { type: 'REACTION'; messageId: string; reactions: Record<string, string[]> }
interface TypingPayload { type: 'TYPING_INDICATOR'; userId: string; userName: string; isTyping: boolean }
interface ReadReceiptPayload { type: 'READ_RECEIPT_UPDATED'; readReceipts: RoomReadReceipt[] }
interface PresencePayload { type: 'PRESENCE_UPDATE'; userId: string; isOnline: boolean }
interface RoomUpdatedPayload { type: 'ROOM_UPDATED'; room: { id: string; name: string; memberCount?: number; onlineCount?: number } }
interface MessagesExpiredPayload { type: 'MESSAGES_EXPIRED'; messageIds: string[] }

interface CallContent {
  kind: 'audio' | 'video';
  outcome: 'missed' | 'declined' | 'ended' | 'busy';
  durationSec?: number;
}

// ---------------------------------------------------------------------------
// List item union (messages + date separators)
// ---------------------------------------------------------------------------

type ListItem =
  | { kind: 'message'; msg: Message; isGroupStart: boolean }
  | { kind: 'separator'; label: string; key: string };

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ACCENT_COLORS = ['#007BFF', '#10B981', '#F97316', '#E11D48', '#8B5CF6'] as const;
const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];
const EMOJI_GRID = [
  '😀','😂','😍','🥰','😎','🤔','😢','😡',
  '👍','👎','❤️','🔥','🎉','✨','😊','🙏',
  '💪','🤝','😅','🤣','😇','🥳','😭','😤',
  '🤯','🥺','😴','🤑','😈','💀','👀','🫡',
  '🫠','🫶','💯','🎯','🚀','💎','🌟','⚡',
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getAvatarColor(id: string): string {
  return ACCENT_COLORS[(id.charCodeAt(0) || 0) % ACCENT_COLORS.length];
}

function getInitials(name: string): string {
  return name.split(' ').slice(0, 2).map((w) => w[0] ?? '').join('').toUpperCase();
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function getDayLabel(ts: number): string {
  const now = new Date();
  const d = new Date(ts);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startD = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((startToday - startD) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatCallContent(content: string): string {
  try {
    const d = JSON.parse(content) as CallContent;
    const kind = d.kind === 'video' ? 'Video call' : 'Voice call';
    if (d.outcome === 'missed') return `Missed ${kind.toLowerCase()}`;
    if (d.outcome === 'declined') return `Declined ${kind.toLowerCase()}`;
    if (d.durationSec && d.durationSec > 0) {
      const m = Math.floor(d.durationSec / 60);
      const s = d.durationSec % 60;
      return `${kind} · ${m > 0 ? `${m} min${s > 0 ? ` ${s}s` : ''}` : `${s}s`}`;
    }
    return kind;
  } catch { return 'Call'; }
}

/** Build list items (newest first for inverted FlashList) with date separators. */
function buildListItems(msgs: Message[]): ListItem[] {
  if (msgs.length === 0) return [];
  // msgs is newest-first (already reversed). We iterate oldest-first to build
  // groups + separators, then reverse at the end.
  const reversed = [...msgs].reverse(); // oldest first
  const items: ListItem[] = [];
  let dayKey = '';

  for (let i = 0; i < reversed.length; i++) {
    const msg = reversed[i];
    const prev = i > 0 ? reversed[i - 1] : null;

    const label = getDayLabel(msg.timestamp);
    if (label !== dayKey) {
      items.push({ kind: 'separator', label, key: `sep_${label}_${i}` });
      dayKey = label;
    }

    const isGroupStart =
      !prev ||
      prev.senderId !== msg.senderId ||
      Math.abs(msg.timestamp - prev.timestamp) >= 120_000;

    items.push({ kind: 'message', msg, isGroupStart });
  }

  // Reverse so newest is at index 0 for inverted list
  return items.reverse();
}

// ---------------------------------------------------------------------------
// Avatar
// ---------------------------------------------------------------------------

function Avatar({ name, avatarUrl, size = 32 }: { name: string; avatarUrl?: string; size?: number }) {
  const url = avatarUrl ?? getAvatarPngUrl(name);
  return (
    <Image
      source={{ uri: url }}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: getAvatarColor(name) }}
      contentFit="cover"
    />
  );
}

// ---------------------------------------------------------------------------
// ReadTick
// ---------------------------------------------------------------------------

function ReadTick({ status, readReceipts, timestamp }: {
  status?: MessageStatus | string;
  readReceipts: RoomReadReceipt[];
  timestamp: number;
}) {
  const hasRead = readReceipts.some((r) => r.lastReadAt >= timestamp);
  const hasDelivered = readReceipts.some((r) => r.lastDeliveredAt >= timestamp);
  if (status === MessageStatus.PENDING) return <Clock size={11} color="#64748B" />;
  if (hasRead) return <CheckCheck size={13} color="#10B981" strokeWidth={2.5} />;
  if (hasDelivered) return <CheckCheck size={13} color="#64748B" />;
  return <Check size={13} color="#64748B" />;
}

// ---------------------------------------------------------------------------
// Bubble
// ---------------------------------------------------------------------------

interface BubbleProps {
  message: Message;
  isOwn: boolean;
  isGroupStart: boolean;
  replySource: Message | null;
  readReceipts: RoomReadReceipt[];
  userId: string;
  onSwipeReply: (msg: Message) => void;
  onLongPress: (msg: Message) => void;
  onReactionPress: (messageId: string, emoji: string) => void;
}

function Bubble({
  message, isOwn, isGroupStart, replySource, readReceipts,
  userId, onSwipeReply, onLongPress, onReactionPress,
}: BubbleProps) {
  const panGesture = Gesture.Pan()
    .runOnJS(true)
    .onEnd((e) => { if (e.translationX > 60) onSwipeReply(message); });

  const reactions = message.reactions ?? {};
  const hasReactions = Object.keys(reactions).some((k) => reactions[k].length > 0);

  if (message.type === MessageType.SYSTEM) {
    return (
      <View style={bS.systemRow}>
        <Text style={bS.systemText}>{message.content}</Text>
      </View>
    );
  }

  if (message.type === MessageType.CALL) {
    return (
      <View style={[bS.systemRow, { flexDirection: 'row', gap: 6 }]}>
        <Phone size={14} color="#64748B" />
        <Text style={bS.systemText}>{formatCallContent(message.content)}</Text>
      </View>
    );
  }

  return (
    <GestureDetector gesture={panGesture}>
      <View style={[bS.row, isOwn ? bS.rowOwn : bS.rowOther, { marginTop: isGroupStart ? 10 : 2 }]}>
        {/* Avatar placeholder */}
        {!isOwn && isGroupStart ? <Avatar name={message.senderName} size={28} /> : !isOwn ? <View style={{ width: 28 }} /> : null}

        <View style={[bS.wrap, isOwn ? bS.wrapOwn : bS.wrapOther]}>
          {!isOwn && isGroupStart && (
            <Text style={bS.senderName}>{message.senderName}</Text>
          )}

          {/* Reply quote */}
          {replySource && (
            <View style={bS.replyQuote}>
              <Text style={bS.replyQuoteSender} numberOfLines={1}>{replySource.senderName}</Text>
              <Text style={bS.replyQuoteText} numberOfLines={1}>
                {replySource.isDeleted ? 'Deleted message' : replySource.content}
              </Text>
            </View>
          )}

          {/* Bubble body */}
          <Pressable
            onLongPress={() => onLongPress(message)}
            style={[bS.bubble, isOwn ? bS.bubbleOwn : bS.bubbleOther]}
          >
            {message.isDeleted ? (
              <Text style={bS.deletedText}>This message was deleted</Text>
            ) : (
              <>
                <Text style={[bS.contentText, isOwn ? bS.contentOwn : bS.contentOther]}>
                  {message.content}
                  {message.isEdited ? <Text style={bS.editedTag}> (edited)</Text> : null}
                </Text>
                <View style={bS.meta}>
                  <Text style={bS.ts}>{formatTime(message.timestamp)}</Text>
                  {isOwn && (
                    <ReadTick status={message.status} readReceipts={readReceipts} timestamp={message.timestamp} />
                  )}
                </View>
              </>
            )}
          </Pressable>

          {/* Reaction pills */}
          {hasReactions && (
            <View style={[bS.reactionsRow, isOwn ? bS.reactionsOwn : bS.reactionsOther]}>
              {Object.entries(reactions).map(([emoji, users]) =>
                users.length > 0 ? (
                  <TouchableOpacity
                    key={emoji}
                    style={[bS.reactionPill, users.includes(userId) && bS.reactionPillOwn]}
                    onPress={() => onReactionPress(message.id, emoji)}
                    activeOpacity={0.75}
                  >
                    <Text style={bS.reactionEmoji}>{emoji}</Text>
                    <Text style={bS.reactionCount}>{users.length}</Text>
                  </TouchableOpacity>
                ) : null
              )}
            </View>
          )}
        </View>
      </View>
    </GestureDetector>
  );
}

const bS = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 10, gap: 6 },
  rowOwn: { justifyContent: 'flex-end' },
  rowOther: { justifyContent: 'flex-start' },
  wrap: { maxWidth: '75%' },
  wrapOwn: { alignItems: 'flex-end' },
  wrapOther: { alignItems: 'flex-start' },
  senderName: { color: '#007BFF', fontSize: 12, fontWeight: '600', marginBottom: 2, marginLeft: 4 },
  replyQuote: {
    backgroundColor: 'rgba(0,0,0,0.3)',
    borderLeftWidth: 3, borderLeftColor: '#007BFF',
    borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, marginBottom: 3, maxWidth: '100%',
  },
  replyQuoteSender: { color: '#007BFF', fontSize: 11, fontWeight: '600' },
  replyQuoteText: { color: '#94a3b8', fontSize: 12 },
  bubble: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, paddingBottom: 4 },
  bubbleOwn: { backgroundColor: '#007BFF', borderBottomRightRadius: 4 },
  bubbleOther: { backgroundColor: '#131C2E', borderBottomLeftRadius: 4 },
  contentText: { fontSize: 15, lineHeight: 20 },
  contentOwn: { color: '#ffffff' },
  contentOther: { color: '#e2e8f0' },
  editedTag: { color: 'rgba(255,255,255,0.45)', fontSize: 11 },
  deletedText: { color: '#64748B', fontStyle: 'italic', fontSize: 14 },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 3, marginTop: 2 },
  ts: { color: 'rgba(255,255,255,0.5)', fontSize: 10 },
  systemRow: { alignItems: 'center', paddingHorizontal: 24, paddingVertical: 6, flexDirection: 'row', justifyContent: 'center', gap: 4 },
  systemText: { color: '#64748B', fontSize: 12, fontStyle: 'italic', textAlign: 'center' },
  reactionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  reactionsOwn: { justifyContent: 'flex-end' },
  reactionsOther: { justifyContent: 'flex-start' },
  reactionPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1B273E', borderRadius: 12, paddingHorizontal: 7, paddingVertical: 3, gap: 3 },
  reactionPillOwn: { backgroundColor: '#1a3a5c', borderWidth: 1, borderColor: '#007BFF' },
  reactionEmoji: { fontSize: 14 },
  reactionCount: { color: '#94a3b8', fontSize: 12 },
});

// ---------------------------------------------------------------------------
// Date separator
// ---------------------------------------------------------------------------

function DateSeparator({ label }: { label: string }) {
  return (
    <View style={sepStyles.row}>
      <View style={sepStyles.line} />
      <Text style={sepStyles.label}>{label}</Text>
      <View style={sepStyles.line} />
    </View>
  );
}
const sepStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  line: { flex: 1, height: 1, backgroundColor: '#1B273E' },
  label: { color: '#64748B', fontSize: 11, fontWeight: '600' },
});

// ---------------------------------------------------------------------------
// Action sheet modal
// ---------------------------------------------------------------------------

interface ActionSheetProps {
  message: Message | null;
  isOwn: boolean;
  visible: boolean;
  onClose: () => void;
  onReply: () => void;
  onCopy: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onOpenReactions: () => void;
}

function ActionSheet({ message, isOwn, visible, onClose, onReply, onCopy, onEdit, onDelete, onOpenReactions }: ActionSheetProps) {
  if (!message) return null;
  const deleted = message.isDeleted;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={aS.backdrop} onPress={onClose}>
        <View style={aS.sheet}>
          {!deleted && (
            <TouchableOpacity style={aS.row} onPress={onReply}>
              <Reply size={18} color="#94a3b8" />
              <Text style={aS.label}>Reply</Text>
            </TouchableOpacity>
          )}
          {!deleted && (
            <TouchableOpacity style={aS.row} onPress={onCopy}>
              <Copy size={18} color="#94a3b8" />
              <Text style={aS.label}>Copy</Text>
            </TouchableOpacity>
          )}
          {!deleted && (
            <TouchableOpacity style={aS.row} onPress={onOpenReactions}>
              <Text style={{ fontSize: 18 }}>😊</Text>
              <Text style={aS.label}>React</Text>
            </TouchableOpacity>
          )}
          {!deleted && isOwn && (
            <TouchableOpacity style={aS.row} onPress={onEdit}>
              <Pencil size={18} color="#94a3b8" />
              <Text style={aS.label}>Edit</Text>
            </TouchableOpacity>
          )}
          {isOwn && (
            <TouchableOpacity style={[aS.row, aS.destructiveRow]} onPress={onDelete}>
              <Trash2 size={18} color="#E11D48" />
              <Text style={[aS.label, aS.destructiveLabel]}>Delete</Text>
            </TouchableOpacity>
          )}
        </View>
      </Pressable>
    </Modal>
  );
}

const aS = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#131C2E', borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingBottom: 32, paddingTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, gap: 14 },
  label: { color: '#e2e8f0', fontSize: 16 },
  destructiveRow: { borderTopWidth: 1, borderTopColor: '#1B273E', marginTop: 4 },
  destructiveLabel: { color: '#E11D48' },
});

// ---------------------------------------------------------------------------
// Emoji picker modal
// ---------------------------------------------------------------------------

interface EmojiPickerProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (emoji: string) => void;
}

function EmojiPicker({ visible, onClose, onSelect }: EmojiPickerProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={eS.backdrop} onPress={onClose}>
        <Pressable style={eS.panel}>
          {/* Quick row */}
          <View style={eS.quickRow}>
            {QUICK_REACTIONS.map((e) => (
              <TouchableOpacity key={e} style={eS.quickBtn} onPress={() => onSelect(e)}>
                <Text style={eS.quickEmoji}>{e}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={eS.divider} />
          {/* Full grid */}
          <ScrollView contentContainerStyle={eS.grid}>
            {EMOJI_GRID.map((e) => (
              <TouchableOpacity key={e} style={eS.gridBtn} onPress={() => onSelect(e)}>
                <Text style={eS.gridEmoji}>{e}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const eS = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  panel: { backgroundColor: '#131C2E', borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: 320, paddingBottom: 20 },
  quickRow: { flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 12, paddingVertical: 12 },
  quickBtn: { padding: 6 },
  quickEmoji: { fontSize: 28 },
  divider: { height: 1, backgroundColor: '#1B273E', marginHorizontal: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 10, paddingTop: 10 },
  gridBtn: { width: '12.5%', alignItems: 'center', paddingVertical: 6 },
  gridEmoji: { fontSize: 22 },
});

// ---------------------------------------------------------------------------
// Members bottom sheet
// ---------------------------------------------------------------------------

interface MembersSheetProps {
  visible: boolean;
  onClose: () => void;
  members: RoomMemberSummary[];
  onlineUsers: string[];
  roomName: string;
}

function MembersSheet({ visible, onClose, members, onlineUsers, roomName }: MembersSheetProps) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={mS.backdrop} onPress={onClose}>
        <Pressable style={mS.sheet}>
          <View style={mS.handle} />
          <Text style={mS.title}>{roomName}</Text>
          <Text style={mS.subtitle}>{members.length} members</Text>
          <ScrollView style={mS.list} showsVerticalScrollIndicator={false}>
            {members.map((m) => {
              const isOnline = onlineUsers.includes(m.id);
              return (
                <View key={m.id} style={mS.memberRow}>
                  <View style={{ position: 'relative' }}>
                    <Avatar name={m.name} avatarUrl={m.avatarUrl} size={36} />
                    {isOnline && <View style={mS.onlineDot} />}
                  </View>
                  <View style={mS.memberInfo}>
                    <Text style={mS.memberName}>{m.name}</Text>
                    {m.username ? <Text style={mS.memberUsername}>@{m.username}</Text> : null}
                  </View>
                  {m.isAdmin && <Text style={mS.adminBadge}>Admin</Text>}
                  {m.isCreator && <Text style={mS.creatorBadge}>Creator</Text>}
                </View>
              );
            })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const mS = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#131C2E', borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '70%', paddingBottom: 32 },
  handle: { width: 36, height: 4, backgroundColor: '#1B273E', borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 14 },
  title: { color: '#ffffff', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  subtitle: { color: '#64748B', fontSize: 13, textAlign: 'center', marginBottom: 12 },
  list: { paddingHorizontal: 16 },
  memberRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 12 },
  onlineDot: { position: 'absolute', bottom: 0, right: 0, width: 10, height: 10, borderRadius: 5, backgroundColor: '#10B981', borderWidth: 2, borderColor: '#131C2E' },
  memberInfo: { flex: 1 },
  memberName: { color: '#ffffff', fontSize: 14, fontWeight: '600' },
  memberUsername: { color: '#64748B', fontSize: 12 },
  adminBadge: { color: '#007BFF', fontSize: 11, fontWeight: '700', backgroundColor: 'rgba(0,123,255,0.15)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
  creatorBadge: { color: '#10B981', fontSize: 11, fontWeight: '700', backgroundColor: 'rgba(16,185,129,0.15)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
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

  // Core state
  const [roomInfo, setRoomInfo] = useState<RoomInfo | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [members, setMembers] = useState<RoomMemberSummary[]>([]);
  const [readReceipts, setReadReceipts] = useState<RoomReadReceipt[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);
  const [typingUsers, setTypingUsers] = useState<Map<string, string>>(new Map());
  const [roomEnded, setRoomEnded] = useState(false);

  // Composer state
  const [inputText, setInputText] = useState('');
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);

  // Modal state
  const [actionTarget, setActionTarget] = useState<Message | null>(null);
  const [showAction, setShowAction] = useState(false);
  const [reactionTarget, setReactionTarget] = useState<string | null>(null); // messageId
  const [showEmoji, setShowEmoji] = useState(false);
  const [showMembers, setShowMembers] = useState(false);

  // Typing refs
  const typingSentRef = useRef(false);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---------------------------------------------------------------------------
  // Mark read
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
    return () => { sendWS({ type: 'LEAVE_ROOM', roomId }); };
  }, [roomId, sendWS]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s: AppStateStatus) => {
      if (s === 'active') markRead();
    });
    return () => sub.remove();
  }, [markRead]);

  // ---------------------------------------------------------------------------
  // WS handlers
  // ---------------------------------------------------------------------------

  useWS<RoomStatePayload>('ROOM_STATE', useCallback((data) => {
    if (data.room.id !== roomId) return;
    setRoomInfo(data.room);
    setMessages([...data.messages].reverse());
    setMembers(data.members);
    setReadReceipts(data.readReceipts);
    setOnlineUsers(data.onlineUsers);
  }, [roomId]));

  useWS<ChatMessagePayload>('CHAT_MESSAGE', useCallback((data) => {
    if (data.message.roomId !== roomId) return;
    setMessages((prev) => {
      const without = prev.filter(
        (m) => !(m.id.startsWith('optimistic-') && m.content === data.message.content && m.senderId === data.message.senderId)
      );
      if (without.some((m) => m.id === data.message.id)) return prev;
      return [data.message, ...without];
    });
    if (data.message.senderId !== user?.id) markRead();
  }, [roomId, user?.id, markRead]));

  useWS<MessageEditPayload>('MESSAGE_EDIT', useCallback((data) => {
    setMessages((prev) =>
      prev.map((m) => m.id === data.messageId ? { ...m, content: data.content, isEdited: true } : m)
    );
  }, []));

  useWS<MessageDeletePayload>('MESSAGE_DELETE', useCallback((data) => {
    setMessages((prev) =>
      prev.map((m) => m.id === data.messageId ? { ...m, isDeleted: true, content: '' } : m)
    );
  }, []));

  useWS<ReactionPayload>('REACTION', useCallback((data) => {
    setMessages((prev) =>
      prev.map((m) => m.id === data.messageId ? { ...m, reactions: data.reactions } : m)
    );
  }, []));

  useWS<TypingPayload>('TYPING_INDICATOR', useCallback((data) => {
    if (data.userId === user?.id) return;
    setTypingUsers((prev) => {
      const next = new Map(prev);
      data.isTyping ? next.set(data.userId, data.userName) : next.delete(data.userId);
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
    setRoomInfo((prev) => prev ? { ...prev, ...data.room } : data.room);
  }, [roomId]));

  useWS<{ type: 'ROOM_ENDED'; roomId: string }>('ROOM_ENDED', useCallback((data) => {
    if (data.roomId !== roomId) return;
    setRoomEnded(true);
  }, [roomId]));

  useWS<MessagesExpiredPayload>('MESSAGES_EXPIRED', useCallback((data) => {
    setMessages((prev) => prev.filter((m) => !data.messageIds.includes(m.id)));
  }, []));

  // ---------------------------------------------------------------------------
  // Typing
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
  // Send / edit
  // ---------------------------------------------------------------------------

  async function handleSend() {
    const text = inputText.trim();
    if (!text || !roomId || !user) return;

    setInputText('');
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (typingSentRef.current) {
      typingSentRef.current = false;
      sendWS({ type: 'TYPING_INDICATOR', roomId, isTyping: false });
    }

    // Edit flow
    if (editingMessage) {
      const msgId = editingMessage.id;
      setEditingMessage(null);
      setMessages((prev) =>
        prev.map((m) => m.id === msgId ? { ...m, content: text, isEdited: true } : m)
      );
      if (wsIsConnected()) {
        sendWS({ type: 'MESSAGE_EDIT', messageId: msgId, content: text });
      } else {
        await fetch(`${getApiBase()}/api/rooms/${roomId}/messages/${msgId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Requested-With': 'ChezaDM' },
          body: JSON.stringify({ content: text }),
        }).catch(() => {});
      }
      return;
    }

    // New message
    const replyId = replyTarget?.id;
    setReplyTarget(null);
    const optimistic: Message = {
      id: `optimistic-${Date.now()}`,
      roomId, type: MessageType.TEXT, content: text,
      senderId: user.id, senderName: user.name,
      timestamp: Date.now(), status: MessageStatus.PENDING, replyTo: replyId,
    };
    setMessages((prev) => [optimistic, ...prev]);

    if (wsIsConnected()) {
      sendWS({ type: 'CHAT_MESSAGE', roomId, content: text, messageType: 'TEXT', replyTo: replyId });
    } else {
      await fetch(`${getApiBase()}/api/rooms/${roomId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Requested-With': 'ChezaDM' },
        body: JSON.stringify({ content: text, type: 'TEXT', replyTo: replyId }),
      }).catch(() => {});
    }
  }

  // ---------------------------------------------------------------------------
  // Delete
  // ---------------------------------------------------------------------------

  async function handleDelete(msg: Message) {
    setShowAction(false);
    Alert.alert('Delete message?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive', onPress: async () => {
          setMessages((prev) => prev.map((m) => m.id === msg.id ? { ...m, isDeleted: true, content: '' } : m));
          if (wsIsConnected()) {
            sendWS({ type: 'MESSAGE_DELETE', messageId: msg.id, roomId });
          } else {
            await fetch(`${getApiBase()}/api/rooms/${roomId}/messages/${msg.id}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${token}`, 'X-Requested-With': 'ChezaDM' },
            }).catch(() => {});
          }
        },
      },
    ]);
  }

  // ---------------------------------------------------------------------------
  // Reaction
  // ---------------------------------------------------------------------------

  function handleReaction(messageId: string, emoji: string) {
    setShowEmoji(false);
    setReactionTarget(null);
    sendWS({ type: 'REACTION', messageId, emoji, roomId });
  }

  function handleReactionPress(messageId: string, emoji: string) {
    sendWS({ type: 'REACTION', messageId, emoji, roomId });
  }

  // ---------------------------------------------------------------------------
  // Action sheet handlers
  // ---------------------------------------------------------------------------

  function openAction(msg: Message) {
    setActionTarget(msg);
    setShowAction(true);
  }

  function closeAction() {
    setShowAction(false);
    setActionTarget(null);
  }

  // ---------------------------------------------------------------------------
  // Derived
  // ---------------------------------------------------------------------------

  const messageMap = useMemo(() => {
    const m = new Map<string, Message>();
    for (const msg of messages) m.set(msg.id, msg);
    return m;
  }, [messages]);

  const listItems = useMemo(() => buildListItems(messages), [messages]);

  const typingText = useMemo(() => {
    const names = Array.from(typingUsers.values());
    if (names.length === 0) return null;
    if (names.length === 1) return `${names[0]} is typing…`;
    if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
    return 'Several people are typing…';
  }, [typingUsers]);

  const headerSubtitle = useMemo(() => {
    if (!roomInfo) return '';
    if (roomInfo.isDirect) return onlineUsers.length > 0 ? 'Online' : '';
    const mc = roomInfo.memberCount ?? members.length;
    const oc = roomInfo.onlineCount ?? onlineUsers.length;
    return `${mc} members · ${oc} online`;
  }, [roomInfo, members.length, onlineUsers]);

  const composerPlaceholder = editingMessage ? 'Edit message…' : 'Message…';
  const isEditing = editingMessage !== null;

  // ---------------------------------------------------------------------------
  // Render item
  // ---------------------------------------------------------------------------

  const renderItem = useCallback(({ item }: { item: ListItem }) => {
    if (item.kind === 'separator') {
      return <DateSeparator label={item.label} />;
    }
    const { msg, isGroupStart } = item;
    const isOwn = msg.senderId === (user?.id ?? '');
    const replySource = msg.replyTo ? (messageMap.get(msg.replyTo) ?? null) : null;
    return (
      <Bubble
        message={msg}
        isOwn={isOwn}
        isGroupStart={isGroupStart}
        replySource={replySource}
        readReceipts={readReceipts}
        userId={user?.id ?? ''}
        onSwipeReply={(m) => { setReplyTarget(m); setEditingMessage(null); }}
        onLongPress={openAction}
        onReactionPress={handleReactionPress}
      />
    );
  }, [user?.id, messageMap, readReceipts]);

  const keyExtractor = useCallback((item: ListItem) =>
    item.kind === 'separator' ? item.key : item.msg.id
  , []);

  // ---------------------------------------------------------------------------
  // JSX
  // ---------------------------------------------------------------------------

  return (
    <GestureHandlerRootView style={styles.root}>
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {/* Header */}
        <TouchableOpacity
          style={styles.header}
          activeOpacity={0.85}
          onPress={() => !roomInfo?.isDirect && setShowMembers(true)}
        >
          <TouchableOpacity onPress={() => router.back()} hitSlop={8} style={styles.backBtn}>
            <ArrowLeft size={22} color="#ffffff" />
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle} numberOfLines={1}>{roomInfo?.name ?? '…'}</Text>
            {headerSubtitle ? <Text style={styles.headerSub} numberOfLines={1}>{headerSubtitle}</Text> : null}
          </View>
          <View style={styles.headerActions}>
            {!roomInfo?.isDirect && (
              <TouchableOpacity hitSlop={8} onPress={() => setShowMembers(true)}>
                <Users size={20} color="#ffffff" />
              </TouchableOpacity>
            )}
            <TouchableOpacity hitSlop={8} onPress={() => Alert.alert('Calls coming in Phase 5')}>
              <Phone size={20} color="#ffffff" />
            </TouchableOpacity>
            <TouchableOpacity hitSlop={8} onPress={() => Alert.alert('Calls coming in Phase 5')}>
              <Video size={20} color="#ffffff" />
            </TouchableOpacity>
          </View>
        </TouchableOpacity>

        {/* Room ended banner */}
        {roomEnded && (
          <View style={styles.endedBanner}>
            <Text style={styles.endedText}>This room has ended</Text>
          </View>
        )}

        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={insets.top}
        >
          <FlashList
            data={listItems}
            keyExtractor={keyExtractor}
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

          {/* Reply / edit preview bar */}
          {(replyTarget || editingMessage) && (
            <View style={styles.replyBar}>
              <View style={styles.replyBarContent}>
                <Text style={styles.replyBarLabel}>
                  {isEditing ? 'Editing message' : `Reply to ${replyTarget!.senderName}`}
                </Text>
                <Text style={styles.replyBarText} numberOfLines={1}>
                  {isEditing ? editingMessage!.content : replyTarget!.content}
                </Text>
              </View>
              <TouchableOpacity onPress={() => { setReplyTarget(null); setEditingMessage(null); setInputText(''); }} hitSlop={8}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
          )}

          {/* Composer */}
          <View style={[styles.composer, { paddingBottom: insets.bottom + 8 }]}>
            <TextInput
              style={[styles.composerInput, isEditing && styles.composerInputEditing]}
              placeholder={composerPlaceholder}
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

      {/* Action sheet */}
      <ActionSheet
        message={actionTarget}
        isOwn={(actionTarget?.senderId ?? '') === (user?.id ?? '')}
        visible={showAction}
        onClose={closeAction}
        onReply={() => {
          if (actionTarget) { setReplyTarget(actionTarget); setEditingMessage(null); }
          closeAction();
        }}
        onCopy={() => {
          if (actionTarget) Share.share({ message: actionTarget.content }).catch(() => {});
          closeAction();
        }}
        onEdit={() => {
          if (actionTarget) {
            setEditingMessage(actionTarget);
            setReplyTarget(null);
            setInputText(actionTarget.content);
          }
          closeAction();
        }}
        onDelete={() => { if (actionTarget) handleDelete(actionTarget); }}
        onOpenReactions={() => {
          if (actionTarget) setReactionTarget(actionTarget.id);
          closeAction();
          setShowEmoji(true);
        }}
      />

      {/* Emoji picker */}
      <EmojiPicker
        visible={showEmoji}
        onClose={() => { setShowEmoji(false); setReactionTarget(null); }}
        onSelect={(emoji) => { if (reactionTarget) handleReaction(reactionTarget, emoji); }}
      />

      {/* Members sheet */}
      <MembersSheet
        visible={showMembers}
        onClose={() => setShowMembers(false)}
        members={members}
        onlineUsers={onlineUsers}
        roomName={roomInfo?.name ?? ''}
      />
    </GestureHandlerRootView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0a0f1e' },
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: '#0a0f1e' },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 12, paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: '#1B273E',
    backgroundColor: '#0a0f1e', gap: 8,
  },
  backBtn: { padding: 4 },
  headerCenter: { flex: 1 },
  headerTitle: { color: '#ffffff', fontSize: 16, fontWeight: '700' },
  headerSub: { color: '#64748B', fontSize: 12, marginTop: 1 },
  headerActions: { flexDirection: 'row', gap: 16, paddingRight: 4 },
  endedBanner: { backgroundColor: '#1B273E', paddingVertical: 8, alignItems: 'center' },
  endedText: { color: '#64748B', fontSize: 13, fontStyle: 'italic' },
  listContent: { paddingVertical: 8 },
  typingBanner: { paddingHorizontal: 16, paddingVertical: 4 },
  typingText: { color: '#64748B', fontSize: 12, fontStyle: 'italic' },
  replyBar: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#131C2E', borderTopWidth: 1, borderTopColor: '#1B273E',
    paddingHorizontal: 14, paddingVertical: 8, gap: 10,
  },
  replyBarContent: { flex: 1, borderLeftWidth: 3, borderLeftColor: '#007BFF', paddingLeft: 8 },
  replyBarLabel: { color: '#007BFF', fontSize: 12, fontWeight: '600' },
  replyBarText: { color: '#94a3b8', fontSize: 13 },
  composer: {
    flexDirection: 'row', alignItems: 'flex-end',
    backgroundColor: '#131C2E', borderTopWidth: 1, borderTopColor: '#1B273E',
    paddingHorizontal: 10, paddingTop: 8, gap: 8,
  },
  composerInput: {
    flex: 1, color: '#ffffff', fontSize: 15,
    backgroundColor: '#0a0f1e', borderRadius: 20,
    paddingHorizontal: 14, paddingVertical: Platform.OS === 'ios' ? 10 : 8,
    maxHeight: 120, borderWidth: 1, borderColor: '#1B273E',
  },
  composerInputEditing: { borderColor: '#007BFF' },
  sendBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#007BFF', alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  sendBtnDisabled: { backgroundColor: '#1B273E' },
});
