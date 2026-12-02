import React, { useEffect, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { ThemeType } from '../types';
import { THEMES } from '../constants';

interface EmojiPickerPopoverProps {
  theme: ThemeType;
  onSelectEmoji: (unicode: string) => void;
  onClose: () => void;
}

export const EmojiPickerPopover: React.FC<EmojiPickerPopoverProps> = ({
  theme,
  onSelectEmoji,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelectEmoji);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(false);

  onSelectRef.current = onSelectEmoji;
  const t = THEMES[theme];
  const isDark = theme !== 'light' && theme !== 'sunset';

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

  useEffect(() => {
    let mounted = true;
    let pickerEl: HTMLElement | null = null;
    const handleEmojiClick = (event: any) => {
      const unicode = event?.detail?.unicode;
      if (typeof unicode === 'string' && unicode) {
        onSelectRef.current(unicode);
      }
    };

    (async () => {
      try {
        await import('emoji-picker-element');
        if (!mounted || !hostRef.current) return;
        pickerEl = document.createElement('emoji-picker');
        pickerEl.className = isDark ? 'dark' : 'light';
        pickerEl.style.width = '100%';
        pickerEl.style.height = '340px';
        pickerEl.style.setProperty('--border-radius', '14px');
        pickerEl.style.setProperty('--background', isDark ? '#0f172a' : '#ffffff');
        pickerEl.style.setProperty('--border-color', isDark ? '#1e293b' : '#e2e8f0');
        pickerEl.style.setProperty('--indicator-color', '#007BFF');
        pickerEl.addEventListener('emoji-click', handleEmojiClick);
        hostRef.current.innerHTML = '';
        hostRef.current.appendChild(pickerEl);
        setReady(true);
      } catch {
        if (mounted) setLoadError(true);
      }
    })();

    return () => {
      mounted = false;
      if (pickerEl) {
        pickerEl.removeEventListener('emoji-click', handleEmojiClick);
      }
    };
  }, []);

  useEffect(() => {
    const pickerEl = hostRef.current?.querySelector('emoji-picker') as HTMLElement | null;
    if (pickerEl) {
      pickerEl.className = isDark ? 'dark' : 'light';
      pickerEl.style.setProperty('--background', isDark ? '#0f172a' : '#ffffff');
      pickerEl.style.setProperty('--border-color', isDark ? '#1e293b' : '#e2e8f0');
    }
  }, [isDark]);

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label="Emoji picker"
      className={`w-[310px] max-w-[calc(100vw-24px)] sm:w-[348px] rounded-2xl ${t.card} border ${t.border} shadow-2xl overflow-hidden animate-pop-in`}
    >
      <div className={`flex items-center justify-between px-3 py-2 border-b ${t.border}`}>
        <span className={`text-xs font-semibold ${t.text}`}>Emojis</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close emoji picker"
          className={`w-7 h-7 rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5 ${t.muted}`}
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="relative min-h-[340px]">
        {!ready && !loadError && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className={`w-5 h-5 animate-spin ${t.muted}`} />
          </div>
        )}
        {loadError && (
          <div className={`p-6 text-center text-xs ${t.muted}`}>
            Could not load emoji picker.
          </div>
        )}
        <div ref={hostRef} className="w-full" />
      </div>
    </div>
  );
};
