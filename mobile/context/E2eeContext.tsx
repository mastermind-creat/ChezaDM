import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Linking } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { Message } from '@shared/types';
import { useAuth } from './AuthContext';
import * as authService from '../services/auth';
import {
  clearMobileIdentityBundle,
  decryptTextEnvelopeSync,
  isEncryptedContent,
  isValidRemoteBundle,
  loadMobileIdentityBundle,
  saveMobileIdentityBundle,
  type MobileIdentityBundle,
} from '../services/e2ee';

const PENDING_UNLOCK_POLL_KEY = 'chezadm_pending_e2ee_poll_v1';

interface E2eeContextValue {
  bundle: MobileIdentityBundle | null;
  isUnlocked: boolean;
  unlocking: boolean;
  fingerprint: string;
  version: number;
  lastError: string | null;
  lastUnlockedAt: number | null;
  startPasskeyUnlock: () => Promise<{ ok: boolean; error?: string }>;
  applyRemoteBundle: (remoteBundle: unknown) => Promise<boolean>;
  syncBundleFromServer: () => Promise<boolean>;
  decryptMessageContent: (
    msg: Pick<Message, 'content' | 'senderId' | 'e2eeEncrypted' | 'e2eeError'> | null | undefined,
    roomId: string,
    peerPublicKey?: string
  ) => { text: string; isEncrypted: boolean; isLocked: boolean };
  clearLastError: () => void;
}

const E2eeContext = createContext<E2eeContextValue | null>(null);

export function E2eeProvider({ children }: { children: ReactNode }) {
  const { user, token, updateUserLocal } = useAuth();
  const [bundle, setBundle] = useState<MobileIdentityBundle | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [version, setVersion] = useState(0);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastUnlockedAt, setLastUnlockedAt] = useState<number | null>(null);

  const bundleRef = useRef<MobileIdentityBundle | null>(null);
  const pendingPollRef = useRef<string | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const claimingRef = useRef(false);

  useEffect(() => {
    bundleRef.current = bundle;
  }, [bundle]);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const clearPendingPoll = useCallback(async () => {
    pendingPollRef.current = null;
    stopPolling();
    try {
      await SecureStore.deleteItemAsync(PENDING_UNLOCK_POLL_KEY);
    } catch {
      // ignore
    }
  }, [stopPolling]);

  const applyRemoteBundle = useCallback(
    async (remoteBundle: unknown): Promise<boolean> => {
      if (!user?.id || !isValidRemoteBundle(remoteBundle)) return false;
      const saved = await saveMobileIdentityBundle(user.id, remoteBundle, bundleRef.current);
      bundleRef.current = saved;
      setBundle(saved);
      setVersion((v) => v + 1);
      setLastUnlockedAt(Date.now());
      setLastError(null);
      await updateUserLocal({
        e2eeKeyFingerprint: saved.active.fingerprint,
        hasE2eeSyncedKey: true,
      });
      return true;
    },
    [user?.id, updateUserLocal]
  );

  const syncBundleFromServer = useCallback(async (): Promise<boolean> => {
    if (!token || !user?.id) return false;
    try {
      const state = await authService.fetchE2eeSyncState(token);
      if (state.syncMode === 'all_devices' && state.bundle && isValidRemoteBundle(state.bundle)) {
        return await applyRemoteBundle(state.bundle);
      }
      return Boolean(bundleRef.current);
    } catch {
      return Boolean(bundleRef.current);
    }
  }, [token, user?.id, applyRemoteBundle]);

  const checkPendingPollOnce = useCallback(async (): Promise<boolean> => {
    if (claimingRef.current || !token || !user?.id) return false;
    let pollId = pendingPollRef.current;
    if (!pollId) {
      try {
        pollId = await SecureStore.getItemAsync(PENDING_UNLOCK_POLL_KEY);
        if (pollId) pendingPollRef.current = pollId;
      } catch {
        pollId = null;
      }
    }
    if (!pollId) return false;

    claimingRef.current = true;
    try {
      const res = await authService.pollMobileAuth(pollId);
      if (res.status !== 'ready') return false;

      await clearPendingPoll();

      if (res.type === 'E2EE_UNLOCK_SUCCESS') {
        if (res.e2eeUnlockTicket) {
          const claimed = await authService.claimMobileE2eeUnlock(token, res.e2eeUnlockTicket);
          const applied = await applyRemoteBundle(claimed.bundle);
          setUnlocking(false);
          if (!applied) {
            setLastError('Received invalid encryption key data.');
            return false;
          }
          return true;
        }
        // Fallback: if server reports unlocked in all_devices mode, fetch synced bundle directly
        const synced = await syncBundleFromServer();
        setUnlocking(false);
        if (!synced) {
          setLastError('Passkey verified, but no synced key bundle was found yet.');
        }
        return synced;
      }

      setUnlocking(false);
      setLastError(res.error || 'Passkey verification was cancelled or failed.');
      return false;
    } catch (err) {
      setUnlocking(false);
      setLastError(err instanceof Error ? err.message : 'Could not finish unlocking chats.');
      await clearPendingPoll();
      return false;
    } finally {
      claimingRef.current = false;
    }
  }, [token, user?.id, clearPendingPoll, applyRemoteBundle, syncBundleFromServer]);

  const beginPollingLoop = useCallback(
    (pollId: string) => {
      pendingPollRef.current = pollId;
      stopPolling();
      let attempts = 0;
      pollTimerRef.current = setInterval(() => {
        attempts += 1;
        if (attempts > 160) {
          void clearPendingPoll();
          setUnlocking(false);
          return;
        }
        void checkPendingPollOnce();
      }, 1200);
    },
    [stopPolling, clearPendingPoll, checkPendingPollOnce]
  );

  // Hydrate local encrypted bundle on login/boot, wipe on logout
  useEffect(() => {
    let active = true;
    if (!user?.id || !token) {
      stopPolling();
      pendingPollRef.current = null;
      bundleRef.current = null;
      setBundle(null);
      setUnlocking(false);
      setLastError(null);
      return;
    }

    (async () => {
      const local = await loadMobileIdentityBundle(user.id);
      if (!active) return;
      if (local) {
        bundleRef.current = local;
        setBundle(local);
        setVersion((v) => v + 1);
      }

      // Check if an unlock verification finished while the app was suspended/killed
      const storedPoll = await SecureStore.getItemAsync(PENDING_UNLOCK_POLL_KEY).catch(() => null);
      if (storedPoll && active) {
        pendingPollRef.current = storedPoll;
        const ok = await checkPendingPollOnce();
        if (ok) return;
      }

      // Silently pull synced key bundle when user enabled all-devices E2EE sync
      if (active) {
        void syncBundleFromServer();
      }
    })();

    return () => {
      active = false;
    };
  }, [user?.id, token, stopPolling, checkPendingPollOnce, syncBundleFromServer]);

  // Immediately check pending passkey unlock when redirected back via deep link OR app resume
  useEffect(() => {
    const onUrl = (event: { url?: string }) => {
      const url = event?.url || '';
      if (!url.startsWith('chezadm://')) return;
      if (url.includes('auth') || url.includes('e2ee_unlock')) {
        setTimeout(() => {
          void checkPendingPollOnce();
        }, 120);
      }
    };

    const linkSub = Linking.addEventListener('url', onUrl);
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void checkPendingPollOnce();
      }
    });

    return () => {
      linkSub.remove();
      appSub.remove();
      stopPolling();
    };
  }, [checkPendingPollOnce, stopPolling]);

  const startPasskeyUnlock = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (!token || !user?.id) {
      return { ok: false, error: 'Please sign in first.' };
    }
    setUnlocking(true);
    setLastError(null);
    try {
      const handoff = await authService.startMobileHandoff(
        { kind: 'passkey_unlock_e2ee' },
        token
      );
      pendingPollRef.current = handoff.pollId;
      await SecureStore.setItemAsync(PENDING_UNLOCK_POLL_KEY, handoff.pollId).catch(() => {});
      beginPollingLoop(handoff.pollId);
      await Linking.openURL(handoff.url);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open passkey prompt.';
      setUnlocking(false);
      setLastError(msg);
      await clearPendingPoll();
      return { ok: false, error: msg };
    }
  }, [token, user?.id, beginPollingLoop, clearPendingPoll]);

  const decryptMessageContent = useCallback(
    (
      msg: Pick<Message, 'content' | 'senderId' | 'e2eeEncrypted' | 'e2eeError'> | null | undefined,
      roomId: string,
      peerPublicKey?: string
    ): { text: string; isEncrypted: boolean; isLocked: boolean } => {
      if (!msg) return { text: '', isEncrypted: false, isLocked: false };
      const raw = typeof msg.content === 'string' ? msg.content : '';
      const looksEncrypted = Boolean(msg.e2eeEncrypted || isEncryptedContent(raw));
      if (!looksEncrypted) {
        return { text: raw, isEncrypted: false, isLocked: Boolean(msg.e2eeError) };
      }
      const activeBundle = bundleRef.current;
      if (!activeBundle || !user?.id) {
        return { text: '', isEncrypted: true, isLocked: true };
      }
      const decoded = decryptTextEnvelopeSync({
        content: raw,
        roomId,
        senderId: msg.senderId,
        myUserId: user.id,
        myBundle: activeBundle,
        peerPublicKey,
      });
      if (decoded !== null) {
        return { text: decoded, isEncrypted: true, isLocked: false };
      }
      return { text: '', isEncrypted: true, isLocked: true };
    },
    [user?.id, version]
  );

  // Clean up on logout through AuthContext listener
  const value = useMemo<E2eeContextValue>(
    () => ({
      bundle,
      isUnlocked: Boolean(bundle?.active?.privateKeyJwk),
      unlocking,
      fingerprint: bundle?.active?.fingerprint || user?.e2eeKeyFingerprint || '',
      version,
      lastError,
      lastUnlockedAt,
      startPasskeyUnlock,
      applyRemoteBundle,
      syncBundleFromServer,
      decryptMessageContent,
      clearLastError: () => setLastError(null),
    }),
    [
      bundle,
      unlocking,
      user?.e2eeKeyFingerprint,
      version,
      lastError,
      lastUnlockedAt,
      startPasskeyUnlock,
      applyRemoteBundle,
      syncBundleFromServer,
      decryptMessageContent,
    ]
  );

  return <E2eeContext.Provider value={value}>{children}</E2eeContext.Provider>;
}

export function useE2ee(): E2eeContextValue {
  const ctx = useContext(E2eeContext);
  if (!ctx) throw new Error('useE2ee must be used within E2eeProvider');
  return ctx;
}

export { clearMobileIdentityBundle };
