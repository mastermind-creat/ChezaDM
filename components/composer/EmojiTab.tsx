import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { THEMES } from '../../constants';
import { ThemeType } from '../../types';
import {
  ALL_EMOJIS,
  EMOJI_CATEGORIES,
  EmojiEntry,
  loadRecentEmojis,
  recordRecentEmoji,
} from './emojiData';

interface EmojiTabProps {
  theme: ThemeType;
  searchQuery: string;
  onSelectEmoji: (unicode: string) => void;
}

type FlatRow =
  | { kind: 'header'; key: string; categoryId: string; label: string; top: number; height: number }
  | { kind: 'emojis'; key: string; categoryId: string; items: EmojiEntry[]; top: number; height: number };

const COLS = 8;
const HEADER_HEIGHT = 28;
const ROW_HEIGHT = 44;
const OVERSCAN_PX = 180;

export const EmojiTab: React.FC<EmojiTabProps> = ({
  theme,
  searchQuery,
  onSelectEmoji,
}) => {
  const t = THEMES[theme];
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [recentChars, setRecentChars] = useState<string[]>(() => loadRecentEmojis());
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(220);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientHeight > 0) setContainerHeight(el.clientHeight);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const sections = useMemo(() => {
    if (normalizedQuery) {
      const matches = ALL_EMOJIS.filter(
        (entry) =>
          entry.char.includes(normalizedQuery) || entry.keywords.includes(normalizedQuery)
      );
      return [
        {
          id: 'search',
          label: matches.length > 0 ? `Results (${matches.length})` : 'No matching emojis',
          icon: '🔍',
          emojis: matches,
        },
      ];
    }

    const recentSection =
      recentChars.length > 0
        ? [
            {
              id: 'recents',
              label: 'Recently used',
              icon: '🕒',
              emojis: recentChars.map((char) => ({
                char,
                name: char,
                keywords: char,
              })),
            },
          ]
        : [];

    return [...recentSection, ...EMOJI_CATEGORIES];
  }, [normalizedQuery, recentChars]);

  const { flatRows, totalHeight, sectionOffsets } = useMemo(() => {
    const rows: FlatRow[] = [];
    const offsets: Record<string, number> = {};
    let y = 0;

    for (const sec of sections) {
      if (sec.emojis.length === 0 && sec.id !== 'search') continue;
      offsets[sec.id] = y;
      rows.push({
        kind: 'header',
        key: `hdr-${sec.id}`,
        categoryId: sec.id,
        label: sec.label,
        top: y,
        height: HEADER_HEIGHT,
      });
      y += HEADER_HEIGHT;

      for (let i = 0; i < sec.emojis.length; i += COLS) {
        rows.push({
          kind: 'emojis',
          key: `row-${sec.id}-${i}`,
          categoryId: sec.id,
          items: sec.emojis.slice(i, i + COLS),
          top: y,
          height: ROW_HEIGHT,
        });
        y += ROW_HEIGHT;
      }
    }

    return { flatRows: rows, totalHeight: Math.max(y, 120), sectionOffsets: offsets };
  }, [sections]);

  useEffect(() => {
    if (scrollRef.current && normalizedQuery) {
      scrollRef.current.scrollTop = 0;
      setScrollTop(0);
    }
  }, [normalizedQuery]);

  const visibleRows = useMemo(() => {
    const minY = Math.max(0, scrollTop - OVERSCAN_PX);
    const maxY = scrollTop + containerHeight + OVERSCAN_PX;
    return flatRows.filter((row) => row.top + row.height >= minY && row.top <= maxY);
  }, [flatRows, scrollTop, containerHeight]);

  const activeCategory = useMemo(() => {
    let activeId = sections[0]?.id || 'smileys';
    let activeLabel = sections[0]?.label || 'Smileys & Emotion';
    for (const row of flatRows) {
      if (row.kind === 'header' && row.top <= scrollTop + 6) {
        activeId = row.categoryId;
        activeLabel = row.label;
      }
    }
    return { id: activeId, label: activeLabel };
  }, [flatRows, scrollTop, sections]);

  const handlePick = useCallback(
    (char: string) => {
      onSelectEmoji(char);
      setRecentChars(recordRecentEmoji(char));
    },
    [onSelectEmoji]
  );

  const jumpToCategory = (categoryId: string) => {
    const targetTop = sectionOffsets[categoryId];
    if (typeof targetTop === 'number' && scrollRef.current) {
      scrollRef.current.scrollTo({ top: targetTop, behavior: 'smooth' });
    }
  };

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Sticky active category header */}
      <div
        className={`px-3 h-7 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider ${t.muted} border-b ${t.border} shrink-0`}
      >
        <span className="truncate">{activeCategory.label}</span>
        {!normalizedQuery && recentChars.length > 0 && activeCategory.id === 'recents' && (
          <span className="text-[10px] font-medium normal-case opacity-75">
            {recentChars.length} recent
          </span>
        )}
      </div>

      {/* Windowed virtualized emoji grid */}
      <div
        ref={scrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-2"
      >
        <div className="relative w-full" style={{ height: `${totalHeight}px` }}>
          {visibleRows.map((row) =>
            row.kind === 'header' ? (
              <div
                key={row.key}
                style={{
                  transform: `translateY(${row.top}px)`,
                  height: `${row.height}px`,
                }}
                className={`absolute inset-x-0 top-0 flex items-center px-1 text-[11px] font-bold uppercase tracking-wider ${t.muted}`}
              >
                {row.label}
              </div>
            ) : (
              <div
                key={row.key}
                style={{
                  transform: `translateY(${row.top}px)`,
                  height: `${row.height}px`,
                }}
                className="absolute inset-x-0 top-0 grid grid-cols-8 gap-0.5 items-center"
              >
                {row.items.map((item, idx) => (
                  <button
                    key={`${row.key}-${item.char}-${idx}`}
                    type="button"
                    onClick={() => handlePick(item.char)}
                    aria-label={item.name}
                    title={item.name}
                    className="h-10 min-w-[40px] w-full flex items-center justify-center rounded-xl text-[24px] leading-none hover:bg-black/5 dark:hover:bg-white/10 active:scale-90 transition-transform duration-100 select-none"
                  >
                    {item.char}
                  </button>
                ))}
              </div>
            )
          )}
        </div>
      </div>

      {/* Bottom category jump bar */}
      {!normalizedQuery && (
        <div
          role="tablist"
          aria-label="Emoji categories"
          className={`flex items-center justify-around gap-0.5 px-1.5 py-1 border-t ${t.border} ${t.surface} shrink-0`}
        >
          {sections.map((sec) => {
            const active = activeCategory.id === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={sec.label}
                title={sec.label}
                onClick={() => jumpToCategory(sec.id)}
                className={`min-w-[34px] h-9 flex-1 max-w-[44px] rounded-xl flex items-center justify-center text-base transition-colors ${
                  active
                    ? 'bg-[var(--cheza-accent,#007BFF)]/15 text-[var(--cheza-accent,#007BFF)] ring-1 ring-[var(--cheza-accent,#007BFF)]/40'
                    : `${t.muted} hover:bg-black/5 dark:hover:bg-white/5`
                }`}
              >
                {sec.id === 'recents' ? <Clock className="w-4 h-4" /> : <span>{sec.icon}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
