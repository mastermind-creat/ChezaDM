import { Linking, Platform } from 'react-native';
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

export function getInstalledAppVersion(): { versionName: string; versionCode: number } {
  const versionName = String(Constants.expoConfig?.version ?? '2.5.1').trim().replace(/^v/i, '');
  const versionCode = Number(Constants.expoConfig?.android?.versionCode ?? 4) || 4;
  return { versionName, versionCode };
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

async function fetchFromBackend(): Promise<NativeAndroidRelease | null> {
  const base = (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
  if (!base) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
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
    return {
      versionName,
      versionCode: typeof data.versionCode === 'number' ? data.versionCode : null,
      apkUrl: resolvedApkUrl || DEFAULT_APK_URL,
      releasesUrl: data.releasesUrl || DEFAULT_RELEASES_URL,
      releaseNotes: data.releaseNotes ?? null,
      publishedAt: data.publishedAt ?? null,
      sha256: typeof data.sha256 === 'string' ? data.sha256 : null,
      fileSize: typeof data.fileSize === 'number' ? data.fileSize : null,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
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
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkForAndroidAppUpdate(): Promise<AndroidUpdateCheckResult> {
  const { versionName: installedVersion, versionCode: installedBuildCode } = getInstalledAppVersion();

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

  const release = (await fetchFromBackend()) ?? (await fetchFromGitHubDirectly());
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

  const cmp = compareVersions(release.versionName, installedVersion);
  const hasUpdate =
    cmp > 0 ||
    (cmp === 0 &&
      typeof release.versionCode === 'number' &&
      release.versionCode > installedBuildCode);

  let dismissed = false;
  if (hasUpdate) {
    try {
      const dismissedVer = await SecureStore.getItemAsync(DISMISSED_VERSION_KEY);
      dismissed = dismissedVer === release.versionName;
    } catch {
      dismissed = false;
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
  const target = release?.apkUrl || release?.releasesUrl || DEFAULT_APK_URL;
  try {
    await Linking.openURL(target);
    return true;
  } catch {
    try {
      await Linking.openURL(release?.releasesUrl || DEFAULT_RELEASES_URL);
      return true;
    } catch {
      return false;
    }
  }
}
