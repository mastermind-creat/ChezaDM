import React, { useEffect, useState } from 'react';
import { Eye, Loader2, X } from 'lucide-react';
import { ThemeType } from '../types';
import { VoiceNoteBubble } from './VoiceNoteBubble';

interface ViewOnceMediaBubbleProps {
  mediaId: string;
  name: string;
  mediaType: 'image' | 'video' | 'audio';
  authToken: string | null;
  isMe: boolean;
  theme: ThemeType;
  durationSec?: number;
  waveform?: number[];
}

export const ViewOnceMediaBubble: React.FC<ViewOnceMediaBubbleProps> = ({
  mediaId,
  name,
  mediaType,
  authToken,
  isMe,
  theme,
  durationSec,
  waveform,
}) => {
  const [mediaUrl, setMediaUrl] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    return () => {
      if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    };
  }, [mediaUrl]);

  const openMedia = async () => {
    if (isLoading || hasOpened || mediaUrl) return;
    setIsLoading(true);
    setError('');
    try {
      const headers = new Headers();
      if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
      const response = await fetch(`/api/view-once-media/${encodeURIComponent(mediaId)}`, {
        headers,
        credentials: 'include',
        cache: 'no-store',
      });
      if (!response.ok) {
        if (response.status === 404 || response.status === 410) {
          setHasOpened(true);
          setError('This view-once media has already been opened or is no longer available.');
          return;
        }
        throw new Error('Could not open this media. Please try again.');
      }
      const url = URL.createObjectURL(await response.blob());
      setMediaUrl(url);
      setHasOpened(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open this media.');
    } finally {
      setIsLoading(false);
    }
  };

  const closeMedia = () => {
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    setMediaUrl('');
    setError('This view-once media has already been opened.');
  };

  if (isMe) {
    return (
      <div className="flex items-center gap-2 min-w-[180px] rounded-xl bg-black/10 px-3 py-2 text-xs">
        <Eye className="w-4 h-4 shrink-0" />
        <span>You sent a view-once {mediaType === 'audio' ? 'voice note' : mediaType}</span>
      </div>
    );
  }

  if (!mediaUrl) {
    return (
      <div className="min-w-[220px] max-w-[300px] rounded-xl border border-current/15 bg-black/5 dark:bg-white/5 p-3">
        <button
          type="button"
          onClick={openMedia}
          disabled={isLoading || hasOpened}
          className="w-full min-h-[44px] flex items-center gap-3 text-left disabled:opacity-70"
        >
          <span className="w-9 h-9 rounded-full bg-[var(--cheza-accent,#007BFF)] text-white flex items-center justify-center shrink-0">
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
          </span>
          <span className="min-w-0">
            <span className="block text-xs font-semibold">{hasOpened ? 'Already opened' : 'Open view-once media'}</span>
            <span className="block text-[10px] opacity-70 truncate">{hasOpened ? error : name}</span>
          </span>
        </button>
        {error && !hasOpened && <p role="alert" className="mt-2 text-[10px] text-rose-500">{error}</p>}
      </div>
    );
  }

  return (
    <div className="relative max-w-[360px] rounded-xl overflow-hidden bg-black">
      <button
        type="button"
        onClick={closeMedia}
        aria-label="Close view-once media"
        className="absolute top-2 right-2 z-10 w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center"
      >
        <X className="w-4 h-4" />
      </button>
      {mediaType === 'image' ? (
        <img
          src={mediaUrl}
          alt={name}
          draggable={false}
          onContextMenu={(event) => event.preventDefault()}
          className="block max-w-full max-h-[440px] object-contain"
        />
      ) : mediaType === 'video' ? (
        <video
          src={mediaUrl}
          autoPlay
          controls
          controlsList="nodownload"
          playsInline
          onEnded={closeMedia}
          onContextMenu={(event) => event.preventDefault()}
          className="block max-w-full max-h-[440px]"
        />
      ) : (
        <div className="p-3 text-white">
          <VoiceNoteBubble
            src={mediaUrl}
            durationSec={durationSec}
            waveform={waveform}
            isMe={false}
            theme={theme}
            isViewOnce
            onViewOnceComplete={closeMedia}
          />
        </div>
      )}
    </div>
  );
};
