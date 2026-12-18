/**
 * RoomThemeModal — focused bottom sheet for customizing a DM or group chat theme
 * (Only for me vs Both of us / Everyone in group, color theme, bubble accent,
 * backdrop/video wallpaper, and animated bubble style). Mirrors web's RoomThemeModal.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { ResizeMode, Video } from 'expo-av';
import {
  Check,
  Film,
  Globe,
  Lock,
  Palette,
  Sparkles,
  Users,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { findBubbleStyleById } from '@shared/constants/bubbleStyles';
import { getApiBase } from '@shared/services/apiClient';
import type { Room, ThemeType } from '@shared/types';
import { useAuth } from '../context/AuthContext';
import {
  BACKDROP_OPTIONS,
  THEME_OPTIONS,
  extractChatBgMedia,
  resolveAccentHex,
  useTheme,
} from '../context/ThemeContext';
import { patchCachedRoomMeta } from '../services/roomCache';
import BubbleStyleModal from './BubbleStyleModal';
import VideoThemePickerModal from './VideoThemePickerModal';

export interface RoomThemeModalProps {
  visible: boolean;
  room: Room;
  onClose: () => void;
  onUpdateRoom?: (patch: Partial<Room>) => void;
  token: string | null;
}

const ACCENT_CHOICES = ['#007BFF', '#10B981', '#F97316', '#E11D48', '#8B5CF6'];

export default function RoomThemeModal({
  visible,
  room,
  onClose,
  onUpdateRoom,
  token,
}: RoomThemeModalProps) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { theme, accent, chatBg, setVideoChatBg } = useTheme();

  const isDirect = Boolean(room.isDirect);
  const isRoomAdmin = Boolean(
    room.adminIds?.includes(user?.id ?? '') || room.createdBy === user?.id
  );
  const canEditShared = isDirect || isRoomAdmin;
  const hasSharedTheme = Boolean(
    room.sharedTheme || room.sharedAccentColor || room.sharedWallpaper
  );
  const hasPersonalOverride = Boolean(room.theme || room.accentColor || room.wallpaper);

  const [audience, setAudience] = useState<'me' | 'shared'>(() => {
    if (isDirect) return hasSharedTheme ? 'shared' : 'me';
    if (isRoomAdmin) return hasPersonalOverride && !hasSharedTheme ? 'me' : 'shared';
    return 'me';
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showMediaPicker, setShowMediaPicker] = useState(false);
  const [showBubblePicker, setShowBubblePicker] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    if (isDirect) {
      setAudience(hasSharedTheme ? 'shared' : 'me');
    } else if (isRoomAdmin) {
      setAudience(hasPersonalOverride && !hasSharedTheme ? 'me' : 'shared');
    } else {
      setAudience('me');
    }
  }, [visible, room.id, isDirect, isRoomAdmin, hasSharedTheme, hasPersonalOverride]);

  const peerLabel = useMemo(() => {
    if (!isDirect) return room.name;
    const rawName = room.directParticipant?.name || room.name || 'them';
    return rawName.split(' ')[0];
  }, [isDirect, room.directParticipant?.name, room.name]);

  const effectiveAudience: 'me' | 'shared' = canEditShared ? audience : 'me';
  const activeThemeChoice = (
    effectiveAudience === 'shared' ? room.sharedTheme || '' : room.theme || ''
  ) as ThemeType | '';
  const activeAccentChoice =
    effectiveAudience === 'shared' ? room.sharedAccentColor || '' : room.accentColor || '';
  const activeWallpaperChoice =
    effectiveAudience === 'shared' ? room.sharedWallpaper || '' : room.wallpaper || '';

  const ownMedia = extractChatBgMedia(activeWallpaperChoice);
  const inheritedMedia = useMemo(() => {
    if (ownMedia) return ownMedia;
    if (effectiveAudience === 'me' && !activeWallpaperChoice) {
      return extractChatBgMedia(room.sharedWallpaper || chatBg);
    }
    return null;
  }, [ownMedia, effectiveAudience, activeWallpaperChoice, room.sharedWallpaper, chatBg]);

  const baseUrl = (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
  const roomCode = encodeURIComponent(String(room.id).toUpperCase());

  const emitPatch = useCallback(
    (patch: Partial<Room>) => {
      patchCachedRoomMeta(room.id, patch);
      onUpdateRoom?.(patch);
    },
    [room.id, onUpdateRoom]
  );

  const patchPrefs = useCallback(
    async (updates: { theme?: ThemeType | ''; accentColor?: string; wallpaper?: string }) => {
      if (!token) throw new Error('Sign in required');
      const res = await fetch(`${baseUrl}/api/rooms/${roomCode}/prefs`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error('Unable to update chat theme');
    },
    [baseUrl, roomCode, token]
  );

  const patchSharedTheme = useCallback(
    async (updates: {
      theme?: ThemeType | '';
      accentColor?: string;
      wallpaper?: string;
      preserveCallerPrefs?: boolean;
    }) => {
      if (!token) throw new Error('Sign in required');
      const res = await fetch(`${baseUrl}/api/rooms/${roomCode}/shared-theme`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(updates),
      });
      const data = (await res.json().catch(() => ({}))) as {
        room?: Room;
        clearPersonalTheme?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Unable to update shared chat theme');
      if (data.room) {
        emitPatch({
          sharedTheme: data.room.sharedTheme,
          sharedAccentColor: data.room.sharedAccentColor,
          sharedWallpaper: data.room.sharedWallpaper,
          sharedThemeBy: data.room.sharedThemeBy,
          ...(data.clearPersonalTheme
            ? { theme: undefined, accentColor: undefined, wallpaper: undefined }
            : {}),
        });
      }
    },
    [baseUrl, roomCode, token, emitPatch]
  );

  const applyThemeUpdate = useCallback(
    async (updates: { theme?: ThemeType | ''; accentColor?: string; wallpaper?: string }) => {
      if (saving) return;
      setSaving(true);
      setError(null);
      try {
        if (effectiveAudience === 'shared') {
          emitPatch({
            ...(updates.theme !== undefined ? { sharedTheme: updates.theme || undefined } : {}),
            ...(updates.accentColor !== undefined
              ? { sharedAccentColor: updates.accentColor || undefined }
              : {}),
            ...(updates.wallpaper !== undefined
              ? { sharedWallpaper: updates.wallpaper || undefined }
              : {}),
            ...(updates.theme ? { theme: undefined } : {}),
            ...(updates.accentColor ? { accentColor: undefined } : {}),
            ...(updates.wallpaper ? { wallpaper: undefined } : {}),
          });
          await patchSharedTheme(updates);
        } else {
          emitPatch({
            ...(updates.theme !== undefined ? { theme: updates.theme || undefined } : {}),
            ...(updates.accentColor !== undefined
              ? { accentColor: updates.accentColor || undefined }
              : {}),
            ...(updates.wallpaper !== undefined
              ? { wallpaper: updates.wallpaper || undefined }
              : {}),
          });
          await patchPrefs(updates);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to update chat theme');
      } finally {
        setSaving(false);
      }
    },
    [saving, effectiveAudience, emitPatch, patchSharedTheme, patchPrefs]
  );

  const handleSwitchAudience = useCallback(
    async (next: 'me' | 'shared') => {
      if (next === effectiveAudience || !canEditShared || saving) return;
      setError(null);
      setSaving(true);
      try {
        if (next === 'shared') {
          if (!hasSharedTheme && hasPersonalOverride) {
            await patchSharedTheme({
              theme: room.theme || '',
              accentColor: room.accentColor || '',
              wallpaper: room.wallpaper || '',
            });
          }
          setAudience('shared');
          return;
        }
        if (isDirect && hasSharedTheme) {
          await patchSharedTheme({
            theme: '',
            accentColor: '',
            wallpaper: '',
            preserveCallerPrefs: true,
          });
          emitPatch({
            theme: room.sharedTheme || room.theme,
            accentColor: room.sharedAccentColor || room.accentColor,
            wallpaper: room.sharedWallpaper || room.wallpaper,
            sharedTheme: undefined,
            sharedAccentColor: undefined,
            sharedWallpaper: undefined,
          });
        }
        setAudience('me');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not update theme visibility');
      } finally {
        setSaving(false);
      }
    },
    [
      effectiveAudience,
      canEditShared,
      saving,
      hasSharedTheme,
      hasPersonalOverride,
      isDirect,
      room.theme,
      room.accentColor,
      room.wallpaper,
      room.sharedTheme,
      room.sharedAccentColor,
      room.sharedWallpaper,
      patchSharedTheme,
      emitPatch,
    ]
  );

  const hasAnyForAudience = Boolean(
    activeThemeChoice || activeAccentChoice || activeWallpaperChoice
  );
  const activeBubbleDef = findBubbleStyleById(user?.bubbleStyle);
  const isAnimatedBubble = Boolean(activeBubbleDef && activeBubbleDef.animationKind !== 'glass');

  return (
    <>
      <Modal
        visible={visible && !showMediaPicker && !showBubblePicker}
        transparent
        animationType="slide"
        onRequestClose={onClose}
      >
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            {
              paddingBottom: insets.bottom + 16,
              backgroundColor: theme.card,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: theme.border }]} />

          <View style={[styles.header, { borderBottomColor: theme.border }]}>
            <Palette color={accent.hex} size={20} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.headerTitle, { color: theme.text }]} numberOfLines={1}>
                {isDirect ? `Theme with ${peerLabel}` : 'Group Chat Theme'}
              </Text>
              <Text style={[styles.headerSub, { color: theme.muted }]} numberOfLines={1}>
                {isDirect
                  ? hasSharedTheme
                    ? `Visible to both you and ${peerLabel}`
                    : hasPersonalOverride
                      ? 'Customized privately for you'
                      : 'Using your default chat theme'
                  : hasSharedTheme
                    ? 'Shared group theme active for members'
                    : 'Customize colors, accent, and photo/video backdrop'}
              </Text>
            </View>
            {saving && <ActivityIndicator size="small" color={accent.hex} />}
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <X color={theme.muted} size={20} />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {/* Visibility / Scope Switcher */}
            {canEditShared ? (
              <View style={[styles.sectionCard, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <Text style={[styles.sectionCardTitle, { color: theme.text }]}>
                  {isDirect ? 'Who sees this theme?' : 'Apply group theme to'}
                </Text>
                <View style={[styles.audienceToggle, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  <TouchableOpacity
                    style={[
                      styles.audienceBtn,
                      effectiveAudience === 'me' && { backgroundColor: accent.hex },
                    ]}
                    disabled={saving}
                    onPress={() => void handleSwitchAudience('me')}
                    activeOpacity={0.8}
                  >
                    <Lock
                      size={13}
                      color={effectiveAudience === 'me' ? '#ffffff' : theme.muted}
                    />
                    <Text
                      style={[
                        styles.audienceBtnText,
                        { color: effectiveAudience === 'me' ? '#ffffff' : theme.muted },
                      ]}
                    >
                      Only for me
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.audienceBtn,
                      effectiveAudience === 'shared' && { backgroundColor: accent.hex },
                    ]}
                    disabled={saving}
                    onPress={() => void handleSwitchAudience('shared')}
                    activeOpacity={0.8}
                  >
                    {isDirect ? (
                      <Globe
                        size={13}
                        color={effectiveAudience === 'shared' ? '#ffffff' : theme.muted}
                      />
                    ) : (
                      <Users
                        size={13}
                        color={effectiveAudience === 'shared' ? '#ffffff' : theme.muted}
                      />
                    )}
                    <Text
                      style={[
                        styles.audienceBtnText,
                        { color: effectiveAudience === 'shared' ? '#ffffff' : theme.muted },
                      ]}
                    >
                      {isDirect ? 'Both of us' : 'Everyone in group'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <Text style={[styles.helperText, { color: theme.muted }]}>
                  {effectiveAudience === 'shared'
                    ? isDirect
                      ? `${peerLabel} will automatically see any color, accent, or media backdrop you set here.`
                      : 'Every member in this group will see the theme you configure below.'
                    : isDirect
                      ? `Private to your screen. Turn on "Both of us" to share this look with ${peerLabel}.`
                      : 'Applies only to your personal view of this group.'}
                </Text>
              </View>
            ) : (
              <View style={[styles.infoBanner, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <Lock size={15} color={theme.muted} style={{ marginTop: 1 }} />
                <Text style={[styles.helperText, { color: theme.muted, flex: 1 }]}>
                  {hasSharedTheme
                    ? 'A group admin set a shared theme for everyone. Changes you make here apply only to your own view.'
                    : 'Only group admins can set a theme for everyone. Changes below apply only to you.'}
                </Text>
              </View>
            )}

            {/* Color Theme */}
            <View style={styles.block}>
              <View style={styles.blockHeader}>
                <Text style={[styles.blockTitle, { color: theme.text }]}>Color theme</Text>
                {hasAnyForAudience && (
                  <TouchableOpacity
                    disabled={saving}
                    onPress={() =>
                      void applyThemeUpdate({ theme: '', accentColor: '', wallpaper: '' })
                    }
                  >
                    <Text style={{ color: '#EF4444', fontSize: 12, fontWeight: '700' }}>
                      {effectiveAudience === 'shared' ? 'Clear shared theme' : 'Reset to default'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                <TouchableOpacity
                  style={[
                    styles.chip,
                    {
                      backgroundColor: theme.bg,
                      borderColor: !activeThemeChoice ? accent.hex : theme.border,
                    },
                  ]}
                  disabled={saving}
                  onPress={() => void applyThemeUpdate({ theme: '' })}
                >
                  <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>Default</Text>
                </TouchableOpacity>
                {THEME_OPTIONS.map((opt) => {
                  const selected = activeThemeChoice === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: opt.bg,
                          borderColor: selected ? accent.hex : theme.border,
                        },
                      ]}
                      disabled={saving}
                      onPress={() => void applyThemeUpdate({ theme: opt.id })}
                    >
                      <Text style={{ color: opt.text, fontSize: 12, fontWeight: '700' }}>
                        {opt.icon} {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            {/* Bubble & Accent Color */}
            <View style={styles.block}>
              <Text style={[styles.blockTitle, { color: theme.text, marginBottom: 8 }]}>
                Bubble &amp; accent color
              </Text>
              <View style={styles.accentRow}>
                <TouchableOpacity
                  style={[
                    styles.chip,
                    {
                      backgroundColor: theme.bg,
                      borderColor: !activeAccentChoice ? accent.hex : theme.border,
                    },
                  ]}
                  disabled={saving}
                  onPress={() => void applyThemeUpdate({ accentColor: '' })}
                >
                  <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>Default</Text>
                </TouchableOpacity>
                {ACCENT_CHOICES.map((hex) => {
                  const resolvedChoice = activeAccentChoice ? resolveAccentHex(activeAccentChoice) : '';
                  const selected = resolvedChoice.toLowerCase() === hex.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={hex}
                      style={[
                        styles.accentCircle,
                        { backgroundColor: hex },
                        selected && { borderWidth: 2.5, borderColor: '#ffffff' },
                      ]}
                      disabled={saving}
                      onPress={() => void applyThemeUpdate({ accentColor: hex })}
                    >
                      {selected && <Check size={14} color="#ffffff" />}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Chat Wallpaper + Photo/Video Theme */}
            <View style={styles.block}>
              <Text style={[styles.blockTitle, { color: theme.text, marginBottom: 8 }]}>
                Chat wallpaper
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                {BACKDROP_OPTIONS.map((opt) => {
                  const roomVal = opt.url || 'none';
                  const selected = activeWallpaperChoice === roomVal;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[
                        styles.wallpaperChip,
                        {
                          backgroundColor: opt.url ? opt.color1 : theme.bg,
                          borderColor: selected ? accent.hex : theme.border,
                        },
                      ]}
                      disabled={saving}
                      onPress={() => void applyThemeUpdate({ wallpaper: roomVal })}
                    >
                      <Text
                        style={{
                          color:
                            opt.id === 'snow'
                              ? '#0F172A'
                              : opt.url
                                ? '#ffffff'
                                : theme.text,
                          fontSize: 11,
                          fontWeight: '700',
                        }}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <View
                style={[
                  styles.mediaCard,
                  { backgroundColor: theme.bg, borderColor: theme.border },
                ]}
              >
                {inheritedMedia ? (
                  <View style={styles.mediaThumb}>
                    {inheritedMedia.kind === 'video' ? (
                      <Video
                        key={inheritedMedia.url}
                        source={{ uri: inheritedMedia.url }}
                        style={StyleSheet.absoluteFill}
                        resizeMode={ResizeMode.COVER}
                        shouldPlay
                        isLooping
                        isMuted
                      />
                    ) : (
                      <Image
                        key={inheritedMedia.url}
                        source={{ uri: inheritedMedia.url }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                      />
                    )}
                  </View>
                ) : (
                  <View style={[styles.mediaIconBox, { backgroundColor: accent.hex }]}>
                    <Film size={16} color="#ffffff" />
                  </View>
                )}

                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.mediaTitle, { color: theme.text }]} numberOfLines={1}>
                    {ownMedia
                      ? ownMedia.kind === 'video'
                        ? effectiveAudience === 'shared'
                          ? 'Shared video wallpaper'
                          : 'Video wallpaper active'
                        : effectiveAudience === 'shared'
                          ? 'Shared photo wallpaper'
                          : 'Photo wallpaper active'
                      : inheritedMedia
                        ? inheritedMedia.kind === 'video'
                          ? 'Inherited video active'
                          : 'Inherited photo active'
                        : 'Photo or Video theme'}
                  </Text>
                  <Text style={[styles.mediaSub, { color: theme.muted }]} numberOfLines={1}>
                    {ownMedia
                      ? effectiveAudience === 'shared'
                        ? isDirect
                          ? `Seen by you and ${peerLabel}`
                          : 'Seen by everyone in group'
                        : 'Custom backdrop for this chat'
                      : 'Set a picture or looping clip'}
                  </Text>
                </View>

                <TouchableOpacity
                  style={[styles.mediaBtn, { backgroundColor: accent.hex }]}
                  disabled={saving}
                  onPress={() => setShowMediaPicker(true)}
                  activeOpacity={0.85}
                >
                  <Film size={13} color="#ffffff" />
                  <Text style={styles.mediaBtnText}>{ownMedia ? 'Change' : 'Video Themes'}</Text>
                </TouchableOpacity>

                {ownMedia ? (
                  <TouchableOpacity
                    style={[
                      styles.clearMediaBtn,
                      { backgroundColor: theme.card, borderColor: theme.border },
                    ]}
                    disabled={saving}
                    onPress={() => void applyThemeUpdate({ wallpaper: '' })}
                    activeOpacity={0.8}
                  >
                    <Text style={{ color: '#F43F5E', fontSize: 12, fontWeight: '700' }}>Clear</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* Animated Chat Bubbles shortcut */}
            <TouchableOpacity
              style={[
                styles.mediaCard,
                { backgroundColor: theme.bg, borderColor: theme.border, marginTop: 4 },
              ]}
              onPress={() => setShowBubblePicker(true)}
              activeOpacity={0.85}
            >
              <View
                style={[
                  styles.mediaIconBox,
                  {
                    backgroundColor: isAnimatedBubble
                      ? activeBubbleDef!.bgRgba
                      : accent.hex,
                    borderWidth: 1,
                    borderColor: isAnimatedBubble
                      ? activeBubbleDef!.borderRgba
                      : 'rgba(255,255,255,0.2)',
                  },
                ]}
              >
                <Sparkles size={16} color="#ffffff" />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.mediaTitle, { color: theme.text }]} numberOfLines={1}>
                  Bubble Style · {activeBubbleDef?.title ?? 'Translucent Glass'}
                </Text>
                <Text style={[styles.mediaSub, { color: theme.muted }]} numberOfLines={1}>
                  Customize translucent or animated chat bubbles
                </Text>
              </View>
              <View style={[styles.mediaBtn, { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border }]}>
                <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>Customize</Text>
              </View>
            </TouchableOpacity>

            {error ? (
              <Text style={styles.errorText}>{error}</Text>
            ) : null}
          </ScrollView>
        </View>
      </Modal>

      <VideoThemePickerModal
        visible={showMediaPicker}
        onClose={() => setShowMediaPicker(false)}
        onSelect={async (themeValue, scope) => {
          if (effectiveAudience === 'shared') {
            await applyThemeUpdate({ wallpaper: themeValue });
          } else if (scope === 'all') {
            setVideoChatBg(themeValue);
            if (token && baseUrl) {
              await fetch(`${baseUrl}/api/users/me`, {
                method: 'PATCH',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Requested-With': 'ChezaDM',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ chatBg: themeValue }),
              }).catch(() => {});
            }
            if (room.wallpaper) {
              await applyThemeUpdate({ wallpaper: '' });
            }
          } else {
            await applyThemeUpdate({ wallpaper: themeValue });
          }
        }}
        authToken={token}
        title={
          effectiveAudience === 'shared'
            ? isDirect
              ? `Shared theme with ${peerLabel}`
              : 'Group Photo or Video Theme'
            : `Theme for ${peerLabel}`
        }
        subtitle={
          effectiveAudience === 'shared'
            ? isDirect
              ? 'Visible to both of you in this DM.'
              : 'Visible to everyone in this group.'
            : 'Choose for this chat or set as default.'
        }
        allowScopeChoice={effectiveAudience === 'me'}
        defaultScope="chat"
        scopeChatLabel={isDirect ? peerLabel : 'This chat'}
        activeWallpaper={activeWallpaperChoice || room.sharedWallpaper || chatBg}
      />

      <BubbleStyleModal
        visible={showBubblePicker}
        onClose={() => setShowBubblePicker(false)}
        activeBackdrop={activeWallpaperChoice || room.sharedWallpaper || chatBg}
      />
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    maxHeight: '88%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  headerSub: {
    fontSize: 11,
    marginTop: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
  },
  sectionCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    gap: 8,
  },
  sectionCardTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  audienceToggle: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 12,
    padding: 3,
    gap: 4,
  },
  audienceBtn: {
    flex: 1,
    minHeight: 36,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
  },
  audienceBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  helperText: {
    fontSize: 11,
    lineHeight: 16,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  block: {
    gap: 2,
  },
  blockHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  blockTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  chip: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  accentCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wallpaperChip: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minWidth: 74,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaCard: {
    marginTop: 10,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  mediaThumb: {
    width: 44,
    height: 34,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  mediaIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  mediaSub: {
    fontSize: 11,
    marginTop: 1,
  },
  mediaBtn: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  mediaBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  clearMediaBtn: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  errorText: {
    color: '#EF4444',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
});
