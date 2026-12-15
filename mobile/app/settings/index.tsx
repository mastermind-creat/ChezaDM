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
  ShieldCheck,
  Sparkles,
  User,
  Wallet,
} from 'lucide-react-native';
import { useAuth } from '../../context/AuthContext';
import { useWallet } from '../../context/WalletContext';
import WalletModal from '../../components/WalletModal';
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

const API_BASE = getApiBase() || (process.env.EXPO_PUBLIC_API_URL ?? '');

const TABS = ['Account', 'Alerts', 'Permissions', 'Style'] as const;
type Tab = (typeof TABS)[number];

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------
export default function SettingsScreen() {
  const router = useRouter();
  const { user, token, refreshUser } = useAuth();
  const { wallet } = useWallet();
  const { accent, theme, setAccent, setTheme, backdrop, setBackdrop } = useTheme();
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
  const [walletOpen, setWalletOpen] = useState(false);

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
          'X-Requested-With': 'ChezaDM',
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
      await refreshUser();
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
          'X-Requested-With': 'ChezaDM',
          Authorization: `Bearer ${token ?? ''}`,
        },
        body: JSON.stringify({ username: cleanUsername, password: upgradePassword, name: name.trim() || user?.name }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        Alert.alert('Error', data.error ?? 'Failed to save account.');
        return;
      }
      await refreshUser();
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
    const balanceKes = wallet?.balanceKes ?? 0;
    const pendingKes = wallet?.pendingKes ?? 0;
    return (
      <View style={styles.section}>
        {!user?.isAnonymous && (
          <View style={styles.card}>
            <View style={styles.walletTopRow}>
              <View style={styles.walletTitleWrap}>
                <View style={styles.walletIconBox}>
                  <Wallet size={18} color="#10B981" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>ChezaDM Wallet</Text>
                  <Text style={styles.walletBalanceText}>
                    KES {balanceKes.toLocaleString()} available
                    {pendingKes > 0 ? ` · KES ${pendingKes.toLocaleString()} pending` : ''}
                  </Text>
                </View>
              </View>
              <View style={styles.walletStatusPill}>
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
            <Text style={styles.cardSubtitle}>
              Receive tips, send instant wallet tips, top up via Paystack, or withdraw to M-Pesa / Kenyan Bank.
            </Text>
            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: accent.hex }]}
              onPress={() => setWalletOpen(true)}
              activeOpacity={0.85}
            >
              <Wallet size={15} color="#ffffff" />
              <Text style={styles.primaryBtnText}>Open Wallet</Text>
            </TouchableOpacity>
          </View>
        )}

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
        {/* Live Preview */}
        <View style={stylesStyle.previewCard}>
          <View style={stylesStyle.previewBubbles}>
            <View style={stylesStyle.previewBubbleLeft}>
              <Text style={stylesStyle.previewBubbleText}>Hey! 👋</Text>
            </View>
            <View style={[stylesStyle.previewBubbleRight, { backgroundColor: accent.hex }]}>
              <Text style={stylesStyle.previewBubbleText}>Looks great 🔥</Text>
            </View>
          </View>
          <Text style={stylesStyle.previewCaption}>
            Accent: {accent.label} · Theme: {theme.label}
          </Text>
        </View>

        {/* Theme section */}
        <Text style={stylesStyle.sectionHeader}>THEME</Text>
        <View style={stylesStyle.themeGrid}>
          {THEME_OPTIONS.map((t) => {
            const isSelected = theme.id === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                activeOpacity={0.8}
                onPress={() => setTheme(t.id)}
                style={[
                  stylesStyle.themeCard,
                  { backgroundColor: t.bg, width: (screenWidth - 48) / 2 },
                  isSelected ? stylesStyle.themeCardSelected : stylesStyle.themeCardUnselected,
                ]}
              >
                {isSelected && (
                  <View style={stylesStyle.themeCardCheck}>
                    <Check size={10} color="#ffffff" />
                  </View>
                )}
                <Text style={stylesStyle.themeCardIcon}>{t.icon}</Text>
                <View style={[stylesStyle.themeCardStripe, { backgroundColor: t.card }]} />
                <Text style={[stylesStyle.themeCardLabel, { color: t.text }]}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Accent Color section */}
        <Text style={stylesStyle.sectionHeader}>ACCENT COLOR</Text>
        <View style={stylesStyle.accentRow}>
          {ACCENT_OPTIONS.map((opt) => {
            const isSelected = accent.id === opt.id;
            return (
              <View key={opt.id} style={stylesStyle.accentItem}>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setAccent(opt.id)}
                  style={[
                    stylesStyle.accentCircle,
                    { backgroundColor: opt.hex },
                    isSelected && stylesStyle.accentCircleSelected,
                  ]}
                >
                  {isSelected && <Check size={14} color="#ffffff" />}
                </TouchableOpacity>
                <Text style={stylesStyle.accentLabel}>{opt.label}</Text>
              </View>
            );
          })}
        </View>

        {/* Chat Backdrop section */}
        <Text style={stylesStyle.sectionHeader}>CHAT BACKDROP</Text>
        <View style={stylesStyle.backdropGrid}>
          {BACKDROP_OPTIONS.map((opt) => {
            const isSelected = backdrop.id === opt.id;
            const swatchWidth = (screenWidth - 56) / 3;
            return (
              <View key={opt.id} style={{ width: swatchWidth }}>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setBackdrop(opt.id)}
                  style={[
                    stylesStyle.backdropSwatch,
                    { width: swatchWidth },
                    isSelected ? stylesStyle.backdropSwatchSelected : stylesStyle.backdropSwatchUnselected,
                  ]}
                >
                  <View style={[stylesStyle.backdropHalf, { backgroundColor: opt.color1 }]} />
                  <View style={[stylesStyle.backdropHalf, { backgroundColor: opt.color2 ?? opt.color1 }]} />
                </TouchableOpacity>
                <Text style={stylesStyle.backdropLabel}>{opt.label}</Text>
              </View>
            );
          })}
        </View>

        {/* App info */}
        <View style={styles.card}>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Version</Text>
            <Text style={styles.mutedText}>ChezaDM v1.0.2 · Build 3</Text>
          </View>
          <View style={styles.divider} />
          <TouchableOpacity
            style={styles.switchRow}
            onPress={() => Alert.alert('Up to date', 'You are on the latest version.')}
            activeOpacity={0.75}
          >
            <Text style={styles.switchLabel}>Check for updates</Text>
            <RefreshCw size={16} color="#64748B" />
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

      <WalletModal visible={walletOpen} onClose={() => setWalletOpen(false)} />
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
    flexDirection: 'row',
    alignItems: 'center',
  },
  tabPill: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: '#131C2E',
    marginRight: 6,
    alignSelf: 'flex-start',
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

  // Misc
  mutedText: {
    color: '#64748B',
    fontSize: 13,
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
    backgroundColor: '#131C2E',
    borderWidth: 1,
    borderColor: '#1B273E',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  walletStatusText: {
    fontSize: 11,
    fontWeight: '600',
  },
});

// ---------------------------------------------------------------------------
// Style-tab-specific styles
// ---------------------------------------------------------------------------
const stylesStyle = StyleSheet.create({
  // Live preview card
  previewCard: {
    backgroundColor: '#0B111E',
    borderRadius: 14,
    padding: 14,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#1B273E',
  },
  previewBubbles: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  previewBubbleLeft: {
    backgroundColor: '#131C2E',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  previewBubbleRight: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  previewBubbleText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '500',
  },
  previewCaption: {
    color: '#64748B',
    fontSize: 12,
  },

  // Section header
  sectionHeader: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 10,
    marginTop: 4,
  },

  // Theme grid
  themeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 20,
  },
  themeCard: {
    height: 88,
    borderRadius: 14,
    padding: 10,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  themeCardSelected: {
    borderWidth: 2,
    borderColor: '#007BFF',
  },
  themeCardUnselected: {
    borderWidth: 1,
    borderColor: '#1B273E',
  },
  themeCardCheck: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#007BFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeCardIcon: {
    fontSize: 20,
  },
  themeCardStripe: {
    borderRadius: 8,
    height: 24,
    marginTop: 6,
  },
  themeCardLabel: {
    fontSize: 12,
    fontWeight: '700',
  },

  // Accent row
  accentRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 20,
    flexWrap: 'wrap',
  },
  accentItem: {
    alignItems: 'center',
    gap: 6,
  },
  accentCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accentCircleSelected: {
    borderWidth: 3,
    borderColor: '#ffffff',
  },
  accentLabel: {
    color: '#64748B',
    fontSize: 11,
    textAlign: 'center',
  },

  // Backdrop grid
  backdropGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 20,
  },
  backdropSwatch: {
    height: 70,
    borderRadius: 12,
    overflow: 'hidden',
    flexDirection: 'column',
  },
  backdropSwatchSelected: {
    borderWidth: 2,
    borderColor: '#007BFF',
  },
  backdropSwatchUnselected: {
    borderWidth: 1,
    borderColor: '#1B273E',
  },
  backdropHalf: {
    flex: 1,
  },
  backdropLabel: {
    color: '#64748B',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 4,
  },
});
