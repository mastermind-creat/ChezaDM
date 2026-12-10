import React, { useState } from 'react';
import {
  Alert,
  Dimensions,
  Linking,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { setItemAsync } from 'expo-secure-store';
import { useRouter } from 'expo-router';
import {
  AtSign,
  Bell,
  Camera,
  Check,
  ChevronLeft,
  Eye,
  EyeOff,
  MapPin,
  Mic,
  RefreshCw,
  Sparkles,
  User,
} from 'lucide-react-native';
import { useAuth } from '../../context/AuthContext';
import { getApiBase } from '@shared/services/apiClient';
import {
  useTheme,
  THEME_OPTIONS,
  ACCENT_OPTIONS,
  BACKDROP_OPTIONS,
  type AppTheme,
} from '../../context/ThemeContext';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function getInitials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();
}

/** Convert a hex colour + alpha to an rgba() string. */
function withOpacity(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const expanded =
    h.length === 3
      ? `${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`
      : h;
  const v = parseInt(expanded, 16);
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${alpha})`;
}

const API_BASE = getApiBase() || (process.env.EXPO_PUBLIC_API_URL ?? '');

const TABS = ['Account', 'Alerts', 'Permissions', 'Style'] as const;
type Tab = (typeof TABS)[number];

// ---------------------------------------------------------------------------
// Section header helper (matches web Settings appearance labels)
// ---------------------------------------------------------------------------
function SectionHeader({ title, accentHex }: { title: string; accentHex: string }) {
  return (
    <Text
      style={{
        color: accentHex,
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 1,
        textTransform: 'uppercase',
        marginBottom: 12,
        marginTop: 4,
      }}
    >
      {title}
    </Text>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------
export default function SettingsScreen() {
  const router = useRouter();
  const { user, token } = useAuth();

  // Fix 3 — wire ThemeContext at the top of the component
  const { accent, theme, backdrop, setAccent, setTheme, setBackdrop } = useTheme();

  const { width: screenWidth } = Dimensions.get('window');

  // ── Profile fields ──────────────────────────────────────────────────────
  const [name, setName] = useState(user?.name ?? '');
  const [username, setUsername] = useState(user?.username ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [location, setLocation] = useState(user?.location ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [vibe, setVibe] = useState(user?.vibe ?? '');

  // ── Upgrade (anonymous → registered) ───────────────────────────────────
  const [upgradeUsername, setUpgradeUsername] = useState('');
  const [upgradePassword, setUpgradePassword] = useState('');
  const [showUpgradePassword, setShowUpgradePassword] = useState(false);

  // ── Tabs & navigation ───────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<Tab>('Account');

  // ── Alerts (local only) ─────────────────────────────────────────────────
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [quietHours, setQuietHours] = useState(false);
  const [messagePreviews, setMessagePreviews] = useState(true);

  // ── Unsaved-changes detection ───────────────────────────────────────────
  const hasUnsavedChanges =
    name !== (user?.name ?? '') ||
    username !== (user?.username ?? '') ||
    email !== (user?.email ?? '') ||
    phone !== (user?.phone ?? '') ||
    location !== (user?.location ?? '') ||
    bio !== (user?.bio ?? '') ||
    vibe !== (user?.vibe ?? '');

  // ── Handlers ────────────────────────────────────────────────────────────
  async function handleSaveAll() {
    if (!hasUnsavedChanges) return;
    try {
      const res = await fetch(`${API_BASE}/api/users/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token ?? ''}`,
        },
        body: JSON.stringify({ name, username, email, phone, location, bio, vibe }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        Alert.alert('Error', data.error ?? 'Could not update profile.');
        return;
      }
      await setItemAsync(
        'chezadm_user',
        JSON.stringify({ ...user, name, username, email, phone, location, bio, vibe }),
      );
      Alert.alert('Saved', 'Profile updated.');
    } catch {
      Alert.alert('Error', 'Network error. Please try again.');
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
    try {
      const res = await fetch(`${API_BASE}/api/auth/upgrade`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token ?? ''}`,
        },
        body: JSON.stringify({
          username: cleanUsername,
          password: upgradePassword,
          name: name.trim() || user?.name,
        }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        Alert.alert('Error', data.error ?? 'Failed to save account.');
        return;
      }
      const meRes = await fetch(`${API_BASE}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token ?? ''}` },
      });
      if (meRes.ok) {
        const meData = (await meRes.json()) as { user?: Record<string, unknown> };
        const mergedUser = { ...user, ...(meData.user ?? {}) };
        await setItemAsync('chezadm_user', JSON.stringify(mergedUser));
      }
      Alert.alert('Account saved', 'Your account has been saved.');
      setUpgradeUsername('');
      setUpgradePassword('');
    } catch {
      Alert.alert('Error', 'Network error. Please try again.');
    }
  }

  // ── Render helpers ───────────────────────────────────────────────────────
  function renderHeader() {
    return (
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={8} style={styles.headerBack}>
          <ChevronLeft size={24} color={theme.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Settings</Text>
        <TouchableOpacity onPress={handleSaveAll} hitSlop={8} style={styles.headerSaveBtn}>
          <Text
            style={[
              styles.headerSaveText,
              { color: hasUnsavedChanges ? accent.hex : theme.muted },
            ]}
          >
            {hasUnsavedChanges ? 'Save' : 'Done'}
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  function renderProfileBanner() {
    const displayName = user?.name ?? 'ChezaDM User';
    const avatarUrl = user?.avatarUrl;

    return (
      <View style={[styles.profileBanner, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <TouchableOpacity
          onPress={() => Alert.alert('Avatar', 'Avatar upload coming soon')}
          activeOpacity={0.8}
        >
          {avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={styles.avatarImg} contentFit="cover" />
          ) : (
            <View style={[styles.avatarFallback, { backgroundColor: accent.hex }]}>
              <Text style={styles.avatarInitials}>{getInitials(displayName)}</Text>
            </View>
          )}
        </TouchableOpacity>

        <View style={styles.profileInfo}>
          <Text style={[styles.profileName, { color: theme.text }]}>{displayName}</Text>
          <Text style={[styles.profileUsername, { color: theme.muted }]}>
            {user?.username ? `@${user.username}` : ''}
          </Text>
          {user?.isAnonymous && (
            <View style={styles.guestBadge}>
              <Text style={styles.guestBadgeText}>Guest</Text>
            </View>
          )}
        </View>

        <View style={[styles.userIdChip, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.userIdText, { color: theme.muted }]}>
            {(user?.id ?? '').slice(0, 8)}
          </Text>
        </View>
      </View>
    );
  }

  function renderTabBar() {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[styles.tabRow, { backgroundColor: theme.card, borderBottomColor: theme.border }]}
        contentContainerStyle={styles.tabRowContent}
      >
        {TABS.map((tab) => (
          <TouchableOpacity
            key={tab}
            onPress={() => setActiveTab(tab)}
            style={[
              styles.tabPill,
              {
                backgroundColor: activeTab === tab ? accent.hex : theme.card,
                borderColor: activeTab === tab ? accent.hex : theme.border,
              },
            ]}
            activeOpacity={0.75}
          >
            <Text
              style={[
                styles.tabPillText,
                { color: activeTab === tab ? '#ffffff' : theme.muted },
              ]}
            >
              {tab}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    );
  }

  // ── Tab 1: Account ───────────────────────────────────────────────────────
  function renderAccount() {
    const cardStyle = { backgroundColor: theme.card, borderColor: theme.border };
    const textStyle = { color: theme.text };
    const mutedStyle = { color: theme.muted };
    const inputStyle = {
      backgroundColor: theme.card,
      borderColor: theme.border,
      color: theme.text,
    };

    return (
      <View style={styles.section}>
        {user?.isAnonymous && (
          <View style={[styles.card, cardStyle]}>
            <Text style={[styles.cardTitle, textStyle]}>Save Account</Text>
            <Text style={[styles.cardSubtitle, mutedStyle]}>
              Add username + password to keep your rooms across installs.
            </Text>

            <View style={[styles.inputRow, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <AtSign size={16} color={theme.muted} style={styles.inputIcon} />
              <TextInput
                style={[styles.textInputWithIcon, { color: theme.text }]}
                placeholder="Choose username"
                placeholderTextColor={theme.muted}
                autoCapitalize="none"
                value={upgradeUsername}
                onChangeText={setUpgradeUsername}
              />
            </View>

            <View style={[styles.inputRow, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <TextInput
                style={[styles.textInputWithIcon, { flex: 1, color: theme.text }]}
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
                  <EyeOff size={16} color={theme.muted} />
                ) : (
                  <Eye size={16} color={theme.muted} />
                )}
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: accent.hex }]}
              onPress={handleUpgrade}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryBtnText}>Save Account</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={[styles.card, cardStyle]}>
          <Text style={[styles.sectionLabel, mutedStyle]}>Identity &amp; Contact</Text>

          <Text style={[styles.fieldLabel, mutedStyle]}>Display name</Text>
          <TextInput
            style={[styles.textInput, inputStyle]}
            value={name}
            onChangeText={setName}
            placeholder="Nickname"
            placeholderTextColor={theme.muted}
          />

          {!user?.isAnonymous && (
            <>
              <Text style={[styles.fieldLabel, mutedStyle]}>Username</Text>
              <View style={[styles.inputRow, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <AtSign size={16} color={theme.muted} style={styles.inputIcon} />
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

          <Text style={[styles.fieldLabel, mutedStyle]}>Email</Text>
          <TextInput
            style={[styles.textInput, inputStyle]}
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={theme.muted}
            keyboardType="email-address"
            autoCapitalize="none"
          />

          <Text style={[styles.fieldLabel, mutedStyle]}>Phone</Text>
          <TextInput
            style={[styles.textInput, inputStyle]}
            value={phone}
            onChangeText={setPhone}
            placeholder="+1 234 567 8900"
            placeholderTextColor={theme.muted}
            keyboardType="phone-pad"
          />

          <Text style={[styles.fieldLabel, mutedStyle]}>Location</Text>
          <View style={[styles.inputRow, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <MapPin size={16} color={theme.muted} style={styles.inputIcon} />
            <TextInput
              style={[styles.textInputWithIcon, { color: theme.text }]}
              value={location}
              onChangeText={setLocation}
              placeholder="City, Country"
              placeholderTextColor={theme.muted}
            />
          </View>

          <Text style={[styles.fieldLabel, mutedStyle]}>Bio</Text>
          <TextInput
            style={[styles.textInput, styles.multilineInput, inputStyle]}
            value={bio}
            onChangeText={setBio}
            placeholder="Tell people about yourself…"
            placeholderTextColor={theme.muted}
            multiline
            numberOfLines={3}
          />

          <Text style={[styles.fieldLabel, mutedStyle]}>Vibe / status</Text>
          <View style={[styles.inputRow, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Sparkles size={16} color={theme.muted} style={styles.inputIcon} />
            <TextInput
              style={[styles.textInputWithIcon, { color: theme.text }]}
              value={vibe}
              onChangeText={setVibe}
              placeholder="What's your vibe?"
              placeholderTextColor={theme.muted}
            />
          </View>
        </View>
      </View>
    );
  }

  // ── Tab 2: Alerts ────────────────────────────────────────────────────────
  function renderAlerts() {
    const cardStyle = { backgroundColor: theme.card, borderColor: theme.border };
    const textStyle = { color: theme.text };
    const dividerStyle = { backgroundColor: theme.border };

    return (
      <View style={styles.section}>
        <View style={[styles.card, cardStyle]}>
          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, textStyle]}>In-app sounds</Text>
            <Switch
              value={soundEnabled}
              onValueChange={setSoundEnabled}
              thumbColor="#ffffff"
              trackColor={{ false: theme.border, true: accent.hex }}
            />
          </View>
          <View style={[styles.divider, dividerStyle]} />
          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, textStyle]}>Quiet Hours</Text>
            <Switch
              value={quietHours}
              onValueChange={setQuietHours}
              thumbColor="#ffffff"
              trackColor={{ false: theme.border, true: accent.hex }}
            />
          </View>
          <View style={[styles.divider, dividerStyle]} />
          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, textStyle]}>Message previews</Text>
            <Switch
              value={messagePreviews}
              onValueChange={setMessagePreviews}
              thumbColor="#ffffff"
              trackColor={{ false: theme.border, true: accent.hex }}
            />
          </View>
        </View>

        <View style={[styles.card, styles.infoCard]}>
          <Text style={styles.infoCardText}>
            Push notifications require re-opening the app after granting permission in Android Settings.
          </Text>
        </View>

        <TouchableOpacity
          style={[styles.outlineBtn, { borderColor: accent.hex }]}
          onPress={() => Linking.openSettings()}
          activeOpacity={0.85}
        >
          <Text style={[styles.outlineBtnText, { color: accent.hex }]}>
            Open Notification Settings
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Tab 3: Permissions ───────────────────────────────────────────────────
  function renderPermissions() {
    type PermRow = { icon: React.ReactNode; label: string };
    const rows: PermRow[] = [
      { icon: <Bell size={18} color={theme.muted} />, label: 'Notifications' },
      { icon: <Camera size={18} color={theme.muted} />, label: 'Camera' },
      { icon: <Mic size={18} color={theme.muted} />, label: 'Microphone' },
    ];

    const cardStyle = { backgroundColor: theme.card, borderColor: theme.border };
    const textStyle = { color: theme.text };
    const mutedStyle = { color: theme.muted };

    return (
      <View style={styles.section}>
        <View style={[styles.card, cardStyle]}>
          {rows.map((row, idx) => (
            <React.Fragment key={row.label}>
              {idx > 0 && <View style={[styles.divider, { backgroundColor: theme.border }]} />}
              <View style={styles.permRow}>
                <View style={styles.permLeft}>
                  {row.icon}
                  <Text style={[styles.permLabel, textStyle]}>{row.label}</Text>
                </View>
                <TouchableOpacity
                  style={[
                    styles.openSettingsBtn,
                    { backgroundColor: theme.card, borderColor: theme.border },
                  ]}
                  onPress={() => Linking.openSettings()}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.openSettingsText, { color: accent.hex }]}>
                    Open Settings
                  </Text>
                </TouchableOpacity>
              </View>
            </React.Fragment>
          ))}
        </View>

        <Text style={[styles.permInfoText, mutedStyle]}>
          Grant permissions in Android Settings → Apps → ChezaDM.
        </Text>
      </View>
    );
  }

  // ── Tab 4: Style — exact web match ───────────────────────────────────────
  function renderStyle() {
    // Fix 2C — tile widths
    const tileGap = 8;
    const sidePad = 16;
    const availableWidth = screenWidth - sidePad * 2;
    const themeTileWidth = (availableWidth - tileGap * 2) / 3;
    const accentTileWidth = (availableWidth - tileGap * 3) / 4;
    const backdropSwatchWidth = (availableWidth - tileGap * 2) / 3;

    return (
      <View style={styles.section}>
        {/* Live preview strip */}
        <View
          style={{
            backgroundColor: theme.card,
            borderRadius: 16,
            padding: 14,
            marginBottom: 4,
            borderWidth: 1,
            borderColor: theme.border,
          }}
        >
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8, alignItems: 'flex-end' }}>
            <View style={{ backgroundColor: theme.bg, borderRadius: 12, padding: 10, borderWidth: 1, borderColor: theme.border }}>
              <Text style={{ color: theme.text, fontSize: 13 }}>Hey! 👋</Text>
            </View>
            <View style={{ backgroundColor: accent.hex, borderRadius: 12, padding: 10 }}>
              <Text style={{ color: '#ffffff', fontSize: 13 }}>Looks great! 🔥</Text>
            </View>
          </View>
          <Text style={{ color: theme.muted, fontSize: 11, textAlign: 'center' }}>
            {accent.label} · {theme.label}
          </Text>
        </View>

        {/* Fix 2C — Theme grid: 3 columns */}
        <SectionHeader title="Theme" accentHex={accent.hex} />
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 20,
          }}
        >
          {THEME_OPTIONS.map((opt) => {
            const isSelected = theme.id === opt.id;
            return (
              <TouchableOpacity
                key={opt.id}
                activeOpacity={0.8}
                onPress={() => setTheme(opt.id as AppTheme)}
                style={{
                  width: themeTileWidth,
                  height: 80,
                  borderRadius: 16,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: isSelected
                    ? withOpacity(accent.hex, 0.12)
                    : opt.card,
                  borderWidth: isSelected ? 2 : 1,
                  borderColor: isSelected ? accent.hex : opt.border,
                  // Ensure tile is never transparent
                  overflow: 'hidden',
                }}
              >
                <Text style={{ fontSize: 20 }}>{opt.icon}</Text>
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '700',
                    marginTop: 6,
                    color: isSelected ? accent.hex : opt.text,
                    textAlign: 'center',
                  }}
                  numberOfLines={1}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Fix 2D — Accent grid: 4 columns */}
        <SectionHeader title="Accent Color" accentHex={accent.hex} />
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 20,
          }}
        >
          {ACCENT_OPTIONS.map((opt) => {
            const isSelected = accent.id === opt.id;
            return (
              <TouchableOpacity
                key={opt.id}
                activeOpacity={0.85}
                onPress={() => setAccent(opt.id)}
                style={{
                  width: accentTileWidth,
                  height: 72,
                  borderRadius: 16,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: isSelected ? withOpacity(opt.hex, 0.1) : theme.card,
                  borderWidth: isSelected ? 2 : 1,
                  borderColor: isSelected ? opt.hex : theme.border,
                }}
              >
                {/* Color circle with optional check icon */}
                <View
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 14,
                    backgroundColor: opt.hex,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {isSelected && <Check size={14} color="#ffffff" strokeWidth={3} />}
                </View>
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '700',
                    textAlign: 'center',
                    marginTop: 6,
                    color: isSelected ? opt.hex : theme.text,
                  }}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Fix 2E — Chat Backdrop grid: 3 columns */}
        <SectionHeader title="Chat Backdrop" accentHex={accent.hex} />
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 20,
          }}
        >
          {BACKDROP_OPTIONS.map((opt) => {
            const isSelected = backdrop.id === opt.id;
            return (
              <TouchableOpacity
                key={opt.id}
                activeOpacity={0.8}
                onPress={() => setBackdrop(opt.id)}
                style={{
                  width: backdropSwatchWidth,
                  height: 70,
                  borderRadius: 12,
                  overflow: 'hidden',
                  borderWidth: isSelected ? 2 : 1,
                  borderColor: isSelected ? accent.hex : theme.border,
                }}
              >
                {/* Two-tone preview */}
                <View style={{ flex: 1, flexDirection: 'column' }}>
                  <View style={{ flex: 1, backgroundColor: opt.color1 }} />
                  <View style={{ flex: 1, backgroundColor: opt.color2 ?? opt.color1 }} />
                </View>
                {/* Label overlay */}
                <View
                  style={{
                    position: 'absolute',
                    bottom: 0,
                    left: 0,
                    right: 0,
                    paddingBottom: 4,
                    alignItems: 'center',
                  }}
                >
                  <Text
                    style={{
                      color: '#ffffff',
                      fontSize: 10,
                      fontWeight: '700',
                      textAlign: 'center',
                      textShadowColor: 'rgba(0,0,0,0.6)',
                      textShadowOffset: { width: 0, height: 1 },
                      textShadowRadius: 2,
                    }}
                  >
                    {opt.label}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Fix 2F — App info */}
        <View
          style={{
            backgroundColor: theme.card,
            borderRadius: 16,
            padding: 16,
            borderWidth: 1,
            borderColor: theme.border,
            gap: 10,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 12, color: theme.muted }}>ChezaDM v1.0.2</Text>
            <Text style={{ fontSize: 11, color: theme.muted, fontFamily: 'monospace' }}>Build 3</Text>
          </View>
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 }}
            onPress={() => Alert.alert('Up to date', 'You are on the latest version.')}
            activeOpacity={0.75}
          >
            <RefreshCw size={14} color={accent.hex} />
            <Text style={{ color: theme.text, fontSize: 14, fontWeight: '500' }}>Check for updates</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // ── Compose ──────────────────────────────────────────────────────────────
  function renderTabContent() {
    switch (activeTab) {
      case 'Account':
        return renderAccount();
      case 'Alerts':
        return renderAlerts();
      case 'Permissions':
        return renderPermissions();
      case 'Style':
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
      {renderProfileBanner()}
      {renderTabBar()}
      <ScrollView
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {renderTabContent()}
      </ScrollView>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Static styles — no dynamic theme values here (Fix 3: use inline styles instead)
// ---------------------------------------------------------------------------
const styles = StyleSheet.create({
  container: {
    flex: 1,
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerBack: {
    width: 40,
    alignItems: 'flex-start',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '700',
  },
  headerSaveBtn: {
    width: 56,
    alignItems: 'flex-end',
  },
  headerSaveText: {
    fontSize: 15,
    fontWeight: '600',
  },

  // Profile banner
  profileBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 12,
  },
  avatarImg: {
    width: 56,
    height: 56,
    borderRadius: 28,
  },
  avatarFallback: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '700',
  },
  profileInfo: {
    flex: 1,
  },
  profileName: {
    fontSize: 15,
    fontWeight: '700',
  },
  profileUsername: {
    fontSize: 13,
    marginTop: 2,
  },
  guestBadge: {
    marginTop: 4,
    backgroundColor: 'rgba(245,158,11,0.15)',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.3)',
  },
  guestBadgeText: {
    color: '#F59E0B',
    fontSize: 11,
    fontWeight: '600',
  },
  userIdChip: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
  },
  userIdText: {
    fontSize: 11,
    fontFamily: 'monospace',
  },

  // Fix 1 — Tab bar: alignItems: 'center' and flexDirection: 'row' on content
  tabRow: {
    flexShrink: 0,
    maxHeight: 52,
    borderBottomWidth: 1,
  },
  tabRowContent: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  // Fix 1 — each pill uses alignSelf: 'flex-start' so it doesn't stretch
  tabPill: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 20,
    marginRight: 6,
    alignSelf: 'flex-start',
    borderWidth: 1,
  },
  tabPillText: {
    fontSize: 13,
    fontWeight: '600',
  },

  // Body
  body: {
    flex: 1,
    minHeight: 0,
  },
  bodyContent: {
    paddingBottom: 48,
  },

  // Section + card
  section: {
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 12,
  },
  card: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    marginBottom: 12,
    gap: 10,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  cardSubtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 4,
  },

  // Inputs
  textInput: {
    borderRadius: 10,
    borderWidth: 1,
    fontSize: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 4,
  },
  multilineInput: {
    minHeight: 72,
    textAlignVertical: 'top',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    marginBottom: 4,
    gap: 8,
  },
  inputIcon: {
    flexShrink: 0,
  },
  textInputWithIcon: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 10,
  },
  eyeBtn: {
    paddingLeft: 8,
  },

  // Buttons
  primaryBtn: {
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 4,
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  outlineBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 13,
    alignItems: 'center',
    marginBottom: 12,
  },
  outlineBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },

  // Switch rows
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  switchLabel: {
    fontSize: 14,
    fontWeight: '500',
  },
  divider: {
    height: 1,
    marginVertical: 4,
  },

  // Info card
  infoCard: {
    backgroundColor: 'rgba(0,123,255,0.07)',
    borderColor: 'rgba(0,123,255,0.2)',
  },
  infoCardText: {
    color: '#64748B',
    fontSize: 13,
    lineHeight: 18,
  },

  // Permissions tab
  permRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  permLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  permLabel: {
    fontSize: 14,
    fontWeight: '500',
  },
  openSettingsBtn: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
  },
  openSettingsText: {
    fontSize: 12,
    fontWeight: '600',
  },
  permInfoText: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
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
});
