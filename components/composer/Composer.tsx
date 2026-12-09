import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Keyboard,
  Loader2,
  Lock,
  Mic,
  Paperclip,
  Plus,
  Send,
  Siren,
  Smile,
  Sparkles,
  Square,
  VolumeX,
  X,
} from 'lucide-react';
import { BOTS, THEMES } from '../../constants';
import { BotType, GifData, Message, ThemeType } from '../../types';
import { triggerHaptic } from '../../utils/haptics';
import { useBackHandler } from '../../utils/backNavigation';
import { ActiveModeChips } from './ActiveModeChips';
import { ComposerTray } from './ComposerTray';
import { EmojiPanel, EmojiPanelTab } from './EmojiPanel';
import { removeLastGraphemeBeforeCursor } from './emojiData';
import { StickerItem } from './stickerData';

export type ComposerPanelState = 'none' | 'emoji' | 'tray';

const KEYBOARD_HEIGHT_STORAGE_KEY = 'chezadm_keyboard_height_v1';
const DEFAULT_PANEL_HEIGHT = 300;
const MIN_PANEL_HEIGHT = 240;
const MAX_PANEL_HEIGHT = 420;
const MAX_TEXTAREA_HEIGHT = 128; // ~8rem

function readSavedKeyboardHeight(): number {
  try {
    const raw = window.localStorage.getItem(KEYBOARD_HEIGHT_STORAGE_KEY);
    if (!raw) return DEFAULT_PANEL_HEIGHT;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return DEFAULT_PANEL_HEIGHT;
    return Math.max(MIN_PANEL_HEIGHT, Math.min(MAX_PANEL_HEIGHT, Math.round(parsed)));
  } catch {
    return DEFAULT_PANEL_HEIGHT;
  }
}

function usePersistedKeyboardHeight(): number {
  const [savedHeight, setSavedHeight] = useState<number>(() => readSavedKeyboardHeight());
  const baselineHeightRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerHeight : 800
  );

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;

    const measure = () => {
      const active = document.activeElement as HTMLElement | null;
      const typing =
        !!active &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);

      if (!typing) {
        baselineHeightRef.current = Math.max(
          baselineHeightRef.current,
          window.innerHeight,
          viewport.height
        );
        return;
      }

      const overlap = Math.round(baselineHeightRef.current - viewport.height - viewport.offsetTop);
      if (overlap >= 140 && overlap <= 540) {
        const clamped = Math.max(MIN_PANEL_HEIGHT, Math.min(MAX_PANEL_HEIGHT, overlap));
        setSavedHeight(clamped);
        try {
          window.localStorage.setItem(KEYBOARD_HEIGHT_STORAGE_KEY, String(clamped));
        } catch {
          // ignore storage quota errors
        }
      }
    };

    const scheduleMeasure = () => window.requestAnimationFrame(measure);
    measure();
    viewport.addEventListener('resize', scheduleMeasure);
    document.addEventListener('focusin', scheduleMeasure);
    return () => {
      viewport.removeEventListener('resize', scheduleMeasure);
      document.removeEventListener('focusin', scheduleMeasure);
    };
  }, []);

  const viewportCap =
    typeof window !== 'undefined'
      ? Math.max(220, Math.round(window.innerHeight * 0.48))
      : MAX_PANEL_HEIGHT;
  return Math.min(savedHeight, viewportCap);
}

export interface SlashCommandItem {
  id: string;
  cmd: string;
  hint: string;
}

export interface MentionSuggestion {
  id: string;
  name: string;
  username?: string;
}

export interface ComposerProps {
  theme: ThemeType;
  authToken: string | null;
  effectiveAccentHex?: string;
  isMobileViewport: boolean;
  roomId?: string;
  dismissPanelSignal?: number;
  inputText: string;
  setInputText: React.Dispatch<React.SetStateAction<string>>;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  editingId: string | null;
  replyTo: Message | null;
  uploadProgress: { name: string; percent: number } | null;
  aiError: string | null;
  activeBots: BotType[];
  isBotThinking: string | null;
  mentionSuggestions: MentionSuggestion[];
  slashCommands: SlashCommandItem[];
  isViewOnceMode: boolean;
  ghostSeconds: 0 | 60 | 600 | 3600;
  isSpoilerMode: boolean;
  isPolishing: boolean;
  isRecording: boolean;
  recordSeconds: number;
  liveWaveform: number[];
  recordSwipeCancel: boolean;
  showSendOptions: boolean;
  sendOptionsMenuRef: React.RefObject<HTMLDivElement | null>;
  onDismissAiError: () => void;
  onTriggerBot: (botKey: BotType) => void;
  onApplyMention: (username: string) => void;
  onPickSlashCommand: (item: SlashCommandItem) => void;
  onCancelEdit: () => void;
  onCancelReply: () => void;
  onCancelUpload: () => void;
  onSend: (e?: React.FormEvent, notificationMode?: 'SILENT' | 'URGENT') => void;
  onTypingSignal: (active: boolean) => void;
  onStageFiles: (files: FileList | File[]) => void;
  onPolishDraft: () => void;
  onSelectEmoji: (unicode: string) => void;
  onSelectGif: (gif: GifData) => void;
  onSelectSticker: (sticker: StickerItem) => Promise<void> | void;
  onToggleViewOnce: () => void;
  onCycleGhostTimer: () => void;
  onClearGhostTimer: () => void;
  onToggleSpoiler: () => void;
  onOpenSchedule: () => void;
  onOpenGames: () => void;
  onLaunchDuel: () => void;
  onOpenPoll: () => void;
  onOpenVault: () => void;
  onSendSoundEffect: (effectId: string, label: string) => void;
  onStartVoiceRecording: () => void;
  onStopVoiceRecording: (cancel?: boolean) => void;
  onPointerDownVoiceButton: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onSendPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onSendPointerClear: () => void;
  onSendContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onSendKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
  onSendClick: () => void;
  formatReplyPreview: (msg: Message) => string;
  formatSeconds: (sec: number) => string;
  BotIconComponent: React.ComponentType<{ type: BotType; className?: string }>;
}

export const Composer: React.FC<ComposerProps> = ({
  theme,
  authToken,
  effectiveAccentHex,
  isMobileViewport,
  roomId,
  dismissPanelSignal = 0,
  inputText,
  setInputText,
  textareaRef,
  editingId,
  replyTo,
  uploadProgress,
  aiError,
  activeBots,
  isBotThinking,
  mentionSuggestions,
  slashCommands,
  isViewOnceMode,
  ghostSeconds,
  isSpoilerMode,
  isPolishing,
  isRecording,
  recordSeconds,
  liveWaveform,
  recordSwipeCancel,
  showSendOptions,
  sendOptionsMenuRef,
  onDismissAiError,
  onTriggerBot,
  onApplyMention,
  onPickSlashCommand,
  onCancelEdit,
  onCancelReply,
  onCancelUpload,
  onSend,
  onTypingSignal,
  onStageFiles,
  onPolishDraft,
  onSelectEmoji,
  onSelectGif,
  onSelectSticker,
  onToggleViewOnce,
  onCycleGhostTimer,
  onClearGhostTimer,
  onToggleSpoiler,
  onOpenSchedule,
  onOpenGames,
  onLaunchDuel,
  onOpenPoll,
  onOpenVault,
  onSendSoundEffect,
  onStopVoiceRecording,
  onPointerDownVoiceButton,
  onSendPointerDown,
  onSendPointerClear,
  onSendContextMenu,
  onSendKeyDown,
  onSendClick,
  formatReplyPreview,
  formatSeconds,
  BotIconComponent,
}) => {
  const t = THEMES[theme];
  const [panel, setPanel] = useState<ComposerPanelState>('none');
  const [emojiTab, setEmojiTab] = useState<EmojiPanelTab>('emoji');
  const panelHeight = usePersistedKeyboardHeight();

  const generalAttachInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const cursorRangeRef = useRef<{ start: number; end: number } | null>(null);

  const hasText = inputText.trim().length > 0;

  useBackHandler(panel !== 'none', () => setPanel('none'));

  // Close panel when switching rooms or message feed tapped
  useEffect(() => {
    setPanel('none');
  }, [roomId, dismissPanelSignal]);

  // Escape closes any open tray/emoji panel
  useEffect(() => {
    if (panel === 'none') return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPanel('none');
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [panel]);

  const resizeTextarea = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > MAX_TEXTAREA_HEIGHT ? 'auto' : 'hidden';
  }, [textareaRef]);

  useLayoutEffect(() => {
    resizeTextarea();
  }, [inputText, isRecording, roomId, resizeTextarea]);

  useEffect(() => {
    window.addEventListener('resize', resizeTextarea);
    return () => window.removeEventListener('resize', resizeTextarea);
  }, [resizeTextarea]);

  const syncCursorFromTextarea = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    cursorRangeRef.current = {
      start: el.selectionStart ?? inputText.length,
      end: el.selectionEnd ?? inputText.length,
    };
  }, [inputText.length, textareaRef]);

  const handleToggleTray = () => {
    if (panel === 'tray') {
      setPanel('none');
      return;
    }
    syncCursorFromTextarea();
    if (isMobileViewport) {
      textareaRef.current?.blur();
    }
    setPanel('tray');
  };

  const handleToggleEmojiPanel = () => {
    if (panel === 'emoji') {
      setPanel('none');
      window.requestAnimationFrame(() => textareaRef.current?.focus());
      return;
    }
    syncCursorFromTextarea();
    if (isMobileViewport) {
      textareaRef.current?.blur();
    }
    setPanel('emoji');
  };

  const handleInsertEmoji = useCallback(
    (unicode: string) => {
      const el = textareaRef.current;
      const isFocused = Boolean(el && document.activeElement === el);
      const start = isFocused
        ? (el?.selectionStart ?? inputText.length)
        : Math.min(cursorRangeRef.current?.start ?? inputText.length, inputText.length);
      const end = isFocused
        ? (el?.selectionEnd ?? inputText.length)
        : Math.min(cursorRangeRef.current?.end ?? start, inputText.length);
      const nextValue = inputText.slice(0, start) + unicode + inputText.slice(end);
      const nextPos = start + unicode.length;
      cursorRangeRef.current = { start: nextPos, end: nextPos };
      setInputText(nextValue);
      onTypingSignal(true);
      if (isFocused && el) {
        window.requestAnimationFrame(() => {
          el.setSelectionRange(nextPos, nextPos);
        });
      }
      onSelectEmoji(unicode);
    },
    [inputText, onSelectEmoji, onTypingSignal, setInputText, textareaRef]
  );

  const handleBackspace = useCallback(() => {
    const el = textareaRef.current;
    const isFocused = Boolean(el && document.activeElement === el);
    const start = isFocused
      ? (el?.selectionStart ?? inputText.length)
      : Math.min(cursorRangeRef.current?.start ?? inputText.length, inputText.length);
    const end = isFocused
      ? (el?.selectionEnd ?? inputText.length)
      : Math.min(cursorRangeRef.current?.end ?? start, inputText.length);
    const { nextValue, nextCursor } = removeLastGraphemeBeforeCursor(inputText, start, end);
    cursorRangeRef.current = { start: nextCursor, end: nextCursor };
    setInputText(nextValue);
    if (isFocused && el) {
      window.requestAnimationFrame(() => {
        el.setSelectionRange(nextCursor, nextCursor);
      });
    }
  }, [inputText, setInputText, textareaRef]);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      onStageFiles(files);
    }
    e.target.value = '';
  };

  return (
    <div
      className={`px-1 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4 sm:pt-2.5 sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] ${t.card} border-t ${t.border} z-20 shrink-0`}
    >
      {/* Hidden file inputs for direct paperclip & + tray triggers */}
      <input
        ref={generalAttachInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,.pdf,.txt,.csv,.json,.zip,.docx,.xlsx,.pptx"
        className="hidden"
        onChange={handleFileInputChange}
      />
      <input
        ref={photoInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        onChange={handleFileInputChange}
      />
      <input
        ref={videoInputRef}
        type="file"
        multiple
        accept="video/mp4,video/webm,video/quicktime"
        className="hidden"
        onChange={handleFileInputChange}
      />
      <input
        ref={docInputRef}
        type="file"
        multiple
        accept=".pdf,.txt,.csv,.json,.zip,.docx,.xlsx,.pptx"
        className="hidden"
        onChange={handleFileInputChange}
      />

      {aiError && (
        <div className="mb-2 px-3 py-2 rounded-xl bg-rose-500/10 text-rose-500 text-xs font-medium flex justify-between items-center">
          <span>{aiError}</span>
          <button
            type="button"
            onClick={onDismissAiError}
            aria-label="Dismiss error"
            className="ml-2 p-1 min-w-[32px] min-h-[32px] flex items-center justify-center"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeBots.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-hide">
          {activeBots.map((botKey) => {
            const bot = BOTS[botKey];
            const busy = isBotThinking === botKey;
            return (
              <button
                key={botKey}
                type="button"
                onClick={() => onTriggerBot(botKey)}
                disabled={!!isBotThinking}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border ${t.border} ${t.surface} hover:border-[var(--cheza-accent,#007BFF)] transition-colors ${t.text} disabled:opacity-40 whitespace-nowrap`}
              >
                {busy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <BotIconComponent type={botKey} className="w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)]" />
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
              onClick={() => onApplyMention(member.username!)}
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
              onClick={() => onPickSlashCommand(item)}
              className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-between gap-2 text-xs"
            >
              <span className="font-mono font-bold text-[var(--cheza-accent,#007BFF)]">{item.cmd}</span>
              <span className={t.muted}>{item.hint}</span>
            </button>
          ))}
        </div>
      )}

      {editingId && (
        <div
          className={`mb-2 p-2.5 ${t.surface} rounded-xl border ${t.border} flex items-center justify-between gap-3 animate-slide-up`}
        >
          <div className="truncate flex-1">
            <p className="text-xs font-semibold text-amber-500">Editing message</p>
            <p className={`text-xs truncate ${t.muted}`}>
              Make changes below or cancel to restore your draft
            </p>
          </div>
          <button
            type="button"
            onClick={onCancelEdit}
            aria-label="Cancel edit"
            className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-black/5 ${t.text}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {replyTo && (
        <div
          className={`mb-2 p-2.5 ${t.surface} rounded-xl border ${t.border} flex items-center justify-between gap-3 animate-slide-up`}
        >
          <div className="truncate flex-1">
            <p className="text-xs font-semibold text-[var(--cheza-accent,#007BFF)]">
              Replying to {replyTo.senderUsername ? `@${replyTo.senderUsername}` : replyTo.senderName}
            </p>
            {replyTo.e2eeError ? (
              <p className={`text-xs mt-0.5 flex items-center ${t.muted}`} aria-label="Encrypted message">
                <Lock className="w-3 h-3 shrink-0" />
              </p>
            ) : (
              <p className={`text-xs truncate ${t.muted}`}>{formatReplyPreview(replyTo)}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onCancelReply}
            aria-label="Cancel reply"
            className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-black/5 ${t.text}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {uploadProgress && (
        <div
          className={`mb-2 px-3 py-2 rounded-xl ${t.surface} border ${t.border} flex items-center gap-3`}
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
            onClick={onCancelUpload}
            aria-label="Cancel upload"
            className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-black/5 ${t.muted}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Active mode chips above main row */}
      {!isRecording && (
        <ActiveModeChips
          theme={theme}
          isViewOnceMode={isViewOnceMode}
          ghostSeconds={ghostSeconds}
          isSpoilerMode={isSpoilerMode}
          onClearViewOnce={onToggleViewOnce}
          onClearGhost={onClearGhostTimer}
          onClearSpoiler={onToggleSpoiler}
        />
      )}

      {/* Main row or Voice recording bar */}
      {isRecording ? (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-2 rounded-3xl ${t.surface} border ${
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
              onClick={() => onStopVoiceRecording(true)}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold ${t.muted} hover:bg-black/5`}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onStopVoiceRecording(false)}
              className="min-h-[40px] px-3.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Send</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-end gap-1 sm:gap-2 min-w-0 w-full">
          {/* + Tray Toggle */}
          <button
            type="button"
            onClick={handleToggleTray}
            aria-label={panel === 'tray' ? 'Close actions tray' : 'Open actions tray'}
            aria-expanded={panel === 'tray'}
            title="More actions"
            className={`w-10 h-10 sm:w-11 sm:h-11 shrink-0 rounded-full flex items-center justify-center border transition-colors duration-150 ${
              panel === 'tray'
                ? 'bg-[var(--cheza-accent,#007BFF)] text-white border-transparent'
                : `${t.surface} ${t.border} ${t.text} hover:bg-black/5 dark:hover:bg-white/5`
            }`}
          >
            <Plus
              className={`w-5 h-5 transition-transform duration-150 ${
                panel === 'tray' ? 'rotate-45' : 'rotate-0'
              }`}
              aria-hidden="true"
            />
          </button>

          {/* Center Pill: [Emoji/Keyboard Toggle | Auto-grow Textarea | (AI Polish on sm+) | Paperclip] */}
          <div
            className={`${t.input} rounded-3xl flex-1 min-w-0 flex items-end px-0.5 sm:px-1.5 py-0.5 border ${t.border} focus-within:border-[var(--cheza-accent,#007BFF)] transition-colors`}
          >
            <button
              type="button"
              onClick={handleToggleEmojiPanel}
              aria-label={panel === 'emoji' ? 'Show keyboard' : 'Open emoji, GIF, and sticker panel'}
              aria-expanded={panel === 'emoji'}
              title={panel === 'emoji' ? 'Keyboard' : 'Emoji, GIF & Stickers'}
              className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center transition-colors ${
                panel === 'emoji'
                  ? 'text-[var(--cheza-accent,#007BFF)]'
                  : `${t.muted} hover:text-[var(--cheza-accent,#007BFF)]`
              }`}
            >
              {panel === 'emoji' ? (
                <Keyboard className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Smile className="w-5 h-5" aria-hidden="true" />
              )}
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={inputText}
              onFocus={() => {
                if (panel !== 'none') setPanel('none');
              }}
              onPointerDown={() => {
                if (panel !== 'none') setPanel('none');
              }}
              onSelect={syncCursorFromTextarea}
              onClick={syncCursorFromTextarea}
              onKeyUp={syncCursorFromTextarea}
              onInput={resizeTextarea}
              onChange={(e) => {
                const next = e.target.value;
                cursorRangeRef.current = {
                  start: e.target.selectionStart ?? next.length,
                  end: e.target.selectionEnd ?? next.length,
                };
                setInputText(next);
                onTypingSignal(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isMobileViewport && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  onSend();
                }
              }}
              onPaste={(e) => {
                const files = e.clipboardData?.files;
                if (files && files.length > 0) {
                  e.preventDefault();
                  onStageFiles(files);
                }
              }}
              placeholder={
                editingId
                  ? 'Edit message...'
                  : isSpoilerMode
                    ? 'Write a hidden spoiler...'
                    : 'Message...'
              }
              aria-label="Message input"
              className={`flex-1 min-w-0 bg-transparent py-2.5 px-1 leading-5 outline-none text-sm font-medium placeholder:opacity-55 resize-none overflow-y-hidden max-h-[8rem] ${t.text}`}
            />

            {hasText && (
              <button
                type="button"
                onClick={onPolishDraft}
                disabled={isPolishing}
                aria-label="Polish message with AI"
                title="Polish message"
                className="hidden sm:flex w-10 h-10 shrink-0 items-center justify-center rounded-full text-[var(--cheza-accent,#007BFF)] hover:bg-blue-500/10 transition-colors disabled:opacity-40"
              >
                {isPolishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              </button>
            )}

            <button
              type="button"
              onClick={() => generalAttachInputRef.current?.click()}
              aria-label="Attach file"
              title="Attach photo, video, or document"
              className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center ${t.muted} hover:text-[var(--cheza-accent,#007BFF)] transition-colors`}
            >
              <Paperclip className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {/* Right Action: Derived Mic <-> Send Circular Button */}
          <div ref={sendOptionsMenuRef} className="relative shrink-0">
            {hasText && !editingId && showSendOptions && (
              <div
                role="menu"
                aria-label="Message delivery options"
                className="absolute right-0 bottom-full z-50 mb-2 w-60 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 shadow-xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => onSend(undefined, 'SILENT')}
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
                  onClick={() => onSend(undefined, 'URGENT')}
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

            {hasText ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.91 }}
                whileHover={{ scale: 1.04 }}
                transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                aria-label="Send message; hold for delivery options"
                title="Send message (hold for options)"
                aria-haspopup="menu"
                aria-expanded={showSendOptions}
                onPointerDown={onSendPointerDown}
                onPointerUp={onSendPointerClear}
                onPointerLeave={onSendPointerClear}
                onPointerCancel={onSendPointerClear}
                onContextMenu={onSendContextMenu}
                onKeyDown={onSendKeyDown}
                onClick={() => {
                  triggerHaptic('light');
                  onSendClick();
                }}
                className="w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center rounded-full text-white transition-opacity hover:opacity-95 shadow-sm"
                style={{ backgroundColor: effectiveAccentHex || 'var(--cheza-accent, #007BFF)' }}
              >
                <Send className="w-4 h-4" aria-hidden="true" />
              </motion.button>
            ) : (
              <button
                type="button"
                onPointerDown={onPointerDownVoiceButton}
                title="Tap to record or hold & slide left to cancel (max 2 min)"
                aria-label="Record voice note"
                className={`w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center rounded-full ${t.surface} border ${t.border} ${t.text} hover:border-[var(--cheza-accent,#007BFF)] transition-colors touch-none`}
              >
                <Mic className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Unified single bottom panel: 'tray' or 'emoji' (150ms translate/opacity transition) */}
      {!isRecording && panel === 'tray' && (
        <motion.div
          key="composer-panel-tray"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15, ease: 'easeOut' }}
        >
          <ComposerTray
            theme={theme}
            isViewOnceMode={isViewOnceMode}
            ghostSeconds={ghostSeconds}
            isSpoilerMode={isSpoilerMode}
            hasDraftText={hasText}
            isPolishing={isPolishing}
            onPickPhoto={() => photoInputRef.current?.click()}
            onPickVideo={() => videoInputRef.current?.click()}
            onPickDocument={() => docInputRef.current?.click()}
            onOpenVault={onOpenVault}
            onOpenGames={onOpenGames}
            onLaunchDuel={onLaunchDuel}
            onOpenPoll={onOpenPoll}
            onToggleViewOnce={onToggleViewOnce}
            onCycleGhostTimer={onCycleGhostTimer}
            onOpenSchedule={onOpenSchedule}
            onToggleSpoiler={onToggleSpoiler}
            onPolishDraft={onPolishDraft}
            onSendSoundEffect={onSendSoundEffect}
            onClose={() => setPanel('none')}
          />
        </motion.div>
      )}

      {!isRecording && panel === 'emoji' && (
        <motion.div
          key="composer-panel-emoji"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15, ease: 'easeOut' }}
        >
          <EmojiPanel
            theme={theme}
            authToken={authToken}
            heightPx={panelHeight}
            activeTab={emojiTab}
            onChangeTab={setEmojiTab}
            onSelectEmoji={handleInsertEmoji}
            onBackspace={handleBackspace}
            onSelectGif={(gif) => {
              onSelectGif(gif);
              setPanel('none');
            }}
            onSelectSticker={async (sticker) => {
              await onSelectSticker(sticker);
              setPanel('none');
            }}
          />
        </motion.div>
      )}
    </div>
  );
};
