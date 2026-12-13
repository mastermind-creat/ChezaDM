export const MAX_MOMENT_VIDEO_SECONDS = 30;
export const MAX_MOMENT_VIDEO_BYTES = 10 * 1024 * 1024;

export interface VideoMetadataInfo {
  durationSec: number;
  width: number;
  height: number;
  playableInBrowser: boolean;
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

function readAscii(view: DataView, offset: number, len: number): string {
  let out = '';
  for (let i = 0; i < len && offset + i < view.byteLength; i += 1) {
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}

function parseIsoBmffBoxes(
  view: DataView,
  start: number,
  end: number,
  depth: number,
  acc: { hasFtyp: boolean; durationSec: number; width: number; height: number }
) {
  if (depth > 4) return;
  let offset = start;
  while (offset + 8 <= end) {
    const size32 = view.getUint32(offset, false);
    const type = readAscii(view, offset + 4, 4);
    let boxSize = size32;
    let headerSize = 8;
    if (size32 === 1 && offset + 16 <= end) {
      const high = view.getUint32(offset + 8, false);
      const low = view.getUint32(offset + 12, false);
      boxSize = high * 0x100000000 + low;
      headerSize = 16;
    } else if (size32 === 0) {
      boxSize = end - offset;
    }
    if (!Number.isFinite(boxSize) || boxSize < headerSize) break;
    const boxEnd = Math.min(end, offset + boxSize);
    const bodyStart = offset + headerSize;

    if (type === 'ftyp') {
      acc.hasFtyp = true;
    } else if (type === 'mvhd' && bodyStart + 24 <= boxEnd) {
      const version = view.getUint8(bodyStart);
      if (version === 0 && bodyStart + 20 <= boxEnd) {
        const timescale = view.getUint32(bodyStart + 12, false);
        const duration = view.getUint32(bodyStart + 16, false);
        if (timescale > 0 && duration > 0) {
          acc.durationSec = duration / timescale;
        }
      } else if (version === 1 && bodyStart + 32 <= boxEnd) {
        const timescale = view.getUint32(bodyStart + 20, false);
        const hi = view.getUint32(bodyStart + 24, false);
        const lo = view.getUint32(bodyStart + 28, false);
        const duration = hi * 0x100000000 + lo;
        if (timescale > 0 && duration > 0) {
          acc.durationSec = duration / timescale;
        }
      }
    } else if (type === 'tkhd' && bodyStart + 84 <= boxEnd) {
      const version = view.getUint8(bodyStart);
      const wOff = version === 1 ? bodyStart + 88 : bodyStart + 76;
      const hOff = version === 1 ? bodyStart + 92 : bodyStart + 80;
      if (hOff + 4 <= boxEnd) {
        const w = view.getUint32(wOff, false) >>> 16;
        const h = view.getUint32(hOff, false) >>> 16;
        if (w > 0 && h > 0 && w * h >= acc.width * acc.height) {
          acc.width = w;
          acc.height = h;
        }
      }
    } else if (type === 'moov' || type === 'trak') {
      parseIsoBmffBoxes(view, bodyStart, boxEnd, depth + 1, acc);
    }

    if (boxEnd <= offset) break;
    offset = boxEnd;
  }
}

function scanChunkForMoovAtoms(
  view: DataView,
  acc: { hasFtyp: boolean; durationSec: number; width: number; height: number }
) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  for (let i = 4; i + 4 <= bytes.length; i += 1) {
    // 'mvhd' = 0x6d 0x76 0x68 0x64
    if (
      bytes[i] === 0x6d &&
      bytes[i + 1] === 0x76 &&
      bytes[i + 2] === 0x68 &&
      bytes[i + 3] === 0x64
    ) {
      const boxStart = i - 4;
      const boxSize = view.getUint32(boxStart, false);
      if (boxSize >= 32 && boxStart + boxSize <= bytes.length) {
        parseIsoBmffBoxes(view, boxStart, boxStart + boxSize, 1, acc);
      }
    }
    // 'tkhd' = 0x74 0x6b 0x68 0x64
    if (
      bytes[i] === 0x74 &&
      bytes[i + 1] === 0x6b &&
      bytes[i + 2] === 0x68 &&
      bytes[i + 3] === 0x64
    ) {
      const boxStart = i - 4;
      const boxSize = view.getUint32(boxStart, false);
      if (boxSize >= 92 && boxStart + boxSize <= bytes.length) {
        parseIsoBmffBoxes(view, boxStart, boxStart + boxSize, 1, acc);
      }
    }
  }
}

async function inspectVideoContainer(
  file: File
): Promise<{ valid: boolean; durationSec: number; width: number; height: number }> {
  const acc = { hasFtyp: false, durationSec: 0, width: 0, height: 0 };
  if (!file || file.size < 12) {
    return { valid: false, durationSec: 0, width: 0, height: 0 };
  }

  try {
    const readFull = file.size <= 16 * 1024 * 1024;
    const headBuf = await (readFull ? file : file.slice(0, 2 * 1024 * 1024)).arrayBuffer();
    const headView = new DataView(headBuf);

    // WebM / Matroska EBML header (1A 45 DF A3)
    if (
      headView.byteLength >= 4 &&
      headView.getUint8(0) === 0x1a &&
      headView.getUint8(1) === 0x45 &&
      headView.getUint8(2) === 0xdf &&
      headView.getUint8(3) === 0xa3
    ) {
      return { valid: true, durationSec: 0, width: 0, height: 0 };
    }

    const firstAtom = readAscii(headView, 4, 4);
    const isoTopLevelAtoms = new Set(['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip', 'pnot', 'uuid']);
    if (isoTopLevelAtoms.has(firstAtom)) {
      acc.hasFtyp = true;
    }

    if (readFull) {
      parseIsoBmffBoxes(headView, 0, headView.byteLength, 0, acc);
      if (acc.durationSec <= 0) {
        scanChunkForMoovAtoms(headView, acc);
      }
    } else {
      parseIsoBmffBoxes(headView, 0, headView.byteLength, 0, acc);
      if (acc.durationSec <= 0) {
        scanChunkForMoovAtoms(headView, acc);
      }
      if (acc.durationSec <= 0 && file.size > 2 * 1024 * 1024) {
        const tailStart = Math.max(0, file.size - 2 * 1024 * 1024);
        const tailBuf = await file.slice(tailStart, file.size).arrayBuffer();
        scanChunkForMoovAtoms(new DataView(tailBuf), acc);
      }
    }

    const ext = file.name.trim().toLowerCase();
    const looksLikeIsoBmff =
      acc.hasFtyp ||
      acc.durationSec > 0 ||
      ((ext.endsWith('.mp4') || ext.endsWith('.m4v') || ext.endsWith('.mov')) &&
        isoTopLevelAtoms.has(firstAtom));

    return {
      valid: looksLikeIsoBmff,
      durationSec: acc.durationSec,
      width: acc.width,
      height: acc.height,
    };
  } catch {
    return { valid: false, durationSec: 0, width: 0, height: 0 };
  }
}

function inferVideoMimeFromFile(file: File): string {
  const raw = (file.type || '').split(';')[0].trim().toLowerCase();
  if (raw === 'video/mp4' || raw === 'video/webm' || raw === 'video/quicktime') return raw;
  if (raw === 'video/x-mp4' || raw === 'video/mpeg4' || raw === 'application/mp4' || raw === 'video/x-m4v') {
    return 'video/mp4';
  }
  const lower = file.name.trim().toLowerCase();
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  return 'video/mp4';
}

function probeViaVideoElement(blob: Blob): Promise<{ durationSec: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.playsInline = true;
    video.muted = true;

    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Timed out reading video metadata.'));
    }, 4500);

    const cleanup = () => {
      window.clearTimeout(timeoutId);
      video.onloadedmetadata = null;
      video.oncanplay = null;
      video.onerror = null;
      video.removeAttribute('src');
      try {
        video.load();
      } catch {
        // ignore
      }
      URL.revokeObjectURL(objectUrl);
    };

    const resolveReady = () => {
      if (settled) return;
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      if (duration <= 0 && width <= 0) return;
      settled = true;
      cleanup();
      resolve({ durationSec: duration, width, height });
    };

    video.onloadedmetadata = resolveReady;
    video.oncanplay = resolveReady;

    video.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Browser video element could not decode file.'));
    };

    video.src = objectUrl;
    try {
      video.load();
    } catch {
      // ignore
    }
  });
}

export async function probeVideoMetadata(file: File): Promise<VideoMetadataInfo> {
  const containerPromise = inspectVideoContainer(file);

  let elementResult: { durationSec: number; width: number; height: number } | null = null;
  try {
    elementResult = await probeViaVideoElement(file);
  } catch {
    const inferredMime = inferVideoMimeFromFile(file);
    if (file.type !== inferredMime) {
      try {
        elementResult = await probeViaVideoElement(new Blob([file], { type: inferredMime }));
      } catch {
        elementResult = null;
      }
    }
  }

  const containerInfo = await containerPromise;

  if (elementResult) {
    return {
      durationSec: elementResult.durationSec > 0 ? elementResult.durationSec : containerInfo.durationSec,
      width: elementResult.width || containerInfo.width || 720,
      height: elementResult.height || containerInfo.height || 1280,
      playableInBrowser: true,
    };
  }

  if (containerInfo.valid) {
    return {
      durationSec: containerInfo.durationSec,
      width: containerInfo.width || 720,
      height: containerInfo.height || 1280,
      playableInBrowser: false,
    };
  }

  throw new Error('Could not read the selected video file.');
}

function pickSupportedRecorderMime(hasAudio: boolean): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = hasAudio
    ? [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp8',
        'video/webm',
        'video/mp4',
      ]
    : [
        'video/webm;codecs=vp9',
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
  muteAudio?: boolean;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<{ file: File; durationSec: number }> {
  const { file, maxBytes = MAX_MOMENT_VIDEO_BYTES - 512 * 1024, muteAudio = false, onProgress, signal } = options;

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video trimming is not supported in this browser. Choose a clip under 30 seconds and 10 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.playsInline = true;
  video.crossOrigin = 'anonymous';
  video.muted = muteAudio;

  let audioCtx: AudioContext | null = null;
  let rafId = 0;
  let pollTimer = 0;
  let safetyTimer = 0;

  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId);
    if (pollTimer) window.clearInterval(pollTimer);
    if (safetyTimer) window.clearTimeout(safetyTimer);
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
        video.removeEventListener('loadeddata', onLoaded);
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onErr);
        resolve();
      };
      const onErr = () => {
        video.removeEventListener('loadeddata', onLoaded);
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onErr);
        reject(
          new Error(
            'This MP4 codec cannot be trimmed in your browser. Choose a clip under 30 seconds and 10 MB, or convert to H.264 MP4.'
          )
        );
      };
      video.addEventListener('loadeddata', onLoaded);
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

    // Seek cleanly to startSec (only wait for seeked if needed)
    if (Math.abs(video.currentTime - startSec) > 0.08 || video.readyState < 2) {
      await new Promise<void>((resolve) => {
        let done = false;
        const finishSeek = () => {
          if (done) return;
          done = true;
          video.removeEventListener('seeked', finishSeek);
          resolve();
        };
        video.addEventListener('seeked', finishSeek);
        video.currentTime = startSec;
        window.setTimeout(finishSeek, 450);
      });
    }

    ctx.drawImage(video, 0, 0, outW, outH);

    const canvasStream = canvas.captureStream(30);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
    let hasAudioTrack = false;

    // Route video audio into MediaStreamDestination unless muted (e.g. muted chat theme loops)
    if (!muteAudio) {
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          audioCtx = new AudioCtx();
          if (audioCtx.state === 'suspended') {
            await audioCtx.resume().catch(() => {});
          }
          const source = audioCtx.createMediaElementSource(video);
          const destination = audioCtx.createMediaStreamDestination();
          source.connect(destination);
          const audioTracks = destination.stream.getAudioTracks();
          if (audioTracks.length > 0) {
            hasAudioTrack = true;
            for (const audioTrack of audioTracks) {
              tracks.push(audioTrack);
            }
          }
        }
      } catch {
        video.muted = true;
      }
    }

    const recorderMime = pickSupportedRecorderMime(hasAudioTrack) || pickSupportedRecorderMime(false);
    if (!recorderMime) {
      throw new Error('This browser cannot encode trimmed video clips. Choose a shorter MP4 or WebM clip.');
    }

    const combinedStream = new MediaStream(tracks);
    // Fit comfortably within maxBytes
    const targetTotalBps = Math.floor((maxBytes * 8 * 0.78) / clipDuration);
    const audioReserve = hasAudioTrack ? 96_000 : 0;
    const videoBitsPerSecond = Math.max(260_000, Math.min(1_900_000, targetTotalBps - audioReserve));

    const recorderOptions: MediaRecorderOptions = {
      mimeType: recorderMime,
      videoBitsPerSecond,
    };
    if (hasAudioTrack) {
      recorderOptions.audioBitsPerSecond = 96_000;
    }

    const recorder = new MediaRecorder(combinedStream, recorderOptions);

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    const recordedBlob = await new Promise<Blob>((resolve, reject) => {
      let settled = false;
      let stopped = false;
      const finishRecording = () => {
        if (settled || stopped) return;
        stopped = true;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (pollTimer) {
          window.clearInterval(pollTimer);
          pollTimer = 0;
        }
        if (safetyTimer) {
          window.clearTimeout(safetyTimer);
          safetyTimer = 0;
        }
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

      const checkStopOrDraw = () => {
        if (settled || stopped) return false;
        if (video.ended || video.currentTime >= clampedEnd) {
          onProgress?.(98);
          finishRecording();
          return false;
        }
        if (!video.paused) {
          ctx.drawImage(video, 0, 0, outW, outH);
          const pct = Math.min(96, Math.max(4, Math.round(((video.currentTime - startSec) / clipDuration) * 94) + 4));
          onProgress?.(pct);
        }
        return true;
      };

      const drawStep = () => {
        if (!checkStopOrDraw()) return;
        rafId = requestAnimationFrame(drawStep);
      };

      pollTimer = window.setInterval(() => {
        checkStopOrDraw();
      }, 120);

      safetyTimer = window.setTimeout(() => {
        finishRecording();
      }, Math.ceil((clipDuration + 10) * 1000));

      video.addEventListener('ended', finishRecording, { once: true });

      const startPlaybackLoop = () => {
        rafId = requestAnimationFrame(drawStep);
      };

      video
        .play()
        .then(startPlaybackLoop)
        .catch(() => {
          // Retry muted if browser blocked unmuted autoplay
          video.muted = true;
          video
            .play()
            .then(startPlaybackLoop)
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
