import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Crown,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Loader2,
  Lock,
  Scissors,
  Smartphone,
  Sparkles,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import {
  CURATED_VIDEO_THEMES,
  CuratedVideoTheme,
  MONETIZATION_PRICING,
  THEMES,
  withAlpha,
} from '../constants';
import { useApp } from '../context/AppContext';
import { ThemeType } from '../types';
import { useBackHandler } from '../utils/backNavigation';
import { triggerHaptic } from '../utils/haptics';
import { formatFileSize, MAX_MEDIA_UPLOAD_BYTES, normalizeMediaMime } from '../utils/mediaUpload';
import { isPaystackCheckoutUrl } from '../utils/safeUrl';
import {
  formatClipTimestamp,
  MAX_MOMENT_VIDEO_SECONDS,
  probeVideoMetadata,
  trimVideoClip,
} from '../utils/videoTrim';
import { CircularUploadProgress } from './CircularUploadProgress';
import { MonetizationModal } from './MonetizationModal';

const ALLOWED_THEME_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

const ALLOWED_THEME_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const THEME_UPLOAD_CHUNK_BYTES = 768 * 1024;

async function compressImageIfOversized(file: File, mime: string): Promise<File> {
  if (file.size <= MAX_MEDIA_UPLOAD_BYTES || mime === 'image/gif') {
    return file;
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected picture.'));
      el.src = objectUrl;
    });
    const maxEdge = 1920;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1080) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1920) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.88)
    );
    if (!blob) return file;
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'chat-theme';
    return new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface VideoThemePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (themeValue: string, scope?: 'chat' | 'all') => void | Promise<void>;
  authToken: string | null;
  theme: ThemeType;
  accentHex?: string;
  title?: string;
  subtitle?: string;
  allowScopeChoice?: boolean;
  defaultScope?: 'chat' | 'all';
  scopeChatLabel?: string;
  activeWallpaper?: string;
}

export const VideoThemePickerModal: React.FC<VideoThemePickerModalProps> = ({
  isOpen,
  onClose,
  onSelect,
  authToken,
  theme,
  accentHex,
  title = 'Video Chat Themes',
  allowScopeChoice = false,
  defaultScope = 'chat',
  scopeChatLabel = 'This chat',
  activeWallpaper,
}) => {
  const {
    currentUser,
    wallet,
    monetization,
    refreshMonetization,
    purchaseMonetizationItem,
    verifyPaystackPayment,
  } = useApp();

  const t = THEMES[theme];
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const verifyingRef = useRef(false);

  const [galleryTab, setGalleryTab] = useState<'curated' | 'upload'>('curated');
  const [selectedCurated, setSelectedCurated] = useState<CuratedVideoTheme | null>(null);
  const [showVerifiedModal, setShowVerifiedModal] = useState(false);

  // Curated theme purchase state
  const [purchaseBusy, setPurchaseBusy] = useState<'WALLET' | 'STK_PUSH' | 'CHECKOUT' | null>(null);
  const [purchasePhone, setPurchasePhone] = useState(
    wallet?.payoutSettings?.method === 'MPESA'
      ? wallet.payoutSettings.accountNumber
      : currentUser?.phone || ''
  );
  const [pendingStk, setPendingStk] = useState<{
    mode: 'STK_PUSH' | 'CHECKOUT';
    reference: string;
    themeValue: string;
    displayText?: string;
    authorizationUrl?: string;
  } | null>(null);
  const [verifyingStk, setVerifyingStk] = useState(false);
  const [openedCheckoutLink, setOpenedCheckoutLink] = useState(false);

  // Custom upload state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [mediaKind, setMediaKind] = useState<'image' | 'video'>('video');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [isPlayablePreview, setIsPlayablePreview] = useState<boolean>(true);
  const [isReadingMedia, setIsReadingMedia] = useState<boolean>(false);
  const [videoDurationSec, setVideoDurationSec] = useState<number>(0);
  const [trimStartSec, setTrimStartSec] = useState<number>(0);
  const [trimEndSec, setTrimEndSec] = useState<number>(MAX_MOMENT_VIDEO_SECONDS);
  const [applyScope, setApplyScope] = useState<'chat' | 'all'>(defaultScope);
  const [notice, setNotice] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<'idle' | 'trimming' | 'uploading' | 'applying'>('idle');
  const [progressPct, setProgressPct] = useState<number>(0);

  useEffect(() => {
    if (isOpen) {
      setApplyScope(defaultScope);
      if (currentUser && !currentUser.isAnonymous) {
        refreshMonetization().catch(() => {});
      }
    }
  }, [isOpen, defaultScope, currentUser?.id, currentUser?.isAnonymous, refreshMonetization]);

  useEffect(() => {
    if (purchasePhone.trim()) return;
    const fallback =
      wallet?.payoutSettings?.method === 'MPESA'
        ? wallet.payoutSettings.accountNumber
        : currentUser?.phone || '';
    if (fallback) setPurchasePhone(fallback);
  }, [wallet?.payoutSettings?.method, wallet?.payoutSettings?.accountNumber, currentUser?.phone, purchasePhone]);

  const cleanupDraft = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedCurated(null);
    setPendingStk(null);
    setOpenedCheckoutLink(false);
    setPurchaseBusy(null);
    setSelectedFile(null);
    setMediaKind('video');
    setPreviewUrl('');
    setIsPlayablePreview(true);
    setIsReadingMedia(false);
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

  const handleCloseRef = useRef(handleClose);
  handleCloseRef.current = handleClose;

  useBackHandler(isOpen && !showVerifiedModal, () => handleCloseRef.current());

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !showVerifiedModal) {
        event.stopPropagation();
        handleCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, showVerifiedModal]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const videoEl = previewVideoRef.current;
    if (!videoEl || !previewUrl || mediaKind !== 'video' || selectedCurated) return;
    const handleTimeUpdate = () => {
      if (videoEl.currentTime < trimStartSec - 0.1 || videoEl.currentTime >= trimEndSec) {
        videoEl.currentTime = trimStartSec;
      }
    };
    videoEl.addEventListener('timeupdate', handleTimeUpdate);
    return () => videoEl.removeEventListener('timeupdate', handleTimeUpdate);
  }, [mediaKind, previewUrl, selectedCurated, trimEndSec, trimStartSec]);

  const isVerified = useMemo(() => {
    const exp = Number(monetization?.premiumExpiresAt || currentUser?.premiumExpiresAt || 0);
    return Boolean(monetization?.isVerified || currentUser?.isVerified) && exp > Date.now();
  }, [monetization?.isVerified, monetization?.premiumExpiresAt, currentUser?.isVerified, currentUser?.premiumExpiresAt]);

  const unlockedSet = useMemo(() => {
    const set = new Set<string>(['zen_fountain']);
    for (const id of monetization?.unlockedThemeIds || []) {
      set.add(id);
    }
    return set;
  }, [monetization?.unlockedThemeIds]);

  const applyCuratedTheme = useCallback(
    async (item: CuratedVideoTheme) => {
      setError(null);
      setPhase('applying');
      try {
        await onSelect(item.themeValue, allowScopeChoice ? applyScope : undefined);
        triggerHaptic('success');
        handleCloseRef.current();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not apply video theme.');
        setPhase('idle');
      }
    },
    [allowScopeChoice, applyScope, onSelect]
  );

  const handleVerifyThemePayment = useCallback(
    async (silentIfPending = false) => {
      const currentPending = pendingStk;
      if (!currentPending?.reference || verifyingRef.current) return;
      verifyingRef.current = true;
      setVerifyingStk(true);
      if (!silentIfPending) setError(null);
      try {
        const res = await verifyPaystackPayment(currentPending.reference);
        if (res.status === 'SUCCESS') {
          triggerHaptic('success');
          await refreshMonetization().catch(() => {});
          await onSelect(currentPending.themeValue, allowScopeChoice ? applyScope : undefined);
          handleCloseRef.current();
        } else if (res.status === 'FAILED') {
          triggerHaptic('warning');
          setError(res.message || 'Payment was declined or cancelled.');
          setPendingStk(null);
          setOpenedCheckoutLink(false);
        } else if (!silentIfPending) {
          setError(res.message || 'Awaiting confirmation. Complete payment and verify again.');
        }
      } catch (err: any) {
        if (!silentIfPending) {
          setError(err?.message || 'Unable to verify payment.');
        }
      } finally {
        verifyingRef.current = false;
        setVerifyingStk(false);
      }
    },
    [allowScopeChoice, applyScope, onSelect, pendingStk, refreshMonetization, verifyPaystackPayment]
  );

  useEffect(() => {
    if (!openedCheckoutLink || !pendingStk?.reference) return;
    const onReturn = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      void handleVerifyThemePayment(true);
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [openedCheckoutLink, pendingStk?.reference, handleVerifyThemePayment]);

  useEffect(() => {
    if (pendingStk?.mode !== 'STK_PUSH' || !pendingStk?.reference) return;
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      if (attempts > 30) {
        window.clearInterval(timer);
        return;
      }
      void handleVerifyThemePayment(true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [pendingStk?.mode, pendingStk?.reference, handleVerifyThemePayment]);

  const handleUnlockCurated = async (method: 'WALLET' | 'STK_PUSH' | 'CHECKOUT') => {
    if (!selectedCurated || purchaseBusy) return;
    if (!currentUser || currentUser.isAnonymous) {
      setError('Save your account with a username & password in Settings to unlock paid themes.');
      return;
    }
    if (method === 'STK_PUSH' && !purchasePhone.trim()) {
      setError('Enter your M-Pesa phone number (e.g. 0712345678).');
      return;
    }
    setError(null);
    setPurchaseBusy(method);
    try {
      const res = await purchaseMonetizationItem({
        itemType: 'VIDEO_THEME',
        itemId: selectedCurated.id,
        paymentMethod: method,
        phone: method === 'STK_PUSH' ? purchasePhone.trim() : undefined,
      });
      if (res.status === 'COMPLETED') {
        await applyCuratedTheme(selectedCurated);
      } else if (res.reference) {
        triggerHaptic('success');
        setPendingStk({
          mode: res.paymentMethod === 'CHECKOUT' ? 'CHECKOUT' : 'STK_PUSH',
          reference: res.reference,
          themeValue: selectedCurated.themeValue,
          displayText: res.displayText,
          authorizationUrl: res.authorizationUrl,
        });
        setOpenedCheckoutLink(false);
      }
    } catch (err: any) {
      triggerHaptic('warning');
      setError(err?.message || 'Could not unlock theme.');
    } finally {
      setPurchaseBusy(null);
    }
  };

  const handlePickFile = async (file: File | null) => {
    if (!file) return;
    setError(null);
    if (file.size <= 0) {
      setError('The selected file is empty.');
      return;
    }

    const mime = normalizeMediaMime(file.type || '', file.name);
    const isImage = ALLOWED_THEME_IMAGE_MIMES.has(mime);
    const isVideo = ALLOWED_THEME_VIDEO_MIMES.has(mime);

    if (!isImage && !isVideo) {
      setError('Please choose a JPG, PNG, WebP, GIF picture or MP4, WebM, MOV video.');
      return;
    }

    setIsReadingMedia(true);
    try {
      let workingFile = file;
      if (file.size <= 16 * 1024 * 1024) {
        try {
          const rawBuf = await file.arrayBuffer();
          workingFile = new File(
            [rawBuf],
            file.name || (isImage ? 'theme-photo.jpg' : 'theme-video.mp4'),
            {
              type: mime,
              lastModified: file.lastModified || Date.now(),
            }
          );
        } catch {
          workingFile = file;
        }
      }

      if (isImage) {
        workingFile = await compressImageIfOversized(workingFile, mime);
        if (workingFile.size > MAX_MEDIA_UPLOAD_BYTES) {
          throw new Error('Picture must be 10 MB or smaller.');
        }
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setSelectedCurated(null);
        setSelectedFile(workingFile);
        setMediaKind('image');
        setIsPlayablePreview(true);
        setPreviewUrl(URL.createObjectURL(workingFile));
        setVideoDurationSec(0);
        setTrimStartSec(0);
        setTrimEndSec(MAX_MOMENT_VIDEO_SECONDS);
        setNotice('');
        return;
      }

      const meta = await probeVideoMetadata(workingFile);
      const duration =
        meta.durationSec > 0
          ? meta.durationSec
          : workingFile.size <= MAX_MEDIA_UPLOAD_BYTES
            ? 15
            : MAX_MOMENT_VIDEO_SECONDS;
      const clampedEnd = Math.max(1, Math.min(duration, MAX_MOMENT_VIDEO_SECONDS));

      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setSelectedCurated(null);
      setSelectedFile(workingFile);
      setMediaKind('video');
      setIsPlayablePreview(meta.playableInBrowser);
      setPreviewUrl(URL.createObjectURL(workingFile));
      setVideoDurationSec(duration);
      setTrimStartSec(0);
      setTrimEndSec(clampedEnd);

      if (
        !meta.playableInBrowser &&
        (duration > MAX_MOMENT_VIDEO_SECONDS || workingFile.size > MAX_MEDIA_UPLOAD_BYTES)
      ) {
        setNotice(
          `Clip must be ${MAX_MOMENT_VIDEO_SECONDS}s or shorter and under 10 MB for this codec.`
        );
      } else if (duration > MAX_MOMENT_VIDEO_SECONDS) {
        setNotice(`Trimmed to ${MAX_MOMENT_VIDEO_SECONDS}s max.`);
      } else if (workingFile.size > MAX_MEDIA_UPLOAD_BYTES) {
        setNotice(`Will compress from ${formatFileSize(workingFile.size)} to under 10 MB.`);
      } else if (!meta.playableInBrowser) {
        setNotice('Preview codec unsupported here, but the video is ready to apply.');
      } else {
        setNotice('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read the selected file.');
    } finally {
      setIsReadingMedia(false);
    }
  };

  const needsVideoTrim = useMemo(() => {
    if (!selectedFile || mediaKind !== 'video') return false;
    const editedWindow =
      isPlayablePreview &&
      (trimStartSec > 0.25 || trimEndSec < Math.max(0, videoDurationSec - 0.25));
    return (
      videoDurationSec > MAX_MOMENT_VIDEO_SECONDS ||
      selectedFile.size > MAX_MEDIA_UPLOAD_BYTES ||
      editedWindow
    );
  }, [isPlayablePreview, mediaKind, selectedFile, trimEndSec, trimStartSec, videoDurationSec]);

  const selectedClipDuration = Math.max(1, Math.round(trimEndSec - trimStartSec));

  const uploadSingleChunkWithXhr = (
    uploadId: string,
    chunkIndex: number,
    chunkBlob: Blob,
    signal: AbortSignal,
    onChunkProgress: (fraction: number) => void
  ) =>
    new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/chat-theme-videos/upload/chunk');
      xhr.withCredentials = true;
      xhr.timeout = 45_000;
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('X-Requested-With', 'ChezaDM');
      xhr.setRequestHeader('X-Upload-Id', uploadId);
      xhr.setRequestHeader('X-Chunk-Index', String(chunkIndex));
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
          onChunkProgress(Math.min(1, ev.loaded / ev.total));
        }
      };

      xhr.onload = () => {
        signal.removeEventListener('abort', onAbort);
        if (xhr.status >= 200 && xhr.status < 300) {
          onChunkProgress(1);
          resolve();
          return;
        }
        let message = `Upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          if (parsed?.error) message = String(parsed.error);
        } catch {
          // ignore
        }
        reject(new Error(message));
      };

      xhr.onerror = () => {
        signal.removeEventListener('abort', onAbort);
        reject(new Error('Chunk transfer interrupted'));
      };

      xhr.ontimeout = () => {
        signal.removeEventListener('abort', onAbort);
        reject(new Error('Chunk upload timed out'));
      };

      xhr.send(chunkBlob);
    });

  const uploadThemeImage = async (file: File, signal: AbortSignal): Promise<string> => {
    const mimeType = normalizeMediaMime(file.type || 'image/jpeg', file.name) || 'image/jpeg';
    const buffer = await file.arrayBuffer();
    if (buffer.byteLength <= 0 || buffer.byteLength > MAX_MEDIA_UPLOAD_BYTES) {
      throw new Error('Picture must be between 1 byte and 10 MB.');
    }

    return new Promise<string>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/chat-theme-images/upload');
      xhr.withCredentials = true;
      xhr.timeout = 45_000;
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('X-Requested-With', 'ChezaDM');
      xhr.setRequestHeader('X-File-Mime', mimeType);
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
          setProgressPct(Math.min(95, Math.max(8, Math.round((ev.loaded / ev.total) * 90 + 5))));
        }
      };

      xhr.onload = () => {
        signal.removeEventListener('abort', onAbort);
        let parsed: any = {};
        try {
          parsed = JSON.parse(xhr.responseText || '{}');
        } catch {
          parsed = {};
        }
        if (xhr.status >= 200 && xhr.status < 300 && parsed?.image?.themeValue) {
          setProgressPct(100);
          resolve(String(parsed.image.themeValue));
          return;
        }
        reject(new Error(parsed?.error || `Could not upload picture (${xhr.status})`));
      };

      xhr.onerror = () => {
        signal.removeEventListener('abort', onAbort);
        reject(new Error('Picture upload interrupted. Check your connection and try again.'));
      };

      xhr.ontimeout = () => {
        signal.removeEventListener('abort', onAbort);
        reject(new Error('Picture upload timed out.'));
      };

      xhr.send(new Blob([buffer], { type: 'application/octet-stream' }));
    });
  };

  const uploadThemeVideo = async (file: File, durationSec: number, signal: AbortSignal): Promise<string> => {
    const mimeType = normalizeMediaMime(file.type || 'video/mp4', file.name) || 'video/mp4';

    const buffer = await file.arrayBuffer();
    const totalBytes = buffer.byteLength;
    if (totalBytes <= 0 || totalBytes > MAX_MEDIA_UPLOAD_BYTES) {
      throw new Error('Video must be between 1 byte and 10 MB.');
    }

    const totalChunks = Math.max(1, Math.ceil(totalBytes / THEME_UPLOAD_CHUNK_BYTES));
    const authHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ChezaDM',
    };
    if (authToken) {
      authHeaders.Authorization = `Bearer ${authToken}`;
    }

    const initRes = await fetch('/api/chat-theme-videos/upload/init', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders,
      signal,
      body: JSON.stringify({
        mimeType,
        totalBytes,
        totalChunks,
        durationSec,
      }),
    });
    const initData = await initRes.json().catch(() => ({}));
    if (!initRes.ok || !initData?.uploadId) {
      throw new Error(initData?.error || `Could not start upload (${initRes.status})`);
    }
    const uploadId = String(initData.uploadId);

    for (let idx = 0; idx < totalChunks; idx += 1) {
      if (signal.aborted) {
        throw new DOMException('Upload cancelled', 'AbortError');
      }
      const start = idx * THEME_UPLOAD_CHUNK_BYTES;
      const end = Math.min(totalBytes, start + THEME_UPLOAD_CHUNK_BYTES);
      const chunkBlob = new Blob([buffer.slice(start, end)], { type: 'application/octet-stream' });

      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          await uploadSingleChunkWithXhr(uploadId, idx, chunkBlob, signal, (fraction) => {
            const overall = ((idx + fraction) / totalChunks) * 90 + 5;
            setProgressPct(Math.min(95, Math.max(6, Math.round(overall))));
          });
          lastErr = null;
          break;
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') throw err;
          lastErr = err;
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
          }
        }
      }
      if (lastErr) {
        throw lastErr instanceof Error ? lastErr : new Error('Could not upload video chunk.');
      }
    }

    setProgressPct(97);
    const completeRes = await fetch('/api/chat-theme-videos/upload/complete', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders,
      signal,
      body: JSON.stringify({ uploadId }),
    });
    const completeData = await completeRes.json().catch(() => ({}));
    if (!completeRes.ok || !completeData?.video?.themeValue) {
      throw new Error(completeData?.error || `Could not finalize upload (${completeRes.status})`);
    }
    setProgressPct(100);
    return String(completeData.video.themeValue);
  };

  const handleApplyUpload = async () => {
    if (!selectedFile || phase !== 'idle') return;
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let themeValue = '';
      if (mediaKind === 'image') {
        setPhase('uploading');
        setProgressPct(5);
        themeValue = await uploadThemeImage(selectedFile, controller.signal);
      } else {
        let videoToUpload = selectedFile;
        let durationSec = Math.min(MAX_MOMENT_VIDEO_SECONDS, Math.max(1, selectedClipDuration));

        if (needsVideoTrim) {
          setPhase('trimming');
          setProgressPct(2);
          const trimmed = await trimVideoClip({
            file: selectedFile,
            startSec: trimStartSec,
            endSec: trimEndSec,
            muteAudio: true,
            onProgress: (pct) => setProgressPct(pct),
            signal: controller.signal,
          });
          if (trimmed.file.size > MAX_MEDIA_UPLOAD_BYTES) {
            throw new Error('Clip is larger than 10 MB. Shorten the duration slightly.');
          }
          videoToUpload = trimmed.file;
          durationSec = Math.min(MAX_MOMENT_VIDEO_SECONDS, Math.max(1, trimmed.durationSec));
        } else if (videoToUpload.size > MAX_MEDIA_UPLOAD_BYTES) {
          throw new Error('Video must be 10 MB or smaller.');
        }

        setPhase('uploading');
        setProgressPct(5);
        themeValue = await uploadThemeVideo(videoToUpload, durationSec, controller.signal);
      }

      await onSelect(themeValue, allowScopeChoice ? applyScope : undefined);
      triggerHaptic('success');
      handleClose();
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Could not apply chat theme.');
      setPhase('idle');
      setProgressPct(0);
    } finally {
      abortRef.current = null;
    }
  };

  const openFileChooser = () => {
    if (isReadingMedia || phase !== 'idle') return;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  if (!isOpen) return null;

  const activeAccent = accentHex || 'var(--cheza-accent, #007BFF)';
  const selectedCuratedUnlocked = selectedCurated
    ? Boolean(selectedCurated.isFree || isVerified || unlockedSet.has(selectedCurated.id))
    : false;
  const walletBalanceKes = wallet?.balanceKes ?? 0;

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="fixed inset-0 z-[240] bg-black flex flex-col overflow-hidden select-none"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,.jpg,.jpeg,.png,.webp,.gif,.mp4,.m4v,.mov,.webm"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0] || null;
            void handlePickFile(file);
          }}
        />

        {/* FULLSCREEN CURATED VIDEO THEME PREVIEW */}
        {selectedCurated ? (
          <>
            <video
              key={selectedCurated.id}
              src={selectedCurated.path}
              autoPlay
              loop
              muted
              playsInline
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 pointer-events-none bg-black/25" />

            {/* Top bar */}
            <div className="relative z-10 flex items-center justify-between gap-3 px-4 pt-[max(0.85rem,env(safe-area-inset-top))] pb-4 bg-gradient-to-b from-black/80 via-black/40 to-transparent">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCurated(null);
                    setPendingStk(null);
                    setError(null);
                  }}
                  aria-label="Back to gallery"
                  className="min-w-[44px] min-h-[44px] rounded-full bg-black/45 hover:bg-black/65 text-white flex items-center justify-center backdrop-blur-md transition-colors"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">{selectedCurated.title}</p>
                  <p className="text-[11px] text-white/75 truncate">
                    {selectedCurated.isFree
                      ? 'Free video theme'
                      : isVerified
                        ? 'Included with Verified'
                        : selectedCuratedUnlocked
                          ? 'Unlocked forever'
                          : `KES ${selectedCurated.priceKes} · One-time unlock`}
                  </p>
                </div>
              </div>

              {!isVerified && (
                <button
                  type="button"
                  onClick={() => setShowVerifiedModal(true)}
                  className="min-h-[38px] px-3 rounded-full bg-sky-500/90 hover:bg-sky-500 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 backdrop-blur-md shrink-0"
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>Verified · KES 50</span>
                </button>
              )}
            </div>

            {/* Sample Bubbles */}
            <div className="relative z-10 flex-1 flex flex-col justify-end px-4 pb-4 space-y-2.5 max-w-xl w-full mx-auto pointer-events-none">
              <div className="flex justify-start">
                <div
                  className={`px-3.5 py-2 rounded-2xl rounded-bl-sm text-sm shadow-md max-w-[78%] ${t.bubbleThem}`}
                >
                  {selectedCurated.subtitle}
                </div>
              </div>
              <div className="flex justify-end">
                <div
                  className={`px-3.5 py-2 rounded-2xl rounded-br-sm text-sm shadow-md max-w-[78%] backdrop-blur-md border border-white/20 ${t.bubbleMe}`}
                  style={
                    accentHex
                      ? { backgroundColor: withAlpha(accentHex, 0.78), color: '#ffffff' }
                      : undefined
                  }
                >
                  {selectedCurated.title} looks sharp here!
                </div>
              </div>
            </div>

            {/* Bottom Controls */}
            <div className="relative z-10 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black/95 via-black/75 to-transparent">
              <div className="max-w-xl mx-auto space-y-3">
                {allowScopeChoice && (
                  <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-white/10 backdrop-blur-md">
                    <button
                      type="button"
                      disabled={phase !== 'idle'}
                      onClick={() => setApplyScope('chat')}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                        applyScope === 'chat'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-white/80 hover:text-white'
                      }`}
                    >
                      {scopeChatLabel} only
                    </button>
                    <button
                      type="button"
                      disabled={phase !== 'idle'}
                      onClick={() => setApplyScope('all')}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                        applyScope === 'all'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-white/80 hover:text-white'
                      }`}
                    >
                      Default (All chats)
                    </button>
                  </div>
                )}

                {error && (
                  <p className="text-xs font-medium text-rose-400 text-center">{error}</p>
                )}

                {selectedCuratedUnlocked ? (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCurated(null);
                        setError(null);
                      }}
                      className="flex-1 min-h-[46px] rounded-2xl bg-white/15 hover:bg-white/25 text-white text-sm font-semibold backdrop-blur-md transition-colors"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={phase !== 'idle'}
                      onClick={() => void applyCuratedTheme(selectedCurated)}
                      className="flex-[1.6] min-h-[46px] rounded-2xl text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 shadow-lg"
                      style={{ backgroundColor: activeAccent }}
                    >
                      {phase === 'applying' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Check className="w-4 h-4" />
                      )}
                      <span>
                        {phase === 'applying'
                          ? 'Applying…'
                          : allowScopeChoice && applyScope === 'all'
                            ? 'Set Default Theme'
                            : 'Apply Theme'}
                      </span>
                    </button>
                  </div>
                ) : pendingStk ? (
                  <div className="p-3.5 rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 space-y-2.5 text-white">
                    {pendingStk.mode === 'STK_PUSH' ? (
                      <>
                        <div className="flex items-center gap-2 text-emerald-400 text-xs font-bold">
                          <Smartphone className="w-4 h-4" />
                          <span>M-Pesa STK Push sent</span>
                        </div>
                        <p className="text-xs text-white/90">
                          {pendingStk.displayText ||
                            `Check ${purchasePhone} and enter your M-Pesa PIN for KES ${selectedCurated.priceKes} (ChezaDM via Paystack).`}
                        </p>
                      </>
                    ) : (
                      pendingStk.authorizationUrl &&
                      isPaystackCheckoutUrl(pendingStk.authorizationUrl) && (
                        <a
                          href={pendingStk.authorizationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => setOpenedCheckoutLink(true)}
                          className="w-full min-h-[42px] rounded-xl bg-sky-500 text-white text-xs font-semibold flex items-center justify-center gap-2"
                        >
                          <span>Pay KES {selectedCurated.priceKes} on Paystack</span>
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={verifyingStk}
                        onClick={() => void handleVerifyThemePayment(false)}
                        className="flex-1 min-h-[42px] rounded-xl text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                        style={{ backgroundColor: activeAccent }}
                      >
                        {verifyingStk ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>{verifyingStk ? 'Checking…' : "I've Paid · Apply"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingStk(null);
                          setOpenedCheckoutLink(false);
                        }}
                        className="min-h-[42px] px-3 rounded-xl bg-white/10 text-xs font-semibold text-white/80"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 space-y-2.5 text-white">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-amber-400" />
                        <span>Unlock "{selectedCurated.title}" forever</span>
                      </span>
                      <span className="text-xs font-extrabold tabular-nums text-emerald-400">
                        KES {selectedCurated.priceKes}
                      </span>
                    </div>

                    {!currentUser || currentUser.isAnonymous ? (
                      <p className="text-xs text-white/80">
                        Save your account in Settings to unlock paid themes, or use Zen Fountain free anytime.
                      </p>
                    ) : (
                      <>
                        <div className="flex gap-2">
                          <input
                            type="tel"
                            inputMode="tel"
                            value={purchasePhone}
                            onChange={(e) => setPurchasePhone(e.target.value)}
                            placeholder="M-Pesa number (07...)"
                            className="flex-1 min-h-[42px] px-3 rounded-xl bg-black/45 border border-white/20 text-xs font-semibold text-white placeholder:text-white/50 outline-none"
                          />
                          <button
                            type="button"
                            disabled={Boolean(purchaseBusy)}
                            onClick={() => void handleUnlockCurated('STK_PUSH')}
                            className="min-h-[42px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-55 shrink-0"
                          >
                            {purchaseBusy === 'STK_PUSH' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Smartphone className="w-3.5 h-3.5" />
                            )}
                            <span>M-Pesa KES {selectedCurated.priceKes}</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={Boolean(purchaseBusy) || walletBalanceKes < selectedCurated.priceKes}
                            onClick={() => void handleUnlockCurated('WALLET')}
                            className="flex-1 min-h-[42px] px-3 rounded-xl text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45"
                            style={{ backgroundColor: activeAccent }}
                          >
                            {purchaseBusy === 'WALLET' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Wallet className="w-3.5 h-3.5" />
                            )}
                            <span className="truncate">
                              Wallet (Bal {walletBalanceKes.toLocaleString()})
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowVerifiedModal(true)}
                            className="flex-1 min-h-[42px] px-3 rounded-xl bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/40 text-sky-200 text-xs font-semibold flex items-center justify-center gap-1.5"
                          >
                            <Crown className="w-3.5 h-3.5" />
                            <span className="truncate">All 8 Free · Verified</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </>
        ) : !previewUrl ? (
          /* CURATED GALLERY + UPLOAD MEDIA SWITCHER */
          <div className="relative flex-1 flex flex-col bg-gradient-to-b from-slate-950 via-black to-slate-950 overflow-hidden">
            {/* Header */}
            <div className="shrink-0 px-4 pt-[max(0.85rem,env(safe-area-inset-top))] pb-3 border-b border-white/10 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Close"
                  className="min-w-[44px] min-h-[44px] rounded-full bg-white/10 hover:bg-white/15 text-white flex items-center justify-center transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
                <span className="text-sm font-bold text-white truncate">{title}</span>
                {!isVerified ? (
                  <button
                    type="button"
                    onClick={() => setShowVerifiedModal(true)}
                    className="min-h-[36px] px-3 rounded-full bg-sky-500/20 border border-sky-400/35 text-sky-300 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    <Crown className="w-3.5 h-3.5" />
                    <span>Verified KES {MONETIZATION_PRICING.VERIFIED_BADGE_KES}</span>
                  </button>
                ) : (
                  <span className="min-h-[36px] px-3 rounded-full bg-sky-500/20 text-sky-300 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>All Free</span>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-white/10 max-w-md mx-auto">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setGalleryTab('curated');
                  }}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    galleryTab === 'curated'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-white/75 hover:text-white'
                  }`}
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>Video Themes ({CURATED_VIDEO_THEMES.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setGalleryTab('upload');
                  }}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    galleryTab === 'upload'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-white/75 hover:text-white'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Custom Upload</span>
                </button>
              </div>
            </div>

            {galleryTab === 'curated' ? (
              <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-4">
                {allowScopeChoice && (
                  <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-white/10 max-w-md mx-auto">
                    <button
                      type="button"
                      onClick={() => setApplyScope('chat')}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                        applyScope === 'chat'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-white/80 hover:text-white'
                      }`}
                    >
                      {scopeChatLabel} only
                    </button>
                    <button
                      type="button"
                      onClick={() => setApplyScope('all')}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                        applyScope === 'all'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-white/80 hover:text-white'
                      }`}
                    >
                      Default (All chats)
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-4xl mx-auto">
                  {CURATED_VIDEO_THEMES.map((item) => {
                    const isUnlocked = Boolean(item.isFree || isVerified || unlockedSet.has(item.id));
                    const isCurrent = activeWallpaper === item.themeValue;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setError(null);
                          setPendingStk(null);
                          setSelectedCurated(item);
                        }}
                        className={`group relative aspect-[9/14] rounded-2xl overflow-hidden border text-left transition-transform active:scale-[0.98] ${
                          isCurrent
                            ? 'border-sky-400 ring-2 ring-sky-400/50'
                            : 'border-white/15 hover:border-white/35'
                        }`}
                      >
                        <video
                          src={item.path}
                          autoPlay
                          loop
                          muted
                          playsInline
                          preload="metadata"
                          className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-black/20" />

                        {/* Corner Price / Ownership Status */}
                        <div className="relative z-10 p-2.5 flex items-center justify-between gap-1">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold backdrop-blur-md ${
                              item.isFree
                                ? 'bg-emerald-500/85 text-white'
                                : isVerified
                                  ? 'bg-sky-500/85 text-white'
                                  : isUnlocked
                                    ? 'bg-white/25 text-white'
                                    : 'bg-black/65 text-amber-300 border border-amber-400/40'
                            }`}
                          >
                            {item.isFree
                              ? 'Free'
                              : isVerified
                                ? 'Verified'
                                : isUnlocked
                                  ? 'Unlocked'
                                  : `KES ${item.priceKes}`}
                          </span>
                          {isCurrent && (
                            <span className="w-5 h-5 rounded-full bg-sky-500 text-white flex items-center justify-center">
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                        </div>

                        {/* Bottom Title */}
                        <div className="absolute inset-x-0 bottom-0 z-10 p-3">
                          <p className="text-xs font-bold text-white truncate">{item.title}</p>
                          <p className="text-[10px] text-white/75 truncate mt-0.5">{item.subtitle}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* Custom Upload Zone */
              <div className="flex-1 flex flex-col items-center justify-center px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  disabled={isReadingMedia}
                  onClick={openFileChooser}
                  className="w-full max-w-sm py-12 px-6 rounded-3xl border border-dashed border-white/25 bg-white/5 hover:bg-white/10 disabled:opacity-75 flex flex-col items-center justify-center gap-3 text-center transition-colors"
                >
                  <div
                    className="w-14 h-14 rounded-2xl flex items-center justify-center text-white shadow-lg"
                    style={{ backgroundColor: activeAccent }}
                  >
                    {isReadingMedia ? (
                      <div className="w-6 h-6 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <Upload className="w-6 h-6" />
                    )}
                  </div>
                  <p className="text-base font-bold text-white">
                    {isReadingMedia ? 'Loading media...' : 'Choose a photo or video'}
                  </p>
                  <p className="text-xs text-white/70">
                    {isReadingMedia
                      ? 'Preparing frameless chat preview'
                      : 'JPG, PNG, WebP, GIF or MP4, WebM, MOV (up to 30s)'}
                  </p>
                </button>
                {error && (
                  <p className="mt-4 text-xs font-medium text-rose-400 text-center max-w-sm">{error}</p>
                )}
              </div>
            )}
          </div>
        ) : (
          /* CUSTOM UPLOAD FULL-BLEED PREVIEW */
          <>
            {mediaKind === 'image' ? (
              <img
                src={previewUrl}
                alt="Chat theme preview"
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : isPlayablePreview ? (
              <video
                ref={previewVideoRef}
                src={previewUrl}
                autoPlay
                loop
                muted
                playsInline
                onError={() => setIsPlayablePreview(false)}
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 w-full h-full flex flex-col items-center justify-center px-6 text-center text-white bg-gradient-to-br from-slate-900 via-black to-slate-900">
                <div className="w-14 h-14 rounded-2xl bg-white/10 flex items-center justify-center mb-3">
                  <Film className="w-7 h-7 text-[var(--cheza-accent,#007BFF)]" />
                </div>
                <p className="text-sm font-semibold max-w-[260px] truncate">
                  {selectedFile?.name || 'Video selected'}
                </p>
                <p className="text-xs text-white/70 font-mono tabular-nums mt-1">
                  {formatFileSize(selectedFile?.size || 0)} · {selectedClipDuration}s
                </p>
              </div>
            )}

            <div className="absolute inset-0 pointer-events-none bg-black/25" />

            <div className="relative z-10 flex items-center justify-between gap-3 px-4 pt-[max(0.85rem,env(safe-area-inset-top))] pb-4 bg-gradient-to-b from-black/75 via-black/35 to-transparent">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    if (previewUrl) URL.revokeObjectURL(previewUrl);
                    setPreviewUrl('');
                    setSelectedFile(null);
                  }}
                  aria-label="Back"
                  className="min-w-[44px] min-h-[44px] rounded-full bg-black/45 hover:bg-black/65 text-white flex items-center justify-center backdrop-blur-md transition-colors"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">Theme Preview</p>
                  <p className="text-[11px] text-white/75 tabular-nums flex items-center gap-1">
                    {mediaKind === 'image' ? (
                      <>
                        <ImageIcon className="w-3 h-3" />
                        <span>Photo backdrop</span>
                      </>
                    ) : (
                      <>
                        <Film className="w-3 h-3" />
                        <span>{selectedClipDuration}s loop</span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={phase !== 'idle' || isReadingMedia}
                onClick={openFileChooser}
                className="min-h-[40px] px-3.5 rounded-full bg-black/45 hover:bg-black/65 text-white text-xs font-semibold backdrop-blur-md disabled:opacity-50 transition-colors"
              >
                {isReadingMedia ? 'Loading...' : 'Change'}
              </button>
            </div>

            <div className="relative z-10 flex-1 flex flex-col justify-end px-4 pb-4 space-y-2.5 max-w-xl w-full mx-auto pointer-events-none">
              <div className="flex justify-start">
                <div
                  className={`px-3.5 py-2 rounded-2xl rounded-bl-sm text-sm shadow-md max-w-[78%] ${t.bubbleThem}`}
                >
                  How does this look?
                </div>
              </div>
              <div className="flex justify-end">
                <div
                  className={`px-3.5 py-2 rounded-2xl rounded-br-sm text-sm shadow-md max-w-[78%] backdrop-blur-md border border-white/20 ${t.bubbleMe}`}
                  style={
                    accentHex
                      ? { backgroundColor: withAlpha(accentHex, 0.78), color: '#ffffff' }
                      : undefined
                  }
                >
                  {mediaKind === 'image' ? 'Crisp custom backdrop' : `Clean ${selectedClipDuration}s loop`}
                </div>
              </div>
            </div>

            <div className="relative z-10 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black/90 via-black/65 to-transparent">
              <div className="max-w-xl mx-auto space-y-3">
                {mediaKind === 'video' && isPlayablePreview && videoDurationSec > 1 && (
                  <div className="space-y-1.5 text-white">
                    <div className="flex items-center justify-between text-[11px] font-medium text-white/85 tabular-nums">
                      <span className="inline-flex items-center gap-1.5">
                        <Scissors className="w-3.5 h-3.5" />
                        <span>
                          {formatClipTimestamp(trimStartSec)} – {formatClipTimestamp(trimEndSec)}
                        </span>
                      </span>
                      <span>{selectedClipDuration}s / {MAX_MOMENT_VIDEO_SECONDS}s</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type="range"
                        aria-label="Trim start"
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
                        className="w-full accent-[var(--cheza-accent,#007BFF)]"
                      />
                      <input
                        type="range"
                        aria-label="Trim end"
                        min={Math.min(videoDurationSec, trimStartSec + 1)}
                        max={Math.min(videoDurationSec, trimStartSec + MAX_MOMENT_VIDEO_SECONDS)}
                        step={0.5}
                        value={trimEndSec}
                        disabled={phase !== 'idle'}
                        onChange={(e) => {
                          const nextEnd = Number(e.target.value);
                          setTrimEndSec(Math.max(trimStartSec + 1, nextEnd));
                        }}
                        className="w-full accent-[var(--cheza-accent,#007BFF)]"
                      />
                    </div>
                  </div>
                )}

                {allowScopeChoice && (
                  <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-white/10 backdrop-blur-md">
                    <button
                      type="button"
                      disabled={phase !== 'idle'}
                      onClick={() => setApplyScope('chat')}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                        applyScope === 'chat'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-white/80 hover:text-white'
                      }`}
                    >
                      {scopeChatLabel} only
                    </button>
                    <button
                      type="button"
                      disabled={phase !== 'idle'}
                      onClick={() => setApplyScope('all')}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                        applyScope === 'all'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-white/80 hover:text-white'
                      }`}
                    >
                      Default (All chats)
                    </button>
                  </div>
                )}

                {(error || notice) && (
                  <p className={`text-xs font-medium text-center ${error ? 'text-rose-400' : 'text-amber-300'}`}>
                    {error || notice}
                  </p>
                )}

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleClose}
                    className="flex-1 min-h-[46px] rounded-2xl bg-white/15 hover:bg-white/25 text-white text-sm font-semibold backdrop-blur-md transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!selectedFile || phase !== 'idle'}
                    onClick={() => void handleApplyUpload()}
                    className="flex-[1.5] min-h-[46px] rounded-2xl text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 shadow-lg transition-opacity"
                    style={{ backgroundColor: activeAccent }}
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Apply Theme</span>
                  </button>
                </div>
              </div>
            </div>

            {phase !== 'idle' && (
              <CircularUploadProgress
                variant="overlay"
                theme={theme}
                percent={progressPct}
                label={
                  phase === 'trimming'
                    ? 'Trimming clip...'
                    : mediaKind === 'image'
                      ? 'Uploading picture...'
                      : 'Uploading video...'
                }
                sublabel={selectedFile?.name}
                onCancel={() => {
                  abortRef.current?.abort();
                  setPhase('idle');
                  setProgressPct(0);
                }}
              />
            )}
          </>
        )}
      </div>

      <MonetizationModal
        isOpen={showVerifiedModal}
        onClose={() => setShowVerifiedModal(false)}
      />
    </>
  );
};
