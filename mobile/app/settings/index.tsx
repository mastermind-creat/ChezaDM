import React, { useState } from 'react';
import {
  Alert,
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
  ChevronLeft,
  Eye,
  EyeOff,
  MapPin,
  Mic,
  Sparkles,
  User,
} from 'lucide-react-native';
import { useAuth } from '../../context/AuthContext';
import { getApiBase } from '@shared/services/apiClient';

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

const API_BASE = getApiBase() || (process.env.EXPO_PUBLIC_API_URL ?? '');

const TABS = ['Account', 'Alerts', 'Permissions', 'Style'] as const;
type Tab = (typeof TABS)[number];

const ACCENT_OPTIONS: { hex: string; label: string }[] = [
  { hex: '#007BFF', label: 'Blue' },
  { hex: '#10B981', label: 'Emerald' },
  { hex: '#F97316', label: 'Orange' },
  { hex: '#E11D48', label: 'Rose' },
  { hex: '#8B5CF6', label: 'Purple' },
];

const THEME_OPTIONS = ['Dark', 'AMOLED', 'Light'] as const;

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------
export default function SettingsScreen() {
  const router = useRouter();
  const { user, token } = useAuth();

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

  // ── Style (local only) ──────────────────────────────────────────────────
  const [themeName, setThemeName] = useState<string>('Dark');
  const [accentHex, setAccentHex] = useState<string>('#007BFF');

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
      await setItemAsync('chezadm_user', JSON.stringify({ ...user, name, username, email, phone, location, bio, vibe }));
      Alert.alert('Saved', 'Profile updated.');
    } catch {
      Alert.alert('Error', 'Network error. Please try again.');
    }
  }

  async function handleUpgrade() {
    const cleanUsername = upgradeUsername.trim().replace(/^@+/, '');
    if (!/^[a-zA-Z0-9._-]{3,24}$/.test(cleanUsername)) {
      Alert.alert('Invalid username', 'Username must be 3-24 characters: letters, numbers, ., _, or -.');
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
        body: JSON.stringify({ username: cleanUsername, password: upgradePassword, name: name.trim() || user?.name }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        Alert.alert('Error', data.error ?? 'Failed to save account.');
        return;
      }
      // Re-fetch /api/auth/me and update SecureStore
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
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={8} style={styles.headerBack}>
          <ChevronLeft size={24} color="#ffffff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Settings</Text>
        <TouchableOpacity
          onPress={handleSaveAll}
          hitSlop={8}
          style={styles.headerSaveBtn}
        >
          <Text style={[styles.headerSaveText, hasUnsavedChanges && styles.headerSaveActive]}>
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
      <View style={styles.profileBanner}>
        <TouchableOpacity
          onPress={() => Alert.alert('Avatar', 'Avatar upload coming soon')}
          activeOpacity={0.8}
        >
          {avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={styles.avatarImg} contentFit="cover" />
          ) : (
            <View style={styles.avatarFallback}>
              <Text style={styles.avatarInitials}>{getInitials(displayName)}</Text>
            </View>
          )}
        </TouchableOpacity>

        <View style={styles.profileInfo}>
          <Text style={styles.profileName}>{displayName}</Text>
          <Text style={styles.profileUsername}>
            {user?.username ? `@${user.username}` : ''}
          </Text>
          {user?.isAnonymous && (
            <View style={styles.guestBadge}>
              <Text style={styles.guestBadgeText}>Guest</Text>
            </View>
          )}
        </View>

        {/* User ID chip */}
        <View style={styles.userIdChip}>
          <Text style={styles.userIdText}>{(user?.id ?? '').slice(0, 8)}</Text>
        </View>
      </View>
    );
  }

  function renderTabBar() {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabRow}
        contentContainerStyle={styles.tabRowContent}
      >
        {TABS.map((tab) => (
          <TouchableOpacity
            key={tab}
            onPress={() => setActiveTab(tab)}
            style={[styles.tabPill, activeTab === tab && styles.tabPillActive]}
            activeOpacity={0.75}
          >
            <Text style={[styles.tabPillText, activeTab === tab && styles.tabPillTextActive]}>
              {tab}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    );
  }

  // ── Tab 1: Account ───────────────────────────────────────────────────────
  function renderAccount() {
    return (
      <View style={styles.section}>
        {/* Guest upgrade card */}
        {user?.isAnonymous && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Save Account</Text>
            <Text style={styles.cardSubtitle}>
              Add username + password to keep your rooms across installs.
            </Text>

            <View style={styles.inputRow}>
              <AtSign size={16} color="#64748B" style={styles.inputIcon} />
              <TextInput
                style={styles.textInputWithIcon}
                placeholder="Choose username"
                placeholderTextColor="#64748B"
                autoCapitalize="none"
                value={upgradeUsername}
                onChangeText={setUpgradeUsername}
              />
            </View>

            <View style={styles.inputRow}>
              <TextInput
                style={[styles.textInputWithIcon, { flex: 1 }]}
                placeholder="Password (6+ chars)"
                placeholderTextColor="#64748B"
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
                  <EyeOff size={16} color="#64748B" />
                ) : (
                  <Eye size={16} color="#64748B" />
                )}
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.primaryBtn} onPress={handleUpgrade} activeOpacity={0.85}>
              <Text style={styles.primaryBtnText}>Save Account</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Identity & Contact */}
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>Identity &amp; Contact</Text>

          <Text style={styles.fieldLabel}>Display name</Text>
          <TextInput
            style={styles.textInput}
            value={name}
            onChangeText={setName}
            placeholder="Nickname"
            placeholderTextColor="#64748B"
          />

          {!user?.isAnonymous && (
            <>
              <Text style={styles.fieldLabel}>Username</Text>
              <View style={styles.inputRow}>
                <AtSign size={16} color="#64748B" style={styles.inputIcon} />
                <TextInput
                  style={styles.textInputWithIcon}
                  value={username}
                  onChangeText={setUsername}
                  placeholder="username"
                  placeholderTextColor="#64748B"
                  autoCapitalize="none"
                />
              </View>
            </>
          )}

          <Text style={styles.fieldLabel}>Email</Text>
          <TextInput
            style={styles.textInput}
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor="#64748B"
            keyboardType="email-address"
            autoCapitalize="none"
          />

          <Text style={styles.fieldLabel}>Phone</Text>
          <TextInput
            style={styles.textInput}
            value={phone}
            onChangeText={setPhone}
            placeholder="+1 234 567 8900"
            placeholderTextColor="#64748B"
            keyboardType="phone-pad"
          />

          <Text style={styles.fieldLabel}>Location</Text>
          <View style={styles.inputRow}>
            <MapPin size={16} color="#64748B" style={styles.inputIcon} />
            <TextInput
              style={styles.textInputWithIcon}
              value={location}
              onChangeText={setLocation}
              placeholder="City, Country"
              placeholderTextColor="#64748B"
            />
          </View>

          <Text style={styles.fieldLabel}>Bio</Text>
          <TextInput
            style={[styles.textInput, styles.multilineInput]}
            value={bio}
            onChangeText={setBio}
            placeholder="Tell people about yourself…"
            placeholderTextColor="#64748B"
            multiline
            numberOfLines={3}
          />

          <Text style={styles.fieldLabel}>Vibe / status</Text>
          <View style={styles.inputRow}>
            <Sparkles size={16} color="#64748B" style={styles.inputIcon} />
            <TextInput
              style={styles.textInputWithIcon}
              value={vibe}
              onChangeText={setVibe}
              placeholder="What's your vibe?"
              placeholderTextColor="#64748B"
            />
          </View>
        </View>
      </View>
    );
  }

  // ── Tab 2: Alerts ────────────────────────────────────────────────────────
  function renderAlerts() {
    return (
      <View style={styles.section}>
        <View style={styles.card}>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>In-app sounds</Text>
            <Switch
              value={soundEnabled}
              onValueChange={setSoundEnabled}
              thumbColor="#ffffff"
              trackColor={{ false: '#1B273E', true: '#007BFF' }}
            />
          </View>
          <View style={styles.divider} />
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Quiet Hours</Text>
            <Switch
              value={quietHours}
              onValueChange={setQuietHours}
              thumbColor="#ffffff"
              trackColor={{ false: '#1B273E', true: '#007BFF' }}
            />
          </View>
          <View style={styles.divider} />
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Message previews</Text>
            <Switch
              value={messagePreviews}
              onValueChange={setMessagePreviews}
              thumbColor="#ffffff"
              trackColor={{ false: '#1B273E', true: '#007BFF' }}
            />
          </View>
        </View>

        <View style={[styles.card, styles.infoCard]}>
          <Text style={styles.infoCardText}>
            Push notifications require re-opening the app after granting permission in Android Settings.
          </Text>
        </View>

        <TouchableOpacity
          style={styles.outlineBtn}
          onPress={() => Linking.openSettings()}
          activeOpacity={0.85}
        >
          <Text style={styles.outlineBtnText}>Open Notification Settings</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Tab 3: Permissions ───────────────────────────────────────────────────
  function renderPermissions() {
    type PermRow = { icon: React.ReactNode; label: string };
    const rows: PermRow[] = [
      { icon: <Bell size={18} color="#64748B" />, label: 'Notifications' },
      { icon: <Camera size={18} color="#64748B" />, label: 'Camera' },
      { icon: <Mic size={18} color="#64748B" />, label: 'Microphone' },
    ];

    return (
      <View style={styles.section}>
        <View style={styles.card}>
          {rows.map((row, idx) => (
            <React.Fragment key={row.label}>
              {idx > 0 && <View style={styles.divider} />}
              <View style={styles.permRow}>
                <View style={styles.permLeft}>
                  {row.icon}
                  <Text style={styles.permLabel}>{row.label}</Text>
                </View>
                <TouchableOpacity
                  style={styles.openSettingsBtn}
                  onPress={() => Linking.openSettings()}
                  activeOpacity={0.8}
                >
                  <Text style={styles.openSettingsText}>Open Settings</Text>
                </TouchableOpacity>
              </View>
            </React.Fragment>
          ))}
        </View>

        <Text style={styles.permInfoText}>
          Grant permissions in Android Settings → Apps → ChezaDM.
        </Text>
      </View>
    );
  }

  // ── Tab 4: Style ─────────────────────────────────────────────────────────
  function renderStyle() {
    return (
      <View style={styles.section}>
        {/* Theme */}
        <View style={styles.card}>
          <Text style={styles.fieldLabel}>App theme</Text>
          <View style={styles.pillRow}>
            {THEME_OPTIONS.map((t) => (
              <TouchableOpacity
                key={t}
                style={[styles.themePill, themeName === t && styles.themePillActive]}
                onPress={() => setThemeName(t)}
                activeOpacity={0.8}
              >
                <Text style={[styles.themePillText, themeName === t && styles.themePillTextActive]}>
                  {t}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Accent color */}
        <View style={styles.card}>
          <Text style={styles.fieldLabel}>Accent color</Text>
          <View style={styles.accentRow}>
            {ACCENT_OPTIONS.map((opt) => (
              <TouchableOpacity
                key={opt.hex}
                onPress={() => setAccentHex(opt.hex)}
                activeOpacity={0.85}
                style={[
                  styles.accentCircle,
                  { backgroundColor: opt.hex },
                  accentHex === opt.hex && styles.accentCircleSelected,
                ]}
              />
            ))}
          </View>
        </View>

        {/* App version */}
        <View style={styles.card}>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Version</Text>
            <Text style={styles.mutedText}>ChezaDM v1.0.2 · Build 3</Text>
          </View>
          <View style={styles.divider} />
          <TouchableOpacity
            style={styles.switchRow}
            onPress={() => Alert.alert('Updates', 'You are on the latest version.')}
            activeOpacity={0.75}
          >
            <Text style={styles.switchLabel}>Check for updates</Text>
            <Text style={styles.accentLink}>Check</Text>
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
      <SafeAreaView style={styles.container}>
        <View style={styles.emptyState}>
          <User size={40} color="#64748B" />
          <Text style={styles.emptyText}>Not logged in</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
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
// Styles
// ---------------------------------------------------------------------------
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0f1e',
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1B273E',
  },
  headerBack: {
    width: 40,
    alignItems: 'flex-start',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '700',
  },
  headerSaveBtn: {
    width: 56,
    alignItems: 'flex-end',
  },
  headerSaveText: {
    color: '#64748B',
    fontSize: 15,
    fontWeight: '600',
  },
  headerSaveActive: {
    color: '#007BFF',
  },

  // Profile banner
  profileBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#0B111E',
    borderBottomWidth: 1,
    borderBottomColor: '#1B273E',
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
    backgroundColor: '#007BFF',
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
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  profileUsername: {
    color: '#64748B',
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
    backgroundColor: '#131C2E',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: '#1B273E',
  },
  userIdText: {
    color: '#64748B',
    fontSize: 11,
    fontFamily: 'monospace',
  },

  // Tab bar
  tabRow: {
    flexShrink: 0,
    backgroundColor: '#0B111E',
    borderBottomWidth: 1,
    borderBottomColor: '#1B273E',
  },
  tabRowContent: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  tabPill: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: '#131C2E',
    marginRight: 6,
  },
  tabPillActive: {
    backgroundColor: '#007BFF',
  },
  tabPillText: {
    color: '#64748B',
    fontSize: 13,
    fontWeight: '600',
  },
  tabPillTextActive: {
    color: '#ffffff',
  },

  // Body
  body: {
    flex: 1,
  },
  bodyContent: {
    paddingBottom: 32,
  },

  // Section + card
  section: {
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 12,
  },
  card: {
    backgroundColor: '#0B111E',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#1B273E',
    marginBottom: 12,
    gap: 10,
  },
  cardTitle: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  cardSubtitle: {
    color: '#64748B',
    fontSize: 13,
    lineHeight: 18,
  },
  sectionLabel: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  fieldLabel: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 4,
  },

  // Inputs
  textInput: {
    backgroundColor: '#131C2E',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1B273E',
    color: '#ffffff',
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
    backgroundColor: '#131C2E',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1B273E',
    paddingHorizontal: 12,
    marginBottom: 4,
    gap: 8,
  },
  inputIcon: {
    flexShrink: 0,
  },
  textInputWithIcon: {
    flex: 1,
    color: '#ffffff',
    fontSize: 14,
    paddingVertical: 10,
  },
  eyeBtn: {
    paddingLeft: 8,
  },

  // Buttons
  primaryBtn: {
    backgroundColor: '#007BFF',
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
    borderColor: '#007BFF',
    paddingVertical: 13,
    alignItems: 'center',
    marginBottom: 12,
  },
  outlineBtnText: {
    color: '#007BFF',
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
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '500',
  },
  divider: {
    height: 1,
    backgroundColor: '#1B273E',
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
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '500',
  },
  openSettingsBtn: {
    backgroundColor: '#131C2E',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: '#1B273E',
  },
  openSettingsText: {
    color: '#007BFF',
    fontSize: 12,
    fontWeight: '600',
  },
  permInfoText: {
    color: '#64748B',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },

  // Style tab
  pillRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  themePill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#131C2E',
    borderWidth: 1,
    borderColor: '#1B273E',
  },
  themePillActive: {
    backgroundColor: '#007BFF',
    borderColor: '#007BFF',
  },
  themePillText: {
    color: '#64748B',
    fontSize: 13,
    fontWeight: '600',
  },
  themePillTextActive: {
    color: '#ffffff',
  },
  accentRow: {
    flexDirection: 'row',
    gap: 14,
    marginTop: 4,
    alignItems: 'center',
  },
  accentCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  accentCircleSelected: {
    borderWidth: 3,
    borderColor: '#ffffff',
  },

  // Misc
  mutedText: {
    color: '#64748B',
    fontSize: 13,
  },
  accentLink: {
    color: '#007BFF',
    fontSize: 13,
    fontWeight: '600',
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  emptyText: {
    color: '#64748B',
    fontSize: 15,
  },
});
