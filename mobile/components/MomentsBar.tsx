import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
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
  ChevronLeft,
  ChevronRight,
  Eye,
  Film,
  Image as ImageIcon,
  Plus,
  Repeat,
  Star,
  Trash2,
  Users,
  X as XIcon,
} from 'lucide-react-native';
import { Image as ExpoImage } from 'expo-image';
import { getApiBase } from '@shared/services/apiClient';
import type { Moment, MomentAudience, MomentViewer } from '@shared/types';
import { useTheme } from '../context/ThemeContext';
import { readFileAsBytes, uploadRaw, extFromUri } from '../utils/binary';

export const MOMENT_REACTIONS = ['\u2764\uFE0F', '\uD83D\uDE02', '\uD83D\uDE2E', '\uD83D\uDE4C', '\uD83D\uDD25'];
const STATIC_DURATION_MS = 6500;
const BG_PRESETS = [
  { id: 'none', label: 'None', color: undefined as string | undefined },
  { id: 'violet', label: 'Violet', color: '#7C3AED' },
  { id: 'ocean', label: 'Ocean', color: '#0EA5E9' },
  { id: 'sunset', label: 'Sunset', color: '#F43F5E' },
  { id: 'forest', label: 'Forest', color: '#059669' },
  { id: 'amber', label: 'Amber', color: '#D97706' },
  { id: 'slate', label: 'Slate', color: '#334155' },
];

interface MomentsBarProps {
  token: string | null;
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatarUrl?: string;
}

interface MomentGroup {
  userId: string;
  userName: string;
  avatarUrl?: string;
  moments: Moment[];
  isMine: boolean;
  hasUnviewed: boolean;
}

function resolveUrl(url?: string): string | undefined {
  if (!url) return undefined;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('file://')) return url;
  if (url.startsWith('/')) return `${getApiBase()}${url}`;
  return url;
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

export default function MomentsBar({ token, currentUserId, currentUserName, currentUserAvatarUrl }: MomentsBarProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const [moments, setMoments] = useState<Moment[]>([]);
  const [loading, setLoading] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [groupIdx, setGroupIdx] = useState(0);
  const [momentIdx, setMomentIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [localMediaUri, setLocalMediaUri] = useState<string | null>(null);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [viewers, setViewers] = useState<MomentViewer[] | null>(null);
  const [viewersLoading, setViewersLoading] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const recordedViews = useRef<Set<string>>(new Set());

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
      const list: Moment[] = Array.isArray(data?.moments) ? data.moments : Array.isArray(data) ? data : [];
      setMoments(list);
    } catch {
      // keep last known list
    } finally {
      setLoading(false);
    }
  }, [token, authHeaders]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );

  const groups = useMemo<MomentGroup[]>(() => {
    const map = new Map<string, MomentGroup>();
    for (const m of moments) {
      const existing = map.get(m.userId);
      const group: MomentGroup = existing ?? {
        userId: m.userId,
        userName: m.userName,
        avatarUrl: m.avatarUrl,
        moments: [],
        isMine: m.userId === currentUserId,
        hasUnviewed: false,
      };
      group.moments.push(m);
      if (!m.viewedByMe && m.userId !== currentUserId) group.hasUnviewed = true;
      map.set(m.userId, group);
    }
    const all = Array.from(map.values());
    all.sort((a, b) => {
      if (a.isMine !== b.isMine) return a.isMine ? -1 : 1;
      if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
      return (b.moments[0]?.createdAt ?? 0) - (a.moments[0]?.createdAt ?? 0);
    });
    return all;
  }, [moments, currentUserId]);

  const currentGroup = groups[Math.min(groupIdx, Math.max(0, groups.length - 1))];
  const currentMoment = currentGroup?.moments[Math.min(momentIdx, Math.max(0, currentGroup.moments.length - 1))];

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

  // Auto-advance progress (paused while viewers sheet open)
  useEffect(() => {
    if (!viewerOpen || viewers !== null || !currentMoment) return;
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
  }, [viewerOpen, currentMoment?.id, durationMs, viewers !== null]);

  // Record view once + download media with auth headers
  useEffect(() => {
    if (!viewerOpen || !currentMoment) return;
    const m = currentMoment;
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
    const ext = extFromUri(resolveUrl(m.mediaUrl) ?? 'moment.jpg', m.mediaType?.includes('video') ? 'mp4' : 'jpg');
    const dest = `${FileSystem.cacheDirectory ?? ''}moment_${m.id}.${ext}`;
    (async () => {
      setMediaLoading(true);
      try {
        const info = await FileSystem.getInfoAsync(dest);
        if (!info.exists) {
          await FileSystem.downloadAsync(resolveUrl(m.mediaUrl) ?? '', dest, { headers: authHeaders() });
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

  const openViewer = (gIdx: number, mIdx = 0) => {
    setGroupIdx(gIdx);
    setMomentIdx(mIdx);
    setProgress(0);
    setViewerOpen(true);
  };

  const sendReaction = async (emoji: string) => {
    if (!currentMoment || !token) return;
    const prev = currentMoment.myReaction;
    setMoments((list) =>
      list.map((m) => {
        if (m.id !== currentMoment.id) return m;
        const reactions = { ...m.reactions };
        if (prev) reactions[prev] = Math.max(0, (reactions[prev] ?? 1) - 1);
        if (prev !== emoji) reactions[emoji] = (reactions[emoji] ?? 0) + 1;
        return { ...m, reactions, myReaction: prev === emoji ? undefined : emoji };
      })
    );
    try {
      const res = await fetch(`${getApiBase()}/api/moments/${encodeURIComponent(currentMoment.id)}/reactions`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ emoji }),
      });
      if (!res.ok) throw new Error('reaction failed');
    } catch {
      void refresh();
    }
  };

  const loadViewers = async () => {
    if (!currentMoment || !token) return;
    setViewersLoading(true);
    setViewers([]);
    try {
      const res = await fetch(`${getApiBase()}/api/moments/${encodeURIComponent(currentMoment.id)}/views`, {
        headers: authHeaders(),
      });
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
            const res = await fetch(`${getApiBase()}/api/moments/${encodeURIComponent(currentMoment.id)}`, {
              method: 'DELETE',
              headers: authHeaders(),
            });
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
      const res = await fetch(`${getApiBase()}/api/moments/${encodeURIComponent(currentMoment.id)}/repost`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error('repost failed');
      Alert.alert('Reposted', 'Added to your moments.');
      void refresh();
    } catch {
      Alert.alert('Could not repost', 'This moment may have expired.');
    }
  };

  const myGroup = groups.find((g) => g.isMine);

  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={styles.barRow}
      >
        {/* Your story */}
        <TouchableOpacity style={styles.storyItem} onPress={() => setShowCreate(true)} activeOpacity={0.8}>
          <View style={[styles.storyRing, { borderColor: theme.border }]}>
            {resolveUrl(currentUserAvatarUrl || myGroup?.avatarUrl) ? (
              <ExpoImage source={{ uri: resolveUrl(currentUserAvatarUrl || myGroup?.avatarUrl) }} style={styles.storyAvatar} contentFit="cover" />
            ) : (
              <View style={[styles.storyAvatarFallback, { backgroundColor: '#7C3AED' }]}>
                <Text style={styles.storyAvatarInitial}>
                  {(currentUserName ?? 'You').slice(0, 1).toUpperCase()}
                </Text>
              </View>
            )}
            <View style={styles.plusBadge}>
              <Plus color="#ffffff" size={12} strokeWidth={3} />
            </View>
          </View>
          <Text style={[styles.storyName, { color: theme.text }]} numberOfLines={1}>Your story</Text>
        </TouchableOpacity>

        {loading && moments.length === 0 ? (
          <View style={styles.storyItem}>
            <ActivityIndicator color={theme.muted} />
          </View>
        ) : null}

        {groups
          .filter((g) => !g.isMine)
          .map((g) => {
            const gIdx = groups.indexOf(g);
            const first = g.moments[0];
            return (
              <TouchableOpacity key={g.userId} style={styles.storyItem} onPress={() => openViewer(gIdx)} activeOpacity={0.8}>
                <View style={[styles.storyRing, { borderColor: g.hasUnviewed ? '#E1306C' : theme.border, borderWidth: g.hasUnviewed ? 2.5 : 1.5 }]}>
                  {resolveUrl(g.avatarUrl) ? (
                    <ExpoImage source={{ uri: resolveUrl(g.avatarUrl) }} style={styles.storyAvatar} contentFit="cover" />
                  ) : (
                    <View style={[styles.storyAvatarFallback, { backgroundColor: '#0EA5E9' }]}>
                      <Text style={styles.storyAvatarInitial}>{g.userName.slice(0, 1).toUpperCase()}</Text>
                    </View>
                  )}
                </View>
                <Text style={[styles.storyName, { color: theme.text }]} numberOfLines={1}>{g.userName}</Text>
                {first ? (
                  <Text style={{ color: theme.muted, fontSize: 10 }}>{timeAgo(first.createdAt)}</Text>
                ) : null}
              </TouchableOpacity>
            );
          })}
      </ScrollView>
      {myGroup ? (
        <TouchableOpacity onPress={() => openViewer(groups.indexOf(myGroup))} style={styles.myStoriesRow}>
          <Eye color={theme.muted} size={14} />
          <Text style={{ color: theme.muted, fontSize: 12 }}>
            You have {myGroup.moments.length} active {myGroup.moments.length === 1 ? 'moment' : 'moments'}
          </Text>
        </TouchableOpacity>
      ) : null}

      {/* ============================ Viewer ============================ */}
      <Modal visible={viewerOpen} animationType="fade" onRequestClose={closeViewer}>
        <View style={[styles.viewerRoot, { paddingTop: insets.top }]}>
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
                            i < momentIdx ? '100%' : i === momentIdx ? `${Math.round(progress * 100)}%` : '0%',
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
                  <Text style={styles.viewerName} numberOfLines={1}>
                    {currentGroup.userName}
                    {currentMoment.repostedFromName ? ` · reposted ${currentMoment.repostedFromName}` : ''}
                  </Text>
                  <Text style={styles.viewerTime}>
                    {timeAgo(currentMoment.createdAt)} ago ·{' '}
                    {currentMoment.audience === 'CLOSE_FRIENDS' ? 'Close friends' : 'Friends'}
                  </Text>
                </View>
                {currentMoment.userId === currentUserId ? (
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
                <Pressable onPress={goBack} hitSlop={10} style={styles.headerNavBtn}>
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
                      resizeMode={ResizeMode.COVER}
                      shouldPlay
                      isLooping={false}
                      onPlaybackStatusUpdate={(s) => {
                        if (s.isLoaded && s.didJustFinish) advance();
                      }}
                    />
                  ) : (
                    <ExpoImage source={{ uri: localMediaUri }} style={styles.viewerMedia} contentFit="cover" />
                  )
                ) : (
                  <View style={[styles.viewerTextCard, { backgroundColor: currentMoment.bgColor ?? '#7C3AED' }]}>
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

              {/* Reactions */}
              <View style={[styles.reactionsRow, { paddingBottom: insets.bottom + 14 }]}>
                {MOMENT_REACTIONS.map((emoji) => {
                  const count = currentMoment.reactions[emoji] ?? 0;
                  const active = currentMoment.myReaction === emoji;
                  return (
                    <TouchableOpacity
                      key={emoji}
                      style={[styles.reactionBtn, active && styles.reactionBtnActive]}
                      onPress={() => void sendReaction(emoji)}
                      activeOpacity={0.8}
                    >
                      <Text style={{ fontSize: 20 }}>{emoji}</Text>
                      {count > 0 ? <Text style={styles.reactionCount}>{count}</Text> : null}
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Viewers sheet */}
              {viewers !== null ? (
                <View style={styles.viewersSheetWrap}>
                  <View style={[styles.viewersSheet, { backgroundColor: theme.card, paddingBottom: insets.bottom + 12 }]}>
                    <View style={styles.viewersHeader}>
                      <Text style={[styles.viewersTitle, { color: theme.text }]}>
                        Seen by {viewers.length}
                      </Text>
                      <TouchableOpacity onPress={() => setViewers(null)} hitSlop={8}>
                        <XIcon color={theme.muted} size={20} />
                      </TouchableOpacity>
                    </View>
                    {viewersLoading ? (
                      <ActivityIndicator color={theme.muted} style={{ marginVertical: 20 }} />
                    ) : viewers.length === 0 ? (
                      <Text style={{ color: theme.muted, paddingVertical: 16, textAlign: 'center' }}>No views yet</Text>
                    ) : (
                      <ScrollView style={{ maxHeight: 320 }}>
                        {viewers.map((v) => (
                          <View key={v.userId} style={styles.viewerRow}>
                            {resolveUrl(v.avatarUrl) ? (
                              <ExpoImage source={{ uri: resolveUrl(v.avatarUrl) }} style={styles.viewerAvatar} contentFit="cover" />
                            ) : (
                              <View style={[styles.viewerAvatar, styles.viewerAvatarFallback]}>
                                <Text style={styles.viewerAvatarInitial}>{v.userName.slice(0, 1).toUpperCase()}</Text>
                              </View>
                            )}
                            <View style={{ flex: 1 }}>
                              <Text style={{ color: theme.text, fontWeight: '600' }} numberOfLines={1}>{v.userName}</Text>
                              <Text style={{ color: theme.muted, fontSize: 12 }}>{timeAgo(v.viewedAt)} ago</Text>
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
        </View>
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
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [bgColor, setBgColor] = useState<string | undefined>(undefined);
  const [audience, setAudience] = useState<MomentAudience>('FRIENDS');
  const [media, setMedia] = useState<{ uri: string; mimeType?: string; name?: string; isVideo: boolean } | null>(null);
  const [posting, setPosting] = useState(false);

  const reset = () => {
    setText('');
    setBgColor(undefined);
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
        const meta = { text: trimmed, bgColor, audience };
        await uploadRaw(`${getApiBase()}/api/moments/upload`, {
          Authorization: `Bearer ${token}`,
          'X-File-Mime': mime,
          'X-File-Name': encodeURIComponent(name),
          'X-Moment-Meta': encodeURIComponent(JSON.stringify(meta)),
        }, bytes);
      } else {
        const res = await fetch(`${getApiBase()}/api/moments`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: trimmed, bgColor, audience }),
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

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={styles.createBackdrop} activeOpacity={1} onPress={onClose} />
      <View style={[styles.createPanel, { backgroundColor: theme.card, paddingBottom: insets.bottom + 14 }]}>
        <View style={styles.createHeader}>
          <Text style={[styles.createTitle, { color: theme.text }]}>New moment</Text>
          <TouchableOpacity onPress={onClose} hitSlop={8}>
            <XIcon color={theme.muted} size={20} />
          </TouchableOpacity>
        </View>

        <TextInput
          value={text}
          onChangeText={(v) => setText(v.slice(0, 500))}
          placeholder="Share a thought…"
          placeholderTextColor={theme.muted}
          multiline
          style={[styles.createInput, { borderColor: theme.border, color: theme.text, backgroundColor: theme.bg }]}
        />
        <Text style={[styles.charCount, { color: theme.muted }]}>{text.length}/500</Text>

        {media ? (
          <View style={[styles.mediaPreview, { borderColor: theme.border }]}>
            {media.isVideo ? (
              <Film color={theme.muted} size={22} />
            ) : (
              <Image source={{ uri: media.uri }} style={{ width: 44, height: 44, borderRadius: 8 }} />
            )}
            <Text style={{ color: theme.text, flex: 1 }} numberOfLines={1}>{media.name ?? (media.isVideo ? 'Video' : 'Photo')}</Text>
            <TouchableOpacity onPress={() => setMedia(null)} hitSlop={8}>
              <XIcon color={theme.muted} size={18} />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={[styles.attachMediaBtn, { borderColor: theme.border }]} onPress={() => void pickMedia()} activeOpacity={0.8}>
            <ImageIcon color={theme.muted} size={18} />
            <Text style={{ color: theme.muted, fontWeight: '600' }}>Add photo or video</Text>
          </TouchableOpacity>
        )}

        <Text style={[styles.sectionLabel, { color: theme.muted }]}>BACKGROUND</Text>
        <View style={styles.bgRow}>
          {BG_PRESETS.map((preset) => (
            <TouchableOpacity
              key={preset.id}
              style={[
                styles.bgChip,
                { backgroundColor: preset.color ?? theme.bg, borderColor: theme.border },
                bgColor === preset.color && styles.bgChipActive,
              ]}
              onPress={() => setBgColor(preset.color)}
              activeOpacity={0.8}
            >
              <Text style={{ color: preset.color ? '#ffffff' : theme.muted, fontSize: 11, fontWeight: '700' }}>{preset.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={[styles.sectionLabel, { color: theme.muted }]}>WHO CAN SEE</Text>
        <View style={styles.audienceRow}>
          <TouchableOpacity
            style={[styles.audienceBtn, { borderColor: theme.border }, audience === 'FRIENDS' && styles.audienceBtnActive]}
            onPress={() => setAudience('FRIENDS')}
            activeOpacity={0.8}
          >
            <Users color={audience === 'FRIENDS' ? '#ffffff' : theme.muted} size={16} />
            <Text style={{ color: audience === 'FRIENDS' ? '#ffffff' : theme.text, fontWeight: '700' }}>Friends</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.audienceBtn, { borderColor: theme.border }, audience === 'CLOSE_FRIENDS' && styles.audienceBtnActive]}
            onPress={() => setAudience('CLOSE_FRIENDS')}
            activeOpacity={0.8}
          >
            <Star color={audience === 'CLOSE_FRIENDS' ? '#ffffff' : theme.muted} size={16} />
            <Text style={{ color: audience === 'CLOSE_FRIENDS' ? '#ffffff' : theme.text, fontWeight: '700' }}>Close friends</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={[styles.postBtn, (!text.trim() && !media) || posting ? styles.postBtnDisabled : null]}
          onPress={() => void post()}
          disabled={(!text.trim() && !media) || posting}
          activeOpacity={0.85}
        >
          {posting ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.postBtnText}>Post moment</Text>}
        </TouchableOpacity>
        <Text style={[styles.expireNote, { color: theme.muted }]}>Moments expire after 24 hours.</Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  barRow: { paddingHorizontal: 16, paddingVertical: 10, gap: 14, alignItems: 'flex-start' },
  storyItem: { alignItems: 'center', width: 68 },
  storyRing: {
    width: 62, height: 62, borderRadius: 31,
    alignItems: 'center', justifyContent: 'center',
  },
  storyAvatar: { width: 54, height: 54, borderRadius: 27 },
  storyAvatarFallback: {
    width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center',
  },
  storyAvatarInitial: { color: '#ffffff', fontSize: 20, fontWeight: '700' },
  storyName: { fontSize: 11, fontWeight: '600', marginTop: 5, textAlign: 'center' },
  plusBadge: {
    position: 'absolute', right: 0, bottom: 0,
    width: 20, height: 20, borderRadius: 10,
    backgroundColor: '#0EA5E9', alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: '#ffffff',
  },
  myStoriesRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 18, paddingBottom: 8 },
  // Viewer
  viewerRoot: { flex: 1, backgroundColor: '#000000' },
  segmentsRow: { flexDirection: 'row', gap: 5, paddingHorizontal: 14, paddingTop: 10 },
  segmentTrack: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' },
  segmentFill: { height: '100%', backgroundColor: '#ffffff' },
  viewerHeader: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 8, paddingVertical: 10 },
  headerNavBtn: { padding: 4 },
  headerIconBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 7 },
  viewerName: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  viewerTime: { color: 'rgba(255,255,255,0.75)', fontSize: 12, marginTop: 1 },
  viewerBody: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  viewerMedia: { width: '100%', height: '100%' },
  viewerTextCard: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  viewerText: { color: '#ffffff', fontSize: 26, fontWeight: '700', textAlign: 'center', lineHeight: 34 },
  captionBar: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 16, paddingVertical: 12,
  },
  captionText: { color: '#ffffff', fontSize: 15 },
  tapZone: { position: 'absolute', top: 0, bottom: 0, width: '35%' },
  reactionsRow: {
    flexDirection: 'row', justifyContent: 'center', gap: 10,
    paddingTop: 12, paddingHorizontal: 16,
  },
  reactionBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 999,
    paddingHorizontal: 12, paddingVertical: 8,
  },
  reactionBtnActive: { backgroundColor: 'rgba(225,48,108,0.45)' },
  reactionCount: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  viewerEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  viewerCloseBtn: { padding: 10 },
  viewersSheetWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  viewersSheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 8 },
  viewersHeader: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  viewersTitle: { flex: 1, fontSize: 16, fontWeight: '700' },
  viewerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 },
  viewerAvatar: { width: 40, height: 40, borderRadius: 20 },
  viewerAvatarFallback: { backgroundColor: '#0EA5E9', alignItems: 'center', justifyContent: 'center' },
  viewerAvatarInitial: { color: '#ffffff', fontWeight: '700' },
  // Create
  createBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  createPanel: { borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 8 },
  createHeader: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  createTitle: { flex: 1, fontSize: 17, fontWeight: '700' },
  createInput: {
    borderWidth: 1, borderRadius: 12, minHeight: 84, maxHeight: 140,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, textAlignVertical: 'top',
  },
  charCount: { alignSelf: 'flex-end', fontSize: 11, marginTop: 4 },
  mediaPreview: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderWidth: 1, borderRadius: 12, padding: 10, marginTop: 10,
  },
  attachMediaBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1, borderStyle: 'dashed', borderRadius: 12,
    paddingVertical: 12, paddingHorizontal: 14, marginTop: 10,
  },
  sectionLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5, marginTop: 16, marginBottom: 8 },
  bgRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  bgChip: { borderWidth: 2, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  bgChipActive: { borderColor: '#E1306C' },
  audienceRow: { flexDirection: 'row', gap: 10 },
  audienceBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
    borderWidth: 1, borderRadius: 12, paddingVertical: 12,
  },
  audienceBtnActive: { backgroundColor: '#E1306C', borderColor: '#E1306C' },
  postBtn: {
    backgroundColor: '#E1306C', borderRadius: 14, alignItems: 'center',
    paddingVertical: 14, marginTop: 18,
  },
  postBtnDisabled: { opacity: 0.45 },
  postBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  expireNote: { textAlign: 'center', fontSize: 12, marginTop: 10 },
});
