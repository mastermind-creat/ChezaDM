export type DevicePermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface StorageStatus {
  supported: boolean;
  persisted: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
}

export interface PermissionsSnapshot {
  notifications: DevicePermissionState;
  camera: DevicePermissionState;
  microphone: DevicePermissionState;
  storage: StorageStatus;
}

async function queryBrowserPermission(name: string): Promise<DevicePermissionState> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'prompt';
  }
  try {
    const status = await navigator.permissions.query({ name: name as PermissionName });
    if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
      return status.state;
    }
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

export async function getPermissionsSnapshot(): Promise<PermissionsSnapshot> {
  const notifications: DevicePermissionState =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission === 'default'
        ? 'prompt'
        : Notification.permission
      : 'unsupported';

  const hasMediaDevices =
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

  const [camera, microphone] = hasMediaDevices
    ? await Promise.all([queryBrowserPermission('camera'), queryBrowserPermission('microphone')])
    : (['unsupported', 'unsupported'] as const);

  let storage: StorageStatus = {
    supported: false,
    persisted: false,
    usageBytes: null,
    quotaBytes: null,
  };

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      const [persisted, estimate] = await Promise.all([
        navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(false),
        navigator.storage.estimate ? navigator.storage.estimate() : Promise.resolve(undefined),
      ]);
      storage = {
        supported: true,
        persisted,
        usageBytes: typeof estimate?.usage === 'number' ? estimate.usage : null,
        quotaBytes: typeof estimate?.quota === 'number' ? estimate.quota : null,
      };
    } catch {
      storage = {
        supported: Boolean(navigator.storage.persist),
        persisted: false,
        usageBytes: null,
        quotaBytes: null,
      };
    }
  }

  return { notifications, camera, microphone, storage };
}

export async function requestMediaPermission(
  kind: 'camera' | 'microphone'
): Promise<{ state: DevicePermissionState; message?: string }> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return { state: 'unsupported', message: 'Media capture is not supported in this browser.' };
  }

  try {
    const constraints = kind === 'camera' ? { video: true } : { audio: true };
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    stream.getTracks().forEach((track) => track.stop());
    return { state: 'granted' };
  } catch (err: any) {
    const name = String(err?.name || '');
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        state: 'denied',
        message: `${kind === 'camera' ? 'Camera' : 'Microphone'} access was blocked. Allow it in Android App Info → Permissions or Chrome Site Settings.`,
      };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        state: 'unsupported',
        message: `No ${kind === 'camera' ? 'camera' : 'microphone'} device was detected.`,
      };
    }
    return {
      state: await queryBrowserPermission(kind),
      message: err?.message || `Could not access ${kind}.`,
    };
  }
}

export async function requestPersistentStorage(): Promise<{
  persisted: boolean;
  supported: boolean;
}> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return { persisted: false, supported: false };
  }
  try {
    const granted = await navigator.storage.persist();
    return { persisted: granted, supported: true };
  } catch {
    return { persisted: false, supported: true };
  }
}

export function formatStorageBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}
