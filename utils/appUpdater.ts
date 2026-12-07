import { useSyncExternalStore } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { getShellVersion, isShellOutdated } from './androidApp';
import {
  CHANGELOG_ENTRIES,
  ChangelogEntry,
  LATEST_CHANGELOG_ID,
  getUnseenChangelogEntries,
} from '../changelog';

export interface AndroidShellRelease {
  versionName: string;
  versionCode: number;
  apkUrl: string;
  releasesUrl: string;
}

export interface DeployVersionInfo {
  buildId: string;
  builtAt: number;
  version: string;
  commit?: string | null;
  mode?: string;
  /** Android wrapper release published in the repo, when one is configured. */
  android?: AndroidShellRelease | null;
}

export interface AppUpdateSnapshot {
  currentBuildId: string;
  currentBuiltAt: number;
  currentVersion: string;
  latestDeploy: DeployVersionInfo | null;
  updateAvailable: boolean;
  isChecking: boolean;
  isUpdating: boolean;
  lastCheckedAt: number | null;
  statusMessage: string | null;
  error: string | null;
  bannerDismissed: boolean;
  /** Latest published Android shell, or null when the server has none. */
  androidRelease: AndroidShellRelease | null;
  /** Version the running APK reports through its `?shell=` start-URL marker. */
  shellVersion: string | null;
  apkUpdateAvailable: boolean;
  apkUpdateDismissed: boolean;
  /** Post-update changelog sheet state */
  changelogOpen: boolean;
  changelogEntries: ChangelogEntry[];
  changelogAllEntries: ChangelogEntry[];
}

const CURRENT_BUILD_ID =
  typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev-local';
const CURRENT_BUILT_AT =
  typeof __APP_BUILT_AT__ !== 'undefined' ? Number(__APP_BUILT_AT__) : Date.now();
const CURRENT_VERSION =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';

const CHANGELOG_SEEN_ID_KEY = 'chezadm:seen-changelog-id';
const CHANGELOG_PENDING_FROM_KEY = 'chezadm:pending-changelog-from';
const BOOTED_BEFORE_KEY = 'chezadm:booted-before';

let state: AppUpdateSnapshot = {
  currentBuildId: CURRENT_BUILD_ID,
  currentBuiltAt: CURRENT_BUILT_AT,
  currentVersion: CURRENT_VERSION,
  latestDeploy: null,
  updateAvailable: false,
  isChecking: false,
  isUpdating: false,
  lastCheckedAt: null,
  statusMessage: null,
  error: null,
  bannerDismissed: false,
  androidRelease: null,
  shellVersion: getShellVersion(),
  apkUpdateAvailable: false,
  apkUpdateDismissed: false,
  changelogOpen: false,
  changelogEntries: [CHANGELOG_ENTRIES[0]],
  changelogAllEntries: CHANGELOG_ENTRIES,
};

const listeners = new Set<() => void>();
const APK_DISMISS_STORAGE_KEY = 'chezadm:apk-update-dismissed';
let initialized = false;
let swRegistration: ServiceWorkerRegistration | null = null;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let swNeedRefresh = false;
let activeCheckPromise: Promise<boolean> | null = null;
let reloadPending = false;
let changelogEvaluated = false;

function emit(patch: Partial<AppUpdateSnapshot>) {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    listener();
  }
}

function safeGetStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore storage quota errors
  }
}

function safeRemoveStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

export function subscribeAppUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAppUpdateSnapshot(): AppUpdateSnapshot {
  return state;
}

export function dismissUpdateBanner(): void {
  emit({ bannerDismissed: true });
}

export function evaluatePostUpdateChangelog(hasExistingSession: boolean): void {
  if (typeof window === 'undefined' || changelogEvaluated) return;
  changelogEvaluated = true;

  const pendingFrom = safeGetStorage(CHANGELOG_PENDING_FROM_KEY);
  const seenId = safeGetStorage(CHANGELOG_SEEN_ID_KEY);
  const bootedBefore = safeGetStorage(BOOTED_BEFORE_KEY) === '1';
  const hasExistingPrefs = Boolean(
    safeGetStorage('cheza_theme') ||
      safeGetStorage('cheza_accent_theme') ||
      safeGetStorage('cheza_notif_prefs')
  );

  safeSetStorage(BOOTED_BEFORE_KEY, '1');

  if (pendingFrom) {
    const entries =
      pendingFrom === '__updated__'
        ? [CHANGELOG_ENTRIES[0]]
        : getUnseenChangelogEntries(pendingFrom);
    emit({
      changelogOpen: true,
      changelogEntries: entries,
    });
    return;
  }

  if (seenId && seenId !== LATEST_CHANGELOG_ID) {
    emit({
      changelogOpen: true,
      changelogEntries: getUnseenChangelogEntries(seenId),
    });
    return;
  }

  if (!seenId && (bootedBefore || hasExistingSession || hasExistingPrefs)) {
    emit({
      changelogOpen: true,
      changelogEntries: [CHANGELOG_ENTRIES[0]],
    });
    return;
  }

  if (!seenId) {
    safeSetStorage(CHANGELOG_SEEN_ID_KEY, LATEST_CHANGELOG_ID);
  }
}

export function markChangelogSeen(): void {
  safeSetStorage(CHANGELOG_SEEN_ID_KEY, LATEST_CHANGELOG_ID);
  safeRemoveStorage(CHANGELOG_PENDING_FROM_KEY);
  safeSetStorage(BOOTED_BEFORE_KEY, '1');
  emit({ changelogOpen: false });
}

export function openChangelog(): void {
  emit({
    changelogOpen: true,
    changelogEntries: [CHANGELOG_ENTRIES[0]],
  });
}

function readDismissedApkVersion(): string | null {
  return safeGetStorage(APK_DISMISS_STORAGE_KEY);
}

export function dismissApkUpdateBanner(): void {
  const versionName = state.androidRelease?.versionName;
  if (versionName) {
    safeSetStorage(APK_DISMISS_STORAGE_KEY, versionName);
  }
  emit({ apkUpdateDismissed: true });
}

export async function checkForUpdates(options?: { silent?: boolean }): Promise<boolean> {
  if (activeCheckPromise) return activeCheckPromise;

  const silent = Boolean(options?.silent);

  activeCheckPromise = (async () => {
    if (!silent) {
      emit({ isChecking: true, error: null, statusMessage: 'Checking for updates...' });
    } else {
      emit({ isChecking: true, error: null });
    }

    try {
      // 1. Trigger browser Service Worker check if registered
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        try {
          const reg = swRegistration || (await navigator.serviceWorker.getRegistration());
          if (reg) {
            swRegistration = reg;
            await reg.update();
            if (reg.waiting) {
              swNeedRefresh = true;
            }
          }
        } catch {
          // Ignore SW update check failure (e.g., offline or unsupported context)
        }
      }

      // 2. Fetch live server build version bypassing all caches
      const res = await fetch(`/api/version?_=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });

      if (!res.ok) {
        throw new Error(`Version check returned ${res.status}`);
      }

      const deploy = (await res.json()) as DeployVersionInfo;
      const serverChanged = Boolean(
        deploy && typeof deploy.buildId === 'string' && deploy.buildId !== CURRENT_BUILD_ID
      );
      const hasUpdate = swNeedRefresh || serverChanged;

      // The Android wrapper only changes when the shell itself changes, so it is
      // tracked separately from the web deploy above.
      const androidRelease = deploy?.android ?? null;
      const apkUpdateAvailable = isShellOutdated(androidRelease?.versionName);
      const apkUpdateDismissed = Boolean(
        androidRelease && readDismissedApkVersion() === androidRelease.versionName
      );

      emit({
        latestDeploy: deploy,
        updateAvailable: hasUpdate,
        isChecking: false,
        lastCheckedAt: Date.now(),
        error: null,
        bannerDismissed: hasUpdate && !silent ? false : state.bannerDismissed,
        androidRelease,
        shellVersion: getShellVersion(),
        apkUpdateAvailable,
        apkUpdateDismissed,
        statusMessage: hasUpdate
          ? 'A new update is ready to install.'
          : silent
            ? state.statusMessage
            : "You're running the latest deploy.",
      });

      return hasUpdate;
    } catch {
      emit({
        isChecking: false,
        lastCheckedAt: Date.now(),
        error: silent ? state.error : 'Could not check for updates. Check your connection.',
        statusMessage: silent ? state.statusMessage : null,
      });
      return state.updateAvailable;
    } finally {
      activeCheckPromise = null;
    }
  })();

  return activeCheckPromise;
}

export async function applyAppUpdate(): Promise<void> {
  if (state.isUpdating) return;
  emit({ isUpdating: true, error: null, statusMessage: 'Installing update...' });

  const prevSeenId = safeGetStorage(CHANGELOG_SEEN_ID_KEY);
  safeSetStorage(CHANGELOG_PENDING_FROM_KEY, prevSeenId || '__updated__');

  try {
    // 1. Refresh Service Worker and ask waiting SW to take over immediately
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = swRegistration || (await navigator.serviceWorker.getRegistration());
        if (reg) {
          swRegistration = reg;
          await reg.update().catch(() => {});
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        }
      } catch {
        // Ignore SW errors
      }
    }

    if (updateSWFn) {
      try {
        await updateSWFn(true);
      } catch {
        // Fall through to manual cache purge & reload
      }
    }

    // 2. Clear app HTML/JS precaches so stale bundles cannot persist
    if (typeof window !== 'undefined' && 'caches' in window) {
      try {
        const keys = await window.caches.keys();
        await Promise.all(
          keys.map((key) => {
            const lower = key.toLowerCase();
            if (
              lower.includes('workbox') ||
              lower.includes('precache') ||
              lower.includes('chezadm')
            ) {
              return window.caches.delete(key);
            }
            return Promise.resolve(false);
          })
        );
      } catch {
        // Ignore CacheStorage access errors
      }
    }

    // 3. Revalidate entry document in browser HTTP cache before reloading
    try {
      await fetch(`/?_update=${Date.now()}`, { cache: 'reload' });
    } catch {
      // Ignore network error; reload will attempt navigation directly
    }

    if (!reloadPending) {
      reloadPending = true;
      window.location.reload();
    }
  } catch {
    emit({
      isUpdating: false,
      error: 'Unable to apply update automatically. Please refresh the page.',
    });
  }
}

export function initAppUpdater(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  try {
    updateSWFn = registerSW({
      immediate: true,
      onNeedRefresh() {
        swNeedRefresh = true;
        emit({
          updateAvailable: true,
          bannerDismissed: false,
          statusMessage: 'A new update is ready to install.',
        });
      },
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          swRegistration = registration;
          if (registration.waiting) {
            swNeedRefresh = true;
            emit({
              updateAvailable: true,
              statusMessage: 'A new update is ready to install.',
            });
          }
        }
      },
      onRegisterError() {
        // SW registration errors shouldn't break HTTP /api/version checks
      },
    });
  } catch {
    // Ignore if virtual:pwa-register fails in unsupported environments
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (state.isUpdating && !reloadPending) {
        reloadPending = true;
        window.location.reload();
      }
    });
  }

  // Initial silent check shortly after boot
  window.setTimeout(() => {
    checkForUpdates({ silent: true }).catch(() => {});
  }, 3500);

  // Periodic background check every 5 minutes
  const intervalId = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      checkForUpdates({ silent: true }).catch(() => {});
    }
  }, 5 * 60 * 1000);

  // Re-check when returning to app after >= 60s
  const onVisibilityChange = () => {
    if (document.visibilityState !== 'visible') return;
    const elapsed = state.lastCheckedAt ? Date.now() - state.lastCheckedAt : Infinity;
    if (elapsed >= 60_000) {
      checkForUpdates({ silent: true }).catch(() => {});
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  // Clean up on page unload
  window.addEventListener(
    'pagehide',
    () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    },
    { once: true }
  );
}

export function useAppUpdate() {
  const snapshot = useSyncExternalStore(
    subscribeAppUpdate,
    getAppUpdateSnapshot,
    getAppUpdateSnapshot
  );

  return {
    ...snapshot,
    checkForUpdates,
    applyUpdate: applyAppUpdate,
    dismissBanner: dismissUpdateBanner,
    dismissApkUpdateBanner,
    evaluatePostUpdateChangelog,
    markChangelogSeen,
    openChangelog,
  };
}
