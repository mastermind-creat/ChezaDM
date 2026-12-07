import React, { useState } from 'react';
import { ExternalLink, Globe } from 'lucide-react';
import { LinkPreviewData, ThemeType } from '../types';
import { THEMES } from '../constants';
import { sanitizeExternalUrl } from '../utils/safeUrl';

interface LinkPreviewCardProps {
  preview: LinkPreviewData;
  isMe: boolean;
  theme: ThemeType;
}

export const LinkPreviewCard: React.FC<LinkPreviewCardProps> = ({ preview, isMe, theme }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const t = THEMES[theme];
  const safeHref = sanitizeExternalUrl(preview.url);
  const safeImage = sanitizeExternalUrl(preview.image);

  if (!safeHref) return null;

  return (
    <a
      href={safeHref}
      target="_blank"
      rel="noopener noreferrer"
      className={`mt-2 block rounded-xl overflow-hidden border transition-opacity hover:opacity-90 ${
        isMe
          ? 'bg-black/15 border-white/20 text-white'
          : `${t.surface} ${t.border} ${t.text}`
      }`}
    >
      {safeImage && !imgFailed && (
        <div className="w-full max-h-40 overflow-hidden bg-black/10">
          <img
            src={safeImage}
            alt={preview.title || preview.domain}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-36 object-cover"
          />
        </div>
      )}
      <div className="px-3 py-2.5 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide opacity-75 truncate">
            <Globe className="w-3 h-3 shrink-0" />
            <span className="truncate">{preview.domain}</span>
          </span>
          <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
        </div>
        {preview.title && (
          <p className="text-xs font-bold leading-snug line-clamp-2">{preview.title}</p>
        )}
        {preview.description && (
          <p className="text-[11px] opacity-80 leading-snug line-clamp-2">{preview.description}</p>
        )}
      </div>
    </a>
  );
};
