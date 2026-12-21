/**
 * Pure-JS E2EE decryption engine for React Native (Hermes).
 *
 * Matches web `utils/e2ee.ts` byte-for-byte:
 * - RFC 7638 canonical P-256 JWK fingerprint (SHA-256, base64url)
 * - ECDH P-256 shared secret (32-byte X coordinate)
 * - HKDF-SHA256 (salt: `ChezaDM-Salt-v1|${roomId}`, info: `ChezaDM-E2EE-v1|${roomId}|${sortedPair}`)
 * - AES-256-GCM decrypt with `aad = UTF8(roomId)`
 *
 * Unlocked identity bundles are stored encrypted at rest: a random 256-bit key
 * lives in SecureStore, and the AES-GCM encrypted bundle lives in app-private
 * documentDirectory (avoids Android SecureStore's ~2 KB value size limit).
 */
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { p256 } from '@noble/curves/p256';
import { gcm } from '@noble/ciphers/aes';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';

export const E2EE_PREFIX = 'e2ee:v1:';
const STORAGE_KEY_NAME = 'chezadm_e2ee_wrap_key_v1';

export interface MobileJwk {
  kty: string;
  crv?: string;
  x?: string;
  y?: string;
  d?: string;
}

export interface MobileKeyRecord {
  fingerprint: string;
  publicKeyJwk: MobileJwk;
  privateKeyJwk: MobileJwk;
  createdAt: number;
}

export interface MobileIdentityBundle {
  userId: string;
  active: MobileKeyRecord;
  history: Record<string, MobileKeyRecord>;
}

export interface RemoteE2eeBundlePayload {
  active: MobileKeyRecord;
  history?: Record<string, MobileKeyRecord>;
}

interface E2eeTextEnvelope {
  v: 1;
  iv: string;
  ct: string;
  sp: string;
  rp?: string;
  pk?: string;
  rpk?: string;
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += B64_CHARS[(triple >> 18) & 63];
    out += B64_CHARS[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? B64_CHARS[(triple >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64_CHARS[triple & 63] : '=';
  }
  return out;
}

function base64ToBytes(input: string): Uint8Array {
  const clean = input.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '');
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4);
  const padCount = padded.endsWith('==') ? 2 : padded.endsWith('=') ? 1 : 0;
  const outLen = Math.max(0, (padded.length / 4) * 3 - padCount);
  const out = new Uint8Array(outLen);
  let outIdx = 0;
  for (let i = 0; i < padded.length; i += 4) {
    const a = B64_CHARS.indexOf(padded[i]);
    const b = B64_CHARS.indexOf(padded[i + 1]);
    const c = padded[i + 2] === '=' ? 0 : B64_CHARS.indexOf(padded[i + 2]);
    const d = padded[i + 3] === '=' ? 0 : B64_CHARS.indexOf(padded[i + 3]);
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    if (outIdx < outLen) out[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < outLen) out[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < outLen) out[outIdx++] = triple & 0xff;
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function normalizePublicJwk(raw: MobileJwk | string | undefined | null): MobileJwk | null {
  if (!raw) return null;
  try {
    const parsed = typeof raw === 'string' ? (JSON.parse(raw) as MobileJwk) : raw;
    if (
      !parsed ||
      parsed.kty !== 'EC' ||
      parsed.crv !== 'P-256' ||
      typeof parsed.x !== 'string' ||
      typeof parsed.y !== 'string'
    ) {
      return null;
    }
    return { kty: 'EC', crv: 'P-256', x: parsed.x, y: parsed.y };
  } catch {
    return null;
  }
}

export function computePublicJwkFingerprint(jwk: MobileJwk | string): string {
  const norm = normalizePublicJwk(jwk);
  if (!norm) throw new Error('Invalid ECDH P-256 public key');
  const canonical = JSON.stringify({
    crv: norm.crv,
    kty: norm.kty,
    x: norm.x,
    y: norm.y,
  });
  const digest = sha256(textEncoder.encode(canonical));
  return bytesToBase64Url(digest);
}

export function formatFingerprintShort(fp?: string | null): string {
  if (!fp) return 'Not initialized';
  const clean = fp.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 16);
  return clean.match(/.{1,4}/g)?.join(' ') || fp;
}

function jwkToUncompressedPublicKey(jwk: MobileJwk): Uint8Array {
  const x = base64ToBytes(jwk.x!);
  const y = base64ToBytes(jwk.y!);
  if (x.length !== 32 || y.length !== 32) {
    throw new Error('Invalid P-256 public key coordinate length');
  }
  const pub = new Uint8Array(65);
  pub[0] = 0x04;
  pub.set(x, 1);
  pub.set(y, 33);
  return pub;
}

const derivedKeyCache = new Map<string, Uint8Array>();
const plaintextCache = new Map<string, string>();

function deriveSharedAesKeyBytes(
  privateKeyJwk: MobileJwk,
  privateFingerprint: string,
  peerPublicRaw: MobileJwk | string,
  roomId: string
): Uint8Array {
  const peerJwk = normalizePublicJwk(peerPublicRaw);
  if (!peerJwk) throw new Error('Invalid peer public key');
  if (!privateKeyJwk.d) throw new Error('Missing private key scalar');
  const peerFp = computePublicJwkFingerprint(peerJwk);
  const cacheKey = `${roomId}|${privateFingerprint}|${peerFp}`;
  const cached = derivedKeyCache.get(cacheKey);
  if (cached) return cached;

  const privBytes = base64ToBytes(privateKeyJwk.d);
  const peerPubBytes = jwkToUncompressedPublicKey(peerJwk);
  // getSharedSecret returns 33-byte compressed (02/03 || X) or 65-byte uncompressed;
  // WebCrypto ECDH deriveBits(256) uses strictly the 32-byte X coordinate.
  const shared = p256.getSharedSecret(privBytes, peerPubBytes, false);
  const sharedX = shared.slice(1, 33);

  const sortedPair =
    privateFingerprint <= peerFp
      ? `${privateFingerprint}:${peerFp}`
      : `${peerFp}:${privateFingerprint}`;
  const salt = textEncoder.encode(`ChezaDM-Salt-v1|${roomId}`);
  const info = textEncoder.encode(`ChezaDM-E2EE-v1|${roomId}|${sortedPair}`);
  const aesKey = hkdf(sha256, sharedX, salt, info, 32);

  if (derivedKeyCache.size > 200) derivedKeyCache.clear();
  derivedKeyCache.set(cacheKey, aesKey);
  return aesKey;
}

export function isEncryptedContent(content?: string | null): boolean {
  return typeof content === 'string' && content.startsWith(E2EE_PREFIX);
}

export function decryptTextEnvelopeSync(params: {
  content: string;
  roomId: string;
  senderId: string;
  myUserId: string;
  myBundle: MobileIdentityBundle;
  peerPublicKey?: string;
}): string | null {
  const { content, roomId, senderId, myUserId, myBundle, peerPublicKey } = params;
  if (!isEncryptedContent(content) || !myBundle?.active?.privateKeyJwk) return null;

  const memoKey = `${roomId}|${myBundle.active.fingerprint}|${content}`;
  const hit = plaintextCache.get(memoKey);
  if (hit !== undefined) return hit;

  try {
    const rawJson = content.slice(E2EE_PREFIX.length);
    const env = JSON.parse(rawJson) as E2eeTextEnvelope;
    if (!env || env.v !== 1 || !env.iv || !env.ct) return null;

    const iAmSender = senderId === myUserId;
    const primaryRecord = iAmSender
      ? (env.sp ? myBundle.history?.[env.sp] : undefined) || myBundle.active
      : (env.rp ? myBundle.history?.[env.rp] : undefined) || myBundle.active;

    const candidatePeerKeys: string[] = [];
    const pushPub = (p?: string) => {
      if (p && !candidatePeerKeys.includes(p)) candidatePeerKeys.push(p);
    };
    if (iAmSender) {
      pushPub(peerPublicKey);
      pushPub(env.rpk);
      pushPub(env.pk);
    } else {
      pushPub(env.pk);
      pushPub(peerPublicKey);
      pushPub(env.rpk);
    }

    const myCandidates: MobileKeyRecord[] = [
      primaryRecord,
      ...Object.values(myBundle.history || {}).filter(
        (r) => r && r.fingerprint !== primaryRecord?.fingerprint
      ),
    ].filter(Boolean);

    const ivBytes = base64ToBytes(env.iv);
    const ctBytes = base64ToBytes(env.ct);
    const aad = textEncoder.encode(roomId);

    for (const privRec of myCandidates) {
      if (!privRec?.privateKeyJwk?.d) continue;
      for (const pubStr of candidatePeerKeys) {
        try {
          const aesKey = deriveSharedAesKeyBytes(
            privRec.privateKeyJwk,
            privRec.fingerprint,
            pubStr,
            roomId
          );
          const plainBytes = gcm(aesKey, ivBytes, aad).decrypt(ctBytes);
          const text = textDecoder.decode(plainBytes);
          if (plaintextCache.size > 1500) plaintextCache.clear();
          plaintextCache.set(memoKey, text);
          return text;
        } catch {
          // Try next historical key pair if key rotation happened
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function clearE2eeMemoryCaches(): void {
  derivedKeyCache.clear();
  plaintextCache.clear();
}

export function isValidRemoteBundle(raw: unknown): raw is RemoteE2eeBundlePayload {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as RemoteE2eeBundlePayload;
  const active = candidate.active;
  return Boolean(
    active &&
      typeof active.fingerprint === 'string' &&
      active.fingerprint &&
      active.privateKeyJwk &&
      active.publicKeyJwk &&
      active.privateKeyJwk.kty === 'EC' &&
      active.privateKeyJwk.crv === 'P-256' &&
      typeof active.privateKeyJwk.d === 'string' &&
      normalizePublicJwk(active.publicKeyJwk)
  );
}

// ── Encrypted persistence (SecureStore key + private app file) ───────────────

function bundleFilePath(userId: string): string | null {
  if (!FileSystem.documentDirectory) return null;
  const safe = String(userId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safe) return null;
  return `${FileSystem.documentDirectory}chezadm_e2ee_${safe}.enc`;
}

async function getOrCreateWrapKey(): Promise<Uint8Array> {
  const existing = await SecureStore.getItemAsync(STORAGE_KEY_NAME);
  if (existing) {
    const bytes = base64ToBytes(existing);
    if (bytes.length === 32) return bytes;
  }
  const fresh = Crypto.getRandomBytes(32);
  await SecureStore.setItemAsync(STORAGE_KEY_NAME, bytesToBase64(fresh));
  return fresh;
}

export async function saveMobileIdentityBundle(
  userId: string,
  payload: RemoteE2eeBundlePayload,
  existing?: MobileIdentityBundle | null
): Promise<MobileIdentityBundle> {
  const mergedHistory: Record<string, MobileKeyRecord> = {
    ...(existing?.history || {}),
    ...(payload.history || {}),
    [payload.active.fingerprint]: payload.active,
  };
  if (existing?.active?.fingerprint && !mergedHistory[existing.active.fingerprint]) {
    mergedHistory[existing.active.fingerprint] = existing.active;
  }
  const bundle: MobileIdentityBundle = {
    userId,
    active: payload.active,
    history: mergedHistory,
  };

  const filePath = bundleFilePath(userId);
  if (filePath) {
    try {
      const key = await getOrCreateWrapKey();
      const iv = Crypto.getRandomBytes(12);
      const plaintext = textEncoder.encode(JSON.stringify(bundle));
      const ct = gcm(key, iv, textEncoder.encode(userId)).encrypt(plaintext);
      const envelope = JSON.stringify({
        v: 1,
        iv: bytesToBase64(iv),
        ct: bytesToBase64(ct),
      });
      await FileSystem.writeAsStringAsync(filePath, envelope);
    } catch {
      // Keep working in memory even if disk write fails
    }
  }
  plaintextCache.clear();
  return bundle;
}

export async function loadMobileIdentityBundle(
  userId: string
): Promise<MobileIdentityBundle | null> {
  const filePath = bundleFilePath(userId);
  if (!filePath) return null;
  try {
    const raw = await FileSystem.readAsStringAsync(filePath);
    if (!raw) return null;
    const envelope = JSON.parse(raw) as { v?: number; iv?: string; ct?: string };
    if (!envelope.iv || !envelope.ct) return null;
    const keyStr = await SecureStore.getItemAsync(STORAGE_KEY_NAME);
    if (!keyStr) return null;
    const key = base64ToBytes(keyStr);
    if (key.length !== 32) return null;
    const plain = gcm(key, base64ToBytes(envelope.iv), textEncoder.encode(userId)).decrypt(
      base64ToBytes(envelope.ct)
    );
    const parsed = JSON.parse(textDecoder.decode(plain)) as MobileIdentityBundle;
    if (!parsed?.active?.privateKeyJwk || !isValidRemoteBundle(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function clearMobileIdentityBundle(userId?: string | null): Promise<void> {
  clearE2eeMemoryCaches();
  if (!userId) return;
  const filePath = bundleFilePath(userId);
  if (filePath) {
    try {
      await FileSystem.deleteAsync(filePath, { idempotent: true });
    } catch {
      // ignore
    }
  }
}
