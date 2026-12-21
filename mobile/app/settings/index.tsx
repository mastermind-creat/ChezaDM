import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Audio, ResizeMode, Video } from 'expo-av';
import * as SecureStore from 'expo-secure-store';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  AtSign,
  Bell,
  Camera,
  Check,
  Clock,
  Contrast,
  Copy,
  Crown,
  Eye,
  EyeOff,
  Film,
  Flag,
  Flame,
  FolderOpen,
  HardDrive,
  LogOut,
  Mail,
  MapPin,
  Mic,
  Moon,
  Palette,
  Phone,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
  User,
  Volume2,
  Wallet,
  Zap,
} from 'lucide-react-native';
import { findBubbleStyleById, DEFAULT_BUBBLE_STYLE_ID } from '@shared/constants/bubbleStyles';
import { MONETIZATION_PRICING } from '@shared/constants/videoThemes';
import { useAuth } from '../../context/AuthContext';
import { useWallet } from '../../context/WalletContext';
import WalletModal from '../../components/WalletModal';
import MonetizationModal from '../../components/MonetizationModal';
import VerifiedBadge from '../../components/VerifiedBadge';
import SecurityAndE2eeSection from '../../components/SecurityAndE2eeSection';
import { getApiBase } from '@shared/services/apiClient';
import {
  areSystemNotificationsEnabled,
  dispatchSystemNotification,
  isIgnoringBatteryOptimizations,
  openAppNotificationSettings,
  PREF_KEY_WAKE_SCREEN,
  requestIgnoreBatteryOptimizations,
  requestSystemNotificationPermission,
} from '../../services/nativeNotifications';
import {
  useTheme,
  THEME_OPTIONS,
  ACCENT_OPTIONS,
  BACKDROP_OPTIONS,
  extractChatBgMedia,
  type AppTheme,
} from '../../context/ThemeContext';
import ChatBackdropView from '../../components/ChatBackdropView';
import ChatBubbleSurface from '../../components/ChatBubbleSurface';
import BubbleStyleModal from '../../components/BubbleStyleModal';
import VideoThemePickerModal from '../../components/VideoThemePickerModal';
import {
  checkForAndroidAppUpdate,
  getInstalledAppVersion,
  getInstalledAppVersionAsync,
  openApkDownload,
} from '../../services/appUpdater';

// ---------------------------------------------------------------------------
// Constants & Helpers
// ---------------------------------------------------------------------------
const API_BASE = getApiBase() || (process.env.EXPO_PUBLIC_API_URL ?? '');

const VIBE_PRESETS = [
  'Available',
  'Busy',
  'Working',
  'Studying',
  'Listening to music',
  'Watching a movie',
  'Gaming',
  'Out and about',
] as const;

const PREF_KEY_SOUND = 'chezadm_pref_sound';
const PREF_KEY_QUIET = 'chezadm_pref_quiet';
const PREF_KEY_BG_ALERTS = 'chezadm_pref_bg_alerts';
const PREF_KEY_BUBBLE_EXPIRY = 'chezadm_show_bubble_expiry';

type SettingsTab = 'account' | 'notifications' | 'permissions' | 'appearance';
type PermState = 'granted' | 'prompt' | 'denied';

function getInitials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();
}

function withOpacity(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const expanded =
    h.length === 3
      ? `${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`
      : h;
  const v = parseInt(expanded, 16);
  if (Number.isNaN(v)) return `rgba(0, 123, 255, ${alpha})`;
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${alpha})`;
}

const PERM_BADGE_MAP: Record<PermState, { label: string; bg: string; border: string; text: string }> = {
  granted: {
    label: 'Allowed',
    bg: 'rgba(16, 185, 129, 0.14)',
    border: 'rgba(16, 185, 129, 0.28)',
    text: '#10B981',
  },
  prompt: {
    label: 'Ask / Not set',
    bg: 'rgba(245, 158, 11, 0.14)',
    border: 'rgba(245, 158, 11, 0.28)',
    text: '#F59E0B',
  },
  denied: {
    label: 'Blocked',
    bg: 'rgba(244, 63, 94, 0.14)',
    border: 'rgba(244, 63, 94, 0.28)',
    text: '#F43F5E',
  },
};

function ThemeGlyph({ type, color, size = 18 }: { type: AppTheme; color: string; size?: number }) {
  switch (type) {
    case 'light':
      return <Sun size={size} color={color} />;
    case 'amoled':
      return <Contrast size={size} color={color} />;
    case 'dark':
    case 'midnight':
      return <Moon size={size} color={color} />;
    case 'kenya':
      return <Flag size={size} color={color} />;
    case 'sunset':
      return <Flame size={size} color={color} />;
    case 'matrix':
      return <Terminal size={size} color={color} />;
    default:
      return <Sun size={size} color={color} />;
  }
}

function SectionHeading({
  title,
  color,
  rightText,
  rightColor,
}: {
  title: string;
  color: string;
  rightText?: string;
  rightColor?: string;
}) {
  return (
    <View style={styles.sectionHeadingRow}>
      <Text style={[styles.sectionLabel, { color }]}>{title}</Text>
      {rightText ? (
        <Text style={[styles.sectionRightHint, { color: rightColor ?? color }]}>{rightText}</Text>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------
export default function SettingsScreen() {
  const router = useRouter();
  const { user, token, logout, refreshUser, updateUserLocal } = useAuth();
  const { wallet, monetization } = useWallet();
  const {
    accent,
    theme,
    backdrop,
    chatBg,
    setAccent,
    setTheme,
    setBackdrop,
    setVideoChatBg,
  } = useTheme();
  const { width: screenWidth } = useWindowDimensions();

  // ── Profile fields ──────────────────────────────────────────────────────
  const [name, setName] = useState(user?.name ?? '');
  const [username, setUsername] = useState(user?.username ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [location, setLocation] = useState(user?.location ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [vibe, setVibe] = useState(user?.vibe ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  // ── Upgrade (anonymous → registered) ───────────────────────────────────
  const [upgradeUsername, setUpgradeUsername] = useState('');
  const [upgradePassword, setUpgradePassword] = useState('');
  const [showUpgradePassword, setShowUpgradePassword] = useState(false);
  const [isUpgrading, setIsUpgrading] = useState(false);

  // ── Tabs & Wallet ───────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<SettingsTab>('account');
  const [walletOpen, setWalletOpen] = useState(false);
  const [showMonetizationModal, setShowMonetizationModal] = useState(false);

  // ── Preferences (persisted in SecureStore) ─────────────────────────────
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [quietHours, setQuietHours] = useState(false);
  const [bgAlertsEnabled, setBgAlertsEnabled] = useState(true);
  const [wakeScreenEnabled, setWakeScreenEnabled] = useState(true);
  const [showBubbleExpiryTimer, setShowBubbleExpiryTimer] = useState(true);

  // ── Permissions snapshot ────────────────────────────────────────────────
  const [notifPerm, setNotifPerm] = useState<PermState>('prompt');
  const [cameraPerm, setCameraPerm] = useState<PermState>('prompt');
  const [micPerm, setMicPerm] = useState<PermState>('prompt');
  const [mediaPerm, setMediaPerm] = useState<PermState>('prompt');
  const [busyPerm, setBusyPerm] = useState<string | null>(null);

  // ── Updates check & theme modals ────────────────────────────────────────
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [showVideoThemeModal, setShowVideoThemeModal] = useState(false);
  const [showBubbleStyleModal, setShowBubbleStyleModal] = useState(false);

  const activeBgMedia = extractChatBgMedia(chatBg);
  const activeVideoThemeUri = activeBgMedia?.kind === 'video' ? activeBgMedia.url : null;
  const activeImageThemeUri = activeBgMedia?.kind === 'image' ? activeBgMedia.url : null;

  const [appVersion, setAppVersion] = useState(() => getInstalledAppVersion().versionName);
  const [buildCode, setBuildCode] = useState(() => getInstalledAppVersion().versionCode);
  const [batteryExempt, setBatteryExempt] = useState(true);

  useEffect(() => {
    let active = true;
    void getInstalledAppVersionAsync().then((info) => {
      if (!active) return;
      setAppVersion(info.versionName);
      setBuildCode(info.versionCode);
    });
    void isIgnoringBatteryOptimizations().then((exempt) => {
      if (active) setBatteryExempt(exempt);
    });
    return () => {
      active = false;
    };
  }, []);

  // Restore local preferences on mount
  useEffect(() => {
    (async () => {
      const [s, q, bg, wake, exp] = await Promise.all([
        SecureStore.getItemAsync(PREF_KEY_SOUND),
        SecureStore.getItemAsync(PREF_KEY_QUIET),
        SecureStore.getItemAsync(PREF_KEY_BG_ALERTS),
        SecureStore.getItemAsync(PREF_KEY_WAKE_SCREEN),
        SecureStore.getItemAsync(PREF_KEY_BUBBLE_EXPIRY),
      ]);
      if (s !== null) setSoundEnabled(s === '1');
      if (q !== null) setQuietHours(q === '1');
      if (bg !== null) setBgAlertsEnabled(bg === '1');
      if (wake !== null) setWakeScreenEnabled(wake === '1');
      if (exp !== null) setShowBubbleExpiryTimer(exp === '1');
    })();
  }, []);

  const refreshPermissions = useCallback(async () => {
    try {
      const [cam, mic, media] = await Promise.all([
        ImagePicker.getCameraPermissionsAsync(),
        Audio.getPermissionsAsync(),
        ImagePicker.getMediaLibraryPermissionsAsync(),
      ]);
      setCameraPerm(cam.granted ? 'granted' : cam.canAskAgain ? 'prompt' : 'denied');
      setMicPerm(mic.granted ? 'granted' : mic.canAskAgain ? 'prompt' : 'denied');
      setMediaPerm(media.granted ? 'granted' : media.canAskAgain ? 'prompt' : 'denied');

      if (Platform.OS === 'android') {
        const enabled = await areSystemNotificationsEnabled();
        if (enabled) {
          setNotifPerm('granted');
        } else if (Number(Platform.Version) >= 33) {
          const prompted = await SecureStore.getItemAsync('chezadm_notif_auto_prompted');
          setNotifPerm(prompted === '1' ? 'denied' : 'prompt');
        } else {
          setNotifPerm('denied');
        }
      } else {
        setNotifPerm('granted');
      }
    } catch {
      // ignore on unsupported runtimes
    }
  }, []);

  useEffect(() => {
    void refreshPermissions();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshPermissions();
    });
    return () => sub.remove();
  }, [refreshPermissions]);

  const attentionCount = useMemo(
    () => [notifPerm !== 'granted', cameraPerm !== 'granted', micPerm !== 'granted'].filter(Boolean).length,
    [notifPerm, cameraPerm, micPerm]
  );

  // ── Unsaved-changes detection ───────────────────────────────────────────
  const hasUnsavedChanges =
    name.trim() !== (user?.name ?? '').trim() ||
    (!user?.isAnonymous && username.trim().replace(/^@+/, '') !== (user?.username ?? '').trim()) ||
    email.trim() !== (user?.email ?? '').trim() ||
    phone.trim() !== (user?.phone ?? '').trim() ||
    location.trim() !== (user?.location ?? '').trim() ||
    bio.trim() !== (user?.bio ?? '').trim() ||
    vibe.trim() !== (user?.vibe ?? '').trim();

  // ── Handlers ────────────────────────────────────────────────────────────
  function togglePref(key: string, nextVal: boolean, setter: (v: boolean) => void) {
    setter(nextVal);
    SecureStore.setItemAsync(key, nextVal ? '1' : '0').catch(() => {});
  }

  async function persistChatBgToServer(nextChatBg: string) {
    if (!token) return;
    try {
      await fetch(`${API_BASE}/api/users/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ chatBg: nextChatBg }),
      });
    } catch {
      // keep local SecureStore selection even if offline
    }
  }

  async function handleSaveAll() {
    if (!hasUnsavedChanges) {
      router.back();
      return;
    }
    setIsSaving(true);
    try {
      const cleanUsername = username.trim().replace(/^@+/, '');
      const patch = {
        name: name.trim() || user?.name || 'ChezaDM User',
        username: !user?.isAnonymous && cleanUsername ? cleanUsername : user?.username,
        email: email.trim(),
        phone: phone.trim(),
        location: location.trim(),
        bio: bio.trim(),
        vibe: vibe.trim(),
      };
      const res = await fetch(`${API_BASE}/api/users/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token ?? ''}`,
        },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        Alert.alert('Error', data.error ?? 'Could not update profile.');
        return;
      }
      await updateUserLocal(patch);
      await refreshUser();
      Alert.alert('Saved', 'Your preferences have been updated.');
    } catch {
      Alert.alert('Error', 'Network error. Please try again.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleAvatarPick() {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission needed', 'Allow photo access to update your profile picture.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
        base64: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      if (!asset.base64) return;
      const mime = asset.mimeType || 'image/jpeg';
      const dataUrl = `data:${mime};base64,${asset.base64}`;
      const patchRes = await fetch(`${API_BASE}/api/users/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token ?? ''}`,
        },
        body: JSON.stringify({ avatarUrl: dataUrl }),
      });
      if (!patchRes.ok) {
        Alert.alert('Error', 'Could not update profile photo.');
        return;
      }
      const data = (await patchRes.json().catch(() => ({}))) as { user?: { avatarUrl?: string } };
      await updateUserLocal({ avatarUrl: data.user?.avatarUrl ?? dataUrl });
    } catch {
      Alert.alert('Error', 'Could not update profile photo.');
    }
  }

  async function handleUpgrade() {
    const cleanUsername = upgradeUsername.trim().replace(/^@+/, '');
    if (!/^[a-zA-Z0-9._-]{3,24}$/.test(cleanUsername)) {
      Alert.alert(
        'Invalid username',
        'Username must be 3-24 characters: letters, numbers, ., _, or -.',
      );
      return;
    }
    if (upgradePassword.length < 6) {
      Alert.alert('Weak password', 'Password must be at least 6 characters.');
      return;
    }
    setIsUpgrading(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/upgrade`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token ?? ''}`,
        },
        body: JSON.stringify({
          username: cleanUsername,
          password: upgradePassword,
          name: name.trim() || user?.name,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        Alert.alert('Error', data.error ?? 'Failed to save account.');
        return;
      }
      const meRes = await fetch(`${API_BASE}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token ?? ''}` },
      });
      if (meRes.ok) {
        const meData = (await meRes.json()) as { user?: Record<string, unknown> };
        if (meData.user) {
          await updateUserLocal(meData.user as Partial<NonNullable<typeof user>>);
        }
      }
      setUsername(cleanUsername);
      setUpgradeUsername('');
      setUpgradePassword('');
      Alert.alert('Account saved', 'Your account is now permanent.');
    } catch {
      Alert.alert('Error', 'Network error. Please try again.');
    } finally {
      setIsUpgrading(false);
    }
  }

  async function handleRequestPermission(kind: 'notifications' | 'camera' | 'microphone' | 'media') {
    setBusyPerm(kind);
    try {
      if (kind === 'notifications') {
        if (Platform.OS === 'android') {
          const status = await requestSystemNotificationPermission();
          if (status === 'granted') {
            setNotifPerm('granted');
          } else {
            setNotifPerm('denied');
            await openAppNotificationSettings();
          }
        } else {
          await Linking.openSettings();
        }
      } else if (kind === 'camera') {
        const res = await ImagePicker.requestCameraPermissionsAsync();
        if (!res.granted && !res.canAskAgain) {
          await Linking.openSettings();
        }
      } else if (kind === 'microphone') {
        const res = await Audio.requestPermissionsAsync();
        if (!res.granted && !res.canAskAgain) {
          await Linking.openSettings();
        }
      } else if (kind === 'media') {
        const res = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!res.granted && !res.canAskAgain) {
          await Linking.openSettings();
        }
      }
      await refreshPermissions();
    } finally {
      setBusyPerm(null);
    }
  }

  async function handleCheckUpdates() {
    setCheckingUpdate(true);
    setUpdateMsg(null);
    try {
      const result = await checkForAndroidAppUpdate();
      if (result.offline) {
        setUpdateMsg(`ChezaDM v${result.installedVersion} (#${result.installedBuildCode}) — offline check.`);
        return;
      }
      if (result.hasUpdate && result.release) {
        setUpdateMsg(`Update available: v${result.release.versionName}`);
        Alert.alert(
          'Update available',
          `ChezaDM v${result.release.versionName} is ready to install (you have v${result.installedVersion}).`,
          [
            { text: 'Later', style: 'cancel' },
            {
              text: 'Download APK',
              onPress: () => {
                void openApkDownload(result.release);
              },
            },
          ]
        );
      } else {
        setUpdateMsg(`You are on the latest version (v${result.installedVersion}).`);
      }
    } catch {
      setUpdateMsg(`ChezaDM v${appVersion} (Build ${buildCode}) — offline check.`);
    } finally {
      setCheckingUpdate(false);
    }
  }

  function confirmSignOut() {
    Alert.alert('Sign Out', 'Are you sure you want to sign out of ChezaDM?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => {
          void logout();
        },
      },
    ]);
  }

  // ── Render helpers ───────────────────────────────────────────────────────
  function renderHeader() {
    return (
      <View
        style={[
          styles.header,
          { backgroundColor: theme.card, borderBottomColor: theme.border },
        ]}
      >
        <View style={styles.headerLeft}>
          <TouchableOpacity
            onPress={() => router.back()}
            hitSlop={8}
            style={styles.headerBack}
            accessibilityLabel="Go back"
          >
            <ArrowLeft size={20} color={theme.text} />
          </TouchableOpacity>
          <View style={styles.headerTitleWrap}>
            <Text style={[styles.headerTitle, { color: theme.text }]} numberOfLines={1}>
              Settings
            </Text>
            <Text style={[styles.headerSubtitle, { color: theme.muted }]} numberOfLines={1}>
              Preferences &amp; device permissions
            </Text>
          </View>
        </View>

        <TouchableOpacity
          onPress={handleSaveAll}
          disabled={isSaving}
          activeOpacity={0.8}
          style={[
            styles.headerSavePill,
            hasUnsavedChanges
              ? { backgroundColor: accent.hex, borderColor: accent.hex }
              : { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          {isSaving ? (
            <ActivityIndicator size="small" color={hasUnsavedChanges ? '#ffffff' : theme.text} />
          ) : (
            <Check size={14} color={hasUnsavedChanges ? '#ffffff' : theme.text} />
          )}
          <Text
            style={[
              styles.headerSaveText,
              { color: hasUnsavedChanges ? '#ffffff' : theme.text },
            ]}
          >
            {isSaving ? 'Saving' : hasUnsavedChanges ? 'Save' : 'Done'}
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  function renderProfileAndTabs() {
    const displayName = name.trim() || user?.name || 'ChezaDM User';
    const avatarUrl = user?.avatarUrl;
    const cleanHandle = username.trim().replace(/^@+/, '');

    const tabs: Array<{
      id: SettingsTab;
      label: string;
      icon: (color: string) => React.ReactNode;
      badgeCount?: number;
      badgeDot?: boolean;
    }> = [
      {
        id: 'account',
        label: 'Account',
        icon: (c) => <User size={14} color={c} />,
      },
      {
        id: 'notifications',
        label: 'Alerts',
        icon: (c) => <Bell size={14} color={c} />,
        badgeDot: notifPerm !== 'granted',
      },
      {
        id: 'permissions',
        label: 'Permissions',
        icon: (c) => <ShieldCheck size={14} color={c} />,
        badgeCount: attentionCount,
      },
      {
        id: 'appearance',
        label: 'Style & App',
        icon: (c) => <Palette size={14} color={c} />,
      },
    ];

    return (
      <View
        style={[
          styles.bannerSection,
          { backgroundColor: theme.surface, borderBottomColor: theme.border },
        ]}
      >
        {/* Profile summary row */}
        <View style={styles.profileRow}>
          <TouchableOpacity onPress={handleAvatarPick} activeOpacity={0.85} style={styles.avatarWrap}>
            {avatarUrl ? (
              <Image
                source={{ uri: avatarUrl }}
                style={[styles.avatarImg, { borderColor: theme.border, backgroundColor: theme.card }]}
                contentFit="cover"
              />
            ) : (
              <View
                style={[
                  styles.avatarFallback,
                  { backgroundColor: accent.hex, borderColor: theme.border },
                ]}
              >
                <Text style={styles.avatarInitials}>{getInitials(displayName)}</Text>
              </View>
            )}
            <View style={[styles.cameraBadge, { backgroundColor: accent.hex }]}>
              <Camera size={12} color="#ffffff" />
            </View>
          </TouchableOpacity>

          <View style={styles.profileInfo}>
            <View style={styles.profileNameRow}>
              <Text style={[styles.profileName, { color: theme.text }]} numberOfLines={1}>
                {displayName}
              </Text>
              {Boolean(monetization?.isVerified || user?.isVerified) && <VerifiedBadge size="sm" />}
              {user?.isAnonymous && (
                <View style={styles.guestBadge}>
                  <Text style={styles.guestBadgeText}>Guest</Text>
                </View>
              )}
            </View>
            <Text style={[styles.profileUsername, { color: theme.muted }]} numberOfLines={1}>
              {cleanHandle ? `@${cleanHandle}` : 'Tap photo to update avatar'}
              {vibe.trim() ? ` · ${vibe.trim()}` : ''}
            </Text>
          </View>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => {
              const id = user?.id ?? '';
              if (!id) return;
              setCopiedId(true);
              setTimeout(() => setCopiedId(false), 1500);
              void Share.share({ message: id }).catch(() => {});
            }}
            style={[
              styles.userIdChip,
              { backgroundColor: theme.card, borderColor: theme.border },
            ]}
          >
            {copiedId ? (
              <Check size={12} color="#10B981" />
            ) : (
              <Copy size={12} color={accent.hex} />
            )}
            <Text style={[styles.userIdText, { color: theme.text }]}>
              {copiedId ? 'Shared' : (user?.id ?? '').slice(0, 8)}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Segmented Category Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabRowContent}
        >
          {tabs.map((tab) => {
            const selected = activeTab === tab.id;
            const iconColor = selected ? '#ffffff' : theme.muted;
            return (
              <TouchableOpacity
                key={tab.id}
                onPress={() => setActiveTab(tab.id)}
                activeOpacity={0.8}
                style={[
                  styles.tabPill,
                  selected
                    ? { backgroundColor: accent.hex, borderColor: 'transparent' }
                    : { backgroundColor: theme.card, borderColor: theme.border },
                ]}
              >
                {tab.icon(iconColor)}
                <Text
                  style={[
                    styles.tabPillText,
                    { color: selected ? '#ffffff' : theme.muted },
                  ]}
                >
                  {tab.label}
                </Text>
                {typeof tab.badgeCount === 'number' && tab.badgeCount > 0 && (
                  <View
                    style={[
                      styles.tabCountBadge,
                      {
                        backgroundColor: selected
                          ? 'rgba(255,255,255,0.25)'
                          : 'rgba(245,158,11,0.20)',
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tabCountText,
                        { color: selected ? '#ffffff' : '#F59E0B' },
                      ]}
                    >
                      {tab.badgeCount}
                    </Text>
                  </View>
                )}
                {tab.badgeDot && (
                  <View
                    style={[
                      styles.tabDotBadge,
                      { backgroundColor: selected ? '#ffffff' : '#F59E0B' },
                    ]}
                  />
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
    );
  }

  // ── Tab 1: Account ───────────────────────────────────────────────────────
  function renderAccount() {
    const surfaceCard = { backgroundColor: theme.surface, borderColor: theme.border };
    const inputBox = {
      backgroundColor: theme.card,
      borderColor: theme.border,
      color: theme.text,
    };
    const inputWrap = {
      backgroundColor: theme.card,
      borderColor: theme.border,
    };
    const incompleteProfile = !user?.isAnonymous && (!bio.trim() || !location.trim() || !phone.trim());
    const balanceKes = wallet?.balanceKes ?? 0;
    const pendingKes = wallet?.pendingKes ?? 0;

    return (
      <View style={styles.section}>
        {!user?.isAnonymous && (
          <View style={[styles.card, surfaceCard]}>
            <View style={styles.walletTopRow}>
              <View style={styles.walletTitleWrap}>
                <View style={styles.walletIconBox}>
                  <Wallet size={18} color="#10B981" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { color: theme.text }]}>ChezaDM Wallet</Text>
                  <Text style={styles.walletBalanceText}>
                    KES {balanceKes.toLocaleString()} available
                    {pendingKes > 0 ? ` · KES ${pendingKes.toLocaleString()} pending` : ''}
                  </Text>
                </View>
              </View>
              <View style={[styles.walletStatusPill, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <ShieldCheck
                  size={13}
                  color={wallet?.paystackConfigured ? '#10B981' : '#F59E0B'}
                />
                <Text
                  style={[
                    styles.walletStatusText,
                    { color: wallet?.paystackConfigured ? '#10B981' : '#F59E0B' },
                  ]}
                >
                  {wallet?.paystackConfigured ? 'Paystack live' : 'Setup'}
                </Text>
              </View>
            </View>
            <Text style={[styles.cardSubtitle, { color: theme.muted }]}>
              Receive tips, send instant wallet tips, top up via Paystack, or withdraw to M-Pesa / Kenyan Bank.
            </Text>
            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: accent.hex, flexDirection: 'row', gap: 8 }]}
              onPress={() => setWalletOpen(true)}
              activeOpacity={0.85}
            >
              <Wallet size={15} color="#ffffff" />
              <Text style={styles.primaryBtnText}>Open Wallet</Text>
            </TouchableOpacity>
          </View>
        )}
        {!user?.isAnonymous && (
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.surface,
                borderColor:
                  monetization?.isVerified || user?.isVerified
                    ? 'rgba(14,165,233,0.40)'
                    : theme.border,
              },
            ]}
          >
            <View style={styles.walletTopRow}>
              <View style={styles.walletTitleWrap}>
                <View
                  style={[
                    styles.walletIconBox,
                    { backgroundColor: 'rgba(14,165,233,0.14)' },
                  ]}
                >
                  {monetization?.isVerified || user?.isVerified ? (
                    <VerifiedBadge size="md" />
                  ) : (
                    <Crown size={18} color="#F59E0B" />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { color: theme.text }]}>
                    ChezaDM Verified Pass
                  </Text>
                  <Text style={[styles.cardSubtitle, { color: theme.muted }]}>
                    {monetization?.isVerified || user?.isVerified
                      ? 'Active · All 8 video themes & 7-day boosts free'
                      : `KES ${MONETIZATION_PRICING.VERIFIED_BADGE_KES} for ${MONETIZATION_PRICING.VERIFIED_BADGE_DAYS} days · Themes & boosts free`}
                  </Text>
                </View>
              </View>
            </View>
            {monetization?.platformRevenue ? (
              <Text style={styles.walletBalanceText}>
                ChezaDM Profit Account: KES {monetization.platformRevenue.totalKes.toLocaleString()} ({monetization.platformRevenue.totalCount} sales)
              </Text>
            ) : null}
            <TouchableOpacity
              style={[
                styles.primaryBtn,
                { backgroundColor: '#0EA5E9', flexDirection: 'row', gap: 8 },
              ]}
              onPress={() => setShowMonetizationModal(true)}
              activeOpacity={0.85}
            >
              <Crown size={15} color="#ffffff" />
              <Text style={styles.primaryBtnText}>
                {monetization?.isVerified || user?.isVerified
                  ? 'Manage Verified Pass'
                  : `Get Verified · KES ${MONETIZATION_PRICING.VERIFIED_BADGE_KES}`}
              </Text>
            </TouchableOpacity>
          </View>
        )}
        {user?.isAnonymous && (
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.surface,
                borderColor: withOpacity(accent.hex, 0.35),
              },
            ]}
          >
            <View style={styles.cardHeaderRow}>
              <ShieldCheck size={16} color={accent.hex} style={{ marginTop: 2 }} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { color: theme.text }]}>
                  Save Account Permanently
                </Text>
                <Text style={[styles.cardSubtitle, { color: theme.muted }]}>
                  Add a username and password so you keep your rooms and profile across devices and installs.
                </Text>
              </View>
            </View>

            <View style={[styles.inputRow, inputWrap]}>
              <AtSign size={14} color={theme.muted} />
              <TextInput
                style={[styles.textInputWithIcon, { color: theme.text }]}
                placeholder="Choose username"
                placeholderTextColor={theme.muted}
                autoCapitalize="none"
                value={upgradeUsername}
                onChangeText={setUpgradeUsername}
              />
            </View>

            <View style={[styles.inputRow, inputWrap]}>
              <TextInput
                style={[styles.textInputWithIcon, { color: theme.text }]}
                placeholder="Password (6+ chars)"
                placeholderTextColor={theme.muted}
                secureTextEntry={!showUpgradePassword}
                value={upgradePassword}
                onChangeText={setUpgradePassword}
              />
              <TouchableOpacity
                onPress={() => setShowUpgradePassword((v) => !v)}
                hitSlop={8}
                style={styles.eyeBtn}
              >
                {showUpgradePassword ? (
                  <EyeOff size={15} color={theme.muted} />
                ) : (
                  <Eye size={15} color={theme.muted} />
                )}
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: accent.hex, opacity: isUpgrading ? 0.6 : 1 }]}
              onPress={handleUpgrade}
              disabled={isUpgrading}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryBtnText}>
                {isUpgrading ? 'Saving Account...' : 'Save Username & Password'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Identity & Contact */}
        <View style={[styles.card, surfaceCard]}>
          <SectionHeading
            title="Identity & Contact"
            color={theme.muted}
            rightText={incompleteProfile ? 'Finish setting up your profile' : undefined}
            rightColor={accent.hex}
          />

          <Text style={[styles.fieldLabel, { color: theme.muted }]}>Display nickname</Text>
          <TextInput
            style={[styles.textInput, inputBox]}
            value={name}
            onChangeText={setName}
            placeholder="Nickname"
            placeholderTextColor={theme.muted}
          />

          {!user?.isAnonymous && (
            <>
              <Text style={[styles.fieldLabel, { color: theme.muted }]}>Username</Text>
              <View style={[styles.inputRow, inputWrap]}>
                <AtSign size={14} color={theme.muted} />
                <TextInput
                  style={[styles.textInputWithIcon, { color: theme.text }]}
                  value={username}
                  onChangeText={setUsername}
                  placeholder="username"
                  placeholderTextColor={theme.muted}
                  autoCapitalize="none"
                />
              </View>
            </>
          )}

          <Text style={[styles.fieldLabel, { color: theme.muted }]}>
            Email <Text style={{ opacity: 0.75 }}>(used for OTP password reset)</Text>
          </Text>
          <View style={[styles.inputRow, inputWrap]}>
            <Mail size={14} color={theme.muted} />
            <TextInput
              style={[styles.textInputWithIcon, { color: theme.text }]}
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={theme.muted}
              keyboardType="email-address"
              autoCapitalize="none"
            />
          </View>

          <Text style={[styles.fieldLabel, { color: theme.muted }]}>Phone</Text>
          <View style={[styles.inputRow, inputWrap]}>
            <Phone size={14} color={theme.muted} />
            <TextInput
              style={[styles.textInputWithIcon, { color: theme.text }]}
              value={phone}
              onChangeText={setPhone}
              placeholder="+254 7..."
              placeholderTextColor={theme.muted}
              keyboardType="phone-pad"
            />
          </View>

          <Text style={[styles.fieldLabel, { color: theme.muted }]}>Location</Text>
          <View style={[styles.inputRow, inputWrap]}>
            <MapPin size={14} color={theme.muted} />
            <TextInput
              style={[styles.textInputWithIcon, { color: theme.text }]}
              value={location}
              onChangeText={setLocation}
              placeholder="Nairobi, KE"
              placeholderTextColor={theme.muted}
            />
          </View>

          <Text style={[styles.fieldLabel, { color: theme.muted }]}>Bio</Text>
          <TextInput
            style={[styles.textInput, styles.multilineInput, inputBox]}
            value={bio}
            onChangeText={setBio}
            placeholder="Tell people a bit about yourself"
            placeholderTextColor={theme.muted}
            multiline
            maxLength={200}
            numberOfLines={3}
          />
        </View>

        {/* Status & Vibe */}
        <View style={[styles.card, surfaceCard]}>
          <View style={styles.inlineIconHeader}>
            <Sparkles size={14} color={accent.hex} />
            <Text style={[styles.sectionLabel, { color: theme.muted, marginBottom: 0 }]}>
              Status &amp; Vibe
            </Text>
          </View>
          <TextInput
            style={[styles.textInput, inputBox]}
            value={vibe}
            onChangeText={setVibe}
            maxLength={40}
            placeholder="What are you up to right now?"
            placeholderTextColor={theme.muted}
          />
          <View style={styles.presetWrap}>
            {VIBE_PRESETS.map((preset) => {
              const selected = vibe.trim() === preset;
              return (
                <TouchableOpacity
                  key={preset}
                  activeOpacity={0.8}
                  onPress={() => setVibe(preset)}
                  style={[
                    styles.presetChip,
                    selected
                      ? {
                          backgroundColor: withOpacity(accent.hex, 0.14),
                          borderColor: accent.hex,
                        }
                      : {
                          backgroundColor: theme.card,
                          borderColor: theme.border,
                        },
                  ]}
                >
                  <Text
                    style={[
                      styles.presetChipText,
                      { color: selected ? accent.hex : theme.muted },
                    ]}
                  >
                    {preset}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Message Expiry & Timers */}
        <View style={[styles.card, surfaceCard]}>
          <View style={styles.cardHeaderRow}>
            <View style={[styles.iconTile, { backgroundColor: 'rgba(245,158,11,0.15)' }]}>
              <Clock size={16} color="#F59E0B" />
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.badgeTitleRow}>
                <Text style={[styles.cardTitle, { color: theme.text }]}>
                  Message Expiry &amp; Timers
                </Text>
                <View style={styles.amberBadge}>
                  <Text style={styles.amberBadgeText}>48h Auto-Expiry</Text>
                </View>
              </View>
              <Text style={[styles.cardSubtitle, { color: theme.muted, marginTop: 3 }]}>
                Direct chat messages automatically expire after 48 hours to keep private conversations ephemeral.
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.innerRowCard,
              { backgroundColor: theme.card, borderColor: theme.border },
            ]}
          >
            <View style={{ flex: 1 }}>
              <View style={styles.badgeTitleRow}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>
                  Bubble countdown timer
                </Text>
                <View
                  style={[
                    styles.timerPill,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <Clock size={10} color={theme.muted} />
                  <Text style={[styles.timerPillText, { color: theme.muted }]}>37m</Text>
                </View>
              </View>
              <Text style={[styles.rowSub, { color: theme.muted }]}>
                Show the remaining expiry countdown on individual message bubbles.
              </Text>
            </View>
            <Switch
              value={showBubbleExpiryTimer}
              onValueChange={(v) =>
                togglePref(PREF_KEY_BUBBLE_EXPIRY, v, setShowBubbleExpiryTimer)
              }
              thumbColor="#ffffff"
              trackColor={{ false: theme.border, true: accent.hex }}
            />
          </View>
        </View>

        {!user?.isAnonymous && <SecurityAndE2eeSection />}

        {/* Save Changes + Sign Out */}
        <View style={{ gap: 10, paddingTop: 2 }}>
          <TouchableOpacity
            style={[
              styles.saveFullBtn,
              {
                backgroundColor: accent.hex,
                opacity: isSaving ? 0.6 : 1,
              },
            ]}
            onPress={handleSaveAll}
            disabled={isSaving}
            activeOpacity={0.85}
          >
            <Check size={16} color="#ffffff" />
            <Text style={styles.saveFullBtnText}>
              {isSaving ? 'Saving...' : 'Save Changes'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.signOutBtn}
            onPress={confirmSignOut}
            activeOpacity={0.8}
          >
            <LogOut size={16} color="#F43F5E" />
            <Text style={styles.signOutText}>Sign Out</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // ── Tab 2: Alerts ────────────────────────────────────────────────────────
  function renderAlerts() {
    const badge = PERM_BADGE_MAP[notifPerm];
    const bannerStyle =
      notifPerm === 'granted'
        ? { backgroundColor: 'rgba(16,185,129,0.10)', borderColor: 'rgba(16,185,129,0.26)' }
        : notifPerm === 'denied'
          ? { backgroundColor: 'rgba(244,63,94,0.10)', borderColor: 'rgba(244,63,94,0.26)' }
          : { backgroundColor: theme.surface, borderColor: theme.border };

    return (
      <View style={styles.section}>
        {/* System Permission Banner */}
        <View style={[styles.card, bannerStyle]}>
          <View style={styles.permCardTop}>
            <View
              style={[
                styles.iconTile,
                {
                  backgroundColor:
                    notifPerm === 'granted'
                      ? 'rgba(16,185,129,0.20)'
                      : notifPerm === 'denied'
                        ? 'rgba(244,63,94,0.20)'
                        : withOpacity(accent.hex, 0.14),
                },
              ]}
            >
              <Bell
                size={16}
                color={
                  notifPerm === 'granted'
                    ? '#10B981'
                    : notifPerm === 'denied'
                      ? '#F43F5E'
                      : accent.hex
                }
              />
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.badgeTitleRow}>
                <Text style={[styles.cardTitle, { color: theme.text }]}>
                  System Notifications
                </Text>
                <View
                  style={[
                    styles.statusPill,
                    { backgroundColor: badge.bg, borderColor: badge.border },
                  ]}
                >
                  <Text style={[styles.statusPillText, { color: badge.text }]}>
                    {badge.label}
                  </Text>
                </View>
              </View>
              <Text style={[styles.cardSubtitle, { color: theme.muted, marginTop: 4 }]}>
                {notifPerm === 'granted'
                  ? 'ChezaDM can show native alerts for messages, calls, and @mentions.'
                  : 'Grant ChezaDM notification permission so Android delivers message and call alerts.'}
              </Text>
            </View>
            {notifPerm !== 'granted' && (
              <TouchableOpacity
                onPress={() => void handleRequestPermission('notifications')}
                disabled={busyPerm === 'notifications'}
                activeOpacity={0.85}
                style={[styles.smallAccentBtn, { backgroundColor: accent.hex }]}
              >
                <Text style={styles.smallAccentBtnText}>
                  {notifPerm === 'denied' ? 'Settings' : 'Allow'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Alert Controls */}
        <View
          style={[
            styles.groupedCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={styles.alertRow}>
            <View
              style={[
                styles.iconTile,
                { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border },
              ]}
            >
              <Volume2 size={16} color={theme.text} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Sound Alerts</Text>
              <Text style={[styles.rowSub, { color: theme.muted }]}>
                Play chimes for incoming messages and calls
              </Text>
            </View>
            <Switch
              value={soundEnabled}
              onValueChange={(v) => togglePref(PREF_KEY_SOUND, v, setSoundEnabled)}
              thumbColor="#ffffff"
              trackColor={{ false: theme.border, true: accent.hex }}
            />
          </View>

          <View style={[styles.divider, { backgroundColor: theme.border }]} />

          <View style={styles.alertRow}>
            <View
              style={[
                styles.iconTile,
                { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border },
              ]}
            >
              <Moon size={16} color="#F59E0B" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Quiet Hours</Text>
              <Text style={[styles.rowSub, { color: theme.muted }]}>
                Mute ringtones, chimes, and popup banners temporarily
              </Text>
            </View>
            <Switch
              value={quietHours}
              onValueChange={(v) => togglePref(PREF_KEY_QUIET, v, setQuietHours)}
              thumbColor="#ffffff"
              trackColor={{ false: theme.border, true: accent.hex }}
            />
          </View>

          <View style={[styles.divider, { backgroundColor: theme.border }]} />

          <View style={styles.alertRow}>
            <View
              style={[
                styles.iconTile,
                { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border },
              ]}
            >
              <Smartphone size={16} color={accent.hex} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>
                Background System Alerts
              </Text>
              <Text style={[styles.rowSub, { color: theme.muted }]}>
                Show Android alerts while app is minimized
              </Text>
            </View>
            <Switch
              value={bgAlertsEnabled}
              onValueChange={(v) => togglePref(PREF_KEY_BG_ALERTS, v, setBgAlertsEnabled)}
              thumbColor="#ffffff"
              trackColor={{ false: theme.border, true: accent.hex }}
            />
          </View>
          <View style={[styles.divider, { backgroundColor: theme.border }]} />

          <View style={styles.alertRow}>
            <View
              style={[
                styles.iconTile,
                { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border },
              ]}
            >
              <Zap size={16} color="#10B981" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>
                Wake Screen on Alerts
              </Text>
              <Text style={[styles.rowSub, { color: theme.muted }]}>
                Turn screen on for incoming messages, calls &amp; notifications
              </Text>
            </View>
            <Switch
              value={wakeScreenEnabled}
              onValueChange={(v) => togglePref(PREF_KEY_WAKE_SCREEN, v, setWakeScreenEnabled)}
              thumbColor="#ffffff"
              trackColor={{ false: theme.border, true: accent.hex }}
            />
          </View>
        </View>

        <View style={styles.actionBtnRow}>
          <TouchableOpacity
            style={[
              styles.secondaryCardBtn,
              { flex: 1, backgroundColor: theme.card, borderColor: theme.border },
            ]}
            onPress={async () => {
              const enabled = await areSystemNotificationsEnabled();
              if (!enabled) {
                Alert.alert(
                  'Notifications disabled',
                  'Enable Allow notifications for ChezaDM in Android Notification Settings.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Open Settings', onPress: () => void openAppNotificationSettings() },
                  ]
                );
                return;
              }
              const sent = await dispatchSystemNotification({
                title: 'ChezaDM Alerts Active',
                body: 'Incoming messages, calls, and screen-wake alerts are working!',
                channel: 'messages',
                wakeScreen: true,
                ignoreBgPref: true,
              });
              if (!sent) {
                Alert.alert('Test alert', 'ChezaDM system alerts are enabled and ready.');
              }
            }}
            activeOpacity={0.8}
          >
            <Bell size={15} color={theme.text} />
            <Text style={[styles.secondaryCardBtnText, { color: theme.text }]}>
              Test Notification
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.secondaryCardBtn,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
            onPress={() => void openAppNotificationSettings()}
            activeOpacity={0.8}
          >
            <Smartphone size={15} color={theme.text} />
            <Text style={[styles.secondaryCardBtnText, { color: theme.text }]}>
              Android Settings
            </Text>
          </TouchableOpacity>
        </View>

        {Platform.OS === 'android' && (
          <TouchableOpacity
            style={[
              styles.secondaryCardBtn,
              {
                marginTop: 10,
                backgroundColor: batteryExempt ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)',
                borderColor: batteryExempt ? 'rgba(16,185,129,0.35)' : 'rgba(245,158,11,0.35)',
              },
            ]}
            onPress={async () => {
              await requestIgnoreBatteryOptimizations();
              const exempt = await isIgnoringBatteryOptimizations();
              setBatteryExempt(exempt);
            }}
            activeOpacity={0.8}
          >
            <Bell size={15} color={batteryExempt ? '#10B981' : '#F59E0B'} />
            <Text
              style={[
                styles.secondaryCardBtnText,
                { color: batteryExempt ? '#10B981' : '#F59E0B' },
              ]}
            >
              {batteryExempt
                ? 'Background alerts allowed (Unrestricted)'
                : 'Keep alerts alive — Allow Unrestricted Battery'}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  // ── Tab 3: Permissions ───────────────────────────────────────────────────
  function renderPermissions() {
    const cards: Array<{
      key: 'notifications' | 'camera' | 'microphone' | 'media';
      title: string;
      desc: string;
      state: PermState;
      iconColor: string;
      icon: React.ReactNode;
    }> = [
      {
        key: 'notifications',
        title: 'Notifications',
        desc: 'Required for background message, mention, and incoming call alerts.',
        state: notifPerm,
        iconColor: accent.hex,
        icon: <Bell size={16} color={accent.hex} />,
      },
      {
        key: 'camera',
        title: 'Camera',
        desc: 'Used for video calls and taking photos directly in chats.',
        state: cameraPerm,
        iconColor: '#10B981',
        icon: <Camera size={16} color="#10B981" />,
      },
      {
        key: 'microphone',
        title: 'Microphone',
        desc: 'Used for voice notes, audio calls, and video calls.',
        state: micPerm,
        iconColor: '#F43F5E',
        icon: <Mic size={16} color="#F43F5E" />,
      },
      {
        key: 'media',
        title: 'Photos & Media',
        desc: 'Used to pick avatars, Moments, and shared photos or videos.',
        state: mediaPerm,
        iconColor: '#F59E0B',
        icon: <HardDrive size={16} color="#F59E0B" />,
      },
    ];

    return (
      <View style={styles.section}>
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={styles.permCardTop}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>
                Device &amp; App Permissions
              </Text>
              <Text style={[styles.cardSubtitle, { color: theme.muted, marginTop: 3 }]}>
                Check or grant permissions ahead of time for calls, voice notes, photos, and alerts.
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => void refreshPermissions()}
              activeOpacity={0.8}
              style={[
                styles.refreshIconBtn,
                { backgroundColor: theme.card, borderColor: theme.border },
              ]}
              accessibilityLabel="Refresh permissions"
            >
              <RefreshCw size={14} color={theme.muted} />
            </TouchableOpacity>
          </View>
        </View>

        {cards.map((item) => {
          const badge = PERM_BADGE_MAP[item.state];
          return (
            <View
              key={item.key}
              style={[
                styles.card,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <View style={styles.permCardTop}>
                <View
                  style={[
                    styles.iconTile,
                    { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border },
                  ]}
                >
                  {item.icon}
                </View>
                <View style={{ flex: 1 }}>
                  <View style={styles.badgeTitleRow}>
                    <Text style={[styles.cardTitle, { color: theme.text }]}>{item.title}</Text>
                    <View
                      style={[
                        styles.statusPill,
                        { backgroundColor: badge.bg, borderColor: badge.border },
                      ]}
                    >
                      <Text style={[styles.statusPillText, { color: badge.text }]}>
                        {badge.label}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.cardSubtitle, { color: theme.muted, marginTop: 4 }]}>
                    {item.desc}
                  </Text>
                </View>

                {item.state !== 'granted' && (
                  <TouchableOpacity
                    onPress={() => void handleRequestPermission(item.key)}
                    disabled={busyPerm === item.key}
                    activeOpacity={0.85}
                    style={[styles.smallAccentBtn, { backgroundColor: accent.hex }]}
                  >
                    <Text style={styles.smallAccentBtnText}>
                      {busyPerm === item.key
                        ? '...'
                        : item.state === 'denied'
                          ? 'Settings'
                          : 'Allow'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        })}

        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={styles.cardHeaderRow}>
            <FolderOpen size={16} color={theme.muted} style={{ marginTop: 2 }} />
            <Text style={[styles.cardSubtitle, { color: theme.muted, flex: 1 }]}>
              <Text style={{ fontWeight: '700', color: theme.text }}>Files &amp; Storage: </Text>
              Android 13+ grants access only to the specific files or photos you pick when uploading.
            </Text>
          </View>
        </View>
      </View>
    );
  }

  // ── Tab 4: Style & App ───────────────────────────────────────────────────
  function renderStyle() {
    const outerPad = 16;
    const cardInnerPad = 14;
    const tileGap = 10;
    const innerWidth = screenWidth - outerPad * 2 - cardInnerPad * 2 - 2;
    const themeTileWidth = Math.floor((innerWidth - tileGap * 2) / 3);
    const accentTileWidth = Math.floor((innerWidth - tileGap * 3) / 4);
    const backdropSwatchWidth = Math.floor((innerWidth - tileGap * 2) / 3);

    const isKenya = theme.id === 'kenya';
    const isMatrix = theme.id === 'matrix';
    const activeBubbleDef =
      findBubbleStyleById(user?.bubbleStyle) ?? findBubbleStyleById(DEFAULT_BUBBLE_STYLE_ID)!;
    const isAnimatedBubble = activeBubbleDef.animationKind !== 'glass';
    const incomingText = isKenya ? '#FFFFFF' : theme.text;
    const outgoingText = isAnimatedBubble
      ? activeBubbleDef.textColor
      : isMatrix
        ? '#6EE7B7'
        : '#FFFFFF';

    return (
      <View style={styles.section}>
        {/* Live chat preview using active Theme + Accent + Backdrop + Bubble Style */}
        <View
          style={[
            styles.previewCard,
            { backgroundColor: theme.bg, borderColor: theme.border },
          ]}
        >
          {activeBgMedia ? (
            <ChatBackdropView wallpaper={chatBg} opacity={0.72} />
          ) : (
            backdrop.id !== 'clean' && <ChatBackdropView backdrop={backdrop} opacity={0.62} />
          )}
          <View style={styles.previewContent}>
            <View style={styles.previewBubblesRow}>
              <ChatBubbleSurface
                isOwn={false}
                accentHex={accent.hex}
                theme={theme}
                hasMediaBackdrop={Boolean(activeBgMedia || backdrop.id !== 'clean')}
                style={styles.previewBubbleLeft}
              >
                <Text style={{ color: incomingText, fontSize: 13 }}>Hey! 👋</Text>
              </ChatBubbleSurface>
              <ChatBubbleSurface
                isOwn
                bubbleStyleId={activeBubbleDef.id}
                accentHex={accent.hex}
                theme={theme}
                hasMediaBackdrop={Boolean(activeBgMedia || backdrop.id !== 'clean')}
                style={styles.previewBubbleRight}
              >
                <Text style={{ color: outgoingText, fontSize: 13, fontWeight: '500' }}>
                  Looks great! 🔥
                </Text>
              </ChatBubbleSurface>
            </View>
            <View style={[styles.previewCaptionPill, { backgroundColor: withOpacity(theme.card, 0.85), borderColor: theme.border }]}>
              <Text style={{ color: theme.muted, fontSize: 11, fontWeight: '600' }}>
                {accent.label} · {theme.label} ·{' '}
                {activeVideoThemeUri
                  ? 'Video Theme'
                  : activeImageThemeUri
                    ? 'Photo Theme'
                    : backdrop.label}{' '}
                · {activeBubbleDef.title}
              </Text>
            </View>
          </View>
        </View>

        {/* Grouped Appearance card (Theme + Accent + Backdrop — matches web <section>) */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.surface,
              borderColor: theme.border,
              padding: cardInnerPad,
              gap: 18,
            },
          ]}
        >
          {/* THEME (3-column grid with Lucide ThemeGlyph, matching web) */}
          <View>
            <Text style={[styles.sectionLabel, { color: theme.muted }]}>Theme</Text>
            <View style={[styles.gridWrap, { gap: tileGap }]}>
              {THEME_OPTIONS.map((opt) => {
                const isSelected = theme.id === opt.id;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    activeOpacity={0.82}
                    onPress={() => setTheme(opt.id as AppTheme)}
                    style={[
                      styles.themeTile,
                      {
                        width: themeTileWidth,
                        backgroundColor: isSelected
                          ? withOpacity(accent.hex, 0.14)
                          : theme.card,
                        borderWidth: isSelected ? 2 : 1,
                        borderColor: isSelected ? accent.hex : theme.border,
                      },
                    ]}
                  >
                    {/* Subtle palette strip at top */}
                    <View style={styles.themeStrip}>
                      {opt.stripColors.map((c, idx) => (
                        <View key={idx} style={{ flex: 1, backgroundColor: c }} />
                      ))}
                    </View>

                    {isSelected && (
                      <View style={[styles.checkDotTopRight, { backgroundColor: accent.hex }]}>
                        <Check size={9} color="#ffffff" strokeWidth={3} />
                      </View>
                    )}

                    <View style={styles.themeTileBody}>
                      <ThemeGlyph
                        type={opt.id}
                        size={18}
                        color={isSelected ? accent.hex : theme.text}
                      />
                      <Text
                        style={[
                          styles.themeTileLabel,
                          { color: isSelected ? accent.hex : theme.text },
                        ]}
                        numberOfLines={1}
                      >
                        {opt.label}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* ACCENT COLOR (4-column grid, matching web) */}
          <View>
            <Text style={[styles.sectionLabel, { color: theme.muted }]}>Accent Color</Text>
            <View style={[styles.gridWrap, { gap: tileGap }]}>
              {ACCENT_OPTIONS.map((opt) => {
                const isSelected = accent.id === opt.id;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    activeOpacity={0.85}
                    onPress={() => setAccent(opt.id)}
                    style={[
                      styles.accentTile,
                      {
                        width: accentTileWidth,
                        backgroundColor: isSelected
                          ? withOpacity(opt.hex, 0.12)
                          : theme.card,
                        borderWidth: isSelected ? 2 : 1,
                        borderColor: isSelected ? opt.hex : theme.border,
                      },
                    ]}
                  >
                    <View style={[styles.accentCircle, { backgroundColor: opt.hex }]}>
                      {isSelected && <Check size={12} color="#ffffff" strokeWidth={3} />}
                    </View>
                    <Text
                      style={[
                        styles.accentLabel,
                        { color: isSelected ? opt.hex : theme.text },
                      ]}
                      numberOfLines={1}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* CHAT BACKDROP (3-column grid using shared SVG ChatBackdropView) */}
          <View>
            <Text style={[styles.sectionLabel, { color: theme.muted }]}>Chat Backdrop</Text>
            <View style={[styles.gridWrap, { gap: tileGap }]}>
              {BACKDROP_OPTIONS.map((opt) => {
                const isSelected = !activeBgMedia && backdrop.id === opt.id;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    activeOpacity={0.82}
                    onPress={() => {
                      if (activeBgMedia) {
                        setVideoChatBg('');
                      }
                      setBackdrop(opt.url || opt.id);
                      void persistChatBgToServer(opt.url);
                    }}
                    style={[
                      styles.backdropTile,
                      {
                        width: backdropSwatchWidth,
                        borderWidth: isSelected ? 2 : 1,
                        borderColor: isSelected ? accent.hex : theme.border,
                      },
                    ]}
                  >
                    <ChatBackdropView backdrop={opt} />
                    {isSelected && (
                      <View style={[styles.checkDotBackdrop, { backgroundColor: accent.hex }]}>
                        <Check size={10} color="#ffffff" strokeWidth={3} />
                      </View>
                    )}
                    <View style={styles.backdropLabelBar}>
                      <Text style={styles.backdropLabelText} numberOfLines={1}>
                        {opt.label}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Custom Photo / Video Chat Theme (matches web Settings) */}
            <View
              style={[
                styles.videoThemeCard,
                { backgroundColor: theme.card, borderColor: theme.border },
              ]}
            >
              <View style={styles.videoThemeLeft}>
                {activeVideoThemeUri ? (
                  <View style={[styles.videoThumbBox, { borderColor: theme.border }]}>
                    <Video
                      source={{ uri: activeVideoThemeUri }}
                      style={StyleSheet.absoluteFill}
                      resizeMode={ResizeMode.COVER}
                      shouldPlay
                      isLooping
                      isMuted
                    />
                  </View>
                ) : activeImageThemeUri ? (
                  <View style={[styles.videoThumbBox, { borderColor: theme.border }]}>
                    <Image
                      source={{ uri: activeImageThemeUri }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                    />
                  </View>
                ) : (
                  <View style={[styles.videoIconBox, { backgroundColor: accent.hex }]}>
                    <Film size={18} color="#ffffff" />
                  </View>
                )}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.rowTitle, { color: theme.text }]} numberOfLines={1}>
                    {activeVideoThemeUri
                      ? 'Video Chat Theme Active'
                      : activeImageThemeUri
                        ? 'Custom Photo Theme Active'
                        : 'Video & Media Themes'}
                  </Text>
                  <Text style={[styles.rowSub, { color: theme.muted }]} numberOfLines={1}>
                    {activeVideoThemeUri
                      ? 'Looping as your default across chats'
                      : activeImageThemeUri
                        ? 'Custom wallpaper in your chats'
                        : '8 curated looping video themes (1 free) or custom upload'}
                  </Text>
                </View>
              </View>

              <View style={styles.videoThemeActions}>
                <TouchableOpacity
                  onPress={() => setShowVideoThemeModal(true)}
                  activeOpacity={0.85}
                  style={[styles.videoUploadBtn, { backgroundColor: accent.hex }]}
                >
                  <Film size={13} color="#ffffff" />
                  <Text style={styles.videoUploadBtnText}>
                    {activeBgMedia ? 'Change Theme' : 'Choose Video Theme'}
                  </Text>
                </TouchableOpacity>
                {activeBgMedia && (
                  <TouchableOpacity
                    onPress={() => {
                      setVideoChatBg('');
                      setBackdrop('clean');
                      void persistChatBgToServer('');
                    }}
                    activeOpacity={0.8}
                    style={[
                      styles.videoRemoveBtn,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <Trash2 size={13} color="#F43F5E" />
                    <Text style={styles.videoRemoveBtnText}>Remove</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Animated & Translucent Chat Bubbles Store Card */}
            <View
              style={[
                styles.videoThemeCard,
                { backgroundColor: theme.card, borderColor: theme.border },
              ]}
            >
              <View style={styles.videoThemeLeft}>
                <View
                  style={[
                    styles.videoIconBox,
                    {
                      backgroundColor: isAnimatedBubble
                        ? activeBubbleDef.bgRgba
                        : accent.hex,
                      borderWidth: 1,
                      borderColor: isAnimatedBubble
                        ? activeBubbleDef.borderRgba
                        : 'rgba(255,255,255,0.2)',
                    },
                  ]}
                >
                  <Sparkles size={18} color="#ffffff" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.rowTitle, { color: theme.text }]} numberOfLines={1}>
                    Animated Chat Bubbles · {activeBubbleDef.title}
                  </Text>
                  <Text style={[styles.rowSub, { color: theme.muted }]} numberOfLines={1}>
                    {isAnimatedBubble
                      ? 'Animated glass effect active across chats'
                      : 'Translucent glass default · Unlock 5 animated styles'}
                  </Text>
                </View>
              </View>

              <View style={styles.videoThemeActions}>
                <TouchableOpacity
                  onPress={() => setShowBubbleStyleModal(true)}
                  activeOpacity={0.85}
                  style={[styles.videoUploadBtn, { backgroundColor: accent.hex }]}
                >
                  <Sparkles size={13} color="#ffffff" />
                  <Text style={styles.videoUploadBtnText}>
                    Customize Bubbles
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>

        {/* App Updates card (matches web App Updates section) */}
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={styles.permCardTop}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sectionLabel, { color: theme.muted, marginBottom: 4 }]}>
                App Updates
              </Text>
              <Text style={[styles.cardSubtitle, { color: theme.muted }]}>
                Check if a newer Android APK release is live and download updates.
              </Text>
            </View>
            <Text style={[styles.versionMono, { color: theme.muted }]}>
              v{appVersion} · #{buildCode}
            </Text>
          </View>

          {updateMsg && (
            <Text style={{ color: accent.hex, fontSize: 12, fontWeight: '600' }}>
              {updateMsg}
            </Text>
          )}

          <TouchableOpacity
            style={[
              styles.secondaryCardBtn,
              { backgroundColor: theme.card, borderColor: theme.border },
            ]}
            onPress={() => void handleCheckUpdates()}
            disabled={checkingUpdate}
            activeOpacity={0.8}
          >
            {checkingUpdate ? (
              <ActivityIndicator size="small" color={accent.hex} />
            ) : (
              <RefreshCw size={15} color={accent.hex} />
            )}
            <Text style={[styles.secondaryCardBtnText, { color: theme.text }]}>
              {checkingUpdate ? 'Checking...' : 'Check for Updates'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // ── Compose ──────────────────────────────────────────────────────────────
  function renderTabContent() {
    switch (activeTab) {
      case 'account':
        return renderAccount();
      case 'notifications':
        return renderAlerts();
      case 'permissions':
        return renderPermissions();
      case 'appearance':
        return renderStyle();
      default:
        return null;
    }
  }

  if (!user) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]}>
        <View style={styles.emptyState}>
          <User size={40} color={theme.muted} />
          <Text style={[styles.emptyText, { color: theme.muted }]}>Not logged in</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={['top', 'left', 'right']}>
      {renderHeader()}
      {renderProfileAndTabs()}
      <ScrollView
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {renderTabContent()}
      </ScrollView>

      <VideoThemePickerModal
        visible={showVideoThemeModal}
        onClose={() => setShowVideoThemeModal(false)}
        onSelect={async (themeValue) => {
          setVideoChatBg(themeValue);
          await persistChatBgToServer(themeValue);
        }}
        authToken={token}
        title="Default Video Theme"
        subtitle="Loops or displays across your chats unless overridden per chat."
        allowScopeChoice={false}
        defaultScope="all"
        activeWallpaper={chatBg}
      />

      <BubbleStyleModal
        visible={showBubbleStyleModal}
        onClose={() => setShowBubbleStyleModal(false)}
        activeBackdrop={chatBg}
      />

      <WalletModal visible={walletOpen} onClose={() => setWalletOpen(false)} />
      <MonetizationModal
        visible={showMonetizationModal}
        onClose={() => setShowMonetizationModal(false)}
      />
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Static layout styles
// ---------------------------------------------------------------------------
const styles = StyleSheet.create({
  container: {
    flex: 1,
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    gap: 10,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  headerBack: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -4,
  },
  headerTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    fontSize: 11,
    marginTop: 1,
  },
  headerSavePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 13,
    borderRadius: 12,
    borderWidth: 1,
  },
  headerSaveText: {
    fontSize: 12,
    fontWeight: '700',
  },

  // Profile Banner + Segmented Category Tabs
  bannerSection: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    gap: 12,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarWrap: {
    position: 'relative',
  },
  avatarImg: {
    width: 56,
    height: 56,
    borderRadius: 16,
    borderWidth: 1,
  },
  avatarFallback: {
    width: 56,
    height: 56,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '700',
  },
  cameraBadge: {
    position: 'absolute',
    bottom: -3,
    right: -3,
    width: 24,
    height: 24,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileInfo: {
    flex: 1,
    minWidth: 0,
  },
  profileNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  profileName: {
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
  profileUsername: {
    fontSize: 12,
    marginTop: 2,
  },
  guestBadge: {
    backgroundColor: 'rgba(245,158,11,0.15)',
    borderRadius: 99,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.28)',
  },
  guestBadgeText: {
    color: '#F59E0B',
    fontSize: 10,
    fontWeight: '700',
  },
  userIdChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
  },
  userIdText: {
    fontSize: 11,
    fontFamily: 'monospace',
    fontWeight: '600',
  },

  tabRowContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: 2,
  },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 13,
    borderRadius: 12,
    borderWidth: 1,
  },
  tabPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  tabCountBadge: {
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabCountText: {
    fontSize: 10,
    fontWeight: '700',
  },
  tabDotBadge: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },

  // Body & Sections
  body: {
    flex: 1,
    minHeight: 0,
  },
  bodyContent: {
    paddingBottom: 44,
  },
  section: {
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 14,
  },
  card: {
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    gap: 10,
  },
  groupedCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  sectionHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 2,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  sectionRightHint: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 8,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  inlineIconHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  cardSubtitle: {
    fontSize: 11,
    lineHeight: 16,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
    marginBottom: -4,
  },

  // Inputs
  textInput: {
    borderRadius: 12,
    borderWidth: 1,
    fontSize: 13,
    fontWeight: '500',
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  multilineInput: {
    minHeight: 68,
    textAlignVertical: 'top',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    gap: 8,
  },
  textInputWithIcon: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    paddingVertical: 10,
  },
  eyeBtn: {
    paddingLeft: 8,
  },

  // Vibe presets
  presetWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 2,
  },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 11,
    borderWidth: 1,
  },
  presetChipText: {
    fontSize: 11,
    fontWeight: '600',
  },

  // Expiry & Alerts rows
  iconTile: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  badgeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  amberBadge: {
    backgroundColor: 'rgba(245,158,11,0.15)',
    borderColor: 'rgba(245,158,11,0.28)',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  amberBadgeText: {
    color: '#F59E0B',
    fontSize: 10,
    fontWeight: '700',
  },
  innerRowCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 2,
  },
  timerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  timerPillText: {
    fontSize: 10,
    fontFamily: 'monospace',
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 12,
  },
  rowTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  rowSub: {
    fontSize: 11,
    lineHeight: 15,
    marginTop: 2,
  },
  divider: {
    height: 1,
  },

  // Permissions & Status
  permCardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  statusPill: {
    borderWidth: 1,
    borderRadius: 99,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  smallAccentBtn: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallAccentBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  refreshIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Buttons
  primaryBtn: {
    borderRadius: 12,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  saveFullBtn: {
    minHeight: 46,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  saveFullBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  signOutBtn: {
    minHeight: 44,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.22)',
    backgroundColor: 'rgba(244,63,94,0.10)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  signOutText: {
    color: '#F43F5E',
    fontSize: 13,
    fontWeight: '700',
  },
  actionBtnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryCardBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryCardBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },

  // Style & App tab
  previewCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  previewContent: {
    padding: 14,
    gap: 10,
  },
  previewBubblesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: 8,
  },
  previewBubbleLeft: {
    borderRadius: 14,
    borderBottomLeftRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
  },
  previewBubbleRight: {
    borderRadius: 14,
    borderBottomRightRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  previewCaptionPill: {
    alignSelf: 'center',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 99,
    borderWidth: 1,
  },
  gridWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  themeTile: {
    height: 76,
    borderRadius: 16,
    overflow: 'hidden',
    position: 'relative',
  },
  themeStrip: {
    flexDirection: 'row',
    height: 4,
    width: '100%',
  },
  checkDotTopRight: {
    position: 'absolute',
    top: 8,
    right: 7,
    width: 15,
    height: 15,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeTileBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    gap: 5,
  },
  themeTileLabel: {
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },
  accentTile: {
    height: 66,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 4,
  },
  accentCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accentLabel: {
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },
  backdropTile: {
    height: 68,
    borderRadius: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  checkDotBackdrop: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 17,
    height: 17,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backdropLabelBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingVertical: 3,
    backgroundColor: 'rgba(10, 15, 30, 0.58)',
    alignItems: 'center',
  },
  backdropLabelText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '700',
  },
  versionMono: {
    fontSize: 11,
    fontFamily: 'monospace',
  },
  videoThemeCard: {
    marginTop: 12,
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  videoThemeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  videoThumbBox: {
    width: 60,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    backgroundColor: '#000000',
    flexShrink: 0,
  },
  videoIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  videoThemeActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  videoUploadBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  videoUploadBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  videoRemoveBtn: {
    minHeight: 38,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
  },
  videoRemoveBtnText: {
    color: '#F43F5E',
    fontSize: 12,
    fontWeight: '700',
  },

  // Misc
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  emptyText: {
    fontSize: 15,
  },
  walletTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  walletTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  walletIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(16,185,129,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  walletBalanceText: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  walletStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  walletStatusText: {
    fontSize: 11,
    fontWeight: '600',
  },
});
