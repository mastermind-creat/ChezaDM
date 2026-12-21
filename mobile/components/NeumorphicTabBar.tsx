/**
 * NeumorphicTabBar — Style #06 Center FAB bottom navigation dock for mobile.
 *
 * Uses an absolute bottom wrapper with `box-none` touch pass-through so the
 * raised center FAB receives 100% reliable hit-testing on Android & iOS while
 * taps beside the raised arch pass through to the scrollable list underneath.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ChevronLeft,
  Hash,
  Lock,
  MessageCircle,
  Phone,
  Plus,
  Radio,
  Users,
  X,
} from 'lucide-react-native';
import { generateShortID } from '@shared/utils/id';
import { getApiBase } from '@shared/services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useRooms } from '../hooks/useRooms';

interface TabRoute {
  key: string;
  name: string;
}

interface NeumorphicTabBarProps {
  state: {
    index: number;
    routes: TabRoute[];
  };
  navigation: {
    emit: (event: {
      type: 'tabPress' | 'tabLongPress';
      target: string;
      canPreventDefault?: boolean;
    }) => { defaultPrevented?: boolean };
    navigate: (name: string) => void;
  };
}

interface TabVisualSpec {
  name: 'chats' | 'calls' | 'live' | 'friends';
  label: string;
  badgeKey?: 'unread' | 'live';
}

const LEFT_TABS: TabVisualSpec[] = [
  { name: 'chats', label: 'Chats', badgeKey: 'unread' },
  { name: 'calls', label: 'Calls' },
];

const RIGHT_TABS: TabVisualSpec[] = [
  { name: 'live', label: 'Live', badgeKey: 'live' },
  { name: 'friends', label: 'Friends' },
];

function renderTabIcon(
  name: TabVisualSpec['name'],
  color: string,
  focused: boolean
) {
  const strokeWidth = focused ? 2.35 : 1.85;
  switch (name) {
    case 'chats':
      return <MessageCircle color={color} size={20} strokeWidth={strokeWidth} />;
    case 'calls':
      return <Phone color={color} size={20} strokeWidth={strokeWidth} />;
    case 'live':
      return <Radio color={color} size={20} strokeWidth={strokeWidth} />;
    case 'friends':
      return <Users color={color} size={20} strokeWidth={strokeWidth} />;
  }
}

export default function NeumorphicTabBar({ state, navigation }: NeumorphicTabBarProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { token } = useAuth();
  const { theme, accent } = useTheme();
  const { rooms } = useRooms();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [fabMode, setFabMode] = useState<null | 'group' | 'broadcast'>(null);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomNote, setNewRoomNote] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);

  const rotateAnim = useRef(new Animated.Value(0)).current;
  const pressScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.spring(rotateAnim, {
      toValue: sheetOpen ? 1 : 0,
      friction: 7,
      tension: 120,
      useNativeDriver: true,
    }).start();
  }, [sheetOpen, rotateAnim]);

  const fabSpin = rotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '45deg'],
  });

  const isAmoled = theme.id === 'amoled';
  const isDark = theme.isDark;

  const palette = isAmoled
    ? {
        barBg: '#0A0C11',
        barTopEdge: 'rgba(255,255,255,0.12)',
        barBottomTint: '#050608',
        cradleOuter: '#030405',
        cradleBorder: 'rgba(255,255,255,0.10)',
        keycapBg: '#161A23',
        keycapBorderTop: 'rgba(255,255,255,0.14)',
        keycapBorderBottom: 'rgba(0,0,0,0.85)',
        badgeRing: '#0A0C11',
        sheetBg: '#0B0D13',
        tileBg: '#131620',
        tileHi: 'rgba(255,255,255,0.11)',
        tileLo: 'rgba(0,0,0,0.92)',
        wellBg: '#05070B',
        wellHi: 'rgba(0,0,0,0.92)',
        wellLo: 'rgba(255,255,255,0.08)',
      }
    : isDark
      ? {
          barBg: '#151F33',
          barTopEdge: 'rgba(255,255,255,0.10)',
          barBottomTint: '#101726',
          cradleOuter: '#0B111E',
          cradleBorder: 'rgba(255,255,255,0.08)',
          keycapBg: '#1E2A42',
          keycapBorderTop: 'rgba(255,255,255,0.12)',
          keycapBorderBottom: 'rgba(0,0,0,0.55)',
          badgeRing: '#151F33',
          sheetBg: '#131C2E',
          tileBg: '#1B2740',
          tileHi: 'rgba(255,255,255,0.11)',
          tileLo: 'rgba(0,0,0,0.58)',
          wellBg: '#0D1422',
          wellHi: 'rgba(0,0,0,0.62)',
          wellLo: 'rgba(255,255,255,0.075)',
        }
      : {
          barBg: '#F4F6FB',
          barTopEdge: 'rgba(255,255,255,0.96)',
          barBottomTint: '#E9EDF6',
          cradleOuter: '#E4E8F2',
          cradleBorder: 'rgba(255,255,255,0.92)',
          keycapBg: '#FFFFFF',
          keycapBorderTop: 'rgba(255,255,255,1)',
          keycapBorderBottom: 'rgba(15,23,42,0.10)',
          badgeRing: '#F4F6FB',
          sheetBg: '#F2F5FB',
          tileBg: '#FAFBFD',
          tileHi: 'rgba(255,255,255,1)',
          tileLo: 'rgba(15,23,42,0.11)',
          wellBg: '#E6ECF5',
          wellHi: 'rgba(15,23,42,0.12)',
          wellLo: 'rgba(255,255,255,0.96)',
        };

  const totalUnread = rooms.reduce((sum, r) => sum + (r.unreadCount ?? 0), 0);
  const liveCount = rooms.filter((r) => r.isBroadcast === true).length;
  const activeRouteName = state.routes[state.index]?.name ?? 'chats';
  const bottomInset = Math.max(insets.bottom, 8);

  function closeSheet() {
    setSheetOpen(false);
    setFabMode(null);
    setNewRoomName('');
    setNewRoomNote('');
  }

  async function createRoom(type: 'PRIVATE' | 'GROUP' | 'BROADCAST') {
    if (!token) return;
    setCreatingRoom(true);
    try {
      const body: Record<string, unknown> = { id: generateShortID(), type };
      if (type === 'GROUP' || type === 'BROADCAST') {
        body.name = newRoomName.trim() || 'New Room';
      }
      if (type === 'BROADCAST') {
        body.isBroadcast = true;
        body.requiresApproval = false;
        body.broadcastNote = newRoomNote.trim() || undefined;
      }
      const res = await fetch(`${getApiBase()}/api/rooms`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      const room = (await res.json()) as { id?: string; error?: string };
      if (!res.ok) throw new Error(room.error ?? 'Failed to create room');
      closeSheet();
      if (room.id) router.push(`/${room.id}` as never);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Failed to create room');
    } finally {
      setCreatingRoom(false);
    }
  }

  function handleTabPress(routeName: TabVisualSpec['name']) {
    const route = state.routes.find((r) => r.name === routeName);
    if (!route) {
      navigation.navigate(routeName);
      return;
    }
    const event = navigation.emit({
      type: 'tabPress',
      target: route.key,
      canPreventDefault: true,
    });
    if (activeRouteName !== routeName && !event.defaultPrevented) {
      navigation.navigate(route.name);
    }
  }

  function renderTab(spec: TabVisualSpec) {
    const focused = activeRouteName === spec.name;
    const color = focused ? accent.hex : theme.muted;
    const rawBadge =
      spec.badgeKey === 'unread'
        ? totalUnread
        : spec.badgeKey === 'live'
          ? liveCount
          : 0;
    const badgeLabel =
      rawBadge > 0
        ? spec.badgeKey === 'unread'
          ? rawBadge > 99
            ? '99+'
            : String(rawBadge)
          : rawBadge > 9
            ? '9+'
            : String(rawBadge)
        : null;
    const badgeColor = spec.badgeKey === 'live' ? '#E11D48' : accent.hex;

    return (
      <TouchableOpacity
        key={spec.name}
        style={styles.tabBtn}
        onPress={() => handleTabPress(spec.name)}
        activeOpacity={0.78}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={spec.label}
      >
        <View
          style={[
            styles.iconWrap,
            focused && [
              styles.iconKeycapActive,
              {
                backgroundColor: palette.keycapBg,
                borderTopColor: palette.keycapBorderTop,
                borderLeftColor: palette.keycapBorderTop,
                borderBottomColor: palette.keycapBorderBottom,
                borderRightColor: palette.keycapBorderBottom,
                shadowColor: isDark ? '#000000' : '#0F172A',
              },
            ],
          ]}
        >
          {renderTabIcon(spec.name, color, focused)}
          {badgeLabel ? (
            <View
              style={[
                styles.badge,
                {
                  backgroundColor: badgeColor,
                  borderColor: palette.badgeRing,
                },
              ]}
            >
              <Text style={styles.badgeText}>{badgeLabel}</Text>
            </View>
          ) : null}
        </View>
        <Text
          style={[
            styles.tabLabel,
            {
              color,
              fontWeight: focused ? '700' : '500',
            },
          ]}
          numberOfLines={1}
        >
          {spec.label}
        </Text>
      </TouchableOpacity>
    );
  }

  return (
    <>
      <View style={styles.rootDock} pointerEvents="box-none">
        {/* Main sculpted bottom bar */}
        <View
          style={[
            styles.barShell,
            {
              backgroundColor: palette.barBg,
              borderTopColor: palette.barTopEdge,
              paddingBottom: bottomInset,
              shadowColor: isDark ? '#000000' : '#0F172A',
            },
          ]}
        >
          {/* Subtle lower bevel band for tactile neumorphic depth */}
          <View
            pointerEvents="none"
            style={[
              styles.barLowerDepth,
              { backgroundColor: palette.barBottomTint },
            ]}
          />

          {/* Curved center arch saddle seamlessly kissing the top edge */}
          <View pointerEvents="none" style={styles.saddleWrap}>
            <Svg width={128} height={26} viewBox="0 0 128 26">
              <Path
                d="M0 26 C24 26 30 2 64 2 C98 2 104 26 128 26 Z"
                fill={palette.barBg}
              />
              <Path
                d="M0 24.5 C24 24.5 30 2 64 2 C98 2 104 24.5 128 24.5"
                fill="none"
                stroke={palette.barTopEdge}
                strokeWidth={1.5}
              />
            </Svg>
          </View>

          {/* 5-slot balanced tab row with empty center spacer under the raised FAB */}
          <View style={styles.tabsRow}>
            {LEFT_TABS.map(renderTab)}
            <View style={styles.centerSpacer} />
            {RIGHT_TABS.map(renderTab)}
          </View>
        </View>

        {/* Raised Center FAB Cradle (positioned above bar with unobstructed hit-testing) */}
        <View
          pointerEvents="box-none"
          style={[
            styles.fabAnchor,
            { bottom: bottomInset + 22 },
          ]}
        >
          <View
            style={[
              styles.cradleRing,
              {
                backgroundColor: palette.cradleOuter,
                borderColor: palette.cradleBorder,
                shadowColor: isDark ? '#000000' : '#0F172A',
              },
            ]}
          >
            <Animated.View style={{ transform: [{ scale: pressScale }] }}>
              <TouchableOpacity
                activeOpacity={0.92}
                accessibilityRole="button"
                accessibilityLabel="New conversation, group, or join with code"
                onPressIn={() => {
                  Animated.spring(pressScale, {
                    toValue: 0.91,
                    friction: 6,
                    tension: 260,
                    useNativeDriver: true,
                  }).start();
                }}
                onPressOut={() => {
                  Animated.spring(pressScale, {
                    toValue: 1,
                    friction: 6,
                    tension: 220,
                    useNativeDriver: true,
                  }).start();
                }}
                onPress={() => setSheetOpen((prev) => !prev)}
                style={[
                  styles.fabButton,
                  {
                    backgroundColor: accent.hex,
                    shadowColor: accent.hex,
                  },
                ]}
              >
                {/* Tactile specular rim highlight for domed neumorphic finish */}
                <View pointerEvents="none" style={styles.fabHighlight} />
                <View pointerEvents="none" style={styles.fabCoreShade} />
                <Animated.View style={{ transform: [{ rotate: fabSpin }] }}>
                  <Plus size={26} color="#ffffff" strokeWidth={2.5} />
                </Animated.View>
              </TouchableOpacity>
            </Animated.View>
          </View>
        </View>
      </View>

      {/* Unified Start / Join Quick Actions Sheet */}
      <Modal
        visible={sheetOpen}
        transparent
        animationType="slide"
        onRequestClose={closeSheet}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={closeSheet}
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: palette.sheetBg,
                borderTopColor: palette.barTopEdge,
                paddingBottom: Math.max(insets.bottom, 18) + 12,
                shadowColor: isDark ? '#000000' : '#0F172A',
              },
            ]}
          >
            <View
              style={[
                styles.sheetHandle,
                {
                  backgroundColor: palette.wellBg,
                  borderTopColor: palette.wellHi,
                  borderBottomColor: palette.wellLo,
                },
              ]}
            />

            {fabMode === null ? (
              <>
                <View style={styles.sheetHeaderRow}>
                  <Text style={[styles.sheetTitle, { color: theme.text }]}>
                    Start or Join
                  </Text>
                  <TouchableOpacity
                    onPress={closeSheet}
                    hitSlop={6}
                    style={[
                      styles.sheetCircleBtn,
                      {
                        backgroundColor: palette.tileBg,
                        borderTopColor: palette.tileHi,
                        borderLeftColor: palette.tileHi,
                        borderBottomColor: palette.tileLo,
                        borderRightColor: palette.tileLo,
                        shadowColor: isDark ? '#000000' : '#0F172A',
                      },
                    ]}
                  >
                    <X size={18} color={theme.muted} />
                  </TouchableOpacity>
                </View>

                <View style={styles.tileGrid}>
                  <TouchableOpacity
                    style={[
                      styles.tile,
                      {
                        backgroundColor: palette.tileBg,
                        borderTopColor: palette.tileHi,
                        borderLeftColor: palette.tileHi,
                        borderBottomColor: palette.tileLo,
                        borderRightColor: palette.tileLo,
                        shadowColor: isDark ? '#000000' : '#0F172A',
                      },
                    ]}
                    onPress={() => void createRoom('PRIVATE')}
                    disabled={creatingRoom}
                    activeOpacity={0.82}
                  >
                    <View
                      style={[
                        styles.tileIcon,
                        {
                          backgroundColor: '#7C3AED22',
                          borderTopColor: palette.tileHi,
                          borderLeftColor: palette.tileHi,
                          borderBottomColor: palette.tileLo,
                          borderRightColor: palette.tileLo,
                        },
                      ]}
                    >
                      <Lock size={20} color="#8B5CF6" />
                    </View>
                    <Text style={[styles.tileTitle, { color: theme.text }]}>
                      {'New Private\nSession'}
                    </Text>
                    <Text style={[styles.tileSub, { color: theme.muted }]}>
                      One-on-one private room
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.tile,
                      {
                        backgroundColor: palette.tileBg,
                        borderTopColor: palette.tileHi,
                        borderLeftColor: palette.tileHi,
                        borderBottomColor: palette.tileLo,
                        borderRightColor: palette.tileLo,
                        shadowColor: isDark ? '#000000' : '#0F172A',
                      },
                    ]}
                    onPress={() => setFabMode('group')}
                    activeOpacity={0.82}
                  >
                    <View
                      style={[
                        styles.tileIcon,
                        {
                          backgroundColor: '#10B98122',
                          borderTopColor: palette.tileHi,
                          borderLeftColor: palette.tileHi,
                          borderBottomColor: palette.tileLo,
                          borderRightColor: palette.tileLo,
                        },
                      ]}
                    >
                      <Users size={20} color="#10B981" />
                    </View>
                    <Text style={[styles.tileTitle, { color: theme.text }]}>
                      {'Create\nGroup'}
                    </Text>
                    <Text style={[styles.tileSub, { color: theme.muted }]}>
                      Group chat room
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.tile,
                      {
                        backgroundColor: palette.tileBg,
                        borderTopColor: palette.tileHi,
                        borderLeftColor: palette.tileHi,
                        borderBottomColor: palette.tileLo,
                        borderRightColor: palette.tileLo,
                        shadowColor: isDark ? '#000000' : '#0F172A',
                      },
                    ]}
                    onPress={() => {
                      closeSheet();
                      router.push('/(tabs)/join');
                    }}
                    activeOpacity={0.82}
                  >
                    <View
                      style={[
                        styles.tileIcon,
                        {
                          backgroundColor: `${accent.hex}22`,
                          borderTopColor: palette.tileHi,
                          borderLeftColor: palette.tileHi,
                          borderBottomColor: palette.tileLo,
                          borderRightColor: palette.tileLo,
                        },
                      ]}
                    >
                      <Hash size={20} color={accent.hex} />
                    </View>
                    <Text style={[styles.tileTitle, { color: theme.text }]}>
                      {'Join with\nCode'}
                    </Text>
                    <Text style={[styles.tileSub, { color: theme.muted }]}>
                      Enter a room code
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.tile,
                      {
                        backgroundColor: palette.tileBg,
                        borderTopColor: palette.tileHi,
                        borderLeftColor: palette.tileHi,
                        borderBottomColor: palette.tileLo,
                        borderRightColor: palette.tileLo,
                        shadowColor: isDark ? '#000000' : '#0F172A',
                      },
                    ]}
                    onPress={() => setFabMode('broadcast')}
                    activeOpacity={0.82}
                  >
                    <View
                      style={[
                        styles.tileIcon,
                        {
                          backgroundColor: '#E11D4822',
                          borderTopColor: palette.tileHi,
                          borderLeftColor: palette.tileHi,
                          borderBottomColor: palette.tileLo,
                          borderRightColor: palette.tileLo,
                        },
                      ]}
                    >
                      <Radio size={20} color="#E11D48" />
                    </View>
                    <Text style={[styles.tileTitle, { color: theme.text }]}>
                      {'Broadcast\nRoom Live'}
                    </Text>
                    <Text style={[styles.tileSub, { color: theme.muted }]}>
                      Stream to audience
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : fabMode === 'group' ? (
              <>
                <View style={styles.sheetHeaderRow}>
                  <TouchableOpacity
                    onPress={() => setFabMode(null)}
                    hitSlop={6}
                    style={[
                      styles.sheetCircleBtn,
                      {
                        backgroundColor: palette.tileBg,
                        borderTopColor: palette.tileHi,
                        borderLeftColor: palette.tileHi,
                        borderBottomColor: palette.tileLo,
                        borderRightColor: palette.tileLo,
                        shadowColor: isDark ? '#000000' : '#0F172A',
                      },
                    ]}
                  >
                    <ChevronLeft size={19} color={theme.text} />
                  </TouchableOpacity>
                  <Text
                    style={[
                      styles.sheetTitle,
                      { color: theme.text, flex: 1, marginBottom: 0 },
                    ]}
                  >
                    Create Group
                  </Text>
                  <TouchableOpacity
                    onPress={closeSheet}
                    hitSlop={6}
                    style={[
                      styles.sheetCircleBtn,
                      {
                        backgroundColor: palette.tileBg,
                        borderTopColor: palette.tileHi,
                        borderLeftColor: palette.tileHi,
                        borderBottomColor: palette.tileLo,
                        borderRightColor: palette.tileLo,
                        shadowColor: isDark ? '#000000' : '#0F172A',
                      },
                    ]}
                  >
                    <X size={18} color={theme.muted} />
                  </TouchableOpacity>
                </View>
                <TextInput
                  style={[
                    styles.sheetInput,
                    {
                      backgroundColor: palette.wellBg,
                      color: theme.text,
                      borderTopColor: palette.wellHi,
                      borderLeftColor: palette.wellHi,
                      borderBottomColor: palette.wellLo,
                      borderRightColor: palette.wellLo,
                    },
                  ]}
                  placeholder="Group name"
                  placeholderTextColor={theme.muted}
                  value={newRoomName}
                  onChangeText={setNewRoomName}
                />
                <TouchableOpacity
                  style={[
                    styles.sheetBtn,
                    {
                      backgroundColor: accent.hex,
                      shadowColor: accent.hex,
                    },
                  ]}
                  onPress={() => void createRoom('GROUP')}
                  disabled={creatingRoom}
                  activeOpacity={0.85}
                >
                  {creatingRoom ? (
                    <ActivityIndicator color="#ffffff" />
                  ) : (
                    <Text style={styles.sheetBtnText}>Create Group</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <View style={styles.sheetHeaderRow}>
                  <TouchableOpacity
                    onPress={() => setFabMode(null)}
                    hitSlop={6}
                    style={[
                      styles.sheetCircleBtn,
                      {
                        backgroundColor: palette.tileBg,
                        borderTopColor: palette.tileHi,
                        borderLeftColor: palette.tileHi,
                        borderBottomColor: palette.tileLo,
                        borderRightColor: palette.tileLo,
                        shadowColor: isDark ? '#000000' : '#0F172A',
                      },
                    ]}
                  >
                    <ChevronLeft size={19} color={theme.text} />
                  </TouchableOpacity>
                  <Text
                    style={[
                      styles.sheetTitle,
                      { color: theme.text, flex: 1, marginBottom: 0 },
                    ]}
                  >
                    Broadcast Room
                  </Text>
                  <TouchableOpacity
                    onPress={closeSheet}
                    hitSlop={6}
                    style={[
                      styles.sheetCircleBtn,
                      {
                        backgroundColor: palette.tileBg,
                        borderTopColor: palette.tileHi,
                        borderLeftColor: palette.tileHi,
                        borderBottomColor: palette.tileLo,
                        borderRightColor: palette.tileLo,
                        shadowColor: isDark ? '#000000' : '#0F172A',
                      },
                    ]}
                  >
                    <X size={18} color={theme.muted} />
                  </TouchableOpacity>
                </View>
                <TextInput
                  style={[
                    styles.sheetInput,
                    {
                      backgroundColor: palette.wellBg,
                      color: theme.text,
                      borderTopColor: palette.wellHi,
                      borderLeftColor: palette.wellHi,
                      borderBottomColor: palette.wellLo,
                      borderRightColor: palette.wellLo,
                    },
                  ]}
                  placeholder="Room name"
                  placeholderTextColor={theme.muted}
                  value={newRoomName}
                  onChangeText={setNewRoomName}
                />
                <TextInput
                  style={[
                    styles.sheetInput,
                    {
                      backgroundColor: palette.wellBg,
                      color: theme.text,
                      borderTopColor: palette.wellHi,
                      borderLeftColor: palette.wellHi,
                      borderBottomColor: palette.wellLo,
                      borderRightColor: palette.wellLo,
                      marginTop: 10,
                    },
                  ]}
                  placeholder="Optional description"
                  placeholderTextColor={theme.muted}
                  value={newRoomNote}
                  onChangeText={setNewRoomNote}
                />
                <TouchableOpacity
                  style={[
                    styles.sheetBtn,
                    {
                      backgroundColor: '#E11D48',
                      shadowColor: '#E11D48',
                    },
                  ]}
                  onPress={() => void createRoom('BROADCAST')}
                  disabled={creatingRoom}
                  activeOpacity={0.85}
                >
                  {creatingRoom ? (
                    <ActivityIndicator color="#ffffff" />
                  ) : (
                    <Text style={styles.sheetBtnText}>Go Live</Text>
                  )}
                </TouchableOpacity>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  rootDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'transparent',
  },
  barShell: {
    borderTopWidth: 1,
    paddingTop: 6,
    paddingHorizontal: 8,
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 14,
    overflow: 'visible',
  },
  barLowerDepth: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '45%',
    opacity: 0.55,
  },
  saddleWrap: {
    position: 'absolute',
    top: -24,
    left: '50%',
    marginLeft: -64,
    width: 128,
    height: 26,
    alignItems: 'center',
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 54,
  },
  centerSpacer: {
    width: 72,
  },
  tabBtn: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  iconWrap: {
    position: 'relative',
    width: 44,
    height: 30,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconKeycapActive: {
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderRightWidth: 1,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 4,
    elevation: 3,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  tabLabel: {
    fontSize: 10.5,
    letterSpacing: 0.1,
  },
  fabAnchor: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  cradleRing: {
    padding: 5,
    borderRadius: 999,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 16,
  },
  fabButton: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderTopWidth: 1.2,
    borderLeftWidth: 1,
    borderColor: 'rgba(255,255,255,0.42)',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 14,
    elevation: 12,
  },
  fabHighlight: {
    position: 'absolute',
    top: -8,
    left: -6,
    width: 44,
    height: 36,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  fabCoreShade: {
    position: 'absolute',
    bottom: -10,
    right: -8,
    width: 44,
    height: 32,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.16)',
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    shadowOffset: { width: 0, height: -10 },
    shadowOpacity: 0.28,
    shadowRadius: 24,
    elevation: 18,
  },
  sheetHandle: {
    width: 42,
    height: 5,
    borderRadius: 3,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    alignSelf: 'center',
    marginBottom: 14,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
    gap: 10,
  },
  sheetCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 5,
    elevation: 3,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  tileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 6,
  },
  tile: {
    width: '47%',
    flexGrow: 1,
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
    gap: 9,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 5,
  },
  tileIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileTitle: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 18,
  },
  tileSub: {
    fontSize: 11.5,
  },
  sheetInput: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  sheetBtn: {
    marginTop: 14,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.34,
    shadowRadius: 10,
    elevation: 6,
  },
  sheetBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
});
