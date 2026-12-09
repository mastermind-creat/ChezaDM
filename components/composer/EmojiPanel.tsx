import React, { useEffect, useRef, useState } from 'react';
import { Delete, Search, X } from 'lucide-react';
import { THEMES } from '../../constants';
import { GifData, ThemeType } from '../../types';
import { EmojiTab } from './EmojiTab';
import { GifTab } from './GifTab';
import { StickerTab } from './StickerTab';
import { StickerItem } from './stickerData';

export type EmojiPanelTab = 'emoji' | 'gif' | 'stickers';

interface EmojiPanelProps {
  theme: ThemeType;
  authToken: string | null;
  heightPx: number;
  activeTab: EmojiPanelTab;
  onChangeTab: (tab: EmojiPanelTab) => void;
  onSelectEmoji: (unicode: string) => void;
  onBackspace: () => void;
  onSelectGif: (gif: GifData) => void;
  onSelectSticker: (sticker: StickerItem) => Promise<void> | void;
}

export const EmojiPanel: React.FC<EmojiPanelProps> = ({
  theme,
  authToken,
  heightPx,
  activeTab,
  onChangeTab,
  onSelectEmoji,
  onBackspace,
  onSelectGif,
  onSelectSticker,
}) => {
  const t = THEMES[theme];
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (searchOpen) {
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [searchOpen]);

  // Clear search when switching tabs if user didn't want cross-tab stale filter
  const handleSwitchTab = (tab: EmojiPanelTab) => {
    onChangeTab(tab);
    setSearchQuery('');
  };

  const searchPlaceholder =
    activeTab === 'emoji'
      ? 'Search emojis...'
      : activeTab === 'gif'
        ? 'Search Giphy GIFs...'
        : 'Search stickers...';

  return (
    <div
      role="region"
      aria-label="Emoji, GIF, and Sticker panel"
      style={{ height: `${heightPx}px` }}
      className={`mt-2 border-t ${t.border} ${t.card} flex flex-col overflow-hidden transition-all duration-150`}
    >
      {/* Drag handle */}
      <div className="flex justify-center pt-1.5 pb-1 shrink-0" aria-hidden="true">
        <span className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
      </div>

      {/* Top chrome: Search toggle/input + Segmented control [Emoji | GIF | Stickers] + Backspace */}
      <div className={`px-2 pb-1.5 flex items-center gap-1.5 border-b ${t.border} shrink-0`}>
        {searchOpen ? (
          <div className={`flex-1 min-w-0 flex items-center gap-1.5 px-2.5 h-10 rounded-2xl ${t.input} border ${t.border}`}>
            <Search className={`w-4 h-4 shrink-0 ${t.muted}`} aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className={`flex-1 min-w-0 bg-transparent text-xs font-medium outline-none ${t.text}`}
            />
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchOpen(false);
              }}
              aria-label="Close search"
              className={`min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg ${t.muted} hover:bg-black/5 dark:hover:bg-white/5`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search emojis, GIFs, or stickers"
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl ${t.muted} hover:bg-black/5 dark:hover:bg-white/5 transition-colors shrink-0`}
            >
              <Search className="w-4 h-4" />
            </button>

            <div
              role="tablist"
              aria-label="Expression type"
              className={`flex-1 min-w-0 p-0.5 rounded-2xl ${t.surface} border ${t.border} grid grid-cols-3 gap-0.5`}
            >
              {(
                [
                  { id: 'emoji', label: 'Emoji' },
                  { id: 'gif', label: 'GIF' },
                  { id: 'stickers', label: 'Stickers' },
                ] as const
              ).map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => handleSwitchTab(tab.id)}
                    className={`min-h-[36px] rounded-xl text-xs font-bold transition-all duration-150 ${
                      selected
                        ? `${t.card} ${t.text} shadow-sm`
                        : `${t.muted} hover:opacity-90`
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {activeTab === 'emoji' && (
          <button
            type="button"
            onClick={onBackspace}
            aria-label="Backspace"
            title="Delete character"
            className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl ${t.muted} hover:bg-black/5 dark:hover:bg-white/5 active:scale-90 transition-all shrink-0`}
          >
            <Delete className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Active tab body */}
      {activeTab === 'emoji' && (
        <EmojiTab
          theme={theme}
          searchQuery={searchQuery}
          onSelectEmoji={onSelectEmoji}
        />
      )}
      {activeTab === 'gif' && (
        <GifTab
          theme={theme}
          authToken={authToken}
          searchQuery={searchQuery}
          onSelectGif={onSelectGif}
        />
      )}
      {activeTab === 'stickers' && (
        <StickerTab
          theme={theme}
          searchQuery={searchQuery}
          onSelectSticker={onSelectSticker}
        />
      )}
    </div>
  );
};
