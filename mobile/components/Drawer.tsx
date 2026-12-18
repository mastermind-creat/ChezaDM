import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Bell,
  Clock,
  LogOut,
  MapPin,
  MessageCircle,
  MailOpen,
  Moon,
  Phone,
  Radio,
  RefreshCw,
  Settings,
  Users,
  Wallet,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Room, User } from '@shared/types';
import { useTheme } from '../context/ThemeContext';
import AvatarWithRings from './AvatarWithRings';
import VerifiedBadge from './VerifiedBadge';
import {
  checkForAndroidAppUpdate,
  getInstalledAppVersion,
  openApkDownload,
} from '../services/appUpdater';

interface DrawerProps {
  visible: boolean;
  onClose: () => void;
  user: User;
  rooms: Room[];
  incomingRequestCount: number;
  walletBalanceKes?: number;
  onNavigate: (dest: string) => void;
  onLogout: () => void;
}

const DRAWER_WIDTH = 280;
const FORTY_EIGHT_H = 48 * 3600 * 1000;

function getInitials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();
}

export default function Drawer({
  visible,
  onClose,
  user,
  rooms,
  incomingRequestCount,
  walletBalanceKes,
  onNavigate,
  onLogout,
}: DrawerProps) {
  const slideAnim = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const [quietHours, setQuietHours] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const { theme, accent } = useTheme();
  const insets = useSafeAreaInsets();
  const installedVersion = getInstalledAppVersion().versionName;

  async function handleCheckUpdates() {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const result = await checkForAndroidAppUpdate();
      if (result.offline) {
        Alert.alert(
          'Updates',
          `ChezaDM v${result.installedVersion} — could not reach update server. Check your connection.`
        );
        return;
      }
      if (result.hasUpdate && result.release) {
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
        Alert.alert('Up to date', `You are on the latest version (v${result.installedVersion}).`);
      }
    } finally {
      setCheckingUpdate(false);
    }
  }

  useEffect(() => {
    Animated.timing(slideAnim, {
      toValue: visible ? 0 : -DRAWER_WIDTH,
      duration: 260,
      useNativeDriver: true,
    }).start();
  }, [visible, slideAnim]);

  const unreadCount = rooms.reduce((sum, r) => sum + ((r.unreadCount ?? 0) > 0 ? 1 : 0), 0);
  const liveCount = rooms.filter((r) => r.isBroadcast === true).length;
  const expiringCount = rooms.filter(
    (r) => r.expiresAt !== undefined && r.expiresAt < Date.now() + FORTY_EIGHT_H
  ).length;

  function NavRow({
    iconEl,
    label,
    badge,
    badgeColor,
    pillText,
    iconBg,
    dest,
  }: {
    iconEl: React.ReactNode;
    label: string;
    badge?: number;
    badgeColor?: string;
    pillText?: string;
    iconBg?: string;
    dest: string;
  }) {
    return (
      <TouchableOpacity
        style={styles.navRow}
        onPress={() => onNavigate(dest)}
        activeOpacity={0.7}
      >
        <View style={[styles.navIconWrap, { backgroundColor: iconBg ?? theme.bg }]}>{iconEl}</View>
        <Text style={[styles.navLabel, { color: theme.text }]}>{label}</Text>
        {pillText ? (
          <View style={[styles.badgePill, { backgroundColor: 'rgba(16,185,129,0.18)' }]}>
            <Text style={[styles.badgeText, { color: '#10B981' }]}>{pillText}</Text>
          </View>
        ) : null}
        {badge !== undefined && badge > 0 && (
          <View style={[styles.badgePill, { backgroundColor: badgeColor ?? accent.hex }]}>
            <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
          </View>
        )}
      </TouchableOpacity>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      {/* Backdrop */}
      <TouchableOpacity
        style={styles.backdrop}
        activeOpacity={1}
        onPress={onClose}
      />

      {/* Sliding panel */}
      <Animated.View
        style={[
          styles.panel,
          { transform: [{ translateX: slideAnim }], backgroundColor: theme.card, paddingTop: insets.top },
        ]}
      >
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: 32 + insets.bottom }]}
          showsVerticalScrollIndicator={false}
        >
          {/* Close button */}
          <TouchableOpacity style={styles.closeBtn} onPress={onClose} hitSlop={8}>
            <X size={20} color={theme.text} />
          </TouchableOpacity>

          {/* User section */}
          <TouchableOpacity
            style={styles.userSection}
            onPress={() => onNavigate('profile')}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="View your profile"
          >
            <AvatarWithRings
              name={user.name || user.username || 'User'}
              avatarUrl={user.avatarUrl}
              size="lg"
              style={{ marginBottom: 10 }}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
              <Text style={[styles.userName, { color: theme.text }]}>{user.name}</Text>
              {user.isVerified && <VerifiedBadge size="xs" />}
            </View>
            {user.username ? (
              <Text style={[styles.userUsername, { color: theme.muted }]}>@{user.username}</Text>
            ) : null}
            {user.location ? (
              <View style={styles.locationRow}>
                <MapPin size={12} color={theme.muted} />
                <Text style={[styles.locationText, { color: theme.muted }]}>{user.location}</Text>
              </View>
            ) : null}
            <Text style={[styles.viewProfileCue, { color: accent.hex }]}>View profile</Text>
          </TouchableOpacity>

          {/* Workspace section */}
          <Text style={[styles.sectionLabel, { color: theme.muted }]}>WORKSPACE</Text>

          <NavRow
            iconEl={<MessageCircle size={16} color={accent.hex} />}
            iconBg={`${accent.hex}20`}
            label="All Conversations"
            dest="chats"
          />
          <NavRow
            iconEl={<MailOpen size={16} color="#0EA5E9" />}
            iconBg="#0EA5E920"
            label="Unread Chats"
            badge={unreadCount}
            dest="unread"
          />
          <NavRow
            iconEl={<Clock size={16} color="#F59E0B" />}
            iconBg="#F59E0B20"
            label="Expiring Soon"
            badge={expiringCount}
            badgeColor="#F59E0B"
            dest="expiring"
          />
          <NavRow
            iconEl={<Radio size={16} color="#E11D48" />}
            iconBg="#E11D4820"
            label="Live Directory"
            badge={liveCount}
            badgeColor="#E11D48"
            dest="live"
          />
          <NavRow
            iconEl={<Phone size={16} color="#10B981" />}
            iconBg="#10B98120"
            label="Call History"
            dest="calls"
          />
          <NavRow
            iconEl={<Users size={16} color="#6366F1" />}
            iconBg="#6366F120"
            label="People & Friends"
            badge={incomingRequestCount}
            dest="friends"
          />
          <NavRow
            iconEl={<Bell size={16} color="#A855F7" />}
            iconBg="#A855F720"
            label="Notifications Inbox"
            dest="notifications"
          />
          <NavRow
            iconEl={<Wallet size={16} color="#10B981" />}
            iconBg="#10B98120"
            label="My Wallet"
            pillText={
              !user.isAnonymous && walletBalanceKes !== undefined
                ? `KES ${walletBalanceKes.toLocaleString()}`
                : undefined
            }
            dest="wallet"
          />

          {/* Divider */}
          <View style={[styles.divider, { backgroundColor: theme.border }]} />

          {/* Settings rows */}
          <View style={styles.settingsRow}>
            <View style={styles.settingsRowLeft}>
              <View style={[styles.navIconWrap, { backgroundColor: theme.bg }]}>
                <Moon size={16} color={theme.text} />
              </View>
              <Text style={[styles.navLabel, { color: theme.text }]}>Quiet Hours</Text>
            </View>
            <Switch
              value={quietHours}
              onValueChange={setQuietHours}
              trackColor={{ false: theme.border, true: accent.hex }}
              thumbColor="#ffffff"
            />
          </View>

          <TouchableOpacity
            style={styles.navRow}
            onPress={() => void handleCheckUpdates()}
            disabled={checkingUpdate}
            activeOpacity={0.7}
          >
            <View style={[styles.navIconWrap, { backgroundColor: theme.bg }]}>
              {checkingUpdate ? (
                <ActivityIndicator size="small" color={accent.hex} />
              ) : (
                <RefreshCw size={16} color={theme.text} />
              )}
            </View>
            <Text style={[styles.navLabel, { color: theme.text }]}>
              {checkingUpdate ? 'Checking updates…' : 'Check for updates'}
            </Text>
            <Text style={{ color: theme.muted, fontSize: 11, fontWeight: '600' }}>
              v{installedVersion}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.navRow}
            onPress={() => onNavigate('preferences')}
            activeOpacity={0.7}
          >
            <View style={[styles.navIconWrap, { backgroundColor: theme.bg }]}>
              <Settings size={16} color={theme.text} />
            </View>
            <Text style={[styles.navLabel, { color: theme.text }]}>Preferences</Text>
          </TouchableOpacity>

          {/* Divider */}
          <View style={[styles.divider, { backgroundColor: theme.border }]} />

          {/* Logout */}
          <TouchableOpacity
            style={styles.navRow}
            onPress={onLogout}
            activeOpacity={0.7}
          >
            <View style={[styles.navIconWrap, { backgroundColor: 'rgba(225,29,72,0.15)' }]}>
              <LogOut size={16} color="#E11D48" />
            </View>
            <Text style={[styles.navLabel, { color: '#E11D48' }]}>Sign out</Text>
          </TouchableOpacity>
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  panel: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    width: DRAWER_WIDTH,
    shadowColor: '#000',
    shadowOffset: { width: 4, height: 0 },
    shadowOpacity: 0.5,
    shadowRadius: 12,
    elevation: 16,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 32,
  },
  closeBtn: {
    alignSelf: 'flex-end',
    margin: 16,
    padding: 4,
  },
  userSection: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  userAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    marginBottom: 10,
  },
  userAvatarFallback: {
    backgroundColor: '#007BFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  userAvatarInitials: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  userName: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  userUsername: {
    fontSize: 13,
    marginTop: 2,
    textAlign: 'center',
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  locationText: {
    fontSize: 12,
    marginLeft: 4,
  },
  viewProfileCue: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 6,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 1,
    marginHorizontal: 20,
    marginBottom: 6,
    marginTop: 4,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  navIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    backgroundColor: '#1e293b',
  },
  navLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
  },
  badgePill: {
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
    minWidth: 20,
    alignItems: 'center',
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    marginVertical: 8,
    marginHorizontal: 16,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  settingsRowLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
});
