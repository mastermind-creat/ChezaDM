import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import {
  Bell,
  BellOff,
  Bot,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  Coins,
  Copy,
  FileText,
  FolderOpen,
  Globe,
  Mic,
  MoreVertical,
  Paperclip,
  Pencil,
  Phone,
  Reply,
  Search,
  Send,
  Smile,
  Sparkles,
  Trash2,
  Users,
  Video,
  X as XIcon,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CallData, Message, Room, RoomMemberSummary } from '@shared/types';
import { BotType, MessageStatus, MessageType, RoomType } from '@shared/types';
import { formatLastSeen } from '@shared/utils/presence';
import { generateShortID } from '@shared/utils/id';
import { generateBotResponse, getApiBase, polishDraft } from '@shared/services/apiClient';
import { useAuth } from '../../context/AuthContext';
import { resolveAccentHex, resolveThemeOption, useTheme } from '../../context/ThemeContext';
import { useWS, useSendWS } from '../../hooks/useWS';
import { send } from '../../services/wsClient';
import ChatBackdropView from '../../components/ChatBackdropView';
import BotControlSheet from '../../components/BotControlSheet';
import RoomInfoModal from '../../components/RoomInfoModal';
import ChatProfileModal from '../../components/ChatProfileModal';
import TipModal, { type TipTarget } from '../../components/TipModal';
import { renderRichMessageText, stripMarkdownFormatting } from '../../utils/richText';

// ---------------------------------------------------------------------------
// WS payload types
// ---------------------------------------------------------------------------

interface RoomStatePayload { type: 'ROOM_STATE'; room: Room; messages: Message[]; }
interface RoomUpdatedPayload { type: 'ROOM_UPDATED'; room?: Room; clearPersonalTheme?: boolean; members?: RoomMemberSummary[]; }
interface BotsUpdatedPayload { type: 'BOTS_UPDATED'; roomId?: string; activeBots: BotType[]; }
interface ChatMessagePayload { type: 'CHAT_MESSAGE'; message: Message; }
interface MessagePatchPayload { type: string; message: Message; }
interface TypingPayload { type: 'TYPING_INDICATOR'; userId: string; userName: string; isTyping: boolean; }
interface RoomEndedPayload { type: 'ROOM_ENDED'; roomId: string; }
interface ReactionPayload { type: 'REACTION'; messageId: string; emoji: string; userId: string; reactions: Record<string, string[]>; }
interface MessagePinPayload { type: 'MESSAGE_PIN'; message: Message; }

const QUICK_BOT_CHIPS: { type: BotType; label: string; color: string }[] = [
  { type: BotType.MEME, label: 'Cheka', color: '#F59E0B' },
  { type: BotType.HELPER, label: 'Rafiki', color: '#10B981' },
  { type: BotType.SUMMARY, label: 'Recap', color: '#8B5CF6' },
  { type: BotType.TRANSLATOR, label: 'Mtafsiri', color: '#14B8A6' },
];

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
  // Separators should appear above the first message of their day in UI,
  // which means below in the reversed array — so after reversing they end up correctly positioned.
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
  const { theme: globalTheme, accent: globalAccent, backdrop: globalBackdrop } = useTheme();
  const sendWS = useSendWS();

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
  const [showBotSheet, setShowBotSheet] = useState(false);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const [tipTarget, setTipTarget] = useState<TipTarget | null>(null);
  const [isMuted, setIsMuted] = useState(false);

  // AI state
  const [aiLoadingBot, setAiLoadingBot] = useState<BotType | null>(null);
  const [polishingDraft, setPolishingDraft] = useState(false);

  // Search
  const [searchMode, setSearchMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Members sheet
  const [showMembersSheet, setShowMembersSheet] = useState(false);
  const [members, setMembers] = useState<RoomMemberSummary[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);

  // Scroll-to-bottom FAB
  const [isScrolledUp, setIsScrolledUp] = useState(false);
  const flatListRef = useRef<FlatList<ListItem>>(null);

  // Compose state
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  // Reaction picker
  const [reactionPickerMessageId, setReactionPickerMessageId] = useState<string | null>(null);

  // Refs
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
  // WS: ROOM_STATE, ROOM_UPDATED, BOTS_UPDATED
  // ---------------------------------------------------------------------------
  useWS<RoomStatePayload>('ROOM_STATE', useCallback((data) => {
    setRoom(data.room);
    setIsMuted(Boolean(data.room.isMuted));
    const sorted = [...data.messages].sort((a, b) => a.timestamp - b.timestamp);
    setMessages(sorted);
  }, []));

  useWS<RoomUpdatedPayload>('ROOM_UPDATED', useCallback((data) => {
    if (data.members) {
      setMembers(data.members);
    }
    setRoom((prev) => {
      if (!prev) return data.room ?? prev;
      if (data.room?.id && data.room.id !== prev.id) return prev;
      const merged: Room = {
        ...prev,
        ...(data.room ?? {}),
        ...(data.clearPersonalTheme
          ? { theme: undefined, accentColor: undefined, wallpaper: undefined }
          : {}),
      };
      if (typeof data.room?.isMuted === 'boolean') {
        setIsMuted(data.room.isMuted);
      }
      return merged;
    });
  }, []));

  useWS<BotsUpdatedPayload>('BOTS_UPDATED', useCallback((data) => {
    if (data.roomId && data.roomId !== id) return;
    setRoom((prev) => (prev ? { ...prev, activeBots: data.activeBots } : prev));
  }, [id]));

  // ---------------------------------------------------------------------------
  // WS: CHAT_MESSAGE
  // ---------------------------------------------------------------------------
  useWS<ChatMessagePayload>('CHAT_MESSAGE', useCallback((data) => {
    if (data.message.roomId !== id) return;
    setMessages((prev) =>
      prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]
    );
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
  // Cleanup refs on unmount
  // ---------------------------------------------------------------------------
  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (typingDebounceRef.current) clearTimeout(typingDebounceRef.current);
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
  // Members sheet / room info: fetch on open
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if ((!showMembersSheet && !showRoomInfoSheet) || !token) return;
    setMembersLoading(true);
    const base = getApiBase() || process.env.EXPO_PUBLIC_API_URL || '';
    fetch(`${base}/api/rooms/${id}/members`, {
      headers: {
        'X-Requested-With': 'ChezaDM',
        Authorization: `Bearer ${token}`,
      },
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((data: RoomMemberSummary[]) => setMembers(Array.isArray(data) ? data : []))
      .catch(() => setMembers([]))
      .finally(() => setMembersLoading(false));
  }, [showMembersSheet, showRoomInfoSheet, id, token]);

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
  // AI assistants & draft polish (OpenAI gpt-4o-mini via server)
  // ---------------------------------------------------------------------------
  const handlePolishDraft = useCallback(async () => {
    const trimmed = inputText.trim();
    if (!trimmed || polishingDraft || !token) return;
    setPolishingDraft(true);
    try {
      const polished = await polishDraft(token, trimmed);
      setInputText(polished);
    } catch (err: unknown) {
      Alert.alert(
        'AI Polish',
        err instanceof Error ? err.message : 'Could not polish message.'
      );
    } finally {
      setPolishingDraft(false);
    }
  }, [inputText, polishingDraft, token]);

  const handleTriggerBot = useCallback(
    async (botType: BotType) => {
      if (aiLoadingBot || !room || !token) return;
      const trimmedInput = inputText.trim();
      const latestTextMsg = [...messages]
        .reverse()
        .find((m) => !m.isBot && !m.isDeleted && m.type === MessageType.TEXT);

      const prompt =
        trimmedInput ||
        latestTextMsg?.content ||
        (botType === BotType.MEME
          ? 'Tell me a funny Kenyan joke!'
          : botType === BotType.SUMMARY
            ? 'Summarize our chat'
            : botType === BotType.TRANSLATOR
              ? 'Translate the latest conversation naturally'
              : 'Say sasa and help out!');

      if (trimmedInput) {
        sendWS({
          type: 'CHAT_MESSAGE',
          content: trimmedInput,
          messageType: 'TEXT',
          id: generateShortID(),
          replyTo: replyingTo?.id,
        });
        setInputText('');
        setReplyingTo(null);
        setShowEmojiPicker(false);
      }

      setAiLoadingBot(botType);
      try {
        const botMsg = await generateBotResponse(token, room.id, botType, prompt);
        setMessages((prev) =>
          prev.some((m) => m.id === botMsg.id) ? prev : [...prev, botMsg]
        );
      } catch (err: unknown) {
        Alert.alert(
          'AI Assistant',
          err instanceof Error ? err.message : 'Could not reach AI assistant.'
        );
      } finally {
        setAiLoadingBot(null);
      }
    },
    [aiLoadingBot, inputText, messages, replyingTo, room, sendWS, token]
  );

  const handleToggleMute = useCallback(async () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    setShowKebabMenu(false);
    if (!token) return;
    try {
      const base = getApiBase() || process.env.EXPO_PUBLIC_API_URL || '';
      await fetch(`${base}/api/rooms/${id}/prefs`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isMuted: nextMuted }),
      });
    } catch {
      // optimistic local update already applied
    }
  }, [id, isMuted, token]);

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
  // Derived data & Effective Room Theme
  // ---------------------------------------------------------------------------
  const isDirect = room?.type === RoomType.PRIVATE || (room?.isDirect ?? false);

  const effectiveTheme = useMemo(
    () => resolveThemeOption(room?.theme || room?.sharedTheme) ?? globalTheme,
    [room?.theme, room?.sharedTheme, globalTheme]
  );

  const effectiveAccentHex = useMemo(
    () =>
      resolveAccentHex(
        room?.accentColor || room?.sharedAccentColor || globalAccent.hex,
        effectiveTheme.id
      ),
    [room?.accentColor, room?.sharedAccentColor, globalAccent.hex, effectiveTheme.id]
  );

  const effectiveWallpaper = useMemo(() => {
    const personal = room?.wallpaper;
    if (personal !== undefined && personal !== '') {
      return personal === 'none' ? '' : personal;
    }
    const shared = room?.sharedWallpaper;
    if (shared !== undefined && shared !== '') {
      return shared === 'none' ? '' : shared;
    }
    return globalBackdrop.url;
  }, [room?.wallpaper, room?.sharedWallpaper, globalBackdrop.url]);

  const hasExplicitCleanWallpaper =
    room?.wallpaper === 'none' || room?.sharedWallpaper === 'none';

  const filteredMessages = searchMode && searchQuery.trim()
    ? messages.filter((m) => m.content.toLowerCase().includes(searchQuery.toLowerCase()))
    : messages;

  const listItems = buildListItems(filteredMessages);

  // ---------------------------------------------------------------------------
  // Render helpers
  // ---------------------------------------------------------------------------

  function renderBubbleBody(message: Message, isOwn: boolean) {
    if (message.isDeleted) {
      return (
        <Text style={[styles.deletedText, { color: effectiveTheme.muted }]}>
          This message was deleted.
        </Text>
      );
    }

    const bodyTextColor = isOwn ? '#ffffff' : effectiveTheme.text;
    const secondaryColor = isOwn ? 'rgba(255,255,255,0.72)' : effectiveTheme.muted;

    switch (message.type) {
      case MessageType.IMAGE:
      case MessageType.GIF: {
        const uri = message.meta?.file?.url ?? message.meta?.gif?.url ?? '';
        return (
          <TouchableOpacity onPress={() => Alert.alert('Image', 'Image preview active')} activeOpacity={0.8}>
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
            <Mic color={secondaryColor} size={18} />
            <Text style={[styles.messageText, { color: bodyTextColor, marginLeft: 6 }]}>
              Voice message{message.meta?.file?.size ? `  ${formatBytes(message.meta.file.size)}` : ''}
            </Text>
          </View>
        );
      case MessageType.FILE:
        return (
          <View style={styles.fileRow}>
            <FileText color={secondaryColor} size={18} />
            <Text style={[styles.messageText, { color: bodyTextColor, marginLeft: 6, flexShrink: 1 }]} numberOfLines={1}>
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
              ? <Video color={secondaryColor} size={18} />
              : <Phone color={secondaryColor} size={18} />
            }
            <Text style={[styles.messageText, { color: bodyTextColor, marginLeft: 6, flexShrink: 1 }]}>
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
              <Text style={[styles.messageText, { color: bodyTextColor, opacity: 0.05 }]}>
                {stripMarkdownFormatting(message.content)}
              </Text>
              <Text style={[styles.spoilerLabel, { color: secondaryColor }]}>🔒 Tap to reveal</Text>
            </TouchableOpacity>
          );
        }
        return (
          <Text style={[styles.messageText, { color: bodyTextColor }]}>
            {renderRichMessageText(message.content, {
              isOwn,
              accentHex: effectiveAccentHex,
            })}
            {message.isEdited ? (
              <Text style={[styles.editedSuffix, { color: secondaryColor }]}> (edited)</Text>
            ) : null}
          </Text>
        );
      }
      case MessageType.POLL:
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
          <View style={[styles.widgetCard, { borderColor: effectiveTheme.border }]}>
            <Text style={[styles.widgetType, { color: secondaryColor }]}>{label}</Text>
            <Text style={[styles.messageText, { color: bodyTextColor }]} numberOfLines={3}>
              {stripMarkdownFormatting(message.content).slice(0, 120)}
            </Text>
          </View>
        );
      }
      default:
        return (
          <Text style={[styles.messageText, { color: bodyTextColor }]}>
            {renderRichMessageText(message.content, {
              isOwn,
              accentHex: effectiveAccentHex,
            })}
          </Text>
        );
    }
  }

  function renderMessageItem(listItem: ListItem) {
    if (listItem.kind === 'separator') {
      return (
        <View style={styles.separatorRow} key={listItem.key}>
          <View style={[styles.separatorLine, { backgroundColor: effectiveTheme.border }]} />
          <Text style={[styles.separatorLabel, { color: effectiveTheme.muted }]}>{listItem.label}</Text>
          <View style={[styles.separatorLine, { backgroundColor: effectiveTheme.border }]} />
        </View>
      );
    }

    const { item: message, isGroupFirst, isGroupLast } = listItem;
    const isOwn = message.senderId === user?.id;
    const replyMessage = message.replyTo ? messageMapRef.current.get(message.replyTo) : undefined;
    const reactions = message.reactions ?? {};
    const hasReactions = Object.keys(reactions).length > 0;
    const showSenderHeader = (!isDirect && !isOwn && isGroupFirst) || (Boolean(message.isBot) && isGroupFirst);

    return (
      <TouchableOpacity
        key={message.id}
        activeOpacity={0.85}
        onLongPress={() => setReactionPickerMessageId(message.id)}
        style={[styles.bubbleRow, isOwn ? styles.ownRow : styles.otherRow]}
      >
        <View style={styles.bubbleWrapper}>
          {/* Sender avatar + name / bot header */}
          {showSenderHeader && (
            <TouchableOpacity
              style={styles.senderHeaderRow}
              disabled={Boolean(message.isBot)}
              onPress={() => {
                if (!message.isBot && message.senderId) {
                  setProfileUserId(message.senderId);
                }
              }}
              activeOpacity={0.75}
            >
              {message.isBot ? (
                <View style={[styles.botBadgePill, { backgroundColor: `${effectiveAccentHex}24` }]}>
                  <Bot color={effectiveAccentHex} size={12} />
                  <Text style={[styles.botBadgeName, { color: effectiveAccentHex }]}>
                    {message.senderName}
                  </Text>
                  <Text style={[styles.botBadgeTag, { color: effectiveAccentHex }]}>AI</Text>
                </View>
              ) : (
                <>
                  <View style={[styles.miniAvatar, { backgroundColor: avatarColor(message.senderName) }]}>
                    <Text style={styles.miniAvatarText}>{getInitials(message.senderName)}</Text>
                  </View>
                  <Text style={[styles.senderName, { color: effectiveTheme.muted }]}>
                    @{message.senderUsername ?? message.senderName}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          )}

          {/* Reply context (wraps cleanly up to 2 lines within bubbleWrapper width) */}
          {replyMessage && (
            <View
              style={[
                styles.replyBox,
                isOwn
                  ? {
                      backgroundColor: 'rgba(0,0,0,0.22)',
                      borderLeftColor: '#ffffff',
                    }
                  : {
                      backgroundColor: effectiveTheme.isDark
                        ? 'rgba(255,255,255,0.08)'
                        : 'rgba(15,23,42,0.06)',
                      borderLeftColor: effectiveAccentHex,
                    },
              ]}
            >
              <Text
                style={[styles.replyBoxSender, { color: isOwn ? '#ffffff' : effectiveAccentHex }]}
                numberOfLines={1}
              >
                {replyMessage.senderName}
              </Text>
              <Text
                style={[
                  styles.replyText,
                  { color: isOwn ? 'rgba(255,255,255,0.88)' : effectiveTheme.muted },
                ]}
                numberOfLines={2}
              >
                {stripMarkdownFormatting(replyMessage.content)}
              </Text>
            </View>
          )}

          {/* Bubble */}
          <View
            style={[
              styles.bubble,
              isOwn
                ? [styles.ownBubble, { backgroundColor: effectiveAccentHex }]
                : [
                    styles.otherBubble,
                    {
                      backgroundColor: effectiveTheme.bubbleThem,
                      borderColor: effectiveTheme.border,
                      borderWidth: effectiveTheme.isDark ? 0 : 1,
                    },
                  ],
              isGroupFirst && !isOwn ? styles.groupFirstOther : null,
              isGroupFirst && isOwn ? styles.groupFirstOwn : null,
              isGroupLast && !isOwn ? styles.groupLastOther : null,
              isGroupLast && isOwn ? styles.groupLastOwn : null,
            ]}
          >
            {renderBubbleBody(message, isOwn)}
          </View>

          {/* Timestamp row */}
          <View style={[styles.timestampRow, isOwn ? styles.ownTimestampRow : styles.otherTimestampRow]}>
            <Text style={[styles.msgTimestamp, { color: effectiveTheme.muted }]}>
              {formatRelativeDay(message.timestamp) !== 'today'
                ? `${formatRelativeDay(message.timestamp)} · `
                : ''}
              {formatTime(message.timestamp)}
            </Text>
            {isOwn && !message.isDeleted && (
              message.status === MessageStatus.PENDING || message.status === MessageStatus.ERROR
                ? <Check color={effectiveTheme.muted} size={12} style={{ marginLeft: 3 }} />
                : <CheckCheck color={effectiveAccentHex} size={12} style={{ marginLeft: 3 }} />
            )}
          </View>

          {/* Reactions */}
          {hasReactions && (
            <View style={[styles.reactionsRow, isOwn ? styles.ownReactionsRow : styles.otherReactionsRow]}>
              {Object.entries(reactions).map(([emoji, users]) =>
                users.length > 0 ? (
                  <TouchableOpacity
                    key={emoji}
                    style={[
                      styles.reactionPill,
                      {
                        backgroundColor: effectiveTheme.card,
                        borderColor: effectiveTheme.border,
                        borderWidth: 1,
                      },
                    ]}
                    onPress={() => send({ type: 'REACTION', messageId: message.id, emoji })}
                    onLongPress={() => send({ type: 'REACTION', messageId: message.id, emoji })}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.reactionEmoji}>{emoji}</Text>
                    <Text style={[styles.reactionCount, { color: effectiveTheme.muted }]}>{users.length}</Text>
                  </TouchableOpacity>
                ) : null
              )}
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
      style={[styles.screen, { backgroundColor: effectiveTheme.bg, paddingBottom: insets.bottom }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={insets.top}
    >
      {/* ------------------------------------------------------------------ */}
      {/* Header */}
      {/* ------------------------------------------------------------------ */}
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + 4,
            backgroundColor: effectiveTheme.card,
            borderBottomColor: effectiveTheme.border,
          },
        ]}
      >
        <TouchableOpacity onPress={() => router.back()} hitSlop={8} style={styles.backBtn}>
          <ChevronLeft color={effectiveTheme.text} size={24} />
        </TouchableOpacity>

        {searchMode ? (
          <View style={[styles.searchInputWrapper, { backgroundColor: effectiveTheme.surface }]}>
            <TextInput
              style={[styles.searchInput, { color: effectiveTheme.text }]}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search messages…"
              placeholderTextColor={effectiveTheme.muted}
              autoFocus
            />
            <TouchableOpacity onPress={() => { setSearchMode(false); setSearchQuery(''); }} hitSlop={8}>
              <XIcon color={effectiveTheme.muted} size={18} />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={styles.headerCenter} onPress={() => setShowRoomInfoSheet(true)} activeOpacity={0.7}>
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
                  <Text style={[styles.headerName, { color: effectiveTheme.text }]} numberOfLines={1}>
                    @{room?.directParticipant?.username ?? room?.directParticipant?.name ?? room?.name ?? '…'}
                  </Text>
                  {room?.directParticipant?.isOnline ? (
                    <View style={styles.onlineRow}>
                      <View style={styles.onlineDot} />
                      <Text style={styles.onlineText}>Online</Text>
                    </View>
                  ) : (
                    <Text style={[styles.subtitleText, { color: effectiveTheme.muted }]} numberOfLines={1}>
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
                  <Text style={[styles.headerName, { color: effectiveTheme.text }]} numberOfLines={1}>
                    {room?.name ?? '…'}
                  </Text>
                  <Text style={[styles.subtitleText, { color: effectiveTheme.muted }]} numberOfLines={1}>
                    {room ? `${room.memberCount ?? 0} members · ${room.onlineCount ?? 0} online` : ''}
                  </Text>
                </View>
              </>
            )}
          </TouchableOpacity>
        )}

        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={() => Alert.alert('Video call', 'Video calling is available in live rooms.')}
            hitSlop={8}
            style={styles.headerIconBtn}
          >
            <Video color={effectiveTheme.muted} size={20} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => Alert.alert('Phone call', 'Voice calling is available in live rooms.')}
            hitSlop={8}
            style={styles.headerIconBtn}
          >
            <Phone color={effectiveTheme.muted} size={20} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setShowKebabMenu(true)}
            hitSlop={8}
            style={styles.headerIconBtn}
          >
            <MoreVertical color={effectiveTheme.muted} size={20} />
          </TouchableOpacity>
        </View>
      </View>

      {/* ------------------------------------------------------------------ */}
      {/* Messages list + Custom Photo / Video / Pattern Wallpaper           */}
      {/* ------------------------------------------------------------------ */}
      <View style={{ flex: 1, backgroundColor: effectiveTheme.bg }}>
        <ChatBackdropView
          wallpaper={effectiveWallpaper}
          backdrop={effectiveWallpaper || hasExplicitCleanWallpaper ? undefined : globalBackdrop}
          colors={!effectiveWallpaper && hasExplicitCleanWallpaper ? { c1: effectiveTheme.bg, c2: effectiveTheme.bg } : null}
        />

        {room === null ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator color={effectiveAccentHex} size="large" />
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
            style={[styles.scrollToBottomFab, { backgroundColor: effectiveAccentHex }]}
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
        <View style={[styles.typingRow, { backgroundColor: effectiveTheme.card }]}>
          <Text style={[styles.typingText, { color: effectiveTheme.muted }]}>
            {'·'.repeat(dotCount)} {typingLabel}
          </Text>
        </View>
      ) : null}

      {/* ------------------------------------------------------------------ */}
      {/* Edit bar */}
      {/* ------------------------------------------------------------------ */}
      {editingMessage && (
        <View
          style={[
            styles.contextBar,
            { backgroundColor: effectiveTheme.card, borderTopColor: effectiveTheme.border },
          ]}
        >
          <View style={[styles.contextBarAccent, { backgroundColor: effectiveAccentHex }]} />
          <View style={styles.contextBarContent}>
            <Pencil color={effectiveAccentHex} size={14} />
            <Text style={[styles.contextBarTitle, { color: effectiveAccentHex }]}>  Editing message</Text>
            <Text style={[styles.contextBarText, { color: effectiveTheme.muted }]} numberOfLines={1}>
              {stripMarkdownFormatting(editingMessage.content)}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => { setEditingMessage(null); setInputText(''); }}
            hitSlop={8}
          >
            <XIcon color={effectiveTheme.muted} size={18} />
          </TouchableOpacity>
        </View>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Reply bar */}
      {/* ------------------------------------------------------------------ */}
      {replyingTo && !editingMessage && (
        <View
          style={[
            styles.contextBar,
            { backgroundColor: effectiveTheme.card, borderTopColor: effectiveTheme.border },
          ]}
        >
          <View style={[styles.contextBarAccent, { backgroundColor: effectiveAccentHex }]} />
          <View style={styles.contextBarContent}>
            <Reply color={effectiveAccentHex} size={14} />
            <Text style={[styles.contextBarTitle, { color: effectiveAccentHex }]}>  {replyingTo.senderName}</Text>
            <Text style={[styles.contextBarText, { color: effectiveTheme.muted }]} numberOfLines={2}>
              {stripMarkdownFormatting(replyingTo.content)}
            </Text>
          </View>
          <TouchableOpacity onPress={() => setReplyingTo(null)} hitSlop={8}>
            <XIcon color={effectiveTheme.muted} size={18} />
          </TouchableOpacity>
        </View>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Emoji picker */}
      {/* ------------------------------------------------------------------ */}
      {showEmojiPicker && (
        <View
          style={[
            styles.emojiPickerContainer,
            { backgroundColor: effectiveTheme.card, borderTopColor: effectiveTheme.border },
          ]}
        >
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
      {/* Quick AI Bots Strip (Cheka, Rafiki, Recap, Mtafsiri via gpt-4o-mini) */}
      {/* ------------------------------------------------------------------ */}
      {room && token && !editingMessage && (
        <View
          style={[
            styles.aiQuickBar,
            { backgroundColor: effectiveTheme.card, borderTopColor: effectiveTheme.border },
          ]}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.aiQuickBarContent}
            keyboardShouldPersistTaps="handled"
          >
            {QUICK_BOT_CHIPS.map((bot) => {
              const isBusy = aiLoadingBot === bot.type;
              const isRoomEnabled = room.activeBots?.includes(bot.type);
              return (
                <TouchableOpacity
                  key={bot.type}
                  style={[
                    styles.aiChip,
                    {
                      backgroundColor: effectiveTheme.surface,
                      borderColor: isRoomEnabled ? bot.color : effectiveTheme.border,
                    },
                  ]}
                  onPress={() => handleTriggerBot(bot.type)}
                  disabled={aiLoadingBot !== null}
                  activeOpacity={0.75}
                >
                  {isBusy ? (
                    <ActivityIndicator size="small" color={bot.color} />
                  ) : bot.type === BotType.MEME ? (
                    <Smile color={bot.color} size={13} />
                  ) : bot.type === BotType.SUMMARY ? (
                    <FileText color={bot.color} size={13} />
                  ) : bot.type === BotType.TRANSLATOR ? (
                    <Globe color={bot.color} size={13} />
                  ) : (
                    <Bot color={bot.color} size={13} />
                  )}
                  <Text style={[styles.aiChipText, { color: effectiveTheme.text }]}>
                    {bot.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Input bar */}
      {/* ------------------------------------------------------------------ */}
      <View
        style={[
          styles.inputBar,
          { backgroundColor: effectiveTheme.card, borderTopColor: effectiveTheme.border },
        ]}
      >
        <View style={styles.inputLeftIcons}>
          <TouchableOpacity
            onPress={() => Alert.alert('Attachments', 'Use the web composer or camera for large file attachments.')}
            hitSlop={6}
            style={styles.inputIconBtn}
          >
            <Paperclip color={effectiveTheme.muted} size={20} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setShowEmojiPicker((v) => !v)}
            hitSlop={6}
            style={styles.inputIconBtn}
          >
            <Smile color={showEmojiPicker ? effectiveAccentHex : effectiveTheme.muted} size={20} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setShowBotSheet(true)}
            hitSlop={6}
            style={styles.inputIconBtn}
          >
            <Sparkles color={room?.activeBots?.length ? effectiveAccentHex : effectiveTheme.muted} size={20} />
          </TouchableOpacity>
        </View>
        <TextInput
          style={[
            styles.input,
            { backgroundColor: effectiveTheme.surface, color: effectiveTheme.text },
          ]}
          value={inputText}
          onChangeText={handleInputChange}
          placeholder="Write a message or tap a bot…"
          placeholderTextColor={effectiveTheme.muted}
          multiline
          maxLength={2000}
        />
        {inputText.trim().length > 0 && token && (
          <TouchableOpacity
            onPress={handlePolishDraft}
            disabled={polishingDraft}
            hitSlop={6}
            style={styles.polishBtn}
            accessibilityLabel="Polish message with AI"
          >
            {polishingDraft ? (
              <ActivityIndicator size="small" color={effectiveAccentHex} />
            ) : (
              <Sparkles color={effectiveAccentHex} size={18} />
            )}
          </TouchableOpacity>
        )}
        {inputText.trim().length === 0 ? (
          <TouchableOpacity
            onPress={() => Alert.alert('Voice note', 'Tap and hold mic in upcoming build.')}
            hitSlop={6}
            style={styles.sendBtn}
          >
            <Mic color={effectiveTheme.muted} size={22} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={handleSend}
            style={styles.sendBtn}
            activeOpacity={0.7}
          >
            <Send color={effectiveAccentHex} size={22} />
          </TouchableOpacity>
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
        <View
          style={[
            styles.kebabPanel,
            {
              backgroundColor: effectiveTheme.card,
              borderTopColor: effectiveTheme.border,
              borderTopWidth: 1,
              paddingBottom: insets.bottom + 8,
            },
          ]}
        >
          {/* Search messages */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setSearchMode(true); setShowKebabMenu(false); }}
          >
            <Search color={effectiveTheme.muted} size={18} />
            <Text style={[styles.kebabLabel, { color: effectiveTheme.text }]}>Search messages</Text>
          </TouchableOpacity>
          {/* Chat theme & room/profile info */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setShowRoomInfoSheet(true); setShowKebabMenu(false); }}
          >
            <FolderOpen color={effectiveTheme.muted} size={18} />
            <Text style={[styles.kebabLabel, { color: effectiveTheme.text }]}>
              {isDirect ? 'Profile & chat theme' : 'Room info & themes'}
            </Text>
          </TouchableOpacity>
          {/* Tip participant (DM) */}
          {isDirect && room?.directParticipant && !user?.isAnonymous && (
            <TouchableOpacity
              style={styles.kebabRow}
              onPress={() => {
                const targetUser = room.directParticipant!;
                setShowKebabMenu(false);
                setTipTarget({
                  id: targetUser.id,
                  name: targetUser.name,
                  username: targetUser.username,
                  avatarUrl: targetUser.avatarUrl,
                });
              }}
            >
              <Coins color="#10B981" size={18} />
              <Text style={[styles.kebabLabel, { color: effectiveTheme.text }]}>
                Tip {room.directParticipant.name.split(' ')[0]}
              </Text>
            </TouchableOpacity>
          )}
          {/* Room members */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setShowMembersSheet(true); setShowKebabMenu(false); }}
          >
            <Users color={effectiveTheme.muted} size={18} />
            <Text style={[styles.kebabLabel, { color: effectiveTheme.text }]}>Room members</Text>
          </TouchableOpacity>
          {/* AI assistants */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setShowBotSheet(true); setShowKebabMenu(false); }}
          >
            <Sparkles color={effectiveAccentHex} size={18} />
            <Text style={[styles.kebabLabel, { color: effectiveTheme.text }]}>AI assistants</Text>
          </TouchableOpacity>
          {/* Mute toggle */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={handleToggleMute}
          >
            {isMuted
              ? <Bell color={effectiveTheme.muted} size={18} />
              : <BellOff color={effectiveTheme.muted} size={18} />}
            <Text style={[styles.kebabLabel, { color: effectiveTheme.text }]}>
              {isMuted ? 'Unmute notifications' : 'Mute notifications'}
            </Text>
          </TouchableOpacity>
          {/* Dismiss */}
          <TouchableOpacity
            style={[styles.kebabRow, styles.kebabDismissRow, { borderTopColor: effectiveTheme.border }]}
            onPress={() => setShowKebabMenu(false)}
          >
            <Text style={[styles.kebabDismissLabel, { color: effectiveTheme.muted }]}>Dismiss</Text>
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
        <View
          style={[
            styles.membersPanel,
            { backgroundColor: effectiveTheme.card, paddingBottom: insets.bottom + 8 },
          ]}
        >
          <View style={[styles.membersPanelHeader, { borderBottomColor: effectiveTheme.border }]}>
            <Text style={[styles.membersPanelTitle, { color: effectiveTheme.text }]}>Room members</Text>
            <TouchableOpacity onPress={() => setShowMembersSheet(false)} hitSlop={8}>
              <XIcon color={effectiveTheme.muted} size={22} />
            </TouchableOpacity>
          </View>
          {membersLoading ? (
            <ActivityIndicator color={effectiveAccentHex} style={{ marginTop: 20 }} />
          ) : (
            <FlatList
              data={members}
              keyExtractor={(m) => m.id}
              renderItem={({ item: m }) => (
                <TouchableOpacity
                  style={styles.memberRow}
                  disabled={m.id === user?.id}
                  onPress={() => {
                    setShowMembersSheet(false);
                    setProfileUserId(m.id);
                  }}
                >
                  <View style={styles.memberAvatarWrapper}>
                    {m.avatarUrl ? (
                      <Image source={{ uri: m.avatarUrl }} style={styles.memberAvatar} contentFit="cover" />
                    ) : (
                      <View style={[styles.memberAvatar, { backgroundColor: avatarColor(m.name), alignItems: 'center', justifyContent: 'center' }]}>
                        <Text style={styles.memberAvatarInitials}>{getInitials(m.name)}</Text>
                      </View>
                    )}
                    {m.isOnline && <View style={styles.memberOnlineDot} />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.memberName, { color: effectiveTheme.text }]}>{m.name}</Text>
                    <Text style={[styles.memberUsername, { color: effectiveTheme.muted }]}>
                      @{m.username ?? m.name}
                    </Text>
                  </View>
                </TouchableOpacity>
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
          <View
            style={[
              styles.reactionPickerContainer,
              {
                backgroundColor: effectiveTheme.card,
                borderColor: effectiveTheme.border,
                borderWidth: 1,
              },
            ]}
          >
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
            <View style={[styles.msgActionsRow, { borderTopColor: effectiveTheme.border }]}>
              <TouchableOpacity
                style={styles.msgActionBtn}
                onPress={() => {
                  setReplyingTo(reactionTargetMessage);
                  setReactionPickerMessageId(null);
                }}
              >
                <Reply color={effectiveTheme.muted} size={18} />
                <Text style={[styles.msgActionLabel, { color: effectiveTheme.muted }]}>Reply</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.msgActionBtn}
                onPress={() => {
                  Share.share({ message: stripMarkdownFormatting(reactionTargetMessage.content) });
                  setReactionPickerMessageId(null);
                }}
              >
                <Copy color={effectiveTheme.muted} size={18} />
                <Text style={[styles.msgActionLabel, { color: effectiveTheme.muted }]}>Copy</Text>
              </TouchableOpacity>
              {reactionTargetMessage.senderId === user?.id && !reactionTargetMessage.isDeleted && (
                <TouchableOpacity
                  style={styles.msgActionBtn}
                  onPress={() => {
                    setEditingMessage(reactionTargetMessage);
                    setReactionPickerMessageId(null);
                  }}
                >
                  <Pencil color={effectiveTheme.muted} size={18} />
                  <Text style={[styles.msgActionLabel, { color: effectiveTheme.muted }]}>Edit</Text>
                </TouchableOpacity>
              )}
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
      {/* Room Info / Direct Profile & Theme Modals                           */}
      {/* ================================================================== */}
      {isDirect && room?.directParticipant?.id ? (
        <ChatProfileModal
          visible={showRoomInfoSheet}
          roomId={room.id}
          userId={room.directParticipant.id}
          onClose={() => setShowRoomInfoSheet(false)}
          onRoomUpdated={(patch) => setRoom((prev) => (prev ? { ...prev, ...patch } : prev))}
        />
      ) : room ? (
        <RoomInfoModal
          visible={showRoomInfoSheet}
          room={room}
          members={members}
          token={token}
          onClose={() => setShowRoomInfoSheet(false)}
          onUpdateRoom={(patch) => setRoom((prev) => (prev ? { ...prev, ...patch } : prev))}
        />
      ) : null}

      {room && (
        <BotControlSheet
          visible={showBotSheet}
          room={room}
          onClose={() => setShowBotSheet(false)}
          onBotsUpdated={(activeBots) =>
            setRoom((prev) => (prev ? { ...prev, activeBots } : prev))
          }
        />
      )}

      <ChatProfileModal
        visible={profileUserId !== null}
        roomId={room?.id ?? ''}
        userId={profileUserId ?? ''}
        onClose={() => setProfileUserId(null)}
        onRoomUpdated={(patch) => setRoom((prev) => (prev ? { ...prev, ...patch } : prev))}
      />

      <TipModal
        visible={tipTarget !== null}
        target={tipTarget}
        roomId={room?.id}
        onClose={() => setTipTarget(null)}
      />
    </KeyboardAvoidingView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#0a0f1e',
  },
  // ---- Header ----
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0B111E',
    borderBottomWidth: 1,
    borderBottomColor: '#1B273E',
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
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  subtitleText: {
    color: '#64748B',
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
  // ---- Search ----
  searchInputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#131C2E',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginHorizontal: 4,
  },
  searchInput: {
    flex: 1,
    color: '#ffffff',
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
    minWidth: 0,
  },
  // ---- Sender header ----
  senderHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 3,
    marginLeft: 2,
  },
  botBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  botBadgeName: {
    fontSize: 11,
    fontWeight: '700',
  },
  botBadgeTag: {
    fontSize: 9,
    fontWeight: '800',
    opacity: 0.85,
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
    color: '#94a3b8',
    fontSize: 11,
  },
  // ---- Reply box ----
  replyBox: {
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    marginBottom: 3,
    borderLeftWidth: 3,
    minWidth: 0,
    maxWidth: '100%',
    alignSelf: 'stretch',
  },
  ownReplyBox: {
    backgroundColor: 'rgba(0,0,0,0.22)',
    borderLeftColor: '#ffffff',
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
    color: '#94a3b8',
    fontSize: 12,
    lineHeight: 16,
    flexShrink: 1,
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
  otherBubble: {
    backgroundColor: '#131C2E',
    borderBottomLeftRadius: 4,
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
  otherText: {
    color: '#e2e8f0',
  },
  deletedText: {
    color: '#64748B',
    fontSize: 13,
    fontStyle: 'italic',
  },
  editedSuffix: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 11,
  },
  spoilerLabel: {
    color: '#94a3b8',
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
    borderColor: '#1B273E',
    borderRadius: 8,
    padding: 8,
  },
  widgetType: {
    color: '#94a3b8',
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
    color: '#64748B',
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
    backgroundColor: '#1B273E',
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  reactionEmoji: {
    fontSize: 14,
  },
  reactionCount: {
    color: '#94a3b8',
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
    backgroundColor: '#1B273E',
  },
  separatorLabel: {
    color: '#64748B',
    fontSize: 11,
    marginHorizontal: 10,
  },
  // ---- Typing indicator ----
  typingRow: {
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  typingText: {
    color: '#64748B',
    fontSize: 12,
    fontStyle: 'italic',
  },
  // ---- Context bars (reply / edit) ----
  contextBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0B111E',
    borderTopWidth: 1,
    borderTopColor: '#1B273E',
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
    color: '#94a3b8',
    fontSize: 12,
    marginLeft: 4,
    flex: 1,
  },
  // ---- Emoji picker ----
  emojiPickerContainer: {
    backgroundColor: '#0B111E',
    borderTopWidth: 1,
    borderTopColor: '#1B273E',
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
  // ---- Quick AI bar ----
  aiQuickBar: {
    borderTopWidth: 1,
    paddingVertical: 6,
  },
  aiQuickBarContent: {
    paddingHorizontal: 10,
    gap: 8,
    alignItems: 'center',
  },
  aiChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  aiChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  // ---- Input bar ----
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: '#0B111E',
    borderTopWidth: 1,
    borderTopColor: '#1B273E',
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
    color: '#ffffff',
    fontSize: 14,
    maxHeight: 100,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#131C2E',
    borderRadius: 20,
    marginRight: 6,
  },
  polishBtn: {
    padding: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendBtn: {
    padding: 8,
    justifyContent: 'center',
    alignItems: 'center',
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
    backgroundColor: '#0B111E',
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
    color: '#e2e8f0',
    fontSize: 15,
    marginLeft: 14,
  },
  kebabDismissRow: {
    justifyContent: 'center',
    borderTopWidth: 1,
    borderTopColor: '#1B273E',
    marginTop: 4,
  },
  kebabDismissLabel: {
    color: '#64748B',
    fontSize: 15,
  },
  // ---- Members sheet ----
  membersPanel: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#0B111E',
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
    borderBottomColor: '#1B273E',
  },
  membersPanelTitle: {
    color: '#ffffff',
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
    borderColor: '#0B111E',
  },
  memberName: {
    color: '#e2e8f0',
    fontSize: 14,
    fontWeight: '600',
  },
  memberUsername: {
    color: '#64748B',
    fontSize: 12,
    marginTop: 1,
  },
  // ---- Reaction picker modal ----
  reactionPickerContainer: {
    position: 'absolute',
    left: 20,
    right: 20,
    top: '35%',
    backgroundColor: '#0B111E',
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
    borderTopWidth: 1,
    borderTopColor: '#1B273E',
    paddingTop: 12,
  },
  msgActionBtn: {
    alignItems: 'center',
    padding: 8,
  },
  msgActionLabel: {
    color: '#94a3b8',
    fontSize: 11,
    marginTop: 4,
  },
  // ---- Room info avatar ----
  roomInfoAvatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
  },
});
