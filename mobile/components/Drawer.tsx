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
  getInstalledAppVersionAsync,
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

const DRAWER_WIDTH = 292;
const FORTY_EIGHT_H = 48 * 3600 * 1000;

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
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const [quietHours, setQuietHours] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const { theme, accent } = useTheme();
  const insets = useSafeAreaInsets();
  const [installedVersion, setInstalledVersion] = useState(
    () => getInstalledAppVersion().versionName
  );

  useEffect(() => {
    let active = true;
    void getInstalledAppVersionAsync().then((info) => {
      if (active) setInstalledVersion(info.versionName);
    });
    return () => {
      active = false;
    };
  }, []);

  const isAmoled = theme.id === 'amoled';
  const isDark = theme.isDark;

  // Tactile 3D neumorphic surface palette matching NeumorphicTabBar & web sidebar
  const neu = isAmoled
    ? {
        panelBg: '#090B0F',
        panelEdge: 'rgba(255,255,255,0.10)',
        cardBg: '#12151E',
        cardHighlight: 'rgba(255,255,255,0.12)',
        cardShade: 'rgba(0,0,0,0.92)',
        rowBg: '#0F1219',
        rowHighlight: 'rgba(255,255,255,0.08)',
        rowShade: 'rgba(0,0,0,0.88)',
        avatarWellBg: '#030405',
        avatarWellBorder: 'rgba(255,255,255,0.08)',
        grooveTop: 'rgba(0,0,0,0.92)',
        grooveBottom: 'rgba(255,255,255,0.08)',
        shadowColor: '#000000',
      }
    : isDark
      ? {
          panelBg: '#131C2E',
          panelEdge: 'rgba(255,255,255,0.09)',
          cardBg: '#1B2740',
          cardHighlight: 'rgba(255,255,255,0.11)',
          cardShade: 'rgba(0,0,0,0.58)',
          rowBg: '#182238',
          rowHighlight: 'rgba(255,255,255,0.08)',
          rowShade: 'rgba(0,0,0,0.48)',
          avatarWellBg: '#0C1322',
          avatarWellBorder: 'rgba(255,255,255,0.07)',
          grooveTop: 'rgba(0,0,0,0.55)',
          grooveBottom: 'rgba(255,255,255,0.07)',
          shadowColor: '#000000',
        }
      : {
          panelBg: '#EEF1F7',
          panelEdge: 'rgba(255,255,255,0.95)',
          cardBg: '#F7F9FC',
          cardHighlight: 'rgba(255,255,255,1)',
          cardShade: 'rgba(15,23,42,0.10)',
          rowBg: '#F4F6FB',
          rowHighlight: 'rgba(255,255,255,0.96)',
          rowShade: 'rgba(15,23,42,0.08)',
          avatarWellBg: '#E3E7F0',
          avatarWellBorder: 'rgba(255,255,255,0.94)',
          grooveTop: 'rgba(15,23,42,0.10)',
          grooveBottom: 'rgba(255,255,255,0.95)',
          shadowColor: '#0F172A',
        };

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
    if (visible) {
      Animated.parallel([
        Animated.spring(slideAnim, {
          toValue: 0,
          damping: 26,
          stiffness: 240,
          mass: 0.9,
          useNativeDriver: true,
        }),
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 210,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: -DRAWER_WIDTH,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(fadeAnim, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible, slideAnim, fadeAnim]);

  const unreadCount = rooms.reduce((sum, r) => sum + ((r.unreadCount ?? 0) > 0 ? 1 : 0), 0);
  const liveCount = rooms.filter((r) => r.isBroadcast === true).length;
  const expiringCount = rooms.filter(
    (r) => r.expiresAt !== undefined && r.expiresAt < Date.now() + FORTY_EIGHT_H
  ).length;

  function EngravedDivider() {
    return (
      <View style={styles.grooveWrap}>
        <View style={[styles.grooveLine, { backgroundColor: neu.grooveTop }]} />
        <View style={[styles.grooveLine, { backgroundColor: neu.grooveBottom }]} />
      </View>
    );
  }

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
        style={[
          styles.navRow,
          {
            backgroundColor: neu.rowBg,
            borderTopColor: neu.rowHighlight,
            borderLeftColor: neu.rowHighlight,
            borderBottomColor: neu.rowShade,
            borderRightColor: neu.rowShade,
            shadowColor: neu.shadowColor,
          },
        ]}
        onPress={() => onNavigate(dest)}
        activeOpacity={0.78}
      >
        <View
          style={[
            styles.navIconWrap,
            {
              backgroundColor: iconBg ?? neu.cardBg,
              borderTopColor: neu.cardHighlight,
              borderLeftColor: neu.cardHighlight,
              borderBottomColor: neu.cardShade,
              borderRightColor: neu.cardShade,
              shadowColor: neu.shadowColor,
            },
          ]}
        >
          {iconEl}
        </View>
        <Text style={[styles.navLabel, { color: theme.text }]} numberOfLines={1}>
          {label}
        </Text>
        {pillText ? (
          <View style={[styles.badgePill, { backgroundColor: 'rgba(16,185,129,0.16)' }]}>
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
      {/* Animated dim backdrop */}
      <Animated.View style={[styles.backdrop, { opacity: fadeAnim }]}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
      </Animated.View>

      {/* Smooth 3D neumorphic sliding panel */}
      <Animated.View
        style={[
          styles.panel,
          {
            transform: [{ translateX: slideAnim }],
            backgroundColor: neu.panelBg,
            borderRightColor: neu.panelEdge,
            paddingTop: insets.top + 8,
            shadowColor: neu.shadowColor,
          },
        ]}
      >
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: 30 + insets.bottom }]}
          showsVerticalScrollIndicator={false}
        >
          {/* Top header row with raised 3D close button */}
          <View style={styles.topRow}>
            <Text style={[styles.topLabel, { color: theme.muted }]}>Account</Text>
            <TouchableOpacity
              style={[
                styles.closeBtn,
                {
                  backgroundColor: neu.cardBg,
                  borderTopColor: neu.cardHighlight,
                  borderLeftColor: neu.cardHighlight,
                  borderBottomColor: neu.cardShade,
                  borderRightColor: neu.cardShade,
                  shadowColor: neu.shadowColor,
                },
              ]}
              onPress={onClose}
              activeOpacity={0.78}
              hitSlop={8}
              accessibilityLabel="Close menu"
            >
              <X size={17} color={theme.text} />
            </TouchableOpacity>
          </View>

          {/* Extruded 3D Profile Card with concave avatar halo */}
          <TouchableOpacity
            style={[
              styles.userCard,
              {
                backgroundColor: neu.cardBg,
                borderTopColor: neu.cardHighlight,
                borderLeftColor: neu.cardHighlight,
                borderBottomColor: neu.cardShade,
                borderRightColor: neu.cardShade,
                shadowColor: neu.shadowColor,
              },
            ]}
            onPress={() => onNavigate('profile')}
            activeOpacity={0.82}
            accessibilityRole="button"
            accessibilityLabel="View your profile"
          >
            <View
              style={[
                styles.avatarWell,
                {
                  backgroundColor: neu.avatarWellBg,
                  borderColor: neu.avatarWellBorder,
                },
              ]}
            >
              <AvatarWithRings
                name={user.name || user.username || 'User'}
                avatarUrl={user.avatarUrl}
                size="lg"
              />
            </View>
            <View style={styles.userInfo}>
              <View style={styles.userNameRow}>
                <Text style={[styles.userName, { color: theme.text }]} numberOfLines={1}>
                  {user.name}
                </Text>
                {user.isVerified && <VerifiedBadge size="xs" />}
              </View>
              {user.username ? (
                <Text style={[styles.userUsername, { color: theme.muted }]} numberOfLines={1}>
                  @{user.username}
                </Text>
              ) : null}
              {user.location ? (
                <View style={styles.locationRow}>
                  <MapPin size={11} color={theme.muted} />
                  <Text style={[styles.locationText, { color: theme.muted }]} numberOfLines={1}>
                    {user.location}
                  </Text>
                </View>
              ) : null}
              <Text style={[styles.viewProfileCue, { color: accent.hex }]}>View profile</Text>
            </View>
          </TouchableOpacity>

          <EngravedDivider />

          {/* Workspace section */}
          <Text style={[styles.sectionLabel, { color: theme.muted }]}>Workspace</Text>

          <View style={styles.rowsStack}>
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
          </View>

          <EngravedDivider />

          {/* Tactile settings rows */}
          <View style={styles.rowsStack}>
            <View
              style={[
                styles.settingsRow,
                {
                  backgroundColor: neu.rowBg,
                  borderTopColor: neu.rowHighlight,
                  borderLeftColor: neu.rowHighlight,
                  borderBottomColor: neu.rowShade,
                  borderRightColor: neu.rowShade,
                  shadowColor: neu.shadowColor,
                },
              ]}
            >
              <View style={styles.settingsRowLeft}>
                <View
                  style={[
                    styles.navIconWrap,
                    {
                      backgroundColor: quietHours ? '#F59E0B' : neu.cardBg,
                      borderTopColor: neu.cardHighlight,
                      borderLeftColor: neu.cardHighlight,
                      borderBottomColor: neu.cardShade,
                      borderRightColor: neu.cardShade,
                      shadowColor: neu.shadowColor,
                    },
                  ]}
                >
                  <Moon size={16} color={quietHours ? '#ffffff' : theme.text} />
                </View>
                <Text style={[styles.navLabel, { color: theme.text }]}>Quiet Hours</Text>
              </View>
              <Switch
                value={quietHours}
                onValueChange={setQuietHours}
                trackColor={{ false: isDark ? '#0B111E' : '#CBD5E1', true: accent.hex }}
                thumbColor="#ffffff"
              />
            </View>

            <TouchableOpacity
              style={[
                styles.navRow,
                {
                  backgroundColor: neu.rowBg,
                  borderTopColor: neu.rowHighlight,
                  borderLeftColor: neu.rowHighlight,
                  borderBottomColor: neu.rowShade,
                  borderRightColor: neu.rowShade,
                  shadowColor: neu.shadowColor,
                },
              ]}
              onPress={() => void handleCheckUpdates()}
              disabled={checkingUpdate}
              activeOpacity={0.78}
            >
              <View
                style={[
                  styles.navIconWrap,
                  {
                    backgroundColor: neu.cardBg,
                    borderTopColor: neu.cardHighlight,
                    borderLeftColor: neu.cardHighlight,
                    borderBottomColor: neu.cardShade,
                    borderRightColor: neu.cardShade,
                    shadowColor: neu.shadowColor,
                  },
                ]}
              >
                {checkingUpdate ? (
                  <ActivityIndicator size="small" color={accent.hex} />
                ) : (
                  <RefreshCw size={16} color={theme.text} />
                )}
              </View>
              <Text style={[styles.navLabel, { color: theme.text }]}>
                {checkingUpdate ? 'Checking updates…' : 'Check for updates'}
              </Text>
              <Text style={[styles.versionText, { color: theme.muted }]}>
                v{installedVersion}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.navRow,
                {
                  backgroundColor: neu.rowBg,
                  borderTopColor: neu.rowHighlight,
                  borderLeftColor: neu.rowHighlight,
                  borderBottomColor: neu.rowShade,
                  borderRightColor: neu.rowShade,
                  shadowColor: neu.shadowColor,
                },
              ]}
              onPress={() => onNavigate('preferences')}
              activeOpacity={0.78}
            >
              <View
                style={[
                  styles.navIconWrap,
                  {
                    backgroundColor: neu.cardBg,
                    borderTopColor: neu.cardHighlight,
                    borderLeftColor: neu.cardHighlight,
                    borderBottomColor: neu.cardShade,
                    borderRightColor: neu.cardShade,
                    shadowColor: neu.shadowColor,
                  },
                ]}
              >
                <Settings size={16} color={theme.text} />
              </View>
              <Text style={[styles.navLabel, { color: theme.text }]}>Preferences</Text>
            </TouchableOpacity>
          </View>

          <EngravedDivider />

          {/* Logout */}
          <TouchableOpacity
            style={[
              styles.navRow,
              {
                backgroundColor: neu.rowBg,
                borderTopColor: neu.rowHighlight,
                borderLeftColor: neu.rowHighlight,
                borderBottomColor: neu.rowShade,
                borderRightColor: neu.rowShade,
                shadowColor: neu.shadowColor,
              },
            ]}
            onPress={onLogout}
            activeOpacity={0.78}
          >
            <View
              style={[
                styles.navIconWrap,
                {
                  backgroundColor: 'rgba(225,29,72,0.16)',
                  borderTopColor: 'rgba(255,255,255,0.22)',
                  borderLeftColor: 'rgba(255,255,255,0.22)',
                  borderBottomColor: 'rgba(225,29,72,0.28)',
                  borderRightColor: 'rgba(225,29,72,0.28)',
                },
              ]}
            >
              <LogOut size={16} color="#E11D48" />
            </View>
            <Text style={[styles.navLabel, { color: '#E11D48', fontWeight: '600' }]}>
              Sign out
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  panel: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    width: DRAWER_WIDTH,
    borderRightWidth: 1,
    borderTopRightRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
    shadowOffset: { width: 10, height: 0 },
    shadowOpacity: 0.38,
    shadowRadius: 22,
    elevation: 22,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingBottom: 30,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingHorizontal: 2,
  },
  topLabel: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderRightWidth: 1,
    shadowOffset: { width: 2, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 5,
    elevation: 3,
  },
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 20,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderRightWidth: 1,
    shadowOffset: { width: 4, height: 5 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 5,
  },
  avatarWell: {
    padding: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  userInfo: {
    flex: 1,
    minWidth: 0,
  },
  userNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  userName: {
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
  userUsername: {
    fontSize: 12.5,
    marginTop: 1,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  locationText: {
    fontSize: 11.5,
    flexShrink: 1,
  },
  viewProfileCue: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 5,
  },
  grooveWrap: {
    marginVertical: 14,
    marginHorizontal: 4,
  },
  grooveLine: {
    height: 1,
    width: '100%',
  },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    letterSpacing: 0.3,
    marginHorizontal: 4,
    marginBottom: 8,
  },
  rowsStack: {
    gap: 8,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 16,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderRightWidth: 1,
    shadowOffset: { width: 2, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 5,
    elevation: 2,
  },
  navIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderRightWidth: 1,
    shadowOffset: { width: 1.5, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 3,
    elevation: 2,
  },
  navLabel: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
  },
  badgePill: {
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
    minWidth: 22,
    alignItems: 'center',
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 10.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  versionText: {
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderRightWidth: 1,
    shadowOffset: { width: 2, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 5,
    elevation: 2,
  },
  settingsRowLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
});
