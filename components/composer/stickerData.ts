export interface StickerItem {
  id: string;
  label: string;
  keywords: string;
  bg: string;
  accent: string;
  textColor: string;
  emoji: string;
  caption: string;
}

// TODO: Connect remote sticker pack catalog / user-uploaded custom sticker packs.
export const CHEZA_STICKERS: StickerItem[] = [
  {
    id: 'sawa',
    label: 'Sawa!',
    keywords: 'ok sawa cool agreed thumbs up',
    bg: '#FFF4E6',
    accent: '#F97316',
    textColor: '#9A3412',
    emoji: '👌',
    caption: 'SAWA!',
  },
  {
    id: 'jambo',
    label: 'Jambo!',
    keywords: 'hi hello jambo wave greeting',
    bg: '#ECFDF5',
    accent: '#10B981',
    textColor: '#065F46',
    emoji: '👋',
    caption: 'JAMBO!',
  },
  {
    id: 'fire',
    label: 'On Fire',
    keywords: 'fire lit hot amazing',
    bg: '#FEF2F2',
    accent: '#EF4444',
    textColor: '#991B1B',
    emoji: '🔥',
    caption: 'PURE FIRE',
  },
  {
    id: 'chai-time',
    label: 'Chai Time',
    keywords: 'chai tea coffee break chill',
    bg: '#FEF3C7',
    accent: '#D97706',
    textColor: '#78350F',
    emoji: '☕',
    caption: 'CHAI TIME',
  },
  {
    id: 'vibe',
    label: 'Good Vibes',
    keywords: 'vibe cool sunglasses chill',
    bg: '#EEF2FF',
    accent: '#6366F1',
    textColor: '#3730A3',
    emoji: '😎',
    caption: 'GOOD VIBES',
  },
  {
    id: 'haha',
    label: 'Dead Haha',
    keywords: 'lol haha laugh funny',
    bg: '#FDF2F8',
    accent: '#EC4899',
    textColor: '#831843',
    emoji: '😂',
    caption: 'HAHAHA',
  },
  {
    id: 'gg',
    label: 'GG!',
    keywords: 'gg game win trophy',
    bg: '#F0FDF4',
    accent: '#22C55E',
    textColor: '#14532D',
    emoji: '🏆',
    caption: 'GG WELL PLAYED',
  },
  {
    id: 'love-it',
    label: 'Love It',
    keywords: 'love heart adore',
    bg: '#FFF1F2',
    accent: '#F43F5E',
    textColor: '#881337',
    emoji: '🫶',
    caption: 'LOVE IT',
  },
  {
    id: 'on-my-way',
    label: 'OMW',
    keywords: 'omw on my way fast rocket',
    bg: '#EFF6FF',
    accent: '#3B82F6',
    textColor: '#1E3A8A',
    emoji: '🚀',
    caption: 'ON MY WAY',
  },
  {
    id: 'mind-blown',
    label: 'Whoa!',
    keywords: 'whoa mind blown shocked omg',
    bg: '#F5F3FF',
    accent: '#8B5CF6',
    textColor: '#4C1D95',
    emoji: '🤯',
    caption: 'WHOA!!',
  },
  {
    id: 'hundred',
    label: '100%',
    keywords: '100 facts real true',
    bg: '#FEFCE8',
    accent: '#EAB308',
    textColor: '#713F12',
    emoji: '💯',
    caption: 'FACTS 100',
  },
  {
    id: 'shhh',
    label: 'Lowkey',
    keywords: 'shhh quiet secret lowkey',
    bg: '#F1F5F9',
    accent: '#475569',
    textColor: '#0F172A',
    emoji: '🤫',
    caption: 'LOWKEY...',
  },
];

const cachedStickerFiles = new Map<string, File>();

/**
 * Renders a sticker card onto a crisp 320x320 PNG File so sending a sticker
 * runs through the exact same encrypted/compressed upload + image pipeline as photos.
 */
export async function stickerToImageFile(sticker: StickerItem): Promise<File> {
  const existing = cachedStickerFiles.get(sticker.id);
  if (existing) return existing;

  const size = 320;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    throw new Error('Could not render sticker');
  }

  // Rounded badge background
  const pad = 18;
  const w = size - pad * 2;
  const r = 56;
  ctx.clearRect(0, 0, size, size);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pad + r, pad);
  ctx.lineTo(pad + w - r, pad);
  ctx.quadraticCurveTo(pad + w, pad, pad + w, pad + r);
  ctx.lineTo(pad + w, pad + w - r);
  ctx.quadraticCurveTo(pad + w, pad + w, pad + w - r, pad + w);
  ctx.lineTo(pad + r, pad + w);
  ctx.quadraticCurveTo(pad, pad + w, pad, pad + w - r);
  ctx.lineTo(pad, pad + r);
  ctx.quadraticCurveTo(pad, pad, pad + r, pad);
  ctx.closePath();

  ctx.fillStyle = sticker.bg;
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = sticker.accent;
  ctx.stroke();
  ctx.restore();

  // Large center emoji
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '132px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.fillText(sticker.emoji, size / 2, size / 2 - 22);

  // Crisp caption pill at bottom
  ctx.fillStyle = sticker.accent;
  const pillW = Math.min(248, Math.max(150, sticker.caption.length * 19 + 40));
  const pillH = 44;
  const pillX = (size - pillW) / 2;
  const pillY = size - pad - 58;
  const pr = 22;

  ctx.beginPath();
  ctx.moveTo(pillX + pr, pillY);
  ctx.lineTo(pillX + pillW - pr, pillY);
  ctx.quadraticCurveTo(pillX + pillW, pillY, pillX + pillW, pillY + pr);
  ctx.lineTo(pillX + pillW, pillY + pillH - pr);
  ctx.quadraticCurveTo(pillX + pillW, pillY + pillH, pillX + pillW - pr, pillY + pillH);
  ctx.lineTo(pillX + pr, pillY + pillH);
  ctx.quadraticCurveTo(pillX, pillY + pillH, pillX, pillY + pillH - pr);
  ctx.lineTo(pillX, pillY + pr);
  ctx.quadraticCurveTo(pillX, pillY, pillX + pr, pillY);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 22px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(sticker.caption, size / 2, pillY + pillH / 2 + 1);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((out) => resolve(out), 'image/png')
  );
  if (!blob) {
    throw new Error('Could not encode sticker image');
  }

  const file = new File([blob], `sticker-${sticker.id}.png`, {
    type: 'image/png',
    lastModified: Date.now(),
  });
  cachedStickerFiles.set(sticker.id, file);
  return file;
}
