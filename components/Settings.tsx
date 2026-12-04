import React, { useEffect, useState, useRef } from 'react';
import {
  AtSign,
  Bell,
  BellOff,
  Camera,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../context/NotificationContext';
import { ThemeType } from '../types';
import { THEMES, CHAT_BGS, ACCENT_THEMES } from '../constants';
import { VIBE_PRESETS } from '../data/funPrompts';
import { ThemeIcon } from './Icons';
import { PWAInstallButton } from './PWAInstallButton';
import { getDefaultAvatarUrl } from '../utils/avatar';
import { ANDROID_RELEASES_URL } from '../utils/androidApp';
import { triggerHaptic } from '../utils/haptics';
import { useAppUpdate } from '../utils/appUpdater';

interface SettingsProps {
  onClose: () => void;
}

const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
};

export const Settings: React.FC<SettingsProps> = ({ onClose }) => {
  const {
    theme,
    setAppTheme,
    accentColor,
    setAccentTheme,
    currentUser,
    updateUser,
    upgradeAccount,
    chatBg,
    setChatBg,
    logout,
    push,
  } = useApp();
  const { prefs, desktopPermission, toggleSound, toggleDesktopAlerts, notify } = useNotifications();
  const {
    currentBuildId,
    currentBuiltAt,
    latestDeploy,
    updateAvailable,
    isChecking,
    isUpdating,
    lastCheckedAt,
    statusMessage,
    error: updateError,
    checkForUpdates,
    applyUpdate,
    androidRelease,
    shellVersion,
    apkUpdateAvailable,
  } = useAppUpdate();

  // Web visitors on Android get the APK download; the wrapper itself does not.
  const isAndroidBrowser =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
  const [profileName, setProfileName] = useState(currentUser?.name || '');
  const [profileUsername, setProfileUsername] = useState(currentUser?.username || '');
  const [profileEmail, setProfileEmail] = useState(currentUser?.email || '');
  const [profilePhone, setProfilePhone] = useState(currentUser?.phone || '');
  const [profileLocation, setProfileLocation] = useState(currentUser?.location || '');
  const [profileBio, setProfileBio] = useState(currentUser?.bio || '');
  const [profileVibe, setProfileVibe] = useState(currentUser?.vibe || '');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Guest-to-registered account upgrade state
  const [upgradeUsername, setUpgradeUsername] = useState('');
  const [upgradePassword, setUpgradePassword] = useState('');
  const [showUpgradePassword, setShowUpgradePassword] = useState(false);
  const [upgradeError, setUpgradeError] = useState<string | null>(null);
  const [isUpgrading, setIsUpgrading] = useState(false);

  const [waConfig, setWaConfig] = useState(
    currentUser?.whatsappBot || { apiKey: '', webhookUrl: '', enabled: false }
  );
  const [copiedId, setCopiedId] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const t = THEMES[theme];

  const handleNameBlur = () => {
    if (profileName.trim() && profileName.trim() !== currentUser?.name) {
      updateUser({ name: profileName.trim() }).catch(() => {});
    }
  };

  const handleVibeBlur = () => {
    if (profileVibe.trim() !== (currentUser?.vibe || '')) {
      updateUser({ vibe: profileVibe.trim() }).catch(() => {});
    }
  };

  const handleSaveAll = async () => {
    setProfileError(null);
    setIsSaving(true);
    try {
      await updateUser({
        name: profileName.trim() || currentUser?.name,
        username: !currentUser?.isAnonymous && profileUsername.trim()
          ? profileUsername.trim().replace(/^@+/, '')
          : undefined,
        email: profileEmail.trim(),
        phone: profilePhone.trim(),
        location: profileLocation.trim(),
        bio: profileBio.trim(),
        vibe: profileVibe.trim(),
        whatsappBot: waConfig,
      });
      notify({
        kind: 'success',
        title: 'Settings saved',
        body: 'Your profile preferences have been updated.',
        skipInbox: true,
      });
      onClose();
    } catch (err: any) {
      setProfileError(err?.message || 'Could not update profile');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpgradeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpgradeError(null);
    const cleanUsername = upgradeUsername.trim().replace(/^@+/, '');
    if (!/^[a-zA-Z0-9._-]{3,24}$/.test(cleanUsername)) {
      setUpgradeError('Username must be 3-24 characters using letters, numbers, ., _, or -.');
      return;
    }
    if (upgradePassword.length < 6) {
      setUpgradeError('Password must be at least 6 characters.');
      return;
    }
    setIsUpgrading(true);
    try {
      await upgradeAccount({
        username: cleanUsername,
        password: upgradePassword,
        name: profileName.trim() || currentUser?.name,
        email: profileEmail.trim() || undefined,
        phone: profilePhone.trim() || undefined,
        location: profileLocation.trim() || undefined,
        bio: profileBio.trim() || undefined,
        vibe: profileVibe.trim() || undefined,
        avatarUrl: currentUser?.avatarUrl,
      });
      setProfileUsername(cleanUsername);
      setUpgradeUsername('');
      setUpgradePassword('');
    } catch (err: any) {
      setUpgradeError(err?.message || 'Failed to save account');
    } finally {
      setIsUpgrading(false);
    }
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const base64 = await fileToBase64(file);
      updateUser({ avatarUrl: base64 });
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings and preferences"
      className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-lg ${t.card} rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl animate-slide-up max-h-[90dvh] overflow-y-auto border ${t.border}`}
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-4" />

        <div className="flex justify-between items-center mb-6">
          <h2 className={`text-xl font-bold ${t.text}`}>Settings</h2>
          <button
            onClick={onClose}
            aria-label="Close settings"
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-black/5 rounded-xl transition-colors ${t.text}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-8">
          {/* Profile Section */}
          <section>
            <h3 className={`text-xs font-semibold mb-4 ${t.muted}`}>Profile</h3>
            <div className="flex flex-col sm:flex-row items-center gap-5">
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                className="relative group shrink-0"
              >
                <img
                  src={
                    currentUser?.avatarUrl ||
                    getDefaultAvatarUrl(currentUser?.username || currentUser?.id || currentUser?.name)
                  }
                  width={96}
                  height={96}
                  referrerPolicy="no-referrer"
                  className={`w-24 h-24 rounded-2xl border ${t.border} bg-slate-100 object-cover`}
                  alt="Avatar"
                />
                <div className="absolute -bottom-2 -right-2 bg-[var(--cheza-accent,#007BFF)] text-white w-8 h-8 rounded-xl flex items-center justify-center shadow-md">
                  <Camera className="w-4 h-4" />
                </div>
                <input
                  type="file"
                  ref={avatarInputRef}
                  className="hidden"
                  accept="image/*"
                  onChange={handleAvatarChange}
                />
              </button>

              <div className="flex-1 w-full space-y-2.5">
                <label className={`block text-xs font-medium ${t.muted}`}>Display nickname</label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  onBlur={handleNameBlur}
                  className={`w-full px-4 py-3 rounded-xl font-semibold text-sm border outline-none focus:border-[var(--cheza-accent,#007BFF)] transition-colors ${t.border} ${t.input} ${t.text}`}
                  placeholder="Nickname"
                />
                <div className="flex items-center justify-between pt-1">
                  <span className={`text-xs font-mono ${t.muted}`}>ID: {currentUser?.id}</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(currentUser?.id || '');
                      setCopiedId(true);
                      setTimeout(() => setCopiedId(false), 1500);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--cheza-accent,#007BFF)] hover:underline"
                  >
                    {copiedId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId ? 'Copied' : 'Copy ID'}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {!currentUser?.isAnonymous && (
                <div>
                  <label className={`block text-xs font-medium ${t.muted} mb-1`}>Username</label>
                  <div className="relative">
                    <AtSign className={`w-4 h-4 ${t.muted} absolute left-3.5 top-1/2 -translate-y-1/2`} />
                    <input
                      type="text"
                      value={profileUsername}
                      onChange={(e) => setProfileUsername(e.target.value)}
                      placeholder="username"
                      className={`w-full pl-9 pr-4 py-2.5 rounded-xl font-medium text-xs border outline-none focus:border-[var(--cheza-accent,#007BFF)] transition-colors ${t.border} ${t.input} ${t.text}`}
                    />
                  </div>
                </div>
              )}

              <div>
                <label className={`block text-xs font-medium ${t.muted} mb-1`}>Email</label>
                <div className="relative">
                  <Mail className={`w-4 h-4 ${t.muted} absolute left-3.5 top-1/2 -translate-y-1/2`} />
                  <input
                    type="email"
                    value={profileEmail}
                    onChange={(e) => setProfileEmail(e.target.value)}
                    placeholder="you@example.com"
                    className={`w-full pl-9 pr-4 py-2.5 rounded-xl font-medium text-xs border outline-none focus:border-[var(--cheza-accent,#007BFF)] transition-colors ${t.border} ${t.input} ${t.text}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`block text-xs font-medium ${t.muted} mb-1`}>Phone</label>
                  <div className="relative">
                    <Phone className={`w-4 h-4 ${t.muted} absolute left-3.5 top-1/2 -translate-y-1/2`} />
                    <input
                      type="tel"
                      value={profilePhone}
                      onChange={(e) => setProfilePhone(e.target.value)}
                      placeholder="+254 7..."
                      className={`w-full pl-9 pr-3 py-2.5 rounded-xl font-medium text-xs border outline-none focus:border-[var(--cheza-accent,#007BFF)] transition-colors ${t.border} ${t.input} ${t.text}`}
                    />
                  </div>
                </div>
                <div>
                  <label className={`block text-xs font-medium ${t.muted} mb-1`}>Location</label>
                  <div className="relative">
                    <MapPin className={`w-4 h-4 ${t.muted} absolute left-3.5 top-1/2 -translate-y-1/2`} />
                    <input
                      type="text"
                      value={profileLocation}
                      onChange={(e) => setProfileLocation(e.target.value)}
                      placeholder="Nairobi, KE"
                      className={`w-full pl-9 pr-3 py-2.5 rounded-xl font-medium text-xs border outline-none focus:border-[var(--cheza-accent,#007BFF)] transition-colors ${t.border} ${t.input} ${t.text}`}
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className={`block text-xs font-medium ${t.muted} mb-1`}>Bio</label>
                <input
                  type="text"
                  maxLength={200}
                  value={profileBio}
                  onChange={(e) => setProfileBio(e.target.value)}
                  placeholder="Tell people a bit about yourself"
                  className={`w-full px-4 py-2.5 rounded-xl font-medium text-xs border outline-none focus:border-[var(--cheza-accent,#007BFF)] transition-colors ${t.border} ${t.input} ${t.text}`}
                />
              </div>

              <div className="space-y-2">
                <label className={`block text-xs font-medium ${t.muted}`}>Status / Vibe</label>
                <input
                  type="text"
                  maxLength={40}
                  value={profileVibe}
                  onChange={(e) => setProfileVibe(e.target.value)}
                  onBlur={handleVibeBlur}
                  placeholder="What are you up to right now?"
                  className={`w-full px-4 py-2.5 rounded-xl font-medium text-xs border outline-none focus:border-[var(--cheza-accent,#007BFF)] transition-colors ${t.border} ${t.input} ${t.text}`}
                />
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {VIBE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setProfileVibe(preset);
                        updateUser({ vibe: preset }).catch(() => {});
                      }}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-medium border transition-colors ${
                        profileVibe === preset
                          ? 'border-[var(--cheza-accent,#007BFF)] bg-[var(--cheza-accent-soft)] text-[var(--cheza-accent,#007BFF)]'
                          : `${t.border} ${t.surface} ${t.muted} hover:opacity-80`
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {profileError && (
                <p className="text-rose-500 text-xs font-medium">{profileError}</p>
              )}
            </div>

            {currentUser?.isAnonymous && (
              <form
                onSubmit={handleUpgradeSubmit}
                className={`mt-5 p-4 rounded-2xl ${t.surface} border border-[var(--cheza-accent-line)] space-y-3`}
              >
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-[var(--cheza-accent,#007BFF)] shrink-0 mt-0.5" />
                  <div>
                    <h4 className={`text-xs font-bold ${t.text}`}>Save Account Permanently</h4>
                    <p className={`text-[11px] ${t.muted}`}>
                      Add a username and password so you keep your rooms and profile across devices and logins.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="relative">
                    <AtSign className={`w-3.5 h-3.5 ${t.muted} absolute left-3 top-1/2 -translate-y-1/2`} />
                    <input
                      type="text"
                      required
                      placeholder="Choose username"
                      value={upgradeUsername}
                      onChange={(e) => setUpgradeUsername(e.target.value)}
                      className={`w-full pl-8 pr-3 py-2.5 rounded-xl text-xs font-medium border outline-none focus:border-[var(--cheza-accent,#007BFF)] ${t.border} ${t.card} ${t.text}`}
                    />
                  </div>
                  <div className="relative">
                    <input
                      type={showUpgradePassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      placeholder="Password (6+ chars)"
                      value={upgradePassword}
                      onChange={(e) => setUpgradePassword(e.target.value)}
                      className={`w-full pl-3 pr-9 py-2.5 rounded-xl text-xs font-medium border outline-none focus:border-[var(--cheza-accent,#007BFF)] ${t.border} ${t.card} ${t.text}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowUpgradePassword((prev) => !prev)}
                      aria-label={showUpgradePassword ? 'Hide password' : 'Show password'}
                      className={`absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center ${t.muted}`}
                    >
                      {showUpgradePassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                {upgradeError && <p className="text-rose-500 text-xs font-medium">{upgradeError}</p>}
                <button
                  type="submit"
                  disabled={isUpgrading}
                  className="w-full min-h-[44px] py-2.5 px-4 bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold rounded-xl transition-colors disabled:opacity-50"
                >
                  {isUpgrading ? 'Saving Account...' : 'Save Username & Password'}
                </button>
              </form>
            )}
          </section>

          {/* Notifications Section */}
          <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
            <div>
              <h3 className={`text-xs font-semibold ${t.muted}`}>Notifications</h3>
              <p className={`text-[11px] mt-1 ${t.muted}`}>
                Web Push alerts notify you when offline for new direct messages and group @mentions only.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={toggleSound}
                className={`flex-1 min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                  prefs.soundEnabled
                    ? 'bg-[var(--cheza-accent,#007BFF)] text-white border-[var(--cheza-accent,#007BFF)]'
                    : `${t.card} ${t.text} ${t.border}`
                }`}
              >
                {prefs.soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                <span>{prefs.soundEnabled ? 'Sound alerts on' : 'Sound muted'}</span>
              </button>

              {desktopPermission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={toggleDesktopAlerts}
                  className={`flex-1 min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                    prefs.desktopEnabled && desktopPermission === 'granted'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : `${t.card} ${t.text} ${t.border}`
                  }`}
                >
                  {prefs.desktopEnabled && desktopPermission === 'granted' ? (
                    <Bell className="w-4 h-4" />
                  ) : (
                    <BellOff className="w-4 h-4" />
                  )}
                  <span>
                    {desktopPermission === 'denied'
                      ? 'Blocked in browser'
                      : prefs.desktopEnabled && desktopPermission === 'granted'
                        ? 'Desktop alerts on'
                        : 'Enable desktop alerts'}
                  </span>
                </button>
              )}
            </div>

            <div className={`pt-2 border-t ${t.border} space-y-2`}>
              <button
                type="button"
                disabled={push.isBusy}
                onClick={() => {
                  if (push.isSubscribed) {
                    push.disablePush();
                  } else {
                    push.enablePush();
                  }
                }}
                className={`w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border transition-colors disabled:opacity-50 ${
                  push.isSubscribed
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : push.needsIosInstall || !push.serverConfigured
                      ? `${t.card} ${t.muted} ${t.border}`
                      : 'bg-[var(--cheza-accent,#007BFF)] text-white border-[var(--cheza-accent,#007BFF)] hover:brightness-110'
                }`}
              >
                {push.isSubscribed ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                <span>
                  {push.isBusy
                    ? 'Updating push...'
                    : push.isSubscribed
                      ? 'Web Push enabled (Tap to turn off)'
                      : push.needsIosInstall
                        ? 'Install PWA to Home Screen for iOS Push'
                        : !push.serverConfigured
                          ? 'Web Push requires server VAPID keys'
                          : 'Enable Web Push Notifications'}
                </span>
              </button>
              {push.needsIosInstall && (
                <p className={`text-[11px] ${t.muted}`}>
                  iOS Safari supports Web Push only when ChezaDM is added to your Home Screen via Share &gt; Add to Home Screen.
                </p>
              )}
              {push.error && (
                <p className="text-[11px] text-rose-500 font-medium">{push.error}</p>
              )}
            </div>
          </section>

          {/* App Installation Section */}
          <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
            <div>
              <h3 className={`text-xs font-semibold ${t.muted}`}>App Installation</h3>
              <p className={`text-xs mt-1 ${t.muted}`}>
                Install ChezaDM on your phone or desktop for full-screen standalone launch and offline shell support.
              </p>
            </div>
            <PWAInstallButton variant="card" />

            {!shellVersion && isAndroidBrowser && (
              <a
                href={ANDROID_RELEASES_URL}
                target="_blank"
                rel="noreferrer"
                className={`min-h-[44px] px-4 py-2.5 rounded-xl border ${t.border} ${t.text} hover:border-[var(--cheza-accent,#007BFF)] text-xs font-semibold flex items-center justify-center gap-2 transition-colors`}
              >
                <Download className="w-4 h-4" />
                <span>Download the Android app (APK)</span>
              </a>
            )}

            {shellVersion && (
              <p className={`text-[11px] ${t.muted}`}>
                Android app v{shellVersion}
                {androidRelease ? ` · latest v${androidRelease.versionName}` : ''}
                {apkUpdateAvailable ? ' · update available' : ''}
              </p>
            )}
          </section>

          {/* App Updates Section */}
          <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className={`text-xs font-semibold ${t.muted}`}>App Updates</h3>
                <p className={`text-xs mt-1 ${t.muted}`}>
                  Check if a newer deploy is live and clear cached app assets if your view feels outdated.
                </p>
              </div>
              <span className={`text-[11px] font-mono tabular-nums shrink-0 ${t.muted}`}>
                {currentBuildId.slice(0, 12)}
              </span>
            </div>

            <div className={`text-[11px] ${t.muted} flex flex-wrap items-center gap-x-2 gap-y-1 font-mono tabular-nums`}>
              <span>
                Built {new Date(currentBuiltAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </span>
              {lastCheckedAt && (
                <span>
                  · Checked {new Date(lastCheckedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </div>

            {statusMessage && (
              <p
                className={`text-xs font-medium ${
                  updateAvailable ? 'text-[var(--cheza-accent,#007BFF)]' : 'text-emerald-500'
                }`}
              >
                {statusMessage}
                {updateAvailable && latestDeploy?.buildId ? ` (${latestDeploy.buildId.slice(0, 12)})` : ''}
              </p>
            )}
            {updateError && <p className="text-xs font-medium text-rose-500">{updateError}</p>}

            <div className="flex flex-wrap gap-2">
              {updateAvailable && (
                <button
                  type="button"
                  disabled={isUpdating}
                  onClick={() => applyUpdate()}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  {isUpdating ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  <span>{isUpdating ? 'Updating...' : 'Install Update & Reload'}</span>
                </button>
              )}

              <button
                type="button"
                disabled={isChecking || isUpdating}
                onClick={async () => {
                  const found = await checkForUpdates();
                  if (!found) {
                    notify({
                      kind: 'success',
                      title: 'Up to date',
                      body: 'You are on the latest deployed version of ChezaDM.',
                      skipInbox: true,
                    });
                  }
                }}
                className={`${
                  updateAvailable ? '' : 'w-full'
                } min-h-[44px] px-4 py-2.5 rounded-xl border ${t.border} ${t.card} ${t.text} hover:border-[var(--cheza-accent,#007BFF)] text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60`}
              >
                <RefreshCw className={`w-4 h-4 ${isChecking ? 'animate-spin text-[var(--cheza-accent,#007BFF)]' : ''}`} />
                <span>{isChecking ? 'Checking...' : 'Check for Updates'}</span>
              </button>
            </div>
          </section>

          {/* Visual Theme Section */}
          <section>
            <h3 className={`text-xs font-semibold mb-3 ${t.muted}`}>Appearance</h3>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 mb-6">
              {(Object.keys(THEMES) as ThemeType[]).map((type) => {
                const selected = theme === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setAppTheme(type);
                    }}
                    className={`min-h-[68px] flex flex-col items-center justify-center p-3 rounded-2xl border transition-colors ${
                      selected
                        ? 'bg-[var(--cheza-accent-soft,rgba(0,123,255,0.12))]'
                        : `${t.border} ${t.surface} hover:opacity-85`
                    }`}
                    style={
                      selected ? { borderColor: 'var(--cheza-accent, #007BFF)' } : undefined
                    }
                  >
                    <div
                      className={`mb-1.5 ${selected ? '' : t.text}`}
                      style={selected ? { color: 'var(--cheza-accent, #007BFF)' } : undefined}
                    >
                      <ThemeIcon type={type} className="w-4 h-4" />
                    </div>
                    <span className={`text-xs font-medium ${type === 'amoled' ? 'uppercase' : 'capitalize'} ${t.text}`}>
                      {type === 'amoled' ? 'AMOLED' : type}
                    </span>
                  </button>
                );
              })}
            </div>

            <h4 className={`text-xs font-semibold mb-3 ${t.muted}`}>Accent theme</h4>
            <div className="grid grid-cols-4 gap-2.5 mb-6">
              {ACCENT_THEMES.map((acc) => {
                const selected = accentColor === acc.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setAccentTheme(acc.id);
                    }}
                    className={`min-h-[58px] flex flex-col items-center justify-center gap-1.5 p-2 rounded-2xl border transition-all ${
                      selected ? `${t.card} shadow-sm` : `${t.border} ${t.surface} hover:opacity-90`
                    }`}
                    style={selected ? { borderColor: acc.hex } : undefined}
                  >
                    <span
                      className="w-5 h-5 rounded-full flex items-center justify-center shadow-sm"
                      style={{ backgroundColor: acc.hex }}
                    >
                      {selected && <Check className="w-3 h-3 text-white" />}
                    </span>
                    <span className={`text-[11px] font-semibold ${t.text}`}>{acc.label}</span>
                  </button>
                );
              })}
            </div>

            <h4 className={`text-xs font-semibold mb-3 ${t.muted}`}>Chat backdrop</h4>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
              {CHAT_BGS.map((bg) => (
                <button
                  key={bg.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setChatBg(bg.url);
                  }}
                  className={`h-16 rounded-xl border-2 transition-all relative overflow-hidden ${
                    chatBg === bg.url ? '' : `${t.border} opacity-80 hover:opacity-100`
                  }`}
                  style={{
                    background: bg.previewStyle,
                    borderColor:
                      chatBg === bg.url ? 'var(--cheza-accent, #007BFF)' : undefined,
                  }}
                >
                  <span className="absolute inset-x-0 bottom-1 text-[10px] font-semibold text-white drop-shadow text-center">
                    {bg.label}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {/* WhatsApp Bot Link Section */}
          <section className={`p-5 rounded-2xl ${t.surface} border ${t.border}`}>
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-emerald-600 rounded-xl flex items-center justify-center text-white">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className={`text-sm font-bold ${t.text}`}>WhatsApp Relay</h3>
                  <p className={`text-xs ${t.muted}`}>Forward outgoing messages to a webhook</p>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={waConfig.enabled}
                  onChange={() => setWaConfig({ ...waConfig, enabled: !waConfig.enabled })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-300 dark:bg-slate-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600" />
              </label>
            </div>

            {waConfig.enabled && (
              <div className="space-y-3 mt-4 animate-slide-up">
                <div>
                  <label className={`block text-xs font-medium mb-1 ${t.muted}`}>Webhook secret</label>
                  <input
                    type="password"
                    value={waConfig.apiKey}
                    onChange={(e) => setWaConfig({ ...waConfig, apiKey: e.target.value })}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-medium border ${t.border} ${t.card} ${t.text} outline-none focus:border-emerald-500`}
                    placeholder="Optional bearer secret"
                  />
                </div>
                <div>
                  <label className={`block text-xs font-medium mb-1 ${t.muted}`}>Endpoint URL</label>
                  <input
                    type="text"
                    value={waConfig.webhookUrl}
                    onChange={(e) => setWaConfig({ ...waConfig, webhookUrl: e.target.value })}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-medium border ${t.border} ${t.card} ${t.text} outline-none focus:border-emerald-500`}
                    placeholder="https://api.example.com/hook"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Actions */}
          <div className="pt-2 space-y-2.5">
            <button
              onClick={handleSaveAll}
              disabled={isSaving}
              className="w-full min-h-[48px] py-3 px-4 bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white font-semibold text-sm rounded-2xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
            </button>
            <button
              onClick={logout}
              className="w-full min-h-[44px] py-2.5 px-4 bg-rose-500/10 text-rose-500 font-semibold text-xs rounded-2xl border border-rose-500/20 hover:bg-rose-500/15 transition-colors flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
