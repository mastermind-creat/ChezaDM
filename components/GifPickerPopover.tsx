import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { GifData, ThemeType } from '../types';
import { THEMES } from '../constants';

interface GifItem {
  id: string;
  title: string;
  url: string;
  previewUrl: string;
  width: number;
  height: number;
}

interface GifPickerPopoverProps {
  theme: ThemeType;
  authToken: string | null;
  onSelectGif: (gif: GifData) => void;
  onClose: () => void;
}

export const GifPickerPopover: React.FC<GifPickerPopoverProps> = ({
  theme,
  authToken,
  onSelectGif,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [items, setItems] = useState<GifItem[]>([]);
  const [nextPos, setNextPos] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unconfigured, setUnconfigured] = useState(false);

  const t = THEMES[theme];

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [onClose]);

  const fetchBatch = useCallback(
    async (searchText: string, pos: string, append: boolean) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const headers: Record<string, string> = { 'X-Requested-With': 'ChezaDM' };
        if (authToken) headers.Authorization = `Bearer ${authToken}`;
        const endpoint = searchText
          ? `/api/giphy/search?q=${encodeURIComponent(searchText)}&limit=18${pos ? `&offset=${encodeURIComponent(pos)}` : ''}`
          : `/api/giphy/trending?limit=18${pos ? `&offset=${encodeURIComponent(pos)}` : ''}`;

        const res = await fetch(endpoint, { credentials: 'include', headers });
        const data = await res.json().catch(() => ({}));
        if (res.status === 503 && data.unconfigured) {
          setUnconfigured(true);
          setItems([]);
          setNextPos('');
          return;
        }
        if (!res.ok) {
          throw new Error(data.error || 'Could not load GIFs');
        }
        const batch: GifItem[] = Array.isArray(data.results) ? data.results : [];
        setUnconfigured(false);
        setNextPos(typeof data.next === 'string' ? data.next : '');
        setItems((prev) => {
          if (!append) return batch;
          const existing = new Set(prev.map((g) => g.id));
          return [...prev, ...batch.filter((g) => !existing.has(g.id))];
        });
      } catch (err: any) {
        setError(err?.message || 'Unable to load GIFs right now');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [authToken]
  );

  useEffect(() => {
    fetchBatch(debouncedQuery, '', false);
  }, [debouncedQuery, fetchBatch]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !nextPos || loading || loadingMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && nextPos && !loadingMore) {
          fetchBatch(debouncedQuery, nextPos, true);
        }
      },
      { threshold: 0.2 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [debouncedQuery, fetchBatch, loading, loadingMore, nextPos]);

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label="GIF picker"
      className={`w-[320px] max-w-[calc(100vw-24px)] sm:w-[376px] rounded-2xl ${t.card} border ${t.border} shadow-2xl overflow-hidden animate-pop-in flex flex-col`}
    >
      <div className={`px-3 py-2.5 border-b ${t.border} flex items-center gap-2`}>
        <div className="relative flex-1">
          <Search className={`w-3.5 h-3.5 ${t.muted} absolute left-3 top-1/2 -translate-y-1/2`} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Giphy GIFs..."
            autoFocus
            className={`w-full pl-8 pr-3 py-1.5 rounded-xl text-xs border outline-none focus:border-[var(--cheza-accent,#007BFF)] ${t.input} ${t.border} ${t.text}`}
          />
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close GIF picker"
          className={`w-8 h-8 rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5 ${t.muted}`}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="h-[310px] overflow-y-auto p-2.5">
        {loading && items.length === 0 ? (
          <div className="h-full flex items-center justify-center">
            <Loader2 className={`w-5 h-5 animate-spin ${t.muted}`} />
          </div>
        ) : unconfigured ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <p className={`text-xs font-semibold ${t.text}`}>GIF search not configured</p>
            <p className={`text-[11px] mt-1 ${t.muted}`}>
              Add GIPHY_API_KEY in the server environment to browse trending and search Giphy GIFs.
            </p>
          </div>
        ) : error ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <p className="text-xs text-rose-500 font-medium">{error}</p>
            <button
              type="button"
              onClick={() => fetchBatch(debouncedQuery, '', false)}
              className="mt-2 px-3 py-1.5 rounded-lg bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold"
            >
              Retry
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="h-full flex items-center justify-center">
            <p className={`text-xs ${t.muted}`}>No GIFs found for that search.</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              {items.map((gif) => (
                <button
                  key={gif.id}
                  type="button"
                  onClick={() => {
                    onSelectGif({
                      id: gif.id,
                      url: gif.url,
                      previewUrl: gif.previewUrl,
                      width: gif.width,
                      height: gif.height,
                      title: gif.title,
                    });
                    onClose();
                  }}
                  aria-label={gif.title || 'Send GIF'}
                  className={`relative rounded-xl overflow-hidden border ${t.border} ${t.surface} hover:ring-2 hover:ring-[var(--cheza-accent,#007BFF)] transition-all aspect-[4/3]`}
                >
                  <img
                    src={gif.previewUrl}
                    alt={gif.title || 'GIF'}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
            <div ref={sentinelRef} className="py-3 flex justify-center">
              {loadingMore && <Loader2 className={`w-4 h-4 animate-spin ${t.muted}`} />}
            </div>
            <p className={`text-[10px] text-center pb-1 ${t.muted}`}>Powered by GIPHY</p>
          </>
        )}
      </div>
    </div>
  );
};
