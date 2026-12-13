import type { MediaFileData } from '../types';
import { encryptFileForUpload } from './e2ee';

export const MAX_MEDIA_UPLOAD_BYTES = 10 * 1024 * 1024;

export const ALLOWED_CLIENT_MEDIA_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/json',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const MIME_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'video/x-mp4': 'video/mp4',
  'video/mpeg4': 'video/mp4',
  'video/mp4v-es': 'video/mp4',
  'application/mp4': 'video/mp4',
  'video/x-m4v': 'video/mp4',
  'video/m4v': 'video/mp4',
  'video/x-quicktime': 'video/quicktime',
  'video/x-webm': 'video/webm',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/mp3': 'audio/mpeg',
  'audio/x-mp3': 'audio/mpeg',
};

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export function normalizeMediaMime(raw: string, fileName?: string): string {
  const base = raw.split(';')[0].trim().toLowerCase();
  const aliased = MIME_ALIASES[base] || base;
  if ((!aliased || aliased === 'application/octet-stream') && fileName) {
    const extMatch = fileName.trim().toLowerCase().match(/\.([a-z0-9]+)$/);
    if (extMatch && EXT_TO_MIME[extMatch[1]]) {
      return EXT_TO_MIME[extMatch[1]];
    }
  }
  return aliased;
}

export function inferFileMime(file: Pick<File, 'type' | 'name'>): string {
  return normalizeMediaMime(file.type || '', file.name || '');
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function compressImageFile(file: File): Promise<File> {
  const mime = normalizeMediaMime(file.type || '');
  if (!mime.startsWith('image/') || mime === 'image/gif' || mime === 'image/svg+xml') {
    return file;
  }

  return new Promise<File>((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 1600;
        let { width, height } = img;
        if (width <= 0 || height <= 0) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        const scale = Math.min(1, maxDim / Math.max(width, height));
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        const targetMime = mime === 'image/png' ? 'image/webp' : 'image/jpeg';
        const targetExt = targetMime === 'image/webp' ? '.webp' : '.jpg';

        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (!blob || blob.size >= file.size) {
              resolve(file);
              return;
            }
            const nextName = file.name.replace(/\.[^.]+$/, '') + targetExt;
            resolve(new File([blob], nextName, { type: targetMime, lastModified: Date.now() }));
          },
          targetMime,
          0.84
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

export interface UploadMediaOptions {
  file: File;
  authToken: string | null;
  kind?: 'image' | 'video' | 'audio' | 'file';
  encryptForE2ee?: boolean;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

function uploadLocalBlob(params: {
  blob: File;
  mimeType: string;
  fileName: string;
  authToken: string | null;
  encrypted: boolean;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<any> {
  const { blob, mimeType, fileName, authToken, encrypted, onProgress, signal } = params;
  return new Promise<any>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/uploads/local');
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-Requested-With', 'ChezaDM');
    xhr.setRequestHeader('X-File-Mime', encrypted ? 'application/octet-stream' : mimeType);
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(encrypted ? 'encrypted.bin' : fileName || 'upload'));
    if (encrypted) {
      xhr.setRequestHeader('X-File-Encrypted', '1');
    }
    if (authToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
    }

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.min(99, Math.max(5, Math.round((ev.loaded / ev.total) * 100)));
        onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && parsed.file?.url) {
          onProgress?.(100);
          resolve(parsed.file);
        } else {
          reject(new Error(parsed?.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error('Invalid upload response'));
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error('Network error during upload'));
    };

    xhr.send(blob);
  });
}

export async function uploadMediaFile(options: UploadMediaOptions): Promise<MediaFileData> {
  const { authToken, kind, encryptForE2ee, onProgress, signal } = options;
  let candidate = options.file;

  const initialMime = normalizeMediaMime(candidate.type || 'application/octet-stream', candidate.name);
  if (initialMime.startsWith('image/') && initialMime !== 'image/gif') {
    candidate = await compressImageFile(candidate);
  }

  const finalMime = normalizeMediaMime(
    candidate.type || initialMime || 'application/octet-stream',
    candidate.name
  );
  if (!ALLOWED_CLIENT_MEDIA_MIMES.has(finalMime)) {
    throw new Error('This file type is not supported.');
  }
  if (candidate.size <= 0 || candidate.size > MAX_MEDIA_UPLOAD_BYTES) {
    throw new Error('File exceeds the 10 MB upload limit.');
  }

  if (signal?.aborted) {
    throw new DOMException('Upload cancelled', 'AbortError');
  }

  onProgress?.(4);

  if (encryptForE2ee) {
    const encryptedPkg = await encryptFileForUpload(candidate);
    if (signal?.aborted) {
      throw new DOMException('Upload cancelled', 'AbortError');
    }
    onProgress?.(8);
    const localUploaded = await uploadLocalBlob({
      blob: encryptedPkg.encryptedFile,
      mimeType: 'application/octet-stream',
      fileName: 'encrypted.bin',
      authToken,
      encrypted: true,
      onProgress,
      signal,
    });
    return {
      name: encryptedPkg.originalName,
      size: encryptedPkg.originalSize,
      mimeType: encryptedPkg.originalMimeType || finalMime,
      url: String(localUploaded.url),
      publicId: localUploaded.id ? String(localUploaded.id) : undefined,
      resourceType: kind,
      e2eeKey: encryptedPkg.fileKeyB64,
      e2eeIv: encryptedPkg.fileIvB64,
    };
  }

  const signHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'ChezaDM',
  };
  if (authToken) signHeaders.Authorization = `Bearer ${authToken}`;

  const signRes = await fetch('/api/uploads/cloudinary-sign', {
    method: 'POST',
    credentials: 'include',
    headers: signHeaders,
    signal,
    body: JSON.stringify({
      mimeType: finalMime,
      fileSize: candidate.size,
      kind,
    }),
  });
  const signData = await signRes.json().catch(() => ({}));
  if (!signRes.ok) {
    throw new Error(signData.error || 'Could not authorize upload');
  }

  if (signData.mode === 'cloudinary') {
    const formData = new FormData();
    formData.append('file', candidate);
    formData.append('api_key', String(signData.apiKey));
    formData.append('timestamp', String(signData.timestamp));
    formData.append('signature', String(signData.signature));
    formData.append('folder', String(signData.folder));
    formData.append('type', 'upload');

    const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(
      String(signData.cloudName)
    )}/${encodeURIComponent(String(signData.resourceType || 'auto'))}/upload`;

    const uploaded = await new Promise<any>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', endpoint);

      const onAbort = () => {
        xhr.abort();
        reject(new DOMException('Upload cancelled', 'AbortError'));
      };
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          const pct = Math.min(99, Math.max(5, Math.round((ev.loaded / ev.total) * 100)));
          onProgress?.(pct);
        }
      };

      xhr.onload = () => {
        signal?.removeEventListener('abort', onAbort);
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300 && parsed.secure_url) {
            onProgress?.(100);
            resolve(parsed);
          } else {
            reject(new Error(parsed?.error?.message || `Upload failed (${xhr.status})`));
          }
        } catch {
          reject(new Error('Invalid upload response'));
        }
      };

      xhr.onerror = () => {
        signal?.removeEventListener('abort', onAbort);
        reject(new Error('Network error during upload'));
      };

      xhr.send(formData);
    });

    return {
      name: candidate.name,
      size: candidate.size,
      mimeType: finalMime,
      url: String(uploaded.secure_url),
      publicId: uploaded.public_id ? String(uploaded.public_id) : undefined,
      resourceType: signData.resourceType,
    };
  }

  // Local signed upload fallback when Cloudinary env vars are not set
  const localUploaded = await uploadLocalBlob({
    blob: candidate,
    mimeType: finalMime,
    fileName: candidate.name || 'upload',
    authToken,
    encrypted: false,
    onProgress,
    signal,
  });

  return {
    name: String(localUploaded.name || candidate.name),
    size: Number(localUploaded.size || candidate.size),
    mimeType: String(localUploaded.mimeType || finalMime),
    url: String(localUploaded.url),
    publicId: localUploaded.id ? String(localUploaded.id) : undefined,
    resourceType: kind,
  };
}

export async function uploadViewOnceMediaFile(
  options: UploadMediaOptions & { roomId: string }
): Promise<MediaFileData> {
  const { authToken, onProgress, signal, roomId } = options;
  let candidate = options.file;
  const initialMime = normalizeMediaMime(candidate.type || 'application/octet-stream', candidate.name);
  if (initialMime.startsWith('image/') && initialMime !== 'image/gif') {
    candidate = await compressImageFile(candidate);
  }

  const mimeType = normalizeMediaMime(
    candidate.type || initialMime || 'application/octet-stream',
    candidate.name
  );
  if (
    !ALLOWED_CLIENT_MEDIA_MIMES.has(mimeType) ||
    (!mimeType.startsWith('image/') && !mimeType.startsWith('video/') && !mimeType.startsWith('audio/'))
  ) {
    throw new Error('View-once messages support photos, videos, and voice notes only.');
  }
  if (candidate.size <= 0 || candidate.size > MAX_MEDIA_UPLOAD_BYTES) {
    throw new Error('File exceeds the 10 MB upload limit.');
  }
  if (signal?.aborted) {
    throw new DOMException('Upload cancelled', 'AbortError');
  }

  onProgress?.(4);
  const uploaded = await new Promise<any>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/view-once-media');
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-Requested-With', 'ChezaDM');
    xhr.setRequestHeader('X-File-Mime', mimeType);
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(candidate.name || 'attachment'));
    xhr.setRequestHeader('X-Room-Id', roomId);
    if (authToken) xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.min(99, Math.max(5, Math.round((event.loaded / event.total) * 100))));
      }
    };
    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && parsed.file?.viewOnceId && parsed.file?.url) {
          onProgress?.(100);
          resolve(parsed.file);
        } else {
          reject(new Error(parsed?.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error('Invalid upload response'));
      }
    };
    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error('Network error during upload'));
    };
    xhr.send(candidate);
  });

  return {
    name: String(uploaded.name || candidate.name),
    size: Number(uploaded.size || candidate.size),
    mimeType: String(uploaded.mimeType || mimeType),
    url: String(uploaded.url),
    viewOnceId: String(uploaded.viewOnceId),
  };
}
