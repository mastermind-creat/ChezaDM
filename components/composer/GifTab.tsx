import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { THEMES } from '../../constants';
import { GifData, ThemeType } from '../../types';

interface GifItem {
  id: string;
  title: string;
  url: string;
  previewUrl: string;
  width: number;
  height: number;
}

interface GifTabProps {
  theme: ThemeType;
  authToken: string | null;
  searchQuery: string;
  onSelectGif: (gif: GifData) => void;
}

export const GifTab: React.FC<GifTabProps> = ({
  theme,
  authToken,
  searchQuery,
  onSelectGif,
}) => {
  const t = THEMES[theme];
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [debouncedQuery, setDebouncedQuery] = useState(searchQuery.trim());
  const [items, setItems] = useState<GifItem[]>([]);
  const [nextPos, setNextPos] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unconfigured, setUnconfigured] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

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
    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5">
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
            className="mt-2 min-h-[40px] px-4 py-1.5 rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold"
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
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {items.map((gif) => (
              <button
                key={gif.id}
                type="button"
                onClick={() =>
                  onSelectGif({
                    id: gif.id,
                    url: gif.url,
                    previewUrl: gif.previewUrl,
                    width: gif.width,
                    height: gif.height,
                    title: gif.title,
                  })
                }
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
  );
};
