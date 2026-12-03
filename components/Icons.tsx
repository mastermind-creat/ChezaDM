import React from 'react';
import {
  Bot,
  Contrast,
  FileText,
  Flame,
  Heart,
  Languages,
  Laugh,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
  ThumbsUp,
  Flag,
} from 'lucide-react';
import { BotType, ThemeType } from '../types';

export const BotIcon: React.FC<{ type: BotType; className?: string }> = ({
  type,
  className = 'w-4 h-4',
}) => {
  switch (type) {
    case BotType.MODERATOR:
      return <ShieldCheck className={className} />;
    case BotType.TRANSLATOR:
      return <Languages className={className} />;
    case BotType.MEME:
      return <Laugh className={className} />;
    case BotType.SUMMARY:
      return <FileText className={className} />;
    case BotType.HELPER:
    default:
      return <Bot className={className} />;
  }
};

export const REACTION_ITEMS = [
  { key: 'heart', label: 'Love' },
  { key: 'like', label: 'Like' },
  { key: 'laugh', label: 'Haha' },
  { key: 'flame', label: 'Fire' },
  { key: 'sparkle', label: 'Celebrate' },
] as const;

export const ReactionIcon: React.FC<{ reactionKey: string; className?: string }> = ({
  reactionKey,
  className = 'w-3.5 h-3.5',
}) => {
  switch (reactionKey) {
    case 'heart':
    case '❤️':
      return <Heart className={`${className} text-rose-500 fill-rose-500`} />;
    case 'like':
    case '👍':
      return <ThumbsUp className={`${className} text-blue-500`} />;
    case 'laugh':
    case '😂':
      return <Laugh className={`${className} text-amber-500`} />;
    case 'flame':
    case '🔥':
      return <Flame className={`${className} text-orange-500`} />;
    case 'sparkle':
    case '🙌':
    default:
      return <Sparkles className={`${className} text-emerald-500`} />;
  }
};

export const ThemeIcon: React.FC<{ type: ThemeType; className?: string }> = ({
  type,
  className = 'w-4 h-4',
}) => {
  switch (type) {
    case 'light':
      return <Sun className={className} />;
    case 'amoled':
      return <Contrast className={className} />;
    case 'dark':
    case 'midnight':
      return <Moon className={className} />;
    case 'kenya':
      return <Flag className={className} />;
    case 'sunset':
      return <Flame className={className} />;
    case 'matrix':
      return <Terminal className={className} />;
    default:
      return <Sun className={className} />;
  }
};
