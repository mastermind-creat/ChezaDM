import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, type AppStateStatus } from 'react-native';
import * as Updates from 'expo-updates';
import * as Application from 'expo-application';
import { getApiBase } from '@shared/services/apiClient';

const CHECK_THROTTLE_MS = 30 * 60 * 1000; // 30 minutes

interface AppVersionResponse {
  latest?: string;
  minSupported?: string;
  apkUrl?: string;
  notes?: string;
}

export interface ForcedUpdateInfo {
  currentVersion: string;
  minSupported: string;
  latestVersion: string;
  apkUrl: string;
  notes?: string;
}

/**
 * Parse a semver string like "1.2.3" or "v1.2.3-beta.1" into [major, minor, patch].
 * Returns null if the string cannot be parsed cleanly.
 */
export function parseSemver(version: string | null | undefined): [number, number, number] | null {
  if (!version) return null;
  const cleaned = version.trim().replace(/^v/i, '').split(/[-+]/)[0];
  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(cleaned);
  if (!match) return null;
  return [
    Number.parseInt(match[1], 10) || 0,
    Number.parseInt(match[2] ?? '0', 10) || 0,
    Number.parseInt(match[3] ?? '0', 10) || 0,
  ];
}

/** Compare two semver strings: -1 if a < b, 0 if equal, 1 if a > b. */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] < pb[i]) return -1;
    if (pa[i] > pb[i]) return 1;
  }
  return 0;
}

/**
 * Handles both EAS OTA JS updates and native APK version checks against GET /api/app-version.
 * Mount once at the root layout. Never crashes on offline/network errors.
 */
export function useAppUpdates(): { forcedUpdate: ForcedUpdateInfo | null } {
  const [forcedUpdate, setForcedUpdate] = useState<ForcedUpdateInfo | null>(null);
  const lastOtaCheckRef = useRef<number>(0);
  const lastApkCheckRef = useRef<number>(0);
  const otaPromptOpenRef = useRef<boolean>(false);
  const apkPromptVersionRef = useRef<string | null>(null);

  const checkOtaUpdate = useCallback(async () => {
    if (__DEV__ || !Updates.isEnabled) return;
    const now = Date.now();
    if (now - lastOtaCheckRef.current < CHECK_THROTTLE_MS) return;
    lastOtaCheckRef.current = now;

    try {
      const check = await Updates.checkForUpdateAsync();
      if (!check.isAvailable) return;
      const fetched = await Updates.fetchUpdateAsync();
      if (!fetched.isNew || otaPromptOpenRef.current) return;

      otaPromptOpenRef.current = true;
      Alert.alert(
        'Update ready',
        'A new update has been downloaded. Restart ChezaDM to apply it.',
        [
          {
            text: 'Later',
            style: 'cancel',
            onPress: () => {
              otaPromptOpenRef.current = false;
            },
          },
          {
            text: 'Restart',
            onPress: () => {
              otaPromptOpenRef.current = false;
              Updates.reloadAsync().catch(() => {});
            },
          },
        ],
        {
          cancelable: true,
          onDismiss: () => {
            otaPromptOpenRef.current = false;
          },
        }
      );
    } catch {
      // Fail silently on network/OTA errors
    }
  }, []);

  const checkApkVersion = useCallback(async () => {
    const currentVersion = Application.nativeApplicationVersion;
    if (!currentVersion || !parseSemver(currentVersion)) return;

    const now = Date.now();
    if (now - lastApkCheckRef.current < CHECK_THROTTLE_MS) return;
    lastApkCheckRef.current = now;

    const baseUrl = (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
    if (!baseUrl) return;

    try {
      const res = await fetch(`${baseUrl}/api/app-version`, {
        headers: {
          'Cache-Control': 'no-cache',
          'X-Requested-With': 'ChezaDM',
        },
      });
      if (!res.ok) return;

      const data = (await res.json()) as AppVersionResponse;
      const latest = (data.latest || '').trim();
      const minSupported = (data.minSupported || '').trim();
      const apkUrl = (data.apkUrl || '').trim();
      const notes = (data.notes || '').trim();

      if (!apkUrl) return;

      if (minSupported && compareSemver(currentVersion, minSupported) < 0) {
        setForcedUpdate({
          currentVersion,
          minSupported,
          latestVersion: latest || minSupported,
          apkUrl,
          notes: notes || undefined,
        });
        return;
      }

      setForcedUpdate(null);

      if (latest && compareSemver(currentVersion, latest) < 0 && apkPromptVersionRef.current !== latest) {
        apkPromptVersionRef.current = latest;
        const message = notes
          ? `ChezaDM v${latest} is available (installed: v${currentVersion}).\n\n${notes}`
          : `ChezaDM v${latest} is available (installed: v${currentVersion}).`;

        Alert.alert(
          'Update available',
          message,
          [
            { text: 'Later', style: 'cancel' },
            {
              text: 'Update',
              onPress: () => {
                Linking.openURL(apkUrl).catch(() => {});
              },
            },
          ],
          { cancelable: true }
        );
      }
    } catch {
      // Fail silently when offline or unreachable
    }
  }, []);

  const runChecks = useCallback(() => {
    void checkOtaUpdate();
    void checkApkVersion();
  }, [checkOtaUpdate, checkApkVersion]);

  useEffect(() => {
    runChecks();
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        runChecks();
      }
    });
    return () => sub.remove();
  }, [runChecks]);

  return { forcedUpdate };
}
