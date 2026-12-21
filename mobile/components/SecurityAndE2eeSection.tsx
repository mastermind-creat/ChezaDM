import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import {
  Check,
  Copy,
  Fingerprint,
  KeyRound,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Users,
  X,
} from 'lucide-react-native';
import type { E2eeSyncMode } from '@shared/types';
import { useAuth } from '../context/AuthContext';
import { useE2ee } from '../context/E2eeContext';
import { useTheme } from '../context/ThemeContext';
import * as authService from '../services/auth';
import type { E2eeSyncState, LinkedAccountSummary, PasskeySummary } from '../services/auth';
import { formatFingerprintShort } from '../services/e2ee';

function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? `${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}` : h;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return `rgba(0,123,255,${alpha})`;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export default function SecurityAndE2eeSection() {
  const { user, token, updateUserLocal } = useAuth();
  const {
    isUnlocked,
    unlocking: e2eeUnlocking,
    fingerprint: unlockedFingerprint,
    lastError: e2eeContextError,
    lastUnlockedAt,
    startPasskeyUnlock,
    applyRemoteBundle,
    clearLastError,
  } = useE2ee();
  const { theme, accent } = useTheme();
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── E2EE sync state ──────────────────────────────────────────────────────
  const [e2eeState, setE2eeState] = useState<E2eeSyncState>({
    syncMode: user?.e2eeSyncMode === 'current_device' ? 'current_device' : 'all_devices',
    e2eeKeyFingerprint: user?.e2eeKeyFingerprint || '',
    hasSyncedBundle: Boolean(user?.hasE2eeSyncedKey),
    hasPasskeyVault: Boolean(user?.hasE2eePasskeyVault),
    hasPasskey: false,
    hasBackup: Boolean(user?.hasE2eeBackup),
  });
  const [e2eeBusy, setE2eeBusy] = useState<'mode' | 'unlock' | 'vaultOff' | null>(null);
  const [e2eeNote, setE2eeNote] = useState<{ ok: boolean; text: string } | null>(null);

  // ── 2FA state ────────────────────────────────────────────────────────────
  const [totpEnabled, setTotpEnabled] = useState(Boolean(user?.totpEnabled));
  const [backupRemaining, setBackupRemaining] = useState(0);
  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const [setupSecret, setSetupSecret] = useState('');
  const [setupQr, setSetupQr] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [manageModal, setManageModal] = useState<'disable' | 'regen' | null>(null);
  const [manageCode, setManageCode] = useState('');
  const [secBusy, setSecBusy] = useState(false);

  // ── Passkeys & linked accounts ───────────────────────────────────────────
  const [passkeys, setPasskeys] = useState<PasskeySummary[]>([]);
  const [linked, setLinked] = useState<LinkedAccountSummary[]>([]);
  const [hasPassword, setHasPassword] = useState(true);
  const [configuredProviders, setConfiguredProviders] = useState({ google: false, github: false });

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  const loadAll = useCallback(async () => {
    if (!token) return;
    const [e2ee, twoFa, pkList, linkedRes] = await Promise.allSettled([
      authService.fetchE2eeSyncState(token),
      authService.fetchTwoFactorStatus(token),
      authService.fetchPasskeys(token),
      authService.fetchLinkedAccounts(token),
    ]);
    if (e2ee.status === 'fulfilled') {
      setE2eeState(e2ee.value);
      if (e2ee.value.syncMode === 'all_devices' && e2ee.value.bundle) {
        void applyRemoteBundle(e2ee.value.bundle);
      }
    }
    if (twoFa.status === 'fulfilled') {
      setTotpEnabled(twoFa.value.enabled);
      setBackupRemaining(twoFa.value.backupCodesRemaining);
    }
    if (pkList.status === 'fulfilled') setPasskeys(pkList.value);
    if (linkedRes.status === 'fulfilled') {
      setLinked(linkedRes.value.accounts);
      setHasPassword(linkedRes.value.hasPassword);
      setConfiguredProviders(linkedRes.value.providers);
    }
  }, [token, applyRemoteBundle]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (lastUnlockedAt) {
      setE2eeNote({
        ok: true,
        text: 'Passkey verified — encrypted chats are now unlocked on this device.',
      });
      void loadAll();
    }
  }, [lastUnlockedAt, loadAll]);

  useEffect(() => {
    if (e2eeContextError) {
      setE2eeNote({ ok: false, text: e2eeContextError });
    }
  }, [e2eeContextError]);

  function startBrowserHandoffPolling(
    pollId: string,
    onDone: (res: authService.MobilePollResult) => void
  ) {
    stopPolling();
    let attempts = 0;
    pollTimerRef.current = setInterval(async () => {
      attempts += 1;
      if (attempts > 120) {
        stopPolling();
        return;
      }
      const res = await authService.pollMobileAuth(pollId);
      if (res.status === 'ready') {
        stopPolling();
        onDone(res);
      }
    }, 1500);
  }

  async function handleSetSyncMode(nextMode: E2eeSyncMode) {
    if (!token || e2eeState.syncMode === nextMode) return;
    setE2eeBusy('mode');
    setE2eeNote(null);
    try {
      const updated = await authService.updateE2eeSyncMode(token, nextMode);
      setE2eeState((prev) => ({
        ...prev,
        syncMode: updated.syncMode,
        hasSyncedBundle: updated.syncMode === 'all_devices',
      }));
      await updateUserLocal({
        e2eeSyncMode: updated.syncMode,
        hasE2eeSyncedKey: updated.syncMode === 'all_devices',
      });
      setE2eeNote({
        ok: true,
        text:
          nextMode === 'all_devices'
            ? 'Encrypted chats now sync across all your signed-in devices.'
            : 'Locked to active device only. Other devices must unlock to read.',
      });
    } catch (err) {
      setE2eeNote({ ok: false, text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setE2eeBusy(null);
    }
  }

  async function handlePasskeyUnlock() {
    if (!token) return;
    setE2eeNote(null);
    clearLastError();
    const res = await startPasskeyUnlock();
    if (!res.ok && res.error) {
      setE2eeNote({ ok: false, text: res.error });
    }
  }

  async function handleRemovePasskeyVault() {
    if (!token) return;
    setE2eeBusy('vaultOff');
    try {
      await authService.removeE2eePasskeyVault(token);
      setE2eeState((prev) => ({ ...prev, hasPasskeyVault: false }));
      await updateUserLocal({ hasE2eePasskeyVault: false });
      setE2eeNote({ ok: true, text: 'Passkey chat unlock turned off.' });
    } catch (err) {
      setE2eeNote({ ok: false, text: err instanceof Error ? err.message : 'Could not turn off.' });
    } finally {
      setE2eeBusy(null);
    }
  }

  async function handleStart2faSetup() {
    if (!token) return;
    setSecBusy(true);
    try {
      const data = await authService.startTwoFactorSetup(token);
      setSetupSecret(data.secret);
      setSetupQr(data.qrDataUrl);
      setSetupCode('');
      setBackupCodes(null);
      setSetupModalOpen(true);
    } catch (err) {
      Alert.alert('2FA Setup', err instanceof Error ? err.message : 'Could not start setup.');
    } finally {
      setSecBusy(false);
    }
  }

  async function handleConfirm2fa() {
    if (!token || setupCode.replace(/\D/g, '').length !== 6) return;
    setSecBusy(true);
    try {
      const res = await authService.enableTwoFactor(token, setupCode);
      setBackupCodes(res.backupCodes);
      setTotpEnabled(true);
      setBackupRemaining(res.backupCodes.length);
      await updateUserLocal({ totpEnabled: true });
    } catch (err) {
      Alert.alert('Invalid code', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setSecBusy(false);
    }
  }

  async function handleManage2faSubmit() {
    if (!token || !manageModal) return;
    setSecBusy(true);
    try {
      if (manageModal === 'disable') {
        await authService.disableTwoFactor(token, manageCode);
        setTotpEnabled(false);
        setBackupRemaining(0);
        await updateUserLocal({ totpEnabled: false });
        setManageModal(null);
        setManageCode('');
        Alert.alert('2FA disabled', 'Google Authenticator 2FA has been turned off.');
      } else {
        const res = await authService.regenerateBackupCodes(token, manageCode);
        setManageModal(null);
        setManageCode('');
        setBackupCodes(res.backupCodes);
        setBackupRemaining(res.backupCodesRemaining);
        setSetupQr('');
        setSetupSecret('');
        setSetupModalOpen(true);
      }
    } catch (err) {
      Alert.alert('Verification failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setSecBusy(false);
    }
  }

  async function handleAddPasskey() {
    if (!token) return;
    setSecBusy(true);
    try {
      const label = Platform.OS === 'ios' ? 'iPhone Passkey' : 'Android Passkey';
      const handoff = await authService.startMobileHandoff(
        { kind: 'passkey_register', deviceLabel: label },
        token
      );
      await Linking.openURL(handoff.url);
      startBrowserHandoffPolling(handoff.pollId, (res) => {
        if (res.type === 'PASSKEY_REGISTER_SUCCESS') {
          Alert.alert('Passkey added', 'You can now sign in and unlock chats with this passkey.');
          void loadAll();
        } else if (res.error) {
          Alert.alert('Passkey', res.error);
        }
        setSecBusy(false);
      });
    } catch (err) {
      Alert.alert('Passkey', err instanceof Error ? err.message : 'Could not open passkey setup.');
      setSecBusy(false);
    }
  }

  async function handleDeletePasskey(pk: PasskeySummary) {
    if (!token) return;
    Alert.alert('Remove passkey?', `Remove "${pk.label}" from your account?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await authService.deletePasskey(token, pk.id);
            setPasskeys((prev) => prev.filter((item) => item.id !== pk.id));
            void loadAll();
          } catch (err) {
            Alert.alert('Error', err instanceof Error ? err.message : 'Could not remove passkey.');
          }
        },
      },
    ]);
  }

  async function handleLinkProvider(provider: 'google' | 'github') {
    if (!token) return;
    setSecBusy(true);
    try {
      const handoff = await authService.startMobileHandoff(
        { kind: 'oauth_link', provider },
        token
      );
      await Linking.openURL(handoff.url);
      startBrowserHandoffPolling(handoff.pollId, (res) => {
        if (res.type === 'OAUTH_LINK_SUCCESS') {
          Alert.alert(
            'Account linked',
            `${provider === 'google' ? 'Google' : 'GitHub'} is now connected.`
          );
          void loadAll();
        } else if (res.error) {
          Alert.alert('Could not link', res.error);
        }
        setSecBusy(false);
      });
    } catch (err) {
      Alert.alert('Link failed', err instanceof Error ? err.message : 'Try again.');
      setSecBusy(false);
    }
  }

  async function handleUnlinkProvider(provider: 'google' | 'github') {
    if (!token) return;
    if (!hasPassword && linked.length <= 1) {
      Alert.alert('Cannot unlink', 'Set a password first before removing your only sign-in method.');
      return;
    }
    try {
      const next = await authService.unlinkOAuthAccount(token, provider);
      setLinked(next);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not unlink account.');
    }
  }

  const isGoogleLinked = linked.some((a) => a.provider === 'google');
  const isGithubLinked = linked.some((a) => a.provider === 'github');
  const hasAnyPasskey = passkeys.length > 0 || e2eeState.hasPasskey;

  return (
    <View style={styles.root}>
      {/* End-to-End Encryption Card */}
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <View style={styles.headerRow}>
          <View style={[styles.iconBox, { backgroundColor: 'rgba(16,185,129,0.14)' }]}>
            <Lock size={17} color="#10B981" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>End-to-End Encryption</Text>
            <Text style={[styles.cardSub, { color: theme.muted }]}>
              Choose whether encrypted chats sync across all devices or stay on one device.
            </Text>
          </View>
        </View>

        <View style={styles.modeGrid}>
          <TouchableOpacity
            activeOpacity={0.8}
            disabled={e2eeBusy !== null}
            onPress={() => handleSetSyncMode('all_devices')}
            style={[
              styles.modeOption,
              {
                borderColor: e2eeState.syncMode === 'all_devices' ? '#10B981' : theme.border,
                backgroundColor:
                  e2eeState.syncMode === 'all_devices' ? 'rgba(16,185,129,0.1)' : theme.bg,
              },
            ]}
          >
            <View style={styles.modeTop}>
              <Users size={14} color="#10B981" />
              <Text style={[styles.modeLabel, { color: theme.text }]}>All devices</Text>
              {e2eeState.syncMode === 'all_devices' && <Check size={14} color="#10B981" />}
            </View>
            <Text style={[styles.modeHint, { color: theme.muted }]}>
              Encrypted, visible across web & mobile.
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.8}
            disabled={e2eeBusy !== null}
            onPress={() => handleSetSyncMode('current_device')}
            style={[
              styles.modeOption,
              {
                borderColor: e2eeState.syncMode === 'current_device' ? accent.hex : theme.border,
                backgroundColor:
                  e2eeState.syncMode === 'current_device' ? withAlpha(accent.hex, 0.12) : theme.bg,
              },
            ]}
          >
            <View style={styles.modeTop}>
              <Smartphone size={14} color={accent.hex} />
              <Text style={[styles.modeLabel, { color: theme.text }]}>This device</Text>
              {e2eeState.syncMode === 'current_device' && <Check size={14} color={accent.hex} />}
            </View>
            <Text style={[styles.modeHint, { color: theme.muted }]}>
              Strict lock. Others must unlock first.
            </Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.subRow, { borderColor: isUnlocked ? 'rgba(16,185,129,0.45)' : theme.border, backgroundColor: isUnlocked ? 'rgba(16,185,129,0.08)' : theme.bg }]}>
          <Fingerprint size={16} color={isUnlocked ? '#10B981' : accent.hex} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.subTitle, { color: theme.text }]}>
              {isUnlocked
                ? 'Chats unlocked on this device'
                : e2eeState.hasPasskeyVault
                  ? 'Passkey unlock enabled'
                  : 'Unlock chats with passkey'}
            </Text>
            <Text style={[styles.subDesc, { color: theme.muted }]}>
              {isUnlocked && unlockedFingerprint
                ? `Key: ${formatFingerprintShort(unlockedFingerprint)}`
                : hasAnyPasskey
                  ? 'Verify with your passkey to unlock & decrypt encrypted chats.'
                  : 'Add a passkey below to unlock encrypted chats in one tap.'}
            </Text>
          </View>
          {hasAnyPasskey && (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <TouchableOpacity
                disabled={e2eeBusy !== null || e2eeUnlocking}
                onPress={handlePasskeyUnlock}
                style={[styles.miniBtn, { backgroundColor: isUnlocked ? '#10B981' : accent.hex }]}
              >
                {e2eeUnlocking ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.miniBtnText}>{isUnlocked ? 'Re-verify' : 'Verify'}</Text>
                )}
              </TouchableOpacity>
              {e2eeState.hasPasskeyVault && (
                <TouchableOpacity
                  disabled={e2eeBusy !== null || e2eeUnlocking}
                  onPress={handleRemovePasskeyVault}
                  style={[styles.miniBtnOutline, { borderColor: theme.border }]}
                >
                  <Text style={[styles.miniBtnOutlineText, { color: theme.muted }]}>Off</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>

        {e2eeNote && (
          <Text style={[styles.feedback, { color: e2eeNote.ok ? '#10B981' : '#F43F5E' }]}>
            {e2eeNote.text}
          </Text>
        )}
      </View>

      {/* Sign-in & Security Card */}
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <View style={styles.headerRow}>
          <View style={[styles.iconBox, { backgroundColor: withAlpha(accent.hex, 0.14) }]}>
            <ShieldCheck size={17} color={accent.hex} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>Sign-in & Security</Text>
            <Text style={[styles.cardSub, { color: theme.muted }]}>
              Google Authenticator 2FA, passkeys & linked accounts.
            </Text>
          </View>
        </View>

        {/* Google Authenticator 2FA */}
        <View style={[styles.subRow, { borderColor: theme.border, backgroundColor: theme.bg }]}>
          <KeyRound size={16} color={totpEnabled ? '#10B981' : theme.muted} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.subTitle, { color: theme.text }]}>Google Authenticator (2FA)</Text>
            <Text style={[styles.subDesc, { color: theme.muted }]}>
              {totpEnabled
                ? `Active · ${backupRemaining} backup codes left`
                : 'Require a 6-digit code after sign-in'}
            </Text>
          </View>
          {totpEnabled ? (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <TouchableOpacity
                onPress={() => {
                  setManageCode('');
                  setManageModal('regen');
                }}
                style={[styles.miniBtnOutline, { borderColor: theme.border }]}
              >
                <RefreshCw size={13} color={theme.text} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setManageCode('');
                  setManageModal('disable');
                }}
                style={[styles.miniBtnOutline, { borderColor: 'rgba(244,63,94,0.4)' }]}
              >
                <Text style={[styles.miniBtnOutlineText, { color: '#F43F5E' }]}>Off</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              disabled={secBusy}
              onPress={handleStart2faSetup}
              style={[styles.miniBtn, { backgroundColor: '#10B981' }]}
            >
              <Text style={styles.miniBtnText}>Set up</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Passkeys */}
        <View style={[styles.passkeyBlock, { borderColor: theme.border, backgroundColor: theme.bg }]}>
          <View style={styles.passkeyHead}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <Fingerprint size={16} color={accent.hex} />
              <Text style={[styles.subTitle, { color: theme.text }]}>
                Passkeys ({passkeys.length})
              </Text>
            </View>
            <TouchableOpacity
              disabled={secBusy}
              onPress={handleAddPasskey}
              style={[styles.miniBtn, { backgroundColor: accent.hex, flexDirection: 'row', gap: 4 }]}
            >
              <Plus size={13} color="#fff" />
              <Text style={styles.miniBtnText}>Add</Text>
            </TouchableOpacity>
          </View>
          {passkeys.length === 0 ? (
            <Text style={[styles.subDesc, { color: theme.muted }]}>
              No passkeys yet. Add one for passwordless sign-in & encrypted chat unlock.
            </Text>
          ) : (
            passkeys.map((pk) => (
              <View key={pk.id} style={[styles.passkeyRow, { borderTopColor: theme.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.pkName, { color: theme.text }]}>{pk.label}</Text>
                  <Text style={[styles.pkMeta, { color: theme.muted }]}>
                    {pk.backedUp ? 'Synced passkey' : 'Device passkey'}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => handleDeletePasskey(pk)} hitSlop={8}>
                  <Trash2 size={15} color="#F43F5E" />
                </TouchableOpacity>
              </View>
            ))
          )}
        </View>

        {/* Linked OAuth accounts */}
        {(configuredProviders.google || isGoogleLinked || configuredProviders.github || isGithubLinked) && (
          <View style={{ gap: 8 }}>
            {(configuredProviders.google || isGoogleLinked) && (
              <View style={[styles.subRow, { borderColor: theme.border, backgroundColor: theme.bg }]}>
                <Link2 size={15} color={isGoogleLinked ? '#10B981' : theme.muted} />
                <Text style={[styles.subTitle, { color: theme.text, flex: 1 }]}>Google</Text>
                {isGoogleLinked ? (
                  <TouchableOpacity
                    onPress={() => handleUnlinkProvider('google')}
                    style={[styles.miniBtnOutline, { borderColor: theme.border }]}
                  >
                    <Text style={[styles.miniBtnOutlineText, { color: theme.muted }]}>Unlink</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    disabled={secBusy}
                    onPress={() => handleLinkProvider('google')}
                    style={[styles.miniBtnOutline, { borderColor: theme.border }]}
                  >
                    <Text style={[styles.miniBtnOutlineText, { color: theme.text }]}>Connect</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
            {(configuredProviders.github || isGithubLinked) && (
              <View style={[styles.subRow, { borderColor: theme.border, backgroundColor: theme.bg }]}>
                <Link2 size={15} color={isGithubLinked ? '#10B981' : theme.muted} />
                <Text style={[styles.subTitle, { color: theme.text, flex: 1 }]}>GitHub</Text>
                {isGithubLinked ? (
                  <TouchableOpacity
                    onPress={() => handleUnlinkProvider('github')}
                    style={[styles.miniBtnOutline, { borderColor: theme.border }]}
                  >
                    <Text style={[styles.miniBtnOutlineText, { color: theme.muted }]}>Unlink</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    disabled={secBusy}
                    onPress={() => handleLinkProvider('github')}
                    style={[styles.miniBtnOutline, { borderColor: theme.border }]}
                  >
                    <Text style={[styles.miniBtnOutlineText, { color: theme.text }]}>Connect</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        )}
      </View>

      {/* 2FA Setup & Backup Codes Modal */}
      <Modal
        visible={setupModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSetupModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                {backupCodes ? 'Save Backup Codes' : 'Set up Authenticator 2FA'}
              </Text>
              <TouchableOpacity onPress={() => setSetupModalOpen(false)} hitSlop={8}>
                <X size={20} color={theme.muted} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ gap: 12 }}>
              {backupCodes ? (
                <>
                  <Text style={[styles.modalDesc, { color: theme.muted }]}>
                    Store these one-time recovery codes safely. Each code can sign you in if you lose your authenticator app.
                  </Text>
                  <View style={[styles.codesBox, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                    {backupCodes.map((c) => (
                      <Text key={c} style={[styles.codeItem, { color: theme.text }]}>
                        {c}
                      </Text>
                    ))}
                  </View>
                  <TouchableOpacity
                    style={[styles.primaryModalBtn, { backgroundColor: accent.hex }]}
                    onPress={() =>
                      Share.share({ message: `ChezaDM 2FA backup codes:\n${backupCodes.join('\n')}` })
                    }
                  >
                    <Copy size={15} color="#fff" />
                    <Text style={styles.primaryModalBtnText}>Save / Share Codes</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.miniBtnOutline, { borderColor: theme.border, alignItems: 'center', paddingVertical: 12 }]}
                    onPress={() => setSetupModalOpen(false)}
                  >
                    <Text style={{ color: theme.text, fontWeight: '700' }}>Done</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  {setupQr ? (
                    <View style={styles.qrWrap}>
                      <Image source={{ uri: setupQr }} style={styles.qrImg} contentFit="contain" />
                    </View>
                  ) : null}
                  <Text style={[styles.modalDesc, { color: theme.muted }]}>
                    Scan with Google Authenticator or enter this key manually:
                  </Text>
                  <TouchableOpacity
                    onPress={() => Share.share({ message: setupSecret })}
                    style={[styles.secretBox, { backgroundColor: theme.bg, borderColor: theme.border }]}
                  >
                    <Text style={[styles.secretText, { color: theme.text }]}>{setupSecret}</Text>
                    <Copy size={14} color={theme.muted} />
                  </TouchableOpacity>
                  <TextInput
                    style={[styles.otpInput, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.text }]}
                    placeholder="000000"
                    placeholderTextColor={theme.muted}
                    keyboardType="number-pad"
                    maxLength={6}
                    value={setupCode}
                    onChangeText={(v) => setSetupCode(v.replace(/\D/g, '').slice(0, 6))}
                  />
                  <TouchableOpacity
                    disabled={secBusy || setupCode.length !== 6}
                    onPress={handleConfirm2fa}
                    style={[styles.primaryModalBtn, { backgroundColor: '#10B981', opacity: setupCode.length === 6 ? 1 : 0.6 }]}
                  >
                    {secBusy ? (
                      <ActivityIndicator color="#fff" size="small" />
                    ) : (
                      <Text style={styles.primaryModalBtnText}>Verify & Enable 2FA</Text>
                    )}
                  </TouchableOpacity>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Disable / Regenerate 2FA Modal */}
      <Modal
        visible={manageModal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setManageModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                {manageModal === 'disable' ? 'Disable 2FA' : 'Regenerate Backup Codes'}
              </Text>
              <TouchableOpacity onPress={() => setManageModal(null)} hitSlop={8}>
                <X size={20} color={theme.muted} />
              </TouchableOpacity>
            </View>
            <Text style={[styles.modalDesc, { color: theme.muted, marginBottom: 12 }]}>
              Enter a current 6-digit code from Google Authenticator
              {manageModal === 'disable' ? ' (or a backup code).' : '.'}
            </Text>
            <TextInput
              style={[styles.otpInput, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.text, marginBottom: 12 }]}
              placeholder="123456"
              placeholderTextColor={theme.muted}
              autoCapitalize="none"
              value={manageCode}
              onChangeText={setManageCode}
            />
            <TouchableOpacity
              disabled={secBusy || manageCode.trim().length < 6}
              onPress={handleManage2faSubmit}
              style={[
                styles.primaryModalBtn,
                { backgroundColor: manageModal === 'disable' ? '#F43F5E' : accent.hex },
              ]}
            >
              {secBusy ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text style={styles.primaryModalBtnText}>
                  {manageModal === 'disable' ? 'Turn off 2FA' : 'Generate New Codes'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 14, marginTop: 12 },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 14, fontWeight: '800' },
  cardSub: { fontSize: 11.5, lineHeight: 16, marginTop: 1 },
  modeGrid: { flexDirection: 'row', gap: 8 },
  modeOption: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 13,
    padding: 10,
    gap: 4,
  },
  modeTop: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  modeLabel: { fontSize: 12, fontWeight: '700', flex: 1 },
  modeHint: { fontSize: 10.5, lineHeight: 14 },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
  },
  subTitle: { fontSize: 12.5, fontWeight: '700' },
  subDesc: { fontSize: 11, lineHeight: 15, marginTop: 1 },
  miniBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniBtnText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  miniBtnOutline: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniBtnOutlineText: { fontSize: 11.5, fontWeight: '700' },
  feedback: { fontSize: 11.5, fontWeight: '600' },
  passkeyBlock: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
    gap: 8,
  },
  passkeyHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  passkeyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  pkName: { fontSize: 12.5, fontWeight: '700' },
  pkMeta: { fontSize: 10.5 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    padding: 20,
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  modalDesc: { fontSize: 12.5, lineHeight: 18 },
  qrWrap: {
    alignSelf: 'center',
    padding: 10,
    borderRadius: 16,
    backgroundColor: '#fff',
  },
  qrImg: { width: 170, height: 170 },
  secretBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  secretText: { fontFamily: 'monospace', fontSize: 12.5, fontWeight: '700', flex: 1 },
  otpInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 14,
    textAlign: 'center',
    fontFamily: 'monospace',
    fontSize: 22,
    letterSpacing: 6,
    fontWeight: '700',
  },
  codesBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
  },
  codeItem: {
    width: '46%',
    fontFamily: 'monospace',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  primaryModalBtn: {
    borderRadius: 12,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryModalBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
});
