import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  AtSign,
  Bell,
  Camera,
  Check,
  Clock,
  Copy,
  Crown,
  Download,
  Eye,
  EyeOff,
  Film,
  Fingerprint,
  FolderOpen,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  LockKeyhole,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Mic,
  Moon,
  Palette,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  User,
  Users,
  Volume2,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../context/NotificationContext';
import { FriendSummary, ThemeType } from '../types';
import {
  THEMES,
  CHAT_BGS,
  ACCENT_THEMES,
  DEFAULT_BUBBLE_STYLE_ID,
  extractChatBgMedia,
  findBubbleStyleById,
  resolveAccentHex,
  withAlpha,
} from '../constants';
import { MONETIZATION_PRICING } from '../shared';
import { VIBE_PRESETS } from '../data/funPrompts';
import { ThemeIcon } from './Icons';
import { PWAInstallButton } from './PWAInstallButton';
import { VideoThemePickerModal } from './VideoThemePickerModal';
import { BubbleStyleModal } from './BubbleStyleModal';
import { VerifiedBadge } from './VerifiedBadge';
import { MonetizationModal } from './MonetizationModal';
import { SignInSecuritySection } from './SignInSecuritySection';
import { getDefaultAvatarUrl } from '../utils/avatar';
import { setShowBubbleExpiryTimer, useShowBubbleExpiryTimer } from '../utils/chatPreferences';
import { formatFingerprintShort } from '../utils/e2ee';
import {
  ANDROID_APK_URL,
  ANDROID_RELEASES_URL,
  hasNativeNotificationBridge,
  isAndroidShell,
  isChromeWebApk,
  openNativeNotificationSettings,
} from '../utils/androidApp';
import { triggerHaptic } from '../utils/haptics';
import { useAppUpdate } from '../utils/appUpdater';
import { useBackHandler } from '../utils/backNavigation';
import {
  DevicePermissionState,
  PermissionsSnapshot,
  formatStorageBytes,
  getPermissionsSnapshot,
  requestMediaPermission,
  requestPersistentStorage,
} from '../utils/permissions';

interface SettingsProps {
  onClose: () => void;
  onOpenWallet?: () => void;
}

type SettingsTab = 'account' | 'notifications' | 'permissions' | 'appearance';

const fileToBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });

const PERMISSION_BADGE_STYLES: Record<
  DevicePermissionState,
  { label: string; className: string }
> = {
  granted: {
    label: 'Allowed',
    className: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/25',
  },
  prompt: {
    label: 'Ask / Not set',
    className: 'bg-amber-500/15 text-amber-500 border-amber-500/25',
  },
  denied: {
    label: 'Blocked',
    className: 'bg-rose-500/15 text-rose-500 border-rose-500/25',
  },
  unsupported: {
    label: 'Unavailable',
    className: 'bg-slate-500/15 text-slate-400 border-slate-500/25',
  },
};

interface ToggleSwitchProps {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: () => void;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({ checked, disabled, label, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => {
      triggerHaptic('selection');
      onChange();
    }}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
      checked ? 'bg-[var(--cheza-accent,#007BFF)]' : 'bg-slate-300 dark:bg-slate-700'
    }`}
  >
    <span
      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
        checked ? 'translate-x-[22px]' : 'translate-x-[2px]'
      }`}
    />
  </button>
);

export const Settings: React.FC<SettingsProps> = ({ onClose, onOpenWallet }) => {
  const {
    theme,
    setAppTheme,
    accentColor,
    setAccentTheme,
    currentUser,
    authToken,
    friends,
    updateUser,
    upgradeAccount,
    chatBg,
    setChatBg,
    logout,
    push,
    e2eeSupported,
    e2eeFingerprint,
    e2eeHasBackupToRestore,
    e2eeKeyMismatch,
    e2eeSyncMode,
    e2eeHasSyncedKey,
    e2eeHasPasskeyVault,
    e2eeHasPasskey,
    e2eeNeedsUnlock,
    setE2eeSyncMode,
    saveE2eePasskeyVault,
    removeE2eePasskeyVault,
    unlockE2eeWithPasskey,
    backupE2eeKey,
    restoreE2eeKey,
    rotateE2eeKey,
    wallet,
    monetization,
  } = useApp();
  const {
    prefs,
    desktopPermission,
    toggleSound,
    toggleQuietHours,
    toggleDesktopAlerts,
    requestDesktopPermission,
    sendTestNotification,
    notify,
  } = useNotifications();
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
    openChangelog,
  } = useAppUpdate();

  const isAndroidBrowser =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
  const inAndroidApp = isAndroidShell();
  const inChromeWebApk = isChromeWebApk();
  const hasNativeNotifBridge = hasNativeNotificationBridge();
  const t = THEMES[theme];

  const [activeTab, setActiveTab] = useState<SettingsTab>('account');

  // Account / Profile state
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
  const [clearWaSecret, setClearWaSecret] = useState(false);
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [e2eeBusy, setE2eeBusy] = useState<'backup' | 'restore' | 'rotate' | 'syncMode' | 'passkeySave' | 'passkeyUnlock' | 'passkeyRemove' | null>(null);
  const [e2eeFeedback, setE2eeFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const showBubbleExpiryTimer = useShowBubbleExpiryTimer();
  const [showVideoThemeModal, setShowVideoThemeModal] = useState(false);
  const [showBubbleModal, setShowBubbleModal] = useState(false);
  const [showMonetizationModal, setShowMonetizationModal] = useState(false);
  const activeMediaTheme = extractChatBgMedia(chatBg);
  const activeBubbleStyle = findBubbleStyleById(
    currentUser?.bubbleStyle || DEFAULT_BUBBLE_STYLE_ID
  );

  // Close Friends state (for Moments)
  const [closeFriendIds, setCloseFriendIds] = useState<string[]>([]);
  const [savedCloseFriendIds, setSavedCloseFriendIds] = useState<string[]>([]);
  const [closeFriendsSearch, setCloseFriendsSearch] = useState('');
  const [isLoadingCloseFriends, setIsLoadingCloseFriends] = useState(false);
  const [isSavingCloseFriends, setIsSavingCloseFriends] = useState(false);
  const [closeFriendsError, setCloseFriendsError] = useState<string | null>(null);

  // Notifications & Device Permissions state
  const [isTestingNotif, setIsTestingNotif] = useState(false);
  const [permissions, setPermissions] = useState<PermissionsSnapshot | null>(null);
  const [busyPerm, setBusyPerm] = useState<'notifications' | 'camera' | 'microphone' | 'storage' | null>(null);
  const [permMessage, setPermMessage] = useState<string | null>(null);

  // Register Settings on the hardware/browser Back button stack
  useBackHandler(true, onClose);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !showVideoThemeModal && !showBubbleModal) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, showVideoThemeModal, showBubbleModal]);

  const refreshPermissions = useCallback(async () => {
    const snap = await getPermissionsSnapshot();
    setPermissions(snap);
  }, []);

  useEffect(() => {
    void refreshPermissions();
    const handleFocus = () => {
      void refreshPermissions();
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    };
  }, [refreshPermissions, desktopPermission, push.permission]);

  useEffect(() => {
    if (!currentUser || currentUser.isAnonymous) {
      setCloseFriendIds([]);
      setSavedCloseFriendIds([]);
      setCloseFriendsError(null);
      setIsLoadingCloseFriends(false);
      return;
    }
    let active = true;
    setIsLoadingCloseFriends(true);
    setCloseFriendsError(null);
    const reqHeaders: Record<string, string> = { 'X-Requested-With': 'ChezaDM' };
    if (authToken) reqHeaders.Authorization = `Bearer ${authToken}`;
    fetch('/api/close-friends', {
      credentials: 'include',
      headers: reqHeaders,
      cache: 'no-store',
    })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Could not load Close Friends.');
        if (!active) return;
        const ids = Array.isArray(data.friendIds) ? data.friendIds : [];
        setCloseFriendIds(ids);
        setSavedCloseFriendIds(ids);
      })
      .catch((error) => {
        if (!active) return;
        setCloseFriendsError(error instanceof Error ? error.message : 'Could not load Close Friends.');
      })
      .finally(() => {
        if (active) setIsLoadingCloseFriends(false);
      });
    return () => {
      active = false;
    };
  }, [currentUser?.id, currentUser?.isAnonymous, authToken]);

  const closeFriendsDirty = useMemo(() => {
    if (closeFriendIds.length !== savedCloseFriendIds.length) return true;
    const savedSet = new Set(savedCloseFriendIds);
    return closeFriendIds.some((id) => !savedSet.has(id));
  }, [closeFriendIds, savedCloseFriendIds]);

  const filteredCloseFriends = useMemo(() => {
    const q = closeFriendsSearch.trim().toLowerCase().replace(/^@+/, '');
    if (!q) return friends;
    return friends.filter(
      (f: FriendSummary) =>
        f.name.toLowerCase().includes(q) || (f.username || '').toLowerCase().includes(q)
    );
  }, [friends, closeFriendsSearch]);

  const handleSaveCloseFriends = async () => {
    if (isSavingCloseFriends) return;
    setIsSavingCloseFriends(true);
    setCloseFriendsError(null);
    try {
      const reqHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ChezaDM',
      };
      if (authToken) reqHeaders.Authorization = `Bearer ${authToken}`;
      const response = await fetch('/api/close-friends', {
        method: 'PUT',
        credentials: 'include',
        headers: reqHeaders,
        body: JSON.stringify({ friendIds: closeFriendIds }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not save Close Friends.');
      const nextIds = Array.isArray(data.friendIds) ? data.friendIds : [];
      setCloseFriendIds(nextIds);
      setSavedCloseFriendIds(nextIds);
      window.dispatchEvent(new Event('chezadm:close-friends-updated'));
      triggerHaptic('success');
      notify({
        kind: 'success',
        title: 'Close Friends updated',
        body: `${nextIds.length} friend${nextIds.length === 1 ? '' : 's'} selected for private Moments.`,
        skipInbox: true,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not update Close Friends.';
      setCloseFriendsError(msg);
      notify({
        kind: 'error',
        title: 'Could not update Close Friends',
        body: msg,
        skipInbox: true,
      });
    } finally {
      setIsSavingCloseFriends(false);
    }
  };

  const hasUnsavedChanges = useMemo(() => {
    if (!currentUser) return false;
    const baseWa = currentUser.whatsappBot || { apiKey: '', webhookUrl: '', enabled: false };
    return (
      profileName.trim() !== (currentUser.name || '').trim() ||
      (!currentUser.isAnonymous &&
        profileUsername.trim().replace(/^@+/, '') !== (currentUser.username || '').trim()) ||
      profileEmail.trim() !== (currentUser.email || '').trim() ||
      profilePhone.trim() !== (currentUser.phone || '').trim() ||
      profileLocation.trim() !== (currentUser.location || '').trim() ||
      profileBio.trim() !== (currentUser.bio || '').trim() ||
      profileVibe.trim() !== (currentUser.vibe || '').trim() ||
      waConfig.enabled !== Boolean(baseWa.enabled) ||
      clearWaSecret ||
      waConfig.apiKey !== (baseWa.apiKey || '') ||
      waConfig.webhookUrl !== (baseWa.webhookUrl || '')
    );
  }, [
    currentUser,
    profileName,
    profileUsername,
    profileEmail,
    profilePhone,
    profileLocation,
    profileBio,
    profileVibe,
    waConfig,
    clearWaSecret,
  ]);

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
        username:
          !currentUser?.isAnonymous && profileUsername.trim()
            ? profileUsername.trim().replace(/^@+/, '')
            : undefined,
        email: profileEmail.trim(),
        phone: profilePhone.trim(),
        location: profileLocation.trim(),
        bio: profileBio.trim(),
        vibe: profileVibe.trim(),
        whatsappBot: {
          ...waConfig,
          apiKey: clearWaSecret ? '__CLEAR__' : waConfig.apiKey,
        },
      });
      setClearWaSecret(false);
      setWaConfig((prev) => ({ ...prev, apiKey: '' }));
      triggerHaptic('success');
      notify({
        kind: 'success',
        title: 'Settings saved',
        body: 'Your preferences have been updated.',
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

  const handleRequestNotifications = async () => {
    setBusyPerm('notifications');
    setPermMessage(null);
    try {
      if (inAndroidApp && hasNativeNotifBridge && notifState !== 'granted') {
        openNativeNotificationSettings(notifState === 'denied' ? 'settings' : 'prompt');
        setPermMessage('Allow ChezaDM notifications in the Android prompt, then return here.');
        return;
      }
      await requestDesktopPermission();
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        if (push.isSupported && push.serverConfigured && !push.isSubscribed) {
          await push.enablePush();
        }
        triggerHaptic('success');
        setPermMessage('Notifications enabled.');
      } else if (inAndroidApp) {
        setPermMessage(
          'Open Android Settings → Apps → ChezaDM → Notifications to allow notifications, or install the latest APK update.'
        );
      } else if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'denied') {
        setPermMessage('Notifications are blocked. Allow them in your browser Site Settings.');
      }
      await refreshPermissions();
    } finally {
      setBusyPerm(null);
    }
  };

  const handleRequestMedia = async (kind: 'camera' | 'microphone') => {
    setBusyPerm(kind);
    setPermMessage(null);
    try {
      const result = await requestMediaPermission(kind);
      if (result.state === 'granted') {
        triggerHaptic('success');
        setPermMessage(`${kind === 'camera' ? 'Camera' : 'Microphone'} access granted.`);
      } else if (result.message) {
        setPermMessage(result.message);
      }
      await refreshPermissions();
    } finally {
      setBusyPerm(null);
    }
  };

  const handleRequestStorage = async () => {
    setBusyPerm('storage');
    setPermMessage(null);
    try {
      const res = await requestPersistentStorage();
      if (res.persisted) {
        triggerHaptic('success');
        setPermMessage('Persistent offline storage enabled.');
      } else if (!res.supported) {
        setPermMessage('Persistent storage API is not supported on this device.');
      } else {
        setPermMessage('Browser kept standard storage mode (install/use regularly for automatic persistence).');
      }
      await refreshPermissions();
    } finally {
      setBusyPerm(null);
    }
  };

  const handleSendTestAlert = async () => {
    setIsTestingNotif(true);
    try {
      const sent = await sendTestNotification();
      if (sent) {
        triggerHaptic('success');
        notify({
          kind: 'success',
          title: 'Test alert sent',
          body: 'Check your notification shade to verify system alerts.',
          skipInbox: true,
        });
      } else {
        notify({
          kind: 'error',
          title: inAndroidApp ? 'Enable ChezaDM notifications' : 'Notifications blocked or unavailable',
          body: inAndroidApp
            ? hasNativeNotifBridge
              ? 'Allow ChezaDM notifications in the Android dialog or App Notification Settings.'
              : 'Open Android Settings → Apps → ChezaDM → Notifications to enable alerts (or install the updated APK).'
            : 'Allow notifications in your browser Site Settings first.',
          skipInbox: true,
        });
      }
      await refreshPermissions();
    } finally {
      setIsTestingNotif(false);
    }
  };

  const notifState: DevicePermissionState =
    permissions?.notifications ??
    (desktopPermission === 'unsupported'
      ? 'unsupported'
      : desktopPermission === 'default'
        ? 'prompt'
        : desktopPermission);

  const attentionCount = [
    notifState !== 'granted' && notifState !== 'unsupported',
    permissions?.camera === 'denied' || permissions?.camera === 'prompt',
    permissions?.microphone === 'denied' || permissions?.microphone === 'prompt',
  ].filter(Boolean).length;

  const tabs: Array<{
    id: SettingsTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number | boolean;
  }> = [
    { id: 'account', label: 'Account', icon: User },
    {
      id: 'notifications',
      label: 'Alerts',
      icon: Bell,
      badge: notifState !== 'granted' || (push.isSupported && push.serverConfigured && !push.isSubscribed),
    },
    {
      id: 'permissions',
      label: 'Permissions',
      icon: ShieldCheck,
      badge: attentionCount > 0 ? attentionCount : undefined,
    },
    {
      id: 'appearance',
      label: 'Style & App',
      icon: Palette,
      badge: updateAvailable || apkUpdateAvailable,
    },
  ];

  const inputCls = `w-full px-3.5 py-2.5 rounded-xl font-medium text-xs border outline-none focus:border-[var(--cheza-accent,#007BFF)] transition-colors ${t.border} ${t.input} ${t.text}`;
  const iconInputCls = `w-full pl-9 pr-3.5 py-2.5 rounded-xl font-medium text-xs border outline-none focus:border-[var(--cheza-accent,#007BFF)] transition-colors ${t.border} ${t.input} ${t.text}`;

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings and preferences"
        className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-sm flex items-stretch sm:items-center justify-center sm:p-4"
        onClick={onClose}
      >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full h-full sm:h-auto sm:max-h-[90dvh] sm:max-w-2xl ${t.card} sm:rounded-3xl shadow-2xl animate-slide-up flex flex-col overflow-hidden sm:border ${t.border}`}
      >
        {/* Sticky Top App Bar with Functional Back Button */}
        <div
          className={`shrink-0 px-3 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 border-b ${t.border} ${t.card} flex items-center justify-between gap-3`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onClose();
              }}
              aria-label="Go back"
              className={`min-w-[44px] min-h-[44px] -ml-1 flex items-center justify-center rounded-xl transition-colors ${
                t.isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'
              } ${t.text}`}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2 className={`text-lg font-extrabold tracking-tight truncate ${t.text}`}>
                Settings
              </h2>
              <p className={`text-[11px] truncate ${t.muted}`}>
                {shellVersion ? `Android App v${shellVersion} · ` : ''}Preferences &amp; device permissions
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={isSaving}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all disabled:opacity-50 ${
                hasUnsavedChanges
                  ? 'bg-[var(--cheza-accent,#007BFF)] text-white shadow-sm hover:brightness-110'
                  : `${t.surface} border ${t.border} ${t.text} hover:border-[var(--cheza-accent,#007BFF)]`
              }`}
            >
              {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>{isSaving ? 'Saving' : hasUnsavedChanges ? 'Save' : 'Done'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className={`hidden sm:flex min-w-[38px] min-h-[38px] items-center justify-center rounded-xl transition-colors ${
                t.isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'
              } ${t.muted}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Profile Summary Banner + Category Navigation Tabs */}
        <div className={`shrink-0 px-4 sm:px-5 pt-3.5 pb-2.5 border-b ${t.border} ${t.surface} space-y-3`}>
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              aria-label="Change profile photo"
              className="relative group shrink-0"
            >
              <img
                src={
                  currentUser?.avatarUrl ||
                  getDefaultAvatarUrl(currentUser?.username || currentUser?.id || currentUser?.name)
                }
                width={56}
                height={56}
                referrerPolicy="no-referrer"
                className={`w-14 h-14 rounded-2xl border ${t.border} bg-slate-100 object-cover`}
                alt="Avatar"
              />
              <span className="absolute -bottom-1 -right-1 bg-[var(--cheza-accent,#007BFF)] text-white w-6 h-6 rounded-lg flex items-center justify-center shadow">
                <Camera className="w-3 h-3" />
              </span>
              <input
                type="file"
                ref={avatarInputRef}
                className="hidden"
                accept="image/*"
                onChange={handleAvatarChange}
              />
            </button>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <p className={`text-sm font-bold truncate ${t.text}`}>
                  {profileName.trim() || currentUser?.name || 'ChezaDM User'}
                </p>
                {currentUser?.isVerified && <VerifiedBadge size="sm" />}
                {currentUser?.isAnonymous && (
                  <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-500 border border-amber-500/25">
                    Guest
                  </span>
                )}
              </div>
              <p className={`text-xs truncate ${t.muted}`}>
                {profileUsername ? `@${profileUsername.replace(/^@+/, '')}` : 'Tap photo to update avatar'}
                {profileVibe ? ` · ${profileVibe}` : ''}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(currentUser?.id || '');
                triggerHaptic('light');
                setCopiedId(true);
                setTimeout(() => setCopiedId(false), 1500);
              }}
              className={`shrink-0 px-2.5 py-1.5 rounded-xl border ${t.border} ${t.card} inline-flex items-center gap-1.5 text-[11px] font-mono ${t.text} hover:border-[var(--cheza-accent,#007BFF)] transition-colors`}
              title="Copy user ID"
            >
              {copiedId ? (
                <Check className="w-3 h-3 text-emerald-500" />
              ) : (
                <Copy className="w-3 h-3 text-[var(--cheza-accent,#007BFF)]" />
              )}
              <span>{copiedId ? 'Copied' : (currentUser?.id || '').slice(0, 8)}</span>
            </button>
          </div>

          {/* Segmented Category Tabs */}
          <div
            role="tablist"
            aria-label="Settings sections"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    triggerHaptic('selection');
                    setActiveTab(tab.id);
                  }}
                  className={`relative h-9 px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 border transition-all ${
                    selected
                      ? 'text-white border-transparent shadow-sm'
                      : `${t.card} ${t.border} ${t.muted} hover:opacity-90`
                  }`}
                  style={selected ? { backgroundColor: 'var(--cheza-accent, #007BFF)' } : undefined}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  {typeof tab.badge === 'number' && tab.badge > 0 && (
                    <span
                      className={`min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold flex items-center justify-center ${
                        selected ? 'bg-white/25 text-white' : 'bg-amber-500/20 text-amber-500'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                  {tab.badge === true && (
                    <span
                      aria-hidden="true"
                      className={`w-1.5 h-1.5 rounded-full ${selected ? 'bg-white' : 'bg-amber-500'}`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Section Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain p-4 sm:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-5">
          {/* TAB 1: ACCOUNT & PROFILE */}
          {activeTab === 'account' && (
            <div className="space-y-5">
              {currentUser?.isAnonymous && (
                <form
                  onSubmit={handleUpgradeSubmit}
                  className={`p-4 rounded-2xl ${t.surface} border border-[var(--cheza-accent-line)] space-y-3`}
                >
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-[var(--cheza-accent,#007BFF)] shrink-0 mt-0.5" />
                    <div>
                      <h3 className={`text-xs font-bold ${t.text}`}>Save Account Permanently</h3>
                      <p className={`text-[11px] ${t.muted}`}>
                        Add a username and password so you keep your rooms and profile across devices and installs.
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

              {!currentUser?.isAnonymous && (
                <>
                  <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} flex items-center justify-between gap-3 flex-wrap`}>
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                        <Wallet className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className={`text-xs font-bold ${t.text} tabular-nums`}>
                          Wallet · KES {(wallet?.balanceKes ?? 0).toLocaleString()}
                        </p>
                        <p className={`text-[11px] truncate ${t.muted} tabular-nums`}>
                          Received KES {(wallet?.totalReceivedKes ?? 0).toLocaleString()} · Withdrawn KES{' '}
                          {(wallet?.totalWithdrawnKes ?? 0).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    {onOpenWallet && (
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          onOpenWallet();
                        }}
                        className="min-h-[40px] px-3.5 rounded-xl text-white text-xs font-semibold shrink-0"
                        style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                      >
                        Open Wallet
                      </button>
                    )}
                  </section>

                  <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} flex items-center justify-between gap-3 flex-wrap`}>
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                        {currentUser?.isVerified ? <VerifiedBadge size="md" /> : <Crown className="w-5 h-5" />}
                      </div>
                      <div className="min-w-0">
                        <p className={`text-xs font-bold ${t.text}`}>
                          {currentUser?.isVerified ? 'ChezaDM Verified Active' : 'Get ChezaDM Verified'}
                        </p>
                        <p className={`text-[11px] truncate ${t.muted}`}>
                          {currentUser?.isVerified
                            ? `Free video themes & +7d room boosts${
                                currentUser.premiumExpiresAt
                                  ? ` · Renews ${new Date(currentUser.premiumExpiresAt).toLocaleDateString()}`
                                  : ''
                              }`
                            : `KES ${MONETIZATION_PRICING.VERIFIED_BADGE_KES} for ${MONETIZATION_PRICING.VERIFIED_BADGE_DAYS} days · Themes & boosts free`}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setShowMonetizationModal(true);
                      }}
                      className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold shrink-0 ${
                        currentUser?.isVerified
                          ? `border ${t.border} ${t.card} ${t.text}`
                          : 'bg-amber-500 text-slate-950 font-bold'
                      }`}
                    >
                      {monetization?.platformRevenue
                        ? 'Pass & Profit'
                        : currentUser?.isVerified
                          ? 'Manage Pass'
                          : `Verify · KES ${MONETIZATION_PRICING.VERIFIED_BADGE_KES}`}
                    </button>
                  </section>
                </>
              )}

              <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3.5`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className={`text-xs font-bold uppercase tracking-wider ${t.muted}`}>
                    Identity &amp; Contact
                  </h3>
                  {!currentUser?.isAnonymous &&
                    (!profileBio.trim() || !profileLocation.trim() || !profilePhone.trim()) && (
                      <span className="text-[11px] font-medium text-[var(--cheza-accent,#007BFF)]">
                        Finish setting up your profile
                      </span>
                    )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={`block text-[11px] font-medium ${t.muted} mb-1`}>
                      Display nickname
                    </label>
                    <input
                      type="text"
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      onBlur={handleNameBlur}
                      className={inputCls}
                      placeholder="Nickname"
                    />
                  </div>
                  {!currentUser?.isAnonymous && (
                    <div>
                      <label className={`block text-[11px] font-medium ${t.muted} mb-1`}>
                        Username
                      </label>
                      <div className="relative">
                        <AtSign className={`w-3.5 h-3.5 ${t.muted} absolute left-3 top-1/2 -translate-y-1/2`} />
                        <input
                          type="text"
                          value={profileUsername}
                          onChange={(e) => setProfileUsername(e.target.value)}
                          placeholder="username"
                          className={iconInputCls}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className={`block text-[11px] font-medium ${t.muted} mb-1`}>
                    Email <span className="font-normal opacity-80">(used for OTP password reset)</span>
                  </label>
                  <div className="relative">
                    <Mail className={`w-3.5 h-3.5 ${t.muted} absolute left-3 top-1/2 -translate-y-1/2`} />
                    <input
                      type="email"
                      value={profileEmail}
                      onChange={(e) => setProfileEmail(e.target.value)}
                      placeholder="you@example.com"
                      className={iconInputCls}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={`block text-[11px] font-medium ${t.muted} mb-1`}>Phone</label>
                    <div className="relative">
                      <Phone className={`w-3.5 h-3.5 ${t.muted} absolute left-3 top-1/2 -translate-y-1/2`} />
                      <input
                        type="tel"
                        value={profilePhone}
                        onChange={(e) => setProfilePhone(e.target.value)}
                        placeholder="+254 7..."
                        className={iconInputCls}
                      />
                    </div>
                  </div>
                  <div>
                    <label className={`block text-[11px] font-medium ${t.muted} mb-1`}>Location</label>
                    <div className="relative">
                      <MapPin className={`w-3.5 h-3.5 ${t.muted} absolute left-3 top-1/2 -translate-y-1/2`} />
                      <input
                        type="text"
                        value={profileLocation}
                        onChange={(e) => setProfileLocation(e.target.value)}
                        placeholder="Nairobi, KE"
                        className={iconInputCls}
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className={`block text-[11px] font-medium ${t.muted} mb-1`}>Bio</label>
                  <input
                    type="text"
                    maxLength={200}
                    value={profileBio}
                    onChange={(e) => setProfileBio(e.target.value)}
                    placeholder="Tell people a bit about yourself"
                    className={inputCls}
                  />
                </div>
              </section>

              <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-2.5`}>
                <div className="flex items-center gap-1.5">
                  <Sparkles className={`w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)]`} />
                  <h3 className={`text-xs font-bold uppercase tracking-wider ${t.muted}`}>
                    Status &amp; Vibe
                  </h3>
                </div>
                <input
                  type="text"
                  maxLength={40}
                  value={profileVibe}
                  onChange={(e) => setProfileVibe(e.target.value)}
                  onBlur={handleVibeBlur}
                  placeholder="What are you up to right now?"
                  className={inputCls}
                />
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {VIBE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setProfileVibe(preset);
                        updateUser({ vibe: preset }).catch(() => {});
                      }}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-medium border transition-colors ${
                        profileVibe === preset
                          ? 'border-[var(--cheza-accent,#007BFF)] bg-[var(--cheza-accent-soft)] text-[var(--cheza-accent,#007BFF)]'
                          : `${t.border} ${t.card} ${t.muted} hover:opacity-80`
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                {profileError && <p className="text-rose-500 text-xs font-medium">{profileError}</p>}
              </section>

              {/* Message Expiry & Bubble Countdown Timers */}
              <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-9 h-9 bg-amber-500/15 text-amber-500 rounded-xl flex items-center justify-center shrink-0">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className={`text-xs font-bold ${t.text}`}>Message Expiry &amp; Timers</h3>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold border bg-amber-500/15 text-amber-500 border-amber-500/25">
                          48h Auto-Expiry
                        </span>
                      </div>
                      <p className={`text-[11px] mt-0.5 leading-relaxed ${t.muted}`}>
                        Direct chat messages automatically expire after 48 hours to keep private conversations ephemeral.
                      </p>
                    </div>
                  </div>
                </div>

                <div className={`p-3 rounded-xl border ${t.border} ${t.card} flex items-center justify-between gap-3`}>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className={`text-xs font-semibold ${t.text}`}>Bubble countdown timer</p>
                      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums ${t.surface} border ${t.border} ${t.muted}`}>
                        <Clock className="w-2.5 h-2.5" />
                        <span>37m</span>
                      </span>
                    </div>
                    <p className={`text-[11px] mt-0.5 ${t.muted}`}>
                      Show the remaining expiry countdown timer on individual message bubbles in chats.
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={showBubbleExpiryTimer}
                    label="Show countdown timer on message bubbles"
                    onChange={() => setShowBubbleExpiryTimer(!showBubbleExpiryTimer)}
                  />
                </div>
              </section>

              {/* End-to-End Encryption (Direct Chats) */}
              {e2eeSupported && (
                <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="w-9 h-9 bg-emerald-600/15 text-emerald-500 rounded-xl flex items-center justify-center shrink-0">
                        <Lock className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className={`text-xs font-bold ${t.text}`}>End-to-End Encryption</h3>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              e2eeNeedsUnlock || e2eeHasBackupToRestore || e2eeKeyMismatch
                                ? 'bg-amber-500/15 text-amber-500 border-amber-500/25'
                                : 'bg-emerald-500/15 text-emerald-500 border-emerald-500/25'
                            }`}
                          >
                            {e2eeNeedsUnlock || e2eeHasBackupToRestore || e2eeKeyMismatch
                              ? 'Unlock needed'
                              : e2eeSyncMode === 'all_devices'
                                ? 'Synced across devices'
                                : 'This device only'}
                          </span>
                        </div>
                        <p className={`text-[11px] mt-0.5 ${t.muted}`}>
                          Direct messages stay encrypted. Choose whether unlocked chats sync across all your devices or stay strictly on this device.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Unlock banner when this device does not hold the active key yet */}
                  {(e2eeNeedsUnlock || e2eeHasBackupToRestore || e2eeKeyMismatch) && (
                    <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 space-y-2.5">
                      <p className="text-[11px] text-amber-600 dark:text-amber-300 leading-relaxed">
                        {e2eeHasPasskeyVault || e2eeHasSyncedKey
                          ? 'This device needs your encryption key to display older messages. Unlock instantly with your passkey or recovery passphrase below.'
                          : e2eeHasBackupToRestore
                            ? 'This device uses a different key than your earlier chats. Enter your recovery passphrase below to restore your DM history.'
                            : 'This device uses a different key than your earlier chats. Enable All Devices sync from your original device, or unlock with your recovery passphrase.'}
                      </p>
                      {e2eeHasPasskey && (e2eeHasPasskeyVault || e2eeHasSyncedKey) && (
                        <button
                          type="button"
                          disabled={e2eeBusy !== null}
                          onClick={async () => {
                            setE2eeBusy('passkeyUnlock');
                            setE2eeFeedback(null);
                            try {
                              await unlockE2eeWithPasskey();
                              triggerHaptic('success');
                              setE2eeFeedback({
                                kind: 'ok',
                                text: 'Encrypted chats unlocked with your passkey.',
                              });
                            } catch (err: any) {
                              setE2eeFeedback({
                                kind: 'err',
                                text: err?.message || 'Passkey unlock cancelled or failed.',
                              });
                            } finally {
                              setE2eeBusy(null);
                            }
                          }}
                          className="w-full min-h-[40px] px-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                        >
                          {e2eeBusy === 'passkeyUnlock' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Fingerprint className="w-4 h-4" />
                          )}
                          <span>
                            {e2eeBusy === 'passkeyUnlock'
                              ? 'Verifying passkey...'
                              : 'Unlock Chats with Passkey'}
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Chat Visibility Mode Selector */}
                  <div className="space-y-1.5">
                    <p className={`text-[11px] font-semibold ${t.text}`}>Encrypted chat visibility</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={e2eeBusy !== null}
                        onClick={async () => {
                          if (e2eeSyncMode === 'all_devices') return;
                          setE2eeBusy('syncMode');
                          setE2eeFeedback(null);
                          try {
                            await setE2eeSyncMode('all_devices');
                            triggerHaptic('success');
                            setE2eeFeedback({
                              kind: 'ok',
                              text: 'Encrypted chats will now sync across all your signed-in devices.',
                            });
                          } catch (err: any) {
                            setE2eeFeedback({
                              kind: 'err',
                              text: err?.message || 'Could not update sync mode.',
                            });
                          } finally {
                            setE2eeBusy(null);
                          }
                        }}
                        className={`text-left p-3 rounded-xl border transition-all disabled:opacity-60 ${
                          e2eeSyncMode === 'all_devices'
                            ? 'border-emerald-500/60 bg-emerald-500/10 ring-1 ring-emerald-500/20'
                            : `${t.border} ${t.card} hover:border-emerald-500/35`
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-xs font-bold flex items-center gap-1.5 ${t.text}`}>
                            <Users className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                            All my devices
                          </span>
                          {e2eeSyncMode === 'all_devices' && (
                            <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          )}
                        </div>
                        <p className={`text-[10.5px] mt-1 leading-snug ${t.muted}`}>
                          Encrypted end-to-end, automatically visible on web &amp; mobile when signed in.
                        </p>
                      </button>

                      <button
                        type="button"
                        disabled={e2eeBusy !== null}
                        onClick={async () => {
                          if (e2eeSyncMode === 'current_device') return;
                          setE2eeBusy('syncMode');
                          setE2eeFeedback(null);
                          try {
                            await setE2eeSyncMode('current_device');
                            triggerHaptic('light');
                            setE2eeFeedback({
                              kind: 'ok',
                              text: 'Locked to active device. New devices will need passkey or recovery passphrase to read.',
                            });
                          } catch (err: any) {
                            setE2eeFeedback({
                              kind: 'err',
                              text: err?.message || 'Could not update sync mode.',
                            });
                          } finally {
                            setE2eeBusy(null);
                          }
                        }}
                        className={`text-left p-3 rounded-xl border transition-all disabled:opacity-60 ${
                          e2eeSyncMode === 'current_device'
                            ? 'border-[var(--cheza-accent,#007BFF)] bg-[var(--cheza-accent-soft)] ring-1 ring-[var(--cheza-accent,#007BFF)]/25'
                            : `${t.border} ${t.card} hover:border-slate-500/40`
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-xs font-bold flex items-center gap-1.5 ${t.text}`}>
                            <Smartphone className="w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)] shrink-0" />
                            Current device only
                          </span>
                          {e2eeSyncMode === 'current_device' && (
                            <Check className="w-3.5 h-3.5 text-[var(--cheza-accent,#007BFF)] shrink-0" />
                          )}
                        </div>
                        <p className={`text-[10.5px] mt-1 leading-snug ${t.muted}`}>
                          Strict local key. Other devices won&apos;t read chats unless unlocked explicitly.
                        </p>
                      </button>
                    </div>
                  </div>

                  {/* Passkey Chat Unlock Control */}
                  <div className={`p-3 rounded-xl border ${t.border} ${t.card} flex items-center justify-between gap-3 flex-wrap`}>
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-lg bg-[var(--cheza-accent-soft)] text-[var(--cheza-accent,#007BFF)] flex items-center justify-center shrink-0">
                        <Fingerprint className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className={`text-[11px] font-bold ${t.text}`}>
                          {e2eeHasPasskeyVault ? 'Passkey chat unlock is on' : 'Unlock chats with passkey'}
                        </p>
                        <p className={`text-[10.5px] ${t.muted} leading-snug`}>
                          {!e2eeHasPasskey
                            ? 'Add a passkey in Sign-in & Security below to unlock encrypted chats with Face ID, Touch ID, or device lock.'
                            : e2eeHasPasskeyVault
                              ? 'Your encrypted key can be unlocked seamlessly on any device using your passkey.'
                              : 'Save an encrypted copy of your key so you can unlock web or mobile chats with one tap.'}
                        </p>
                      </div>
                    </div>
                    {e2eeHasPasskey && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={e2eeBusy !== null}
                          onClick={async () => {
                            setE2eeBusy('passkeySave');
                            setE2eeFeedback(null);
                            try {
                              await saveE2eePasskeyVault();
                              triggerHaptic('success');
                              setE2eeFeedback({
                                kind: 'ok',
                                text: 'Key protected with your passkey for instant unlock.',
                              });
                            } catch (err: any) {
                              setE2eeFeedback({
                                kind: 'err',
                                text: err?.message || 'Could not enable passkey chat unlock.',
                              });
                            } finally {
                              setE2eeBusy(null);
                            }
                          }}
                          className="min-h-[34px] px-3 rounded-lg bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-[11px] font-semibold disabled:opacity-50"
                        >
                          {e2eeBusy === 'passkeySave'
                            ? 'Saving...'
                            : e2eeHasPasskeyVault
                              ? 'Update key'
                              : 'Enable'}
                        </button>
                        {e2eeHasPasskeyVault && (
                          <button
                            type="button"
                            disabled={e2eeBusy !== null}
                            onClick={async () => {
                              setE2eeBusy('passkeyRemove');
                              setE2eeFeedback(null);
                              try {
                                await removeE2eePasskeyVault();
                                triggerHaptic('light');
                                setE2eeFeedback({
                                  kind: 'ok',
                                  text: 'Passkey chat unlock disabled.',
                                });
                              } catch (err: any) {
                                setE2eeFeedback({
                                  kind: 'err',
                                  text: err?.message || 'Could not disable passkey unlock.',
                                });
                              } finally {
                                setE2eeBusy(null);
                              }
                            }}
                            className={`min-h-[34px] px-2.5 rounded-lg border ${t.border} text-[11px] font-semibold ${t.muted} hover:text-rose-500 disabled:opacity-50`}
                          >
                            Off
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {e2eeFingerprint && (
                    <div className={`px-3 py-2 rounded-xl border ${t.border} ${t.card} flex items-center justify-between gap-2`}>
                      <span className={`text-[11px] flex items-center gap-1.5 ${t.muted}`}>
                        <KeyRound className="w-3.5 h-3.5 shrink-0" />
                        <span>Device key fingerprint</span>
                      </span>
                      <span className={`font-mono text-[11px] font-semibold ${t.text}`}>
                        {formatFingerprintShort(e2eeFingerprint)}
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className={`p-3 rounded-xl border ${t.border} ${t.card} space-y-2`}>
                      <label className={`block text-[11px] font-semibold ${t.text}`}>
                        Back up identity key
                      </label>
                      <input
                        type="password"
                        value={backupPassphrase}
                        onChange={(e) => setBackupPassphrase(e.target.value)}
                        placeholder="Recovery passphrase (8+ chars)"
                        className={`w-full px-3 py-2 rounded-xl text-xs border ${t.border} ${t.surface} ${t.text} outline-none focus:border-emerald-500`}
                      />
                      <button
                        type="button"
                        disabled={e2eeBusy !== null || backupPassphrase.trim().length < 8}
                        onClick={async () => {
                          setE2eeBusy('backup');
                          setE2eeFeedback(null);
                          try {
                            await backupE2eeKey(backupPassphrase);
                            setBackupPassphrase('');
                            triggerHaptic('success');
                            setE2eeFeedback({
                              kind: 'ok',
                              text: 'Encrypted key backup saved to your account.',
                            });
                          } catch (err: any) {
                            setE2eeFeedback({
                              kind: 'err',
                              text: err?.message || 'Could not back up identity key.',
                            });
                          } finally {
                            setE2eeBusy(null);
                          }
                        }}
                        className="w-full min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        {e2eeBusy === 'backup' ? 'Encrypting backup...' : 'Save Key Backup'}
                      </button>
                    </div>

                    <div className={`p-3 rounded-xl border ${t.border} ${t.card} space-y-2`}>
                      <label className={`block text-[11px] font-semibold ${t.text}`}>
                        Restore key from backup
                      </label>
                      <input
                        type="password"
                        value={restorePassphrase}
                        onChange={(e) => setRestorePassphrase(e.target.value)}
                        placeholder="Enter recovery passphrase"
                        className={`w-full px-3 py-2 rounded-xl text-xs border ${t.border} ${t.surface} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
                      />
                      <button
                        type="button"
                        disabled={e2eeBusy !== null || restorePassphrase.trim().length < 4}
                        onClick={async () => {
                          setE2eeBusy('restore');
                          setE2eeFeedback(null);
                          try {
                            await restoreE2eeKey(restorePassphrase);
                            setRestorePassphrase('');
                            triggerHaptic('success');
                            setE2eeFeedback({
                              kind: 'ok',
                              text: 'Identity key restored on this device.',
                            });
                          } catch (err: any) {
                            setE2eeFeedback({
                              kind: 'err',
                              text: err?.message || 'Wrong passphrase or no backup found.',
                            });
                          } finally {
                            setE2eeBusy(null);
                          }
                        }}
                        className="w-full min-h-[36px] px-3 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        {e2eeBusy === 'restore' ? 'Restoring...' : 'Restore Key'}
                      </button>
                    </div>
                  </div>

                  {e2eeFeedback && (
                    <p
                      className={`text-[11px] font-medium ${
                        e2eeFeedback.kind === 'ok' ? 'text-emerald-500' : 'text-rose-500'
                      }`}
                    >
                      {e2eeFeedback.text}
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    {confirmRotate ? (
                      <div className="flex items-center gap-2 w-full">
                        <span className={`text-[11px] flex-1 ${t.muted}`}>
                          Rotating creates a fresh device key; older encrypted messages need a backup.
                        </span>
                        <button
                          type="button"
                          onClick={() => setConfirmRotate(false)}
                          className={`px-2.5 py-1.5 rounded-lg border ${t.border} ${t.card} text-[11px] font-semibold ${t.text}`}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={e2eeBusy !== null}
                          onClick={async () => {
                            setE2eeBusy('rotate');
                            setE2eeFeedback(null);
                            try {
                              await rotateE2eeKey();
                              setConfirmRotate(false);
                              triggerHaptic('warning');
                              setE2eeFeedback({
                                kind: 'ok',
                                text: 'New encryption key generated and published.',
                              });
                            } catch (err: any) {
                              setE2eeFeedback({
                                kind: 'err',
                                text: err?.message || 'Could not rotate key.',
                              });
                            } finally {
                              setE2eeBusy(null);
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold disabled:opacity-50"
                        >
                          {e2eeBusy === 'rotate' ? 'Rotating...' : 'Confirm'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRotate(true)}
                        className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${t.muted} hover:text-rose-500 transition-colors`}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Rotate device key</span>
                      </button>
                    )}
                  </div>
                </section>
              )}

              {/* Sign-in & Security: Google Authenticator 2FA, Passkeys, Linked Google & GitHub */}
              <SignInSecuritySection />

              {/* Close Friends (Moments Audience) */}
              {currentUser && !currentUser.isAnonymous && (
                <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="w-9 h-9 bg-[var(--cheza-accent-soft)] text-[var(--cheza-accent,#007BFF)] rounded-xl flex items-center justify-center shrink-0">
                        <LockKeyhole className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className={`text-xs font-bold ${t.text}`}>Close Friends</h3>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold border bg-[var(--cheza-accent-soft)] text-[var(--cheza-accent,#007BFF)] border-[var(--cheza-accent,#007BFF)]/25">
                            {closeFriendIds.length} selected
                          </span>
                        </div>
                        <p className={`text-[11px] mt-0.5 leading-relaxed ${t.muted}`}>
                          Choose which friends can view Moments shared to Close Friends only.
                        </p>
                      </div>
                    </div>
                  </div>

                  {friends.length > 0 && (
                    <div className="relative">
                      <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${t.muted}`} />
                      <input
                        type="text"
                        value={closeFriendsSearch}
                        onChange={(e) => setCloseFriendsSearch(e.target.value)}
                        placeholder="Search friends by name or @username"
                        aria-label="Search friends for Close Friends"
                        className={`w-full pl-8 pr-8 py-2 rounded-xl text-xs border ${t.border} ${t.card} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
                      />
                      {closeFriendsSearch && (
                        <button
                          type="button"
                          onClick={() => setCloseFriendsSearch('')}
                          aria-label="Clear friend search"
                          className={`absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center ${t.muted}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  <div className={`rounded-xl border ${t.border} ${t.card} max-h-56 overflow-y-auto divide-y ${t.border}`}>
                    {isLoadingCloseFriends ? (
                      <div className={`py-6 flex items-center justify-center gap-2 text-xs ${t.muted}`}>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Loading Close Friends...</span>
                      </div>
                    ) : friends.length === 0 ? (
                      <p className={`py-5 px-3 text-xs text-center ${t.muted}`}>
                        Add friends in ChezaDM first, then pick who belongs in your Close Friends list.
                      </p>
                    ) : filteredCloseFriends.length === 0 ? (
                      <p className={`py-5 px-3 text-xs text-center ${t.muted}`}>
                        No friends match "{closeFriendsSearch.trim()}".
                      </p>
                    ) : (
                      filteredCloseFriends.map((friend: FriendSummary) => {
                        const selected = closeFriendIds.includes(friend.id);
                        return (
                          <label
                            key={friend.id}
                            className="min-h-[52px] px-3 py-2 flex items-center gap-3 cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
                          >
                            <img
                              src={friend.avatarUrl || getDefaultAvatarUrl(friend.username || friend.id)}
                              alt=""
                              className="w-9 h-9 rounded-full object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                            />
                            <div className="flex-1 min-w-0">
                              <p className={`text-xs font-semibold truncate ${t.text}`}>{friend.name}</p>
                              {friend.username && (
                                <p className={`text-[11px] truncate ${t.muted}`}>@{friend.username}</p>
                              )}
                            </div>
                            <input
                              type="checkbox"
                              checked={selected}
                              disabled={!selected && closeFriendIds.length >= 100}
                              onChange={() => {
                                triggerHaptic('selection');
                                setCloseFriendIds((prev) =>
                                  selected ? prev.filter((id) => id !== friend.id) : [...prev, friend.id]
                                );
                              }}
                              aria-label={`${selected ? 'Remove' : 'Add'} ${friend.name} ${selected ? 'from' : 'to'} Close Friends`}
                              className="w-4 h-4 accent-[var(--cheza-accent,#007BFF)] shrink-0"
                            />
                          </label>
                        );
                      })
                    )}
                  </div>

                  {closeFriendsError && (
                    <p className="text-rose-500 text-[11px] font-medium">{closeFriendsError}</p>
                  )}

                  {friends.length > 0 && (
                    <button
                      type="button"
                      disabled={isSavingCloseFriends || isLoadingCloseFriends || !closeFriendsDirty}
                      onClick={handleSaveCloseFriends}
                      className="w-full min-h-[42px] rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white font-semibold text-xs flex items-center justify-center gap-2 disabled:opacity-50 transition-all"
                    >
                      {isSavingCloseFriends ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Users className="w-4 h-4" />
                      )}
                      <span>
                        {isSavingCloseFriends
                          ? 'Saving Close Friends...'
                          : closeFriendsDirty
                            ? 'Save Close Friends'
                            : 'Close Friends Saved'}
                      </span>
                    </button>
                  )}
                </section>
              )}

              {/* WhatsApp Relay */}
              <section className={`p-4 rounded-2xl ${t.surface} border ${t.border}`}>
                <div className="flex justify-between items-center gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 bg-emerald-600 rounded-xl flex items-center justify-center text-white shrink-0">
                      <MessageCircle className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className={`text-xs font-bold ${t.text}`}>WhatsApp Relay</h3>
                      <p className={`text-[11px] truncate ${t.muted}`}>
                        Forward outgoing messages to a webhook
                      </p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={waConfig.enabled}
                    label="Toggle WhatsApp Relay"
                    onChange={() => setWaConfig({ ...waConfig, enabled: !waConfig.enabled })}
                  />
                </div>

                {waConfig.enabled && (
                  <div className="space-y-3 mt-4 animate-slide-up">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className={`block text-[11px] font-medium ${t.muted}`}>
                          Webhook secret
                        </label>
                        {currentUser?.whatsappBot?.hasApiKey && !clearWaSecret && (
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-semibold text-emerald-500">
                              Secret saved
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setClearWaSecret(true);
                                setWaConfig((prev) => ({ ...prev, apiKey: '' }));
                              }}
                              className="text-[10px] font-semibold text-rose-500 hover:underline"
                            >
                              Clear
                            </button>
                          </div>
                        )}
                        {clearWaSecret && (
                          <span className="text-[10px] font-semibold text-amber-500">
                            Will clear on save
                          </span>
                        )}
                      </div>
                      <input
                        type="password"
                        value={waConfig.apiKey}
                        onChange={(e) => {
                          if (clearWaSecret) setClearWaSecret(false);
                          setWaConfig({ ...waConfig, apiKey: e.target.value });
                        }}
                        className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-medium border ${t.border} ${t.card} ${t.text} outline-none focus:border-emerald-500`}
                        placeholder={
                          currentUser?.whatsappBot?.hasApiKey && !clearWaSecret
                            ? 'Leave blank to keep saved secret, or enter new secret'
                            : 'Optional bearer secret'
                        }
                      />
                    </div>
                    <div>
                      <label className={`block text-[11px] font-medium mb-1 ${t.muted}`}>
                        Endpoint URL
                      </label>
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

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleSaveAll}
                  disabled={isSaving}
                  className="w-full min-h-[46px] py-3 px-4 bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white font-semibold text-sm rounded-2xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
                </button>
                <button
                  type="button"
                  onClick={logout}
                  className="w-full min-h-[44px] py-2.5 px-4 bg-rose-500/10 text-rose-500 font-semibold text-xs rounded-2xl border border-rose-500/20 hover:bg-rose-500/15 transition-colors flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: NOTIFICATIONS */}
          {activeTab === 'notifications' && (
            <div className="space-y-4">
              {/* System Permission Banner */}
              <div
                className={`p-4 rounded-2xl border flex items-start justify-between gap-3 ${
                  notifState === 'granted'
                    ? 'bg-emerald-500/10 border-emerald-500/25'
                    : notifState === 'denied'
                      ? 'bg-rose-500/10 border-rose-500/25'
                      : `${t.surface} ${t.border}`
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      notifState === 'granted'
                        ? 'bg-emerald-500/20 text-emerald-500'
                        : notifState === 'denied'
                          ? 'bg-rose-500/20 text-rose-500'
                          : 'bg-[var(--cheza-accent-soft)] text-[var(--cheza-accent,#007BFF)]'
                    }`}
                  >
                    <Bell className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className={`text-xs font-bold ${t.text}`}>System Notifications</h3>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                          PERMISSION_BADGE_STYLES[notifState].className
                        }`}
                      >
                        {PERMISSION_BADGE_STYLES[notifState].label}
                      </span>
                    </div>
                    <p className={`text-[11px] mt-1 leading-relaxed ${t.muted}`}>
                      {notifState === 'granted'
                        ? 'ChezaDM can post native alerts to your notification shade for messages, calls, and @mentions.'
                        : notifState === 'denied'
                          ? inAndroidApp
                            ? 'Notifications are turned off for ChezaDM. Enable them in Android Settings → Apps → ChezaDM → Notifications.'
                            : 'Notifications are blocked in your browser. Enable them in Site Settings.'
                          : inAndroidApp
                            ? 'Grant ChezaDM notification permission so Android delivers native message and call alerts.'
                            : 'Grant notification permission so system alerts can appear for new messages and calls.'}
                    </p>
                  </div>
                </div>

                {notifState !== 'granted' && notifState !== 'unsupported' && (
                  <button
                    type="button"
                    disabled={busyPerm === 'notifications'}
                    onClick={handleRequestNotifications}
                    className="shrink-0 min-h-[36px] px-3 rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold hover:brightness-110 disabled:opacity-50"
                  >
                    {busyPerm === 'notifications'
                      ? 'Opening...'
                      : notifState === 'denied' && inAndroidApp && hasNativeNotifBridge
                        ? 'App Settings'
                        : 'Allow'}
                  </button>
                )}
              </div>

              {/* Alert Controls */}
              <section className={`rounded-2xl ${t.surface} border ${t.border} divide-y ${t.border}`}>
                <div className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-9 h-9 rounded-xl ${t.card} border ${t.border} flex items-center justify-center shrink-0 ${t.text}`}>
                      <Volume2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className={`text-xs font-bold ${t.text}`}>Sound Alerts</p>
                      <p className={`text-[11px] ${t.muted}`}>
                        Play chimes for incoming messages and calls
                      </p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={prefs.soundEnabled}
                    label="Toggle sound alerts"
                    onChange={toggleSound}
                  />
                </div>

                <div className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-9 h-9 rounded-xl ${t.card} border ${t.border} flex items-center justify-center shrink-0 text-amber-500`}>
                      <Moon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className={`text-xs font-bold ${t.text}`}>Quiet Hours</p>
                      <p className={`text-[11px] ${t.muted}`}>
                        Mute ringtones, chimes, and popup banners temporarily
                      </p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={prefs.quietHoursEnabled}
                    label="Toggle quiet hours"
                    onChange={toggleQuietHours}
                  />
                </div>

                {desktopPermission !== 'unsupported' && (
                  <div className="p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-9 h-9 rounded-xl ${t.card} border ${t.border} flex items-center justify-center shrink-0 ${t.text}`}>
                        <Smartphone className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className={`text-xs font-bold ${t.text}`}>Background System Alerts</p>
                        <p className={`text-[11px] ${t.muted}`}>
                          Show Android / desktop alerts while app is minimized
                        </p>
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={prefs.desktopEnabled && desktopPermission === 'granted'}
                      label="Toggle background system alerts"
                      onChange={() => void toggleDesktopAlerts()}
                    />
                  </div>
                )}

                <div className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-9 h-9 rounded-xl ${t.card} border ${t.border} flex items-center justify-center shrink-0 text-[var(--cheza-accent,#007BFF)]`}>
                      <Send className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className={`text-xs font-bold ${t.text}`}>Web Push (App Closed)</p>
                      <p className={`text-[11px] ${t.muted}`}>
                        Receive direct messages and @mentions even when closed
                      </p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={push.isSubscribed}
                    disabled={push.isBusy || push.needsIosInstall || !push.serverConfigured}
                    label="Toggle Web Push notifications"
                    onChange={() => {
                      if (push.isSubscribed) {
                        void push.disablePush();
                      } else {
                        void push.enablePush();
                      }
                    }}
                  />
                </div>
              </section>

              {push.needsIosInstall && (
                <p className={`text-[11px] px-1 ${t.muted}`}>
                  iOS Safari requires adding ChezaDM to your Home Screen (Share → Add to Home Screen) before Web Push works.
                </p>
              )}
              {!push.serverConfigured && !push.needsIosInstall && (
                <p className={`text-[11px] px-1 ${t.muted}`}>
                  Server Web Push VAPID keys are not configured; foreground &amp; minimized system alerts still work.
                </p>
              )}
              {push.error && <p className="text-xs text-rose-500 font-medium px-1">{push.error}</p>}

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={isTestingNotif || notifState === 'unsupported'}
                  onClick={handleSendTestAlert}
                  className={`flex-1 min-h-[46px] px-4 py-2.5 rounded-2xl border ${t.border} ${t.card} ${t.text} hover:border-[var(--cheza-accent,#007BFF)] text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50`}
                >
                  {isTestingNotif ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bell className="w-4 h-4" />}
                  <span>{isTestingNotif ? 'Sending test...' : 'Send Test Notification'}</span>
                </button>

                {inAndroidApp && hasNativeNotifBridge && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      openNativeNotificationSettings('settings');
                    }}
                    className={`min-h-[46px] px-4 py-2.5 rounded-2xl border ${t.border} ${t.surface} ${t.text} hover:border-[var(--cheza-accent,#007BFF)] text-xs font-semibold flex items-center justify-center gap-2 transition-colors`}
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>Android Settings</span>
                  </button>
                )}
              </div>

              {inChromeWebApk && (
                <div className={`p-3.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 space-y-2`}>
                  <p className={`text-xs font-bold ${t.text}`}>
                    Running Chrome Web Shortcut
                  </p>
                  <p className={`text-[11px] leading-relaxed ${t.muted}`}>
                    This icon was installed from Chrome, so notifications depend on Chrome&apos;s site permission. Use the standalone ChezaDM Android APK for native app notifications.
                  </p>
                  <a
                    href={ANDROID_APK_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--cheza-accent,#007BFF)] hover:underline"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download standalone ChezaDM APK</span>
                  </a>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: DEVICE PERMISSIONS */}
          {activeTab === 'permissions' && (
            <div className="space-y-4">
              <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} flex items-start justify-between gap-3`}>
                <div>
                  <h3 className={`text-xs font-bold ${t.text}`}>Device &amp; App Permissions</h3>
                  <p className={`text-[11px] mt-1 leading-relaxed ${t.muted}`}>
                    Check or grant permissions ahead of time for calls, voice notes, photos, and offline caching.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshPermissions()}
                  aria-label="Refresh permissions"
                  className={`shrink-0 min-w-[36px] min-h-[36px] rounded-xl border ${t.border} ${t.card} flex items-center justify-center ${t.muted} hover:text-[var(--cheza-accent,#007BFF)]`}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>

              {permMessage && (
                <div className={`p-3 rounded-xl border ${t.border} ${t.card} text-xs font-medium ${t.text} flex items-start gap-2`}>
                  <ShieldAlert className="w-4 h-4 text-[var(--cheza-accent,#007BFF)] shrink-0 mt-0.5" />
                  <span>{permMessage}</span>
                </div>
              )}

              <div className="space-y-3">
                {/* Notifications */}
                <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} flex items-center justify-between gap-3`}>
                  <div className="flex items-start gap-3 min-w-0">
                    <div className={`w-9 h-9 rounded-xl ${t.card} border ${t.border} flex items-center justify-center shrink-0 text-[var(--cheza-accent,#007BFF)]`}>
                      <Bell className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className={`text-xs font-bold ${t.text}`}>Notifications</p>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            PERMISSION_BADGE_STYLES[notifState].className
                          }`}
                        >
                          {PERMISSION_BADGE_STYLES[notifState].label}
                        </span>
                      </div>
                      <p className={`text-[11px] mt-1 ${t.muted}`}>
                        Required for background message, mention, and incoming call alerts.
                      </p>
                    </div>
                  </div>
                  {notifState !== 'granted' && notifState !== 'unsupported' && (
                    <button
                      type="button"
                      disabled={busyPerm === 'notifications'}
                      onClick={handleRequestNotifications}
                      className="shrink-0 min-h-[38px] px-3.5 rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold hover:brightness-110 disabled:opacity-50"
                    >
                      {busyPerm === 'notifications'
                        ? '...'
                        : notifState === 'denied'
                          ? inAndroidApp && hasNativeNotifBridge
                            ? 'Settings'
                            : 'Retry'
                          : 'Allow'}
                    </button>
                  )}
                </div>

                {/* Camera */}
                {(() => {
                  const camState = permissions?.camera ?? 'prompt';
                  return (
                    <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} flex items-center justify-between gap-3`}>
                      <div className="flex items-start gap-3 min-w-0">
                        <div className={`w-9 h-9 rounded-xl ${t.card} border ${t.border} flex items-center justify-center shrink-0 text-emerald-500`}>
                          <Camera className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className={`text-xs font-bold ${t.text}`}>Camera</p>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                PERMISSION_BADGE_STYLES[camState].className
                              }`}
                            >
                              {PERMISSION_BADGE_STYLES[camState].label}
                            </span>
                          </div>
                          <p className={`text-[11px] mt-1 ${t.muted}`}>
                            Used for video calls and taking photos directly in chats.
                          </p>
                        </div>
                      </div>
                      {camState !== 'granted' && camState !== 'unsupported' && (
                        <button
                          type="button"
                          disabled={busyPerm === 'camera'}
                          onClick={() => void handleRequestMedia('camera')}
                          className="shrink-0 min-h-[38px] px-3.5 rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold hover:brightness-110 disabled:opacity-50"
                        >
                          {busyPerm === 'camera' ? '...' : camState === 'denied' ? 'Retry' : 'Allow'}
                        </button>
                      )}
                    </div>
                  );
                })()}

                {/* Microphone */}
                {(() => {
                  const micState = permissions?.microphone ?? 'prompt';
                  return (
                    <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} flex items-center justify-between gap-3`}>
                      <div className="flex items-start gap-3 min-w-0">
                        <div className={`w-9 h-9 rounded-xl ${t.card} border ${t.border} flex items-center justify-center shrink-0 text-rose-500`}>
                          <Mic className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className={`text-xs font-bold ${t.text}`}>Microphone</p>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                PERMISSION_BADGE_STYLES[micState].className
                              }`}
                            >
                              {PERMISSION_BADGE_STYLES[micState].label}
                            </span>
                          </div>
                          <p className={`text-[11px] mt-1 ${t.muted}`}>
                            Used for voice notes, audio calls, and video calls.
                          </p>
                        </div>
                      </div>
                      {micState !== 'granted' && micState !== 'unsupported' && (
                        <button
                          type="button"
                          disabled={busyPerm === 'microphone'}
                          onClick={() => void handleRequestMedia('microphone')}
                          className="shrink-0 min-h-[38px] px-3.5 rounded-xl bg-[var(--cheza-accent,#007BFF)] text-white text-xs font-semibold hover:brightness-110 disabled:opacity-50"
                        >
                          {busyPerm === 'microphone' ? '...' : micState === 'denied' ? 'Retry' : 'Allow'}
                        </button>
                      )}
                    </div>
                  );
                })()}

                {/* Offline Storage & Files */}
                <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className={`w-9 h-9 rounded-xl ${t.card} border ${t.border} flex items-center justify-center shrink-0 text-amber-500`}>
                        <HardDrive className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className={`text-xs font-bold ${t.text}`}>Offline Storage</p>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              permissions?.storage.persisted
                                ? PERMISSION_BADGE_STYLES.granted.className
                                : PERMISSION_BADGE_STYLES.prompt.className
                            }`}
                          >
                            {permissions?.storage.persisted ? 'Persistent' : 'Standard'}
                          </span>
                        </div>
                        <p className={`text-[11px] mt-1 ${t.muted}`}>
                          {permissions?.storage.supported
                            ? `Using ${formatStorageBytes(permissions.storage.usageBytes)} of ${formatStorageBytes(permissions.storage.quotaBytes)} available cache.`
                            : 'Browser offline storage active.'}
                        </p>
                      </div>
                    </div>
                    {permissions?.storage.supported && !permissions.storage.persisted && (
                      <button
                        type="button"
                        disabled={busyPerm === 'storage'}
                        onClick={handleRequestStorage}
                        className={`shrink-0 min-h-[38px] px-3 rounded-xl border ${t.border} ${t.card} ${t.text} hover:border-[var(--cheza-accent,#007BFF)] text-xs font-semibold disabled:opacity-50`}
                      >
                        {busyPerm === 'storage' ? '...' : 'Keep Offline'}
                      </button>
                    )}
                  </div>

                  <div className={`pt-2.5 border-t ${t.border} flex items-start gap-2.5`}>
                    <FolderOpen className={`w-4 h-4 shrink-0 mt-0.5 ${t.muted}`} />
                    <p className={`text-[11px] leading-relaxed ${t.muted}`}>
                      <strong className={t.text}>Photos, Videos &amp; Files:</strong> Android 13+ grants access only to the specific files or photos you pick when uploading — no permanent storage permission is needed.
                    </p>
                  </div>
                </div>
              </div>

              {(notifState === 'denied' ||
                permissions?.camera === 'denied' ||
                permissions?.microphone === 'denied') && (
                <p className={`text-[11px] leading-relaxed px-1 ${t.muted}`}>
                  Tip: Android prevents apps from re-prompting after a permission is blocked twice. Open{' '}
                  <strong className={t.text}>Android Settings → Apps → ChezaDM → Permissions</strong> (or Chrome{' '}
                  <strong className={t.text}>Site settings</strong>) to re-enable blocked items, then return here.
                </p>
              )}
            </div>
          )}

          {/* TAB 4: APPEARANCE & APP */}
          {activeTab === 'appearance' && (
            <div className="space-y-5">
              <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-5`}>
                <div>
                  <h3 className={`text-xs font-bold uppercase tracking-wider mb-3 ${t.muted}`}>
                    Theme
                  </h3>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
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
                              : `${t.border} ${t.card} hover:opacity-85`
                          }`}
                          style={selected ? { borderColor: 'var(--cheza-accent, #007BFF)' } : undefined}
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
                </div>

                <div>
                  <h4 className={`text-xs font-bold uppercase tracking-wider mb-3 ${t.muted}`}>
                    Accent Color
                  </h4>
                  <div className="grid grid-cols-4 gap-2.5">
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
                            selected ? `${t.card} shadow-sm` : `${t.border} ${t.card} opacity-80 hover:opacity-100`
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
                </div>

                <div>
                  <h4 className={`text-xs font-bold uppercase tracking-wider mb-3 ${t.muted}`}>
                    Chat Backdrop
                  </h4>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                    {CHAT_BGS.map((bg) => (
                      <button
                        key={bg.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          void setChatBg(bg.url).catch(() => {});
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

                  {/* Custom Photo or Video Chat Theme */}
                  <div className={`mt-3 p-3 rounded-2xl border ${t.border} ${t.card} flex items-center justify-between gap-3 flex-wrap`}>
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      {activeMediaTheme ? (
                        <div className="w-16 h-11 rounded-xl overflow-hidden bg-black shrink-0 border border-white/10">
                          {activeMediaTheme.kind === 'video' ? (
                            <video
                              key={activeMediaTheme.url}
                              src={activeMediaTheme.url}
                              autoPlay
                              loop
                              muted
                              playsInline
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <img
                              key={activeMediaTheme.url}
                              src={activeMediaTheme.url}
                              alt="Active chat theme"
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>
                      ) : (
                        <div
                          className="w-11 h-11 rounded-xl flex items-center justify-center text-white shrink-0"
                          style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                        >
                          <Film className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className={`text-xs font-bold truncate ${t.text}`}>
                          {activeMediaTheme?.kind === 'video'
                            ? 'Custom Video Theme Active'
                            : activeMediaTheme?.kind === 'image'
                              ? 'Custom Photo Theme Active'
                              : 'Photo or Video Theme'}
                        </p>
                        <p className={`text-[11px] truncate ${t.muted}`}>
                          {activeMediaTheme
                            ? 'Active across all chats without a custom wallpaper'
                            : 'Use a picture or looping video (max 30s)'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setShowVideoThemeModal(true);
                        }}
                        className="min-h-[40px] px-3.5 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5"
                        style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                      >
                        <Film className="w-3.5 h-3.5" />
                        <span>{activeMediaTheme ? 'Change Theme' : 'Choose Video Theme'}</span>
                      </button>
                      {activeMediaTheme && (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            void setChatBg('').catch(() => {});
                          }}
                          aria-label="Remove custom chat theme"
                          className={`min-h-[40px] px-3 rounded-xl border ${t.border} ${t.surface} text-rose-500 text-xs font-semibold flex items-center gap-1`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Animated Translucent Chat Bubbles */}
                  <div className={`mt-3 p-3 rounded-2xl border ${t.border} ${t.card} flex items-center justify-between gap-3 flex-wrap`}>
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div
                        className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border"
                        style={{
                          background:
                            activeBubbleStyle && activeBubbleStyle.animationKind !== 'glass'
                              ? `linear-gradient(135deg, ${activeBubbleStyle.bgRgba}, ${activeBubbleStyle.secondaryBgRgba})`
                              : withAlpha(resolveAccentHex(accentColor, theme), 0.78),
                          borderColor: activeBubbleStyle?.borderRgba || 'rgba(255,255,255,0.2)',
                          color: activeBubbleStyle?.textColor || '#FFFFFF',
                        }}
                      >
                        <Sparkles className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className={`text-xs font-bold truncate ${t.text}`}>
                          {activeBubbleStyle ? `Bubbles: ${activeBubbleStyle.title}` : 'Chat Bubble Style'}
                        </p>
                        <p className={`text-[11px] truncate ${t.muted}`}>
                          Free illustrated frames, glass &amp; exclusive styles
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setShowBubbleModal(true);
                      }}
                      className="min-h-[40px] px-3.5 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5 shrink-0"
                      style={{ backgroundColor: 'var(--cheza-accent, #007BFF)' }}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Customize Bubbles</span>
                    </button>
                  </div>
                </div>
              </section>

              {/* App Installation */}
              <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
                <div>
                  <h3 className={`text-xs font-bold uppercase tracking-wider ${t.muted}`}>
                    App Installation
                  </h3>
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
                    className={`min-h-[44px] px-4 py-2.5 rounded-xl border ${t.border} ${t.card} ${t.text} hover:border-[var(--cheza-accent,#007BFF)] text-xs font-semibold flex items-center justify-center gap-2 transition-colors`}
                  >
                    <Download className="w-4 h-4" />
                    <span>Download the Android app (APK)</span>
                  </a>
                )}

                {shellVersion && (
                  <p className={`text-[11px] font-medium ${t.muted}`}>
                    Running Android APK v{shellVersion}
                    {androidRelease ? ` · latest v${androidRelease.versionName}` : ''}
                    {apkUpdateAvailable ? ' · APK update available' : ''}
                  </p>
                )}
              </section>

              {/* App Updates */}
              <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className={`text-xs font-bold uppercase tracking-wider ${t.muted}`}>
                      App Updates
                    </h3>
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
                    Built{' '}
                    {new Date(currentBuiltAt).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  {lastCheckedAt && (
                    <span>
                      · Checked{' '}
                      {new Date(lastCheckedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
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
                    {updateAvailable && latestDeploy?.buildId
                      ? ` (${latestDeploy.buildId.slice(0, 12)})`
                      : ''}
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
                    className={`flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border ${t.border} ${t.card} ${t.text} hover:border-[var(--cheza-accent,#007BFF)] text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap`}
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${
                        isChecking ? 'animate-spin text-[var(--cheza-accent,#007BFF)]' : ''
                      }`}
                    />
                    <span>{isChecking ? 'Checking...' : 'Check for Updates'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openChangelog()}
                    className={`min-h-[44px] px-4 py-2.5 rounded-xl border ${t.border} ${t.card} ${t.text} hover:border-[var(--cheza-accent,#007BFF)] text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap`}
                  >
                    <Sparkles className="w-4 h-4 text-[var(--cheza-accent,#007BFF)]" />
                    <span>What&apos;s new</span>
                  </button>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>

      <VideoThemePickerModal
        isOpen={showVideoThemeModal}
        onClose={() => setShowVideoThemeModal(false)}
        onSelect={async (themeValue) => {
          await setChatBg(themeValue);
        }}
        authToken={authToken}
        theme={theme}
        title="Default Video or Photo Theme"
        subtitle="Applies to all chats without a custom wallpaper."
        allowScopeChoice={false}
        defaultScope="all"
        activeWallpaper={chatBg}
      />

      <BubbleStyleModal
        isOpen={showBubbleModal}
        onClose={() => setShowBubbleModal(false)}
        accentHex={resolveAccentHex(accentColor, theme)}
      />

      <MonetizationModal
        isOpen={showMonetizationModal}
        onClose={() => setShowMonetizationModal(false)}
      />
    </>
  );
};
