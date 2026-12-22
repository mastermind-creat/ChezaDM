import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Film,
  ImagePlus,
  Loader2,
  LockKeyhole,
  Pause,
  Play,
  Plus,
  Repeat2,
  RotateCcw,
  Scissors,
  Send,
  Star,
  Trash2,
  Type,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Moment, MomentAudience, MomentReplyMeta, MomentViewer } from '../types';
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
const QUICK_EMOJIS = ['🔥', '❤️', '😂', '✨', '🙌', '😍', '🎉', '💯'];
const FONT_STYLES = [
  { id: 'bold', label: 'Bold', className: 'font-extrabold tracking-tight' },
  { id: 'clean', label: 'Clean', className: 'font-medium' },
  { id: 'serif', label: 'Serif', className: 'font-bold font-serif' },
  { id: 'mono', label: 'Mono', className: 'font-bold font-mono' },
] as const;
type StudioMode = 'text' | 'photo' | 'video';

const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const STATIC_MOMENT_DURATION_MS = 6500;

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h`;
  return `${Math.floor(diffSec / 86_400)}d`;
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
  const [studioMode, setStudioMode] = useState<StudioMode>('text');
  const [fontIdx, setFontIdx] = useState(0);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [showTrimPanel, setShowTrimPanel] = useState(false);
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
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const composerVideoRef = useRef<HTMLVideoElement | null>(null);
  const viewerVideoRef = useRef<HTMLVideoElement | null>(null);
  const trimAbortRef = useRef<AbortController | null>(null);
  const activeAccountIdRef = useRef<string | null>(currentUser?.id || null);
  const viewedReportedIdsRef = useRef<Set<string>>(new Set());
  const thumbCacheRef = useRef<Map<string, string>>(new Map());
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [reactionPulseEmoji, setReactionPulseEmoji] = useState<string | null>(null);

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

  // Clean up cached card thumbnail object URLs on unmount or user switch
  useEffect(() => {
    return () => {
      thumbCacheRef.current.forEach((url) => URL.revokeObjectURL(url));
      thumbCacheRef.current.clear();
    };
  }, [currentUser?.id]);

  // Fetch lightweight preview thumbnails for image moments shown in tray cards
  useEffect(() => {
    let active = true;
    const imageMoments = moments.filter(
      (m) => m.mediaUrl && m.mediaType && m.mediaType.startsWith('image/') && !thumbCacheRef.current.has(m.id)
    );
    if (imageMoments.length === 0) return;

    imageMoments.forEach((m) => {
      fetch(m.mediaUrl!, {
        credentials: 'include',
        headers: headers(),
        cache: 'force-cache',
      })
        .then((res) => (res.ok ? res.blob() : null))
        .then((blob) => {
          if (!blob || !active) return;
          const url = URL.createObjectURL(blob);
          thumbCacheRef.current.set(m.id, url);
          setThumbUrls((prev) => ({ ...prev, [m.id]: url }));
        })
        .catch(() => {});
    });

    return () => {
      active = false;
    };
  }, [moments, headers]);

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

  const clearDraftMedia = () => {
    setDraftMediaFile(null);
    setDraftMediaKind(null);
    setDraftMediaPreviewUrl('');
    setDraftVideoPlayable(true);
    setVideoDurationSec(0);
    setTrimStartSec(0);
    setTrimEndSec(0);
    setAutoTrimNotice('');
    setShowTrimPanel(false);
  };

  const resetComposer = useCallback(() => {
    if (trimAbortRef.current) {
      trimAbortRef.current.abort();
      trimAbortRef.current = null;
    }
    setDraftText('');
    setDraftBgColor(MOMENT_BG_PRESETS[0].id);
    setFontIdx(0);
    setComposerError(null);
    setStudioMode('text');
    clearDraftMedia();
    setTrimProgressPct(null);
    setUploadProgressPct(null);
    setDraftAudience('FRIENDS');
    setShowComposer(false);
  }, []);

  const openStudio = useCallback((mode: StudioMode = 'text') => {
    setComposerError(null);
    setStudioMode(mode);
    if (mode === 'text') {
      clearDraftMedia();
    } else if (mode === 'photo' && draftMediaKind === 'video') {
      clearDraftMedia();
    } else if (mode === 'video' && draftMediaKind === 'image') {
      clearDraftMedia();
    }
    setShowComposer(true);
  }, [draftMediaKind]);

  const switchStudioMode = (next: StudioMode) => {
    if (isSubmitting) return;
    setComposerError(null);
    setStudioMode(next);
    if (next === 'text') {
      clearDraftMedia();
    } else if (next === 'photo' && draftMediaKind === 'video') {
      clearDraftMedia();
    } else if (next === 'video' && draftMediaKind === 'image') {
      clearDraftMedia();
    }
  };

  const handleMediaSelect = async (file?: File) => {
    if (!file) return;
    setComposerError(null);
    const mime = normalizeMediaMime(file.type || '', file.name);
    if (ALLOWED_IMAGE_MIMES.has(mime)) {
      try {
        const compressed = await compressImageFile(file);
        if (compressed.size > MAX_MEDIA_UPLOAD_BYTES) {
          throw new Error('Max photo size is 10 MB.');
        }
        setDraftMediaFile(compressed);
        setDraftMediaKind('image');
        setStudioMode('photo');
        setDraftVideoPlayable(true);
        setDraftMediaPreviewUrl(URL.createObjectURL(compressed));
        setVideoDurationSec(0);
        setTrimStartSec(0);
        setTrimEndSec(0);
        setAutoTrimNotice('');
        setShowTrimPanel(false);
      } catch (error) {
        setComposerError(error instanceof Error ? error.message : 'Could not load photo.');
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
        setStudioMode('video');
        setDraftVideoPlayable(meta.playableInBrowser);
        setDraftMediaPreviewUrl(URL.createObjectURL(file));
        setVideoDurationSec(duration);
        setTrimStartSec(0);
        setTrimEndSec(defaultEnd);

        if (!meta.playableInBrowser && (duration > MAX_MOMENT_VIDEO_SECONDS || file.size > MAX_MEDIA_UPLOAD_BYTES)) {
          setAutoTrimNotice(
            `Codec can't be trimmed here. Pick a clip ≤ ${MAX_MOMENT_VIDEO_SECONDS}s under 10 MB.`
          );
          setShowTrimPanel(false);
        } else if (duration > MAX_MOMENT_VIDEO_SECONDS) {
          setAutoTrimNotice(
            `Trimmed from ${Math.ceil(duration)}s to ${MAX_MOMENT_VIDEO_SECONDS}s.`
          );
          setShowTrimPanel(true);
        } else if (file.size > MAX_MEDIA_UPLOAD_BYTES) {
          setAutoTrimNotice(
            `${formatFileSize(file.size)} — auto-compressed below 10 MB.`
          );
          setShowTrimPanel(true);
        } else if (!meta.playableInBrowser) {
          setAutoTrimNotice('Preview unavailable, ready to upload.');
          setShowTrimPanel(false);
        } else {
          setAutoTrimNotice('');
          setShowTrimPanel(false);
        }
      } catch (error) {
        setComposerError(error instanceof Error ? error.message : 'Could not load video.');
      }
      return;
    }

    setComposerError('Use JPG, PNG, WebP, GIF, MP4, WebM, or MOV.');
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
    if (isSubmitting) return;
    if (studioMode === 'text' ? !draftText.trim() : !draftMediaFile) return;
    if (unsupportedVideoNeedsTrim) {
      setComposerError(
        `Pick a clip ≤ ${MAX_MOMENT_VIDEO_SECONDS}s under 10 MB, or use H.264 MP4.`
      );
      return;
    }
    const requestedAccountId = currentUser?.id;
    setComposerError(null);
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
        title: 'Moment live',
        body: 'Visible for 24h.',
        skipInbox: true,
      });
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') {
        setComposerError(error instanceof Error ? error.message : 'Upload failed. Try again.');
      }
    } finally {
      trimAbortRef.current = null;
      setTrimProgressPct(null);
      setUploadProgressPct(null);
      setIsSubmitting(false);
    }
  };

  const reactToMoment = async (moment: Moment, emoji: string) => {
    const wasRemoving = moment.myReaction === emoji;
    setReactionPulseEmoji(wasRemoving ? null : emoji);
    if (!wasRemoving) {
      window.setTimeout(() => setReactionPulseEmoji((cur) => (cur === emoji ? null : cur)), 1100);
    }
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
      const momentReply: MomentReplyMeta = {
        momentId: activeMoment.id,
        authorId: activeMoment.userId,
        authorName: activeMoment.userName,
        authorUsername: activeMoment.username,
        text: activeMoment.text ? activeMoment.text.trim().slice(0, 180) : undefined,
        bgColor: activeMoment.bgColor,
        mediaKind: activeIsVideo ? 'video' : activeMoment.mediaUrl ? 'image' : 'text',
        mediaUrl: activeMoment.mediaUrl || undefined,
      };
      await quickReplyToRoom(roomId, replyText.trim(), { momentReply });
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

  const openMomentGroup = useCallback(
    (userId: string, preferredMomentId?: string) => {
      const group = momentGroups.get(userId) || [];
      if (group.length === 0) {
        notify({
          kind: 'info',
          title: 'Status unavailable',
          body: 'This status update has expired or been removed.',
          skipInbox: true,
        });
        return;
      }
      const preferredIdx = preferredMomentId
        ? group.findIndex((m) => m.id === preferredMomentId)
        : -1;
      const firstUnviewedIdx =
        userId === currentUser?.id ? 0 : group.findIndex((m) => !m.viewedByMe);
      setActiveUserId(userId);
      setActiveIndex(preferredIdx >= 0 ? preferredIdx : firstUnviewedIdx >= 0 ? firstUnviewedIdx : 0);
      setProgressFraction(0);
      setIsViewerPaused(false);
      setShowViewersSheet(false);
      setRepostTarget(null);
      setReplyText('');
    },
    [currentUser?.id, momentGroups, notify]
  );

  // Allow chat status-reply cards to jump directly to an active Moment
  useEffect(() => {
    const onOpenMoment = (ev: Event) => {
      const detail = (ev as CustomEvent<{ userId?: string; momentId?: string }>).detail;
      if (!detail?.userId) return;
      openMomentGroup(detail.userId, detail.momentId);
    };
    window.addEventListener('chezadm:open-moment', onOpenMoment);
    return () => window.removeEventListener('chezadm:open-moment', onOpenMoment);
  }, [openMomentGroup]);

  // Escape closes Studio Composer when not submitting
  useEffect(() => {
    if (!showComposer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        resetComposer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSubmitting, resetComposer, showComposer]);

  // Keyboard navigation in full-screen viewer
  useEffect(() => {
    if (!activeMoment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.key === 'Escape') {
          (e.target as HTMLElement).blur();
        }
        return;
      }
      if (e.key === 'Escape') {
        if (showViewersSheet) setShowViewersSheet(false);
        else if (repostTarget) setRepostTarget(null);
        else {
          setActiveUserId(null);
          setShowViewersSheet(false);
        }
      } else if (e.key === 'ArrowRight') {
        advanceToNextMoment();
      } else if (e.key === 'ArrowLeft') {
        setProgressFraction(0);
        setActiveIndex((idx) => Math.max(0, idx - 1));
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsViewerPaused((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeMoment, advanceToNextMoment, repostTarget, showViewersSheet]);

  const ownMoments = momentGroups.get(currentUser?.id || '') || [];
  const ownMomentCount = ownMoments.length;
  const ownLatest = ownMoments[ownMoments.length - 1];
  const ownTotalViews = ownMoments.reduce((sum, m) => sum + (m.viewCount || 0), 0);
  const ownTotalReactions = ownMoments.reduce(
    (sum, m) =>
      sum + Object.values(m.reactions || {}).reduce((acc, n) => acc + (Number(n) || 0), 0),
    0
  );
  const totalFriendMoments = orderedFriendGroups.reduce((sum, g) => sum + g.group.length, 0);
  const totalUnviewedFriends = orderedFriendGroups.filter((g) => g.hasUnviewed).length;
  const isRegistered = Boolean(currentUser && !currentUser.isAnonymous);

  const viewersReactionSummary = useMemo(() => {
    if (!activeMoment) return [];
    return Object.entries(activeMoment.reactions || {})
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
  }, [activeMoment]);

  if (!isRegistered) return null;

  const activeClipLength = Math.max(0, trimEndSec - trimStartSec);
  const [textBg1, textBg2, textBg3] = getMomentBgGradient(draftBgColor);
  const activeFont = FONT_STYLES[fontIdx % FONT_STYLES.length];
  const canPost = Boolean(
    !isSubmitting &&
      !unsupportedVideoNeedsTrim &&
      (studioMode === 'text' ? draftText.trim() : draftMediaFile) &&
      !(draftAudience === 'CLOSE_FRIENDS' && !closeFriendIds.length)
  );
  const mediaAccept =
    studioMode === 'video'
      ? 'video/mp4,video/webm,video/quicktime,.mp4,.m4v,.mov,.webm'
      : studioMode === 'photo'
        ? 'image/jpeg,image/png,image/webp,image/gif'
        : 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,.mp4,.m4v,.mov,.webm';

  return (
    <>
      <section className={`border-b ${t.border} py-3`} aria-label="Moments">
        <div className="px-4 mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className={`text-[11px] font-bold uppercase tracking-wider ${t.muted}`}>
              Moments
            </h2>
            {totalUnviewedFriends > 0 ? (
              <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[var(--cheza-accent,#007BFF)] text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                {totalUnviewedFriends}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => openStudio('text')}
            className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-[10px] transition-colors ${t.surface} border ${t.border} ${t.text} hover:opacity-85`}
          >
            <Plus className="w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)]" strokeWidth={2.75} />
            <span>Add</span>
          </button>
        </div>

        <div className="px-4 flex items-stretch gap-3 overflow-x-auto no-scrollbar">
          {/* Own Status Preview Card */}
          <div className="relative w-[92px] h-[126px] shrink-0 group">
            <button
              type="button"
              onClick={() =>
                ownMomentCount ? openMomentGroup(currentUser.id) : openStudio('text')
              }
              aria-label={ownMomentCount ? 'View your moments' : 'Add a moment'}
              className={`relative w-full h-full rounded-2xl overflow-hidden text-left transition-transform active:scale-[0.97] ${
                ownMomentCount
                  ? 'border-2 border-[var(--cheza-accent,#007BFF)] shadow-sm bg-slate-900'
                  : `border ${t.border} ${t.surface} hover:border-[var(--cheza-accent,#007BFF)]/60`
              }`}
            >
              {ownMomentCount > 0 && ownLatest ? (
                <>
                  {ownLatest.mediaUrl && thumbUrls[ownLatest.id] ? (
                    <img
                      src={thumbUrls[ownLatest.id]}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  ) : (
                    (() => {
                      const [g1, g2, g3] = getMomentBgGradient(ownLatest.bgColor);
                      return (
                        <div
                          className="absolute inset-0 flex items-center justify-center p-2.5"
                          style={{
                            background: ownLatest.mediaType?.startsWith('video/')
                              ? 'linear-gradient(145deg, #0F172A, #1E293B, #0369A1)'
                              : `linear-gradient(145deg, ${g1}, ${g2}, ${g3})`,
                          }}
                        >
                          {ownLatest.mediaType?.startsWith('video/') ? (
                            <Film className="w-6 h-6 text-white/90" />
                          ) : (
                            <p className="text-[11px] font-bold text-white/95 text-center line-clamp-3 leading-snug">
                              {ownLatest.text || 'Moment'}
                            </p>
                          )}
                        </div>
                      );
                    })()
                  )}
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        'linear-gradient(to bottom, rgba(0,0,0,0.28) 0%, transparent 40%, rgba(0,0,0,0.78) 100%)',
                    }}
                  />
                  <div className="relative h-full flex flex-col justify-between p-2 text-white">
                    <div className="flex items-center justify-between">
                      <StatusAvatarRing
                        segments={ownMoments.map(() => ({ viewed: false }))}
                        size={30}
                        isDark
                        avatarUrl={
                          currentUser?.avatarUrl ||
                          getDefaultAvatarUrl(currentUser?.username || currentUser?.id || '')
                        }
                      />
                    </div>
                    <div>
                      <p className="text-[12px] font-bold leading-tight truncate">You</p>
                      <p className="text-[10px] text-white/85 tabular-nums mt-0.5 truncate">
                        {ownTotalViews}
                        {ownTotalReactions > 0 ? ` · ${ownTotalReactions}` : ''}{' '}
                        {ownTotalViews === 1 ? 'view' : 'views'}
                      </p>
                    </div>
                  </div>
                </>
              ) : (
                <div className="h-full flex flex-col items-center justify-center gap-2.5 px-1.5 text-center">
                  <div className="relative">
                    <img
                      src={
                        currentUser?.avatarUrl ||
                        getDefaultAvatarUrl(currentUser?.username || currentUser?.id || '')
                      }
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-full object-cover ring-2 ring-black/10 dark:ring-white/15"
                    />
                    <span className="absolute -right-0.5 -bottom-0.5 w-[21px] h-[21px] rounded-full bg-[var(--cheza-accent,#007BFF)] text-white flex items-center justify-center shadow border-2 border-white dark:border-slate-900">
                      <Plus className="w-3 h-3" strokeWidth={3} />
                    </span>
                  </div>
                  <p className={`text-[11px] font-bold leading-tight ${t.text}`}>My Moment</p>
                </div>
              )}
            </button>
            {ownMomentCount > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openStudio('text');
                }}
                aria-label="Add another moment"
                className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-[var(--cheza-accent,#007BFF)] text-white flex items-center justify-center shadow-md border border-white/65 hover:scale-105 transition-transform"
              >
                <Plus className="w-3 h-3" strokeWidth={3} />
              </button>
            )}
          </div>

          {/* Quick Create Tiles when strip is quiet */}
          {orderedFriendGroups.length === 0 && !isLoading && (
            <>
              <button
                type="button"
                onClick={() => openStudio('photo')}
                className={`relative w-[82px] h-[126px] shrink-0 rounded-2xl overflow-hidden border ${t.border} flex flex-col items-center justify-center gap-2 text-white transition-transform active:scale-[0.96] hover:opacity-95 shadow-sm`}
                style={{ background: 'linear-gradient(145deg, #0284C7, #4F46E5, #7C3AED)' }}
              >
                <span className="w-[38px] h-[38px] rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center">
                  <Camera className="w-[18px] h-[18px]" />
                </span>
                <span className="text-[12px] font-bold">Photo</span>
              </button>
              <button
                type="button"
                onClick={() => openStudio('text')}
                className={`relative w-[82px] h-[126px] shrink-0 rounded-2xl overflow-hidden border ${t.border} flex flex-col items-center justify-center gap-2 text-white transition-transform active:scale-[0.96] hover:opacity-95 shadow-sm`}
                style={{ background: 'linear-gradient(145deg, #F97316, #E11D48, #C026D3)' }}
              >
                <span className="w-[38px] h-[38px] rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center">
                  <Type className="w-[18px] h-[18px]" />
                </span>
                <span className="text-[12px] font-bold">Text</span>
              </button>
            </>
          )}

          {/* Friends' Live Story Preview Cards */}
          {orderedFriendGroups.map(({ userId, group, unviewedCount, hasUnviewed }) => {
            const latest = group[group.length - 1];
            const avatar =
              latest.avatarUrl || getDefaultAvatarUrl(latest.username || latest.userId);
            const [g1, g2, g3] = getMomentBgGradient(latest.bgColor);
            const thumbUrl = latest.mediaUrl ? thumbUrls[latest.id] : undefined;
            const isVideo = Boolean(latest.mediaType?.startsWith('video/'));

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
                className={`relative w-[92px] h-[126px] shrink-0 rounded-2xl overflow-hidden text-left transition-all active:scale-[0.97] ${
                  hasUnviewed
                    ? 'ring-2 ring-[var(--cheza-accent,#007BFF)] shadow-md'
                    : `border ${t.border} opacity-85 hover:opacity-100`
                }`}
              >
                {thumbUrl ? (
                  <img
                    src={thumbUrl}
                    alt=""
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                ) : (
                  <div
                    className="absolute inset-0 flex items-center justify-center p-2.5"
                    style={{
                      background: isVideo
                        ? 'linear-gradient(145deg, #0F172A, #1E293B, #0369A1)'
                        : `linear-gradient(145deg, ${g1}, ${g2}, ${g3})`,
                    }}
                  >
                    {isVideo ? (
                      <div className="w-8 h-8 rounded-full bg-white/15 backdrop-blur-sm flex items-center justify-center">
                        <Film className="w-4 h-4 text-white" />
                      </div>
                    ) : (
                      <p className="text-[10px] font-semibold text-white/95 text-center line-clamp-3 leading-snug">
                        {latest.text || 'Moment'}
                      </p>
                    )}
                  </div>
                )}

                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(to bottom, rgba(0,0,0,0.4) 0%, transparent 40%, rgba(0,0,0,0.86) 100%)',
                  }}
                />

                <div className="relative h-full flex flex-col justify-between p-2 text-white">
                  <div className="flex items-start justify-between gap-1">
                    <StatusAvatarRing
                      segments={group.map((m) => ({ viewed: Boolean(m.viewedByMe) }))}
                      size={30}
                      isDark
                      avatarUrl={avatar}
                    />
                    <div className="flex items-center gap-1">
                      {latest.audience === 'CLOSE_FRIENDS' && (
                        <span
                          className="w-5 h-5 rounded-full bg-emerald-500/90 flex items-center justify-center shadow-sm"
                          title="Close Friends"
                        >
                          <Star className="w-2.5 h-2.5 text-white fill-white" />
                        </span>
                      )}
                      {hasUnviewed && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--cheza-accent,#007BFF)] text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                          {unviewedCount}
                        </span>
                      )}
                    </div>
                  </div>

                  <div>
                    <p className="text-[11px] font-bold leading-tight truncate">
                      {latest.userName.split(' ')[0]}
                    </p>
                    <p className="text-[10px] text-white/75 tabular-nums mt-0.5 truncate">
                      {formatRelativeTime(latest.createdAt)}
                      {group.length > 1 ? ` · ${group.length}` : ''}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}

          {isLoading && visibleMoments.length === 0 && (
            <div className={`w-[92px] h-[126px] shrink-0 rounded-2xl border ${t.border} ${t.card} flex flex-col items-center justify-center gap-2`}>
              <span className={`w-8 h-8 rounded-full animate-pulse ${t.surface}`} />
              <span className={`w-12 h-2 rounded animate-pulse ${t.surface}`} />
            </div>
          )}
        </div>
      </section>

      {/* Full-Screen Moments Studio Composer */}
      {showComposer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Moment"
          className="fixed inset-0 z-[260] bg-slate-950 text-white flex flex-col overflow-hidden"
        >
          {/* Full-bleed live canvas background */}
          {studioMode === 'text' || !draftMediaPreviewUrl ? (
            <div
              className="absolute inset-0 transition-all duration-300"
              style={{
                background: `linear-gradient(145deg, ${textBg1}, ${textBg2}, ${textBg3})`,
              }}
            />
          ) : draftMediaKind === 'video' && draftVideoPlayable ? (
            <video
              ref={composerVideoRef}
              src={draftMediaPreviewUrl}
              playsInline
              autoPlay
              muted
              loop
              onError={() => {
                setDraftVideoPlayable(false);
                setAutoTrimNotice(
                  draftMediaFile &&
                    (videoDurationSec > MAX_MOMENT_VIDEO_SECONDS ||
                      draftMediaFile.size > MAX_MEDIA_UPLOAD_BYTES)
                    ? `Codec can't be trimmed here. Pick a clip ≤ ${MAX_MOMENT_VIDEO_SECONDS}s under 10 MB.`
                    : 'Preview unavailable, ready to upload.'
                );
              }}
              className="absolute inset-0 w-full h-full object-contain bg-black"
            />
          ) : draftMediaKind === 'video' ? (
            <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-sky-950 flex flex-col items-center justify-center text-center px-6">
              <div className="w-16 h-16 rounded-2xl bg-white/10 flex items-center justify-center mb-3">
                <Film className="w-8 h-8 text-[var(--cheza-accent,#007BFF)]" />
              </div>
              <p className="text-sm font-semibold max-w-xs truncate">
                {draftMediaFile?.name || 'Video selected'}
              </p>
              <p className="text-xs text-white/70 font-mono tabular-nums mt-1">
                {formatFileSize(draftMediaFile?.size || 0)}
              </p>
            </div>
          ) : (
            <img
              src={draftMediaPreviewUrl}
              alt="Moment preview"
              className="absolute inset-0 w-full h-full object-contain bg-black"
            />
          )}

          {/* Top & bottom readability scrims */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-28 z-[1]"
            style={{ background: 'linear-gradient(to bottom, rgba(0,0,0,0.6), transparent)' }}
          />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-60 z-[1]"
            style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.78), transparent)' }}
          />

          {/* Top Bar: Close | Segmented Mode Pills | Audience Toggle */}
          <div className="relative z-10 flex items-center justify-between gap-2 px-4 pt-4 pb-2 max-w-2xl w-full mx-auto">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={resetComposer}
              aria-label="Close studio"
              className="w-10 h-10 rounded-full bg-black/40 hover:bg-black/60 backdrop-blur-md border border-white/15 flex items-center justify-center transition-colors disabled:opacity-40 shrink-0"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="inline-flex items-center p-1 rounded-full bg-black/40 backdrop-blur-md border border-white/15">
              {(['text', 'photo', 'video'] as const).map((m) => {
                const active = studioMode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => switchStudioMode(m)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all disabled:opacity-50 ${
                      active
                        ? 'bg-white/95 text-slate-900 shadow-sm'
                        : 'text-white/85 hover:text-white'
                    }`}
                  >
                    {m === 'text' ? 'Text' : m === 'photo' ? 'Photo' : 'Video'}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={isSubmitting}
              onClick={() =>
                setDraftAudience((a) => (a === 'FRIENDS' ? 'CLOSE_FRIENDS' : 'FRIENDS'))
              }
              title={
                draftAudience === 'CLOSE_FRIENDS'
                  ? `Close Friends (${closeFriendIds.length})`
                  : 'All Friends'
              }
              className={`h-10 px-3 rounded-full backdrop-blur-md border text-xs font-bold flex items-center gap-1.5 transition-all shrink-0 disabled:opacity-50 ${
                draftAudience === 'CLOSE_FRIENDS'
                  ? 'bg-emerald-600/95 border-emerald-300 text-white'
                  : 'bg-black/40 hover:bg-black/60 border-white/15 text-white'
              }`}
            >
              {draftAudience === 'CLOSE_FRIENDS' ? (
                <Star className="w-3.5 h-3.5 fill-white" />
              ) : (
                <Users className="w-3.5 h-3.5" />
              )}
              <span>{draftAudience === 'CLOSE_FRIENDS' ? 'Close' : 'All'}</span>
            </button>
          </div>

          {/* Center Live Stage */}
          <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-5 max-w-2xl w-full mx-auto min-h-0">
            {studioMode === 'text' ? (
              <div className="w-full flex flex-col items-center justify-center">
                <textarea
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value.slice(0, 500))}
                  maxLength={500}
                  rows={5}
                  placeholder="Type a moment…"
                  className={`w-full max-w-lg resize-none bg-transparent text-white placeholder:text-white/55 text-center leading-snug outline-none drop-shadow ${activeFont.className} ${
                    draftText.length > 180
                      ? 'text-xl sm:text-2xl'
                      : draftText.length > 90
                        ? 'text-2xl sm:text-3xl'
                        : 'text-3xl sm:text-4xl'
                  }`}
                />
                {draftText.length >= 380 && (
                  <span className="mt-2 text-xs font-mono tabular-nums text-white/75">
                    {500 - draftText.length}
                  </span>
                )}
              </div>
            ) : !draftMediaPreviewUrl ? (
              <div className="flex flex-col items-center gap-4">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-56 h-44 rounded-3xl bg-black/30 hover:bg-black/45 backdrop-blur-md border border-white/20 flex flex-col items-center justify-center gap-2 transition-transform active:scale-95 shadow-xl"
                >
                  {studioMode === 'video' ? (
                    <Film className="w-8 h-8 text-white" />
                  ) : (
                    <ImagePlus className="w-8 h-8 text-white" />
                  )}
                  <span className="text-sm font-bold">
                    {studioMode === 'video' ? 'Choose video' : 'Choose photo'}
                  </span>
                  <span className="text-[11px] text-white/70">
                    {studioMode === 'video' ? `Up to ${MAX_MOMENT_VIDEO_SECONDS}s · 10 MB` : 'Max 10 MB'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/20 text-xs font-bold transition-colors"
                >
                  <Camera className="w-4 h-4" />
                  <span>{studioMode === 'video' ? 'Record' : 'Camera'}</span>
                </button>
              </div>
            ) : (
              <>
                <div className="w-full flex items-center justify-between gap-2 mb-auto pt-1">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/50 backdrop-blur-md border border-white/15 text-[11px] font-semibold tabular-nums">
                    {draftMediaKind === 'video' ? (
                      <Film className="w-3.5 h-3.5" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {draftMediaKind === 'video' && videoDurationSec > 0
                        ? `${Math.max(1, Math.round(activeClipLength))}s`
                        : draftMediaKind === 'video'
                          ? 'Video'
                          : 'Photo'}
                      {draftMediaFile ? ` · ${formatFileSize(draftMediaFile.size)}` : ''}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {draftMediaKind === 'video' && draftVideoPlayable && videoDurationSec > 0 && (
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => setShowTrimPanel((prev) => !prev)}
                        className={`h-8 px-3 rounded-full backdrop-blur-md border text-[11px] font-bold flex items-center gap-1 transition-colors disabled:opacity-40 ${
                          showTrimPanel
                            ? 'bg-[var(--cheza-accent,#007BFF)] border-white/30 text-white'
                            : 'bg-black/50 hover:bg-black/70 border-white/15 text-white'
                        }`}
                      >
                        <Scissors className="w-3.5 h-3.5" />
                        <span>Trim</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => fileInputRef.current?.click()}
                      className="h-8 px-3 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-md border border-white/15 text-[11px] font-bold transition-colors disabled:opacity-40"
                    >
                      Swap
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={clearDraftMedia}
                      aria-label="Remove media"
                      className="w-8 h-8 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-md border border-white/15 flex items-center justify-center transition-colors disabled:opacity-40"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Circular upload/trim progress overlay */}
                {(trimProgressPct !== null || uploadProgressPct !== null) && (
                  <div className="my-auto">
                    <CircularUploadProgress
                      variant="overlay"
                      theme={theme}
                      percent={uploadProgressPct ?? trimProgressPct ?? 0}
                      label={
                        uploadProgressPct !== null
                          ? draftMediaKind === 'video'
                            ? 'Uploading video…'
                            : 'Uploading photo…'
                          : 'Trimming clip…'
                      }
                      sublabel={draftMediaFile?.name}
                      onCancel={() => trimAbortRef.current?.abort()}
                    />
                  </div>
                )}
              </>
            )}
          </div>

          {/* Bottom Controls Dock */}
          <div className="relative z-10 w-full max-w-2xl mx-auto px-4 pb-5 pt-2 space-y-2.5">
            {composerError && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl bg-rose-950/90 border border-rose-500/50 backdrop-blur-md text-xs text-rose-100">
                <span className="font-medium truncate">{composerError}</span>
                {canPost && (
                  <button
                    type="button"
                    onClick={() => void publishMoment()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-600 hover:bg-rose-500 text-white font-bold shrink-0 transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            )}

            {draftAudience === 'CLOSE_FRIENDS' && !closeFriendIds.length && (
              <p className="text-[11px] font-medium text-amber-300 text-center">
                Add Close Friends in Settings first.
              </p>
            )}

            {autoTrimNotice && draftMediaKind === 'video' && (
              <p className="text-[11px] font-medium text-amber-300 text-center">
                {autoTrimNotice}
              </p>
            )}

            {/* Collapsible Video Trim Drawer */}
            {showTrimPanel &&
              draftMediaKind === 'video' &&
              draftVideoPlayable &&
              videoDurationSec > 0 && (
                <div className="p-3 rounded-2xl bg-black/60 backdrop-blur-md border border-white/15 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold">
                    <span className="flex items-center gap-1.5 text-white">
                      <Scissors className="w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)]" />
                      Trim
                    </span>
                    <span className="font-mono tabular-nums text-white/75">
                      {formatClipTimestamp(trimStartSec)} – {formatClipTimestamp(trimEndSec)} (
                      {Math.max(1, Math.round(activeClipLength))}s / {MAX_MOMENT_VIDEO_SECONDS}s)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="flex items-center justify-between gap-2 text-[11px] text-white/80">
                      <span className="tabular-nums shrink-0">
                        Start {formatClipTimestamp(trimStartSec)}
                      </span>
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
                            setTrimEndSec(
                              Math.min(
                                videoDurationSec,
                                nextStart + Math.min(5, videoDurationSec - nextStart)
                              )
                            );
                          } else if (trimEndSec - nextStart > MAX_MOMENT_VIDEO_SECONDS) {
                            setTrimEndSec(nextStart + MAX_MOMENT_VIDEO_SECONDS);
                          }
                          if (composerVideoRef.current) {
                            composerVideoRef.current.currentTime = nextStart;
                          }
                        }}
                        className="w-full accent-[var(--cheza-accent,#007BFF)]"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 text-[11px] text-white/80">
                      <span className="tabular-nums shrink-0">
                        End {formatClipTimestamp(trimEndSec)}
                      </span>
                      <input
                        type="range"
                        min={Math.min(videoDurationSec, trimStartSec + 1)}
                        max={Math.min(videoDurationSec, trimStartSec + MAX_MOMENT_VIDEO_SECONDS)}
                        step={0.5}
                        value={trimEndSec}
                        disabled={isSubmitting}
                        onChange={(ev) => {
                          const nextEnd = Number(ev.target.value);
                          setTrimEndSec(
                            Math.max(
                              trimStartSec + 1,
                              Math.min(nextEnd, trimStartSec + MAX_MOMENT_VIDEO_SECONDS)
                            )
                          );
                        }}
                        className="w-full accent-[var(--cheza-accent,#007BFF)]"
                      />
                    </label>
                  </div>
                </div>
              )}

            {studioMode === 'text' ? (
              <>
                {/* Quick emoji strip */}
                <div className="flex items-center justify-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                  {QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setDraftText((prev) => (prev + em).slice(0, 500))}
                      className="w-9 h-9 rounded-full bg-white/12 hover:bg-white/25 backdrop-blur-sm flex items-center justify-center text-lg transition-transform active:scale-90 shrink-0"
                    >
                      {em}
                    </button>
                  ))}
                </div>

                {/* Font toggle + Gradient Swatches */}
                <div className="flex items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setFontIdx((i) => (i + 1) % FONT_STYLES.length)}
                    title={`Font: ${activeFont.label}`}
                    className={`h-9 px-3 rounded-full bg-black/45 hover:bg-black/65 border border-white/25 backdrop-blur-md text-sm shrink-0 transition-colors ${activeFont.className}`}
                  >
                    Aa
                  </button>
                  <div
                    className="flex items-center gap-2 overflow-x-auto no-scrollbar"
                    role="radiogroup"
                    aria-label="Background style"
                  >
                    {MOMENT_BG_PRESETS.map((preset) => {
                      const selected = draftBgColor === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setDraftBgColor(preset.id)}
                          aria-label={`${preset.label} background`}
                          aria-pressed={selected}
                          className={`w-8 h-8 rounded-full flex items-center justify-center transition-transform shrink-0 ${
                            selected
                              ? 'ring-2 ring-white ring-offset-2 ring-offset-black/40 scale-110'
                              : 'border border-white/30 hover:scale-105'
                          }`}
                          style={{
                            background: `linear-gradient(135deg, ${preset.gradient[0]}, ${preset.gradient[1]}, ${preset.gradient[2]})`,
                          }}
                        >
                          {selected && <Check className="w-3.5 h-3.5 text-white drop-shadow" strokeWidth={3} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => cameraInputRef.current?.click()}
                  aria-label={studioMode === 'video' ? 'Record video' : 'Take photo'}
                  className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md border border-white/20 flex items-center justify-center shrink-0 transition-colors disabled:opacity-40"
                >
                  <Camera className="w-[19px] h-[19px]" />
                </button>
                <input
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value.slice(0, 500))}
                  maxLength={500}
                  placeholder="Caption…"
                  className="flex-1 min-w-0 h-11 px-4 rounded-full bg-black/45 backdrop-blur-md border border-white/20 text-sm text-white placeholder:text-white/65 outline-none focus:border-white/60"
                />
              </div>
            )}

            {/* Share Moment Button with horizontal progress fill */}
            <button
              type="button"
              onClick={() => void publishMoment()}
              disabled={!canPost}
              className="relative w-full h-12 rounded-2xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white font-bold text-sm flex items-center justify-center gap-2 overflow-hidden shadow-lg transition-all active:scale-[0.99] disabled:opacity-45 disabled:hover:brightness-100"
            >
              {isSubmitting && (
                <span
                  className="absolute inset-y-0 left-0 bg-white/25 transition-all duration-150"
                  style={{
                    width: `${Math.max(10, uploadProgressPct ?? trimProgressPct ?? 25)}%`,
                  }}
                />
              )}
              <span className="relative z-[1] inline-flex items-center gap-2">
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>
                  {uploadProgressPct !== null
                    ? `Posting ${uploadProgressPct}%`
                    : trimProgressPct !== null
                      ? `Trimming ${trimProgressPct}%`
                      : 'Share Moment'}
                </span>
              </span>
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept={mediaAccept}
            className="hidden"
            onChange={(event) => {
              void handleMediaSelect(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept={studioMode === 'video' ? 'video/*' : 'image/*'}
            capture="environment"
            className="hidden"
            onChange={(event) => {
              void handleMediaSelect(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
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
          <div
            className="absolute inset-x-0 top-0 z-10 p-3 sm:p-5 bg-gradient-to-b from-black/85 via-black/45 to-transparent"
            onPointerDown={(ev) => ev.stopPropagation()}
          >
            <div className="max-w-xl mx-auto">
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
                  className="w-10 h-10 rounded-full object-cover shrink-0 ring-2 ring-white/25"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-sm font-bold truncate">{activeMoment.userName}</p>
                    <span className="text-[11px] text-white/75 shrink-0 tabular-nums">
                      · {formatRelativeTime(activeMoment.createdAt)}
                    </span>
                    {isViewerPaused && (
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-300 ml-1 shrink-0">
                        Paused
                      </span>
                    )}
                  </div>
                  {activeMoment.repostedFromName && (
                    <p className="text-[11px] text-white/80 flex items-center gap-1 truncate">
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

                <button
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setIsViewerPaused((prev) => !prev);
                  }}
                  aria-label={isViewerPaused ? 'Resume status' : 'Pause status'}
                  className="min-w-[44px] min-h-[44px] rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
                >
                  {isViewerPaused ? <Play className="w-4 h-4 fill-white" /> : <Pause className="w-4 h-4" />}
                </button>

                {activeIsVideo && viewerMediaUrl && (
                  <button
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setIsVideoMuted((prev) => !prev);
                    }}
                    aria-label={isVideoMuted ? 'Unmute video' : 'Mute video'}
                    className="min-w-[44px] min-h-[44px] rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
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
                    className="min-w-[44px] min-h-[44px] rounded-full bg-white/15 hover:bg-rose-500/75 flex items-center justify-center"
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
                  className="min-w-[44px] min-h-[44px] rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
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
                className="max-w-full max-h-full rounded-2xl object-contain"
              />
            ) : viewerMediaUrl ? (
              <img
                src={viewerMediaUrl}
                alt="Status media"
                className="max-w-full max-h-full object-contain rounded-2xl"
              />
            ) : (
              (() => {
                const [g1, g2, g3] = getMomentBgGradient(activeMoment.bgColor);
                return (
                  <div
                    className="w-full min-h-[50dvh] rounded-3xl flex items-center justify-center p-8 shadow-2xl border border-white/15"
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
              <div className="pointer-events-none absolute bottom-6 left-6 right-6 rounded-2xl bg-black/65 backdrop-blur-md px-4 py-2.5 text-center border border-white/10">
                <p className="text-sm sm:text-base font-medium leading-snug break-words">{activeMoment.text}</p>
              </div>
            )}

            {reactionPulseEmoji && !activeIsMine && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-10">
                <div className="p-4 rounded-full bg-black/35 backdrop-blur-sm animate-bounce">
                  <span className="text-5xl leading-none">{reactionPulseEmoji}</span>
                </div>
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
              className="absolute left-2 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/35 hover:bg-black/60 flex items-center justify-center text-white disabled:opacity-20 transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                advanceToNextMoment();
              }}
              aria-label="Next status"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/35 hover:bg-black/60 flex items-center justify-center text-white transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {/* Bottom Controls: Reactions, Save, Repost, Reply, Viewers */}
          <div
            className="absolute inset-x-0 bottom-0 z-10 p-3 sm:p-5 space-y-2.5 bg-gradient-to-t from-black/95 via-black/80 to-transparent"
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
                    className={`min-w-[44px] min-h-[44px] px-2.5 rounded-full flex items-center justify-center text-lg transition-transform active:scale-90 ${
                      activeMoment.myReaction === emoji
                        ? 'bg-white/30 ring-2 ring-white scale-105'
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
                aria-label="Save moment"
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
                  aria-label="Repost moment"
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
                  aria-label={`${activeMoment.viewCount || 0} views`}
                  className="min-h-[44px] px-4 rounded-full bg-white/15 hover:bg-white/25 text-xs font-semibold flex items-center gap-2 tabular-nums"
                >
                  <Eye className="w-4 h-4" />
                  <span>
                    {activeMoment.viewCount || 0}{' '}
                    {(activeMoment.viewCount || 0) === 1 ? 'view' : 'views'}
                  </span>
                  {viewersReactionSummary.length > 0 && (
                    <span className="text-white/80">
                      · {viewersReactionSummary.slice(0, 3).map(([em]) => em).join(' ')}
                    </span>
                  )}
                </button>
              )}
            </div>

            {!activeIsMine && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void replyToMoment();
                }}
                className="max-w-xl mx-auto space-y-1.5"
              >
                <div className="flex items-center gap-2">
                  <input
                    value={replyText}
                    onChange={(event) => setReplyText(event.target.value)}
                    onFocus={() => setIsViewerPaused(true)}
                    onBlur={() => setIsViewerPaused(false)}
                    maxLength={500}
                    placeholder={`Reply to ${activeMoment.userName.split(' ')[0]}…`}
                    aria-label="Reply privately"
                    className="flex-1 min-w-0 h-11 px-4 rounded-full bg-white/15 border border-white/30 text-sm text-white placeholder:text-white/65 outline-none focus:border-white"
                  />
                  <button
                    type="submit"
                    disabled={!replyText.trim() || isSendingReply}
                    aria-label="Send reply"
                    className="w-11 h-11 rounded-full bg-[var(--cheza-accent,#007BFF)] text-white flex items-center justify-center disabled:opacity-50 shrink-0"
                  >
                    {isSendingReply ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  </button>
                </div>
              </form>
            )}

            <p className="text-center text-[10px] text-white/70 flex items-center justify-center gap-1.5">
              {activeMoment.audience === 'CLOSE_FRIENDS' ? (
                <LockKeyhole className="w-3 h-3" />
              ) : (
                <Eye className="w-3 h-3" />
              )}
              <span>{activeMoment.audience === 'CLOSE_FRIENDS' ? 'Close' : 'All'}</span>
              <span>·</span>
              <span>{Math.max(0, Math.ceil((activeMoment.expiresAt - Date.now()) / 3_600_000))}h left</span>
            </p>
          </div>

          {/* Owner Viewers & Reactions Analytics Sheet */}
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
                <div className="flex items-center justify-between px-4 py-3.5 border-b border-black/10 dark:border-white/10">
                  <div>
                    <div className="flex items-center gap-2">
                      <Eye className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                      <h4 className="text-sm font-bold tabular-nums">
                        Viewed by {viewersList.length}
                      </h4>
                    </div>
                    {viewersReactionSummary.length > 0 && (
                      <p className={`text-xs mt-1 tabular-nums ${t.muted}`}>
                        {viewersReactionSummary.map(([em, count]) => `${em} ${count}`).join('  ·  ')}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowViewersSheet(false)}
                    aria-label="Close viewers"
                    className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center ${t.muted}`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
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
                        className={`flex items-center gap-3 px-3 py-2.5 rounded-xl ${t.surface}`}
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
                    className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center ${t.muted}`}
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

                <div className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl ${t.surface} border ${t.border}`}>
                  <button
                    type="button"
                    onClick={() => setRepostAudience('FRIENDS')}
                    className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      repostAudience === 'FRIENDS'
                        ? 'bg-[var(--cheza-accent,#007BFF)] text-white shadow-sm'
                        : t.muted
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>All Friends</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRepostAudience('CLOSE_FRIENDS')}
                    className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      repostAudience === 'CLOSE_FRIENDS'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : t.muted
                    }`}
                  >
                    <Star className="w-3.5 h-3.5" />
                    <span>Close Friends</span>
                  </button>
                </div>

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
