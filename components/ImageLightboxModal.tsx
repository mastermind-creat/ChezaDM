import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Share2,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { downloadMaybeEncryptedFile, useDecryptedMediaUrl } from '../hooks/useDecryptedMediaUrl';
import { sanitizeExternalUrl } from '../utils/safeUrl';

export interface LightboxMediaItem {
  id?: string;
  src: string;
  alt?: string;
  kind: 'image' | 'video' | 'gif';
  caption?: string;
  senderName?: string;
  timestamp?: number;
  messageId?: string;
  fileName?: string;
  e2eeKey?: string;
  e2eeIv?: string;
  mimeType?: string;
}

interface ImageLightboxModalProps {
  src?: string;
  alt?: string;
  kind?: 'image' | 'video' | 'gif';
  items?: LightboxMediaItem[];
  initialIndex?: number;
  authToken?: string | null;
  canEditWithAi?: boolean;
  onEditWithAi?: (item: LightboxMediaItem) => void;
  onSaveToVault?: (item: LightboxMediaItem) => Promise<void> | void;
  onClose: () => void;
}

export const ImageLightboxModal: React.FC<ImageLightboxModalProps> = ({
  src,
  alt = 'Shared media',
  kind = 'image',
  items,
  initialIndex = 0,
  authToken,
  canEditWithAi,
  onEditWithAi,
  onSaveToVault,
  onClose,
}) => {
  const gallery = useMemo<LightboxMediaItem[]>(() => {
    if (items && items.length > 0) return items;
    if (!src) return [];
    return [{ src, alt, kind }];
  }, [items, src, alt, kind]);

  const [index, setIndex] = useState(() =>
    Math.max(0, Math.min(initialIndex, Math.max(0, gallery.length - 1)))
  );
  const [zoomed, setZoomed] = useState(false);
  const [showChrome, setShowChrome] = useState(true);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setIndex(Math.max(0, Math.min(initialIndex, Math.max(0, gallery.length - 1))));
    setZoomed(false);
  }, [initialIndex, gallery.length]);

  const active = gallery[index] || gallery[0];
  const { resolvedUrl, isDecrypting, error: decryptError } = useDecryptedMediaUrl({
    url: active?.src,
    e2eeKey: active?.e2eeKey,
    e2eeIv: active?.e2eeIv,
    mimeType: active?.mimeType,
    authToken,
  });

  const goPrev = useCallback(() => {
    if (gallery.length <= 1) return;
    setZoomed(false);
    setIndex((prev) => (prev - 1 + gallery.length) % gallery.length);
  }, [gallery.length]);

  const goNext = useCallback(() => {
    if (gallery.length <= 1) return;
    setZoomed(false);
    setIndex((prev) => (prev + 1) % gallery.length);
  }, [gallery.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      } else if (e.key === 'ArrowRight') {
        goNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, goPrev, goNext]);

  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  if (!active) return null;

  const isVideo = active.kind === 'video';
  const isEncrypted = Boolean(active.e2eeKey && active.e2eeIv);
  const showAiEdit = Boolean(
    !isEncrypted && onEditWithAi && (canEditWithAi || active.messageId) && active.kind === 'image'
  );

  const handleToggleFullscreen = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen API unavailable in some mobile browsers; viewer is already 100dvh edge-to-edge
    }
  };

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const fileName =
      active.fileName ||
      active.alt ||
      (isVideo ? `chezadm-video-${Date.now()}.mp4` : `chezadm-photo-${Date.now()}.png`);
    await downloadMaybeEncryptedFile({
      url: active.src,
      fileName,
      e2eeKey: active.e2eeKey,
      e2eeIv: active.e2eeIv,
      mimeType: active.mimeType,
      authToken,
    });
  };

  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isEncrypted) return;
    const rawUrl = active.src.startsWith('/')
      ? `${window.location.origin}${active.src}`
      : active.src;
    const absoluteUrl = sanitizeExternalUrl(rawUrl);
    if (!absoluteUrl) return;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: active.alt || 'Shared media',
          text: active.caption || undefined,
          url: absoluteUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(absoluteUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 1800);
    } catch {
      // cancelled or unsupported
    }
  };

  const handleSaveVault = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!onSaveToVault) return;
    await onSaveToVault(active);
    const key = active.id || active.src;
    setSavedId(key);
    window.setTimeout(() => setSavedId((curr) => (curr === key ? null : curr)), 2200);
  };

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Full screen media viewer"
      className="fixed inset-0 w-screen h-[100dvh] z-[260] bg-black overflow-hidden flex flex-col select-none"
      onClick={() => {
        if (!isVideo) setShowChrome((prev) => !prev);
      }}
      onTouchStart={(e) => {
        if (zoomed || e.touches.length !== 1) return;
        touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }}
      onTouchEnd={(e) => {
        if (zoomed || !touchStartRef.current || e.changedTouches.length !== 1) return;
        const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
        const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
        touchStartRef.current = null;
        if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.3) {
          if (dx > 0) goPrev();
          else goNext();
        }
      }}
    >
      {/* Top Overlay Controls */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 top-0 z-20 px-3 sm:px-5 pt-3 pb-10 bg-gradient-to-b from-black/85 via-black/45 to-transparent flex items-center justify-between gap-2 text-white transition-opacity duration-200 ${
          showChrome || isVideo ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="min-w-0 flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close full screen viewer"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate max-w-[42vw]">
              {active.senderName || active.alt || 'Shared media'}
            </p>
            <div className="flex items-center gap-2 text-[11px] text-white/75 font-mono tabular-nums">
              {gallery.length > 1 && (
                <span>
                  {index + 1} / {gallery.length}
                </span>
              )}
              {active.timestamp && (
                <span>
                  {new Date(active.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isVideo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setZoomed((z) => !z);
              }}
              aria-label={zoomed ? 'Reset zoom' : 'Zoom in'}
              title={zoomed ? 'Reset zoom' : 'Zoom in'}
              className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
            </button>
          )}
          {onSaveToVault && (
            <button
              type="button"
              onClick={handleSaveVault}
              aria-label="Save to room resources"
              title="Save to room resources"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              {savedId === (active.id || active.src) ? (
                <Check className="w-4 h-4 text-emerald-400" />
              ) : (
                <BookmarkPlus className="w-4 h-4" />
              )}
            </button>
          )}
          {!isEncrypted && (
            <button
              type="button"
              onClick={handleShare}
              aria-label="Share media"
              title={shareCopied ? 'Link copied' : 'Share'}
              className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              {shareCopied ? <Check className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={handleDownload}
            aria-label="Download media"
            title="Download"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
          >
            <Download className="w-4 h-4" />
          </button>
          {typeof document !== 'undefined' && document.fullscreenEnabled && (
            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-label={isNativeFullscreen ? 'Exit browser fullscreen' : 'Enter browser fullscreen'}
              title={isNativeFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              className="hidden sm:flex min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 items-center justify-center transition-colors"
            >
              {isNativeFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}
          {showAiEdit && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
                onEditWithAi?.(active);
              }}
              className="min-h-[40px] px-3 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Edit image</span>
            </button>
          )}
        </div>
      </div>

      {/* Edge-to-edge Full-Screen Media Stage */}
      <div
        className={`flex-1 w-full h-full min-h-0 flex items-center justify-center ${
          zoomed && !isVideo ? 'overflow-auto' : 'overflow-hidden'
        }`}
      >
        {decryptError ? (
          <div className="flex flex-col items-center gap-2 text-white/80 px-6 text-center">
            <Lock className="w-7 h-7" />
            <p className="text-sm font-semibold">Encrypted media cannot be decrypted</p>
            <p className="text-xs text-white/60">Restore your encryption key backup in Settings if you switched devices.</p>
          </div>
        ) : isDecrypting || !resolvedUrl ? (
          <div className="flex flex-col items-center gap-2 text-white/75">
            <Loader2 className="w-7 h-7 animate-spin" />
            <p className="text-xs font-medium">{isEncrypted ? 'Decrypting media...' : 'Loading...'}</p>
          </div>
        ) : isVideo ? (
          <video
            key={resolvedUrl}
            src={resolvedUrl}
            controls
            autoPlay
            playsInline
            onClick={(e) => e.stopPropagation()}
            className="w-full h-full max-w-full max-h-full object-contain bg-black focus:outline-none"
          />
        ) : (
          <img
            key={resolvedUrl}
            src={resolvedUrl}
            alt={active.alt || 'Shared media'}
            referrerPolicy="no-referrer"
            onDoubleClick={(e) => {
              e.stopPropagation();
              setZoomed((z) => !z);
            }}
            className={`transition-transform duration-200 select-none ${
              zoomed
                ? 'max-w-none max-h-none w-auto h-auto scale-[1.85] cursor-zoom-out'
                : 'w-full h-full max-w-full max-h-full object-contain cursor-zoom-in'
            }`}
          />
        )}
      </div>

      {/* Gallery Navigation Arrows */}
      {gallery.length > 1 && (showChrome || isVideo) && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            aria-label="Previous media"
            className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 z-20 min-w-[44px] min-h-[44px] rounded-full bg-black/50 hover:bg-black/75 text-white border border-white/15 flex items-center justify-center transition-colors"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            aria-label="Next media"
            className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 z-20 min-w-[44px] min-h-[44px] rounded-full bg-black/50 hover:bg-black/75 text-white border border-white/15 flex items-center justify-center transition-colors"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        </>
      )}

      {/* Bottom Caption Scrim (above controls for video or bottom edge for photos) */}
      {active.caption && (showChrome || isVideo) && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute inset-x-0 z-20 px-4 sm:px-8 pointer-events-none flex justify-center ${
            isVideo ? 'bottom-16' : 'bottom-0 pb-5 pt-10 bg-gradient-to-t from-black/85 via-black/45 to-transparent'
          }`}
        >
          <p
            className={`text-sm text-white text-center max-w-2xl leading-relaxed ${
              isVideo ? 'px-3.5 py-1.5 rounded-xl bg-black/70 backdrop-blur-sm' : ''
            }`}
          >
            {active.caption}
          </p>
        </div>
      )}
    </div>
  );
};
