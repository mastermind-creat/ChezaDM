import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Lock, Pause, Play, Volume2 } from 'lucide-react';
import { ThemeType } from '../types';
import { THEMES } from '../constants';
import { downloadMaybeEncryptedFile, useDecryptedMediaUrl } from '../hooks/useDecryptedMediaUrl';

interface VoiceNoteBubbleProps {
  src: string;
  durationSec?: number;
  waveform?: number[];
  isMe: boolean;
  theme: ThemeType;
  e2eeKey?: string;
  e2eeIv?: string;
  mimeType?: string;
  authToken?: string | null;
  isViewOnce?: boolean;
  onViewOnceComplete?: () => void;
}

function formatTimeSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const rounded = Math.floor(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

const DEFAULT_BARS = [
  0.32, 0.54, 0.78, 0.45, 0.88, 0.62, 0.4, 0.72, 0.92, 0.58,
  0.35, 0.68, 0.84, 0.5, 0.74, 0.6, 0.42, 0.79, 0.64, 0.38,
  0.55, 0.7, 0.48, 0.34,
];

export const VoiceNoteBubble: React.FC<VoiceNoteBubbleProps> = ({
  src,
  durationSec,
  waveform,
  isMe,
  theme,
  e2eeKey,
  e2eeIv,
  mimeType,
  authToken,
  isViewOnce = false,
  onViewOnceComplete,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(durationSec || 0);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [hasPlayedOnce, setHasPlayedOnce] = useState(false);

  const { resolvedUrl, isDecrypting, error: decryptError } = useDecryptedMediaUrl({
    url: src,
    e2eeKey,
    e2eeIv,
    mimeType: mimeType || 'audio/webm',
    authToken,
  });

  const speeds = [1, 1.5, 2];
  const t = THEMES[theme];

  const bars = useMemo(() => {
    if (Array.isArray(waveform) && waveform.length >= 8) {
      return waveform.slice(0, 28).map((v) => Math.max(0.18, Math.min(1, v)));
    }
    return DEFAULT_BARS;
  }, [waveform]);

  useEffect(() => {
    setLoadFailed(false);
    setIsPlaying(false);
    setCurrentTime(0);
    if (!resolvedUrl) return;
    const audio = new Audio(resolvedUrl);
    audioRef.current = audio;

    const onLoadedMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime || 0);
    };
    const onEnded = () => {
      setIsPlaying(false);
      if (isViewOnce) {
        setHasPlayedOnce(true);
        onViewOnceComplete?.();
      } else {
        setCurrentTime(0);
      }
    };
    const onError = () => {
      setIsPlaying(false);
      setLoadFailed(true);
    };

    audio.addEventListener('loadedmetadata', onLoadedMeta);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      audio.pause();
      audio.removeEventListener('loadedmetadata', onLoadedMeta);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, [resolvedUrl, isViewOnce, onViewOnceComplete]);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (
      !audio ||
      loadFailed ||
      isDecrypting ||
      decryptError ||
      !resolvedUrl ||
      (isViewOnce && hasPlayedOnce)
    ) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      try {
        audio.playbackRate = speeds[speedIdx];
        await audio.play();
        setIsPlaying(true);
      } catch {
        setLoadFailed(true);
      }
    }
  };

  const handleCycleSpeed = () => {
    const nextIdx = (speedIdx + 1) % speeds.length;
    setSpeedIdx(nextIdx);
    if (audioRef.current) {
      audioRef.current.playbackRate = speeds[nextIdx];
    }
  };

  const handleSeek = (ratio: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const total = duration > 0 ? duration : audio.duration;
    if (!Number.isFinite(total) || total <= 0) return;
    const target = Math.max(0, Math.min(total, ratio * total));
    audio.currentTime = target;
    setCurrentTime(target);
  };

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  if (decryptError) {
    return (
      <div className="flex items-center gap-2 text-xs py-1 opacity-80">
        <Lock className="w-3.5 h-3.5 shrink-0" />
        <span>Encrypted voice note unavailable on this key</span>
      </div>
    );
  }

  if (loadFailed) {
    return (
      <div className="flex items-center gap-2 text-xs py-1">
        <Volume2 className="w-4 h-4 shrink-0" />
        {isViewOnce ? (
          <span>Voice note unavailable</span>
        ) : (
          <button
            type="button"
            onClick={() =>
              void downloadMaybeEncryptedFile({
                url: src,
                fileName: 'voice-note.webm',
                e2eeKey,
                e2eeIv,
                mimeType,
                authToken,
              })
            }
            className="underline"
          >
            Download voice note
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 min-w-[215px] max-w-[290px] py-0.5">
      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? 'Pause voice note' : 'Play voice note'}
        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
          isMe
            ? 'bg-white/20 hover:bg-white/30 text-white'
            : 'bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white'
        }`}
      >
        {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        <div
          className="flex items-center gap-[2px] h-7 cursor-pointer"
          role="slider"
          aria-label="Voice note progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration || 0)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            handleSeek(ratio);
          }}
        >
          {bars.map((amp, idx) => {
            const barRatio = (idx + 1) / bars.length;
            const filled = barRatio <= progress;
            return (
              <span
                key={idx}
                style={{ height: `${Math.round(amp * 24)}px` }}
                className={`flex-1 rounded-full transition-colors ${
                  filled
                    ? isMe
                      ? 'bg-white'
                      : 'bg-[var(--cheza-accent,#007BFF)]'
                    : isMe
                      ? 'bg-white/35'
                      : 'bg-slate-400/45 dark:bg-slate-600'
                }`}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums opacity-85">
          <span>
            {isPlaying || currentTime > 0 ? formatTimeSec(currentTime) : formatTimeSec(duration)}
          </span>
          <button
            type="button"
            onClick={handleCycleSpeed}
            className={`px-1.5 py-0.5 rounded-md font-semibold transition-colors ${
              isMe ? 'bg-white/15 hover:bg-white/25' : `${t.surface} hover:opacity-80`
            }`}
          >
            {speeds[speedIdx]}x
          </button>
        </div>
      </div>
    </div>
  );
};
