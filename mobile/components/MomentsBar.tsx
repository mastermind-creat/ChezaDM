import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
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
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Video, ResizeMode } from 'expo-av';
import * as FileSystem from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import {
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
  Send,
  Sparkles,
  Star,
  Trash2,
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
import { readFileAsBytes, uploadRaw, extFromUri } from '../utils/binary';

export const MOMENT_REACTIONS = ['\u2764\uFE0F', '\uD83D\uDE02', '\uD83D\uDE2E', '\uD83D\uDE4C', '\uD83D\uDD25'];
const STATIC_DURATION_MS = 6500;

const BG_PRESETS = [
  { id: 'aurora', label: 'Aurora', color: '#6D28D9', accent: '#C026D3' },
  { id: 'sunset', label: 'Sunset', color: '#E11D48', accent: '#F97316' },
  { id: 'ocean', label: 'Ocean', color: '#0284C7', accent: '#10B981' },
  { id: 'midnight', label: 'Midnight', color: '#0F172A', accent: '#334155' },
  { id: 'forest', label: 'Savanna', color: '#059669', accent: '#047857' },
  { id: 'royal', label: 'Gold', color: '#7C3AED', accent: '#D97706' },
] as const;

function getMomentBgColor(bgColor?: string): string {
  if (!bgColor) return BG_PRESETS[0].color;
  const preset = BG_PRESETS.find((p) => p.id === bgColor);
  if (preset) return preset.color;
  if (bgColor.startsWith('#')) return bgColor;
  return BG_PRESETS[0].color;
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

export default function MomentsBar({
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
  const [replyDraft, setReplyDraft] = useState('');
  const [replySending, setReplySending] = useState(false);
  const [reactionBanner, setReactionBanner] = useState<string | null>(null);
  const recordedViews = useRef<Set<string>>(new Set());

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

  const authHeaders = useCallback(
    () => ({ Authorization: `Bearer ${token ?? ''}` }),
    [token]
  );

  const refresh = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`${getApiBase()}/api/moments`, { headers: authHeaders() });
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
  }, [token, authHeaders, currentUserId]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );

  // Live WebSocket updates for Moments, reaction counts, and post-reconnect sync
  useWS('AUTH_OK', useCallback(() => {
    void refresh();
  }, [refresh]));

  useWS('MOMENTS_UPDATED', useCallback(() => {
    void refresh();
  }, [refresh]));

  useWS('MOMENT_REACTION', useCallback(() => {
    void refresh();
  }, [refresh]));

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
    void refresh();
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

  // Auto-advance progress (paused while paused, typing reply, or viewers sheet open)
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
        headers: authHeaders(),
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
            headers: authHeaders(),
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
    setReactionBanner(removing ? null : `Sent ${emoji} · ${currentMoment.userName.split(' ')[0]} notified`);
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
          headers: { ...authHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ emoji }),
        }
      );
      if (!res.ok) throw new Error('reaction failed');
    } catch {
      setReactionBanner(null);
      void refresh();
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
          headers: { ...authHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }
      );
      const chatData = await chatRes.json().catch(() => ({}));
      const roomId = chatData?.room?.id as string | undefined;
      if (!chatRes.ok || !roomId) {
        throw new Error(chatData?.error || 'Could not open direct chat.');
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
          headers: { ...authHeaders(), 'Content-Type': 'application/json' },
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
        title: 'Reply sent',
        body: `Sent privately to ${currentMoment.userName}`,
        roomId,
      });
    } catch (err) {
      Alert.alert(
        'Could not send reply',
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
        { headers: authHeaders() }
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
    Alert.alert('Delete moment?', 'This moment will be removed for everyone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await fetch(
              `${getApiBase()}/api/moments/${encodeURIComponent(currentMoment.id)}`,
              {
                method: 'DELETE',
                headers: authHeaders(),
              }
            );
            if (!res.ok) throw new Error('delete failed');
            setMoments((list) => list.filter((m) => m.id !== currentMoment.id));
            if (currentGroup && currentGroup.moments.length <= 1) closeViewer();
            else void refresh();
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
          headers: { ...authHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }
      );
      if (!res.ok) throw new Error('repost failed');
      showToast({
        kind: 'success',
        title: 'Reposted',
        body: `Shared ${currentMoment.userName}'s update to your status.`,
      });
      void refresh();
    } catch {
      Alert.alert('Could not repost', 'This moment may have expired.');
    }
  };

  const myGroup = groups.find((g) => g.isMine);
  const myLatest = myGroup?.moments[myGroup.moments.length - 1];
  const myTotalViews = (myGroup?.moments ?? []).reduce((s, m) => s + (m.viewCount ?? 0), 0);
  const myTotalReactions = (myGroup?.moments ?? []).reduce(
    (s, m) => s + Object.values(m.reactions ?? {}).reduce((a, b) => a + (Number(b) || 0), 0),
    0
  );
  const friendGroups = groups.filter((g) => !g.isMine);
  const unviewedFriendsCount = friendGroups.filter((g) => g.hasUnviewed).length;
  const totalActiveCount = moments.length;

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
            <Text style={[styles.sectionCount, { color: accent.hex }]}>
              · {unviewedFriendsCount} new
            </Text>
          ) : totalActiveCount > 0 ? (
            <Text style={[styles.sectionCount, { color: theme.muted }]}>
              · {totalActiveCount} live
            </Text>
          ) : null}
        </View>
        <TouchableOpacity
          onPress={() => setShowCreate(true)}
          style={[styles.newBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
          activeOpacity={0.8}
        >
          <Plus color={accent.hex} size={14} strokeWidth={2.5} />
          <Text style={[styles.newBtnText, { color: theme.text }]}>New</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={styles.barRow}
      >
        {/* Own Status Card */}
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
              else setShowCreate(true);
            }}
            activeOpacity={0.86}
          >
            {myGroup && myLatest ? (
              <>
                {myLatest.mediaUrl && !myLatest.mediaType?.startsWith('video') ? (
                  <ExpoImage
                    source={{ uri: resolveUrl(myLatest.mediaUrl), headers: authHeaders() }}
                    style={StyleSheet.absoluteFillObject}
                    contentFit="cover"
                  />
                ) : (
                  <View
                    style={[
                      StyleSheet.absoluteFillObject,
                      styles.cardFallbackStage,
                      {
                        backgroundColor: myLatest.mediaType?.startsWith('video')
                          ? '#0F172A'
                          : getMomentBgColor(myLatest.bgColor),
                      },
                    ]}
                  >
                    {myLatest.mediaType?.startsWith('video') ? (
                      <Film color="rgba(255,255,255,0.85)" size={24} />
                    ) : (
                      <Text style={styles.cardSnippet} numberOfLines={3}>
                        {myLatest.text || 'Moment'}
                      </Text>
                    )}
                  </View>
                )}
                <View style={styles.cardScrim} />
                <View style={styles.cardInner}>
                  <View style={styles.cardTopRow}>
                    <View style={[styles.cardAvatarRing, { borderColor: accent.hex }]}>
                      {resolveUrl(currentUserAvatarUrl || myGroup.avatarUrl) ? (
                        <ExpoImage
                          source={{ uri: resolveUrl(currentUserAvatarUrl || myGroup.avatarUrl) }}
                          style={styles.cardAvatar}
                          contentFit="cover"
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
                    <Text style={styles.cardName} numberOfLines={1}>My Status</Text>
                    <Text style={styles.cardMeta} numberOfLines={1}>
                      {myTotalViews} {myTotalViews === 1 ? 'view' : 'views'}
                      {myTotalReactions > 0 ? ` · ❤️ ${myTotalReactions}` : ''}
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
                    />
                  ) : (
                    <View style={[styles.addAvatarFallback, { backgroundColor: accent.hex }]}>
                      <Text style={styles.addAvatarInitial}>
                        {(currentUserName ?? 'Y').slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={[styles.plusBadge, { backgroundColor: accent.hex, borderColor: theme.card }]}>
                    <Plus color="#ffffff" size={12} strokeWidth={3} />
                  </View>
                </View>
                <View style={{ alignItems: 'center' }}>
                  <Text style={[styles.addCardTitle, { color: theme.text }]} numberOfLines={1}>
                    Add Moment
                  </Text>
                  <Text style={[styles.addCardSub, { color: theme.muted }]} numberOfLines={1}>
                    24h update
                  </Text>
                </View>
              </View>
            )}
          </TouchableOpacity>
          {myGroup ? (
            <TouchableOpacity
              onPress={() => setShowCreate(true)}
              style={[styles.cardQuickAddBtn, { backgroundColor: accent.hex }]}
              hitSlop={8}
              activeOpacity={0.85}
            >
              <Plus color="#ffffff" size={14} strokeWidth={3} />
            </TouchableOpacity>
          ) : null}
        </View>

        {loading && moments.length === 0 ? (
          <View style={[styles.storyCard, styles.loadingCard, { borderColor: theme.border, backgroundColor: theme.card }]}>
            <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: theme.border, opacity: 0.45, marginBottom: 8 }} />
            <View style={{ width: 52, height: 8, borderRadius: 4, backgroundColor: theme.border, opacity: 0.45 }} />
          </View>
        ) : null}

        {/* Friends' Live Story Preview Cards */}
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
                  opacity: g.hasUnviewed ? 1 : 0.86,
                },
              ]}
              onPress={() => openViewer(gIdx)}
              activeOpacity={0.86}
            >
              {latest?.mediaUrl && !isVideo ? (
                <ExpoImage
                  source={{ uri: resolveUrl(latest.mediaUrl), headers: authHeaders() }}
                  style={StyleSheet.absoluteFillObject}
                  contentFit="cover"
                />
              ) : (
                <View
                  style={[
                    StyleSheet.absoluteFillObject,
                    styles.cardFallbackStage,
                    {
                      backgroundColor: isVideo
                        ? '#0F172A'
                        : getMomentBgColor(latest?.bgColor),
                    },
                  ]}
                >
                  {isVideo ? (
                    <Film color="rgba(255,255,255,0.85)" size={24} />
                  ) : (
                    <Text style={styles.cardSnippet} numberOfLines={3}>
                      {latest?.text || 'Moment'}
                    </Text>
                  )}
                </View>
              )}
              <View style={styles.cardScrim} />
              <View style={styles.cardInner}>
                <View style={styles.cardTopRow}>
                  <View
                    style={[
                      styles.cardAvatarRing,
                      { borderColor: g.hasUnviewed ? accent.hex : 'rgba(255,255,255,0.5)' },
                    ]}
                  >
                    {resolveUrl(g.avatarUrl) ? (
                      <ExpoImage
                        source={{ uri: resolveUrl(g.avatarUrl) }}
                        style={styles.cardAvatar}
                        contentFit="cover"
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
                        <Star color="#ffffff" fill="#ffffff" size={10} />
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

        {friendGroups.length === 0 && !loading ? (
          <View style={[styles.emptyHintCard, { borderColor: theme.border }]}>
            <Sparkles color={accent.hex} size={18} />
            <Text style={[styles.emptyHintTitle, { color: theme.text }]}>
              Share what you're up to
            </Text>
            <Text style={[styles.emptyHintSub, { color: theme.muted }]}>
              Friends' 24h status updates appear here.
            </Text>
          </View>
        ) : null}
      </ScrollView>

      {/* ============================ Viewer ============================ */}
      <Modal visible={viewerOpen} animationType="fade" onRequestClose={closeViewer}>
        <KeyboardAvoidingView
          style={[styles.viewerRoot, { paddingTop: insets.top }]}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          {currentMoment ? (
            <>
              {/* Progress segments */}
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

              {/* Header */}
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
                    {timeAgo(currentMoment.createdAt)} ·{' '}
                    {currentMoment.audience === 'CLOSE_FRIENDS' ? 'Close friends' : 'Friends'}
                    {currentMoment.repostedFromName
                      ? ` · reposted ${currentMoment.repostedFromName}`
                      : ''}
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={() => setPaused((p) => !p)}
                  hitSlop={8}
                  style={styles.headerIconBtn}
                >
                  {paused ? (
                    <Play color="#ffffff" fill="#ffffff" size={18} />
                  ) : (
                    <Pause color="#ffffff" size={18} />
                  )}
                </TouchableOpacity>

                {isOwnCurrent ? (
                  <>
                    <TouchableOpacity
                      onPress={() => void loadViewers()}
                      hitSlop={8}
                      style={styles.headerIconBtn}
                    >
                      <Eye color="#ffffff" size={19} />
                      <Text style={styles.viewerTime}>{currentMoment.viewCount ?? 0}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={deleteCurrent} hitSlop={8} style={styles.headerIconBtn}>
                      <Trash2 color="#FCA5A5" size={19} />
                    </TouchableOpacity>
                  </>
                ) : (
                  <TouchableOpacity
                    onPress={() => void repostCurrent()}
                    hitSlop={8}
                    style={styles.headerIconBtn}
                  >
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

              {/* Body */}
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
                    />
                  )
                ) : (
                  <View
                    style={[
                      styles.viewerTextCard,
                      { backgroundColor: getMomentBgColor(currentMoment.bgColor) },
                    ]}
                  >
                    <Text style={styles.viewerText}>{currentMoment.text}</Text>
                  </View>
                )}
                {currentMoment.mediaUrl && currentMoment.text ? (
                  <View style={styles.captionBar}>
                    <Text style={styles.captionText}>{currentMoment.text}</Text>
                  </View>
                ) : null}
                {/* Tap zones */}
                <Pressable style={[styles.tapZone, { left: 0 }]} onPress={goBack} />
                <Pressable style={[styles.tapZone, { right: 0 }]} onPress={advance} />
              </View>

              {/* Bottom: Reaction Feedback + Reactions + Private Reply */}
              <View style={[styles.viewerFooter, { paddingBottom: Math.max(12, insets.bottom + 8) }]}>
                {reactionBanner && !isOwnCurrent ? (
                  <Text style={styles.reactionBannerText}>{reactionBanner}</Text>
                ) : null}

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
                          activeOpacity={0.8}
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
                      Viewed by {currentMoment.viewCount ?? 0}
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
                      placeholder={`Reply to ${currentMoment.userName.split(' ')[0]}'s status...`}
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

              {/* Viewers & Reactions Analytics sheet */}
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
                          Seen by {viewers.length}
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
                                {timeAgo(v.viewedAt)} ago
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

      <MomentCreateSheet
        visible={showCreate}
        token={token}
        onClose={() => setShowCreate(false)}
        onCreated={() => {
          setShowCreate(false);
          void refresh();
        }}
      />
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Create sheet                                                        */
/* ------------------------------------------------------------------ */

function MomentCreateSheet({
  visible,
  token,
  onClose,
  onCreated,
}: {
  visible: boolean;
  token: string | null;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { theme, accent } = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [bgPresetId, setBgPresetId] = useState<string>(BG_PRESETS[0].id);
  const [audience, setAudience] = useState<MomentAudience>('FRIENDS');
  const [media, setMedia] = useState<{
    uri: string;
    mimeType?: string;
    name?: string;
    isVideo: boolean;
  } | null>(null);
  const [posting, setPosting] = useState(false);

  const reset = () => {
    setText('');
    setBgPresetId(BG_PRESETS[0].id);
    setAudience('FRIENDS');
    setMedia(null);
  };

  const pickMedia = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow photo access to add media to your moment.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      quality: 0.85,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    setMedia({
      uri: asset.uri,
      mimeType: asset.mimeType,
      name: asset.fileName ?? undefined,
      isVideo: asset.type === 'video' || asset.type === 'pairedVideo',
    });
  };

  const post = async () => {
    if (!token) return;
    const trimmed = text.trim();
    if (!trimmed && !media) return;
    setPosting(true);
    try {
      if (media) {
        const bytes = await readFileAsBytes(media.uri);
        if (bytes.length > 100 * 1024 * 1024) throw new Error('Media is too large (max 100MB).');
        const mime = media.mimeType ?? (media.isVideo ? 'video/mp4' : 'image/jpeg');
        const name = media.name ?? `moment.${extFromUri(media.uri, media.isVideo ? 'mp4' : 'jpg')}`;
        const meta = { text: trimmed, bgColor: bgPresetId, audience };
        await uploadRaw(
          `${getApiBase()}/api/moments/upload`,
          {
            Authorization: `Bearer ${token}`,
            'X-File-Mime': mime,
            'X-File-Name': encodeURIComponent(name),
            'X-Moment-Meta': encodeURIComponent(JSON.stringify(meta)),
          },
          bytes
        );
      } else {
        const res = await fetch(`${getApiBase()}/api/moments`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: trimmed, bgColor: bgPresetId, audience }),
        });
        if (!res.ok) throw new Error('post failed');
      }
      reset();
      onCreated();
    } catch (e) {
      Alert.alert('Could not post moment', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setPosting(false);
    }
  };

  const stageBgColor = getMomentBgColor(bgPresetId);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={{ flex: 1, justifyContent: 'flex-end' }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <TouchableOpacity style={styles.createBackdrop} activeOpacity={1} onPress={onClose} />
        <View
          style={[
            styles.createPanel,
            { backgroundColor: theme.card, paddingBottom: insets.bottom + 14 },
          ]}
        >
          <View style={styles.createHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.createTitle, { color: theme.text }]}>Create Moment</Text>
              <Text style={{ color: theme.muted, fontSize: 12 }}>
                Visible for 24 hours
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={8} style={styles.closeIconWrap}>
              <XIcon color={theme.muted} size={20} />
            </TouchableOpacity>
          </View>

          {!media ? (
            <>
              <View style={[styles.stageCard, { backgroundColor: stageBgColor }]}>
                <TextInput
                  value={text}
                  onChangeText={(v) => setText(v.slice(0, 500))}
                  placeholder="What's happening right now?"
                  placeholderTextColor="rgba(255,255,255,0.7)"
                  multiline
                  style={styles.stageInput}
                />
                <Text style={styles.stageCount}>{text.length}/500</Text>
              </View>

              <View style={styles.swatchRow}>
                {BG_PRESETS.map((preset) => {
                  const selected = bgPresetId === preset.id;
                  return (
                    <TouchableOpacity
                      key={preset.id}
                      style={[
                        styles.swatchCircle,
                        { backgroundColor: preset.color },
                        selected && styles.swatchSelected,
                      ]}
                      onPress={() => setBgPresetId(preset.id)}
                      activeOpacity={0.8}
                    >
                      {selected ? <Check color="#ffffff" size={16} strokeWidth={3} /> : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          ) : (
            <>
              <View style={[styles.mediaPreview, { borderColor: theme.border, backgroundColor: theme.surface }]}>
                {media.isVideo ? (
                  <View style={[styles.mediaIconBox, { backgroundColor: '#0F172A' }]}>
                    <Film color="#ffffff" size={20} />
                  </View>
                ) : (
                  <Image source={{ uri: media.uri }} style={{ width: 48, height: 48, borderRadius: 10 }} />
                )}
                <Text style={{ color: theme.text, flex: 1, fontWeight: '600' }} numberOfLines={1}>
                  {media.name ?? (media.isVideo ? 'Video selected' : 'Photo selected')}
                </Text>
                <TouchableOpacity onPress={() => setMedia(null)} hitSlop={8}>
                  <XIcon color={theme.muted} size={18} />
                </TouchableOpacity>
              </View>

              <TextInput
                value={text}
                onChangeText={(v) => setText(v.slice(0, 500))}
                placeholder="Add a caption (optional)…"
                placeholderTextColor={theme.muted}
                multiline
                style={[
                  styles.createInput,
                  { borderColor: theme.border, color: theme.text, backgroundColor: theme.bg },
                ]}
              />
            </>
          )}

          <TouchableOpacity
            style={[styles.attachMediaBtn, { borderColor: theme.border, backgroundColor: theme.surface }]}
            onPress={() => void pickMedia()}
            activeOpacity={0.8}
          >
            <ImageIcon color={accent.hex} size={18} />
            <Text style={{ color: theme.text, fontWeight: '600' }}>
              {media ? 'Change photo or video' : 'Attach photo or video'}
            </Text>
          </TouchableOpacity>

          <View style={[styles.audienceSegment, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <TouchableOpacity
              style={[
                styles.audienceBtn,
                audience === 'FRIENDS' && { backgroundColor: accent.hex },
              ]}
              onPress={() => setAudience('FRIENDS')}
              activeOpacity={0.85}
            >
              <Users color={audience === 'FRIENDS' ? '#ffffff' : theme.muted} size={15} />
              <Text style={{ color: audience === 'FRIENDS' ? '#ffffff' : theme.text, fontWeight: '700', fontSize: 13 }}>
                All Friends
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.audienceBtn,
                audience === 'CLOSE_FRIENDS' && { backgroundColor: '#059669' },
              ]}
              onPress={() => setAudience('CLOSE_FRIENDS')}
              activeOpacity={0.85}
            >
              <Star color={audience === 'CLOSE_FRIENDS' ? '#ffffff' : theme.muted} size={15} />
              <Text style={{ color: audience === 'CLOSE_FRIENDS' ? '#ffffff' : theme.text, fontWeight: '700', fontSize: 13 }}>
                Close Friends
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[
              styles.postBtn,
              { backgroundColor: accent.hex },
              (!text.trim() && !media) || posting ? styles.postBtnDisabled : null,
            ]}
            onPress={() => void post()}
            disabled={(!text.trim() && !media) || posting}
            activeOpacity={0.85}
          >
            {posting ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.postBtnText}>Share Moment</Text>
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
    marginBottom: 10,
  },
  sectionHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8 },
  sectionCount: { fontSize: 11, fontWeight: '700' },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  newBtnText: { fontSize: 12, fontWeight: '600' },
  barRow: { paddingHorizontal: 16, gap: 10, alignItems: 'stretch' },
  cardWrap: { position: 'relative' },
  storyCard: {
    width: 96,
    height: 132,
    borderRadius: 16,
    overflow: 'hidden',
  },
  loadingCard: { alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  cardFallbackStage: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  cardSnippet: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 15,
  },
  cardScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.28)',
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
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    padding: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardAvatar: { width: '100%', height: '100%', borderRadius: 14 },
  cardAvatarFallback: {
    width: '100%',
    height: '100%',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardAvatarInitial: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  cardBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  closeFriendBadge: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unviewedCountBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unviewedCountText: { color: '#ffffff', fontSize: 10, fontWeight: '800' },
  cardName: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  cardMeta: { color: 'rgba(255,255,255,0.82)', fontSize: 10, fontWeight: '500', marginTop: 1 },
  cardQuickAddBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.55)',
  },
  addCardInner: {
    flex: 1,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 8,
  },
  addAvatarBox: { position: 'relative' },
  addAvatar: { width: 46, height: 46, borderRadius: 23 },
  addAvatarFallback: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addAvatarInitial: { color: '#ffffff', fontSize: 18, fontWeight: '700' },
  plusBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  addCardTitle: { fontSize: 12, fontWeight: '700', textAlign: 'center' },
  addCardSub: { fontSize: 10, marginTop: 2, textAlign: 'center' },
  emptyHintCard: {
    width: 168,
    height: 132,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    padding: 12,
    justifyContent: 'center',
    gap: 5,
  },
  emptyHintTitle: { fontSize: 12, fontWeight: '700' },
  emptyHintSub: { fontSize: 11, lineHeight: 15 },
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
  headerNavBtn: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  headerIconBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 38,
    height: 38,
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
    fontSize: 26,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 34,
  },
  captionBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  captionText: { color: '#ffffff', fontSize: 14, textAlign: 'center' },
  tapZone: { position: 'absolute', top: 0, bottom: 0, width: '30%' },
  viewerFooter: {
    backgroundColor: 'rgba(0,0,0,0.78)',
    paddingTop: 10,
    paddingHorizontal: 14,
    gap: 10,
  },
  reactionBannerText: {
    color: '#34D399',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  reactionsRow: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
  reactionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 999,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  reactionCount: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  ownerAnalyticsPill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 16,
    minHeight: 42,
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
  // Create
  createBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  createPanel: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18, paddingTop: 12 },
  createHeader: { flexDirection: 'row', alignItems: 'center', paddingBottom: 12 },
  createTitle: { fontSize: 18, fontWeight: '700' },
  closeIconWrap: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  stageCard: {
    borderRadius: 20,
    minHeight: 148,
    paddingHorizontal: 18,
    paddingVertical: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stageInput: {
    width: '100%',
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 25,
  },
  stageCount: {
    position: 'absolute',
    right: 14,
    bottom: 10,
    color: 'rgba(255,255,255,0.75)',
    fontSize: 11,
    fontWeight: '600',
  },
  swatchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    marginTop: 14,
  },
  swatchCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchSelected: {
    borderWidth: 2.5,
    borderColor: '#ffffff',
    transform: [{ scale: 1.1 }],
  },
  createInput: {
    borderWidth: 1,
    borderRadius: 14,
    minHeight: 74,
    maxHeight: 120,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    textAlignVertical: 'top',
    marginTop: 10,
  },
  mediaPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 10,
  },
  mediaIconBox: {
    width: 48,
    height: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachMediaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    minHeight: 44,
    marginTop: 14,
  },
  audienceSegment: {
    flexDirection: 'row',
    gap: 6,
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 10,
  },
  audienceBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: 10,
    minHeight: 40,
  },
  postBtn: {
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    marginTop: 14,
  },
  postBtnDisabled: { opacity: 0.45 },
  postBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
});
