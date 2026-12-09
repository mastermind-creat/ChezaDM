import React, { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { THEMES } from '../../constants';
import { ThemeType } from '../../types';
import { CHEZA_STICKERS, StickerItem } from './stickerData';

interface StickerTabProps {
  theme: ThemeType;
  searchQuery: string;
  onSelectSticker: (sticker: StickerItem) => Promise<void> | void;
}

export const StickerTab: React.FC<StickerTabProps> = ({
  theme,
  searchQuery,
  onSelectSticker,
}) => {
  const t = THEMES[theme];
  const [sendingId, setSendingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return CHEZA_STICKERS;
    return CHEZA_STICKERS.filter(
      (s) =>
        s.label.toLowerCase().includes(q) ||
        s.caption.toLowerCase().includes(q) ||
        s.keywords.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const handleTap = async (sticker: StickerItem) => {
    if (sendingId) return;
    setSendingId(sticker.id);
    try {
      await onSelectSticker(sticker);
    } finally {
      setSendingId(null);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5">
      <div className="flex items-center justify-between px-1 pb-2">
        <span className={`text-[11px] font-bold uppercase tracking-wider ${t.muted}`}>
          Cheza Originals
        </span>
        <span className={`text-[10px] ${t.muted}`}>Tap to send</span>
      </div>

      {filtered.length === 0 ? (
        <div className="h-40 flex items-center justify-center text-center">
          <p className={`text-xs ${t.muted}`}>No stickers match your search.</p>
        </div>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {filtered.map((sticker) => {
            const busy = sendingId === sticker.id;
            return (
              <button
                key={sticker.id}
                type="button"
                disabled={Boolean(sendingId)}
                onClick={() => handleTap(sticker)}
                aria-label={`Send ${sticker.label} sticker`}
                className={`relative rounded-2xl p-2 border ${t.border} flex flex-col items-center justify-center gap-1 aspect-square hover:scale-[1.03] active:scale-95 transition-transform duration-150 disabled:opacity-60`}
                style={{ backgroundColor: sticker.bg }}
              >
                <span className="text-3xl sm:text-4xl leading-none select-none" aria-hidden="true">
                  {sticker.emoji}
                </span>
                <span
                  className="px-2 py-0.5 rounded-full text-[9px] font-extrabold tracking-wide text-white truncate max-w-full"
                  style={{ backgroundColor: sticker.accent }}
                >
                  {sticker.caption}
                </span>
                {busy && (
                  <span className="absolute inset-0 rounded-2xl bg-black/25 flex items-center justify-center">
                    <Loader2 className="w-5 h-5 animate-spin text-white" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
