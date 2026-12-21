import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import { AccessToken } from 'livekit-server-sdk';
import * as webpush from 'web-push';
import type { LinkPreviewData } from '../types.ts';

// ---------------------------------------------------------------------------
// 1. DiceBear Avatar Cache Proxy
// ---------------------------------------------------------------------------
const AVATAR_CACHE_MAX = 400;
const avatarMemoryCache = new Map<string, { svg: string; fetchedAt: number }>();

function buildFallbackAvatarSvg(seed: string): string {
  const hash = crypto.createHash('sha256').update(seed).digest();
  const hue = (hash[0] * 360) / 256;
  const bg = `hsl(${Math.round(hue)}, 68%, 48%)`;
  const letter = (seed.replace(/^@+/, '').trim()[0] || 'C').toUpperCase().replace(/[^A-Z0-9]/g, 'C');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="28" fill="${bg}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-size="58" font-weight="700">${letter}</text></svg>`;
}

export async function fetchCachedDicebearAvatar(rawSeed: string): Promise<string> {
  const cleanSeed = rawSeed.trim().slice(0, 80) || 'guest';
  const cached = avatarMemoryCache.get(cleanSeed);
  if (cached) {
    avatarMemoryCache.delete(cleanSeed);
    avatarMemoryCache.set(cleanSeed, cached);
    return cached.svg;
  }

  const upstreamUrl = `https://api.dicebear.com/9.x/avataaars/svg?seed=${encodeURIComponent(cleanSeed)}`;
  try {
    const res = await fetch(upstreamUrl, {
      signal: AbortSignal.timeout(4000),
      headers: { Accept: 'image/svg+xml' },
    });
    if (res.ok) {
      const svg = await res.text();
      if (svg.includes('<svg') && svg.length < 250_000) {
        if (avatarMemoryCache.size >= AVATAR_CACHE_MAX) {
          const oldest = avatarMemoryCache.keys().next().value;
          if (oldest) avatarMemoryCache.delete(oldest);
        }
        avatarMemoryCache.set(cleanSeed, { svg, fetchedAt: Date.now() });
        return svg;
      }
    }
  } catch {
    // fall back to deterministic inline SVG when upstream is unreachable
  }
  return buildFallbackAvatarSvg(cleanSeed);
}

// ---------------------------------------------------------------------------
// 2. Giphy API v1 Backend Proxy
// ---------------------------------------------------------------------------
export interface GiphyGifItem {
  id: string;
  title: string;
  url: string;
  previewUrl: string;
  width: number;
  height: number;
}

export async function fetchGiphyGifs(params: {
  mode: 'trending' | 'search';
  query?: string;
  offset?: number | string;
  limit?: number;
}): Promise<
  | { ok: true; results: GiphyGifItem[]; next: string }
  | { ok: false; unconfigured?: boolean; error: string }
> {
  const apiKey = process.env.GIPHY_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      unconfigured: true,
      error: 'Giphy API key (GIPHY_API_KEY) is not configured on the server.',
    };
  }

  const limit = Math.max(1, Math.min(30, Number(params.limit) || 20));
  const rawOffset = Number(params.offset);
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.min(4999, Math.floor(rawOffset)) : 0;

  const isSearch = params.mode === 'search' && Boolean(params.query?.trim());
  const endpoint = isSearch
    ? 'https://api.giphy.com/v1/gifs/search'
    : 'https://api.giphy.com/v1/gifs/trending';

  const url = new URL(endpoint);
  url.searchParams.set('api_key', apiKey);
  url.searchParams.set('limit', String(limit));
  url.searchParams.set('offset', String(offset));
  url.searchParams.set('rating', 'pg-13');
  if (isSearch && params.query?.trim()) {
    url.searchParams.set('q', params.query.trim().slice(0, 80));
    url.searchParams.set('lang', 'en');
  }

  try {
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      return { ok: false, error: `Giphy returned status ${res.status}` };
    }
    const data = (await res.json()) as any;
    const rawResults = Array.isArray(data?.data) ? data.data : [];
    const results: GiphyGifItem[] = rawResults
      .map((item: any) => {
        const images = item?.images || {};
        const full =
          images.downsized_medium ||
          images.fixed_height ||
          images.original;
        const preview =
          images.fixed_width_small ||
          images.fixed_width ||
          images.preview_gif ||
          full;
        if (!full?.url) return null;
        return {
          id: String(item.id || ''),
          title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : 'GIF',
          url: String(full.url),
          previewUrl: String(preview?.url || full.url),
          width: Number(full.width) || 320,
          height: Number(full.height) || 240,
        };
      })
      .filter((x: GiphyGifItem | null): x is GiphyGifItem => Boolean(x));

    const totalCount = Number(data?.pagination?.total_count || 0);
    const nextOffset = offset + rawResults.length;
    const hasMore = rawResults.length > 0 && (totalCount > 0 ? nextOffset < totalCount : rawResults.length === limit);

    return {
      ok: true,
      results,
      next: hasMore && nextOffset < 4999 ? String(nextOffset) : '',
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Unable to reach Giphy' };
  }
}

// ---------------------------------------------------------------------------
// 3. SSRF-Protected Link Preview Fetcher (3s timeout, size cap, IP validation)
// ---------------------------------------------------------------------------
const MAX_PREVIEW_BYTES = 512 * 1024;
const PREVIEW_TIMEOUT_MS = 3000;

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0) return true; // 192.0.0.0/24 & 192.0.2.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19 || b === 51)) return true; // benchmark / TEST-NET-2
  if (a === 203 && b === 0) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved
  return false;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.split('%')[0].trim().toLowerCase();
  const ver = net.isIP(clean);
  if (ver === 4) return isPrivateOrReservedIpv4(clean);
  if (ver === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateOrReservedIpv4(mapped);
      return true;
    }
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // Unique local fc00::/7
    if (
      clean.startsWith('fe8') ||
      clean.startsWith('fe9') ||
      clean.startsWith('fea') ||
      clean.startsWith('feb')
    ) {
      return true; // Link-local fe80::/10
    }
    if (clean.startsWith('ff')) return true; // Multicast
    return false;
  }
  return true;
}

export async function validatePublicHttpUrl(rawUrl: string): Promise<URL | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return null;
  }

  if (net.isIP(host)) {
    return isPrivateOrReservedIp(host) ? null : parsed;
  }

  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records || records.length === 0) return null;
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return null;
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function extractMetaContent(html: string, keys: string[]): string {
  const metaRegex = /<meta\s+[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaRegex.exec(html)) !== null) {
    const tag = match[0];
    const nameMatch = /(?:property|name)=["']([^"']+)["']/i.exec(tag);
    if (!nameMatch) continue;
    const key = nameMatch[1].trim().toLowerCase();
    if (!keys.includes(key)) continue;
    const contentMatch = /content=["']([^"']*)["']/i.exec(tag);
    if (contentMatch && contentMatch[1].trim()) {
      return decodeHtmlEntities(contentMatch[1].trim());
    }
  }
  return '';
}

export function extractFirstHttpUrl(text: string): string | null {
  const match = /https?:\/\/[^\s<>"'`]+/i.exec(text);
  if (!match) return null;
  let url = match[0].replace(/[),.!?;:]+$/, '');
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export async function fetchSafeLinkPreview(rawUrl: string): Promise<LinkPreviewData | null> {
  const deadline = Date.now() + PREVIEW_TIMEOUT_MS;
  let currentUrl = await validatePublicHttpUrl(rawUrl);
  if (!currentUrl) return null;

  try {
    let response: Response | null = null;
    for (let hop = 0; hop < 3; hop++) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 100) return null;

      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(remainingMs),
        headers: {
          'User-Agent': 'ChezaDM-LinkPreview/1.0 (+https://chezadm.app)',
          Accept: 'text/html,application/xhtml+xml',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) return null;
        const resolved = new URL(location, currentUrl).toString();
        const checked = await validatePublicHttpUrl(resolved);
        if (!checked) return null;
        currentUrl = checked;
        continue;
      }
      break;
    }

    if (!response || !response.ok) return null;
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
      return null;
    }

    const contentLenHeader = Number(response.headers.get('content-length') || 0);
    if (contentLenHeader > MAX_PREVIEW_BYTES * 2) return null;

    const reader = response.body?.getReader();
    if (!reader) return null;

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (totalBytes < MAX_PREVIEW_BYTES) {
      if (Date.now() > deadline) {
        reader.cancel().catch(() => {});
        break;
      }
      const { done, value } = await reader.read();
      if (done || !value) break;
      const slice =
        totalBytes + value.byteLength > MAX_PREVIEW_BYTES
          ? value.subarray(0, MAX_PREVIEW_BYTES - totalBytes)
          : value;
      chunks.push(slice);
      totalBytes += slice.byteLength;
      if (totalBytes >= MAX_PREVIEW_BYTES) {
        reader.cancel().catch(() => {});
        break;
      }
    }

    const html = new TextDecoder('utf-8', { fatal: false }).decode(Buffer.concat(chunks));
    const ogTitle = extractMetaContent(html, ['og:title', 'twitter:title']);
    const titleTagMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    const title = (ogTitle || (titleTagMatch ? decodeHtmlEntities(titleTagMatch[1].trim()) : '')).slice(0, 140);
    const description = extractMetaContent(html, [
      'og:description',
      'twitter:description',
      'description',
    ]).slice(0, 240);
    const rawImg = extractMetaContent(html, ['og:image', 'twitter:image', 'og:image:url']);

    let safeImage: string | undefined;
    if (rawImg) {
      try {
        const resolvedImg = new URL(rawImg, currentUrl).toString();
        const checkedImg = await validatePublicHttpUrl(resolvedImg);
        if (checkedImg) {
          safeImage = checkedImg.toString();
        }
      } catch {
        safeImage = undefined;
      }
    }

    if (!title && !description && !safeImage) {
      return null;
    }

    return {
      url: currentUrl.toString(),
      domain: currentUrl.hostname.replace(/^www\./i, ''),
      title: title || currentUrl.hostname,
      description: description || undefined,
      image: safeImage,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 4. Cloudinary Signed Uploads & Local Authenticated Media Storage Fallback
// ---------------------------------------------------------------------------
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB cap

export const ALLOWED_MEDIA_MIME_TYPES = new Set([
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

export function normalizeAllowedMime(rawMime: string): string {
  const base = rawMime.split(';')[0].trim().toLowerCase();
  if (base === 'image/jpg' || base === 'image/pjpeg') return 'image/jpeg';
  if (
    base === 'video/x-mp4' ||
    base === 'video/mpeg4' ||
    base === 'video/mp4v-es' ||
    base === 'application/mp4' ||
    base === 'video/x-m4v' ||
    base === 'video/m4v'
  ) {
    return 'video/mp4';
  }
  if (base === 'video/x-quicktime') return 'video/quicktime';
  if (base === 'video/x-webm') return 'video/webm';
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/mp3' || base === 'audio/x-mp3') return 'audio/mpeg';
  return base;
}

export function getCloudinaryConfig() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim() || '';
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim() || '';
  return {
    configured: Boolean(cloudName && apiKey && apiSecret),
    cloudName,
    apiKey,
    apiSecret,
  };
}

export function signCloudinaryUploadParams(input: {
  mimeType: string;
  fileSize: number;
  kind?: 'image' | 'video' | 'audio' | 'file';
}) {
  const cleanMime = normalizeAllowedMime(input.mimeType);
  if (!ALLOWED_MEDIA_MIME_TYPES.has(cleanMime)) {
    return { ok: false as const, status: 400, error: 'Unsupported file type.' };
  }
  if (!Number.isFinite(input.fileSize) || input.fileSize <= 0 || input.fileSize > MAX_UPLOAD_BYTES) {
    return { ok: false as const, status: 400, error: 'File must be between 1 byte and 10 MB.' };
  }

  const cfg = getCloudinaryConfig();
  if (!cfg.configured) {
    return { ok: true as const, mode: 'local' as const };
  }

  const resourceType =
    cleanMime.startsWith('image/')
      ? 'image'
      : cleanMime.startsWith('video/') || cleanMime.startsWith('audio/')
        ? 'video'
        : 'raw';
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = 'chezadm_uploads';
  const paramsToSign: Record<string, string | number> = {
    folder,
    timestamp,
    type: 'upload',
  };
  const signature = cloudinary.utils.api_sign_request(paramsToSign, cfg.apiSecret);

  return {
    ok: true as const,
    mode: 'cloudinary' as const,
    cloudName: cfg.cloudName,
    apiKey: cfg.apiKey,
    timestamp,
    signature,
    folder,
    resourceType,
  };
}

const LOCAL_UPLOAD_DIR = path.resolve(process.cwd(), 'data', 'uploads');
const UPLOAD_SECRET_FILE = path.resolve(process.cwd(), 'data', '.upload_signing_secret');
let cachedUploadSecret: string | null = null;

function getUploadSigningSecret(): string {
  if (cachedUploadSecret) return cachedUploadSecret;
  const fromEnv =
    process.env.UPLOAD_SIGNING_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.DATABASE_URL?.trim();
  if (fromEnv) {
    cachedUploadSecret = crypto
      .createHash('sha256')
      .update(`chezadm-upload-v1:${fromEnv}`)
      .digest('hex');
    return cachedUploadSecret;
  }
  try {
    const existing = fsSync.readFileSync(UPLOAD_SECRET_FILE, 'utf8').trim();
    if (existing.length >= 32) {
      cachedUploadSecret = existing;
      return cachedUploadSecret;
    }
  } catch {
    // create below
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fsSync.mkdirSync(path.dirname(UPLOAD_SECRET_FILE), { recursive: true });
    fsSync.writeFileSync(UPLOAD_SECRET_FILE, generated, { mode: 0o600 });
  } catch {
    // in-memory fallback if filesystem is read-only
  }
  cachedUploadSecret = generated;
  return cachedUploadSecret;
}

export function signUploadFileId(storedId: string): string {
  return crypto
    .createHmac('sha256', getUploadSigningSecret())
    .update(`file:${storedId}`)
    .digest('hex')
    .slice(0, 32);
}

export function verifyUploadSignature(storedId: string, providedSig: string): boolean {
  if (!storedId || typeof providedSig !== 'string' || !/^[a-f0-9]{32}$/i.test(providedSig)) {
    return false;
  }
  const expected = signUploadFileId(storedId);
  return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(providedSig.toLowerCase(), 'utf8'));
}

export function verifyFileMagicBytes(buffer: Buffer, cleanMime: string, isEncrypted: boolean): boolean {
  if (isEncrypted) {
    // Encrypted payloads upload as application/octet-stream (minimum GCM tag length 16 bytes)
    return cleanMime === 'application/octet-stream' && buffer.byteLength >= 16;
  }
  if (buffer.byteLength < 2) {
    return cleanMime === 'text/plain' || cleanMime === 'text/csv';
  }
  switch (cleanMime) {
    case 'image/jpeg':
      return buffer.byteLength >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/png':
      return (
        buffer.byteLength >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      );
    case 'image/gif': {
      const hdr = buffer.subarray(0, 6).toString('ascii');
      return hdr === 'GIF87a' || hdr === 'GIF89a';
    }
    case 'image/webp':
      return (
        buffer.byteLength >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'video/mp4':
    case 'video/quicktime':
    case 'audio/mp4': {
      if (buffer.byteLength < 12) return false;
      const topAtom = buffer.subarray(4, 8).toString('ascii');
      if (
        topAtom === 'ftyp' ||
        topAtom === 'moov' ||
        topAtom === 'mdat' ||
        topAtom === 'free' ||
        topAtom === 'wide' ||
        topAtom === 'skip' ||
        topAtom === 'pnot'
      ) {
        return true;
      }
      return buffer.subarray(0, Math.min(4096, buffer.byteLength)).includes(Buffer.from('ftyp', 'ascii'));
    }
    case 'video/webm':
    case 'audio/webm':
      return (
        buffer.byteLength >= 4 &&
        buffer[0] === 0x1a &&
        buffer[1] === 0x45 &&
        buffer[2] === 0xdf &&
        buffer[3] === 0xa3
      );
    case 'audio/ogg':
      return buffer.byteLength >= 4 && buffer.subarray(0, 4).toString('ascii') === 'OggS';
    case 'audio/wav':
      return (
        buffer.byteLength >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WAVE'
      );
    case 'audio/mpeg':
      return (
        (buffer.byteLength >= 3 && buffer.subarray(0, 3).toString('ascii') === 'ID3') ||
        (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
      );
    case 'application/pdf':
      return buffer.byteLength >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    case 'application/zip':
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
    case 'application/vnd.openxmlformats-officedocument.presentationml.presentation':
      return buffer.byteLength >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
    case 'text/plain':
    case 'text/csv':
    case 'application/json': {
      // Reject binary files pretending to be text/json
      const sample = buffer.subarray(0, Math.min(4096, buffer.byteLength));
      if (sample.includes(0)) return false;
      if (cleanMime === 'application/json') {
        const trimmed = buffer.toString('utf8', 0, Math.min(256, buffer.byteLength)).trimStart();
        return trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.startsWith('"');
      }
      return true;
    }
    default:
      return false;
  }
}

export async function saveLocalMediaUpload(params: {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  encrypted?: boolean;
}): Promise<{ id: string; url: string; mimeType: string; size: number; name: string }> {
  const cleanMime = normalizeAllowedMime(params.mimeType);
  const isEncrypted = Boolean(params.encrypted);
  if (!isEncrypted && !ALLOWED_MEDIA_MIME_TYPES.has(cleanMime)) {
    throw Object.assign(new Error('Unsupported file type.'), { status: 400 });
  }
  if (isEncrypted && cleanMime !== 'application/octet-stream') {
    throw Object.assign(new Error('Encrypted uploads must use application/octet-stream.'), { status: 400 });
  }
  if (params.buffer.byteLength <= 0) {
    throw Object.assign(new Error('File cannot be empty.'), { status: 400 });
  }
  if (params.buffer.byteLength > MAX_UPLOAD_BYTES) {
    throw Object.assign(new Error('File exceeds 10 MB limit.'), { status: 400 });
  }
  if (!verifyFileMagicBytes(params.buffer, cleanMime, isEncrypted)) {
    throw Object.assign(new Error('File contents do not match declared file format.'), { status: 400 });
  }

  await fs.mkdir(LOCAL_UPLOAD_DIR, { recursive: true });
  const id = crypto.randomUUID();
  const safeExt = isEncrypted
    ? 'enc'
    : cleanMime.split('/')[1]?.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin';
  const storedName = `${id}.${safeExt}`;
  const filePath = path.resolve(LOCAL_UPLOAD_DIR, storedName);
  if (!filePath.startsWith(LOCAL_UPLOAD_DIR + path.sep)) {
    throw Object.assign(new Error('Invalid storage path'), { status: 400 });
  }

  const cleanName = isEncrypted
    ? 'encrypted.enc'
    : path.basename(params.fileName || `upload.${safeExt}`).slice(0, 120);
  await fs.writeFile(filePath, params.buffer);
  await fs.writeFile(
    `${filePath}.meta.json`,
    JSON.stringify({
      mimeType: cleanMime,
      name: cleanName,
      size: params.buffer.byteLength,
      encrypted: isEncrypted,
    })
  );

  const sig = signUploadFileId(storedName);
  return {
    id: storedName,
    url: `/api/uploads/files/${encodeURIComponent(storedName)}?s=${sig}`,
    mimeType: cleanMime,
    size: params.buffer.byteLength,
    name: cleanName,
  };
}

export async function readLocalMediaUpload(
  storedId: string
): Promise<{ filePath: string; mimeType: string; name: string; encrypted?: boolean } | null> {
  if (!/^[a-f0-9-]+\.[a-z0-9]{1,8}$/i.test(storedId)) return null;
  const filePath = path.resolve(LOCAL_UPLOAD_DIR, storedId);
  if (!filePath.startsWith(LOCAL_UPLOAD_DIR + path.sep)) return null;

  try {
    const metaRaw = await fs.readFile(`${filePath}.meta.json`, 'utf8');
    const meta = JSON.parse(metaRaw);
    await fs.access(filePath);
    return {
      filePath,
      mimeType: typeof meta?.mimeType === 'string' ? meta.mimeType : 'application/octet-stream',
      name: typeof meta?.name === 'string' ? meta.name : storedId,
      encrypted: Boolean(meta?.encrypted),
    };
  } catch {
    return null;
  }
}

export async function resolveImageInputToDataUrl(imageInput: string): Promise<string | null> {
  const trimmed = imageInput.trim();
  if (!trimmed) return null;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed;
  }

  if (trimmed.startsWith('/api/uploads/files/')) {
    const rawId = decodeURIComponent(trimmed.slice('/api/uploads/files/'.length).split('?')[0]);
    const asset = await readLocalMediaUpload(rawId);
    if (!asset || !asset.mimeType.startsWith('image/')) return null;
    const buf = await fs.readFile(asset.filePath);
    if (buf.byteLength > MAX_UPLOAD_BYTES) return null;
    return `data:${asset.mimeType};base64,${buf.toString('base64')}`;
  }

  const checkedUrl = await validatePublicHttpUrl(trimmed);
  if (!checkedUrl || checkedUrl.protocol !== 'https:') return null;

  try {
    const res = await fetch(checkedUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'image/*' },
    });
    if (!res.ok) return null;
    const contentType = normalizeAllowedMime(res.headers.get('content-type') || '');
    if (!contentType.startsWith('image/')) return null;
    const lenHeader = Number(res.headers.get('content-length') || 0);
    if (lenHeader > MAX_UPLOAD_BYTES) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_UPLOAD_BYTES) return null;
    return `data:${contentType};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 5. Web Push Notifications (web-push + VAPID keys from env)
// ---------------------------------------------------------------------------
let vapidConfigured = false;
function ensureVapidConfigured(): string | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || '';
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@chezadm.app';
  if (!publicKey || !privateKey) return null;
  if (!vapidConfigured) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
  }
  return publicKey;
}

export function getVapidPublicKey(): string | null {
  return ensureVapidConfigured();
}

export interface StoredPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export async function sendWebPushBatch(
  subscriptions: StoredPushSubscription[],
  payload: {
    title: string;
    body: string;
    roomId: string;
    messageId: string;
    url: string;
    silent?: boolean;
    urgent?: boolean;
  },
  onExpiredEndpoint: (endpoint: string) => Promise<void>
): Promise<void> {
  if (!ensureVapidConfigured() || subscriptions.length === 0) return;

  const serialized = JSON.stringify(payload);
  await Promise.allSettled(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          serialized,
          {
            TTL: 60 * 60 * 12,
            urgency: payload.urgent ? 'high' : 'normal',
          }
        );
      } catch (err: any) {
        const statusCode = Number(err?.statusCode || 0);
        if (statusCode === 410 || statusCode === 404) {
          await onExpiredEndpoint(sub.endpoint).catch(() => {});
        }
      }
    })
  );
}

export interface StoredMobilePushToken {
  userId: string;
  token: string;
  platform: string;
  provider: string;
}

export async function sendMobilePushBatch(
  tokens: StoredMobilePushToken[],
  payload: {
    title: string;
    body: string;
    roomId: string;
    messageId: string;
    channelId?: string;
    silent?: boolean;
    urgent?: boolean;
    badgeByUserId?: Record<string, number>;
  },
  onInvalidToken: (token: string) => Promise<void>
): Promise<void> {
  if (tokens.length === 0) return;

  const expoTokens = tokens.filter(
    (t) => t.provider === 'expo' || t.token.startsWith('ExponentPushToken[') || t.token.startsWith('ExpoPushToken[')
  );
  const fcmTokens = tokens.filter(
    (t) => !expoTokens.includes(t) && t.token.length >= 20
  );

  // 1. Expo Push API (zero extra server keys needed for ExponentPushToken[...])
  if (expoTokens.length > 0) {
    const messages = expoTokens.map((entry) => ({
      to: entry.token,
      title: payload.title,
      body: payload.body,
      sound: payload.silent ? null : 'default',
      priority: payload.urgent ? 'high' : 'high',
      channelId: payload.channelId || 'chezadm_messages_v2',
      badge: Math.max(0, Number(payload.badgeByUserId?.[entry.userId] ?? 1)),
      data: {
        roomId: payload.roomId,
        messageId: payload.messageId,
        url: payload.roomId ? `chezadm:///${encodeURIComponent(payload.roomId)}` : 'chezadm://',
      },
    }));

    // Expo Push accepts batches of up to 100 messages per request
    for (let i = 0; i < messages.length; i += 100) {
      const chunk = messages.slice(i, i + 100);
      const chunkTokens = expoTokens.slice(i, i + 100);
      try {
        const res = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(chunk),
        });
        if (!res.ok) continue;
        const json = (await res.json().catch(() => null)) as {
          data?: Array<{ status?: string; details?: { error?: string } }>;
        } | null;
        if (Array.isArray(json?.data)) {
          await Promise.allSettled(
            json.data.map(async (ticket, idx) => {
              if (
                ticket?.status === 'error' &&
                ticket?.details?.error === 'DeviceNotRegistered' &&
                chunkTokens[idx]
              ) {
                await onInvalidToken(chunkTokens[idx].token).catch(() => {});
              }
            })
          );
        }
      } catch {
        // Ignore transient push gateway failures
      }
    }
  }

  // 2. Optional legacy FCM HTTP API (if FCM_SERVER_KEY is configured in environment)
  const fcmServerKey = (process.env.FCM_SERVER_KEY || '').trim();
  if (fcmTokens.length > 0 && fcmServerKey) {
    await Promise.allSettled(
      fcmTokens.map(async (entry) => {
        try {
          const badge = Math.max(0, Number(payload.badgeByUserId?.[entry.userId] ?? 1));
          const res = await fetch('https://fcm.googleapis.com/fcm/send', {
            method: 'POST',
            headers: {
              Authorization: `key=${fcmServerKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              to: entry.token,
              priority: 'high',
              notification: {
                title: payload.title,
                body: payload.body,
                sound: payload.silent ? undefined : 'default',
                android_channel_id: payload.channelId || 'chezadm_messages_v2',
                badge,
              },
              data: {
                roomId: payload.roomId,
                messageId: payload.messageId,
                badge: String(badge),
              },
            }),
          });
          if (!res.ok) return;
          const json = (await res.json().catch(() => null)) as {
            results?: Array<{ error?: string }>;
          } | null;
          const errCode = json?.results?.[0]?.error;
          if (errCode === 'NotRegistered' || errCode === 'InvalidRegistration') {
            await onInvalidToken(entry.token).catch(() => {});
          }
        } catch {
          // Ignore transient FCM errors
        }
      })
    );
  }
}

// ---------------------------------------------------------------------------
// 6. LiveKit Server-Issued Call Token
// ---------------------------------------------------------------------------
export async function createLiveKitCallToken(params: {
  roomId: string;
  userId: string;
  displayName: string;
}): Promise<
  | { ok: true; token: string; url: string; roomName: string }
  | { ok: false; configured: boolean; error: string }
> {
  const url = process.env.LIVEKIT_URL?.trim() || '';
  const apiKey = process.env.LIVEKIT_API_KEY?.trim() || '';
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim() || '';

  if (!url || !apiKey || !apiSecret) {
    return {
      ok: false,
      configured: false,
      error: 'LiveKit credentials (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET) are not configured.',
    };
  }

  const roomName = `chezadm-${params.roomId}`;
  const at = new AccessToken(apiKey, apiSecret, {
    identity: params.userId,
    name: params.displayName,
    ttl: '2h',
  });
  at.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });

  const token = await at.toJwt();
  return {
    ok: true,
    token,
    url,
    roomName,
  };
}
