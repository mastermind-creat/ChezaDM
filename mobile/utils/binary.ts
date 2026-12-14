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
