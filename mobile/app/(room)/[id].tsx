import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { Audio } from 'expo-av';
import * as SecureStore from 'expo-secure-store';
import {
  BarChart3,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  Copy,
  FileText,
  Film,
  FolderOpen,
  Forward,
  Mic,
  MoreVertical,
  Paperclip,
  Pencil,
  Phone,
  Pin,
  Reply,
  Search,
  Send,
  Smile,
  Sparkles,
  Square,
  Star,
  Trash2,
  Users,
  Video,
  X as XIcon,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CallData, Message, Room, RoomMemberSummary } from '@shared/types';
import { MessageStatus, MessageType, RoomType } from '@shared/types';
import { formatLastSeen } from '@shared/utils/presence';
import { generateShortID } from '@shared/utils/id';
import { getApiBase } from '@shared/services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { useWS, useSendWS } from '../../hooks/useWS';
import { send } from '../../services/wsClient';
import { useTheme } from '../../context/ThemeContext';
import { useRooms } from '../../hooks/useRooms';
import CallModal from '../../components/CallModal';
import RoomInfoModal from '../../components/RoomInfoModal';
import ChatProfileModal from '../../components/ChatProfileModal';
import PollModal from '../../components/PollModal';
import ResourceVaultModal from '../../components/ResourceVaultModal';

// ---------------------------------------------------------------------------
// WS payload types
// ---------------------------------------------------------------------------

interface RoomStatePayload { type: 'ROOM_STATE'; room: Room; messages: Message[]; }
interface ChatMessagePayload { type: 'CHAT_MESSAGE'; message: Message; }
interface MessagePatchPayload { type: string; message: Message; }
interface TypingPayload { type: 'TYPING_INDICATOR'; userId: string; userName: string; isTyping: boolean; }
interface RoomEndedPayload { type: 'ROOM_ENDED'; roomId: string; }
interface ReactionPayload { type: 'REACTION'; messageId: string; emoji: string; userId: string; reactions: Record<string, string[]>; }
interface MessagePinPayload { type: 'MESSAGE_PIN'; message: Message; }
interface CallInvitePayload { type: 'CALL_INVITE'; callId: string; roomId: string; roomName: string; kind: 'audio' | 'video'; callerName: string; callerAvatar?: string; }

// ---------------------------------------------------------------------------
// List item union type (messages + date separators)
// ---------------------------------------------------------------------------

type ListItem =
  | { kind: 'message'; item: Message; isGroupFirst: boolean; isGroupLast: boolean }
  | { kind: 'separator'; label: string; key: string };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatRelativeDay(ts: number): string {
  const now = new Date();
  const date = new Date(ts);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86_400_000);
  if (diffDays === 0) return 'today';
  if (diffDays === 1) return 'yesterday';
  return `${diffDays}d`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatRecordingSecs(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function getDayLabel(ts: number): string {
  const now = new Date();
  const date = new Date(ts);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

const AVATAR_COLORS = [
  '#6366F1', '#8B5CF6', '#EC4899', '#F59E0B', '#10B981',
  '#3B82F6', '#EF4444', '#14B8A6', '#F97316', '#06B6D4',
];

function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

/** Build the ListItem array from messages (newest first, since list is inverted). */
function buildListItems(msgs: Message[]): ListItem[] {
  if (msgs.length === 0) return [];

  // msgs are sorted oldest→newest; we process them to build groups, then reverse for inverted FlatList
  const GROUP_BREAK_MS = 5 * 60 * 1000;
  const items: ListItem[] = [];
  let dayKey = '';

  for (let i = 0; i < msgs.length; i++) {
    const msg = msgs[i];
    const prevMsg = i > 0 ? msgs[i - 1] : null;
    const nextMsg = i < msgs.length - 1 ? msgs[i + 1] : null;

    const prevSameSender = prevMsg && prevMsg.senderId === msg.senderId &&
      Math.abs(msg.timestamp - prevMsg.timestamp) < GROUP_BREAK_MS;
    const nextSameSender = nextMsg && nextMsg.senderId === msg.senderId &&
      Math.abs(nextMsg.timestamp - msg.timestamp) < GROUP_BREAK_MS;

    const isGroupFirst = !prevSameSender;
    const isGroupLast = !nextSameSender;

    const thisDayKey = getDayLabel(msg.timestamp);
    if (thisDayKey !== dayKey) {
      items.push({ kind: 'separator', label: thisDayKey, key: `separator_${thisDayKey}_${i}` });
      dayKey = thisDayKey;
    }

    items.push({ kind: 'message', item: msg, isGroupFirst, isGroupLast });
  }

  // Reverse so newest is at index 0 for inverted FlatList.
  return items.reverse();
}

// ---------------------------------------------------------------------------
// Emoji data
// ---------------------------------------------------------------------------

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];
const EMOJI_GRID = [
  '😀','😂','😍','🥰','😎','🤔','😢','😡',
  '👍','👎','❤️','🔥','🎉','✨','😊','🙏',
  '💪','🤝','😅','🤣','😇','🥳','😭','😤',
  '🤯','🥺','😴','🤑','😈','💀','👀','🫡',
  '🫠','🫶','💯','🎯','🚀','💎','🌟','⚡',
];

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------

export default function RoomScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, token } = useAuth();
  const sendWS = useSendWS();
  const { theme, accent } = useTheme();
  const { rooms } = useRooms();

  // Core state
  const [room, setRoom] = useState<Room | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [typingLabel, setTypingLabel] = useState<string | null>(null);
  const [dotCount, setDotCount] = useState(1);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Set<string>>(new Set());

  // Header UI state
  const [showKebabMenu, setShowKebabMenu] = useState(false);
  const [showRoomInfoSheet, setShowRoomInfoSheet] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  // Search
  const [searchMode, setSearchMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Members sheet
  const [showMembersSheet, setShowMembersSheet] = useState(false);
  const [members, setMembers] = useState<RoomMemberSummary[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);

  // New modal states
  const [callModalData, setCallModalData] = useState<{
    callId: string; roomId: string; roomName: string; kind: 'audio' | 'video';
    callerName: string; callerAvatar?: string; isIncoming: boolean;
  } | null>(null);
  const [showRoomInfoModal, setShowRoomInfoModal] = useState(false);
  const [roomInfoMembers, setRoomInfoMembers] = useState<RoomMemberSummary[]>([]);
  const [chatProfileTarget, setChatProfileTarget] = useState<{ roomId: string; userId: string } | null>(null);
  const [showPollModal, setShowPollModal] = useState(false);
  const [showResourceVault, setShowResourceVault] = useState(false);

  // Scroll-to-bottom FAB
  const [isScrolledUp, setIsScrolledUp] = useState(false);
  const flatListRef = useRef<FlatList<ListItem>>(null);

  // Compose state
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  // Reaction picker
  const [reactionPickerMessageId, setReactionPickerMessageId] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Feature 1 — Voice recording
  // ---------------------------------------------------------------------------
  const recordingRef = useRef<Audio.Recording | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSecs, setRecordingSecs] = useState(0);
  const recordingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingPulse = useRef(new Animated.Value(1)).current;

  // Pulsing animation while recording
  useEffect(() => {
    if (!isRecording) return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(recordingPulse, { toValue: 0.3, duration: 500, useNativeDriver: true }),
        Animated.timing(recordingPulse, { toValue: 1, duration: 500, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [isRecording, recordingPulse]);

  const handleStopRecording = useCallback(async () => {
    if (recordingIntervalRef.current) {
      clearInterval(recordingIntervalRef.current);
      recordingIntervalRef.current = null;
    }
    const recording = recordingRef.current;
    if (!recording) return;
    try {
      await recording.stopAndUnloadAsync();
      const uri = recording.getURI();
      setIsRecording(false);
      setRecordingSecs(0);
      recordingRef.current = null;
      if (!uri) return;
      const form = new FormData();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- React Native FormData requires object shape
      form.append('file', { uri, name: 'voice.m4a', type: 'audio/m4a' } as any);
      const res = await fetch(`${getApiBase()}/api/uploads/local`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token ?? ''}` },
        body: form,
      });
      if (!res.ok) throw new Error('Upload failed');
      const data = (await res.json()) as { url: string };
      send({
        type: 'CHAT_MESSAGE',
        messageType: 'AUDIO',
        content: 'Voice message',
        meta: { file: { url: data.url, name: 'Voice message', type: 'audio/m4a', size: 0 } },
        id: generateShortID(),
      });
    } catch {
      Alert.alert('Upload failed', 'Could not send voice message.');
    }
  }, [token]);

  const handleStartRecording = useCallback(async () => {
    const perm = await Audio.requestPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Microphone permission required');
      return;
    }
    await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
    const { recording } = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
    recordingRef.current = recording;
    setIsRecording(true);
    setRecordingSecs(0);
    recordingIntervalRef.current = setInterval(() => {
      setRecordingSecs((s) => s + 1);
    }, 1000);
  }, []);

  // ---------------------------------------------------------------------------
  // Feature 2 — Message starring
  // ---------------------------------------------------------------------------
  const [starredIds, setStarredIds] = useState<Set<string>>(new Set());
  const [showStarred, setShowStarred] = useState(false);

  // Load starred from SecureStore on mount / room change
  useEffect(() => {
    setStarredIds(new Set());
    SecureStore.getItemAsync(`chezadm_starred_${id}`)
      .then((raw) => {
        if (!raw) return;
        const arr = JSON.parse(raw) as string[];
        setStarredIds(new Set(arr));
      })
      .catch(() => { /* ignore */ });
  }, [id]);

  // Persist starred to SecureStore whenever it changes
  useEffect(() => {
    SecureStore.setItemAsync(`chezadm_starred_${id}`, JSON.stringify([...starredIds]))
      .catch(() => { /* ignore */ });
  }, [starredIds, id]);

  // ---------------------------------------------------------------------------
  // Feature 2 — Message forwarding
  // ---------------------------------------------------------------------------
  const [forwardingMessage, setForwardingMessage] = useState<Message | null>(null);

  // ---------------------------------------------------------------------------
  // Feature 3 — Pinned message banner
  // ---------------------------------------------------------------------------
  const [dismissedPinnedBanner, setDismissedPinnedBanner] = useState(false);

  // Reset banner dismiss when room changes
  useEffect(() => {
    setDismissedPinnedBanner(false);
  }, [id]);

  // Derived pinned message
  const pinnedMessage = messages.find((m) => m.isPinned) ?? null;

  // ---------------------------------------------------------------------------
  // Refs
  // ---------------------------------------------------------------------------
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messageMapRef = useRef<Map<string, Message>>(new Map());

  // ---------------------------------------------------------------------------
  // Keep messageMap in sync
  // ---------------------------------------------------------------------------
  useEffect(() => {
    messageMapRef.current = new Map(messages.map((m) => [m.id, m]));
  }, [messages]);

  // ---------------------------------------------------------------------------
  // Join / leave room
  // ---------------------------------------------------------------------------
  useEffect(() => {
    send({ type: 'JOIN_ROOM', roomId: id });
    return () => {
      send({ type: 'LEAVE_ROOM' });
    };
  }, [id]);

  // ---------------------------------------------------------------------------
  // WS: ROOM_STATE
  // ---------------------------------------------------------------------------
  useWS<RoomStatePayload>('ROOM_STATE', useCallback((data) => {
    setRoom(data.room);
    const sorted = [...data.messages].sort((a, b) => a.timestamp - b.timestamp);
    setMessages(sorted);
  }, []));

  // ---------------------------------------------------------------------------
  // WS: CHAT_MESSAGE
  // ---------------------------------------------------------------------------
  useWS<ChatMessagePayload>('CHAT_MESSAGE', useCallback((data) => {
    if (data.message.roomId !== id) return;
    setMessages((prev) => [...prev, data.message]);
  }, [id]));

  // ---------------------------------------------------------------------------
  // WS: MESSAGE patches
  // ---------------------------------------------------------------------------
  const patchMessage = useCallback((data: MessagePatchPayload) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === data.message.id ? data.message : m))
    );
  }, []);
  useWS<MessagePatchPayload>('MESSAGE_EDIT', patchMessage);
  useWS<MessagePatchPayload>('MESSAGE_DELETE', patchMessage);
  useWS<MessagePatchPayload>('MESSAGE_UPDATED', patchMessage);

  // ---------------------------------------------------------------------------
  // WS: REACTION
  // ---------------------------------------------------------------------------
  useWS<ReactionPayload>('REACTION', useCallback((data) => {
    setMessages((prev) =>
      prev.map((m) => m.id === data.messageId ? { ...m, reactions: data.reactions } : m)
    );
  }, []));

  // ---------------------------------------------------------------------------
  // WS: MESSAGE_PIN
  // ---------------------------------------------------------------------------
  useWS<MessagePinPayload>('MESSAGE_PIN', useCallback((data) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === data.message.id ? data.message : m))
    );
  }, []));

  // ---------------------------------------------------------------------------
  // WS: TYPING_INDICATOR
  // ---------------------------------------------------------------------------
  useWS<TypingPayload>('TYPING_INDICATOR', useCallback((data) => {
    if (data.userId === user?.id) return;
    if (data.isTyping) {
      setTypingLabel(`${data.userName} is typing…`);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => setTypingLabel(null), 3000);
    } else {
      setTypingLabel(null);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    }
  }, [user?.id]));

  // ---------------------------------------------------------------------------
  // WS: ROOM_ENDED
  // ---------------------------------------------------------------------------
  useWS<RoomEndedPayload>('ROOM_ENDED', useCallback((data) => {
    if (data.roomId !== id) return;
    Alert.alert('Room ended', 'This room has been ended.', [
      { text: 'OK', onPress: () => router.back() },
    ]);
  }, [id, router]));

  // ---------------------------------------------------------------------------
  // WS: CALL_INVITE (room-scoped — global is handled in _layout.tsx AppShell)
  // ---------------------------------------------------------------------------
  useWS<CallInvitePayload>('CALL_INVITE', useCallback((data) => {
    if (data.roomId !== id) return;
    setCallModalData({
      callId: data.callId,
      roomId: data.roomId,
      roomName: data.roomName,
      kind: data.kind,
      callerName: data.callerName,
      callerAvatar: data.callerAvatar,
      isIncoming: true,
    });
  }, [id]));

  // ---------------------------------------------------------------------------
  // Cleanup refs on unmount
  // ---------------------------------------------------------------------------
  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (typingDebounceRef.current) clearTimeout(typingDebounceRef.current);
      // Silently stop any active recording
      if (recordingRef.current) {
        recordingRef.current.stopAndUnloadAsync().catch(() => { /* ignore */ });
      }
      if (recordingIntervalRef.current) {
        clearInterval(recordingIntervalRef.current);
      }
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Typing indicator dots animation
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!typingLabel) return;
    const interval = setInterval(() => {
      setDotCount((c) => (c % 3) + 1);
    }, 400);
    return () => clearInterval(interval);
  }, [typingLabel]);

  // ---------------------------------------------------------------------------
  // Pre-fill input when editing
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (editingMessage) {
      setInputText(editingMessage.content);
    }
  }, [editingMessage]);

  // ---------------------------------------------------------------------------
  // Members sheet: fetch on open
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!showMembersSheet || !token) return;
    setMembersLoading(true);
    const url = `${process.env.EXPO_PUBLIC_API_URL ?? ''}/api/rooms/${id}/members`;
    fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((data: RoomMemberSummary[]) => setMembers(data))
      .catch(() => setMembers([]))
      .finally(() => setMembersLoading(false));
  }, [showMembersSheet, id, token]);

  // Load members for RoomInfoModal on open
  useEffect(() => {
    if (!showRoomInfoModal || !token) return;
    const url = `${process.env.EXPO_PUBLIC_API_URL ?? ''}/api/rooms/${id}/members`;
    fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((data: RoomMemberSummary[]) => setRoomInfoMembers(data))
      .catch(() => setRoomInfoMembers([]));
  }, [showRoomInfoModal, id, token]);

  // ---------------------------------------------------------------------------
  // Outgoing typing indicator (debounced)
  // ---------------------------------------------------------------------------
  const handleInputChange = useCallback((text: string) => {
    setInputText(text);
    if (!text) return;
    if (!typingDebounceRef.current) {
      send({ type: 'TYPING_INDICATOR', isTyping: true });
    }
    if (typingDebounceRef.current) clearTimeout(typingDebounceRef.current);
    typingDebounceRef.current = setTimeout(() => {
      send({ type: 'TYPING_INDICATOR', isTyping: false });
      typingDebounceRef.current = null;
    }, 2000);
  }, []);

  // ---------------------------------------------------------------------------
  // Send handler
  // ---------------------------------------------------------------------------
  const handleSend = useCallback(() => {
    const content = inputText.trim();
    if (!content) return;
    if (editingMessage) {
      send({ type: 'MESSAGE_EDIT', messageId: editingMessage.id, content });
      setEditingMessage(null);
    } else {
      sendWS({
        type: 'CHAT_MESSAGE',
        content,
        messageType: 'TEXT',
        id: generateShortID(),
        replyTo: replyingTo?.id,
      });
      setReplyingTo(null);
    }
    setInputText('');
    setShowEmojiPicker(false);
  }, [inputText, editingMessage, replyingTo, sendWS]);

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  const handleRevealSpoiler = useCallback((msgId: string) => {
    setRevealedSpoilers((prev) => {
      const next = new Set(prev);
      next.add(msgId);
      return next;
    });
  }, []);

  // ---------------------------------------------------------------------------
  // Derived data
  // ---------------------------------------------------------------------------
  const isDirect = room?.type === RoomType.PRIVATE || (room?.isDirect ?? false);

  const filteredMessages = searchMode && searchQuery.trim()
    ? messages.filter((m) => m.content.toLowerCase().includes(searchQuery.toLowerCase()))
    : messages;

  const listItems = buildListItems(filteredMessages);

  // ---------------------------------------------------------------------------
  // Render helpers
  // ---------------------------------------------------------------------------

  function renderBubbleBody(message: Message, isOwn: boolean) {
    if (message.isDeleted) {
      return <Text style={[styles.deletedText, { color: theme.muted }]}>This message was deleted.</Text>;
    }

    switch (message.type) {
      case MessageType.IMAGE:
      case MessageType.GIF: {
        const uri = message.meta?.file?.url ?? message.meta?.gif?.url ?? '';
        return (
          <TouchableOpacity onPress={() => Alert.alert('Image', 'Full-screen viewer coming in Phase 4')} activeOpacity={0.8}>
            <Image
              source={{ uri }}
              style={styles.imageThumbnail}
              contentFit="cover"
            />
          </TouchableOpacity>
        );
      }
      case MessageType.AUDIO:
        return (
          <View style={styles.fileRow}>
            <Mic color={theme.muted} size={18} />
            <Text style={[styles.messageText, isOwn ? styles.ownText : null, !isOwn ? { color: theme.text } : null, { marginLeft: 6 }]}>
              Voice message{message.meta?.file?.size ? `  ${formatBytes(message.meta.file.size)}` : ''}
            </Text>
          </View>
        );
      case MessageType.FILE:
        return (
          <View style={styles.fileRow}>
            <FileText color={theme.muted} size={18} />
            <Text style={[styles.messageText, isOwn ? styles.ownText : null, !isOwn ? { color: theme.text } : null, { marginLeft: 6 }]} numberOfLines={1}>
              {message.meta?.file?.name ?? 'File'}
              {message.meta?.file?.size ? `  ${formatBytes(message.meta.file.size)}` : ''}
            </Text>
          </View>
        );
      case MessageType.CALL: {
        let callData: CallData | null = null;
        try {
          callData = JSON.parse(message.content) as CallData;
        } catch {
          // fallback below
        }
        const isVideo = callData?.kind === 'video';
        const summary = callData
          ? `${isVideo ? 'Video' : 'Voice'} call · ${callData.outcome.charAt(0).toUpperCase() + callData.outcome.slice(1)}`
          : message.content;
        return (
          <View style={styles.fileRow}>
            {isVideo
              ? <Video color={theme.muted} size={18} />
              : <Phone color={theme.muted} size={18} />
            }
            <Text style={[styles.messageText, isOwn ? styles.ownText : null, !isOwn ? { color: theme.text } : null, { marginLeft: 6 }]}>
              {summary}
            </Text>
          </View>
        );
      }
      case MessageType.TEXT: {
        const isSpoilerHidden = message.isSpoiler && !revealedSpoilers.has(message.id);
        if (isSpoilerHidden) {
          return (
            <TouchableOpacity onPress={() => handleRevealSpoiler(message.id)} activeOpacity={0.7}>
              <Text style={[styles.messageText, isOwn ? styles.ownText : null, !isOwn ? { color: theme.text } : null, { opacity: 0.05 }]}>
                {message.content}
              </Text>
              <Text style={[styles.spoilerLabel, { color: theme.muted }]}>🔒 Tap to reveal</Text>
            </TouchableOpacity>
          );
        }
        return (
          <Text style={[styles.messageText, isOwn ? styles.ownText : null, !isOwn ? { color: theme.text } : null]}>
            {message.content}
            {message.isEdited ? <Text style={styles.editedSuffix}> (edited)</Text> : null}
          </Text>
        );
      }
      // Interactive widget types — TODO: implement interactive widgets
      case MessageType.POLL: {
        let pollData: { question: string; options: string[]; votes: Record<string, string[]> } | null = null;
        try {
          pollData = JSON.parse(message.content) as { question: string; options: string[]; votes: Record<string, string[]> };
        } catch {
          // fallback below
        }
        if (!pollData) {
          return (
            <View style={[styles.widgetCard, { borderColor: theme.border }]}>
              <Text style={[styles.widgetType, { color: theme.muted }]}>POLL</Text>
              <Text style={[styles.messageText, isOwn ? styles.ownText : null, !isOwn ? { color: theme.text } : null]} numberOfLines={3}>
                {message.content.slice(0, 80)}
              </Text>
            </View>
          );
        }
        const totalVotes = Object.values(pollData.votes ?? {}).reduce((sum, arr) => sum + arr.length, 0);
        return (
          <View style={[styles.widgetCard, { borderColor: accent.hex + '44' }]}>
            <Text style={[styles.widgetType, { color: accent.hex }]}>📊 POLL</Text>
            <Text style={[styles.messageText, isOwn ? styles.ownText : null, !isOwn ? { color: theme.text } : null, { marginBottom: 8 }]}>
              {pollData.question}
            </Text>
            {pollData.options.map((option) => {
              const voteList = pollData!.votes[option] ?? [];
              const count = voteList.length;
              const pct = totalVotes > 0 ? count / totalVotes : 0;
              return (
                <TouchableOpacity
                  key={option}
                  style={[styles.pollOptionRow, { borderColor: theme.border }]}
                  onPress={() => send({ type: 'POLL_VOTE', messageId: message.id, optionId: option })}
                  activeOpacity={0.7}
                >
                  <View style={[styles.pollBar, { backgroundColor: accent.hex + '33', width: `${Math.round(pct * 100)}%` as unknown as number }]} />
                  <Text style={[styles.pollOptionText, { color: isOwn ? '#ffffff' : theme.text }]}>{option}</Text>
                  <Text style={[styles.pollVoteCount, { color: theme.muted }]}>{count}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        );
      }
      case MessageType.TRIVIA:
      case MessageType.SPLIT:
      case MessageType.ICEBREAKER:
      case MessageType.DUEL:
      case MessageType.TIMER:
      case MessageType.SOUNDBOARD:
      case MessageType.STICKER:
      case MessageType.SYSTEM: {
        const label = message.type as string;
        return (
          <View style={[styles.widgetCard, { borderColor: theme.border }]}>
            <Text style={[styles.widgetType, { color: theme.muted }]}>{label}</Text>
            <Text style={[styles.messageText, isOwn ? styles.ownText : null, !isOwn ? { color: theme.text } : null]} numberOfLines={3}>
              {message.content.slice(0, 80)}
            </Text>
          </View>
        );
      }
      default:
        return (
          <Text style={[styles.messageText, isOwn ? styles.ownText : null, !isOwn ? { color: theme.text } : null]}>
            {message.content}
          </Text>
        );
    }
  }

  function renderMessageItem(listItem: ListItem) {
    if (listItem.kind === 'separator') {
      return (
        <View style={styles.separatorRow} key={listItem.key}>
          <View style={[styles.separatorLine, { backgroundColor: theme.border }]} />
          <Text style={[styles.separatorLabel, { color: theme.muted }]}>{listItem.label}</Text>
          <View style={[styles.separatorLine, { backgroundColor: theme.border }]} />
        </View>
      );
    }

    const { item: message, isGroupFirst, isGroupLast } = listItem;
    const isOwn = message.senderId === user?.id;
    const replyMessage = message.replyTo ? messageMapRef.current.get(message.replyTo) : undefined;
    const reactions = message.reactions ?? {};
    const hasReactions = Object.keys(reactions).some(
      (emoji) => Array.isArray(reactions[emoji]) && (reactions[emoji] as string[]).length > 0
    );

    return (
      <TouchableOpacity
        key={message.id}
        activeOpacity={0.85}
        onLongPress={() => setReactionPickerMessageId(message.id)}
        style={[styles.bubbleRow, isOwn ? styles.ownRow : styles.otherRow]}
      >
        <View style={styles.bubbleWrapper}>
          {/* Sender avatar + name: only for group rooms, others' messages, group-first */}
          {!isDirect && !isOwn && isGroupFirst && (
            <TouchableOpacity
              style={styles.senderHeaderRow}
              onPress={() => setChatProfileTarget({ roomId: id, userId: message.senderId })}
              activeOpacity={0.7}
            >
              <View style={[styles.miniAvatar, { backgroundColor: avatarColor(message.senderName) }]}>
                <Text style={styles.miniAvatarText}>{getInitials(message.senderName)}</Text>
              </View>
              <Text style={[styles.senderName, { color: theme.muted }]}>
                @{message.senderUsername ?? message.senderName}
              </Text>
            </TouchableOpacity>
          )}

          {/* Reply context */}
          {replyMessage && (
            <View style={[styles.replyBox, isOwn ? styles.ownReplyBox : styles.otherReplyBox]}>
              <Text style={styles.replyBoxSender}>{replyMessage.senderName}</Text>
              <Text style={[styles.replyText, { color: theme.muted }]} numberOfLines={1}>
                {replyMessage.content.slice(0, 60)}
              </Text>
            </View>
          )}

          {/* Bubble */}
          <View style={[
            styles.bubble,
            isOwn ? styles.ownBubble : null,
            !isOwn ? { backgroundColor: theme.card } : null,
            isGroupFirst && !isOwn ? styles.groupFirstOther : null,
            isGroupFirst && isOwn ? styles.groupFirstOwn : null,
            isGroupLast && !isOwn ? styles.groupLastOther : null,
            isGroupLast && isOwn ? styles.groupLastOwn : null,
          ]}>
            {renderBubbleBody(message, isOwn)}
          </View>

          {/* Timestamp row */}
          <View style={[styles.timestampRow, isOwn ? styles.ownTimestampRow : styles.otherTimestampRow]}>
            <Text style={[styles.msgTimestamp, { color: theme.muted }]}>
              {formatRelativeDay(message.timestamp) !== 'today'
                ? `${formatRelativeDay(message.timestamp)} · `
                : ''}
              {formatTime(message.timestamp)}
            </Text>
            {isOwn && !message.isDeleted && (
              message.status === MessageStatus.PENDING || message.status === MessageStatus.ERROR
                ? <Check color="#64748B" size={12} style={{ marginLeft: 3 }} />
                : <CheckCheck color="#3B82F6" size={12} style={{ marginLeft: 3 }} />
            )}
          </View>

          {/* Reactions */}
          {hasReactions && (
            <View style={[styles.reactionsRow, isOwn ? styles.ownReactionsRow : styles.otherReactionsRow]}>
              {Object.entries(reactions).map(([emoji, users]) => {
                const userList = Array.isArray(users) ? users as string[] : [];
                return userList.length > 0 ? (
                  <TouchableOpacity
                    key={emoji}
                    style={[styles.reactionPill, { backgroundColor: theme.border }]}
                    onPress={() => send({ type: 'REACTION', messageId: message.id, emoji })}
                    onLongPress={() => send({ type: 'REACTION', messageId: message.id, emoji })}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.reactionEmoji}>{emoji}</Text>
                    <Text style={[styles.reactionCount, { color: theme.muted }]}>{userList.length}</Text>
                  </TouchableOpacity>
                ) : null;
              })}
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  const reactionTargetMessage = reactionPickerMessageId
    ? messageMapRef.current.get(reactionPickerMessageId) ?? null
    : null;

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { paddingBottom: insets.bottom, backgroundColor: theme.bg }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={insets.top}
    >
      {/* ------------------------------------------------------------------ */}
      {/* Header */}
      {/* ------------------------------------------------------------------ */}
      <View style={[styles.header, { paddingTop: insets.top + 4, backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={8} style={styles.backBtn}>
          <ChevronLeft color={theme.text} size={24} />
        </TouchableOpacity>

        {searchMode ? (
          <View style={[styles.searchInputWrapper, { backgroundColor: theme.card }]}>
            <TextInput
              style={[styles.searchInput, { color: theme.text }]}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search messages…"
              placeholderTextColor={theme.muted}
              autoFocus
            />
            <TouchableOpacity onPress={() => { setSearchMode(false); setSearchQuery(''); }} hitSlop={8}>
              <XIcon color={theme.muted} size={18} />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={styles.headerCenter} onPress={() => setShowRoomInfoModal(true)} activeOpacity={0.7}>
            {isDirect ? (
              <>
                {room?.directParticipant?.avatarUrl ? (
                  <Image
                    source={{ uri: room.directParticipant.avatarUrl }}
                    style={styles.headerAvatar}
                    contentFit="cover"
                  />
                ) : (
                  <View style={[styles.headerAvatar, { backgroundColor: avatarColor(room?.directParticipant?.name ?? 'U'), alignItems: 'center', justifyContent: 'center' }]}>
                    <Text style={styles.headerAvatarInitials}>
                      {getInitials(room?.directParticipant?.name ?? 'U')}
                    </Text>
                  </View>
                )}
                <View style={styles.headerTextBlock}>
                  <Text style={[styles.headerName, { color: theme.text }]} numberOfLines={1}>
                    @{room?.directParticipant?.username ?? room?.directParticipant?.name ?? room?.name ?? '…'}
                  </Text>
                  {room?.directParticipant?.isOnline ? (
                    <View style={styles.onlineRow}>
                      <View style={styles.onlineDot} />
                      <Text style={styles.onlineText}>Online</Text>
                    </View>
                  ) : (
                    <Text style={[styles.subtitleText, { color: theme.muted }]} numberOfLines={1}>
                      {formatLastSeen(room?.directParticipant?.lastSeen)}
                    </Text>
                  )}
                </View>
              </>
            ) : (
              <>
                <View style={[styles.headerAvatar, { backgroundColor: avatarColor(room?.name ?? 'G'), alignItems: 'center', justifyContent: 'center' }]}>
                  <Text style={styles.headerAvatarInitials}>
                    {getInitials(room?.name ?? 'G')}
                  </Text>
                </View>
                <View style={styles.headerTextBlock}>
                  <Text style={[styles.headerName, { color: theme.text }]} numberOfLines={1}>{room?.name ?? '…'}</Text>
                  <Text style={[styles.subtitleText, { color: theme.muted }]} numberOfLines={1}>
                    {room ? `${room.memberCount ?? 0} members · ${room.onlineCount ?? 0} online` : ''}
                  </Text>
                </View>
              </>
            )}
          </TouchableOpacity>
        )}

        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={() => Alert.alert('Video call', 'Coming in Phase 4')}
            hitSlop={8}
            style={styles.headerIconBtn}
          >
            <Video color={theme.muted} size={20} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => Alert.alert('Phone call', 'Coming in Phase 4')}
            hitSlop={8}
            style={styles.headerIconBtn}
          >
            <Phone color={theme.muted} size={20} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setShowKebabMenu(true)}
            hitSlop={8}
            style={styles.headerIconBtn}
          >
            <MoreVertical color={theme.muted} size={20} />
          </TouchableOpacity>
        </View>
      </View>

      {/* ------------------------------------------------------------------ */}
      {/* Feature 3 — Pinned message banner */}
      {/* ------------------------------------------------------------------ */}
      {pinnedMessage && !dismissedPinnedBanner && (
        <TouchableOpacity
          style={[styles.pinnedBanner, { backgroundColor: theme.card, borderBottomColor: theme.border }]}
          onPress={() => {
            const idx = listItems.findIndex(
              (li) => li.kind === 'message' && li.item.id === pinnedMessage.id
            );
            if (idx >= 0) {
              try {
                flatListRef.current?.scrollToIndex({ index: idx, animated: true });
              } catch {
                // index out of range — ignore silently
              }
            }
          }}
          activeOpacity={0.7}
        >
          <Pin color={accent.hex} size={12} style={{ marginRight: 6 }} />
          <Text style={[styles.pinnedBannerText, { color: theme.text }]} numberOfLines={1}>
            {pinnedMessage.content}
          </Text>
          <TouchableOpacity
            onPress={(e) => { e.stopPropagation(); setDismissedPinnedBanner(true); }}
            hitSlop={8}
            style={styles.pinnedBannerClose}
          >
            <XIcon color={theme.muted} size={14} />
          </TouchableOpacity>
        </TouchableOpacity>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Messages list */}
      {/* ------------------------------------------------------------------ */}
      <View style={{ flex: 1 }}>
        {room === null ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator color="#10B981" size="large" />
          </View>
        ) : (
          <FlatList<ListItem>
            ref={flatListRef}
            data={listItems}
            keyExtractor={(item) => item.kind === 'message' ? item.item.id : item.key}
            renderItem={({ item }) => renderMessageItem(item)}
            inverted
            contentContainerStyle={styles.messageList}
            onScroll={(e) => {
              setIsScrolledUp(e.nativeEvent.contentOffset.y > 200);
            }}
            scrollEventThrottle={100}
            keyboardShouldPersistTaps="handled"
          />
        )}

        {/* Scroll to bottom FAB */}
        {isScrolledUp && (
          <TouchableOpacity
            style={styles.scrollToBottomFab}
            onPress={() => flatListRef.current?.scrollToOffset({ offset: 0, animated: true })}
            activeOpacity={0.8}
          >
            <ChevronDown color="#ffffff" size={22} />
          </TouchableOpacity>
        )}
      </View>

      {/* ------------------------------------------------------------------ */}
      {/* Typing indicator */}
      {/* ------------------------------------------------------------------ */}
      {typingLabel ? (
        <View style={styles.typingRow}>
          <Text style={[styles.typingText, { color: theme.muted }]}>
            {'·'.repeat(dotCount)} {typingLabel}
          </Text>
        </View>
      ) : null}

      {/* ------------------------------------------------------------------ */}
      {/* Edit bar */}
      {/* ------------------------------------------------------------------ */}
      {editingMessage && (
        <View style={[styles.contextBar, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
          <View style={styles.contextBarAccent} />
          <View style={styles.contextBarContent}>
            <Pencil color="#10B981" size={14} />
            <Text style={styles.contextBarTitle}>  Editing message</Text>
            <Text style={[styles.contextBarText, { color: theme.muted }]} numberOfLines={1}>
              {editingMessage.content.slice(0, 60)}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => { setEditingMessage(null); setInputText(''); }}
            hitSlop={8}
          >
            <XIcon color={theme.muted} size={18} />
          </TouchableOpacity>
        </View>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Reply bar */}
      {/* ------------------------------------------------------------------ */}
      {replyingTo && !editingMessage && (
        <View style={[styles.contextBar, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
          <View style={styles.contextBarAccent} />
          <View style={styles.contextBarContent}>
            <Reply color="#10B981" size={14} />
            <Text style={styles.contextBarTitle}>  {replyingTo.senderName}</Text>
            <Text style={[styles.contextBarText, { color: theme.muted }]} numberOfLines={1}>
              {replyingTo.content.slice(0, 60)}
            </Text>
          </View>
          <TouchableOpacity onPress={() => setReplyingTo(null)} hitSlop={8}>
            <XIcon color={theme.muted} size={18} />
          </TouchableOpacity>
        </View>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Emoji picker */}
      {/* ------------------------------------------------------------------ */}
      {showEmojiPicker && (
        <View style={[styles.emojiPickerContainer, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
          <FlatList
            data={EMOJI_GRID}
            numColumns={8}
            keyExtractor={(e) => e}
            renderItem={({ item: emoji }) => (
              <TouchableOpacity
                style={styles.emojiCell}
                onPress={() => {
                  setInputText((t) => t + emoji);
                  setShowEmojiPicker(false);
                }}
              >
                <Text style={styles.emojiCellText}>{emoji}</Text>
              </TouchableOpacity>
            )}
            scrollEnabled={false}
          />
        </View>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Input bar */}
      {/* ------------------------------------------------------------------ */}
      <View style={[styles.inputBar, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
        {isRecording ? (
          /* Recording UI */
          <View style={styles.recordingBar}>
            <Animated.View style={[styles.recordingDot, { opacity: recordingPulse }]} />
            <Text style={[styles.recordingTimer, { color: theme.text }]}>
              {formatRecordingSecs(recordingSecs)}
            </Text>
            <TouchableOpacity onPress={handleStopRecording} style={styles.sendBtn} activeOpacity={0.7}>
              <Square color="#EF4444" size={22} />
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.inputLeftIcons}>
              <TouchableOpacity
                onPress={() => Alert.alert('Attachments', 'Media upload coming in Phase 4')}
                hitSlop={6}
                style={styles.inputIconBtn}
              >
                <Paperclip color={theme.muted} size={20} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setShowEmojiPicker((v) => !v)}
                hitSlop={6}
                style={styles.inputIconBtn}
              >
                <Smile color={showEmojiPicker ? '#10B981' : theme.muted} size={20} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => Alert.alert('GIF', 'GIF picker coming in Phase 4')}
                hitSlop={6}
                style={styles.inputIconBtn}
              >
                <Film color={theme.muted} size={20} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setShowPollModal(true)}
                hitSlop={6}
                style={styles.inputIconBtn}
              >
                <BarChart3 color={theme.muted} size={20} />
              </TouchableOpacity>
            </View>
            <TextInput
              style={[styles.input, { color: theme.text, backgroundColor: theme.card }]}
              value={inputText}
              onChangeText={handleInputChange}
              placeholder="Write a message or /command…"
              placeholderTextColor={theme.muted}
              multiline
              maxLength={2000}
            />
            {inputText.trim().length === 0 ? (
              <TouchableOpacity
                onPress={handleStartRecording}
                hitSlop={6}
                style={styles.sendBtn}
              >
                <Mic color={theme.muted} size={22} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={handleSend}
                style={styles.sendBtn}
                activeOpacity={0.7}
              >
                <Send color="#10B981" size={22} />
              </TouchableOpacity>
            )}
          </>
        )}
      </View>

      {/* ================================================================== */}
      {/* Kebab menu modal */}
      {/* ================================================================== */}
      <Modal
        visible={showKebabMenu}
        transparent
        animationType="fade"
        onRequestClose={() => setShowKebabMenu(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowKebabMenu(false)}
        />
        <View style={[styles.kebabPanel, { paddingBottom: insets.bottom + 8, backgroundColor: theme.card }]}>
          {/* Search messages */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setSearchMode(true); setShowKebabMenu(false); }}
          >
            <Search color={theme.muted} size={18} />
            <Text style={[styles.kebabLabel, { color: theme.text }]}>Search messages</Text>
          </TouchableOpacity>
          {/* Shared files */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setShowResourceVault(true); setShowKebabMenu(false); }}
          >
            <FolderOpen color={theme.muted} size={18} />
            <Text style={[styles.kebabLabel, { color: theme.text }]}>Shared files</Text>
          </TouchableOpacity>
          {/* Room members / info */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setShowRoomInfoModal(true); setShowKebabMenu(false); }}
          >
            <Users color={theme.muted} size={18} />
            <Text style={[styles.kebabLabel, { color: theme.text }]}>Room members</Text>
          </TouchableOpacity>
          {/* Starred messages */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setShowStarred(true); setShowKebabMenu(false); }}
          >
            <Star color={theme.muted} size={18} />
            <Text style={[styles.kebabLabel, { color: theme.text }]}>Starred Messages</Text>
          </TouchableOpacity>
          {/* AI assistants */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { Alert.alert('AI assistants', 'Coming in Phase 4'); setShowKebabMenu(false); }}
          >
            <Sparkles color={theme.muted} size={18} />
            <Text style={[styles.kebabLabel, { color: theme.text }]}>AI assistants</Text>
          </TouchableOpacity>
          {/* Mute toggle */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setIsMuted((v) => !v); setShowKebabMenu(false); }}
          >
            {isMuted ? <Bell color={theme.muted} size={18} /> : <BellOff color={theme.muted} size={18} />}
            <Text style={[styles.kebabLabel, { color: theme.text }]}>{isMuted ? 'Unmute' : 'Mute notifications'}</Text>
          </TouchableOpacity>
          {/* Notifications */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { Alert.alert('Notifications', 'Manage in Settings'); setShowKebabMenu(false); }}
          >
            <Bell color={theme.muted} size={18} />
            <Text style={[styles.kebabLabel, { color: theme.text }]}>Notifications</Text>
          </TouchableOpacity>
          {/* Dismiss */}
          <TouchableOpacity
            style={[styles.kebabRow, styles.kebabDismissRow, { borderTopColor: theme.border }]}
            onPress={() => setShowKebabMenu(false)}
          >
            <Text style={[styles.kebabDismissLabel, { color: theme.muted }]}>Dismiss</Text>
          </TouchableOpacity>
        </View>
      </Modal>

      {/* ================================================================== */}
      {/* Members sheet modal */}
      {/* ================================================================== */}
      <Modal
        visible={showMembersSheet}
        transparent
        animationType="slide"
        onRequestClose={() => setShowMembersSheet(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowMembersSheet(false)}
        />
        <View style={[styles.membersPanel, { paddingBottom: insets.bottom + 8, backgroundColor: theme.card }]}>
          <View style={[styles.membersPanelHeader, { borderBottomColor: theme.border }]}>
            <Text style={[styles.membersPanelTitle, { color: theme.text }]}>Room members</Text>
            <TouchableOpacity onPress={() => setShowMembersSheet(false)} hitSlop={8}>
              <XIcon color={theme.muted} size={22} />
            </TouchableOpacity>
          </View>
          {membersLoading ? (
            <ActivityIndicator color="#10B981" style={{ marginTop: 20 }} />
          ) : (
            <FlatList
              data={members}
              keyExtractor={(m) => m.id}
              renderItem={({ item: m }) => (
                <View style={styles.memberRow}>
                  <View style={styles.memberAvatarWrapper}>
                    {m.avatarUrl ? (
                      <Image source={{ uri: m.avatarUrl }} style={styles.memberAvatar} contentFit="cover" />
                    ) : (
                      <View style={[styles.memberAvatar, { backgroundColor: avatarColor(m.name), alignItems: 'center', justifyContent: 'center' }]}>
                        <Text style={styles.memberAvatarInitials}>{getInitials(m.name)}</Text>
                      </View>
                    )}
                    {m.isOnline && (
                      <View style={[styles.memberOnlineDot, { borderColor: theme.card }]} />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.memberName, { color: theme.text }]}>{m.name}</Text>
                    <Text style={[styles.memberUsername, { color: theme.muted }]}>@{m.username ?? m.name}</Text>
                  </View>
                </View>
              )}
            />
          )}
        </View>
      </Modal>

      {/* ================================================================== */}
      {/* Reaction picker + message actions modal */}
      {/* ================================================================== */}
      <Modal
        visible={reactionPickerMessageId !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setReactionPickerMessageId(null)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setReactionPickerMessageId(null)}
        />
        {reactionTargetMessage && (
          <View style={[styles.reactionPickerContainer, { backgroundColor: theme.card }]}>
            {/* Quick reactions */}
            <View style={styles.quickReactionsRow}>
              {QUICK_REACTIONS.map((emoji) => (
                <TouchableOpacity
                  key={emoji}
                  style={styles.quickReactionBtn}
                  onPress={() => {
                    send({ type: 'REACTION', messageId: reactionPickerMessageId, emoji });
                    setReactionPickerMessageId(null);
                  }}
                >
                  <Text style={styles.quickReactionEmoji}>{emoji}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Message actions */}
            <View style={[styles.msgActionsRow, { borderTopColor: theme.border }]}>
              {/* Reply */}
              <TouchableOpacity
                style={styles.msgActionBtn}
                onPress={() => {
                  setReplyingTo(reactionTargetMessage);
                  setReactionPickerMessageId(null);
                }}
              >
                <Reply color={theme.muted} size={18} />
                <Text style={[styles.msgActionLabel, { color: theme.muted }]}>Reply</Text>
              </TouchableOpacity>
              {/* Copy */}
              <TouchableOpacity
                style={styles.msgActionBtn}
                onPress={() => {
                  Share.share({ message: reactionTargetMessage.content });
                  setReactionPickerMessageId(null);
                }}
              >
                <Copy color={theme.muted} size={18} />
                <Text style={[styles.msgActionLabel, { color: theme.muted }]}>Copy</Text>
              </TouchableOpacity>
              {/* Star / Unstar */}
              {starredIds.has(reactionTargetMessage.id) ? (
                <TouchableOpacity
                  style={styles.msgActionBtn}
                  onPress={() => {
                    setStarredIds((prev) => {
                      const next = new Set(prev);
                      next.delete(reactionTargetMessage.id);
                      return next;
                    });
                    setReactionPickerMessageId(null);
                  }}
                >
                  <Star color="#F59E0B" size={18} />
                  <Text style={[styles.msgActionLabel, { color: '#F59E0B' }]}>Unstar</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={styles.msgActionBtn}
                  onPress={() => {
                    setStarredIds((prev) => new Set([...prev, reactionTargetMessage.id]));
                    setReactionPickerMessageId(null);
                  }}
                >
                  <Star color={theme.muted} size={18} />
                  <Text style={[styles.msgActionLabel, { color: theme.muted }]}>Star</Text>
                </TouchableOpacity>
              )}
              {/* Forward */}
              <TouchableOpacity
                style={styles.msgActionBtn}
                onPress={() => {
                  setForwardingMessage(reactionTargetMessage);
                  setReactionPickerMessageId(null);
                }}
              >
                <Forward color={theme.muted} size={18} />
                <Text style={[styles.msgActionLabel, { color: theme.muted }]}>Forward</Text>
              </TouchableOpacity>
              {/* Edit — own non-deleted only */}
              {reactionTargetMessage.senderId === user?.id && !reactionTargetMessage.isDeleted && (
                <TouchableOpacity
                  style={styles.msgActionBtn}
                  onPress={() => {
                    setEditingMessage(reactionTargetMessage);
                    setReactionPickerMessageId(null);
                  }}
                >
                  <Pencil color={theme.muted} size={18} />
                  <Text style={[styles.msgActionLabel, { color: theme.muted }]}>Edit</Text>
                </TouchableOpacity>
              )}
              {/* Delete — own only */}
              {reactionTargetMessage.senderId === user?.id && (
                <TouchableOpacity
                  style={styles.msgActionBtn}
                  onPress={() => {
                    Alert.alert('Delete', 'Delete this message?', [
                      { text: 'Cancel' },
                      {
                        text: 'Delete',
                        style: 'destructive',
                        onPress: () => {
                          send({ type: 'MESSAGE_DELETE', messageId: reactionTargetMessage.id });
                          setReactionPickerMessageId(null);
                        },
                      },
                    ]);
                  }}
                >
                  <Trash2 color="#EF4444" size={18} />
                  <Text style={[styles.msgActionLabel, { color: '#EF4444' }]}>Delete</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}
      </Modal>

      {/* ================================================================== */}
      {/* Starred messages bottom sheet */}
      {/* ================================================================== */}
      <Modal
        visible={showStarred}
        transparent
        animationType="slide"
        onRequestClose={() => setShowStarred(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowStarred(false)}
        />
        <View style={[styles.membersPanel, { paddingBottom: insets.bottom + 8, backgroundColor: theme.card }]}>
          <View style={[styles.membersPanelHeader, { borderBottomColor: theme.border }]}>
            <Text style={[styles.membersPanelTitle, { color: theme.text }]}>Starred Messages</Text>
            <TouchableOpacity onPress={() => setShowStarred(false)} hitSlop={8}>
              <XIcon color={theme.muted} size={22} />
            </TouchableOpacity>
          </View>
          {starredIds.size === 0 ? (
            <View style={styles.emptyStateContainer}>
              <Text style={[styles.emptyStateText, { color: theme.muted }]}>No starred messages</Text>
            </View>
          ) : (
            <FlatList
              data={messages.filter((m) => starredIds.has(m.id))}
              keyExtractor={(m) => m.id}
              renderItem={({ item: m }) => (
                <TouchableOpacity
                  style={[styles.starredRow, { borderBottomColor: theme.border }]}
                  onPress={() => setShowStarred(false)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.starredTimestamp, { color: theme.muted }]}>
                    {formatTime(m.timestamp)} · {m.senderName}
                  </Text>
                  <Text style={[styles.starredContent, { color: theme.text }]} numberOfLines={1}>
                    {m.content}
                  </Text>
                </TouchableOpacity>
              )}
            />
          )}
        </View>
      </Modal>

      {/* ================================================================== */}
      {/* Forward room picker bottom sheet */}
      {/* ================================================================== */}
      <Modal
        visible={forwardingMessage !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setForwardingMessage(null)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setForwardingMessage(null)}
        />
        <View style={[styles.membersPanel, { paddingBottom: insets.bottom + 8, backgroundColor: theme.card }]}>
          <View style={[styles.membersPanelHeader, { borderBottomColor: theme.border }]}>
            <Text style={[styles.membersPanelTitle, { color: theme.text }]}>Forward to…</Text>
            <TouchableOpacity onPress={() => setForwardingMessage(null)} hitSlop={8}>
              <XIcon color={theme.muted} size={22} />
            </TouchableOpacity>
          </View>
          <FlatList
            data={rooms}
            keyExtractor={(r) => r.id}
            renderItem={({ item: r }) => (
              <TouchableOpacity
                style={styles.memberRow}
                activeOpacity={0.7}
                onPress={async () => {
                  if (!forwardingMessage) return;
                  try {
                    const res = await fetch(
                      `${getApiBase()}/api/rooms/${r.id}/messages/${forwardingMessage.id}/forward`,
                      { method: 'POST', headers: { Authorization: `Bearer ${token ?? ''}` } }
                    );
                    if (!res.ok) throw new Error('Forward failed');
                    Alert.alert('Forwarded');
                    setForwardingMessage(null);
                  } catch {
                    Alert.alert('Could not forward message.');
                  }
                }}
              >
                <View style={[styles.memberAvatarWrapper]}>
                  <View style={[styles.memberAvatar, { backgroundColor: avatarColor(r.name), alignItems: 'center', justifyContent: 'center' }]}>
                    <Text style={styles.memberAvatarInitials}>{getInitials(r.name)}</Text>
                  </View>
                </View>
                <Text style={[styles.memberName, { color: theme.text }]}>{r.name}</Text>
              </TouchableOpacity>
            )}
          />
        </View>
      </Modal>

      {/* ================================================================== */}
      {/* RoomInfoModal — replaces the old placeholder sheet */}
      {/* ================================================================== */}
      {room && (
        <RoomInfoModal
          visible={showRoomInfoModal}
          room={room}
          members={roomInfoMembers}
          onClose={() => setShowRoomInfoModal(false)}
          token={token}
        />
      )}

      {/* ================================================================== */}
      {/* ChatProfileModal */}
      {/* ================================================================== */}
      {chatProfileTarget && (
        <ChatProfileModal
          visible={chatProfileTarget !== null}
          roomId={chatProfileTarget.roomId}
          userId={chatProfileTarget.userId}
          onClose={() => setChatProfileTarget(null)}
        />
      )}

      {/* ================================================================== */}
      {/* PollModal */}
      {/* ================================================================== */}
      <PollModal
        visible={showPollModal}
        roomId={id}
        onClose={() => setShowPollModal(false)}
      />

      {/* ================================================================== */}
      {/* ResourceVaultModal */}
      {/* ================================================================== */}
      <ResourceVaultModal
        visible={showResourceVault}
        roomId={id}
        onClose={() => setShowResourceVault(false)}
      />

      {/* ================================================================== */}
      {/* CallModal */}
      {/* ================================================================== */}
      {callModalData !== null && (
        <CallModal
          visible
          callId={callModalData.callId}
          roomId={callModalData.roomId}
          roomName={callModalData.roomName}
          kind={callModalData.kind}
          callerName={callModalData.callerName}
          callerAvatar={callModalData.callerAvatar}
          isIncoming={callModalData.isIncoming}
          onClose={() => setCallModalData(null)}
        />
      )}
    </KeyboardAvoidingView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  // ---- Header ----
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    paddingHorizontal: 8,
    paddingBottom: 10,
    minHeight: 56,
  },
  backBtn: {
    padding: 6,
    marginRight: 2,
  },
  headerCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  headerAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    marginRight: 8,
  },
  headerAvatarInitials: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  headerTextBlock: {
    flex: 1,
    justifyContent: 'center',
  },
  headerName: {
    fontSize: 15,
    fontWeight: '700',
  },
  subtitleText: {
    fontSize: 11,
    marginTop: 1,
  },
  onlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 1,
  },
  onlineDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#10B981',
    marginRight: 4,
  },
  onlineText: {
    color: '#10B981',
    fontSize: 11,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 4,
  },
  headerIconBtn: {
    padding: 6,
    marginLeft: 2,
  },
  // ---- Pinned banner ----
  pinnedBanner: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    borderBottomWidth: 1,
  },
  pinnedBannerText: {
    flex: 1,
    fontSize: 13,
  },
  pinnedBannerClose: {
    paddingLeft: 8,
  },
  // ---- Search ----
  searchInputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginHorizontal: 4,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
  },
  // ---- Loading ----
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // ---- Message list ----
  messageList: {
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  bubbleRow: {
    marginVertical: 1,
    paddingHorizontal: 4,
  },
  ownRow: {
    alignItems: 'flex-end',
  },
  otherRow: {
    alignItems: 'flex-start',
  },
  bubbleWrapper: {
    maxWidth: '78%',
  },
  // ---- Sender header ----
  senderHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 3,
    marginLeft: 2,
  },
  miniAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 5,
  },
  miniAvatarText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '700',
  },
  senderName: {
    fontSize: 11,
  },
  // ---- Reply box ----
  replyBox: {
    borderRadius: 6,
    padding: 6,
    marginBottom: 2,
    borderLeftWidth: 3,
  },
  ownReplyBox: {
    backgroundColor: '#1a3a6e',
    borderLeftColor: '#10B981',
  },
  otherReplyBox: {
    backgroundColor: '#1a2a3e',
    borderLeftColor: '#10B981',
  },
  replyBoxSender: {
    color: '#10B981',
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 1,
  },
  replyText: {
    fontSize: 12,
  },
  // ---- Bubble ----
  bubble: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  ownBubble: {
    backgroundColor: '#10B981',
    borderBottomRightRadius: 4,
  },
  groupFirstOther: {
    borderTopLeftRadius: 16,
  },
  groupFirstOwn: {
    borderTopRightRadius: 16,
  },
  groupLastOther: {
    borderBottomLeftRadius: 4,
  },
  groupLastOwn: {
    borderBottomRightRadius: 4,
  },
  messageText: {
    fontSize: 14,
    lineHeight: 20,
  },
  ownText: {
    color: '#ffffff',
  },
  deletedText: {
    fontSize: 13,
    fontStyle: 'italic',
  },
  editedSuffix: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 11,
  },
  spoilerLabel: {
    fontSize: 11,
    textAlign: 'center',
    marginTop: 2,
  },
  // ---- Image / file ----
  imageThumbnail: {
    width: 200,
    height: 150,
    borderRadius: 8,
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  // ---- Widget card ----
  widgetCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 8,
  },
  widgetType: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  // ---- Timestamp ----
  timestampRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  ownTimestampRow: {
    justifyContent: 'flex-end',
  },
  otherTimestampRow: {
    justifyContent: 'flex-start',
  },
  msgTimestamp: {
    fontSize: 10,
  },
  // ---- Reactions ----
  reactionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 3,
    gap: 4,
  },
  ownReactionsRow: {
    justifyContent: 'flex-end',
  },
  otherReactionsRow: {
    justifyContent: 'flex-start',
  },
  reactionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  reactionEmoji: {
    fontSize: 14,
  },
  reactionCount: {
    fontSize: 11,
    marginLeft: 3,
  },
  // ---- Date separator ----
  separatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 10,
    paddingHorizontal: 8,
  },
  separatorLine: {
    flex: 1,
    height: 1,
  },
  separatorLabel: {
    fontSize: 11,
    marginHorizontal: 10,
  },
  // ---- Typing indicator ----
  typingRow: {
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  typingText: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  // ---- Context bars (reply / edit) ----
  contextBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  contextBarAccent: {
    width: 3,
    height: '100%',
    backgroundColor: '#10B981',
    borderRadius: 2,
    marginRight: 10,
    minHeight: 36,
  },
  contextBarContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  contextBarTitle: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '600',
  },
  contextBarText: {
    fontSize: 12,
    marginLeft: 4,
    flex: 1,
  },
  // ---- Emoji picker ----
  emojiPickerContainer: {
    borderTopWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  emojiCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 6,
  },
  emojiCellText: {
    fontSize: 22,
  },
  // ---- Input bar ----
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderTopWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  inputLeftIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 4,
  },
  inputIconBtn: {
    padding: 6,
  },
  input: {
    flex: 1,
    fontSize: 14,
    maxHeight: 100,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    marginRight: 6,
  },
  sendBtn: {
    padding: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // ---- Recording bar ----
  recordingBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  recordingDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#EF4444',
    marginRight: 10,
  },
  recordingTimer: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
  },
  // ---- Scroll to bottom FAB ----
  scrollToBottomFab: {
    position: 'absolute',
    bottom: 16,
    right: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
  },
  // ---- Modal backdrop ----
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  // ---- Kebab menu ----
  kebabPanel: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 12,
  },
  kebabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  kebabLabel: {
    fontSize: 15,
    marginLeft: 14,
  },
  kebabDismissRow: {
    justifyContent: 'center',
    borderTopWidth: 1,
    marginTop: 4,
  },
  kebabDismissLabel: {
    fontSize: 15,
  },
  // ---- Members sheet ----
  membersPanel: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '75%',
    paddingTop: 12,
  },
  membersPanelHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  membersPanelTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  memberAvatarWrapper: {
    marginRight: 12,
    position: 'relative',
  },
  memberAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  memberAvatarInitials: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  memberOnlineDot: {
    position: 'absolute',
    bottom: 1,
    right: 1,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#10B981',
    borderWidth: 1.5,
  },
  memberName: {
    fontSize: 14,
    fontWeight: '600',
  },
  memberUsername: {
    fontSize: 12,
    marginTop: 1,
  },
  // ---- Starred messages ----
  starredRow: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  starredTimestamp: {
    fontSize: 11,
    marginBottom: 2,
  },
  starredContent: {
    fontSize: 14,
  },
  // ---- Empty state ----
  emptyStateContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  emptyStateText: {
    fontSize: 14,
  },
  // ---- Reaction picker modal ----
  reactionPickerContainer: {
    position: 'absolute',
    left: 20,
    right: 20,
    top: '35%',
    borderRadius: 16,
    padding: 16,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
  },
  quickReactionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 16,
  },
  quickReactionBtn: {
    padding: 6,
  },
  quickReactionEmoji: {
    fontSize: 28,
  },
  msgActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    flexWrap: 'wrap',
    borderTopWidth: 1,
    paddingTop: 12,
  },
  msgActionBtn: {
    alignItems: 'center',
    padding: 8,
  },
  msgActionLabel: {
    fontSize: 11,
    marginTop: 4,
  },
  // ---- Room info avatar ----
  roomInfoAvatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
  },
  // ---- Poll bubble ----
  pollOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    marginBottom: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    overflow: 'hidden',
    position: 'relative',
  },
  pollBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 8,
  },
  pollOptionText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
  },
  pollVoteCount: {
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 6,
  },
});
