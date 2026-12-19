import { CallData, MessageType, RoomLastMessageSummary } from '@shared/types';
import { stripMarkdownFormatting } from '@shared/utils/richText';

export interface SmartPreview {
  text: string;
  icon?: string; // lucide-react-native icon name, e.g. 'Camera'
  tone: 'default' | 'missed' | 'spoiler';
}

/** currentUserId is needed for "You: " prefix. isDirect controls the senderPrefix logic. */
export function buildSmartPreview(
  last: RoomLastMessageSummary | null | undefined,
  isDirect: boolean,
  currentUserId: string
): SmartPreview {
  if (!last) {
    return {
      text: isDirect ? 'Say hello to start chatting' : 'Tap to open',
      tone: 'default',
    };
  }

  const isMine = last.senderId === currentUserId;
  const senderPrefix = !isDirect
    ? isMine
      ? 'You: '
      : `${last.senderName.split(' ')[0] || 'Member'}: `
    : '';

  if (
    last.e2eeError ||
    last.e2eeEncrypted ||
    (typeof last.content === 'string' && last.content.startsWith('e2ee:v1:'))
  ) {
    return {
      icon: 'Lock',
      text: `${senderPrefix}Encrypted message`,
      tone: 'default',
    };
  }

  if (last.isSpoiler) {
    return {
      icon: 'Sparkles',
      text: `${senderPrefix}Hidden spoiler`,
      tone: 'spoiler',
    };
  }

  switch (last.type) {
    case MessageType.IMAGE:
      return {
        icon: 'Camera',
        text: `${senderPrefix}Photo`,
        tone: 'default',
      };
    case MessageType.VIDEO:
      return {
        icon: 'Video',
        text: `${senderPrefix}Video`,
        tone: 'default',
      };
    case MessageType.AUDIO:
      return {
        icon: 'Mic',
        text: `${senderPrefix}Voice message`,
        tone: 'default',
      };
    case MessageType.GIF:
    case MessageType.STICKER:
      return {
        icon: 'Film',
        text: `${senderPrefix}GIF`,
        tone: 'default',
      };
    case MessageType.FILE:
      return {
        icon: 'FileText',
        text: `${senderPrefix}${last.meta?.file?.name ?? 'Document'}`,
        tone: 'default',
      };
    case MessageType.POLL:
      return {
        icon: 'ListChecks',
        text: `${senderPrefix}Poll`,
        tone: 'default',
      };
    case MessageType.TRIVIA:
      return {
        icon: 'Sparkles',
        text: `${senderPrefix}Trivia challenge`,
        tone: 'default',
      };
    case MessageType.SPLIT:
      return {
        icon: 'Receipt',
        text: `${senderPrefix}Bill split`,
        tone: 'default',
      };
    case MessageType.ICEBREAKER:
      return {
        icon: 'Flame',
        text: `${senderPrefix}Icebreaker`,
        tone: 'default',
      };
    case MessageType.SOUNDBOARD:
      return {
        icon: 'Volume2',
        text: `${senderPrefix}Sound cue`,
        tone: 'default',
      };
    case MessageType.DUEL:
      return {
        icon: 'Gamepad2',
        text: `${senderPrefix}Mini duel`,
        tone: 'default',
      };
    case MessageType.TIMER:
      return {
        icon: 'Clock',
        text: `${senderPrefix}Shared timer`,
        tone: 'default',
      };
    case MessageType.CALL: {
      try {
        const call = JSON.parse(last.content) as CallData;
        const kindLabel = call.kind === 'video' ? 'Video call' : 'Voice call';
        if (
          call.outcome === 'missed' ||
          call.outcome === 'declined' ||
          call.outcome === 'busy'
        ) {
          return {
            icon: 'PhoneMissed',
            text: `${kindLabel} · Missed`,
            tone: 'missed',
          };
        }
        return {
          icon: call.kind === 'video' ? 'Video' : 'PhoneCall',
          text: `${kindLabel} · Ended`,
          tone: 'default',
        };
      } catch {
        return {
          icon: 'PhoneCall',
          text: 'Call update',
          tone: 'default',
        };
      }
    }
    default: {
      const clean = stripMarkdownFormatting(last.content) || 'New message';
      if (last.meta?.momentReply) {
        return {
          icon: 'Sparkles',
          text: `${senderPrefix}Status reply · ${clean}`,
          tone: 'default',
        };
      }
      return {
        text: `${senderPrefix}${clean}`,
        tone: 'default',
      };
    }
  }
}

export function formatConversationTimestamp(ts: number): string {
  const date = new Date(ts);
  const now = new Date();

  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return 'Yesterday';
  }

  const diffDays = Math.floor((now.getTime() - ts) / 86_400_000);
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }

  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
