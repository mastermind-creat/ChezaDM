export const MAX_MOMENT_VIDEO_SECONDS = 30;
export const MAX_MOMENT_VIDEO_BYTES = 10 * 1024 * 1024;

export interface VideoMetadataInfo {
  durationSec: number;
  width: number;
  height: number;
}

export const MOMENT_BG_PRESETS = [
  { id: 'aurora', label: 'Aurora', gradient: ['#4F46E5', '#C026D3', '#F43F5E'] },
  { id: 'sunset', label: 'Sunset', gradient: ['#F97316', '#EF4444', '#DB2777'] },
  { id: 'ocean', label: 'Ocean', gradient: ['#0284C7', '#0D9488', '#10B981'] },
  { id: 'midnight', label: 'Midnight', gradient: ['#0F172A', '#1E293B', '#334155'] },
  { id: 'forest', label: 'Savanna', gradient: ['#15803D', '#0F766E', '#047857'] },
  { id: 'royal', label: 'Gold', gradient: ['#7C3AED', '#9333EA', '#D97706'] },
] as const;

export function getMomentBgGradient(bgColor?: string): [string, string, string] {
  const found = MOMENT_BG_PRESETS.find((preset) => preset.id === bgColor);
  return found ? [...found.gradient] : [...MOMENT_BG_PRESETS[0].gradient];
}

export function formatClipTimestamp(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function probeVideoMetadata(file: File): Promise<VideoMetadataInfo> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.playsInline = true;
    video.muted = true;

    const cleanup = () => {
      video.onloadedmetadata = null;
      video.onerror = null;
      URL.revokeObjectURL(objectUrl);
    };

    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const width = video.videoWidth || 720;
      const height = video.videoHeight || 1280;
      cleanup();
      resolve({ durationSec: duration, width, height });
    };

    video.onerror = () => {
      cleanup();
      reject(new Error('Could not read the selected video file.'));
    };

    video.src = objectUrl;
  });
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export async function trimVideoClip(options: {
  file: File;
  startSec: number;
  endSec: number;
  maxBytes?: number;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<{ file: File; durationSec: number }> {
  const { file, maxBytes = MAX_MOMENT_VIDEO_BYTES - 512 * 1024, onProgress, signal } = options;

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video trimming is not supported in this browser. Choose a clip under 30 seconds and 10 MB.');
  }

  const recorderMime = pickSupportedRecorderMime();
  if (!recorderMime) {
    throw new Error('This browser cannot encode trimmed video clips. Choose a shorter MP4 or WebM clip.');
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.playsInline = true;
  video.crossOrigin = 'anonymous';
  video.muted = false;

  let audioCtx: AudioContext | null = null;
  let rafId = 0;

  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId);
    try {
      video.pause();
    } catch {
      // ignore
    }
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
    if (audioCtx && audioCtx.state !== 'closed') {
      void audioCtx.close().catch(() => {});
    }
  };

  try {
    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onErr);
        resolve();
      };
      const onErr = () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onErr);
        reject(new Error('Could not load video for trimming.'));
      };
      video.addEventListener('loadedmetadata', onLoaded);
      video.addEventListener('error', onErr);
      video.src = objectUrl;
    });

    if (signal?.aborted) throw new DOMException('Trim cancelled', 'AbortError');

    const totalDuration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : MAX_MOMENT_VIDEO_SECONDS;
    const startSec = Math.max(0, Math.min(totalDuration - 0.5, options.startSec));
    const clampedEnd = Math.min(totalDuration, startSec + MAX_MOMENT_VIDEO_SECONDS, Math.max(startSec + 0.5, options.endSec));
    const clipDuration = Math.max(0.5, clampedEnd - startSec);

    const srcW = video.videoWidth || 720;
    const srcH = video.videoHeight || 1280;
    const maxEdge = 720;
    const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
    const outW = Math.max(2, Math.floor((srcW * scale) / 2) * 2);
    const outH = Math.max(2, Math.floor((srcH * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize video frame processor.');
    }

    // Seek cleanly to startSec
    await new Promise<void>((resolve) => {
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
      video.currentTime = startSec;
      window.setTimeout(resolve, 400);
    });

    ctx.drawImage(video, 0, 0, outW, outH);

    const canvasStream = canvas.captureStream(30);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    // Route video audio into MediaStreamDestination without playing aloud during trim
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        const source = audioCtx.createMediaElementSource(video);
        const destination = audioCtx.createMediaStreamDestination();
        source.connect(destination);
        for (const audioTrack of destination.stream.getAudioTracks()) {
          tracks.push(audioTrack);
        }
      }
    } catch {
      video.muted = true;
    }

    const combinedStream = new MediaStream(tracks);
    // Reserve ~128kbps for audio + container overhead, fit within maxBytes
    const targetTotalBps = Math.floor((maxBytes * 8 * 0.78) / clipDuration);
    const videoBitsPerSecond = Math.max(260_000, Math.min(1_900_000, targetTotalBps - 96_000));

    const recorder = new MediaRecorder(combinedStream, {
      mimeType: recorderMime,
      videoBitsPerSecond,
      audioBitsPerSecond: 96_000,
    });

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    const recordedBlob = await new Promise<Blob>((resolve, reject) => {
      let settled = false;
      const finishRecording = () => {
        if (settled) return;
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // ignore
          }
        }
      };

      const onAbort = () => {
        settled = true;
        finishRecording();
        reject(new DOMException('Trim cancelled', 'AbortError'));
      };
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      recorder.onstop = () => {
        signal?.removeEventListener('abort', onAbort);
        if (settled) return;
        settled = true;
        const baseMime = recorderMime.split(';')[0] || 'video/webm';
        const outBlob = new Blob(chunks, { type: baseMime });
        if (outBlob.size === 0) {
          reject(new Error('Trimmed video produced no data. Try a different video clip.'));
        } else {
          resolve(outBlob);
        }
      };

      recorder.onerror = () => {
        signal?.removeEventListener('abort', onAbort);
        if (settled) return;
        settled = true;
        reject(new Error('Failed to encode trimmed video clip.'));
      };

      recorder.start(250);
      onProgress?.(4);

      const drawStep = () => {
        if (settled) return;
        if (video.paused || video.ended || video.currentTime >= clampedEnd) {
          onProgress?.(98);
          finishRecording();
          return;
        }
        ctx.drawImage(video, 0, 0, outW, outH);
        const pct = Math.min(96, Math.max(4, Math.round(((video.currentTime - startSec) / clipDuration) * 94) + 4));
        onProgress?.(pct);
        rafId = requestAnimationFrame(drawStep);
      };

      video
        .play()
        .then(() => {
          rafId = requestAnimationFrame(drawStep);
        })
        .catch(() => {
          // Retry muted if browser blocked unmuted autoplay
          video.muted = true;
          video
            .play()
            .then(() => {
              rafId = requestAnimationFrame(drawStep);
            })
            .catch((err) => {
              settled = true;
              finishRecording();
              reject(err instanceof Error ? err : new Error('Could not play video for trimming.'));
            });
        });
    });

    const baseMime = recordedBlob.type.split(';')[0] || 'video/webm';
    const ext = baseMime.includes('mp4') ? '.mp4' : '.webm';
    const cleanBaseName = file.name.replace(/\.[^.]+$/, '') || 'moment-clip';
    const trimmedFile = new File([recordedBlob], `${cleanBaseName}-trimmed${ext}`, {
      type: baseMime,
      lastModified: Date.now(),
    });

    onProgress?.(100);
    return {
      file: trimmedFile,
      durationSec: Math.max(1, Math.round(clipDuration)),
    };
  } finally {
    cleanup();
  }
}

export async function renderMomentTextCardPng(params: {
  text: string;
  bgColor?: string;
  userName: string;
  username?: string;
}): Promise<Blob> {
  const width = 1080;
  const height = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas unavailable to save status card.');
  }

  const [c1, c2, c3] = getMomentBgGradient(params.bgColor);
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, c1);
  grad.addColorStop(0.5, c2);
  grad.addColorStop(1, c3);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 62px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  const words = params.text.trim().split(/\s+/);
  const lines: string[] = [];
  let currentLine = '';
  const maxTextWidth = width - 160;
  for (const word of words) {
    const candidate = currentLine ? `${currentLine} ${word}` : word;
    if (ctx.measureText(candidate).width > maxTextWidth && currentLine) {
      lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = candidate;
    }
  }
  if (currentLine) lines.push(currentLine);

  const lineHeight = 84;
  const blockTop = height / 2 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, idx) => {
    ctx.fillText(line, width / 2, blockTop + idx * lineHeight);
  });

  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.font = '600 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const credit = params.username ? `${params.userName} · @${params.username}` : params.userName;
  ctx.fillText(credit, width / 2, height - 120);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not export status image.'));
    }, 'image/png');
  });
}
