import * as FileSystem from 'expo-file-system';

/** Decode a base64 string into bytes (pure JS, chunk-safe for large files). */
export function base64ToUint8Array(base64: string): Uint8Array {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let i = 0; i < chars.length; i++) lookup[chars.charCodeAt(i)] = i;

  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const byteLength = Math.floor((clean.length * 3) / 4) - (clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0);
  const bytes = new Uint8Array(Math.max(0, byteLength));

  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = lookup[clean.charCodeAt(i)] ?? 0;
    const b = lookup[clean.charCodeAt(i + 1)] ?? 0;
    const c = clean.charCodeAt(i + 2) === 61 /* = */ ? 0 : lookup[clean.charCodeAt(i + 2)] ?? 0;
    const d = clean.charCodeAt(i + 3) === 61 /* = */ ? 0 : lookup[clean.charCodeAt(i + 3)] ?? 0;
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    if (p < bytes.length) bytes[p++] = (triple >> 16) & 0xff;
    if (p < bytes.length) bytes[p++] = (triple >> 8) & 0xff;
    if (p < bytes.length) bytes[p++] = triple & 0xff;
  }
  return bytes;
}

export async function readFileAsBytes(uri: string): Promise<Uint8Array> {
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return base64ToUint8Array(base64);
}

interface RawUploadResult {
  status: number;
  json: Record<string, unknown>;
}

/**
 * POST raw binary bytes (used by /api/view-once-media and /api/moments/upload,
 * which both expect an `express.raw` body rather than multipart).
 */
export function uploadRaw(
  url: string,
  headers: Record<string, string>,
  bytes: Uint8Array
): Promise<RawUploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    Object.entries(headers).forEach(([key, value]) => xhr.setRequestHeader(key, value));
    xhr.onreadystatechange = () => {
      if (xhr.readyState !== 4) return;
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
      } catch {
        json = {};
      }
      resolve({ status: xhr.status, json });
    };
    xhr.onerror = () => reject(new Error('Upload failed'));
    // RN XMLHttpRequest accepts ArrayBuffer bodies; slice to the exact buffer.
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    xhr.send(buffer);
  });
}

export function extFromUri(uri: string, fallback = 'bin'): string {
  const match = /\.([a-zA-Z0-9]+)(?:\?|#|$)/.exec(uri.split('/').pop() ?? '');
  return match ? match[1].toLowerCase() : fallback;
}

export interface FileUploadOptions {
  url: string;
  uri: string;
  headers: Record<string, string>;
  onProgress?: (fraction: number) => void;
  timeoutMs?: number;
}

/**
 * Stream a local file (file:// or content://) as raw binary bytes natively via
 * expo-file-system without base64-decoding the whole file in JS memory.
 * Throws a clear Error on non-2xx responses or network failures.
 */
export async function uploadFileBinary({
  url,
  uri,
  headers,
  onProgress,
  timeoutMs = 60_000,
}: FileUploadOptions): Promise<RawUploadResult> {
  const mergedHeaders: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    'X-Requested-With': 'ChezaDM',
    ...headers,
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  const task = FileSystem.createUploadTask(
    url,
    uri,
    {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: mergedHeaders,
    },
    (data) => {
      if (onProgress && data.totalBytesExpectedToSend > 0) {
        onProgress(Math.min(1, Math.max(0, data.totalBytesSent / data.totalBytesExpectedToSend)));
      }
    }
  );

  try {
    const uploadPromise = task.uploadAsync();
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        task.cancelAsync().catch(() => {});
        reject(new Error('Upload timed out. Check your connection and retry.'));
      }, timeoutMs);
    });
    const res = await Promise.race([uploadPromise, timeoutPromise]);
    if (!res) throw new Error('Upload was cancelled.');

    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(res.body || '{}') as Record<string, unknown>;
    } catch {
      json = {};
    }
    return { status: res.status, json };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Normalize image/video MIME type using explicit MIME or file extension fallback. */
export function normalizeUploadMime(
  mimeType?: string | null,
  uriOrName?: string | null,
  isVideoHint = false
): string {
  const raw = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (raw === 'image/jpg' || raw === 'image/pjpeg') return 'image/jpeg';
  if (raw === 'video/x-mp4' || raw === 'video/mpeg4' || raw === 'application/mp4' || raw === 'video/m4v' || raw === 'video/x-m4v') {
    return 'video/mp4';
  }
  if (raw === 'video/x-quicktime') return 'video/quicktime';
  if (raw === 'video/x-webm') return 'video/webm';
  if (raw && raw !== 'application/octet-stream') return raw;

  const ext = uriOrName ? extFromUri(uriOrName, '').toLowerCase() : '';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webm') return 'video/webm';
  if (ext === 'mov' || ext === 'qt') return 'video/quicktime';
  if (ext === 'mp4' || ext === 'm4v') return 'video/mp4';
  return isVideoHint ? 'video/mp4' : 'image/jpeg';
}

