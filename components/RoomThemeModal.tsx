import React, { useEffect, useMemo, useState } from 'react';
import { Check, Film, Globe, Lock, Palette, Users, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  ACCENT_THEMES,
  CHAT_BGS,
  THEMES,
  extractChatBgMedia,
  resolveAccentHex,
} from '../constants';
import { Room, ThemeType } from '../types';
import { useBackHandler } from '../utils/backNavigation';
import { triggerHaptic } from '../utils/haptics';
import { VideoThemePickerModal } from './VideoThemePickerModal';

interface RoomThemeModalProps {
  isOpen: boolean;
  onClose: () => void;
  room: Room;
}

export const RoomThemeModal: React.FC<RoomThemeModalProps> = ({ isOpen, onClose, room }) => {
  const {
    theme,
    chatBg,
    authToken,
    isRoomAdmin,
    updateRoomAppearance,
    updateRoomSharedTheme,
    setChatBg,
  } = useApp();

  const isDirect = Boolean(room.isDirect);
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

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (isDirect) {
      setAudience(hasSharedTheme ? 'shared' : 'me');
    } else if (isRoomAdmin) {
      setAudience(hasPersonalOverride && !hasSharedTheme ? 'me' : 'shared');
    } else {
      setAudience('me');
    }
  }, [isOpen, room.id, isDirect, isRoomAdmin, hasSharedTheme, hasPersonalOverride]);

  useBackHandler(isOpen && !showMediaPicker, onClose);

  const peerLabel = useMemo(() => {
    if (!isDirect) return room.name;
    const rawName = room.directParticipant?.name || room.name || 'them';
    return rawName.split(' ')[0];
  }, [isDirect, room.directParticipant?.name, room.name]);

  const effectiveAudience: 'me' | 'shared' = canEditShared ? audience : 'me';

  const activeThemeChoice = (
    effectiveAudience === 'shared'
      ? room.sharedTheme || ''
      : room.theme || ''
  ) as ThemeType | '';
  const activeAccentChoice =
    effectiveAudience === 'shared'
      ? room.sharedAccentColor || ''
      : room.accentColor || '';
  const activeWallpaperChoice =
    effectiveAudience === 'shared'
      ? room.sharedWallpaper || ''
      : room.wallpaper || '';

  const previewTheme: ThemeType =
    room.theme && THEMES[room.theme]
      ? room.theme
      : room.sharedTheme && THEMES[room.sharedTheme]
        ? room.sharedTheme
        : theme;
  const t = THEMES[previewTheme];

  const activeMedia = useMemo(() => {
    const own = extractChatBgMedia(activeWallpaperChoice);
    if (own) return own;
    if (effectiveAudience === 'me' && !activeWallpaperChoice) {
      return extractChatBgMedia(room.sharedWallpaper || chatBg);
    }
    return null;
  }, [activeWallpaperChoice, effectiveAudience, room.sharedWallpaper, chatBg]);

  const ownMedia = extractChatBgMedia(activeWallpaperChoice);

  const applyThemeUpdate = async (updates: {
    theme?: ThemeType | '';
    accentColor?: string;
    wallpaper?: string;
  }) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      if (effectiveAudience === 'shared') {
        await updateRoomSharedTheme(room.id, updates);
      } else {
        await updateRoomAppearance(room.id, updates);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update chat theme');
    } finally {
      setSaving(false);
    }
  };

  const handleSwitchAudience = async (next: 'me' | 'shared') => {
    if (next === effectiveAudience || !canEditShared || saving) return;
    triggerHaptic('selection');
    setError(null);

    if (next === 'shared') {
      if (!hasSharedTheme && hasPersonalOverride) {
        setSaving(true);
        try {
          await updateRoomSharedTheme(room.id, {
            theme: room.theme || '',
            accentColor: room.accentColor || '',
            wallpaper: room.wallpaper || '',
          });
          setAudience('shared');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not share theme');
        } finally {
          setSaving(false);
        }
        return;
      }
      setAudience('shared');
      return;
    }

    // Switching back from 'shared' to 'me'
    if (isDirect && hasSharedTheme) {
      setSaving(true);
      try {
        await updateRoomSharedTheme(room.id, {
          theme: '',
          accentColor: '',
          wallpaper: '',
          preserveCallerPrefs: true,
        });
        setAudience('me');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not update theme visibility');
      } finally {
        setSaving(false);
      }
      return;
    }

    setAudience('me');
  };

  if (!isOpen) return null;

  const hasAnyForAudience = Boolean(
    activeThemeChoice || activeAccentChoice || activeWallpaperChoice
  );

  return (
    <>
      <div
        className="fixed inset-0 z-[220] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
        onClick={onClose}
      >
        <section
          role="dialog"
          aria-modal="true"
          aria-label="Chat theme settings"
          onClick={(e) => e.stopPropagation()}
          className={`w-full sm:max-w-[460px] max-h-[90dvh] flex flex-col ${t.card} rounded-t-3xl sm:rounded-3xl border ${t.border} shadow-2xl overflow-hidden animate-slide-up`}
        >
          <div className={`px-5 py-3.5 border-b ${t.border} flex items-center justify-between gap-3 shrink-0`}>
            <div className="flex items-center gap-2.5 min-w-0">
              <Palette className="w-5 h-5 shrink-0" style={{ color: 'var(--cheza-accent, #007BFF)' }} />
              <div className="min-w-0">
                <h3 className={`text-base font-bold truncate ${t.text}`}>
                  {isDirect ? `Theme with ${peerLabel}` : 'Group Chat Theme'}
                </h3>
                <p className={`text-[11px] truncate ${t.muted}`}>
                  {isDirect
                    ? hasSharedTheme
                      ? `Visible to both you and ${peerLabel}`
                      : hasPersonalOverride
                        ? 'Customized privately for you'
                        : 'Using your default chat theme'
                    : hasSharedTheme
                      ? 'Shared group theme active for members'
                      : 'Customize colors, accent, and photo/video backdrop'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close chat theme"
              className={`min-w-[44px] min-h-[44px] -mr-2 rounded-xl flex items-center justify-center ${t.muted} hover:bg-black/5 dark:hover:bg-white/5`}
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {/* Visibility / Scope Switcher */}
            {canEditShared ? (
              <div className={`p-3 rounded-2xl ${t.surface} border ${t.border} space-y-2`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs font-semibold ${t.text}`}>
                    {isDirect ? 'Who sees this theme?' : 'Apply group theme to'}
                  </span>
                  {saving && (
                    <span className={`text-[11px] ${t.muted}`}>Saving...</span>
                  )}
                </div>

                <div className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl ${t.card} border ${t.border}`}>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSwitchAudience('me')}
                    className={`min-h-[40px] px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 ${
                      effectiveAudience === 'me'
                        ? 'bg-[var(--cheza-accent,#007BFF)] text-white shadow-sm'
                        : `${t.muted} hover:${t.text}`
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Only for me</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSwitchAudience('shared')}
                    className={`min-h-[40px] px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 ${
                      effectiveAudience === 'shared'
                        ? 'bg-[var(--cheza-accent,#007BFF)] text-white shadow-sm'
                        : `${t.muted} hover:${t.text}`
                    }`}
                  >
                    {isDirect ? (
                      <Globe className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Users className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {isDirect ? `Both of us` : 'Everyone in group'}
                    </span>
                  </button>
                </div>

                <p className={`text-[11px] ${t.muted}`}>
                  {effectiveAudience === 'shared'
                    ? isDirect
                      ? `${peerLabel} will automatically see any color, accent, or media backdrop you set here.`
                      : 'Every member in this group will see the theme you configure below.'
                    : isDirect
                      ? `Private to your screen. Turn on "Both of us" to share this look with ${peerLabel}.`
                      : 'Applies only to your personal view of this group.'}
                </p>
              </div>
            ) : (
              <div className={`p-3 rounded-2xl ${t.surface} border ${t.border} flex items-start gap-2.5`}>
                <Lock className={`w-4 h-4 mt-0.5 shrink-0 ${t.muted}`} />
                <p className={`text-xs ${t.muted}`}>
                  {hasSharedTheme
                    ? 'A group admin set a shared theme for everyone. Changes you make here apply only to your own view.'
                    : 'Only group admins can set a theme for everyone. Changes below apply only to you.'}
                </p>
              </div>
            )}

            {/* Color Theme */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className={`text-xs font-semibold ${t.text}`}>Color theme</p>
                {hasAnyForAudience && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      triggerHaptic('light');
                      void applyThemeUpdate({ theme: '', accentColor: '', wallpaper: '' });
                    }}
                    className={`text-[11px] font-semibold ${t.muted} hover:underline disabled:opacity-50`}
                  >
                    {effectiveAudience === 'shared' ? 'Clear shared theme' : 'Reset to default'}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    triggerHaptic('selection');
                    void applyThemeUpdate({ theme: '' });
                  }}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border disabled:opacity-50 ${
                    !activeThemeChoice ? `${t.surface} ${t.text}` : `${t.border} ${t.muted}`
                  }`}
                  style={
                    !activeThemeChoice
                      ? { borderColor: 'var(--cheza-accent, #007BFF)' }
                      : undefined
                  }
                >
                  Default
                </button>
                {(Object.keys(THEMES) as ThemeType[]).map((mode) => {
                  const selected = activeThemeChoice === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        triggerHaptic('selection');
                        void applyThemeUpdate({ theme: mode });
                      }}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border disabled:opacity-50 ${
                        mode === 'amoled' ? 'uppercase' : 'capitalize'
                      } ${selected ? `${t.surface} ${t.text}` : `${t.border} ${t.muted}`}`}
                      style={
                        selected ? { borderColor: 'var(--cheza-accent, #007BFF)' } : undefined
                      }
                    >
                      {mode === 'amoled' ? 'AMOLED' : mode}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bubble & Accent Color */}
            <div>
              <p className={`text-xs font-semibold mb-2 ${t.text}`}>Bubble &amp; accent color</p>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    triggerHaptic('selection');
                    void applyThemeUpdate({ accentColor: '' });
                  }}
                  className={`h-9 px-3 rounded-xl text-xs font-semibold border disabled:opacity-50 ${
                    !activeAccentChoice ? `${t.surface} ${t.text}` : `${t.border} ${t.muted}`
                  }`}
                  style={
                    !activeAccentChoice
                      ? { borderColor: 'var(--cheza-accent, #007BFF)' }
                      : undefined
                  }
                >
                  Default
                </button>
                {ACCENT_THEMES.map((acc) => {
                  const selected = activeAccentChoice === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        triggerHaptic('selection');
                        void applyThemeUpdate({ accentColor: acc.id });
                      }}
                      aria-label={`Set ${acc.label} accent`}
                      className={`w-9 h-9 rounded-full flex items-center justify-center border-2 transition-transform active:scale-95 disabled:opacity-50 ${
                        selected
                          ? 'scale-105 border-white shadow'
                          : 'border-transparent opacity-85 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: acc.hex }}
                    >
                      {selected && <Check className="w-4 h-4 text-white" />}
                    </button>
                  );
                })}
                <label
                  title="Pick any custom bubble color"
                  className={`w-9 h-9 rounded-full border-2 flex items-center justify-center cursor-pointer overflow-hidden transition-transform active:scale-95 ${
                    activeAccentChoice.startsWith('#')
                      ? 'scale-105 border-white shadow'
                      : `${t.border}`
                  }`}
                  style={{
                    background: activeAccentChoice.startsWith('#')
                      ? activeAccentChoice
                      : 'conic-gradient(#ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ef4444)',
                  }}
                >
                  <input
                    type="color"
                    aria-label="Custom accent color"
                    disabled={saving}
                    value={
                      activeAccentChoice.startsWith('#')
                        ? activeAccentChoice
                        : resolveAccentHex(activeAccentChoice, activeThemeChoice || previewTheme)
                    }
                    onChange={(e) => {
                      void applyThemeUpdate({ accentColor: e.target.value });
                    }}
                    className="sr-only"
                  />
                  {activeAccentChoice.startsWith('#') && (
                    <Check className="w-4 h-4 text-white drop-shadow" />
                  )}
                </label>
              </div>
            </div>

            {/* Wallpaper + Picture/Video Theme */}
            <div>
              <p className={`text-xs font-semibold mb-2 ${t.text}`}>Chat wallpaper</p>
              <div className="grid grid-cols-6 gap-1.5">
                {CHAT_BGS.map((bg) => {
                  const roomVal = bg.url || 'none';
                  const selected = activeWallpaperChoice === roomVal;
                  return (
                    <button
                      key={bg.id}
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        triggerHaptic('selection');
                        void applyThemeUpdate({ wallpaper: roomVal });
                      }}
                      title={bg.label}
                      className={`h-11 rounded-xl border-2 relative overflow-hidden transition-all disabled:opacity-50 ${
                        selected ? '' : `${t.border} opacity-80 hover:opacity-100`
                      }`}
                      style={{
                        background: bg.previewStyle,
                        borderColor: selected ? 'var(--cheza-accent, #007BFF)' : undefined,
                      }}
                    >
                      <span className="sr-only">{bg.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className={`mt-3 p-3 rounded-2xl border ${t.border} ${t.surface} flex items-center justify-between gap-3 flex-wrap`}>
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {activeMedia ? (
                    <div className="w-12 h-9 rounded-lg overflow-hidden bg-black shrink-0 border border-white/10">
                      {activeMedia.kind === 'video' ? (
                        <video
                          key={activeMedia.url}
                          src={activeMedia.url}
                          autoPlay
                          loop
                          muted
                          playsInline
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <img
                          key={activeMedia.url}
                          src={activeMedia.url}
                          alt="Chat theme preview"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                  ) : (
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                    >
                      <Film className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className={`text-xs font-bold truncate ${t.text}`}>
                      {ownMedia
                        ? ownMedia.kind === 'video'
                          ? effectiveAudience === 'shared'
                            ? 'Shared video wallpaper'
                            : 'Video wallpaper active'
                          : effectiveAudience === 'shared'
                            ? 'Shared photo wallpaper'
                            : 'Photo wallpaper active'
                        : activeMedia
                          ? activeMedia.kind === 'video'
                            ? 'Inherited video active'
                            : 'Inherited photo active'
                          : 'Photo or Video theme'}
                    </p>
                    <p className={`text-[11px] truncate ${t.muted}`}>
                      {ownMedia
                        ? effectiveAudience === 'shared'
                          ? isDirect
                            ? `Seen by you and ${peerLabel}`
                            : 'Seen by everyone in group'
                          : 'Custom backdrop for this chat'
                        : 'Set a picture or looping clip'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      triggerHaptic('selection');
                      setShowMediaPicker(true);
                    }}
                    className="min-h-[40px] px-3.5 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-50"
                    style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span>{ownMedia ? 'Change' : 'Video Themes'}</span>
                  </button>
                  {ownMedia && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        triggerHaptic('light');
                        void applyThemeUpdate({ wallpaper: '' });
                      }}
                      className={`min-h-[40px] px-3 rounded-xl border ${t.border} ${t.card} text-rose-500 text-xs font-semibold disabled:opacity-50`}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            {error && (
              <p role="alert" className="text-xs text-rose-500 font-medium text-center">
                {error}
              </p>
            )}
          </div>
        </section>
      </div>

      <VideoThemePickerModal
        isOpen={showMediaPicker}
        onClose={() => setShowMediaPicker(false)}
        onSelect={async (themeValue, scope) => {
          if (effectiveAudience === 'shared') {
            await applyThemeUpdate({ wallpaper: themeValue });
          } else if (scope === 'all') {
            await setChatBg(themeValue);
            if (room.wallpaper) {
              await updateRoomAppearance(room.id, { wallpaper: '' });
            }
          } else {
            await applyThemeUpdate({ wallpaper: themeValue });
          }
        }}
        authToken={authToken}
        theme={activeThemeChoice || previewTheme}
        accentHex={
          activeAccentChoice
            ? resolveAccentHex(activeAccentChoice, activeThemeChoice || previewTheme)
            : undefined
        }
        title={
          effectiveAudience === 'shared'
            ? isDirect
              ? `Shared theme with ${peerLabel}`
              : 'Group Photo or Video Theme'
            : `Theme for ${peerLabel}`
        }
        allowScopeChoice={effectiveAudience === 'me'}
        defaultScope="chat"
        scopeChatLabel={isDirect ? peerLabel : 'This chat'}
        activeWallpaper={activeWallpaperChoice || room.sharedWallpaper || chatBg}
      />
    </>
  );
};
