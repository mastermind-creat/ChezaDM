import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, ReactNode } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  BarChart3,
  Bell,
  BellOff,
  BookmarkPlus,
  Bot,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Film,
  Flame,
  FolderOpen,
  Forward,
  Gamepad2,
  Heart,
  Image as ImageIcon,
  Info,
  KeyRound,
  Loader2,
  Lock,
  Maximize2,
  Mic,
  MessageCircle,
  MoreVertical,
  Paperclip,
  Pause,
  Pencil,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Pin,
  PinOff,
  Play,
  Plus,
  Radio,
  Receipt,
  Reply,
  RotateCcw,
  Search,
  Send,
  Siren,
  Share2,
  ShieldCheck,
  Smile,
  Sparkles,
  Square,
  Star,
  Swords,
  Timer,
  Trash2,
  Trophy,
  Upload,
  UserCheck,
  UserRound,
  Users,
  Video,
  Volume2,
  VolumeX,
  Wand2,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../context/NotificationContext';
import {
  MessageType,
  Message,
  MessageStatus,
  BotType,
  GifData,
  PollData,
  TriviaData,
  SplitData,
  IcebreakerData,
  SoundboardData,
  DuelData,
  TimerData,
  CallData,
  RoomType,
} from '../types';
import { THEMES, BOTS, getChatBgStyle, resolveAccentHex } from '../constants';
import { SOUNDBOARD_EFFECTS, playSoundEffect } from '../utils/soundEffects';
import { getDefaultAvatarUrl } from '../utils/avatar';
import { formatLastSeen } from '../utils/presence';
import { triggerHaptic } from '../utils/haptics';
import { sanitizeExternalUrl } from '../utils/safeUrl';
import { formatFingerprintShort } from '../utils/e2ee';
import {
  ALLOWED_CLIENT_MEDIA_MIMES,
  MAX_MEDIA_UPLOAD_BYTES,
  formatFileSize,
  normalizeMediaMime,
  uploadMediaFile,
  uploadViewOnceMediaFile,
} from '../utils/mediaUpload';
import { downloadMaybeEncryptedFile, useDecryptedMediaUrl } from '../hooks/useDecryptedMediaUrl';
import { MatrixBackground } from './MatrixBackground';
import { StarfieldBackground } from './StarfieldBackground';
import { AvatarWithRings } from './AvatarWithRings';
import { BotControl } from './BotControl';
import { NotificationCenter } from './NotificationCenter';
import { ResourceVaultModal } from './ResourceVaultModal';
import { PollModal } from './PollModal';
import { FunActivityModal, FunModalTab } from './FunActivityModal';
import { RoomInfoModal } from './RoomInfoModal';
import { ChatProfileModal } from './ChatProfileModal';
import { EmojiPickerPopover } from './EmojiPickerPopover';
import { GifPickerPopover } from './GifPickerPopover';
import { LinkPreviewCard } from './LinkPreviewCard';
import { ImageLightboxModal, LightboxMediaItem } from './ImageLightboxModal';
import { VoiceNoteBubble } from './VoiceNoteBubble';
import { ViewOnceMediaBubble } from './ViewOnceMediaBubble';
import { ScheduledMessageModal } from './ScheduledMessageModal';
import { BotIcon, REACTION_ITEMS, ReactionIcon } from './Icons';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import { useBackHandler } from '../utils/backNavigation';

const DecryptedImageBubble: React.FC<{
  mediaUrl: string;
  alt: string;
  e2eeKey?: string;
  e2eeIv?: string;
  mimeType?: string;
  authToken?: string | null;
  onOpenViewer: () => void;
  onEditAi?: () => void;
}> = ({ mediaUrl, alt, e2eeKey, e2eeIv, mimeType, authToken, onOpenViewer, onEditAi }) => {
  const { resolvedUrl, isDecrypting, error } = useDecryptedMediaUrl({
    url: mediaUrl,
    e2eeKey,
    e2eeIv,
    mimeType,
    authToken,
  });

  if (error) {
    return (
      <div className="px-3 py-4 rounded-[13px] bg-black/20 flex items-center gap-2 text-xs opacity-80">
        <Lock className="w-4 h-4 shrink-0" />
        <span>Encrypted photo unavailable on this key</span>
      </div>
    );
  }

  return (
    <div className="relative group/image">
      <button
        type="button"
        onClick={onOpenViewer}
        aria-label="Open photo in full screen"
        className="block w-full rounded-[13px] overflow-hidden focus:outline-none focus:ring-2 focus:ring-white/60 bg-black/15"
      >
        {isDecrypting || !resolvedUrl ? (
          <div className="w-56 h-40 flex items-center justify-center bg-black/20">
            <Loader2 className="w-5 h-5 animate-spin opacity-75" />
          </div>
        ) : (
          <img
            src={resolvedUrl}
            referrerPolicy="no-referrer"
            className="block w-full max-w-[320px] sm:max-w-[360px] max-h-96 min-h-[110px] object-cover rounded-[13px] cursor-zoom-in"
            loading="lazy"
            alt={alt}
          />
        )}
      </button>
      {onEditAi && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onEditAi();
          }}
          aria-label="Edit image with AI"
          title="Edit image with AI"
          className="hidden sm:flex sm:opacity-0 sm:group-hover/image:opacity-100 focus:opacity-100 absolute top-2 right-2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/80 text-white backdrop-blur-sm items-center justify-center transition-opacity"
        >
          <Wand2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};

const DecryptedVideoBubble: React.FC<{
  videoUrl: string;
  e2eeKey?: string;
  e2eeIv?: string;
  mimeType?: string;
  authToken?: string | null;
  onOpenViewer: () => void;
}> = ({ videoUrl, e2eeKey, e2eeIv, mimeType, authToken, onOpenViewer }) => {
  const { resolvedUrl, isDecrypting, error } = useDecryptedMediaUrl({
    url: videoUrl,
    e2eeKey,
    e2eeIv,
    mimeType,
    authToken,
  });

  if (error) {
    return (
      <div className="px-3 py-4 rounded-[13px] bg-black/30 flex items-center gap-2 text-xs text-white/80">
        <Lock className="w-4 h-4 shrink-0" />
        <span>Encrypted video unavailable on this key</span>
      </div>
    );
  }

  return (
    <div className="relative group/video rounded-[13px] overflow-hidden bg-black">
      {isDecrypting || !resolvedUrl ? (
        <div className="w-60 h-40 flex items-center justify-center bg-black text-white/75">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : (
        <video
          src={resolvedUrl}
          controls
          playsInline
          preload="metadata"
          className="block w-full max-w-[320px] sm:max-w-[360px] max-h-96 rounded-[13px] bg-black"
        />
      )}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenViewer();
        }}
        aria-label="Play video in full screen"
        title="Full screen"
        className="absolute top-2 right-2 min-h-[32px] px-2.5 rounded-full bg-black/60 hover:bg-black/85 text-white backdrop-blur-sm text-[11px] font-semibold flex items-center gap-1 transition-colors"
      >
        <Maximize2 className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Full screen</span>
      </button>
    </div>
  );
};

const MAX_VOICE_SECONDS = 120;

// Header sizing rules (keep in sync with the classes used in the chat header markup).
const HEADER_ACTION_SIZE = 44; // min-w/min-h of an icon action
const HEADER_ACTION_GAP = 4; // gap-1 between icon actions
const HEADER_ACTION_SLOT = HEADER_ACTION_SIZE + HEADER_ACTION_GAP;
const HEADER_OUTER_GAP = 8; // gap-2 between the identity block and the action cluster
const HEADER_IDENTITY_GAP = 10; // gap-2.5 between avatar, name and the Live pill
const HEADER_IDENTITY_PADDING_X = 16; // px-2 inside the identity button
const HEADER_NAME_MIN_WIDTH = 96; // a name never shrinks below this; the rest truncates

type HeaderActionId = 'video' | 'call' | 'search' | 'files' | 'members' | 'assistant' | 'mute';

interface HeaderAction {
  id: HeaderActionId;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  active?: boolean;
  dot?: boolean;
  count?: number;
}

interface StagedAttachment {
  id: string;
  file: File;
  previewUrl: string;
  messageType: MessageType;
  caption: string;
}

function inferAttachmentType(file: File, forcedType?: MessageType): MessageType {
  if (forcedType) return forcedType;
  const mime = normalizeMediaMime(file.type || '');
  if (mime.startsWith('image/')) return MessageType.IMAGE;
  if (mime.startsWith('video/')) return MessageType.VIDEO;
  if (mime.startsWith('audio/')) return MessageType.AUDIO;
  return MessageType.FILE;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function formatReplyPreview(msg: Message): string {
  if (msg.isDeleted) return 'This message was deleted';
  if (msg.isSpoiler) return 'Hidden spoiler message';
  switch (msg.type) {
    case MessageType.IMAGE:
      return msg.meta?.caption ? `Photo: ${msg.meta.caption}` : 'Photo';
    case MessageType.GIF:
      return 'GIF';
    case MessageType.VIDEO:
      return msg.meta?.caption ? `Video: ${msg.meta.caption}` : 'Video';
    case MessageType.AUDIO:
      return 'Voice note';
    case MessageType.FILE:
      if (msg.meta?.file?.name) return msg.meta.file.name;
      try {
        const parsed = JSON.parse(msg.content);
        return parsed?.name || 'Attachment';
      } catch {
        return 'Attachment';
      }
    case MessageType.POLL:
      try {
        const parsed = JSON.parse(msg.content) as PollData;
        return `Poll: ${parsed.question}`;
      } catch {
        return 'Interactive poll';
      }
    case MessageType.TRIVIA:
      try {
        const parsed = JSON.parse(msg.content) as TriviaData;
        return `Trivia: ${parsed.question}`;
      } catch {
        return 'Trivia challenge';
      }
    case MessageType.SPLIT:
      try {
        const parsed = JSON.parse(msg.content) as SplitData;
        return `Split: ${parsed.title}`;
      } catch {
        return 'Shared bill split';
      }
    case MessageType.ICEBREAKER:
      try {
        const parsed = JSON.parse(msg.content) as IcebreakerData;
        return `Debate: ${parsed.prompt}`;
      } catch {
        return 'Group debate';
      }
    case MessageType.SOUNDBOARD:
      try {
        const parsed = JSON.parse(msg.content) as SoundboardData;
        return `Sound: ${parsed.label}`;
      } catch {
        return 'Sound cue';
      }
    case MessageType.DUEL:
      return 'Live Tic-Tac-Toe Duel';
    case MessageType.TIMER:
      try {
        const parsed = JSON.parse(msg.content) as TimerData;
        return `Timer: ${parsed.label}`;
      } catch {
        return 'Synced room timer';
      }
    case MessageType.CALL:
      try {
        const parsed = JSON.parse(msg.content) as CallData;
        return parsed.outcome === 'missed'
          ? `Missed ${parsed.kind === 'video' ? 'video' : 'voice'} call`
          : `${parsed.kind === 'video' ? 'Video' : 'Voice'} call`;
      } catch {
        return 'Call log';
      }
    default:
      return msg.content;
  }
}

function formatMessageDateDivider(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

function renderPlainTextWithHighlight(
  segment: string,
  isMe: boolean,
  highlightQuery: string | undefined,
  baseKey: string
): React.ReactNode {
  const needle = highlightQuery?.trim().toLowerCase() || '';
  if (!needle) return segment;
  const lower = segment.toLowerCase();
  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  let hitIdx = 0;

  while (cursor < segment.length) {
    const found = lower.indexOf(needle, cursor);
    if (found === -1) {
      nodes.push(segment.slice(cursor));
      break;
    }
    if (found > cursor) {
      nodes.push(segment.slice(cursor, found));
    }
    nodes.push(
      <mark
        key={`${baseKey}-h-${hitIdx++}`}
        className={`rounded px-0.5 font-semibold ${
          isMe
            ? 'bg-amber-300 text-slate-950'
            : 'bg-amber-300/80 dark:bg-amber-400/35 text-inherit'
        }`}
      >
        {segment.slice(found, found + needle.length)}
      </mark>
    );
    cursor = found + needle.length;
  }
  return nodes;
}

function renderTextWithMentions(
  text: string,
  isMe: boolean,
  highlightQuery?: string
): React.ReactNode {
  const tokenRegex = /(https?:\/\/[^\s<>"'`]+|@[a-zA-Z0-9._-]{2,24})/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const plain = text.slice(lastIndex, match.index);
      parts.push(
        <React.Fragment key={`t-${keyIdx++}`}>
          {renderPlainTextWithHighlight(plain, isMe, highlightQuery, `pt-${keyIdx}`)}
        </React.Fragment>
      );
    }
    const token = match[0];
    if (token.startsWith('http://') || token.startsWith('https://')) {
      const cleanUrl = token.replace(/[),.!?;:]+$/, '');
      const safeHref = sanitizeExternalUrl(cleanUrl);
      const trailing = token.slice(cleanUrl.length);
      if (safeHref) {
        parts.push(
          <React.Fragment key={`u-${keyIdx++}`}>
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className={`underline break-all ${
                isMe ? 'text-white decoration-white/80 hover:opacity-85' : 'text-[var(--cheza-accent,#007BFF)] dark:text-sky-400 hover:opacity-85'
              }`}
            >
              {cleanUrl}
            </a>
            {trailing}
          </React.Fragment>
        );
      } else {
        parts.push(<React.Fragment key={`u-${keyIdx++}`}>{token}</React.Fragment>);
      }
    } else {
      parts.push(
        <span
          key={`m-${keyIdx++}`}
          className={`font-bold ${
            isMe ? 'underline decoration-white/60' : 'text-[var(--cheza-accent,#007BFF)] dark:text-sky-400'
          }`}
        >
          {renderPlainTextWithHighlight(token, isMe, highlightQuery, `pm-${keyIdx}`)}
        </span>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    const rest = text.slice(lastIndex);
    parts.push(
      <React.Fragment key={`e-${keyIdx++}`}>
        {renderPlainTextWithHighlight(rest, isMe, highlightQuery, `pe-${keyIdx}`)}
      </React.Fragment>
    );
  }
  return parts;
}

type CollapsedCallCategory = 'missed' | 'declined';

interface ParsedCallAttempt {
  msg: Message;
  call: CallData;
  category: CollapsedCallCategory;
}

interface TimelineItem {
  msg: Message;
  collapsedCalls?: ParsedCallAttempt[];
}

function parseCollapsibleCallAttempt(msg: Message): ParsedCallAttempt | null {
  if (msg.type !== MessageType.CALL || msg.isDeleted) return null;
  try {
    const call = JSON.parse(msg.content) as CallData;
    if (!call || typeof call !== 'object') return null;
    if (call.outcome === 'missed' || call.outcome === 'busy') {
      return { msg, call, category: 'missed' };
    }
    if (call.outcome === 'declined') {
      return { msg, call, category: 'declined' };
    }
    return null;
  } catch {
    return null;
  }
}

export const ChatRoom: React.FC = () => {
  const {
    currentRoom,
    isLoadingRoom,
    recentRooms,
    messages,
    resources,
    currentUser,
    readReceipts,
    roomMembers,
    markRoomRead,
    sendMessage,
    forwardMessage,
    editMessage,
    deleteMessage,
    togglePin,
    voteOnPoll,
    submitTriviaAnswer,
    toggleSplitPaid,
    voteOnIcebreaker,
    sendSoundEffect,
    launchDuel,
    makeDuelMove,
    launchTimer,
    controlTimer,
    leaveRoom,
    toggleMuteRoom,
    addReaction,
    addResource,
    onlineUsers,
    wsConnected,
    sendTypingSignal,
    typingUsers,
    theme,
    accentColor,
    chatBg,
    authToken,
    startCall,
    isRoomAdmin,
    canApproveRequests,
    joinRequests,
    respondJoinRequest,
    triggerBot,
    polishMessage,
    editImageWithAI,
    starredMessages,
    starredMessageIds,
    toggleStarMessage,
    draftsByRoom,
    setRoomDraft,
    e2eeSupported,
    getDirectRoomSafetyInfo,
  } = useApp();
  const { unreadCount, prefs, notify } = useNotifications();
  const prefersReducedMotion = useReducedMotion();
  const keyboardInset = useKeyboardInset();
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 1023px)').matches : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header || typeof window === 'undefined') return;
    let disposed = false;

    const measure = () => {
      if (disposed) return;
      const styles = window.getComputedStyle(header);
      const horizontalPadding =
        parseFloat(styles.paddingLeft || '0') + parseFloat(styles.paddingRight || '0');
      setHeaderContentWidth(Math.max(0, header.clientWidth - horizontalPadding));

      // Identity floor: back button + avatar + one line of the name + Live pill.
      const backWidth = headerBackRef.current?.getBoundingClientRect().width ?? 0;
      const avatarWidth = headerAvatarRef.current?.getBoundingClientRect().width ?? 0;
      const liveWidth = headerLiveRef.current?.getBoundingClientRect().width ?? 0;
      setHeaderIdentityWidth(
        backWidth +
          (backWidth > 0 ? HEADER_OUTER_GAP : 0) +
          HEADER_IDENTITY_PADDING_X +
          avatarWidth +
          (avatarWidth > 0 ? HEADER_IDENTITY_GAP : 0) +
          HEADER_NAME_MIN_WIDTH +
          (liveWidth > 0 ? HEADER_IDENTITY_GAP + liveWidth : 0)
      );
    };

    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(header);
    if (headerBackRef.current) observer?.observe(headerBackRef.current);
    if (headerAvatarRef.current) observer?.observe(headerAvatarRef.current);
    if (headerLiveRef.current) observer?.observe(headerLiveRef.current);
    window.addEventListener('resize', measure);
    document.fonts?.ready.then(measure).catch(() => {});

    return () => {
      disposed = true;
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [currentRoom?.id, currentRoom?.isBroadcast]);

  const [inputText, setInputText] = useState('');
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showSoundboard, setShowSoundboard] = useState(false);
  const [showBotControl, setShowBotControl] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showResources, setShowResources] = useState(false);
  const [showPollModal, setShowPollModal] = useState(false);
  const [showFunModal, setShowFunModal] = useState(false);
  const [funModalTab, setFunModalTab] = useState<FunModalTab>('trivia');
  const [showRoomInfo, setShowRoomInfo] = useState(false);
  const [showRoomStarred, setShowRoomStarred] = useState(false);
  const [safetyModalInfo, setSafetyModalInfo] = useState<{
    myFingerprint: string;
    peerFingerprint: string;
    safetyNumber: string;
    peerName: string;
    peerUsername?: string;
  } | null>(null);
  const [showSafetyModal, setShowSafetyModal] = useState(false);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [showSendOptions, setShowSendOptions] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearchMatchIdx, setActiveSearchMatchIdx] = useState(0);
  const [ghostSeconds, setGhostSeconds] = useState<0 | 60 | 600 | 3600>(0);
  const [isSpoilerMode, setIsSpoilerMode] = useState(false);
  const [revealedSpoilerIds, setRevealedSpoilerIds] = useState<Set<string>>(() => new Set());
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [messageInfoMsg, setMessageInfoMsg] = useState<Message | null>(null);
  const [forwardMsg, setForwardMsg] = useState<Message | null>(null);
  const [forwardingRoomId, setForwardingRoomId] = useState<string | null>(null);
  const [expandedCallGroupIds, setExpandedCallGroupIds] = useState<Set<string>>(() => new Set());
  const [nowTick, setNowTick] = useState(() => Date.now());

  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showGifPicker, setShowGifPicker] = useState(false);
  const [lightboxState, setLightboxState] = useState<{
    items: LightboxMediaItem[];
    initialIndex: number;
  } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ name: string; percent: number } | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const [stagedAttachments, setStagedAttachments] = useState<StagedAttachment[]>([]);
  const [activeStagedIdx, setActiveStagedIdx] = useState(0);
  const [stageAsSpoiler, setStageAsSpoiler] = useState(false);
  const [stageSaveToVault, setStageSaveToVault] = useState(false);
  const [isViewOnceMode, setIsViewOnceMode] = useState(false);
  const [isSendingStaged, setIsSendingStaged] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const dragDepthRef = useRef(0);
  const stageAddInputRef = useRef<HTMLInputElement | null>(null);
  const stagedAttachmentsRef = useRef<StagedAttachment[]>([]);
  stagedAttachmentsRef.current = stagedAttachments;

  useEffect(() => {
    setIsViewOnceMode(false);
  }, [currentRoom?.id]);

  useBackHandler(Boolean(currentRoom) && isMobileViewport, leaveRoom);
  useBackHandler(showSearch, () => {
    setShowSearch(false);
    setSearchQuery('');
  });
  useBackHandler(showAttachMenu, () => setShowAttachMenu(false));
  useBackHandler(showSoundboard, () => setShowSoundboard(false));
  useBackHandler(showEmojiPicker, () => setShowEmojiPicker(false));
  useBackHandler(showGifPicker, () => setShowGifPicker(false));
  useBackHandler(showBotControl, () => setShowBotControl(false));
  useEffect(() => {
    if (!showSendOptions) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!sendOptionsMenuRef.current?.contains(event.target as Node)) {
        setShowSendOptions(false);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick);
  }, [showSendOptions]);
  useEffect(
    () => () => {
      if (sendHoldTimerRef.current !== null) window.clearTimeout(sendHoldTimerRef.current);
    },
    []
  );
  useBackHandler(showResources, () => setShowResources(false));
  useBackHandler(showPollModal, () => setShowPollModal(false));
  useBackHandler(showFunModal, () => setShowFunModal(false));
  useBackHandler(showRoomInfo, () => setShowRoomInfo(false));
  useBackHandler(showRoomStarred, () => setShowRoomStarred(false));
  useBackHandler(showSafetyModal, () => setShowSafetyModal(false));
  useBackHandler(Boolean(selectedProfileId), () => setSelectedProfileId(null));
  useBackHandler(Boolean(messageInfoMsg), () => setMessageInfoMsg(null));
  useBackHandler(Boolean(forwardMsg), () => setForwardMsg(null));
  useBackHandler(Boolean(lightboxState), () => setLightboxState(null));

  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [reactionPickerId, setReactionPickerId] = useState<string | null>(null);
  const [mobileActionMsgId, setMobileActionMsgId] = useState<string | null>(null);
  const [swipeReplyState, setSwipeReplyState] = useState<{ msgId: string; offset: number } | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; msg: Message } | null>(null);
  const [imageToEdit, setImageToEdit] = useState<{ id: string; content: string } | null>(null);
  const [editPrompt, setEditPrompt] = useState('');
  const [isEditingImage, setIsEditingImage] = useState(false);
  const [isPolishing, setIsPolishing] = useState(false);
  const [isBotThinking, setIsBotThinking] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [hasUnreadBelow, setHasUnreadBelow] = useState(false);
  const [handlingReqId, setHandlingReqId] = useState<string | null>(null);

  // Responsive chat header: measures itself, always keeps the identity block (back, avatar,
  // name, Live pill) visible and pushes low-priority actions into the ⋮ menu when they don't fit.
  const headerRef = useRef<HTMLElement | null>(null);
  const headerBackRef = useRef<HTMLButtonElement | null>(null);
  const headerAvatarRef = useRef<HTMLSpanElement | null>(null);
  const headerLiveRef = useRef<HTMLSpanElement | null>(null);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  const sendOptionsMenuRef = useRef<HTMLDivElement | null>(null);
  const sendHoldTimerRef = useRef<number | null>(null);
  const suppressSendClickRef = useRef(false);
  const [headerContentWidth, setHeaderContentWidth] = useState(0);
  const [headerIdentityWidth, setHeaderIdentityWidth] = useState(0);
  const [isHeaderMenuOpen, setHeaderMenuOpen] = useState(false);

  // Voice Note Recording State (supports hold-to-record + tap-to-record, slide cancel, live waveform, 2-min max)
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [liveWaveform, setLiveWaveform] = useState<number[]>(() => Array(18).fill(0.18));
  const [recordSwipeCancel, setRecordSwipeCancel] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const cancelledRecordRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const waveRafRef = useRef<number | null>(null);
  const waveSamplesRef = useRef<number[]>([]);
  const recordDurationRef = useRef(0);
  const recordStartMsRef = useRef(0);
  const pointerStartXRef = useRef<number | null>(null);
  const holdReleaseArmedRef = useRef(false);
  const recordSwipeCancelRef = useRef(false);
  const stopVoiceRecordingRef = useRef<(cancel?: boolean) => void>(() => {});

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const swipeOffsetRef = useRef<{ msgId: string; offset: number } | null>(null);
  const touchGestureRef = useRef<{
    msgId: string;
    startX: number;
    startY: number;
    mode: 'pending' | 'swipe' | 'scroll' | 'longpress';
    longPressTimer: number | null;
  } | null>(null);
  const lastTouchLongPressRef = useRef(0);
  const MAX_TEXTAREA_HEIGHT = 160;

  const resizeTextarea = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > MAX_TEXTAREA_HEIGHT ? 'auto' : 'hidden';
  }, []);

  useLayoutEffect(() => {
    resizeTextarea();
  }, [inputText, isRecording, currentRoom?.id, resizeTextarea]);

  useEffect(() => {
    window.addEventListener('resize', resizeTextarea);
    return () => window.removeEventListener('resize', resizeTextarea);
  }, [resizeTextarea]);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const highlightTimeoutRef = useRef<number | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const isNearBottomRef = useRef(true);
  const prevMsgCountRef = useRef(messages.length);
  const seenSoundIdsRef = useRef<Set<string>>(new Set());
  const soundInitRoomRef = useRef<string | null>(null);
  const initialAnimatedIdsRef = useRef<Set<string>>(new Set());
  const animatedRoomRef = useRef<string | null>(null);
  const lastReadSentRef = useRef<{ roomId: string; timestamp: number }>({ roomId: '', timestamp: 0 });

  if (currentRoom?.id && animatedRoomRef.current !== currentRoom.id) {
    animatedRoomRef.current = currentRoom.id;
    initialAnimatedIdsRef.current = new Set(messages.map((m) => m.id));
  }

  const t = THEMES[theme];
  const onlineCount = Math.max(onlineUsers.length, 1);

  useEffect(() => {
    if (!currentRoom?.id) return;
    if (soundInitRoomRef.current !== currentRoom.id) {
      soundInitRoomRef.current = currentRoom.id;
      seenSoundIdsRef.current = new Set(messages.map((m) => m.id));
      return;
    }
    for (const m of messages) {
      if (seenSoundIdsRef.current.has(m.id)) continue;
      seenSoundIdsRef.current.add(m.id);
      if (
        m.type === MessageType.SOUNDBOARD &&
        !m.isDeleted &&
        m.senderId !== currentUser?.id &&
        prefs.soundEnabled
      ) {
        try {
          const parsed = JSON.parse(m.content) as SoundboardData;
          if (parsed.effectId) playSoundEffect(parsed.effectId);
        } catch {
          // ignore malformed sound payload
        }
      }
    }
  }, [messages, currentRoom?.id, currentUser?.id, prefs.soundEnabled]);

  useEffect(() => {
    const hasTimer = messages.some((m) => m.type === MessageType.TIMER && !m.isDeleted);
    const hasExpiring = messages.some((m) => typeof m.expiresAt === 'number');
    const isDirectRoom = Boolean(currentRoom?.isDirect);
    if (!hasTimer && !hasExpiring && !isDirectRoom) return;
    const intervalMs = hasTimer ? 1000 : hasExpiring ? 5000 : 30_000;
    const timer = window.setInterval(() => setNowTick(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [messages, currentRoom?.isDirect]);

  useEffect(() => {
    setMobileActionMsgId(null);
    setSwipeReplyState(null);
    swipeOffsetRef.current = null;
    if (touchGestureRef.current?.longPressTimer) {
      window.clearTimeout(touchGestureRef.current.longPressTimer);
    }
    touchGestureRef.current = null;
  }, [currentRoom?.id]);

  useEffect(() => {
    return () => {
      if (touchGestureRef.current?.longPressTimer) {
        window.clearTimeout(touchGestureRef.current.longPressTimer);
      }
      for (const item of stagedAttachmentsRef.current) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const roomGalleryMedia = useMemo<LightboxMediaItem[]>(() => {
    const items: LightboxMediaItem[] = [];
    for (const m of messages) {
      if (m.isDeleted || m.isSpoiler || m.e2eeError) continue;
      if (m.type === MessageType.IMAGE) {
        const mediaUrl = m.meta?.file?.url || m.content;
        if (!mediaUrl) continue;
        items.push({
          id: m.id,
          messageId: m.id,
          src: mediaUrl,
          alt: m.meta?.file?.name || `Photo from ${m.senderName}`,
          kind: 'image',
          caption: m.meta?.caption,
          senderName: m.senderUsername ? `@${m.senderUsername}` : m.senderName,
          timestamp: m.timestamp,
          fileName: m.meta?.file?.name || `chezadm-photo-${m.timestamp}.png`,
          e2eeKey: m.meta?.file?.e2eeKey,
          e2eeIv: m.meta?.file?.e2eeIv,
          mimeType: m.meta?.file?.mimeType,
        });
      } else if (m.type === MessageType.GIF) {
        const gifUrl = m.meta?.gif?.url || m.content;
        if (!gifUrl) continue;
        items.push({
          id: m.id,
          messageId: m.id,
          src: gifUrl,
          alt: m.meta?.gif?.title || 'Animated GIF',
          kind: 'gif',
          caption: m.meta?.caption,
          senderName: m.senderUsername ? `@${m.senderUsername}` : m.senderName,
          timestamp: m.timestamp,
          fileName: `chezadm-gif-${m.timestamp}.gif`,
        });
      } else if (m.type === MessageType.VIDEO) {
        const videoUrl = m.meta?.file?.url || m.content;
        if (!videoUrl) continue;
        items.push({
          id: m.id,
          messageId: m.id,
          src: videoUrl,
          alt: m.meta?.file?.name || `Video from ${m.senderName}`,
          kind: 'video',
          caption: m.meta?.caption,
          senderName: m.senderUsername ? `@${m.senderUsername}` : m.senderName,
          timestamp: m.timestamp,
          fileName: m.meta?.file?.name || `chezadm-video-${m.timestamp}.mp4`,
          e2eeKey: m.meta?.file?.e2eeKey,
          e2eeIv: m.meta?.file?.e2eeIv,
          mimeType: m.meta?.file?.mimeType,
        });
      }
    }
    return items;
  }, [messages]);

  const openMediaInViewer = useCallback(
    (fallbackItem: LightboxMediaItem) => {
      if (fallbackItem.messageId) {
        const idx = roomGalleryMedia.findIndex((item) => item.messageId === fallbackItem.messageId);
        if (idx !== -1) {
          setLightboxState({ items: roomGalleryMedia, initialIndex: idx });
          return;
        }
      }
      setLightboxState({ items: [fallbackItem], initialIndex: 0 });
    },
    [roomGalleryMedia]
  );

  const pinnedMessages = useMemo(
    () => messages.filter((m) => m.isPinned && !m.isDeleted),
    [messages]
  );

  const resourceBadgeCount = useMemo(() => {
    const msgMediaCount = messages.filter(
      (m) =>
        !m.isDeleted &&
        (m.type === MessageType.FILE ||
          m.type === MessageType.IMAGE ||
          m.type === MessageType.VIDEO ||
          m.type === MessageType.AUDIO)
    ).length;
    return resources.length + msgMediaCount;
  }, [resources.length, messages]);

  const isRoomMuted = Boolean(currentRoom?.isMuted);
  const activeBotCount = currentRoom?.activeBots.length ?? 0;

  // Priority order for the header icons: whatever doesn't fit moves into the ⋮ menu.
  const headerActions = useMemo<HeaderAction[]>(() => {
    const actions: HeaderAction[] = [
      {
        id: 'video',
        label: 'Start video call',
        icon: <Video className="w-4 h-4" />,
        onClick: () => startCall('video'),
      },
      {
        id: 'call',
        label: 'Start voice call',
        icon: <Phone className="w-4 h-4" />,
        onClick: () => startCall('audio'),
      },
      {
        id: 'search',
        label: showSearch ? 'Close search' : 'Search messages',
        icon: <Search className="w-4 h-4" />,
        onClick: () => {
          setShowSearch((prev) => {
            if (!prev) setSearchQuery('');
            return !prev;
          });
        },
        active: showSearch,
      },
      {
        id: 'files',
        label: 'Shared files',
        icon: <FolderOpen className="w-4 h-4" />,
        onClick: () => setShowResources(true),
        dot: resourceBadgeCount > 0,
      },
      {
        id: 'members',
        label: 'Room members',
        icon: <Users className="w-4 h-4" />,
        onClick: () => setShowRoomInfo(true),
        count: canApproveRequests && joinRequests.length > 0 ? joinRequests.length : undefined,
      },
      {
        id: 'mute',
        label: isRoomMuted ? 'Unmute notifications' : 'Mute notifications',
        icon: isRoomMuted ? (
          <BellOff className="w-4 h-4 text-rose-500" />
        ) : (
          <Bell className="w-4 h-4" />
        ),
        onClick: () => {
          if (currentRoom) void toggleMuteRoom(currentRoom.id);
        },
      },
    ];
    if (isRoomAdmin) {
      actions.splice(5, 0, {
        id: 'assistant',
        label: 'AI assistants',
        icon: <Bot className="w-4 h-4" />,
        onClick: () => setShowBotControl(true),
        dot: activeBotCount > 0,
      });
    }
    return actions;
  }, [
    startCall,
    showSearch,
    resourceBadgeCount,
    activeBotCount,
    isRoomAdmin,
    canApproveRequests,
    joinRequests.length,
    isRoomMuted,
    currentRoom,
    toggleMuteRoom,
  ]);

  const { visibleHeaderActions, hiddenHeaderActions } = useMemo(() => {
    const total = headerActions.length;
    if (!headerContentWidth || !headerIdentityWidth) {
      return { visibleHeaderActions: headerActions, hiddenHeaderActions: [] as HeaderAction[] };
    }
    const available = headerContentWidth - headerIdentityWidth - HEADER_OUTER_GAP;
    for (let count = total; count >= 0; count -= 1) {
      const used = count > 0 ? count * HEADER_ACTION_SLOT - HEADER_ACTION_GAP : 0;
      const need = used + (count < total ? HEADER_ACTION_SLOT : 0); // reserve the ⋮ slot
      if (need <= available) {
        return {
          visibleHeaderActions: headerActions.slice(0, count),
          hiddenHeaderActions: headerActions.slice(count),
        };
      }
    }
    return { visibleHeaderActions: [] as HeaderAction[], hiddenHeaderActions: headerActions };
  }, [headerActions, headerContentWidth, headerIdentityWidth]);

  useEffect(() => {
    if (hiddenHeaderActions.length === 0) setHeaderMenuOpen(false);
  }, [hiddenHeaderActions.length]);

  useEffect(() => {
    if (!isHeaderMenuOpen) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!headerMenuRef.current?.contains(event.target as Node)) setHeaderMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHeaderMenuOpen(false);
    };
    window.addEventListener('pointerdown', closeOnOutside);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('pointerdown', closeOnOutside);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [isHeaderMenuOpen]);

  const activeSearchQuery = showSearch ? searchQuery.trim() : '';

  const searchMatchIds = useMemo(() => {
    if (!activeSearchQuery) return [] as string[];
    const q = activeSearchQuery.toLowerCase();
    return messages
      .filter(
        (m) =>
          !m.isDeleted &&
          (
            m.content.toLowerCase().includes(q) ||
            Boolean(m.meta?.caption?.toLowerCase().includes(q)) ||
            m.senderName.toLowerCase().includes(q) ||
            Boolean(m.senderUsername?.toLowerCase().includes(q))
          )
      )
      .map((m) => m.id);
  }, [messages, activeSearchQuery]);

  const activeSearchMatchId =
    searchMatchIds.length > 0 && activeSearchMatchIdx >= 0 && activeSearchMatchIdx < searchMatchIds.length
      ? searchMatchIds[activeSearchMatchIdx]
      : null;

  const displayedMessages = messages;

  const { timelineItems, collapsedCallAnchorMap } = useMemo(() => {
    const items: TimelineItem[] = [];
    const anchorMap = new Map<string, string>();

    for (const msg of displayedMessages) {
      const attempt = parseCollapsibleCallAttempt(msg);
      const canJoinGroup = Boolean(attempt && !msg.isPinned && !msg.replyTo);
      const prevItem = items.length > 0 ? items[items.length - 1] : null;
      const prevAttempts = prevItem?.collapsedCalls;
      const prevLast = prevAttempts && prevAttempts.length > 0 ? prevAttempts[prevAttempts.length - 1] : null;

      if (
        canJoinGroup &&
        attempt &&
        prevItem &&
        prevLast &&
        !prevLast.msg.isPinned &&
        !prevLast.msg.replyTo &&
        Object.keys(prevLast.msg.reactions || {}).length === 0 &&
        prevLast.msg.senderId === msg.senderId &&
        prevLast.category === attempt.category &&
        msg.timestamp - prevLast.msg.timestamp <= 6 * 60 * 60 * 1000 &&
        new Date(prevLast.msg.timestamp).toDateString() === new Date(msg.timestamp).toDateString()
      ) {
        prevAttempts!.push(attempt);
        prevItem.msg = msg;
        continue;
      }

      if (canJoinGroup && attempt) {
        items.push({ msg, collapsedCalls: [attempt] });
      } else {
        items.push({ msg });
      }
    }

    for (const item of items) {
      if (item.collapsedCalls && item.collapsedCalls.length > 1) {
        for (const attempt of item.collapsedCalls) {
          anchorMap.set(attempt.msg.id, item.msg.id);
        }
      }
    }

    return { timelineItems: items, collapsedCallAnchorMap: anchorMap };
  }, [displayedMessages]);

  const lastHydratedDraftRoomRef = useRef<string | null>(null);
  const draftsByRoomRef = useRef(draftsByRoom);
  draftsByRoomRef.current = draftsByRoom;

  useEffect(() => {
    const roomId = currentRoom?.id || null;
    lastHydratedDraftRoomRef.current = roomId;
    setEditingId(null);
    setReplyTo(null);
    setShowRoomStarred(false);
    setInputText(roomId ? draftsByRoomRef.current[roomId] || '' : '');
  }, [currentRoom?.id]);

  useEffect(() => {
    const roomId = currentRoom?.id;
    if (!roomId || lastHydratedDraftRoomRef.current !== roomId || editingId) return;
    setRoomDraft(roomId, inputText);
  }, [inputText, currentRoom?.id, editingId, setRoomDraft]);

  const roomStarredMessages = useMemo(
    () => (currentRoom?.id ? starredMessages.filter((s) => s.roomId === currentRoom.id) : []),
    [starredMessages, currentRoom?.id]
  );

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior });
    setHasUnreadBelow(false);
  };

  const markVisibleMessagesRead = useCallback(() => {
    if (!currentRoom?.id || !currentUser || document.visibilityState !== 'visible') return;
    const latestIncoming = messages.reduce(
      (latest, message) =>
        message.senderId !== currentUser.id && !message.isDeleted
          ? Math.max(latest, message.timestamp)
          : latest,
      0
    );
    if (
      lastReadSentRef.current.roomId === currentRoom.id &&
      latestIncoming <= lastReadSentRef.current.timestamp
    ) {
      return;
    }
    if (!latestIncoming) return;
    lastReadSentRef.current = { roomId: currentRoom.id, timestamp: latestIncoming };
    markRoomRead();
  }, [currentRoom?.id, currentUser, markRoomRead, messages]);

  useEffect(() => {
    lastReadSentRef.current = { roomId: currentRoom?.id || '', timestamp: 0 };
  }, [currentRoom?.id]);

  useEffect(() => {
    if (isNearBottomRef.current) markVisibleMessagesRead();
  }, [messages, markVisibleMessagesRead]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!document.hidden && isNearBottomRef.current) markVisibleMessagesRead();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [markVisibleMessagesRead]);

  const scrollToMessage = useCallback(
    (messageId: string) => {
      const targetId = collapsedCallAnchorMap.get(messageId) || messageId;
      const el = document.getElementById(`msg-${targetId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightedMsgId(targetId);
        if (highlightTimeoutRef.current) window.clearTimeout(highlightTimeoutRef.current);
        highlightTimeoutRef.current = window.setTimeout(() => setHighlightedMsgId(null), 1800);
      }
    },
    [collapsedCallAnchorMap]
  );

  useEffect(() => {
    if (!activeSearchQuery || searchMatchIds.length === 0) {
      setActiveSearchMatchIdx(0);
      return;
    }
    const latestIdx = searchMatchIds.length - 1;
    setActiveSearchMatchIdx(latestIdx);
    scrollToMessage(searchMatchIds[latestIdx]);
  }, [activeSearchQuery, searchMatchIds.length]);

  const stepSearchMatch = (delta: -1 | 1) => {
    if (searchMatchIds.length === 0) return;
    const nextIdx = (activeSearchMatchIdx + delta + searchMatchIds.length) % searchMatchIds.length;
    setActiveSearchMatchIdx(nextIdx);
    scrollToMessage(searchMatchIds[nextIdx]);
  };

  useEffect(() => {
    const isNewMessage = messages.length > prevMsgCountRef.current;
    prevMsgCountRef.current = messages.length;

    if (isNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
      setHasUnreadBelow(false);
    } else if (isNewMessage) {
      setHasUnreadBelow(true);
    }
  }, [messages, typingUsers, replyTo, prefersReducedMotion]);

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current) window.clearTimeout(highlightTimeoutRef.current);
      if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (waveRafRef.current) window.cancelAnimationFrame(waveRafRef.current);
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
      if (uploadAbortRef.current) {
        uploadAbortRef.current.abort();
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 120;
    const wasNearBottom = isNearBottomRef.current;
    isNearBottomRef.current = nearBottom;
    if (nearBottom && !wasNearBottom) markVisibleMessagesRead();
    if (nearBottom && hasUnreadBelow) {
      setHasUnreadBelow(false);
    }
  };

  const mentionSuggestions = useMemo(() => {
    if (editingId) return [];
    const match = /(?:^|\s)@([a-zA-Z0-9._-]*)$/.exec(inputText);
    if (!match) return [];
    const q = match[1].toLowerCase();
    const pool =
      roomMembers.length > 0
        ? roomMembers.map((m) => ({ id: m.id, name: m.name, username: m.username }))
        : onlineUsers.map((u) => ({ id: u.id, name: u.name, username: u.username }));
    return pool
      .filter(
        (m) =>
          m.id !== currentUser?.id &&
          m.username &&
          (m.username.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
      )
      .slice(0, 5);
  }, [inputText, editingId, roomMembers, onlineUsers, currentUser?.id]);

  const slashCommands = useMemo(() => {
    if (editingId || !inputText.startsWith('/')) return [];
    const token = inputText.slice(1).split(/\s/)[0].toLowerCase();
    if (inputText.includes(' ') && token !== 'spoiler' && token !== 'timer') return [];
    const cmds = [
      { id: 'poll', cmd: '/poll', hint: 'Create an interactive poll' },
      { id: 'trivia', cmd: '/trivia', hint: 'Launch a trivia challenge' },
      { id: 'duel', cmd: '/duel', hint: 'Start a Tic-Tac-Toe duel' },
      { id: 'timer', cmd: '/timer 5 Focus', hint: 'Start a synced room timer' },
      { id: 'split', cmd: '/split', hint: 'Track a shared bill split' },
      { id: 'spoiler', cmd: '/spoiler ', hint: 'Send a tap-to-reveal hidden message' },
    ];
    return cmds.filter((c) => c.cmd.slice(1).toLowerCase().startsWith(token));
  }, [inputText, editingId]);

  const applyMention = (username: string) => {
    setInputText((prev) => prev.replace(/(^|\s)@([a-zA-Z0-9._-]*)$/, `$1@${username} `));
  };

  const clearSendHoldTimer = () => {
    if (sendHoldTimerRef.current !== null) {
      window.clearTimeout(sendHoldTimerRef.current);
      sendHoldTimerRef.current = null;
    }
  };

  const showSendOptionsFromHold = (suppressClick = true) => {
    clearSendHoldTimer();
    if (suppressClick) suppressSendClickRef.current = true;
    setShowSendOptions(true);
  };

  const handleSend = (
    e?: React.FormEvent,
    notificationMode?: 'SILENT' | 'URGENT'
  ) => {
    e?.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed) return;

    if (!editingId && trimmed.startsWith('/')) {
      const lower = trimmed.toLowerCase();
      if (lower === '/poll') {
        setInputText('');
        setShowPollModal(true);
        return;
      }
      if (lower === '/trivia') {
        setInputText('');
        setFunModalTab('trivia');
        setShowFunModal(true);
        return;
      }
      if (lower === '/split') {
        setInputText('');
        setFunModalTab('split');
        setShowFunModal(true);
        return;
      }
      if (lower === '/duel') {
        setInputText('');
        launchDuel();
        return;
      }
      if (lower === '/timer' || lower.startsWith('/timer ')) {
        const rest = trimmed.slice(6).trim();
        if (!rest) {
          setInputText('');
          setFunModalTab('timer');
          setShowFunModal(true);
          return;
        }
        const timerMatch = /^(\d+(?:\.\d+)?)\s*(.*)$/.exec(rest);
        if (timerMatch) {
          const mins = Math.max(0.5, Math.min(120, Number(timerMatch[1]) || 5));
          const label = timerMatch[2]?.trim() || 'Focus Timer';
          launchTimer(label, Math.round(mins * 60));
          setInputText('');
          return;
        }
      }
      if (lower.startsWith('/spoiler ')) {
        const spoilerBody = trimmed.slice(9).trim();
        if (spoilerBody) {
          sendMessage(
            spoilerBody,
            MessageType.TEXT,
            replyTo?.id,
            ghostSeconds > 0 ? ghostSeconds : undefined,
            true,
            undefined,
            notificationMode
          );
          setShowSendOptions(false);
          setInputText('');
          setReplyTo(null);
          setIsSpoilerMode(false);
          sendTypingSignal(false);
          isNearBottomRef.current = true;
          return;
        }
      }
    }

    if (editingId) {
      editMessage(editingId, inputText);
      setEditingId(null);
      setReplyTo(null);
      setInputText(currentRoom?.id ? draftsByRoomRef.current[currentRoom.id] || '' : '');
      sendTypingSignal(false);
      isNearBottomRef.current = true;
      return;
    }

    sendMessage(
      inputText,
      MessageType.TEXT,
      replyTo?.id,
      ghostSeconds > 0 ? ghostSeconds : undefined,
      isSpoilerMode,
      undefined,
      notificationMode
    );
    setShowSendOptions(false);
    setIsSpoilerMode(false);
    setInputText('');
    if (currentRoom?.id) setRoomDraft(currentRoom.id, '');
    setReplyTo(null);
    sendTypingSignal(false);
    isNearBottomRef.current = true;
  };

  const insertEmojiAtCursor = (unicode: string) => {
    const el = textareaRef.current;
    if (!el) {
      setInputText((prev) => prev + unicode);
      return;
    }
    const start = el.selectionStart ?? inputText.length;
    const end = el.selectionEnd ?? inputText.length;
    const nextValue = inputText.slice(0, start) + unicode + inputText.slice(end);
    setInputText(nextValue);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + unicode.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSelectGif = (gif: GifData) => {
    sendMessage(
      gif.url,
      MessageType.GIF,
      replyTo?.id,
      ghostSeconds > 0 ? ghostSeconds : undefined,
      false,
      { gif }
    );
    setReplyTo(null);
    isNearBottomRef.current = true;
  };

  const stopVoiceRecording = useCallback((cancel = false) => {
    cancelledRecordRef.current = cancel;
    holdReleaseArmedRef.current = false;
    pointerStartXRef.current = null;
    recordSwipeCancelRef.current = false;
    setRecordSwipeCancel(false);
    if (waveRafRef.current) {
      window.cancelAnimationFrame(waveRafRef.current);
      waveRafRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      setIsRecording(false);
      setRecordSeconds(0);
    }
  }, []);

  stopVoiceRecordingRef.current = stopVoiceRecording;

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (!holdReleaseArmedRef.current || pointerStartXRef.current === null) return;
      const delta = pointerStartXRef.current - e.clientX;
      const shouldCancel = delta > 56;
      if (recordSwipeCancelRef.current !== shouldCancel) {
        recordSwipeCancelRef.current = shouldCancel;
        setRecordSwipeCancel(shouldCancel);
      }
    };
    const onPointerUpOrCancel = () => {
      if (!holdReleaseArmedRef.current) return;
      holdReleaseArmedRef.current = false;
      const heldMs = recordStartMsRef.current ? Date.now() - recordStartMsRef.current : 0;
      const shouldCancel = recordSwipeCancelRef.current;
      if (shouldCancel) {
        stopVoiceRecordingRef.current(true);
      } else if (heldMs >= 650 && mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        stopVoiceRecordingRef.current(false);
      } else {
        pointerStartXRef.current = null;
        recordSwipeCancelRef.current = false;
        setRecordSwipeCancel(false);
      }
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUpOrCancel);
    window.addEventListener('pointercancel', onPointerUpOrCancel);
    return () => {
      holdReleaseArmedRef.current = false;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUpOrCancel);
      window.removeEventListener('pointercancel', onPointerUpOrCancel);
    };
  }, []);

  const startVoiceRecording = async () => {
    if (isRecording) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      notify({
        kind: 'error',
        title: 'Microphone unavailable',
        body: 'Voice recording is not supported in this browser.',
        skipInbox: true,
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chosenMime = pickSupportedAudioMime();
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      waveSamplesRef.current = [];
      recordDurationRef.current = 0;
      recordStartMsRef.current = Date.now();
      cancelledRecordRef.current = false;
      setRecordSwipeCancel(false);

      // WebAudio analyser for real-time voice waveform visualization
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const freqData = new Uint8Array(analyser.frequencyBinCount);
          const tickWave = () => {
            if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') return;
            analyser.getByteFrequencyData(freqData);
            let sum = 0;
            for (let i = 0; i < freqData.length; i++) sum += freqData[i];
            const norm = Math.max(0.14, Math.min(1, sum / Math.max(1, freqData.length * 140)));
            waveSamplesRef.current.push(Number(norm.toFixed(2)));
            setLiveWaveform((prev) => [...prev.slice(1), norm]);
            waveRafRef.current = window.requestAnimationFrame(tickWave);
          };
          waveRafRef.current = window.requestAnimationFrame(tickWave);
        }
      } catch {
        // fallback static bars if WebAudio is blocked
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        if (waveRafRef.current) {
          window.cancelAnimationFrame(waveRafRef.current);
          waveRafRef.current = null;
        }
        if (audioCtxRef.current) {
          audioCtxRef.current.close().catch(() => {});
          audioCtxRef.current = null;
        }

        const durationSec = Math.max(
          1,
          Math.min(MAX_VOICE_SECONDS, Math.round((Date.now() - recordStartMsRef.current) / 1000))
        );
        setIsRecording(false);
        setRecordSeconds(0);
        setLiveWaveform(Array(18).fill(0.18));

        if (cancelledRecordRef.current || audioChunksRef.current.length === 0) return;

        const mimeType = recorder.mimeType || chosenMime || 'audio/webm';
        const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        const voiceFile = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: mimeType });

        // Downsample captured samples to ~28 waveform bars
        const rawSamples = waveSamplesRef.current;
        const waveformBars: number[] = [];
        const targetBars = 28;
        if (rawSamples.length > 0) {
          const step = Math.max(1, Math.floor(rawSamples.length / targetBars));
          for (let i = 0; i < rawSamples.length && waveformBars.length < targetBars; i += step) {
            waveformBars.push(rawSamples[i]);
          }
        }

        const abortController = new AbortController();
        uploadAbortRef.current = abortController;
        setUploadProgress({ name: 'Voice note', percent: 5 });

        try {
          const uploadOptions = {
            file: voiceFile,
            authToken,
            kind: 'audio' as const,
            encryptForE2ee: Boolean(
              currentRoom?.isDirect && currentRoom.directParticipant?.e2eePublicKey
            ),
            signal: abortController.signal,
            onProgress: (percent: number) => setUploadProgress({ name: 'Voice note', percent }),
          };
          const uploaded = isViewOnceMode && currentRoom
            ? await uploadViewOnceMediaFile({ ...uploadOptions, roomId: currentRoom.id })
            : await uploadMediaFile(uploadOptions);
          uploaded.durationSec = durationSec;
          uploaded.waveform = waveformBars;
          sendMessage(
            uploaded.url,
            MessageType.AUDIO,
            replyTo?.id,
            ghostSeconds > 0 ? ghostSeconds : undefined,
            false,
            { file: uploaded }
          );
          setReplyTo(null);
          if (isViewOnceMode) setIsViewOnceMode(false);
          isNearBottomRef.current = true;
        } catch (err: any) {
          if (err?.name !== 'AbortError') {
            notify({
              kind: 'error',
              title: 'Voice note upload failed',
              body: err?.message || 'Could not upload audio recording.',
              skipInbox: true,
            });
          }
        } finally {
          setUploadProgress(null);
          uploadAbortRef.current = null;
        }
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          recordDurationRef.current = next;
          if (next >= MAX_VOICE_SECONDS) {
            stopVoiceRecording(false);
          }
          return next;
        });
      }, 1000);
    } catch {
      notify({
        kind: 'error',
        title: 'Microphone permission needed',
        body: 'Allow microphone access to record voice notes.',
        skipInbox: true,
      });
    }
  };

  const formatSeconds = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const handleCopyCode = () => {
    if (!currentRoom) return;
    navigator.clipboard.writeText(currentRoom.id);
    setCopied(true);
    notify({
      kind: 'success',
      title: 'Invite code copied',
      body: `Share ${currentRoom.id} so others can join.`,
      skipInbox: true,
    });
    setTimeout(() => setCopied(false), 2000);
  };

  const handleReply = (msg: Message) => {
    if (msg.isDeleted) return;
    if (editingId) {
      setEditingId(null);
      setInputText(currentRoom?.id ? draftsByRoomRef.current[currentRoom.id] || '' : '');
    }
    setReplyTo(msg);
    setContextMenu(null);
    setMobileActionMsgId(null);
  };

  const handleShareMessage = async (msg: Message) => {
    if (msg.isDeleted || msg.type !== MessageType.TEXT) return;
    setContextMenu(null);
    setMobileActionMsgId(null);
    const senderLabel = msg.senderUsername ? `@${msg.senderUsername}` : msg.senderName;
    const text = `${senderLabel}: ${msg.content}`;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: `Message from ${senderLabel}`, text });
        notify({ kind: 'success', title: 'Message shared', body: 'Your device share sheet handled the message.', skipInbox: true });
      } else {
        await navigator.clipboard.writeText(text);
        notify({ kind: 'success', title: 'Message copied', body: 'Paste it into another app to share.', skipInbox: true });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      notify({ kind: 'error', title: 'Could not share message', body: 'Check your browser sharing permissions and try again.', skipInbox: true });
    }
  };

  const handleEdit = (msg: Message) => {
    if (msg.senderId !== currentUser?.id || msg.isDeleted || msg.type === MessageType.POLL) return;
    setEditingId(msg.id);
    setInputText(msg.content);
    setReplyTo(null);
    setContextMenu(null);
  };

  const handleDelete = (msg: Message) => {
    if (msg.senderId !== currentUser?.id) return;
    deleteMessage(msg.id);
    setContextMenu(null);
  };

  const stageFilesForPreview = useCallback(
    (incoming: FileList | File[], forcedType?: MessageType, append = false) => {
      const files = Array.from(incoming || []);
      if (files.length === 0) return;

      const rejected: string[] = [];
      const nextItems: StagedAttachment[] = [];

      for (const file of files) {
        const mime = normalizeMediaMime(file.type || '');
        if (!ALLOWED_CLIENT_MEDIA_MIMES.has(mime)) {
          rejected.push(`${file.name} (unsupported format)`);
          continue;
        }
        if (file.size <= 0 || file.size > MAX_MEDIA_UPLOAD_BYTES) {
          rejected.push(`${file.name} (over 10 MB limit)`);
          continue;
        }
        const messageType = inferAttachmentType(file, forcedType);
        const previewUrl =
          messageType === MessageType.IMAGE || messageType === MessageType.VIDEO
            ? URL.createObjectURL(file)
            : '';
        nextItems.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          previewUrl,
          messageType,
          caption: '',
        });
      }

      if (rejected.length > 0) {
        notify({
          kind: 'error',
          title: 'Some files skipped',
          body: rejected.slice(0, 2).join(', '),
          skipInbox: true,
        });
      }

      if (nextItems.length === 0) return;
      setShowAttachMenu(false);

      if (append && stagedAttachmentsRef.current.length > 0) {
        setStagedAttachments((prev) => {
          const combined = [...prev, ...nextItems];
          setActiveStagedIdx(prev.length);
          return combined;
        });
        return;
      }

      // Seed caption on first item from typed draft if user had started typing
      if (inputText.trim() && !editingId) {
        nextItems[0].caption = inputText.trim();
        setInputText('');
      }
      setStagedAttachments((prev) => {
        for (const item of prev) {
          if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
        }
        return nextItems;
      });
      setActiveStagedIdx(0);
      setStageAsSpoiler(isSpoilerMode);
      setStageSaveToVault(false);
    },
    [editingId, inputText, isSpoilerMode, notify]
  );

  const clearStagedAttachments = useCallback(() => {
    setStagedAttachments((prev) => {
      for (const item of prev) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
      return [];
    });
    setActiveStagedIdx(0);
    setStageSaveToVault(false);
  }, []);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>, type: MessageType) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      stageFilesForPreview(files, type, false);
    }
    e.target.value = '';
  };

  const handleSaveMessageToVault = useCallback(
    async (msg: Message) => {
      if (msg.isDeleted) return;
      if (msg.meta?.file?.viewOnceId) {
        notify({
          kind: 'error',
          title: 'Cannot save view-once media',
          body: 'View-once media cannot be saved to room resources.',
          skipInbox: true,
        });
        return;
      }
      let url = '';
      let title = '';
      let note = msg.meta?.caption || '';
      let category: 'link' | 'file' | 'media' = 'link';

      if (msg.type === MessageType.IMAGE) {
        url = msg.meta?.file?.url || msg.content;
        title = msg.meta?.file?.name || `Photo from ${msg.senderName}`;
        category = 'media';
      } else if (msg.type === MessageType.VIDEO) {
        url = msg.meta?.file?.url || msg.content;
        title = msg.meta?.file?.name || `Video from ${msg.senderName}`;
        category = 'media';
      } else if (msg.type === MessageType.GIF) {
        url = msg.meta?.gif?.url || msg.content;
        title = msg.meta?.gif?.title || `GIF from ${msg.senderName}`;
        category = 'media';
      } else if (msg.type === MessageType.FILE) {
        let parsed: any = null;
        try {
          parsed = JSON.parse(msg.content);
        } catch {
          parsed = null;
        }
        url = msg.meta?.file?.url || parsed?.url || parsed?.data || '';
        title = msg.meta?.file?.name || parsed?.name || 'Shared file';
        category = 'file';
      } else if (msg.type === MessageType.TEXT) {
        const linkMatch = msg.content.match(/https?:\/\/[^\s<>"'`]+/);
        if (linkMatch) {
          url = linkMatch[0].replace(/[),.!?;:]+$/, '');
          title = msg.meta?.linkPreview?.title || msg.meta?.linkPreview?.domain || url;
          note = msg.meta?.linkPreview?.description || msg.content.slice(0, 180);
          category = 'link';
        }
      }

      if (!url || url.startsWith('data:')) {
        notify({
          kind: 'error',
          title: 'Cannot save to vault',
          body: 'Only uploaded files, media, or web links can be pinned to Resources.',
          skipInbox: true,
        });
        return;
      }

      try {
        await addResource({ title, url, note, category, announce: false });
      } catch (err: any) {
        notify({
          kind: 'error',
          title: 'Could not save resource',
          body: err?.message || 'Failed to add item to room vault.',
          skipInbox: true,
        });
      }
    },
    [addResource, notify]
  );

  const handleSendStagedAttachments = async () => {
    if (stagedAttachments.length === 0 || isSendingStaged) return;
    setIsSendingStaged(true);
    const items = [...stagedAttachments];
    const total = items.length;
    const abortController = new AbortController();
    uploadAbortRef.current = abortController;

    let sentCount = 0;
    try {
      for (let i = 0; i < items.length; i++) {
        if (abortController.signal.aborted) break;
        const item = items[i];
        const kind: 'image' | 'video' | 'audio' | 'file' =
          item.messageType === MessageType.IMAGE
            ? 'image'
            : item.messageType === MessageType.VIDEO
              ? 'video'
              : item.messageType === MessageType.AUDIO
                ? 'audio'
                : 'file';

        const label = total > 1 ? `(${i + 1}/${total}) ${item.file.name}` : item.file.name;
        setUploadProgress({ name: label, percent: 5 });

        const isViewOnce =
          isViewOnceMode &&
          (item.messageType === MessageType.IMAGE ||
            item.messageType === MessageType.VIDEO ||
            item.messageType === MessageType.AUDIO);
        const uploadOptions = {
          file: item.file,
          authToken,
          kind,
          encryptForE2ee: Boolean(
            currentRoom?.isDirect && currentRoom.directParticipant?.e2eePublicKey
          ),
          signal: abortController.signal,
          onProgress: (percent: number) => setUploadProgress({ name: label, percent }),
        };
        const uploaded = isViewOnce && currentRoom
          ? await uploadViewOnceMediaFile({ ...uploadOptions, roomId: currentRoom.id })
          : await uploadMediaFile(uploadOptions);

        const captionText = item.caption.trim();
        const isSpoiler = !isViewOnce && item.messageType === MessageType.IMAGE ? stageAsSpoiler : false;

        sendMessage(
          item.messageType === MessageType.FILE
            ? JSON.stringify({
                name: uploaded.name,
                size: uploaded.size,
                mimeType: uploaded.mimeType,
                url: uploaded.url,
              })
            : uploaded.url,
          item.messageType,
          sentCount === 0 ? replyTo?.id : undefined,
          ghostSeconds > 0 ? ghostSeconds : undefined,
          isSpoiler,
          captionText ? { file: uploaded, caption: captionText } : { file: uploaded }
        );

        if (stageSaveToVault && !uploaded.e2eeKey && !isViewOnce) {
          const vaultCategory: 'file' | 'media' =
            item.messageType === MessageType.IMAGE || item.messageType === MessageType.VIDEO
              ? 'media'
              : 'file';
          try {
            await addResource({
              title: uploaded.name || item.file.name,
              url: uploaded.url,
              note: captionText || `${formatFileSize(uploaded.size)}`,
              category: vaultCategory,
              announce: false,
            });
          } catch {
            // non-fatal if vault pin fails while chat message succeeded
          }
        }

        sentCount += 1;
      }

      if (sentCount > 0) {
        if (stageAsSpoiler) setIsSpoilerMode(false);
        if (isViewOnceMode) setIsViewOnceMode(false);
        setReplyTo(null);
        isNearBottomRef.current = true;
        clearStagedAttachments();
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        notify({
          kind: 'error',
          title: 'Upload failed',
          body: err?.message || 'Could not upload selected file.',
          skipInbox: true,
        });
      }
    } finally {
      setIsSendingStaged(false);
      setUploadProgress(null);
      uploadAbortRef.current = null;
    }
  };

  const handleCopyText = async (msg: Message) => {
    if (msg.isDeleted || msg.type !== MessageType.TEXT) return;
    try {
      await navigator.clipboard.writeText(msg.content);
      notify({ kind: 'success', title: 'Copied', body: 'Message copied to clipboard.', skipInbox: true });
    } catch {
      notify({ kind: 'error', title: 'Copy failed', body: 'Clipboard access unavailable.', skipInbox: true });
    }
    setContextMenu(null);
  };

  const toggleRevealSpoiler = (messageId: string) => {
    setRevealedSpoilerIds((prev) => {
      const next = new Set(prev);
      if (next.has(messageId)) next.delete(messageId);
      else next.add(messageId);
      return next;
    });
  };

  const handlePolishDraft = async () => {
    if (!inputText.trim() || isPolishing) return;
    setIsPolishing(true);
    setAiError(null);
    try {
      const polished = await polishMessage(inputText);
      setInputText(polished);
    } catch (err: any) {
      setAiError(err?.message || 'Could not polish message');
    } finally {
      setIsPolishing(false);
    }
  };

  const handleTriggerBot = async (botType: BotType) => {
    if (isBotThinking) return;
    const latestTextMsg = [...messages]
      .reverse()
      .find((m) => !m.isBot && !m.isDeleted && m.type === MessageType.TEXT);
    const prompt =
      inputText.trim() ||
      latestTextMsg?.content ||
      (botType === BotType.MEME
        ? 'Tell me a funny Kenyan joke!'
        : botType === BotType.SUMMARY
          ? 'Summarize our chat'
          : 'Say sasa and help out!');

    if (inputText.trim()) {
      sendMessage(inputText.trim(), MessageType.TEXT);
      setInputText('');
    }

    setIsBotThinking(botType);
    setAiError(null);
    try {
      await triggerBot(botType, prompt);
    } catch (err: any) {
      setAiError(err?.message || 'Bot request failed');
    } finally {
      setIsBotThinking(null);
    }
  };

  const renderMessageContent = (
    msg: Message,
    isMe: boolean,
    collapsedCalls?: ParsedCallAttempt[]
  ) => {
    if (msg.isDeleted) return <p className="italic opacity-60 text-xs">This message was deleted</p>;
    if (msg.e2eeError) {
      return (
        <div className="flex items-center gap-2 text-xs italic opacity-80 py-0.5">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>Encrypted message — restore your key backup in Settings to read.</span>
        </div>
      );
    }

    const innerContent = (() => {
      switch (msg.type) {
        case MessageType.IMAGE: {
          if (msg.meta?.file?.viewOnceId) {
            return (
              <ViewOnceMediaBubble
                mediaId={msg.meta.file.viewOnceId}
                name={msg.meta.file.name}
                mediaType="image"
                authToken={authToken}
                isMe={isMe}
                theme={theme}
              />
            );
          }
          const mediaUrl = msg.meta?.file?.url || msg.content;
          if (!mediaUrl) return null;
          return (
            <DecryptedImageBubble
              mediaUrl={mediaUrl}
              alt={msg.meta?.file?.name || 'Shared media'}
              e2eeKey={msg.meta?.file?.e2eeKey}
              e2eeIv={msg.meta?.file?.e2eeIv}
              mimeType={msg.meta?.file?.mimeType}
              authToken={authToken}
              onOpenViewer={() =>
                openMediaInViewer({
                  id: msg.id,
                  messageId: msg.id,
                  src: mediaUrl,
                  alt: msg.meta?.file?.name || 'Shared photo',
                  kind: 'image',
                  caption: msg.meta?.caption,
                  senderName: msg.senderUsername ? `@${msg.senderUsername}` : msg.senderName,
                  timestamp: msg.timestamp,
                  fileName: msg.meta?.file?.name || `chezadm-photo-${msg.timestamp}.png`,
                  e2eeKey: msg.meta?.file?.e2eeKey,
                  e2eeIv: msg.meta?.file?.e2eeIv,
                  mimeType: msg.meta?.file?.mimeType,
                })
              }
              onEditAi={
                msg.e2eeEncrypted
                  ? undefined
                  : () => setImageToEdit({ id: msg.id, content: mediaUrl })
              }
            />
          );
        }
        case MessageType.GIF: {
          const gifUrl = msg.meta?.gif?.url || msg.content;
          if (!gifUrl) return null;
          return (
            <button
              type="button"
              onClick={() =>
                openMediaInViewer({
                  id: msg.id,
                  messageId: msg.id,
                  src: gifUrl,
                  alt: msg.meta?.gif?.title || 'Animated GIF',
                  kind: 'gif',
                  caption: msg.meta?.caption,
                  senderName: msg.senderUsername ? `@${msg.senderUsername}` : msg.senderName,
                  timestamp: msg.timestamp,
                  fileName: `chezadm-gif-${msg.timestamp}.gif`,
                })
              }
              className="block w-full rounded-[13px] overflow-hidden focus:outline-none bg-black/15"
              aria-label="Open GIF in full screen"
            >
              <img
                src={gifUrl}
                alt={msg.meta?.gif?.title || 'GIF'}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="block w-full max-w-[320px] sm:max-w-[360px] max-h-80 rounded-[13px] object-cover cursor-zoom-in"
              />
            </button>
          );
        }
        case MessageType.VIDEO: {
          if (msg.meta?.file?.viewOnceId) {
            return (
              <ViewOnceMediaBubble
                mediaId={msg.meta.file.viewOnceId}
                name={msg.meta.file.name}
                mediaType="video"
                authToken={authToken}
                isMe={isMe}
                theme={theme}
              />
            );
          }
          const videoUrl = msg.meta?.file?.url || msg.content;
          if (!videoUrl) return null;
          return (
            <DecryptedVideoBubble
              videoUrl={videoUrl}
              e2eeKey={msg.meta?.file?.e2eeKey}
              e2eeIv={msg.meta?.file?.e2eeIv}
              mimeType={msg.meta?.file?.mimeType}
              authToken={authToken}
              onOpenViewer={() =>
                openMediaInViewer({
                  id: msg.id,
                  messageId: msg.id,
                  src: videoUrl,
                  alt: msg.meta?.file?.name || 'Shared video',
                  kind: 'video',
                  caption: msg.meta?.caption,
                  senderName: msg.senderUsername ? `@${msg.senderUsername}` : msg.senderName,
                  timestamp: msg.timestamp,
                  fileName: msg.meta?.file?.name || `chezadm-video-${msg.timestamp}.mp4`,
                  e2eeKey: msg.meta?.file?.e2eeKey,
                  e2eeIv: msg.meta?.file?.e2eeIv,
                  mimeType: msg.meta?.file?.mimeType,
                })
              }
            />
          );
        }
        case MessageType.AUDIO:
          return msg.content ? (
            msg.meta?.file?.viewOnceId ? (
              <ViewOnceMediaBubble
                mediaId={msg.meta.file.viewOnceId}
                name={msg.meta.file.name}
                mediaType="audio"
                authToken={authToken}
                isMe={isMe}
                theme={theme}
                durationSec={msg.meta.file.durationSec}
                waveform={msg.meta.file.waveform}
              />
            ) : (
              <VoiceNoteBubble
                src={msg.meta?.file?.url || msg.content}
                durationSec={msg.meta?.file?.durationSec}
                waveform={msg.meta?.file?.waveform}
                isMe={isMe}
                theme={theme}
                e2eeKey={msg.meta?.file?.e2eeKey}
                e2eeIv={msg.meta?.file?.e2eeIv}
                mimeType={msg.meta?.file?.mimeType}
                authToken={authToken}
              />
            )
          ) : null;
        case MessageType.POLL: {
          try {
            const poll = JSON.parse(msg.content) as PollData;
            const totalVotes = poll.options.reduce((acc, o) => acc + o.votes.length, 0);
            return (
              <div className="min-w-[240px] sm:min-w-[280px] space-y-2.5">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 shrink-0" />
                  <p className="font-bold text-sm">{poll.question}</p>
                </div>
                <div className="space-y-1.5">
                  {poll.options.map((opt) => {
                    const pct = totalVotes > 0 ? Math.round((opt.votes.length / totalVotes) * 100) : 0;
                    const votedByMe = currentUser ? opt.votes.includes(currentUser.id) : false;
                    return (
                      <button
                        key={opt.id}
                        onClick={() => voteOnPoll(msg.id, opt.id)}
                        className={`w-full text-left relative overflow-hidden rounded-xl border px-3 py-2.5 transition-colors ${
                          votedByMe
                            ? 'border-white/60 bg-black/20'
                            : 'border-black/15 bg-black/10 hover:bg-black/15'
                        }`}
                      >
                        <div
                          className="absolute inset-y-0 left-0 bg-white/15 transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                        <div className="relative flex items-center justify-between gap-2 text-xs font-semibold">
                          <span className="truncate flex items-center gap-1.5">
                            {votedByMe && <Check className="w-3.5 h-3.5 shrink-0" />}
                            <span>{opt.text}</span>
                          </span>
                          <span className="font-mono tabular-nums shrink-0">
                            {pct}% · {opt.votes.length}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] opacity-75 font-mono tabular-nums">
                  {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
                </p>
              </div>
            );
          } catch {
            return <span className="text-xs">Poll unavailable</span>;
          }
        }
        case MessageType.TRIVIA: {
          try {
            const trivia = JSON.parse(msg.content) as TriviaData;
            const myAnswer = currentUser ? trivia.answers?.[currentUser.id] : undefined;
            const answerList = Object.values(trivia.answers || {});
            const correctCount = answerList.filter((a) => a.isCorrect).length;
            return (
              <div className="min-w-[250px] sm:min-w-[300px] space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold opacity-90">
                    <Trophy className="w-3.5 h-3.5" />
                    <span>{trivia.category || 'Trivia'}</span>
                  </span>
                  <span className="font-mono tabular-nums opacity-75">{trivia.points || 100} pts</span>
                </div>
                <p className="font-bold text-sm leading-snug">{trivia.question}</p>
                <div className="space-y-1.5">
                  {trivia.options.map((opt, idx) => {
                    const isCorrectOpt = idx === trivia.correctIndex;
                    const isMyPick = myAnswer?.optionIndex === idx;
                    let btnStyle = 'border-black/15 bg-black/10 hover:bg-black/15';
                    if (myAnswer) {
                      if (isCorrectOpt) {
                        btnStyle = 'border-emerald-400 bg-emerald-500/25';
                      } else if (isMyPick) {
                        btnStyle = 'border-rose-400 bg-rose-500/25';
                      } else {
                        btnStyle = 'border-black/10 bg-black/5 opacity-70';
                      }
                    }
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={!!myAnswer}
                        onClick={() => submitTriviaAnswer(msg.id, idx)}
                        className={`w-full text-left rounded-xl border px-3 py-2 text-xs font-semibold transition-colors flex items-center justify-between gap-2 ${btnStyle}`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="font-mono opacity-75">{String.fromCharCode(65 + idx)}.</span>
                          <span className="truncate">{opt}</span>
                        </span>
                        {myAnswer && isCorrectOpt && <Check className="w-3.5 h-3.5 shrink-0" />}
                        {myAnswer && isMyPick && !isCorrectOpt && <XCircle className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] opacity-75 font-mono tabular-nums">
                  {myAnswer
                    ? myAnswer.isCorrect
                      ? `Correct! +${trivia.points || 100} pts · `
                      : 'Nice try · '
                    : 'Tap an option to lock in · '}
                  {correctCount}/{answerList.length} right
                </p>
              </div>
            );
          } catch {
            return <span className="text-xs">Trivia unavailable</span>;
          }
        }
        case MessageType.SPLIT: {
          try {
            const split = JSON.parse(msg.content) as SplitData;
            const participants = Array.isArray(split.participants) ? split.participants : [];
            const paidCount = participants.filter((p) => p.paid).length;
            const targetPeople = Math.max(2, split.targetPeople || 2);
            const share = split.totalAmount / targetPeople;
            const collected = Math.min(split.totalAmount, paidCount * share);
            const pct = Math.min(100, Math.round((paidCount / targetPeople) * 100));
            const meParticipant = currentUser
              ? participants.find((p) => p.userId === currentUser.id)
              : undefined;
            const iPaid = Boolean(meParticipant?.paid);

            return (
              <div className="min-w-[250px] sm:min-w-[300px] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Receipt className="w-4 h-4 shrink-0" />
                    <p className="font-bold text-sm truncate">{split.title}</p>
                  </div>
                  <span className="text-xs font-mono font-bold tabular-nums shrink-0">
                    {split.currency} {split.totalAmount.toLocaleString()}
                  </span>
                </div>

                <div className="space-y-1">
                  <div className="h-2 w-full rounded-full bg-black/15 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] opacity-80 font-mono tabular-nums">
                    <span>
                      {split.currency} {share.toLocaleString(undefined, { maximumFractionDigits: 2 })} each
                    </span>
                    <span>
                      {paidCount}/{targetPeople} paid ({split.currency} {collected.toLocaleString(undefined, { maximumFractionDigits: 0 })})
                    </span>
                  </div>
                </div>

                {participants.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {participants.map((p) => (
                      <span
                        key={p.userId}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium ${
                          p.paid ? 'bg-emerald-500/20' : 'bg-black/15 opacity-75'
                        }`}
                      >
                        {p.paid && <Check className="w-3 h-3" />}
                        <span>{p.userName}</span>
                      </span>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => toggleSplitPaid(msg.id)}
                  className={`w-full min-h-[38px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    iPaid
                      ? 'border-emerald-400/70 bg-emerald-500/20'
                      : 'border-black/15 bg-black/10 hover:bg-black/15'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{iPaid ? 'Marked as Paid (Tap to Undo)' : 'Mark My Share Paid'}</span>
                </button>
              </div>
            );
          } catch {
            return <span className="text-xs">Bill split unavailable</span>;
          }
        }
        case MessageType.ICEBREAKER: {
          try {
            const ice = JSON.parse(msg.content) as IcebreakerData;
            const countA = ice.votesA?.length || 0;
            const countB = ice.votesB?.length || 0;
            const total = countA + countB;
            const pctA = total > 0 ? Math.round((countA / total) * 100) : 0;
            const pctB = total > 0 ? Math.round((countB / total) * 100) : 0;
            const myA = currentUser ? ice.votesA?.includes(currentUser.id) : false;
            const myB = currentUser ? ice.votesB?.includes(currentUser.id) : false;

            return (
              <div className="min-w-[240px] sm:min-w-[290px] space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold opacity-85">
                  <Flame className="w-3.5 h-3.5" />
                  <span>Would you rather</span>
                </div>
                <p className="font-bold text-sm leading-snug">{ice.prompt}</p>
                <div className="space-y-1.5">
                  {[
                    { side: 'A' as const, label: ice.optionA, count: countA, pct: pctA, active: myA },
                    { side: 'B' as const, label: ice.optionB, count: countB, pct: pctB, active: myB },
                  ].map((opt) => (
                    <button
                      key={opt.side}
                      type="button"
                      onClick={() => voteOnIcebreaker(msg.id, opt.side)}
                      className={`w-full text-left relative overflow-hidden rounded-xl border px-3 py-2.5 transition-colors ${
                        opt.active
                          ? 'border-white/60 bg-black/20'
                          : 'border-black/15 bg-black/10 hover:bg-black/15'
                      }`}
                    >
                      <div
                        className="absolute inset-y-0 left-0 bg-white/15 transition-all duration-300"
                        style={{ width: `${opt.pct}%` }}
                      />
                      <div className="relative flex items-center justify-between gap-2 text-xs font-semibold">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono opacity-75">{opt.side}.</span>
                          <span className="truncate">{opt.label}</span>
                        </span>
                        <span className="font-mono tabular-nums shrink-0">
                          {opt.pct}% · {opt.count}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            );
          } catch {
            return <span className="text-xs">Icebreaker unavailable</span>;
          }
        }
        case MessageType.SOUNDBOARD: {
          try {
            const cue = JSON.parse(msg.content) as SoundboardData;
            return (
              <div className="flex items-center gap-3 min-w-[190px]">
                <div className="w-9 h-9 rounded-xl bg-black/15 flex items-center justify-center shrink-0">
                  <Volume2 className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold truncate">{cue.label}</p>
                  <p className="text-[11px] opacity-75">Sound cue</p>
                </div>
                <button
                  type="button"
                  onClick={() => playSoundEffect(cue.effectId)}
                  className="min-h-[34px] px-2.5 rounded-lg bg-black/15 hover:bg-black/25 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Play</span>
                </button>
              </div>
            );
          } catch {
            return <span className="text-xs">Sound cue</span>;
          }
        }
        case MessageType.DUEL: {
          try {
            const duel = JSON.parse(msg.content) as DuelData;
            const winSet = new Set(duel.winLine || []);
            const turnOwner =
              duel.turn === 'X'
                ? duel.challengerName
                : duel.opponentName || 'Anyone else (O)';
            return (
              <div className="min-w-[230px] sm:min-w-[260px] space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <Swords className="w-3.5 h-3.5" />
                    <span>Tic-Tac-Toe Duel</span>
                  </span>
                  <span className="text-[11px] font-mono opacity-80">
                    X: {duel.challengerName}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {duel.board.map((cell, idx) => {
                    const isWinCell = winSet.has(idx);
                    const disabled = Boolean(cell) || duel.winner !== null;
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={disabled}
                        onClick={() => makeDuelMove(msg.id, idx)}
                        aria-label={`Square ${idx + 1}${cell ? `: ${cell}` : ''}`}
                        className={`h-12 rounded-xl border font-mono font-extrabold text-base flex items-center justify-center transition-colors ${
                          isWinCell
                            ? 'border-emerald-300 bg-emerald-500/30'
                            : 'border-black/15 bg-black/10 hover:bg-black/20 disabled:hover:bg-black/10'
                        }`}
                      >
                        {cell || ''}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold opacity-90 truncate">
                    {duel.winner === 'DRAW'
                      ? 'Draw match'
                      : duel.winner === 'X'
                        ? `${duel.challengerName} (X) wins`
                        : duel.winner === 'O'
                          ? `${duel.opponentName || 'Player O'} (O) wins`
                          : `${duel.turn}'s turn · ${turnOwner}`}
                  </span>
                  {duel.winner !== null && (
                    <button
                      type="button"
                      onClick={launchDuel}
                      className="px-2.5 py-1 rounded-lg bg-black/20 hover:bg-black/30 font-semibold shrink-0"
                    >
                      Rematch
                    </button>
                  )}
                </div>
              </div>
            );
          } catch {
            return <span className="text-xs">Duel unavailable</span>;
          }
        }
        case MessageType.TIMER: {
          try {
            const timer = JSON.parse(msg.content) as TimerData;
            const isPaused = typeof timer.pausedRemainingSec === 'number';
            const remainingSec = isPaused
              ? Math.max(0, timer.pausedRemainingSec || 0)
              : Math.max(0, Math.ceil((timer.endAt - nowTick) / 1000));
            const mins = Math.floor(remainingSec / 60);
            const secs = remainingSec % 60;
            const pct = Math.max(
              0,
              Math.min(100, (remainingSec / Math.max(1, timer.durationSec)) * 100)
            );
            const canControl = currentUser?.id === timer.createdBy || isRoomAdmin;
            return (
              <div className="min-w-[230px] sm:min-w-[270px] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold truncate">
                    <Timer className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{timer.label}</span>
                  </span>
                  <span className="text-[11px] opacity-75 shrink-0">
                    {isPaused ? 'Paused' : remainingSec === 0 ? 'Done' : 'Running'}
                  </span>
                </div>
                <div className="font-mono text-2xl font-extrabold tabular-nums tracking-tight">
                  {mins}:{secs < 10 ? '0' : ''}
                  {secs}
                </div>
                <div className="h-1.5 w-full rounded-full bg-black/15 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 ${
                      remainingSec === 0 ? 'bg-rose-400' : 'bg-emerald-400'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                {canControl && (
                  <div className="flex items-center gap-1.5 pt-0.5">
                    {remainingSec > 0 && (
                      <button
                        type="button"
                        onClick={() => controlTimer(msg.id, isPaused ? 'resume' : 'pause')}
                        className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-black/15 hover:bg-black/25 text-xs font-semibold inline-flex items-center justify-center gap-1"
                      >
                        {isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                        <span>{isPaused ? 'Resume' : 'Pause'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => controlTimer(msg.id, 'reset')}
                      className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-black/15 hover:bg-black/25 text-xs font-semibold inline-flex items-center justify-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset</span>
                    </button>
                  </div>
                )}
              </div>
            );
          } catch {
            return <span className="text-xs">Timer unavailable</span>;
          }
        }
        case MessageType.CALL: {
          try {
            if (collapsedCalls && collapsedCalls.length > 1) {
              const count = collapsedCalls.length;
              const category = collapsedCalls[0].category;
              const isMissed = category === 'missed';
              const allAudio = collapsedCalls.every((c) => c.call.kind === 'audio');
              const allVideo = collapsedCalls.every((c) => c.call.kind === 'video');
              const latestCall = collapsedCalls[collapsedCalls.length - 1].call;
              const kindWord = allVideo ? 'video ' : allAudio ? 'voice ' : '';
              const label = isMissed
                ? isMe
                  ? `${count} unanswered ${kindWord}calls`
                  : `${count} missed ${kindWord}calls`
                : `${count} declined ${kindWord}calls`;
              const firstTime = new Date(collapsedCalls[0].msg.timestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });
              const lastTime = new Date(msg.timestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });
              const timeRange = firstTime === lastTime ? lastTime : `${firstTime}–${lastTime}`;
              const groupKey = collapsedCalls[0].msg.id;
              const isExpanded = expandedCallGroupIds.has(groupKey);

              return (
                <div className="min-w-[215px] space-y-2">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isMissed && !isMe
                          ? 'bg-rose-500/20 text-rose-400'
                          : 'bg-black/15 text-current'
                      }`}
                    >
                      {isMissed ? (
                        <PhoneMissed className="w-4 h-4" />
                      ) : allVideo ? (
                        <Video className="w-4 h-4" />
                      ) : (
                        <PhoneOutgoing className="w-4 h-4" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold truncate">{label}</p>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedCallGroupIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(groupKey)) next.delete(groupKey);
                            else next.add(groupKey);
                            return next;
                          });
                        }}
                        aria-expanded={isExpanded}
                        className="inline-flex items-center gap-1 text-[11px] opacity-80 hover:opacity-100 transition-opacity"
                      >
                        <span className="tabular-nums truncate">
                          {isMissed && !isMe
                            ? `Tap to call back · ${timeRange}`
                            : `${category === 'declined' ? 'Declined' : 'No answer'} · ${timeRange}`}
                        </span>
                        <ChevronDown
                          className={`w-3 h-3 shrink-0 transition-transform ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        startCall(latestCall.kind);
                      }}
                      className="min-h-[32px] px-2.5 rounded-lg bg-black/15 hover:bg-black/25 text-[11px] font-semibold shrink-0"
                    >
                      Call
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="pt-1.5 border-t border-current/15 space-y-1 text-[11px] opacity-85">
                      {collapsedCalls.map((attempt) => {
                        const attemptTime = new Date(attempt.msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        });
                        const attemptStatus =
                          attempt.category === 'declined'
                            ? 'Declined'
                            : isMe
                              ? 'Unanswered'
                              : 'Missed';
                        return (
                          <div
                            key={attempt.msg.id}
                            className="flex items-center justify-between gap-3 tabular-nums"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              {attempt.call.kind === 'video' ? (
                                <Video className="w-3 h-3 opacity-80" />
                              ) : (
                                <Phone className="w-3 h-3 opacity-80" />
                              )}
                              <span>
                                {attempt.call.kind === 'video' ? 'Video' : 'Voice'} · {attemptStatus}
                              </span>
                            </span>
                            <span className="font-mono text-[10px] opacity-80">{attemptTime}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            }

            const call = JSON.parse(msg.content) as CallData;
            const isMissed = call.outcome === 'missed' || call.outcome === 'busy';
            const isDeclined = call.outcome === 'declined';
            const durationStr =
              call.durationSec && call.durationSec > 0
                ? `${Math.floor(call.durationSec / 60)}:${(call.durationSec % 60).toString().padStart(2, '0')}`
                : null;
            const label = isMissed
              ? isMe
                ? `Unanswered ${call.kind === 'video' ? 'video' : 'voice'} call`
                : `Missed ${call.kind === 'video' ? 'video' : 'voice'} call`
              : isDeclined
                ? `Declined ${call.kind === 'video' ? 'video' : 'voice'} call`
                : `${call.kind === 'video' ? 'Video' : 'Voice'} call${durationStr ? ` · ${durationStr}` : ''}`;

            return (
              <div className="flex items-center gap-3 min-w-[205px]">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    isMissed && !isMe
                      ? 'bg-rose-500/20 text-rose-400'
                      : 'bg-black/15 text-current'
                  }`}
                >
                  {isMissed ? (
                    <PhoneMissed className="w-4 h-4" />
                  ) : call.kind === 'video' ? (
                    <Video className="w-4 h-4" />
                  ) : isMe ? (
                    <PhoneOutgoing className="w-4 h-4" />
                  ) : (
                    <PhoneIncoming className="w-4 h-4" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold truncate">{label}</p>
                  <p className="text-[11px] opacity-75">
                    {isMissed && !isMe ? 'Tap to call back' : 'Call log'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    startCall(call.kind);
                  }}
                  className="min-h-[32px] px-2.5 rounded-lg bg-black/15 hover:bg-black/25 text-[11px] font-semibold shrink-0"
                >
                  Call
                </button>
              </div>
            );
          } catch {
            return <span className="text-xs">Call event</span>;
          }
        }
        case MessageType.FILE: {
          let fileInfo = msg.meta?.file;
          let legacyDataUrl = '';
          if (!fileInfo) {
            try {
              const parsed = JSON.parse(msg.content);
              fileInfo = {
                name: parsed.name || 'Attachment',
                size: Number(parsed.size) || 0,
                mimeType: parsed.mimeType || 'application/octet-stream',
                url: parsed.url || '',
              };
              legacyDataUrl = parsed.data || '';
            } catch {
              return <span className="text-xs">Unable to read attachment</span>;
            }
          }
          const downloadHref = fileInfo.url || legacyDataUrl || msg.content;
          const extLabel =
            fileInfo.name.includes('.')
              ? fileInfo.name.split('.').pop()?.toUpperCase().slice(0, 6)
              : 'FILE';
          return (
            <div className="flex items-center gap-3 p-3 rounded-xl bg-black/10 border border-black/10 min-w-[210px] max-w-[300px]">
              <div className="w-10 h-10 rounded-xl bg-black/15 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5 opacity-90" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold truncate">{fileInfo.name}</p>
                <p className="text-[11px] opacity-75 font-mono tabular-nums">
                  {extLabel} · {formatFileSize(fileInfo.size)}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  void downloadMaybeEncryptedFile({
                    url: downloadHref,
                    fileName: fileInfo!.name,
                    e2eeKey: fileInfo!.e2eeKey,
                    e2eeIv: fileInfo!.e2eeIv,
                    mimeType: fileInfo!.mimeType,
                    authToken,
                  })
                }
                aria-label={`Download ${fileInfo.name}`}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center hover:bg-black/15 rounded-lg transition-colors shrink-0"
              >
                <Download className="w-4 h-4" />
              </button>
            </div>
          );
        }
        default:
          return (
            <div>
              <p className="whitespace-pre-wrap leading-relaxed text-sm font-medium break-words">
                {renderTextWithMentions(msg.content, isMe, activeSearchQuery)}
                {msg.isEdited && <span className="ml-1.5 text-[11px] opacity-65">(edited)</span>}
              </p>
              {msg.meta?.linkPreview && (
                <LinkPreviewCard preview={msg.meta.linkPreview} isMe={isMe} theme={theme} />
              )}
            </div>
          );
      }
    })();

    if (msg.isSpoiler) {
      const revealed = revealedSpoilerIds.has(msg.id);
      if (!revealed) {
        return (
          <div className="relative overflow-hidden rounded-xl">
            <div className="blur-md select-none pointer-events-none opacity-60">{innerContent}</div>
            <button
              type="button"
              onClick={() => toggleRevealSpoiler(msg.id)}
              className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/35 hover:bg-black/45 text-white rounded-xl transition-colors px-3 text-center"
            >
              <EyeOff className="w-4 h-4" />
              <span className="text-xs font-bold">Spoiler · Tap to reveal</span>
            </button>
          </div>
        );
      }
      return (
        <div className="space-y-1">
          {innerContent}
          <button
            type="button"
            onClick={() => toggleRevealSpoiler(msg.id)}
            className="text-[10px] opacity-75 hover:opacity-100 underline inline-flex items-center gap-1"
          >
            <EyeOff className="w-3 h-3" />
            <span>Hide spoiler</span>
          </button>
        </div>
      );
    }

    return innerContent;
  };

  const activeBots = (currentRoom?.activeBots || []).filter((b) => b !== BotType.MODERATOR);
  const rawWallpaper = currentRoom?.wallpaper;
  const effectiveWallpaper = rawWallpaper === 'none' ? '' : rawWallpaper || chatBg;
  const bgStyle = getChatBgStyle(effectiveWallpaper);
  const effectiveAccentHex = currentRoom?.accentColor
    ? resolveAccentHex(currentRoom.accentColor, theme)
    : accentColor
      ? resolveAccentHex(accentColor, theme)
      : undefined;

  return (
    <div
      className={`flex flex-col h-full min-h-0 min-w-0 w-full ${t.bg} transition-colors duration-300 relative overflow-hidden`}
      style={
        {
          ...(effectiveAccentHex ? { '--cheza-accent': effectiveAccentHex } : null),
          // iOS floats the keyboard over the page instead of resizing it: lift the whole
          // column so the composer stays reachable. 0 on Chrome, which resizes for us.
          paddingBottom: keyboardInset > 0 ? `${keyboardInset}px` : undefined,
        } as React.CSSProperties
      }
      onDragEnter={(e) => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsDraggingFiles(true);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e) => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDraggingFiles(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setIsDraggingFiles(false);
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          stageFilesForPreview(e.dataTransfer.files);
        }
      }}
    >
      {theme === 'matrix' && <MatrixBackground />}
      {theme === 'midnight' && !effectiveWallpaper && <StarfieldBackground />}

      {bgStyle && <div className="absolute inset-0 pointer-events-none z-0" style={bgStyle} />}

      {isDraggingFiles && (
        <div className="absolute inset-0 z-[150] bg-[var(--cheza-accent-soft)] backdrop-blur-sm border-2 border-dashed border-[var(--cheza-accent,#007BFF)] m-3 rounded-3xl flex flex-col items-center justify-center pointer-events-none">
          <div className={`${t.card} border ${t.border} rounded-3xl px-7 py-6 shadow-2xl flex flex-col items-center text-center max-w-xs`}>
            <div className="w-12 h-12 rounded-2xl bg-[var(--cheza-accent-soft)] text-[var(--cheza-accent,#007BFF)] flex items-center justify-center mb-3">
              <Upload className="w-6 h-6" />
            </div>
            <p className={`text-sm font-bold ${t.text}`}>Drop photos, videos, or files</p>
            <p className={`text-xs mt-1 ${t.muted}`}>Preview, add captions, or pin to room resources before sending.</p>
          </div>
        </div>
      )}

      {/* Compact Sticky Header: self-measuring, identity stays put, actions overflow into ⋮ */}
      <header
        ref={headerRef}
        className={`${t.card} px-2 sm:px-4 h-16 border-b ${t.border} flex items-center gap-2 z-20 shrink-0 relative`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            ref={headerBackRef}
            onClick={leaveRoom}
            aria-label="Step out to rooms"
            title="Step out to rooms (you can rejoin anytime)"
            className={`lg:hidden shrink-0 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 ${t.text} transition-colors`}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <button
            onClick={() => {
              const profileId = currentRoom?.isDirect ? currentRoom.directParticipant?.id : undefined;
              if (profileId) setSelectedProfileId(profileId);
              else setShowRoomInfo(true);
            }}
            className="text-left min-w-0 flex-1 rounded-xl px-2 py-1 hover:bg-black/5 dark:hover:bg-white/5 transition-colors overflow-hidden"
          >
            {(() => {
              const isDirectPeerOnline = Boolean(
                currentRoom?.isDirect &&
                  (currentRoom.directParticipant?.isOnline ||
                    (currentRoom.directParticipant?.id &&
                      onlineUsers.some((u) => u.id === currentRoom.directParticipant?.id)))
              );
              return (
                <>
                  <div className="flex items-center gap-2.5 min-w-0">
                    {currentRoom && (
                      <span ref={headerAvatarRef} className="inline-flex shrink-0">
                        <AvatarWithRings
                          name={
                            currentRoom.isDirect
                              ? currentRoom.directParticipant?.name || currentRoom.name
                              : currentRoom.name
                          }
                          avatarUrl={
                            currentRoom.isDirect
                              ? currentRoom.directParticipant?.avatarUrl
                              : undefined
                          }
                          size="sm"
                          theme={theme}
                          isDirect={Boolean(currentRoom.isDirect)}
                          isGroup={currentRoom.type === RoomType.GROUP}
                          isOnline={Boolean(
                            currentRoom.isDirect ? isDirectPeerOnline : onlineCount > 0
                          )}
                          isBroadcast={Boolean(currentRoom.isBroadcast)}
                          expiresAt={currentRoom.expiresAt}
                          showExpiryRing={false}
                          layoutId={
                            isMobileViewport ? `chat-avatar-${currentRoom.id}` : undefined
                          }
                        />
                      </span>
                    )}
                    <h1
                      className={`font-bold text-sm sm:text-base ${t.text} truncate min-w-0`}
                      style={{ minWidth: HEADER_NAME_MIN_WIDTH }}
                    >
                      {currentRoom?.isDirect && currentRoom.directParticipant?.username
                        ? `@${currentRoom.directParticipant.username}`
                        : currentRoom?.name}
                    </h1>
                    {currentRoom?.isBroadcast && (
                      <span
                        ref={headerLiveRef}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-500 shrink-0"
                        title="Live broadcast"
                      >
                        <span className="relative flex h-2 w-2">
                          <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75" />
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
                        </span>
                        <span>Live</span>
                      </span>
                    )}
                  </div>
                  <div className={`flex items-center gap-1.5 text-xs ${t.muted} min-w-0 overflow-hidden`}>
                    {isLoadingRoom ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--cheza-accent,#007BFF)] shrink-0" />
                    ) : wsConnected ? (
                      <Wifi className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <WifiOff className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    )}
                    {(() => {
                      if (isLoadingRoom) {
                        return (
                          <span className="text-[var(--cheza-accent,#007BFF)] font-medium truncate">
                            Loading messages...
                          </span>
                        );
                      }
                      if (currentRoom?.isDirect) {
                        if (isDirectPeerOnline) {
                          return <span className="text-emerald-500 font-medium truncate">Online</span>;
                        }
                        if (!wsConnected) {
                          return <span className="tabular-nums truncate">Reconnecting...</span>;
                        }
                        return (
                          <span className="tabular-nums truncate">
                            {formatLastSeen(currentRoom.directParticipant?.lastSeen, nowTick)}
                          </span>
                        );
                      }
                      if (!wsConnected) {
                        return <span className="tabular-nums truncate">Reconnecting...</span>;
                      }
                      return <span className="tabular-nums truncate">{onlineCount} online</span>;
                    })()}
                    <span aria-hidden="true" className="hidden sm:inline">
                      ·
                    </span>
                    {currentRoom?.isDirect ? (
                      <>
                        <span className="hidden sm:inline">48h message expiry</span>
                        {e2eeSupported && currentRoom.directParticipant?.e2eePublicKey && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className="inline-flex items-center gap-1 text-emerald-500 font-semibold shrink-0"
                              title="End-to-end encrypted direct chat"
                            >
                              <Lock className="w-3 h-3" />
                              <span className="hidden sm:inline">E2EE</span>
                            </span>
                          </>
                        )}
                      </>
                    ) : (
                      <span className="font-mono hidden sm:inline">{currentRoom?.id}</span>
                    )}
                  </div>
                </>
              );
            })()}
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {visibleHeaderActions.map((action) => (
            <button
              key={action.id}
              type="button"
              onClick={action.onClick}
              aria-label={action.label}
              title={action.label}
              aria-pressed={action.active}
              className={`relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition-colors ${
                action.active
                  ? 'bg-[var(--cheza-accent,#007BFF)] text-white'
                  : `hover:bg-black/5 dark:hover:bg-white/5 ${t.text}`
              }`}
            >
              {action.icon}
              {action.dot && (
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-indigo-500 ring-2 ring-white dark:ring-slate-900"
                />
              )}
              {typeof action.count === 'number' && action.count > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--cheza-accent,#007BFF)] text-white text-[10px] font-bold tabular-nums flex items-center justify-center">
                  {action.count > 9 ? '9+' : action.count}
                </span>
              )}
            </button>
          ))}

          {hiddenHeaderActions.length > 0 && (
            <div ref={headerMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setHeaderMenuOpen((open) => !open)}
                aria-label="More chat actions"
                title="More chat actions"
                aria-haspopup="menu"
                aria-expanded={isHeaderMenuOpen}
                className={`relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition-colors ${
                  isHeaderMenuOpen
                    ? 'bg-[var(--cheza-accent,#007BFF)] text-white'
                    : `hover:bg-black/5 dark:hover:bg-white/5 ${t.text}`
                }`}
              >
                <MoreVertical className="w-4 h-4" />
                {hiddenHeaderActions.some((action) => action.dot) && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-indigo-500 ring-2 ring-white dark:ring-slate-900"
                  />
                )}
              </button>

              <AnimatePresence>
                {isHeaderMenuOpen && (
                  <motion.div
                    role="menu"
                    aria-label="More chat actions"
                    initial={{ opacity: 0, y: -6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -6, scale: 0.98 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.14 }}
                    className={`absolute right-0 top-full mt-2 w-56 p-1.5 rounded-2xl border ${t.border} ${t.card} shadow-xl z-50`}
                  >
                    {hiddenHeaderActions.map((action) => (
                      <button
                        key={action.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          action.onClick();
                        }}
                        className={`w-full min-h-[40px] px-2.5 rounded-xl flex items-center gap-2.5 text-left text-xs font-semibold ${t.text} hover:bg-black/5 dark:hover:bg-white/5 transition-colors`}
                      >
                        <span className="relative inline-flex items-center justify-center w-5 h-5 shrink-0">
                          {action.icon}
                          {action.dot && (
                            <span
                              aria-hidden="true"
                              className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-indigo-500"
                            />
                          )}
                        </span>
                        <span className="truncate flex-1">{action.label}</span>
                        {typeof action.count === 'number' && action.count > 0 && (
                          <span className="font-mono tabular-nums text-[11px] text-[var(--cheza-accent,#007BFF)]">
                            {action.count}
                          </span>
                        )}
                      </button>
                    ))}

                    <div className={`my-1 border-t ${t.border}`} />

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setShowNotifications(true);
                      }}
                      className={`w-full min-h-[40px] px-2.5 rounded-xl flex items-center gap-2.5 text-left text-xs font-semibold ${t.text} hover:bg-black/5 dark:hover:bg-white/5 transition-colors`}
                    >
                      <span className="inline-flex items-center justify-center w-5 h-5 shrink-0">
                        <Bell className="w-4 h-4" />
                      </span>
                      <span className="truncate flex-1">Notifications</span>
                      {unreadCount > 0 && (
                        <span className="font-mono tabular-nums text-[11px] text-[var(--cheza-accent,#007BFF)]">
                          {unreadCount > 9 ? '9+' : unreadCount}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setShowRoomStarred(true);
                      }}
                      className={`w-full min-h-[40px] px-2.5 rounded-xl flex items-center gap-2.5 text-left text-xs font-semibold ${t.text} hover:bg-black/5 dark:hover:bg-white/5 transition-colors`}
                    >
                      <span className="inline-flex items-center justify-center w-5 h-5 shrink-0">
                        <Star className="w-4 h-4 text-amber-500" />
                      </span>
                      <span className="truncate flex-1">Starred messages</span>
                      {roomStarredMessages.length > 0 && (
                        <span className="font-mono tabular-nums text-[11px] text-amber-500">
                          {roomStarredMessages.length}
                        </span>
                      )}
                    </button>

                    {currentRoom?.isDirect && e2eeSupported && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={async () => {
                          setHeaderMenuOpen(false);
                          const info = await getDirectRoomSafetyInfo(currentRoom.id);
                          setSafetyModalInfo(info);
                          setShowSafetyModal(true);
                        }}
                        className={`w-full min-h-[40px] px-2.5 rounded-xl flex items-center gap-2.5 text-left text-xs font-semibold ${t.text} hover:bg-black/5 dark:hover:bg-white/5 transition-colors`}
                      >
                        <span className="inline-flex items-center justify-center w-5 h-5 shrink-0">
                          <ShieldCheck
                            className={`w-4 h-4 ${
                              currentRoom.directParticipant?.e2eePublicKey ? 'text-emerald-500' : ''
                            }`}
                          />
                        </span>
                        <span className="truncate flex-1">Verify encryption</span>
                      </button>
                    )}

                    {!currentRoom?.isDirect && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          handleCopyCode();
                        }}
                        className={`w-full min-h-[40px] px-2.5 rounded-xl flex items-center gap-2.5 text-left text-xs font-semibold ${t.text} hover:bg-black/5 dark:hover:bg-white/5 transition-colors`}
                      >
                        <span className="inline-flex items-center justify-center w-5 h-5 shrink-0">
                          {copied ? (
                            <Check className="w-4 h-4 text-emerald-500" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </span>
                        <span className="truncate flex-1">
                          {copied ? 'Room code copied' : 'Copy room code'}
                        </span>
                        <span className="font-mono text-[11px] opacity-70">{currentRoom?.id}</span>
                      </button>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>
      </header>

      {/* Search Bar */}
      {showSearch && (
        <div className={`px-4 py-2 border-b ${t.border} ${t.card} z-20 flex items-center gap-2`}>
          <Search className={`w-4 h-4 ${t.muted} shrink-0`} />
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchMatchIds.length > 0) {
                e.preventDefault();
                stepSearchMatch(e.shiftKey ? 1 : -1);
              }
            }}
            placeholder="Search messages or senders in this room..."
            className={`flex-1 min-w-0 bg-transparent text-xs font-medium outline-none ${t.text}`}
          />
          {activeSearchQuery && (
            <div className="flex items-center gap-1 shrink-0">
              <span className={`text-xs font-mono tabular-nums px-1 ${t.muted}`}>
                {searchMatchIds.length > 0
                  ? `${activeSearchMatchIdx + 1} / ${searchMatchIds.length}`
                  : '0 / 0'}
              </span>
              <button
                type="button"
                disabled={searchMatchIds.length === 0}
                onClick={() => stepSearchMatch(-1)}
                aria-label="Older match"
                title="Older match"
                className={`min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-35 ${t.text}`}
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={searchMatchIds.length === 0}
                onClick={() => stepSearchMatch(1)}
                aria-label="Newer match"
                title="Newer match"
                className={`min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-35 ${t.text}`}
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowRoomStarred(true)}
            className={`min-h-[30px] px-2.5 rounded-lg border ${t.border} ${t.surface} text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 hover:brightness-95 ${t.text}`}
            title="View starred messages in this room"
          >
            <Star className="w-3 h-3 text-amber-500 fill-amber-400" />
            <span>Starred</span>
            {roomStarredMessages.length > 0 && (
              <span className="font-mono tabular-nums text-amber-500">
                {roomStarredMessages.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowSearch(false);
              setSearchQuery('');
            }}
            aria-label="Close search"
            className={`p-1 rounded-lg hover:bg-black/5 ${t.muted}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Pending Join Request Banner (Admins or authorized group members) */}
      {canApproveRequests && joinRequests.length > 0 && currentRoom && (
        <div
          className={`px-4 py-2.5 border-b ${t.border} ${t.surface} z-10 flex flex-wrap items-center justify-between gap-2.5`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <UserCheck className="w-4 h-4 text-[var(--cheza-accent,#007BFF)] shrink-0" />
            <div className="min-w-0">
              <p className={`text-xs font-bold truncate ${t.text}`}>
                {joinRequests[0].userName} wants to join
                {joinRequests.length > 1 ? ` (+${joinRequests.length - 1} more)` : ''}
              </p>
              {joinRequests[0].message && (
                <p className={`text-[11px] truncate ${t.muted}`}>{joinRequests[0].message}</p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {joinRequests.length > 1 && (
              <button
                type="button"
                onClick={() => setShowRoomInfo(true)}
                className={`min-h-[36px] px-2.5 rounded-lg border ${t.border} ${t.card} ${t.text} text-xs font-semibold`}
              >
                View all
              </button>
            )}
            <button
              type="button"
              disabled={handlingReqId === joinRequests[0].id}
              onClick={async () => {
                const reqId = joinRequests[0].id;
                setHandlingReqId(reqId);
                try {
                  await respondJoinRequest(currentRoom.id, reqId, 'approve');
                } finally {
                  setHandlingReqId(null);
                }
              }}
              className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Approve</span>
            </button>
            <button
              type="button"
              disabled={handlingReqId === joinRequests[0].id}
              onClick={async () => {
                const reqId = joinRequests[0].id;
                setHandlingReqId(reqId);
                try {
                  await respondJoinRequest(currentRoom.id, reqId, 'reject');
                } finally {
                  setHandlingReqId(null);
                }
              }}
              className={`min-h-[36px] px-2.5 rounded-lg border ${t.border} ${t.card} text-rose-500 text-xs font-semibold disabled:opacity-50`}
            >
              Decline
            </button>
          </div>
        </div>
      )}

      {/* Pinned Message Banner */}
      {pinnedMessages.length > 0 && (
        <div
          className={`px-4 py-2 border-b ${t.border} ${t.surface} z-10 flex items-center justify-between gap-3`}
        >
          <button
            onClick={() => scrollToMessage(pinnedMessages[pinnedMessages.length - 1].id)}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
          >
            <Pin className="w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)] shrink-0" />
            <div className="min-w-0">
              <span className={`text-xs font-semibold mr-1.5 ${t.text}`}>
                Pinned · {pinnedMessages[pinnedMessages.length - 1].senderUsername
                  ? `@${pinnedMessages[pinnedMessages.length - 1].senderUsername}`
                  : pinnedMessages[pinnedMessages.length - 1].senderName}:
              </span>
              <span className={`text-xs truncate ${t.muted}`}>
                {formatReplyPreview(pinnedMessages[pinnedMessages.length - 1])}
              </span>
            </div>
          </button>
          <button
            onClick={() => togglePin(pinnedMessages[pinnedMessages.length - 1].id)}
            aria-label="Unpin message"
            className={`min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-black/5 ${t.muted}`}
          >
            <PinOff className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Message Feed */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden px-3 sm:px-6 py-3 sm:py-6 z-10 scroll-smooth relative"
        onClick={() => {
          setContextMenu(null);
          setMobileActionMsgId(null);
          setShowAttachMenu(false);
          setShowSoundboard(false);
          setShowEmojiPicker(false);
          setShowGifPicker(false);
          setReactionPickerId(null);
        }}
      >
        {displayedMessages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full animate-pop-in">
            {isLoadingRoom ? (
              <div className={`px-5 py-4 rounded-2xl ${t.card} border ${t.border} shadow-sm flex items-center gap-3`}>
                <Loader2 className="w-5 h-5 animate-spin text-[var(--cheza-accent,#007BFF)] shrink-0" />
                <span className={`text-sm font-medium ${t.text}`}>Loading conversation...</span>
              </div>
            ) : searchQuery.trim() ? (
              <p className={`text-sm ${t.muted}`}>No messages match "{searchQuery}".</p>
            ) : currentRoom?.isDirect ? (
              <div className={`p-6 rounded-3xl ${t.card} border ${t.border} text-center shadow-sm max-w-sm w-full`}>
                <div className="w-12 h-12 bg-blue-500/10 text-[var(--cheza-accent,#007BFF)] rounded-2xl flex items-center justify-center mx-auto mb-4">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <h3 className={`text-lg font-bold mb-1.5 ${t.text}`}>Say hello to {currentRoom.name}</h3>
                <p className={`text-xs ${t.muted} leading-relaxed`}>
                  This is your private friend chat. Each message disappears 48 hours after it is sent.
                </p>
              </div>
            ) : (
              <div className={`p-7 rounded-3xl ${t.card} border ${t.border} text-center shadow-sm max-w-sm w-full`}>
                <div className="w-12 h-12 bg-blue-500/10 text-[var(--cheza-accent,#007BFF)] rounded-2xl flex items-center justify-center mx-auto mb-4">
                  <Copy className="w-5 h-5" />
                </div>
                <h3 className={`text-lg font-bold mb-1.5 ${t.text}`}>Invite others to this room</h3>
                <p className={`text-xs ${t.muted} mb-5 leading-relaxed`}>
                  Share this code so friends can join immediately, or start posting messages, files, voice notes, and polls.
                </p>

                <button
                  onClick={handleCopyCode}
                  className={`w-full p-4 rounded-2xl ${t.surface} border ${t.border} hover:border-[var(--cheza-accent,#007BFF)] transition-colors mb-3`}
                >
                  <span className={`font-mono font-bold text-2xl tracking-[0.2em] ${t.text}`}>
                    {currentRoom?.id}
                  </span>
                </button>

                <button
                  onClick={handleCopyCode}
                  className="w-full min-h-[44px] py-2.5 px-4 bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? 'Code copied' : 'Copy invite code'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {timelineItems.map((item, idx) => {
          const msg = item.msg;
          const prevMsg = idx > 0 ? timelineItems[idx - 1].msg : null;
          const nextMsg = idx < timelineItems.length - 1 ? timelineItems[idx + 1].msg : null;
          const showDateDivider =
            idx === 0 ||
            Boolean(
              prevMsg &&
                new Date(prevMsg.timestamp).toDateString() !==
                  new Date(msg.timestamp).toDateString()
            );
          const dateDividerEl = showDateDivider ? (
            <div className="flex items-center justify-center gap-3 py-3 select-none">
              <span className={`h-px flex-1 max-w-[84px] ${t.isDark ? 'bg-white/10' : 'bg-slate-200'}`} />
              <span
                className={`px-3 py-1 rounded-full border ${t.border} ${t.surface} text-[11px] font-semibold tracking-tight ${t.muted}`}
              >
                {formatMessageDateDivider(msg.timestamp)}
              </span>
              <span className={`h-px flex-1 max-w-[84px] ${t.isDark ? 'bg-white/10' : 'bg-slate-200'}`} />
            </div>
          ) : null;

          const itemKey = item.collapsedCalls?.[0]?.msg.id || msg.id;

          if (msg.type === MessageType.SYSTEM) {
            return (
              <React.Fragment key={itemKey}>
                {dateDividerEl}
                <div id={`msg-${msg.id}`} className="flex justify-center py-2">
                  <span className={`px-3 py-1 rounded-xl ${t.surface} border ${t.border} text-[11px] font-medium ${t.muted}`}>
                    {msg.content}
                  </span>
                </div>
              </React.Fragment>
            );
          }
          const isSamePrev = Boolean(
            prevMsg &&
              prevMsg.type !== MessageType.SYSTEM &&
              !prevMsg.isDeleted &&
              !msg.isDeleted &&
              prevMsg.senderId === msg.senderId &&
              msg.timestamp - prevMsg.timestamp < 3 * 60 * 1000
          );
          const isSameNext = Boolean(
            nextMsg &&
              nextMsg.type !== MessageType.SYSTEM &&
              !nextMsg.isDeleted &&
              !msg.isDeleted &&
              nextMsg.senderId === msg.senderId &&
              nextMsg.timestamp - msg.timestamp < 3 * 60 * 1000
          );

          const isMe = msg.senderId === currentUser?.id;
          const senderLabel = msg.senderUsername ? `@${msg.senderUsername}` : msg.senderName;
          const senderAvatar =
            currentRoom?.directParticipant?.id === msg.senderId
              ? currentRoom.directParticipant.avatarUrl ||
                getDefaultAvatarUrl(currentRoom.directParticipant.username || currentRoom.directParticipant.id || msg.senderName)
              : onlineUsers.find((user) => user.id === msg.senderId)?.avatarUrl ||
                roomMembers.find((member) => member.id === msg.senderId)?.avatarUrl ||
                (!msg.isBot ? getDefaultAvatarUrl(msg.senderUsername || msg.senderId || msg.senderName) : undefined);

          const shouldAnimateEnter = !prefersReducedMotion && !initialAnimatedIdsRef.current.has(msg.id);

          const otherReceipts = isMe
            ? readReceipts.filter((receipt) => receipt.userId !== currentUser?.id)
            : [];
          const isPending = msg.status === MessageStatus.PENDING;
          const hasRead = otherReceipts.some((receipt) => receipt.lastReadAt >= msg.timestamp);
          const hasDelivered = otherReceipts.some((receipt) => receipt.lastDeliveredAt >= msg.timestamp);
          const readByCount = otherReceipts.filter((receipt) => receipt.lastReadAt >= msg.timestamp).length;
          const repliedMsg = msg.replyTo ? messages.find((m) => m.id === msg.replyTo) : null;
          const reactionEntries = Object.entries(msg.reactions || {}) as [string, string[]][];
          const expiryRemaining = msg.expiresAt ? msg.expiresAt - nowTick : 0;
          const canForward =
            !msg.isDeleted &&
            !msg.meta?.file?.viewOnceId &&
            msg.type !== MessageType.DUEL &&
            msg.type !== MessageType.TIMER;

          const bubbleCornerClass = isMe
            ? `${isSamePrev ? 'rounded-tr-md' : 'rounded-tr-sm'} ${isSameNext ? 'rounded-br-md' : ''}`
            : `${isSamePrev ? 'rounded-tl-md' : 'rounded-tl-sm'} ${isSameNext ? 'rounded-bl-md' : ''}`;

          const isMobileActionsOpen = mobileActionMsgId === msg.id;
          const isSwiping = swipeReplyState?.msgId === msg.id;
          const swipeOffset = isSwiping ? swipeReplyState.offset : 0;
          const swipeReady = isSwiping && swipeOffset <= -52;
          const isMediaType =
            !msg.isDeleted &&
            !msg.isSpoiler &&
            (msg.type === MessageType.IMAGE ||
              msg.type === MessageType.GIF ||
              msg.type === MessageType.VIDEO);
          const mediaCaption = isMediaType ? msg.meta?.caption?.trim() : '';
          const hasFloatingMediaMeta =
            isMediaType &&
            (msg.type === MessageType.IMAGE || msg.type === MessageType.GIF) &&
            !mediaCaption;
          const canSaveVault =
            !msg.isDeleted &&
            !msg.meta?.file?.viewOnceId &&
            (msg.type === MessageType.IMAGE ||
              msg.type === MessageType.VIDEO ||
              msg.type === MessageType.GIF ||
              msg.type === MessageType.FILE ||
              (msg.type === MessageType.TEXT && /https?:\/\/[^\s<>"'`]+/.test(msg.content)));

          const isStarred = starredMessageIds.has(msg.id);

          return (
            <React.Fragment key={itemKey}>
              {dateDividerEl}
              <motion.div
                id={`msg-${msg.id}`}
                initial={shouldAnimateEnter ? { opacity: 0, y: 10, scale: 0.98 } : false}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className={`relative flex w-full ${isMe ? 'justify-end' : 'justify-start'} ${
                  isSamePrev ? 'mt-1' : idx === 0 ? '' : 'mt-3.5'
                } group/msg`}
              >
              {isSwiping && swipeOffset < -8 && !msg.isDeleted && (
                <div
                  aria-hidden="true"
                  className={`sm:hidden absolute right-1 top-1/2 w-8 h-8 rounded-full flex items-center justify-center transition-colors pointer-events-none ${
                    swipeReady
                      ? 'bg-[var(--cheza-accent,#007BFF)] text-white shadow-md'
                      : `${t.surface} border ${t.border} ${t.muted}`
                  }`}
                  style={{
                    opacity: Math.min(1, Math.abs(swipeOffset) / 48),
                    transform: `translateY(-50%) scale(${0.75 + 0.25 * Math.min(1, Math.abs(swipeOffset) / 52)})`,
                  }}
                >
                  <Reply className="w-4 h-4" />
                </div>
              )}

              <div
                style={{
                  transform: isSwiping ? `translateX(${swipeOffset}px)` : undefined,
                  WebkitTouchCallout: 'none',
                }}
                className={`max-w-[85%] sm:max-w-[70%] flex flex-col ${
                  isMe ? 'items-end' : 'items-start'
                } select-none sm:select-text ${isSwiping ? '' : 'transition-transform duration-150'}`}
                onTouchStart={(e) => {
                  if (e.touches.length !== 1) return;
                  const target = e.target as HTMLElement | null;
                  if (target?.closest('input, audio, video')) return;
                  if (touchGestureRef.current?.longPressTimer) {
                    window.clearTimeout(touchGestureRef.current.longPressTimer);
                  }
                  const touch = e.touches[0];
                  const gesture = {
                    msgId: msg.id,
                    startX: touch.clientX,
                    startY: touch.clientY,
                    mode: 'pending' as 'pending' | 'swipe' | 'scroll' | 'longpress',
                    longPressTimer: null as number | null,
                  };
                  gesture.longPressTimer = window.setTimeout(() => {
                    if (touchGestureRef.current !== gesture || gesture.mode !== 'pending') return;
                    gesture.mode = 'longpress';
                    gesture.longPressTimer = null;
                    lastTouchLongPressRef.current = Date.now();
                    setMobileActionMsgId(msg.id);
                    setReactionPickerId(null);
                    setContextMenu(null);
                    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                      navigator.vibrate(15);
                    }
                  }, 420);
                  touchGestureRef.current = gesture;
                }}
                onTouchMove={(e) => {
                  const gesture = touchGestureRef.current;
                  if (!gesture || gesture.msgId !== msg.id || e.touches.length !== 1) return;
                  const touch = e.touches[0];
                  const dx = touch.clientX - gesture.startX;
                  const dy = touch.clientY - gesture.startY;

                  if (gesture.mode === 'pending') {
                    if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
                      if (gesture.longPressTimer) {
                        window.clearTimeout(gesture.longPressTimer);
                        gesture.longPressTimer = null;
                      }
                      gesture.mode = 'scroll';
                      return;
                    }
                    if (dx < -12 && Math.abs(dx) > Math.abs(dy) * 1.25) {
                      if (gesture.longPressTimer) {
                        window.clearTimeout(gesture.longPressTimer);
                        gesture.longPressTimer = null;
                      }
                      if (msg.isDeleted) {
                        gesture.mode = 'scroll';
                        return;
                      }
                      gesture.mode = 'swipe';
                    } else if (Math.hypot(dx, dy) > 12) {
                      if (gesture.longPressTimer) {
                        window.clearTimeout(gesture.longPressTimer);
                        gesture.longPressTimer = null;
                      }
                      gesture.mode = 'scroll';
                      return;
                    }
                  }

                  if (gesture.mode === 'swipe') {
                    const raw = Math.min(0, dx + 12);
                    const damped = raw < -56 ? -56 + (raw + 56) * 0.35 : raw;
                    const offset = Math.max(-76, Math.min(0, damped));
                    const next = { msgId: msg.id, offset };
                    swipeOffsetRef.current = next;
                    setSwipeReplyState(next);
                  }
                }}
                onTouchEnd={() => {
                  const gesture = touchGestureRef.current;
                  if (gesture?.longPressTimer) {
                    window.clearTimeout(gesture.longPressTimer);
                  }
                  if (
                    gesture?.mode === 'swipe' &&
                    !msg.isDeleted &&
                    swipeOffsetRef.current?.msgId === msg.id &&
                    swipeOffsetRef.current.offset <= -52
                  ) {
                    handleReply(msg);
                    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                      navigator.vibrate(12);
                    }
                    window.setTimeout(() => textareaRef.current?.focus(), 40);
                  }
                  touchGestureRef.current = null;
                  swipeOffsetRef.current = null;
                  setSwipeReplyState(null);
                }}
                onTouchCancel={() => {
                  const gesture = touchGestureRef.current;
                  if (gesture?.longPressTimer) {
                    window.clearTimeout(gesture.longPressTimer);
                  }
                  touchGestureRef.current = null;
                  swipeOffsetRef.current = null;
                  setSwipeReplyState(null);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  const isTouchContext =
                    Date.now() - lastTouchLongPressRef.current < 1200 ||
                    (typeof window !== 'undefined' &&
                      typeof window.matchMedia === 'function' &&
                      window.matchMedia('(pointer: coarse)').matches);
                  if (isTouchContext) {
                    setMobileActionMsgId(msg.id);
                    setContextMenu(null);
                    return;
                  }
                  setContextMenu({ x: e.clientX, y: e.clientY, msg });
                }}
              >
                <div
                  className={`relative ${isMediaType ? 'p-[3px]' : 'px-4 py-3'} rounded-2xl transition-shadow duration-300 ${
                    isMe ? t.bubbleMe : t.bubbleThem
                  } ${bubbleCornerClass} ${
                    highlightedMsgId === msg.id || activeSearchMatchId === msg.id
                      ? 'ring-2 ring-amber-400 shadow-lg'
                      : isMobileActionsOpen
                        ? 'ring-2 ring-[var(--cheza-accent-glow)] shadow-md sm:ring-0 sm:shadow-none'
                        : ''
                  }`}
                  style={
                    isMe && currentRoom?.accentColor
                      ? { backgroundColor: effectiveAccentHex, color: '#ffffff' }
                      : isMe && effectiveAccentHex && (theme === 'light' || theme === 'dark' || theme === 'amoled')
                        ? { backgroundColor: effectiveAccentHex, color: '#ffffff' }
                        : undefined
                  }
                >
                  {!isMe && !isSamePrev && (
                    <div className={`flex items-center gap-1.5 ${isMediaType ? 'px-2.5 pt-1.5 pb-1' : 'mb-1'}`}>
                      {msg.isBot && msg.botType && (
                        <BotIcon type={msg.botType} className="w-3.5 h-3.5 text-emerald-500" />
                      )}
                      <button
                        type="button"
                        onClick={() => !msg.isBot && setSelectedProfileId(msg.senderId)}
                        disabled={msg.isBot}
                        aria-label={`View ${senderLabel}'s profile`}
                        className={`flex items-center gap-1.5 text-xs font-semibold disabled:cursor-default ${
                          msg.isBot
                            ? 'text-emerald-500'
                            : theme === 'matrix'
                              ? 'text-emerald-300'
                              : 'text-[var(--cheza-accent,#007BFF)]'
                        }`}
                      >
                        {senderAvatar ? (
                          <img
                            src={senderAvatar}
                            width={20}
                            height={20}
                            alt=""
                            className="w-5 h-5 rounded-full object-cover bg-slate-200"
                          />
                        ) : (
                          <UserRound className="w-4 h-4" />
                        )}
                        {senderLabel}
                      </button>
                    </div>
                  )}

                  {repliedMsg && (
                    <button
                      type="button"
                      onClick={() => scrollToMessage(repliedMsg.id)}
                      className={`w-full text-left ${isMediaType ? 'mb-1 px-2.5 py-1.5 rounded-[12px]' : 'mb-2 px-3 py-2 rounded-xl'} border transition-colors block ${
                        isMe
                          ? 'bg-black/15 hover:bg-black/25 border-white/20 text-white'
                          : `bg-black/5 dark:bg-white/5 hover:bg-black/10 border-black/10 dark:border-white/10 ${t.text}`
                      }`}
                    >
                      <p className="text-[11px] font-bold flex items-center gap-1 opacity-90 truncate">
                        <Reply className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          {repliedMsg.senderUsername ? `@${repliedMsg.senderUsername}` : repliedMsg.senderName}
                        </span>
                      </p>
                      <p className="text-xs opacity-80 truncate mt-0.5">
                        {formatReplyPreview(repliedMsg)}
                      </p>
                    </button>
                  )}

                  <div className="relative">
                    {renderMessageContent(msg, isMe, item.collapsedCalls)}

                    {hasFloatingMediaMeta && (
                      <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-sm text-white flex items-center gap-1 shadow-sm">
                        {msg.expiresAt && msg.expiresAt > nowTick && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-mono tabular-nums">
                            <Clock className="w-2.5 h-2.5" />
                            <span>
                              {expiryRemaining < 60000
                                ? `${Math.max(1, Math.ceil(expiryRemaining / 1000))}s`
                                : expiryRemaining < 3600000
                                  ? `${Math.ceil(expiryRemaining / 60000)}m`
                                  : expiryRemaining < 86400000
                                    ? `${Math.ceil(expiryRemaining / 3600000)}h`
                                    : `${Math.ceil(expiryRemaining / 86400000)}d`}
                            </span>
                          </span>
                        )}
                        {msg.e2eeEncrypted && !msg.e2eeError && (
                          <Lock className="w-2.5 h-2.5 opacity-80" aria-label="End-to-end encrypted" />
                        )}
                        {isStarred && (
                          <Star
                            className="w-2.5 h-2.5 text-amber-400 fill-amber-400"
                            aria-label="Starred message"
                          />
                        )}
                        {msg.isPinned && <Pin className="w-2.5 h-2.5" />}
                        <span className="text-[10px] font-mono tabular-nums">
                          {new Date(msg.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {isMe && !msg.isDeleted && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMessageInfoMsg(msg);
                            }}
                            aria-label={
                              isPending
                                ? 'Sending'
                                : hasRead
                                  ? currentRoom?.isDirect
                                    ? 'Read'
                                    : `Read by ${readByCount}`
                                  : hasDelivered
                                    ? 'Delivered'
                                    : 'Sent'
                            }
                            className="inline-flex items-center hover:opacity-100 transition-opacity"
                          >
                            {isPending ? (
                              <Clock className="w-3 h-3" />
                            ) : hasRead ? (
                              <CheckCheck className="w-3 h-3 text-emerald-300" strokeWidth={2.5} />
                            ) : hasDelivered ? (
                              <CheckCheck className="w-3 h-3" />
                            ) : (
                              <Check className="w-3 h-3" />
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {mediaCaption && (
                    <p className="whitespace-pre-wrap leading-snug text-sm font-medium break-words px-2.5 pt-2">
                      {renderTextWithMentions(mediaCaption, isMe, activeSearchQuery)}
                    </p>
                  )}

                  {!hasFloatingMediaMeta && (
                    <div
                      className={`${
                        isMediaType ? 'px-2.5 pt-1 pb-1' : 'mt-1.5'
                      } flex items-center justify-end gap-1.5`}
                    >
                      {msg.expiresAt && msg.expiresAt > nowTick && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] opacity-75 font-mono tabular-nums">
                          <Clock className="w-2.5 h-2.5" />
                          <span>
                            {expiryRemaining < 60000
                              ? `${Math.max(1, Math.ceil(expiryRemaining / 1000))}s`
                              : expiryRemaining < 3600000
                                ? `${Math.ceil(expiryRemaining / 60000)}m`
                                : expiryRemaining < 86400000
                                  ? `${Math.ceil(expiryRemaining / 3600000)}h`
                                  : `${Math.ceil(expiryRemaining / 86400000)}d`}
                          </span>
                        </span>
                      )}
                      {msg.e2eeEncrypted && !msg.e2eeError && (
                        <Lock className="w-2.5 h-2.5 opacity-65" aria-label="End-to-end encrypted" />
                      )}
                      {isStarred && (
                        <Star
                          className="w-3 h-3 text-amber-400 fill-amber-400"
                          aria-label="Starred message"
                        />
                      )}
                      {msg.isPinned && <Pin className="w-3 h-3 opacity-75" />}
                      <span className="text-[11px] opacity-70 font-mono tabular-nums">
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {isMe && !msg.isDeleted && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMessageInfoMsg(msg);
                          }}
                          aria-label={
                            isPending
                              ? 'Sending'
                              : hasRead
                                ? currentRoom?.isDirect
                                  ? 'Read'
                                  : `Read by ${readByCount}`
                                : hasDelivered
                                  ? 'Delivered'
                                  : 'Sent'
                          }
                          title={
                            isPending
                              ? 'Sending...'
                              : hasRead
                                ? currentRoom?.isDirect
                                  ? 'Read · Tap for message info'
                                  : `Read by ${readByCount} · Tap for info`
                                : hasDelivered
                                  ? 'Delivered · Tap for message info'
                                  : 'Sent · Tap for message info'
                          }
                          className="inline-flex items-center hover:opacity-100 transition-opacity"
                        >
                          {isPending ? (
                            <Clock className="w-3.5 h-3.5 opacity-75" />
                          ) : hasRead ? (
                            <CheckCheck className="w-3.5 h-3.5 text-emerald-300" strokeWidth={2.5} />
                          ) : hasDelivered ? (
                            <CheckCheck className="w-3.5 h-3.5 opacity-80" />
                          ) : (
                            <Check className="w-3.5 h-3.5 opacity-80" />
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div
                  className={`mt-1 flex-wrap items-center gap-1 transition-opacity ${
                    isMobileActionsOpen
                      ? 'flex opacity-100 animate-pop-in'
                      : 'hidden sm:flex sm:opacity-0 sm:group-hover/msg:opacity-100 focus-within:opacity-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      handleReply(msg);
                    }}
                    disabled={msg.isDeleted}
                    aria-label="Reply to message"
                    className={`min-w-[36px] min-h-[36px] px-2 rounded-lg flex items-center justify-center gap-1 ${t.muted} hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-40`}
                  >
                    <Reply className="w-3.5 h-3.5" />
                    <span className="text-[10px] font-medium">Reply</span>
                  </button>
                  {!msg.isDeleted && (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setReactionPickerId((id) => (id === msg.id ? null : msg.id));
                        }}
                        aria-label="React to message"
                        aria-expanded={reactionPickerId === msg.id}
                        className={`min-w-[36px] min-h-[36px] px-2 rounded-lg flex items-center justify-center gap-1 ${t.muted} hover:bg-black/5 dark:hover:bg-white/5`}
                      >
                        <Heart className="w-3.5 h-3.5" />
                        <span className="text-[10px] font-medium">React</span>
                      </button>
                      {reactionPickerId === msg.id && (
                        <div
                          className={`absolute bottom-full ${
                            isMe ? 'right-0' : 'left-0'
                          } z-30 mb-1 flex items-center gap-0.5 p-1 rounded-xl ${t.card} border ${t.border} shadow-lg`}
                        >
                          {REACTION_ITEMS.map((item) => (
                            <button
                              key={item.key}
                              type="button"
                              aria-label={item.label}
                              title={item.label}
                              onClick={(event) => {
                                event.stopPropagation();
                                addReaction(msg.id, item.key);
                                setReactionPickerId(null);
                                setMobileActionMsgId(null);
                              }}
                              className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5"
                            >
                              <ReactionIcon reactionKey={item.key} className="w-4 h-4" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {canForward && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setMobileActionMsgId(null);
                        setForwardMsg(msg);
                      }}
                      aria-label="Forward message"
                      className={`min-w-[36px] min-h-[36px] px-2 rounded-lg flex items-center justify-center gap-1 ${t.muted} hover:bg-black/5 dark:hover:bg-white/5`}
                    >
                      <Forward className="w-3.5 h-3.5" />
                      <span className="text-[10px] font-medium">Forward</span>
                    </button>
                  )}
                  {!msg.isDeleted && msg.type === MessageType.TEXT && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleShareMessage(msg);
                      }}
                      aria-label="Share message"
                      className={`min-w-[36px] min-h-[36px] px-2 rounded-lg flex items-center justify-center gap-1 ${t.muted} hover:bg-black/5 dark:hover:bg-white/5`}
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span className="text-[10px] font-medium">Share</span>
                    </button>
                  )}
                  {!msg.isDeleted && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setMobileActionMsgId(null);
                        if (currentRoom?.id) {
                          toggleStarMessage(currentRoom.id, msg.id).catch(() => {});
                        }
                      }}
                      aria-label={isStarred ? 'Unstar message' : 'Star message'}
                      className={`min-w-[36px] min-h-[36px] px-2 rounded-lg flex items-center justify-center gap-1 ${
                        isStarred ? 'text-amber-500' : t.muted
                      } hover:bg-black/5 dark:hover:bg-white/5`}
                    >
                      <Star className={`w-3.5 h-3.5 ${isStarred ? 'fill-amber-400' : ''}`} />
                      <span className="text-[10px] font-medium">{isStarred ? 'Starred' : 'Star'}</span>
                    </button>
                  )}
                  {canSaveVault && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setMobileActionMsgId(null);
                        handleSaveMessageToVault(msg);
                      }}
                      aria-label="Save to room resources"
                      className={`min-w-[36px] min-h-[36px] px-2 rounded-lg flex items-center justify-center gap-1 ${t.muted} hover:bg-black/5 dark:hover:bg-white/5`}
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      <span className="text-[10px] font-medium">Save</span>
                    </button>
                  )}
                  {isMobileActionsOpen && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        const rect = event.currentTarget.getBoundingClientRect();
                        setMobileActionMsgId(null);
                        setContextMenu({ x: rect.left, y: rect.top, msg });
                      }}
                      aria-label="More message actions"
                      className={`sm:hidden min-w-[36px] min-h-[36px] px-2 rounded-lg flex items-center justify-center ${t.muted} hover:bg-black/5 dark:hover:bg-white/5`}
                    >
                      <MoreVertical className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {reactionEntries.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {reactionEntries.map(([key, userIds]) => (
                      <button
                        key={key}
                        onClick={() => addReaction(msg.id, key)}
                        className={`px-2 py-1 rounded-lg border ${t.border} ${t.card} flex items-center gap-1.5 hover:opacity-80 transition-opacity`}
                      >
                        <ReactionIcon reactionKey={key} className="w-3.5 h-3.5" />
                        <span className={`text-xs font-mono tabular-nums ${t.text}`}>
                          {userIds.length}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
            </React.Fragment>
          );
        })}

        <AnimatePresence>
          {Object.values(typingUsers).length > 0 && (
            <motion.div
              key="typing-indicator"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.16 }}
              className={`mt-2 px-3 py-2 inline-flex items-center gap-2 rounded-2xl ${t.surface} border ${t.border} text-xs ${t.muted}`}
            >
              <span className="inline-flex items-center gap-1" aria-hidden="true">
                {[0, 1, 2].map((dot) => (
                  <motion.span
                    key={dot}
                    className="w-1.5 h-1.5 rounded-full bg-[var(--cheza-accent,#007BFF)]"
                    animate={{ y: [0, -3.5, 0], opacity: [0.45, 1, 0.45] }}
                    transition={{
                      duration: 0.9,
                      repeat: Infinity,
                      delay: dot * 0.16,
                      ease: 'easeInOut',
                    }}
                  />
                ))}
              </span>
              <span>{Object.values(typingUsers).join(', ')} typing</span>
            </motion.div>
          )}
        </AnimatePresence>
        <div ref={messagesEndRef} />
      </div>

      {/* Scroll to Latest Floating Button */}
      {hasUnreadBelow && (
        <button
          onClick={() => scrollToBottom('smooth')}
          className="absolute bottom-24 right-5 z-30 min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold shadow-lg flex items-center gap-1.5 hover:brightness-110 transition-colors"
        >
          <ArrowDown className="w-4 h-4" />
          <span>New messages</span>
        </button>
      )}

      {/* Context Menu */}
      {contextMenu && (
        <div
          className={`fixed z-[100] ${t.card} shadow-xl rounded-2xl p-1.5 border ${t.border} animate-pop-in min-w-[205px]`}
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 220),
            top: Math.min(contextMenu.y, window.innerHeight - 330),
          }}
        >
          {!contextMenu.msg.isDeleted && (
            <div className={`flex items-center justify-between px-1.5 py-1.5 border-b ${t.border} mb-1`}>
              {REACTION_ITEMS.map((item) => (
                <button
                  key={item.key}
                  aria-label={item.label}
                  onClick={() => {
                    addReaction(contextMenu.msg.id, item.key);
                    setContextMenu(null);
                  }}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5 rounded-lg transition-colors"
                >
                  <ReactionIcon reactionKey={item.key} className="w-4 h-4" />
                </button>
              ))}
            </div>
          )}
          {!contextMenu.msg.isDeleted && (
            <button
              onClick={() => {
                togglePin(contextMenu.msg.id);
                setContextMenu(null);
              }}
              className={`w-full text-left px-3 py-2.5 text-xs font-medium ${t.text} hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors flex items-center gap-2.5`}
            >
              {contextMenu.msg.isPinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
              <span>{contextMenu.msg.isPinned ? 'Unpin' : 'Pin message'}</span>
            </button>
          )}
          {!contextMenu.msg.isDeleted && (
            <button
              onClick={() => {
                if (currentRoom?.id) {
                  toggleStarMessage(currentRoom.id, contextMenu.msg.id).catch(() => {});
                }
                setContextMenu(null);
              }}
              className={`w-full text-left px-3 py-2.5 text-xs font-medium ${t.text} hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors flex items-center gap-2.5`}
            >
              <Star
                className={`w-4 h-4 ${
                  starredMessageIds.has(contextMenu.msg.id)
                    ? 'text-amber-500 fill-amber-400'
                    : ''
                }`}
              />
              <span>
                {starredMessageIds.has(contextMenu.msg.id) ? 'Unstar message' : 'Star message'}
              </span>
            </button>
          )}
          <button
            onClick={() => handleReply(contextMenu.msg)}
            className={`w-full text-left px-3 py-2.5 text-xs font-medium ${t.text} hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors flex items-center gap-2.5`}
          >
            <Reply className="w-4 h-4" />
            <span>Reply</span>
          </button>
          {!contextMenu.msg.isDeleted && contextMenu.msg.type === MessageType.TEXT && (
            <button
              onClick={() => handleCopyText(contextMenu.msg)}
              className={`w-full text-left px-3 py-2.5 text-xs font-medium ${t.text} hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors flex items-center gap-2.5`}
            >
              <Copy className="w-4 h-4" />
              <span>Copy text</span>
            </button>
          )}
          {!contextMenu.msg.isDeleted &&
            !contextMenu.msg.meta?.file?.viewOnceId &&
            contextMenu.msg.type !== MessageType.DUEL &&
            contextMenu.msg.type !== MessageType.TIMER && (
              <button
                onClick={() => {
                  setForwardMsg(contextMenu.msg);
                  setContextMenu(null);
                }}
                className={`w-full text-left px-3 py-2.5 text-xs font-medium ${t.text} hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors flex items-center gap-2.5`}
              >
                <Forward className="w-4 h-4" />
                <span>Forward</span>
              </button>
            )}
          {!contextMenu.msg.isDeleted && contextMenu.msg.type === MessageType.TEXT && (
            <button
              onClick={() => handleShareMessage(contextMenu.msg)}
              className={`w-full text-left px-3 py-2.5 text-xs font-medium ${t.text} hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors flex items-center gap-2.5`}
            >
              <Share2 className="w-4 h-4" />
              <span>Share</span>
            </button>
          )}
          {!contextMenu.msg.isDeleted &&
            !contextMenu.msg.e2eeEncrypted &&
            !contextMenu.msg.meta?.file?.viewOnceId &&
            contextMenu.msg.type === MessageType.IMAGE &&
            (contextMenu.msg.meta?.file?.url || contextMenu.msg.content) && (
              <button
                onClick={() => {
                  const targetMsg = contextMenu.msg;
                  setContextMenu(null);
                  setImageToEdit({
                    id: targetMsg.id,
                    content: targetMsg.meta?.file?.url || targetMsg.content,
                  });
                }}
                className={`w-full text-left px-3 py-2.5 text-xs font-medium ${t.text} hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors flex items-center gap-2.5`}
              >
                <Wand2 className="w-4 h-4" />
                <span>Edit image with AI</span>
              </button>
            )}
          {!contextMenu.msg.isDeleted &&
            !contextMenu.msg.meta?.file?.viewOnceId &&
            (contextMenu.msg.type === MessageType.IMAGE ||
              contextMenu.msg.type === MessageType.VIDEO ||
              contextMenu.msg.type === MessageType.GIF ||
              contextMenu.msg.type === MessageType.FILE ||
              (contextMenu.msg.type === MessageType.TEXT &&
                /https?:\/\/[^\s<>"'`]+/.test(contextMenu.msg.content))) && (
              <button
                onClick={() => {
                  const targetMsg = contextMenu.msg;
                  setContextMenu(null);
                  handleSaveMessageToVault(targetMsg);
                }}
                className={`w-full text-left px-3 py-2.5 text-xs font-medium ${t.text} hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors flex items-center gap-2.5`}
              >
                <BookmarkPlus className="w-4 h-4" />
                <span>Save to resources</span>
              </button>
            )}
          {contextMenu.msg.senderId === currentUser?.id && !contextMenu.msg.isDeleted && (
            <button
              onClick={() => {
                setMessageInfoMsg(contextMenu.msg);
                setContextMenu(null);
              }}
              className={`w-full text-left px-3 py-2.5 text-xs font-medium ${t.text} hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors flex items-center gap-2.5`}
            >
              <Info className="w-4 h-4" />
              <span>Message info</span>
            </button>
          )}
          {contextMenu.msg.senderId === currentUser?.id &&
            !contextMenu.msg.isDeleted &&
            contextMenu.msg.type === MessageType.TEXT && (
              <button
                onClick={() => handleEdit(contextMenu.msg)}
                className={`w-full text-left px-3 py-2.5 text-xs font-medium ${t.text} hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors flex items-center gap-2.5`}
              >
                <Pencil className="w-4 h-4" />
                <span>Edit</span>
              </button>
            )}
          {contextMenu.msg.senderId === currentUser?.id && !contextMenu.msg.isDeleted && (
            <button
              onClick={() => handleDelete(contextMenu.msg)}
              className="w-full text-left px-3 py-2.5 text-xs font-medium text-rose-500 hover:bg-rose-500/10 rounded-xl transition-colors flex items-center gap-2.5"
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete</span>
            </button>
          )}
        </div>
      )}

      {/* Composer */}
      <div className={`px-2 py-2 sm:px-4 sm:py-3 ${t.card} border-t ${t.border} z-20 shrink-0`}>
        {aiError && (
          <div className="mb-2.5 px-3 py-2 rounded-xl bg-rose-500/10 text-rose-500 text-xs font-medium flex justify-between items-center">
            <span>{aiError}</span>
            <button onClick={() => setAiError(null)} aria-label="Dismiss error" className="ml-2 p-1">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {activeBots.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-2.5 scrollbar-hide">
            {activeBots.map((botKey) => {
              const bot = BOTS[botKey];
              const busy = isBotThinking === botKey;
              return (
                <button
                  key={botKey}
                  onClick={() => handleTriggerBot(botKey)}
                  disabled={!!isBotThinking}
                  className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border ${t.border} ${t.surface} hover:border-[var(--cheza-accent,#007BFF)] transition-colors ${t.text} disabled:opacity-40 whitespace-nowrap`}
                >
                  {busy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <BotIcon type={botKey} className="w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)]" />
                  )}
                  <span>{busy ? 'Thinking...' : bot.name}</span>
                </button>
              );
            })}
          </div>
        )}

        {mentionSuggestions.length > 0 && (
          <div className={`mb-2 p-1.5 rounded-xl ${t.surface} border ${t.border} flex items-center gap-1.5 overflow-x-auto scrollbar-hide`}>
            {mentionSuggestions.map((member) => (
              <button
                key={member.id}
                type="button"
                onClick={() => applyMention(member.username!)}
                className={`shrink-0 px-2.5 py-1.5 rounded-lg ${t.card} border ${t.border} hover:border-[var(--cheza-accent,#007BFF)] text-xs font-semibold ${t.text} flex items-center gap-1.5`}
              >
                <span className="text-[var(--cheza-accent,#007BFF)]">@{member.username}</span>
                <span className={`font-normal ${t.muted}`}>{member.name}</span>
              </button>
            ))}
          </div>
        )}

        {slashCommands.length > 0 && (
          <div className={`mb-2 p-1.5 rounded-xl ${t.surface} border ${t.border} space-y-1`}>
            {slashCommands.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'poll') {
                    setInputText('');
                    setShowPollModal(true);
                  } else if (item.id === 'trivia' || item.id === 'split') {
                    setInputText('');
                    setFunModalTab(item.id);
                    setShowFunModal(true);
                  } else if (item.id === 'duel') {
                    setInputText('');
                    launchDuel();
                  } else {
                    setInputText(item.cmd);
                  }
                }}
                className={`w-full text-left px-3 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-between gap-2 text-xs`}
              >
                <span className="font-mono font-bold text-[var(--cheza-accent,#007BFF)]">{item.cmd}</span>
                <span className={t.muted}>{item.hint}</span>
              </button>
            ))}
          </div>
        )}

        {editingId && (
          <div
            className={`mb-2.5 p-3 ${t.surface} rounded-xl border ${t.border} flex items-center justify-between gap-3 animate-slide-up`}
          >
            <div className="truncate flex-1">
              <p className="text-xs font-semibold text-amber-500">Editing message</p>
              <p className={`text-xs truncate ${t.muted}`}>
                Make changes below or cancel to restore your draft
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setInputText(currentRoom?.id ? draftsByRoomRef.current[currentRoom.id] || '' : '');
              }}
              aria-label="Cancel edit"
              className={`min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-black/5 ${t.text}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {replyTo && (
          <div
            className={`mb-2.5 p-3 ${t.surface} rounded-xl border ${t.border} flex items-center justify-between gap-3 animate-slide-up`}
          >
            <div className="truncate flex-1">
              <p className="text-xs font-semibold text-[var(--cheza-accent,#007BFF)]">
                Replying to {replyTo.senderUsername ? `@${replyTo.senderUsername}` : replyTo.senderName}
              </p>
              <p className={`text-xs truncate ${t.muted}`}>{formatReplyPreview(replyTo)}</p>
            </div>
            <button
              onClick={() => setReplyTo(null)}
              aria-label="Cancel reply"
              className={`min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-black/5 ${t.text}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {uploadProgress && (
          <div
            className={`mb-2.5 px-3.5 py-2.5 rounded-xl ${t.surface} border ${t.border} flex items-center gap-3`}
          >
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className={`font-semibold truncate ${t.text}`}>
                  Uploading {uploadProgress.name}
                </span>
                <span className="font-mono tabular-nums text-[var(--cheza-accent,#007BFF)] shrink-0">
                  {uploadProgress.percent}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[var(--cheza-accent,#007BFF)] transition-all duration-150"
                  style={{ width: `${uploadProgress.percent}%` }}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => uploadAbortRef.current?.abort()}
              aria-label="Cancel upload"
              className={`min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-black/5 ${t.muted}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {isRecording ? (
          <div
            className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl ${t.surface} border ${
              recordSwipeCancel ? 'border-amber-500/60 bg-amber-500/10' : 'border-rose-500/40'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
              </span>
              <span className={`text-xs font-mono tabular-nums shrink-0 ${t.text}`}>
                {formatSeconds(recordSeconds)} / 2:00
              </span>
              <div className="hidden sm:flex items-center gap-[2px] h-6 flex-1 max-w-[160px]" aria-hidden="true">
                {liveWaveform.map((amp, i) => (
                  <span
                    key={i}
                    style={{ height: `${Math.round(amp * 22)}px` }}
                    className="flex-1 rounded-full bg-rose-500/80 transition-all duration-75"
                  />
                ))}
              </div>
              {recordSwipeCancel && (
                <span className="text-[11px] font-semibold text-amber-500 truncate">
                  Release to cancel
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => stopVoiceRecording(true)}
                className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold ${t.muted} hover:bg-black/5`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => stopVoiceRecording(false)}
                className="min-h-[40px] px-3.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Send</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="relative flex items-end gap-1 sm:gap-2">
            {showEmojiPicker && (
              <div className="absolute bottom-14 left-0 sm:left-auto sm:right-12 z-50">
                <EmojiPickerPopover
                  theme={theme}
                  onSelectEmoji={insertEmojiAtCursor}
                  onClose={() => setShowEmojiPicker(false)}
                />
              </div>
            )}

            {showGifPicker && (
              <div className="absolute bottom-14 left-0 sm:left-auto sm:right-12 z-50">
                <GifPickerPopover
                  theme={theme}
                  authToken={authToken}
                  onSelectGif={handleSelectGif}
                  onClose={() => setShowGifPicker(false)}
                />
              </div>
            )}

            <div className="relative flex items-center gap-0.5 sm:gap-1">
              <button
                onClick={() => {
                  setShowAttachMenu(!showAttachMenu);
                  setShowSoundboard(false);
                  setShowEmojiPicker(false);
                  setShowGifPicker(false);
                }}
                aria-label="Attach or create"
                className={`min-w-[40px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors ${t.text}`}
              >
                <Paperclip className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const enabled = !isViewOnceMode;
                  setIsViewOnceMode(enabled);
                  if (enabled) {
                    setStageSaveToVault(false);
                    setStageAsSpoiler(false);
                    setIsSpoilerMode(false);
                  }
                }}
                aria-label={isViewOnceMode ? 'Turn off view-once mode' : 'Turn on view-once mode'}
                aria-pressed={isViewOnceMode}
                title="View once: photos, videos, and voice notes"
                className={`min-w-[40px] min-h-[44px] flex items-center justify-center rounded-xl transition-colors ${
                  isViewOnceMode
                    ? 'bg-violet-500/15 text-violet-500 border border-violet-500/30'
                    : `hover:bg-black/5 dark:hover:bg-white/5 ${t.text}`
                }`}
              >
                <Eye className="w-4 h-4" />
                <span className="ml-0.5 text-[9px] font-bold">1x</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowEmojiPicker((v) => !v);
                  setShowGifPicker(false);
                  setShowAttachMenu(false);
                  setShowSoundboard(false);
                }}
                aria-label="Insert emoji"
                title="Emojis"
                className={`min-w-[40px] min-h-[44px] flex items-center justify-center rounded-xl transition-colors ${
                  showEmojiPicker
                    ? 'bg-[var(--cheza-accent,#007BFF)] text-white'
                    : `hover:bg-black/5 dark:hover:bg-white/5 ${t.text}`
                }`}
              >
                <Smile className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowGifPicker((v) => !v);
                  setShowEmojiPicker(false);
                  setShowAttachMenu(false);
                  setShowSoundboard(false);
                }}
                aria-label="Search and send GIF"
                title="Send GIF"
                className={`min-w-[40px] min-h-[44px] px-1.5 flex items-center justify-center rounded-xl text-[11px] font-extrabold tracking-tight transition-colors ${
                  showGifPicker
                    ? 'bg-[var(--cheza-accent,#007BFF)] text-white'
                    : `hover:bg-black/5 dark:hover:bg-white/5 ${t.text}`
                }`}
              >
                GIF
              </button>

              <button
                type="button"
                onClick={() => {
                  setFunModalTab('trivia');
                  setShowFunModal(true);
                  setShowAttachMenu(false);
                  setShowSoundboard(false);
                  setShowEmojiPicker(false);
                  setShowGifPicker(false);
                }}
                aria-label="Group games, duels, timers and split bill"
                title="Trivia, Duel, Timer, Split Bill & Debates"
                className={`hidden md:flex min-w-[40px] min-h-[44px] items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors ${t.text}`}
              >
                <Gamepad2 className="w-5 h-5 text-[var(--cheza-accent,#007BFF)]" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowSoundboard(!showSoundboard);
                  setShowAttachMenu(false);
                  setShowEmojiPicker(false);
                  setShowGifPicker(false);
                }}
                aria-label="Soundboard drops"
                title="Soundboard"
                className={`hidden sm:flex min-w-[40px] min-h-[44px] items-center justify-center rounded-xl transition-colors ${
                  showSoundboard
                    ? 'bg-[var(--cheza-accent,#007BFF)] text-white'
                    : `hover:bg-black/5 dark:hover:bg-white/5 ${t.text}`
                }`}
              >
                <Volume2 className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() =>
                  setGhostSeconds((prev) =>
                    prev === 0 ? 60 : prev === 60 ? 600 : prev === 600 ? 3600 : 0
                  )
                }
                aria-label="Toggle disappearing message timer"
                title={
                  ghostSeconds === 0
                    ? 'Ghost Mode: Off (tap to set auto-delete timer)'
                    : `Ghost Mode: messages disappear after ${
                        ghostSeconds === 60 ? '1m' : ghostSeconds === 600 ? '10m' : '1h'
                      }`
                }
                className={`hidden sm:flex min-w-[40px] min-h-[44px] px-2 items-center justify-center gap-1 rounded-xl text-xs font-mono font-semibold transition-colors ${
                  ghostSeconds > 0
                    ? 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                    : `hover:bg-black/5 dark:hover:bg-white/5 ${t.muted}`
                }`}
              >
                <Clock className="w-4 h-4" />
                {ghostSeconds > 0 && (
                  <span className="tabular-nums">
                    {ghostSeconds === 60 ? '1m' : ghostSeconds === 600 ? '10m' : '1h'}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsSpoilerMode((prev) => !prev)}
                aria-label="Toggle spoiler cloak for next message"
                title={isSpoilerMode ? 'Spoiler cloak ON (tap to disable)' : 'Hide next text or photo as tap-to-reveal spoiler'}
                className={`hidden sm:flex min-w-[40px] min-h-[44px] items-center justify-center rounded-xl transition-colors ${
                  isSpoilerMode
                    ? 'bg-violet-500/15 text-violet-500 border border-violet-500/30'
                    : `hover:bg-black/5 dark:hover:bg-white/5 ${t.muted}`
                }`}
              >
                {isSpoilerMode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>

              {showSoundboard && (
                <div
                  className={`absolute bottom-14 left-0 ${t.card} shadow-xl rounded-2xl p-2 w-64 border ${t.border} animate-slide-up z-50`}
                >
                  <p className={`text-[11px] font-semibold px-2 py-1 ${t.muted}`}>
                    Drop a live sound cue
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 mt-1">
                    {SOUNDBOARD_EFFECTS.map((fx) => (
                      <button
                        key={fx.id}
                        type="button"
                        onClick={() => {
                          if (prefs.soundEnabled) playSoundEffect(fx.id);
                          sendSoundEffect(fx.id, fx.label);
                          setShowSoundboard(false);
                          isNearBottomRef.current = true;
                        }}
                        className={`min-h-[42px] px-2.5 py-2 rounded-xl border ${t.border} ${t.surface} hover:border-[var(--cheza-accent,#007BFF)] text-left transition-colors`}
                      >
                        <p className={`text-xs font-semibold truncate ${t.text}`}>{fx.label}</p>
                        <p className={`text-[10px] truncate ${t.muted}`}>{fx.hint}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {showAttachMenu && (
                <div
                  className={`absolute bottom-14 left-0 ${t.card} shadow-xl rounded-2xl p-1.5 w-56 border ${t.border} animate-slide-up flex flex-col z-50`}
                >
                  {[
                    { icon: ImageIcon, label: 'Photo (compressed, 10 MB max)', id: 'f-img', accept: 'image/jpeg,image/png,image/webp,image/gif', type: MessageType.IMAGE },
                    { icon: Film, label: 'Video (10 MB max)', id: 'f-vid', accept: 'video/mp4,video/webm,video/quicktime', type: MessageType.VIDEO },
                    {
                      icon: FileText,
                      label: 'Document / File (10 MB max)',
                      id: 'f-doc',
                      accept: '.pdf,.txt,.csv,.json,.zip,.docx,.xlsx,.pptx',
                      type: MessageType.FILE,
                    },
                  ].map((btn) => {
                    const Icon = btn.icon;
                    return (
                      <button
                        key={btn.id}
                        onClick={() => document.getElementById(btn.id)?.click()}
                        className={`min-h-[44px] flex items-center px-3 gap-3 hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors ${t.text}`}
                      >
                        <Icon className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                        <span className="text-xs font-medium text-left">{btn.label}</span>
                        <input
                          id={btn.id}
                          type="file"
                          multiple
                          accept={btn.accept}
                          className="hidden"
                          onChange={(e) => handleFileSelect(e, btn.type)}
                        />
                      </button>
                    );
                  })}
                  <div className={`my-1 border-t ${t.border}`} />
                  <button
                    onClick={() => {
                      setShowAttachMenu(false);
                      setShowPollModal(true);
                    }}
                    className={`min-h-[44px] flex items-center px-3 gap-3 hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors ${t.text}`}
                  >
                    <BarChart3 className="w-4 h-4 text-emerald-500" />
                    <span className="text-xs font-medium">Create poll</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowAttachMenu(false);
                      setFunModalTab('trivia');
                      setShowFunModal(true);
                    }}
                    className={`min-h-[44px] flex items-center px-3 gap-3 hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors ${t.text}`}
                  >
                    <Trophy className="w-4 h-4 text-amber-500" />
                    <span className="text-xs font-medium">Trivia & Games</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowAttachMenu(false);
                      setFunModalTab('duel');
                      setShowFunModal(true);
                    }}
                    className={`min-h-[44px] flex items-center px-3 gap-3 hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors ${t.text}`}
                  >
                    <Swords className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                    <span className="text-xs font-medium">Tic-Tac-Toe Duel</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowAttachMenu(false);
                      setFunModalTab('timer');
                      setShowFunModal(true);
                    }}
                    className={`min-h-[44px] flex items-center px-3 gap-3 hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors ${t.text}`}
                  >
                    <Timer className="w-4 h-4 text-emerald-500" />
                    <span className="text-xs font-medium">Shared Timer</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowAttachMenu(false);
                      setFunModalTab('split');
                      setShowFunModal(true);
                    }}
                    className={`min-h-[44px] flex items-center px-3 gap-3 hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors ${t.text}`}
                  >
                    <Receipt className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                    <span className="text-xs font-medium">Split a bill</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowAttachMenu(false);
                      setShowResources(true);
                    }}
                    className={`min-h-[44px] flex items-center px-3 gap-3 hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors ${t.text}`}
                  >
                    <FolderOpen className="w-4 h-4 text-amber-500" />
                    <span className="text-xs font-medium">Share resource</span>
                  </button>
                </div>
              )}
            </div>

            <div
              className={`${t.input} rounded-2xl flex-1 min-w-0 flex items-end px-3 sm:px-4 py-1 border ${t.border} focus-within:border-[var(--cheza-accent,#007BFF)] transition-colors`}
            >
              <textarea
                ref={textareaRef}
                rows={1}
                value={inputText}
                onChange={(e) => {
                  setInputText(e.target.value);
                  sendTypingSignal(true);
                  if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
                  typingTimeoutRef.current = window.setTimeout(() => sendTypingSignal(false), 1800);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                onPaste={(e) => {
                  const files = e.clipboardData?.files;
                  if (files && files.length > 0) {
                    e.preventDefault();
                    stageFilesForPreview(files);
                  }
                }}
                placeholder={
                  editingId
                    ? 'Edit message...'
                    : isSpoilerMode
                      ? 'Write a hidden spoiler message...'
                      : 'Write a message or /command...'
                }
                className={`flex-1 min-w-0 bg-transparent py-2.5 leading-5 outline-none text-sm font-medium placeholder:opacity-50 resize-none overflow-y-hidden max-h-[160px] ${t.text}`}
              />
              {inputText.trim() && (
                <button
                  type="button"
                  onClick={handlePolishDraft}
                  disabled={isPolishing}
                  aria-label="Polish message with AI"
                  className="ml-2 mb-0.5 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[var(--cheza-accent,#007BFF)] hover:bg-blue-500/10 transition-colors disabled:opacity-40 shrink-0"
                  title="Polish message"
                >
                  {isPolishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                </button>
              )}
            </div>

            {inputText.trim() ? (
              <div ref={sendOptionsMenuRef} className="relative flex items-center gap-1">
                {!editingId && showSendOptions && (
                  <div
                    role="menu"
                    aria-label="Message delivery options"
                    className="absolute right-0 bottom-full z-50 mb-2 w-60 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 shadow-xl"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleSend(undefined, 'SILENT')}
                      className="w-full min-h-[48px] px-3 rounded-xl flex items-center gap-3 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <VolumeX className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>
                        <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100">Send silently</span>
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400">Deliver without an alert sound</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleSend(undefined, 'URGENT')}
                      className="w-full min-h-[48px] px-3 rounded-xl flex items-center gap-3 text-left hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <Siren className="w-4 h-4 text-rose-500 shrink-0" />
                      <span>
                        <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100">Urgent ping</span>
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400">Bypass Quiet Hours for this message</span>
                      </span>
                    </button>
                  </div>
                )}
                {!editingId && (
                  <button
                    type="button"
                    onClick={() => setShowScheduleModal(true)}
                    aria-label="Schedule message"
                    title="Schedule message"
                    className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl ${t.text} opacity-70 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5`}
                  >
                    <Clock className="w-4 h-4" />
                  </button>
                )}
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.91 }}
                  whileHover={{ scale: 1.04 }}
                  transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                  aria-label="Send message; hold for delivery options"
                  title="Send message (hold for options)"
                  aria-haspopup="menu"
                  aria-expanded={showSendOptions}
                  onPointerDown={(event) => {
                    if (editingId) return;
                    if (event.pointerType === 'mouse' && event.button !== 0) return;
                    suppressSendClickRef.current = false;
                    clearSendHoldTimer();
                    sendHoldTimerRef.current = window.setTimeout(showSendOptionsFromHold, 500);
                  }}
                  onPointerUp={clearSendHoldTimer}
                  onPointerLeave={clearSendHoldTimer}
                  onPointerCancel={clearSendHoldTimer}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (!editingId) showSendOptionsFromHold(false);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                      event.preventDefault();
                      if (!editingId) showSendOptionsFromHold(false);
                    }
                  }}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl text-white transition-opacity hover:opacity-95"
                  style={{ backgroundColor: effectiveAccentHex || 'var(--cheza-accent, #007BFF)' }}
                  onClick={() => {
                    if (suppressSendClickRef.current) {
                      suppressSendClickRef.current = false;
                      return;
                    }
                    triggerHaptic('light');
                    handleSend();
                  }}
                >
                  <Send className="w-4 h-4" />
                </motion.button>
              </div>
            ) : (
              <button
                type="button"
                onPointerDown={(e) => {
                  pointerStartXRef.current = e.clientX;
                  recordSwipeCancelRef.current = false;
                  setRecordSwipeCancel(false);
                  holdReleaseArmedRef.current = true;
                  startVoiceRecording();
                }}
                title="Tap to record or hold & slide left to cancel (max 2 min)"
                aria-label="Record voice note"
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl ${t.surface} border ${t.border} ${t.text} hover:border-[var(--cheza-accent,#007BFF)] transition-colors touch-none`}
              >
                <Mic className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {lightboxState && (
        <ImageLightboxModal
          items={lightboxState.items}
          initialIndex={lightboxState.initialIndex}
          authToken={authToken}
          onSaveToVault={(item) =>
            handleSaveMessageToVault({
              id: item.messageId || item.id || 'media',
              roomId: currentRoom?.id || '',
              senderId: '',
              senderName: item.senderName || 'Member',
              content: item.src,
              timestamp: item.timestamp || Date.now(),
              type:
                item.kind === 'video'
                  ? MessageType.VIDEO
                  : item.kind === 'gif'
                    ? MessageType.GIF
                    : MessageType.IMAGE,
              meta: {
                caption: item.caption,
                file: {
                  name: item.fileName || item.alt || 'Shared media',
                  size: 0,
                  mimeType: item.kind === 'video' ? 'video/mp4' : 'image/png',
                  url: item.src,
                },
              },
            })
          }
          onEditWithAi={(item) =>
            setImageToEdit({
              id: item.messageId || item.id || 'media',
              content: item.src,
            })
          }
          onClose={() => setLightboxState(null)}
        />
      )}

      {/* Staged Media & File Preview Sheet */}
      {stagedAttachments.length > 0 && (() => {
        const currentStaged = stagedAttachments[activeStagedIdx] || stagedAttachments[0];
        const hasAnyImage = stagedAttachments.some((s) => s.messageType === MessageType.IMAGE);
        const hasViewOnceMedia = stagedAttachments.some(
          (s) =>
            s.messageType === MessageType.IMAGE ||
            s.messageType === MessageType.VIDEO ||
            s.messageType === MessageType.AUDIO
        );
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Preview and send media or files"
            className="fixed inset-0 z-[230] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
            onClick={() => {
              if (!isSendingStaged) clearStagedAttachments();
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`w-full sm:max-w-lg ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden animate-slide-up`}
            >
              <div className={`px-5 py-3.5 border-b ${t.border} flex items-center justify-between gap-2`}>
                <div className="min-w-0">
                  <h3 className={`text-sm font-bold truncate ${t.text}`}>
                    {stagedAttachments.length > 1
                      ? `Share ${stagedAttachments.length} items`
                      : currentStaged.messageType === MessageType.IMAGE
                        ? 'Send photo'
                        : currentStaged.messageType === MessageType.VIDEO
                          ? 'Send video'
                          : 'Share file'}
                  </h3>
                  <p className={`text-[11px] font-mono tabular-nums truncate ${t.muted}`}>
                    {currentStaged.file.name} · {formatFileSize(currentStaged.file.size)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isSendingStaged}
                    onClick={() => stageAddInputRef.current?.click()}
                    className={`min-h-[36px] px-2.5 rounded-xl border ${t.border} ${t.surface} ${t.text} text-xs font-semibold flex items-center gap-1 hover:border-[var(--cheza-accent,#007BFF)] transition-colors disabled:opacity-50`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                  <input
                    ref={stageAddInputRef}
                    type="file"
                    multiple
                    accept="image/*,video/*,.pdf,.txt,.csv,.json,.zip,.docx,.xlsx,.pptx"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        stageFilesForPreview(e.target.files, undefined, true);
                      }
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={isSendingStaged}
                    onClick={clearStagedAttachments}
                    aria-label="Discard attachments"
                    className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.text} disabled:opacity-50`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Preview Stage */}
              <div className="bg-black flex items-center justify-center max-h-[44dvh] min-h-[180px] overflow-hidden relative">
                {currentStaged.messageType === MessageType.IMAGE && currentStaged.previewUrl ? (
                  <img
                    src={currentStaged.previewUrl}
                    alt={currentStaged.file.name}
                    className="w-full h-full max-h-[44dvh] object-contain"
                  />
                ) : currentStaged.messageType === MessageType.VIDEO && currentStaged.previewUrl ? (
                  <video
                    key={currentStaged.id}
                    src={currentStaged.previewUrl}
                    controls
                    playsInline
                    className="w-full h-full max-h-[44dvh] object-contain"
                  />
                ) : (
                  <div className="py-10 px-6 flex flex-col items-center text-center text-white">
                    <div className="w-14 h-14 rounded-2xl bg-white/10 flex items-center justify-center mb-3">
                      <FileText className="w-7 h-7 text-[var(--cheza-accent,#007BFF)]" />
                    </div>
                    <p className="text-sm font-semibold max-w-xs truncate">{currentStaged.file.name}</p>
                    <p className="text-xs text-white/70 font-mono mt-1">
                      {formatFileSize(currentStaged.file.size)}
                    </p>
                  </div>
                )}
              </div>

              {/* Multi-item thumbnail strip */}
              {stagedAttachments.length > 1 && (
                <div className={`px-4 py-2.5 border-b ${t.border} ${t.surface} flex items-center gap-2 overflow-x-auto scrollbar-hide`}>
                  {stagedAttachments.map((item, idx) => (
                    <div key={item.id} className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() => setActiveStagedIdx(idx)}
                        className={`w-14 h-14 rounded-xl overflow-hidden border-2 flex items-center justify-center bg-black/20 ${
                          idx === activeStagedIdx ? 'border-[var(--cheza-accent,#007BFF)]' : 'border-transparent opacity-75'
                        }`}
                      >
                        {item.messageType === MessageType.IMAGE && item.previewUrl ? (
                          <img src={item.previewUrl} alt="" className="w-full h-full object-cover" />
                        ) : item.messageType === MessageType.VIDEO ? (
                          <Film className="w-5 h-5 text-white" />
                        ) : (
                          <FileText className={`w-5 h-5 ${t.text}`} />
                        )}
                      </button>
                      {!isSendingStaged && (
                        <button
                          type="button"
                          aria-label={`Remove ${item.file.name}`}
                          onClick={() => {
                            setStagedAttachments((prev) => {
                              const removed = prev[idx];
                              if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
                              const remaining = prev.filter((_, i) => i !== idx);
                              setActiveStagedIdx((curr) => Math.max(0, Math.min(curr, remaining.length - 1)));
                              return remaining;
                            });
                          }}
                          className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-500 text-white flex items-center justify-center shadow"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Caption + Options + Send */}
              <div className="p-4 space-y-3">
                <input
                  type="text"
                  value={currentStaged.caption}
                  disabled={isSendingStaged}
                  onChange={(e) => {
                    const val = e.target.value;
                    setStagedAttachments((prev) =>
                      prev.map((item, idx) => (idx === activeStagedIdx ? { ...item, caption: val } : item))
                    );
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isSendingStaged) {
                      e.preventDefault();
                      handleSendStagedAttachments();
                    }
                  }}
                  placeholder="Add an optional caption..."
                  className={`w-full px-3.5 py-2.5 rounded-xl text-sm font-medium ${t.input} border ${t.border} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-3">
                    {hasAnyImage && !isViewOnceMode && (
                      <label className={`inline-flex items-center gap-1.5 text-xs ${t.text} cursor-pointer`}>
                        <input
                          type="checkbox"
                          checked={stageAsSpoiler}
                          disabled={isSendingStaged}
                          onChange={(e) => setStageAsSpoiler(e.target.checked)}
                          className="rounded border-slate-300 text-[var(--cheza-accent,#007BFF)]"
                        />
                        <span>Spoiler blur</span>
                      </label>
                    )}
                    {hasViewOnceMedia && (
                      <label className={`inline-flex items-center gap-1.5 text-xs ${t.text} cursor-pointer`}>
                        <input
                          type="checkbox"
                          checked={isViewOnceMode}
                          disabled={isSendingStaged}
                          onChange={(e) => {
                            setIsViewOnceMode(e.target.checked);
                            if (e.target.checked) {
                              setStageAsSpoiler(false);
                              setStageSaveToVault(false);
                              setIsSpoilerMode(false);
                            }
                          }}
                          className="rounded border-slate-300 text-[var(--cheza-accent,#007BFF)]"
                        />
                        <span>View once</span>
                      </label>
                    )}
                    <label className={`inline-flex items-center gap-1.5 text-xs ${t.text} cursor-pointer`}>
                      <input
                        type="checkbox"
                        checked={stageSaveToVault}
                        disabled={isSendingStaged || (isViewOnceMode && hasViewOnceMedia)}
                        onChange={(e) => setStageSaveToVault(e.target.checked)}
                        className="rounded border-slate-300 text-[var(--cheza-accent,#007BFF)]"
                      />
                      <span>Save to room resources</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    disabled={isSendingStaged}
                    onClick={handleSendStagedAttachments}
                    className="min-h-[42px] px-5 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-sm font-semibold flex items-center gap-2 transition-colors disabled:opacity-60 ml-auto"
                  >
                    {isSendingStaged ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Uploading...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        <span>Send{stagedAttachments.length > 1 ? ` (${stagedAttachments.length})` : ''}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {showBotControl && <BotControl onClose={() => setShowBotControl(false)} />}
      {showNotifications && <NotificationCenter onClose={() => setShowNotifications(false)} />}
      {showResources && (
        <ResourceVaultModal
          onClose={() => setShowResources(false)}
          onOpenMedia={(item) => openMediaInViewer(item)}
          onJumpToMessage={(msgId) => {
            setShowResources(false);
            scrollToMessage(msgId);
          }}
        />
      )}
      {showPollModal && <PollModal onClose={() => setShowPollModal(false)} />}
      {showFunModal && (
        <FunActivityModal
          initialTab={funModalTab}
          onClose={() => setShowFunModal(false)}
        />
      )}
      {showRoomInfo && <RoomInfoModal onClose={() => setShowRoomInfo(false)} />}
      {showScheduleModal && currentRoom && (
        <ScheduledMessageModal
          roomId={currentRoom.id}
          roomName={currentRoom.name}
          isDirect={Boolean(currentRoom.isDirect)}
          recipient={
            currentRoom.directParticipant
              ? { id: currentRoom.directParticipant.id, name: currentRoom.directParticipant.name }
              : undefined
          }
          content={inputText.trim()}
          replyTo={replyTo?.id}
          expiresInSec={ghostSeconds > 0 ? ghostSeconds : undefined}
          isSpoiler={isSpoilerMode}
          onClose={() => setShowScheduleModal(false)}
          onScheduled={() => {
            setShowScheduleModal(false);
            setInputText('');
            if (currentRoom.id) setRoomDraft(currentRoom.id, '');
            setReplyTo(null);
            setIsSpoilerMode(false);
            sendTypingSignal(false);
            notify({ kind: 'success', title: 'Message scheduled', body: 'It will be delivered automatically.', skipInbox: true });
          }}
        />
      )}
      {selectedProfileId && currentRoom && (
        <ChatProfileModal
          roomId={currentRoom.id}
          userId={selectedProfileId}
          onClose={() => setSelectedProfileId(null)}
        />
      )}

      {/* Message Info Modal */}
      {messageInfoMsg && (
        <div
          className="fixed inset-0 z-[210] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setMessageInfoMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md ${t.card} rounded-t-3xl sm:rounded-3xl p-6 border ${t.border} shadow-2xl animate-slide-up max-h-[85vh] overflow-y-auto`}
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Info className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                <h3 className={`text-base font-bold ${t.text}`}>Message Info</h3>
              </div>
              <button
                type="button"
                onClick={() => setMessageInfoMsg(null)}
                aria-label="Close message info"
                className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.text}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className={`p-3.5 rounded-2xl ${t.surface} border ${t.border} mb-4`}>
              <p className={`text-xs font-medium line-clamp-3 ${t.text}`}>
                {formatReplyPreview(messageInfoMsg)}
              </p>
              <p className={`text-[11px] font-mono tabular-nums mt-1.5 ${t.muted}`}>
                Sent {new Date(messageInfoMsg.timestamp).toLocaleString()}
              </p>
            </div>

            <div className="space-y-2">
              {(() => {
                const others =
                  roomMembers.length > 0
                    ? roomMembers.filter((m) => m.id !== currentUser?.id)
                    : currentRoom?.directParticipant
                      ? [
                          {
                            id: currentRoom.directParticipant.id,
                            name: currentRoom.directParticipant.name,
                            username: currentRoom.directParticipant.username,
                            avatarUrl: currentRoom.directParticipant.avatarUrl,
                            isCreator: false,
                            isAdmin: false,
                          },
                        ]
                      : [];
                if (others.length === 0) {
                  return <p className={`text-xs ${t.muted}`}>No other recipients in this room yet.</p>;
                }
                return others.map((member) => {
                  const receipt = readReceipts.find((r) => r.userId === member.id);
                  const readAt =
                    receipt && receipt.lastReadAt >= messageInfoMsg.timestamp ? receipt.lastReadAt : 0;
                  const deliveredAt =
                    receipt && receipt.lastDeliveredAt >= messageInfoMsg.timestamp
                      ? receipt.lastDeliveredAt
                      : 0;
                  return (
                    <div
                      key={member.id}
                      className={`p-3 rounded-xl ${t.surface} border ${t.border} flex items-center justify-between gap-3`}
                    >
                      <div className="min-w-0">
                        <p className={`text-sm font-semibold truncate ${t.text}`}>
                          {member.username ? `@${member.username}` : member.name}
                        </p>
                        <p className={`text-[11px] font-mono tabular-nums ${t.muted}`}>
                          {readAt
                            ? `Read ${new Date(readAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                            : deliveredAt
                              ? `Delivered ${new Date(deliveredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                              : 'Sent · waiting delivery'}
                        </p>
                      </div>
                      {readAt ? (
                        <CheckCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                      ) : deliveredAt ? (
                        <CheckCheck className={`w-4 h-4 ${t.muted} shrink-0`} />
                      ) : (
                        <Check className={`w-4 h-4 ${t.muted} shrink-0`} />
                      )}
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Forward Message Modal */}
      {forwardMsg && (
        <div
          className="fixed inset-0 z-[210] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setForwardMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md ${t.card} rounded-t-3xl sm:rounded-3xl p-6 border ${t.border} shadow-2xl animate-slide-up max-h-[85vh] overflow-y-auto`}
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Forward className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                <h3 className={`text-base font-bold ${t.text}`}>Forward Message</h3>
              </div>
              <button
                type="button"
                onClick={() => setForwardMsg(null)}
                aria-label="Close forward modal"
                className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.text}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className={`p-3 rounded-2xl ${t.surface} border ${t.border} mb-4`}>
              <p className={`text-xs truncate ${t.muted}`}>{formatReplyPreview(forwardMsg)}</p>
            </div>

            <div className="space-y-2">
              {recentRooms.filter((r) => r.id !== currentRoom?.id).length === 0 ? (
                <p className={`text-xs text-center py-4 ${t.muted}`}>
                  Join another room or start a friend chat first to forward messages there.
                </p>
              ) : (
                recentRooms
                  .filter((r) => r.id !== currentRoom?.id)
                  .map((target) => {
                    const busy = forwardingRoomId === target.id;
                    return (
                      <button
                        key={target.id}
                        type="button"
                        disabled={Boolean(forwardingRoomId)}
                        onClick={async () => {
                          setForwardingRoomId(target.id);
                          try {
                            await forwardMessage(forwardMsg.id, target.id);
                            setForwardMsg(null);
                          } catch (err: any) {
                            notify({
                              kind: 'error',
                              title: 'Forward failed',
                              body: err?.message || 'Unable to forward message.',
                              skipInbox: true,
                            });
                          } finally {
                            setForwardingRoomId(null);
                          }
                        }}
                        className={`w-full min-h-[52px] px-4 py-2.5 rounded-xl ${t.surface} border ${t.border} hover:border-[var(--cheza-accent,#007BFF)] flex items-center justify-between gap-3 text-left transition-colors disabled:opacity-50`}
                      >
                        <div className="min-w-0">
                          <p className={`text-sm font-semibold truncate ${t.text}`}>
                            {target.isDirect && target.directParticipant?.username
                              ? `@${target.directParticipant.username}`
                              : target.name}
                          </p>
                          <p className={`text-[11px] ${t.muted} flex items-center gap-1.5`}>
                            <span>{target.isDirect ? 'Friend chat' : target.type === RoomType.PRIVATE ? 'Private' : 'Group'}</span>
                            {target.isBroadcast && (
                              <span className="inline-flex items-center gap-1 text-rose-500 font-semibold">
                                <Radio className="w-3 h-3" />
                                <span>Live</span>
                              </span>
                            )}
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-[var(--cheza-accent,#007BFF)] shrink-0">
                          {busy ? 'Sending...' : 'Send'}
                        </span>
                      </button>
                    );
                  })
              )}
            </div>
          </div>
        </div>
      )}

      {imageToEdit && (
        <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`${t.card} rounded-3xl p-6 w-full max-w-sm border ${t.border} shadow-2xl`}>
            <h3 className={`text-base font-bold mb-3 ${t.text}`}>Edit image with AI</h3>
            <div className="rounded-2xl overflow-hidden mb-4 bg-black">
              {imageToEdit.content ? (
                <img
                  src={imageToEdit.content}
                  referrerPolicy="no-referrer"
                  className="w-full h-48 object-contain"
                  alt="Preview to edit"
                />
              ) : null}
            </div>
            <input
              type="text"
              value={editPrompt}
              onChange={(e) => setEditPrompt(e.target.value)}
              placeholder="Describe the changes..."
              className={`w-full px-4 py-3 ${t.input} rounded-xl mb-5 text-sm font-medium outline-none border ${t.border} focus:border-[var(--cheza-accent,#007BFF)] ${t.text}`}
            />
            <div className="flex gap-2.5">
              <button
                onClick={() => setImageToEdit(null)}
                className={`flex-1 min-h-[44px] py-2.5 rounded-xl font-semibold text-sm ${t.surface} ${t.text}`}
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  setIsEditingImage(true);
                  setAiError(null);
                  try {
                    await editImageWithAI(imageToEdit.content, editPrompt);
                    setImageToEdit(null);
                    setEditPrompt('');
                  } catch (err: any) {
                    setAiError(err?.message || 'Image edit failed');
                  } finally {
                    setIsEditingImage(false);
                  }
                }}
                disabled={isEditingImage || !editPrompt.trim()}
                className="flex-1 min-h-[44px] py-2.5 bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white rounded-xl font-semibold text-sm disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {isEditingImage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                <span>{isEditingImage ? 'Editing...' : 'Apply'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {showRoomStarred && (
        <div
          className="fixed inset-0 z-[210] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setShowRoomStarred(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} shadow-2xl animate-slide-up max-h-[82vh] flex flex-col overflow-hidden`}
          >
            <div className={`px-5 py-4 border-b ${t.border} flex items-center justify-between gap-3`}>
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                  <Star className="w-4 h-4 fill-amber-400" />
                </div>
                <div className="min-w-0">
                  <h3 className={`text-base font-bold truncate ${t.text}`}>Starred in this chat</h3>
                  <p className={`text-xs ${t.muted} tabular-nums`}>
                    {roomStarredMessages.length}{' '}
                    {roomStarredMessages.length === 1 ? 'message' : 'messages'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRoomStarred(false)}
                aria-label="Close starred messages"
                className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 ${t.text}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {roomStarredMessages.length === 0 ? (
                <div className="py-10 text-center">
                  <Star className={`w-8 h-8 mx-auto mb-2.5 opacity-35 ${t.muted}`} />
                  <p className={`text-sm font-semibold ${t.text}`}>No starred messages here</p>
                  <p className={`text-xs mt-1 ${t.muted}`}>
                    Star any message from its menu to bookmark it for quick jump-back.
                  </p>
                </div>
              ) : (
                roomStarredMessages.map((item) => (
                  <div
                    key={item.messageId}
                    className={`p-3 rounded-2xl border ${t.border} ${t.surface} flex items-start gap-2.5`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setShowRoomStarred(false);
                        scrollToMessage(item.messageId);
                      }}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className={`text-xs font-bold truncate ${t.text}`}>
                          {item.senderUsername ? `@${item.senderUsername}` : item.senderName}
                        </span>
                        <span className={`text-[11px] font-mono tabular-nums shrink-0 ${t.muted}`}>
                          {new Date(item.timestamp).toLocaleDateString([], {
                            month: 'short',
                            day: 'numeric',
                          })}
                        </span>
                      </div>
                      <p className={`text-xs line-clamp-2 ${t.muted}`}>{item.content}</p>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        toggleStarMessage(item.roomId, item.messageId).catch(() => {})
                      }
                      aria-label="Unstar message"
                      title="Unstar message"
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-amber-500 hover:bg-black/5 dark:hover:bg-white/5 shrink-0"
                    >
                      <Star className="w-4 h-4 fill-amber-400" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      {showSafetyModal && (
        <div
          className="fixed inset-0 z-[220] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setShowSafetyModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md ${t.card} rounded-t-3xl sm:rounded-3xl p-6 border ${t.border} shadow-2xl animate-slide-up space-y-4`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className={`text-base font-bold ${t.text}`}>Verify Encryption</h3>
                  <p className={`text-xs ${t.muted}`}>
                    {currentRoom?.directParticipant?.name || currentRoom?.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSafetyModal(false)}
                aria-label="Close verification modal"
                className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.text}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {safetyModalInfo?.safetyNumber ? (
              <div className="space-y-3">
                <p className={`text-xs leading-relaxed ${t.muted}`}>
                  Messages, voice notes, photos, and files in this direct chat are end-to-end encrypted. Compare this 60-digit safety number with your friend to verify there is no interception.
                </p>
                <div
                  className={`p-4 rounded-2xl border ${t.border} ${t.surface} font-mono text-sm leading-relaxed tracking-widest text-center font-semibold ${t.text}`}
                >
                  {safetyModalInfo.safetyNumber}
                </div>
                <div className={`p-3 rounded-xl border ${t.border} ${t.surface} space-y-1.5 text-[11px] font-mono`}>
                  {safetyModalInfo.myFingerprint && (
                    <div className="flex items-center justify-between gap-2">
                      <span className={t.muted}>Your key</span>
                      <span className={t.text}>{formatFingerprintShort(safetyModalInfo.myFingerprint)}</span>
                    </div>
                  )}
                  {safetyModalInfo.peerFingerprint && (
                    <div className="flex items-center justify-between gap-2">
                      <span className={t.muted}>Peer key</span>
                      <span className={t.text}>{formatFingerprintShort(safetyModalInfo.peerFingerprint)}</span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className={`p-4 rounded-2xl border ${t.border} ${t.surface} flex items-start gap-2.5`}>
                <KeyRound className={`w-4 h-4 mt-0.5 shrink-0 ${t.muted}`} />
                <p className={`text-xs leading-relaxed ${t.muted}`}>
                  End-to-end encryption activates automatically once both of your devices have opened the app and published an identity key.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
