import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  Film,
  ImagePlus,
  Loader2,
  LockKeyhole,
  Plus,
  Repeat2,
  Scissors,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Moment, MomentAudience, MomentViewer } from '../types';
import { THEMES } from '../constants';
import { getDefaultAvatarUrl } from '../utils/avatar';
import {
  compressImageFile,
  formatFileSize,
  MAX_MEDIA_UPLOAD_BYTES,
  normalizeMediaMime,
} from '../utils/mediaUpload';
import {
  formatClipTimestamp,
  getMomentBgGradient,
  MAX_MOMENT_VIDEO_SECONDS,
  MOMENT_BG_PRESETS,
  probeVideoMetadata,
  renderMomentTextCardPng,
  trimVideoClip,
} from '../utils/videoTrim';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../context/NotificationContext';
import { CircularUploadProgress } from './CircularUploadProgress';

const MOMENT_REACTIONS = ['❤️', '😂', '😮', '🙌', '🔥'];
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const STATIC_MOMENT_DURATION_MS = 6500;

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function StatusAvatarRing({
  segments,
  size = 58,
  avatarUrl,
  isDark,
}: {
  segments: Array<{ viewed: boolean }>;
  size?: number;
  avatarUrl: string;
  isDark?: boolean;
}) {
  const radius = size / 2 - 2.5;
  const circumference = 2 * Math.PI * radius;
  const count = Math.max(1, segments.length);
  const gap = count > 1 ? 4.5 : 0;
  const segLen = Math.max(4, (circumference - count * gap) / count);
  const reactId = useId();
  const gradId = `moment-ring-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <span className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="absolute inset-0 -rotate-90 pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#10B981" />
            <stop offset="55%" stopColor="#0EA5E9" />
            <stop offset="100%" stopColor="#6366F1" />
          </linearGradient>
        </defs>
        {segments.map((seg, idx) => {
          const offset = -(idx * (segLen + gap));
          return (
            <circle
              key={idx}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={
                seg.viewed
                  ? isDark
                    ? 'rgba(148, 163, 184, 0.35)'
                    : 'rgba(100, 116, 139, 0.35)'
                  : `url(#${gradId})`
              }
              strokeWidth={seg.viewed ? 2 : 2.8}
              strokeLinecap="round"
              strokeDasharray={`${segLen} ${circumference - segLen}`}
              strokeDashoffset={offset}
            />
          );
        })}
      </svg>
      <img
        src={avatarUrl}
        alt=""
        referrerPolicy="no-referrer"
        className="w-[48px] h-[48px] rounded-full object-cover"
      />
    </span>
  );
}

export const MomentsBar: React.FC = () => {
  const {
    currentUser,
    authToken,
    recentRooms,
    theme,
    quickReplyToRoom,
    refreshRooms,
  } = useApp();
  const { notify } = useNotifications();
  const t = THEMES[theme];

  const [moments, setMoments] = useState<Moment[]>([]);
  const [momentsOwnerId, setMomentsOwnerId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Composer state
  const [showComposer, setShowComposer] = useState(false);
  const [closeFriendIds, setCloseFriendIds] = useState<string[]>([]);
  const [draftText, setDraftText] = useState('');
  const [draftBgColor, setDraftBgColor] = useState<string>(MOMENT_BG_PRESETS[0].id);
  const [draftAudience, setDraftAudience] = useState<MomentAudience>('FRIENDS');
  const [draftMediaFile, setDraftMediaFile] = useState<File | null>(null);
  const [draftMediaKind, setDraftMediaKind] = useState<'image' | 'video' | null>(null);
  const [draftMediaPreviewUrl, setDraftMediaPreviewUrl] = useState('');
  const [draftVideoPlayable, setDraftVideoPlayable] = useState(true);
  const [videoDurationSec, setVideoDurationSec] = useState(0);
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(0);
  const [autoTrimNotice, setAutoTrimNotice] = useState('');
  const [trimProgressPct, setTrimProgressPct] = useState<number | null>(null);
  const [uploadProgressPct, setUploadProgressPct] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Viewer state
  const [activeUserId, setActiveUserId] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [viewerMediaUrl, setViewerMediaUrl] = useState('');
  const [isLoadingViewerMedia, setIsLoadingViewerMedia] = useState(false);
  const [progressFraction, setProgressFraction] = useState(0);
  const [isViewerPaused, setIsViewerPaused] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [isSavingMoment, setIsSavingMoment] = useState(false);
  const [justSavedMomentId, setJustSavedMomentId] = useState<string | null>(null);

  // Viewers list sheet (owner)
  const [showViewersSheet, setShowViewersSheet] = useState(false);
  const [viewersList, setViewersList] = useState<MomentViewer[]>([]);
  const [isLoadingViewers, setIsLoadingViewers] = useState(false);

  // Repost sheet
  const [repostTarget, setRepostTarget] = useState<Moment | null>(null);
  const [repostAudience, setRepostAudience] = useState<MomentAudience>('FRIENDS');
  const [repostNote, setRepostNote] = useState('');
  const [isReposting, setIsReposting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerVideoRef = useRef<HTMLVideoElement | null>(null);
  const viewerVideoRef = useRef<HTMLVideoElement | null>(null);
  const trimAbortRef = useRef<AbortController | null>(null);
  const activeAccountIdRef = useRef<string | null>(currentUser?.id || null);
  const viewedReportedIdsRef = useRef<Set<string>>(new Set());

  const headers = useCallback(
    (json = false) => {
      const next: Record<string, string> = { 'X-Requested-With': 'ChezaDM' };
      if (json) next['Content-Type'] = 'application/json';
      if (authToken) next.Authorization = `Bearer ${authToken}`;
      return next;
    },
    [authToken]
  );

  useEffect(() => {
    const accountId = currentUser?.id || null;
    activeAccountIdRef.current = accountId;
    viewedReportedIdsRef.current.clear();
    setMomentsOwnerId(accountId);
    setMoments([]);
    setCloseFriendIds([]);
    setShowComposer(false);
    setActiveUserId(null);
    setShowViewersSheet(false);
    setRepostTarget(null);
    setReplyText('');
  }, [currentUser?.id]);

  // Clean up composer preview object URL on change
  useEffect(() => {
    return () => {
      if (draftMediaPreviewUrl) {
        URL.revokeObjectURL(draftMediaPreviewUrl);
      }
    };
  }, [draftMediaPreviewUrl]);

  const refreshMoments = useCallback(async () => {
    if (!currentUser || currentUser.isAnonymous) {
      setMoments([]);
      setMomentsOwnerId(null);
      setIsLoading(false);
      return;
    }
    const requestedAccountId = currentUser.id;
    setIsLoading(true);
    try {
      const response = await fetch('/api/moments', {
        credentials: 'include',
        headers: headers(),
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not load status updates.');
      if (activeAccountIdRef.current !== requestedAccountId) return;
      setMoments(Array.isArray(data.moments) ? data.moments : []);
      setMomentsOwnerId(requestedAccountId);
    } finally {
      setIsLoading(false);
    }
  }, [currentUser?.id, currentUser?.isAnonymous, headers]);

  const loadCloseFriends = useCallback(async () => {
    const requestedAccountId = currentUser?.id;
    const response = await fetch('/api/close-friends', {
      credentials: 'include',
      headers: headers(),
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Could not load Close Friends.');
    if (activeAccountIdRef.current !== requestedAccountId) return;
    setCloseFriendIds(Array.isArray(data.friendIds) ? data.friendIds : []);
  }, [currentUser?.id, headers]);

  useEffect(() => {
    if (!currentUser || currentUser.isAnonymous) return;
    let active = true;
    const refresh = () =>
      refreshMoments().catch((error) => {
        if (active) {
          notify({
            kind: 'error',
            title: 'Could not refresh statuses',
            body: error instanceof Error ? error.message : 'Try again in a moment.',
            skipInbox: true,
          });
        }
      });
    refresh();
    loadCloseFriends().catch(() => {});
    const refreshCloseFriends = () => {
      loadCloseFriends().catch(() => {});
    };
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    window.addEventListener('chezadm:moments-updated', refresh);
    window.addEventListener('chezadm:close-friends-updated', refreshCloseFriends);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('chezadm:moments-updated', refresh);
      window.removeEventListener('chezadm:close-friends-updated', refreshCloseFriends);
    };
  }, [currentUser?.id, currentUser?.isAnonymous, loadCloseFriends, notify, refreshMoments]);

  const visibleMoments = momentsOwnerId === currentUser?.id ? moments : [];

  const momentGroups = useMemo(() => {
    const groups = new Map<string, Moment[]>();
    for (const moment of visibleMoments) {
      const list = groups.get(moment.userId) || [];
      list.push(moment);
      groups.set(moment.userId, list);
    }
    for (const group of groups.values()) {
      group.sort((a, b) => a.createdAt - b.createdAt);
    }
    return groups;
  }, [visibleMoments]);

  // Order friends with unviewed updates FIRST, then fully-viewed updates
  const orderedFriendGroups = useMemo(() => {
    const entries = Array.from(momentGroups.entries()).filter(
      ([userId]) => userId !== currentUser?.id
    );
    return entries
      .map(([userId, group]) => {
        const unviewedCount = group.filter((m) => !m.viewedByMe).length;
        const latestAt = group[group.length - 1]?.createdAt || 0;
        return { userId, group, unviewedCount, hasUnviewed: unviewedCount > 0, latestAt };
      })
      .sort((a, b) => {
        if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
        return b.latestAt - a.latestAt;
      });
  }, [currentUser?.id, momentGroups]);

  const activeGroup = activeUserId ? momentGroups.get(activeUserId) || [] : [];
  const activeMoment = activeGroup[activeIndex];
  const activeIsMine = Boolean(activeMoment && activeMoment.userId === currentUser?.id);
  const activeIsVideo = Boolean(activeMoment?.mediaType?.startsWith('video/'));

  // Record view whenever user opens a friend's status
  useEffect(() => {
    if (!activeMoment || !currentUser || activeMoment.userId === currentUser.id) return;
    if (viewedReportedIdsRef.current.has(activeMoment.id)) return;
    viewedReportedIdsRef.current.add(activeMoment.id);

    setMoments((prev) =>
      prev.map((m) => (m.id === activeMoment.id ? { ...m, viewedByMe: true } : m))
    );

    fetch(`/api/moments/${encodeURIComponent(activeMoment.id)}/view`, {
      method: 'POST',
      credentials: 'include',
      headers: headers(true),
    }).catch(() => {});
  }, [activeMoment?.id, activeMoment?.userId, currentUser, headers]);

  // Fetch viewers list when owner opens Viewers sheet
  useEffect(() => {
    if (!showViewersSheet || !activeMoment || !activeIsMine) return;
    let active = true;
    setIsLoadingViewers(true);
    fetch(`/api/moments/${encodeURIComponent(activeMoment.id)}/views`, {
      credentials: 'include',
      headers: headers(),
      cache: 'no-store',
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not load viewers.');
        if (active) setViewersList(Array.isArray(data.viewers) ? data.viewers : []);
      })
      .catch(() => {
        if (active) setViewersList([]);
      })
      .finally(() => {
        if (active) setIsLoadingViewers(false);
      });
    return () => {
      active = false;
    };
  }, [activeIsMine, activeMoment?.id, headers, showViewersSheet]);

  // Load media blob for active viewer
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setViewerMediaUrl('');
    setProgressFraction(0);
    if (!activeMoment?.mediaUrl) {
      setIsLoadingViewerMedia(false);
      return;
    }

    setIsLoadingViewerMedia(true);
    const fetchMedia = async () => {
      try {
        const response = await fetch(activeMoment.mediaUrl!, {
          credentials: 'include',
          headers: headers(),
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('This status media is no longer available.');
        objectUrl = URL.createObjectURL(await response.blob());
        if (active) setViewerMediaUrl(objectUrl);
      } catch (error) {
        if (active) {
          notify({
            kind: 'error',
            title: 'Could not load status media',
            body: error instanceof Error ? error.message : 'Try again later.',
            skipInbox: true,
          });
        }
      } finally {
        if (active) setIsLoadingViewerMedia(false);
      }
    };
    fetchMedia();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activeMoment?.id, activeMoment?.mediaUrl, headers, notify]);

  const advanceToNextMoment = useCallback(() => {
    if (!activeUserId) return;
    if (activeIndex + 1 < activeGroup.length) {
      setActiveIndex((idx) => idx + 1);
      return;
    }
    if (activeUserId !== currentUser?.id) {
      const friendIdx = orderedFriendGroups.findIndex((g) => g.userId === activeUserId);
      if (friendIdx >= 0 && friendIdx + 1 < orderedFriendGroups.length) {
        const nextGroup = orderedFriendGroups[friendIdx + 1];
        const firstUnviewedIdx = nextGroup.group.findIndex((m) => !m.viewedByMe);
        setActiveUserId(nextGroup.userId);
        setActiveIndex(firstUnviewedIdx >= 0 ? firstUnviewedIdx : 0);
        setShowViewersSheet(false);
        return;
      }
    }
    setActiveUserId(null);
    setShowViewersSheet(false);
  }, [activeGroup.length, activeIndex, activeUserId, currentUser?.id, orderedFriendGroups]);

  // Auto-advance timer for photo & text Moments (paused while typing, sheet open, or loading)
  useEffect(() => {
    if (
      !activeMoment ||
      activeIsVideo ||
      isLoadingViewerMedia ||
      isViewerPaused ||
      showViewersSheet ||
      Boolean(repostTarget) ||
      Boolean(replyText.trim())
    ) {
      return;
    }
    const start = Date.now();
    const initialFraction = progressFraction;
    const remainingMs = Math.max(250, STATIC_MOMENT_DURATION_MS * (1 - initialFraction));
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - start;
      const nextFraction = Math.min(1, initialFraction + elapsed / STATIC_MOMENT_DURATION_MS);
      setProgressFraction(nextFraction);
      if (elapsed >= remainingMs) {
        window.clearInterval(timer);
        advanceToNextMoment();
      }
    }, 60);
    return () => window.clearInterval(timer);
  }, [
    activeIsVideo,
    activeMoment?.id,
    advanceToNextMoment,
    isLoadingViewerMedia,
    isViewerPaused,
    replyText,
    repostTarget,
    showViewersSheet,
  ]);

  // Pause/play video when sheets open/close
  useEffect(() => {
    const videoEl = viewerVideoRef.current;
    if (!videoEl || !activeIsVideo) return;
    if (isViewerPaused || showViewersSheet || Boolean(repostTarget)) {
      videoEl.pause();
    } else {
      void videoEl.play().catch(() => {});
    }
  }, [activeIsVideo, isViewerPaused, repostTarget, showViewersSheet]);

  // Expire timer while viewer is open
  useEffect(() => {
    if (!activeMoment) return;
    const timer = window.setTimeout(
      () => {
        setMoments((prev) => prev.filter((moment) => moment.id !== activeMoment.id));
        setActiveUserId(null);
      },
      Math.max(0, activeMoment.expiresAt - Date.now())
    );
    return () => window.clearTimeout(timer);
  }, [activeMoment?.id, activeMoment?.expiresAt]);

  const resetComposer = () => {
    if (trimAbortRef.current) {
      trimAbortRef.current.abort();
      trimAbortRef.current = null;
    }
    setDraftText('');
    setDraftBgColor(MOMENT_BG_PRESETS[0].id);
    setDraftMediaFile(null);
    setDraftMediaKind(null);
    setDraftMediaPreviewUrl('');
    setDraftVideoPlayable(true);
    setVideoDurationSec(0);
    setTrimStartSec(0);
    setTrimEndSec(0);
    setAutoTrimNotice('');
    setTrimProgressPct(null);
    setUploadProgressPct(null);
    setDraftAudience('FRIENDS');
    setShowComposer(false);
  };

  const handleMediaSelect = async (file?: File) => {
    if (!file) return;
    const mime = normalizeMediaMime(file.type || '', file.name);
    if (ALLOWED_IMAGE_MIMES.has(mime)) {
      try {
        const compressed = await compressImageFile(file);
        if (compressed.size > MAX_MEDIA_UPLOAD_BYTES) {
          throw new Error('Status photos must be 10 MB or smaller.');
        }
        setDraftMediaFile(compressed);
        setDraftMediaKind('image');
        setDraftVideoPlayable(true);
        setDraftMediaPreviewUrl(URL.createObjectURL(compressed));
        setVideoDurationSec(0);
        setTrimStartSec(0);
        setTrimEndSec(0);
        setAutoTrimNotice('');
      } catch (error) {
        notify({
          kind: 'error',
          title: 'Could not add photo',
          body: error instanceof Error ? error.message : 'Choose another photo.',
          skipInbox: true,
        });
      }
      return;
    }

    if (ALLOWED_VIDEO_MIMES.has(mime)) {
      try {
        const meta = await probeVideoMetadata(file);
        const duration =
          meta.durationSec > 0
            ? meta.durationSec
            : file.size <= MAX_MEDIA_UPLOAD_BYTES
              ? 15
              : MAX_MOMENT_VIDEO_SECONDS;
        const defaultEnd = Math.min(duration, MAX_MOMENT_VIDEO_SECONDS);
        setDraftMediaFile(file);
        setDraftMediaKind('video');
        setDraftVideoPlayable(meta.playableInBrowser);
        setDraftMediaPreviewUrl(URL.createObjectURL(file));
        setVideoDurationSec(duration);
        setTrimStartSec(0);
        setTrimEndSec(defaultEnd);

        if (!meta.playableInBrowser && (duration > MAX_MOMENT_VIDEO_SECONDS || file.size > MAX_MEDIA_UPLOAD_BYTES)) {
          setAutoTrimNotice(
            `This MP4 codec cannot be trimmed in your browser. Choose a clip ${MAX_MOMENT_VIDEO_SECONDS}s or shorter under 10 MB, or convert to H.264 MP4.`
          );
        } else if (duration > MAX_MOMENT_VIDEO_SECONDS) {
          setAutoTrimNotice(
            `Video is ${Math.ceil(duration)}s — automatically trimmed to ${MAX_MOMENT_VIDEO_SECONDS}s (adjust below).`
          );
        } else if (file.size > MAX_MEDIA_UPLOAD_BYTES) {
          setAutoTrimNotice(
            `Video is ${formatFileSize(file.size)} — it will be trimmed & compressed below 10 MB when posted.`
          );
        } else if (!meta.playableInBrowser) {
          setAutoTrimNotice('Preview codec is unsupported in this browser, but the MP4 file is ready to upload.');
        } else {
          setAutoTrimNotice('');
        }
      } catch (error) {
        notify({
          kind: 'error',
          title: 'Could not load video',
          body: error instanceof Error ? error.message : 'Choose an MP4, WebM, or MOV video.',
          skipInbox: true,
        });
      }
      return;
    }

    notify({
      kind: 'error',
      title: 'Unsupported media',
      body: 'Choose a JPEG, PNG, WebP, GIF photo or MP4, WebM, MOV short video.',
      skipInbox: true,
    });
  };

  // Loop preview video inside selected trim window
  useEffect(() => {
    const videoEl = composerVideoRef.current;
    if (!videoEl || draftMediaKind !== 'video' || !draftMediaPreviewUrl) return;
    const onTimeUpdate = () => {
      if (videoEl.currentTime < trimStartSec - 0.1 || videoEl.currentTime >= trimEndSec) {
        videoEl.currentTime = trimStartSec;
      }
    };
    videoEl.addEventListener('timeupdate', onTimeUpdate);
    return () => videoEl.removeEventListener('timeupdate', onTimeUpdate);
  }, [draftMediaKind, draftMediaPreviewUrl, trimEndSec, trimStartSec]);

  const needsVideoTrim = useMemo(() => {
    if (draftMediaKind !== 'video' || !draftMediaFile || !draftVideoPlayable) return false;
    const editedWindow =
      trimStartSec > 0.25 || trimEndSec < Math.max(0, videoDurationSec - 0.25);
    return (
      videoDurationSec > MAX_MOMENT_VIDEO_SECONDS ||
      draftMediaFile.size > MAX_MEDIA_UPLOAD_BYTES ||
      editedWindow
    );
  }, [draftMediaFile, draftMediaKind, draftVideoPlayable, trimEndSec, trimStartSec, videoDurationSec]);

  const unsupportedVideoNeedsTrim = Boolean(
    draftMediaKind === 'video' &&
      draftMediaFile &&
      !draftVideoPlayable &&
      (videoDurationSec > MAX_MOMENT_VIDEO_SECONDS || draftMediaFile.size > MAX_MEDIA_UPLOAD_BYTES)
  );

  const publishMoment = async () => {
    if (isSubmitting || (!draftText.trim() && !draftMediaFile)) return;
    if (unsupportedVideoNeedsTrim) {
      notify({
        kind: 'error',
        title: 'Video cannot be trimmed',
        body: `Choose a clip ${MAX_MOMENT_VIDEO_SECONDS}s or shorter under 10 MB, or convert it to a browser-playable H.264 MP4.`,
        skipInbox: true,
      });
      return;
    }
    const requestedAccountId = currentUser?.id;
    setIsSubmitting(true);
    try {
      let mediaToUpload = draftMediaFile;
      let durationSec =
        draftMediaKind === 'video' ? Math.max(1, Math.round(trimEndSec - trimStartSec)) : undefined;

      if (draftMediaKind === 'video' && draftMediaFile && needsVideoTrim) {
        const controller = new AbortController();
        trimAbortRef.current = controller;
        setTrimProgressPct(2);
        const trimmed = await trimVideoClip({
          file: draftMediaFile,
          startSec: trimStartSec,
          endSec: trimEndSec,
          onProgress: (pct) => setTrimProgressPct(pct),
          signal: controller.signal,
        });
        trimAbortRef.current = null;
        if (trimmed.file.size > MAX_MEDIA_UPLOAD_BYTES) {
          throw new Error('Trimmed clip is still over 10 MB. Shorten the clip duration a little.');
        }
        mediaToUpload = trimmed.file;
        durationSec = trimmed.durationSec;
        setTrimProgressPct(null);
      } else if (mediaToUpload && mediaToUpload.size > MAX_MEDIA_UPLOAD_BYTES) {
        throw new Error('Media must be 10 MB or smaller.');
      }

      let createdMoment: Moment | null = null;
      if (mediaToUpload) {
        const uploadController = new AbortController();
        trimAbortRef.current = uploadController;
        setUploadProgressPct(4);
        const metaPayload = JSON.stringify({
          text: draftText.trim(),
          audience: draftAudience,
          bgColor: draftBgColor,
          durationSec,
        });
        const fileToSend = mediaToUpload;
        const data = await new Promise<any>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', '/api/moments/upload');
          xhr.withCredentials = true;
          xhr.setRequestHeader('Content-Type', 'application/octet-stream');
          xhr.setRequestHeader('X-Requested-With', 'ChezaDM');
          xhr.setRequestHeader(
            'X-File-Mime',
            normalizeMediaMime(fileToSend.type || 'application/octet-stream', fileToSend.name)
          );
          xhr.setRequestHeader('X-File-Name', encodeURIComponent(fileToSend.name || 'status-media'));
          xhr.setRequestHeader('X-Moment-Meta', encodeURIComponent(metaPayload));
          if (authToken) {
            xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
          }

          const onAbort = () => {
            xhr.abort();
            reject(new DOMException('Upload cancelled', 'AbortError'));
          };
          uploadController.signal.addEventListener('abort', onAbort, { once: true });

          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable && ev.total > 0) {
              setUploadProgressPct(Math.min(99, Math.max(6, Math.round((ev.loaded / ev.total) * 100))));
            }
          };

          xhr.onload = () => {
            uploadController.signal.removeEventListener('abort', onAbort);
            try {
              const parsed = JSON.parse(xhr.responseText || '{}');
              if (xhr.status >= 200 && xhr.status < 300 && parsed.moment) {
                setUploadProgressPct(100);
                resolve(parsed);
              } else {
                reject(new Error(parsed?.error || 'Could not publish status update.'));
              }
            } catch {
              reject(new Error('Invalid upload response.'));
            }
          };

          xhr.onerror = () => {
            uploadController.signal.removeEventListener('abort', onAbort);
            reject(new Error('Network error while uploading status media.'));
          };

          xhr.send(fileToSend);
        });
        trimAbortRef.current = null;
        createdMoment = data.moment as Moment;
      } else {
        const response = await fetch('/api/moments', {
          method: 'POST',
          credentials: 'include',
          headers: headers(true),
          body: JSON.stringify({
            text: draftText.trim(),
            bgColor: draftBgColor,
            audience: draftAudience,
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Could not publish status update.');
        createdMoment = data.moment as Moment;
      }

      if (activeAccountIdRef.current !== requestedAccountId) return;
      if (createdMoment) {
        setMoments((prev) => [createdMoment!, ...prev]);
      }
      resetComposer();
      notify({
        kind: 'success',
        title: 'Status posted',
        body: 'Visible to your selected audience for 24 hours.',
        skipInbox: true,
      });
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') {
        notify({
          kind: 'error',
          title: 'Could not post status',
          body: error instanceof Error ? error.message : 'Try again.',
          skipInbox: true,
        });
      }
    } finally {
      trimAbortRef.current = null;
      setTrimProgressPct(null);
      setUploadProgressPct(null);
      setIsSubmitting(false);
    }
  };

  const reactToMoment = async (moment: Moment, emoji: string) => {
    // Optimistic update for responsive feedback
    setMoments((prev) =>
      prev.map((m) => {
        if (m.id !== moment.id) return m;
        const nextCounts = { ...m.reactions };
        if (m.myReaction === emoji) {
          nextCounts[emoji] = Math.max(0, (nextCounts[emoji] || 1) - 1);
          if (nextCounts[emoji] === 0) delete nextCounts[emoji];
          return { ...m, reactions: nextCounts, myReaction: undefined };
        }
        if (m.myReaction && nextCounts[m.myReaction]) {
          nextCounts[m.myReaction] = Math.max(0, nextCounts[m.myReaction] - 1);
          if (nextCounts[m.myReaction] === 0) delete nextCounts[m.myReaction];
        }
        nextCounts[emoji] = (nextCounts[emoji] || 0) + 1;
        return { ...m, reactions: nextCounts, myReaction: emoji };
      })
    );
    try {
      const response = await fetch(`/api/moments/${encodeURIComponent(moment.id)}/reactions`, {
        method: 'POST',
        credentials: 'include',
        headers: headers(true),
        body: JSON.stringify({ emoji }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not react.');
      await refreshMoments();
    } catch (error) {
      await refreshMoments().catch(() => {});
      notify({
        kind: 'error',
        title: 'Could not react',
        body: error instanceof Error ? error.message : 'Try again.',
        skipInbox: true,
      });
    }
  };

  const deleteActiveMoment = async () => {
    if (!activeMoment || !activeIsMine) return;
    const requestedAccountId = currentUser?.id;
    try {
      const response = await fetch(`/api/moments/${encodeURIComponent(activeMoment.id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: headers(),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not delete status.');
      if (activeAccountIdRef.current !== requestedAccountId) return;
      setMoments((prev) => prev.filter((moment) => moment.id !== activeMoment.id));
      const remaining = activeGroup.filter((moment) => moment.id !== activeMoment.id);
      if (remaining.length === 0) setActiveUserId(null);
      else setActiveIndex(Math.min(activeIndex, remaining.length - 1));
      setShowViewersSheet(false);
      notify({ kind: 'success', title: 'Status deleted', body: 'Removed from your updates.', skipInbox: true });
    } catch (error) {
      notify({
        kind: 'error',
        title: 'Could not delete status',
        body: error instanceof Error ? error.message : 'Try again.',
        skipInbox: true,
      });
    }
  };

  const replyToMoment = async () => {
    if (!activeMoment || activeIsMine || !replyText.trim() || isSendingReply) return;
    setIsSendingReply(true);
    try {
      let roomId = recentRooms.find(
        (room) => room.isDirect && room.directParticipant?.id === activeMoment.userId
      )?.id;
      if (!roomId) {
        const response = await fetch(`/api/friends/${encodeURIComponent(activeMoment.userId)}/chat`, {
          method: 'POST',
          credentials: 'include',
          headers: headers(true),
          body: JSON.stringify({}),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.room?.id) {
          throw new Error(data.error || 'Could not open a direct chat.');
        }
        roomId = data.room.id;
      }
      const snippet = activeMoment.text
        ? `Replied to status ("${activeMoment.text.slice(0, 48)}${activeMoment.text.length > 48 ? '…' : ''}"): ${replyText.trim()}`
        : `Replied to your status: ${replyText.trim()}`;
      await quickReplyToRoom(roomId, snippet);
      await refreshRooms();
      setReplyText('');
      notify({
        kind: 'success',
        title: 'Reply sent',
        body: `Sent privately to ${activeMoment.userName}.`,
        skipInbox: true,
      });
    } catch (error) {
      notify({
        kind: 'error',
        title: 'Could not send reply',
        body: error instanceof Error ? error.message : 'Try again.',
        skipInbox: true,
      });
    } finally {
      setIsSendingReply(false);
    }
  };

  const saveActiveMoment = async () => {
    if (!activeMoment || isSavingMoment) return;
    setIsSavingMoment(true);
    try {
      let blob: Blob;
      let filename: string;
      if (activeMoment.mediaUrl) {
        const response = await fetch(activeMoment.mediaUrl, {
          credentials: 'include',
          headers: headers(),
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('Could not download status media.');
        blob = await response.blob();
        const mime = normalizeMediaMime(activeMoment.mediaType || blob.type || '');
        const ext =
          mime === 'video/mp4'
            ? '.mp4'
            : mime === 'video/webm'
              ? '.webm'
              : mime === 'video/quicktime'
                ? '.mov'
                : mime === 'image/png'
                  ? '.png'
                  : mime === 'image/webp'
                    ? '.webp'
                    : mime === 'image/gif'
                      ? '.gif'
                      : '.jpg';
        const cleanAuthor = (activeMoment.username || activeMoment.userName || 'status')
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, '');
        filename = `chezadm-${cleanAuthor}-${activeMoment.id.slice(0, 6)}${ext}`;
      } else {
        blob = await renderMomentTextCardPng({
          text: activeMoment.text,
          bgColor: activeMoment.bgColor,
          userName: activeMoment.userName,
          username: activeMoment.username,
        });
        const cleanAuthor = (activeMoment.username || activeMoment.userName || 'status')
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, '');
        filename = `chezadm-${cleanAuthor}-${activeMoment.id.slice(0, 6)}.png`;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);

      setJustSavedMomentId(activeMoment.id);
      window.setTimeout(() => setJustSavedMomentId((id) => (id === activeMoment.id ? null : id)), 2200);
      notify({ kind: 'success', title: 'Saved', body: 'Status saved to your device.', skipInbox: true });
    } catch (error) {
      notify({
        kind: 'error',
        title: 'Could not save',
        body: error instanceof Error ? error.message : 'Try again.',
        skipInbox: true,
      });
    } finally {
      setIsSavingMoment(false);
    }
  };

  const submitRepost = async () => {
    if (!repostTarget || isReposting) return;
    setIsReposting(true);
    try {
      const response = await fetch(`/api/moments/${encodeURIComponent(repostTarget.id)}/repost`, {
        method: 'POST',
        credentials: 'include',
        headers: headers(true),
        body: JSON.stringify({
          audience: repostAudience,
          note: repostNote.trim() || undefined,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not repost status.');
      setMoments((prev) => [data.moment as Moment, ...prev]);
      setRepostTarget(null);
      setRepostNote('');
      notify({
        kind: 'success',
        title: 'Reposted',
        body: `Shared ${repostTarget.userName}'s update to your status.`,
        skipInbox: true,
      });
    } catch (error) {
      notify({
        kind: 'error',
        title: 'Could not repost',
        body: error instanceof Error ? error.message : 'Try again.',
        skipInbox: true,
      });
    } finally {
      setIsReposting(false);
    }
  };

  const openMomentGroup = (userId: string) => {
    const group = momentGroups.get(userId) || [];
    const firstUnviewedIdx =
      userId === currentUser?.id ? 0 : group.findIndex((m) => !m.viewedByMe);
    setActiveUserId(userId);
    setActiveIndex(firstUnviewedIdx >= 0 ? firstUnviewedIdx : 0);
    setProgressFraction(0);
    setShowViewersSheet(false);
    setRepostTarget(null);
    setReplyText('');
  };

  const ownMoments = momentGroups.get(currentUser?.id || '') || [];
  const ownMomentCount = ownMoments.length;
  const isRegistered = Boolean(currentUser && !currentUser.isAnonymous);

  if (!isRegistered) return null;

  const activeClipLength = Math.max(0, trimEndSec - trimStartSec);
  const [textBg1, textBg2, textBg3] = getMomentBgGradient(draftBgColor);

  return (
    <>
      <section className={`border-b ${t.border} py-2.5`} aria-label="Status updates">
        <div className="px-4 flex items-start gap-3.5 overflow-x-auto no-scrollbar">
          {/* Own Status Circle */}
          <div className="relative w-[68px] shrink-0 flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={() => (ownMomentCount ? openMomentGroup(currentUser.id) : setShowComposer(true))}
              aria-label={ownMomentCount ? 'View your status updates' : 'Post a status update'}
              className="w-full flex flex-col items-center gap-1 active:scale-95 transition-transform"
            >
              {ownMomentCount > 0 ? (
                <StatusAvatarRing
                  segments={ownMoments.map(() => ({ viewed: false }))}
                  isDark={t.isDark}
                  avatarUrl={
                    currentUser?.avatarUrl ||
                    getDefaultAvatarUrl(currentUser?.username || currentUser?.id || '')
                  }
                />
              ) : (
                <span className="relative w-[58px] h-[58px] rounded-full p-[3px] border-2 border-dashed border-[var(--cheza-accent,#007BFF)] flex items-center justify-center">
                  <img
                    src={
                      currentUser?.avatarUrl ||
                      getDefaultAvatarUrl(currentUser?.username || currentUser?.id || '')
                    }
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-[48px] h-[48px] rounded-full object-cover"
                  />
                  <span className="absolute -right-0.5 -bottom-0.5 w-6 h-6 rounded-full bg-[var(--cheza-accent,#007BFF)] border-2 border-white dark:border-slate-900 text-white flex items-center justify-center">
                    <Plus className="w-3.5 h-3.5" />
                  </span>
                </span>
              )}
              <span className={`text-[10px] font-semibold truncate w-full text-center ${t.text}`}>
                {ownMomentCount ? 'My Status' : 'Add Status'}
              </span>
            </button>
            {ownMomentCount > 0 && (
              <button
                type="button"
                onClick={() => setShowComposer(true)}
                aria-label="Add another status update"
                className="absolute top-[34px] right-0.5 w-6 h-6 rounded-full bg-[var(--cheza-accent,#007BFF)] border-2 border-white dark:border-slate-900 text-white flex items-center justify-center shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Friends' Status Circles (Unviewed first with vivid ring, Viewed after with muted ring) */}
          {orderedFriendGroups.map(({ userId, group, unviewedCount, hasUnviewed }) => {
            const latest = group[group.length - 1];
            const avatar =
              latest.avatarUrl || getDefaultAvatarUrl(latest.username || latest.userId);
            return (
              <button
                key={userId}
                type="button"
                onClick={() => openMomentGroup(userId)}
                aria-label={
                  hasUnviewed
                    ? `View ${latest.userName} (${unviewedCount} new)`
                    : `View ${latest.userName} (viewed)`
                }
                className="relative w-[68px] shrink-0 flex flex-col items-center gap-1 active:scale-95 transition-transform"
              >
                <span className="relative">
                  <StatusAvatarRing
                    segments={group.map((m) => ({ viewed: Boolean(m.viewedByMe) }))}
                    isDark={t.isDark}
                    avatarUrl={avatar}
                  />
                  {hasUnviewed && (
                    <span
                      className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500 text-white text-[10px] font-bold flex items-center justify-center border-2 border-white dark:border-slate-900 tabular-nums"
                      aria-hidden="true"
                    >
                      {unviewedCount}
                    </span>
                  )}
                </span>
                <span
                  className={`text-[10px] truncate w-full text-center ${
                    hasUnviewed ? `font-bold ${t.text}` : `font-normal ${t.muted} opacity-80`
                  }`}
                >
                  {latest.userName}
                </span>
              </button>
            );
          })}

          {isLoading && <Loader2 className={`w-5 h-5 mt-4 animate-spin ${t.muted}`} />}
        </div>
      </section>

      {/* Post Status Composer */}
      {showComposer && (
        <div
          className="fixed inset-0 z-[260] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          onClick={resetComposer}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Post a status update"
            onClick={(event) => event.stopPropagation()}
            className={`w-full sm:max-w-md max-h-[92dvh] overflow-y-auto ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} p-4 space-y-3 shadow-2xl`}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className={`text-sm font-bold ${t.text}`}>New Status Update</h3>
                <p className={`text-[11px] ${t.muted}`}>Photo, short video (up to 30s), or text.</p>
              </div>
              <button
                type="button"
                onClick={resetComposer}
                aria-label="Close"
                className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center ${t.muted}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!draftMediaPreviewUrl && (
              <div
                className="rounded-2xl p-4 min-h-[116px] flex items-center justify-center transition-colors"
                style={{
                  background: `linear-gradient(135deg, ${textBg1}, ${textBg2}, ${textBg3})`,
                }}
              >
                <textarea
                  value={draftText}
                  onChange={(event) => setDraftText(event.target.value.slice(0, 500))}
                  maxLength={500}
                  rows={3}
                  placeholder="Share a quick thought…"
                  className="w-full resize-none bg-transparent text-white placeholder:text-white/70 text-center text-base font-semibold outline-none"
                />
              </div>
            )}

            {!draftMediaPreviewUrl && (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2" role="radiogroup" aria-label="Background style">
                  {MOMENT_BG_PRESETS.map((preset) => {
                    const selected = draftBgColor === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setDraftBgColor(preset.id)}
                        aria-label={`${preset.label} background`}
                        aria-pressed={selected}
                        className={`w-7 h-7 rounded-full transition-transform ${
                          selected ? 'ring-2 ring-offset-2 ring-[var(--cheza-accent,#007BFF)] scale-110' : ''
                        }`}
                        style={{
                          background: `linear-gradient(135deg, ${preset.gradient[0]}, ${preset.gradient[1]}, ${preset.gradient[2]})`,
                        }}
                      />
                    );
                  })}
                </div>
                <span className={`text-[10px] tabular-nums ${t.muted}`}>{draftText.length}/500</span>
              </div>
            )}

            {draftMediaPreviewUrl && (
              <>
                <div className="relative max-h-64 min-h-[160px] rounded-2xl overflow-hidden bg-black flex items-center justify-center">
                  {draftMediaKind === 'video' && draftVideoPlayable ? (
                    <video
                      ref={composerVideoRef}
                      src={draftMediaPreviewUrl}
                      controls
                      playsInline
                      muted
                      loop
                      onError={() => {
                        setDraftVideoPlayable(false);
                        setAutoTrimNotice(
                          draftMediaFile &&
                            (videoDurationSec > MAX_MOMENT_VIDEO_SECONDS ||
                              draftMediaFile.size > MAX_MEDIA_UPLOAD_BYTES)
                            ? `This video cannot be trimmed in your browser. Choose a clip ${MAX_MOMENT_VIDEO_SECONDS}s or shorter under 10 MB, or convert to H.264 MP4.`
                            : 'Preview codec is unsupported in this browser, but the video file is ready to upload.'
                        );
                      }}
                      className="w-full max-h-64 object-contain"
                    />
                  ) : draftMediaKind === 'video' ? (
                    <div className="py-8 px-5 flex flex-col items-center justify-center text-center text-white">
                      <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center mb-2">
                        <Film className="w-6 h-6 text-[var(--cheza-accent,#007BFF)]" />
                      </div>
                      <p className="text-xs font-semibold max-w-[220px] truncate">
                        {draftMediaFile?.name || 'Video selected'}
                      </p>
                      <p className="text-[11px] text-white/70 font-mono tabular-nums mt-1">
                        {formatFileSize(draftMediaFile?.size || 0)}
                      </p>
                    </div>
                  ) : (
                    <img
                      src={draftMediaPreviewUrl}
                      alt="Status preview"
                      className="w-full max-h-64 object-contain"
                    />
                  )}
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setDraftMediaFile(null);
                      setDraftMediaKind(null);
                      setDraftMediaPreviewUrl('');
                      setDraftVideoPlayable(true);
                      setVideoDurationSec(0);
                      setTrimStartSec(0);
                      setTrimEndSec(0);
                      setAutoTrimNotice('');
                    }}
                    aria-label="Remove media"
                    className="absolute top-2 right-2 w-9 h-9 rounded-full bg-black/75 text-white flex items-center justify-center disabled:opacity-40"
                  >
                    <X className="w-4 h-4" />
                  </button>

                  {(trimProgressPct !== null || uploadProgressPct !== null) && (
                    <CircularUploadProgress
                      variant="overlay"
                      theme={theme}
                      percent={uploadProgressPct ?? trimProgressPct ?? 0}
                      label={
                        uploadProgressPct !== null
                          ? draftMediaKind === 'video'
                            ? 'Uploading video...'
                            : 'Uploading photo...'
                          : 'Trimming & preparing clip...'
                      }
                      sublabel={draftMediaFile?.name}
                      onCancel={() => trimAbortRef.current?.abort()}
                    />
                  )}
                </div>

                {draftMediaKind === 'video' && draftVideoPlayable && videoDurationSec > 0 && (
                  <div className={`p-3 rounded-2xl ${t.surface} border ${t.border} space-y-2`}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`font-semibold flex items-center gap-1.5 ${t.text}`}>
                        <Scissors className="w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)]" />
                        Trim Clip
                      </span>
                      <span className={`font-mono text-[11px] tabular-nums ${t.muted}`}>
                        {formatClipTimestamp(trimStartSec)} – {formatClipTimestamp(trimEndSec)} (
                        {Math.max(1, Math.round(activeClipLength))}s / {MAX_MOMENT_VIDEO_SECONDS}s max)
                      </span>
                    </div>

                    {autoTrimNotice && (
                      <p className="text-[11px] text-amber-500 font-medium">{autoTrimNotice}</p>
                    )}

                    <div className="space-y-1.5">
                      <label className={`flex items-center justify-between text-[11px] ${t.muted}`}>
                        <span>Start ({formatClipTimestamp(trimStartSec)})</span>
                        <input
                          type="range"
                          min={0}
                          max={Math.max(0, videoDurationSec - 1)}
                          step={0.5}
                          value={trimStartSec}
                          disabled={isSubmitting}
                          onChange={(ev) => {
                            const nextStart = Number(ev.target.value);
                            setTrimStartSec(nextStart);
                            if (trimEndSec <= nextStart + 0.5) {
                              setTrimEndSec(Math.min(videoDurationSec, nextStart + Math.min(5, videoDurationSec - nextStart)));
                            } else if (trimEndSec - nextStart > MAX_MOMENT_VIDEO_SECONDS) {
                              setTrimEndSec(nextStart + MAX_MOMENT_VIDEO_SECONDS);
                            }
                            if (composerVideoRef.current) {
                              composerVideoRef.current.currentTime = nextStart;
                            }
                          }}
                          className="w-44 accent-[var(--cheza-accent,#007BFF)]"
                        />
                      </label>
                      <label className={`flex items-center justify-between text-[11px] ${t.muted}`}>
                        <span>End ({formatClipTimestamp(trimEndSec)})</span>
                        <input
                          type="range"
                          min={Math.min(videoDurationSec, trimStartSec + 1)}
                          max={Math.min(videoDurationSec, trimStartSec + MAX_MOMENT_VIDEO_SECONDS)}
                          step={0.5}
                          value={trimEndSec}
                          disabled={isSubmitting}
                          onChange={(ev) => {
                            const nextEnd = Number(ev.target.value);
                            setTrimEndSec(Math.max(trimStartSec + 1, Math.min(nextEnd, trimStartSec + MAX_MOMENT_VIDEO_SECONDS)));
                          }}
                          className="w-44 accent-[var(--cheza-accent,#007BFF)]"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {draftMediaKind === 'video' && !draftVideoPlayable && autoTrimNotice && (
                  <p className="text-[11px] text-amber-500 font-medium">{autoTrimNotice}</p>
                )}

                <textarea
                  value={draftText}
                  onChange={(event) => setDraftText(event.target.value.slice(0, 500))}
                  maxLength={500}
                  rows={2}
                  placeholder="Add a caption (optional)…"
                  className={`w-full resize-none rounded-2xl px-3.5 py-2.5 ${t.input} border ${t.border} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)] text-sm`}
                />
                <div className={`flex justify-between text-[10px] ${t.muted}`}>
                  <span>{draftText.length}/500</span>
                  {draftMediaFile && <span>{formatFileSize(draftMediaFile.size)}</span>}
                </div>
              </>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,.mp4,.m4v,.mov,.webm"
              className="hidden"
              onChange={(event) => {
                void handleMediaSelect(event.target.files?.[0]);
                event.target.value = '';
              }}
            />

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => fileInputRef.current?.click()}
                className={`min-h-[44px] px-3 rounded-xl ${t.surface} border ${t.border} ${t.text} text-xs font-semibold flex items-center gap-2 shrink-0 disabled:opacity-50`}
              >
                {draftMediaKind === 'video' ? <Film className="w-4 h-4" /> : <ImagePlus className="w-4 h-4" />}
                {draftMediaFile ? 'Change media' : 'Photo / Video'}
              </button>
              <select
                value={draftAudience}
                disabled={isSubmitting}
                onChange={(event) => setDraftAudience(event.target.value as MomentAudience)}
                className={`min-h-[44px] flex-1 min-w-0 px-2.5 rounded-xl ${t.input} border ${t.border} ${t.text} text-xs disabled:opacity-50`}
                aria-label="Status audience"
              >
                <option value="FRIENDS">All friends</option>
                <option value="CLOSE_FRIENDS">Close Friends only</option>
              </select>
            </div>

            {draftAudience === 'CLOSE_FRIENDS' && (
              <p className={`text-[11px] ${t.muted}`}>
                Shared only with {closeFriendIds.length} Close Friend{closeFriendIds.length === 1 ? '' : 's'}.
                {!closeFriendIds.length && ' Add Close Friends in Settings first.'}
              </p>
            )}

            <button
              type="button"
              onClick={publishMoment}
              disabled={
                isSubmitting ||
                unsupportedVideoNeedsTrim ||
                (!draftText.trim() && !draftMediaFile) ||
                (draftAudience === 'CLOSE_FRIENDS' && !closeFriendIds.length)
              }
              className="w-full min-h-[44px] rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {uploadProgressPct !== null
                ? `Uploading (${uploadProgressPct}%)…`
                : trimProgressPct !== null
                  ? `Trimming (${trimProgressPct}%)…`
                  : 'Post Status'}
            </button>
          </div>
        </div>
      )}

      {/* Full-Screen Status Viewer */}
      {activeMoment && (
        <div
          className="fixed inset-0 z-[280] bg-black text-white flex items-center justify-center select-none"
          role="dialog"
          aria-modal="true"
          aria-label={`${activeMoment.userName}'s status`}
          onPointerDown={() => setIsViewerPaused(true)}
          onPointerUp={() => setIsViewerPaused(false)}
          onPointerCancel={() => setIsViewerPaused(false)}
        >
          <div className="absolute inset-x-0 top-0 z-10 p-3 sm:p-5 bg-gradient-to-b from-black/85 via-black/40 to-transparent">
            <div className="flex gap-1.5 mb-3">
              {activeGroup.map((moment, index) => {
                const widthPct =
                  index < activeIndex
                    ? 100
                    : index === activeIndex
                      ? Math.round(progressFraction * 100)
                      : 0;
                return (
                  <span key={moment.id} className="h-1 rounded-full bg-white/30 flex-1 overflow-hidden">
                    <span
                      className="block h-full rounded-full bg-white transition-all duration-75"
                      style={{ width: `${widthPct}%` }}
                    />
                  </span>
                );
              })}
            </div>

            <div className="flex items-center gap-2.5">
              <img
                src={
                  activeMoment.avatarUrl ||
                  getDefaultAvatarUrl(activeMoment.username || activeMoment.userId)
                }
                alt=""
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover shrink-0"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <p className="text-xs font-bold truncate">{activeMoment.userName}</p>
                  <span className="text-[10px] text-white/70 shrink-0">
                    · {formatRelativeTime(activeMoment.createdAt)}
                  </span>
                </div>
                {activeMoment.repostedFromName && (
                  <p className="text-[10px] text-white/80 flex items-center gap-1 truncate">
                    <Repeat2 className="w-3 h-3 shrink-0" />
                    <span>
                      Reposted from{' '}
                      {activeMoment.repostedFromUsername
                        ? `@${activeMoment.repostedFromUsername}`
                        : activeMoment.repostedFromName}
                    </span>
                  </p>
                )}
              </div>

              {activeIsVideo && viewerMediaUrl && (
                <button
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setIsVideoMuted((prev) => !prev);
                  }}
                  aria-label={isVideoMuted ? 'Unmute video' : 'Mute video'}
                  className="min-w-[40px] min-h-[40px] rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
                >
                  {isVideoMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              )}

              {activeIsMine && (
                <button
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    void deleteActiveMoment();
                  }}
                  aria-label="Delete status"
                  className="min-w-[40px] min-h-[40px] rounded-full bg-white/15 hover:bg-rose-500/70 flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  setActiveUserId(null);
                  setShowViewersSheet(false);
                }}
                aria-label="Close viewer"
                className="min-w-[40px] min-h-[40px] rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="relative z-[1] w-full max-w-xl h-full max-h-[82dvh] flex items-center justify-center px-4">
            {isLoadingViewerMedia ? (
              <Loader2 className="w-8 h-8 animate-spin" />
            ) : viewerMediaUrl && activeIsVideo ? (
              <video
                ref={viewerVideoRef}
                src={viewerMediaUrl}
                playsInline
                autoPlay
                muted={isVideoMuted}
                onTimeUpdate={(ev) => {
                  const vid = ev.currentTarget;
                  if (vid.duration && Number.isFinite(vid.duration)) {
                    setProgressFraction(Math.min(1, vid.currentTime / vid.duration));
                  }
                }}
                onEnded={() => {
                  setProgressFraction(1);
                  advanceToNextMoment();
                }}
                className="max-w-full max-h-full rounded-xl object-contain"
              />
            ) : viewerMediaUrl ? (
              <img
                src={viewerMediaUrl}
                alt="Status media"
                className="max-w-full max-h-full object-contain rounded-xl"
              />
            ) : (
              (() => {
                const [g1, g2, g3] = getMomentBgGradient(activeMoment.bgColor);
                return (
                  <div
                    className="w-full min-h-[48dvh] rounded-3xl flex items-center justify-center p-8 shadow-2xl"
                    style={{ background: `linear-gradient(135deg, ${g1}, ${g2}, ${g3})` }}
                  >
                    <p className="text-center text-2xl sm:text-3xl font-semibold leading-relaxed break-words drop-shadow">
                      {activeMoment.text}
                    </p>
                  </div>
                );
              })()
            )}

            {viewerMediaUrl && activeMoment.text && (
              <div className="pointer-events-none absolute bottom-6 left-6 right-6 rounded-2xl bg-black/55 backdrop-blur-sm px-4 py-2.5 text-center">
                <p className="text-sm sm:text-base font-medium leading-snug break-words">{activeMoment.text}</p>
              </div>
            )}

            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                setProgressFraction(0);
                setActiveIndex((index) => Math.max(0, index - 1));
              }}
              disabled={activeIndex === 0}
              aria-label="Previous status"
              className="absolute left-1 top-1/2 -translate-y-1/2 w-11 h-16 text-2xl text-white disabled:opacity-20"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                advanceToNextMoment();
              }}
              aria-label="Next status"
              className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-16 text-2xl text-white"
            >
              ›
            </button>
          </div>

          {/* Bottom Controls: Reactions, Save, Repost, Reply, Viewers */}
          <div
            className="absolute inset-x-0 bottom-0 z-10 p-3 sm:p-5 space-y-2.5 bg-gradient-to-t from-black/95 via-black/75 to-transparent"
            onPointerDown={(ev) => ev.stopPropagation()}
          >
            <div className="flex items-center justify-center gap-2 flex-wrap">
              {!activeIsMine &&
                MOMENT_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => void reactToMoment(activeMoment, emoji)}
                    aria-label={`React ${emoji}${activeMoment.myReaction === emoji ? ' (selected)' : ''}`}
                    className={`min-w-[44px] min-h-[44px] px-2 rounded-full flex items-center justify-center text-lg transition-transform active:scale-95 ${
                      activeMoment.myReaction === emoji
                        ? 'bg-white/30 ring-2 ring-white'
                        : 'bg-white/12 hover:bg-white/20'
                    }`}
                  >
                    <span>{emoji}</span>
                    {(activeMoment.reactions[emoji] || 0) > 0 && (
                      <span className="ml-1 text-[11px] font-semibold tabular-nums">
                        {activeMoment.reactions[emoji]}
                      </span>
                    )}
                  </button>
                ))}

              <button
                type="button"
                onClick={() => void saveActiveMoment()}
                disabled={isSavingMoment}
                aria-label="Save status"
                className="min-h-[44px] px-3.5 rounded-full bg-white/12 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
              >
                {isSavingMoment ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : justSavedMomentId === activeMoment.id ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>{justSavedMomentId === activeMoment.id ? 'Saved' : 'Save'}</span>
              </button>

              {!activeIsMine && (
                <button
                  type="button"
                  onClick={() => {
                    setRepostTarget(activeMoment);
                    setRepostAudience('FRIENDS');
                    setRepostNote('');
                  }}
                  aria-label="Repost status"
                  className="min-h-[44px] px-3.5 rounded-full bg-white/12 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Repeat2 className="w-4 h-4" />
                  <span>Repost</span>
                </button>
              )}

              {activeIsMine && (
                <button
                  type="button"
                  onClick={() => setShowViewersSheet(true)}
                  aria-label={`Seen by ${activeMoment.viewCount || 0} people`}
                  className="min-h-[44px] px-4 rounded-full bg-white/15 hover:bg-white/25 text-xs font-semibold flex items-center gap-1.5 tabular-nums"
                >
                  <Eye className="w-4 h-4" />
                  <span>
                    Viewed by {activeMoment.viewCount || 0}
                  </span>
                </button>
              )}
            </div>

            {!activeIsMine && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void replyToMoment();
                }}
                className="flex items-center gap-2 max-w-xl mx-auto"
              >
                <input
                  value={replyText}
                  onChange={(event) => setReplyText(event.target.value)}
                  onFocus={() => setIsViewerPaused(true)}
                  onBlur={() => setIsViewerPaused(false)}
                  maxLength={500}
                  placeholder="Reply privately..."
                  aria-label="Reply privately to status"
                  className="flex-1 min-w-0 h-11 px-4 rounded-full bg-white/15 border border-white/30 text-sm text-white placeholder:text-white/65 outline-none focus:border-white"
                />
                <button
                  type="submit"
                  disabled={!replyText.trim() || isSendingReply}
                  aria-label="Send private reply"
                  className="w-11 h-11 rounded-full bg-[var(--cheza-accent,#007BFF)] text-white flex items-center justify-center disabled:opacity-50 shrink-0"
                >
                  {isSendingReply ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </button>
              </form>
            )}

            <p className="text-center text-[10px] text-white/70 flex items-center justify-center gap-1.5">
              {activeMoment.audience === 'CLOSE_FRIENDS' ? (
                <LockKeyhole className="w-3 h-3" />
              ) : (
                <Eye className="w-3 h-3" />
              )}
              <span>{activeMoment.audience === 'CLOSE_FRIENDS' ? 'Close Friends' : 'Friends'}</span>
              <span>·</span>
              <span>{Math.max(0, Math.ceil((activeMoment.expiresAt - Date.now()) / 3_600_000))}h left</span>
            </p>
          </div>

          {/* Owner Viewers Bottom Sheet */}
          {showViewersSheet && activeIsMine && (
            <div
              className="fixed inset-0 z-[295] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
              onClick={() => setShowViewersSheet(false)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Status viewers"
                onClick={(ev) => ev.stopPropagation()}
                className={`w-full sm:max-w-md max-h-[75dvh] flex flex-col ${t.card} ${t.text} rounded-t-3xl sm:rounded-3xl border ${t.border} shadow-2xl overflow-hidden`}
              >
                <div className="flex items-center justify-between px-4 py-3 border-b border-black/10 dark:border-white/10">
                  <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                    <h4 className="text-sm font-bold">
                      Viewed by {viewersList.length}
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowViewersSheet(false)}
                    aria-label="Close viewers"
                    className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center ${t.muted}`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-1">
                  {isLoadingViewers ? (
                    <div className="py-8 flex justify-center">
                      <Loader2 className={`w-5 h-5 animate-spin ${t.muted}`} />
                    </div>
                  ) : viewersList.length === 0 ? (
                    <p className={`py-8 text-center text-xs ${t.muted}`}>
                      No views yet. Check back after friends open your status.
                    </p>
                  ) : (
                    viewersList.map((viewer) => (
                      <div
                        key={viewer.userId}
                        className={`flex items-center gap-3 px-2.5 py-2 rounded-xl ${t.surface}`}
                      >
                        <img
                          src={
                            viewer.avatarUrl ||
                            getDefaultAvatarUrl(viewer.username || viewer.userId)
                          }
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold truncate">{viewer.userName}</p>
                          <p className={`text-[11px] truncate ${t.muted}`}>
                            {viewer.username ? `@${viewer.username} · ` : ''}
                            {formatRelativeTime(viewer.viewedAt)}
                          </p>
                        </div>
                        {viewer.reaction && (
                          <span className="text-lg shrink-0" aria-label={`Reacted ${viewer.reaction}`}>
                            {viewer.reaction}
                          </span>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Repost Sheet */}
          {repostTarget && (
            <div
              className="fixed inset-0 z-[295] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
              onClick={() => setRepostTarget(null)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Repost status"
                onClick={(ev) => ev.stopPropagation()}
                className={`w-full sm:max-w-md ${t.card} ${t.text} rounded-t-3xl sm:rounded-3xl border ${t.border} p-4 space-y-3 shadow-2xl`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Repeat2 className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                    <h4 className="text-sm font-bold">Repost to My Status</h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRepostTarget(null)}
                    aria-label="Close repost"
                    className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center ${t.muted}`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <p className={`text-xs ${t.muted}`}>
                  Credit: {repostTarget.userName}
                  {repostTarget.username ? ` (@${repostTarget.username})` : ''}
                </p>

                <textarea
                  value={repostNote}
                  onChange={(ev) => setRepostNote(ev.target.value.slice(0, 500))}
                  maxLength={500}
                  rows={2}
                  placeholder={
                    repostTarget.text
                      ? `Optional note (default keeps original caption)…`
                      : 'Add a note (optional)…'
                  }
                  className={`w-full resize-none rounded-2xl px-3.5 py-2.5 ${t.input} border ${t.border} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)] text-sm`}
                />

                <select
                  value={repostAudience}
                  onChange={(ev) => setRepostAudience(ev.target.value as MomentAudience)}
                  className={`w-full min-h-[44px] px-3 rounded-xl ${t.input} border ${t.border} ${t.text} text-xs`}
                  aria-label="Repost audience"
                >
                  <option value="FRIENDS">All friends</option>
                  <option value="CLOSE_FRIENDS">Close Friends only</option>
                </select>

                {repostAudience === 'CLOSE_FRIENDS' && !closeFriendIds.length && (
                  <p className="text-[11px] text-amber-500">
                    Add Close Friends in Settings first to repost to Close Friends.
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => void submitRepost()}
                  disabled={
                    isReposting ||
                    (repostAudience === 'CLOSE_FRIENDS' && !closeFriendIds.length)
                  }
                  className="w-full min-h-[44px] rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isReposting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Repeat2 className="w-4 h-4" />}
                  Repost Status
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
};
