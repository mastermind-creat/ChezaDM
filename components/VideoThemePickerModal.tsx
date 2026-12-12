import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Film, Scissors, Sparkles, Upload, X } from 'lucide-react';
import { THEMES } from '../constants';
import { ThemeType } from '../types';
import { useBackHandler } from '../utils/backNavigation';
import { triggerHaptic } from '../utils/haptics';
import { formatFileSize, MAX_MEDIA_UPLOAD_BYTES, normalizeMediaMime } from '../utils/mediaUpload';
import {
  formatClipTimestamp,
  MAX_MOMENT_VIDEO_SECONDS,
  probeVideoMetadata,
  trimVideoClip,
} from '../utils/videoTrim';
import { CircularUploadProgress } from './CircularUploadProgress';

const ALLOWED_THEME_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

interface VideoThemePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (themeValue: string) => void;
  authToken: string | null;
  theme: ThemeType;
  title?: string;
  subtitle?: string;
}

export const VideoThemePickerModal: React.FC<VideoThemePickerModalProps> = ({
  isOpen,
  onClose,
  onSelect,
  authToken,
  theme,
  title = 'Video Chat Theme',
  subtitle = 'Set a looping short video (max 30 seconds) as your chat backdrop.',
}) => {
  const t = THEMES[theme];
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [isPlayablePreview, setIsPlayablePreview] = useState<boolean>(true);
  const [videoDurationSec, setVideoDurationSec] = useState<number>(0);
  const [trimStartSec, setTrimStartSec] = useState<number>(0);
  const [trimEndSec, setTrimEndSec] = useState<number>(MAX_MOMENT_VIDEO_SECONDS);
  const [notice, setNotice] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<'idle' | 'trimming' | 'uploading'>('idle');
  const [progressPct, setProgressPct] = useState<number>(0);

  const cleanupDraft = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setPreviewUrl('');
    setIsPlayablePreview(true);
    setVideoDurationSec(0);
    setTrimStartSec(0);
    setTrimEndSec(MAX_MOMENT_VIDEO_SECONDS);
    setNotice('');
    setError(null);
    setPhase('idle');
    setProgressPct(0);
  };

  const handleClose = () => {
    cleanupDraft();
    onClose();
  };

  useBackHandler(isOpen, handleClose);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (abortRef.current) abortRef.current.abort();
    };
  }, [previewUrl]);

  // Keep preview video looping strictly inside the selected trim range
  useEffect(() => {
    const videoEl = previewVideoRef.current;
    if (!videoEl || !previewUrl) return;
    const handleTimeUpdate = () => {
      if (videoEl.currentTime < trimStartSec - 0.1 || videoEl.currentTime >= trimEndSec) {
        videoEl.currentTime = trimStartSec;
      }
    };
    videoEl.addEventListener('timeupdate', handleTimeUpdate);
    return () => videoEl.removeEventListener('timeupdate', handleTimeUpdate);
  }, [previewUrl, trimEndSec, trimStartSec]);

  const handlePickFile = async (file: File | null) => {
    if (!file) return;
    setError(null);
    const mime = normalizeMediaMime(file.type || '', file.name);
    if (!ALLOWED_THEME_VIDEO_MIMES.has(mime)) {
      setError('Please choose an MP4, WebM, or MOV video file.');
      return;
    }

    try {
      const meta = await probeVideoMetadata(file);
      const duration =
        meta.durationSec > 0
          ? meta.durationSec
          : file.size <= MAX_MEDIA_UPLOAD_BYTES
            ? 15
            : MAX_MOMENT_VIDEO_SECONDS;
      const clampedEnd = Math.min(duration, MAX_MOMENT_VIDEO_SECONDS);

      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setSelectedFile(file);
      setIsPlayablePreview(meta.playableInBrowser);
      setPreviewUrl(URL.createObjectURL(file));
      setVideoDurationSec(duration);
      setTrimStartSec(0);
      setTrimEndSec(clampedEnd);

      if (!meta.playableInBrowser && (duration > MAX_MOMENT_VIDEO_SECONDS || file.size > MAX_MEDIA_UPLOAD_BYTES)) {
        setNotice(
          `This MP4 codec cannot be trimmed in your browser. Choose a clip ${MAX_MOMENT_VIDEO_SECONDS}s or shorter under 10 MB, or convert to H.264 MP4.`
        );
      } else if (duration > MAX_MOMENT_VIDEO_SECONDS) {
        setNotice(
          `Video is ${Math.ceil(duration)}s — automatically clipped to ${MAX_MOMENT_VIDEO_SECONDS}s max. Adjust sliders below.`
        );
      } else if (file.size > MAX_MEDIA_UPLOAD_BYTES) {
        setNotice(
          `Video is ${formatFileSize(file.size)} — it will be compressed under 10 MB when applied.`
        );
      } else if (!meta.playableInBrowser) {
        setNotice('Preview codec is unsupported in this browser, but the MP4 file is valid and ready to upload.');
      } else {
        setNotice('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not inspect the selected video.');
    }
  };

  const needsVideoTrim = useMemo(() => {
    if (!selectedFile) return false;
    const editedWindow =
      isPlayablePreview &&
      (trimStartSec > 0.25 || trimEndSec < Math.max(0, videoDurationSec - 0.25));
    return (
      videoDurationSec > MAX_MOMENT_VIDEO_SECONDS ||
      selectedFile.size > MAX_MEDIA_UPLOAD_BYTES ||
      editedWindow
    );
  }, [isPlayablePreview, selectedFile, trimEndSec, trimStartSec, videoDurationSec]);

  const selectedClipDuration = Math.max(1, Math.round(trimEndSec - trimStartSec));

  const uploadThemeVideo = (file: File, durationSec: number, signal: AbortSignal) =>
    new Promise<string>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/chat-theme-videos/upload');
      xhr.withCredentials = true;
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('X-Requested-With', 'ChezaDM');
      xhr.setRequestHeader(
        'X-File-Mime',
        normalizeMediaMime(file.type || 'video/mp4', file.name)
      );
      xhr.setRequestHeader('X-Video-Duration', String(durationSec));
      if (authToken) {
        xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
      }

      const onAbort = () => {
        xhr.abort();
        reject(new DOMException('Upload cancelled', 'AbortError'));
      };
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          setProgressPct(Math.min(98, Math.max(8, Math.round((ev.loaded / ev.total) * 100))));
        }
      };

      xhr.onload = () => {
        signal.removeEventListener('abort', onAbort);
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300 && parsed.video?.themeValue) {
            setProgressPct(100);
            resolve(String(parsed.video.themeValue));
          } else {
            reject(new Error(parsed?.error || `Upload failed (${xhr.status})`));
          }
        } catch {
          reject(new Error('Invalid upload response'));
        }
      };

      xhr.onerror = () => {
        signal.removeEventListener('abort', onAbort);
        reject(new Error('Network error while uploading video theme.'));
      };

      xhr.send(file);
    });

  const handleApply = async () => {
    if (!selectedFile || phase !== 'idle') return;
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let videoToUpload = selectedFile;
      let durationSec = Math.min(MAX_MOMENT_VIDEO_SECONDS, Math.max(1, selectedClipDuration));

      if (needsVideoTrim) {
        setPhase('trimming');
        setProgressPct(2);
        const trimmed = await trimVideoClip({
          file: selectedFile,
          startSec: trimStartSec,
          endSec: trimEndSec,
          onProgress: (pct) => setProgressPct(pct),
          signal: controller.signal,
        });
        if (trimmed.file.size > MAX_MEDIA_UPLOAD_BYTES) {
          throw new Error('Clip is still larger than 10 MB. Shorten the duration slightly.');
        }
        videoToUpload = trimmed.file;
        durationSec = Math.min(MAX_MOMENT_VIDEO_SECONDS, Math.max(1, trimmed.durationSec));
      } else if (videoToUpload.size > MAX_MEDIA_UPLOAD_BYTES) {
        throw new Error('Video must be 10 MB or smaller.');
      }

      setPhase('uploading');
      setProgressPct(5);
      const themeValue = await uploadThemeVideo(videoToUpload, durationSec, controller.signal);
      triggerHaptic('success');
      onSelect(themeValue);
      handleClose();
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Could not apply video chat theme.');
      setPhase('idle');
      setProgressPct(0);
    } finally {
      abortRef.current = null;
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[180] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md ${t.card} border ${t.border} rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]`}
      >
        {/* Header */}
        <div className={`px-5 py-4 border-b ${t.border} flex items-center justify-between gap-3`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-2xl flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
            >
              <Film className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className={`text-sm font-bold truncate ${t.text}`}>{title}</h3>
              <p className={`text-[11px] truncate ${t.muted}`}>{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close video theme picker"
            className={`w-10 h-10 rounded-full flex items-center justify-center ${t.surface} ${t.text} shrink-0`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,.mp4,.m4v,.mov,.webm"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0] || null;
              e.target.value = '';
              void handlePickFile(file);
            }}
          />

          {!previewUrl ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`w-full py-10 px-5 rounded-2xl border-2 border-dashed ${t.border} ${t.surface} flex flex-col items-center justify-center gap-2.5 text-center transition-colors hover:opacity-90`}
            >
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center text-white shadow-md"
                style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
              >
                <Upload className="w-5 h-5" />
              </div>
              <div>
                <p className={`text-sm font-bold ${t.text}`}>Choose a short video</p>
                <p className={`text-xs mt-0.5 ${t.muted}`}>
                  MP4, WebM, or MOV · Longer videos are automatically trimmed to 30s max
                </p>
              </div>
            </button>
          ) : (
            <>
              {/* Live Chat Backdrop Preview */}
              <div className="relative rounded-2xl overflow-hidden aspect-[9/11] max-h-64 w-full bg-slate-950 border border-white/10 shadow-inner">
                {isPlayablePreview ? (
                  <video
                    ref={previewVideoRef}
                    src={previewUrl}
                    autoPlay
                    loop
                    muted
                    playsInline
                    onError={() => setIsPlayablePreview(false)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center px-6 text-center text-white bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900">
                    <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center mb-2.5">
                      <Film className="w-6 h-6 text-[var(--cheza-accent,#007BFF)]" />
                    </div>
                    <p className="text-xs font-semibold max-w-[220px] truncate">
                      {selectedFile?.name || 'Video selected'}
                    </p>
                    <p className="text-[11px] text-white/70 font-mono tabular-nums mt-1">
                      {formatFileSize(selectedFile?.size || 0)} · {selectedClipDuration}s
                    </p>
                  </div>
                )}
                <div
                  className={`absolute inset-0 pointer-events-none ${
                    t.isDark ? 'bg-slate-950/45' : 'bg-slate-950/25'
                  }`}
                />
                {/* Sample Chat Bubbles Overlay */}
                <div className="absolute inset-x-3 bottom-3 space-y-2 pointer-events-none">
                  <div className="flex justify-start">
                    <div
                      className={`px-3 py-1.5 rounded-2xl rounded-bl-sm text-xs shadow-sm max-w-[78%] ${t.bubbleThem}`}
                    >
                      Love this chat vibe!
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <div
                      className={`px-3 py-1.5 rounded-2xl rounded-br-sm text-xs shadow-sm max-w-[78%] ${t.bubbleMe}`}
                    >
                      Looping smoothly at {selectedClipDuration}s
                    </div>
                  </div>
                </div>

                <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-black/65 text-white text-[11px] font-semibold backdrop-blur-sm">
                    {selectedClipDuration}s / {MAX_MOMENT_VIDEO_SECONDS}s max
                  </span>
                  <button
                    type="button"
                    disabled={phase !== 'idle'}
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2.5 py-1 rounded-lg bg-black/65 hover:bg-black/80 text-white text-[11px] font-semibold backdrop-blur-sm disabled:opacity-50"
                  >
                    Change video
                  </button>
                </div>

                {phase !== 'idle' && (
                  <CircularUploadProgress
                    variant="overlay"
                    theme={theme}
                    percent={progressPct}
                    label={
                      phase === 'trimming'
                        ? 'Trimming clip to 30s...'
                        : 'Uploading video theme...'
                    }
                    sublabel={selectedFile?.name}
                    onCancel={() => {
                      abortRef.current?.abort();
                      setPhase('idle');
                      setProgressPct(0);
                    }}
                  />
                )}
              </div>

              {notice && (
                <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-amber-500/12 border border-amber-500/30 text-amber-500 text-xs">
                  <Scissors className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{notice}</span>
                </div>
              )}

              {/* Trim Sliders */}
              {isPlayablePreview && videoDurationSec > 1 && (
                <div className={`p-3.5 rounded-2xl ${t.surface} border ${t.border} space-y-2.5`}>
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className={t.text}>Trim loop window</span>
                    <span className={t.muted}>
                      {formatClipTimestamp(trimStartSec)} – {formatClipTimestamp(trimEndSec)}
                    </span>
                  </div>
                  <div className="space-y-2">
                    <label className="flex items-center gap-3 text-[11px]">
                      <span className={`w-10 ${t.muted}`}>Start</span>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, videoDurationSec - 1)}
                        step={0.5}
                        value={trimStartSec}
                        disabled={phase !== 'idle'}
                        onChange={(e) => {
                          const nextStart = Number(e.target.value);
                          setTrimStartSec(nextStart);
                          if (trimEndSec <= nextStart + 1) {
                            setTrimEndSec(Math.min(videoDurationSec, nextStart + 1));
                          } else if (trimEndSec - nextStart > MAX_MOMENT_VIDEO_SECONDS) {
                            setTrimEndSec(Math.min(videoDurationSec, nextStart + MAX_MOMENT_VIDEO_SECONDS));
                          }
                          if (previewVideoRef.current) {
                            previewVideoRef.current.currentTime = nextStart;
                          }
                        }}
                        className="flex-1 accent-[var(--cheza-accent,#007BFF)]"
                      />
                    </label>
                    <label className="flex items-center gap-3 text-[11px]">
                      <span className={`w-10 ${t.muted}`}>End</span>
                      <input
                        type="range"
                        min={Math.min(videoDurationSec, trimStartSec + 1)}
                        max={Math.min(videoDurationSec, trimStartSec + MAX_MOMENT_VIDEO_SECONDS)}
                        step={0.5}
                        value={trimEndSec}
                        disabled={phase !== 'idle'}
                        onChange={(e) => {
                          const nextEnd = Number(e.target.value);
                          setTrimEndSec(Math.max(trimStartSec + 1, nextEnd));
                        }}
                        className="flex-1 accent-[var(--cheza-accent,#007BFF)]"
                      />
                    </label>
                  </div>
                </div>
              )}
            </>
          )}

          {error && (
            <p className="text-xs font-medium text-rose-500 bg-rose-500/10 border border-rose-500/25 px-3 py-2.5 rounded-xl">
              {error}
            </p>
          )}
        </div>

        <div className={`px-5 py-3.5 border-t ${t.border} flex items-center justify-end gap-2.5`}>
          <button
            type="button"
            onClick={handleClose}
            className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold ${t.surface} ${t.text}`}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!selectedFile || phase !== 'idle'}
            onClick={() => void handleApply()}
            className="min-h-[42px] px-4 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-50"
            style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Apply Video Theme</span>
          </button>
        </div>
      </div>
    </div>
  );
};
