import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  FlatList,
  Keyboard,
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
  type AppStateStatus,
} from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { Audio } from 'expo-av';
import * as SecureStore from 'expo-secure-store';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  BellOff,
  Bot,
  CalendarClock,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  Clock,
  Coins,
  Copy,
  Delete,
  Eye,
  EyeOff,
  FileText,
  Film,
  Flame,
  FolderOpen,
  Forward,
  Gamepad2,
  Globe,
  Image as ImageIcon,
  Info,
  Keyboard as KeyboardIcon,
  Lock,
  Maximize2,
  Mic,
  MoreVertical,
  Palette,
  Paperclip,
  Pause,
  Pencil,
  Phone,
  Pin,
  Play,
  Plus,
  Receipt,
  Reply,
  RotateCcw,
  Search,
  Send,
  Share2,
  Siren,
  Smile,
  Sparkles,
  Square,
  Star,
  Swords,
  Timer,
  Trash2,
  Trophy,
  UserRound,
  Users,
  Video,
  Volume2,
  VolumeX,
  XCircle,
  X as XIcon,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type {
  CallData,
  DuelData,
  IcebreakerData,
  Message,
  PollOption,
  Room,
  RoomMemberSummary,
  RoomReadReceipt,
  SoundboardData,
  SplitData,
  TimerData,
  TriviaData,
} from '@shared/types';
import { BotType, MessageStatus, MessageType, RoomType } from '@shared/types';
import { findBubbleStyleById } from '@shared/constants/bubbleStyles';
import { formatLastSeen } from '@shared/utils/presence';
import { generateShortID } from '@shared/utils/id';
import { generateBotResponse, getApiBase, polishDraft } from '@shared/services/apiClient';
import { useAuth } from '../../context/AuthContext';
import ChatBubbleSurface from '../../components/ChatBubbleSurface';
import { useWS, useSendWS } from '../../hooks/useWS';
import { send } from '../../services/wsClient';
import {
  fetchRoomHttp,
  getRoomSnapshotSync,
  loadRoomDiskSnapshot,
  patchCachedRoomMeta,
  saveRoomSnapshot,
} from '../../services/roomCache';
import {
  useTheme,
  resolveAccentHex,
  resolveThemeOption,
} from '../../context/ThemeContext';
import { useE2ee } from '../../context/E2eeContext';
import { useRooms } from '../../hooks/useRooms';
import AvatarWithRings from '../../components/AvatarWithRings';
import CallModal from '../../components/CallModal';
import RoomInfoModal from '../../components/RoomInfoModal';
import RoomThemeModal from '../../components/RoomThemeModal';
import ChatProfileModal from '../../components/ChatProfileModal';
import PollModal from '../../components/PollModal';
import ResourceVaultModal from '../../components/ResourceVaultModal';
import GifPicker from '../../components/GifPicker';
import ImageLightbox from '../../components/ImageLightbox';
import VoiceNoteBubble from '../../components/VoiceNoteBubble';
import FunActivitySheet from '../../components/FunActivitySheet';
import BotControlSheet from '../../components/BotControlSheet';
import LinkPreviewCard from '../../components/LinkPreviewCard';
import ChatBackdropView from '../../components/ChatBackdropView';
import ViewOnceMediaBubble from '../../components/ViewOnceMediaBubble';
import ScheduledMessageModal from '../../components/ScheduledMessageModal';
import TipModal, { type TipTarget } from '../../components/TipModal';
import VerifiedBadge from '../../components/VerifiedBadge';
import { renderRichMessageText, stripMarkdownFormatting } from '../../utils/richText';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { readFileAsBytes, uploadRaw } from '../../utils/binary';

// ---------------------------------------------------------------------------
// WS payload types
// ---------------------------------------------------------------------------

interface RoomStatePayload {
  type: 'ROOM_STATE';
  room: Room;
  messages: Message[];
  members?: RoomMemberSummary[];
  onlineUsers?: Array<string | { id: string }>;
  readReceipts?: RoomReadReceipt[];
}
interface ChatMessagePayload { type: 'CHAT_MESSAGE'; message: Message; }
interface MessagePatchPayload { type: string; message: Message; }
interface TypingPayload {
  type: 'TYPING_INDICATOR';
  roomId?: string;
  userId: string;
  userName?: string;
  userUsername?: string;
  isTyping: boolean;
}
interface RoomEndedPayload { type: 'ROOM_ENDED'; roomId: string; }
interface ReactionPayload { type: 'REACTION'; messageId: string; emoji: string; userId: string; reactions: Record<string, string[]>; }
interface MessagePinPayload { type: 'MESSAGE_PIN'; message: Message; }
interface ReadReceiptPayload {
  type: 'READ_RECEIPT_UPDATED';
  roomId?: string;
  receipt?: RoomReadReceipt;
  readReceipts?: RoomReadReceipt[];
}
interface PresencePayload {
  type: 'PRESENCE_UPDATE';
  roomId?: string;
  onlineUsers: Array<string | { id: string }>;
}
interface RoomUpdatedPayload {
  type: 'ROOM_UPDATED';
  room?: Partial<Room> & { id: string };
  clearPersonalTheme?: boolean;
  members?: RoomMemberSummary[];
}
interface BotsUpdatedPayload {
  type: 'BOTS_UPDATED';
  roomId?: string;
  activeBots: BotType[];
}
interface MessagesExpiredPayload { type: 'MESSAGES_EXPIRED'; messageIds: string[]; }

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

function isEncryptedMessage(msg?: Pick<Message, 'content' | 'e2eeError' | 'e2eeEncrypted'> | null): boolean {
  if (!msg) return false;
  return Boolean(msg.e2eeError || msg.e2eeEncrypted || (msg.content ?? '').startsWith('e2ee:v1:'));
}

function formatSafeMessagePreview(msg?: Message | null): { text: string; isEncrypted: boolean } {
  if (!msg) return { text: '', isEncrypted: false };
  if (msg.isDeleted) return { text: 'This message was deleted.', isEncrypted: false };
  if (isEncryptedMessage(msg)) return { text: 'Encrypted message', isEncrypted: true };
  if (msg.isSpoiler) return { text: 'Hidden spoiler', isEncrypted: false };
  switch (msg.type) {
    case MessageType.IMAGE:
      return { text: msg.meta?.caption || 'Photo', isEncrypted: false };
    case MessageType.VIDEO:
      return { text: msg.meta?.caption || 'Video', isEncrypted: false };
    case MessageType.AUDIO:
      return { text: 'Voice message', isEncrypted: false };
    case MessageType.GIF:
      return { text: 'GIF', isEncrypted: false };
    case MessageType.STICKER:
      return { text: 'Sticker', isEncrypted: false };
    case MessageType.FILE:
      return { text: msg.meta?.file?.name || 'File attachment', isEncrypted: false };
    case MessageType.POLL:
      return { text: 'Poll', isEncrypted: false };
    case MessageType.TRIVIA:
      return { text: 'Trivia challenge', isEncrypted: false };
    case MessageType.SPLIT:
      return { text: 'Bill split', isEncrypted: false };
    case MessageType.ICEBREAKER:
      return { text: 'Would you rather', isEncrypted: false };
    case MessageType.DUEL:
      return { text: 'Tic-Tac-Toe Duel', isEncrypted: false };
    case MessageType.TIMER:
      return { text: 'Synced timer', isEncrypted: false };
    case MessageType.SOUNDBOARD:
      return { text: 'Sound cue', isEncrypted: false };
    default:
      return { text: (msg.content ?? '').trim() || 'Message', isEncrypted: false };
  }
}

function formatRecordingClock(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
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

// Mirrors web SOUNDBOARD_EFFECTS (utils/soundEffects.ts)
const SOUNDBOARD_EFFECTS = [
  { id: 'airhorn', label: 'Hype Horn', hint: 'Celebrate a big moment' },
  { id: 'rimshot', label: 'Rimshot', hint: 'Ba-dum-tss for jokes' },
  { id: 'applause', label: 'Applause', hint: 'Group cheer' },
  { id: 'drumroll', label: 'Drumroll', hint: 'Build suspense' },
  { id: 'victory', label: 'Victory Chime', hint: 'Level-up fanfare' },
  { id: 'buzzer', label: 'Buzzer', hint: 'Wrong answer buzz' },
];

// Mirrors web slash commands (components/ChatRoom.tsx)
const SLASH_COMMANDS = [
  { id: 'poll', cmd: '/poll', hint: 'Create an interactive poll' },
  { id: 'trivia', cmd: '/trivia', hint: 'Launch a trivia challenge' },
  { id: 'duel', cmd: '/duel', hint: 'Start a Tic-Tac-Toe duel' },
  { id: 'timer', cmd: '/timer 5 Focus', hint: 'Start a synced room timer' },
  { id: 'split', cmd: '/split', hint: 'Track a shared bill split' },
  { id: 'spoiler', cmd: '/spoiler ', hint: 'Send a tap-to-reveal hidden message' },
];

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------

export default function RoomScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const normalizedRoomId = String(id ?? '').trim().toUpperCase();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, token } = useAuth();
  const { decryptMessageContent, startPasskeyUnlock, unlocking: e2eeUnlocking } = useE2ee();
  const sendWS = useSendWS();
  const { theme: globalTheme, accent, backdrop, videoChatBg } = useTheme();
  const { rooms } = useRooms();

  // Core state — seeded synchronously from memory/rooms-list cache for instant first paint
  const initialSnapshot = getRoomSnapshotSync(normalizedRoomId);
  const [room, setRoom] = useState<Room | null>(() => {
    if (initialSnapshot?.room) return initialSnapshot.room;
    return rooms.find((r) => r.id.toUpperCase() === normalizedRoomId) ?? null;
  });

  // Effective room theme & accent (honours personal room pref -> shared room theme -> global app theme)
  const theme = useMemo(
    () => resolveThemeOption(room?.theme || room?.sharedTheme) ?? globalTheme,
    [room?.theme, room?.sharedTheme, globalTheme]
  );
  const [messages, setMessages] = useState<Message[]>(() => initialSnapshot?.messages ?? []);
  const [loadingMessages, setLoadingMessages] = useState<boolean>(
    () => !(initialSnapshot && (initialSnapshot.updatedAt > 0 || initialSnapshot.messages.length > 0))
  );
  const [inputText, setInputText] = useState('');
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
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
  const [showRoomThemeModal, setShowRoomThemeModal] = useState(false);
  const [roomInfoMembers, setRoomInfoMembers] = useState<RoomMemberSummary[]>([]);
  const [chatProfileTarget, setChatProfileTarget] = useState<{ roomId: string; userId: string } | null>(null);
  const [showPollModal, setShowPollModal] = useState(false);
  const [showResourceVault, setShowResourceVault] = useState(false);
  const [showGifPicker, setShowGifPicker] = useState(false);
  const [showFunSheet, setShowFunSheet] = useState(false);
  const [funInitialTab, setFunInitialTab] = useState<'trivia' | 'split' | 'icebreaker' | 'duel' | 'timer'>('trivia');
  const [showBotSheet, setShowBotSheet] = useState(false);
  const [tipTarget, setTipTarget] = useState<TipTarget | null>(null);
  const [aiLoadingBot, setAiLoadingBot] = useState<BotType | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [showAttachSheet, setShowAttachSheet] = useState(false);
  const [showScheduled, setShowScheduled] = useState(false);
  const [isViewOnceMode, setIsViewOnceMode] = useState(false);
  const [isSpoilerMode, setIsSpoilerMode] = useState(false);
  const [ghostSeconds, setGhostSeconds] = useState<0 | 60 | 600 | 3600>(0);
  const [isUploading, setIsUploading] = useState(false);

  // Read receipts / live presence
  const [readReceipts, setReadReceipts] = useState<RoomReadReceipt[]>(
    () => initialSnapshot?.readReceipts ?? []
  );

  // Scroll-to-bottom FAB
  const [isScrolledUp, setIsScrolledUp] = useState(false);
  const flatListRef = useRef<FlatList<ListItem>>(null);

  // Compose state
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [composerPanel, setComposerPanel] = useState<'none' | 'emoji' | 'tray'>('none');
  const [showSoundDrops, setShowSoundDrops] = useState(false);
  const [showSendOptions, setShowSendOptions] = useState(false);
  const [isPolishing, setIsPolishing] = useState(false);
  const setShowEmojiPicker = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setComposerPanel((prev) => {
      const wasOpen = prev === 'emoji';
      const target = typeof next === 'function' ? next(wasOpen) : next;
      return target ? 'emoji' : (wasOpen ? 'none' : prev);
    });
  }, []);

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

  const handleCancelRecording = useCallback(async () => {
    if (recordingIntervalRef.current) {
      clearInterval(recordingIntervalRef.current);
      recordingIntervalRef.current = null;
    }
    const recording = recordingRef.current;
    recordingRef.current = null;
    setIsRecording(false);
    setRecordingSecs(0);
    if (!recording) return;
    try {
      await recording.stopAndUnloadAsync();
    } catch {
      // ignore cleanup error
    }
  }, []);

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

  // Sync mute state from server room prefs
  useEffect(() => {
    setIsMuted(Boolean(room?.isMuted));
  }, [room?.isMuted]);

  const patchRoomPrefs = useCallback(
    async (updates: { isPinned?: boolean; isMuted?: boolean; accentColor?: string; wallpaper?: string }) => {
      if (!token) return;
      await fetch(`${getApiBase()}/api/rooms/${encodeURIComponent(String(id).toUpperCase())}/prefs`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(updates),
      });
    },
    [id, token]
  );

  // Derived pinned message
  const pinnedMessage = messages.find((m) => m.isPinned) ?? null;

  // ---------------------------------------------------------------------------
  // Refs
  // ---------------------------------------------------------------------------
  const typingTimersMapRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const typingDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingActiveRef = useRef(false);
  const typingLastSentAtRef = useRef(0);
  const messageMapRef = useRef<Map<string, Message>>(new Map());
  const roomRef = useRef<Room | null>(room);
  roomRef.current = room;

  // ---------------------------------------------------------------------------
  // Keep messageMap in sync
  // ---------------------------------------------------------------------------
  useEffect(() => {
    messageMapRef.current = new Map(messages.map((m) => [m.id, m]));
  }, [messages]);

  // ---------------------------------------------------------------------------
  // Instant cache hydrate + parallel HTTP & WS room load + re-join on AUTH_OK
  // ---------------------------------------------------------------------------
  const markRead = useCallback(() => {
    if (!normalizedRoomId) return;
    send({ type: 'MARK_ROOM_READ', roomId: normalizedRoomId });
  }, [normalizedRoomId]);

  useEffect(() => {
    if (!normalizedRoomId) return;
    let active = true;
    const controller = new AbortController();

    // 1. Seed synchronously on room change if memory/list cache already has it
    const syncSnap = getRoomSnapshotSync(normalizedRoomId);
    const listRoom = rooms.find((r) => r.id.toUpperCase() === normalizedRoomId) ?? null;
    if (syncSnap) {
      setRoom(syncSnap.room);
      setMessages(syncSnap.messages);
      if (syncSnap.members && syncSnap.members.length > 0) setRoomInfoMembers(syncSnap.members);
      if (Array.isArray(syncSnap.readReceipts)) setReadReceipts(syncSnap.readReceipts);
      setLoadingMessages(!(syncSnap.updatedAt > 0 || syncSnap.messages.length > 0));
    } else if (listRoom) {
      setRoom(listRoom);
      setMessages([]);
      setReadReceipts([]);
      setLoadingMessages(true);
    } else {
      setRoom(null);
      setMessages([]);
      setReadReceipts([]);
      setLoadingMessages(true);
    }
    setTypingUsers({});

    // 2. Warm disk cache in parallel (covers cold start in a few milliseconds)
    void loadRoomDiskSnapshot(normalizedRoomId).then((diskSnap) => {
      if (!active || !diskSnap) return;
      setRoom((prev) => prev ?? diskSnap.room);
      setMessages((prev) => (prev.length > 0 ? prev : diskSnap.messages));
      if (diskSnap.members && diskSnap.members.length > 0) {
        setRoomInfoMembers((prev) => (prev.length > 0 ? prev : diskSnap.members!));
      }
      if (Array.isArray(diskSnap.readReceipts) && diskSnap.readReceipts.length > 0) {
        setReadReceipts((prev) => (prev.length > 0 ? prev : diskSnap.readReceipts!));
      }
      setLoadingMessages(false);
    });

    // 3. Join over WebSocket (queued automatically if WS is still handshaking)
    send({ type: 'JOIN_ROOM', roomId: normalizedRoomId });
    send({ type: 'MARK_ROOM_READ', roomId: normalizedRoomId });

    // 4. Fetch room + messages over HTTP in parallel so chat renders even before WS finishes
    if (token) {
      void fetchRoomHttp(normalizedRoomId, token, controller.signal).then((httpSnap) => {
        if (!active) return;
        if (httpSnap) {
          setRoom(httpSnap.room);
          setMessages((prev) => (httpSnap.messages.length >= prev.length ? httpSnap.messages : prev));
          if (httpSnap.members && httpSnap.members.length > 0) {
            setRoomInfoMembers(httpSnap.members);
          }
          if (Array.isArray(httpSnap.readReceipts) && httpSnap.readReceipts.length > 0) {
            setReadReceipts((prev) => (prev.length > 0 ? prev : httpSnap.readReceipts!));
          }
        }
        setLoadingMessages(false);
      });
    }

    return () => {
      active = false;
      controller.abort();
      if (typingActiveRef.current) {
        send({ type: 'TYPING_INDICATOR', isTyping: false });
        typingActiveRef.current = false;
      }
      send({ type: 'LEAVE_ROOM' });
    };
  }, [normalizedRoomId, token]);

  // If WS reconnects / finishes authenticating while room is open, re-join immediately
  useWS('AUTH_OK', useCallback(() => {
    if (!normalizedRoomId) return;
    send({ type: 'JOIN_ROOM', roomId: normalizedRoomId });
    send({ type: 'MARK_ROOM_READ', roomId: normalizedRoomId });
  }, [normalizedRoomId]));

  useFocusEffect(
    useCallback(() => {
      markRead();
    }, [markRead])
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') markRead();
    });
    return () => sub.remove();
  }, [markRead]);

  // ---------------------------------------------------------------------------
  // WS: ROOM_STATE
  // ---------------------------------------------------------------------------
  useWS<RoomStatePayload>('ROOM_STATE', useCallback((data) => {
    if (data.room?.id && data.room.id.toUpperCase() !== normalizedRoomId) return;
    setRoom(data.room);
    const sorted = [...data.messages].sort((a, b) => a.timestamp - b.timestamp);
    setMessages(sorted);
    setLoadingMessages(false);
    if (Array.isArray(data.readReceipts)) setReadReceipts(data.readReceipts);
    if (Array.isArray(data.members) && data.members.length > 0) {
      setRoomInfoMembers(data.members);
    }
    saveRoomSnapshot(normalizedRoomId, data.room, sorted, data.members, true, data.readReceipts);
  }, [normalizedRoomId]));

  // ---------------------------------------------------------------------------
  // WS: CHAT_MESSAGE
  // ---------------------------------------------------------------------------
  useWS<ChatMessagePayload>('CHAT_MESSAGE', useCallback((data) => {
    if (data.message.roomId?.toUpperCase() !== normalizedRoomId) return;
    const senderId = data.message.senderId;
    if (senderId) {
      const existingTimer = typingTimersMapRef.current.get(senderId);
      if (existingTimer) {
        clearTimeout(existingTimer);
        typingTimersMapRef.current.delete(senderId);
      }
      setTypingUsers((prev) => {
        if (!prev[senderId]) return prev;
        const next = { ...prev };
        delete next[senderId];
        return next;
      });
    }
    setMessages((prev) => {
      if (prev.some((m) => m.id === data.message.id)) return prev;
      const next = [...prev, data.message];
      if (roomRef.current) {
        saveRoomSnapshot(normalizedRoomId, roomRef.current, next, undefined, true);
      }
      return next;
    });
    if (data.message.senderId !== user?.id) markRead();
  }, [normalizedRoomId, user?.id, markRead]));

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
  useWS<MessagePatchPayload>('POLL_VOTE', patchMessage);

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
  // WS: READ_RECEIPT_UPDATED
  // ---------------------------------------------------------------------------
  useWS<ReadReceiptPayload>('READ_RECEIPT_UPDATED', useCallback((data) => {
    if (data.roomId && data.roomId.toUpperCase() !== normalizedRoomId) return;
    const incoming = data.receipt ?? null;
    if (incoming) {
      setReadReceipts((prev) => {
        const idx = prev.findIndex((r) => r.userId === incoming.userId);
        if (idx === -1) return [...prev, incoming];
        const next = [...prev];
        next[idx] = incoming;
        return next;
      });
    } else if (Array.isArray(data.readReceipts)) {
      setReadReceipts(data.readReceipts);
    }
  }, [normalizedRoomId]));

  // ---------------------------------------------------------------------------
  // WS: PRESENCE_UPDATE
  // ---------------------------------------------------------------------------
  useWS<PresencePayload>('PRESENCE_UPDATE', useCallback((data) => {
    if (data.roomId && data.roomId.toUpperCase() !== normalizedRoomId) return;
    const ids = (data.onlineUsers ?? [])
      .map((u) => (typeof u === 'string' ? u : u.id))
      .filter((uid): uid is string => Boolean(uid));
    setRoom((prev) => {
      if (!prev) return prev;
      const next: Room = { ...prev, onlineCount: ids.length };
      if (prev.isDirect && prev.directParticipant) {
        next.directParticipant = {
          ...prev.directParticipant,
          isOnline: ids.includes(prev.directParticipant.id),
        };
      }
      return next;
    });
  }, [normalizedRoomId]));

  // ---------------------------------------------------------------------------
  // WS: ROOM_UPDATED & BOTS_UPDATED
  // ---------------------------------------------------------------------------
  useWS<RoomUpdatedPayload>('ROOM_UPDATED', useCallback((data) => {
    if (data.room?.id && data.room.id.toUpperCase() !== normalizedRoomId) return;
    setRoom((prev) => {
      if (!prev) return (data.room as Room | undefined) ?? prev;
      return {
        ...prev,
        ...(data.room ?? {}),
        ...(data.clearPersonalTheme
          ? { theme: undefined, accentColor: undefined, wallpaper: undefined }
          : {}),
      };
    });
    if (Array.isArray(data.members) && data.members.length > 0) {
      setRoomInfoMembers(data.members);
    }
  }, [normalizedRoomId]));

  useWS<BotsUpdatedPayload>('BOTS_UPDATED', useCallback((data) => {
    if (data.roomId && data.roomId.toUpperCase() !== normalizedRoomId) return;
    setRoom((prev) => (prev ? { ...prev, activeBots: data.activeBots } : prev));
  }, [normalizedRoomId]));

  // ---------------------------------------------------------------------------
  // WS: MESSAGES_EXPIRED
  // ---------------------------------------------------------------------------
  useWS<MessagesExpiredPayload>('MESSAGES_EXPIRED', useCallback((data) => {
    setMessages((prev) => prev.filter((m) => !data.messageIds.includes(m.id)));
  }, []));

  // ---------------------------------------------------------------------------
  // WS: TYPING_INDICATOR
  // ---------------------------------------------------------------------------
  useWS<TypingPayload>('TYPING_INDICATOR', useCallback((data) => {
    if (data.roomId && data.roomId.toUpperCase() !== normalizedRoomId) return;
    if (!data.userId || data.userId === user?.id) return;

    const existingTimer = typingTimersMapRef.current.get(data.userId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      typingTimersMapRef.current.delete(data.userId);
    }

    if (data.isTyping) {
      const displayLabel = data.userUsername
        ? `@${data.userUsername}`
        : data.userName || 'Someone';
      const tid = setTimeout(() => {
        typingTimersMapRef.current.delete(data.userId);
        setTypingUsers((prev) => {
          if (!prev[data.userId]) return prev;
          const next = { ...prev };
          delete next[data.userId];
          return next;
        });
      }, 5000);
      typingTimersMapRef.current.set(data.userId, tid);
      setTypingUsers((prev) => ({ ...prev, [data.userId]: displayLabel }));
    } else {
      setTypingUsers((prev) => {
        if (!prev[data.userId]) return prev;
        const next = { ...prev };
        delete next[data.userId];
        return next;
      });
    }
  }, [normalizedRoomId, user?.id]));

  // ---------------------------------------------------------------------------
  // WS: ROOM_ENDED
  // ---------------------------------------------------------------------------
  useWS<RoomEndedPayload>('ROOM_ENDED', useCallback((data) => {
    if (data.roomId && data.roomId.toUpperCase() !== normalizedRoomId) return;
    Alert.alert('Room ended', 'This room has been ended.', [
      { text: 'OK', onPress: () => router.back() },
    ]);
  }, [normalizedRoomId, router]));

  // ---------------------------------------------------------------------------
  // Cleanup refs on unmount
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const timers = typingTimersMapRef.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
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
  const typingNames = useMemo(() => Object.values(typingUsers), [typingUsers]);
  const typingLabel = useMemo(() => {
    if (typingNames.length === 0) return null;
    if (typingNames.length === 1) return `${typingNames[0]} is typing`;
    return `${typingNames.join(', ')} are typing`;
  }, [typingNames]);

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
  // Outgoing typing indicator (throttled + clean stop)
  // ---------------------------------------------------------------------------
  const stopOutgoingTyping = useCallback(() => {
    if (typingDebounceRef.current) {
      clearTimeout(typingDebounceRef.current);
      typingDebounceRef.current = null;
    }
    if (typingActiveRef.current) {
      typingActiveRef.current = false;
      typingLastSentAtRef.current = 0;
      send({ type: 'TYPING_INDICATOR', isTyping: false });
    }
  }, []);

  const handleInputChange = useCallback((text: string) => {
    setInputText(text);
    if (!text.trim()) {
      stopOutgoingTyping();
      return;
    }
    const now = Date.now();
    if (!typingActiveRef.current || now - typingLastSentAtRef.current >= 1800) {
      typingActiveRef.current = true;
      typingLastSentAtRef.current = now;
      send({ type: 'TYPING_INDICATOR', isTyping: true });
    }
    if (typingDebounceRef.current) clearTimeout(typingDebounceRef.current);
    typingDebounceRef.current = setTimeout(() => {
      typingDebounceRef.current = null;
      if (typingActiveRef.current) {
        typingActiveRef.current = false;
        typingLastSentAtRef.current = 0;
        send({ type: 'TYPING_INDICATOR', isTyping: false });
      }
    }, 2500);
  }, [stopOutgoingTyping]);

  const handlePolishDraft = useCallback(async () => {
    const trimmed = inputText.trim();
    if (!trimmed || isPolishing) return;
    setIsPolishing(true);
    try {
      const polished = await polishDraft(token, trimmed);
      if (polished && polished.trim()) {
        setInputText(polished.trim());
      }
    } catch (err) {
      Alert.alert('AI Polish', err instanceof Error ? err.message : 'Could not polish message.');
    } finally {
      setIsPolishing(false);
    }
  }, [inputText, isPolishing, token]);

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
    [aiLoadingBot, inputText, messages, replyingTo, room, sendWS, setShowEmojiPicker, token]
  );

  // ---------------------------------------------------------------------------
  // Send handler
  // ---------------------------------------------------------------------------
  const handleSend = useCallback((notificationMode?: 'SILENT' | 'URGENT') => {
    const content = inputText.trim();
    if (!content) return;
    stopOutgoingTyping();
    setShowSendOptions(false);
    if (editingMessage) {
      send({ type: 'MESSAGE_EDIT', messageId: editingMessage.id, content });
      setEditingMessage(null);
      setInputText('');
      setShowEmojiPicker(false);
      return;
    }

    // Slash commands (parity with web ChatRoom handleSend)
    if (content.startsWith('/')) {
      const lower = content.toLowerCase();
      if (lower === '/poll') {
        setInputText('');
        setShowPollModal(true);
        return;
      }
      if (lower === '/trivia') {
        setInputText('');
        setFunInitialTab('trivia');
        setShowFunSheet(true);
        return;
      }
      if (lower === '/split') {
        setInputText('');
        setFunInitialTab('split');
        setShowFunSheet(true);
        return;
      }
      if (lower === '/duel') {
        setInputText('');
        sendWS({
          type: 'CHAT_MESSAGE',
          messageType: 'DUEL',
          id: generateShortID(),
          content: JSON.stringify({
            board: Array(9).fill(null),
            turn: 'X',
            winner: null,
            challengerId: user?.id ?? '',
            challengerName: user?.username ? `@${user.username}` : user?.name ?? 'Player X',
          }),
        });
        return;
      }
      if (lower === '/timer' || lower.startsWith('/timer ')) {
        const rest = content.slice(6).trim();
        if (!rest) {
          setInputText('');
          setFunInitialTab('timer');
          setShowFunSheet(true);
          return;
        }
        const timerMatch = /^(\d+(?:\.\d+)?)\s*(.*)$/.exec(rest);
        if (timerMatch) {
          const mins = Math.max(0.5, Math.min(120, Number(timerMatch[1]) || 5));
          const label = timerMatch[2]?.trim() || 'Focus Timer';
          const durationMs = Math.round(mins * 60_000);
          const startedAt = Date.now();
          sendWS({
            type: 'CHAT_MESSAGE',
            messageType: 'TIMER',
            id: generateShortID(),
            content: JSON.stringify({
              label,
              durationSec: Math.round(durationMs / 1000),
              startedAt,
              endAt: startedAt + durationMs,
              pausedRemainingSec: null,
              createdBy: user?.id ?? '',
              createdByName: user?.username ? `@${user.username}` : user?.name ?? '',
            }),
          });
          setInputText('');
          return;
        }
      }
      if (lower.startsWith('/spoiler ')) {
        const spoilerBody = content.slice(9).trim();
        if (spoilerBody) {
          sendWS({
            type: 'CHAT_MESSAGE',
            content: spoilerBody,
            messageType: 'TEXT',
            id: generateShortID(),
            replyTo: replyingTo?.id,
            isSpoiler: true,
            ...(ghostSeconds > 0 ? { expiresInSec: ghostSeconds } : {}),
            ...(notificationMode ? { notificationMode } : {}),
          });
          setReplyingTo(null);
          setIsSpoilerMode(false);
          setInputText('');
          setShowEmojiPicker(false);
          return;
        }
      }
    }

    sendWS({
      type: 'CHAT_MESSAGE',
      content,
      messageType: 'TEXT',
      id: generateShortID(),
      replyTo: replyingTo?.id,
      ...(isSpoilerMode ? { isSpoiler: true } : {}),
      ...(ghostSeconds > 0 ? { expiresInSec: ghostSeconds } : {}),
      ...(notificationMode ? { notificationMode } : {}),
    });
    setReplyingTo(null);
    setIsSpoilerMode(false);
    setInputText('');
    setShowEmojiPicker(false);
  }, [inputText, editingMessage, replyingTo, sendWS, ghostSeconds, isSpoilerMode, setShowEmojiPicker, stopOutgoingTyping, user?.id, user?.name, user?.username]);

  // ---------------------------------------------------------------------------
  // GIF / fun activity senders
  // ---------------------------------------------------------------------------
  const handleSelectGif = useCallback((gif: { url: string; previewUrl: string; title: string; width: number; height: number }) => {
    sendWS({
      type: 'CHAT_MESSAGE',
      content: gif.url,
      messageType: 'GIF',
      id: generateShortID(),
      replyTo: replyingTo?.id,
      meta: { gif },
    });
    setReplyingTo(null);
    setShowGifPicker(false);
  }, [replyingTo, sendWS]);

  const handleSendSoundEffect = useCallback((effectId: string, label: string) => {
    const payload: SoundboardData = { effectId, label };
    sendWS({
      type: 'CHAT_MESSAGE',
      messageType: 'SOUNDBOARD',
      content: JSON.stringify(payload),
      id: generateShortID(),
    });
    setShowAttachSheet(false);
  }, [sendWS]);

  const uploadLocalFile = useCallback(async (uri: string, name: string, mimeType: string) => {
    const form = new FormData();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- React Native FormData requires object shape
    form.append('file', { uri, name, type: mimeType } as any);
    const res = await fetch(`${getApiBase()}/api/uploads/local`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token ?? ''}` },
      body: form,
    });
    if (!res.ok) throw new Error('Upload failed');
    return (await res.json()) as { url: string; name?: string; size?: number; mimeType?: string };
  }, [token]);

  const sendPickedMedia = useCallback(async (opts: {
    uri: string;
    name: string;
    mimeType: string;
    size?: number;
    viewOnce: boolean;
    isVideo: boolean;
  }) => {
    if (!token) return;
    setIsUploading(true);
    try {
      if (opts.viewOnce) {
        const bytes = await readFileAsBytes(opts.uri);
        if (bytes.byteLength === 0 || bytes.byteLength > 10 * 1024 * 1024) {
          throw new Error('File must be between 1 byte and 10 MB.');
        }
        const { status, json } = await uploadRaw(
          `${getApiBase()}/api/view-once-media`,
          {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/octet-stream',
            'X-File-Mime': opts.mimeType,
            'X-File-Name': encodeURIComponent(opts.name),
            'X-Room-Id': String(id),
          },
          bytes
        );
        const file = json.file as
          | { id?: string; viewOnceId?: string; url?: string; name?: string; mimeType?: string; size?: number }
          | undefined;
        if (status < 200 || status >= 300 || !file?.viewOnceId || !file.url) {
          throw new Error(typeof json.error === 'string' ? json.error : 'View-once upload failed');
        }
        sendWS({
          type: 'CHAT_MESSAGE',
          messageType: opts.isVideo ? 'VIDEO' : 'IMAGE',
          content: file.url,
          id: generateShortID(),
          replyTo: replyingTo?.id,
          meta: {
            file: {
              name: file.name ?? opts.name,
              size: file.size ?? bytes.byteLength,
              mimeType: file.mimeType ?? opts.mimeType,
              url: file.url,
              viewOnceId: file.viewOnceId,
            },
          },
        });
      } else {
        const uploaded = await uploadLocalFile(opts.uri, opts.name, opts.mimeType);
        sendWS({
          type: 'CHAT_MESSAGE',
          messageType: opts.isVideo ? 'VIDEO' : 'IMAGE',
          content: uploaded.url,
          id: generateShortID(),
          replyTo: replyingTo?.id,
          meta: {
            file: {
              name: uploaded.name ?? opts.name,
              size: uploaded.size ?? opts.size ?? 0,
              mimeType: uploaded.mimeType ?? opts.mimeType,
              url: uploaded.url,
            },
          },
        });
      }
      setReplyingTo(null);
      setIsViewOnceMode(false);
    } catch (err) {
      Alert.alert(
        'Upload failed',
        err instanceof Error ? err.message : 'Could not send attachment.'
      );
    } finally {
      setIsUploading(false);
      setShowAttachSheet(false);
    }
  }, [id, replyingTo, sendWS, token, uploadLocalFile]);

  const handlePickFromLibrary = useCallback(async (kind: 'image' | 'video' | 'any') => {
    setShowAttachSheet(false);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow photo access to attach media.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: kind === 'any' ? ['images', 'videos'] : [kind === 'video' ? 'videos' : 'images'],
      quality: 0.85,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const isVideo = asset.type === 'video' || (asset.mimeType?.startsWith('video/') ?? false);
    const name = asset.fileName ?? (isVideo ? 'video.mp4' : 'photo.jpg');
    const mimeType =
      asset.mimeType ?? (isVideo ? 'video/mp4' : 'image/jpeg');
    await sendPickedMedia({
      uri: asset.uri,
      name,
      mimeType,
      size: asset.fileSize,
      viewOnce: isViewOnceMode,
      isVideo,
    });
  }, [isViewOnceMode, sendPickedMedia]);

  const handlePickDocument = useCallback(async () => {
    setShowAttachSheet(false);
    const result = await DocumentPicker.getDocumentAsync({
      type: '*/*',
      copyToCacheDirectory: true,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    if (isViewOnceMode) {
      Alert.alert('View-once', 'View-once supports photos, videos, and voice notes only.');
      return;
    }
    setIsUploading(true);
    try {
      const uploaded = await uploadLocalFile(
        asset.uri,
        asset.name,
        asset.mimeType ?? 'application/octet-stream'
      );
      sendWS({
        type: 'CHAT_MESSAGE',
        messageType: 'FILE',
        content: uploaded.url,
        id: generateShortID(),
        replyTo: replyingTo?.id,
        meta: {
          file: {
            name: uploaded.name ?? asset.name,
            size: uploaded.size ?? asset.size ?? 0,
            mimeType: uploaded.mimeType ?? asset.mimeType ?? 'application/octet-stream',
            url: uploaded.url,
          },
        },
      });
      setReplyingTo(null);
    } catch {
      Alert.alert('Upload failed', 'Could not send file.');
    } finally {
      setIsUploading(false);
    }
  }, [isViewOnceMode, replyingTo, sendWS, uploadLocalFile]);

  const handleSendFun = useCallback((payload: object) => {
    const raw = payload as { type?: string; messageType?: string; content?: string; id?: string };
    if (raw.type === 'CHAT_MESSAGE' && typeof raw.content === 'string') {
      try {
        if (raw.messageType === 'TIMER') {
          const t = JSON.parse(raw.content) as { label?: string; durationMs?: number; startedAt?: number };
          const durationMs = Math.max(30_000, Math.min(7_200_000, Number(t.durationMs) || 300_000));
          const startedAt = Number(t.startedAt) || Date.now();
          sendWS({
            ...payload,
            content: JSON.stringify({
              label: t.label || 'Focus Sprint',
              durationSec: Math.round(durationMs / 1000),
              startedAt,
              endAt: startedAt + durationMs,
              pausedRemainingSec: null,
              createdBy: user?.id ?? '',
              createdByName: user?.username ? `@${user.username}` : user?.name ?? '',
            }),
          });
          setShowFunSheet(false);
          return;
        }
        if (raw.messageType === 'DUEL') {
          sendWS({
            ...payload,
            content: JSON.stringify({
              board: Array(9).fill(null),
              turn: 'X',
              winner: null,
              challengerId: user?.id ?? '',
              challengerName: user?.username ? `@${user.username}` : user?.name ?? 'Player X',
            }),
          });
          setShowFunSheet(false);
          return;
        }
      } catch {
        // fall through to sending the raw payload
      }
    }
    sendWS(payload);
    setShowFunSheet(false);
  }, [sendWS, user?.id, user?.name]);

  const [nowTick, setNowTick] = useState(Date.now());
  const hasTimer = useMemo(
    () => messages.some((m) => m.type === MessageType.TIMER),
    [messages]
  );
  useEffect(() => {
    if (!hasTimer) return;
    const t = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [hasTimer]);

  // ---------------------------------------------------------------------------
  // Outgoing calls
  // ---------------------------------------------------------------------------
  const startCall = useCallback((kind: 'audio' | 'video') => {
    const callId = generateShortID();
    send({ type: 'CALL_INVITE', callId, roomId: id, kind });
    setCallModalData({
      callId,
      roomId: id,
      roomName: room?.directParticipant?.name ?? room?.name ?? 'Call',
      kind,
      callerName: room?.directParticipant?.name ?? room?.name ?? 'Call',
      callerAvatar: room?.directParticipant?.avatarUrl,
      isIncoming: false,
    });
  }, [id, room]);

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

  // Per-room accent & effective wallpaper (honours personal -> shared -> global)
  const roomAccentHex = useMemo(
    () =>
      resolveAccentHex(
        room?.accentColor || room?.sharedAccentColor || accent.hex,
        theme.id
      ),
    [room?.accentColor, room?.sharedAccentColor, accent.hex, theme.id]
  );

  const effectiveWallpaper = useMemo(() => {
    const personal = room?.wallpaper;
    if (personal !== undefined && personal !== '' && personal !== 'default') {
      return personal === 'none' ? '' : personal;
    }
    const shared = room?.sharedWallpaper;
    if (shared !== undefined && shared !== '' && shared !== 'default') {
      return shared === 'none' ? '' : shared;
    }
    return videoChatBg || backdrop.url;
  }, [room?.wallpaper, room?.sharedWallpaper, videoChatBg, backdrop.url]);

  const hasExplicitCleanWallpaper =
    room?.wallpaper === 'none' || room?.sharedWallpaper === 'none';

  const hasMediaBackdrop = Boolean(
    effectiveWallpaper || (!hasExplicitCleanWallpaper && backdrop.id !== 'clean')
  );

  // Mention suggestions (parity with web ChatRoom)
  const mentionSuggestions = useMemo(() => {
    if (editingMessage) return [];
    const match = /(?:^|\s)@([a-zA-Z0-9._-]*)$/.exec(inputText);
    if (!match) return [];
    const q = (match[1] ?? '').toLowerCase();
    const pool = roomInfoMembers.length > 0
      ? roomInfoMembers.map((m) => ({ id: m.id, name: m.name, username: m.username }))
      : members.map((m) => ({ id: m.id, name: m.name, username: m.username }));
    return pool
      .filter(
        (m) =>
          m.id !== user?.id &&
          m.username &&
          (m.username.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
      )
      .slice(0, 5);
  }, [inputText, editingMessage, roomInfoMembers, members, user?.id]);

  const applyMention = useCallback((username: string) => {
    setInputText((prev) => prev.replace(/(^|\s)@([a-zA-Z0-9._-]*)$/, `$1@${username} `));
  }, []);

  // Slash command suggestions (parity with web ChatRoom)
  const slashSuggestions = useMemo(() => {
    if (editingMessage || !inputText.startsWith('/')) return [];
    const token = inputText.slice(1).split(/\s/)[0].toLowerCase();
    if (inputText.includes(' ') && token !== 'spoiler' && token !== 'timer') return [];
    return SLASH_COMMANDS.filter((c) => c.cmd.slice(1).toLowerCase().startsWith(token));
  }, [inputText, editingMessage]);

  const applySlashSuggestion = useCallback((cmd: string) => {
    setInputText(cmd.endsWith(' ') ? cmd : `${cmd} `);
  }, []);

  const filteredMessages = searchMode && searchQuery.trim()
    ? messages.filter((m) => m.content.toLowerCase().includes(searchQuery.toLowerCase()))
    : messages;

  const listItems = buildListItems(filteredMessages);

  // Media gallery for the full-screen viewer (oldest → newest)
  const mediaItems = useMemo(() => {
    const items: Array<{ id: string; src: string; kind: 'image' | 'gif' | 'video'; senderName: string; timestamp: number; caption?: string }> = [];
    for (const m of messages) {
      if (m.isDeleted) continue;
      if (m.meta?.file?.viewOnceId) continue;
      if (
        m.type !== MessageType.IMAGE &&
        m.type !== MessageType.GIF &&
        m.type !== MessageType.VIDEO &&
        m.type !== MessageType.STICKER
      ) continue;
      const src = m.type === MessageType.GIF
        ? (m.meta?.gif?.url ?? m.content)
        : (m.meta?.file?.url ?? '');
      if (!src) continue;
      items.push({
        id: m.id,
        src,
        kind: m.type === MessageType.VIDEO ? 'video' : m.type === MessageType.GIF ? 'gif' : 'image',
        senderName: m.senderName,
        timestamp: m.timestamp,
        caption: m.meta?.caption,
      });
    }
    return items;
  }, [messages]);

  const openMedia = useCallback((messageId: string) => {
    const idx = mediaItems.findIndex((m) => m.id === messageId);
    if (idx >= 0) setLightboxIndex(idx);
  }, [mediaItems]);

  // ---------------------------------------------------------------------------
  // Render helpers
  // ---------------------------------------------------------------------------

  function renderBubbleBody(
    message: Message,
    isOwn: boolean,
    animatedTextColor?: string,
    isLightBubbleSurface = false
  ) {
    const hasLightText = (isOwn || Boolean(animatedTextColor)) && !isLightBubbleSurface;
    if (message.isDeleted) {
      return <Text style={[styles.deletedText, { color: theme.muted }]}>This message was deleted.</Text>;
    }

    // E2EE: decrypt on-device when unlocked; otherwise offer one-tap passkey unlock.
    const dec = decryptMessageContent(
      message,
      normalizedRoomId,
      room?.directParticipant?.e2eePublicKey
    );
    if (dec.isEncrypted && dec.isLocked) {
      return (
        <TouchableOpacity
          style={styles.e2eeRow}
          onPress={() => void startPasskeyUnlock()}
          disabled={e2eeUnlocking}
          activeOpacity={0.75}
        >
          <Lock color={hasLightText ? '#ffffff' : theme.muted} size={15} />
          <Text style={[styles.e2eeText, { color: hasLightText ? 'rgba(255,255,255,0.85)' : theme.muted }]}>
            {e2eeUnlocking ? 'Verifying passkey…' : 'Encrypted message · Tap to unlock'}
          </Text>
        </TouchableOpacity>
      );
    }
    if (dec.isEncrypted && !dec.isLocked) {
      message = {
        ...message,
        content: dec.text,
        e2eeEncrypted: false,
        e2eeError: undefined,
      };
    }

    switch (message.type) {
      case MessageType.IMAGE:
      case MessageType.GIF: {
        if (message.meta?.file?.viewOnceId) {
          return (
            <ViewOnceMediaBubble
              mediaId={message.meta.file.viewOnceId}
              name={message.meta.file.name}
              mediaType="image"
              authToken={token}
              isMe={isOwn}
            />
          );
        }
        const uri = message.meta?.file?.url ?? message.meta?.gif?.url ?? message.content;
        if (!uri) {
          return <Text style={[styles.messageText, { color: theme.muted }]}>Media unavailable</Text>;
        }
        return (
          <TouchableOpacity onPress={() => openMedia(message.id)} activeOpacity={0.85}>
            <Image
              source={{ uri }}
              style={styles.imageThumbnail}
              contentFit="cover"
              transition={150}
            />
            {message.meta?.caption ? (
              <Text style={[styles.mediaCaption, { color: isOwn ? 'rgba(255,255,255,0.85)' : theme.muted }]} numberOfLines={2}>
                {message.meta.caption}
              </Text>
            ) : null}
          </TouchableOpacity>
        );
      }
      case MessageType.VIDEO: {
        if (message.meta?.file?.viewOnceId) {
          return (
            <ViewOnceMediaBubble
              mediaId={message.meta.file.viewOnceId}
              name={message.meta.file.name}
              mediaType="video"
              authToken={token}
              isMe={isOwn}
            />
          );
        }
        const uri = message.meta?.file?.url ?? message.content;
        if (!uri) {
          return <Text style={[styles.messageText, { color: theme.muted }]}>Video unavailable</Text>;
        }
        return (
          <TouchableOpacity onPress={() => openMedia(message.id)} activeOpacity={0.85} style={styles.videoThumbWrapper}>
            <View style={styles.videoThumb}>
              <Play color="#ffffff" size={34} />
            </View>
            {message.meta?.caption ? (
              <Text style={[styles.mediaCaption, { color: isOwn ? 'rgba(255,255,255,0.85)' : theme.muted }]} numberOfLines={2}>
                {message.meta.caption}
              </Text>
            ) : null}
          </TouchableOpacity>
        );
      }
      case MessageType.AUDIO: {
        if (message.meta?.file?.viewOnceId) {
          return (
            <ViewOnceMediaBubble
              mediaId={message.meta.file.viewOnceId}
              name={message.meta.file.name}
              mediaType="audio"
              authToken={token}
              isMe={isOwn}
              durationSec={message.meta.file.durationSec}
              waveform={message.meta.file.waveform}
            />
          );
        }
        const uri = message.meta?.file?.url;
        if (!uri) {
          return (
            <View style={styles.fileRow}>
              <Mic color={theme.muted} size={18} />
              <Text style={[styles.messageText, isOwn ? styles.ownText : null, !isOwn ? { color: theme.text } : null, { marginLeft: 6 }]}>
                Voice message
              </Text>
            </View>
          );
        }
        return (
          <VoiceNoteBubble
            src={uri}
            durationSec={message.meta?.file?.durationSec ?? 0}
            waveform={message.meta?.file?.waveform}
            isMe={isOwn}
          />
        );
      }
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
        const textStyleOverride = animatedTextColor
          ? { color: animatedTextColor }
          : isOwn
            ? styles.ownText
            : { color: theme.text };
        if (isSpoilerHidden) {
          return (
            <TouchableOpacity onPress={() => handleRevealSpoiler(message.id)} activeOpacity={0.7}>
              <Text style={[styles.messageText, textStyleOverride, { opacity: 0.05 }]}>
                {stripMarkdownFormatting(message.content)}
              </Text>
              <Text style={[styles.spoilerLabel, { color: hasLightText ? 'rgba(255,255,255,0.75)' : theme.muted }]}>🔒 Tap to reveal</Text>
            </TouchableOpacity>
          );
        }
        return (
          <View>
            <Text style={[styles.messageText, textStyleOverride]}>
              {renderRichMessageText(message.content, {
                isOwn: hasLightText,
                accentHex: roomAccentHex,
              })}
              {message.isEdited ? <Text style={styles.editedSuffix}> (edited)</Text> : null}
            </Text>
            {message.meta?.linkPreview ? (
              <LinkPreviewCard preview={message.meta.linkPreview} isMe={hasLightText} />
            ) : null}
          </View>
        );
      }
      // Interactive widget types — TODO: implement interactive widgets
      case MessageType.POLL: {
        let rawPoll: { question?: string; options?: unknown } | null = null;
        try {
          rawPoll = JSON.parse(message.content) as { question?: string; options?: unknown };
        } catch {
          // fallback below
        }
        if (!rawPoll || !Array.isArray(rawPoll.options)) {
          return (
            <View style={[styles.widgetCard, { borderColor: theme.border }]}>
              <Text style={[styles.widgetType, { color: theme.muted }]}>POLL</Text>
              <Text style={[styles.messageText, isOwn ? styles.ownText : null, !isOwn ? { color: theme.text } : null]} numberOfLines={3}>
                {message.content.slice(0, 80)}
              </Text>
            </View>
          );
        }
        const options: PollOption[] = rawPoll.options.map((option, idx) => {
          if (option && typeof option === 'object') {
            const obj = option as { id?: string; text?: string; votes?: string[] };
            return {
              id: obj.id ?? `opt-${idx}`,
              text: obj.text ?? String(obj),
              votes: Array.isArray(obj.votes) ? obj.votes : [],
            };
          }
          return { id: `opt-${idx}`, text: String(option), votes: [] };
        });
        const totalVotes = options.reduce((sum, o) => sum + o.votes.length, 0);
        return (
          <View style={[styles.widgetCard, { borderColor: accent.hex + '44' }]}>
            <Text style={[styles.widgetType, { color: accent.hex }]}>📊 POLL</Text>
            <Text style={[styles.messageText, isOwn ? styles.ownText : null, !isOwn ? { color: theme.text } : null, { marginBottom: 8 }]}>
              {rawPoll.question ?? ''}
            </Text>
            {options.map((option) => {
              const count = option.votes.length;
              const pct = totalVotes > 0 ? count / totalVotes : 0;
              const mine = user ? option.votes.includes(user.id) : false;
              return (
                <TouchableOpacity
                  key={option.id}
                  style={[styles.pollOptionRow, { borderColor: mine ? accent.hex : theme.border }]}
                  onPress={() => send({ type: 'POLL_VOTE', messageId: message.id, optionId: option.id })}
                  activeOpacity={0.7}
                >
                  <View style={[styles.pollBar, { backgroundColor: accent.hex + '33', width: `${Math.round(pct * 100)}%` as unknown as number }]} />
                  <Text style={[styles.pollOptionText, { color: isOwn ? '#ffffff' : theme.text }]}>{option.text}</Text>
                  <Text style={[styles.pollVoteCount, { color: theme.muted }]}>{count}</Text>
                </TouchableOpacity>
              );
            })}
            <Text style={[styles.widgetMeta, { color: theme.muted }]}>{totalVotes} vote{totalVotes === 1 ? '' : 's'}</Text>
          </View>
        );
      }
      case MessageType.TRIVIA: {
        let trivia: TriviaData | null = null;
        try { trivia = JSON.parse(message.content) as TriviaData; } catch { /* ignore */ }
        if (!trivia) {
          return <Text style={[styles.messageText, { color: theme.muted }]}>Trivia unavailable</Text>;
        }
        const myAnswer = user ? trivia.answers?.[user.id] : undefined;
        const answerList = Object.values(trivia.answers ?? {});
        const correctCount = answerList.filter((a) => a.isCorrect).length;
        const textColor = isOwn ? '#ffffff' : theme.text;
        return (
          <View style={[styles.widgetCard, { borderColor: isOwn ? 'rgba(255,255,255,0.35)' : theme.border }]}>
            <View style={styles.widgetHeaderRow}>
              <View style={styles.widgetHeaderLeft}>
                <Trophy color={accent.hex} size={13} />
                <Text style={[styles.widgetType, { color: accent.hex }]}>{trivia.category || 'Trivia'}</Text>
              </View>
              <Text style={[styles.widgetMeta, { color: theme.muted }]}>{trivia.points || 100} pts</Text>
            </View>
            <Text style={[styles.widgetTitle, { color: textColor }]}>{trivia.question}</Text>
            {trivia.options.map((opt, idx) => {
              const isCorrectOpt = idx === trivia.correctIndex;
              const isMyPick = myAnswer?.optionIndex === idx;
              const borderColor = myAnswer
                ? isCorrectOpt
                  ? '#10B981'
                  : isMyPick
                    ? '#EF4444'
                    : (isOwn ? 'rgba(255,255,255,0.2)' : theme.border)
                : (isOwn ? 'rgba(255,255,255,0.35)' : theme.border);
              const bg = myAnswer && isCorrectOpt
                ? 'rgba(16,185,129,0.22)'
                : myAnswer && isMyPick
                  ? 'rgba(239,68,68,0.22)'
                  : 'transparent';
              return (
                <TouchableOpacity
                  key={`${idx}-${opt}`}
                  disabled={Boolean(myAnswer)}
                  onPress={() => send({ type: 'TRIVIA_ANSWER', messageId: message.id, optionIndex: idx })}
                  style={[styles.widgetOption, { borderColor, backgroundColor: bg }]}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.widgetOptionText, { color: textColor }]} numberOfLines={2}>
                    {String.fromCharCode(65 + idx)}. {opt}
                  </Text>
                  {myAnswer && isCorrectOpt ? <Check color="#10B981" size={15} /> : null}
                  {myAnswer && isMyPick && !isCorrectOpt ? <XCircle color="#EF4444" size={15} /> : null}
                </TouchableOpacity>
              );
            })}
            <Text style={[styles.widgetMeta, { color: theme.muted }]}>
              {myAnswer
                ? myAnswer.isCorrect
                  ? `Correct! +${trivia.points || 100} pts`
                  : 'Nice try'
                : 'Tap an option to lock in'}
              {' · '}
              {correctCount}/{answerList.length} right
            </Text>
          </View>
        );
      }
      case MessageType.SPLIT: {
        let split: SplitData | null = null;
        try { split = JSON.parse(message.content) as SplitData; } catch { /* ignore */ }
        if (!split) {
          return <Text style={[styles.messageText, { color: theme.muted }]}>Bill split unavailable</Text>;
        }
        const participants = Array.isArray(split.participants) ? split.participants : [];
        const paidList = participants.filter((p) => p.paid);
        const targetPeople = Math.max(2, split.targetPeople || 2);
        const share = split.totalAmount / targetPeople;
        const collected = Math.min(split.totalAmount, paidList.length * share);
        const pct = Math.min(100, Math.round((paidList.length / targetPeople) * 100));
        const mePaid = user ? participants.some((p) => p.userId === user.id && p.paid) : false;
        const textColor = isOwn ? '#ffffff' : theme.text;
        return (
          <View style={[styles.widgetCard, { borderColor: isOwn ? 'rgba(255,255,255,0.35)' : theme.border }]}>
            <View style={styles.widgetHeaderRow}>
              <View style={styles.widgetHeaderLeft}>
                <Receipt color={accent.hex} size={14} />
                <Text style={[styles.widgetTitle, { color: textColor, flexShrink: 1 }]} numberOfLines={1}>{split.title}</Text>
              </View>
              <Text style={[styles.widgetMeta, { color: textColor }]}>
                {split.currency} {Number(split.totalAmount || 0).toLocaleString()}
              </Text>
            </View>
            <View style={styles.widgetProgressTrack}>
              <View style={[styles.widgetProgressFill, { width: `${pct}%` }]} />
            </View>
            <View style={styles.widgetHeaderRow}>
              <Text style={[styles.widgetMeta, { color: theme.muted }]}>
                {split.currency} {share.toLocaleString(undefined, { maximumFractionDigits: 2 })} each
              </Text>
              <Text style={[styles.widgetMeta, { color: theme.muted }]}>
                {paidList.length}/{targetPeople} paid
              </Text>
            </View>
            {participants.length > 0 ? (
              <View style={styles.widgetChipsRow}>
                {participants.map((p) => (
                  <View
                    key={p.userId}
                    style={[
                      styles.widgetChip,
                      { backgroundColor: p.paid ? 'rgba(16,185,129,0.22)' : 'rgba(148,163,184,0.25)' },
                    ]}
                  >
                    {p.paid ? <Check color="#10B981" size={11} /> : null}
                    <Text style={[styles.widgetChipText, { color: textColor }]} numberOfLines={1}>{p.userName}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            <TouchableOpacity
              onPress={() => send({ type: 'SPLIT_TOGGLE', messageId: message.id })}
              style={[
                styles.widgetBtn,
                {
                  borderColor: mePaid ? '#10B981' : (isOwn ? 'rgba(255,255,255,0.35)' : theme.border),
                  backgroundColor: mePaid ? 'rgba(16,185,129,0.2)' : 'transparent',
                },
              ]}
              activeOpacity={0.75}
            >
              <Check color={mePaid ? '#10B981' : theme.muted} size={14} />
              <Text style={[styles.widgetBtnText, { color: textColor }]}>
                {mePaid ? 'Marked as Paid (Tap to Undo)' : 'Mark My Share Paid'}
              </Text>
            </TouchableOpacity>
          </View>
        );
      }
      case MessageType.ICEBREAKER: {
        let ice: IcebreakerData | null = null;
        try { ice = JSON.parse(message.content) as IcebreakerData; } catch { /* ignore */ }
        if (!ice) {
          return <Text style={[styles.messageText, { color: theme.muted }]}>Icebreaker unavailable</Text>;
        }
        const countA = ice.votesA?.length || 0;
        const countB = ice.votesB?.length || 0;
        const total = countA + countB;
        const pctA = total > 0 ? Math.round((countA / total) * 100) : 0;
        const pctB = total > 0 ? Math.round((countB / total) * 100) : 0;
        const myA = Boolean(user && ice.votesA?.includes(user.id));
        const myB = Boolean(user && ice.votesB?.includes(user.id));
        const textColor = isOwn ? '#ffffff' : theme.text;
        const options = [
          { side: 'A' as const, label: ice.optionA, count: countA, pct: pctA, active: myA },
          { side: 'B' as const, label: ice.optionB, count: countB, pct: pctB, active: myB },
        ];
        return (
          <View style={[styles.widgetCard, { borderColor: isOwn ? 'rgba(255,255,255,0.35)' : theme.border }]}>
            <View style={styles.widgetHeaderLeft}>
              <Flame color="#F97316" size={13} />
              <Text style={[styles.widgetType, { color: theme.muted }]}>Would you rather</Text>
            </View>
            <Text style={[styles.widgetTitle, { color: textColor }]}>{ice.prompt}</Text>
            {options.map((opt) => (
              <TouchableOpacity
                key={opt.side}
                onPress={() => send({ type: 'ICEBREAKER_VOTE', messageId: message.id, side: opt.side })}
                style={[
                  styles.widgetOption,
                  {
                    borderColor: opt.active ? accent.hex : (isOwn ? 'rgba(255,255,255,0.35)' : theme.border),
                    overflow: 'hidden',
                  },
                ]}
                activeOpacity={0.75}
              >
                <View style={[styles.widgetProgressFill, { position: 'absolute', left: 0, top: 0, bottom: 0, width: `${opt.pct}%`, opacity: 0.35 }]} />
                <Text style={[styles.widgetOptionText, { color: textColor }]} numberOfLines={2}>
                  {opt.side}. {opt.label}
                </Text>
                <Text style={[styles.widgetMeta, { color: theme.muted }]}>{opt.pct}% · {opt.count}</Text>
              </TouchableOpacity>
            ))}
          </View>
        );
      }
      case MessageType.SOUNDBOARD: {
        let cue: SoundboardData | null = null;
        try { cue = JSON.parse(message.content) as SoundboardData; } catch { /* ignore */ }
        const textColor = isOwn ? '#ffffff' : theme.text;
        return (
          <View style={[styles.widgetCard, { flexDirection: 'row', alignItems: 'center', gap: 10, borderColor: isOwn ? 'rgba(255,255,255,0.35)' : theme.border }]}>
            <View style={styles.soundIcon}>
              <Volume2 color={accent.hex} size={16} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.widgetTitle, { color: textColor, marginBottom: 0 }]} numberOfLines={1}>
                {cue?.label ?? 'Sound cue'}
              </Text>
              <Text style={[styles.widgetMeta, { color: theme.muted }]}>Sound cue</Text>
            </View>
          </View>
        );
      }
      case MessageType.DUEL: {
        let duel: DuelData | null = null;
        try { duel = JSON.parse(message.content) as DuelData; } catch { /* ignore */ }
        if (!duel || !Array.isArray(duel.board)) {
          return <Text style={[styles.messageText, { color: theme.muted }]}>Duel unavailable</Text>;
        }
        const winSet = new Set(duel.winLine ?? []);
        const turnOwner = duel.turn === 'X'
          ? duel.challengerName
          : duel.opponentName || 'Anyone else (O)';
        const textColor = isOwn ? '#ffffff' : theme.text;
        return (
          <View style={[styles.widgetCard, { borderColor: isOwn ? 'rgba(255,255,255,0.35)' : theme.border }]}>
            <View style={styles.widgetHeaderRow}>
              <View style={styles.widgetHeaderLeft}>
                <Swords color={accent.hex} size={13} />
                <Text style={[styles.widgetType, { color: theme.muted }]}>Tic-Tac-Toe Duel</Text>
              </View>
              <Text style={[styles.widgetMeta, { color: theme.muted }]} numberOfLines={1}>X: {duel.challengerName}</Text>
            </View>
            <View style={styles.duelGrid}>
              {duel.board.map((cell, idx) => {
                const isWinCell = winSet.has(idx);
                const disabled = Boolean(cell) || duel!.winner !== null;
                return (
                  <TouchableOpacity
                    key={idx}
                    disabled={disabled}
                    onPress={() => send({ type: 'DUEL_MOVE', messageId: message.id, cellIndex: idx })}
                    style={[
                      styles.duelCell,
                      {
                        borderColor: isWinCell ? '#10B981' : (isOwn ? 'rgba(255,255,255,0.3)' : theme.border),
                        backgroundColor: isWinCell ? 'rgba(16,185,129,0.22)' : 'transparent',
                      },
                    ]}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.duelCellText, { color: textColor }]}>{cell ?? ''}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.widgetHeaderRow}>
              <Text style={[styles.widgetMeta, { color: theme.muted, flexShrink: 1 }]} numberOfLines={1}>
                {duel.winner === 'DRAW'
                  ? 'Draw match'
                  : duel.winner === 'X'
                    ? `${duel.challengerName} (X) wins`
                    : duel.winner === 'O'
                      ? `${duel.opponentName || 'Player O'} (O) wins`
                      : `${duel.turn}'s turn · ${turnOwner}`}
              </Text>
              {duel.winner !== null ? (
                <TouchableOpacity
                  onPress={() => {
                    send({
                      type: 'CHAT_MESSAGE',
                      messageType: 'DUEL',
                      id: generateShortID(),
                      content: JSON.stringify({
                        board: Array(9).fill(null),
                        turn: 'X',
                        winner: null,
                        challengerId: user?.id ?? '',
                        challengerName: user?.username ? `@${user.username}` : user?.name ?? 'Player X',
                      }),
                    });
                  }}
                  style={[styles.widgetBtn, { flex: 0, paddingHorizontal: 10, paddingVertical: 5 }]}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.widgetBtnText, { color: textColor }]}>Rematch</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        );
      }
      case MessageType.TIMER: {
        let timer: TimerData | null = null;
        try { timer = JSON.parse(message.content) as TimerData; } catch { /* ignore */ }
        if (!timer) {
          return <Text style={[styles.messageText, { color: theme.muted }]}>Timer unavailable</Text>;
        }
        const isPaused = typeof timer.pausedRemainingSec === 'number';
        const remainingSec = isPaused
          ? Math.max(0, timer.pausedRemainingSec || 0)
          : Math.max(0, Math.ceil((timer.endAt - nowTick) / 1000));
        const mins = Math.floor(remainingSec / 60);
        const secs = remainingSec % 60;
        const pct = Math.max(0, Math.min(100, (remainingSec / Math.max(1, timer.durationSec)) * 100));
        const canControl = user?.id === timer.createdBy || (room?.adminIds ?? []).includes(user?.id ?? '');
        const textColor = isOwn ? '#ffffff' : theme.text;
        return (
          <View style={[styles.widgetCard, { borderColor: isOwn ? 'rgba(255,255,255,0.35)' : theme.border }]}>
            <View style={styles.widgetHeaderRow}>
              <View style={styles.widgetHeaderLeft}>
                <Timer color={accent.hex} size={13} />
                <Text style={[styles.widgetTitle, { color: textColor, marginBottom: 0, flexShrink: 1 }]} numberOfLines={1}>
                  {timer.label}
                </Text>
              </View>
              <Text style={[styles.widgetMeta, { color: theme.muted }]}>
                {isPaused ? 'Paused' : remainingSec === 0 ? 'Done' : 'Running'}
              </Text>
            </View>
            <Text style={[styles.timerClock, { color: remainingSec === 0 ? '#EF4444' : textColor }]}>
              {mins}:{secs < 10 ? '0' : ''}{secs}
            </Text>
            <View style={styles.widgetProgressTrack}>
              <View style={[styles.widgetProgressFill, { width: `${pct}%`, backgroundColor: remainingSec === 0 ? '#EF4444' : '#10B981' }]} />
            </View>
            {canControl ? (
              <View style={styles.widgetBtnRow}>
                {remainingSec > 0 ? (
                  <TouchableOpacity
                    onPress={() => send({ type: 'TIMER_ACTION', messageId: message.id, action: isPaused ? 'resume' : 'pause' })}
                    style={[styles.widgetBtn, { borderColor: isOwn ? 'rgba(255,255,255,0.35)' : theme.border }]}
                    activeOpacity={0.75}
                  >
                    {isPaused ? <Play color={theme.muted} size={13} /> : <Pause color={theme.muted} size={13} />}
                    <Text style={[styles.widgetBtnText, { color: textColor }]}>{isPaused ? 'Resume' : 'Pause'}</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  onPress={() => send({ type: 'TIMER_ACTION', messageId: message.id, action: 'reset' })}
                  style={[styles.widgetBtn, { borderColor: isOwn ? 'rgba(255,255,255,0.35)' : theme.border }]}
                  activeOpacity={0.75}
                >
                  <RotateCcw color={theme.muted} size={13} />
                  <Text style={[styles.widgetBtnText, { color: textColor }]}>Reset</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        );
      }
      case MessageType.STICKER: {
        const uri = message.meta?.file?.url ?? '';
        if (!uri) {
          return <Text style={[styles.messageText, { color: theme.muted }]}>Sticker unavailable</Text>;
        }
        return (
          <TouchableOpacity onPress={() => openMedia(message.id)} activeOpacity={0.85}>
            <Image source={{ uri }} style={styles.stickerImage} contentFit="contain" transition={150} />
          </TouchableOpacity>
        );
      }
      case MessageType.SYSTEM: {
        return (
          <Text style={[styles.systemMessage, { color: theme.muted }]}>{message.content}</Text>
        );
      }
      default:
        return (
          <Text
            style={[
              styles.messageText,
              animatedTextColor
                ? { color: animatedTextColor }
                : isOwn
                  ? styles.ownText
                  : { color: theme.text },
            ]}
          >
            {renderRichMessageText(message.content, {
              isOwn: hasLightText,
              accentHex: roomAccentHex,
            })}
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
    const showSenderHeader = (!isDirect && !isOwn && isGroupFirst) || (Boolean(message.isBot) && isGroupFirst);

    const isMediaMessage =
      message.type === MessageType.IMAGE ||
      message.type === MessageType.VIDEO ||
      message.type === MessageType.GIF ||
      message.type === MessageType.STICKER;
    const rawSenderBubbleId = isOwn
      ? user?.bubbleStyle || message.senderBubbleStyle
      : message.senderBubbleStyle;
    const activeBubbleStyle =
      !message.isDeleted && !isMediaMessage ? findBubbleStyleById(rawSenderBubbleId) : undefined;
    const isAnimatedBubble = Boolean(
      activeBubbleStyle && activeBubbleStyle.animationKind !== 'glass'
    );
    const isLightIllustratedBubble = Boolean(activeBubbleStyle?.isLightSurface);
    const animatedTextColor = isAnimatedBubble ? activeBubbleStyle?.textColor : undefined;
    const hasLightSurface = (isOwn || isAnimatedBubble) && !isLightIllustratedBubble;

    return (
      <TouchableOpacity
        key={message.id}
        activeOpacity={0.85}
        onLongPress={() => setReactionPickerMessageId(message.id)}
        style={[styles.bubbleRow, isOwn ? styles.ownRow : styles.otherRow]}
      >
        <View style={styles.bubbleWrapper}>
          {/* Sender avatar + name / AI bot header */}
          {showSenderHeader && (
            <TouchableOpacity
              style={styles.senderHeaderRow}
              disabled={Boolean(message.isBot)}
              onPress={() => {
                if (!message.isBot && message.senderId) {
                  setChatProfileTarget({ roomId: id, userId: message.senderId });
                }
              }}
              activeOpacity={0.7}
            >
              {message.isBot ? (
                <View style={[styles.botBadgePill, { backgroundColor: `${roomAccentHex}24` }]}>
                  <Bot color={roomAccentHex} size={12} />
                  <Text style={[styles.botBadgeName, { color: roomAccentHex }]}>
                    {message.senderName}
                  </Text>
                  <Text style={[styles.botBadgeTag, { color: roomAccentHex }]}>AI</Text>
                </View>
              ) : (
                <>
                  <View style={[styles.miniAvatar, { backgroundColor: avatarColor(message.senderName) }]}>
                    <Text style={styles.miniAvatarText}>{getInitials(message.senderName)}</Text>
                  </View>
                  <Text style={[styles.senderName, { color: theme.muted }]}>
                    @{message.senderUsername ?? message.senderName}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          )}

          {/* Bubble (translucent glass + optional premium animated effect) */}
          <ChatBubbleSurface
            isOwn={isOwn}
            bubbleStyleId={rawSenderBubbleId}
            accentHex={roomAccentHex}
            theme={theme}
            hasMediaBackdrop={hasMediaBackdrop}
            isDeleted={message.isDeleted}
            isMediaOnly={isMediaMessage}
            style={[
              styles.bubble,
              isOwn ? styles.ownBubbleRadius : null,
              isGroupFirst && !isOwn ? styles.groupFirstOther : null,
              isGroupFirst && isOwn ? styles.groupFirstOwn : null,
              isGroupLast && !isOwn ? styles.groupLastOther : null,
              isGroupLast && isOwn ? styles.groupLastOwn : null,
            ]}
          >
            {/* Structured status reply preview nested cleanly inside bubble */}
            {message.meta?.momentReply && (() => {
              const mr = message.meta.momentReply;
              const isOwnStatus = Boolean(user?.id && mr.authorId === user.id);
              const authorLabel = isOwnStatus
                ? 'Your status'
                : mr.authorUsername
                  ? `@${mr.authorUsername}'s status`
                  : `${mr.authorName}'s status`;
              const fallbackText =
                mr.mediaKind === 'video'
                  ? 'Video status'
                  : mr.mediaKind === 'image'
                    ? 'Photo status'
                    : 'Status update';
              const swatchMap: Record<string, string> = {
                aurora: '#7C3AED',
                sunset: '#F43F5E',
                ocean: '#0EA5E9',
                midnight: '#1E293B',
                forest: '#059669',
                royal: '#9333EA',
                violet: '#7C3AED',
                amber: '#D97706',
                slate: '#334155',
              };
              const swatchColor =
                (mr.bgColor && swatchMap[mr.bgColor]) ||
                (mr.bgColor?.startsWith('#') ? mr.bgColor : '#4F46E5');
              return (
                <View
                  style={[
                    styles.momentReplyCard,
                    {
                      backgroundColor: hasLightSurface ? 'rgba(0,0,0,0.2)' : theme.bg,
                      borderColor: hasLightSurface ? 'rgba(255,255,255,0.22)' : theme.border,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.momentReplyThumb,
                      { backgroundColor: mr.mediaKind === 'video' ? '#0F172A' : swatchColor },
                    ]}
                  >
                    {mr.mediaKind === 'video' ? (
                      <Film color="#ffffff" size={16} />
                    ) : mr.mediaKind === 'image' ? (
                      <ImageIcon color="#ffffff" size={16} />
                    ) : (
                      <Sparkles color="#ffffff" size={16} />
                    )}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={[
                        styles.momentReplyAuthor,
                        { color: hasLightSurface ? '#ffffff' : roomAccentHex },
                      ]}
                      numberOfLines={1}
                    >
                      {authorLabel}
                    </Text>
                    <Text
                      style={[
                        styles.momentReplySnippet,
                        { color: hasLightSurface ? 'rgba(255,255,255,0.9)' : theme.muted },
                      ]}
                      numberOfLines={2}
                    >
                      {mr.text || fallbackText}
                    </Text>
                  </View>
                </View>
              );
            })()}
            {/* Reply quote nested cleanly inside bubble */}
            {replyMessage && (() => {
              const replyPrev = formatSafeMessagePreview(replyMessage);
              return (
                <View
                  style={[
                    styles.replyBox,
                    {
                      backgroundColor: hasLightSurface ? 'rgba(255,255,255,0.16)' : theme.bg,
                      borderLeftColor: hasLightSurface ? 'rgba(255,255,255,0.85)' : roomAccentHex,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.replyBoxSender,
                      { color: hasLightSurface ? '#ffffff' : roomAccentHex },
                    ]}
                    numberOfLines={1}
                  >
                    {replyMessage.senderUsername ? `@${replyMessage.senderUsername}` : replyMessage.senderName}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    {replyPrev.isEncrypted && (
                      <Lock color={hasLightSurface ? 'rgba(255,255,255,0.85)' : theme.muted} size={11} />
                    )}
                    <Text
                      style={[
                        styles.replyText,
                        { color: hasLightSurface ? 'rgba(255,255,255,0.9)' : theme.muted },
                        replyPrev.isEncrypted && { fontStyle: 'italic' },
                      ]}
                      numberOfLines={1}
                    >
                      {replyPrev.text}
                    </Text>
                  </View>
                </View>
              );
            })()}
            {renderBubbleBody(message, isOwn, animatedTextColor, isLightIllustratedBubble)}
          </ChatBubbleSurface>

          {/* Timestamp row */}
          <View style={[styles.timestampRow, isOwn ? styles.ownTimestampRow : styles.otherTimestampRow]}>
            <Text style={[styles.msgTimestamp, { color: theme.muted }]}>
              {formatRelativeDay(message.timestamp) !== 'today'
                ? `${formatRelativeDay(message.timestamp)} · `
                : ''}
              {formatTime(message.timestamp)}
            </Text>
            {isOwn && !message.isDeleted && (() => {
              const otherReceipts = readReceipts.filter((r) => r.userId !== user?.id);
              const isPending =
                message.status === MessageStatus.PENDING || message.status === MessageStatus.ERROR;
              const hasRead = otherReceipts.some((r) => r.lastReadAt >= message.timestamp);
              const hasDelivered = otherReceipts.some((r) => r.lastDeliveredAt >= message.timestamp);
              if (isPending) return <Clock color="#64748B" size={12} style={{ marginLeft: 3 }} />;
              if (hasRead) return <CheckCheck color="#10B981" size={13} strokeWidth={2.5} style={{ marginLeft: 3 }} />;
              if (hasDelivered) return <CheckCheck color="#64748B" size={13} style={{ marginLeft: 3 }} />;
              return <Check color="#64748B" size={13} style={{ marginLeft: 3 }} />;
            })()}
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
          <TouchableOpacity
            style={styles.headerCenter}
            onPress={() => {
              if (isDirect && room?.directParticipant?.id) {
                setChatProfileTarget({ roomId: id, userId: room.directParticipant.id });
              } else {
                setShowRoomInfoModal(true);
              }
            }}
            activeOpacity={0.7}
          >
            {isDirect ? (
              <>
                <AvatarWithRings
                  name={room?.directParticipant?.name ?? room?.directParticipant?.username ?? 'U'}
                  avatarUrl={room?.directParticipant?.avatarUrl}
                  size="sm"
                  isOnline={room?.directParticipant?.isOnline}
                  style={{ marginRight: 10 }}
                />
                <View style={styles.headerTextBlock}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Text style={[styles.headerName, { color: theme.text, flexShrink: 1 }]} numberOfLines={1}>
                      @{room?.directParticipant?.username ?? room?.directParticipant?.name ?? room?.name ?? '…'}
                    </Text>
                    {room?.directParticipant?.isVerified && <VerifiedBadge size="xs" />}
                  </View>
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
            onPress={() => startCall('video')}
            hitSlop={8}
            style={styles.headerIconBtn}
          >
            <Video color={theme.muted} size={20} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => startCall('audio')}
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
            {formatSafeMessagePreview(pinnedMessage).text}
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
      {/* Messages list                                                      */}
      {/* ------------------------------------------------------------------ */}
      <View style={{ flex: 1 }}>
        {(() => {
          const wpColors: Record<string, { c1: string; c2: string }> = {
            midnight: { c1: '#050816', c2: '#0F172A' },
            forest: { c1: '#052E16', c2: '#064E3B' },
            sunset: { c1: '#4A1030', c2: '#7C2D12' },
            ocean: { c1: '#082F49', c2: '#0C4A6E' },
          };
          if (!effectiveWallpaper && hasExplicitCleanWallpaper) {
            return null;
          }
          const wp = effectiveWallpaper ? wpColors[effectiveWallpaper] : null;
          if (!effectiveWallpaper && backdrop.id === 'clean') return null;
          return (
            <ChatBackdropView
              wallpaper={wp ? undefined : effectiveWallpaper}
              backdrop={effectiveWallpaper ? undefined : backdrop}
              colors={wp}
              opacity={0.55}
            />
          );
        })()}
        {room === null && loadingMessages && messages.length === 0 ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator color={roomAccentHex} size="large" />
          </View>
        ) : loadingMessages && messages.length === 0 ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator color={roomAccentHex} size="small" />
          </View>
        ) : (
          <FlatList<ListItem>
            ref={flatListRef}
            data={listItems}
            keyExtractor={(item) => item.kind === 'message' ? item.item.id : item.key}
            renderItem={({ item }) => renderMessageItem(item)}
            inverted
            initialNumToRender={16}
            maxToRenderPerBatch={12}
            windowSize={7}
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
            style={[styles.scrollToBottomFab, { backgroundColor: roomAccentHex }]}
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
          <View style={[styles.contextBarAccent, { backgroundColor: '#F59E0B' }]} />
          <View style={styles.contextBarContent}>
            <Pencil color="#F59E0B" size={14} />
            <Text style={[styles.contextBarTitle, { color: '#F59E0B' }]}>  Editing message</Text>
            <Text style={[styles.contextBarText, { color: theme.muted }]} numberOfLines={1}>
              {formatSafeMessagePreview(editingMessage).text}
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
      {replyingTo && !editingMessage && (() => {
        const replyPrev = formatSafeMessagePreview(replyingTo);
        return (
          <View style={[styles.contextBar, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
            <View style={[styles.contextBarAccent, { backgroundColor: roomAccentHex }]} />
            <View style={styles.contextBarContent}>
              <Reply color={roomAccentHex} size={14} />
              <Text style={[styles.contextBarTitle, { color: roomAccentHex }]}>
                {'  '}{replyingTo.senderUsername ? `@${replyingTo.senderUsername}` : replyingTo.senderName}
              </Text>
              {replyPrev.isEncrypted && <Lock color={theme.muted} size={12} style={{ marginLeft: 6 }} />}
              <Text
                style={[styles.contextBarText, { color: theme.muted }, replyPrev.isEncrypted && { fontStyle: 'italic' }]}
                numberOfLines={1}
              >
                {replyPrev.text}
              </Text>
            </View>
            <TouchableOpacity onPress={() => setReplyingTo(null)} hitSlop={8}>
              <XIcon color={theme.muted} size={18} />
            </TouchableOpacity>
          </View>
        );
      })()}

      {/* ------------------------------------------------------------------ */}
      {/* Mode chips (view-once / spoiler / disappearing)                     */}
      {/* ------------------------------------------------------------------ */}
      {!isRecording && (isViewOnceMode || isSpoilerMode || ghostSeconds > 0) && (
        <View style={[styles.modeChipsRow, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
          {isViewOnceMode && (
            <TouchableOpacity
              style={[styles.modeChip, { backgroundColor: '#7C3AED' }]}
              onPress={() => setIsViewOnceMode(false)}
              activeOpacity={0.8}
            >
              <Eye color="#ffffff" size={12} />
              <Text style={styles.modeChipText}>View-once</Text>
              <XIcon color="#ffffff" size={12} />
            </TouchableOpacity>
          )}
          {isSpoilerMode && (
            <TouchableOpacity
              style={[styles.modeChip, { backgroundColor: '#4F46E5' }]}
              onPress={() => setIsSpoilerMode(false)}
              activeOpacity={0.8}
            >
              <EyeOff color="#ffffff" size={12} />
              <Text style={styles.modeChipText}>Spoiler</Text>
              <XIcon color="#ffffff" size={12} />
            </TouchableOpacity>
          )}
          {ghostSeconds > 0 && (
            <TouchableOpacity
              style={[styles.modeChip, { backgroundColor: '#D97706' }]}
              onPress={() => setGhostSeconds(0)}
              activeOpacity={0.8}
            >
              <Clock color="#ffffff" size={12} />
              <Text style={styles.modeChipText}>
                {ghostSeconds === 60 ? '1m' : ghostSeconds === 600 ? '10m' : '1h'}
              </Text>
              <XIcon color="#ffffff" size={12} />
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Mention / slash suggestion bars                                     */}
      {/* ------------------------------------------------------------------ */}
      {slashSuggestions.length > 0 && (
        <View style={[styles.suggestionBar, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
          {slashSuggestions.map((cmd) => (
            <TouchableOpacity
              key={cmd.id}
              style={[styles.suggestionChip, { borderColor: theme.border, backgroundColor: theme.bg }]}
              onPress={() => applySlashSuggestion(cmd.cmd)}
              activeOpacity={0.8}
            >
              <Text style={[styles.suggestionCmd, { color: accent.hex }]}>{cmd.cmd}</Text>
              <Text style={[styles.suggestionHint, { color: theme.muted }]} numberOfLines={1}>
                {cmd.hint}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      {mentionSuggestions.length > 0 && (
        <View style={[styles.suggestionBar, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
          {mentionSuggestions.map((m) => (
            <TouchableOpacity
              key={m.id}
              style={[styles.suggestionChip, { borderColor: theme.border, backgroundColor: theme.bg }]}
              onPress={() => applyMention(m.username ?? '')}
              activeOpacity={0.8}
            >
              <Text style={[styles.suggestionCmd, { color: accent.hex }]}>@{m.username}</Text>
              <Text style={[styles.suggestionHint, { color: theme.muted }]} numberOfLines={1}>
                {m.name}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Quick AI Bots Strip (Cheka, Rafiki, Recap, Mtafsiri via gpt-4o-mini) */}
      {/* ------------------------------------------------------------------ */}
      {room && token && !editingMessage && !isRecording && (
        <View
          style={[
            styles.aiQuickBar,
            { backgroundColor: theme.card, borderTopColor: theme.border },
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
                      backgroundColor: theme.surface,
                      borderColor: isRoomEnabled ? bot.color : theme.border,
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
                  <Text style={[styles.aiChipText, { color: theme.text }]}>
                    {bot.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Composer (matches web components/composer/Composer.tsx)             */}
      {/* ------------------------------------------------------------------ */}
      <View style={[styles.composerWrap, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
        {isRecording ? (
          <View style={[styles.recordingBar, { backgroundColor: theme.bg, borderColor: 'rgba(239,68,68,0.45)' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
              <Animated.View style={[styles.recordingDot, { opacity: recordingPulse }]} />
              <Text style={[styles.recordingTimer, { color: theme.text }]}>
                {formatRecordingClock(recordingSecs)} / 2:00
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TouchableOpacity
                onPress={handleCancelRecording}
                style={[styles.recCancelBtn, { borderColor: theme.border }]}
                activeOpacity={0.75}
              >
                <Text style={[styles.recCancelText, { color: theme.muted }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleStopRecording}
                style={styles.recSendBtn}
                activeOpacity={0.8}
              >
                <Square color="#ffffff" size={12} fill="#ffffff" />
                <Text style={styles.recSendText}>Send</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.composerRow}>
            {/* Left Circular + Tray Toggle */}
            <TouchableOpacity
              onPress={() => {
                Keyboard.dismiss();
                setShowSendOptions(false);
                setShowSoundDrops(false);
                setComposerPanel((prev) => (prev === 'tray' ? 'none' : 'tray'));
              }}
              activeOpacity={0.8}
              style={[
                styles.composerCircleBtn,
                composerPanel === 'tray'
                  ? { backgroundColor: roomAccentHex, borderColor: roomAccentHex }
                  : { backgroundColor: theme.bg, borderColor: theme.border },
              ]}
            >
              <View style={{ transform: [{ rotate: composerPanel === 'tray' ? '45deg' : '0deg' }] }}>
                <Plus color={composerPanel === 'tray' ? '#ffffff' : theme.text} size={20} />
              </View>
            </TouchableOpacity>

            {/* Center Pill: [Emoji/Keyboard | Input | (AI Polish) | Paperclip] */}
            <View style={[styles.composerPill, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <TouchableOpacity
                onPress={() => {
                  Keyboard.dismiss();
                  setShowSendOptions(false);
                  setComposerPanel((prev) => (prev === 'emoji' ? 'none' : 'emoji'));
                }}
                hitSlop={6}
                style={styles.pillIconBtn}
              >
                {composerPanel === 'emoji' ? (
                  <KeyboardIcon color={roomAccentHex} size={20} />
                ) : (
                  <Smile color={theme.muted} size={20} />
                )}
              </TouchableOpacity>

              <TextInput
                style={[styles.pillInput, { color: theme.text }]}
                value={inputText}
                onChangeText={handleInputChange}
                onFocus={() => {
                  setShowSendOptions(false);
                  if (composerPanel !== 'none') setComposerPanel('none');
                }}
                placeholder={
                  editingMessage
                    ? 'Edit message...'
                    : isSpoilerMode
                      ? 'Write a hidden spoiler...'
                      : 'Message...'
                }
                placeholderTextColor={theme.muted}
                multiline
                maxLength={2000}
              />

              {inputText.trim().length > 0 && !editingMessage && (
                <TouchableOpacity
                  onPress={handlePolishDraft}
                  disabled={isPolishing}
                  hitSlop={6}
                  style={styles.pillIconBtn}
                >
                  {isPolishing ? (
                    <ActivityIndicator size="small" color={roomAccentHex} />
                  ) : (
                    <Sparkles color={roomAccentHex} size={18} />
                  )}
                </TouchableOpacity>
              )}

              <TouchableOpacity
                onPress={() => {
                  Keyboard.dismiss();
                  setShowSendOptions(false);
                  setShowAttachSheet(true);
                }}
                hitSlop={6}
                style={styles.pillIconBtn}
              >
                <Paperclip color={theme.muted} size={19} />
              </TouchableOpacity>
            </View>

            {/* Right Circular Action: Mic <-> Send (+ Silent/Urgent options on long-press) */}
            <View style={{ position: 'relative' }}>
              {inputText.trim().length > 0 && !editingMessage && showSendOptions && (
                <View style={[styles.sendOptionsMenu, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  <TouchableOpacity
                    style={styles.sendOptionRow}
                    onPress={() => handleSend('SILENT')}
                    activeOpacity={0.75}
                  >
                    <VolumeX color={theme.muted} size={16} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.sendOptionTitle, { color: theme.text }]}>Send silently</Text>
                      <Text style={[styles.sendOptionSub, { color: theme.muted }]}>Deliver without sound</Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.sendOptionRow, { borderTopWidth: 1, borderTopColor: theme.border }]}
                    onPress={() => handleSend('URGENT')}
                    activeOpacity={0.75}
                  >
                    <Siren color="#E11D48" size={16} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.sendOptionTitle, { color: theme.text }]}>Urgent ping</Text>
                      <Text style={[styles.sendOptionSub, { color: theme.muted }]}>Bypass Quiet Hours</Text>
                    </View>
                  </TouchableOpacity>
                </View>
              )}

              {inputText.trim().length === 0 ? (
                <TouchableOpacity
                  onPress={handleStartRecording}
                  activeOpacity={0.8}
                  style={[styles.composerCircleBtn, { backgroundColor: theme.bg, borderColor: theme.border }]}
                >
                  <Mic color={theme.text} size={19} />
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  onPress={() => handleSend()}
                  onLongPress={() => {
                    if (!editingMessage) setShowSendOptions((v) => !v);
                  }}
                  activeOpacity={0.85}
                  style={[styles.composerCircleBtn, { backgroundColor: roomAccentHex, borderColor: roomAccentHex }]}
                >
                  <Send color="#ffffff" size={18} />
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {/* Inline Docked + Composer Tray (matches web ComposerTray.tsx) */}
        {!isRecording && composerPanel === 'tray' && (
          <View style={[styles.dockedPanel, { borderTopColor: theme.border }]}>
            {showSoundDrops ? (
              <View>
                <View style={styles.dockedSoundHeader}>
                  <TouchableOpacity
                    style={[styles.dockedBackBtn, { backgroundColor: theme.bg, borderColor: theme.border }]}
                    onPress={() => setShowSoundDrops(false)}
                    activeOpacity={0.8}
                  >
                    <ArrowLeft color={theme.text} size={14} />
                    <Text style={[styles.dockedBackText, { color: theme.text }]}>Back</Text>
                  </TouchableOpacity>
                  <Text style={[styles.dockedSoundHint, { color: theme.muted }]}>Drop a live sound cue</Text>
                </View>
                <View style={styles.soundGrid}>
                  {SOUNDBOARD_EFFECTS.map((fx) => (
                    <TouchableOpacity
                      key={fx.id}
                      style={[styles.soundTile, { borderColor: theme.border, backgroundColor: theme.bg }]}
                      onPress={() => {
                        handleSendSoundEffect(fx.id, fx.label);
                        setShowSoundDrops(false);
                        setComposerPanel('none');
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.soundLabel, { color: theme.text }]} numberOfLines={1}>{fx.label}</Text>
                      <Text style={[styles.soundHint, { color: theme.muted }]} numberOfLines={1}>{fx.hint}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ) : (
              <View style={styles.trayGrid}>
                <TouchableOpacity
                  style={styles.trayTile}
                  onPress={() => { setComposerPanel('none'); void handlePickFromLibrary('image'); }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.trayIcon, { backgroundColor: '#0EA5E922' }]}>
                    <ImageIcon color="#0EA5E9" size={20} />
                  </View>
                  <Text style={[styles.trayLabel, { color: theme.text }]}>Photo</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.trayTile}
                  onPress={() => { setComposerPanel('none'); void handlePickFromLibrary('video'); }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.trayIcon, { backgroundColor: '#F43F5E22' }]}>
                    <Film color="#F43F5E" size={20} />
                  </View>
                  <Text style={[styles.trayLabel, { color: theme.text }]}>Video</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.trayTile}
                  onPress={() => { setComposerPanel('none'); void handlePickDocument(); }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.trayIcon, { backgroundColor: '#6366F122' }]}>
                    <FileText color="#6366F1" size={20} />
                  </View>
                  <Text style={[styles.trayLabel, { color: theme.text }]}>File</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.trayTile}
                  onPress={() => { setComposerPanel('none'); setFunInitialTab('trivia'); setShowFunSheet(true); }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.trayIcon, { backgroundColor: '#EC489922' }]}>
                    <Gamepad2 color="#EC4899" size={20} />
                  </View>
                  <Text style={[styles.trayLabel, { color: theme.text }]}>Games</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.trayTile}
                  onPress={() => { setIsViewOnceMode((v) => !v); setComposerPanel('none'); }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.trayIcon, { backgroundColor: isViewOnceMode ? '#7C3AED' : '#7C3AED22' }]}>
                    {isViewOnceMode ? <Eye color="#ffffff" size={20} /> : <EyeOff color="#7C3AED" size={20} />}
                  </View>
                  <Text style={[styles.trayLabel, { color: theme.text }]}>View-once</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.trayTile}
                  onPress={() => {
                    const order: Array<0 | 60 | 600 | 3600> = [0, 60, 600, 3600];
                    setGhostSeconds(order[(order.indexOf(ghostSeconds) + 1) % order.length]);
                    setComposerPanel('none');
                  }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.trayIcon, { backgroundColor: ghostSeconds > 0 ? '#D97706' : '#D9770622' }]}>
                    <Clock color={ghostSeconds > 0 ? '#ffffff' : '#D97706'} size={20} />
                  </View>
                  <Text style={[styles.trayLabel, { color: theme.text }]}>
                    {ghostSeconds === 0 ? 'Timer' : ghostSeconds === 60 ? '1m' : ghostSeconds === 600 ? '10m' : '1h'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.trayTile}
                  onPress={() => { setComposerPanel('none'); setShowScheduled(true); }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.trayIcon, { backgroundColor: '#F9731622' }]}>
                    <CalendarClock color="#F97316" size={20} />
                  </View>
                  <Text style={[styles.trayLabel, { color: theme.text }]}>Schedule</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.trayTile}
                  onPress={() => setShowSoundDrops(true)}
                  activeOpacity={0.8}
                >
                  <View style={[styles.trayIcon, { backgroundColor: '#10B98122' }]}>
                    <Volume2 color="#10B981" size={20} />
                  </View>
                  <Text style={[styles.trayLabel, { color: theme.text }]}>Sound</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.trayTile}
                  onPress={() => { setIsSpoilerMode((v) => !v); setComposerPanel('none'); }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.trayIcon, { backgroundColor: isSpoilerMode ? '#4F46E5' : '#64748B22' }]}>
                    {isSpoilerMode ? <EyeOff color="#ffffff" size={20} /> : <Eye color="#64748B" size={20} />}
                  </View>
                  <Text style={[styles.trayLabel, { color: theme.text }]}>
                    {isSpoilerMode ? 'Spoiler ON' : 'Spoiler'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.trayTile}
                  onPress={() => { setComposerPanel('none'); setShowPollModal(true); }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.trayIcon, { backgroundColor: '#0D948822' }]}>
                    <BarChart3 color="#0D9488" size={20} />
                  </View>
                  <Text style={[styles.trayLabel, { color: theme.text }]}>Poll</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.trayTile}
                  onPress={() => { setComposerPanel('none'); setShowResourceVault(true); }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.trayIcon, { backgroundColor: '#F59E0B22' }]}>
                    <FolderOpen color="#F59E0B" size={20} />
                  </View>
                  <Text style={[styles.trayLabel, { color: theme.text }]}>Vault</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.trayTile}
                  onPress={() => { setComposerPanel('none'); setFunInitialTab('duel'); setShowFunSheet(true); }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.trayIcon, { backgroundColor: '#EC489922' }]}>
                    <Swords color="#EC4899" size={20} />
                  </View>
                  <Text style={[styles.trayLabel, { color: theme.text }]}>Duel</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        {/* Inline Docked Emoji / GIF Panel (matches web EmojiPanel.tsx) */}
        {!isRecording && composerPanel === 'emoji' && (
          <View style={[styles.dockedPanel, { borderTopColor: theme.border }]}>
            <View style={styles.emojiPanelBar}>
              <View style={styles.emojiTabGroup}>
                <View style={[styles.emojiTabPill, { backgroundColor: roomAccentHex }]}>
                  <Text style={styles.emojiTabTextActive}>Emoji</Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    setComposerPanel('none');
                    setShowGifPicker(true);
                  }}
                  style={[styles.emojiTabPill, { backgroundColor: theme.bg, borderColor: theme.border, borderWidth: 1 }]}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.emojiTabText, { color: theme.text }]}>GIFs</Text>
                </TouchableOpacity>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <TouchableOpacity
                  onPress={() => setInputText((prev) => Array.from(prev).slice(0, -1).join(''))}
                  hitSlop={6}
                  style={styles.pillIconBtn}
                >
                  <Delete color={theme.muted} size={18} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setComposerPanel('none')}
                  hitSlop={6}
                  style={styles.pillIconBtn}
                >
                  <XIcon color={theme.muted} size={18} />
                </TouchableOpacity>
              </View>
            </View>
            <FlatList
              data={EMOJI_GRID}
              numColumns={8}
              keyExtractor={(e) => e}
              renderItem={({ item: emoji }) => (
                <TouchableOpacity
                  style={styles.emojiCell}
                  onPress={() => setInputText((t) => t + emoji)}
                >
                  <Text style={styles.emojiCellText}>{emoji}</Text>
                </TouchableOpacity>
              )}
              scrollEnabled={false}
            />
          </View>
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
        <View style={[styles.kebabPanel, { paddingBottom: insets.bottom + 8, backgroundColor: theme.card, maxHeight: '82%' }]}>
          <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
          {/* Chat theme */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setShowRoomThemeModal(true); setShowKebabMenu(false); }}
          >
            <Palette color={roomAccentHex} size={18} />
            <Text style={[styles.kebabLabel, { color: theme.text, flex: 1 }]}>Chat theme</Text>
            {(room?.sharedTheme || room?.sharedAccentColor || room?.sharedWallpaper) ? (
              <Text style={{ color: roomAccentHex, fontSize: 11, fontWeight: '700' }}>Shared</Text>
            ) : null}
          </TouchableOpacity>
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
          {/* Room members (groups only) / Chat settings (DMs) */}
          {!isDirect && room?.type === RoomType.GROUP ? (
            <TouchableOpacity
              style={styles.kebabRow}
              onPress={() => { setShowRoomInfoModal(true); setShowKebabMenu(false); }}
            >
              <Users color={theme.muted} size={18} />
              <Text style={[styles.kebabLabel, { color: theme.text }]}>Room members</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.kebabRow}
              onPress={() => { setShowRoomInfoModal(true); setShowKebabMenu(false); }}
            >
              <Info color={theme.muted} size={18} />
              <Text style={[styles.kebabLabel, { color: theme.text }]}>Chat info & look</Text>
            </TouchableOpacity>
          )}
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
              <Text style={[styles.kebabLabel, { color: theme.text }]}>
                Tip {room.directParticipant.name.split(' ')[0]}
              </Text>
            </TouchableOpacity>
          )}
          {/* Starred messages */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setShowStarred(true); setShowKebabMenu(false); }}
          >
            <Star color={theme.muted} size={18} />
            <Text style={[styles.kebabLabel, { color: theme.text }]}>Starred Messages</Text>
          </TouchableOpacity>
          {/* Games & fun */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setShowFunSheet(true); setShowKebabMenu(false); }}
          >
            <Gamepad2 color={theme.muted} size={18} />
            <Text style={[styles.kebabLabel, { color: theme.text }]}>Games & fun</Text>
          </TouchableOpacity>
          {/* AI assistants */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setShowBotSheet(true); setShowKebabMenu(false); }}
          >
            <Bot color={theme.muted} size={18} />
            <Text style={[styles.kebabLabel, { color: theme.text }]}>AI assistants</Text>
          </TouchableOpacity>
          {/* Mute toggle */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={async () => {
              const next = !isMuted;
              setIsMuted(next);
              setShowKebabMenu(false);
              try {
                await patchRoomPrefs({ isMuted: next });
              } catch {
                setIsMuted(!next);
              }
            }}
          >
            {isMuted ? <Bell color={theme.muted} size={18} /> : <BellOff color={theme.muted} size={18} />}
            <Text style={[styles.kebabLabel, { color: theme.text }]}>{isMuted ? 'Unmute' : 'Mute notifications'}</Text>
          </TouchableOpacity>
          {/* Scheduled messages */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setShowScheduled(true); setShowKebabMenu(false); }}
          >
            <CalendarClock color={theme.muted} size={18} />
            <Text style={[styles.kebabLabel, { color: theme.text }]}>Scheduled messages</Text>
          </TouchableOpacity>
          {/* Notifications */}
          <TouchableOpacity
            style={styles.kebabRow}
            onPress={() => { setShowKebabMenu(false); router.push('/settings' as never); }}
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
          </ScrollView>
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
      {/* Reaction picker + expandable message actions bottom sheet */}
      {/* ================================================================== */}
      <Modal
        visible={reactionPickerMessageId !== null}
        transparent
        animationType="slide"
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
                backgroundColor: theme.card,
                paddingBottom: Math.max(insets.bottom + 12, 20),
              },
            ]}
          >
            <View style={styles.sheetDragHandle} />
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
              {/* View full screen — media only */}
              {!reactionTargetMessage.isDeleted &&
                !isEncryptedMessage(reactionTargetMessage) &&
                (reactionTargetMessage.type === MessageType.IMAGE ||
                  reactionTargetMessage.type === MessageType.VIDEO ||
                  reactionTargetMessage.type === MessageType.GIF) && (
                  <TouchableOpacity
                    style={styles.msgActionBtn}
                    onPress={() => {
                      const targetId = reactionTargetMessage.id;
                      setReactionPickerMessageId(null);
                      openMedia(targetId);
                    }}
                  >
                    <Maximize2 color={roomAccentHex} size={18} />
                    <Text style={[styles.msgActionLabel, { color: theme.text }]}>View</Text>
                  </TouchableOpacity>
                )}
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
              {/* Share / Copy */}
              {!reactionTargetMessage.isDeleted &&
                !decryptMessageContent(
                  reactionTargetMessage,
                  normalizedRoomId,
                  room?.directParticipant?.e2eePublicKey
                ).isLocked && (
                <TouchableOpacity
                  style={styles.msgActionBtn}
                  onPress={() => {
                    const decTarget = decryptMessageContent(
                      reactionTargetMessage,
                      normalizedRoomId,
                      room?.directParticipant?.e2eePublicKey
                    );
                    const effectiveTarget = decTarget.isEncrypted
                      ? { ...reactionTargetMessage, content: decTarget.text, e2eeEncrypted: false, e2eeError: undefined }
                      : reactionTargetMessage;
                    const mediaSrc =
                      effectiveTarget.meta?.file?.url ||
                      effectiveTarget.meta?.gif?.url ||
                      (effectiveTarget.type !== MessageType.TEXT
                        ? effectiveTarget.content
                        : '');
                    const sharePayload = mediaSrc || formatSafeMessagePreview(effectiveTarget).text;
                    Share.share({ message: sharePayload });
                    setReactionPickerMessageId(null);
                  }}
                >
                  {reactionTargetMessage.type === MessageType.TEXT ? (
                    <Copy color={theme.muted} size={18} />
                  ) : (
                    <Share2 color={theme.muted} size={18} />
                  )}
                  <Text style={[styles.msgActionLabel, { color: theme.muted }]}>
                    {reactionTargetMessage.type === MessageType.TEXT ? 'Copy' : 'Share'}
                  </Text>
                </TouchableOpacity>
              )}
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
              {/* Pin / Unpin */}
              <TouchableOpacity
                style={styles.msgActionBtn}
                onPress={() => {
                  send({ type: 'MESSAGE_PIN', messageId: reactionTargetMessage.id });
                  setReactionPickerMessageId(null);
                }}
              >
                <Pin color={reactionTargetMessage.isPinned ? '#F59E0B' : theme.muted} size={18} />
                <Text style={[styles.msgActionLabel, { color: reactionTargetMessage.isPinned ? '#F59E0B' : theme.muted }]}>
                  {reactionTargetMessage.isPinned ? 'Unpin' : 'Pin'}
                </Text>
              </TouchableOpacity>
              {/* View sender profile */}
              {reactionTargetMessage.senderId !== user?.id && !reactionTargetMessage.isBot && Boolean(reactionTargetMessage.senderId) && (
                <TouchableOpacity
                  style={styles.msgActionBtn}
                  onPress={() => {
                    const senderId = reactionTargetMessage.senderId;
                    setReactionPickerMessageId(null);
                    setChatProfileTarget({ roomId: id, userId: senderId });
                  }}
                >
                  <UserRound color={theme.muted} size={18} />
                  <Text style={[styles.msgActionLabel, { color: theme.muted }]}>Profile</Text>
                </TouchableOpacity>
              )}
              {/* Edit — own non-deleted, non-encrypted only */}
              {reactionTargetMessage.senderId === user?.id && !reactionTargetMessage.isDeleted && !isEncryptedMessage(reactionTargetMessage) && (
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
                    {formatSafeMessagePreview(m).text}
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
                      `${getApiBase()}/api/rooms/${encodeURIComponent(String(forwardingMessage.roomId).toUpperCase())}/messages/${encodeURIComponent(forwardingMessage.id)}/forward`,
                      {
                        method: 'POST',
                        headers: {
                          Authorization: `Bearer ${token ?? ''}`,
                          'Content-Type': 'application/json',
                        },
                        body: JSON.stringify({ targetRoomId: String(r.id).toUpperCase() }),
                      }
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
          onUpdateRoom={(patch) => {
            patchCachedRoomMeta(room.id, patch);
            setRoom((prev) => (prev ? { ...prev, ...patch } : prev));
          }}
          token={token}
        />
      )}

      {/* ================================================================== */}
      {/* RoomThemeModal — focused per-chat / shared theme sheet (matches web) */}
      {/* ================================================================== */}
      {room && (
        <RoomThemeModal
          visible={showRoomThemeModal}
          room={room}
          onClose={() => setShowRoomThemeModal(false)}
          onUpdateRoom={(patch) => {
            patchCachedRoomMeta(room.id, patch);
            setRoom((prev) => (prev ? { ...prev, ...patch } : prev));
          }}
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
          onRoomUpdated={(patch) => setRoom((prev) => (prev ? { ...prev, ...patch } : prev))}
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

      {/* ================================================================== */}
      {/* GIF picker */}
      {/* ================================================================== */}
      <GifPicker
        visible={showGifPicker}
        onSelectGif={handleSelectGif}
        onClose={() => setShowGifPicker(false)}
      />

      {/* ================================================================== */}
      {/* Games & fun */}
      {/* ================================================================== */}
      <FunActivitySheet
        visible={showFunSheet}
        initialTab={funInitialTab}
        onSend={handleSendFun}
        onClose={() => setShowFunSheet(false)}
      />

      {/* ================================================================== */}
      {/* Bot control */}
      {/* ================================================================== */}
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

      <TipModal
        visible={tipTarget !== null}
        target={tipTarget}
        token={token}
        roomId={room?.id}
        onClose={() => setTipTarget(null)}
      />

      {/* ================================================================== */}
      {/* Full-screen media viewer */}
      {/* ================================================================== */}
      {lightboxIndex !== null && mediaItems.length > 0 ? (
        <ImageLightbox
          visible
          src={mediaItems[Math.min(lightboxIndex, mediaItems.length - 1)]?.src ?? ''}
          items={mediaItems}
          initialIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      ) : null}

      {/* ================================================================== */}
      {/* Attachments tray (parity with web ComposerTray)                     */}
      {/* ================================================================== */}
      <Modal
        visible={showAttachSheet}
        transparent
        animationType="slide"
        onRequestClose={() => setShowAttachSheet(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowAttachSheet(false)}
        />
        <View style={[styles.attachPanel, { paddingBottom: insets.bottom + 12, backgroundColor: theme.card }]}>
          <View style={styles.attachHeader}>
            <Text style={[styles.attachTitle, { color: theme.text }]}>Attach</Text>
            {isUploading && <ActivityIndicator color={accent.hex} size="small" />}
            <TouchableOpacity onPress={() => setShowAttachSheet(false)} hitSlop={8}>
              <XIcon color={theme.muted} size={20} />
            </TouchableOpacity>
          </View>

          <View style={styles.attachGrid}>
            <TouchableOpacity
              style={styles.attachTile}
              onPress={() => handlePickFromLibrary('image')}
              activeOpacity={0.8}
            >
              <View style={[styles.attachIcon, { backgroundColor: '#0EA5E926' }]}>
                <ImageIcon color="#0EA5E9" size={22} />
              </View>
              <Text style={[styles.attachLabel, { color: theme.text }]}>Photo</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.attachTile}
              onPress={() => handlePickFromLibrary('video')}
              activeOpacity={0.8}
            >
              <View style={[styles.attachIcon, { backgroundColor: '#F43F5E26' }]}>
                <Film color="#F43F5E" size={22} />
              </View>
              <Text style={[styles.attachLabel, { color: theme.text }]}>Video</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.attachTile}
              onPress={handlePickDocument}
              activeOpacity={0.8}
            >
              <View style={[styles.attachIcon, { backgroundColor: '#6366F126' }]}>
                <FileText color="#6366F1" size={22} />
              </View>
              <Text style={[styles.attachLabel, { color: theme.text }]}>File</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.attachTile}
              onPress={() => {
                setIsViewOnceMode((v) => !v);
                setShowAttachSheet(false);
              }}
              activeOpacity={0.8}
            >
              <View style={[styles.attachIcon, { backgroundColor: isViewOnceMode ? '#7C3AED' : '#7C3AED26' }]}>
                {isViewOnceMode ? <Eye color="#ffffff" size={22} /> : <EyeOff color="#7C3AED" size={22} />}
              </View>
              <Text style={[styles.attachLabel, { color: theme.text }]}>
                View-once{isViewOnceMode ? ' ON' : ''}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.attachTile}
              onPress={() => {
                const order: Array<0 | 60 | 600 | 3600> = [0, 60, 600, 3600];
                const idx = order.indexOf(ghostSeconds);
                setGhostSeconds(order[(idx + 1) % order.length]);
                setShowAttachSheet(false);
              }}
              activeOpacity={0.8}
            >
              <View style={[styles.attachIcon, { backgroundColor: ghostSeconds > 0 ? '#D97706' : '#D9770626' }]}>
                <Clock color={ghostSeconds > 0 ? '#ffffff' : '#D97706'} size={22} />
              </View>
              <Text style={[styles.attachLabel, { color: theme.text }]}>
                {ghostSeconds === 0 ? 'Timer' : ghostSeconds === 60 ? 'Timer · 1m' : ghostSeconds === 600 ? 'Timer · 10m' : 'Timer · 1h'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.attachTile}
              onPress={() => {
                setIsSpoilerMode((v) => !v);
                setShowAttachSheet(false);
              }}
              activeOpacity={0.8}
            >
              <View style={[styles.attachIcon, { backgroundColor: isSpoilerMode ? '#4F46E5' : '#4F46E526' }]}>
                {isSpoilerMode ? <EyeOff color="#ffffff" size={22} /> : <Eye color="#4F46E5" size={22} />}
              </View>
              <Text style={[styles.attachLabel, { color: theme.text }]}>
                {isSpoilerMode ? 'Spoiler ON' : 'Spoiler'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.attachTile}
              onPress={() => {
                setShowAttachSheet(false);
                setShowScheduled(true);
              }}
              activeOpacity={0.8}
            >
              <View style={[styles.attachIcon, { backgroundColor: '#F9731626' }]}>
                <CalendarClock color="#F97316" size={22} />
              </View>
              <Text style={[styles.attachLabel, { color: theme.text }]}>Schedule</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.attachTile}
              onPress={() => {
                setShowAttachSheet(false);
                setShowPollModal(true);
              }}
              activeOpacity={0.8}
            >
              <View style={[styles.attachIcon, { backgroundColor: '#0D948826' }]}>
                <BarChart3 color="#0D9488" size={22} />
              </View>
              <Text style={[styles.attachLabel, { color: theme.text }]}>Poll</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.attachTile}
              onPress={() => {
                setShowAttachSheet(false);
                setShowResourceVault(true);
              }}
              activeOpacity={0.8}
            >
              <View style={[styles.attachIcon, { backgroundColor: '#F59E0B26' }]}>
                <FolderOpen color="#F59E0B" size={22} />
              </View>
              <Text style={[styles.attachLabel, { color: theme.text }]}>Vault</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.attachTile}
              onPress={() => {
                setShowAttachSheet(false);
                setFunInitialTab('duel');
                setShowFunSheet(true);
              }}
              activeOpacity={0.8}
            >
              <View style={[styles.attachIcon, { backgroundColor: '#EC489926' }]}>
                <Swords color="#EC4899" size={22} />
              </View>
              <Text style={[styles.attachLabel, { color: theme.text }]}>Duel</Text>
            </TouchableOpacity>
          </View>

          <Text style={[styles.soundTitle, { color: theme.muted }]}>SOUNDBOARD — tap to drop a live sound cue</Text>
          <View style={styles.soundGrid}>
            {SOUNDBOARD_EFFECTS.map((fx) => (
              <TouchableOpacity
                key={fx.id}
                style={[styles.soundTile, { borderColor: theme.border, backgroundColor: theme.bg }]}
                onPress={() => handleSendSoundEffect(fx.id, fx.label)}
                activeOpacity={0.8}
              >
                <Text style={[styles.soundLabel, { color: theme.text }]} numberOfLines={1}>{fx.label}</Text>
                <Text style={[styles.soundHint, { color: theme.muted }]} numberOfLines={1}>{fx.hint}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </Modal>

      {/* ================================================================== */}
      {/* Scheduled messages */}
      {/* ================================================================== */}
      <ScheduledMessageModal
        visible={showScheduled}
        roomId={id}
        roomName={isDirect ? room?.directParticipant?.name ?? room?.name ?? 'Chat' : room?.name ?? 'Chat'}
        isDirect={isDirect}
        recipient={
          isDirect && room?.directParticipant
            ? { id: room.directParticipant.id, name: room.directParticipant.name }
            : undefined
        }
        content={inputText.trim()}
        replyTo={replyingTo?.id}
        expiresInSec={ghostSeconds > 0 ? ghostSeconds : undefined}
        isSpoiler={isSpoilerMode}
        token={token}
        onClose={() => setShowScheduled(false)}
        onScheduled={() => {
          setShowScheduled(false);
          setInputText('');
          setReplyingTo(null);
          setIsSpoilerMode(false);
          Alert.alert('Scheduled', 'Your message will be sent at the chosen time.');
        }}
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
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
    marginBottom: 6,
    borderLeftWidth: 3,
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
  momentReplyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    padding: 8,
    marginBottom: 8,
  },
  momentReplyThumb: {
    width: 38,
    height: 38,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  momentReplyAuthor: {
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 2,
  },
  momentReplySnippet: {
    fontSize: 12,
    lineHeight: 16,
  },
  // ---- Bubble ----
  bubble: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  ownBubbleRadius: {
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
  widgetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  widgetHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  widgetTitle: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
    marginBottom: 6,
  },
  widgetMeta: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  widgetOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 6,
  },
  widgetOptionText: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  widgetProgressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(148,163,184,0.3)',
    overflow: 'hidden',
    marginTop: 6,
    marginBottom: 6,
  },
  widgetProgressFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: '#10B981',
  },
  widgetChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  widgetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  widgetChipText: {
    fontSize: 11,
    fontWeight: '600',
    maxWidth: 120,
  },
  widgetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: 8,
    flex: 1,
  },
  widgetBtnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  widgetBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  duelGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 2,
    marginBottom: 4,
  },
  duelCell: {
    width: '31%',
    aspectRatio: 1,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  duelCellText: {
    fontSize: 18,
    fontWeight: '800',
  },
  timerClock: {
    fontSize: 24,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.5,
    marginTop: 2,
  },
  soundIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(148,163,184,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaCaption: {
    fontSize: 12,
    marginTop: 4,
  },
  videoThumbWrapper: {
    alignSelf: 'flex-start',
  },
  videoThumb: {
    width: 200,
    height: 150,
    borderRadius: 8,
    backgroundColor: 'rgba(15,23,42,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickerImage: {
    width: 140,
    height: 140,
  },
  systemMessage: {
    fontSize: 12,
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 4,
    paddingHorizontal: 12,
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
  // ---- Composer (web-matched) ----
  composerWrap: {
    borderTopWidth: 1,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 8,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  composerCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerPill: {
    flex: 1,
    minHeight: 42,
    borderRadius: 24,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  pillIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillInput: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    maxHeight: 112,
    paddingHorizontal: 6,
    paddingVertical: 6,
  },
  sendOptionsMenu: {
    position: 'absolute',
    right: 0,
    bottom: 48,
    width: 210,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    zIndex: 40,
  },
  sendOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  sendOptionTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  sendOptionSub: {
    fontSize: 10,
  },
  // ---- Recording bar ----
  recordingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  recordingDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#EF4444',
    marginRight: 10,
  },
  recordingTimer: {
    fontSize: 14,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  recCancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
  },
  recCancelText: {
    fontSize: 12,
    fontWeight: '600',
  },
  recSendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EF4444',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  recSendText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  // ---- Docked tray & emoji panel ----
  dockedPanel: {
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  dockedSoundHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  dockedBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  dockedBackText: {
    fontSize: 12,
    fontWeight: '600',
  },
  dockedSoundHint: {
    fontSize: 12,
    fontWeight: '600',
  },
  trayGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  trayTile: {
    width: '25%',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 8,
  },
  trayIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trayLabel: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  emojiPanelBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginBottom: 6,
  },
  emojiTabGroup: {
    flexDirection: 'row',
    gap: 8,
  },
  emojiTabPill: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 999,
  },
  emojiTabText: {
    fontSize: 12,
    fontWeight: '700',
  },
  emojiTabTextActive: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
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
  // ---- Reaction picker bottom sheet ----
  reactionPickerContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 10,
    elevation: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
  },
  sheetDragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(148, 163, 184, 0.45)',
    alignSelf: 'center',
    marginBottom: 12,
  },
  quickReactionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 14,
  },
  quickReactionBtn: {
    padding: 6,
  },
  quickReactionEmoji: {
    fontSize: 28,
  },
  msgActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    flexWrap: 'wrap',
    gap: 4,
    borderTopWidth: 1,
    paddingTop: 12,
  },
  msgActionBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '23.5%',
    minHeight: 56,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 12,
  },
  msgActionLabel: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: 4,
    textAlign: 'center',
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
  // ---- E2EE placeholder ----
  e2eeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 2,
  },
  e2eeText: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  // ---- Mode chips ----
  modeChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  modeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  modeChipText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  // ---- Suggestion bars ----
  suggestionBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  suggestionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
    maxWidth: '100%',
  },
  suggestionCmd: {
    fontSize: 12,
    fontWeight: '700',
  },
  suggestionHint: {
    fontSize: 11,
    flexShrink: 1,
  },
  // ---- Attachments tray ----
  attachPanel: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 8,
    paddingHorizontal: 16,
  },
  attachHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  attachTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
  },
  attachGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  attachTile: {
    width: '20%',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
  },
  attachIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachLabel: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  soundTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginTop: 12,
    marginBottom: 8,
  },
  soundGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  soundTile: {
    width: '48%',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  soundLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  soundHint: {
    fontSize: 11,
    marginTop: 2,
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
});
