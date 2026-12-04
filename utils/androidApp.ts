// Detects the Android TWA shell and which version of it we are running inside.
//
// A Trusted Web Activity is just Chrome rendering the site, so the page cannot
// read the installed APK's version. The shell therefore announces itself through
// its start URL:
//
//   https://chezadm.onrender.com/?shell=1.0.0
//
// android-twa/version.mjs keeps that marker in sync with appVersionName.
// Runs opened any other way (a Chrome tab, a push deep link without the marker)
// simply report no shell version, which means "never claim an update is needed".

const SHELL_PARAM = 'shell';
const SHELL_STORAGE_KEY = 'chezadm:android-shell';
const SHELL_REFERRER_PREFIX = 'android-app://';

export const ANDROID_RELEASES_URL = 'https://github.com/mastermind-creat/ChezaDM/releases';
export const ANDROID_APK_URL = `${ANDROID_RELEASES_URL}/latest/download/app-release-signed.apk`;

const VERSION_PATTERN = /^\d+(\.\d+)*$/;

let cachedShellVersion: string | null | undefined;

function parseVersion(version: string): number[] {
  return version
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
}

/** Negative when `a` is older than `b`, positive when newer, 0 when equal. */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] || 0) - (right[index] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** The shell version this page was launched with, or null outside the wrapper. */
export function getShellVersion(): string | null {
  if (cachedShellVersion !== undefined) return cachedShellVersion;
  cachedShellVersion = null;

  if (typeof window === 'undefined') return cachedShellVersion;

  try {
    const fromUrl = new URLSearchParams(window.location.search).get(SHELL_PARAM);
    if (fromUrl && VERSION_PATTERN.test(fromUrl)) {
      cachedShellVersion = fromUrl;
      // Survives in-app navigation that drops the query string.
      window.sessionStorage.setItem(SHELL_STORAGE_KEY, fromUrl);
      return cachedShellVersion;
    }
    const stored = window.sessionStorage.getItem(SHELL_STORAGE_KEY);
    if (stored && VERSION_PATTERN.test(stored)) {
      cachedShellVersion = stored;
    }
  } catch {
    // Ignore storage/URL access errors (private mode, odd webviews).
  }

  return cachedShellVersion;
}

/** True when the page is running inside the standalone ChezaDM Android APK (not a Chrome WebAPK). */
export function isStandaloneAndroidApk(): boolean {
  return Boolean(getShellVersion());
}

/** True when the page was opened via Chrome's "Add to Home screen" WebAPK rather than the standalone APK. */
export function isChromeWebApk(): boolean {
  if (typeof window === 'undefined') return false;
  if (getShellVersion()) return false;
  return Boolean(
    document.referrer && document.referrer.startsWith('android-app://org.chromium.webapk')
  );
}

/** True when the page is displaying inside any Android TWA/WebAPK wrapper. */
export function isAndroidShell(): boolean {
  if (typeof window === 'undefined') return false;
  if (getShellVersion()) return true;
  return Boolean(document.referrer && document.referrer.startsWith(SHELL_REFERRER_PREFIX));
}

/** True only when a shell version is known and a newer one is published. */
export function isShellOutdated(latestVersionName: string | null | undefined): boolean {
  const current = getShellVersion();
  if (!current || !latestVersionName) return false;
  if (!VERSION_PATTERN.test(latestVersionName)) return false;
  return compareVersions(latestVersionName, current) > 0;
}

export const NATIVE_NOTIF_BRIDGE_MIN_VERSION = '1.0.1';

/** True when the installed Android shell includes the native notification bridge (`chezadm://notifications`). */
export function hasNativeNotificationBridge(): boolean {
  const current = getShellVersion();
  if (!current) return false;
  return compareVersions(current, NATIVE_NOTIF_BRIDGE_MIN_VERSION) >= 0;
}

/**
 * Triggers the Android wrapper's native NotificationSettingsActivity to either
 * present the OS POST_NOTIFICATIONS dialog or open Android App Notification Settings.
 */
export function openNativeNotificationSettings(mode: 'prompt' | 'settings' = 'prompt'): boolean {
  if (typeof document === 'undefined' || !isAndroidShell()) return false;
  const query = mode === 'settings' ? '?mode=settings' : '';
  const intentUri = `intent://notifications${query}#Intent;scheme=chezadm;package=com.mastermind.chezadm;end`;
  const link = document.createElement('a');
  link.href = intentUri;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return true;
}
