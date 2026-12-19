import type { E2eeMeta, Message, MessageMeta, MessageType, MomentReplyMeta } from '../types';

export const E2EE_PREFIX = 'e2ee:v1:';
const E2EE_BACKUP_PREFIX = 'chezadm-e2ee-backup:v1:';
const IDB_NAME = 'chezadm_e2ee_v1';
const IDB_STORE = 'identities';

export interface StoredKeyRecord {
  fingerprint: string;
  publicKeyJwk: JsonWebKey;
  privateKeyJwk: JsonWebKey;
  createdAt: number;
}

export interface StoredIdentityBundle {
  userId: string;
  active: StoredKeyRecord;
  history: Record<string, StoredKeyRecord>;
}

export interface E2eeTextEnvelope {
  v: 1;
  iv: string;
  ct: string;
  sp: string;
  rp?: string;
  pk?: string;
  rpk?: string;
}

export interface E2eeMediaPayload {
  v: 1;
  k?: string;
  iv?: string;
  mimeType?: string;
  name?: string;
  size?: number;
  caption?: string;
  durationSec?: number;
  waveform?: number[];
  momentReply?: MomentReplyMeta;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  return buf;
}

function getSubtle(): SubtleCrypto {
  const subtle = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;
  if (!subtle) {
    throw new Error('Web Crypto API is unavailable in this environment');
  }
  return subtle;
}

export function isE2eeSupported(): boolean {
  return Boolean(typeof globalThis !== 'undefined' && globalThis.crypto?.subtle);
}

export function normalizePublicJwk(raw: JsonWebKey | string): JsonWebKey | null {
  try {
    const parsed = typeof raw === 'string' ? (JSON.parse(raw) as JsonWebKey) : raw;
    if (
      !parsed ||
      parsed.kty !== 'EC' ||
      parsed.crv !== 'P-256' ||
      typeof parsed.x !== 'string' ||
      typeof parsed.y !== 'string'
    ) {
      return null;
    }
    return {
      kty: 'EC',
      crv: 'P-256',
      x: parsed.x,
      y: parsed.y,
    };
  } catch {
    return null;
  }
}

export function serializePublicJwk(jwk: JsonWebKey): string {
  const norm = normalizePublicJwk(jwk);
  if (!norm) throw new Error('Invalid ECDH P-256 public key');
  return JSON.stringify({ crv: norm.crv, kty: norm.kty, x: norm.x, y: norm.y });
}

export async function computePublicJwkFingerprint(jwk: JsonWebKey | string): Promise<string> {
  const norm = normalizePublicJwk(jwk);
  if (!norm) throw new Error('Invalid ECDH P-256 public key');
  // RFC 7638 canonical JSON key members in lexicographical order: crv, kty, x, y
  const canonical = JSON.stringify({
    crv: norm.crv,
    kty: norm.kty,
    x: norm.x,
    y: norm.y,
  });
  const digest = await getSubtle().digest('SHA-256', new TextEncoder().encode(canonical));
  return bytesToBase64Url(new Uint8Array(digest));
}

export function formatFingerprintShort(fp?: string | null): string {
  if (!fp) return 'Not initialized';
  const clean = fp.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 16);
  return clean.match(/.{1,4}/g)?.join(' ') || fp;
}

export async function computeSafetyNumber(
  myPublicKeyRaw: string | JsonWebKey,
  peerPublicKeyRaw: string | JsonWebKey
): Promise<string> {
  const myJwk = normalizePublicJwk(myPublicKeyRaw);
  const peerJwk = normalizePublicJwk(peerPublicKeyRaw);
  if (!myJwk || !peerJwk) return '';
  const a = serializePublicJwk(myJwk);
  const b = serializePublicJwk(peerJwk);
  const pair = a <= b ? `${a}|${b}` : `${b}|${a}`;
  const hash = new Uint8Array(await getSubtle().digest('SHA-256', new TextEncoder().encode(pair)));
  // Expand into 60 decimal digits (12 groups of 5 digits) via two SHA-256 rounds
  const hash2 = new Uint8Array(await getSubtle().digest('SHA-256', toArrayBuffer(hash)));
  const combined = new Uint8Array(hash.length + hash2.length);
  combined.set(hash, 0);
  combined.set(hash2, hash.length);

  let digits = '';
  for (let i = 0; i < 60; i += 5) {
    const idx = (i / 5) * 4;
    const val =
      ((combined[idx] << 24) |
        (combined[idx + 1] << 16) |
        (combined[idx + 2] << 8) |
        combined[idx + 3]) >>>
      0;
    digits += String(val % 100000).padStart(5, '0');
  }
  return digits.match(/.{1,5}/g)?.join(' ') || digits;
}

// IndexedDB persistence with localStorage fallback if IDB is blocked in private frames
const memoryIdentityCache = new Map<string, StoredIdentityBundle>();

function openKeyDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'userId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadIdentityBundle(userId: string): Promise<StoredIdentityBundle | null> {
  if (!userId) return null;
  const cached = memoryIdentityCache.get(userId);
  if (cached) return cached;

  const db = await openKeyDb();
  if (db) {
    const bundle = await new Promise<StoredIdentityBundle | null>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(userId);
        req.onsuccess = () => resolve((req.result as StoredIdentityBundle) || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    db.close();
    if (bundle?.active?.privateKeyJwk && bundle?.active?.publicKeyJwk) {
      memoryIdentityCache.set(userId, bundle);
      return bundle;
    }
  }

  try {
    const raw = localStorage.getItem(`chezadm_e2ee_id_${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredIdentityBundle;
      if (parsed?.active?.privateKeyJwk && parsed?.active?.publicKeyJwk) {
        memoryIdentityCache.set(userId, parsed);
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export async function saveIdentityBundle(bundle: StoredIdentityBundle): Promise<void> {
  memoryIdentityCache.set(bundle.userId, bundle);
  const db = await openKeyDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(bundle);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    db.close();
  }
  try {
    localStorage.setItem(`chezadm_e2ee_id_${bundle.userId}`, JSON.stringify(bundle));
  } catch {
    // ignore storage quota errors
  }
}

export async function clearIdentityBundle(userId: string): Promise<void> {
  if (!userId) return;
  memoryIdentityCache.delete(userId);
  const db = await openKeyDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(userId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    db.close();
  }
  try {
    localStorage.removeItem(`chezadm_e2ee_id_${userId}`);
  } catch {
    // ignore
  }
}

export async function getOrCreateIdentityBundle(
  userId: string,
  serverFingerprint?: string
): Promise<{ bundle: StoredIdentityBundle; isNewlyGenerated: boolean; matchesServer: boolean }> {
  const existing = await loadIdentityBundle(userId);
  if (existing) {
    const matchesServer = !serverFingerprint || existing.active.fingerprint === serverFingerprint;
    return { bundle: existing, isNewlyGenerated: false, matchesServer };
  }

  const subtle = getSubtle();
  const keyPair = await subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const publicKeyJwk = normalizePublicJwk(await subtle.exportKey('jwk', keyPair.publicKey))!;
  const privateKeyJwk = await subtle.exportKey('jwk', keyPair.privateKey);
  const fingerprint = await computePublicJwkFingerprint(publicKeyJwk);
  const record: StoredKeyRecord = {
    fingerprint,
    publicKeyJwk,
    privateKeyJwk,
    createdAt: Date.now(),
  };
  const bundle: StoredIdentityBundle = {
    userId,
    active: record,
    history: { [fingerprint]: record },
  };
  await saveIdentityBundle(bundle);
  return {
    bundle,
    isNewlyGenerated: true,
    matchesServer: !serverFingerprint || fingerprint === serverFingerprint,
  };
}

export async function encryptIdentityBackup(
  bundle: StoredIdentityBundle,
  passphrase: string
): Promise<string> {
  const clean = passphrase.trim();
  if (clean.length < 6) {
    throw new Error('Recovery passphrase must be at least 6 characters');
  }
  const subtle = getSubtle();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(clean),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const wrapKey = await subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: 310_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const payload = JSON.stringify({
    active: bundle.active,
    history: bundle.history,
  });
  const encrypted = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    wrapKey,
    new TextEncoder().encode(payload)
  );
  return `${E2EE_BACKUP_PREFIX}${JSON.stringify({
    v: 1,
    s: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(encrypted)),
  })}`;
}

export async function decryptAndRestoreIdentityBackup(
  userId: string,
  backupString: string,
  passphrase: string
): Promise<StoredIdentityBundle> {
  if (!backupString.startsWith(E2EE_BACKUP_PREFIX)) {
    throw new Error('Invalid encryption key backup format');
  }
  const parsed = JSON.parse(backupString.slice(E2EE_BACKUP_PREFIX.length)) as {
    s: string;
    iv: string;
    ct: string;
  };
  const subtle = getSubtle();
  const salt = base64ToBytes(parsed.s);
  const iv = base64ToBytes(parsed.iv);
  const ct = base64ToBytes(parsed.ct);
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase.trim()),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const wrapKey = await subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: 310_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  let plaintextBuf: ArrayBuffer;
  try {
    plaintextBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      wrapKey,
      toArrayBuffer(ct)
    );
  } catch {
    throw new Error('Incorrect recovery passphrase');
  }
  const restored = JSON.parse(new TextDecoder().decode(plaintextBuf)) as {
    active: StoredKeyRecord;
    history?: Record<string, StoredKeyRecord>;
  };
  if (!restored?.active?.privateKeyJwk || !restored?.active?.publicKeyJwk) {
    throw new Error('Corrupted encryption key backup');
  }
  const existing = await loadIdentityBundle(userId);
  const mergedHistory: Record<string, StoredKeyRecord> = {
    ...(existing?.history || {}),
    ...(restored.history || {}),
    [restored.active.fingerprint]: restored.active,
  };
  const nextBundle: StoredIdentityBundle = {
    userId,
    active: restored.active,
    history: mergedHistory,
  };
  await saveIdentityBundle(nextBundle);
  return nextBundle;
}

export function isValidIdentityBundlePayload(
  raw: unknown
): raw is { active: StoredKeyRecord; history?: Record<string, StoredKeyRecord> } {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as { active?: StoredKeyRecord; history?: Record<string, StoredKeyRecord> };
  const active = candidate.active;
  if (
    !active ||
    typeof active.fingerprint !== 'string' ||
    !active.fingerprint ||
    !active.privateKeyJwk ||
    !active.publicKeyJwk ||
    active.privateKeyJwk.kty !== 'EC' ||
    active.privateKeyJwk.crv !== 'P-256' ||
    typeof active.privateKeyJwk.d !== 'string' ||
    !normalizePublicJwk(active.publicKeyJwk)
  ) {
    return false;
  }
  return true;
}

export async function mergeIdentityBundles(
  userId: string,
  local: StoredIdentityBundle | null,
  remote: { active: StoredKeyRecord; history?: Record<string, StoredKeyRecord> }
): Promise<StoredIdentityBundle> {
  const mergedHistory: Record<string, StoredKeyRecord> = {
    ...(local?.history || {}),
    ...(remote.history || {}),
    [remote.active.fingerprint]: remote.active,
  };
  if (local?.active?.fingerprint && !mergedHistory[local.active.fingerprint]) {
    mergedHistory[local.active.fingerprint] = local.active;
  }
  const nextBundle: StoredIdentityBundle = {
    userId,
    active: remote.active,
    history: mergedHistory,
  };
  await saveIdentityBundle(nextBundle);
  return nextBundle;
}

const derivedSharedKeyCache = new Map<string, CryptoKey>();

export async function deriveSharedRoomKey(
  privateKeyJwk: JsonWebKey,
  privateFingerprint: string,
  peerPublicJwkRaw: JsonWebKey | string,
  roomId: string
): Promise<CryptoKey> {
  const peerJwk = normalizePublicJwk(peerPublicJwkRaw);
  if (!peerJwk) throw new Error('Peer public key missing or invalid');
  const peerFp = await computePublicJwkFingerprint(peerJwk);
  const cacheKey = `${roomId}|${privateFingerprint}|${peerFp}`;
  const cached = derivedSharedKeyCache.get(cacheKey);
  if (cached) return cached;

  const subtle = getSubtle();
  const privKey = await subtle.importKey(
    'jwk',
    privateKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );
  const pubKey = await subtle.importKey(
    'jwk',
    peerJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const sharedBits = await subtle.deriveBits(
    { name: 'ECDH', public: pubKey },
    privKey,
    256
  );
  const hkdfBase = await subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  const sortedPair = privateFingerprint <= peerFp ? `${privateFingerprint}:${peerFp}` : `${peerFp}:${privateFingerprint}`;
  const info = new TextEncoder().encode(`ChezaDM-E2EE-v1|${roomId}|${sortedPair}`);
  const salt = new TextEncoder().encode(`ChezaDM-Salt-v1|${roomId}`);
  const aesKey = await subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: toArrayBuffer(salt), info: toArrayBuffer(info) },
    hkdfBase,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  derivedSharedKeyCache.set(cacheKey, aesKey);
  return aesKey;
}

export async function encryptTextForDirectRoom(params: {
  plaintext: string;
  roomId: string;
  senderBundle: StoredIdentityBundle;
  peerPublicKey: string;
  peerFingerprint?: string;
}): Promise<string> {
  const { plaintext, roomId, senderBundle, peerPublicKey, peerFingerprint } = params;
  const aesKey = await deriveSharedRoomKey(
    senderBundle.active.privateKeyJwk,
    senderBundle.active.fingerprint,
    peerPublicKey,
    roomId
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ctBuf = await getSubtle().encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(new TextEncoder().encode(roomId)) },
    aesKey,
    new TextEncoder().encode(plaintext)
  );
  const peerNorm = normalizePublicJwk(peerPublicKey);
  const envelope: E2eeTextEnvelope = {
    v: 1,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ctBuf)),
    sp: senderBundle.active.fingerprint,
    rp: peerFingerprint,
    pk: serializePublicJwk(senderBundle.active.publicKeyJwk),
    rpk: peerNorm ? serializePublicJwk(peerNorm) : undefined,
  };
  return `${E2EE_PREFIX}${JSON.stringify(envelope)}`;
}

export function isEncryptedEnvelope(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(E2EE_PREFIX);
}

export function hasEncryptedPayload(msg: {
  content?: string | null;
  meta?: MessageMeta | null;
  e2eeRawContent?: string;
  e2eeRawMeta?: MessageMeta | null;
}): boolean {
  const content = msg.e2eeRawContent ?? msg.content;
  const meta = msg.e2eeRawMeta ?? msg.meta;
  return isEncryptedEnvelope(content) || isEncryptedEnvelope(meta?.e2ee?.encMeta);
}

export async function decryptEnvelope(params: {
  envelopeStr: string;
  roomId: string;
  myBundle: StoredIdentityBundle;
  senderId?: string;
  myUserId: string;
  peerPublicKey?: string;
}): Promise<string | null> {
  const { envelopeStr, roomId, myBundle, senderId, myUserId, peerPublicKey } = params;
  if (!isEncryptedEnvelope(envelopeStr)) return envelopeStr;
  try {
    const env = JSON.parse(envelopeStr.slice(E2EE_PREFIX.length)) as E2eeTextEnvelope;
    if (!env || env.v !== 1 || typeof env.iv !== 'string' || typeof env.ct !== 'string') {
      return null;
    }
    const iAmSender = Boolean(senderId && senderId === myUserId);

    // Choose my local private key matching this envelope
    let myRecord: StoredKeyRecord | undefined;
    if (iAmSender) {
      myRecord = myBundle.history[env.sp] || myBundle.active;
    } else {
      myRecord = (env.rp ? myBundle.history[env.rp] : undefined) || myBundle.active;
    }

    // Choose peer public key (prefer direction-matched key first, then fall back to any embedded key in envelope)
    const candidatePeerKeys: string[] = [];
    const pushCandidate = (candidate?: string) => {
      if (candidate && !candidatePeerKeys.includes(candidate)) {
        candidatePeerKeys.push(candidate);
      }
    };
    if (iAmSender) {
      pushCandidate(peerPublicKey);
      pushCandidate(env.rpk);
      pushCandidate(env.pk);
    } else {
      pushCandidate(env.pk);
      pushCandidate(peerPublicKey);
      pushCandidate(env.rpk);
    }

    const myCandidates: StoredKeyRecord[] = [
      myRecord,
      ...Object.values(myBundle.history).filter((r) => r.fingerprint !== myRecord?.fingerprint),
    ].filter(Boolean) as StoredKeyRecord[];

    const ivBytes = base64ToBytes(env.iv);
    const ctBytes = base64ToBytes(env.ct);
    const aad = new TextEncoder().encode(roomId);

    for (const privRec of myCandidates) {
      for (const pubStr of candidatePeerKeys) {
        try {
          const aesKey = await deriveSharedRoomKey(
            privRec.privateKeyJwk,
            privRec.fingerprint,
            pubStr,
            roomId
          );
          const ptBuf = await getSubtle().decrypt(
            { name: 'AES-GCM', iv: toArrayBuffer(ivBytes), additionalData: toArrayBuffer(aad) },
            aesKey,
            toArrayBuffer(ctBytes)
          );
          return new TextDecoder().decode(ptBuf);
        } catch {
          // try next key pair in history if rotation occurred
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function encryptFileForUpload(file: File): Promise<{
  encryptedFile: File;
  fileKeyB64: string;
  fileIvB64: string;
  originalName: string;
  originalMimeType: string;
  originalSize: number;
}> {
  const subtle = getSubtle();
  const rawKey = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plainBuf = await file.arrayBuffer();
  const cipherBuf = await subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, rawKey, plainBuf);
  const exportedKey = new Uint8Array(await subtle.exportKey('raw', rawKey));
  const encryptedFile = new File([cipherBuf], 'encrypted.enc', {
    type: 'application/octet-stream',
  });
  return {
    encryptedFile,
    fileKeyB64: bytesToBase64(exportedKey),
    fileIvB64: bytesToBase64(iv),
    originalName: file.name || 'attachment',
    originalMimeType: file.type || 'application/octet-stream',
    originalSize: file.size,
  };
}

export async function buildEncryptedMediaEnvelope(params: {
  mediaPayload: E2eeMediaPayload;
  roomId: string;
  senderBundle: StoredIdentityBundle;
  peerPublicKey: string;
  peerFingerprint?: string;
}): Promise<E2eeMeta> {
  const env = await encryptTextForDirectRoom({
    plaintext: JSON.stringify(params.mediaPayload),
    roomId: params.roomId,
    senderBundle: params.senderBundle,
    peerPublicKey: params.peerPublicKey,
    peerFingerprint: params.peerFingerprint,
  });
  return {
    v: 1,
    sk: params.senderBundle.active.fingerprint,
    rp: params.peerFingerprint,
    pk: serializePublicJwk(params.senderBundle.active.publicKeyJwk),
    encMeta: env,
  };
}

export async function buildEncryptedMomentReplyEnvelope(params: {
  momentReply: MomentReplyMeta;
  roomId: string;
  senderBundle: StoredIdentityBundle;
  peerPublicKey: string;
  peerFingerprint?: string;
}): Promise<E2eeMeta> {
  const env = await encryptTextForDirectRoom({
    plaintext: JSON.stringify({ v: 1, momentReply: params.momentReply }),
    roomId: params.roomId,
    senderBundle: params.senderBundle,
    peerPublicKey: params.peerPublicKey,
    peerFingerprint: params.peerFingerprint,
  });
  return {
    v: 1,
    sk: params.senderBundle.active.fingerprint,
    rp: params.peerFingerprint,
    pk: serializePublicJwk(params.senderBundle.active.publicKeyJwk),
    encMeta: env,
  };
}

const decryptedMediaObjectUrlCache = new Map<string, string>();
const decryptedMediaInFlight = new Map<string, Promise<string>>();

export async function decryptMediaToBlobUrl(params: {
  url: string;
  fileKeyB64: string;
  fileIvB64: string;
  mimeType: string;
  authToken?: string | null;
}): Promise<string> {
  const cacheKey = `${params.url}|${params.fileKeyB64}|${params.fileIvB64}`;
  const existing = decryptedMediaObjectUrlCache.get(cacheKey);
  if (existing) return existing;
  const inflight = decryptedMediaInFlight.get(cacheKey);
  if (inflight) return inflight;

  const task = (async () => {
    const headers: Record<string, string> = {};
    if (params.authToken) {
      headers.Authorization = `Bearer ${params.authToken}`;
    }
    const res = await fetch(params.url, {
      credentials: 'include',
      headers,
    });
    if (!res.ok) {
      throw new Error(`Could not fetch encrypted media (${res.status})`);
    }
    const cipherBuf = await res.arrayBuffer();
    const keyBytes = base64ToBytes(params.fileKeyB64);
    const ivBytes = base64ToBytes(params.fileIvB64);
    const cryptoKey = await getSubtle().importKey(
      'raw',
      toArrayBuffer(keyBytes),
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const plainBuf = await getSubtle().decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(ivBytes) },
      cryptoKey,
      cipherBuf
    );
    const blob = new Blob([plainBuf], { type: params.mimeType || 'application/octet-stream' });
    const objectUrl = URL.createObjectURL(blob);
    decryptedMediaObjectUrlCache.set(cacheKey, objectUrl);
    return objectUrl;
  })().finally(() => {
    decryptedMediaInFlight.delete(cacheKey);
  });

  decryptedMediaInFlight.set(cacheKey, task);
  return task;
}

export async function decryptMessageForRoom(params: {
  msg: Message;
  roomId: string;
  myBundle: StoredIdentityBundle | null;
  myUserId: string;
  peerPublicKey?: string;
}): Promise<Message> {
  const { msg, roomId, myBundle, myUserId, peerPublicKey } = params;
  if (msg.isDeleted) return msg;

  const rawContent = msg.e2eeRawContent ?? msg.content;
  const rawMeta = msg.e2eeRawMeta ?? msg.meta ?? null;
  const hasTextEnvelope = isEncryptedEnvelope(rawContent);
  const encMetaEnvelope = rawMeta?.e2ee?.encMeta;
  const hasMediaEnvelope = Boolean(encMetaEnvelope && isEncryptedEnvelope(encMetaEnvelope));

  if (!hasTextEnvelope && !hasMediaEnvelope) {
    return msg;
  }

  if (!myBundle) {
    return {
      ...msg,
      content: hasTextEnvelope ? '' : rawContent,
      meta: rawMeta,
      e2eeEncrypted: true,
      e2eeError: true,
      e2eeRawContent: rawContent,
      e2eeRawMeta: rawMeta,
    };
  }

  let nextContent = rawContent;
  let nextMeta: MessageMeta | null = rawMeta ? { ...rawMeta } : null;
  let decryptError = false;

  if (hasTextEnvelope) {
    const decrypted = await decryptEnvelope({
      envelopeStr: rawContent,
      roomId,
      myBundle,
      senderId: msg.senderId,
      myUserId,
      peerPublicKey,
    });
    if (decrypted !== null) {
      nextContent = decrypted;
    } else {
      nextContent = '';
      decryptError = true;
    }
  }

  if (hasMediaEnvelope && encMetaEnvelope) {
    const decryptedMetaStr = await decryptEnvelope({
      envelopeStr: encMetaEnvelope,
      roomId,
      myBundle,
      senderId: msg.senderId,
      myUserId,
      peerPublicKey,
    });
    if (decryptedMetaStr) {
      try {
        const mediaPayload = JSON.parse(decryptedMetaStr) as E2eeMediaPayload;
        if (mediaPayload.k && mediaPayload.iv && mediaPayload.name && mediaPayload.mimeType !== undefined) {
          const encryptedUrl = nextMeta?.file?.url || (!hasTextEnvelope ? rawContent : '');
          const nextFile = {
            ...(nextMeta?.file || {
              name: mediaPayload.name,
              size: mediaPayload.size || 0,
              mimeType: mediaPayload.mimeType,
              url: encryptedUrl,
            }),
            name: mediaPayload.name,
            size: mediaPayload.size || 0,
            mimeType: mediaPayload.mimeType,
            url: encryptedUrl,
            durationSec: mediaPayload.durationSec ?? nextMeta?.file?.durationSec,
            waveform: mediaPayload.waveform ?? nextMeta?.file?.waveform,
            e2eeKey: mediaPayload.k,
            e2eeIv: mediaPayload.iv,
          };
          nextMeta = {
            ...(nextMeta || {}),
            file: nextFile,
            caption: mediaPayload.caption ?? nextMeta?.caption,
            momentReply: mediaPayload.momentReply ?? nextMeta?.momentReply,
          };
          if (msg.type === ('FILE' as MessageType)) {
            nextContent = JSON.stringify({
              name: nextFile.name,
              size: nextFile.size,
              mimeType: nextFile.mimeType,
              url: nextFile.url,
            });
          } else if (encryptedUrl) {
            nextContent = encryptedUrl;
          }
        } else if (mediaPayload.momentReply) {
          nextMeta = {
            ...(nextMeta || {}),
            momentReply: mediaPayload.momentReply,
          };
        }
      } catch {
        decryptError = true;
      }
    } else {
      decryptError = true;
    }
  }

  return {
    ...msg,
    content: nextContent,
    meta: nextMeta,
    e2eeEncrypted: true,
    e2eeError: decryptError || undefined,
    e2eeRawContent: decryptError ? rawContent : undefined,
    e2eeRawMeta: decryptError ? rawMeta : undefined,
  };
}
