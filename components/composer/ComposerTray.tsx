import React, { useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  CalendarClock,
  Clock,
  Eye,
  EyeOff,
  FileText,
  Film,
  FolderOpen,
  Gamepad2,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Swords,
  Volume2,
} from 'lucide-react';
import { THEMES } from '../../constants';
import { SOUNDBOARD_EFFECTS } from '../../utils/soundEffects';
import { ThemeType } from '../../types';

interface ComposerTrayProps {
  theme: ThemeType;
  isViewOnceMode: boolean;
  ghostSeconds: 0 | 60 | 600 | 3600;
  isSpoilerMode: boolean;
  hasDraftText: boolean;
  isPolishing: boolean;
  onPickPhoto: () => void;
  onPickVideo: () => void;
  onPickDocument: () => void;
  onOpenVault: () => void;
  onOpenGames: () => void;
  onLaunchDuel: () => void;
  onOpenPoll: () => void;
  onToggleViewOnce: () => void;
  onCycleGhostTimer: () => void;
  onOpenSchedule: () => void;
  onToggleSpoiler: () => void;
  onPolishDraft: () => void;
  onSendSoundEffect: (effectId: string, label: string) => void;
  onClose: () => void;
}

export const ComposerTray: React.FC<ComposerTrayProps> = ({
  theme,
  isViewOnceMode,
  ghostSeconds,
  isSpoilerMode,
  hasDraftText,
  isPolishing,
  onPickPhoto,
  onPickVideo,
  onPickDocument,
  onOpenVault,
  onOpenGames,
  onLaunchDuel,
  onOpenPoll,
  onToggleViewOnce,
  onCycleGhostTimer,
  onOpenSchedule,
  onToggleSpoiler,
  onPolishDraft,
  onSendSoundEffect,
  onClose,
}) => {
  const [showSoundDrops, setShowSoundDrops] = useState(false);
  const t = THEMES[theme];

  const ghostLabel =
    ghostSeconds === 0 ? 'Timer' : ghostSeconds === 60 ? 'Timer · 1m' : ghostSeconds === 600 ? 'Timer · 10m' : 'Timer · 1h';

  if (showSoundDrops) {
    return (
      <div
        role="region"
        aria-label="Soundboard drops"
        className={`mt-2 pt-2.5 pb-1 border-t ${t.border} animate-slide-up`}
      >
        <div className="flex items-center justify-between gap-2 mb-2 px-1">
          <button
            type="button"
            onClick={() => setShowSoundDrops(false)}
            aria-label="Back to composer actions"
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-xl text-xs font-semibold ${t.surface} ${t.text} border ${t.border}`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
          <span className={`text-xs font-semibold ${t.muted}`}>Drop a live sound cue</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {SOUNDBOARD_EFFECTS.map((fx) => (
            <button
              key={fx.id}
              type="button"
              onClick={() => {
                onSendSoundEffect(fx.id, fx.label);
                setShowSoundDrops(false);
                onClose();
              }}
              className={`min-h-[46px] px-3 py-2 rounded-2xl border ${t.border} ${t.surface} hover:border-[var(--cheza-accent,#007BFF)] text-left transition-colors`}
            >
              <p className={`text-xs font-semibold truncate ${t.text}`}>{fx.label}</p>
              <p className={`text-[10px] truncate ${t.muted}`}>{fx.hint}</p>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const actions = [
    {
      id: 'photo',
      label: 'Photo',
      icon: ImageIcon,
      tint: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
      active: false,
      onClick: () => {
        onClose();
        onPickPhoto();
      },
    },
    {
      id: 'video',
      label: 'Video',
      icon: Film,
      tint: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
      active: false,
      onClick: () => {
        onClose();
        onPickVideo();
      },
    },
    {
      id: 'file',
      label: 'File',
      icon: FileText,
      tint: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
      active: false,
      onClick: () => {
        onClose();
        onPickDocument();
      },
    },
    {
      id: 'games',
      label: 'Games',
      icon: Gamepad2,
      tint: 'bg-pink-500/15 text-pink-600 dark:text-pink-400',
      active: false,
      onClick: () => {
        onClose();
        onOpenGames();
      },
    },
    {
      id: 'view-once',
      label: 'View-once',
      icon: Eye,
      tint: isViewOnceMode
        ? 'bg-violet-500 text-white'
        : 'bg-violet-500/15 text-violet-600 dark:text-violet-400',
      active: isViewOnceMode,
      onClick: () => {
        onToggleViewOnce();
        onClose();
      },
    },
    {
      id: 'timer',
      label: ghostLabel,
      icon: Clock,
      tint:
        ghostSeconds > 0
          ? 'bg-amber-500 text-white'
          : 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
      active: ghostSeconds > 0,
      onClick: () => {
        onCycleGhostTimer();
        onClose();
      },
    },
    {
      id: 'schedule',
      label: 'Schedule',
      icon: CalendarClock,
      tint: 'bg-orange-500/15 text-orange-600 dark:text-orange-400',
      active: false,
      onClick: () => {
        onClose();
        onOpenSchedule();
      },
    },
    {
      id: 'sound',
      label: 'Sound',
      icon: Volume2,
      tint: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
      active: false,
      onClick: () => setShowSoundDrops(true),
    },
    {
      id: 'preview',
      label: isSpoilerMode ? 'Spoiler ON' : 'Preview',
      icon: isSpoilerMode ? EyeOff : Eye,
      tint: isSpoilerMode
        ? 'bg-indigo-600 text-white'
        : 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
      active: isSpoilerMode,
      onClick: () => {
        onToggleSpoiler();
        onClose();
      },
    },
    {
      id: 'poll',
      label: 'Poll',
      icon: BarChart3,
      tint: 'bg-teal-500/15 text-teal-600 dark:text-teal-400',
      active: false,
      onClick: () => {
        onClose();
        onOpenPoll();
      },
    },
    {
      id: 'vault',
      label: 'Vault',
      icon: FolderOpen,
      tint: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
      active: false,
      onClick: () => {
        onClose();
        onOpenVault();
      },
    },
    hasDraftText
      ? {
          id: 'polish',
          label: isPolishing ? 'Polishing' : 'Polish AI',
          icon: isPolishing ? Loader2 : Sparkles,
          tint: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
          active: false,
          spin: isPolishing,
          onClick: () => {
            onPolishDraft();
            onClose();
          },
        }
      : {
          id: 'duel',
          label: 'Duel',
          icon: Swords,
          tint: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400',
          active: false,
          onClick: () => {
            onClose();
            onLaunchDuel();
          },
        },
  ];

  return (
    <div
      role="region"
      aria-label="Composer actions tray"
      className={`mt-2 pt-3 pb-1 border-t ${t.border} transition-all duration-150`}
    >
      <div className="grid grid-cols-4 gap-2">
        {actions.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-pressed={item.active || undefined}
              className={`min-h-[68px] px-1.5 py-2 rounded-2xl flex flex-col items-center justify-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/5 active:scale-95 transition-transform duration-150 ${
                item.active ? `ring-1 ring-[var(--cheza-accent,#007BFF)] ${t.surface}` : ''
              }`}
            >
              <span
                className={`w-11 h-11 rounded-2xl flex items-center justify-center ${item.tint}`}
              >
                <Icon
                  className={`w-5 h-5 ${item.spin ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </span>
              <span className={`text-[11px] font-semibold leading-tight truncate max-w-full ${t.text}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
