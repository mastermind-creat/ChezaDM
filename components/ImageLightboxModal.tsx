import React, { useEffect, useState } from 'react';
import { Download, Wand2, X, ZoomIn, ZoomOut } from 'lucide-react';

interface ImageLightboxModalProps {
  src: string;
  alt?: string;
  canEditWithAi?: boolean;
  onEditWithAi?: () => void;
  onClose: () => void;
}

export const ImageLightboxModal: React.FC<ImageLightboxModalProps> = ({
  src,
  alt = 'Shared image',
  canEditWithAi,
  onEditWithAi,
  onClose,
}) => {
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Image viewer"
      className="fixed inset-0 z-[260] bg-black/90 backdrop-blur-sm flex flex-col"
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between px-4 py-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-xs font-medium opacity-80 truncate max-w-[50vw]">{alt}</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            aria-label={zoomed ? 'Reset zoom' : 'Zoom in'}
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
          >
            {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
          </button>
          <a
            href={src}
            download="chezadm-media"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Download image"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
          >
            <Download className="w-4 h-4" />
          </a>
          {canEditWithAi && onEditWithAi && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditWithAi();
              }}
              className="min-h-[40px] px-3 rounded-xl bg-[#007BFF] hover:bg-blue-600 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Edit image</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close viewer"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div
        className="flex-1 min-h-0 flex items-center justify-center p-4 overflow-auto"
        onClick={onClose}
      >
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onClick={(e) => {
            e.stopPropagation();
            setZoomed((z) => !z);
          }}
          className={`max-w-full max-h-full rounded-xl object-contain transition-transform duration-200 cursor-zoom-in ${
            zoomed ? 'scale-150 cursor-zoom-out' : ''
          }`}
        />
      </div>
    </div>
  );
};
