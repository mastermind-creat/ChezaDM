import { Linking, NativeModules, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { getApiBase } from '@shared/services/apiClient';

export interface NativeAndroidRelease {
  versionName: string;
  versionCode?: number | null;
  apkUrl: string;
  releasesUrl: string;
  releaseNotes?: string | null;
  publishedAt?: string | null;
  sha256?: string | null;
  fileSize?: number | null;
  source?: 'database' | 'github' | 'fallback';
}

export interface AndroidUpdateCheckResult {
  hasUpdate: boolean;
  installedVersion: string;
  installedBuildCode: number;
  release: NativeAndroidRelease | null;
  dismissed: boolean;
  offline: boolean;
}

const GITHUB_LATEST_API = 'https://api.github.com/repos/mastermind-creat/ChezaDM/releases/latest';
const DEFAULT_RELEASES_URL = 'https://github.com/mastermind-creat/ChezaDM/releases';
const DEFAULT_APK_URL = `${DEFAULT_RELEASES_URL}/latest/download/app-release.apk`;
const DISMISSED_VERSION_KEY = 'chezadm_dismissed_apk_version';

let cachedNativeVersion: { versionName: string; versionCode: number } | null = null;
let cachedApkSha256: string | null = null;

export function getInstalledAppVersion(): { versionName: string; versionCode: number } {
  if (cachedNativeVersion) return cachedNativeVersion;
  const expoVer = String(Constants.expoConfig?.version ?? '').trim().replace(/^v/i, '');
  const nativeVer =
    typeof (Constants as { nativeAppVersion?: unknown }).nativeAppVersion === 'string'
      ? String((Constants as { nativeAppVersion?: string }).nativeAppVersion).trim().replace(/^v/i, '')
      : '';
  const nativeBuild = Number(
    (Constants as { nativeBuildVersion?: unknown }).nativeBuildVersion ?? 0
  );
  const expoBuild = Number(Constants.expoConfig?.android?.versionCode ?? 0) || 0;

  const versionName = nativeVer || expoVer || '0.0.0';
  const versionCode = Number.isFinite(nativeBuild) && nativeBuild > 0 ? nativeBuild : expoBuild;
  return { versionName, versionCode };
}

/**
 * Reads the compiled Android PackageInfo (versionName & longVersionCode) directly from the OS
 * so the displayed version always matches the actual installed APK.
 */
export async function getInstalledAppVersionAsync(): Promise<{
  versionName: string;
  versionCode: number;
}> {
  if (Platform.OS === 'android') {
    const native = NativeModules?.ChezaNotifications as
      | { getAppVersion?: () => Promise<{ versionName?: string; versionCode?: number }> }
      | undefined;
    if (native?.getAppVersion) {
      try {
        const res = await native.getAppVersion();
        const vn = String(res?.versionName ?? '').trim().replace(/^v/i, '');
        const vc = Number(res?.versionCode ?? 0);
        if (vn) {
          cachedNativeVersion = {
            versionName: vn,
            versionCode: Number.isFinite(vc) && vc > 0 ? vc : getInstalledAppVersion().versionCode,
          };
          return cachedNativeVersion;
        }
      } catch {
        // fall through to Constants
      }
    }
  }
  return getInstalledAppVersion();
}

async function getInstalledApkSha256(): Promise<string> {
  if (cachedApkSha256 !== null) return cachedApkSha256;
  if (Platform.OS !== 'android') return '';
  const native = NativeModules?.ChezaNotifications as
    | { getApkSha256?: () => Promise<string> }
    | undefined;
  if (!native?.getApkSha256) return '';
  try {
    const hash = String(await native.getApkSha256()).trim().toLowerCase();
    if (/^[0-9a-f]{64}$/.test(hash)) {
      cachedApkSha256 = hash;
      return hash;
    }
  } catch {
    // ignore
  }
  return '';
}

function parseSemverParts(version: string): number[] {
  return version
    .trim()
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((part) => {
      const n = Number.parseInt(part.replace(/[^0-9]/g, ''), 10);
      return Number.isFinite(n) ? n : 0;
    });
}

/** Positive if a > b, negative if a < b, 0 if equal. */
export function compareVersions(a: string, b: string): number {
  const left = parseSemverParts(a);
  const right = parseSemverParts(b);
  const len = Math.max(left.length, right.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function fetchBackendOnce(base: string, timeoutMs: number): Promise<NativeAndroidRelease | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/api/android-release?_=${Date.now()}`, {
      headers: {
        'X-Requested-With': 'ChezaDM',
        'Cache-Control': 'no-cache, no-store',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<NativeAndroidRelease>;
    const versionName = String(data.versionName ?? '').trim().replace(/^v/i, '');
    if (!versionName) return null;
    const rawApkUrl = typeof data.apkUrl === 'string' ? data.apkUrl.trim() : '';
    const resolvedApkUrl = rawApkUrl.startsWith('/') ? `${base}${rawApkUrl}` : rawApkUrl;
    const isDatabase = data.source === 'database';
    const safeApkUrl = resolvedApkUrl || (isDatabase ? '' : DEFAULT_APK_URL);
    if (!safeApkUrl) return null;
    return {
      versionName,
      versionCode: typeof data.versionCode === 'number' ? data.versionCode : null,
      apkUrl: safeApkUrl,
      releasesUrl: isDatabase
        ? safeApkUrl
        : data.releasesUrl || DEFAULT_RELEASES_URL,
      releaseNotes: data.releaseNotes ?? null,
      publishedAt: data.publishedAt ?? null,
      sha256: typeof data.sha256 === 'string' ? data.sha256 : null,
      fileSize: typeof data.fileSize === 'number' ? data.fileSize : null,
      source: data.source,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFromBackend(): Promise<{ baseConfigured: boolean; release: NativeAndroidRelease | null }> {
  const base = (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
  if (!base) return { baseConfigured: false, release: null };

  // Generous timeout + 1 retry so slow mobile data or Render cold starts never silently
  // fall back to GitHub Releases when an admin-uploaded APK is hosted on our backend.
  const first = await fetchBackendOnce(base, 15000);
  if (first) return { baseConfigured: true, release: first };
  const second = await fetchBackendOnce(base, 15000);
  return { baseConfigured: true, release: second };
}

async function fetchFromGitHubDirectly(): Promise<NativeAndroidRelease | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(GITHUB_LATEST_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      body?: string;
      published_at?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };
    const versionName = String(data.tag_name ?? '').trim().replace(/^v/i, '');
    if (!versionName) return null;
    const assets = Array.isArray(data.assets) ? data.assets : [];
    const apkAsset =
      assets.find((a) => typeof a.name === 'string' && a.name.toLowerCase() === 'app-release.apk') ||
      assets.find((a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk'));

    return {
      versionName,
      versionCode: null,
      apkUrl: apkAsset?.browser_download_url || DEFAULT_APK_URL,
      releasesUrl: data.html_url || DEFAULT_RELEASES_URL,
      releaseNotes: typeof data.body === 'string' ? data.body.slice(0, 600) : null,
      publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
      source: 'github',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkForAndroidAppUpdate(): Promise<AndroidUpdateCheckResult> {
  const { versionName: installedVersion, versionCode: installedBuildCode } =
    await getInstalledAppVersionAsync();

  if (Platform.OS !== 'android') {
    return {
      hasUpdate: false,
      installedVersion,
      installedBuildCode,
      release: null,
      dismissed: false,
      offline: false,
    };
  }

  const [backend, installedSha256] = await Promise.all([
    fetchFromBackend(),
    getInstalledApkSha256(),
  ]);
  // Only fall back to GitHub directly when no backend API URL is configured.
  const release = backend.release ?? (backend.baseConfigured ? null : await fetchFromGitHubDirectly());
  if (!release) {
    return {
      hasUpdate: false,
      installedVersion,
      installedBuildCode,
      release: null,
      dismissed: false,
      offline: true,
    };
  }

  // Exact binary match: this phone already has the exact published APK installed,
  // even if the release label in Admin was typed differently from AndroidManifest.xml.
  const releaseSha = typeof release.sha256 === 'string' ? release.sha256.trim().toLowerCase() : '';
  const isSameBinary = Boolean(releaseSha && installedSha256 && releaseSha === installedSha256);

  const cmp = compareVersions(release.versionName, installedVersion);
  const hasUpdate =
    !isSameBinary &&
    (cmp > 0 ||
      (cmp === 0 &&
        typeof release.versionCode === 'number' &&
        release.versionCode > installedBuildCode));

  let dismissed = false;
  if (hasUpdate) {
    try {
      const dismissedVer = await SecureStore.getItemAsync(DISMISSED_VERSION_KEY);
      dismissed = dismissedVer === release.versionName;
    } catch {
      dismissed = false;
    }
  } else {
    try {
      await SecureStore.deleteItemAsync(DISMISSED_VERSION_KEY);
    } catch {
      // ignore storage errors
    }
  }

  return {
    hasUpdate,
    installedVersion,
    installedBuildCode,
    release,
    dismissed,
    offline: false,
  };
}

export async function dismissAndroidUpdateVersion(versionName: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(DISMISSED_VERSION_KEY, versionName.trim().replace(/^v/i, ''));
  } catch {
    // ignore storage errors
  }
}

export async function openApkDownload(release: NativeAndroidRelease | null): Promise<boolean> {
  if (!release) return false;
  const target = release.apkUrl || release.releasesUrl;
  if (!target || !/^https?:\/\//i.test(target)) return false;
  try {
    await Linking.openURL(target);
    return true;
  } catch {
    // Never jump to GitHub when the release was uploaded directly to our backend.
    if (release.source === 'database') return false;
    try {
      const fallback = release.releasesUrl || DEFAULT_RELEASES_URL;
      await Linking.openURL(fallback);
      return true;
    } catch {
      return false;
    }
  }
}
