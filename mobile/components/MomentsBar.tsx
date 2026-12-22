import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Video, ResizeMode } from 'expo-av';
import * as FileSystem from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Film,
  Image as ImageIcon,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Send,
  Star,
  Trash2,
  Type,
  Users,
  X as XIcon,
} from 'lucide-react-native';
import { Image as ExpoImage } from 'expo-image';
import { getApiBase } from '@shared/services/apiClient';
import type { Moment, MomentAudience, MomentReplyMeta, MomentViewer } from '@shared/types';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useWS } from '../hooks/useWS';
import {
  getCachedMomentsList,
  hydrateMomentsListFromDisk,
  setCachedMomentsList,
} from '../services/roomCache';
import {
  extFromUri,
  normalizeUploadMime,
  readFileAsBytes,
  uploadFileBinary,
  uploadRaw,
} from '../utils/binary';

export const MOMENT_REACTIONS = ['\u2764\uFE0F', '\uD83D\uDE02', '\uD83D\uDE2E', '\uD83D\uDE4C', '\uD83D\uDD25'];
const QUICK_EMOJIS = ['\uD83D\uDD25', '\u2764\uFE0F', '\uD83D\uDE02', '\u2728', '\uD83D\uDE4C', '\uD83D\uDE0D', '\uD83C\uDF89', '\uD83D\uDCAF'];
const STATIC_DURATION_MS = 6500;
const MAX_MEDIA_BYTES = 10 * 1024 * 1024; // Must match server MAX_UPLOAD_BYTES
const MAX_VIDEO_SECONDS = 30;
const REFRESH_THROTTLE_MS = 5_000;

const ALLOWED_MOMENT_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

// Mirrors web MOMENT_BG_PRESETS so text moments look identical across web & mobile
const BG_PRESETS = [
  { id: 'aurora', label: 'Aurora', gradient: ['#4F46E5', '#C026D3', '#F43F5E'] as const },
  { id: 'sunset', label: 'Sunset', gradient: ['#F97316', '#EF4444', '#DB2777'] as const },
  { id: 'ocean', label: 'Ocean', gradient: ['#0284C7', '#0D9488', '#10B981'] as const },
  { id: 'midnight', label: 'Midnight', gradient: ['#0F172A', '#1E293B', '#334155'] as const },
  { id: 'forest', label: 'Savanna', gradient: ['#15803D', '#0F766E', '#047857'] as const },
  { id: 'royal', label: 'Gold', gradient: ['#7C3AED', '#9333EA', '#D97706'] as const },
] as const;

const FONT_STYLES = [
  { id: 'bold', label: 'Bold', weight: '800' as const, family: undefined },
  { id: 'clean', label: 'Clean', weight: '500' as const, family: undefined },
  { id: 'serif', label: 'Serif', weight: '700' as const, family: Platform.select({ ios: 'Georgia', android: 'serif', default: 'serif' }) },
  { id: 'mono', label: 'Mono', weight: '700' as const, family: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }) },
] as const;

function getMomentGradient(bgColor?: string): readonly [string, string, string] {
  const preset = BG_PRESETS.find((p) => p.id === bgColor);
  if (preset) return preset.gradient;
  return BG_PRESETS[0].gradient;
}

function GradientBackdrop({
  colors,
  id,
  borderRadius = 0,
}: {
  colors: readonly [string, string, string];
  id: string;
  borderRadius?: number;
}) {
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '_');
  return (
    <Svg
      style={[StyleSheet.absoluteFillObject, borderRadius ? { borderRadius } : null]}
      width="100%"
      height="100%"
      preserveAspectRatio="none"
    >
      <Defs>
        <LinearGradient id={safeId} x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor={colors[0]} />
          <Stop offset="52%" stopColor={colors[1]} />
          <Stop offset="100%" stopColor={colors[2]} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" rx={borderRadius} ry={borderRadius} fill={`url(#${safeId})`} />
    </Svg>
  );
}

interface MomentsBarProps {
  token: string | null;
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatarUrl?: string;
}

interface MomentGroup {
  userId: string;
  userName: string;
  username?: string;
  avatarUrl?: string;
  moments: Moment[];
  isMine: boolean;
  hasUnviewed: boolean;
  unviewedCount: number;
}

type StudioMode = 'text' | 'photo' | 'video';

interface PickedMedia {
  uri: string;
  mimeType: string;
  name: string;
  isVideo: boolean;
  sizeBytes?: number;
  durationSec?: number;
}

function resolveUrl(url?: string): string | undefined {
  if (!url) return undefined;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('file://')) return url;
  if (url.startsWith('/')) return `${getApiBase()}${url}`;
  return url;
}

function timeAgo(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function MomentsBar({
  token,
  currentUserId,
  currentUserName,
  currentUserAvatarUrl,
}: MomentsBarProps) {
  const { theme, accent } = useTheme();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  const [moments, setMoments] = useState<Moment[]>(() => getCachedMomentsList(currentUserId));
  const [loading, setLoading] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [groupIdx, setGroupIdx] = useState(0);
  const [momentIdx, setMomentIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [localMediaUri, setLocalMediaUri] = useState<string | null>(null);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [viewers, setViewers] = useState<MomentViewer[] | null>(null);
  const [viewersLoading, setViewersLoading] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [createInitialMode, setCreateInitialMode] = useState<StudioMode>('text');
  const [replyDraft, setReplyDraft] = useState('');
  const [replySending, setReplySending] = useState(false);
  const [reactionBanner, setReactionBanner] = useState<string | null>(null);
  const recordedViews = useRef<Set<string>>(new Set());
  const lastRefreshRef = useRef(0);
  const reactionPop = useRef(new Animated.Value(1)).current;

  // Instant disk hydration on cold start
  useEffect(() => {
    let active = true;
    if (!currentUserId) return;
    const mem = getCachedMomentsList(currentUserId);
    if (mem.length > 0) {
      setMoments(mem);
      return;
    }
    hydrateMomentsListFromDisk(currentUserId).then((cached) => {
      if (!active || cached.length === 0) return;
      setMoments((prev) => (prev.length === 0 ? cached : prev));
    });
    return () => {
      active = false;
    };
  }, [currentUserId]);

  const authHeaders = useMemo(
    () => ({
      Authorization: `Bearer ${token ?? ''}`,
      'X-Requested-With': 'ChezaDM',
    }),
    [token]
  );

  const refresh = useCallback(
    async (force = false) => {
      if (!token) return;
      const now = Date.now();
      if (!force && now - lastRefreshRef.current < REFRESH_THROTTLE_MS) return;
      lastRefreshRef.current = now;
      setLoading(true);
      try {
        const res = await fetch(`${getApiBase()}/api/moments`, { headers: authHeaders });
        if (!res.ok) return;
        const data = await res.json();
        const list: Moment[] = Array.isArray(data?.moments)
          ? data.moments
          : Array.isArray(data)
            ? data
            : [];
        setMoments(list);
        setCachedMomentsList(list, currentUserId);
      } catch {
        // keep last known cached list
      } finally {
        setLoading(false);
      }
    },
    [token, authHeaders, currentUserId]
  );

  useFocusEffect(
    useCallback(() => {
      void refresh(false);
    }, [refresh])
  );

  useWS('AUTH_OK', useCallback(() => {
    void refresh(true);
  }, [refresh]));

  useWS('MOMENTS_UPDATED', useCallback(() => {
    void refresh(true);
  }, [refresh]));

  useWS('MOMENT_REACTION', useCallback(() => {
    void refresh(true);
  }, [refresh]));

  const openStudio = useCallback((mode: StudioMode = 'text') => {
    setCreateInitialMode(mode);
    setShowCreate(true);
  }, []);

  const groups = useMemo<MomentGroup[]>(() => {
    const map = new Map<string, MomentGroup>();
    for (const m of moments) {
      const existing = map.get(m.userId);
      const group: MomentGroup = existing ?? {
        userId: m.userId,
        userName: m.userName,
        username: m.username,
        avatarUrl: m.avatarUrl,
        moments: [],
        isMine: m.userId === currentUserId,
        hasUnviewed: false,
        unviewedCount: 0,
      };
      group.moments.push(m);
      if (!m.viewedByMe && m.userId !== currentUserId) {
        group.hasUnviewed = true;
        group.unviewedCount += 1;
      }
      map.set(m.userId, group);
    }
    const all = Array.from(map.values());
    for (const g of all) {
      g.moments.sort((a, b) => a.createdAt - b.createdAt);
    }
    all.sort((a, b) => {
      if (a.isMine !== b.isMine) return a.isMine ? -1 : 1;
      if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
      const aLatest = a.moments[a.moments.length - 1]?.createdAt ?? 0;
      const bLatest = b.moments[b.moments.length - 1]?.createdAt ?? 0;
      return bLatest - aLatest;
    });
    return all;
  }, [moments, currentUserId]);

  const currentGroup = groups[Math.min(groupIdx, Math.max(0, groups.length - 1))];
  const currentMoment =
    currentGroup?.moments[Math.min(momentIdx, Math.max(0, (currentGroup?.moments.length ?? 1) - 1))];
  const isOwnCurrent = Boolean(currentMoment && currentMoment.userId === currentUserId);

  const durationMs = useMemo(() => {
    if (!currentMoment) return STATIC_DURATION_MS;
    if (currentMoment.mediaType?.startsWith('video') && currentMoment.durationSec) {
      return Math.min(60000, Math.max(3000, currentMoment.durationSec * 1000));
    }
    return STATIC_DURATION_MS;
  }, [currentMoment]);

  const closeViewer = useCallback(() => {
    setViewerOpen(false);
    setViewers(null);
    setPaused(false);
    setReplyDraft('');
    setReactionBanner(null);
    void refresh(false);
  }, [refresh]);

  const advance = useCallback(() => {
    if (!currentGroup) return;
    if (momentIdx < currentGroup.moments.length - 1) {
      setMomentIdx(momentIdx + 1);
    } else if (groupIdx < groups.length - 1) {
      setGroupIdx(groupIdx + 1);
      setMomentIdx(0);
    } else {
      closeViewer();
    }
  }, [currentGroup, momentIdx, groupIdx, groups.length, closeViewer]);

  const goBack = useCallback(() => {
    if (momentIdx > 0) {
      setMomentIdx(momentIdx - 1);
    } else if (groupIdx > 0) {
      setGroupIdx(groupIdx - 1);
      const prev = groups[groupIdx - 1];
      setMomentIdx(Math.max(0, prev.moments.length - 1));
    }
  }, [momentIdx, groupIdx, groups]);

  // Auto-advance progress for images & text
  useEffect(() => {
    if (
      !viewerOpen ||
      paused ||
      viewers !== null ||
      Boolean(replyDraft.trim()) ||
      replySending ||
      !currentMoment
    ) {
      return;
    }
    if (currentMoment.mediaType?.startsWith('video')) return;
    setProgress(0);
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const p = (Date.now() - startedAt) / durationMs;
      if (p >= 1) {
        clearInterval(timer);
        advance();
      } else {
        setProgress(p);
      }
    }, 50);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerOpen, currentMoment?.id, durationMs, paused, viewers !== null, Boolean(replyDraft.trim()), replySending]);

  // Record view once + download media with auth headers
  useEffect(() => {
    if (!viewerOpen || !currentMoment) return;
    const m = currentMoment;
    setReactionBanner(null);
    if (m.userId !== currentUserId && !recordedViews.current.has(m.id)) {
      recordedViews.current.add(m.id);
      void fetch(`${getApiBase()}/api/moments/${encodeURIComponent(m.id)}/view`, {
        method: 'POST',
        headers: authHeaders,
      }).catch(() => undefined);
    }
    setLocalMediaUri(null);
    if (!m.mediaUrl) return;
    let cancelled = false;
    const ext = extFromUri(
      resolveUrl(m.mediaUrl) ?? 'moment.jpg',
      m.mediaType?.includes('video') ? 'mp4' : 'jpg'
    );
    const dest = `${FileSystem.cacheDirectory ?? ''}moment_${m.id}.${ext}`;
    (async () => {
      setMediaLoading(true);
      try {
        const info = await FileSystem.getInfoAsync(dest);
        if (!info.exists) {
          await FileSystem.downloadAsync(resolveUrl(m.mediaUrl) ?? '', dest, {
            headers: authHeaders,
          });
        }
        if (!cancelled) setLocalMediaUri(dest);
      } catch {
        if (!cancelled) setLocalMediaUri(resolveUrl(m.mediaUrl) ?? null);
      } finally {
        if (!cancelled) setMediaLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerOpen, currentMoment?.id]);

  const openViewer = (gIdx: number) => {
    const g = groups[gIdx];
    const firstUnviewed = g && !g.isMine ? g.moments.findIndex((m) => !m.viewedByMe) : 0;
    setGroupIdx(gIdx);
    setMomentIdx(firstUnviewed >= 0 ? firstUnviewed : 0);
    setProgress(0);
    setPaused(false);
    setReplyDraft('');
    setReactionBanner(null);
    setViewerOpen(true);
  };

  const sendReaction = async (emoji: string) => {
    if (!currentMoment || !token) return;
    const prev = currentMoment.myReaction;
    const removing = prev === emoji;
    if (!removing) {
      reactionPop.setValue(0.75);
      Animated.spring(reactionPop, {
        toValue: 1,
        friction: 4,
        tension: 180,
        useNativeDriver: true,
      }).start();
    }
    setReactionBanner(removing ? null : emoji);
    setMoments((list) =>
      list.map((m) => {
        if (m.id !== currentMoment.id) return m;
        const reactions = { ...m.reactions };
        if (prev) reactions[prev] = Math.max(0, (reactions[prev] ?? 1) - 1);
        if (prev !== emoji) reactions[emoji] = (reactions[emoji] ?? 0) + 1;
        return { ...m, reactions, myReaction: removing ? undefined : emoji };
      })
    );
    try {
      const res = await fetch(
        `${getApiBase()}/api/moments/${encodeURIComponent(currentMoment.id)}/reactions`,
        {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ emoji }),
        }
      );
      if (!res.ok) throw new Error('reaction failed');
    } catch {
      setReactionBanner(null);
      void refresh(true);
    }
  };

  const sendReply = async () => {
    if (!currentMoment || isOwnCurrent || !token || replySending) return;
    const text = replyDraft.trim();
    if (!text) return;
    setReplySending(true);
    try {
      const chatRes = await fetch(
        `${getApiBase()}/api/friends/${encodeURIComponent(currentMoment.userId)}/chat`,
        {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }
      );
      const chatData = await chatRes.json().catch(() => ({}));
      const roomId = chatData?.room?.id as string | undefined;
      if (!chatRes.ok || !roomId) {
        throw new Error(chatData?.error || 'Could not open chat.');
      }

      const momentReply: MomentReplyMeta = {
        momentId: currentMoment.id,
        authorId: currentMoment.userId,
        authorName: currentMoment.userName,
        authorUsername: currentMoment.username,
        text: currentMoment.text ? currentMoment.text.trim().slice(0, 180) : undefined,
        bgColor: currentMoment.bgColor,
        mediaKind: currentMoment.mediaType?.startsWith('video')
          ? 'video'
          : currentMoment.mediaUrl
            ? 'image'
            : 'text',
        mediaUrl: currentMoment.mediaUrl || undefined,
      };

      const msgRes = await fetch(
        `${getApiBase()}/api/rooms/${encodeURIComponent(roomId)}/messages`,
        {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: text,
            messageType: 'TEXT',
            meta: { momentReply },
          }),
        }
      );
      const msgData = await msgRes.json().catch(() => ({}));
      if (!msgRes.ok || !msgData?.message) {
        throw new Error(msgData?.error || 'Could not send reply.');
      }

      setReplyDraft('');
      setPaused(false);
      showToast({
        kind: 'success',
        title: 'Sent',
        body: `Replied to ${currentMoment.userName.split(' ')[0]}`,
        roomId,
      });
    } catch (err) {
      Alert.alert(
        'Reply failed',
        err instanceof Error ? err.message : 'Please try again.'
      );
    } finally {
      setReplySending(false);
    }
  };

  const loadViewers = async () => {
    if (!currentMoment || !token) return;
    setViewersLoading(true);
    setViewers([]);
    try {
      const res = await fetch(
        `${getApiBase()}/api/moments/${encodeURIComponent(currentMoment.id)}/views`,
        { headers: authHeaders }
      );
      const data = res.ok ? await res.json() : null;
      setViewers(Array.isArray(data?.viewers) ? data.viewers : Array.isArray(data) ? data : []);
    } catch {
      setViewers([]);
    } finally {
      setViewersLoading(false);
    }
  };

  const deleteCurrent = () => {
    if (!currentMoment || !token) return;
    Alert.alert('Delete moment?', 'Removes it for everyone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await fetch(
              `${getApiBase()}/api/moments/${encodeURIComponent(currentMoment.id)}`,
              { method: 'DELETE', headers: authHeaders }
            );
            if (!res.ok) throw new Error('delete failed');
            setMoments((list) => {
              const next = list.filter((m) => m.id !== currentMoment.id);
              setCachedMomentsList(next, currentUserId);
              return next;
            });
            if (currentGroup && currentGroup.moments.length <= 1) closeViewer();
            else void refresh(true);
          } catch {
            Alert.alert('Could not delete', 'Please try again.');
          }
        },
      },
    ]);
  };

  const repostCurrent = async () => {
    if (!currentMoment || !token) return;
    try {
      const res = await fetch(
        `${getApiBase()}/api/moments/${encodeURIComponent(currentMoment.id)}/repost`,
        {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }
      );
      if (!res.ok) throw new Error('repost failed');
      showToast({
        kind: 'success',
        title: 'Reposted',
        body: `Added to your Moments`,
      });
      void refresh(true);
    } catch {
      Alert.alert('Could not repost', 'This moment may have expired.');
    }
  };

  const handleCreated = useCallback(
    (created?: Moment) => {
      setShowCreate(false);
      if (created) {
        setMoments((prev) => {
          const next = [...prev.filter((m) => m.id !== created.id), created];
          setCachedMomentsList(next, currentUserId);
          return next;
        });
      }
      showToast({ kind: 'success', title: 'Moment live', body: 'Visible for 24h' });
      void refresh(true);
    },
    [currentUserId, refresh, showToast]
  );

  const myGroup = groups.find((g) => g.isMine);
  const myLatest = myGroup?.moments[myGroup.moments.length - 1];
  const myTotalViews = (myGroup?.moments ?? []).reduce((s, m) => s + (m.viewCount ?? 0), 0);
  const myTotalReactions = (myGroup?.moments ?? []).reduce(
    (s, m) => s + Object.values(m.reactions ?? {}).reduce((a, b) => a + (Number(b) || 0), 0),
    0
  );
  const friendGroups = groups.filter((g) => !g.isMine);
  const unviewedFriendsCount = friendGroups.filter((g) => g.hasUnviewed).length;

  const currentReactionSummary = useMemo(() => {
    if (!currentMoment) return [];
    return Object.entries(currentMoment.reactions ?? {})
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
  }, [currentMoment]);

  return (
    <View style={[styles.sectionWrap, { borderBottomColor: theme.border }]}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionHeaderLeft}>
          <Text style={[styles.sectionTitle, { color: theme.muted }]}>MOMENTS</Text>
          {unviewedFriendsCount > 0 ? (
            <View style={[styles.newCountDot, { backgroundColor: accent.hex }]}>
              <Text style={styles.newCountText}>{unviewedFriendsCount}</Text>
            </View>
          ) : null}
        </View>
        <TouchableOpacity
          onPress={() => openStudio('text')}
          style={[styles.newBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
          activeOpacity={0.8}
        >
          <Plus color={accent.hex} size={13} strokeWidth={2.75} />
          <Text style={[styles.newBtnText, { color: theme.text }]}>Add</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={styles.barRow}
      >
        {/* Own Moment Card */}
        <View style={styles.cardWrap}>
          <TouchableOpacity
            style={[
              styles.storyCard,
              {
                borderColor: myGroup ? accent.hex : theme.border,
                borderWidth: myGroup ? 2 : 1,
                backgroundColor: myGroup ? '#0F172A' : theme.surface,
              },
            ]}
            onPress={() => {
              if (myGroup) openViewer(groups.indexOf(myGroup));
              else openStudio('text');
            }}
            activeOpacity={0.86}
          >
            {myGroup && myLatest ? (
              <>
                {myLatest.mediaUrl && !myLatest.mediaType?.startsWith('video') ? (
                  <ExpoImage
                    source={{ uri: resolveUrl(myLatest.mediaUrl), headers: authHeaders }}
                    style={StyleSheet.absoluteFillObject}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : myLatest.mediaType?.startsWith('video') ? (
                  <View style={[StyleSheet.absoluteFillObject, styles.cardFallbackStage, { backgroundColor: '#0F172A' }]}>
                    <Film color="rgba(255,255,255,0.9)" size={24} />
                  </View>
                ) : (
                  <View style={[StyleSheet.absoluteFillObject, styles.cardFallbackStage]}>
                    <GradientBackdrop colors={getMomentGradient(myLatest.bgColor)} id={`my_${myLatest.id}`} />
                    <Text style={styles.cardSnippet} numberOfLines={3}>
                      {myLatest.text || 'Moment'}
                    </Text>
                  </View>
                )}
                <View style={styles.cardScrim} />
                <View style={styles.cardInner}>
                  <View style={styles.cardTopRow}>
                    <View style={[styles.cardAvatarRing, { borderColor: '#ffffff' }]}>
                      {resolveUrl(currentUserAvatarUrl || myGroup.avatarUrl) ? (
                        <ExpoImage
                          source={{ uri: resolveUrl(currentUserAvatarUrl || myGroup.avatarUrl) }}
                          style={styles.cardAvatar}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                        />
                      ) : (
                        <View style={[styles.cardAvatarFallback, { backgroundColor: accent.hex }]}>
                          <Text style={styles.cardAvatarInitial}>
                            {(currentUserName ?? 'Y').slice(0, 1).toUpperCase()}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                  <View>
                    <Text style={styles.cardName} numberOfLines={1}>You</Text>
                    <Text style={styles.cardMeta} numberOfLines={1}>
                      {myTotalViews}
                      {myTotalReactions > 0 ? ` · ${myTotalReactions}` : ''} {myTotalViews === 1 ? 'view' : 'views'}
                    </Text>
                  </View>
                </View>
              </>
            ) : (
              <View style={styles.addCardInner}>
                <View style={styles.addAvatarBox}>
                  {resolveUrl(currentUserAvatarUrl) ? (
                    <ExpoImage
                      source={{ uri: resolveUrl(currentUserAvatarUrl) }}
                      style={styles.addAvatar}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <View style={[styles.addAvatarFallback, { backgroundColor: accent.hex }]}>
                      <Text style={styles.addAvatarInitial}>
                        {(currentUserName ?? 'Y').slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={[styles.plusBadge, { backgroundColor: accent.hex, borderColor: theme.surface }]}>
                    <Plus color="#ffffff" size={11} strokeWidth={3} />
                  </View>
                </View>
                <Text style={[styles.addCardTitle, { color: theme.text }]} numberOfLines={1}>
                  My Moment
                </Text>
              </View>
            )}
          </TouchableOpacity>
          {myGroup ? (
            <TouchableOpacity
              onPress={() => openStudio('text')}
              style={[styles.cardQuickAddBtn, { backgroundColor: accent.hex }]}
              hitSlop={8}
              activeOpacity={0.85}
            >
              <Plus color="#ffffff" size={13} strokeWidth={3} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Quick Create Tiles when strip is quiet */}
        {friendGroups.length === 0 && !loading ? (
          <>
            <TouchableOpacity
              onPress={() => openStudio('photo')}
              activeOpacity={0.86}
              style={[styles.quickTile, { borderColor: theme.border }]}
            >
              <GradientBackdrop colors={['#0284C7', '#4F46E5', '#7C3AED']} id="quick_photo" borderRadius={16} />
              <View style={styles.quickTileIconWrap}>
                <Camera color="#ffffff" size={18} />
              </View>
              <Text style={styles.quickTileLabel}>Photo</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => openStudio('text')}
              activeOpacity={0.86}
              style={[styles.quickTile, { borderColor: theme.border }]}
            >
              <GradientBackdrop colors={['#F97316', '#E11D48', '#C026D3']} id="quick_text" borderRadius={16} />
              <View style={styles.quickTileIconWrap}>
                <Type color="#ffffff" size={18} />
              </View>
              <Text style={styles.quickTileLabel}>Text</Text>
            </TouchableOpacity>
          </>
        ) : null}

        {loading && moments.length === 0 ? (
          <View style={[styles.storyCard, styles.loadingCard, { borderColor: theme.border, backgroundColor: theme.card }]}>
            <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: theme.border, opacity: 0.45, marginBottom: 8 }} />
            <View style={{ width: 46, height: 7, borderRadius: 4, backgroundColor: theme.border, opacity: 0.45 }} />
          </View>
        ) : null}

        {/* Friends' Moment Cards */}
        {friendGroups.map((g) => {
          const gIdx = groups.indexOf(g);
          const latest = g.moments[g.moments.length - 1];
          const isVideo = Boolean(latest?.mediaType?.startsWith('video'));
          return (
            <TouchableOpacity
              key={g.userId}
              style={[
                styles.storyCard,
                {
                  borderColor: g.hasUnviewed ? accent.hex : theme.border,
                  borderWidth: g.hasUnviewed ? 2 : 1,
                  opacity: g.hasUnviewed ? 1 : 0.82,
                },
              ]}
              onPress={() => openViewer(gIdx)}
              activeOpacity={0.86}
            >
              {latest?.mediaUrl && !isVideo ? (
                <ExpoImage
                  source={{ uri: resolveUrl(latest.mediaUrl), headers: authHeaders }}
                  style={StyleSheet.absoluteFillObject}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              ) : isVideo ? (
                <View style={[StyleSheet.absoluteFillObject, styles.cardFallbackStage, { backgroundColor: '#0F172A' }]}>
                  <Film color="rgba(255,255,255,0.88)" size={24} />
                </View>
              ) : (
                <View style={[StyleSheet.absoluteFillObject, styles.cardFallbackStage]}>
                  <GradientBackdrop colors={getMomentGradient(latest?.bgColor)} id={`fr_${latest?.id || g.userId}`} />
                  <Text style={styles.cardSnippet} numberOfLines={3}>
                    {latest?.text || 'Moment'}
                  </Text>
                </View>
              )}
              <View style={styles.cardScrim} />
              <View style={styles.cardInner}>
                <View style={styles.cardTopRow}>
                  <View
                    style={[
                      styles.cardAvatarRing,
                      { borderColor: g.hasUnviewed ? accent.hex : 'rgba(255,255,255,0.55)' },
                    ]}
                  >
                    {resolveUrl(g.avatarUrl) ? (
                      <ExpoImage
                        source={{ uri: resolveUrl(g.avatarUrl) }}
                        style={styles.cardAvatar}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <View style={[styles.cardAvatarFallback, { backgroundColor: '#0EA5E9' }]}>
                        <Text style={styles.cardAvatarInitial}>
                          {g.userName.slice(0, 1).toUpperCase()}
                        </Text>
                      </View>
                    )}
                  </View>
                  <View style={styles.cardBadgeRow}>
                    {latest?.audience === 'CLOSE_FRIENDS' ? (
                      <View style={styles.closeFriendBadge}>
                        <Star color="#ffffff" fill="#ffffff" size={9} />
                      </View>
                    ) : null}
                    {g.hasUnviewed ? (
                      <View style={[styles.unviewedCountBadge, { backgroundColor: accent.hex }]}>
                        <Text style={styles.unviewedCountText}>{g.unviewedCount}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
                <View>
                  <Text style={styles.cardName} numberOfLines={1}>
                    {g.userName.split(' ')[0]}
                  </Text>
                  <Text style={styles.cardMeta} numberOfLines={1}>
                    {latest ? timeAgo(latest.createdAt) : ''}
                    {g.moments.length > 1 ? ` · ${g.moments.length}` : ''}
                  </Text>
                </View>
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* ============================ Viewer ============================ */}
      <Modal visible={viewerOpen} animationType="fade" onRequestClose={closeViewer} statusBarTranslucent>
        <KeyboardAvoidingView
          style={[styles.viewerRoot, { paddingTop: insets.top }]}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          {currentMoment ? (
            <>
              <View style={styles.segmentsRow}>
                {currentGroup.moments.map((m, i) => (
                  <View key={m.id} style={styles.segmentTrack}>
                    <View
                      style={[
                        styles.segmentFill,
                        {
                          width:
                            i < momentIdx
                              ? '100%'
                              : i === momentIdx
                                ? `${Math.round(progress * 100)}%`
                                : '0%',
                        },
                      ]}
                    />
                  </View>
                ))}
              </View>

              <View style={styles.viewerHeader}>
                <Pressable onPress={goBack} hitSlop={10} style={styles.headerNavBtn}>
                  <ChevronLeft color="#ffffff" size={22} />
                </Pressable>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.viewerName} numberOfLines={1}>
                      {currentGroup.userName}
                    </Text>
                    {paused ? <Text style={styles.pausedTag}>PAUSED</Text> : null}
                  </View>
                  <Text style={styles.viewerTime} numberOfLines={1}>
                    {timeAgo(currentMoment.createdAt)}
                    {currentMoment.audience === 'CLOSE_FRIENDS' ? ' · Close' : ''}
                    {currentMoment.repostedFromName ? ` · ↻ ${currentMoment.repostedFromName}` : ''}
                  </Text>
                </View>

                <TouchableOpacity onPress={() => setPaused((p) => !p)} hitSlop={8} style={styles.headerIconBtn}>
                  {paused ? (
                    <Play color="#ffffff" fill="#ffffff" size={18} />
                  ) : (
                    <Pause color="#ffffff" size={18} />
                  )}
                </TouchableOpacity>

                {isOwnCurrent ? (
                  <>
                    <TouchableOpacity onPress={() => void loadViewers()} hitSlop={8} style={styles.headerIconBtn}>
                      <Eye color="#ffffff" size={19} />
                      <Text style={styles.viewerTime}>{currentMoment.viewCount ?? 0}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={deleteCurrent} hitSlop={8} style={styles.headerIconBtn}>
                      <Trash2 color="#FCA5A5" size={19} />
                    </TouchableOpacity>
                  </>
                ) : (
                  <TouchableOpacity onPress={() => void repostCurrent()} hitSlop={8} style={styles.headerIconBtn}>
                    <Repeat color="#ffffff" size={19} />
                  </TouchableOpacity>
                )}

                <Pressable onPress={advance} hitSlop={10} style={styles.headerNavBtn}>
                  <ChevronRight color="#ffffff" size={22} />
                </Pressable>
                <TouchableOpacity onPress={closeViewer} hitSlop={8} style={styles.headerIconBtn}>
                  <XIcon color="#ffffff" size={20} />
                </TouchableOpacity>
              </View>

              <View style={styles.viewerBody}>
                {currentMoment.mediaUrl ? (
                  mediaLoading || !localMediaUri ? (
                    <ActivityIndicator color="#ffffff" size="large" />
                  ) : currentMoment.mediaType?.startsWith('video') ? (
                    <Video
                      source={{ uri: localMediaUri }}
                      style={styles.viewerMedia}
                      resizeMode={ResizeMode.CONTAIN}
                      shouldPlay={!paused}
                      isLooping={false}
                      onPlaybackStatusUpdate={(s) => {
                        if (s.isLoaded && s.durationMillis && s.durationMillis > 0) {
                          setProgress(Math.min(1, s.positionMillis / s.durationMillis));
                        }
                        if (s.isLoaded && s.didJustFinish) advance();
                      }}
                    />
                  ) : (
                    <ExpoImage
                      source={{ uri: localMediaUri }}
                      style={styles.viewerMedia}
                      contentFit="contain"
                      cachePolicy="memory-disk"
                    />
                  )
                ) : (
                  <View style={styles.viewerTextCard}>
                    <GradientBackdrop colors={getMomentGradient(currentMoment.bgColor)} id={`vw_${currentMoment.id}`} />
                    <Text style={styles.viewerText}>{currentMoment.text}</Text>
                  </View>
                )}
                {currentMoment.mediaUrl && currentMoment.text ? (
                  <View style={styles.captionBar}>
                    <Text style={styles.captionText}>{currentMoment.text}</Text>
                  </View>
                ) : null}

                {/* Floating reaction burst */}
                {reactionBanner && !isOwnCurrent ? (
                  <Animated.View style={[styles.reactionBurst, { transform: [{ scale: reactionPop }] }]}>
                    <Text style={{ fontSize: 44 }}>{reactionBanner}</Text>
                  </Animated.View>
                ) : null}

                {/* Tap left/right to navigate, long-press anywhere to pause */}
                <Pressable
                  style={[styles.tapZone, { left: 0 }]}
                  onPress={goBack}
                  onLongPress={() => setPaused(true)}
                  onPressOut={() => setPaused(false)}
                  delayLongPress={180}
                />
                <Pressable
                  style={[styles.tapZoneCenter]}
                  onLongPress={() => setPaused(true)}
                  onPressOut={() => setPaused(false)}
                  delayLongPress={180}
                />
                <Pressable
                  style={[styles.tapZone, { right: 0 }]}
                  onPress={advance}
                  onLongPress={() => setPaused(true)}
                  onPressOut={() => setPaused(false)}
                  delayLongPress={180}
                />
              </View>

              <View style={[styles.viewerFooter, { paddingBottom: Math.max(12, insets.bottom + 8) }]}>
                {!isOwnCurrent ? (
                  <View style={styles.reactionsRow}>
                    {MOMENT_REACTIONS.map((emoji) => {
                      const count = currentMoment.reactions[emoji] ?? 0;
                      const active = currentMoment.myReaction === emoji;
                      return (
                        <TouchableOpacity
                          key={emoji}
                          style={[
                            styles.reactionBtn,
                            active && { backgroundColor: `${accent.hex}66`, borderColor: '#ffffff', borderWidth: 1.5 },
                          ]}
                          onPress={() => void sendReaction(emoji)}
                          activeOpacity={0.75}
                        >
                          <Text style={{ fontSize: 20 }}>{emoji}</Text>
                          {count > 0 ? <Text style={styles.reactionCount}>{count}</Text> : null}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : (
                  <TouchableOpacity
                    onPress={() => void loadViewers()}
                    style={styles.ownerAnalyticsPill}
                    activeOpacity={0.8}
                  >
                    <Eye color="#ffffff" size={16} />
                    <Text style={styles.ownerAnalyticsText}>
                      {currentMoment.viewCount ?? 0} {currentMoment.viewCount === 1 ? 'view' : 'views'}
                    </Text>
                    {currentReactionSummary.length > 0 ? (
                      <Text style={styles.ownerAnalyticsText}>
                        · {currentReactionSummary.slice(0, 3).map(([em]) => em).join(' ')}
                      </Text>
                    ) : null}
                  </TouchableOpacity>
                )}

                {!isOwnCurrent ? (
                  <View style={styles.replyBarRow}>
                    <TextInput
                      value={replyDraft}
                      onChangeText={setReplyDraft}
                      maxLength={500}
                      placeholder={`Reply to ${currentMoment.userName.split(' ')[0]}…`}
                      placeholderTextColor="rgba(255,255,255,0.6)"
                      returnKeyType="send"
                      onSubmitEditing={() => void sendReply()}
                      style={styles.replyInput}
                    />
                    <TouchableOpacity
                      onPress={() => void sendReply()}
                      disabled={!replyDraft.trim() || replySending}
                      style={[
                        styles.replySendBtn,
                        { backgroundColor: accent.hex },
                        (!replyDraft.trim() || replySending) && { opacity: 0.45 },
                      ]}
                      activeOpacity={0.85}
                    >
                      {replySending ? (
                        <ActivityIndicator color="#ffffff" size="small" />
                      ) : (
                        <Send color="#ffffff" size={17} />
                      )}
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>

              {viewers !== null ? (
                <View style={styles.viewersSheetWrap}>
                  <View
                    style={[
                      styles.viewersSheet,
                      { backgroundColor: theme.card, paddingBottom: insets.bottom + 12 },
                    ]}
                  >
                    <View style={styles.viewersHeader}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.viewersTitle, { color: theme.text }]}>
                          {viewers.length} {viewers.length === 1 ? 'view' : 'views'}
                        </Text>
                        {currentReactionSummary.length > 0 ? (
                          <Text style={{ color: theme.muted, fontSize: 12, marginTop: 2 }}>
                            {currentReactionSummary.map(([em, c]) => `${em} ${c}`).join('  ·  ')}
                          </Text>
                        ) : null}
                      </View>
                      <TouchableOpacity onPress={() => setViewers(null)} hitSlop={8}>
                        <XIcon color={theme.muted} size={20} />
                      </TouchableOpacity>
                    </View>
                    {viewersLoading ? (
                      <ActivityIndicator color={theme.muted} style={{ marginVertical: 20 }} />
                    ) : viewers.length === 0 ? (
                      <Text style={{ color: theme.muted, paddingVertical: 16, textAlign: 'center' }}>
                        No views yet
                      </Text>
                    ) : (
                      <ScrollView style={{ maxHeight: 320 }}>
                        {viewers.map((v) => (
                          <View key={v.userId} style={styles.viewerRow}>
                            {resolveUrl(v.avatarUrl) ? (
                              <ExpoImage
                                source={{ uri: resolveUrl(v.avatarUrl) }}
                                style={styles.viewerAvatar}
                                contentFit="cover"
                                cachePolicy="memory-disk"
                              />
                            ) : (
                              <View style={[styles.viewerAvatar, styles.viewerAvatarFallback]}>
                                <Text style={styles.viewerAvatarInitial}>
                                  {v.userName.slice(0, 1).toUpperCase()}
                                </Text>
                              </View>
                            )}
                            <View style={{ flex: 1 }}>
                              <Text style={{ color: theme.text, fontWeight: '600' }} numberOfLines={1}>
                                {v.userName}
                              </Text>
                              <Text style={{ color: theme.muted, fontSize: 12 }}>
                                {timeAgo(v.viewedAt)}
                              </Text>
                            </View>
                            {v.reaction ? <Text style={{ fontSize: 20 }}>{v.reaction}</Text> : null}
                          </View>
                        ))}
                      </ScrollView>
                    )}
                  </View>
                </View>
              ) : null}
            </>
          ) : (
            <View style={styles.viewerEmpty}>
              <Text style={{ color: '#ffffff' }}>No moments</Text>
              <TouchableOpacity onPress={closeViewer} style={styles.viewerCloseBtn}>
                <XIcon color="#ffffff" size={22} />
              </TouchableOpacity>
            </View>
          )}
        </KeyboardAvoidingView>
      </Modal>

      <MomentStudioModal
        visible={showCreate}
        initialMode={createInitialMode}
        token={token}
        onClose={() => setShowCreate(false)}
        onCreated={handleCreated}
      />
    </View>
  );
}

export default React.memo(MomentsBar);

/* ------------------------------------------------------------------ */
/* Full-screen Moments Studio Composer                                 */
/* ------------------------------------------------------------------ */

function MomentStudioModal({
  visible,
  initialMode,
  token,
  onClose,
  onCreated,
}: {
  visible: boolean;
  initialMode: StudioMode;
  token: string | null;
  onClose: () => void;
  onCreated: (moment?: Moment) => void;
}) {
  const { accent } = useTheme();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<StudioMode>(initialMode);
  const [text, setText] = useState('');
  const [bgIdx, setBgIdx] = useState(0);
  const [fontIdx, setFontIdx] = useState(0);
  const [audience, setAudience] = useState<MomentAudience>('FRIENDS');
  const [media, setMedia] = useState<PickedMedia | null>(null);
  const [posting, setPosting] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const preset = BG_PRESETS[bgIdx % BG_PRESETS.length];
  const fontStyle = FONT_STYLES[fontIdx % FONT_STYLES.length];

  useEffect(() => {
    if (!visible) return;
    setMode(initialMode);
    setError(null);
    setUploadPct(0);
    if (initialMode === 'photo') {
      void pickFromLibrary('images');
    } else if (initialMode === 'video') {
      void pickFromLibrary('videos');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, initialMode]);

  const resetAll = useCallback(() => {
    setText('');
    setBgIdx(0);
    setFontIdx(0);
    setAudience('FRIENDS');
    setMedia(null);
    setUploadPct(0);
    setError(null);
  }, []);

  const handleClose = useCallback(() => {
    if (posting) return;
    resetAll();
    onClose();
  }, [posting, resetAll, onClose]);

  const applyPickedAsset = useCallback(async (asset: ImagePicker.ImagePickerAsset) => {
    setError(null);
    const isVideo = asset.type === 'video' || asset.type === 'pairedVideo';
    const mime = normalizeUploadMime(asset.mimeType, asset.fileName ?? asset.uri, isVideo);
    if (!ALLOWED_MOMENT_MIMES.has(mime)) {
      setError('Use JPG, PNG, WebP, GIF, MP4, WebM, or MOV.');
      return;
    }

    let durationSec: number | undefined;
    if (isVideo && typeof asset.duration === 'number' && asset.duration > 0) {
      durationSec = Math.max(1, Math.round(asset.duration / 1000));
      if (durationSec > MAX_VIDEO_SECONDS) {
        setError(`Video is ${durationSec}s. Keep it under ${MAX_VIDEO_SECONDS}s.`);
        return;
      }
    }

    let sizeBytes = typeof asset.fileSize === 'number' && asset.fileSize > 0 ? asset.fileSize : undefined;
    if (!sizeBytes) {
      try {
        const info = await FileSystem.getInfoAsync(asset.uri);
        if (info.exists && typeof info.size === 'number') {
          sizeBytes = info.size;
        }
      } catch {
        // ignore stat errors
      }
    }
    if (sizeBytes && sizeBytes > MAX_MEDIA_BYTES) {
      setError(`File is ${formatBytes(sizeBytes)}. Max is 10 MB.`);
      return;
    }

    const fallbackExt = isVideo ? 'mp4' : mime.includes('png') ? 'png' : 'jpg';
    const name = asset.fileName || `moment.${extFromUri(asset.uri, fallbackExt)}`;
    setMedia({
      uri: asset.uri,
      mimeType: mime,
      name,
      isVideo,
      sizeBytes,
      durationSec,
    });
    setMode(isVideo ? 'video' : 'photo');
  }, []);

  const pickFromLibrary = useCallback(
    async (kind: 'images' | 'videos' | 'all' = 'all') => {
      try {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setError('Allow photo access to attach media.');
          return;
        }
        const mediaTypes: ImagePicker.MediaType[] =
          kind === 'images' ? ['images'] : kind === 'videos' ? ['videos'] : ['images', 'videos'];
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes,
          quality: 0.8,
          videoMaxDuration: MAX_VIDEO_SECONDS,
        });
        if (result.canceled || !result.assets?.[0]) return;
        await applyPickedAsset(result.assets[0]);
      } catch {
        setError('Could not open gallery.');
      }
    },
    [applyPickedAsset]
  );

  const captureFromCamera = useCallback(
    async (videoMode: boolean) => {
      try {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setError('Allow camera access to capture.');
          return;
        }
        const result = await ImagePicker.launchCameraAsync({
          mediaTypes: videoMode ? ['videos'] : ['images'],
          quality: 0.8,
          videoMaxDuration: MAX_VIDEO_SECONDS,
        });
        if (result.canceled || !result.assets?.[0]) return;
        await applyPickedAsset(result.assets[0]);
      } catch {
        setError('Camera unavailable.');
      }
    },
    [applyPickedAsset]
  );

  const switchMode = useCallback(
    (next: StudioMode) => {
      setError(null);
      setMode(next);
      if (next === 'text') {
        setMedia(null);
      } else if (next === 'photo' && (!media || media.isVideo)) {
        void pickFromLibrary('images');
      } else if (next === 'video' && (!media || !media.isVideo)) {
        void pickFromLibrary('videos');
      }
    },
    [media, pickFromLibrary]
  );

  const post = useCallback(async () => {
    if (!token || posting) return;
    const trimmed = text.trim();
    if (!trimmed && !media) return;
    setError(null);
    setPosting(true);
    setUploadPct(media ? 8 : 50);

    try {
      const apiBase = getApiBase();
      if (!apiBase) throw new Error('Server URL not configured.');

      let createdMoment: Moment | undefined;

      if (media) {
        const meta = {
          text: trimmed,
          bgColor: preset.id,
          audience,
          ...(media.durationSec ? { durationSec: media.durationSec } : {}),
        };
        const headers: Record<string, string> = {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/octet-stream',
          'X-Requested-With': 'ChezaDM',
          'X-File-Mime': media.mimeType,
          'X-File-Name': encodeURIComponent(media.name.slice(0, 120)),
          'X-Moment-Meta': encodeURIComponent(JSON.stringify(meta)),
        };

        let result: { status: number; json: Record<string, unknown> };
        try {
          result = await uploadFileBinary({
            url: `${apiBase}/api/moments/upload`,
            uri: media.uri,
            headers,
            onProgress: (frac) => setUploadPct(Math.min(96, Math.max(8, Math.round(frac * 88 + 8)))),
          });
        } catch (nativeErr) {
          // Fallback for unusual Android content:// URIs if native task fails before sending
          const bytes = await readFileAsBytes(media.uri);
          if (bytes.length === 0) throw nativeErr instanceof Error ? nativeErr : new Error('Empty media file.');
          if (bytes.length > MAX_MEDIA_BYTES) throw new Error('File must be 10 MB or smaller.');
          result = await uploadRaw(`${apiBase}/api/moments/upload`, headers, bytes);
        }

        if (result.status < 200 || result.status >= 300) {
          const msg =
            typeof result.json?.error === 'string'
              ? result.json.error
              : `Upload failed (${result.status}).`;
          throw new Error(msg);
        }
        createdMoment = result.json?.moment as Moment | undefined;
      } else {
        const res = await fetch(`${apiBase}/api/moments`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'X-Requested-With': 'ChezaDM',
          },
          body: JSON.stringify({
            text: trimmed,
            bgColor: preset.id,
            audience,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { moment?: Moment; error?: string };
        if (!res.ok) {
          throw new Error(data.error || `Could not post (${res.status}).`);
        }
        createdMoment = data.moment;
      }

      setUploadPct(100);
      resetAll();
      onCreated(createdMoment);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed. Tap retry.');
      setUploadPct(0);
    } finally {
      setPosting(false);
    }
  }, [token, posting, text, media, preset.id, audience, resetAll, onCreated]);

  const canPost = Boolean((mode === 'text' ? text.trim() : media) && !posting);
  const textSize = text.length > 180 ? 19 : text.length > 90 ? 23 : 29;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleClose} statusBarTranslucent>
      <KeyboardAvoidingView
        style={styles.studioRoot}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {/* Full-bleed live canvas background */}
        {mode === 'text' || !media ? (
          <GradientBackdrop colors={preset.gradient} id={`studio_${preset.id}`} />
        ) : media.isVideo ? (
          <Video
            source={{ uri: media.uri }}
            style={StyleSheet.absoluteFillObject}
            resizeMode={ResizeMode.COVER}
            shouldPlay
            isLooping
            isMuted
          />
        ) : (
          <ExpoImage
            source={{ uri: media.uri }}
            style={StyleSheet.absoluteFillObject}
            contentFit="cover"
          />
        )}
        <View style={styles.studioTopScrim} pointerEvents="none" />
        <View style={styles.studioBottomScrim} pointerEvents="none" />

        {/* Top Bar: Close + Segmented Mode + Audience */}
        <View style={[styles.studioTopBar, { paddingTop: Math.max(12, insets.top + 8) }]}>
          <TouchableOpacity onPress={handleClose} style={styles.studioCircleBtn} hitSlop={8}>
            <XIcon color="#ffffff" size={20} />
          </TouchableOpacity>

          <View style={styles.modeTrack}>
            {(['text', 'photo', 'video'] as const).map((m) => {
              const active = mode === m;
              return (
                <TouchableOpacity
                  key={m}
                  onPress={() => switchMode(m)}
                  activeOpacity={0.85}
                  style={[styles.modeBtn, active && { backgroundColor: 'rgba(255,255,255,0.95)' }]}
                >
                  <Text style={[styles.modeBtnText, active && { color: '#0F172A' }]}>
                    {m === 'text' ? 'Text' : m === 'photo' ? 'Photo' : 'Video'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            onPress={() => setAudience((a) => (a === 'FRIENDS' ? 'CLOSE_FRIENDS' : 'FRIENDS'))}
            activeOpacity={0.85}
            style={[
              styles.audienceChip,
              audience === 'CLOSE_FRIENDS' && { backgroundColor: '#059669', borderColor: '#34D399' },
            ]}
          >
            {audience === 'CLOSE_FRIENDS' ? (
              <Star color="#ffffff" fill="#ffffff" size={13} />
            ) : (
              <Users color="#ffffff" size={13} />
            )}
            <Text style={styles.audienceChipText}>
              {audience === 'CLOSE_FRIENDS' ? 'Close' : 'All'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Center Stage */}
        <View style={styles.studioStage}>
          {mode === 'text' ? (
            <View style={styles.textStageInner}>
              <TextInput
                value={text}
                onChangeText={(v) => setText(v.slice(0, 500))}
                placeholder="Type a moment…"
                placeholderTextColor="rgba(255,255,255,0.58)"
                multiline
                autoFocus={false}
                maxLength={500}
                style={[
                  styles.studioTextInput,
                  {
                    fontSize: textSize,
                    lineHeight: textSize + 9,
                    fontWeight: fontStyle.weight,
                    fontFamily: fontStyle.family,
                  },
                ]}
              />
              {text.length >= 380 ? (
                <Text style={styles.charHint}>{500 - text.length}</Text>
              ) : null}
            </View>
          ) : !media ? (
            <View style={styles.mediaEmptyStage}>
              <TouchableOpacity
                onPress={() => void pickFromLibrary(mode === 'video' ? 'videos' : 'images')}
                activeOpacity={0.85}
                style={styles.stageActionCard}
              >
                {mode === 'video' ? <Film color="#ffffff" size={28} /> : <ImageIcon color="#ffffff" size={28} />}
                <Text style={styles.stageActionTitle}>
                  {mode === 'video' ? 'Choose video' : 'Choose photo'}
                </Text>
                <Text style={styles.stageActionSub}>
                  {mode === 'video' ? 'Up to 30s · 10 MB' : 'Max 10 MB'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => void captureFromCamera(mode === 'video')}
                activeOpacity={0.85}
                style={styles.stageCameraBtn}
              >
                <Camera color="#ffffff" size={18} />
                <Text style={styles.stageCameraText}>
                  {mode === 'video' ? 'Record' : 'Camera'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.mediaMetaTop}>
              <View style={styles.mediaPill}>
                {media.isVideo ? <Film color="#ffffff" size={12} /> : <ImageIcon color="#ffffff" size={12} />}
                <Text style={styles.mediaPillText}>
                  {media.durationSec ? `${media.durationSec}s` : 'Photo'}
                  {media.sizeBytes ? ` · ${formatBytes(media.sizeBytes)}` : ''}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  onPress={() => void pickFromLibrary(media.isVideo ? 'videos' : 'images')}
                  style={styles.mediaChangeBtn}
                  activeOpacity={0.85}
                >
                  <Text style={styles.mediaChangeText}>Swap</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setMedia(null)}
                  style={styles.mediaChangeBtn}
                  activeOpacity={0.85}
                >
                  <XIcon color="#ffffff" size={14} />
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>

        {/* Bottom Dock */}
        <View style={[styles.studioDock, { paddingBottom: Math.max(16, insets.bottom + 12) }]}>
          {error ? (
            <View style={styles.studioErrorBanner}>
              <Text style={styles.studioErrorText} numberOfLines={2}>
                {error}
              </Text>
              {canPost ? (
                <TouchableOpacity onPress={() => void post()} style={styles.retryBtn}>
                  <RotateCcw color="#ffffff" size={13} />
                  <Text style={styles.retryText}>Retry</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}

          {mode === 'text' ? (
            <>
              {/* Quick emoji bar */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.emojiStrip}
              >
                {QUICK_EMOJIS.map((em) => (
                  <TouchableOpacity
                    key={em}
                    onPress={() => setText((t) => (t + em).slice(0, 500))}
                    style={styles.emojiChip}
                    activeOpacity={0.7}
                  >
                    <Text style={{ fontSize: 18 }}>{em}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Swatches + Font toggle */}
              <View style={styles.toolsRow}>
                <TouchableOpacity
                  onPress={() => setFontIdx((i) => (i + 1) % FONT_STYLES.length)}
                  style={styles.fontToggleBtn}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.fontToggleText, { fontFamily: fontStyle.family }]}>Aa</Text>
                </TouchableOpacity>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.swatchStrip}
                >
                  {BG_PRESETS.map((p, idx) => {
                    const selected = idx === bgIdx;
                    return (
                      <TouchableOpacity
                        key={p.id}
                        onPress={() => setBgIdx(idx)}
                        activeOpacity={0.85}
                        style={[styles.studioSwatch, selected && styles.studioSwatchSelected]}
                      >
                        <GradientBackdrop colors={p.gradient} id={`sw_${p.id}`} borderRadius={16} />
                        {selected ? <Check color="#ffffff" size={13} strokeWidth={3} /> : null}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            </>
          ) : (
            <View style={styles.captionDockRow}>
              <TouchableOpacity
                onPress={() => void captureFromCamera(mode === 'video')}
                style={styles.studioCircleBtn}
                activeOpacity={0.85}
              >
                <Camera color="#ffffff" size={19} />
              </TouchableOpacity>
              <TextInput
                value={text}
                onChangeText={(v) => setText(v.slice(0, 500))}
                placeholder="Caption…"
                placeholderTextColor="rgba(255,255,255,0.65)"
                style={styles.captionInput}
                maxLength={500}
              />
            </View>
          )}

          {/* Share button with inline progress */}
          <TouchableOpacity
            onPress={() => void post()}
            disabled={!canPost}
            activeOpacity={0.88}
            style={[
              styles.shareBtn,
              { backgroundColor: accent.hex },
              !canPost && { opacity: 0.45 },
            ]}
          >
            {posting ? (
              <View
                style={[
                  styles.shareProgressFill,
                  { width: `${Math.max(10, uploadPct)}%` },
                ]}
              />
            ) : null}
            {posting ? (
              <View style={styles.shareBtnInner}>
                <ActivityIndicator color="#ffffff" size="small" />
                <Text style={styles.shareBtnText}>
                  {uploadPct > 0 ? `Posting ${uploadPct}%` : 'Posting…'}
                </Text>
              </View>
            ) : (
              <View style={styles.shareBtnInner}>
                <Send color="#ffffff" size={16} />
                <Text style={styles.shareBtnText}>Share Moment</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sectionWrap: { borderBottomWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingBottom: 12 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 9,
  },
  sectionHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.9 },
  newCountDot: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newCountText: { color: '#ffffff', fontSize: 10, fontWeight: '800' },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  newBtnText: { fontSize: 12, fontWeight: '700' },
  barRow: { paddingHorizontal: 16, gap: 10, alignItems: 'stretch' },
  cardWrap: { position: 'relative' },
  storyCard: {
    width: 92,
    height: 126,
    borderRadius: 16,
    overflow: 'hidden',
  },
  loadingCard: { alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  cardFallbackStage: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 9,
  },
  cardSnippet: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 14,
  },
  cardScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  cardInner: {
    flex: 1,
    justifyContent: 'space-between',
    padding: 8,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  cardAvatarRing: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    padding: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardAvatar: { width: '100%', height: '100%', borderRadius: 13 },
  cardAvatarFallback: {
    width: '100%',
    height: '100%',
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardAvatarInitial: { color: '#ffffff', fontSize: 11, fontWeight: '800' },
  cardBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  closeFriendBadge: {
    width: 17,
    height: 17,
    borderRadius: 8.5,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unviewedCountBadge: {
    minWidth: 17,
    height: 17,
    borderRadius: 8.5,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unviewedCountText: { color: '#ffffff', fontSize: 9, fontWeight: '800' },
  cardName: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  cardMeta: { color: 'rgba(255,255,255,0.85)', fontSize: 10, fontWeight: '500', marginTop: 1 },
  cardQuickAddBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.65)',
  },
  addCardInner: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 6,
  },
  addAvatarBox: { position: 'relative' },
  addAvatar: { width: 48, height: 48, borderRadius: 24 },
  addAvatarFallback: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addAvatarInitial: { color: '#ffffff', fontSize: 18, fontWeight: '800' },
  plusBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 21,
    height: 21,
    borderRadius: 10.5,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  addCardTitle: { fontSize: 11, fontWeight: '700', textAlign: 'center' },
  quickTile: {
    width: 82,
    height: 126,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  quickTileIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickTileLabel: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  // Viewer
  viewerRoot: { flex: 1, backgroundColor: '#000000' },
  segmentsRow: { flexDirection: 'row', gap: 5, paddingHorizontal: 14, paddingTop: 10 },
  segmentTrack: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.3)',
    overflow: 'hidden',
  },
  segmentFill: { height: '100%', backgroundColor: '#ffffff' },
  viewerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 10,
  },
  headerNavBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerIconBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 36,
    height: 36,
    paddingHorizontal: 6,
    justifyContent: 'center',
  },
  viewerName: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  pausedTag: { color: '#FBBF24', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  viewerTime: { color: 'rgba(255,255,255,0.75)', fontSize: 12, marginTop: 1 },
  viewerBody: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  viewerMedia: { width: '100%', height: '100%' },
  viewerTextCard: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  viewerText: {
    color: '#ffffff',
    fontSize: 28,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 36,
  },
  captionBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.62)',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  captionText: { color: '#ffffff', fontSize: 14, textAlign: 'center', fontWeight: '500' },
  reactionBurst: {
    position: 'absolute',
    alignSelf: 'center',
    padding: 14,
    borderRadius: 40,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  tapZone: { position: 'absolute', top: 0, bottom: 0, width: '32%' },
  tapZoneCenter: { position: 'absolute', top: 0, bottom: 0, left: '32%', right: '32%' },
  viewerFooter: {
    backgroundColor: 'rgba(0,0,0,0.78)',
    paddingTop: 10,
    paddingHorizontal: 14,
    gap: 10,
  },
  reactionsRow: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
  reactionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 999,
    paddingHorizontal: 12,
    minHeight: 42,
  },
  reactionCount: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  ownerAnalyticsPill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 16,
    minHeight: 40,
    borderRadius: 999,
  },
  ownerAnalyticsText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  replyBarRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  replyInput: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    paddingHorizontal: 16,
    color: '#ffffff',
    fontSize: 14,
  },
  replySendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  viewerCloseBtn: { padding: 10 },
  viewersSheetWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  viewersSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingTop: 10 },
  viewersHeader: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  viewersTitle: { fontSize: 16, fontWeight: '700' },
  viewerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 },
  viewerAvatar: { width: 40, height: 40, borderRadius: 20 },
  viewerAvatarFallback: { backgroundColor: '#0EA5E9', alignItems: 'center', justifyContent: 'center' },
  viewerAvatarInitial: { color: '#ffffff', fontWeight: '700' },
  // Studio Composer
  studioRoot: { flex: 1, backgroundColor: '#020617' },
  studioTopScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 110,
    backgroundColor: 'rgba(0,0,0,0.32)',
  },
  studioBottomScrim: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 220,
    backgroundColor: 'rgba(0,0,0,0.42)',
  },
  studioTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 10,
    gap: 8,
  },
  studioCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(15,23,42,0.5)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTrack: {
    flexDirection: 'row',
    backgroundColor: 'rgba(15,23,42,0.55)',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    padding: 3,
    gap: 2,
  },
  modeBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 16,
  },
  modeBtnText: { color: 'rgba(255,255,255,0.88)', fontSize: 12, fontWeight: '700' },
  audienceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(15,23,42,0.5)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  audienceChipText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  studioStage: { flex: 1, justifyContent: 'center', paddingHorizontal: 20 },
  textStageInner: { alignItems: 'center', justifyContent: 'center', gap: 10 },
  studioTextInput: {
    width: '100%',
    color: '#ffffff',
    textAlign: 'center',
    textAlignVertical: 'center',
    minHeight: 120,
    maxHeight: 340,
  },
  charHint: { color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: '700' },
  mediaEmptyStage: { alignItems: 'center', justifyContent: 'center', gap: 14 },
  stageActionCard: {
    width: '78%',
    paddingVertical: 32,
    borderRadius: 24,
    backgroundColor: 'rgba(15,23,42,0.48)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.26)',
    borderStyle: 'dashed',
    alignItems: 'center',
    gap: 8,
  },
  stageActionTitle: { color: '#ffffff', fontSize: 17, fontWeight: '700' },
  stageActionSub: { color: 'rgba(255,255,255,0.75)', fontSize: 12, fontWeight: '500' },
  stageCameraBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  stageCameraText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  mediaMetaTop: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingTop: 12,
  },
  mediaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(15,23,42,0.62)',
  },
  mediaPillText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  mediaChangeBtn: {
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(15,23,42,0.62)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaChangeText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  studioDock: { paddingHorizontal: 16, gap: 10 },
  studioErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(225,29,72,0.88)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  studioErrorText: { flex: 1, color: '#ffffff', fontSize: 12, fontWeight: '700' },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  retryText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  emojiStrip: { gap: 8, paddingVertical: 2 },
  emojiChip: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolsRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fontToggleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(15,23,42,0.58)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fontToggleText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  swatchStrip: { gap: 10, alignItems: 'center' },
  studioSwatch: {
    width: 32,
    height: 32,
    borderRadius: 16,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  studioSwatchSelected: {
    borderWidth: 2.5,
    borderColor: '#ffffff',
    transform: [{ scale: 1.12 }],
  },
  captionDockRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  captionInput: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(15,23,42,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
    paddingHorizontal: 16,
    color: '#ffffff',
    fontSize: 14,
  },
  shareBtn: {
    height: 50,
    borderRadius: 16,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareProgressFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  shareBtnInner: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  shareBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
});
