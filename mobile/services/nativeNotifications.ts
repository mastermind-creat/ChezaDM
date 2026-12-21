import { Linking, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export const PREF_KEY_SOUND = 'chezadm_pref_sound';
export const PREF_KEY_QUIET = 'chezadm_pref_quiet';
export const PREF_KEY_BG_ALERTS = 'chezadm_pref_bg_alerts';
export const PREF_KEY_WAKE_SCREEN = 'chezadm_pref_wake_screen';

type ChezaNotificationsNative = {
  ensureChannels?: () => Promise<boolean>;
  areNotificationsEnabled?: () => Promise<{ enabled: boolean; osEnabled: boolean }>;
  openNotificationSettings?: () => Promise<boolean>;
  wakeScreen?: (durationMs: number) => void;
  setBadgeCount?: (count: number) => Promise<boolean>;
  isIgnoringBatteryOptimizations?: () => Promise<boolean>;
  requestIgnoreBatteryOptimizations?: () => Promise<boolean>;
  showNotification?: (options: {
    id?: number;
    title: string;
    body: string;
    channel?: 'messages' | 'calls' | 'social';
    roomId?: string;
    isCall?: boolean;
    sound?: boolean;
    wakeScreen?: boolean;
    badgeCount?: number;
  }) => Promise<boolean>;
  cancelNotification?: (id: number) => void;
  cancelAllNotifications?: () => void;
};

function getNative(): ChezaNotificationsNative | null {
  if (Platform.OS !== 'android') return null;
  return (NativeModules?.ChezaNotifications as ChezaNotificationsNative | undefined) ?? null;
}

export async function ensureNotificationChannels(): Promise<void> {
  const native = getNative();
  if (!native?.ensureChannels) return;
  try {
    await native.ensureChannels();
  } catch {
    // ignore on unsupported builds
  }
}

export async function areSystemNotificationsEnabled(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const native = getNative();
  if (native?.areNotificationsEnabled) {
    try {
      const res = await native.areNotificationsEnabled();
      return Boolean(res?.enabled);
    } catch {
      // fall through to PermissionsAndroid check
    }
  }
  if (Number(Platform.Version) >= 33) {
    try {
      return await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
      );
    } catch {
      return false;
    }
  }
  return true;
}

export async function requestSystemNotificationPermission(): Promise<
  'granted' | 'denied' | 'blocked'
> {
  await ensureNotificationChannels();
  if (Platform.OS !== 'android') return 'granted';

  const alreadyEnabled = await areSystemNotificationsEnabled();
  if (alreadyEnabled) return 'granted';

  if (Number(Platform.Version) >= 33) {
    try {
      const res = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
      );
      if (res === PermissionsAndroid.RESULTS.GRANTED) {
        return 'granted';
      }
      if (res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
        return 'blocked';
      }
      // On Android 13+, once the user dismissed/denied the OS dialog twice or disabled it in Settings,
      // Android returns 'denied' immediately without showing the prompt. Verify native state.
      return 'blocked';
    } catch {
      return 'blocked';
    }
  }

  // Android <= 12: only blocked if user manually flipped "Allow notifications" OFF in System Settings
  return 'blocked';
}

export async function openAppNotificationSettings(): Promise<void> {
  const native = getNative();
  if (native?.openNotificationSettings) {
    try {
      await native.openNotificationSettings();
      return;
    } catch {
      // fall through
    }
  }
  await Linking.openSettings().catch(() => {});
}

export function wakeScreenNow(durationMs = 6000): void {
  const native = getNative();
  if (native?.wakeScreen) {
    try {
      native.wakeScreen(durationMs);
    } catch {
      // ignore
    }
  }
}

export async function setAppBadgeCount(count: number): Promise<void> {
  const native = getNative();
  if (!native?.setBadgeCount) return;
  try {
    await native.setBadgeCount(Math.max(0, Math.floor(count || 0)));
  } catch {
    // ignore on unsupported launchers
  }
}

export async function isIgnoringBatteryOptimizations(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const native = getNative();
  if (!native?.isIgnoringBatteryOptimizations) return true;
  try {
    return Boolean(await native.isIgnoringBatteryOptimizations());
  } catch {
    return false;
  }
}

export async function requestIgnoreBatteryOptimizations(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const native = getNative();
  if (!native?.requestIgnoreBatteryOptimizations) {
    await Linking.openSettings().catch(() => {});
    return false;
  }
  try {
    return Boolean(await native.requestIgnoreBatteryOptimizations());
  } catch {
    await Linking.openSettings().catch(() => {});
    return false;
  }
}

export async function dispatchSystemNotification(options: {
  id?: number;
  title: string;
  body: string;
  channel?: 'messages' | 'calls' | 'social';
  roomId?: string;
  isCall?: boolean;
  wakeScreen?: boolean;
  ignoreBgPref?: boolean;
  badgeCount?: number;
}): Promise<boolean> {
  const native = getNative();
  if (!native?.showNotification) return false;

  try {
    const [soundPref, quietPref, bgPref, wakePref] = await Promise.all([
      SecureStore.getItemAsync(PREF_KEY_SOUND),
      SecureStore.getItemAsync(PREF_KEY_QUIET),
      SecureStore.getItemAsync(PREF_KEY_BG_ALERTS),
      SecureStore.getItemAsync(PREF_KEY_WAKE_SCREEN),
    ]);

    const quietHours = quietPref === '1';
    const soundEnabled = soundPref !== '0';
    const bgAlertsEnabled = bgPref !== '0';
    const wakeEnabled = wakePref !== '0';

    if (!options.isCall && !options.ignoreBgPref && !bgAlertsEnabled) {
      return false;
    }

    const shouldWake =
      (options.wakeScreen ?? true) && (options.isCall || wakeEnabled) && !quietHours;

    const shouldSound = options.isCall
      ? !quietHours && soundEnabled
      : !quietHours && soundEnabled;

    return await native.showNotification({
      id: options.id,
      title: options.title,
      body: options.body,
      channel: options.channel ?? (options.isCall ? 'calls' : 'messages'),
      roomId: options.roomId,
      isCall: Boolean(options.isCall),
      sound: shouldSound,
      wakeScreen: shouldWake,
      badgeCount: options.badgeCount ?? 0,
    });
  } catch {
    return false;
  }
}

export function cancelSystemNotification(id: number): void {
  const native = getNative();
  try {
    native?.cancelNotification?.(id);
  } catch {
    // ignore
  }
}

export function hashNotificationId(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) || 1001;
}
