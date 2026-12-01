import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  BarChart3,
  Bell,
  Bot,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  FileText,
  Film,
  Flame,
  FolderOpen,
  Gamepad2,
  Heart,
  Image as ImageIcon,
  Loader2,
  Mic,
  MessageCircle,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Play,
  Receipt,
  Reply,
  Search,
  Send,
  Share2,
  Sparkles,
  Square,
  Trash2,
  Trophy,
  UserCheck,
  UserRound,
  Users,
  Volume2,
  Wand2,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../context/NotificationContext';
import {
  MessageType,
  Message,
  BotType,
  PollData,
  TriviaData,
  SplitData,
  IcebreakerData,
  SoundboardData,
} from '../types';
import { THEMES, BOTS, getChatBgStyle } from '../constants';
import { SOUNDBOARD_EFFECTS, playSoundEffect } from '../utils/soundEffects';
import { MatrixBackground } from './MatrixBackground';
import { StarfieldBackground } from './StarfieldBackground';
import { BotControl } from './BotControl';
import { NotificationCenter } from './NotificationCenter';
import { ResourceVaultModal } from './ResourceVaultModal';
import { PollModal } from './PollModal';
import { FunActivityModal } from './FunActivityModal';
import { RoomInfoModal } from './RoomInfoModal';
import { ChatProfileModal } from './ChatProfileModal';
import { BotIcon, REACTION_ITEMS, ReactionIcon } from './Icons';

const fileToBase64 = (file: File | Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
};

export const ChatRoom: React.FC = () => {
  const {
    currentRoom,
    messages,
    resources,
    currentUser,
    readReceipts,
    markRoomRead,
    sendMessage,
    editMessage,
    deleteMessage,
    togglePin,
    voteOnPoll,
    submitTriviaAnswer,
    toggleSplitPaid,
    voteOnIcebreaker,
    sendSoundEffect,
    leaveRoom,
    addReaction,
    onlineUsers,
    wsConnected,
    sendTypingSignal,
    typingUsers,
    theme,
    chatBg,
    isRoomAdmin,
    joinRequests,
    respondJoinRequest,
    triggerBot,
    polishMessage,
    editImageWithAI,
  } = useApp();
  const { unreadCount, prefs, notify } = useNotifications();

  const [inputText, setInputText] = useState('');
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showSoundboard, setShowSoundboard] = useState(false);
  const [showBotControl, setShowBotControl] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showResources, setShowResources] = useState(false);
  const [showPollModal, setShowPollModal] = useState(false);
  const [showFunModal, setShowFunModal] = useState(false);
  const [funModalTab, setFunModalTab] = useState<'trivia' | 'split' | 'icebreaker'>('trivia');
  const [showRoomInfo, setShowRoomInfo] = useState(false);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [ghostSeconds, setGhostSeconds] = useState<0 | 60 | 600 | 3600>(0);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [reactionPickerId, setReactionPickerId] = useState<string | null>(null);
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

  // Voice Note Recording State
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const cancelledRecordRef = useRef(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const isNearBottomRef = useRef(true);
  const prevMsgCountRef = useRef(messages.length);
  const seenSoundIdsRef = useRef<Set<string>>(new Set());
  const soundInitRoomRef = useRef<string | null>(null);
  const lastReadSentRef = useRef<{ roomId: string; timestamp: number }>({ roomId: '', timestamp: 0 });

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
    if (!messages.some((m) => typeof m.expiresAt === 'number')) return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [messages]);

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

  const displayedMessages = useMemo(() => {
    if (!showSearch || !searchQuery.trim()) return messages;
    const q = searchQuery.trim().toLowerCase();
    return messages.filter(
      (m) =>
        !m.isDeleted &&
        (
          m.content.toLowerCase().includes(q) ||
          m.senderName.toLowerCase().includes(q) ||
          Boolean(m.senderUsername?.toLowerCase().includes(q))
        )
    );
  }, [messages, showSearch, searchQuery]);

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

  const scrollToMessage = (messageId: string) => {
    const el = document.getElementById(`msg-${messageId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  useEffect(() => {
    const isNewMessage = messages.length > prevMsgCountRef.current;
    prevMsgCountRef.current = messages.length;

    if (isNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      setHasUnreadBelow(false);
    } else if (isNewMessage) {
      setHasUnreadBelow(true);
    }
  }, [messages, typingUsers, replyTo]);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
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

  const handleSend = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!inputText.trim()) return;

    if (editingId) {
      editMessage(editingId, inputText);
      setEditingId(null);
    } else {
      sendMessage(
        inputText,
        MessageType.TEXT,
        replyTo?.id,
        ghostSeconds > 0 ? ghostSeconds : undefined
      );
    }
    setInputText('');
    setReplyTo(null);
    sendTypingSignal(false);
    isNearBottomRef.current = true;
  };

  const startVoiceRecording = async () => {
    if (isRecording) return;
    if (!navigator.mediaDevices?.getUserMedia) {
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
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      cancelledRecordRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        setIsRecording(false);
        setRecordSeconds(0);

        if (cancelledRecordRef.current || audioChunksRef.current.length === 0) return;

        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const base64 = await fileToBase64(blob);
        sendMessage(base64, MessageType.AUDIO, undefined, ghostSeconds > 0 ? ghostSeconds : undefined);
        isNearBottomRef.current = true;
      };

      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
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

  const stopVoiceRecording = (cancel = false) => {
    cancelledRecordRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      setIsRecording(false);
      setRecordSeconds(0);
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
    setReplyTo(msg);
    setEditingId(null);
    setContextMenu(null);
  };

  const handleShareMessage = async (msg: Message) => {
    if (msg.isDeleted || msg.type !== MessageType.TEXT) return;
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

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>, type: MessageType) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const base64 = await fileToBase64(file);
      sendMessage(
        type === MessageType.FILE
          ? JSON.stringify({ name: file.name, size: file.size, data: base64 })
          : base64,
        type,
        undefined,
        ghostSeconds > 0 ? ghostSeconds : undefined
      );
      setShowAttachMenu(false);
      isNearBottomRef.current = true;
    } catch (err) {
      console.error('File error', err);
    }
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

  const renderMessageContent = (msg: Message) => {
    if (msg.isDeleted) return <p className="italic opacity-60 text-xs">This message was deleted</p>;
    switch (msg.type) {
      case MessageType.IMAGE:
        return (
          <div className="relative group/image">
            {msg.content ? (
              <img
                src={msg.content}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-80 object-cover rounded-xl"
                loading="lazy"
                alt="Shared media"
              />
            ) : null}
            <button
              onClick={() => setImageToEdit({ id: msg.id, content: msg.content })}
              className="mt-2 inline-flex items-center gap-1.5 bg-black/15 hover:bg-black/25 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Edit image</span>
            </button>
          </div>
        );
      case MessageType.VIDEO:
        return msg.content ? (
          <video src={msg.content} controls className="max-w-full max-h-80 rounded-xl" />
        ) : null;
      case MessageType.AUDIO:
        return msg.content ? (
          <div className="flex flex-col gap-1.5 min-w-[220px]">
            <div className="flex items-center gap-2 text-xs opacity-80">
              <Mic className="w-3.5 h-3.5" />
              <span>Voice note</span>
            </div>
            <audio controls src={msg.content} className="w-full h-9" />
          </div>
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
      case MessageType.FILE:
        try {
          const f = JSON.parse(msg.content);
          return (
            <div className="flex items-center gap-3 p-3 rounded-xl bg-black/10 border border-black/10">
              <FileText className="w-6 h-6 shrink-0 opacity-85" />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold truncate">{f.name}</p>
                <p className="text-[11px] opacity-70 tabular-nums">{(f.size / 1024).toFixed(1)} KB</p>
              </div>
              <a
                href={f.data}
                download={f.name}
                aria-label={`Download ${f.name}`}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center hover:bg-black/15 rounded-lg transition-colors"
              >
                <Download className="w-4 h-4" />
              </a>
            </div>
          );
        } catch {
          return <span className="text-xs">Unable to read attachment</span>;
        }
      default:
        return (
          <p className="whitespace-pre-wrap leading-relaxed text-sm font-medium break-words">
            {msg.content}
            {msg.isEdited && <span className="ml-1.5 text-[11px] opacity-65">(edited)</span>}
          </p>
        );
    }
  };

  const activeBots = (currentRoom?.activeBots || []).filter((b) => b !== BotType.MODERATOR);
  const bgStyle = getChatBgStyle(chatBg);

  return (
    <div className={`flex flex-col h-full min-h-0 min-w-0 w-full ${t.bg} transition-colors duration-300 relative overflow-hidden`}>
      {theme === 'matrix' && <MatrixBackground />}
      {theme === 'midnight' && !chatBg && <StarfieldBackground />}

      {bgStyle && <div className="absolute inset-0 pointer-events-none z-0" style={bgStyle} />}

      {/* Compact Sticky Header */}
      <header
        className={`${t.card} px-2 sm:px-4 h-16 border-b ${t.border} flex items-center justify-between gap-1 sm:gap-2 z-20 shrink-0`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={leaveRoom}
            aria-label="Step out to rooms"
            title="Step out to rooms (you can rejoin anytime)"
            className={`lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 ${t.text} transition-colors`}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <button
            onClick={() => {
              const profileId = currentRoom?.isDirect ? currentRoom.directParticipant?.id : undefined;
              if (profileId) setSelectedProfileId(profileId);
              else setShowRoomInfo(true);
            }}
            className="text-left min-w-0 rounded-xl px-2 py-1 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0">
              {currentRoom?.isDirect && (
                currentRoom.directParticipant?.avatarUrl ? (
                  <img
                    src={currentRoom.directParticipant.avatarUrl}
                    alt=""
                    className="w-8 h-8 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <span className={`w-8 h-8 rounded-full ${t.surface} ${t.muted} flex items-center justify-center shrink-0`}>
                    <UserRound className="w-4 h-4" />
                  </span>
                )
              )}
              <h1 className={`font-bold text-sm sm:text-base ${t.text} truncate`}>
                {currentRoom?.isDirect && currentRoom.directParticipant?.username
                  ? `@${currentRoom.directParticipant.username}`
                  : currentRoom?.name}
              </h1>
            </div>
            <div className={`flex items-center gap-1.5 text-xs ${t.muted}`}>
              {wsConnected ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              )}
              <span className="tabular-nums truncate">
                {wsConnected ? `${onlineCount} online` : 'Reconnecting...'}
              </span>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              {currentRoom?.isDirect ? (
                <span className="hidden sm:inline">48h message expiry</span>
              ) : (
                <span className="font-mono hidden sm:inline">{currentRoom?.id}</span>
              )}
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => {
              setShowSearch(!showSearch);
              setSearchQuery('');
            }}
            aria-label="Search messages"
            className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition-colors ${
              showSearch ? 'bg-[#007BFF] text-white' : `hover:bg-black/5 dark:hover:bg-white/5 ${t.text}`
            }`}
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            onClick={() => setShowResources(true)}
            aria-label="Open shared resources"
            className={`relative min-h-[40px] px-2.5 rounded-xl border ${t.border} ${t.surface} ${t.text} text-xs font-semibold hover:opacity-85 transition-opacity flex items-center gap-1.5 whitespace-nowrap`}
          >
            <FolderOpen className="w-4 h-4 text-[#007BFF]" />
            <span className="hidden md:inline">Resources</span>
            {resourceBadgeCount > 0 && (
              <span className="font-mono tabular-nums">{resourceBadgeCount}</span>
            )}
          </button>

          <button
            onClick={() => setShowRoomInfo(true)}
            aria-label="Room members and broadcast controls"
            className={`relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 ${t.text}`}
          >
            <Users className="w-4 h-4" />
            {isRoomAdmin && joinRequests.length > 0 && (
              <span className="absolute top-1.5 right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#007BFF] text-white text-[10px] font-bold tabular-nums flex items-center justify-center">
                {joinRequests.length}
              </span>
            )}
          </button>

          {isRoomAdmin && (
            <button
              onClick={() => setShowBotControl(true)}
              aria-label="Manage AI assistants"
              className={`min-h-[40px] px-2.5 rounded-xl border ${t.border} ${t.surface} ${t.text} text-xs font-semibold hover:opacity-85 transition-opacity flex items-center gap-1.5 whitespace-nowrap`}
            >
              <Bot className="w-4 h-4 text-[#007BFF]" />
              <span className="hidden xl:inline">Assistants</span>
              {currentRoom?.activeBots.length ? (
                <span className="font-mono tabular-nums">{currentRoom.activeBots.length}</span>
              ) : null}
            </button>
          )}

          <button
            onClick={() => setShowNotifications(true)}
            aria-label="Open notifications"
            className={`relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 ${t.text} transition-colors`}
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#007BFF] text-white text-[10px] font-bold tabular-nums flex items-center justify-center">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {!currentRoom?.isDirect && <button
            onClick={handleCopyCode}
            aria-label="Copy room invite code"
            className={`hidden sm:flex min-h-[40px] items-center gap-1.5 px-3 rounded-xl border ${t.border} ${
              copied ? 'bg-emerald-600 text-white border-emerald-600' : `${t.surface} ${t.text}`
            } text-xs font-semibold transition-colors whitespace-nowrap`}
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span className="font-mono">{copied ? 'Copied' : currentRoom?.id}</span>
          </button>}
        </div>
      </header>

      {/* Search Bar */}
      {showSearch && (
        <div className={`px-4 py-2.5 border-b ${t.border} ${t.card} z-20 flex items-center gap-2`}>
          <Search className={`w-4 h-4 ${t.muted} shrink-0`} />
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search messages or senders in this room..."
            className={`flex-1 bg-transparent text-xs font-medium outline-none ${t.text}`}
          />
          {searchQuery && (
            <span className={`text-xs font-mono tabular-nums ${t.muted}`}>
              {displayedMessages.length} matches
            </span>
          )}
          <button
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

      {/* Pending Join Request Banner (Creator / Admin) */}
      {isRoomAdmin && joinRequests.length > 0 && currentRoom && (
        <div
          className={`px-4 py-2.5 border-b ${t.border} ${t.surface} z-10 flex flex-wrap items-center justify-between gap-2.5`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <UserCheck className="w-4 h-4 text-[#007BFF] shrink-0" />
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
            <Pin className="w-3.5 h-3.5 text-[#007BFF] shrink-0" />
            <div className="min-w-0">
              <span className={`text-xs font-semibold mr-1.5 ${t.text}`}>
                Pinned · {pinnedMessages[pinnedMessages.length - 1].senderUsername
                  ? `@${pinnedMessages[pinnedMessages.length - 1].senderUsername}`
                  : pinnedMessages[pinnedMessages.length - 1].senderName}:
              </span>
              <span className={`text-xs truncate ${t.muted}`}>
                {pinnedMessages[pinnedMessages.length - 1].type === MessageType.POLL
                  ? 'Interactive poll'
                  : pinnedMessages[pinnedMessages.length - 1].type === MessageType.TRIVIA
                    ? 'Trivia challenge'
                    : pinnedMessages[pinnedMessages.length - 1].type === MessageType.SPLIT
                      ? 'Shared bill split'
                      : pinnedMessages[pinnedMessages.length - 1].type === MessageType.ICEBREAKER
                        ? 'Group icebreaker'
                        : pinnedMessages[pinnedMessages.length - 1].type === MessageType.SOUNDBOARD
                          ? 'Sound cue'
                          : pinnedMessages[pinnedMessages.length - 1].content}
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
        className="flex-1 min-h-0 min-w-0 overflow-y-auto px-3 sm:px-6 py-3 sm:py-6 space-y-4 z-10 scroll-smooth relative"
        onClick={() => {
          setContextMenu(null);
          setShowAttachMenu(false);
          setShowSoundboard(false);
          setReactionPickerId(null);
        }}
      >
        {displayedMessages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full animate-pop-in">
            {searchQuery.trim() ? (
              <p className={`text-sm ${t.muted}`}>No messages match "{searchQuery}".</p>
            ) : currentRoom?.isDirect ? (
              <div className={`p-6 rounded-3xl ${t.card} border ${t.border} text-center shadow-sm max-w-sm w-full`}>
                <div className="w-12 h-12 bg-blue-500/10 text-[#007BFF] rounded-2xl flex items-center justify-center mx-auto mb-4">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <h3 className={`text-lg font-bold mb-1.5 ${t.text}`}>Say hello to {currentRoom.name}</h3>
                <p className={`text-xs ${t.muted} leading-relaxed`}>
                  This is your private friend chat. Each message disappears 48 hours after it is sent.
                </p>
              </div>
            ) : (
              <div className={`p-7 rounded-3xl ${t.card} border ${t.border} text-center shadow-sm max-w-sm w-full`}>
                <div className="w-12 h-12 bg-blue-500/10 text-[#007BFF] rounded-2xl flex items-center justify-center mx-auto mb-4">
                  <Copy className="w-5 h-5" />
                </div>
                <h3 className={`text-lg font-bold mb-1.5 ${t.text}`}>Invite others to this room</h3>
                <p className={`text-xs ${t.muted} mb-5 leading-relaxed`}>
                  Share this code so friends can join immediately, or start posting messages, files, voice notes, and polls.
                </p>

                <button
                  onClick={handleCopyCode}
                  className={`w-full p-4 rounded-2xl ${t.surface} border ${t.border} hover:border-[#007BFF] transition-colors mb-3`}
                >
                  <span className={`font-mono font-bold text-2xl tracking-[0.2em] ${t.text}`}>
                    {currentRoom?.id}
                  </span>
                </button>

                <button
                  onClick={handleCopyCode}
                  className="w-full min-h-[44px] py-2.5 px-4 bg-[#007BFF] hover:bg-blue-600 text-white rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? 'Code copied' : 'Copy invite code'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {displayedMessages.map((msg) => {
          const isMe = msg.senderId === currentUser?.id;
          const senderLabel = msg.senderUsername ? `@${msg.senderUsername}` : msg.senderName;
          const senderAvatar =
            currentRoom?.directParticipant?.id === msg.senderId
              ? currentRoom.directParticipant.avatarUrl
              : onlineUsers.find((user) => user.id === msg.senderId)?.avatarUrl;
          const readByCount = isMe
            ? readReceipts.filter(
                (receipt) =>
                  receipt.userId !== currentUser?.id && receipt.lastReadAt >= msg.timestamp
              ).length
            : 0;
          const repliedMsg = msg.replyTo ? messages.find((m) => m.id === msg.replyTo) : null;
          const reactionEntries = Object.entries(msg.reactions || {}) as [string, string[]][];
          const expiryRemaining = msg.expiresAt ? msg.expiresAt - nowTick : 0;

          return (
            <div
              id={`msg-${msg.id}`}
              key={msg.id}
              className={`flex w-full ${isMe ? 'justify-end' : 'justify-start'} group/msg`}
            >
              <div
                className={`max-w-[85%] sm:max-w-[70%] flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({ x: e.clientX, y: e.clientY, msg });
                }}
              >
                {repliedMsg && (
                  <div
                    className={`mb-1 px-3 py-1.5 rounded-xl text-xs ${t.surface} border ${t.border} max-w-full truncate ${t.muted}`}
                  >
                    <span className={`font-semibold mr-1.5 ${t.text}`}>
                      {repliedMsg.senderUsername ? `@${repliedMsg.senderUsername}` : repliedMsg.senderName}:
                    </span>
                    {repliedMsg.content}
                  </div>
                )}

                <div
                  className={`relative px-4 py-3 rounded-2xl ${
                    isMe ? `${t.bubbleMe} rounded-tr-sm` : `${t.bubbleThem} rounded-tl-sm`
                  }`}
                >
                  {!isMe && (
                    <div className="flex items-center gap-1.5 mb-1">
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
                              : 'text-[#007BFF]'
                        }`}
                      >
                        {senderAvatar ? (
                          <img src={senderAvatar} alt="" className="w-5 h-5 rounded-full object-cover" />
                        ) : (
                          <UserRound className="w-4 h-4" />
                        )}
                        {senderLabel}
                      </button>
                    </div>
                  )}

                  {renderMessageContent(msg)}

                  <div className="mt-1.5 flex items-center justify-end gap-1.5">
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
                    {msg.isPinned && <Pin className="w-3 h-3 opacity-75" />}
                    <span className="text-[11px] opacity-65 font-mono tabular-nums">
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {readByCount > 0 && (
                      <span
                        className="inline-flex items-center gap-0.5 text-[10px] text-[#007BFF]"
                        aria-label={`Seen by ${readByCount}`}
                        title={`Seen by ${readByCount}`}
                      >
                        <CheckCheck className="w-3 h-3" />
                        <span>{currentRoom?.isDirect ? 'Seen' : `Seen by ${readByCount}`}</span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-1 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover/msg:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => handleReply(msg)}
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
                        <div className={`absolute bottom-full left-0 z-30 mb-1 flex items-center gap-0.5 p-1 rounded-xl ${t.card} border ${t.border} shadow-lg`}>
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
                              }}
                              className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5`}
                            >
                              <ReactionIcon reactionKey={item.key} className="w-4 h-4" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {!msg.isDeleted && msg.type === MessageType.TEXT && (
                    <button
                      type="button"
                      onClick={() => handleShareMessage(msg)}
                      aria-label="Share message"
                      className={`min-w-[36px] min-h-[36px] px-2 rounded-lg flex items-center justify-center gap-1 ${t.muted} hover:bg-black/5 dark:hover:bg-white/5`}
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span className="text-[10px] font-medium">Share</span>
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
            </div>
          );
        })}

        {Object.values(typingUsers).length > 0 && (
          <div className={`px-1 text-xs ${t.muted}`}>
            {Object.values(typingUsers).join(', ')} typing...
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Scroll to Latest Floating Button */}
      {hasUnreadBelow && (
        <button
          onClick={() => scrollToBottom('smooth')}
          className="absolute bottom-24 right-5 z-30 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#007BFF] text-white text-xs font-semibold shadow-lg flex items-center gap-1.5 hover:bg-blue-600 transition-colors"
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
            top: Math.min(contextMenu.y, window.innerHeight - 265),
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
          <button
            onClick={() => handleReply(contextMenu.msg)}
            className={`w-full text-left px-3 py-2.5 text-xs font-medium ${t.text} hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors flex items-center gap-2.5`}
          >
            <Reply className="w-4 h-4" />
            <span>Reply</span>
          </button>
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
                  className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border ${t.border} ${t.surface} hover:border-[#007BFF] transition-colors ${t.text} disabled:opacity-40 whitespace-nowrap`}
                >
                  {busy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <BotIcon type={botKey} className="w-3.5 h-3.5 text-[#007BFF]" />
                  )}
                  <span>{busy ? 'Thinking...' : bot.name}</span>
                </button>
              );
            })}
          </div>
        )}

        {replyTo && (
          <div
            className={`mb-2.5 p-3 ${t.surface} rounded-xl border ${t.border} flex items-center justify-between gap-3 animate-slide-up`}
          >
            <div className="truncate flex-1">
              <p className="text-xs font-semibold text-[#007BFF]">
                Replying to {replyTo.senderUsername ? `@${replyTo.senderUsername}` : replyTo.senderName}
              </p>
              <p className={`text-xs truncate ${t.muted}`}>{replyTo.content}</p>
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

        {isRecording ? (
          <div className={`flex items-center justify-between gap-3 px-4 py-2 rounded-2xl ${t.surface} border border-rose-500/40`}>
            <div className="flex items-center gap-2.5">
              <Mic className="w-4 h-4 text-rose-500" />
              <span className={`text-xs font-semibold ${t.text}`}>Recording voice note</span>
              <span className={`text-xs font-mono tabular-nums ${t.muted}`}>
                {formatSeconds(recordSeconds)}
              </span>
            </div>
            <div className="flex items-center gap-2">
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
          <div className="flex items-end gap-1.5 sm:gap-2">
            <div className="relative flex items-center gap-1">
              <button
                onClick={() => {
                  setShowAttachMenu(!showAttachMenu);
                  setShowSoundboard(false);
                }}
                aria-label="Attach or create"
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors ${t.text}`}
              >
                <Paperclip className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setFunModalTab('trivia');
                  setShowFunModal(true);
                  setShowAttachMenu(false);
                  setShowSoundboard(false);
                }}
                aria-label="Group games and split bill"
                title="Trivia, Split Bill & Icebreakers"
                className={`hidden sm:flex min-w-[40px] min-h-[44px] items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors ${t.text}`}
              >
                <Gamepad2 className="w-5 h-5 text-[#007BFF]" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowSoundboard(!showSoundboard);
                  setShowAttachMenu(false);
                }}
                aria-label="Soundboard drops"
                title="Soundboard"
                className={`min-w-[40px] min-h-[44px] flex items-center justify-center rounded-xl transition-colors ${
                  showSoundboard
                    ? 'bg-[#007BFF] text-white'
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
                className={`min-w-[40px] min-h-[44px] px-2 flex items-center justify-center gap-1 rounded-xl text-xs font-mono font-semibold transition-colors ${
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
                        className={`min-h-[42px] px-2.5 py-2 rounded-xl border ${t.border} ${t.surface} hover:border-[#007BFF] text-left transition-colors`}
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
                  className={`absolute bottom-14 left-0 ${t.card} shadow-xl rounded-2xl p-1.5 w-52 border ${t.border} animate-slide-up flex flex-col z-50`}
                >
                  {[
                    { icon: ImageIcon, label: 'Photo', id: 'f-img', accept: 'image/*', type: MessageType.IMAGE },
                    { icon: Film, label: 'Video', id: 'f-vid', accept: 'video/*', type: MessageType.VIDEO },
                    { icon: FileText, label: 'Document', id: 'f-doc', accept: '*', type: MessageType.FILE },
                  ].map((btn) => {
                    const Icon = btn.icon;
                    return (
                      <button
                        key={btn.id}
                        onClick={() => document.getElementById(btn.id)?.click()}
                        className={`min-h-[44px] flex items-center px-3 gap-3 hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors ${t.text}`}
                      >
                        <Icon className="w-4 h-4 text-[#007BFF]" />
                        <span className="text-xs font-medium">{btn.label}</span>
                        <input
                          id={btn.id}
                          type="file"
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
                      setFunModalTab('split');
                      setShowFunModal(true);
                    }}
                    className={`min-h-[44px] flex items-center px-3 gap-3 hover:bg-black/5 dark:hover:bg-white/5 rounded-xl transition-colors ${t.text}`}
                  >
                    <Receipt className="w-4 h-4 text-[#007BFF]" />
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
              className={`${t.input} rounded-2xl flex-1 min-w-0 flex items-center px-3 sm:px-4 py-1 border ${t.border} focus-within:border-[#007BFF] transition-colors`}
            >
              <textarea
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
                placeholder={editingId ? 'Edit message...' : 'Write a message...'}
                className={`flex-1 min-w-0 bg-transparent py-2.5 outline-none text-sm font-medium placeholder:opacity-50 resize-none max-h-32 ${t.text}`}
              />
              {inputText.trim() && (
                <button
                  type="button"
                  onClick={handlePolishDraft}
                  disabled={isPolishing}
                  aria-label="Polish message with AI"
                  className="ml-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[#007BFF] hover:bg-blue-500/10 transition-colors disabled:opacity-40"
                  title="Polish message"
                >
                  {isPolishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                </button>
              )}
            </div>

            {inputText.trim() ? (
              <button
                onClick={handleSend}
                aria-label="Send message"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl bg-[#007BFF] hover:bg-blue-600 text-white transition-colors"
              >
                <Send className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={startVoiceRecording}
                aria-label="Record voice note"
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl ${t.surface} border ${t.border} ${t.text} hover:border-[#007BFF] transition-colors`}
              >
                <Mic className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {showBotControl && <BotControl onClose={() => setShowBotControl(false)} />}
      {showNotifications && <NotificationCenter onClose={() => setShowNotifications(false)} />}
      {showResources && <ResourceVaultModal onClose={() => setShowResources(false)} />}
      {showPollModal && <PollModal onClose={() => setShowPollModal(false)} />}
      {showFunModal && (
        <FunActivityModal
          initialTab={funModalTab}
          onClose={() => setShowFunModal(false)}
        />
      )}
      {showRoomInfo && <RoomInfoModal onClose={() => setShowRoomInfo(false)} />}
      {selectedProfileId && currentRoom && (
        <ChatProfileModal
          roomId={currentRoom.id}
          userId={selectedProfileId}
          onClose={() => setSelectedProfileId(null)}
        />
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
              className={`w-full px-4 py-3 ${t.input} rounded-xl mb-5 text-sm font-medium outline-none border ${t.border} focus:border-[#007BFF] ${t.text}`}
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
                className="flex-1 min-h-[44px] py-2.5 bg-[#007BFF] hover:bg-blue-600 text-white rounded-xl font-semibold text-sm disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {isEditingImage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                <span>{isEditingImage ? 'Editing...' : 'Apply'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
